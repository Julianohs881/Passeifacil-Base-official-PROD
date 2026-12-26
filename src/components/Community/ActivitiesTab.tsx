import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { subjectColor } from "@/lib/subjectColor";
import {
  Crown,
  Download,
  FileText,
  Image as ImageIcon,
  Lock,
  Pencil,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  Activity,
  Specialist,
  activityFileUrl,
  canModerateSubject,
  fetchActivities,
  fetchSpecialists,
  formatDate,
  moderateDeleteActivity,
  moderateUpdateActivity,
  uploadActivity,
} from "./communityApi";

const chipTrigger =
  "h-11 w-auto min-w-[170px] rounded-full border-slate-200 bg-white px-4 font-semibold text-[#0B1F3A] shadow-[0_2px_8px_rgba(11,31,58,0.05)] hover:border-green-300 focus:ring-green-500";

const MAX_FILE_MB = 10;

const ActivitiesTab = () => {
  const { user, isPro, isAdmin } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const premium = isPro();

  const [activities, setActivities] = useState<Activity[]>([]);
  const [specialists, setSpecialists] = useState<Specialist[]>([]);
  const [editTarget, setEditTarget] = useState<Activity | null>(null);
  const [editForm, setEditForm] = useState({
    title: "",
    description: "",
    subject: "",
    course: "",
    courseYear: "",
  });
  const [deleteTarget, setDeleteTarget] = useState<Activity | null>(null);
  const [moderating, setModerating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [search, setSearch] = useState("");
  const [subject, setSubject] = useState("all-subjects");

  const [uploadOpen, setUploadOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    subject: "",
    course: "",
    courseYear: "",
  });

  const load = async () => {
    setLoading(true);
    fetchSpecialists().then(setSpecialists);
    const data = await fetchActivities();
    if (data === null) {
      setUnavailable(true);
      setActivities([]);
    } else {
      setUnavailable(false);
      setActivities(data);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const subjects = useMemo(
    () => [...new Set(activities.map((a) => a.subject).filter(Boolean))].sort(),
    [activities]
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return activities.filter((a) => {
      if (subject !== "all-subjects" && a.subject !== subject) return false;
      if (!term) return true;
      return (
        a.title.toLowerCase().includes(term) ||
        a.description.toLowerCase().includes(term) ||
        a.subject.toLowerCase().includes(term) ||
        a.course.toLowerCase().includes(term)
      );
    });
  }, [activities, search, subject]);

  const handleFile = (selected: File | null) => {
    if (!selected) {
      setFile(null);
      return;
    }
    const isPdf = selected.type === "application/pdf";
    const isImage = selected.type.startsWith("image/");
    if (!isPdf && !isImage) {
      toast({
        title: "Formato não aceito",
        description: "Envie um arquivo PDF ou uma imagem.",
        variant: "destructive",
      });
      return;
    }
    if (selected.size > MAX_FILE_MB * 1024 * 1024) {
      toast({
        title: "Arquivo muito grande",
        description: `O limite é de ${MAX_FILE_MB} MB por arquivo.`,
        variant: "destructive",
      });
      return;
    }
    setFile(selected);
  };

  const handleUpload = async () => {
    if (!user) {
      navigate("/login");
      return;
    }
    if (!form.title.trim() || !form.subject.trim() || !file) {
      toast({
        title: "Complete o envio",
        description: "Informe título, matéria e escolha o arquivo PDF ou imagem.",
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    const ok = await uploadActivity({ userId: user.id, ...form, file });
    setSaving(false);
    if (!ok) {
      toast({
        title: "Não foi possível enviar",
        description: "Tente novamente em instantes.",
        variant: "destructive",
      });
      return;
    }
    setUploadOpen(false);
    setFile(null);
    setForm({ title: "", description: "", subject: "", course: "", courseYear: "" });
    toast({ title: "Material enviado", description: "Obrigado por compartilhar com a comunidade." });
    load();
  };

  const moderationError = () =>
    toast({
      title: "Não foi possível concluir",
      description:
        "Confira se você é especialista desta matéria e se a atualização da Comunidade já foi aplicada.",
      variant: "destructive",
    });

  const handleEdit = async () => {
    if (!editTarget) return;
    if (editForm.title.trim().length < 3 || !editForm.subject.trim()) {
      toast({ title: "Complete título e matéria", variant: "destructive" });
      return;
    }
    setModerating(true);
    const ok = await moderateUpdateActivity({ activityId: editTarget.id, ...editForm });
    setModerating(false);
    if (!ok) return moderationError();
    setEditTarget(null);
    toast({ title: "Material atualizado" });
    load();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setModerating(true);
    const ok = await moderateDeleteActivity(deleteTarget.id);
    setModerating(false);
    if (!ok) return moderationError();
    setDeleteTarget(null);
    toast({ title: "Material excluído" });
    load();
  };

  const handleOpen = (activity: Activity) => {
    if (!premium) {
      toast({
        title: "Material Premium",
        description: "Assine o Premium para abrir e baixar as atividades da comunidade.",
      });
      navigate("/subscription");
      return;
    }
    window.open(activityFileUrl(activity.file_path), "_blank", "noopener,noreferrer");
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Buscar atividade por nome, matéria ou curso..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-14 rounded-full border-slate-200 bg-white pr-4 text-base shadow-[0_4px_16px_rgba(11,31,58,0.07)] placeholder:text-slate-400 focus-visible:ring-green-500"
            style={{ paddingLeft: "3.25rem" }}
          />
        </div>
        <Select value={subject} onValueChange={setSubject}>
          <SelectTrigger className={chipTrigger} aria-label="Matéria">
            <SelectValue placeholder="Matéria" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all-subjects">Todas as matérias</SelectItem>
            {subjects.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          onClick={() => (user ? setUploadOpen(true) : navigate("/login"))}
          className="h-14 shrink-0 rounded-full bg-green-600 px-6 text-base font-bold text-white shadow-[0_10px_24px_rgba(22,163,74,0.30)] hover:bg-green-700"
        >
          <Upload className="mr-2 h-5 w-5" /> Enviar material
        </Button>
      </div>

      {!premium && (
        <div className="flex flex-col items-start gap-3 rounded-3xl border border-green-200 bg-gradient-to-r from-green-50 to-emerald-50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-3 text-sm text-slate-700">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-600 text-white">
              <Crown className="h-4 w-4" />
            </span>
            <span>
              <span className="font-bold text-[#0B1F3A]">Atividades são Premium.</span> Você vê a
              lista completa aqui e, com o Premium, abre e baixa todos os materiais.
            </span>
          </p>
          <Button
            onClick={() => navigate("/subscription")}
            className="shrink-0 rounded-full bg-green-600 font-bold text-white hover:bg-green-700"
          >
            Assinar Premium · R$ 19,90/mês
          </Button>
        </div>
      )}

      {loading ? (
        <div className="grid gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-56 rounded-3xl" />
          ))}
        </div>
      ) : unavailable || filtered.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-green-50 text-green-600">
            <FileText className="h-7 w-7" />
          </span>
          <h3 className="font-display text-xl font-extrabold text-[#0B1F3A]">
            {unavailable
              ? "Atividades chegando em breve"
              : activities.length === 0
                ? "Nenhuma atividade ainda"
                : "Nada encontrado para essa busca"}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
            {unavailable
              ? "Estamos preparando a biblioteca de atividades da comunidade. Volte em breve."
              : "Envie a primeira atividade, mapa ou lista resolvida e ajude sua turma."}
          </p>
          {!unavailable && (
            <Button
              onClick={() => (user ? setUploadOpen(true) : navigate("/login"))}
              className="mt-5 rounded-full bg-green-600 px-6 font-bold text-white hover:bg-green-700"
            >
              Enviar material
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((a) => {
            const color = subjectColor(a.subject || a.course);
            const isImage = a.file_type.startsWith("image/");
            return (
              <article
                key={a.id}
                className="flex flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_2px_10px_rgba(11,31,58,0.05)] transition-all hover:-translate-y-0.5 hover:shadow-[0_14px_36px_rgba(11,31,58,0.10)]"
              >
                <div className={`h-2 ${color.bar}`} />
                <div className="flex flex-1 flex-col p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <span
                      className={`flex h-10 w-10 items-center justify-center rounded-2xl ${color.badge}`}
                    >
                      {isImage ? <ImageIcon className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-700">
                      <Crown className="h-3.5 w-3.5" /> Premium
                    </span>
                  </div>
                  <h3 className="font-display text-lg font-extrabold leading-snug text-[#0B1F3A]">
                    {a.title}
                  </h3>
                  {a.description && (
                    <p className="mt-1 line-clamp-2 text-sm text-slate-500">{a.description}</p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
                    {a.subject && (
                      <span className={`rounded-full px-2.5 py-1 ${color.soft} ${color.text}`}>
                        {a.subject}
                      </span>
                    )}
                    {a.course && (
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                        {a.course}
                        {a.course_year ? ` · ${a.course_year}` : ""}
                      </span>
                    )}
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                      {isImage ? "Imagem" : "PDF"}
                    </span>
                  </div>
                  <p className="mt-3 text-xs text-slate-400">
                    por <span className="font-semibold text-slate-600">{a.authorName}</span> ·{" "}
                    {formatDate(a.created_at)}
                  </p>
                  {(a.user_id === user?.id ||
                    canModerateSubject(specialists, user?.id, user?.email, a.subject, isAdmin)) && (
                    <div className="mt-4 flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={() => {
                          setEditTarget(a);
                          setEditForm({
                            title: a.title,
                            description: a.description || "",
                            subject: a.subject || "",
                            course: a.course || "",
                            courseYear: a.course_year || "",
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-green-50 hover:text-green-700"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </button>
                      <button
                        onClick={() => setDeleteTarget(a)}
                        className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Excluir
                      </button>
                      {a.user_id !== user?.id && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-800 ring-1 ring-amber-300">
                          <ShieldCheck className="h-3 w-3" /> Especialista
                        </span>
                      )}
                    </div>
                  )}
                  <Button
                    onClick={() => handleOpen(a)}
                    className={`mt-4 w-full rounded-full font-bold ${
                      premium
                        ? "bg-green-600 text-white hover:bg-green-700"
                        : "bg-[#0B1F3A] text-white hover:bg-[#12294d]"
                    }`}
                  >
                    {premium ? (
                      <>
                        <Download className="mr-2 h-4 w-4" /> Abrir material
                      </>
                    ) : (
                      <>
                        <Lock className="mr-2 h-4 w-4" /> Desbloquear com Premium
                      </>
                    )}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Dialog open={!!editTarget} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent className="rounded-3xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">
              Editar material
            </DialogTitle>
            <DialogDescription>
              {editTarget && user && editTarget.user_id !== user.id
                ? "Você está editando como especialista desta matéria. A ação fica registrada para a administração. O arquivo não muda."
                : "Ajuste os dados do material. O arquivo não muda."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Título</label>
              <Input
                value={editForm.title}
                onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                className="rounded-2xl"
                maxLength={200}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Matéria</label>
                <Input
                  value={editForm.subject}
                  onChange={(e) => setEditForm({ ...editForm, subject: e.target.value })}
                  className="rounded-2xl"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Curso</label>
                <Input
                  value={editForm.course}
                  onChange={(e) => setEditForm({ ...editForm, course: e.target.value })}
                  className="rounded-2xl"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Ano ou período</label>
              <Input
                value={editForm.courseYear}
                onChange={(e) => setEditForm({ ...editForm, courseYear: e.target.value })}
                className="rounded-2xl"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Descrição</label>
              <Textarea
                value={editForm.description}
                onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                className="min-h-[80px] rounded-2xl"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setEditTarget(null)}>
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

      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="rounded-3xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">
              Excluir este material?
            </DialogTitle>
            <DialogDescription>
              {deleteTarget && user && deleteTarget.user_id !== user.id
                ? "Ação de especialista: o material e o arquivo serão apagados. A exclusão fica registrada para a administração e não dá para desfazer."
                : "O material e o arquivo serão apagados. Não dá para desfazer."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setDeleteTarget(null)}>
              Cancelar
            </Button>
            <Button
              onClick={handleDelete}
              disabled={moderating}
              className="rounded-full bg-rose-600 font-bold text-white hover:bg-rose-700"
            >
              {moderating ? "Excluindo..." : "Excluir material"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="rounded-3xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">
              Enviar atividade ou material
            </DialogTitle>
            <DialogDescription>
              Compartilhe atividade resolvida, mapa mental ou lista em PDF ou imagem. O material
              fica disponível para assinantes Premium.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Título</label>
              <Input
                placeholder="Ex.: Atividade resolvida de Dietoterapia, unidade 2"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="rounded-2xl"
                maxLength={200}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Matéria</label>
                <Input
                  placeholder="Ex.: Dietoterapia"
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  className="rounded-2xl"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">
                  Curso <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <Input
                  placeholder="Ex.: Nutrição"
                  value={form.course}
                  onChange={(e) => setForm({ ...form, course: e.target.value })}
                  className="rounded-2xl"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">
                Ano ou período <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <Input
                placeholder="Ex.: 3º ano"
                value={form.courseYear}
                onChange={(e) => setForm({ ...form, courseYear: e.target.value })}
                className="rounded-2xl"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">
                Descrição <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <Textarea
                placeholder="O que esse material cobre?"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="min-h-[80px] rounded-2xl"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">
                Arquivo PDF ou imagem, até {MAX_FILE_MB} MB
              </label>
              <Input
                type="file"
                accept="application/pdf,image/*"
                onChange={(e) => handleFile(e.target.files?.[0] || null)}
                className="rounded-2xl file:mr-3 file:rounded-full file:border-0 file:bg-green-100 file:px-3 file:py-1 file:font-bold file:text-green-700"
              />
              {file && <p className="mt-1.5 text-xs text-slate-500">{file.name}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setUploadOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleUpload}
              disabled={saving}
              className="rounded-full bg-green-600 font-bold text-white hover:bg-green-700"
            >
              {saving ? "Enviando..." : "Enviar material"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ActivitiesTab;
