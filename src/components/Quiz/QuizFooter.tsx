import React from "react";
import { Button } from "@/components/ui/button";
import { FileCode2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

interface QuizFooterProps {
  quizId: string;
  currentQuestionIndex: number;
  totalQuestions: number;
  onPrevious: () => void;
  onNext: () => void;
  onAddQuestion?: () => void;
  onQuestionCreated: () => void;
  onImportQuestion?: () => void;
}

/**
 * Rodapé sem navegação duplicada: Anterior/Próxima ficam só
 * dentro do card da questão. Aqui só aparece importar questão
 * para criador Premium; sem isso, nada é renderizado.
 */
const QuizFooter: React.FC<QuizFooterProps> = ({ onImportQuestion }) => {
  const { isPro } = useAuth();
  if (!onImportQuestion || !isPro()) return null;
  return (
    <div className="border-t-2 border-[#E5E5E5] bg-white px-4 py-3 font-sans sm:px-6">
      <Button
        onClick={onImportQuestion}
        size="sm"
        variant="ghost"
        className="rounded-full border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white font-extrabold text-[#777777] shadow-none hover:bg-[#F7F7F7] active:translate-y-0.5 active:border-b-2"
      >
        <FileCode2 className="mr-2 h-4 w-4" />
        Importar Questão
      </Button>
    </div>
  );
};

export default QuizFooter;
