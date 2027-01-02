
import React, { useEffect, useRef } from "react";
import { CheckCircle, XCircle } from "lucide-react";
import { Question } from "@/types";
import PasseiCharacter from "@/components/PasseiCharacters";
import { detectTrueFalse, trueFalseLabel } from "@/lib/trueFalse";

interface QuestionOptionsProps {
  question: Question;
  userAnswer?: number;
  handleAnswer: (optionIndex: number) => boolean | void;
}

const QuestionOptions: React.FC<QuestionOptionsProps> = ({
  question,
  userAnswer,
  handleAnswer,
}) => {
  const isAnswered = userAnswer !== undefined;
  const answeringRef = useRef<string | null>(null);
  // 2 opções Verdadeiro/Falso viram botões grandes V/F lado a lado.
  const trueFalse = detectTrueFalse(question.options);

  // Trocar de questão limpa a trava de toque duplo da anterior.
  useEffect(() => {
    answeringRef.current = null;
  }, [question.id]);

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
    <div key={question.id} className={trueFalse ? "mt-4 grid w-full grid-cols-2 gap-2.5 sm:mt-6 sm:gap-3" : "mt-4 w-full space-y-2.5 sm:mt-6 sm:space-y-3"} role="radiogroup" aria-label={trueFalse ? "Verdadeiro ou falso" : "Alternativas"}>
      {question.options.map((option, index) => {
        const optionId = `option-${question.id}-${index}`;
        const isSelected = userAnswer === index;
        const isCorrectOption = question.correct_index === index;

        let optionClass =
          "relative w-full cursor-pointer select-none break-words rounded-2xl border-2 border-b-4 border-[#E5E5E5] border-b-[#D9D9D9] bg-white p-3 text-[15px] font-semibold leading-snug sm:leading-relaxed text-[#4B4B4B] shadow-none transition-[border-color,transform] duration-100 [font-family:Nunito,system-ui,sans-serif] touch-manipulation [-webkit-tap-highlight-color:transparent] active:translate-y-[2px] active:border-b-2 sm:p-5 sm:text-base";

        if (!isAnswered) {
          // Hover só onde existe mouse de verdade. No celular o
          // hover do toque fica preso na mesma posição e a próxima
          // questão já nascia verde, parecendo respondida.
          optionClass +=
            " [@media(hover:hover)]:hover:border-[#84D8FF] [@media(hover:hover)]:hover:border-b-[#1CB0F6] [@media(hover:hover)]:hover:bg-white";
        } else if (isSelected) {
          optionClass += isCorrectOption
            ? " border-[#A5ED6E] border-b-[#58CC02] bg-white"
            : " border-[#FFB2B2] border-b-[#FF4B4B] bg-white";
        } else if (isCorrectOption) {
          optionClass += " border-[#A5ED6E] border-b-[#58CC02] bg-white";
        }

        return (
          <button
            type="button"
            key={optionId}
            role="radio"
            aria-checked={isSelected}
            disabled={isAnswered}
            className={`${optionClass} ${trueFalse ? "text-center" : "text-left"} disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1CB0F6] focus-visible:ring-offset-2`}
            onClick={() => {
              if (isAnswered || answeringRef.current === question.id) return;
              answeringRef.current = question.id;
              // Se a página recusar o toque (trava curta de 450ms
              // ao trocar de questão), solta na hora: o próximo
              // toque deliberado responde normal, sem ficar travado.
              if (handleAnswer(index) === false) {
                answeringRef.current = null;
              }
            }}
          >
            <div className={trueFalse ? "flex flex-col items-center gap-2 text-center" : "flex items-start"}>
              <div className="mr-3.5 flex-shrink-0">
                <span
                  className={`flex items-center justify-center rounded-full font-black shadow-none ${trueFalse ? "h-11 w-11 text-xl sm:h-14 sm:w-14 sm:text-2xl" : "h-9 w-9 text-sm sm:h-10 sm:w-10"} ${
                    isAnswered && isCorrectOption
                      ? "bg-[#58CC02] text-white"
                      : isAnswered && isSelected
                      ? "bg-[#FF4B4B] text-white"
                      : trueFalse && trueFalse[index] === "F"
                      ? "bg-[#FF9600] text-white"
                      : "bg-[#1CB0F6] text-white"
                  }`}
                >
                  {trueFalse ? trueFalse[index] : String.fromCharCode(65 + index)}
                </span>
              </div>
              <div className={`flex-1 pr-8 pt-1.5 leading-snug sm:pt-2 sm:leading-relaxed ${isAnswered && (isSelected || isCorrectOption) ? "font-extrabold text-[#3C3C3C]" : "font-semibold text-[#4B4B4B]"}`}>
                {trueFalse ? trueFalseLabel(trueFalse[index]) : renderFormattedText(option)}
                {isAnswered && isCorrectOption && (
                  <span className="ml-2 inline-flex rounded-full bg-[#58CC02] px-2 py-0.5 align-middle text-[11px] font-black text-white">
                    ✅ certa
                  </span>
                )}
                {isAnswered && isSelected && (
                  <span className={`ml-2 inline-flex rounded-full px-2 py-0.5 align-middle text-[11px] font-black text-white ${isCorrectOption ? "bg-[#1CB0F6]" : "bg-[#FF4B4B]"}`}>
                    sua resposta
                  </span>
                )}
              </div>
              {isAnswered && isSelected && isCorrectOption && (
                <CheckCircle className="h-5 w-5 text-[#58CC02] ml-2 mt-0.5 flex-shrink-0 absolute right-4 top-1/2 -translate-y-1/2" />
              )}
              {isAnswered && isSelected && !isCorrectOption && (
                <XCircle className="h-5 w-5 text-[#FF4B4B] ml-2 mt-0.5 flex-shrink-0 absolute right-4 top-1/2 -translate-y-1/2" />
              )}
              {isAnswered && !isSelected && isCorrectOption && (
                <CheckCircle className="h-5 w-5 text-[#58CC02] ml-2 mt-0.5 flex-shrink-0 absolute right-4 top-1/2 -translate-y-1/2" />
              )}
            </div>
          </button>
        );
      })}
      
      {/* Feedback imediato: acertou/errou e qual é a certa, antes
          de mudar sozinho para a próxima questão. */}
      {isAnswered && (
        <div
          role="status"
          className={`${trueFalse ? "col-span-2 " : ""}pf-feedback-in flex items-center justify-center gap-3 rounded-2xl border-2 border-b-4 bg-white px-4 py-2 text-center text-base font-extrabold shadow-none ${
            userAnswer === question.correct_index
              ? "border-[#A5ED6E] border-b-[#58CC02] text-[#46A302]"
              : "border-[#FFB2B2] border-b-[#FF4B4B] text-[#EA2B2B]"
          }`}
        >
          <PasseiCharacter
            variant={userAnswer === question.correct_index ? "correct" : "wrong"}
            bodyColor={userAnswer === question.correct_index ? "#58CC02" : "#1CB0F6"}
            className="h-16 w-16 shrink-0 sm:h-28 sm:w-28"
            label=""
          />
          <span>
            {userAnswer === question.correct_index
              ? "✅ Acertou!"
              : trueFalse ? `❌ Errou. A resposta certa é ${trueFalseLabel(trueFalse[question.correct_index])} (${trueFalse[question.correct_index]}), destacada em verde.` : `❌ Errou. A resposta certa é a ${String.fromCharCode(65 + question.correct_index)}, destacada em verde.`}
          </span>
        </div>
      )}

    </div>
  );
};

export default QuestionOptions;
