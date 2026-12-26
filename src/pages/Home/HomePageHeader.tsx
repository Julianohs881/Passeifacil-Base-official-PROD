import { Button } from "@/components/ui/button";
import { PlusCircle, Sparkles } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { getMonthlyAIUsage } from "@/lib/aiUsage";
import PasseiCharacter from "@/components/PasseiCharacters";

interface HomePageHeaderProps {
  onOpenCreateQuiz: () => void;
  onOpenImportDialog: () => void;
}

export const HomePageHeader = ({
  onOpenCreateQuiz,
}: HomePageHeaderProps) => {
  const { isPro, isAdmin, userProfile } = useAuth();
  const hasPremiumAccess = isPro();
  
  // Calculate AI usage metrics
  const aiUsage = getMonthlyAIUsage(userProfile);
  const aiQuestionsRemaining = aiUsage.remaining;
  
  const firstName = userProfile?.name?.trim().split(" ")[0];

  return (
    <div className="mb-7 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="flex items-start justify-between gap-3 sm:items-center sm:gap-5">
        <div className="min-w-0 pt-1">
          <h1 className="pf-type-display text-[2.65rem] leading-[0.98] text-[#58cc02] sm:text-6xl">meus quizzes</h1>
          <p className="pf-type-body mt-3 max-w-xl text-base leading-snug text-[#777] sm:text-lg">
            {firstName ? `Olá, ${firstName}. ` : ""}Continue de onde parou ou crie um novo quiz para praticar.
          </p>
        </div>
        <div className="relative shrink-0" aria-hidden="true">
          <PasseiCharacter variant="point" className="h-24 w-24 sm:h-36 sm:w-36" label="" />
          <span className="absolute -left-3 top-0 rounded-2xl rounded-br-sm border-2 border-[#e5e5e5] bg-white px-2.5 py-1 text-xs font-extrabold text-[#4b4b4b] shadow-[0_3px_0_#e5e5e5]">
            Bora?
          </span>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 w-full sm:w-auto">
        <div className="flex items-center gap-2">
          <Button onClick={onOpenCreateQuiz} className="pf-type-button h-12 flex-1 rounded-2xl bg-[#58cc02] px-6 text-sm text-white shadow-[0_4px_0_#46a302] transition-transform hover:bg-[#61e002] active:translate-y-1 active:shadow-none sm:flex-none">
            <PlusCircle className="h-4 w-4 mr-2" /> 
            <span className="whitespace-nowrap">Novo quiz</span>
          </Button>
          
          {/* AI Usage Indicator for PRO users */}
          {hasPremiumAccess && (
            <div
              className="flex h-12 items-center gap-1.5 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 text-sm font-bold shadow-[0_3px_0_#e5e5e5]"
              title={isAdmin ? "IA ilimitada de administrador" : `Restam ${aiQuestionsRemaining} de ${aiUsage.limit} questões com IA neste mês, renova em ${aiUsage.renewsAtLabel}`}
            >
              <Sparkles className="h-4 w-4 text-green-600" />
              <span className="font-bold text-green-700">
                {isAdmin ? "IA ilimitada" : `${aiQuestionsRemaining} IA`}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
