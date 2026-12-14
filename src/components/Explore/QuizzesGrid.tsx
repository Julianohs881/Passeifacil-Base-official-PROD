import { SearchX } from "lucide-react";
import QuizExploreCard from "./QuizExploreCard";
import { ExtendedQuiz } from "./types";
import { Specialist } from "@/components/Community/communityApi";

interface QuizzesGridProps {
  quizzes: ExtendedQuiz[];
  loading: boolean;
  onQuizClick: (quizId: string) => void;
  specialists?: Specialist[];
  onModerated?: () => void;
}

const QuizzesGrid = ({ quizzes, loading, onQuizClick, specialists = [], onModerated }: QuizzesGridProps) => {
  if (loading) {
    return (
      <div className="grid gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label="Carregando quizzes">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="animate-pulse overflow-hidden rounded-3xl border border-slate-200/70 bg-white">
            <div className="h-2 bg-slate-200" />
            <div className="space-y-3 p-5">
              <div className="h-11 w-11 rounded-2xl bg-slate-200" />
              <div className="h-5 w-4/5 rounded-full bg-slate-200" />
              <div className="h-4 w-3/5 rounded-full bg-slate-100" />
              <div className="h-11 w-full rounded-full bg-slate-100" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (quizzes.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-green-50 text-green-600">
          <SearchX className="h-7 w-7" />
        </span>
        <h3 className="font-display text-xl font-bold text-[#0B1F3A]">Nenhum quiz encontrado</h3>
        <p className="mx-auto mt-2 max-w-sm text-slate-500">
          Tente outro termo de busca ou ajuste os filtros para encontrar mais resultados.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {quizzes.map((quiz) => (
        <QuizExploreCard key={quiz.id} quiz={quiz} onQuizClick={onQuizClick} specialists={specialists} onModerated={onModerated} />
      ))}
    </div>
  );
};

export default QuizzesGrid;
