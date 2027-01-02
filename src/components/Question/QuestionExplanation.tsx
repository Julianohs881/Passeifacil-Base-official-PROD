import React from "react";

interface QuestionExplanationProps {
  explanation: string;
  isVisible: boolean;
}

/** Quebra a explicação em 2 ou 3 tópicos curtos.
 *  Nova já vem separada por linha; antiga em texto corrido é quebrada em frases. */
export function explanationTopics(explanation: string): string[] {
  const clean = (t: string) => t.replace(/^\s*(?:[•\-*]|\d+[.)])\s*/, "").trim();
  const lines = explanation.split(/\n+/).map(clean).filter(Boolean);
  if (lines.length >= 2) return lines.slice(0, 3).length === lines.length ? lines : [...lines.slice(0, 2), lines.slice(2).join(" ")];
  const text = lines[0] ?? "";
  if (!text) return [];
  const sentences = (text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [text]).map((t) => t.trim()).filter(Boolean);
  if (sentences.length <= 3) return sentences;
  // Mais de 3 frases: agrupa sem perder texto, no máximo 3 tópicos.
  const per = Math.ceil(sentences.length / 3);
  return [0, 1, 2].map((i) => sentences.slice(i * per, (i + 1) * per).join(" ")).filter(Boolean);
}

const QuestionExplanation: React.FC<QuestionExplanationProps> = ({
  explanation,
  isVisible,
}) => {
  if (!isVisible || !explanation?.trim()) {
    return null;
  }
  const topics = explanationTopics(explanation);
  if (topics.length === 0) return null;

  return (
    <div className="mt-4 w-full rounded-2xl border-2 border-[#BFE9FF] border-b-4 border-b-[#1CB0F6] bg-white p-4 font-sans shadow-none">
      <p className="mb-1 font-extrabold text-[#1CB0F6]">Explicação</p>
      <ul className="list-disc space-y-1 pl-5 font-semibold leading-relaxed text-[#4B4B4B]">
        {topics.map((topic, index) => (
          <li key={index}>{topic}</li>
        ))}
      </ul>
    </div>
  );
};

export default QuestionExplanation;
