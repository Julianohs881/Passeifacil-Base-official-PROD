import React, { useState } from "react";
import { Question } from "../types";
import { Card } from "@/components/ui/card";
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
import { ArrowRight, Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAnswerStats } from "@/hooks/useAnswerStats";
import AnswerStatsComponent from "./Question/AnswerStats";
import { reportQuestion } from "@/lib/questionBank";
import { useToast } from "@/hooks/use-toast";
interface QuestionCardProps {
  question: Question;
  userAnswers: Record<string, number>;
  handleAnswer: (optionIndex: number) => boolean | void;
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
  answeredCount?: number;
  progressTotal?: number;
  retryIncorrectOnly?: boolean;
  retryRemaining?: number;
  showNextButton?: boolean;
  nextButtonLabel?: string;
  onNextButton?: () => void;
  missingCount?: number;
  onGoFirstUnanswered?: () => void;
  floatingTimerActive?: boolean;
  onRestart?: () => void;
  restartLabel?: string;
  restartDescription?: string;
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
  onUpgradeClick,
  answeredCount = 0,
  progressTotal,
  retryIncorrectOnly = false,
  retryRemaining = 0,
  showNextButton = false,
  nextButtonLabel = "Próxima questão",
  onNextButton,
  missingCount = 0,
  onGoFirstUnanswered,
  floatingTimerActive = false,
  onRestart,
  restartLabel,
  restartDescription
}) => {
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [reported, setReported] = useState(false);
  const { toast } = useToast();
  const userAnswer = userAnswers[question.id];
  const isAnswered = userAnswer !== undefined;
  const progressDenominator = Math.max(progressTotal || totalQuestions, 1);
  const progressPercent = Math.min(100, Math.round((answeredCount / progressDenominator) * 100));
  const { stats, loading: statsLoading, error: statsError } = useAnswerStats(
    question.id,
    isAnswered,
    question.options.length,
    question.correct_index,
  );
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
  return <div className={`flex flex-col ${showNextButton && onNextButton ? "pb-32 sm:pb-36" : ""}`}>
      <Card className="mx-auto w-full max-w-3xl rounded-[1.75rem] border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white p-5 font-sans shadow-none sm:p-8">
        {/* Linha discreta de orientação, sem card fixo tampando o enunciado.
            Com o cronômetro ativo, ele já mostra a questão atual no topo. */}
        <div className="mb-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs font-semibold text-[#777777] sm:text-sm">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {!floatingTimerActive && (
                <span className="font-extrabold text-[#1CB0F6]">
                  Questão {currentIndex + 1} de {totalQuestions}
                </span>
              )}
              {retryIncorrectOnly && (
                <span className="font-extrabold text-[#B77900]">
                  Revisão dos erros · faltam {retryRemaining}
                </span>
              )}
            </div>
            <span>
              {answeredCount} respondida{answeredCount === 1 ? "" : "s"} · {progressPercent}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#E5E5E5]" role="progressbar" aria-valuenow={answeredCount} aria-valuemin={0} aria-valuemax={progressDenominator} aria-label="Questões respondidas">
            <div
              className="h-full rounded-full bg-[#58CC02]"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
        {(isCreator || isPROUser) && (
        <div className="mb-2 flex justify-end">
          <QuestionActions question={question} isCreator={isCreator} onOpenEditModal={onOpenEditModal} onOpenDeleteDialog={() => setIsDeleteDialogOpen(true)} onOpenShareDialog={handleOpenShareDialog} />
        </div>
        )}

        <div className="mb-6 whitespace-pre-line text-[17px] font-extrabold leading-[1.55] tracking-[-0.01em] text-[#3C3C3C] [font-family:Nunito,system-ui,sans-serif] sm:text-xl">
          <FormattedText text={question.statement} />
        </div>

        {/* Exibir imagem da questão se existir */}
        {question.image_url && (
          <div className="mb-6">
            <img
              src={question.image_url}
              alt="Imagem da questão"
              className="w-full max-h-96 rounded-3xl border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white object-contain shadow-none"
              onError={(e) => {
                // Fallback caso a imagem não carregue
                const target = e.target as HTMLImageElement;
                target.style.display = 'none';
              }}
            />
          </div>
        )}

        <QuestionOptions question={question} userAnswer={userAnswer} handleAnswer={handleAnswer} />

        <QuestionExplanation explanation={question.explanation} isVisible={isAnswered} />

        {showNextButton && onNextButton && (
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:px-4 md:pl-[296px] md:pr-0">
            <div className="mx-auto w-full max-w-[816px] md:px-6">
              <div className="pointer-events-auto mx-auto w-full max-w-3xl rounded-[1.75rem] border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white p-2 shadow-none">
                <Button
                  type="button"
                  onClick={onNextButton}
                  className="h-14 w-full touch-manipulation rounded-2xl border-b-4 border-b-[#46A302] bg-[#58CC02] text-base font-black uppercase tracking-wide text-white shadow-none transition duration-100 hover:bg-[#61E002] focus-visible:ring-[#58CC02] active:translate-y-[2px] active:border-b-2"
                >
                  {nextButtonLabel}
                  <ArrowRight className="ml-2 h-5 w-5" />
                </Button>
              </div>
            </div>
          </div>
        )}

        {isAnswered && (
          <AnswerStatsComponent
            stats={stats}
            userAnswer={userAnswer}
            loading={statsLoading}
            error={statsError}
          />
        )}

        {/* Uma navegação só, dentro do card e com texto. */}
        {onPrevious && onNext && (
          <div className="mt-6 border-t-2 border-[#E5E5E5] pt-5">
            <QuizNavigationButtons
              currentIndex={currentIndex}
              totalQuestions={totalQuestions}
              onPrevious={onPrevious}
              onNext={onNext}
              isQuestionAccessible={isQuestionAccessible}
              isProUser={isProUser}
              onUpgradeClick={onUpgradeClick}
              missingCount={missingCount}
              onGoFirstUnanswered={onGoFirstUnanswered}
              hideNext={showNextButton}
              onRestart={onRestart}
              restartLabel={restartLabel}
              restartDescription={restartDescription}
            />
          </div>
        )}

        {isAnswered && user && (
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              disabled={reported}
              onClick={async () => {
                const result = await reportQuestion(question.id, "gabarito_errado");
                if (result.ok) setReported(true);
                toast({
                  title: result.ok ? "Reclamação enviada" : "Não deu para enviar",
                  description: result.ok
                    ? "A questão entra na fila de revisão do banco."
                    : result.error || "Tenta de novo em alguns segundos.",
                  variant: result.ok ? "default" : "destructive",
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-extrabold text-[#777777] transition hover:bg-[#FFF1F1] hover:text-[#EA2B2B] disabled:opacity-60"
            >
              <Flag className="h-3.5 w-3.5" />
              {reported ? "Gabarito reclamado" : "Reclamar do gabarito"}
            </button>
          </div>
        )}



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