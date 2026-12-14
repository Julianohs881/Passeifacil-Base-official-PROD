import { Button } from "@/components/ui/button";
import { PlusCircle, Download, Sparkles } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { getMonthlyAIUsage } from "@/lib/aiUsage";

interface HomePageHeaderProps {
  onOpenCreateQuiz: () => void;
  onOpenImportDialog: () => void;
}

export const HomePageHeader = ({
  onOpenCreateQuiz,
  onOpenImportDialog
}: HomePageHeaderProps) => {
  const navigate = useNavigate();
  const { isPro, isAdmin, userProfile } = useAuth();
  const hasPremiumAccess = isPro();
  
  // Calculate AI usage metrics
  const aiUsage = getMonthlyAIUsage(userProfile);
  const aiQuestionsRemaining = aiUsage.remaining;
  
  const firstName = userProfile?.name?.trim().split(" ")[0];

  return (
    <div className="mb-8 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <span className="mb-3 inline-flex items-center rounded-full bg-green-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-green-700">
          Meus Quizzes
        </span>
        <h1 className="page-title">{firstName ? `Olá, ${firstName}!` : "Meus Quizzes"}</h1>
        <p className="page-subtitle mt-2">Continue de onde parou ou crie um novo quiz para praticar.</p>
      </div>
      <div className="flex flex-wrap gap-2 w-full sm:w-auto">
        <div className="flex items-center gap-2">
          <Button onClick={onOpenCreateQuiz} className="h-12 flex-1 rounded-full px-6 font-bold sm:flex-none">
            <PlusCircle className="h-4 w-4 mr-2" /> 
            <span className="whitespace-nowrap">Novo Quiz</span>
          </Button>
          
          {/* AI Usage Indicator for PRO users */}
          {hasPremiumAccess && (
            <div
              className="flex h-12 items-center gap-1.5 rounded-full bg-green-50 px-4 text-sm ring-1 ring-green-200"
              title={isAdmin ? "IA ilimitada de administrador" : `Restam ${aiQuestionsRemaining} de ${aiUsage.limit} questões com IA neste mês, renova em ${aiUsage.renewsAtLabel}`}
            >
              <Sparkles className="h-4 w-4 text-green-600" />
              <span className="font-bold text-green-700">
                {isAdmin ? "IA ilimitada" : `${aiQuestionsRemaining} IA`}
              </span>
            </div>
          )}
        </div>
        
        {/* Botão de Upgrade para usuários gratuitos */}
        {!hasPremiumAccess && (
           <Button 
            onClick={() => navigate("/subscription")}
            variant="outline" className="h-12 flex-1 rounded-full border-2 border-[#0B1F3A] bg-white px-6 font-bold text-[#0B1F3A] hover:bg-[#0B1F3A] hover:text-white sm:flex-none"
          >
            Assine aqui
          </Button>
        )}

        {/* Botão Comunidade - disponível para todos os usuários */}
        <Button 
          onClick={() => navigate("/explore")} 
          variant="ghost" 
          className="h-12 flex-1 rounded-full px-5 font-bold text-[#0B1F3A] hover:bg-green-50 sm:flex-none"
        >
          <span className="whitespace-nowrap">Comunidade</span>
        </Button>
        
        {/* Botão Importar - apenas para usuários PRO */}
        {hasPremiumAccess && (
          <Button 
            onClick={onOpenImportDialog} 
            variant="ghost" 
            className="h-12 flex-1 rounded-full px-5 font-bold text-slate-600 hover:bg-green-50 hover:text-[#0B1F3A] sm:flex-none"
          >
            <Download className="h-4 w-4 mr-2" />
            <span className="whitespace-nowrap">Importar</span>
          </Button>
        )}
      </div>
    </div>
  );
};
