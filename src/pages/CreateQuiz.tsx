import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Quiz, VisibilityOption } from "@/types";
import AddQuizModal from "@/components/QuizForms/AddQuizModal";
import ErrorBoundary from "@/components/ErrorBoundary";
import AIQuestionModal, {
  type AIContentType,
  type AIGenerateOptions,
  type AIQuestionMode,
} from "@/components/CreateWithAI/AIQuestionModal";
import { useAIQuestion } from "@/components/CreateWithAI/useAIQuestion";

// Criar quiz novo é direto com IA: abre a tela da IA (1 questão, 10
// questões ou PDF), sem formulário manual de título/faculdade/ano/
// descrição/visibilidade. Nome e matéria são opcionais, na mesma tela.
// O formulário manual ficou só para editar um quiz que já existe.
const CreateQuiz = () => {
  const [isModalOpen, setIsModalOpen] = useState(true);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { toast } = useToast();
  const { quizId } = useParams<{ quizId: string }>();
  const isNewQuiz = !quizId;
  const [editingQuiz, setEditingQuiz] = useState<Quiz | null>(null);
  const [isLoadingQuiz, setIsLoadingQuiz] = useState(!!quizId);
  const [isCreatingQuiz, setIsCreatingQuiz] = useState(false);
  const { isLoading: isGenerating, processingStep, createQuestionWithAI } =
    useAIQuestion({ quizId: "", onSuccess: () => {} });

  useEffect(() => {
    const fetchQuiz = async () => {
      if (quizId) {
        try {
          const { data, error } = await supabase
            .from("quizzes")
            .select("*")
            .eq("id", quizId)
            .single();

          if (error) throw error;

          setEditingQuiz({
            ...data,
            color: "bg-gray-50",
            visibility: (data.visibility === "public" ? "public" : "private") as VisibilityOption
          } as Quiz);
        } catch (error) {
          console.error("Erro ao carregar quiz para edição:", error);
          toast({
            title: "Erro",
            description: "Não foi possível carregar os dados do quiz.",
            variant: "destructive",
          });
          navigate("/quizzes");
        } finally {
          setIsLoadingQuiz(false);
        }
      } else {
        setIsLoadingQuiz(false);
      }
    };

    fetchQuiz();
  }, [quizId, navigate, toast]);

  // Criar com IA é grátis para aluno logado. O teto mensal fica no
  // servidor, sem anunciar quantidade; Premium libera mais IA.

  const handleSaveQuiz = async (quizData: Omit<Quiz, "id" | "user_id" | "created_at">) => {
    try {
      if (!user) {
        toast({
          title: "Erro",
          description: "Você precisa estar logado para criar um quiz.",
          variant: "destructive",
        });
        navigate("/login");
        return;
      }

      if (!editingQuiz) return;

      const result = await supabase
        .from("quizzes")
        .update(quizData)
        .eq("id", editingQuiz.id)
        .select("*")
        .single();

      if (result.error) throw result.error;

      toast({
        title: "Quiz atualizado com sucesso!",
        description: "",
      });

      navigate(`/quiz/${result.data.id}`);
    } catch (error) {
      console.error("Erro ao salvar quiz:", error);
      toast({
        title: "Erro ao atualizar quiz",
        description: "Ocorreu um erro ao salvar o quiz. Tente novamente.",
        variant: "destructive",
      });
    }
  };

  const handleGenerateNewQuiz = async (
    content: string,
    contentType: AIContentType,
    mode: AIQuestionMode,
    options?: AIGenerateOptions
  ): Promise<boolean> => {
    if (!user) {
      toast({
        title: "Erro",
        description: "Você precisa estar logado para criar um quiz.",
        variant: "destructive",
      });
      navigate("/login");
      return false;
    }

    const subject = options?.quizSubject?.trim() || "";
    const contentTitle = contentType === "text"
      ? content.replace(/\s+/g, " ").trim().slice(0, 60).trim()
      : "";
    const title =
      options?.quizTitle?.trim() ||
      (subject ? `Prova de ${subject}` : "") ||
      contentTitle ||
      "Quiz com IA";

    setIsCreatingQuiz(true);
    let newQuizId: string | null = null;
    try {
      const { data, error } = await supabase
        .from("quizzes")
        .insert({
          title,
          color: "bg-gray-50",
          visibility: "private",
          course: subject || title,
          share_code: null,
          user_id: user.id,
        })
        .select("id")
        .single();

      if (error) throw error;
      newQuizId = data.id;
    } catch (error) {
      console.error("Erro ao criar quiz:", error);
      toast({
        title: "Erro ao criar quiz",
        description: "Ocorreu um erro ao criar o quiz. Tente novamente.",
        variant: "destructive",
      });
      return false;
    } finally {
      setIsCreatingQuiz(false);
    }

    const success = await createQuestionWithAI(content, contentType, mode, options, newQuizId);

    if (!success) {
      // IA não gerou: apaga o quiz vazio para não poluir Meus quizzes
      // nem contar IA à toa (o servidor devolve a reserva).
      const { count } = await supabase
        .from("questions")
        .select("id", { count: "exact", head: true })
        .eq("quiz_id", newQuizId);
      if (!count) {
        await supabase.from("quizzes").delete().eq("id", newQuizId);
      }
      return false;
    }

    toast({
      title: "Quiz criado com sucesso!",
      description: "As questões já estão prontas para responder.",
    });
    navigate(`/quiz/${newQuizId}`);
    return true;
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    navigate("/quizzes");
  };

  if (isLoadingQuiz) {
    return <div className="container py-8" aria-label="Carregando" />;
  }

  return (
    <div className="container py-8">
      <ErrorBoundary>
        {isNewQuiz ? (
          <AIQuestionModal
            variant="newQuiz"
            maxPdfGenerationCount={30}
            isOpen={isModalOpen}
            onClose={handleCloseModal}
            isLoading={isGenerating || isCreatingQuiz}
            processingStep={isCreatingQuiz ? "Criando seu quiz..." : processingStep}
            onGenerate={handleGenerateNewQuiz}
          />
        ) : (
          <AddQuizModal
            isOpen={isModalOpen}
            onClose={handleCloseModal}
            onSave={handleSaveQuiz}
            quiz={editingQuiz}
          />
        )}
      </ErrorBoundary>
    </div>
  );
};

export default CreateQuiz;
