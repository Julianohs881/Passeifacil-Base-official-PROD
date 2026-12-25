import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Trophy, Timer, Crown } from "lucide-react";
import {
  startQuizAttempt, finishQuizAttempt, fetchQuizRanking,
  formatDuration, RankingRow,
} from "@/lib/gamification";

interface Props {
  quizId: string;
  userId: string;
  // respostas atuais: questionId -> opção escolhida
  userAnswers: Record<string, number>;
  questionIds: string[];
  showResult: boolean;
}

/**
 * Cronômetro da prova + ranking tempo/acerto (teste de gamificação).
 * O aluno clica "Começar cronômetro" antes de responder; ao concluir a
 * prova, o banco confere acertos e tempo e entra no ranking da prova.
 */
export default function QuizTimerRanking({ quizId, userId, userAnswers, questionIds, showResult }: Props) {
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [finished, setFinished] = useState<{ correct: number; total: number; duration: number } | null>(null);
  const [ranking, setRanking] = useState<RankingRow[]>([]);
  const [starting, setStarting] = useState(false);
  const finishSent = useRef(false);

  useEffect(() => { fetchQuizRanking(quizId).then(setRanking); }, [quizId]);

  useEffect(() => {
    if (!startedAt || finished) return;
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 500);
    return () => clearInterval(t);
  }, [startedAt, finished]);

  useEffect(() => {
    if (!showResult || !attemptId || finishSent.current) return;
    finishSent.current = true;
    const answers = questionIds
      .filter((qid) => userAnswers[qid] !== undefined)
      .map((qid) => ({ question_id: qid, selected_option: userAnswers[qid] }));
    finishQuizAttempt(attemptId, answers).then(async (r) => {
      if (r) setFinished({ correct: r.correct_count, total: r.total_questions, duration: r.duration_seconds });
      setRanking(await fetchQuizRanking(quizId));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showResult, attemptId]);

  const start = async () => {
    setStarting(true);
    const r = await startQuizAttempt(quizId);
    setStarting(false);
    if (r) { setAttemptId(r.attempt_id); setStartedAt(Date.now()); setElapsed(0); }
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pt-4">
      <div className="rounded-2xl border border-green-100 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold text-[#0B1F3A]">
            <Timer className="h-5 w-5 text-green-600" />
            {finished
              ? `Seu tempo: ${formatDuration(finished.duration)} · ${finished.correct}/${finished.total} acertos`
              : startedAt
                ? `Cronômetro: ${formatDuration(elapsed)}`
                : "Valendo ranking? Comece o cronômetro antes de responder"}
          </div>
          {!startedAt && !finished && (
            <Button onClick={start} disabled={starting} className="bg-green-600 font-bold hover:bg-green-700">
              {starting ? "Começando..." : "Começar cronômetro"}
            </Button>
          )}
        </div>
        {ranking.length > 0 && (
          <div className="mt-4">
            <div className="mb-2 flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
              <Trophy className="h-4 w-4 text-amber-500" /> Ranking desta prova (acerto + tempo)
            </div>
            <ol className="space-y-1">
              {ranking.slice(0, 10).map((r, i) => (
                <li key={r.user_id}
                    className={`flex items-center justify-between rounded-lg px-3 py-1.5 text-sm ${r.user_id === userId ? "bg-green-50 font-bold" : ""}`}>
                  <span className="flex items-center gap-2">
                    <span className="w-6 text-slate-500">{i + 1}º</span>
                    {i === 0 && <Crown className="h-4 w-4 text-amber-500" />}
                    {r.name}{r.user_id === userId ? " (você)" : ""}
                  </span>
                  <span className="text-slate-600">
                    {r.correct_count}/{r.total_questions} · {formatDuration(r.duration_seconds)}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}
