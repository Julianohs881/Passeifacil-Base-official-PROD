import { BookOpen, CalendarDays, Eye, Pencil, Play, ShieldCheck, Trash2, User } from "lucide-react";
import { ExtendedQuiz } from "./types";
import { useAuth } from "@/context/AuthContext";
import { useState } from "react";
import QuizDetailModal from "../QuizDetailModal";
import { subjectColor } from "@/lib/subjectColor";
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
  const { user, isPro, isAdmin } = useAuth();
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
            <span className="flex h-11 w-full items-center justify-center gap-2 rounded-full border-2 border-green-600 bg-white font-bold text-green-700 transition-colors group-hover:bg-green-600 group-hover:text-white">
              <Play className="h-4 w-4 fill-current" />
              Começar
            </span>
          </div>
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
