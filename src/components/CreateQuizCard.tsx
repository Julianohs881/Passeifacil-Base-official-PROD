import { Sparkles } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

interface CreateQuizCardProps {
  onClick: () => void;
}

const CreateQuizCard = ({ onClick }: CreateQuizCardProps) => {
  const { isAdmin } = useAuth();
  return (
    <button
      onClick={onClick}
      className="group flex h-full min-h-[220px] flex-col items-center justify-center rounded-[24px] border-2 border-dashed border-[#b8e986] bg-[#f4ffe8] p-6 text-center shadow-[0_5px_0_#d7f5b8] transition-transform duration-150 hover:-translate-y-0.5"
    >
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#58cc02] text-white shadow-[0_4px_0_#46a302] transition-transform group-hover:scale-110">
        <Sparkles className="h-7 w-7" />
      </span>
      <span className="pf-type-card-title text-xl text-[#3c3c3c]">Criar novo quiz com IA</span>
      <span className="mt-1 pf-type-body text-sm text-[#777]">{isAdmin ? "IA ilimitada de administrador" : "Monte questões do seu material com IA, grátis"}</span>
    </button>
  );
};

export default CreateQuizCard;
