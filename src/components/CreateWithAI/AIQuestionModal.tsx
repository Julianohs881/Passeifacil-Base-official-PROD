import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, Loader2, Sparkles, X } from "lucide-react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import { Button } from "@/components/ui/button";
import ImageUploader from "./ImageUploader";
import { supabase } from "@/integrations/supabase/client";
import { ehLinkYoutube } from "@/lib/youtube";
import GeracaoEtapas from "@/components/GeracaoEtapas";
import EscolherArquivo from "@/components/EscolherArquivo";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type AIQuestionMode = "single" | "batch" | "pdf";
export type AIContentType = "text" | "image" | "pdf" | "youtube";
export type PDFGenerationCount = 10 | 20 | 30;

export interface AIGenerateOptions {
  pdfGenerationCount?: PDFGenerationCount;
  pdfQuestionStart?: number;
  pdfImportBatchSize?: 10;
  // Só no fluxo de quiz novo: nome, matéria, curso e faculdade
  // mínimos, sempre aparecendo na mesma tela.
  quizTitle?: string;
  quizSubject?: string;
  quizCourse?: string;
  quizFaculty?: string;
  // Flashcards: pergunta e resposta resumidas, cartão curto.
  purpose?: "flashcards" | "smart_study";
}

interface AIQuestionModalProps {
  // "newQuiz": criar quiz novo direto com IA, sem formulário manual.
  // "newFlashcards": mesmo fluxo, mas falando de cartões.
  variant?: "question" | "newQuiz" | "newFlashcards" | "newSmartStudy" | "newDuel";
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
  // Entrada única da home: já abre com o que o aluno jogou na caixa.
  initialContent?: string;
  initialContentType?: AIContentType;
  initialFileName?: string;
}

const AIQuestionModal: React.FC<AIQuestionModalProps> = ({
  variant = "question",
  maxPdfGenerationCount = 30,
  isOpen,
  onClose,
  isLoading,
  processingStep,
  onGenerate,
  initialContent = "",
  initialContentType = "text",
  initialFileName = "",
}) => {
  const [content, setContent] = useState(initialContentType === "pdf" ? "" : initialContent);
  const [contentType, setContentType] = useState<AIContentType>(initialContentType === "text" && ehLinkYoutube(initialContent) ? "youtube" : initialContentType);
  // Em cima só o tipo de entrada; quantidade é um controle só, embaixo.
  const [entryType, setEntryType] = useState<"texto" | "pdf">(
    initialContentType === "pdf" ? "pdf" : "texto"
  );
  const [quizTitle, setQuizTitle] = useState("");
  const [quizSubject, setQuizSubject] = useState("");
  const [quizCourse, setQuizCourse] = useState("");
  const [quizFaculty, setQuizFaculty] = useState("");
  const [imagePreview, setImagePreview] = useState<string | null>(
    initialContentType === "image" ? initialContent : null
  );
  const [pdfFileName, setPdfFileName] = useState(initialContentType === "pdf" ? initialFileName : "");
  const [pdfError, setPdfError] = useState("");
  const [generationCount, setGenerationCount] = useState<1 | PDFGenerationCount | 16>(
    variant === "newSmartStudy" ? 16 : variant === "newQuiz" || variant === "newFlashcards" || variant === "newDuel" || initialContentType === "pdf" ? 10 : 1
  );
  const [pdfQuestionStart, setPdfQuestionStart] = useState(1);
  const [youtubeInfo, setYoutubeInfo] = useState<{ title: string; channel: string; truncated?: boolean } | null>(null);
  const [youtubeErro, setYoutubeErro] = useState("");
  const [youtubeBuscando, setYoutubeBuscando] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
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
    setContentType(ehLinkYoutube(e.target.value) ? "youtube" : "text");
    setImagePreview(null);
  };

  // Link do YouTube: identifica o vídeo e confere a legenda
  // antes de gerar, sem gastar IA. Sem legenda, avisa na hora.
  useEffect(() => {
    if (contentType !== "youtube" || !ehLinkYoutube(content)) {
      setYoutubeInfo(null);
      setYoutubeErro("");
      return;
    }
    let cancelado = false;
    const timer = setTimeout(async () => {
      setYoutubeBuscando(true);
      setYoutubeErro("");
      try {
        const { data, error } = await supabase.functions.invoke("generate-question", {
          body: { content: content.trim(), contentType: "youtube", action: "youtube_preview" },
        });
        if (cancelado) return;
        if (error) {
          let mensagem = (data as { error?: string })?.error || "";
          try {
            const ctx = (error as any)?.context;
            const parsed = ctx?.clone ? await ctx.clone().json() : null;
            mensagem = parsed?.error || mensagem;
          } catch { /* mantém */ }
          throw new Error(mensagem || "Não consegui ler a legenda desse vídeo.");
        }
        const yt = (data as { youtube?: { title: string; channel: string; truncated?: boolean } })?.youtube;
        if (yt) {
          setYoutubeInfo(yt);
          setQuizTitle((atual) => atual || yt.title || "");
        }
      } catch (e) {
        if (!cancelado) {
          setYoutubeInfo(null);
          setYoutubeErro(e instanceof Error ? e.message : "Não consegui ler a legenda desse vídeo.");
        }
      } finally {
        if (!cancelado) setYoutubeBuscando(false);
      }
    }, 600);
    return () => { cancelado = true; clearTimeout(timer); };
  }, [content, contentType]);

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

  const isPDFMode = entryType === "pdf";
  const isSingleMode = !isPDFMode && generationCount === 1;
  const selectedMode: AIQuestionMode = isPDFMode ? "pdf" : isSingleMode ? "single" : "batch";

  const handleSubmit = async () => {
    const success = await onGenerate(content, contentType, selectedMode, {
      pdfGenerationCount: generationCount === 1 || generationCount === 16 ? 10 : generationCount,
      pdfQuestionStart,
      pdfImportBatchSize: 10,
      quizTitle: quizTitle.trim() || undefined,
      quizSubject: quizSubject.trim() || undefined,
      quizCourse: quizCourse.trim() || undefined,
      quizFaculty: quizFaculty.trim() || undefined,
      purpose: variant === "newFlashcards" ? "flashcards" : variant === "newSmartStudy" ? "smart_study" : undefined,
    });
    if (success) {
      // Reset form
      resetInput();
    }
  };

  const isFlashcards = variant === "newFlashcards";
  const isSmartStudy = variant === "newSmartStudy";
  const isDuel = variant === "newDuel";
  const isNewQuiz = variant === "newQuiz" || isFlashcards || isSmartStudy || isDuel;
  const modalTitle = isDuel
    ? "Criar duelo com IA"
    : isSmartStudy
    ? "Criar Estudo Inteligente"
    : isFlashcards
    ? "Criar flashcards com IA"
    : isNewQuiz
    ? "Criar quiz com IA"
    : isPDFMode
      ? "Usar PDF com IA"
      : isSingleMode
        ? "Criar 1 questão com IA"
        : "Gerar questões com IA";
  const submitLabel = isDuel
    ? "Desafiar"
    : isSmartStudy
    ? "Começar Estudo Inteligente"
    : isFlashcards
    ? "Criar flashcards"
    : isNewQuiz
    ? "Criar quiz com IA"
    : isPDFMode ? "Processar PDF" : isSingleMode ? "Criar questão" : `Gerar ${generationCount} questões`;
  const supportText = contentType === "youtube"
    ? "Link do YouTube: a gente usa só a legenda da aula, sem baixar o vídeo."
    : isPDFMode
    ? isFlashcards
      ? "Envie o PDF e a IA monta os cartões."
      : "Envie o PDF e a IA monta as questões."
    : isSmartStudy
      ? "Cole o conteúdo ou envie um print. Você responde de 8 jeitos diferentes e o progresso fica salvo."
      : isFlashcards
      ? "Cole o conteúdo ou envie um print. A IA monta os cartões para você."
      : "Cole o conteúdo ou envie um print. A IA monta para você.";
  const textPlaceholder = isPDFMode
    ? ""
    : isSingleMode
    ? isFlashcards
      ? "Cole aqui o conteúdo, ou informe um tema para criar apenas 1 cartão..."
      : "Cole aqui uma questão completa, ou informe um conteúdo/tema para criar apenas 1 questão..."
    : "Ex: Revolução Francesa, Biologia celular... ou cola o link da aula no YouTube";
  const isSubmitDisabled = isLoading || !content || (isPDFMode && contentType !== "pdf") || (contentType === "youtube" && (youtubeBuscando || !!youtubeErro));

  const selectEntry = (entry: "texto" | "pdf") => {
    setEntryType(entry);
    if (entry === "pdf" && generationCount === 1) setGenerationCount(10);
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

  // PDF vindo da entrada única: extrai o texto igual ao upload daqui.
  useEffect(() => {
    if (initialContentType !== "pdf" || !initialContent || content) return;
    let cancelled = false;
    (async () => {
      try {
        const blob = await (await fetch(initialContent)).blob();
        const extractedText = await extractTextFromPDF(new File([blob], initialFileName || "prova.pdf", { type: "application/pdf" }));
        if (cancelled) return;
        if (!extractedText || extractedText.length < 40) {
          setPdfFileName("");
          setPdfError("Não foi possível extrair texto do PDF. Envie um PDF com texto selecionável ou envie as páginas como imagem.");
          return;
        }
        setContent(extractedText);
        setContentType("pdf");
      } catch {
        if (!cancelled) {
          setPdfFileName("");
          setPdfError("Não foi possível extrair texto do PDF. Envie um PDF com texto selecionável ou envie as páginas como imagem.");
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePDFChange = async (arquivo?: File | null) => {
    const file = arquivo;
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
    <div className="fixed inset-0 z-[200] overflow-y-auto bg-black/50" role="dialog" aria-modal="true" aria-labelledby="titulo-modal-criacao" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="flex min-h-full items-center justify-center p-3 sm:p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="relative flex max-h-[calc(100dvh-24px)] w-full max-w-md flex-col rounded-[1.5rem] bg-white p-4 shadow-xl sm:max-h-[calc(100dvh-32px)]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          title="Fechar"
          className="float-right -mr-1 -mt-1 flex h-10 w-10 items-center justify-center rounded-full bg-white text-gray-500 hover:bg-gray-100 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#58CC02]"
        >
          <X size={20} aria-hidden />
        </button>
        
        <h2 id="titulo-modal-criacao" className="mb-0.5 pr-10 text-xl font-black lowercase text-[#46A302]">{modalTitle}</h2>
        <p className="mb-3 text-xs font-semibold text-gray-500">{supportText}</p>

        <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">

        <div className="mb-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Tipo de entrada">
          {([
            { entry: "texto" as const, label: "Texto, foto ou YouTube" },
            { entry: "pdf" as const, label: "PDF" },
          ]).map(({ entry, label }) => (
            <button
              key={entry}
              type="button"
              onClick={() => selectEntry(entry)}
              disabled={isLoading}
              aria-pressed={entryType === entry}
              className={`rounded-full border-2 px-3 py-1 text-xs font-extrabold transition-colors ${
                entryType === entry
                  ? "border-[#58CC02] bg-[#D7FFB8] text-[#46A302]"
                  : "border-[#E5E5E5] bg-white text-gray-500 hover:border-gray-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mb-3">
          {isPDFMode ? (
            <div className="space-y-3">
              <EscolherArquivo accept="application/pdf" onFile={handlePDFChange} disabled={isLoading} className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#E5E5E5] bg-white px-3 py-2 text-center transition-colors hover:bg-gray-50">
                <FileText className="h-5 w-5 text-[#46A302]" />
                <span className="text-sm font-extrabold text-[#46A302]">Enviar PDF</span>
                <span className="text-xs font-semibold text-gray-400">máx. 10MB</span>
              </EscolherArquivo>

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

              <details className="px-1">
                <summary className="cursor-pointer text-xs font-bold text-gray-400">A prova já tem questões prontas? Importar</summary>
                <label className="mt-2 block text-sm font-medium text-gray-700">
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
              </details>
            </div>
          ) : (
            <>
              <label className="mb-1.5 block text-xs font-extrabold text-gray-700">
                {contentType === "image" ? "Imagem enviada" : "Conteúdo"}
              </label>

              {!imagePreview && (
                <div className="mb-2">
                  <textarea
                    className="h-24 w-full rounded-2xl border-2 border-[#E5E5E5] p-2.5 font-semibold text-gray-700 outline-none transition-colors placeholder:font-semibold placeholder:text-gray-400 focus:border-[#58CC02]"
                    placeholder={textPlaceholder}
                    value={contentType === "text" || contentType === "youtube" ? content : ""}
                    onChange={handleTextChange}
                    disabled={isLoading}
                  />
                </div>
              )}

              {contentType === "youtube" && (
                <div className={`mb-3 rounded-2xl border-2 p-3 text-sm font-semibold ${youtubeErro ? "border-red-200 bg-red-50 text-red-700" : "border-green-200 bg-green-50 text-green-800"}`}>
                  {youtubeBuscando
                    ? "Conferindo a legenda do vídeo..."
                    : youtubeErro
                      ? youtubeErro
                      : youtubeInfo
                        ? <>Vídeo identificado: <strong>{youtubeInfo.title}</strong>{youtubeInfo.channel ? <> · {youtubeInfo.channel}</> : null}. Legenda pronta.{youtubeInfo.truncated ? " Aula longa: vamos usar trechos dela inteira." : ""}</>
                        : "Link do YouTube reconhecido."}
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
        
        {!isSmartStudy && (
        <fieldset className="mb-3">
          <legend className="text-xs font-extrabold text-gray-700">
            {isFlashcards ? "Quantos cartões gerar" : "Quantas questões gerar"}
          </legend>
          <div className="mt-1.5 grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={isFlashcards ? "Quantos cartões gerar" : "Quantas questões gerar"}>
            {([
              ...(!isPDFMode ? [1] : []),
              10,
              ...(maxPdfGenerationCount >= 20 ? [20] : []),
              ...(maxPdfGenerationCount >= 30 ? [30] : []),
            ] as (1 | PDFGenerationCount)[]).map((quantidade) => (
              <button
                key={quantidade}
                type="button"
                role="radio"
                aria-checked={generationCount === quantidade}
                aria-label={isFlashcards ? `Gerar ${quantidade} ${quantidade === 1 ? "cartão" : "cartões"}` : `Gerar ${quantidade} ${quantidade === 1 ? "questão" : "questões"}`}
                onClick={() => setGenerationCount(quantidade)}
                disabled={isLoading}
                className={`h-11 rounded-xl border-2 text-sm font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#58CC02] ${
                  generationCount === quantidade
                    ? "border-[#58CC02] border-b-4 border-b-[#46A302] bg-[#D7FFB8] text-[#46A302]"
                    : "border-[#E5E5E5] bg-white text-gray-500 hover:border-[#A5ED6E]"
                }`}
              >
                {quantidade}
              </button>
            ))}
          </div>
        </fieldset>
        )}


        {isNewQuiz && (
          <div className="mb-1 rounded-2xl border-2 border-[#E5E5E5] px-3 py-2.5">
            <p className="text-xs font-extrabold text-gray-500">Nome, matéria, curso e faculdade <span className="font-semibold text-gray-400">(opcional)</span></p>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <input
                type="text"
                value={quizTitle}
                onChange={(e) => setQuizTitle(e.target.value)}
                placeholder={isSmartStudy ? "Nome do Estudo Inteligente" : isFlashcards ? "Nome do flashcard" : "Nome do quiz"}
                aria-label={isSmartStudy ? "Nome do Estudo Inteligente (opcional)" : isFlashcards ? "Nome do flashcard (opcional)" : "Nome do quiz (opcional)"}
                disabled={isLoading}
                className="col-span-2 w-full rounded-xl border-2 border-[#E5E5E5] p-2 text-sm font-semibold outline-none focus:border-[#58CC02]"
              />
              <input
                type="text"
                value={quizSubject}
                onChange={(e) => setQuizSubject(e.target.value)}
                placeholder="Matéria"
                aria-label="Matéria (opcional)"
                disabled={isLoading}
                className="w-full rounded-xl border-2 border-[#E5E5E5] p-2 text-sm font-semibold outline-none focus:border-[#58CC02]"
              />
              <input
                type="text"
                value={quizCourse}
                onChange={(e) => setQuizCourse(e.target.value)}
                placeholder="Curso"
                aria-label="Curso (opcional)"
                disabled={isLoading}
                className="w-full rounded-xl border-2 border-[#E5E5E5] p-2 text-sm font-semibold outline-none focus:border-[#58CC02]"
              />
              <input
                type="text"
                value={quizFaculty}
                onChange={(e) => setQuizFaculty(e.target.value)}
                placeholder="Faculdade"
                aria-label="Faculdade (opcional)"
                disabled={isLoading}
                className="col-span-2 w-full rounded-xl border-2 border-[#E5E5E5] p-2 text-sm font-semibold outline-none focus:border-[#58CC02]"
              />
            </div>
          </div>
        )}

        </div>

        <GeracaoEtapas ativo={isLoading} andamento={processingStep} />
        
        <div className="mt-3 flex w-full min-w-0 shrink-0 justify-end gap-2 bg-white">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-10 shrink-0 px-3 text-xs sm:px-4 sm:text-sm"
          >
            Cancelar
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isSubmitDisabled}
            className="h-auto min-h-10 min-w-0 flex-1 whitespace-normal bg-[#58CC02] px-2 py-2 text-center text-xs font-black uppercase leading-tight shadow-[0_4px_0_#46A302] hover:bg-[#61E002] active:translate-y-0.5 active:shadow-[0_2px_0_#46A302] sm:px-4 sm:text-sm"
          >
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Processando...
              </>
            ) : (
              <>
                <Sparkles className="mr-1.5 h-4 w-4 shrink-0" />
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
