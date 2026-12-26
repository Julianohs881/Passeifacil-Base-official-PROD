
import React from "react";
import { Button } from "@/components/ui/button";
import { Sparkles } from "lucide-react";
import { useAIQuestion } from "./useAIQuestion";
import AIQuestionModal, { type AIContentType, type AIGenerateOptions, type AIQuestionMode } from "./AIQuestionModal";
import { useAuth } from "@/context/AuthContext";
import { useState } from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { getMonthlyAIUsage } from "@/lib/aiUsage";

interface CreateWithAIButtonProps {
  quizId: string;
  onSuccess: () => void;
  autoOpen?: boolean;
  onCloseAuto?: () => void;
}

const CreateWithAIButton: React.FC<CreateWithAIButtonProps> = ({ quizId, onSuccess, autoOpen = false, onCloseAuto }) => {
  const [isModalOpen, setIsModalOpen] = useState(autoOpen);
  const { isLoading, processingStep, createQuestionWithAI } = useAIQuestion({ quizId, onSuccess });
  const { userProfile, hasReachedAILimit, isAdmin, isPro } = useAuth();

  // Calculate AI usage metrics
  const aiUsage = getMonthlyAIUsage(userProfile, new Date(), isPro());
  const aiQuestionsCreated = aiUsage.used;
  const aiQuestionsLimit = aiUsage.limit;
  const aiQuestionsRemaining = aiUsage.remaining;
  const limitReached = hasReachedAILimit();

  const handleGenerate = async (
    content: string,
    contentType: AIContentType,
    selectedMode: AIQuestionMode,
    options?: AIGenerateOptions
  ) => {
    const success = await createQuestionWithAI(content, contentType, selectedMode, options);
    if (success) {
      setIsModalOpen(false);
    }
    return success;
  };

  const openModal = () => setIsModalOpen(true);
  const closeModal = () => {
    if (!isLoading) {
      setIsModalOpen(false);
      onCloseAuto?.();
    }
  };

  return (
    <>
      <TooltipProvider>
        <Tooltip delayDuration={300}>
          <TooltipTrigger asChild>
            <span>
              <Button
                variant="ghost" 
                size="sm"
                className={`flex items-center gap-1 transition-colors border-0 ${
                  limitReached
                    ? "text-gray-400 hover:text-gray-500 cursor-not-allowed"
                    : "text-gray-600 hover:text-blue-600 hover:bg-blue-50"
                }`}
                onClick={limitReached ? undefined : openModal}
                disabled={limitReached}
              >
                <Sparkles className="h-4 w-4" />
                <span>Criar com IA</span>
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent className="z-40 p-4 max-w-xs bg-white">
            <div className="space-y-2">
              <p className="font-medium">Uso de IA</p>
              {!isPro() ? (
                <p className="text-sm text-gray-600">Criar com IA é grátis. Premium libera mais IA e as provas da comunidade.</p>
              ) : isAdmin ? (
                <p className="text-sm text-gray-600">
                  Administrador: criação com IA ilimitada, sem limite mensal.
                </p>
              ) : (
                <>
                  <p className="text-sm text-gray-600">
                    Você já criou {aiQuestionsCreated} de {aiQuestionsLimit} questões com IA neste mês.
                  </p>
                  <p className="text-sm text-gray-600">
                    {limitReached
                      ? `Você atingiu o limite deste mês. Renova em ${aiUsage.renewsAtLabel}.`
                      : `Restam ${aiQuestionsRemaining} de ${aiQuestionsLimit} neste mês, renova em ${aiUsage.renewsAtLabel}.`}
                  </p>
                </>
              )}
            </div>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      
      <AIQuestionModal
        isOpen={isModalOpen}
        onClose={closeModal}
        isLoading={isLoading}
        processingStep={processingStep}
        onGenerate={handleGenerate}
      />
    </>
  );
};

export default CreateWithAIButton;
