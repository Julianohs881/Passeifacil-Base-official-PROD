import React, { useState } from "react";
import { Question } from "../types";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/context/AuthContext";
import { ShareCodeDialog } from "./Share/ShareCodeDialog";
import QuizNavigationButtons from "./QuizNavigationButtons";

import CommentSection from "./Comments/CommentSection";

// Import new components
import QuestionActions from "./Question/QuestionActions";
import QuestionOptions from "./Question/QuestionOptions";
import QuestionExplanation from "./Question/QuestionExplanation";
import DeleteQuestionDialog from "./Question/DeleteQuestionDialog";
import { useQuestionShare } from "./Question/useQuestionShare";
import FormattedText from "./Question/FormattedText";
interface QuestionCardProps {
  question: Question;
  userAnswers: Record<string, number>;
  handleAnswer: (optionIndex: number) => void;
  onOpenAddModal: () => void;
  onOpenEditModal: (question: Question) => void;
  onDeleteQuestion: (id: string) => void;
  currentIndex: number;
  totalQuestions: number;
  isPublicQuiz?: boolean;
  onPrevious?: () => void;
  onNext?: () => void;
  isQuestionAccessible?: (index: number) => boolean;
  isProUser?: boolean;
  onUpgradeClick?: () => void;
}
const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  userAnswers,
  handleAnswer,
  onOpenAddModal,
  onOpenEditModal,
  onDeleteQuestion,
  currentIndex,
  totalQuestions,
  isPublicQuiz = false,
  onPrevious,
  onNext,
  isQuestionAccessible,
  isProUser = true,
  onUpgradeClick
}) => {
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const userAnswer = userAnswers[question.id];
  const isAnswered = userAnswer !== undefined;
  const {
    user,
    isPro
  } = useAuth();

  // Check if the current user is the creator of the quiz
  const isCreator = user?.id === question.user_id;
  const isPROUser = isPro();

  // Use the share hook
  const {
    shareCode,
    isLoadingShareCode,
    isShareDialogOpen,
    handleOpenShareDialog,
    handleCloseShareDialog
  } = useQuestionShare(question, isPROUser);
  return <div className="flex flex-col h-full">
      <Card className="mx-auto w-full max-w-3xl flex-1 overflow-auto rounded-[2rem] border-slate-200/70 p-5 shadow-[0_2px_10px_rgba(11,31,58,0.06),0_16px_40px_rgba(11,31,58,0.07)] sm:p-8">
        <div className="mb-6">
          <div className="mb-3 flex items-center justify-between gap-3">
            <Badge className="rounded-full bg-green-100 px-3 py-1 text-sm font-bold text-green-700 hover:bg-green-100">
              Questão {currentIndex + 1} de {totalQuestions}
            </Badge>
            <span className="text-sm font-semibold text-slate-500">
              {totalQuestions > 0 ? Math.round(((currentIndex + 1) / totalQuestions) * 100) : 0}%
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={currentIndex + 1} aria-valuemin={1} aria-valuemax={totalQuestions}>
            <div
              className="h-full rounded-full bg-gradient-to-r from-green-500 to-emerald-500 transition-all duration-300"
              style={{ width: `${totalQuestions > 0 ? ((currentIndex + 1) / totalQuestions) * 100 : 0}%` }}
            />
          </div>
        </div>
        <div className="flex flex-col sm:flex-row justify-end items-start gap-3 mb-4">
          
          <QuestionActions question={question} isCreator={isCreator} onOpenEditModal={onOpenEditModal} onOpenDeleteDialog={() => setIsDeleteDialogOpen(true)} onOpenShareDialog={handleOpenShareDialog} />
        </div>

        <div className="mb-6 whitespace-pre-line text-lg font-medium leading-relaxed text-[#0B1F3A]">
          <FormattedText text={question.statement} />
        </div>

        {/* Exibir imagem da questão se existir */}
        {question.image_url && (
          <div className="mb-6">
            <img
              src={question.image_url}
              alt="Imagem da questão"
              className="w-full max-h-96 object-contain rounded-3xl border border-slate-200 shadow-sm"
              onError={(e) => {
                // Fallback caso a imagem não carregue
                const target = e.target as HTMLImageElement;
                target.style.display = 'none';
              }}
            />
          </div>
        )}

        <QuestionOptions question={question} userAnswer={userAnswer} handleAnswer={handleAnswer} />

        {/* Navigation Buttons - show for all devices below the question */}
        {onPrevious && onNext && (
          <div className="mt-8 flex justify-center border-t border-slate-100 pt-6">
            <QuizNavigationButtons 
              currentIndex={currentIndex} 
              totalQuestions={totalQuestions} 
              onPrevious={onPrevious} 
              onNext={onNext}
              isQuestionAccessible={isQuestionAccessible}
              isProUser={isProUser}
              onUpgradeClick={onUpgradeClick}
            />
          </div>
        )}


        <QuestionExplanation explanation={question.explanation} isVisible={isAnswered} />



        {/* Comments section - only for public quizzes and PRO users */}
        {isPublicQuiz && isPROUser && <CommentSection questionId={question.id} userAnswer={userAnswer} isPublicQuiz={isPublicQuiz} />}
      </Card>

      {/* Delete Question Dialog */}
      <DeleteQuestionDialog isOpen={isDeleteDialogOpen} onClose={() => setIsDeleteDialogOpen(false)} onDelete={() => onDeleteQuestion(question.id)} />

      {/* Share Dialog - only if PRO user */}
      {isPROUser && <ShareCodeDialog isOpen={isShareDialogOpen} onClose={handleCloseShareDialog} title={question.statement.length > 40 ? question.statement.substring(0, 40) + "..." : question.statement} code={isLoadingShareCode ? null : shareCode} type="question" />}
    </div>;
};
export default QuestionCard;