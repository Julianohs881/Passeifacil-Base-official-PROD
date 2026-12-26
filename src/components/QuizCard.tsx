import { useState } from "react";
import { Edit, Trash2, Eye, EyeOff, Play, Share2 } from "lucide-react";
import { Quiz, VisibilityOption } from "../types";
import { Button } from "./ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/context/AuthContext";
import { ShareCodeDialog } from "./Share/ShareCodeDialog";
import QuizDetailModal from "./QuizDetailModal";
import { shouldShowQuizSubject, subjectColor } from "@/lib/subjectColor";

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
  const showSubject = shouldShowQuizSubject(quiz.title, materia);

  return (
    <>
      <article
        onClick={handleCardClick}
        style={{ boxShadow: `0 5px 0 ${color.base}` }}
        className="group flex h-full cursor-pointer flex-col rounded-[24px] border-2 border-[#e5e5e5] bg-white p-5 transition-transform duration-150 hover:-translate-y-0.5"
      >
        <div className="flex items-start gap-3">
          <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${color.badge}`} aria-hidden="true">
            <svg viewBox="0 0 48 48" className="h-7 w-7" fill="none">
              <path d="M24 14c-3.2-3-7.5-4.2-13-3.6v24.8c5.5-.6 9.8.6 13 3.6 3.2-3 7.5-4.2 13-3.6V10.4c-5.5-.6-9.8.6-13 3.6Z" fill="#fff"/>
              <path d="M24 14v24.8" stroke="rgba(0,0,0,.14)" strokeWidth="2.4" strokeLinecap="round"/>
            </svg>
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <h3 className="pf-type-card-title break-normal text-[1.22rem] leading-[1.15] text-[#3c3c3c] [hyphens:none] [overflow-wrap:normal] [word-break:normal] sm:text-[1.3rem]">
              {quiz.title}
            </h3>
            {(showSubject || quiz.course_year) && (
              <p className="pf-type-body mt-1.5 break-normal text-[0.95rem] [overflow-wrap:normal] [word-break:normal] leading-snug text-[#777]">
                {showSubject ? materia : null}
                {showSubject && quiz.course_year ? " · " : null}
                {quiz.course_year || null}
              </p>
            )}
          </div>
          <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-[0.72rem] font-extrabold leading-none ${quiz.visibility === "public" ? "bg-[#e8f9df] text-[#46a302]" : "bg-slate-100 text-slate-600"}`}>
            {quiz.visibility === "public" ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {quiz.visibility === "public" ? "Público" : "Privado"}
          </span>
        </div>

        <div className="mt-auto pt-5">
          {(isPROUser || isCreator) && (
            <div className="mb-2 flex items-center justify-end gap-0.5">
              {isPROUser && (
                <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full text-slate-400 hover:bg-green-50 hover:text-green-700" onClick={handleShare} title="Compartilhar">
                  <Share2 className="h-4 w-4" />
                </Button>
              )}
              {isCreator && (
                <>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full text-slate-400 hover:bg-green-50 hover:text-green-700" onClick={handleEdit} title="Editar">
                    <Edit className="h-4 w-4" />
                  </Button>
                  {onToggleVisibility && isPROUser && (
                    <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full text-slate-400 hover:bg-green-50 hover:text-green-700" onClick={handleToggleVisibility} title={quiz.visibility === "public" ? "Tornar privado" : "Tornar público"}>
                      {quiz.visibility === "public" ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    </Button>
                  )}
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={handleDelete} disabled={isDeleting} title="Excluir">
                    {isDeleting ? <div className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" /> : <Trash2 className="h-4 w-4" />}
                  </Button>
                </>
              )}
            </div>
          )}
          <span className="pf-type-button flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#58cc02] bg-white text-[0.95rem] text-[#46a302] shadow-[0_3px_0_#b8e986] transition-[background-color,color,box-shadow,transform] duration-150 [@media(hover:hover)]:group-hover:bg-[#58cc02] [@media(hover:hover)]:group-hover:text-white [@media(hover:hover)]:group-hover:shadow-[0_4px_0_#46a302] [@media(hover:hover)]:hover:bg-[#58cc02] [@media(hover:hover)]:hover:text-white focus-visible:bg-[#58cc02] focus-visible:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#58cc02] focus-visible:ring-offset-2 active:translate-y-[3px] active:bg-[#58cc02] active:text-white active:shadow-none group-active:bg-[#58cc02] group-active:text-white motion-reduce:transition-none">
            <Play className="h-4 w-4 fill-current" />
            Começar
          </span>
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
