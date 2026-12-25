
import { useState } from "react";
import { BookOpen, CalendarDays, Edit, Trash2, Eye, EyeOff, Play, Share2 } from "lucide-react";
import { Quiz, VisibilityOption } from "../types";
import { Button } from "./ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/context/AuthContext";
import { ShareCodeDialog } from "./Share/ShareCodeDialog";
import QuizDetailModal from "./QuizDetailModal";
import { subjectColor } from "@/lib/subjectColor";

interface QuizCardProps {
  quiz: Quiz;
  onDelete: (id: string) => void;
  onEdit: (quiz: Quiz) => void;
  onToggleVisibility?: (quiz: Quiz, newVisibility: VisibilityOption) => void;
  onStartQuiz: (quizId: string) => void;
}

const QuizCard = ({ quiz, onDelete, onEdit, onToggleVisibility, onStartQuiz }: QuizCardProps) => {
  const [isDeleting, setIsDeleting] = useState(false);
  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const { toast } = useToast();
  const { user, isPro } = useAuth();

  // Verifica se o usuário atual é o criador do quiz
  const isCreator = user && user.id === quiz.user_id;

  const handleCardClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDetailModalOpen(true);
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    if (isDeleting) return;
    
    try {
      setIsDeleting(true);
      onDelete(quiz.id);
    } catch (error) {
      toast({
        title: "Erro ao excluir quiz",
        description: "Não foi possível excluir este quiz.",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleEdit = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onEdit(quiz);
  };

  const handleToggleVisibility = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (onToggleVisibility) {
      const newVisibility: VisibilityOption = quiz.visibility === "public" ? "private" : "public";
      onToggleVisibility(quiz, newVisibility);
    }
  };

  const handleShare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsShareDialogOpen(true);
  };

  const isPROUser = isPro();

  const materia = quiz.course || quiz.area_of_interest || quiz.faculty;
  const color = subjectColor(materia || quiz.title);
  const dataCriacao = quiz.created_at
    ? new Date(quiz.created_at).toLocaleDateString("pt-BR")
    : null;

  return (
    <>
      <article
        onClick={handleCardClick}
        className="group flex h-full cursor-pointer flex-col overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-[0_2px_10px_rgba(11,31,58,0.06),0_12px_32px_rgba(11,31,58,0.05)] transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_8px_20px_rgba(11,31,58,0.10),0_20px_44px_rgba(11,31,58,0.10)]"
      >
        <div className={`h-2 w-full ${color.bar}`} />
        <div className="flex flex-1 flex-col p-5">
          <div className="mb-4 flex items-start justify-between gap-2">
            <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${color.badge} shadow-sm`}>
              <BookOpen className="h-5 w-5" />
            </span>
            <div className="flex items-center gap-1">
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${quiz.visibility === "public" ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-600"}`}>
                {quiz.visibility === "public" ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                {quiz.visibility === "public" ? "Público" : "Privado"}
              </span>
              {isPROUser && (
                <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full text-slate-500 hover:bg-green-50 hover:text-green-700" onClick={handleShare} title="Compartilhar">
                  <Share2 className="h-4 w-4" />
                </Button>
              )}
              {isCreator && (
                <>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full text-slate-500 hover:bg-green-50 hover:text-green-700" onClick={handleEdit} title="Editar">
                    <Edit className="h-4 w-4" />
                  </Button>
                  {onToggleVisibility && isPROUser && (
                    <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full text-slate-500 hover:bg-green-50 hover:text-green-700" onClick={handleToggleVisibility} title={quiz.visibility === "public" ? "Tornar privado" : "Tornar público"}>
                      {quiz.visibility === "public" ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    </Button>
                  )}
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full text-slate-500 hover:bg-red-50 hover:text-red-600" onClick={handleDelete} disabled={isDeleting} title="Excluir">
                    {isDeleting ? (
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </Button>
                </>
              )}
            </div>
          </div>

          <h3 className="mb-3 line-clamp-2 break-words font-display text-lg font-bold leading-snug text-[#0B1F3A]">
            {quiz.title}
          </h3>

          <div className="space-y-1.5 text-sm text-slate-600">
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
            <span className="flex h-11 w-full items-center justify-center gap-2 rounded-full border-2 border-green-600 bg-white font-bold text-green-700 transition-colors group-hover:bg-green-600 group-hover:text-white">
              <Play className="h-4 w-4 fill-current" />
              Começar
            </span>
          </div>
        </div>
      </article>

      {/* Share Dialog */}
      <ShareCodeDialog
        isOpen={isShareDialogOpen}
        onClose={() => setIsShareDialogOpen(false)}
        title={quiz.title}
        code={quiz.share_code}
        type="quiz"
      />

      {/* Quiz Detail Modal */}
      <QuizDetailModal
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        quiz={quiz}
        onStartQuiz={onStartQuiz}
      />
    </>
  );
};

export default QuizCard;
