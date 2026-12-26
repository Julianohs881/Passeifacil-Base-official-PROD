import PasseiCoin from "@/components/Gamification/PasseiCoin";
import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Question } from "../types";
import { useAuth } from "@/context/AuthContext";
import { useQuiz } from "@/hooks/use-quiz.tsx";
import AddEditQuestionModal from "@/components/AddEditQuestionModal";
import SidebarQuestionList from "@/components/SidebarQuestionList";
import QuestionCard from "@/components/QuestionCard";
import NavBar from "@/components/NavBar";
import QuizHeader from "@/components/Quiz/QuizHeader";
import QuizFooter from "@/components/Quiz/QuizFooter";
import QuizEmptyState from "@/components/Quiz/QuizEmptyState";
import QuizResult from "@/components/Quiz/QuizResult";
import QuizAccessLimits from "@/components/Quiz/QuizAccessLimits";
import { ImportQuestionDialog } from "@/components/Share/ImportQuestionDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import AIUsageDisplay from "@/components/CreateWithAI/AIUsageDisplay";
import QuizTimerRanking from "@/components/Gamification/QuizTimerRanking";
import { quizPresenceSubjects, useDuelPresence } from "@/lib/duelPresence";
import { Copy, Link2, MessageCircle, Share2, Swords } from "lucide-react";
import { useDuelTrial } from "@/lib/useDuelTrial";
import { copyText, duelInviteText, shareOrCopyText, whatsappShareUrl } from "@/lib/shareLink";
import {
  cancelDuel,
  createOpenDuelChallenge,
  fetchMyOpenDuelChallenge,
  isOpenDuelDuplicateError,
  type DuelQuestionCount,
  type OpenDuelChallenge,
} from "@/lib/gamification";

// Remonta ao trocar de quiz ou de sessão de mais 25: o quiz novo
// abre limpo, em tela cheia, igual ao que estava respondendo.
const Quiz = () => {
  const { id, sessionId } = useParams<{ id: string; sessionId?: string }>();
  return (
    <QuizScreen
      key={`${id || ""}:${sessionId || "base"}`}
      id={id}
      sessionId={sessionId}
    />
  );
};

const QuizScreen = ({ id, sessionId }: { id?: string; sessionId?: string }) => {
  const navigate = useNavigate();
  const { user, userProfile, isPro, isAdmin } = useAuth();
  const { trial: duelTrial, refreshTrial: refreshDuelTrial } = useDuelTrial(user?.id);
  const hasPremiumAccess = Boolean(isPro() || isAdmin || duelTrial?.is_premium);
  const canPlayDuel = Boolean(hasPremiumAccess || duelTrial?.can_play);





  // Modal state for question management
  const [isAddQuestionModalOpen, setIsAddQuestionModalOpen] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<Question | undefined>(undefined);
  const [isImportQuestionDialogOpen, setIsImportQuestionDialogOpen] = useState(false);
  const [isPremiumWarningOpen, setIsPremiumWarningOpen] = useState(false);
  // Desafiar de dentro do quiz: convite aberto na mesma matéria,
  // cai na aba Desafios (e no mascotinho) para alguém aceitar.
  const [challengeOpen, setChallengeOpen] = useState(false);
  const [challengeCount, setChallengeCount] = useState<DuelQuestionCount>(10);
  const [challenging, setChallenging] = useState(false);
  const [challengeMsg, setChallengeMsg] = useState<string | null>(null);
  const [challengeError, setChallengeError] = useState<string | null>(null);
  // Um convite aberto por pessoa (vale 2h): enquanto o meu estiver
  // aguardando, o botão Desafiar vira Cancelar convite. Cancelar
  // devolve as 20 moedas e libera lançar outro na hora.
  const [myOpenChallenge, setMyOpenChallenge] = useState<OpenDuelChallenge | null>(null);
  const [cancellingChallenge, setCancellingChallenge] = useState(false);
  const [challengeShareMsg, setChallengeShareMsg] = useState<string | null>(null);
  // O botão flutuante fica fixo desde a abertura do quiz.
  // Responder nunca muda sozinho: só avança quando o aluno toca.
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const openedRef = useRef(false);
  const [showResumeNotice, setShowResumeNotice] = useState(false);
  // Chegou ao fim com questões acessíveis sem responder: primeiro
  // avisa quantas faltam, depois guia pelas que faltam até completar.
  const [showMissingNotice, setShowMissingNotice] = useState(false);
  const [timerFloatingActive, setTimerFloatingActive] = useState(false);
  // Cronômetro começa sozinho ao abrir o quiz. Refazer tudo ou
  // erros é uma rodada nova e reinicia o relógio sem apagar o
  // ranking antigo.
  const [timerRun, setTimerRun] = useState<{
    key: number;
    kind: "initial" | "retry-all" | "retry-errors";
  }>({ key: 0, kind: "initial" });
  const [missingReturnMode, setMissingReturnMode] = useState(false);
  // Segundo toque rápido no flutuante pode cair numa alternativa
  // da questão nova. Trava curta só na troca, sem paradinha para
  // quem lê e toca normal.
  const answerLockUntilRef = useRef(0);
  const lockAnswersBriefly = () => {
    answerLockUntilRef.current = Date.now() + 450;
  };
  
  // Use our custom hook to manage quiz state
  const {
    quiz,
    sessionMeta,
    isMoreSession,
    questions = [],
    loading,
    loadError,
    currentQuestionIndex,
    userAnswers,
    questionsStatus,
    showResult,
    quizResult,
    previousResult,
    isRetryMode,
    retryIncorrectOnly,
    answersLoaded,
    fetchQuestions,
    goToPreviousQuestion,
    goToNextQuestion,
    handleAddQuestion,
    handleUpdateQuestion,
    handleDeleteQuestion,
    handleAnswer,
    setCurrentQuestionIndex,
    calculateResult,
    finishQuiz,
    retryIncorrectQuestions,
    restartRetryIncorrectQuestions,
    retryAllQuestions,
    resetToNormalMode,
    findNextIncorrectQuestion,
    findPreviousIncorrectQuestion,
    // Limites de acesso
    isProUser,
    limitsReady,
    getAccessibleQuestionsCount,
    isQuestionAccessible,
    hasReachedLimit,
    getProgressInfo,
    getLimitMessage,
    getProgressMessage
  } = useQuiz(id, sessionId);

  // Presença para duelo: anuncia que está fazendo prova desta matéria,
  // para aparecer em Desafios só para quem selecionar a mesma matéria.
  useDuelPresence({
    userId: user?.id,
    name: userProfile?.name,
    subjects: quizPresenceSubjects(quiz),
    activity: "quiz",
    canPlay: canPlayDuel,
  });

  // Mantém o botão Desafiar/Cancelar certo: busca meu convite
  // aberto ao entrar e de tempos em tempos (expirou em 2h ou
  // alguém aceitou, o botão volta a ser Desafiar sozinho).
  useEffect(() => {
    if (!user) { setMyOpenChallenge(null); return; }
    let alive = true;
    const load = () => {
      fetchMyOpenDuelChallenge().then((mine) => {
        if (!alive) return;
        setMyOpenChallenge((prev) =>
          prev?.id === mine?.id && prev?.expires_at === mine?.expires_at ? prev : mine
        );
      });
    };
    load();
    const timer = window.setInterval(load, 8000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [user]);

  // Calcular variáveis derivadas
  const currentQuestion = questions[currentQuestionIndex];
  const isPublicQuiz = quiz?.visibility === "public";
  const isCreator = user && quiz ? user.id === quiz.user_id : false;
  const isPROUser = isPro() || isAdmin;
  const accessibleIndexes = questions
    .map((_, index) => index)
    .filter((index) => isCreator || isQuestionAccessible(index));
  const answeredAccessibleCount = accessibleIndexes.filter(
    (index) => userAnswers[questions[index].id] !== undefined
  ).length;
  const firstUnansweredIndex = accessibleIndexes.find(
    (index) => userAnswers[questions[index].id] === undefined
  );
  const missingCount = accessibleIndexes.filter(
    (index) => userAnswers[questions[index].id] === undefined
  ).length;
  const retryRemaining = retryIncorrectOnly ? missingCount : 0;
  const resumed = showResumeNotice && answeredAccessibleCount > 0 && missingCount > 0;
  // Só inicia cronômetro em quiz carregado, sem erro, com
  // respostas/limites prontos e alguma questão acessível.
  const timerReady = Boolean(
    id &&
    user &&
    quiz &&
    !loading &&
    !loadError &&
    answersLoaded &&
    limitsReady &&
    questions.length > 0 &&
    accessibleIndexes.length > 0 &&
    currentQuestion
  );

  const scrollQuizToTop = () => {
    window.requestAnimationFrame(() => {
      mainScrollRef.current?.scrollTo({ top: 0, behavior: "auto" });
      window.scrollTo({ top: 0, behavior: "auto" });
    });
  };

  // Trocar de questão ou abrir resultado sempre começa no topo,
  // sem cair no meio das alternativas da questão nova.
  useEffect(() => {
    scrollQuizToTop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentQuestionIndex, showResult]);

  // Ao reabrir: sem resposta volta para a primeira; parcial abre
  // na primeira que falta e avisa uma vez que está continuando.
  // Durante o fluxo e no refazer, essa faixa não reaparece.
  useEffect(() => {
    if (openedRef.current || !answersLoaded || !limitsReady || questions.length === 0) return;
    openedRef.current = true;
    if (showResult) return;
    // Recarregou no meio do refazer: retoma na questão que falta,
    // com aviso de continuando. Resultado só quando completar.
    if (retryIncorrectOnly || isRetryMode) {
      if (missingCount > 0) {
        setShowResumeNotice(true);
        const currentMissing =
          accessibleIndexes.includes(currentQuestionIndex) &&
          questions[currentQuestionIndex] &&
          userAnswers[questions[currentQuestionIndex].id] === undefined;
        if (!currentMissing && firstUnansweredIndex !== undefined) {
          setCurrentQuestionIndex(firstUnansweredIndex);
        }
      }
      return;
    }
    if (answeredAccessibleCount === 0) {
      if (currentQuestionIndex !== 0) setCurrentQuestionIndex(0);
      return;
    }
    if (missingCount > 0) {
      setShowResumeNotice(true);
      if (firstUnansweredIndex !== undefined && firstUnansweredIndex !== currentQuestionIndex) {
        setCurrentQuestionIndex(firstUnansweredIndex);
      }
    }
  }, [answersLoaded, limitsReady, questions, userAnswers, answeredAccessibleCount, missingCount, firstUnansweredIndex, currentQuestionIndex, showResult, retryIncorrectOnly, isRetryMode, setCurrentQuestionIndex]);

  const goToIndex = (index: number) => {
    setShowResumeNotice(false);
    lockAnswersBriefly();
    setCurrentQuestionIndex(index);
  };

  const handlePreviousManual = () => {
    setShowResumeNotice(false);
    lockAnswersBriefly();
    goToPreviousQuestion();
  };

  const handleNextManual = () => {
    setShowResumeNotice(false);
    lockAnswersBriefly();
    goToNextQuestion();
  };

  // Refazer de dentro da prova: mesma rodada nova do resultado,
  // sem precisar ir até o fim. Na revisão, recomeça só os erros.
  const handleRestartCurrentRound = () => {
    setShowResumeNotice(false);
    setShowMissingNotice(false);
    setMissingReturnMode(false);
    lockAnswersBriefly();
    if (retryIncorrectOnly) {
      setTimerRun((prev) => ({ key: prev.key + 1, kind: "retry-errors" }));
      restartRetryIncorrectQuestions();
    } else {
      setTimerRun((prev) => ({ key: prev.key + 1, kind: "retry-all" }));
      retryAllQuestions();
    }
    scrollQuizToTop();
  };

  const handleGoFirstUnanswered = () => {
    if (firstUnansweredIndex === undefined) return;
    setShowMissingNotice(true);
    setMissingReturnMode(true);
    goToIndex(firstUnansweredIndex);
  };

  // Alvo do flutuante fixo. Antes de responder, tocar pula para
  // a próxima e a questão fica em faltam X. Depois de responder,
  // o mesmo botão leva adiante. Bloqueada Premium não conta falta:
  // missingCount só olha questões acessíveis.
  const currentAnswered =
    !!questions[currentQuestionIndex] &&
    userAnswers[questions[currentQuestionIndex].id] !== undefined;
  const floatingTarget: number | null | "showMissing" | "goMissing" | "currentMissing" = (() => {
    if (missingCount === 0) return null;
    if (missingReturnMode) {
      const nextMissing = accessibleIndexes.find(
        (index) => index > currentQuestionIndex && userAnswers[questions[index].id] === undefined
      );
      if (nextMissing !== undefined) return nextMissing;
      if (firstUnansweredIndex !== undefined && firstUnansweredIndex !== currentQuestionIndex) {
        return firstUnansweredIndex;
      }
      return "currentMissing";
    }
    const candidate = currentQuestionIndex + 1;
    const nextIncorrect = retryIncorrectOnly
      ? findNextIncorrectQuestion(currentQuestionIndex)
      : -1;
    const endReached = retryIncorrectOnly
      ? nextIncorrect === -1
      : candidate >= questions.length ||
        (!isCreator && !isQuestionAccessible(candidate));
    if (endReached) return showMissingNotice ? "goMissing" : "showMissing";
    return retryIncorrectOnly ? nextIncorrect : candidate;
  })();
  const floatingLabel =
    floatingTarget === null
      ? "Ver resultado"
      : floatingTarget === "goMissing"
        ? "Ir para a que falta"
        : floatingTarget === "currentMissing"
          ? "Falta responder esta questão"
          : floatingTarget === "showMissing"
            ? currentAnswered
              ? "Ver resultado"
              : "Próxima questão"
            : "Próxima questão";

  const handleFloatingAdvance = () => {
    // A mesma trava curta evita o segundo toque rápido pular
    // outra questão ou cair numa alternativa da questão nova.
    if (Date.now() < answerLockUntilRef.current) return;
    setShowResumeNotice(false);
    lockAnswersBriefly();
    if (floatingTarget === null) {
      setShowMissingNotice(false);
      setMissingReturnMode(false);
      finishQuiz();
      return;
    }
    if (floatingTarget === "showMissing") {
      // Na última com falta, não abre resultado ainda: avisa
      // quantas faltam e o botão principal vira Ir para a que falta.
      setShowMissingNotice(true);
      scrollQuizToTop();
      return;
    }
    if (floatingTarget === "goMissing") {
      setMissingReturnMode(true);
      if (firstUnansweredIndex !== undefined && firstUnansweredIndex !== currentQuestionIndex) {
        setCurrentQuestionIndex(firstUnansweredIndex);
      } else {
        scrollQuizToTop();
      }
      return;
    }
    if (floatingTarget === "currentMissing") {
      scrollQuizToTop();
      return;
    }
    setCurrentQuestionIndex(floatingTarget);
  };

  const handleAnswerAndAdvance = (optionIndex: number): boolean => {
    // Trava só de 450ms ao trocar de questão. Recusar devolve
    // false para a alternativa não ficar marcada como respondendo.
    if (Date.now() < answerLockUntilRef.current) return false;
    const question = questions[currentQuestionIndex];
    const freshAnswer = !!question && userAnswers[question.id] === undefined;
    if (!freshAnswer || !question) return false;
    if (!isCreator && !isQuestionAccessible(currentQuestionIndex)) return false;
    handleAnswer(optionIndex);
    setShowResumeNotice(false);
    // Certo ou errado, com ou sem explicação: fica nesta questão.
    // O flutuante já estava fixo e só avança quando o aluno toca.
    return true;
  };

  const handleOpenAddModal = () => {
    setEditingQuestion(undefined);
    setIsAddQuestionModalOpen(true);
  };

  const handleOpenEditModal = (question: Question) => {
    setEditingQuestion(question);
    setIsAddQuestionModalOpen(true);
  };

  const handleOpenImportQuestionDialog = () => {
    if (isPro() || isAdmin) {
      setIsImportQuestionDialogOpen(true);
    } else {
      setIsPremiumWarningOpen(true);
    }
  };

  const handleSaveQuestion = async (question: Omit<Question, "id" | "created_at">) => {
    if (editingQuestion) {
      await handleUpdateQuestion(editingQuestion.id, question);
    } else {
      await handleAddQuestion(question);
    }
  };



  // Materia limpa do convite: sessao de mais 25, materia da questao
  // atual ou course; titulo de quiz-colecao ("Banco enviado pelos
  // alunos · Nutricao Humana") nunca vai inteiro como materia,
  // senao o convite nasce com materia que nao casa com o banco.
  const challengeSubject =
    sessionMeta?.subject ||
    (currentQuestion as any)?.subject ||
    quiz?.course ||
    String(quiz?.title || "").replace(/^banco enviado pelos alunos\s*[·-]\s*/i, "");
  // Quiz privado de usuário (meu ou de outro aluno): duelo grátis
  // ilimitado, sem entrada de moedas. O servidor confere a origem.
  const ownQuizChallenge = Boolean(
    !isMoreSession && quiz?.visibility !== "public" &&
    !(quiz as any)?.from_student_submissions &&
    !/^banco enviado pelos alunos/i.test(String(quiz?.title || ""))
  );
  // Quiz meu mas fora do grátis (público ou de provas enviadas):
  // a tela avisa que aqui é Comunidade, sem prometer grátis.
  const ownQuizNotFreeReason = !ownQuizChallenge && !isMoreSession
    ? (quiz?.visibility === "public"
        ? "public"
        : ((quiz as any)?.from_student_submissions ||
           /^banco enviado pelos alunos/i.test(String(quiz?.title || "")))
          ? "submissions"
          : null)
    : null;
  const canChallenge = ownQuizChallenge || canPlayDuel;
  const sendOpenChallenge = async () => {
    if (!canChallenge) { navigate("/subscription"); return; }
    if (challenging) return;
    setChallenging(true);
    setChallengeError(null);
    setChallengeMsg(null);
    setChallengeShareMsg(null);
    const { id: duelId, error } = await createOpenDuelChallenge(
      challengeSubject, challengeCount,
      ownQuizChallenge ? id : null
    );
    setChallenging(false);
    if (duelId) {
      setMyOpenChallenge({
        id: duelId,
        subject: challengeSubject || null,
        question_count: challengeCount,
        creator_name: userProfile?.name || "Você",
        created_at: new Date().toISOString(),
        is_mine: true,
        is_own_quiz: ownQuizChallenge,
        source_quiz_id: ownQuizChallenge ? id : null,
        expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      });
      setChallengeOpen(false);
      setChallengeMsg(
        `Convite aberto em ${challengeSubject || "matéria livre"} (${challengeCount} questões), vale por 2 horas. Quando alguém aceitar, o mascotinho te chama aqui mesmo. Também pode mandar o convite no grupo.`
      );
      void refreshDuelTrial();
    } else if (isOpenDuelDuplicateError(error)) {
      setChallengeError("Você já tem um convite aberto. Cancela ele primeiro para enviar outro.");
      fetchMyOpenDuelChallenge().then(setMyOpenChallenge);
    } else if (error?.includes("quiz_publico_duelo_comunidade")) {
      setChallengeError("Esse quiz está público, então o duelo dele é da comunidade e pede Premium. Duelo grátis é no quiz privado de usuário.");
    } else if (error?.includes("quiz_provas_enviadas_duelo_comunidade")) {
      setChallengeError("Quiz de provas enviadas entra no duelo da comunidade e pede Premium. Duelo grátis é no quiz privado de usuário.");
    } else if (error?.includes("premium_necessario_duelo_comunidade")) {
      setChallengeError("Duelo da comunidade é Premium. Duelo de quiz de usuário continua grátis.");
      void refreshDuelTrial();
    } else if (error?.includes("moedas insuficientes")) {
      setChallengeError("Moedas insuficientes para a entrada do duelo da comunidade.");
    } else if (error && error.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes("questoes insuficientes")) {
      setChallengeError(
        ownQuizChallenge
          ? `Seu quiz ainda não tem ${challengeCount} questões para esse duelo. Tente o rápido de 10 ou crie mais com IA.`
          : `Não tem ${challengeCount} questões da comunidade de ${challengeSubject} para esse duelo. Tente o rápido de 10.`
      );
    } else {
      setChallengeError(`Não deu para desafiar agora: ${error || "tente de novo"}`);
    }
  };

  const cancelOpenChallenge = async () => {
    if (!myOpenChallenge || cancellingChallenge) return;
    setCancellingChallenge(true);
    setChallengeError(null);
    setChallengeShareMsg(null);
    const ok = await cancelDuel(myOpenChallenge.id);
    setCancellingChallenge(false);
    if (ok) {
      setMyOpenChallenge(null);
      setChallengeOpen(false);
      setChallengeMsg(myOpenChallenge.is_own_quiz ? "Convite cancelado. Pode desafiar de novo quando quiser." : "Convite cancelado e entrada devolvida. Pode desafiar de novo quando quiser.");
      void refreshDuelTrial();
    } else {
      setChallengeError("Não deu para cancelar agora. Tenta de novo em alguns segundos.");
      fetchMyOpenDuelChallenge().then(setMyOpenChallenge);
    }
  };

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <NavBar />
      
      {loading ? (
        <div className="flex justify-center my-12">
          <div className="flex flex-col items-center gap-3">
            <div className="animate-spin rounded-full h-12 w-12 border-4 border-[#D7FFB8] border-t-[#58CC02]"></div>
            <p className="text-sm font-extrabold text-[#777777]">Carregando questões...</p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col flex-1">
          {/* Back button and Quiz Title with action buttons */}
          <QuizHeader
            title={
              isMoreSession
                ? `${sessionMeta?.subject || quiz?.course || "Matéria"} · mais questões`
                : quiz?.title
            }
            quizId={id}
            onAddQuestion={!isMoreSession && isCreator ? handleOpenAddModal : undefined}
            onQuestionCreated={fetchQuestions}
            isCreator={!isMoreSession && isCreator}
            onImportQuestion={!isMoreSession && isCreator ? handleOpenImportQuestionDialog : undefined}
          />
          {isMoreSession && sessionMeta && !showResult && (
            <div className="border-b-2 border-[#E5E5E5] bg-white px-4 py-2">
              <div className="container mx-auto flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#3C3C3C]">
                <span>{sessionMeta.total} {sessionMeta.total === 1 ? "questão" : "questões"} nesta rodada</span>
                {sessionMeta.newCount === 0 ? (
                  <span className="rounded-full border-2 border-[#BFE9FF] bg-white px-2.5 py-1 text-xs font-extrabold text-[#1CB0F6]">
                    Você já viu todas dessa matéria · revisão das antigas misturadas
                  </span>
                ) : (
                  <span className="rounded-full border-2 border-[#BFE9FF] bg-white px-2.5 py-1 text-xs font-extrabold text-[#1CB0F6]">
                    {sessionMeta.newCount} novas
                  </span>
                )}
                {sessionMeta.repeatedCount > 0 && (
                  <span className="rounded-full bg-white px-2.5 py-1 text-xs text-slate-700">
                    {sessionMeta.repeatedCount} revisão das antigas
                  </span>
                )}
              </div>
            </div>
          )}
          
          {/* Pro user AI usage display */}
          {isPROUser && isCreator && !isMoreSession && (
            <div className="hidden px-4 py-2 bg-white border-b-2 border-[#E5E5E5] sm:block">
              <div className="container mx-auto">
                <AIUsageDisplay variant="compact" />
              </div>
            </div>
          )}
          
          {id && user && questions.length > 0 && (
            <QuizTimerRanking
              quizId={id}
              userId={user.id}
              sessionId={sessionId}
              userAnswers={userAnswers}
              questionIds={questions.map((q) => q.id)}
              finishQuestionIds={accessibleIndexes.map((index) => questions[index].id)}
              showResult={showResult}
              currentQuestionIndex={currentQuestionIndex}
              totalQuestions={questions.length}
              onActiveChange={setTimerFloatingActive}
              ready={timerReady}
              answeredCount={answeredAccessibleCount}
              accessibleCount={accessibleIndexes.length}
              retryIncorrectOnly={retryIncorrectOnly}
              isRetryMode={isRetryMode}
              runKey={timerRun.key}
              runKind={timerRun.kind}
              rankingEnabled={!isMoreSession && !isCreator}
              resultCorrect={quizResult?.correctAnswers}
              resultTotal={quizResult?.totalQuestions}
            />
          )}
          {/* Main content */}
          <div className="mx-auto flex w-full max-w-[1180px] flex-1 flex-col md:flex-row">
            {/* Questions sidebar */}
            {questions.length > 0 && !showResult && (
              <SidebarQuestionList 
                questions={questions}
                currentQuestionIndex={currentQuestionIndex}
                onSelectQuestion={goToIndex}
                questionsStatus={questionsStatus}
                isQuestionAccessible={isCreator ? undefined : isQuestionAccessible}
                isProUser={isProUser || isCreator}
                onUpgradeClick={() => navigate('/subscription')}
              />
            )}
            
            {/* Question content */}
            <div ref={mainScrollRef} className="min-w-0 flex-1 p-2 sm:p-4 md:p-6 w-full">
              {loadError && questions.length === 0 ? (
                <div className="mx-auto max-w-xl rounded-[1.75rem] border-2 border-[#FFD7D7] border-b-4 border-b-[#FFB2B2] bg-white p-8 text-center shadow-none">
                  <h3 className="text-xl font-extrabold text-[#3C3C3C]">
                    Não deu para carregar o quiz
                  </h3>
                  <p className="mt-2 text-slate-600">{loadError}</p>
                  <Button
                    type="button"
                    onClick={() => fetchQuestions()}
                    className="mt-5 rounded-full border-b-4 border-b-[#46A302] bg-[#58CC02] px-6 font-black text-white shadow-none hover:bg-[#61E002] active:translate-y-0.5 active:border-b-2"
                  >
                    Tentar de novo
                  </Button>
                </div>
              ) : questions.length === 0 ? (
                isCreator && !isMoreSession ? (
                  <QuizEmptyState
                    quizId={id || ""}
                    onAddQuestion={handleOpenAddModal}
                    onQuestionCreated={fetchQuestions}
                  />
                ) : (
                  <div className="text-center py-12">
                    <h3 className="text-xl font-extrabold text-[#3C3C3C]">
                      Este quiz ainda não possui questões
                    </h3>
                    <p className="mt-2 text-gray-500">
                      Volte mais tarde quando o criador adicionar questões
                    </p>
                  </div>
                )
              ) : showResult && quizResult ? (
                <QuizResult
                  correctAnswers={quizResult.correctAnswers}
                  totalQuestions={quizResult.totalQuestions}
                  percentage={quizResult.percentage}
                  onRetryIncorrect={() => {
                    setShowResumeNotice(false);
                    setShowMissingNotice(false);
                    setMissingReturnMode(false);
                    lockAnswersBriefly();
                    setTimerRun((prev) => ({ key: prev.key + 1, kind: "retry-errors" }));
                    retryIncorrectQuestions();
                  }}
                  onRetryAll={() => {
                    setShowResumeNotice(false);
                    setShowMissingNotice(false);
                    setMissingReturnMode(false);
                    lockAnswersBriefly();
                    setTimerRun((prev) => ({ key: prev.key + 1, kind: "retry-all" }));
                    retryAllQuestions();
                  }}
                  isRetry={isRetryMode}
                  quizId={id}
                  incorrectAnswers={quizResult.incorrectAnswers}
                  quizTotalQuestions={quizResult.quizTotalQuestions}
                  lockedQuestions={quizResult.lockedQuestions}
                  previousResult={previousResult}
                />
              ) : currentQuestion ? (
                <>
                  {(resumed || ((showMissingNotice || missingReturnMode) && missingCount > 0)) && (
                    <div className="mx-auto mb-3 flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#BFE9FF] border-b-4 border-b-[#1CB0F6] bg-white px-4 py-3 text-sm font-extrabold text-[#3C3C3C] shadow-none">
                      <span>
                        {(showMissingNotice || missingReturnMode) && missingCount > 0
                          ? `Falt${missingCount === 1 ? "a" : "am"} ${missingCount} ${missingCount === 1 ? "questão" : "questões"} sem responder`
                          : `Continuando de onde parou · ${answeredAccessibleCount} respondida${answeredAccessibleCount === 1 ? "" : "s"}`}
                      </span>
                      {resumed && !showMissingNotice && !missingReturnMode && firstUnansweredIndex !== undefined && firstUnansweredIndex !== currentQuestionIndex && (
                        <button
                          type="button"
                          className="rounded-full border-2 border-[#BFE9FF] border-b-4 border-b-[#1CB0F6] bg-white px-3 py-1.5 font-extrabold text-[#1CB0F6] shadow-none active:translate-y-0.5 active:border-b-2"
                          onClick={handleGoFirstUnanswered}
                        >
                          Ir para a primeira sem responder
                        </button>
                      )}
                    </div>
                  )}
                  <div className="mx-auto mb-3 flex w-full max-w-3xl flex-wrap justify-end gap-2 px-1">
                    <Button
                      disabled={cancellingChallenge}
                      variant="outline"
                      size="sm"
                      className={myOpenChallenge
                        ? "rounded-full border-2 border-[#FFD7D7] border-b-4 border-b-[#FFB2B2] bg-white font-extrabold text-[#EA2B2B] shadow-none hover:bg-[#FFF7F7] active:translate-y-0.5 active:border-b-2"
                        : "rounded-full border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white font-extrabold text-[#777777] shadow-none hover:bg-[#F7F7F7] active:translate-y-0.5 active:border-b-2"}
                      onClick={() => {
                        if (myOpenChallenge) { cancelOpenChallenge(); return; }
                        if (!canChallenge) { navigate("/subscription"); return; }
                        setChallengeOpen((v) => !v);
                      }}
                    >
                      {myOpenChallenge
                        ? (cancellingChallenge ? "Cancelando..." : "✕ Cancelar convite")
                        : <><Swords className="mr-1.5 h-4 w-4" />Desafiar</>}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-full border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white font-extrabold text-[#777777] shadow-none hover:bg-[#F7F7F7] active:translate-y-0.5 active:border-b-2"
                      onClick={() => {
                        const params = new URLSearchParams({
                          aba: "perguntas",
                          perguntar: "1",
                          quiz: id || "",
                          questao: currentQuestion.id,
                          prova: quiz?.title || "",
                          materia: quiz?.course || "",
                          curso: quiz?.course || "",
                        });
                        navigate(`/explore?${params.toString()}`);
                      }}
                    >
                      <MessageCircle className="mr-1.5 h-4 w-4" />Perguntar sobre esta questão
                    </Button>
                  </div>
                  {(challengeMsg || challengeError || myOpenChallenge) && (
                    <div className="mx-auto mb-3 w-full max-w-3xl px-1">
                      {(challengeMsg || myOpenChallenge) && (
                        <div className="rounded-xl border-2 border-[#A5ED6E] border-b-4 border-b-[#58CC02] bg-white px-3 py-2 text-sm font-extrabold text-[#3C3C3C]">
                          <p>{challengeMsg || `Convite aberto em ${myOpenChallenge?.subject || challengeSubject || "matéria livre"}. Manda para um colega:`}</p>
                          {myOpenChallenge && (() => {
                            const duelUrl = `${window.location.origin}/duelo/${myOpenChallenge.id}`;
                            const inviteText = duelInviteText(myOpenChallenge.subject || challengeSubject, duelUrl, Boolean(myOpenChallenge.is_own_quiz));
                            const chip = "inline-flex items-center gap-1 rounded-full border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white px-2.5 py-1 text-xs font-extrabold text-[#3C3C3C] active:translate-y-0.5 active:border-b-2";
                            return (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                <a className={chip} href={whatsappShareUrl(inviteText)} target="_blank" rel="noreferrer">
                                  <MessageCircle className="h-3.5 w-3.5" />WhatsApp
                                </a>
                                <button type="button" className={chip} onClick={async () => setChallengeShareMsg(await copyText(inviteText) ? "Convite copiado." : "Não deu para copiar.")}>
                                  <Copy className="h-3.5 w-3.5" />Copiar convite
                                </button>
                                <button type="button" className={chip} onClick={async () => {
                                  const result = await shareOrCopyText(inviteText, "Desafio no Passei Fácil");
                                  setChallengeShareMsg(result === "copied" ? "Convite copiado." : result === "failed" ? "Não deu para compartilhar." : null);
                                }}>
                                  <Share2 className="h-3.5 w-3.5" />Compartilhar
                                </button>
                                <button type="button" className={chip} onClick={async () => setChallengeShareMsg(await copyText(duelUrl) ? "Link copiado." : "Não deu para copiar.")}>
                                  <Link2 className="h-3.5 w-3.5" />Copiar link
                                </button>
                                <button type="button" className={chip} onClick={() => navigate("/desafios#convites-abertos")}>
                                  Ver em Desafios
                                </button>
                                {challengeShareMsg && <span className="w-full text-xs font-extrabold text-[#46A302]">{challengeShareMsg}</span>}
                              </div>
                            );
                          })()}
                        </div>
                      )}
                      {challengeError && (
                        <p className="rounded-xl border-2 border-[#FFB2B2] border-b-4 border-b-[#FF4B4B] bg-white px-3 py-2 text-sm font-extrabold text-[#EA2B2B]">
                          {challengeError}
                        </p>
                      )}
                    </div>
                  )}
                  {challengeOpen && !myOpenChallenge && (
                    <div className="mx-auto mb-3 w-full max-w-3xl rounded-3xl border-2 border-[#A5ED6E] border-b-4 border-b-[#58CC02] bg-white p-4 shadow-none">
                      <p className="flex items-center gap-2 font-black text-[#3C3C3C]">
                        <Swords className="h-5 w-5 text-slate-700" /> Desafiar em {challengeSubject || "matéria livre"}
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-[#777777]">
                        {ownQuizChallenge
                          ? "Duelo de quiz de usuário, grátis para você e para quem aceitar."
                          : ownQuizNotFreeReason === "public"
                            ? "Quiz público: aqui o duelo é da comunidade e pede Premium."
                            : ownQuizNotFreeReason === "submissions"
                              ? "Quiz de provas enviadas: aqui o duelo é da comunidade e pede Premium."
                              : "Desafie um colega. Quem aceitar joga com você ao mesmo tempo."}
                      </p>
                      <details className="mt-1 text-xs font-semibold text-[#777777]">
                        <summary className="cursor-pointer font-extrabold text-[#46A302]">Como funciona</summary>
                        <p className="mt-1">
                          {ownQuizChallenge ? (
                            <>As questões saem deste quiz. Sem limite de duelos e sem moedas. Um convite por vez, vale 2 horas.</>
                          ) : (
                            <>O convite cai em Desafios e no mascotinho de quem estiver estudando.
                            Entrada 20 <PasseiCoin className="h-[1.15em] w-[1.15em]" /> de cada um, pote de 40.
                            Um convite por vez, vale 2 horas: ninguém aceitou, expira e as moedas voltam.
                            {!hasPremiumAccess
                              ? " Duelo da comunidade é Premium; duelo de quiz de usuário é grátis."
                              : ""}
                            {ownQuizNotFreeReason === "public"
                              ? " Duelo grátis é no quiz privado de usuário."
                              : ownQuizNotFreeReason === "submissions"
                                ? " Duelo grátis é no quiz privado de usuário, fora das provas enviadas."
                                : ""}</>
                          )}
                        </p>
                      </details>
                      <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tamanho do duelo">
                        {([10, 25] as DuelQuestionCount[]).map((count) => (
                          <button
                            key={count}
                            type="button"
                            role="radio"
                            aria-checked={challengeCount === count}
                            onClick={() => setChallengeCount(count)}
                            className={`whitespace-nowrap rounded-2xl border-2 px-2 py-2.5 text-center text-sm font-black transition ${
                              challengeCount === count
                                ? "border-[#58CC02] border-b-4 border-b-[#46A302] bg-white text-[#46A302]"
                                : "border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white text-[#777777] hover:border-[#A5ED6E] hover:border-b-[#58CC02]"
                            }`}
                          >
                            {count === 10 ? "⚡ Rápido · 10" : "🔥 Longo · 25"}
                          </button>
                        ))}
                      </div>
                      <Button
                        onClick={sendOpenChallenge}
                        disabled={challenging}
                        className="mt-3 h-11 w-full rounded-2xl border-b-4 border-b-[#46A302] bg-[#58CC02] text-base font-black uppercase tracking-wide text-white shadow-none transition hover:bg-[#61E002] active:translate-y-[2px] active:border-b-2"
                      >
                        {challenging ? "Lançando..." : "Lançar convite"}
                      </Button>
                    </div>
                  )}
                  <QuestionCard
                    question={currentQuestion}
                    userAnswers={userAnswers}
                    handleAnswer={handleAnswerAndAdvance}
                    onOpenAddModal={!isMoreSession && isCreator ? handleOpenAddModal : undefined}
                    onOpenEditModal={!isMoreSession && isCreator ? handleOpenEditModal : undefined}
                    onDeleteQuestion={!isMoreSession && isCreator ? handleDeleteQuestion : undefined}
                    currentIndex={currentQuestionIndex}
                    totalQuestions={questions.length}
                    isPublicQuiz={isPublicQuiz}
                    onPrevious={handlePreviousManual}
                    onNext={handleNextManual}
                    answeredCount={answeredAccessibleCount}
                    progressTotal={accessibleIndexes.length || questions.length}
                    retryIncorrectOnly={retryIncorrectOnly}
                    retryRemaining={retryRemaining}
                    showNextButton
                    nextButtonLabel={floatingLabel}
                    onNextButton={handleFloatingAdvance}
                    missingCount={missingCount}
                    onGoFirstUnanswered={handleGoFirstUnanswered}
                    floatingTimerActive={timerFloatingActive}
                    onRestart={
                      answeredAccessibleCount > 0 || currentQuestionIndex > 0
                        ? handleRestartCurrentRound
                        : undefined
                    }
                    restartLabel={retryIncorrectOnly ? "Recomeçar revisão" : "Refazer prova"}
                    restartDescription={
                      retryIncorrectOnly
                        ? "Suas respostas desta revisão serão apagadas."
                        : "Suas respostas desta rodada serão apagadas."
                    }
                    isQuestionAccessible={isCreator ? undefined : isQuestionAccessible}
                    isProUser={isProUser || isCreator}
                    onUpgradeClick={() => navigate('/subscription')}
                  />
                  
                  {/* Exibir limites de acesso apenas para quizzes da comunidade (não-PRO e não-criador) */}
                  {!isCreator && !isProUser && questions.length > 0 && (
                    <QuizAccessLimits
                      currentQuestionIndex={currentQuestionIndex}
                      totalQuestions={questions.length}
                      accessibleCount={getAccessibleQuestionsCount()}
                      remainingFree={getProgressInfo(currentQuestionIndex).remainingFree}
                      lockedCount={getProgressInfo(currentQuestionIndex).lockedCount}
                      percentageUsed={getProgressInfo(currentQuestionIndex).percentageUsed}
                      percentageOfTotal={getProgressInfo(currentQuestionIndex).percentageOfTotal}
                      onUpgradeClick={() => navigate('/subscription')}
                    />
                  )}
                </>
              ) : null}
            </div>
          </div>
          
          {/* Navigation buttons */}
          {questions.length > 0 && !showResult && (
            <QuizFooter
              quizId={id || ""}
              currentQuestionIndex={currentQuestionIndex}
              totalQuestions={questions.length}
              onPrevious={handlePreviousManual}
              onNext={handleNextManual}
              onAddQuestion={undefined} // Remove from footer since it's now in header
              onQuestionCreated={fetchQuestions}
              onImportQuestion={!isMoreSession && isCreator ? handleOpenImportQuestionDialog : undefined}
            />
          )}
          
          {/* Modal de adicionar/editar questão - disponível apenas para o criador */}
          {isCreator && !isMoreSession && (
            <>
              <AddEditQuestionModal
                isOpen={isAddQuestionModalOpen}
                onClose={() => {
                  setIsAddQuestionModalOpen(false);
                  setEditingQuestion(undefined);
                }}
                onSave={handleSaveQuestion}
                quizId={id || ""}
                question={editingQuestion}
              />
              {/* Import Question Dialog - only show for PRO users */}
              {isPROUser && (
                <ImportQuestionDialog
                  isOpen={isImportQuestionDialogOpen}
                  onClose={() => setIsImportQuestionDialogOpen(false)}
                  quizId={id || ""}
                  onSuccess={fetchQuestions}
                />
              )}
              
              {/* Premium Feature Warning Dialog */}
              <Dialog open={isPremiumWarningOpen} onOpenChange={setIsPremiumWarningOpen}>
                <DialogContent className="sm:max-w-md">
                  <DialogHeader>
                    <DialogTitle className="text-xl font-extrabold text-[#3C3C3C]">Recurso Premium</DialogTitle>
                    <DialogDescription>
                      Função exclusiva para assinantes Premium. Faça upgrade para liberar esta ferramenta!
                    </DialogDescription>
                  </DialogHeader>
                  <div className="flex justify-center mt-4">
                    <Button 
                      variant="default" 
                      size="sm"
                      className="border-b-4 border-b-[#46A302] bg-[#58CC02] font-black text-white shadow-none hover:bg-[#61E002] active:translate-y-0.5 active:border-b-2"
                      onClick={() => setIsPremiumWarningOpen(false)}
                    >
                      Fazer Upgrade
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default Quiz;
