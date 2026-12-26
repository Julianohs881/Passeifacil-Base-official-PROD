import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Trophy, Timer, Crown } from "lucide-react";
import {
  startQuizAttempt, finishQuizAttempt, fetchQuizRanking,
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

  const questionSignature = questionIds.join("|");
  const storageKey =
    `quiz_timer_${quizId}_${sessionId || "base"}_${userId}`;
  const complete = accessibleCount > 0 && answeredCount >= accessibleCount;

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
        storedRef.current = resumed;
        writeStoredTimer(storageKey, resumed);
        setAttemptId(resumed.attemptId);
        setStartedAt(resumed.startedAt);
        setElapsed(Math.max(0, Math.floor((now - resumed.startedAt) / 1000)));
        setFinished(null);
        setMode(resumed.mode);

        if (pendingRequest) {
          pendingRequest.then((result) => {
            if (initializedRunRef.current !== runKey) return;
            if (!result) {
              const local = { ...resumed, mode: "local" as TimerMode, pending: false };
              storedRef.current = local;
              writeStoredTimer(storageKey, local);
              setMode("local");
              return;
            }
            const serverStartedAt = Date.parse(result.started_at);
            const confirmed: StoredTimer = {
              ...resumed,
              attemptId: result.attempt_id,
              startedAt: Number.isFinite(serverStartedAt)
                ? serverStartedAt
                : resumed.startedAt,
              mode: "ranking",
              pending: false,
            };
            storedRef.current = confirmed;
            writeStoredTimer(storageKey, confirmed);
            setAttemptId(confirmed.attemptId);
            setStartedAt(confirmed.startedAt);
            setMode("ranking");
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
    const initial: StoredTimer = {
      attemptId: null,
      startedAt: now,
      mode: shouldRank ? "ranking" : "local",
      pending: shouldRank,
      runKind,
      questionSignature,
      finished: null,
    };
    storedRef.current = initial;
    writeStoredTimer(storageKey, initial);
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
        const local: StoredTimer = { ...initial, mode: "local", pending: false };
        storedRef.current = local;
        writeStoredTimer(storageKey, local);
        setMode("local");
        return;
      }
      const serverStartedAt = Date.parse(result.started_at);
      const confirmed: StoredTimer = {
        ...initial,
        attemptId: result.attempt_id,
        startedAt: Number.isFinite(serverStartedAt) ? serverStartedAt : now,
        pending: false,
      };
      storedRef.current = confirmed;
      writeStoredTimer(storageKey, confirmed);
      setAttemptId(confirmed.attemptId);
      setStartedAt(confirmed.startedAt);
      setMode("ranking");
    });
    // answeredCount/accessibleCount são a foto da abertura da
    // rodada; mudar ao responder não pode reiniciar o relógio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, runKey]);

  useEffect(() => {
    if (!startedAt || finished || showResult) return;
    const update = () =>
      setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    update();
    const t = setInterval(update, 500);
    return () => clearInterval(t);
  }, [startedAt, finished, showResult]);

  // Ao abrir o resultado, congela o tempo. Rodada do ranking
  // finaliza a mesma tentativa salva; tempo local só mostra o
  // final e preserva o ranking antigo.
  useEffect(() => {
    if (!showResult || !startedAt || finished) return;
    const duration = Math.max(
      0,
      Math.floor((Date.now() - startedAt) / 1000),
    );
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
