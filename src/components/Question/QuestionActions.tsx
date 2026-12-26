import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Edit, Trash2, Share2, MoreVertical } from "lucide-react";
import { Question } from "@/types";
import { useAuth } from "@/context/AuthContext";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from "@/components/ui/dropdown-menu";

interface QuestionActionsProps {
  question: Question;
  isCreator: boolean;
  onOpenEditModal?: (question: Question) => void;
  onOpenDeleteDialog?: () => void;
  onOpenShareDialog?: () => void;
}

const QuestionActions: React.FC<QuestionActionsProps> = ({
  question,
  isCreator,
  onOpenEditModal,
  onOpenDeleteDialog,
  onOpenShareDialog
}) => {
  const { isPro } = useAuth();
  const isPROUser = isPro();
  
  const canShare = isPROUser && Boolean(onOpenShareDialog);
  const canEdit = isCreator && Boolean(onOpenEditModal);
  const canDelete = isCreator && Boolean(onOpenDeleteDialog);
  if (!canShare && !canEdit && !canDelete) return null;

  return (
    <div className="action-buttons-container py-[4px] flex items-center gap-2 justify-end w-full">
      {/* Menu de três pontos */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon" className="rounded-full text-[#AFAFAF] hover:bg-[#F7F7F7] hover:text-[#4B4B4B]" aria-label="Ações da questão">
            <MoreVertical className="h-5 w-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white font-sans font-semibold text-[#4B4B4B] shadow-none">
          {canShare && (
            <DropdownMenuItem onClick={onOpenShareDialog} className="flex items-center gap-2">
              <Share2 className="h-4 w-4" /> Compartilhar
            </DropdownMenuItem>
          )}
          {canEdit && (
            <DropdownMenuItem onClick={() => onOpenEditModal?.(question)} className="flex items-center gap-2">
              <Edit className="h-4 w-4" /> Editar
            </DropdownMenuItem>
          )}
          {canDelete && (
            <DropdownMenuItem onClick={onOpenDeleteDialog} className="flex items-center gap-2 font-semibold text-[#EA2B2B]">
              <Trash2 className="h-4 w-4" /> Excluir
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};

export default QuestionActions;
