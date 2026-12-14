import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Edit, Trash2, Share2, Info, MoreVertical } from "lucide-react";
import { Question } from "@/types";
import { useAuth } from "@/context/AuthContext";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from "@/components/ui/dropdown-menu";
import { getMonthlyAIUsage } from "@/lib/aiUsage";

interface QuestionActionsProps {
  question: Question;
  isCreator: boolean;
  onOpenEditModal: (question: Question) => void;
  onOpenDeleteDialog: () => void;
  onOpenShareDialog: () => void;
}

const QuestionActions: React.FC<QuestionActionsProps> = ({
  question,
  isCreator,
  onOpenEditModal,
  onOpenDeleteDialog,
  onOpenShareDialog
}) => {
  const { isPro, isAdmin, userProfile } = useAuth();
  const isPROUser = isPro();
  
  // Calculate AI usage metrics for Pro users
  const aiUsage = getMonthlyAIUsage(userProfile);
  const aiQuestionsCreated = aiUsage.used;
  const aiQuestionsLimit = aiUsage.limit;
  const aiQuestionsRemaining = aiUsage.remaining;

  return (
    <div className="action-buttons-container py-[4px] flex items-center gap-2 justify-end w-full">
      {/* AI Usage Info for PRO users */}
      {isPROUser && (
        <TooltipProvider>
          <Tooltip delayDuration={300}>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" className="text-green-600 hover:text-green-700">
                <Info className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent className="p-4 max-w-xs bg-white">
              <div className="space-y-2">
                <p className="font-medium">Uso de IA</p>
                {isAdmin ? (
                  <p className="text-sm text-gray-600">
                    Administrador: criação com IA ilimitada, sem limite mensal.
                  </p>
                ) : (
                  <>
                    <p className="text-sm text-gray-600">
                      Você já criou {aiQuestionsCreated} de {aiQuestionsLimit} questões com IA neste mês.
                    </p>
                    <p className="text-sm text-gray-600">
                      Restam {aiQuestionsRemaining} de {aiQuestionsLimit} neste mês, renova em {aiUsage.renewsAtLabel}.
                    </p>
                  </>
                )}
              </div>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
      {/* Menu de três pontos */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="text-gray-600 hover:text-green-700">
            <MoreVertical className="h-5 w-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="bg-white border border-gray-200 shadow-lg">
          {isPROUser && (
            <DropdownMenuItem onClick={onOpenShareDialog} className="flex items-center gap-2">
              <Share2 className="h-4 w-4" /> Compartilhar
            </DropdownMenuItem>
          )}
          {isCreator && (
            <DropdownMenuItem onClick={() => onOpenEditModal(question)} className="flex items-center gap-2">
              <Edit className="h-4 w-4" /> Editar
            </DropdownMenuItem>
          )}
          {isCreator && (
            <DropdownMenuItem onClick={onOpenDeleteDialog} className="flex items-center gap-2 text-red-600">
              <Trash2 className="h-4 w-4" /> Excluir
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};

export default QuestionActions;
