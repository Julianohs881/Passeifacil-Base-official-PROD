import React, { useState } from "react";
import { Crown, Loader2, AlertCircle } from "lucide-react";
import { Button } from "./ui/button";
import { useAuth } from "@/context/AuthContext";
import { useStripeSubscription } from "@/hooks/useStripeSubscription";
import { useToast } from "@/hooks/use-toast";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import PlanUpgradeDialog from './PlanUpgradeDialog';

interface UpgradeBannerProps {
  onUpgradeClick: () => void;
}

const UpgradeBanner: React.FC<UpgradeBannerProps> = ({ onUpgradeClick }) => {
  const { shouldShowUpgradeUI, isProfileLoaded } = useAuth();
  const { createCheckoutSession, isLoading, openCustomerPortal } = useStripeSubscription();
  const { toast } = useToast();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [upgradeDialogOpen, setUpgradeDialogOpen] = useState(false);
  
  // Função para lidar com o clique direto no botão de upgrade
  const handleDirectUpgrade = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    setErrorMessage(null);
    
    try {
      const result = await createCheckoutSession();
      
      if (!result.success && result.error) {
        if ('redirectToPortal' in result && result.redirectToPortal) {
          toast({
            title: "Redirecionando para o portal",
            description: "Você já possui uma assinatura ativa, redirecionando para o portal de gerenciamento.",
            duration: 3000,
          });
          
          await openCustomerPortal();
          return;
        }
        
        setErrorMessage(
          result.error.message || 
          "Ocorreu um erro ao processar sua solicitação. Verifique os logs para mais detalhes."
        );
        
        console.error("Detalhes do erro de checkout:", result.error);
      }
    } catch (error: any) {
      console.error("Erro não tratado ao processar checkout:", error);
      setErrorMessage(error?.message || "Erro inesperado ao processar assinatura");
      toast({
        variant: "destructive",
        title: "Erro ao processar assinatura",
        description: "Por favor, tente novamente ou entre em contato com o suporte.",
        duration: 5000,
      });
    }
  };
  
  // Don't show banner if profile is not loaded yet or user is PRO
  if (!isProfileLoaded || !shouldShowUpgradeUI()) {
    return null;
  }
  
  return (
    <div className="mb-6 flex flex-col items-center justify-between gap-3 rounded-3xl border border-green-200 bg-gradient-to-r from-green-50 to-emerald-50 p-4 sm:flex-row sm:p-5">
      <div className="flex items-center mb-3 sm:mb-0">
        <span className="mr-3 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-green-600 text-white"><Crown className="h-5 w-5" /></span>
        <p className="text-sm text-gray-700">
          No plano gratuito? Libere IA, explorar, importar/exportar e muito mais com o Premium!
        </p>
      </div>
      <div className="flex flex-col w-full sm:w-auto">
        {errorMessage && (
          <div className="bg-red-50 border border-red-200 rounded-md p-2 mb-2 flex items-start">
            <AlertCircle className="h-4 w-4 text-red-500 mr-1 flex-shrink-0 mt-0.5" />
            <p className="text-xs text-red-700">{errorMessage}</p>
          </div>
        )}
        <div className="flex space-x-2 w-full">
          <Button 
            onClick={isLoading ? undefined : onUpgradeClick}
            size="sm"
            disabled={isLoading}
            className="bg-white border border-amber-400 text-amber-600 hover:bg-amber-50 whitespace-nowrap w-full sm:w-auto"
          >
            Ver benefícios
          </Button>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button 
                  onClick={isLoading ? undefined : () => setUpgradeDialogOpen(true)}
                  size="sm"
                  disabled={isLoading}
                  className="bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600 whitespace-nowrap w-full sm:w-auto"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                      Aguarde...
                    </>
                  ) : (
                    <>Assinar Premium</>
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Inicia o processo de assinatura do plano Premium</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </div>
      <PlanUpgradeDialog isOpen={upgradeDialogOpen} onClose={() => setUpgradeDialogOpen(false)} />
    </div>
  );
};

export default UpgradeBanner;
