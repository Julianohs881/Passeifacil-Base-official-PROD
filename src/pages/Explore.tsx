import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/context/AuthContext";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import ExploreFilters, { FilterValues } from "@/components/Explore/ExploreFilters";
import QuizzesGrid from "@/components/Explore/QuizzesGrid";
import QuizExploreCard from "@/components/Explore/QuizExploreCard";
import { useExploreQuizzes } from "@/components/Explore/useExploreQuizzes";
import { useRecommendations } from "@/hooks/useRecommendations";
import { useToast } from "@/hooks/use-toast";
import { Crown, Database, FileUp, HelpCircle, NotebookText, Star } from "lucide-react";
import ActivitiesTab from "@/components/Community/ActivitiesTab";
import { Specialist, fetchSpecialists } from "@/components/Community/communityApi";
import QuestionsTab from "@/components/Community/QuestionsTab";
import QuestionBankTab from "@/components/QuestionBank/QuestionBankTab";
import ExamSubmissionTab from "@/components/QuestionBank/ExamSubmissionTab";
import OrientationBanner from "@/components/OrientationBanner";
import PasseiCharacter from "@/components/PasseiCharacters";
import LoginInviteDialog from "@/components/Community/LoginInviteDialog";
import { BarrinhaTamanho, ehListaCards, useTamanhoCards } from "@/components/BarrinhaTamanho";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const Explore = () => {
  const { user, loading: authLoading, isPro, isAdmin, userProfile, updateUserProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const arquivoInicial = (location.state as { arquivo?: { name: string; type: string; dataUrl: string } } | null)?.arquivo;
  const [searchParams, setSearchParams] = useSearchParams();
  const [loginInvite, setLoginInvite] = useState<string | null>(null);
  // Mesma barrinha de Meus Quizzes: Comunidade e Perguntas
  // acompanham o tamanho escolhido e salvam a preferência.
  const [tamanho, setTamanho] = useTamanhoCards();
  const lista = ehListaCards(tamanho);
  const [examSubmissionOpen, setExamSubmissionOpen] = useState(false);
  const tabParam = searchParams.get("aba");
  // Visitante sem login cai direto nas perguntas e respostas, que são a
  // leitura pública. Provas e Atividades continuam pedindo login e Premium.
  // Banco de questões OFF para aluno por enquanto (acervo pequeno e
  // etiquetas em curadoria). Só admin/editor vê a aba; o banco segue
  // por trás e o painel /admin/banco-questoes continua aberto à equipe.
  const showQuestionBank = isAdmin;
  // Perguntas na frente para todo mundo: a Comunidade é a turma
  // estudando junto, e prova pronta é uma função dentro dela.
  const activeTab =
    tabParam === "atividades" || tabParam === "provas" || (tabParam === "banco" && showQuestionBank)
      ? tabParam
      : "perguntas";
  const visitorBlockedTab = !authLoading && !user && activeTab !== "perguntas";
  const setActiveTab = (tab: string) => {
    setSearchParams(tab === "perguntas" ? {} : { aba: tab }, { replace: true });
  };
  const openExamSubmission = () => {
    if (!user) {
      setLoginInvite("mandar prova");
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
      setLoginInvite("mandar prova");
    }
    setSearchParams({}, { replace: true });
  }, [authLoading, setSearchParams, tabParam, user]);
  const { toast } = useToast();

  const [filters, setFilters] = useState<FilterValues>({
    search: "",
    faculty: "all-faculties",
    courseYear: "all-years",
    course: "all-courses",
    subject: "all-subjects",
    areaOfInterest: "all-areas",
    subareaOfInterest: "all-subareas",
  });
  const filtroDoPerfil = useRef(false);
  const [perguntaTurma, setPerguntaTurma] = useState(false);
  const [faculdadeNova, setFaculdadeNova] = useState("");
  const [cursoNovo, setCursoNovo] = useState("");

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
    subjects,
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

  // Abre filtrado pela faculdade e curso do aluno. Quem pulou no
  // cadastro recebe a pergunta uma vez, sem encher.
  useEffect(() => {
    if (!user || !userProfile || filtroDoPerfil.current) return;
    filtroDoPerfil.current = true;
    const faculty = (userProfile.university || "").trim();
    const course = (userProfile.course || "").trim();
    if (faculty || course) {
      const iniciais: FilterValues = {
        search: "",
        faculty: faculty || "all-faculties",
        courseYear: "all-years",
        course: course || "all-courses",
        subject: "all-subjects",
        areaOfInterest: "all-areas",
        subareaOfInterest: "all-subareas",
      };
      setFilters(iniciais);
      applyFilters(iniciais);
    } else {
      try {
        if (!localStorage.getItem(`pf_comunidade_turma_${user.id}`)) setPerguntaTurma(true);
      } catch { /* segue sem perguntar */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, userProfile?.university, userProfile?.course]);

  const fecharPerguntaTurma = () => {
    setPerguntaTurma(false);
    try { if (user) localStorage.setItem(`pf_comunidade_turma_${user.id}`, "1"); } catch { /* segue */ }
  };

  const salvarTurma = async () => {
    if (!user) return;
    const faculty = faculdadeNova.trim();
    const course = cursoNovo.trim();
    if (faculty || course) {
      await supabase.from("profiles").update({
        university: faculty || null,
        course: course || null,
      }).eq("id", user.id);
      const novos = { ...filters, faculty: faculty || "all-faculties", course: course || "all-courses" };
      setFilters(novos);
      applyFilters(novos);
      void updateUserProfile();
    }
    fecharPerguntaTurma();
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
    <div className="pf-quiz-list-page container py-2 sm:py-8">
     <div style={{ zoom: tamanho / 100 }}>
      <OrientationBanner />

      <header className="mb-2 grid grid-cols-[minmax(0,1fr)_4rem] items-center gap-2 sm:mb-5 sm:grid-cols-[minmax(0,1fr)_5rem] sm:gap-4">
        <div className="min-w-0">
          <h1 className="pf-type-display whitespace-nowrap text-[2.15rem] leading-none text-[#58cc02] sm:text-6xl">Comunidade</h1>
          <p className="pf-type-body mt-1 pr-14 text-sm leading-snug text-[#777] sm:mt-3 sm:max-w-2xl sm:pr-0 sm:text-lg">
            <span className="hidden sm:inline">Perguntas e respostas gratuitas entre alunos, e as provas da sua turma para assinantes Premium.</span>
            <span className="sm:hidden">Dúvidas entre alunos e provas da turma.</span>
            {activeTab === "provas" && !loading && (
              <span className="mt-0.5 block font-extrabold text-[#4b4b4b] sm:mt-0 sm:inline">
                {" "}{displayedQuizzes.length} {displayedQuizzes.length === 1 ? "quiz" : "quizzes"}.
              </span>
            )}
          </p>
        </div>
        <div className="relative h-16 w-16 justify-self-end sm:h-20 sm:w-20" aria-hidden="true">
          <PasseiCharacter
            pose="bust"
            variant="community"
            bodyColor="#ff6b9d"
            backgroundColor="#ffe5ec"
            hairColor="#2d1b4e"
            skinColor="#8d5524"
            className="h-full w-full drop-shadow-[0_4px_0_rgba(255,107,157,0.28)]"
            label=""
          />
          <span className="absolute -left-20 -top-1 z-20 w-20 rounded-2xl rounded-br-md border border-purple-200 bg-white px-2 py-1.5 text-[10px] font-extrabold leading-tight text-[#4b4b4b] shadow-[0_3px_0_#e9d5ff] sm:-left-32 sm:top-2 sm:w-28 sm:px-2.5 sm:text-xs">
            Com Passei Fácil, você passa fácil
          </span>
        </div>
      </header>

      {/* Abas da Comunidade */}
      <div className="-mx-4 mb-2 flex flex-nowrap gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:mb-5 sm:flex-wrap sm:gap-2 sm:overflow-visible sm:px-0 sm:pb-0" role="tablist" aria-label="Seções da Comunidade">
        {[
          { id: "perguntas", label: "Perguntas", icon: HelpCircle, premium: false },
          { id: "provas", label: "Provas", icon: NotebookText, premium: true },
          { id: "mandar-questao", label: "Mandar prova", icon: FileUp, premium: false },
          ...(showQuestionBank ? [{ id: "banco", label: "Banco", icon: Database, premium: true }] : []),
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
            className={`inline-flex h-11 items-center justify-center gap-1 rounded-2xl px-1 text-[12px] font-extrabold leading-tight transition-all sm:h-12 sm:flex-none sm:gap-2 sm:whitespace-nowrap sm:px-5 sm:text-base ${
              id === "banco" ? "shrink-0" : "min-w-0 flex-1 basis-0"
            } ${
              activeTab === id
                ? "border-2 border-[#58cc02] bg-[#d7ffb8] text-[#2f6b00] shadow-[0_4px_0_#b8e986]"
                : "border-2 border-[#e5e5e5] bg-white text-[#777] shadow-[0_4px_0_#e5e5e5] hover:bg-[#f7f7f7] hover:text-[#4b4b4b]"
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0 sm:h-5 sm:w-5" />
            <span className={`min-w-0 text-center ${id === "mandar-questao" ? "leading-[1.05]" : "whitespace-nowrap"}`}>{label}</span>
            {premium ? (
              <span title="Premium" aria-label="Premium" className={`inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full sm:h-5 sm:w-5 ${activeTab === id ? "bg-amber-400 text-[#0B1F3A]" : "bg-amber-100 text-amber-700"}`}>
                <Crown className="h-3 w-3" />
              </span>
            ) : (
              <span className="sr-only">Grátis</span>
            )}
          </button>
        ))}
      </div>

      {perguntaTurma && user && (
        <div className="mb-3 rounded-3xl border-2 border-[#e5e5e5] bg-white p-4 shadow-[0_4px_0_#e5e5e5] sm:mb-5 sm:p-5">
          <p className="font-extrabold text-[#4b4b4b]">Qual é sua faculdade e seu curso?</p>
          <p className="mt-0.5 text-sm font-semibold text-[#777]">Assim a Comunidade já mostra as provas da sua turma, se tiver. Pode pular.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
            <Input value={faculdadeNova} onChange={(e) => setFaculdadeNova(e.target.value.slice(0, 120))} placeholder="Faculdade. Ex.: UniCesumar" list="faculdades-comunidade" className="h-11 rounded-2xl border-2 border-[#e5e5e5] font-semibold" />
            <datalist id="faculdades-comunidade">{["UniCesumar", "UEM", "PUC", "Unipar", "Fatecie"].map((f) => <option key={f} value={f} />)}</datalist>
            <Input value={cursoNovo} onChange={(e) => setCursoNovo(e.target.value.slice(0, 120))} placeholder="Curso. Ex.: Nutrição" list="cursos-comunidade" className="h-11 rounded-2xl border-2 border-[#e5e5e5] font-semibold" />
            <datalist id="cursos-comunidade">{["Nutrição", "Direito", "Medicina", "Enfermagem", "Psicologia", "Administração", "Engenharia", "Pedagogia"].map((c) => <option key={c} value={c} />)}</datalist>
            <Button onClick={salvarTurma} className="h-11 rounded-2xl bg-[#58cc02] font-extrabold text-white shadow-[0_4px_0_#46a302] hover:bg-[#61e002]">Salvar</Button>
            <Button variant="ghost" onClick={fecharPerguntaTurma} className="h-11 rounded-2xl font-extrabold text-[#777]">Pular</Button>
          </div>
        </div>
      )}

      {visitorBlockedTab && (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <Crown className="h-7 w-7" />
          </span>
          <h3 className="pf-type-card-title text-xl text-[#3c3c3c]">
            {activeTab === "provas" ? "Provas são para assinantes" : activeTab === "banco" ? "Banco de questões é para assinantes" : "Atividades são para assinantes"}
          </h3>
          <p className="mx-auto mt-2 max-w-md pf-type-body text-sm leading-relaxed text-[#777]">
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
      {activeTab === "perguntas" && <QuestionsTab lista={lista} />}
      {!visitorBlockedTab && activeTab === "banco" && <QuestionBankTab />}

      {!visitorBlockedTab && activeTab === "provas" && (
      <div className="space-y-3 sm:space-y-6">
        {/* Seção de Recomendações */}
        {hasInterestAreas && showRecommendations && filters.faculty === "all-faculties" && filters.course === "all-courses" && (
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
                <div className={lista ? "flex flex-col gap-2" : "grid gap-5 grid-cols-1 md:grid-cols-2 xl:grid-cols-3"}>
                  {recommendedQuizzes.map((quiz) => (
                    <QuizExploreCard 
                      key={quiz.id} 
                      quiz={quiz} 
                      onQuizClick={handleQuizClick}
                      specialists={specialists}
                      onModerated={refetch}
                      lista={lista}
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
          subjects={subjects}
          onFilterChange={handleFilterChange}
          onClearFilters={handleClearFilters}
        />

        {!loading && displayedQuizzes.length === 0 ? (
          <div className="rounded-3xl border-2 border-dashed border-[#b8e986] bg-[#f4ffe8] px-6 py-12 text-center">
            <h3 className="pf-type-card-title text-xl text-[#3c3c3c]">Sua turma ainda não chegou aqui</h3>
            <p className="mx-auto mt-2 max-w-md pf-type-body text-[#777]">
              Manda a prova ou o material da sua matéria, vira quiz pra você estudar e ainda ajuda quem vem depois.
            </p>
            <p className="mx-auto mt-2 max-w-md text-sm font-bold text-[#46a302]">
              Prova aprovada rende pontos da Comunidade, e ponto vira acesso.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button onClick={openExamSubmission} className="rounded-full bg-[#58cc02] px-6 font-extrabold text-white shadow-[0_4px_0_#46a302] hover:bg-[#61e002]">
                Mandar prova ou material
              </Button>
              <Button variant="outline" onClick={handleClearFilters} className="rounded-full font-extrabold text-[#4b4b4b]">
                Ver todas as provas
              </Button>
            </div>
          </div>
        ) : (
          <QuizzesGrid
            quizzes={displayedQuizzes}
            loading={loading}
            onQuizClick={handleQuizClick}
            specialists={specialists}
            onModerated={refetch}
            lista={lista}
          />
        )}
      </div>
      )}

     </div>

      {/* Respiro para a barrinha flutuante não cobrir o fim da página */}
      <div className="h-28" aria-hidden="true" />
      <BarrinhaTamanho
        tamanho={tamanho}
        onChange={setTamanho}
        rotulo="Tamanho da Comunidade e das Perguntas: arraste para deixar no tamanho que quiser. No mínimo vira lista"
      />

      <Dialog open={examSubmissionOpen} onOpenChange={setExamSubmissionOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto rounded-[2rem] p-0 sm:max-w-3xl">
          <DialogHeader className="px-5 pt-6 text-left sm:px-7">
            <DialogTitle className="flex items-center gap-2 font-display text-2xl font-black lowercase text-[#58cc02]">
              <FileUp className="h-6 w-6 text-[#58cc02]" /> mandar prova
            </DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-slate-600">
              Foto ou PDF vira treino para a turma.
            </DialogDescription>
          </DialogHeader>
          <div className="px-5 pb-6 sm:px-7">
            <ExamSubmissionTab inModal arquivoInicial={arquivoInicial} />
          </div>
        </DialogContent>
      </Dialog>

      <LoginInviteDialog action={loginInvite} onClose={() => setLoginInvite(null)} />
    </div>
  );
};

export default Explore;
