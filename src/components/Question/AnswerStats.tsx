import React from 'react';
import { BarChart3, Check } from 'lucide-react';
import { AnswerStats } from '@/types';

interface AnswerStatsProps {
  stats: AnswerStats[];
  userAnswer?: number;
  loading?: boolean;
  error?: string | null;
}

// Abaixo disso a amostra não diz nada e só ocupa tela.
const MIN_RESPONSES = 10;

const AnswerStatsComponent: React.FC<AnswerStatsProps> = ({
  stats,
  userAnswer,
  loading,
  error
}) => {
  // Estatística é apoio: se falhar ou demorar, some sem empurrar
  // a explicação nem assustar o aluno no meio do estudo.
  if (loading || error) return null;

  if (!stats || stats.length === 0) {
    return null;
  }

  const totalResponses = stats.reduce((sum, stat) => sum + stat.count, 0);

  if (totalResponses < MIN_RESPONSES) {
    return null;
  }

  const orderedStats = [...stats].sort((a, b) => a.optionIndex - b.optionIndex);

  return (
    <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5">
      <div className="mb-1.5 flex items-center gap-1.5 text-slate-700">
        <BarChart3 className="h-3.5 w-3.5" />
        <span className="text-xs font-semibold">Respostas da comunidade</span>
        <span className="text-xs text-slate-500">· {totalResponses} pessoas</span>
      </div>

      <div className="space-y-1">
        {orderedStats.map((stat) => {
          const optionLetter = String.fromCharCode(65 + stat.optionIndex);
          const isUserAnswer = userAnswer === stat.optionIndex;

          return (
            <div
              key={stat.optionIndex}
              className={`flex items-center gap-2 rounded-lg px-1.5 py-1 ${
                isUserAnswer ? 'bg-sky-100/70 ring-1 ring-sky-300' : ''
              }`}
            >
              <span
                className={`w-4 shrink-0 text-xs font-bold ${
                  stat.isCorrect ? 'text-green-700' : 'text-slate-600'
                }`}
              >
                {optionLetter}
              </span>

              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    stat.isCorrect ? 'bg-green-500' : 'bg-sky-400'
                  }`}
                  style={{ width: `${stat.percentage}%` }}
                />
              </div>

              <span className="w-9 shrink-0 text-right text-xs font-medium text-slate-600">
                {stat.percentage}%
              </span>

              <span className="flex w-10 shrink-0 items-center gap-0.5 text-[11px] font-semibold">
                {stat.isCorrect && <Check className="h-3.5 w-3.5 text-green-600" />}
                {isUserAnswer && <span className="text-sky-700">você</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default AnswerStatsComponent;
