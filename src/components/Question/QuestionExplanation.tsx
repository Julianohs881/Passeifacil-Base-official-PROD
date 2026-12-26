
import React from "react";

interface QuestionExplanationProps {
  explanation: string;
  isVisible: boolean;
}

const QuestionExplanation: React.FC<QuestionExplanationProps> = ({
  explanation,
  isVisible,
}) => {
  if (!isVisible || !explanation) {
    return null;
  }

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
    <div className="mt-4 w-full rounded-2xl border-2 border-[#BFE9FF] border-b-4 border-b-[#1CB0F6] bg-white p-4 font-sans shadow-none">
      <p className="mb-1 font-extrabold text-[#1CB0F6]">Explicação</p>
      <div className="whitespace-pre-line font-semibold leading-relaxed text-[#4B4B4B]">
        {renderFormattedText(explanation)}
      </div>
    </div>
  );
};

export default QuestionExplanation;
