import { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { useNavigate, useSearchParams } from "react-router-dom";
import ExploreFilters, { FilterValues } from "@/components/Explore/ExploreFilters";
import QuizzesGrid from "@/components/Explore/QuizzesGrid";
import QuizExploreCard from "@/components/Explore/QuizExploreCard";
import { useExploreQuizzes } from "@/components/Explore/useExploreQuizzes";
import { useRecommendations } from "@/hooks/useRecommendations";
import { useToast } from "@/hooks/use-toast";
import { Crown, Database, FileUp, FileText, HelpCircle, NotebookText, Star, Users } from "lucide-react";
import ActivitiesTab from "@/components/Community/ActivitiesTab";
import { Specialist, fetchSpecialists } from "@/components/Community/communityApi";
import QuestionsTab from "@/components/Community/QuestionsTab";
import QuestionBankTab from "@/components/QuestionBank/QuestionBankTab";
import ExamSubmissionTab from "@/components/QuestionBank/ExamSubmissionTab";
import OrientationBanner from "@/components/OrientationBanner";
import LoginInviteDialog from "@/components/Community/LoginInviteDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const Explore = () => {
  const { user, loading: authLoading, isPro, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [loginInvite, setLoginInvite] = useState<string | null>(null);
  const [examSubmissionOpen, setExamSubmissionOpen] = useState(false);
  const tabParam = searchParams.get("aba");
  // Visitante sem login cai direto nas perguntas e respostas, que são a
  // leitura pública. Provas e Atividades continuam pedindo login e Premium.
  // Banco de questões OFF para aluno por enquanto (acervo pequeno e
  // etiquetas em curadoria). Só admin/editor vê a aba; o banco segue
  // por trás e o painel /admin/banco-questoes continua aberto à equipe.
  const showQuestionBank = isAdmin;
  const activeTab =
    tabParam === "atividades" || tabParam === "perguntas" || (tabParam === "banco" && showQuestionBank)
      ? tabParam
      : !authLoading && !user
        ? "perguntas"
        : "provas";
  const visitorBlockedTab = !authLoading && !user && activeTab !== "perguntas";
  const setActiveTab = (tab: string) => {
    setSearchParams(tab === "provas" ? {} : { aba: tab }, { replace: true });
  };
  const openExamSubmission = () => {
    if (!user) {
      setLoginInvite("mandar questão");
      return;
    }
    setExamSubmissionOpen(true);
  };

  // Link antigo da aba e link novo abrem a mesma janela, sem trocar de
  // página. O envio continua caindo na fila de aprovação da equipe.
  useEffect(() => {
    if (authLoading) return;
    if (tabParam !== "mandar-prova" && tabParam !== "mandar-questao") return;
    if (user) {
      setExamSubmissionOpen(true);
    } else {
      setLoginInvite("mandar questão");
    }
    setSearchParams({}, { replace: true });
  }, [authLoading, setSearchParams, tabParam, user]);
  const { toast } = useToast();

  const [filters, setFilters] = useState<FilterValues>({
    search: "",
    faculty: "",
    courseYear: "",
    course: "",
    areaOfInterest: "",
    subareaOfInterest: "",
  });

  const [showRecommendations, setShowRecommendations] = useState(true);
  const [specialists, setSpecialists] = useState<Specialist[]>([]);

  useEffect(() => {
    fetchSpecialists().then(setSpecialists);
  }, []);

  const {
    quizzes,
    filteredQuizzes,
    loading,
    faculties,
    courseYears,
    courses,
    applyFilters,
    clearFilters,
    setFilteredQuizzes,
    refetch
  } = useExploreQuizzes();

  const {
    recommendedQuizzes,
    loading: recommendationsLoading,
    hasInterestAreas,
    getAreaName,
    getAreaColor,
    getAreaIcon
  } = useRecommendations();

  // Permitir acesso para todos os usuários, mas com limitações para gratuitos

  const handleFilterChange = (newFilters: FilterValues) => {
    setFilters(newFilters);
    applyFilters(newFilters);
  };

  const handleClearFilters = () => {
    const clearedFilters = clearFilters();
    setFilters(clearedFilters);
    setFilteredQuizzes(quizzes);
  };

  const handleQuizClick = (quizId: string) => {
    // Rastrear acesso ao quiz
    import('@/hooks/useQuizAccessTracking').then(({ useQuizAccessTracking }) => {
      const { trackQuizAccess } = useQuizAccessTracking();
      trackQuizAccess(quizId);
    });
    
    navigate(`/quiz/${quizId}`);
  };

  // Mostrar todos os quizzes para todos os usuários
  const displayedQuizzes = filteredQuizzes;

  return (
    <div className="container py-8 sm:py-12">
      <OrientationBanner />

      <header className="mb-8">
        <span className="mb-3 inline-flex items-center gap-2 rounded-full bg-green-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-green-700">
          <Users className="h-3.5 w-3.5" /> Comunidade
        </span>
        <h1 className="page-title">Comunidade Passei Fácil</h1>
        <p className="page-subtitle mt-2 max-w-2xl">
          Provas e atividades da sua faculdade para assinantes Premium, e perguntas e
          respostas gratuitas entre alunos.
          {activeTab === "provas" && !loading && (
            <span className="font-semibold text-[#0B1F3A]">
              {" "}{displayedQuizzes.length} {displayedQuizzes.length === 1 ? "quiz encontrado" : "quizzes encontrados"}.
            </span>
          )}
        </p>
      </header>

      {/* Abas da Comunidade */}
      <div className="mb-6 flex flex-wrap gap-2" role="tablist" aria-label="Seções da Comunidade">
        {[
          { id: "provas", label: "Provas", icon: NotebookText, premium: true },
          { id: "atividades", label: "Atividades", icon: FileText, premium: true },
          { id: "perguntas", label: "Perguntas e respostas", icon: HelpCircle, premium: false },
          ...(showQuestionBank ? [{ id: "banco", label: "Banco de questões", icon: Database, premium: true }] : []),
          { id: "mandar-questao", label: "Mandar questão", icon: FileUp, premium: false },
        ].map(({ id, label, icon: Icon, premium }) => (
          <button
            key={id}
            type="button"
            role={id === "mandar-questao" ? undefined : "tab"}
            aria-selected={id === "mandar-questao" ? undefined : activeTab === id}
            aria-haspopup={id === "mandar-questao" ? "dialog" : undefined}
            onClick={() =>
              id === "mandar-questao" ? openExamSubmission() : setActiveTab(id)
            }
            className={`inline-flex h-12 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-all sm:text-base ${
              activeTab === id
                ? "bg-[#0B1F3A] text-white shadow-[0_10px_24px_rgba(11,31,58,0.25)]"
                : "border border-slate-200 bg-white text-[#0B1F3A] shadow-[0_2px_8px_rgba(11,31,58,0.05)] hover:border-green-300 hover:text-green-700"
            }`}
          >
            <Icon className="h-5 w-5" />
            {label}
            {premium ? (
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${activeTab === id ? "bg-amber-400 text-[#0B1F3A]" : "bg-amber-100 text-amber-700"}`}>
                <Crown className="h-3 w-3" /> Premium
              </span>
            ) : (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${activeTab === id ? "bg-green-500 text-white" : "bg-green-100 text-green-700"}`}>
                Grátis
              </span>
            )}
          </button>
        ))}
      </div>

      {visitorBlockedTab && (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <Crown className="h-7 w-7" />
          </span>
          <h3 className="font-display text-xl font-extrabold text-[#0B1F3A]">
            {activeTab === "provas" ? "Provas são para assinantes" : activeTab === "banco" ? "Banco de questões é para assinantes" : "Atividades são para assinantes"}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
            Entre na sua conta para acessar {activeTab === "provas" ? "as provas" : activeTab === "banco" ? "o banco de questões" : "as atividades"} da
            Comunidade. As perguntas e respostas você lê de graça, sem conta, na aba ao lado.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button
              onClick={() =>
                setLoginInvite(activeTab === "provas" ? "ver as provas" : activeTab === "banco" ? "ver o banco de questões" : "ver as atividades")
              }
              className="rounded-full bg-green-600 px-6 font-bold text-white hover:bg-green-700"
            >
              Entrar ou criar conta
            </Button>
            <Button
              variant="outline"
              onClick={() => setActiveTab("perguntas")}
              className="rounded-full font-bold text-[#0B1F3A]"
            >
              Ler perguntas e respostas
            </Button>
          </div>
        </div>
      )}

      {!visitorBlockedTab && activeTab === "atividades" && <ActivitiesTab />}
      {activeTab === "perguntas" && <QuestionsTab />}
      {!visitorBlockedTab && activeTab === "banco" && <QuestionBankTab />}

      {!visitorBlockedTab && activeTab === "provas" && (
      <div className="space-y-6">
        {/* Seção de Recomendações */}
        {hasInterestAreas && showRecommendations && (
          <Card className="border-green-200/70 bg-gradient-to-r from-green-50 to-emerald-50">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-green-600 text-white"><Star className="h-4 w-4 fill-current" /></span>
                  <CardTitle className="text-lg">Recomendados para Você</CardTitle>
                </div>
                <button
                  onClick={() => setShowRecommendations(false)}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-white hover:text-slate-700" aria-label="Ocultar recomendações"
                >
                  ×
                </button>
              </div>
              <CardDescription>
                Quizzes que combinam com as suas áreas de interesse
              </CardDescription>
            </CardHeader>
            <CardContent>
              {recommendationsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-[3px] border-green-100 border-t-green-600"></div>
                </div>
              ) : recommendedQuizzes.length > 0 ? (
                <div className="grid gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {recommendedQuizzes.map((quiz) => (
                    <QuizExploreCard 
                      key={quiz.id} 
                      quiz={quiz} 
                      onQuizClick={handleQuizClick}
                      specialists={specialists}
                      onModerated={refetch}
                    />
                  ))}
                </div>
              ) : (
                <div className="text-center py-8 text-gray-500">
                  <Star className="h-12 w-12 mx-auto mb-4 text-gray-300" />
                  <p className="text-sm">Nenhum quiz encontrado que corresponda às suas áreas de interesse</p>
                  <p className="text-xs text-gray-400 mt-1">
                    Verifique se há quizzes com CURSO/MATERIA similar às suas áreas de interesse
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <ExploreFilters
          filters={filters}
          faculties={faculties}
          courseYears={courseYears}
          courses={courses}
          onFilterChange={handleFilterChange}
          onClearFilters={handleClearFilters}
        />

        <QuizzesGrid
          quizzes={displayedQuizzes}
          loading={loading}
          onQuizClick={handleQuizClick}
          specialists={specialists}
          onModerated={refetch}
        />
      </div>
      )}

      <Dialog open={examSubmissionOpen} onOpenChange={setExamSubmissionOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto rounded-[2rem] p-0 sm:max-w-3xl">
          <DialogHeader className="px-5 pt-6 text-left sm:px-7">
            <DialogTitle className="flex items-center gap-2 font-display text-2xl font-extrabold text-[#0B1F3A]">
              <FileUp className="h-6 w-6 text-green-700" /> Mandar questão
            </DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-slate-600">
              Envie foto ou PDF da questão. Ela cai na fila de aprovação e só
              entra no banco depois que a equipe conferir.
            </DialogDescription>
          </DialogHeader>
          <div className="px-5 pb-6 sm:px-7">
            <ExamSubmissionTab inModal />
          </div>
        </DialogContent>
      </Dialog>

      <LoginInviteDialog action={loginInvite} onClose={() => setLoginInvite(null)} />
    </div>
  );
};

export default Explore;
