import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/context/AuthContext";
import { type AIContentType, type AIGenerateOptions, type AIQuestionMode } from "./AIQuestionModal";
import { getMonthlyAIUsage } from "@/lib/aiUsage";

// Erro tecnico nunca aparece para o aluno (29/12/2026): JSON,
// parse, position e afins viram frase simples.
function mensagemAmigavelGeracao(message: string): string {
  const texto = String(message || "").trim();
  if (!texto || /json|parse|position|expected|unexpected token|openai|api error|failed to fetch|network|supabase|postgres|relation|column/i.test(texto)) {
    return "Não deu para gerar agora. Tenta de novo em instantes.";
  }
  return texto;
}

interface UseAIQuestionProps {
  quizId: string;
  onSuccess: () => void;
}

interface GeneratedAIQuestion {
  statement: string;
  options: string[];
  correct_index: number;
  explanation?: string;
  source_start_seconds?: number | null;
  theme?: string;
  difficulty?: string;
}

interface PDFProcessingSummary {
  pdfType?: "ready_questions" | "study_content";
  questionsFound?: number;
  questionsReturned?: number;
  importedRange?: {
    start: number;
    end: number;
  };
  remainingQuestions?: number;
  hasMoreThanThirty?: boolean;
  message?: string;
}

interface GenerateQuestionResult {
  questions: GeneratedAIQuestion[];
  smart_items?: unknown[];
  session_id?: string | null;
  youtube?: { videoId: string; title: string; channel: string; url: string; truncated?: boolean; warning?: string };
  summary?: PDFProcessingSummary;
  quota?: { used: number; remaining: number; limit: number; is_admin: boolean };
}

interface ExistingQuizQuestion {
  statement: string;
  options: string[];
}

const normalizeForComparison = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const questionSignature = (question: Pick<GeneratedAIQuestion, "statement" | "options"> | ExistingQuizQuestion) =>
  normalizeForComparison(`${question.statement} ${question.options.join(" ")}`);

const tokenSimilarity = (left: string, right: string) => {
  const leftTokens = new Set(normalizeForComparison(left).split(" ").filter(Boolean));
  const rightTokens = new Set(normalizeForComparison(right).split(" ").filter(Boolean));

  if (leftTokens.size === 0 || rightTokens.size === 0) return 0;

  const intersection = [...leftTokens].filter(token => rightTokens.has(token)).length;
  const union = new Set([...leftTokens, ...rightTokens]).size;
  return intersection / union;
};

const splitGeneratedResult = (result: unknown): GenerateQuestionResult => {
  if (Array.isArray(result)) {
    return { questions: result as GeneratedAIQuestion[] };
  }

  if (result && typeof result === "object" && Array.isArray((result as GenerateQuestionResult).questions)) {
    return result as GenerateQuestionResult;
  }

  return { questions: [] };
};

export const useAIQuestion = ({ quizId, onSuccess }: UseAIQuestionProps) => {
  const [isLoading, setIsLoading] = useState(false);
  const [processingStep, setProcessingStep] = useState<string | null>(null);
  const { toast } = useToast();
  const { isPro, isAdmin, userProfile, updateAIQuestionsCreated } = useAuth();

  const QUESTIONS_COUNT = 10;

  const createQuestionWithAI = async (
    content: string,
    contentType: AIContentType,
    mode: AIQuestionMode,
    options?: AIGenerateOptions,
    // Quiz recém-criado no fluxo "Criar quiz com IA": o hook nasce sem
    // quizId e recebe o id criado na hora de gerar.
    targetQuizId: string = quizId
  ) => {
    const premium = isPro();

    // Teto mensal de IA no servidor, sem anunciar quantidade para
    // o grátis. Premium tem mais IA. Admin ilimitado.
    const aiUsage = getMonthlyAIUsage(userProfile, new Date(), premium);
    const aiQuestionsCreated = aiUsage.used;
    const aiQuestionsRemaining = isAdmin
      ? Number.POSITIVE_INFINITY
      : aiUsage.remaining;

    if (!isAdmin && aiQuestionsRemaining <= 0) {
      toast({
        title: "IA deste mês acabou",
        description: premium
          ? `Renova em ${aiUsage.renewsAtLabel}.`
          : `Renova em ${aiUsage.renewsAtLabel}. Premium libera mais IA.`,
        variant: "destructive",
      });
      return false;
    }

    if (!content) {
      toast({
        title: "Conteúdo necessário",
        description: "Por favor, forneça uma questão, conteúdo, tema, imagem ou PDF.",
        variant: "destructive",
      });
      return false;
    }

    const isSmartStudy = options?.purpose === "smart_study";
    const count = isSmartStudy ? 16 : mode === "single"
      ? 1
      : options?.pdfGenerationCount || QUESTIONS_COUNT;

    if (!isAdmin && aiQuestionsRemaining < count) {
      toast({
        title: "IA deste mês acabou",
        description: premium
          ? `Tente gerar menos questões ou espere renovar em ${aiUsage.renewsAtLabel}.`
          : `Tente gerar menos questões, espere renovar em ${aiUsage.renewsAtLabel} ou assine para liberar mais IA.`,
        variant: "destructive",
      });
      return false;
    }

    setIsLoading(true);

    try {
      setProcessingStep("Iniciando processamento...");

      if (contentType === "pdf") {
        setProcessingStep("Analisando texto extraído do PDF...");
      } else if (contentType === "image") {
        setProcessingStep("Extraindo texto da imagem (isso pode levar alguns segundos)...");
      } else {
        setProcessingStep(contentType === "youtube" ? "Lendo a legenda da aula e gerando..." : mode === "single" ? "Analisando conteúdo e criando 1 questão..." : `Analisando conteúdo e gerando ${count} questões...`);
      }

      const { data: generatedQuestions, error } = await supabase.functions.invoke("generate-question", {
        body: {
          content,
          contentType,
          count,
          mode: isSmartStudy ? "batch" : mode,
          context: "create_quiz",
          purpose: options?.purpose,
          smartStudy: isSmartStudy
            ? { action: "create", subject: options?.quizSubject || "" }
            : undefined,
          quizId: targetQuizId,
          pdfOptions: {
            generationCount: options?.pdfGenerationCount || 10,
            questionStart: options?.pdfQuestionStart || 1,
            importBatchSize: options?.pdfImportBatchSize || 10,
          },
        },
      });

      if (error) {
        let message = (generatedQuestions as any)?.error || "";
        try {
          const ctx = (error as any)?.context;
          const parsed = ctx?.clone ? await ctx.clone().json() : null;
          message = parsed?.error || message;
        } catch { /* mantém mensagem original */ }
        throw new Error(mensagemAmigavelGeracao(message || error.message || ""));
      }

      const { questions: generatedQuestionList, summary, quota, youtube } = splitGeneratedResult(generatedQuestions);

      // Estudo Inteligente: itens e sessao ja nascem salvos no
      // servidor. Aqui so confere que veio lote e conta a IA.
      if (isSmartStudy) {
        const smartItems = (generatedQuestions as GenerateQuestionResult)?.smart_items || [];
        if (!Array.isArray(smartItems) || smartItems.length !== count) {
          throw new Error("Não deu para montar o Estudo Inteligente agora. Tenta de novo.");
        }
        if (youtube) {
          await supabase.from("quizzes").update({
            youtube_video_id: youtube.videoId,
            youtube_title: youtube.title,
            youtube_channel: youtube.channel,
          }).eq("id", targetQuizId);
        }
        await updateAIQuestionsCreated(smartItems.length);
        toast({
          title: "Estudo Inteligente pronto",
          description: "Você responde de 8 jeitos diferentes e o progresso fica salvo.",
        });
        onSuccess();
        return true;
      }

      if (!Array.isArray(generatedQuestionList) || generatedQuestionList.length === 0) {
        throw new Error("Não deu para gerar agora. Tenta de novo em instantes.");
      }

      if (mode !== "pdf" && generatedQuestionList.length !== count) {
        throw new Error(`A IA retornou ${generatedQuestionList.length} questão${generatedQuestionList.length === 1 ? "" : "ões"}, mas o modo selecionado exige ${count}.`);
      }

      if (!isAdmin && generatedQuestionList.length > aiQuestionsRemaining) {
        throw new Error(`A IA retornou questões demais para o restante deste mês. Renova em ${aiUsage.renewsAtLabel}.`);
      }

      setProcessingStep(`Comparando ${generatedQuestionList.length} questões com o quiz atual...`);

      const { data: existingQuestions, error: existingError } = await supabase
        .from("questions")
        .select("statement, options")
        .eq("quiz_id", targetQuizId);

      if (existingError) throw existingError;

      const existingSignatures = (existingQuestions || []).map(question => questionSignature(question as ExistingQuizQuestion));
      const newSignatures: string[] = [];
      let repeatedIgnored = 0;
      let possibleDuplicates = 0;

      const uniqueQuestions = generatedQuestionList.filter(question => {
        const signature = questionSignature(question);
        const isRepeated = [...existingSignatures, ...newSignatures].some(existingSignature =>
          signature === existingSignature || tokenSimilarity(signature, existingSignature) >= 0.96
        );

        if (isRepeated) {
          repeatedIgnored += 1;
          return false;
        }

        const isPossibleDuplicate = existingSignatures.some(existingSignature =>
          tokenSimilarity(signature, existingSignature) >= 0.78
        );

        if (isPossibleDuplicate) {
          possibleDuplicates += 1;
        }

        newSignatures.push(signature);
        return true;
      });

      if (uniqueQuestions.length === 0) {
        toast({
          title: "Nenhuma questão nova foi salva",
          description: `Todas as ${generatedQuestionList.length} questões retornadas já parecem existir neste quiz.`,
        });
        return true;
      }

      setProcessingStep(`Formatando e salvando ${uniqueQuestions.length} questões...`);

      await new Promise(resolve => setTimeout(resolve, 800));

      setProcessingStep("Salvando questões no banco de dados...");

      const questionsToInsert = uniqueQuestions.map(q => {
        // Flashcard é cartão curto: nada de Tema/Dificuldade no verso.
        const isFlashcards = options?.purpose === "flashcards";
        const metadata = isFlashcards ? "" : [
          q.theme ? `Tema: ${q.theme}` : null,
          q.difficulty ? `Dificuldade: ${q.difficulty}` : null,
        ].filter(Boolean).join("\n");
        const cleanExplanation = isFlashcards
          ? (q.explanation || "").replace(/\b(tema|dificuldade)\s*:[^\n]*/gi, "").trim()
          : q.explanation || "";
        const explanation = [cleanExplanation, metadata].filter(Boolean).join("\n\n");

        return {
          quiz_id: targetQuizId,
          statement: q.statement,
          options: q.options,
          correct_index: q.correct_index,
          explanation,
          source_url: youtube?.url || null,
          source_start_seconds: typeof q.source_start_seconds === "number" ? q.source_start_seconds : null,
          // source_type/source_detail são NOT NULL no banco: nunca
          // mandar undefined, que vira null e derruba o salvamento
          // logado (31/12/2026, log do Postgres).
          source_type: youtube ? "youtube_legenda" : "aluno",
          source_detail: youtube ? `${youtube.title}${youtube.channel ? ` · ${youtube.channel}` : ""}` : "",
        };
      });

      const { error: saveError } = await supabase
        .from("questions")
        .insert(questionsToInsert);

      if (saveError) throw saveError;

      if (youtube) {
        await supabase.from("quizzes").update({
          youtube_video_id: youtube.videoId,
          youtube_title: youtube.title,
          youtube_channel: youtube.channel,
        }).eq("id", targetQuizId);
      }

      await updateAIQuestionsCreated(uniqueQuestions.length);

      // Quem conta é o servidor (reserva mensal na Edge Function);
      // aqui só mostramos o saldo que ele devolveu.
      const remaining = quota && !quota.is_admin
        ? Math.max(0, quota.remaining)
        : Math.max(0, aiUsage.limit - (aiQuestionsCreated + generatedQuestionList.length));
      const summaryParts = [
        summary?.questionsFound !== undefined ? `Encontradas: ${summary.questionsFound}` : `Encontradas: ${generatedQuestionList.length}`,
        `Importadas: ${uniqueQuestions.length}`,
        `Repetidas ignoradas: ${repeatedIgnored}`,
        `Parecidas para revisão: ${possibleDuplicates}`,
        summary?.remainingQuestions !== undefined ? `Restantes para outro lote: ${summary.remainingQuestions}` : null,
        summary?.hasMoreThanThirty ? "Este PDF tem muitas questões. Para evitar erro e manter a qualidade, escolha um intervalo para importar." : null,
      ].filter(Boolean);

      if (youtube?.warning) {
        toast({ title: "Aula longa", description: youtube.warning });
      }
      toast({
        title: uniqueQuestions.length === 1 ? "Questão criada com sucesso" : `${uniqueQuestions.length} questões criadas com sucesso`,
        description: isAdmin
          ? mode === "pdf"
            ? `${summaryParts.join(" | ")}. Uso de IA ilimitado de administrador.`
            : `${uniqueQuestions.length === 1 ? "A questão foi adicionada" : "As questões foram adicionadas"} ao quiz. Uso de IA ilimitado de administrador.`
          : !premium
            ? `${uniqueQuestions.length === 1 ? "A questão foi adicionada" : "As questões foram adicionadas"} ao quiz.`
            : mode === "pdf"
              ? `${summaryParts.join(" | ")}. Restam ${remaining} de ${aiUsage.limit} neste mês, renova em ${aiUsage.renewsAtLabel}.`
              : `${uniqueQuestions.length === 1 ? "A questão foi adicionada" : "As questões foram adicionadas"} ao quiz. Restam ${remaining} de ${aiUsage.limit} neste mês, renova em ${aiUsage.renewsAtLabel}.`,
      });

      onSuccess();
      return true;
    } catch (error) {
      console.error("Error creating questions with AI:", error);
      toast({
        title: "Erro ao criar questões",
        description: mensagemAmigavelGeracao(error instanceof Error ? error.message : ""),
        variant: "destructive",
      });
      return false;
    } finally {
      setIsLoading(false);
      setProcessingStep(null);
    }
  };

  return {
    isLoading,
    processingStep,
    createQuestionWithAI,
  };
};
