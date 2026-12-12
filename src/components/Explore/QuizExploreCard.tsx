import { BookOpen, CalendarDays, Eye, Play, User } from "lucide-react";
import { ExtendedQuiz } from "./types";
import { useAuth } from "@/context/AuthContext";
import { useState } from "react";
import QuizDetailModal from "../QuizDetailModal";
import { subjectColor } from "@/lib/subjectColor";

interface QuizExploreCardProps {
  quiz: ExtendedQuiz;
  onQuizClick: (quizId: string) => void;
}

const QuizExploreCard = ({ quiz, onQuizClick }: QuizExploreCardProps) => {
  const { user, isPro } = useAuth();
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);

  const handleStartQuiz = (quizId: string) => {
    onQuizClick(quizId);
    setIsDetailModalOpen(false);
  };

  const isCreator = !!user && user.id === quiz.user_id;
  const materia = quiz.course || quiz.area_of_interest || quiz.faculty;
  const color = subjectColor(materia || quiz.title);
  const dataCriacao = quiz.created_at
    ? new Date(quiz.created_at).toLocaleDateString("pt-BR")
    : null;

  return (
    <>
      <article
        onClick={() => setIsDetailModalOpen(true)}
        className="group flex h-full cursor-pointer flex-col overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-[0_2px_10px_rgba(11,31,58,0.06),0_12px_32px_rgba(11,31,58,0.05)] transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_8px_20px_rgba(11,31,58,0.10),0_20px_44px_rgba(11,31,58,0.10)]"
      >
        <div className={`h-2 w-full ${color.bar}`} />
        <div className="flex flex-1 flex-col p-5">
          <div className="mb-4 flex items-start justify-between gap-2">
            <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${color.badge} shadow-sm`}>
              <BookOpen className="h-5 w-5" />
            </span>
            <div className="flex flex-wrap justify-end gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2.5 py-1 text-xs font-bold text-green-700">
                <Eye className="h-3 w-3" /> Público
              </span>
              {isCreator && (
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">
                  Seu quiz
                </span>
              )}
            </div>
          </div>

          <h3 className="mb-3 line-clamp-2 break-words font-display text-lg font-bold leading-snug text-[#0B1F3A]">
            {quiz.title}
          </h3>

          <div className="space-y-1.5 text-sm text-slate-600">
            {quiz.createdBy && (
              <p className="flex items-center gap-2 truncate">
                <User className="h-4 w-4 flex-shrink-0 text-slate-400" />
                {isCreator ? "Você" : quiz.createdBy}
              </p>
            )}
            {materia && (
              <p className="flex items-center gap-2 truncate">
                <BookOpen className="h-4 w-4 flex-shrink-0 text-slate-400" />
                <span className={`font-semibold ${color.text}`}>{materia}</span>
                {quiz.course_year ? <span>· {quiz.course_year}</span> : null}
              </p>
            )}
            {dataCriacao && (
              <p className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 flex-shrink-0 text-slate-400" />
                {dataCriacao}
              </p>
            )}
          </div>

          <div className="mt-auto pt-5">
            {!isPro() && !isCreator && (
              <p className="mb-3 rounded-2xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700">
                Grátis: até 3 questões
              </p>
            )}
            <span className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-green-600 font-bold text-white shadow-[0_8px_20px_rgba(22,163,74,0.28)] transition-colors group-hover:bg-green-700">
              <Play className="h-4 w-4 fill-current" />
              Começar
            </span>
          </div>
        </div>
      </article>

      <QuizDetailModal
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        quiz={quiz}
        onStartQuiz={handleStartQuiz}
      />
    </>
  );
};

export default QuizExploreCard;
