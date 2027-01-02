import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Trophy, Timer, Crown } from "lucide-react";
import {
  startQuizAttempt, finishQuizAttempt, fetchQuizRanking,
  pauseQuizAttempt, resumeQuizAttempt,
  formatDuration, RankingRow,
} from "@/lib/gamification";

type TimerRunKind = "initial" | "retry-all" | "retry-errors";
type TimerMode = "ranking" | "local";

interface FinishedTimer {
  correct: number;
  total: number;
  duration: number;
}

interface StoredTimer {
  attemptId: string | null;
  startedAt: number;
  /** Tempo só com o quiz aberto e visível, já acumulado. */
  accumulatedMs: number;
  /** Início do trecho visível atual; null = pausado/fora. */
  segmentStartedAt: number | null;
  mode: TimerMode;
  pending?: boolean;
  runKind: TimerRunKind;
  questionSignature: string;
  finished: FinishedTimer | null;
}

interface Props {
  quizId: string;
  userId: string;
  sessionId?: string;
  // respostas atuais: questionId -> opção escolhida
  userAnswers: Record<string, number>;
  questionIds: string[];
  finishQuestionIds?: string[];
  showResult: boolean;
  currentQuestionIndex?: number;
  totalQuestions?: number;
  onActiveChange?: (active: boolean) => void;
  /** Quiz carregado, sem erro e com pelo menos uma questão acessível. */
  ready?: boolean;
  answeredCount?: number;
  accessibleCount?: number;
  retryIncorrectOnly?: boolean;
  isRetryMode?: boolean;
  /** Incrementa a cada clique em refazer tudo/erros. */
  runKey?: number;
  runKind?: TimerRunKind;
  /**
   * Só rodada completa do quiz base entra no ranking. Sessão de
   * mais questões, prévia do criador e refazer erros têm o mesmo
   * cronômetro visual, mas local, para não comparar tempos de
   * conjuntos diferentes de questões.
   */
  rankingEnabled?: boolean;
  resultCorrect?: number;
  resultTotal?: number;
}

// Evita duas tentativas se o componente remontar enquanto a RPC
// de início ainda está voltando na mesma página.
const startRequests = new Map<
  string,
  Promise<{ attempt_id: string; started_at: string } | null>
>();

function startAttemptOnce(requestKey: string, quizId: string) {
  const existing = startRequests.get(requestKey);
  if (existing) return existing;
  const request = startQuizAttempt(quizId).finally(() => {
    if (startRequests.get(requestKey) === request) {
      startRequests.delete(requestKey);
    }
  });
  startRequests.set(requestKey, request);
  return request;
}

function readStoredTimer(storageKey: string): StoredTimer | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<StoredTimer>;
    if (
      typeof stored.startedAt !== "number" ||
      !Number.isFinite(stored.startedAt) ||
      (stored.mode !== "ranking" && stored.mode !== "local") ||
      typeof stored.questionSignature !== "string"
    ) {
      return null;
    }
    return {
      attemptId: typeof stored.attemptId === "string" ? stored.attemptId : null,
      startedAt: stored.startedAt,
      accumulatedMs:
        typeof stored.accumulatedMs === "number" &&
        Number.isFinite(stored.accumulatedMs) &&
        stored.accumulatedMs >= 0
          ? stored.accumulatedMs
          : stored.finished
            ? stored.finished.duration * 1000
            : Math.max(0, Date.now() - stored.startedAt),
      segmentStartedAt: null,
      mode: stored.mode,
      pending: Boolean(stored.pending),
      runKind:
        stored.runKind === "retry-all" || stored.runKind === "retry-errors"
          ? stored.runKind
          : "initial",
      questionSignature: stored.questionSignature,
      finished:
        stored.finished &&
        typeof stored.finished.correct === "number" &&
        typeof stored.finished.total === "number" &&
        typeof stored.finished.duration === "number"
          ? stored.finished
          : null,
    };
  } catch {
    return null;
  }
}

function writeStoredTimer(storageKey: string, stored: StoredTimer) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(stored));
  } catch {
    // Sem localStorage o cronômetro segue nesta tela; só não
    // retoma a mesma tentativa depois de recarregar.
  }
}

/**
 * Cronômetro automático da prova + ranking tempo/acerto.
 *
 * Começa sozinho quando o quiz respondível abre. A tentativa do
 * ranking fica salva neste aparelho: recarregar ou continuar um
 * parcial reaproveita a mesma tentativa, sem criar outra. Parcial
 * antigo sem tentativa salva e refazer erros usam tempo local,
 * porque finalizar essas respostas como rodada completa daria um
 * tempo injusto no ranking.
 */
export default function QuizTimerRanking({
  quizId,
  userId,
  sessionId,
  userAnswers,
  questionIds,
  finishQuestionIds,
  showResult,
  currentQuestionIndex = 0,
  totalQuestions = 0,
  onActiveChange,
  ready = false,
  answeredCount = 0,
  accessibleCount = 0,
  retryIncorrectOnly = false,
  isRetryMode = false,
  runKey = 0,
  runKind = "initial",
  rankingEnabled = true,
  resultCorrect,
  resultTotal,
}: Props) {
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [finished, setFinished] = useState<FinishedTimer | null>(null);
  const [mode, setMode] = useState<TimerMode>("local");
  const [ranking, setRanking] = useState<RankingRow[]>([]);
  const [rankingOpen, setRankingOpen] = useState(false);
  const initializedRunRef = useRef<number | null>(null);
  const finishKeyRef = useRef<string | null>(null);
  const storedRef = useRef<StoredTimer | null>(null);
  const accumulatedMsRef = useRef(0);
  const segmentStartedAtRef = useRef<number | null>(null);
  const attemptIdRef = useRef<string | null>(null);
  const modeRef = useRef<TimerMode>("local");
  const startedAtRef = useRef<number | null>(null);
  const finishedRef = useRef<FinishedTimer | null>(null);
  const showResultRef = useRef(showResult);
  const lastHeartbeatRef = useRef(0);
  showResultRef.current = showResult;

  const persistTimer = (patch: Partial<StoredTimer> = {}) => {
    if (!storedRef.current) return;
    const stored: StoredTimer = {
      ...storedRef.current,
      ...patch,
      accumulatedMs: accumulatedMsRef.current,
      segmentStartedAt: segmentStartedAtRef.current,
    };
    storedRef.current = stored;
    writeStoredTimer(storageKey, stored);
  };

  const currentElapsedMs = () =>
    accumulatedMsRef.current +
    (segmentStartedAtRef.current
      ? Math.max(0, Date.now() - segmentStartedAtRef.current)
      : 0);

  // Pausa na hora ao sair da tela, trocar de aba/app ou
  // minimizar. O tempo fora nunca entra no acumulado.
  const pauseTimer = (syncServer = true) => {
    if (!segmentStartedAtRef.current) return;
    accumulatedMsRef.current += Math.max(
      0,
      Date.now() - segmentStartedAtRef.current,
    );
    segmentStartedAtRef.current = null;
    setElapsed(Math.floor(accumulatedMsRef.current / 1000));
    persistTimer();
    if (syncServer && attemptIdRef.current && modeRef.current === "ranking") {
      void pauseQuizAttempt(attemptIdRef.current);
    }
  };

  const resumeTimer = () => {
    if (
      segmentStartedAtRef.current ||
      !startedAtRef.current ||
      finishedRef.current ||
      showResultRef.current ||
      document.visibilityState !== "visible"
    ) {
      return;
    }
    segmentStartedAtRef.current = Date.now();
    lastHeartbeatRef.current = Date.now();
    persistTimer();
    if (attemptIdRef.current && modeRef.current === "ranking") {
      void resumeQuizAttempt(attemptIdRef.current);
    }
  };

  const questionSignature = questionIds.join("|");
  const storageKey =
    `quiz_timer_${quizId}_${sessionId || "base"}_${userId}`;
  const complete = accessibleCount > 0 && answeredCount >= accessibleCount;

  useEffect(() => { attemptIdRef.current = attemptId; }, [attemptId]);
  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(() => { startedAtRef.current = startedAt; }, [startedAt]);
  useEffect(() => { finishedRef.current = finished; }, [finished]);

  // Sair do quiz pausa; voltar continua de onde parou.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") pauseTimer();
      else resumeTimer();
    };
    const onPageHide = () => pauseTimer();
    // Sem pause no blur: perder o foco da janela (notificacao,
    // barra de endereco) com a pagina visivel congelava o
    // cronometro em 00:00, porque o focus nem sempre volta.
    // Quem pausa e a pagina escondida (visibility/pagehide).
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      pauseTimer();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
    // pause/resume leem refs; storageKey muda só com outro quiz.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  useEffect(() => { fetchQuizRanking(quizId).then(setRanking); }, [quizId]);

  // Ranking sempre começa recolhido, inclusive ao abrir resultado.
  useEffect(() => { setRankingOpen(false); }, [quizId, showResult]);

  const timerActive = Boolean(ready && startedAt && !finished && !showResult);

  useEffect(() => {
    onActiveChange?.(timerActive);
  }, [timerActive, onActiveChange]);

  useEffect(() => () => onActiveChange?.(false), [onActiveChange]);

  // Início automático / retomada. Só roda uma vez por rodada:
  // abertura inicial, refazer tudo ou refazer erros.
  useEffect(() => {
    if (!ready || initializedRunRef.current === runKey) return;
    initializedRunRef.current = runKey;
    finishKeyRef.current = null;

    const now = Date.now();
    const stored = runKey === 0 ? readStoredTimer(storageKey) : null;
    const storedKindMatches = stored
      ? stored.runKind === "retry-errors"
        ? retryIncorrectOnly
        : stored.runKind === "retry-all"
          ? isRetryMode || complete || answeredCount > 0
          : !retryIncorrectOnly
      : false;

    if (
      stored &&
      storedKindMatches &&
      stored.questionSignature === questionSignature &&
      stored.startedAt <= now + 60_000
    ) {
      if (stored.finished && complete) {
        accumulatedMsRef.current = stored.finished.duration * 1000;
        segmentStartedAtRef.current = null;
        storedRef.current = stored;
        setAttemptId(stored.attemptId);
        setStartedAt(stored.startedAt);
        setElapsed(stored.finished.duration);
        setFinished(stored.finished);
        setMode(stored.mode);
        return;
      }

      if (!stored.finished) {
        const requestKey = `${storageKey}:${runKey}`;
        const pendingRequest = stored.pending
          ? startRequests.get(requestKey)
          : undefined;

        // Recarregou durante a RPC de início e a resposta se
        // perdeu: a RPC atual não é idempotente, então não cria
        // outra tentativa. O tempo continua local nesta rodada.
        const resumed: StoredTimer =
          stored.mode === "ranking" && !stored.attemptId && !pendingRequest
            ? { ...stored, mode: "local", pending: false }
            : stored;
        // Volta para o quiz: continua do acumulado salvo, sem
        // contar o tempo em que ficou fora.
        accumulatedMsRef.current = resumed.accumulatedMs;
        segmentStartedAtRef.current =
          document.visibilityState === "visible" ? now : null;
        lastHeartbeatRef.current = now;
        storedRef.current = resumed;
        persistTimer();
        attemptIdRef.current = resumed.attemptId;
        modeRef.current = resumed.mode;
        startedAtRef.current = resumed.startedAt;
        finishedRef.current = null;
        setAttemptId(resumed.attemptId);
        setStartedAt(resumed.startedAt);
        setElapsed(Math.floor(resumed.accumulatedMs / 1000));
        setFinished(null);
        setMode(resumed.mode);
        if (resumed.attemptId && resumed.mode === "ranking" && segmentStartedAtRef.current) {
          void resumeQuizAttempt(resumed.attemptId);
        }

        if (pendingRequest) {
          pendingRequest.then((result) => {
            if (initializedRunRef.current !== runKey) return;
            if (!result) {
              modeRef.current = "local";
              persistTimer({ mode: "local", pending: false });
              setMode("local");
              return;
            }
            const serverStartedAt = Date.parse(result.started_at);
            const confirmedStartedAt = Number.isFinite(serverStartedAt)
              ? serverStartedAt
              : resumed.startedAt;
            attemptIdRef.current = result.attempt_id;
            modeRef.current = "ranking";
            startedAtRef.current = confirmedStartedAt;
            persistTimer({
              attemptId: result.attempt_id,
              startedAt: confirmedStartedAt,
              mode: "ranking",
              pending: false,
            });
            setAttemptId(result.attempt_id);
            setStartedAt(confirmedStartedAt);
            setMode("ranking");
            if (!segmentStartedAtRef.current) {
              void pauseQuizAttempt(result.attempt_id);
            }
          });
        }
        return;
      }
      // Tentativa antiga já finalizada e respostas apagadas:
      // é uma rodada nova, segue para iniciar abaixo.
    }

    // Quiz já completo ao abrir, sem tentativa salva: não inventa
    // um tempo novo só para mostrar o resultado antigo.
    if (complete) {
      accumulatedMsRef.current = 0;
      segmentStartedAtRef.current = null;
      storedRef.current = null;
      setAttemptId(null);
      setStartedAt(null);
      setElapsed(0);
      setFinished(null);
      setMode("local");
      return;
    }

    const shouldRank =
      rankingEnabled &&
      runKind !== "retry-errors" &&
      !retryIncorrectOnly &&
      answeredCount === 0;
    accumulatedMsRef.current = 0;
    segmentStartedAtRef.current =
      document.visibilityState === "visible" ? now : null;
    lastHeartbeatRef.current = now;
    const initial: StoredTimer = {
      attemptId: null,
      startedAt: now,
      accumulatedMs: 0,
      segmentStartedAt: segmentStartedAtRef.current,
      mode: shouldRank ? "ranking" : "local",
      pending: shouldRank,
      runKind,
      questionSignature,
      finished: null,
    };
    storedRef.current = initial;
    writeStoredTimer(storageKey, initial);
    attemptIdRef.current = null;
    modeRef.current = initial.mode;
    startedAtRef.current = now;
    finishedRef.current = null;
    setAttemptId(null);
    setStartedAt(now);
    setElapsed(0);
    setFinished(null);
    setMode(initial.mode);

    if (!shouldRank) return;

    const requestKey = `${storageKey}:${runKey}`;
    startAttemptOnce(requestKey, quizId).then((result) => {
      if (initializedRunRef.current !== runKey) return;
      if (!result) {
        modeRef.current = "local";
        persistTimer({ mode: "local", pending: false });
        setMode("local");
        return;
      }
      const serverStartedAt = Date.parse(result.started_at);
      const confirmedStartedAt = Number.isFinite(serverStartedAt)
        ? serverStartedAt
        : now;
      attemptIdRef.current = result.attempt_id;
      modeRef.current = "ranking";
      startedAtRef.current = confirmedStartedAt;
      persistTimer({
        attemptId: result.attempt_id,
        startedAt: confirmedStartedAt,
        pending: false,
      });
      setAttemptId(result.attempt_id);
      setStartedAt(confirmedStartedAt);
      setMode("ranking");
      if (!segmentStartedAtRef.current) {
        void pauseQuizAttempt(result.attempt_id);
      }
    });
    // answeredCount/accessibleCount são a foto da abertura da
    // rodada; mudar ao responder não pode reiniciar o relógio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, runKey]);

  useEffect(() => {
    if (!startedAt || finished || showResult) return;
    const update = () => {
      // Autocorrecao: visivel e sem trecho aberto, retoma em vez
      // de ficar parado no tempo acumulado.
      if (!segmentStartedAtRef.current && document.visibilityState === "visible") {
        resumeTimer();
      }
      const nowMs = Date.now();
      // Checkpoint local a cada segundo: fechar o navegador de
      // repente perde no máximo esse trecho, nunca conta fora.
      if (
        segmentStartedAtRef.current &&
        nowMs - segmentStartedAtRef.current >= 1000
      ) {
        accumulatedMsRef.current += nowMs - segmentStartedAtRef.current;
        segmentStartedAtRef.current = nowMs;
        persistTimer();
      }
      setElapsed(Math.floor(currentElapsedMs() / 1000));
      // Heartbeat do ranking: fecha e reabre o trecho no
      // servidor para uma queda não contar o tempo fora.
      if (
        segmentStartedAtRef.current &&
        attemptIdRef.current &&
        modeRef.current === "ranking" &&
        nowMs - lastHeartbeatRef.current >= 15000
      ) {
        lastHeartbeatRef.current = nowMs;
        const id = attemptIdRef.current;
        void pauseQuizAttempt(id).then(() => {
          if (segmentStartedAtRef.current && attemptIdRef.current === id) {
            void resumeQuizAttempt(id);
          }
        });
      }
    };
    update();
    const t = setInterval(update, 500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startedAt, finished, showResult]);

  // Ao abrir o resultado, congela o tempo. Rodada do ranking
  // finaliza a mesma tentativa salva; tempo local só mostra o
  // final e preserva o ranking antigo.
  useEffect(() => {
    if (!showResult || !startedAt || finished) return;
    // Resultado aberto congela: pausa local e o servidor fecha
    // o trecho visível na finalização, sem tempo fora.
    pauseTimer(false);
    const duration = Math.floor(accumulatedMsRef.current / 1000);
    setElapsed(duration);

    if (mode === "local") {
      const localFinished: FinishedTimer = {
        correct: resultCorrect ?? answeredCount,
        total: resultTotal ?? accessibleCount,
        duration,
      };
      setFinished(localFinished);
      if (storedRef.current) {
        const stored = {
          ...storedRef.current,
          pending: false,
          finished: localFinished,
        };
        storedRef.current = stored;
        writeStoredTimer(storageKey, stored);
      }
      return;
    }

    if (!attemptId) return; // RPC de início ainda voltando.
    const finishKey = `${runKey}:${attemptId}`;
    if (finishKeyRef.current === finishKey) return;
    finishKeyRef.current = finishKey;

    const ids = finishQuestionIds?.length ? finishQuestionIds : questionIds;
    const answers = ids
      .filter((qid) => userAnswers[qid] !== undefined)
      .map((qid) => ({ question_id: qid, selected_option: userAnswers[qid] }));

    finishQuizAttempt(attemptId, answers).then(async (result) => {
      if (result) {
        const serverFinished: FinishedTimer = {
          correct: result.correct_count,
          total: result.total_questions,
          duration: result.duration_seconds,
        };
        setFinished(serverFinished);
        setElapsed(serverFinished.duration);
        if (storedRef.current) {
          const stored = {
            ...storedRef.current,
            attemptId,
            pending: false,
            finished: serverFinished,
          };
          storedRef.current = stored;
          writeStoredTimer(storageKey, stored);
        }
      } else {
        // Mostra o tempo local, mas não marca a tentativa como
        // finalizada no aparelho: reabrir o resultado tenta de
        // novo finalizar a mesma tentativa no servidor.
        setFinished({
          correct: resultCorrect ?? answeredCount,
          total: resultTotal ?? accessibleCount,
          duration,
        });
      }
      setRanking(await fetchQuizRanking(quizId));
    });
    // userAnswers/questionIds são a foto do resultado aberto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showResult, startedAt, finished, mode, attemptId, runKey]);

  const showTimerCard =
    ready &&
    (showResult
      ? Boolean(finished || startedAt || ranking.length > 0)
      : ranking.length > 0);

  if (!ready) return null;

  return (
    <>
      {timerActive && (
        <div className="pointer-events-none sticky top-[calc(env(safe-area-inset-top)+80px)] z-30 mx-auto w-full max-w-[1180px] px-3 pt-2 sm:px-4 md:pl-[296px] md:pr-0">
          <div className="mx-auto flex w-full max-w-[816px] justify-end md:px-6">
            <div
              role="timer"
              aria-label={`Cronômetro ${formatDuration(elapsed)}${totalQuestions > 0 ? `, questão ${currentQuestionIndex + 1} de ${totalQuestions}` : ""}`}
              className="inline-flex h-10 max-w-full items-center gap-2 rounded-full border-2 border-[#B8F28B] border-b-4 border-b-[#58CC02] bg-[#F4FFE8] px-3.5 text-xs font-black text-[#3C3C3C] shadow-none [font-family:Nunito,system-ui,sans-serif] sm:text-sm"
            >
              <Timer className="h-4 w-4 shrink-0 text-[#58CC02]" strokeWidth={3} aria-hidden />
              <span className="tabular-nums">{formatDuration(elapsed)}</span>
              {totalQuestions > 0 && (
                <>
                  <span className="h-4 w-0.5 rounded-full bg-[#B8F28B]" aria-hidden />
                  <span className="whitespace-nowrap font-extrabold tabular-nums text-[#777777]">
                    Questão {currentQuestionIndex + 1} de {totalQuestions}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {showTimerCard && (
        <div className="mx-auto w-full max-w-3xl px-4 pt-3">
          <div className="rounded-2xl border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white px-4 py-2.5 font-sans shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-extrabold text-[#3C3C3C]">
                <Timer className="h-4 w-4 text-[#58CC02]" strokeWidth={3} aria-hidden />
                {finished
                  ? `Seu tempo: ${formatDuration(finished.duration)} · ${finished.correct}/${finished.total} acertos`
                  : showResult && startedAt
                    ? "Calculando seu tempo..."
                    : "Ranking desta prova"}
              </div>
              {ranking.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white font-extrabold text-[#777777] shadow-none hover:bg-[#F7F7F7] active:translate-y-0.5 active:border-b-2"
                  onClick={() => setRankingOpen((v) => !v)}
                >
                  {rankingOpen ? "Fechar ranking" : "Ver ranking"}
                </Button>
              )}
            </div>
            {rankingOpen && ranking.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 flex items-center gap-2 text-sm font-extrabold text-[#3C3C3C]">
                  <Trophy className="h-4 w-4 text-amber-500" /> Ranking desta prova (acerto + tempo)
                </div>
                <ol className="space-y-1">
                  {ranking.slice(0, 10).map((r, i) => (
                    <li
                      key={r.user_id}
                      className={`flex items-center justify-between rounded-xl border-2 px-3 py-1.5 text-sm font-semibold text-[#4B4B4B] ${r.user_id === userId ? "border-[#BFE9FF] border-b-4 border-b-[#1CB0F6] bg-white font-extrabold" : "border-transparent"}`}
                    >
                      <span className="flex items-center gap-2">
                        <span className="w-6 font-extrabold text-[#AFAFAF]">{i + 1}º</span>
                        {i === 0 && <Crown className="h-4 w-4 text-amber-500" />}
                        {r.name}{r.user_id === userId ? " (você)" : ""}
                      </span>
                      <span className="font-semibold text-[#777777]">
                        {r.correct_count}/{r.total_questions} · {formatDuration(r.duration_seconds)}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
