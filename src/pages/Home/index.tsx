import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Quiz, VisibilityOption } from "@/types";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PlusCircle } from "lucide-react";
import QuizCard from "@/components/QuizCard";

import ProfileIncompleteAlert from "@/components/ProfileIncompleteAlert";
import FreePlanLimits from "@/components/FreePlanLimits";
import { HomePageHeader } from "./HomePageHeader";
import { ImportCodeDialog } from "@/components/Share/ImportCodeDialog";
import { QuizGrid } from "./QuizGrid";
import OrientationBanner from "@/components/OrientationBanner";
import { useToast } from "@/hooks/use-toast";
import { useFreePlanLimits } from "@/hooks/useFreePlanLimits";

const Home = () => {
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [loading, setLoading] = useState(true);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const { user, isPro } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const {
    createdQuizzesCount,
    canCreateQuiz,
    getRemainingCreatedQuizzes,
    showUpgradeToast,
    refreshCounts,
    limits
  } = useFreePlanLimits();

  useEffect(() => {
    if (!user) {
      navigate("/login");
      return;
    }

    fetchQuizzes();
  }, [user]);

  const fetchQuizzes = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("quizzes")
        .select("*")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Erro ao buscar quizzes:", error);
        return;
      }

      // Buscar nome do usuário atual
      const { data: profile } = await supabase
        .from("profiles")
        .select("name")
        .eq("id", user!.id)
        .single();

      const userName = profile?.name || "Você";

      // Definir cor padrão para todos os quizzes e adicionar nome do criador
      const parsedQuizzes: Quiz[] = (data || []).map(quiz => {
        console.log("Quiz carregado:", quiz); // Debug: verificar campos
        return {
          ...quiz,
          color: "bg-gray-50", // Cor padrão fixa
          // Ensure visibility is either "public" or "private" (if not, default to "private")
          visibility: (quiz.visibility === "public" ? "public" : "private") as VisibilityOption,
          // Adicionar campo createdBy para compatibilidade com o modal
          createdBy: userName
        };
      });
      
      setQuizzes(parsedQuizzes);
      refreshCounts();
    } finally {
      setLoading(false);
    }
  };

  const handleCreateQuiz = () => {
    if (!canCreateQuiz()) {
      showUpgradeToast("create");
      navigate("/subscription");
      return;
    }
    navigate("/quizzes/new");
  };

  const handleDeleteQuiz = async (id: string) => {
    try {
      const { error } = await supabase
        .from("quizzes")
        .delete()
        .eq("id", id);
      
      if (error) throw error;
      
      // Update local state by filtering out the deleted quiz
      setQuizzes(quizzes.filter(quiz => quiz.id !== id));
      refreshCounts();
      toast({
        title: "Quiz excluído",
        description: "Quiz excluído com sucesso!",
      });
    } catch (error) {
      console.error("Error deleting quiz:", error);
      toast({
        title: "Erro ao excluir",
        description: "Não foi possível excluir este quiz.",
        variant: "destructive",
      });
    }
  };

  const handleEditQuiz = (quiz: Quiz) => {
    // Navigate to edit page or open edit modal
    navigate(`/quizzes/${quiz.id}/edit`);
  };



  const handleToggleVisibility = async (quiz: Quiz, newVisibility: VisibilityOption) => {
    try {
      const { error } = await supabase
        .from("quizzes")
        .update({ visibility: newVisibility })
        .eq("id", quiz.id);

      if (error) throw error;
      
      // Update the local state to reflect the change
      setQuizzes(quizzes.map(q => 
        q.id === quiz.id ? { ...q, visibility: newVisibility } : q
      ));
      
      toast({
        title: "Visibilidade alterada",
        description: `Quiz agora é ${newVisibility === 'public' ? 'público' : 'privado'}.`,
      });
    } catch (error) {
      console.error("Error toggling visibility:", error);
      toast({
        title: "Erro ao alterar visibilidade",
        description: "Não foi possível alterar a visibilidade deste quiz.",
        variant: "destructive",
      });
    }
  };

  const handleStartQuiz = (quizId: string) => {
    // Navegar para a página do quiz para iniciar
    navigate(`/quiz/${quizId}`);
  };

  const handleOpenImportDialog = () => {
    setIsImportDialogOpen(true);
  };

  const handleCloseImportDialog = () => {
    setIsImportDialogOpen(false);
  };

  const handleImportSuccess = () => {
    fetchQuizzes();
  };

  return (
    <div className="container py-8 sm:py-12">
      <OrientationBanner />

      <ProfileIncompleteAlert />
      
      {/* Mostrar botão de Upgrade para usuários gratuitos */}
      {/* BOTÃO MOVIDO PARA HOMEPAGEHEADER */}
      {/* {!isPro() && (
        <div className="mb-6 flex justify-center">
          <Button 
            onClick={() => navigate("/subscription")}
            className="bg-green-600 hover:bg-green-700 text-white"
          >
            Upgrade para Premium
          </Button>
        </div>
      )} */}
      
      <HomePageHeader 
        onOpenCreateQuiz={handleCreateQuiz}
        onOpenImportDialog={handleOpenImportDialog}
      />

      {loading ? (
        <div className="mt-6 grid gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label="Carregando seus quizzes">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="animate-pulse overflow-hidden rounded-3xl border border-slate-200/70 bg-white">
              <div className="h-2 bg-slate-200" />
              <div className="space-y-3 p-5">
                <div className="h-11 w-11 rounded-2xl bg-slate-200" />
                <div className="h-5 w-4/5 rounded-full bg-slate-200" />
                <div className="h-4 w-3/5 rounded-full bg-slate-100" />
                <div className="h-11 w-full rounded-full bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : quizzes.length === 0 ? (
        <Card className="mt-6 rounded-[2rem] border-2 border-dashed border-green-300 bg-white shadow-none">
          <CardHeader>
            <CardTitle className="font-display text-2xl font-extrabold text-[#0B1F3A]">
              Nenhum Quiz Criado
            </CardTitle>
            <CardDescription>
              Comece a criar seus quizzes agora mesmo!
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <p className="text-gray-500">
              Crie quizzes personalizados e compartilhe com seus amigos e
              alunos.
            </p>
            <Button 
              onClick={handleCreateQuiz} 
              className="h-12 w-full rounded-full px-7 font-bold sm:w-auto"
              disabled={!canCreateQuiz()}
            >
              <PlusCircle className="mr-2 h-4 w-4" />
              Criar Primeiro Quiz
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="mt-6">
          <QuizGrid
            quizzes={quizzes}
            onOpenCreateQuiz={handleCreateQuiz}
            onDeleteQuiz={handleDeleteQuiz}
            onEditQuiz={handleEditQuiz}
            onToggleVisibility={handleToggleVisibility}
            onStartQuiz={handleStartQuiz}
          />
        </div>
      )}

      <ImportCodeDialog 
        isOpen={isImportDialogOpen}
        onClose={handleCloseImportDialog}
        onSuccess={handleImportSuccess}
      />
    </div>
  );
};

export default Home;
