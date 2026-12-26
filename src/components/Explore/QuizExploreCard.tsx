import { Eye, EyeOff, Pencil, Play, ShieldCheck, Trash2 } from "lucide-react";
import { ExtendedQuiz } from "./types";
import { useAuth } from "@/context/AuthContext";
import { useState } from "react";
import QuizDetailModal from "../QuizDetailModal";
import { shouldShowQuizSubject, subjectColor } from "@/lib/subjectColor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  Specialist,
  canModerateQuiz,
  moderateDeleteQuiz,
  moderateUpdateQuiz,
} from "@/components/Community/communityApi";

interface QuizExploreCardProps {
  quiz: ExtendedQuiz;
  onQuizClick: (quizId: string) => void;
  specialists?: Specialist[];
  onModerated?: () => void;
}

const QuizExploreCard = ({ quiz, onQuizClick, specialists = [], onModerated }: QuizExploreCardProps) => {
  const { user, isAdmin } = useAuth();
  const { toast } = useToast();
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [moderating, setModerating] = useState(false);
  const [form, setForm] = useState({
    title: quiz.title || "",
    description: quiz.description || "",
    course: quiz.course || "",
    faculty: quiz.faculty || "",
    courseYear: quiz.course_year || "",
    area: quiz.area_of_interest || "",
    subarea: quiz.subarea_of_interest || "",
  });

  const canModerate =
    !!user && user.id !== quiz.user_id && canModerateQuiz(specialists, user.id, user.email, quiz, isAdmin);

  const moderationError = () =>
    toast({
      title: "Não foi possível concluir",
      description:
        "Confira se você é especialista desta matéria e se a atualização da Comunidade já foi aplicada.",
      variant: "destructive",
    });

  const handleEdit = async () => {
    if (form.title.trim().length < 3) {
      toast({ title: "Título muito curto", variant: "destructive" });
      return;
    }
    setModerating(true);
    const ok = await moderateUpdateQuiz({ quizId: quiz.id, ...form });
    setModerating(false);
    if (!ok) return moderationError();
    setEditOpen(false);
    toast({ title: "Prova atualizada" });
    onModerated?.();
  };

  const handleDelete = async () => {
    setModerating(true);
    const ok = await moderateDeleteQuiz(quiz.id);
    setModerating(false);
    if (!ok) return moderationError();
    setDeleteOpen(false);
    toast({ title: "Prova excluída" });
    onModerated?.();
  };

  const handleStartQuiz = (quizId: string) => {
    onQuizClick(quizId);
    setIsDetailModalOpen(false);
  };

  const materia = quiz.course || quiz.area_of_interest || quiz.faculty;
  const color = subjectColor(materia || quiz.title);
  const showSubject = shouldShowQuizSubject(quiz.title, materia);

  return (
    <>
      <article
        onClick={() => setIsDetailModalOpen(true)}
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
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#e8f9df] px-2 py-1 text-[0.72rem] font-extrabold leading-none text-[#46a302]">
            <Eye className="h-3.5 w-3.5" /> Público
          </span>
        </div>

        <div className="mt-auto pt-5">
          {canModerate && (
            <span className="mb-3 flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setForm({
                    title: quiz.title || "",
                    description: quiz.description || "",
                    course: quiz.course || "",
                    faculty: quiz.faculty || "",
                    courseYear: quiz.course_year || "",
                    area: quiz.area_of_interest || "",
                    subarea: quiz.subarea_of_interest || "",
                  });
                  setEditOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-green-50 hover:text-green-700"
              >
                <Pencil className="h-3.5 w-3.5" /> Editar prova
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setDeleteOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" /> Excluir
              </button>
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-800 ring-1 ring-amber-300">
                <ShieldCheck className="h-3 w-3" /> Especialista
              </span>
            </span>
          )}
          <span className="pf-type-button flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#58cc02] bg-white text-[0.95rem] text-[#46a302] shadow-[0_3px_0_#b8e986] transition-[background-color,color,box-shadow,transform] duration-150 [@media(hover:hover)]:group-hover:bg-[#58cc02] [@media(hover:hover)]:group-hover:text-white [@media(hover:hover)]:group-hover:shadow-[0_4px_0_#46a302] [@media(hover:hover)]:hover:bg-[#58cc02] [@media(hover:hover)]:hover:text-white focus-visible:bg-[#58cc02] focus-visible:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#58cc02] focus-visible:ring-offset-2 active:translate-y-[3px] active:bg-[#58cc02] active:text-white active:shadow-none group-active:bg-[#58cc02] group-active:text-white motion-reduce:transition-none">
            <Play className="h-4 w-4 fill-current" />
            Começar
          </span>
        </div>
      </article>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="rounded-3xl sm:max-w-lg" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">
              Editar prova
            </DialogTitle>
            <DialogDescription>
              Você está editando como especialista desta matéria. A ação fica registrada para a
              administração. As questões e o gabarito não mudam aqui.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Título</label>
              <Input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="rounded-2xl"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Descrição</label>
              <Input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="rounded-2xl"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Curso</label>
                <Input
                  value={form.course}
                  onChange={(e) => setForm({ ...form, course: e.target.value })}
                  className="rounded-2xl"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Faculdade</label>
                <Input
                  value={form.faculty}
                  onChange={(e) => setForm({ ...form, faculty: e.target.value })}
                  className="rounded-2xl"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Ano ou período</label>
                <Input
                  value={form.courseYear}
                  onChange={(e) => setForm({ ...form, courseYear: e.target.value })}
                  className="rounded-2xl"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Área de interesse</label>
                <Input
                  value={form.area}
                  onChange={(e) => setForm({ ...form, area: e.target.value })}
                  className="rounded-2xl"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Subárea</label>
              <Input
                value={form.subarea}
                onChange={(e) => setForm({ ...form, subarea: e.target.value })}
                className="rounded-2xl"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setEditOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleEdit}
              disabled={moderating}
              className="rounded-full bg-green-600 font-bold text-white hover:bg-green-700"
            >
              {moderating ? "Salvando..." : "Salvar alterações"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="rounded-3xl sm:max-w-md" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">
              Excluir esta prova?
            </DialogTitle>
            <DialogDescription>
              Ação de especialista: a prova sai da Comunidade e as questões dela são apagadas. A
              exclusão fica registrada para a administração e não dá para desfazer.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setDeleteOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleDelete}
              disabled={moderating}
              className="rounded-full bg-rose-600 font-bold text-white hover:bg-rose-700"
            >
              {moderating ? "Excluindo..." : "Excluir prova"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
