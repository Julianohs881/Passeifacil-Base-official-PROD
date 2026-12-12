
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
}

interface AIQuestionModalProps {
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
  isOpen,
  onClose,
  isLoading,
  processingStep,
  onGenerate,
}) => {
  const [content, setContent] = useState("");
  const [contentType, setContentType] = useState<AIContentType>("text");
  const [selectedMode, setSelectedMode] = useState<AIQuestionMode>("single");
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
    });
    if (success) {
      // Reset form
      resetInput();
    }
  };

  const isSingleMode = selectedMode === "single";
  const isPDFMode = selectedMode === "pdf";
  const selectedCount = isSingleMode ? 1 : 10;
  const modalTitle = isPDFMode
    ? "Usar PDF com IA"
    : isSingleMode
      ? "Criar 1 questão com IA"
      : "Gerar 10 questões com IA";
  const submitLabel = isPDFMode ? "Processar PDF" : isSingleMode ? "Criar questão" : "Gerar 10 questões";
  const supportText = isPDFMode
    ? "Envie um PDF com questões prontas ou conteúdo de estudo. A IA irá importar as questões existentes ou criar questões a partir do conteúdo."
    : isSingleMode
      ? "Cole uma questão pronta, envie um print ou digite um conteúdo para a IA criar apenas uma questão."
      : "Digite um tema ou envie uma imagem para a IA criar 10 questões.";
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
        
        <h2 className="text-xl font-semibold mb-2">{modalTitle}</h2>
        <p className="mb-3 text-sm text-gray-600">{supportText}</p>

        <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => selectMode("single")}
            disabled={isLoading}
            className={`rounded-md border p-2.5 text-left transition-colors ${
              isSingleMode
                ? "border-green-600 bg-green-50 text-green-800"
                : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"
            }`}
          >
            <span className="block text-sm font-semibold">Criar 1 questão</span>
            <span className="mt-1 block text-xs text-gray-500">Organiza uma questão pronta ou cria apenas uma nova.</span>
          </button>
          <button
            type="button"
            onClick={() => selectMode("batch")}
            disabled={isLoading}
            className={`rounded-md border p-2.5 text-left transition-colors ${
              selectedMode === "batch"
                ? "border-green-600 bg-green-50 text-green-800"
                : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"
            }`}
          >
            <span className="block text-sm font-semibold">Gerar 10 questões</span>
            <span className="mt-1 block text-xs text-gray-500">Cria 10 questões novas a partir do conteúdo.</span>
          </button>
          <button
            type="button"
            onClick={() => selectMode("pdf")}
            disabled={isLoading}
            className={`rounded-md border p-2.5 text-left transition-colors ${
              isPDFMode
                ? "border-green-600 bg-green-50 text-green-800"
                : "border-gray-200 bg-white text-gray-700 hover:border-gray-300"
            }`}
          >
            <span className="block text-sm font-semibold">Usar PDF</span>
            <span className="mt-1 block text-xs text-gray-500">Importa questões ou cria a partir de estudo.</span>
          </button>
        </div>
        
        <div className="mb-4">
          {isPDFMode ? (
            <div className="space-y-4">
              <label className="block text-sm font-medium">Envie um PDF com texto selecionável</label>
              <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-300 bg-gray-50 p-4 text-center transition-colors hover:bg-gray-100">
                <FileText className="mb-2 h-8 w-8 text-gray-400" />
                <span className="text-sm font-medium text-green-700">Clique para enviar um PDF</span>
                <span className="mt-1 text-xs text-gray-400">Máx. 10MB</span>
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
                    <option value={20}>Gerar 20 questões</option>
                    <option value={30}>Gerar 30 questões</option>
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
              <label className="block text-sm font-medium mb-2">
                {contentType === "image"
                  ? "Envie uma imagem da questão ou do conteúdo base"
                  : `Digite ou cole o conteúdo para ${selectedCount === 1 ? "criar 1 questão" : "gerar 10 questões"}`}
              </label>

              {!imagePreview && (
                <div className="mb-3">
                  <textarea
                    className="w-full border rounded-md p-3 h-24 focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all"
                    placeholder={textPlaceholder}
                    value={contentType === "text" ? content : ""}
                    onChange={handleTextChange}
                    disabled={isLoading}
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    {supportText}
                  </p>
                </div>
              )}

              <ImageUploader
                imagePreview={imagePreview}
                onImageChange={handleImageChange}
                disabled={isLoading}
              />
              {imagePreview && (
                <p className="text-xs text-gray-500 mt-1">
                  {supportText}
                </p>
              )}
            </>
          )}
        </div>
        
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
            className="bg-green-600 hover:bg-green-700"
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
