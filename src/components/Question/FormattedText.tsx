
import React from "react";

interface FormattedTextProps {
  text: string;
}

// Enunciado completo e fácil de ler: parágrafos separados, afirmativas
// (I, II, III, IV...) em linhas próprias e corpo sem negrito.
const AFFIRMATIVE = /^\s*(I{1,3}|IV|V)\s*[.)\-–:]\s+/;
const PORQUE = /^\s*PORQUE\b/i;

const FormattedText: React.FC<FormattedTextProps> = ({ text }) => {
  const blocks = text
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  return (
    <div className="space-y-4 font-normal">
      {blocks.map((block, blockIndex) => {
        const lines = block
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);

        const hasAffirmatives = lines.some(
          (line) => AFFIRMATIVE.test(line) || PORQUE.test(line),
        );

        if (!hasAffirmatives) {
          return (
            <p key={blockIndex} className="font-normal leading-[1.75]">
              {lines.join(" ")}
            </p>
          );
        }

        const parts: string[] = [];
        for (const line of lines) {
          if (AFFIRMATIVE.test(line) || PORQUE.test(line) || parts.length === 0) {
            parts.push(line);
          } else {
            parts[parts.length - 1] = `${parts[parts.length - 1]} ${line}`;
          }
        }

        return (
          <div key={blockIndex} className="space-y-3">
            {parts.map((part, partIndex) => (
              <p key={partIndex} className="pl-1 font-normal leading-[1.75]">
                {part}
              </p>
            ))}
          </div>
        );
      })}
    </div>
  );
};

export default FormattedText;
