import React from "react";
import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import CreateWithAIButton from "@/components/CreateWithAI/CreateWithAIButton";

interface QuizHeaderProps {
  title?: string;
  quizId?: string;
  // Mantidos por compatibilidade com quem chama o header e com fluxos
  // internos de edição/admin. A entrada manual visível foi removida:
  // no topo do quiz só aparece Criar com IA.
  onAddQuestion?: () => void;
  onQuestionCreated?: () => void;
  isCreator?: boolean;
  onImportQuestion?: () => void;
}

const QuizHeader: React.FC<QuizHeaderProps> = ({
  title,
  quizId,
  onQuestionCreated,
  isCreator,
}) => {
  const navigate = useNavigate();

  return (
    <div className="border-b-2 border-[#E5E5E5] bg-white px-3 py-2.5 font-sans sm:px-4 sm:py-4">
      <div className="container mx-auto">
        <div className="flex flex-col gap-2 sm:flex-row sm:gap-3 sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-2 sm:gap-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate(-1)}
              className="flex shrink-0 items-center gap-2 rounded-full font-extrabold text-[#777777] hover:bg-[#F7F7F7] hover:text-[#3C3C3C]"
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar
            </Button>
            {title && (
              <h1 className="min-w-0 break-words text-base font-extrabold sm:text-xl tracking-[-0.01em] text-[#3C3C3C] sm:truncate">
                {title}
              </h1>
            )}
          </div>

          {/* Só Criar com IA para o criador do quiz (grátis no teste,
              assinante e admin; a cota é conferida no botão/servidor). */}
          {isCreator && quizId && onQuestionCreated && (
            <div className="w-full shrink-0 [&>button]:w-full [&>button]:whitespace-nowrap sm:w-auto sm:[&>button]:w-auto">
              <CreateWithAIButton
                quizId={quizId}
                onSuccess={onQuestionCreated}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default QuizHeader;
