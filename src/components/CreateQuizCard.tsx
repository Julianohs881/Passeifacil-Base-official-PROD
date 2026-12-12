import { Plus } from "lucide-react";

interface CreateQuizCardProps {
  onClick: () => void;
}

const CreateQuizCard = ({ onClick }: CreateQuizCardProps) => {
  return (
    <button
      onClick={onClick}
      className="group flex h-full min-h-[220px] flex-col items-center justify-center rounded-3xl border-2 border-dashed border-green-300 bg-green-50/60 p-6 text-center transition-all duration-200 hover:-translate-y-1 hover:border-green-500 hover:bg-green-50"
    >
      <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-green-600 text-white shadow-[0_10px_24px_rgba(22,163,74,0.35)] transition-transform group-hover:scale-110">
        <Plus className="h-7 w-7" />
      </span>
      <span className="font-display text-lg font-bold text-[#0B1F3A]">Criar novo quiz</span>
      <span className="mt-1 text-sm text-slate-500">Monte questões do seu material</span>
    </button>
  );
};

export default CreateQuizCard;
