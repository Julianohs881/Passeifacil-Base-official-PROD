import React from 'react';
import { Button } from '@/components/ui/button';
import { RefreshCw, RotateCcw } from 'lucide-react';
import MoreQuestions from '@/components/QuestionBank/TrainingTab';
import PasseiCharacter from '@/components/PasseiCharacters';

interface QuizResultProps {
  correctAnswers: number;
  totalQuestions: number;
  percentage: number;
  onRetryIncorrect: () => void;
  onRetryAll: () => void;
  isRetry?: boolean;
  quizId?: string;
  incorrectAnswers?: number;
  quizTotalQuestions?: number;
  lockedQuestions?: number;
  previousResult?: {
    correctAnswers: number;
    totalQuestions: number;
    percentage: number;
  };
}

const QuizResult: React.FC<QuizResultProps> = ({
  correctAnswers,
  totalQuestions,
  percentage,
  onRetryIncorrect,
  onRetryAll,
  isRetry = false,
  quizId,
  incorrectAnswers: incorrectProp,
  quizTotalQuestions,
  lockedQuestions = 0,
  previousResult,
}) => {
  const incorrectAnswers = incorrectProp ?? Math.max(totalQuestions - correctAnswers, 0);
  const isPerfect = percentage === 100 && totalQuestions > 0;
  const isGood = percentage >= 70;
  const improvement = previousResult
    ? correctAnswers - previousResult.correctAnswers
    : 0;

  const message = isPerfect
    ? 'Você acertou todas!'
    : isGood
      ? 'Bom trabalho!'
      : 'Quiz concluído';

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 px-1 py-2 sm:py-4">
      <section className="rounded-[2rem] border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
        <div className="mb-1 flex justify-center" aria-hidden="true">
          <PasseiCharacter
            variant="result"
            bodyColor={isPerfect || isGood ? "#22c55e" : "#f59e0b"}
            className="h-36 w-36 sm:h-44 sm:w-44"
            label=""
          />
        </div>
        <h1 className="font-display text-3xl font-extrabold text-[#0B1F3A]">{message}</h1>
        <p className="mt-3 text-5xl font-black text-[#0B1F3A]">
          {correctAnswers}<span className="text-2xl text-slate-400">/{totalQuestions}</span>
        </p>
        <p className="mt-1 text-sm font-bold text-slate-600">
          {correctAnswers} acerto{correctAnswers === 1 ? '' : 's'} · {incorrectAnswers} erro{incorrectAnswers === 1 ? '' : 's'} · aproveitamento de {percentage}%
        </p>
        <div className="mx-auto mt-5 max-w-md">
          <div className="mb-2 flex justify-between text-sm font-semibold text-slate-600">
            <span>Aproveitamento</span>
            <span>{percentage}%</span>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100} aria-label="Aproveitamento">
            <div
              className={`h-full rounded-full ${isPerfect || isGood ? 'bg-green-500' : 'bg-amber-500'}`}
              style={{ width: `${Math.min(Math.max(percentage, 0), 100)}%` }}
            />
          </div>
        </div>
        {lockedQuestions > 0 && (
          <p className="mx-auto mt-4 max-w-md rounded-2xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
            Você fez {totalQuestions} de {quizTotalQuestions || totalQuestions + lockedQuestions} {(quizTotalQuestions || totalQuestions + lockedQuestions) === 1 ? 'questão' : 'questões'}.
            {lockedQuestions === 1
              ? ' A outra é Premium e não contou como erro.'
              : ` As outras ${lockedQuestions} são Premium e não contaram como erro.`}
          </p>
        )}
        {isRetry && previousResult && (
          <p className="mt-4 text-sm font-bold text-slate-600">
            Antes {previousResult.correctAnswers}/{previousResult.totalQuestions} ({previousResult.percentage}%)
            {' → '}agora {correctAnswers}/{totalQuestions} ({percentage}%)
            {improvement > 0 ? ` · +${improvement} acerto${improvement === 1 ? '' : 's'}` : ''}
          </p>
        )}
      </section>

      {/* Fim do quiz, só dois botões claros: revisar os próprios
          erros ou refazer o quiz inteiro. */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {incorrectAnswers > 0 ? (
          <>
            <Button
              onClick={onRetryIncorrect}
              size="lg"
              className="h-14 rounded-full bg-[#58CC02] font-black text-white shadow-[0_4px_0_#46A302] transition hover:bg-[#61E002] active:translate-y-0.5 active:shadow-none"
            >
              <RotateCcw className="mr-2 h-5 w-5" />
              {incorrectAnswers === 1 ? 'Revisar meu erro' : `Revisar meus erros (${incorrectAnswers})`}
            </Button>
            <Button
              onClick={onRetryAll}
              variant="outline"
              size="lg"
              className="h-14 rounded-full border-2 border-[#58CC02] bg-white font-black text-[#46A302] shadow-[0_4px_0_#D7FFB8] transition hover:bg-[#F4FFE8] active:translate-y-0.5 active:shadow-none"
            >
              <RefreshCw className="mr-2 h-5 w-5" />
              Refazer todo o quiz
            </Button>
          </>
        ) : (
          <Button
            onClick={onRetryAll}
            size="lg"
            className="h-14 rounded-full bg-[#58CC02] font-black text-white shadow-[0_4px_0_#46A302] transition hover:bg-[#61E002] active:translate-y-0.5 active:shadow-none sm:col-span-2"
          >
            <RefreshCw className="mr-2 h-5 w-5" />
            Refazer todo o quiz
          </Button>
        )}
      </div>


      <MoreQuestions quizId={quizId} />
    </div>
  );
};

export default QuizResult;
