import React from "react";
import CreateWithAIButton from "@/components/CreateWithAI/CreateWithAIButton";

interface QuizEmptyStateProps {
  quizId: string;
  // Mantido por compatibilidade com quem chama; a entrada manual
  // visível foi removida, só aparece Criar com IA.
  onAddQuestion?: () => void;
  onQuestionCreated: () => void;
}

const QuizEmptyState: React.FC<QuizEmptyStateProps> = ({
  quizId,
  onQuestionCreated,
}) => {
  return (
    <div className="text-center py-16 bg-white rounded-2xl shadow-sm">
      <h3 className="text-xl font-semibold text-gray-600 mb-4">
        Este quiz ainda não tem questões
      </h3>
      <p className="text-gray-500 mb-6">
        Crie questões com IA para começar.
      </p>
      <div className="flex justify-center">
        <CreateWithAIButton
          quizId={quizId}
          onSuccess={onQuestionCreated}
        />
      </div>
    </div>
  );
};

export default QuizEmptyState;
