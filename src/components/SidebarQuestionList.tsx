import { useState } from "react";
import { Question } from "@/types";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useIsMobile } from "@/hooks/use-mobile";
import { Menu, X, Lock, Crown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerClose,
} from "@/components/ui/drawer";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

export type QuestionStatus = 'unanswered' | 'correct' | 'incorrect';

export interface QuestionMeta {
  id: string;
  status: QuestionStatus;
}

interface SidebarQuestionListProps {
  questions: Question[];
  currentQuestionIndex: number;
  onSelectQuestion: (index: number) => void;
  questionsStatus: Record<string, QuestionStatus>;
  isQuestionAccessible?: (index: number) => boolean;
  isProUser?: boolean;
  onUpgradeClick?: () => void;
}

const SidebarQuestionList = ({
  questions,
  currentQuestionIndex,
  onSelectQuestion,
  questionsStatus,
  isQuestionAccessible,
  isProUser = true,
  onUpgradeClick,
}: SidebarQuestionListProps) => {
  const isMobile = useIsMobile();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);

  // Handle closing drawer after selecting a question on mobile
  const handleQuestionSelect = (index: number) => {
    // Verificar se a questão está bloqueada para usuários não-PRO
    if (!isProUser && isQuestionAccessible && !isQuestionAccessible(index)) {
      setIsUpgradeModalOpen(true);
      return;
    }
    
    onSelectQuestion(index);
    if (isMobile) {
      setIsDrawerOpen(false);
    }
  };

  // Get status class for question
  const getQuestionStatusClass = (questionId: string, index: number) => {
    if (currentQuestionIndex === index) {
      return "current";
    }
    
    // Verificar se a questão está bloqueada para usuários não-PRO
    if (!isProUser && isQuestionAccessible && !isQuestionAccessible(index)) {
      return "locked";
    }
    
    const status = questionsStatus[questionId] || 'unanswered';
    
    switch (status) {
      case 'correct':
        return "correct";
      case 'incorrect':
        return "incorrect";
      default:
        return "pending";
    }
  };

  // Generate accessibility text
  const getAriaLabel = (index: number, questionId: string) => {
    // Verificar se a questão está bloqueada para usuários não-PRO
    if (!isProUser && isQuestionAccessible && !isQuestionAccessible(index)) {
      return `Questão ${index + 1} — bloqueada, recurso Premium`;
    }
    
    const status = questionsStatus[questionId] || 'unanswered';
    const statusText = status === 'correct' 
      ? 'correta' 
      : status === 'incorrect' 
        ? 'incorreta' 
        : 'não respondida';
    
    return `Questão ${index + 1} — ${statusText}`;
  };

  const statusStyles = {
    current: {
      card: "border-[#BFE9FF] border-b-[#1CB0F6]",
      number: "bg-[#1CB0F6] text-white",
      text: "font-extrabold text-[#3C3C3C]",
    },
    correct: {
      card: "border-[#D7FFB8] border-b-[#58CC02]",
      number: "bg-[#58CC02] text-white",
      text: "font-semibold text-[#4B4B4B]",
    },
    incorrect: {
      card: "border-[#FFD7D7] border-b-[#FF4B4B]",
      number: "bg-[#FF4B4B] text-white",
      text: "font-semibold text-[#4B4B4B]",
    },
    locked: {
      card: "border-[#E5E5E5] border-b-[#CFCFCF]",
      number: "bg-[#AFAFAF] text-white",
      text: "font-semibold text-[#777777]",
    },
    pending: {
      card: "border-[#E5E5E5] border-b-[#D9D9D9]",
      number: "bg-[#D9D9D9] text-[#777777]",
      text: "font-semibold text-[#4B4B4B]",
    },
  } as const;

  // Lista única para celular e computador: mesmo visual, mesmo clique
  // e mesma acessibilidade nos dois lugares.
  const QuestionList = ({ showClose = false }: { showClose?: boolean }) => (
    <div className="flex h-full min-h-0 flex-col bg-white font-sans">
      <div className="flex items-center justify-between gap-3 border-b-2 border-[#E5E5E5] px-4 py-3">
        <h2 className="text-2xl font-black lowercase leading-none tracking-[-0.02em] text-[#58CC02]">
          questões
        </h2>
        {showClose && (
          <DrawerClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-10 w-10 shrink-0 rounded-full border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white text-[#777777] shadow-none hover:bg-[#F7F7F7] hover:text-[#4B4B4B] active:translate-y-0.5 active:border-b-2"
              aria-label="Fechar questões"
            >
              <X size={20} strokeWidth={3} aria-hidden />
            </Button>
          </DrawerClose>
        )}
      </div>

      <div className="border-b-2 border-[#E5E5E5] bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-semibold text-[#777777]">
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-[#58CC02]" aria-hidden />
            Correta
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-[#FF4B4B]" aria-hidden />
            Incorreta
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-[#D9D9D9]" aria-hidden />
            Não respondida
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-[#1CB0F6]" aria-hidden />
            Atual
          </span>
          {!isProUser && (
            <span className="flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-[#AFAFAF]" aria-hidden />
              Bloqueada
            </span>
          )}
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-2.5 p-3">
          {questions.map((question, index) => {
            const statusClass = getQuestionStatusClass(question.id, index) as keyof typeof statusStyles;
            const styles = statusStyles[statusClass];
            const isCurrent = currentQuestionIndex === index;

            return (
              <button
                type="button"
                key={question.id}
                onClick={() => handleQuestionSelect(index)}
                className={`flex w-full cursor-pointer items-start gap-3 rounded-2xl border-2 border-b-4 bg-white p-3 text-left shadow-none transition-[border-color,transform] duration-100 [font-family:Nunito,system-ui,sans-serif] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1CB0F6] focus-visible:ring-offset-2 active:translate-y-0.5 active:border-b-2 ${styles.card}`}
                aria-current={isCurrent ? "true" : undefined}
                aria-label={getAriaLabel(index, question.id)}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-black ${styles.number}`}
                  aria-hidden
                >
                  {statusClass === "locked" ? (
                    <Lock className="h-4 w-4" strokeWidth={3} />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className={`min-w-0 flex-1 pt-1 text-[15px] leading-snug ${styles.text}`}>
                  <span className="line-clamp-2">{question.statement}</span>
                </span>
              </button>
            );
          })}
        </div>
      </ScrollArea>
    </div>
  );

  const upgradeDialog = (
    <Dialog open={isUpgradeModalOpen} onOpenChange={setIsUpgradeModalOpen}>
      <DialogContent className="border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white font-sans shadow-none sm:max-w-md">
        <DialogHeader>
          <div className="mb-2 flex items-center gap-2">
            <Crown className="h-6 w-6 text-[#FFC800]" aria-hidden />
            <DialogTitle className="text-xl font-extrabold text-[#3C3C3C]">
              Questão Premium
            </DialogTitle>
          </div>
          <DialogDescription className="font-semibold text-[#777777]">
            Esta questão está bloqueada no plano gratuito. Assine para liberar todas as questões do quiz.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            className="border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white font-extrabold text-[#777777] shadow-none hover:bg-[#F7F7F7] active:translate-y-0.5 active:border-b-2"
            onClick={() => setIsUpgradeModalOpen(false)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            className="border-b-4 border-b-[#46A302] bg-[#58CC02] font-black uppercase tracking-wide text-white shadow-none hover:bg-[#61E002] active:translate-y-0.5 active:border-b-2"
            onClick={() => {
              setIsUpgradeModalOpen(false);
              onUpgradeClick?.();
            }}
          >
            Assinar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (isMobile) {
    return (
      <>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="m-2 self-start rounded-full border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white font-black text-[#4B4B4B] shadow-none hover:bg-[#F7F7F7] active:translate-y-0.5 active:border-b-2 md:hidden"
          onClick={() => setIsDrawerOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={isDrawerOpen}
        >
          <Menu size={18} strokeWidth={3} className="mr-2" aria-hidden />
          Questões
        </Button>

        <Drawer open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
          <DrawerContent className="h-full w-[86vw] max-w-[340px] border-r-2 border-[#E5E5E5] bg-white p-0 shadow-none">
            <QuestionList showClose />
          </DrawerContent>
        </Drawer>
        {upgradeDialog}
      </>
    );
  }

  return (
    <>
      <aside className="sticky top-24 m-4 mr-0 hidden h-[calc(100vh-8rem)] w-[300px] flex-shrink-0 flex-col overflow-hidden rounded-3xl border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white shadow-none md:flex" aria-label="Lista de questões">
        <QuestionList />
      </aside>
      
      {upgradeDialog}
    </>
  );
};

export default SidebarQuestionList;
