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
import {
  cancelDuel,
  createOpenDuelChallenge,
  fetchMyOpenDuelChallenge,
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
  // Responder mostra acertou/errou por um tempinho e muda sozinho
  // para a próxima, sem precisar clicar na seta.
  const autoAdvanceTimer = useRef<number | null>(null);
  const justAnsweredAt = useRef(0);
  // Tempo do acertou/errou na tela antes de mudar sozinho:
  // curto no acerto, um pouco maior no erro para ver a certa.
  const justAnsweredWaitMs = useRef(0);
  
  // Use our custom hook to manage quiz state
  const {
    quiz,
    sessionMeta,
    isMoreSession,
    questions = [],
    loading,
    currentQuestionIndex,
    userAnswers,
    questionsStatus,
    showResult,
    quizResult,
    previousResult,
    isRetryMode,
    retryIncorrectOnly,
    answersLoaded,
    fetchQuiz,
    fetchQuestions,
    goToPreviousQuestion,
    goToNextQuestion,
    handleAddQuestion,
    handleUpdateQuestion,
    handleDeleteQuestion,
    handleAnswer,
    setCurrentQuestionIndex,
    calculateResult,
    isQuizComplete,
    finishQuiz,
    retryIncorrectQuestions,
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

  useEffect(() => {
    if (id && user) {
      fetchQuiz();
      fetchQuestions();
    }
  }, [id, user]);

  // Presença para duelo: anuncia que está fazendo prova desta matéria,
  // para aparecer em Desafios só para quem selecionar a mesma matéria.
  useDuelPresence({
    userId: user?.id,
    name: userProfile?.name,
    subjects: quizPresenceSubjects(quiz),
    activity: "quiz",
    canPlay: isPro() || isAdmin,
  });

  // Mantém o botão Desafiar/Cancelar certo: busca meu convite
  // aberto ao entrar e de tempos em tempos (expirou em 2h ou
  // alguém aceitou, o botão volta a ser Desafiar sozinho).
  useEffect(() => {
    if (!user) { setMyOpenChallenge(null); return; }
    let alive = true;
    const load = () => {
      fetchMyOpenDuelChallenge().then((mine) => {
        if (alive) setMyOpenChallenge(mine);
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

  // Verificar se o quiz foi concluído e mostrar resultado.
  // Se acabou de responder a última, espera o tempinho do
  // acertou/errou antes de abrir o resultado.
  useEffect(() => {
    if (!answersLoaded || !limitsReady) return;

    const complete = isQuizComplete();

    if (complete && !showResult) {
      const sinceAnswer = Date.now() - justAnsweredAt.current;
      const feedbackMs = justAnsweredWaitMs.current;
      const wait = sinceAnswer < feedbackMs ? feedbackMs - sinceAnswer : 0;
      if (wait <= 0) { finishQuiz(); return; }
      const timer = window.setTimeout(finishQuiz, wait);
      return () => window.clearTimeout(timer);
    }
  }, [answersLoaded, limitsReady, userAnswers, questions.length, showResult]);

  // Se a pessoa navegar na mão (seta/lista) durante o tempinho,
  // cancela o avanço automático para não pular questão.
  useEffect(() => {
    return () => {
      if (autoAdvanceTimer.current) {
        window.clearTimeout(autoAdvanceTimer.current);
        autoAdvanceTimer.current = null;
      }
    };
  }, [currentQuestionIndex]);

  const handleAnswerAndAdvance = (optionIndex: number) => {
    const question = questions[currentQuestionIndex];
    const freshAnswer = !!question && userAnswers[question.id] === undefined;
    handleAnswer(optionIndex);
    if (!freshAnswer || !question) return;
    if (!isQuestionAccessible(currentQuestionIndex)) return;
    justAnsweredAt.current = Date.now();
    const correct = optionIndex === question.correct_index;
    justAnsweredWaitMs.current = correct ? 800 : 1400;
    // Refazer só as erradas já avança pelo hook ao acertar.
    if (retryIncorrectOnly) return;
    const nextIndex = currentQuestionIndex + 1;
    if (nextIndex >= questions.length) return;
    if (!isQuestionAccessible(nextIndex)) return;
    if (autoAdvanceTimer.current) window.clearTimeout(autoAdvanceTimer.current);
    autoAdvanceTimer.current = window.setTimeout(() => {
      autoAdvanceTimer.current = null;
      setCurrentQuestionIndex(nextIndex);
    }, justAnsweredWaitMs.current);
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
  const sendOpenChallenge = async () => {
    if (!isPro() && !isAdmin) { navigate("/subscription"); return; }
    if (challenging) return;
    setChallenging(true);
    setChallengeError(null);
    setChallengeMsg(null);
    const { id: duelId, error } = await createOpenDuelChallenge(
      challengeSubject, challengeCount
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
        expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      });
      setChallengeOpen(false);
      setChallengeMsg(
        `Convite aberto em ${challengeSubject || "matéria livre"} (${challengeCount} questões), vale por 2 horas. Quando alguém aceitar, o mascotinho te chama aqui mesmo.`
      );
    } else if (error?.includes("convite aberto ja existe")) {
      setChallengeError("Você já tem um convite aberto. Cancela ele primeiro para enviar outro.");
      fetchMyOpenDuelChallenge().then(setMyOpenChallenge);
    } else if (error?.includes("moedas insuficientes")) {
      setChallengeError("🪙 Moedas insuficientes para a entrada do duelo (20 moedas).");
    } else if (error?.includes("questoes insuficientes")) {
      setChallengeError(
        `Não tem ${challengeCount} questões públicas de ${challengeSubject} para esse duelo. Tente o rápido de 10.`
      );
    } else {
      setChallengeError(`Não deu para desafiar agora: ${error || "tente de novo"}`);
    }
  };

  const cancelOpenChallenge = async () => {
    if (!myOpenChallenge || cancellingChallenge) return;
    setCancellingChallenge(true);
    setChallengeError(null);
    const ok = await cancelDuel(myOpenChallenge.id);
    setCancellingChallenge(false);
    if (ok) {
      setMyOpenChallenge(null);
      setChallengeOpen(false);
      setChallengeMsg("Convite cancelado e 20 moedas devolvidas. Pode desafiar de novo quando quiser.");
    } else {
      setChallengeError("Não deu para cancelar agora. Tenta de novo em alguns segundos.");
      fetchMyOpenDuelChallenge().then(setMyOpenChallenge);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col">
      <NavBar />
      
      {loading ? (
        <div className="flex justify-center my-12">
          <div className="flex flex-col items-center gap-3">
            <div className="animate-spin rounded-full h-12 w-12 border-4 border-green-100 border-t-green-600"></div>
            <p className="text-sm font-bold text-slate-500">Carregando questões...</p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col flex-1">
          {/* Back button and Quiz Title with action buttons */}
          <QuizHeader
            title={
              isMoreSession
                ? `${sessionMeta?.subject || quiz?.course || "Matéria"} · mais 25 questões`
                : quiz?.title
            }
            quizId={id}
            onAddQuestion={!isMoreSession && isCreator ? handleOpenAddModal : undefined}
            onQuestionCreated={fetchQuestions}
            isCreator={!isMoreSession && isCreator}
            onImportQuestion={!isMoreSession && isCreator ? handleOpenImportQuestionDialog : undefined}
          />
          {isMoreSession && sessionMeta && !showResult && (
            <div className="border-b border-green-100 bg-green-50 px-4 py-2">
              <div className="container mx-auto flex flex-wrap items-center gap-2 text-sm font-bold text-green-800">
                <span>{sessionMeta.total} questões sorteadas</span>
                {sessionMeta.newCount === 0 ? (
                  <span className="rounded-full bg-green-100 px-2.5 py-1 text-xs">
                    Você já viu todas dessa matéria · revisão das antigas misturadas
                  </span>
                ) : (
                  <span className="rounded-full bg-green-100 px-2.5 py-1 text-xs">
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
            <div className="px-4 py-2 bg-green-50 border-b border-green-100">
              <div className="container mx-auto">
                <AIUsageDisplay variant="compact" />
              </div>
            </div>
          )}
          
          {id && user && questions.length > 0 && (
            <QuizTimerRanking quizId={id} userId={user.id} userAnswers={userAnswers}
              questionIds={questions.map((q) => q.id)} showResult={showResult} />
          )}
          {/* Main content */}
          <div className="flex flex-1 sm:overflow-hidden">
            {/* Questions sidebar */}
            {questions.length > 0 && !showResult && (
              <SidebarQuestionList 
                questions={questions}
                currentQuestionIndex={currentQuestionIndex}
                onSelectQuestion={setCurrentQuestionIndex}
                questionsStatus={questionsStatus}
                isQuestionAccessible={isCreator ? undefined : isQuestionAccessible}
                isProUser={isProUser || isCreator}
                onUpgradeClick={() => navigate('/subscription')}
              />
            )}
            
            {/* Question content */}
            <div className="flex-1 p-2 sm:overflow-auto sm:p-4 md:p-6 w-full">
              {questions.length === 0 ? (
                isCreator && !isMoreSession ? (
                  <QuizEmptyState
                    quizId={id || ""}
                    onAddQuestion={handleOpenAddModal}
                    onQuestionCreated={fetchQuestions}
                  />
                ) : (
                  <div className="text-center py-12">
                    <h3 className="font-display text-xl font-bold text-[#0B1F3A]">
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
                  onRetryIncorrect={retryIncorrectQuestions}
                  onRetryAll={retryAllQuestions}
                  isRetry={isRetryMode}
                  quizId={id}
                  previousResult={previousResult}
                />
              ) : currentQuestion ? (
                <>
                  <div className="mx-auto mb-3 flex w-full max-w-3xl flex-wrap justify-end gap-2 px-1">
                    <Button
                      disabled={cancellingChallenge}
                      className={myOpenChallenge
                        ? "rounded-full border-2 border-red-200 bg-white font-extrabold text-red-600 hover:bg-red-50"
                        : "rounded-full bg-green-600 font-extrabold shadow-[0_3px_0_#166534] transition hover:bg-green-500 active:translate-y-0.5 active:shadow-none"}
                      onClick={() => {
                        if (myOpenChallenge) { cancelOpenChallenge(); return; }
                        if (!isPro() && !isAdmin) { navigate("/subscription"); return; }
                        setChallengeOpen((v) => !v);
                      }}
                    >
                      {myOpenChallenge
                        ? (cancellingChallenge ? "Cancelando..." : "✕ Cancelar convite")
                        : "🥊 Desafiar"}
                    </Button>
                    <Button
                      variant="outline"
                      className="rounded-full border-violet-200 bg-white font-extrabold text-violet-700 hover:bg-violet-50"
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
                      💬 Perguntar sobre esta questão
                    </Button>
                  </div>
                  {(challengeMsg || challengeError) && (
                    <div className="mx-auto mb-3 w-full max-w-3xl px-1">
                      {challengeMsg && (
                        <p className="rounded-xl bg-green-50 px-3 py-2 text-sm font-bold text-green-800">
                          {challengeMsg}{" "}
                          {myOpenChallenge && (
                            <button type="button" className="underline" onClick={() => navigate("/desafios#convites-abertos")}>
                              Ver em Desafios
                            </button>
                          )}
                        </p>
                      )}
                      {challengeError && (
                        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">
                          {challengeError}
                        </p>
                      )}
                    </div>
                  )}
                  {challengeOpen && !myOpenChallenge && (
                    <div className="mx-auto mb-3 w-full max-w-3xl rounded-3xl border-2 border-green-200 bg-white p-4 shadow">
                      <p className="font-black text-[#0B1F3A]">
                        🥊 Desafiar em {challengeSubject || "matéria livre"}
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-slate-600">
                        O convite cai na aba Desafios e no mascotinho de quem estiver estudando.
                        Quem aceitar joga com você ao mesmo tempo. Entrada 20 🪙 de cada um, pote fecha em 40 quando alguém aceitar.
                        É um convite por vez e ele vale por 2 horas: ninguém aceitou, expira e as 20 moedas voltam.
                      </p>
                      <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tamanho do duelo">
                        {([10, 25] as DuelQuestionCount[]).map((count) => (
                          <button
                            key={count}
                            type="button"
                            role="radio"
                            aria-checked={challengeCount === count}
                            onClick={() => setChallengeCount(count)}
                            className={`rounded-2xl border-2 px-3 py-2.5 text-left font-black transition ${
                              challengeCount === count
                                ? "border-green-600 bg-green-50 shadow-[0_3px_0_#166534]"
                                : "border-slate-200 bg-white hover:border-green-300"
                            }`}
                          >
                            {count === 10 ? "⚡ Rápido · 10 questões" : "🔥 Longo · 25 questões"}
                          </button>
                        ))}
                      </div>
                      <Button
                        onClick={sendOpenChallenge}
                        disabled={challenging}
                        className="mt-3 h-11 w-full bg-green-600 text-base font-black shadow-[0_4px_0_#166534] transition hover:bg-green-500 active:translate-y-0.5 active:shadow-none"
                      >
                        {challenging ? "Lançando convite..." : `Lançar convite de ${challengeCount} · entrada 20 🪙`}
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
                    onPrevious={goToPreviousQuestion}
                    onNext={goToNextQuestion}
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
              onPrevious={goToPreviousQuestion}
              onNext={goToNextQuestion}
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
                    <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">Recurso Premium</DialogTitle>
                    <DialogDescription>
                      Função exclusiva para assinantes Premium. Faça upgrade para liberar esta ferramenta!
                    </DialogDescription>
                  </DialogHeader>
                  <div className="flex justify-center mt-4">
                    <Button 
                      variant="default" 
                      size="sm"
                      className="bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600 border-0"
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
