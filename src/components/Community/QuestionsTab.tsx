import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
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
import { CheckCircle2, HelpCircle, MessageCircle, Plus, Search } from "lucide-react";
import { CommunityQuestion, createQuestion, fetchQuestions, formatDate } from "./communityApi";

const chipTrigger =
  "h-11 w-auto min-w-[170px] rounded-full border-slate-200 bg-white px-4 font-semibold text-[#0B1F3A] shadow-[0_2px_8px_rgba(11,31,58,0.05)] hover:border-green-300 focus:ring-green-500";

const QuestionsTab = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();

  const [questions, setQuestions] = useState<CommunityQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [search, setSearch] = useState("");
  const [subject, setSubject] = useState("all-subjects");

  const [askOpen, setAskOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ title: "", body: "", subject: "", course: "" });

  const load = async () => {
    setLoading(true);
    const data = await fetchQuestions();
    if (data === null) {
      setUnavailable(true);
      setQuestions([]);
    } else {
      setUnavailable(false);
      setQuestions(data);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  // Botão "Perguntar" do cabeçalho: abre o formulário direto e limpa o parâmetro.
  useEffect(() => {
    if (searchParams.get("perguntar") === "1") {
      if (user) {
        setAskOpen(true);
      } else {
        navigate("/login");
        return;
      }
      const next = new URLSearchParams(searchParams);
      next.delete("perguntar");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, user, navigate]);

  const subjects = useMemo(
    () => [...new Set(questions.map((q) => q.subject).filter(Boolean))].sort(),
    [questions]
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return questions.filter((q) => {
      if (subject !== "all-subjects" && q.subject !== subject) return false;
      if (!term) return true;
      return (
        q.title.toLowerCase().includes(term) ||
        q.body.toLowerCase().includes(term) ||
        q.subject.toLowerCase().includes(term) ||
        q.course.toLowerCase().includes(term)
      );
    });
  }, [questions, search, subject]);

  const handleAsk = async () => {
    if (!user) {
      navigate("/login");
      return;
    }
    if (form.title.trim().length < 5 || !form.subject.trim()) {
      toast({
        title: "Complete a pergunta",
        description: "Escreva um título claro e informe a matéria.",
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    const created = await createQuestion({ userId: user.id, ...form });
    setSaving(false);
    if (!created) {
      toast({
        title: "Não foi possível publicar",
        description: "Tente novamente em instantes.",
        variant: "destructive",
      });
      return;
    }
    setAskOpen(false);
    setForm({ title: "", body: "", subject: "", course: "" });
    toast({ title: "Pergunta publicada", description: "A comunidade já pode responder." });
    navigate(`/explore/pergunta/${created.id}`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Buscar dúvida por tema, matéria ou curso..."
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
          onClick={() => (user ? setAskOpen(true) : navigate("/login"))}
          className="h-14 shrink-0 rounded-full bg-green-600 px-6 text-base font-bold text-white shadow-[0_10px_24px_rgba(22,163,74,0.30)] hover:bg-green-700"
        >
          <Plus className="mr-2 h-5 w-5" /> Perguntar
        </Button>
      </div>

      <p className="text-sm text-slate-500">
        Perguntas e respostas são gratuitas e feitas pela comunidade. Vote em{" "}
        <span className="font-semibold text-green-700">Confio</span> ou{" "}
        <span className="font-semibold text-rose-600">Não confio</span> para mostrar quais
        respostas são confiáveis.
      </p>

      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 rounded-3xl" />
          ))}
        </div>
      ) : unavailable || filtered.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-green-50 text-green-600">
            <HelpCircle className="h-7 w-7" />
          </span>
          <h3 className="font-display text-xl font-extrabold text-[#0B1F3A]">
            {unavailable
              ? "Perguntas e respostas chegando em breve"
              : questions.length === 0
                ? "Nenhuma pergunta ainda"
                : "Nada encontrado para essa busca"}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
            {unavailable
              ? "Estamos preparando esse espaço da comunidade. Volte em breve para perguntar e responder."
              : "Seja a primeira pessoa a perguntar e ajude a comunidade a crescer."}
          </p>
          {!unavailable && (
            <Button
              onClick={() => (user ? setAskOpen(true) : navigate("/login"))}
              className="mt-5 rounded-full bg-green-600 px-6 font-bold text-white hover:bg-green-700"
            >
              Fazer uma pergunta
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((q) => {
            const color = subjectColor(q.subject || q.course);
            return (
              <button
                key={q.id}
                onClick={() => navigate(`/explore/pergunta/${q.id}`)}
                className="block w-full rounded-3xl border border-slate-200/80 bg-white p-5 text-left shadow-[0_2px_10px_rgba(11,31,58,0.05)] transition-all hover:-translate-y-0.5 hover:shadow-[0_14px_36px_rgba(11,31,58,0.10)] sm:p-6"
              >
                <div className="flex items-start gap-4">
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${color.badge}`}
                  >
                    <HelpCircle className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-lg font-extrabold leading-snug text-[#0B1F3A]">
                      {q.title}
                    </h3>
                    {q.body && (
                      <p className="mt-1 line-clamp-2 text-sm text-slate-500">{q.body}</p>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
                      {q.subject && (
                        <span className={`rounded-full px-2.5 py-1 ${color.soft} ${color.text}`}>
                          {q.subject}
                        </span>
                      )}
                      {q.course && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                          {q.course}
                        </span>
                      )}
                      {q.answersCount > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-green-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Respondida
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-700">
                          Aguardando resposta
                        </span>
                      )}
                    </div>
                    <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                      <span>
                        por <span className="font-semibold text-slate-600">{q.authorName}</span>
                      </span>
                      <span>{formatDate(q.created_at)}</span>
                      <span className="inline-flex items-center gap-1">
                        <MessageCircle className="h-3.5 w-3.5" />
                        {q.answersCount} {q.answersCount === 1 ? "resposta" : "respostas"}
                      </span>
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <Dialog open={askOpen} onOpenChange={setAskOpen}>
        <DialogContent className="rounded-3xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">
              Perguntar para a comunidade
            </DialogTitle>
            <DialogDescription>
              Descreva sua dúvida com clareza. Outros alunos respondem e a comunidade vota na
              confiança de cada resposta.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Título</label>
              <Input
                placeholder="Ex.: Qual a diferença entre dieta hipocalórica e restritiva?"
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
                Detalhes <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <Textarea
                placeholder="Conte o contexto da dúvida para facilitar a resposta..."
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
                className="min-h-[110px] rounded-2xl"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setAskOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleAsk}
              disabled={saving}
              className="rounded-full bg-green-600 font-bold text-white hover:bg-green-700"
            >
              {saving ? "Publicando..." : "Publicar pergunta"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default QuestionsTab;
