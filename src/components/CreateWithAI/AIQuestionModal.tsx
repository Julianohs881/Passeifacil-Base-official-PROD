import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, Loader2, Sparkles, X } from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import { Button } from "@/components/ui/button";
import ImageUploader from "./ImageUploader";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type AIQuestionMode = "single" | "batch" | "pdf";
export type AIContentType = "text" | "image" | "pdf";
export type PDFGenerationCount = 10 | 20 | 30;

export interface AIGenerateOptions {
  pdfGenerationCount?: PDFGenerationCount;
  pdfQuestionStart?: number;
  pdfImportBatchSize?: 10;
  // Só no fluxo de quiz novo: nome e matéria mínimos, na mesma tela.
  quizTitle?: string;
  quizSubject?: string;
}

interface AIQuestionModalProps {
  // "newQuiz": criar quiz novo direto com IA, sem formulário manual.
  variant?: "question" | "newQuiz";
  maxPdfGenerationCount?: PDFGenerationCount;
  isOpen: boolean;
  onClose: () => void;
  isLoading: boolean;
  processingStep: string | null;
  onGenerate: (
    content: string,
    contentType: AIContentType,
    selectedMode: AIQuestionMode,
    options?: AIGenerateOptions
  ) => Promise<boolean>;
}

const AIQuestionModal: React.FC<AIQuestionModalProps> = ({
  variant = "question",
  maxPdfGenerationCount = 30,
  isOpen,
  onClose,
  isLoading,
  processingStep,
  onGenerate,
}) => {
  const [content, setContent] = useState("");
  const [contentType, setContentType] = useState<AIContentType>("text");
  const [selectedMode, setSelectedMode] = useState<AIQuestionMode>(variant === "newQuiz" ? "batch" : "single");
  const [quizTitle, setQuizTitle] = useState("");
  const [quizSubject, setQuizSubject] = useState("");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [pdfFileName, setPdfFileName] = useState("");
  const [pdfError, setPdfError] = useState("");
  const [pdfGenerationCount, setPdfGenerationCount] = useState<PDFGenerationCount>(10);
  const [pdfQuestionStart, setPdfQuestionStart] = useState(1);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !isLoading) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; document.removeEventListener("keydown", onKey); };
  }, [isOpen, isLoading, onClose]);

  if (!isOpen) return null;

  const resetInput = () => {
    setContent("");
    setImagePreview(null);
    setContentType("text");
    setPdfFileName("");
    setPdfError("");
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setContent(e.target.value);
    setContentType("text");
    setImagePreview(null);
  };

  const handleImageChange = (imageData: string | null) => {
    if (imageData) {
      setImagePreview(imageData);
      setContent(imageData);
      setContentType("image");
    } else {
      setImagePreview(null);
      setContent("");
      setContentType("text");
    }
  };

  const handleSubmit = async () => {
    const success = await onGenerate(content, contentType, selectedMode, {
      pdfGenerationCount,
      pdfQuestionStart,
      pdfImportBatchSize: 10,
      quizTitle: quizTitle.trim() || undefined,
      quizSubject: quizSubject.trim() || undefined,
    });
    if (success) {
      // Reset form
      resetInput();
    }
  };

  const isSingleMode = selectedMode === "single";
  const isPDFMode = selectedMode === "pdf";
  const isNewQuiz = variant === "newQuiz";
  const modalTitle = isNewQuiz
    ? "Criar quiz com IA"
    : isPDFMode
      ? "Usar PDF com IA"
      : isSingleMode
        ? "Criar 1 questão com IA"
        : "Gerar 10 questões com IA";
  const submitLabel = isNewQuiz
    ? "Criar quiz com IA"
    : isPDFMode ? "Processar PDF" : isSingleMode ? "Criar questão" : "Gerar 10 questões";
  const supportText = isPDFMode
    ? "Envie o PDF e a IA monta as questões."
    : "Cole o conteúdo ou envie um print. A IA monta para você.";
  const textPlaceholder = isPDFMode
    ? ""
    : isSingleMode
    ? "Cole aqui uma questão completa, ou informe um conteúdo/tema para criar apenas 1 questão..."
    : "Ex: Revolução Francesa, Biologia celular, Equações de segundo grau...";
  const isSubmitDisabled = isLoading || !content || (isPDFMode && contentType !== "pdf");

  const selectMode = (mode: AIQuestionMode) => {
    setSelectedMode(mode);
    resetInput();
  };

  const extractTextFromPDF = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    const pages: string[] = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map(item => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();

      if (pageText) {
        pages.push(`Página ${pageNumber}\n${pageText}`);
      }
    }

    return pages.join("\n\n").trim();
  };

  const handlePDFChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    setPdfError("");

    if (!file) return;

    if (file.type !== "application/pdf") {
      setPdfError("Envie apenas arquivos PDF.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setPdfError("O PDF deve ter no máximo 10MB.");
      return;
    }

    try {
      setPdfFileName(file.name);
      setContent("");
      const extractedText = await extractTextFromPDF(file);

      if (!extractedText || extractedText.length < 40) {
        setPdfFileName("");
        setPdfError("Não foi possível extrair texto do PDF. Envie um PDF com texto selecionável ou envie as páginas como imagem.");
        return;
      }

      setContent(extractedText);
      setContentType("pdf");
    } catch (error) {
      console.error("Erro ao extrair texto do PDF:", error);
      setPdfFileName("");
      setPdfError("Não foi possível extrair texto do PDF. Envie um PDF com texto selecionável ou envie as páginas como imagem.");
    }
  };

  // Portal direto no body: o QuizHeader usa backdrop-blur, que cria um
  // containing block e prenderia este fixed dentro da faixa do cabeçalho.
  return createPortal(
    <div className="fixed inset-0 z-[200] overflow-y-auto bg-black/50" role="dialog" aria-modal="true">
      <div className="flex min-h-full items-center justify-center p-4">
      <div className="relative w-full max-w-xl rounded-2xl bg-white p-5 shadow-xl">
        <button
          onClick={onClose}
          className="float-right -mr-1 -mt-1 rounded-full bg-white p-1 text-gray-400 hover:text-gray-600"
          disabled={isLoading}
        >
          <X size={24} />
        </button>
        
        <h2 className="mb-1 text-2xl font-black lowercase text-[#46A302]">{modalTitle}</h2>
        <p className="mb-4 text-sm font-semibold text-gray-500">{supportText}</p>

        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Quantidade de questões">
          {([
            { mode: "single" as AIQuestionMode, label: "1 questão" },
            { mode: "batch" as AIQuestionMode, label: "10 questões" },
            { mode: "pdf" as AIQuestionMode, label: "PDF" },
          ]).map(({ mode, label }) => (
            <button
              key={mode}
              type="button"
              onClick={() => selectMode(mode)}
              disabled={isLoading}
              aria-pressed={selectedMode === mode}
              className={`rounded-full border-2 px-3.5 py-1.5 text-sm font-extrabold transition-colors ${
                selectedMode === mode
                  ? "border-[#58CC02] bg-[#D7FFB8] text-[#46A302]"
                  : "border-[#E5E5E5] bg-white text-gray-500 hover:border-gray-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mb-4">
          {isPDFMode ? (
            <div className="space-y-3">
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#E5E5E5] bg-white px-4 py-3 text-center transition-colors hover:bg-gray-50">
                <FileText className="h-5 w-5 text-[#46A302]" />
                <span className="text-sm font-extrabold text-[#46A302]">Enviar PDF</span>
                <span className="text-xs font-semibold text-gray-400">máx. 10MB</span>
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={handlePDFChange}
                  className="hidden"
                  disabled={isLoading}
                />
              </label>

              {pdfFileName && content && (
                <div className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">
                  PDF carregado: {pdfFileName}
                </div>
              )}

              {pdfError && (
                <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {pdfError}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-medium text-gray-700">
                  Se for conteúdo de estudo
                  <select
                    className="mt-2 w-full rounded-md border border-gray-300 p-2"
                    value={pdfGenerationCount}
                    onChange={(event) => setPdfGenerationCount(Number(event.target.value) as PDFGenerationCount)}
                    disabled={isLoading}
                  >
                    <option value={10}>Gerar 10 questões</option>
                    {maxPdfGenerationCount >= 20 && <option value={20}>Gerar 20 questões</option>}
                    {maxPdfGenerationCount >= 30 && <option value={30}>Gerar 30 questões</option>}
                  </select>
                </label>

                <label className="text-sm font-medium text-gray-700">
                  Se tiver questões prontas
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-xs text-gray-500">Importar a partir da questão</span>
                    <input
                      type="number"
                      min={1}
                      step={10}
                      value={pdfQuestionStart}
                      onChange={(event) => setPdfQuestionStart(Math.max(1, Number(event.target.value) || 1))}
                      className="w-24 rounded-md border border-gray-300 p-2"
                      disabled={isLoading}
                    />
                  </div>
                  <span className="mt-1 block text-xs text-gray-500">Sempre em lotes de 10.</span>
                </label>
              </div>
            </div>
          ) : (
            <>
              <label className="mb-2 block text-sm font-extrabold text-gray-700">
                {contentType === "image" ? "Imagem enviada" : "Conteúdo"}
              </label>

              {!imagePreview && (
                <div className="mb-3">
                  <textarea
                    className="h-32 w-full rounded-2xl border-2 border-[#E5E5E5] p-3 font-semibold text-gray-700 outline-none transition-colors placeholder:font-semibold placeholder:text-gray-400 focus:border-[#58CC02]"
                    placeholder={textPlaceholder}
                    value={contentType === "text" ? content : ""}
                    onChange={handleTextChange}
                    disabled={isLoading}
                  />
                </div>
              )}

              <ImageUploader
                imagePreview={imagePreview}
                onImageChange={handleImageChange}
                disabled={isLoading}
              />
            </>
          )}
        </div>
        
        {isNewQuiz && (
          <details className="mb-4 rounded-2xl border-2 border-[#E5E5E5] px-3.5 py-2.5">
            <summary className="cursor-pointer text-sm font-extrabold text-gray-500">Nome e matéria <span className="font-semibold text-gray-400">(opcional)</span></summary>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={quizTitle}
                onChange={(e) => setQuizTitle(e.target.value)}
                placeholder="Nome do quiz"
                aria-label="Nome do quiz (opcional)"
                disabled={isLoading}
                className="w-full rounded-xl border-2 border-[#E5E5E5] p-2.5 text-sm font-semibold outline-none focus:border-[#58CC02]"
              />
              <input
                type="text"
                value={quizSubject}
                onChange={(e) => setQuizSubject(e.target.value)}
                placeholder="Matéria"
                aria-label="Matéria (opcional)"
                disabled={isLoading}
                className="w-full rounded-xl border-2 border-[#E5E5E5] p-2.5 text-sm font-semibold outline-none focus:border-[#58CC02]"
              />
            </div>
            <p className="mt-2 text-xs font-semibold text-gray-400">Se deixar vazio, sai do conteúdo.</p>
          </details>
        )}

        {processingStep && (
          <div className="mb-4 p-3 bg-green-50 border border-green-100 rounded-md">
            <div className="flex items-center">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-green-700" />
              <span className="text-sm text-green-700">{processingStep}</span>
            </div>
          </div>
        )}
        
        <div className="flex justify-end space-x-3 mt-4">
          <Button
            variant="outline"
            onClick={onClose}
            disabled={isLoading}
          >
            Cancelar
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isSubmitDisabled}
            className="bg-[#58CC02] font-black uppercase shadow-[0_4px_0_#46A302] hover:bg-[#61E002] active:translate-y-0.5 active:shadow-[0_2px_0_#46A302]"
          >
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Processando...
              </>
            ) : (
              <>
                <Sparkles className="mr-2 h-4 w-4" />
                {submitLabel}
              </>
            )}
          </Button>
        </div>
      </div>
      </div>
    </div>,
    document.body
  );
};

export default AIQuestionModal;
