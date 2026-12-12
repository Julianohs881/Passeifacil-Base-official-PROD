import React from "react";
import { ArrowLeft, Download, Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import CreateWithAIButton from "@/components/CreateWithAI/CreateWithAIButton";

interface QuizHeaderProps {
  title?: string;
  quizId?: string;
  onAddQuestion?: () => void;
  onQuestionCreated?: () => void;
  isCreator?: boolean;
  onImportQuestion?: () => void;
}

const QuizHeader: React.FC<QuizHeaderProps> = ({ 
  title, 
  quizId, 
  onAddQuestion, 
  onQuestionCreated,
  isCreator,
  onImportQuestion,
}) => {
  const navigate = useNavigate();
  const { isPro } = useAuth();
  const isPROUser = isPro();

  return (
    <div className="border-b border-slate-200/70 bg-white/90 px-4 py-4 backdrop-blur-md">
      <div className="container mx-auto">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate(-1)}
              className="flex items-center gap-2 rounded-full font-bold text-slate-600 hover:bg-green-50 hover:text-[#0B1F3A]"
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar
            </Button>
            {title && (
              <h1 className="font-display text-xl font-extrabold text-[#0B1F3A] truncate">
                {title}
              </h1>
            )}
          </div>
          
          {/* Action buttons - only show for creators */}
          {isCreator && onAddQuestion && (
            <div className="flex items-center gap-2">
              <Button
                onClick={onAddQuestion}
                size="sm"
                className="rounded-full bg-green-600 px-5 font-bold text-white hover:bg-green-700"
              >
                <Plus className="h-4 w-4 mr-2" />
                Adicionar Questão
              </Button>
              {/* Botão Importar Questão - só para PRO */}
              {isPROUser && quizId && onImportQuestion && (
                <Button
                  onClick={onImportQuestion}
                  size="sm"
                  variant="outline"
                  className="rounded-full border-green-300 px-5 font-bold text-green-700 hover:bg-green-50"
                  type="button"
                >
                  <Download className="h-4 w-4 mr-2" />
                  Importar questão
                </Button>
              )}
              {/* Only render the CreateWithAIButton for PRO users */}
              {isPROUser && quizId && onQuestionCreated && (
                <CreateWithAIButton 
                  quizId={quizId}
                  onSuccess={onQuestionCreated}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default QuizHeader;
