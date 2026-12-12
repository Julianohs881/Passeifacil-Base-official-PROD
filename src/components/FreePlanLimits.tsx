
import React from "react";
import { useAuth } from "@/context/AuthContext";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Lock, Crown } from "lucide-react";

interface FreePlanLimitsProps {
  currentCount: number;
  limit: number;
  feature: "quizzes" | "explore";
  onUpgrade?: () => void;
}

const FreePlanLimits: React.FC<FreePlanLimitsProps> = ({
  currentCount,
  limit,
  feature,
  onUpgrade
}) => {
  const { isPro } = useAuth();
  const navigate = useNavigate();
  
  // Se é usuário PRO, não mostra limitações
  if (isPro()) return null;
  
  const remaining = Math.max(0, limit - currentCount);
  const isLimitReached = currentCount >= limit;
  
  const featureNames = {
    quizzes: "quizzes criados",
    explore: "quizzes explorados"
  };
  
  const handleUpgrade = () => {
    if (onUpgrade) {
      onUpgrade();
    } else {
      navigate("/subscription");
    }
  };
  
  if (isLimitReached) {
    return (
      <Alert variant="destructive" className="border-amber-200 bg-amber-50">
        <Lock className="h-4 w-4 text-amber-600" />
        <AlertTitle className="text-amber-700">Limite atingido</AlertTitle>
        <AlertDescription className="text-amber-700">
          Você atingiu o limite de {limit} {featureNames[feature]} do plano gratuito.
          <div className="mt-3">
            <Button 
              onClick={handleUpgrade}
              className="bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600 text-white"
              size="sm"
            >
              <Crown className="h-4 w-4 mr-2" />
              Fazer Upgrade para Premium
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    );
  }
  
  return (
    <Alert className="border-green-200 bg-green-50">
      <AlertTitle className="text-green-700">Plano Gratuito</AlertTitle>
      <AlertDescription className="text-green-700">
        Você tem {remaining} de {limit} {featureNames[feature]} restantes.
        <div className="mt-2">
          <Button 
            onClick={handleUpgrade}
            variant="outline"
            className="border-green-500 text-green-700 hover:bg-green-100"
            size="sm"
          >
            <Crown className="h-4 w-4 mr-2" />
            Upgrade para ilimitado
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
};

export default FreePlanLimits;
