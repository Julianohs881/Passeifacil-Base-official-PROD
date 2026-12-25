import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/context/AuthContext";
import { type AIContentType, type AIGenerateOptions, type AIQuestionMode } from "./AIQuestionModal";
import { getMonthlyAIUsage } from "@/lib/aiUsage";

interface UseAIQuestionProps {
  quizId: string;
  onSuccess: () => void;
}

interface GeneratedAIQuestion {
  statement: string;
  options: string[];
  correct_index: number;
  explanation?: string;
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
    options?: AIGenerateOptions
  ) => {
    if (!isPro()) {
      toast({
        title: "Recurso exclusivo Premium",
        description: "Faça upgrade para o plano Premium para utilizar a criação de questões com IA.",
        variant: "destructive",
      });
      return false;
    }

    // 50 por mês civil, sobra não acumula. Administrador gera com IA
    // sem limite: nenhum bloqueio abaixo vale para ele.
    const aiUsage = getMonthlyAIUsage(userProfile);
    const aiQuestionsCreated = aiUsage.used;
    const aiQuestionsRemaining = isAdmin
      ? Number.POSITIVE_INFINITY
      : aiUsage.remaining;

    if (aiQuestionsRemaining <= 0) {
      toast({
        title: "Limite de questões atingido",
        description: `Você já criou ${aiQuestionsCreated} de ${aiUsage.limit} questões com IA neste mês. Renova em ${aiUsage.renewsAtLabel}.`,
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

    setIsLoading(true);

    try {
      setProcessingStep("Iniciando processamento...");

      if (contentType === "pdf") {
        setProcessingStep("Analisando texto extraído do PDF...");
      } else if (contentType === "image") {
        setProcessingStep("Extraindo texto da imagem (isso pode levar alguns segundos)...");
      } else {
        setProcessingStep(mode === "single" ? "Analisando conteúdo e criando 1 questão..." : "Analisando conteúdo e gerando 10 questões...");
      }

      const count = mode === "single"
        ? 1
        : mode === "pdf"
          ? options?.pdfGenerationCount || QUESTIONS_COUNT
          : QUESTIONS_COUNT;

      if (aiQuestionsRemaining < count) {
        toast({
          title: "Limite mensal insuficiente",
          description: `Você tem ${aiQuestionsRemaining} questão${aiQuestionsRemaining === 1 ? "" : "ões"} restante${aiQuestionsRemaining === 1 ? "" : "s"} neste mês. O limite renova em ${aiUsage.renewsAtLabel}.`,
          variant: "destructive",
        });
        return false;
      }

      const { data: generatedQuestions, error } = await supabase.functions.invoke("generate-question", {
        body: {
          content,
          contentType,
          count,
          mode,
          pdfOptions: {
            generationCount: options?.pdfGenerationCount || 10,
            questionStart: options?.pdfQuestionStart || 1,
            importBatchSize: options?.pdfImportBatchSize || 10,
          },
        },
      });

      if (error) throw error;

      const { questions: generatedQuestionList, summary, quota } = splitGeneratedResult(generatedQuestions);

      if (!Array.isArray(generatedQuestionList) || generatedQuestionList.length === 0) {
        throw new Error("A resposta gerada não contém dados válidos");
      }

      if (mode !== "pdf" && generatedQuestionList.length !== count) {
        throw new Error(`A IA retornou ${generatedQuestionList.length} questão${generatedQuestionList.length === 1 ? "" : "ões"}, mas o modo selecionado exige ${count}.`);
      }

      if (generatedQuestionList.length > aiQuestionsRemaining) {
        throw new Error(`A IA retornou ${generatedQuestionList.length} questões, mas você tem apenas ${aiQuestionsRemaining} restantes neste mês. O limite renova em ${aiUsage.renewsAtLabel}.`);
      }

      setProcessingStep(`Comparando ${generatedQuestionList.length} questões com o quiz atual...`);

      const { data: existingQuestions, error: existingError } = await supabase
        .from("questions")
        .select("statement, options")
        .eq("quiz_id", quizId);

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
        const metadata = [
          q.theme ? `Tema: ${q.theme}` : null,
          q.difficulty ? `Dificuldade: ${q.difficulty}` : null,
        ].filter(Boolean).join("\n");
        const explanation = [q.explanation || "", metadata].filter(Boolean).join("\n\n");

        return {
          quiz_id: quizId,
          statement: q.statement,
          options: q.options,
          correct_index: q.correct_index,
          explanation,
        };
      });

      const { error: saveError } = await supabase
        .from("questions")
        .insert(questionsToInsert);

      if (saveError) throw saveError;

      await updateAIQuestionsCreated(uniqueQuestions.length);

      // Quem conta é o servidor (reserva de 50/mês na Edge Function);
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

      toast({
        title: uniqueQuestions.length === 1 ? "Questão criada com sucesso" : `${uniqueQuestions.length} questões criadas com sucesso`,
        description: isAdmin
          ? mode === "pdf"
            ? `${summaryParts.join(" | ")}. Uso de IA ilimitado de administrador.`
            : `${uniqueQuestions.length === 1 ? "A questão foi adicionada" : "As questões foram adicionadas"} ao quiz. Uso de IA ilimitado de administrador.`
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
        description: error instanceof Error ? error.message : "Ocorreu um erro ao processar sua solicitação",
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
