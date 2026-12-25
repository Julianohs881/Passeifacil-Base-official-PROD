
import React from "react";
import { CheckCircle, XCircle } from "lucide-react";
import { Question } from "@/types";
import { useAnswerStats } from "@/hooks/useAnswerStats";
import AnswerStatsComponent from "./AnswerStats";

interface QuestionOptionsProps {
  question: Question;
  userAnswer?: number;
  handleAnswer: (optionIndex: number) => void;
}

const QuestionOptions: React.FC<QuestionOptionsProps> = ({
  question,
  userAnswer,
  handleAnswer,
}) => {
  const isAnswered = userAnswer !== undefined;
  const { stats, loading, error } = useAnswerStats(question.id);

  // Function to render the statement with proper line breaks
  const renderFormattedText = (text: string) => {
    return text.split('\n').map((line, index) => (
      <React.Fragment key={index}>
        {line}
        {index < text.split('\n').length - 1 && <br />}
      </React.Fragment>
    ));
  };

  return (
    // key por questão: alternativas remontam limpas ao trocar,
    // sem carregar verde/transição da questão anterior no celular.
    <div key={question.id} className="space-y-3 mt-6 w-full">
      {question.options.map((option, index) => {
        const optionId = `option-${question.id}-${index}`;
        const isSelected = userAnswer === index;
        const isCorrectOption = question.correct_index === index;

        let optionClass =
          "relative p-4 sm:p-5 border-2 rounded-3xl cursor-pointer transition-colors w-full break-words bg-white border-slate-200 text-[#0B1F3A] font-medium select-none touch-manipulation [-webkit-tap-highlight-color:transparent]";

        if (!isAnswered) {
          // Hover só onde existe mouse de verdade. No celular o
          // hover do toque fica preso na mesma posição e a próxima
          // questão já nascia verde, parecendo respondida.
          optionClass +=
            " [@media(hover:hover)]:hover:border-green-400 [@media(hover:hover)]:hover:bg-green-50/60 [@media(hover:hover)]:hover:-translate-y-px";
        } else if (isSelected) {
          optionClass += isCorrectOption
            ? " bg-green-50 border-green-500"
            : " bg-red-50 border-red-400";
        } else if (isCorrectOption) {
          optionClass += " bg-green-50 border-green-500";
        }

        return (
          <div
            key={optionId}
            className={optionClass}
            onClick={() => !isAnswered && handleAnswer(index)}
          >
            <div className="flex items-start">
              <div className="mr-3.5 flex-shrink-0">
                <span
                  className={`flex items-center justify-center h-9 w-9 rounded-full text-sm font-extrabold ${
                    isAnswered && isCorrectOption
                      ? "bg-green-600 text-white"
                      : isAnswered && isSelected
                      ? "bg-red-500 text-white"
                      : "bg-[#0B1F3A] text-white"
                  }`}
                >
                  {String.fromCharCode(65 + index)}
                </span>
              </div>
              <div className="flex-1 pr-8 pt-1.5 leading-relaxed">
                {renderFormattedText(option)}
                {isAnswered && isCorrectOption && (
                  <span className="ml-2 inline-flex rounded-full bg-green-600 px-2 py-0.5 align-middle text-[11px] font-black text-white">
                    ✅ certa
                  </span>
                )}
              </div>
              {isAnswered && isSelected && isCorrectOption && (
                <CheckCircle className="h-5 w-5 text-green-600 ml-2 mt-0.5 flex-shrink-0 absolute right-4 top-1/2 -translate-y-1/2" />
              )}
              {isAnswered && isSelected && !isCorrectOption && (
                <XCircle className="h-5 w-5 text-red-600 ml-2 mt-0.5 flex-shrink-0 absolute right-4 top-1/2 -translate-y-1/2" />
              )}
              {isAnswered && !isSelected && isCorrectOption && (
                <CheckCircle className="h-5 w-5 text-green-600 ml-2 mt-0.5 flex-shrink-0 absolute right-4 top-1/2 -translate-y-1/2" />
              )}
            </div>
          </div>
        );
      })}
      
      {/* Feedback imediato: acertou/errou e qual é a certa, antes
          de mudar sozinho para a próxima questão. */}
      {isAnswered && (
        <div
          role="status"
          className={`rounded-2xl border-2 px-4 py-3 text-center text-base font-black ${
            userAnswer === question.correct_index
              ? "border-green-500 bg-green-50 text-green-800"
              : "border-red-400 bg-red-50 text-red-700"
          }`}
        >
          {userAnswer === question.correct_index
            ? "✅ Acertou!"
            : `❌ Errou. A resposta certa é a ${String.fromCharCode(65 + question.correct_index)}, destacada em verde.`}
        </div>
      )}

      {/* Exibir estatísticas das respostas após o usuário responder */}
      {isAnswered && (
        <AnswerStatsComponent
          stats={stats}
          userAnswer={userAnswer}
          loading={loading}
          error={error}
        />
      )}
    </div>
  );
};

export default QuestionOptions;
