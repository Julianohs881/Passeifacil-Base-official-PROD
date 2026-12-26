
import React from "react";
import { Lock } from "lucide-react";
import { Button } from "./ui/button";
import { useAuth } from "@/context/AuthContext";
import { useNavigate } from "react-router-dom";
import { getMonthlyAIUsage } from "@/lib/aiUsage";

interface PremiumFeatureGateProps {
  feature: 'ai' | 'share' | 'import' | 'explore';
  children: React.ReactNode;
  className?: string;
  hideCompletely?: boolean;
}

const featureNames = {
  ai: "Criar com IA",
  share: "Compartilhar",
  import: "Importar",
  explore: "Explorar"
};

const PremiumFeatureGate: React.FC<PremiumFeatureGateProps> = ({ 
  feature, 
  children, 
  className,
  hideCompletely = true
}) => {
  const { isPro, hasReachedAILimit, userProfile, isProfileLoaded } = useAuth();
  const navigate = useNavigate();
  
  // Wait for profile to load before making decisions
  if (!isProfileLoaded) {
    return <div className="opacity-50">{children}</div>;
  }
  
  // Calculate AI usage metrics for Pro users
  const aiUsage = getMonthlyAIUsage(userProfile, new Date(), isPro());
  const aiQuestionsCreated = aiUsage.used;
  const aiQuestionsLimit = aiUsage.limit;
  
  // Debug log to inspect state
  console.log("PremiumFeatureGate checking feature access:", {
    feature,
    isPro: isPro(),
    plan: userProfile?.plan,
    has_access: userProfile?.has_access,
    manual_access: userProfile?.manual_access,
    ai_limit_reached: hasReachedAILimit(),
    isProfileLoaded
  });
  
  // Check if user is PRO and if it's the AI feature, check if they've reached the limit
  // Criar com IA é grátis para aluno logado (teto mensal no servidor,
  // sem anunciar quantidade). Premium libera mais IA.
  const hasAccess = feature === 'ai' ? !hasReachedAILimit() : isPro();
  
  // If user has access, show the feature
  if (hasAccess) {
    return <>{children}</>;
  }
  
  // If hideCompletely is true, don't render anything for free users
  if (hideCompletely) {
    return null;
  }

  // Otherwise, show the disabled version with upgrade message (for cases where we explicitly want to show it)
  const message = feature === 'ai'
    ? `Você atingiu o limite de ${aiQuestionsLimit} questões com IA neste mês. Renova em ${aiUsage.renewsAtLabel}.`
    : `Recurso exclusivo para assinantes.`;

  const handleUpgradeClick = () => {
    navigate('/subscription');
  };

  return (
    <div className={`relative ${className}`}>
      <div className="opacity-50 pointer-events-none">
        {children}
      </div>
      <div className="absolute inset-0 flex flex-col items-center justify-center bg-white bg-opacity-80 backdrop-blur-sm rounded-lg">
        <Lock className="w-8 h-8 text-gray-500 mb-2" />
        <p className="text-sm text-gray-700 font-medium mb-2 text-center px-4">
          {message}
        </p>
        {feature === 'ai' && isPro() && (
          <p className="text-xs text-gray-600 mb-2 text-center px-4">
            Você já criou {aiQuestionsCreated} de {aiQuestionsLimit} questões este mês.
          </p>
        )}
        <Button 
          variant="default" 
          size="sm"
          className="bg-gradient-to-r from-amber-400 to-yellow-500 hover:from-amber-500 hover:to-yellow-600"
          onClick={handleUpgradeClick}
        >
          {feature === 'ai' && isPro() ? `Renova em ${aiUsage.renewsAtLabel}` : "Fazer Upgrade"}
        </Button>
      </div>
    </div>
  );
};

export default PremiumFeatureGate;
