
import { ArrowLeft, ArrowRight, Crown, RotateCcw } from "lucide-react";
import { Button } from "./ui/button";
import { useToast } from "@/hooks/use-toast";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

interface QuizNavigationButtonsProps {
  currentIndex: number;
  totalQuestions: number;
  onPrevious: () => void;
  onNext: () => void;
  className?: string;
  isQuestionAccessible?: (index: number) => boolean;
  isProUser?: boolean;
  onUpgradeClick?: () => void;
  missingCount?: number;
  onGoFirstUnanswered?: () => void;
  hideNext?: boolean;
  hidePrevious?: boolean;
  onRestart?: () => void;
  restartLabel?: string;
  restartDescription?: string;
}

const QuizNavigationButtons = ({
  currentIndex,
  totalQuestions,
  onPrevious,
  onNext,
  className = "",
  isQuestionAccessible,
  isProUser = true,
  onUpgradeClick,
  missingCount = 0,
  onGoFirstUnanswered,
  hideNext = false,
  hidePrevious = false,
  onRestart,
  restartLabel = "Refazer prova",
  restartDescription = "Suas respostas desta rodada serão apagadas.",
}: QuizNavigationButtonsProps) => {
  const { toast } = useToast();
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);
  const [isRestartModalOpen, setIsRestartModalOpen] = useState(false);

  const isLast = currentIndex >= totalQuestions - 1;
  const handleNext = () => {
    if (isLast) {
      if (missingCount > 0 && onGoFirstUnanswered) {
        onGoFirstUnanswered();
        return;
      }
      toast({
        title: "Última questão",
        description: "Você já está na última questão."
      });
    } else {
      const nextIndex = currentIndex + 1;
      // Verificar se a próxima questão está acessível
      if (!isProUser && isQuestionAccessible && !isQuestionAccessible(nextIndex)) {
        setIsUpgradeModalOpen(true);
        return;
      }
      onNext();
    }
  };

  const handlePrevious = () => {
    if (currentIndex > 0) {
      const prevIndex = currentIndex - 1;
      // Verificar se a questão anterior está acessível
      if (!isProUser && isQuestionAccessible && !isQuestionAccessible(prevIndex)) {
        setIsUpgradeModalOpen(true);
        return;
      }
      onPrevious();
    }
  };

  return (
    <>
      <div className={`flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-3 ${className}`}>
        {!hidePrevious && (
        <Button
          variant="outline"
          size="lg"
          className="h-12 shrink-0 rounded-full border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white px-4 font-extrabold text-[#777777] shadow-none hover:bg-[#F7F7F7] hover:text-[#4B4B4B] active:translate-y-0.5 active:border-b-2 sm:px-5"
          onClick={handlePrevious}
          disabled={currentIndex === 0}
          aria-label="Ir para questão anterior"
        >
          <ArrowLeft size={20} className="mr-2" />
          Anterior
        </Button>
        )}
        {onRestart && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="ml-auto h-12 shrink-0 rounded-full border-2 border-[#FFD7D7] border-b-4 border-b-[#FFB2B2] bg-white px-4 font-extrabold text-[#EA2B2B] shadow-none transition hover:bg-[#FFF7F7] hover:text-[#EA2B2B] focus-visible:ring-[#FFB2B2] active:translate-y-0.5 active:border-b-2 sm:px-5"
            onClick={() => setIsRestartModalOpen(true)}
            aria-label={restartLabel}
          >
            <RotateCcw size={19} className="mr-2" />
            {restartLabel}
          </Button>
        )}
        {missingCount > 0 && onGoFirstUnanswered && (
          <span className="order-3 w-full text-sm font-extrabold text-[#B77900]">
            Falt{missingCount === 1 ? "a" : "am"} {missingCount} {missingCount === 1 ? "questão" : "questões"} sem responder
          </span>
        )}
        {!hideNext && (
        <Button
          size="lg"
          variant="outline"
          className="h-12 rounded-full border-b-4 border-b-[#46A302] bg-[#58CC02] px-5 font-black text-white shadow-none hover:bg-[#61E002] active:translate-y-0.5 active:border-b-2"
          onClick={handleNext}
          disabled={isLast && missingCount === 0}
          aria-label={isLast && missingCount > 0 ? "Ir para primeira questão sem responder" : "Ir para próxima questão"}
        >
          {isLast
            ? (missingCount > 0 ? "Ir para a que falta" : "Última questão")
            : "Próxima questão"}
          {!isLast && <ArrowRight size={20} className="ml-2" />}
        </Button>
        )}
      </div>

      {/* Confirmação para começar a rodada de novo */}
      <Dialog open={isRestartModalOpen} onOpenChange={setIsRestartModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl font-extrabold text-[#3C3C3C]">
              Começar de novo?
            </DialogTitle>
            <DialogDescription>{restartDescription}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsRestartModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              className="border-b-4 border-b-[#D33131] bg-[#FF4B4B] font-black text-white shadow-none hover:bg-[#FF6B6B] focus-visible:ring-[#FFB2B2] active:translate-y-0.5 active:border-b-2"
              onClick={() => {
                setIsRestartModalOpen(false);
                onRestart?.();
              }}
            >
              <RotateCcw size={18} className="mr-2" />
              Refazer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Upgrade Premium */}
      <Dialog open={isUpgradeModalOpen} onOpenChange={setIsUpgradeModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2 mb-2">
              <Crown className="h-6 w-6 text-amber-500" />
              <DialogTitle>Upgrade para Premium</DialogTitle>
            </div>
            <DialogDescription>
              Esta questão está bloqueada no plano gratuito. Faça upgrade para Premium e tenha acesso a todas as questões do quiz!
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <div className="rounded-2xl border-2 border-[#FFE8A3] border-b-4 border-b-[#FFC800] bg-white p-4">
              <h4 className="mb-2 font-extrabold text-[#3C3C3C]">Benefícios do Premium:</h4>
              <ul className="space-y-1 text-sm font-semibold text-[#777777]">
                <li>• Acesso a 100% das questões</li>
                <li>• Criação ilimitada de quizzes</li>
                <li>• Recursos avançados de IA</li>
                <li>• Suporte prioritário</li>
              </ul>
            </div>
          </div>
          <DialogFooter className="flex gap-2">
            <Button 
              variant="outline" 
              onClick={() => setIsUpgradeModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button 
              className="border-b-4 border-b-[#46A302] bg-[#58CC02] font-black text-white shadow-none hover:bg-[#61E002] active:translate-y-0.5 active:border-b-2"
              onClick={() => {
                setIsUpgradeModalOpen(false);
                onUpgradeClick?.();
              }}
            >
              Fazer Upgrade
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default QuizNavigationButtons;
