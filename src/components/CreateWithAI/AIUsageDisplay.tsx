
import React from "react";
import { useAuth } from "@/context/AuthContext";
import { Progress } from "@/components/ui/progress";
import { getMonthlyAIUsage } from "@/lib/aiUsage";

interface AIUsageDisplayProps {
  variant?: "compact" | "detailed";
  className?: string;
}

const AIUsageDisplay: React.FC<AIUsageDisplayProps> = ({ 
  variant = "detailed",
  className = "" 
}) => {
  const { userProfile, isPro, isAdmin } = useAuth();
  
  // If user is not Pro, don't show anything
  if (!isPro()) return null;
  
  // Calculate usage stats
  const aiUsage = getMonthlyAIUsage(userProfile, new Date(), true);
  const aiQuestionsCreated = aiUsage.used;
  const aiQuestionsLimit = aiUsage.limit;
  const aiQuestionsRemaining = aiUsage.remaining;
  const percentUsed = aiUsage.percentUsed;
  
  // Determine color based on usage percentage
  const getProgressColor = () => {
    if (percentUsed >= 90) return "bg-red-500";
    if (percentUsed >= 70) return "bg-amber-500";
    return "bg-green-500";
  };

  // Administrador: IA ilimitada, sem contador nem barra de limite.
  if (isAdmin) {
    return (
      <div className={`text-sm font-semibold text-green-700 ${className}`}>
        Questões com IA: ilimitado
      </div>
    );
  }

  if (variant === "compact") {
    return (
      <div className={`text-xs text-gray-600 ${className}`}>
        <div className="flex justify-between mb-1">
          <span>Questões IA neste mês: {aiQuestionsCreated}/{aiQuestionsLimit}, renova em {aiUsage.renewsAtLabel}</span>
        </div>
        <Progress value={percentUsed} className="h-1.5 w-full" indicatorClassName={getProgressColor()} />
      </div>
    );
  }
  
  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex justify-between items-center">
        <h4 className="text-sm font-medium">Questões criadas com IA este mês</h4>
        <span className="text-sm font-medium">{aiQuestionsCreated}/{aiQuestionsLimit}</span>
      </div>
      
      <Progress value={percentUsed} className="h-2" indicatorClassName={getProgressColor()} />
      
      <p className="text-sm text-gray-600">
        {aiQuestionsRemaining > 0 
          ? `Restam ${aiQuestionsRemaining} de ${aiQuestionsLimit} neste mês, renova em ${aiUsage.renewsAtLabel}.`
          : `Você atingiu o limite deste mês. Renova em ${aiUsage.renewsAtLabel}.`
        }
      </p>
    </div>
  );
};

export default AIUsageDisplay;
