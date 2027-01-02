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
import { CheckCircle2, ChevronDown, ChevronRight, Crown, HelpCircle, MessageCircle, Paperclip, Search, Target, Timer } from "lucide-react";
import {
  CommunityQuestion,
  createQuestion,
  fetchCourseSuggestions,
  fetchQuestions,
  fetchSpecialists,
  findSimilarQuestions,
  formatDate,
  displayQuestionTitle,
  isTitleDerivedFromBody,
  normalizeCommunityText,
  relativeTime,
  Specialist,
  specialistSubjectsOf,
} from "./communityApi";
import { AuthorAvatar, EditorSeal } from "./AuthorBadges";
import { useSpecialistPresence } from "@/lib/communityPresence";
import SpecialistInviteBanner from "./SpecialistInviteBanner";
import ShareQuestionButton from "./ShareQuestionButton";
import LoginInviteDialog from "./LoginInviteDialog";
import PointsCard from "./PointsCard";
import TopHelpersCard from "@/components/Gamification/TopHelpersCard";
import PasseiCharacter from "@/components/PasseiCharacters";

const chipTrigger =
  "h-11 w-auto min-w-[170px] rounded-full border-slate-200 bg-white px-4 font-semibold text-[#0B1F3A] shadow-[0_2px_8px_rgba(11,31,58,0.05)] hover:border-green-300 focus:ring-green-500";

const QuestionsTab = ({ lista = false }: { lista?: boolean }) => {
  const { user, userProfile } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();

  const [questions, setQuestions] = useState<CommunityQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [search, setSearch] = useState("");
  const [subject, setSubject] = useState("all-subjects");
  const [feedFilter, setFeedFilter] = useState<"todas" | "sem-resposta" | "especialista" | "resolvidas">("todas");
  const [specialists, setSpecialists] = useState<Specialist[]>([]);
  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false);
  const [showExtras, setShowExtras] = useState(false);

  const [askOpen, setAskOpen] = useState(false);
  const [loginInvite, setLoginInvite] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Rascunho da pergunta sobrevive ao cadastro: quem escreveu, foi criar
  // conta e voltou, encontra o texto aqui.
  const [form, setForm] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem("pf_rascunho_pergunta") || "null");
      if (saved && typeof saved === "object") {
        return {
          question: typeof saved.question === "string" ? saved.question : "",
          subject: typeof saved.subject === "string" ? saved.subject : "",
          course: typeof saved.course === "string" ? saved.course : "",
        };
      }
    } catch { /* sem rascunho */ }
    return { question: "", subject: "", course: "" };
  });
  useEffect(() => {
    try {
      if (form.question.trim() || form.subject.trim()) {
        sessionStorage.setItem("pf_rascunho_pergunta", JSON.stringify(form));
      } else {
        sessionStorage.removeItem("pf_rascunho_pergunta");
      }
    } catch { /* segue sem salvar */ }
  }, [form]);
  const [courseSuggestions, setCourseSuggestions] = useState<string[]>([]);

  const load = async (showSkeleton = true) => {
    if (showSkeleton) setLoading(true);
    const [data, specialistRows] = await Promise.all([fetchQuestions(), fetchSpecialists()]);
    setSpecialists(specialistRows);
    if (data === null) {
      setUnavailable(true);
      if (showSkeleton) setQuestions([]);
    } else {
      setUnavailable(false);
      setQuestions(data);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
    // Lista viva sem recarregar a página: atualiza em silêncio,
    // mantendo busca, matéria e filtro escolhidos.
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load(false);
    }, 15000);
    const onVisible = () => {
      if (document.visibilityState === "visible") load(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Curso já vem preenchido: primeiro o que a pessoa usou da última vez,
  // senão o curso do perfil. Ela pode trocar, e outro curso pode ser digitado.
  useEffect(() => {
    if (!user) return;
    let lastCourse = "";
    try {
      lastCourse = localStorage.getItem("passeifacil:curso-comunidade") || "";
    } catch {
      lastCourse = "";
    }
    if (lastCourse) {
      setForm((current) => (current.course ? current : { ...current, course: lastCourse }));
    }
    fetchCourseSuggestions(userProfile?.interest_areas).then(({ suggestions, profileCourse }) => {
      setCourseSuggestions(suggestions);
      const prefill = lastCourse || profileCourse;
      if (prefill) {
        setForm((current) => (current.course ? current : { ...current, course: prefill }));
      }
    });
  }, [user, userProfile?.interest_areas]);

  const attachedQuizId = searchParams.get("quiz");
  const attachedQuestionId = searchParams.get("questao");
  const attachedQuizTitle = searchParams.get("prova") || "";
  const attachedSourceKind = searchParams.get("origem") || "quiz";
  // Botão "Perguntar" e botão da questão do quiz: abre o formulário
  // já com matéria, curso e questão anexada quando vier da prova.
  useEffect(() => {
    if (searchParams.get("perguntar") === "1") {
      const materia = searchParams.get("materia") || "";
      const curso = searchParams.get("curso") || "";
      setForm((current) => ({
        ...current,
        subject: materia || current.subject,
        course: curso || current.course,
        question: current.question || searchParams.get("duvida") || (attachedQuestionId ? "Não entendi esta questão da prova. Alguém pode explicar? " : ""),
      }));
      if (user) {
        setAskOpen(true);
      } else {
        // Guarda o retorno completo, com perguntar e a dúvida já escrita,
        // para voltar ao formulário aberto depois do cadastro.
        try {
          sessionStorage.setItem(
            "pf_retorno_apos_login",
            `/explore?${searchParams.toString()}`
          );
        } catch { /* segue para o convite */ }
        setLoginInvite("perguntar para a comunidade");
      }
      const next = new URLSearchParams(searchParams);
      next.delete("perguntar");
      next.delete("duvida");
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, setSearchParams, user, navigate]);

  const subjects = useMemo(() => {
    const byNormalized = new Map<string, string>();
    questions.forEach((q) => {
      const clean = (q.subject || "").trim().replace(/\s+/g, " ");
      if (clean && !byNormalized.has(normalizeCommunityText(clean))) {
        byNormalized.set(normalizeCommunityText(clean), clean);
      }
    });
    return [...byNormalized.values()].sort((a, b) => a.localeCompare(b));
  }, [questions]);

  const subjectSuggestions = useMemo(() => {
    const byNormalized = new Map<string, string>();
    [
      ...subjects,
      "Anatomia",
          "Bioquímica",
          "Biologia",
          "Dietoterapia",
          "Farmacologia",
          "Fisiologia",
          "História",
          "Inglês",
          "Matemática",
          "Microbiologia",
          "Nutrição Clínica",
          "Português",
          "Química",
      "Saúde Coletiva",
    ].forEach((item) => {
      const clean = item.trim().replace(/\s+/g, " ");
      if (clean && !byNormalized.has(normalizeCommunityText(clean))) {
        byNormalized.set(normalizeCommunityText(clean), clean);
      }
    });
    return [...byNormalized.values()].sort((a, b) => a.localeCompare(b));
  }, [subjects]);

  const allCourseSuggestions = useMemo(() => {
    const byNormalized = new Map<string, string>();
    [
      ...courseSuggestions,
      ...questions.map((q) => q.course).filter(Boolean),
      "Administração",
          "Biomedicina",
          "Direito",
          "Educação Física",
          "Enfermagem",
          "Engenharia",
          "Farmácia",
          "Fisioterapia",
          "Medicina",
          "Nutrição",
          "Odontologia",
          "Pedagogia",
      "Psicologia",
    ].forEach((item) => {
      const clean = item.trim().replace(/\s+/g, " ");
      if (clean && !byNormalized.has(normalizeCommunityText(clean))) {
        byNormalized.set(normalizeCommunityText(clean), clean);
      }
    });
    return [...byNormalized.values()].sort((a, b) => a.localeCompare(b));
  }, [courseSuggestions, questions]);

  const filtered = useMemo(() => {
    const term = normalizeCommunityText(search);
    return questions.filter((q) => {
      if (subject !== "all-subjects" && normalizeCommunityText(q.subject) !== normalizeCommunityText(subject)) return false;
      if (feedFilter === "sem-resposta" && q.answersCount > 0) return false;
      if (feedFilter === "especialista" && !q.hasSpecialistAnswer) return false;
      if (feedFilter === "resolvidas" && !q.accepted_answer_id) return false;
      if (!term) return true;
      return [q.title, q.body, q.subject, q.course].some((value) =>
        normalizeCommunityText(value || "").includes(term)
      );
    });
  }, [questions, search, subject, feedFilter]);

  const similarQuestions = useMemo(
    () => findSimilarQuestions(form.question, questions.filter((q) => q.user_id !== user?.id)),
    [form.question, questions, user?.id]
  );
  const subjectMatches = useMemo(() => {
    const term = normalizeCommunityText(form.subject);
    if (!term) return subjectSuggestions.slice(0, 6);
    return subjectSuggestions
      .filter((item) => normalizeCommunityText(item).includes(term))
      .slice(0, 6);
  }, [form.subject, subjectSuggestions]);
  const canonical = (value: string, options: string[]) =>
    options.find((item) => normalizeCommunityText(item) === normalizeCommunityText(value)) ||
    value.trim().replace(/\s+/g, " ");

  const mySpecialistSubjects = user ? specialistSubjectsOf(specialists, user.id) : [];
  const onlineSpecialists = useSpecialistPresence({
    userId: user?.id,
    name: userProfile?.name,
    mySubjects: mySpecialistSubjects,
  });
  const missionQuestions = useMemo(
    () =>
      questions
        .filter((q) => q.answersCount === 0 && q.user_id !== user?.id)
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
        .slice(0, 3),
    [questions, user?.id]
  );

  const handleAsk = async () => {
    if (!user) {
      setLoginInvite("perguntar para a comunidade");
      return;
    }
    const missing: string[] = [];
    if (form.question.trim().length < 15) missing.push("conte um pouco mais da dúvida (pelo menos 15 letras)");
    if (!form.subject.trim()) missing.push("escolha a matéria");
    if (!form.course.trim()) missing.push("informe o curso que você está fazendo");
    if (missing.length > 0) {
      toast({
        title: "Falta pouco para publicar",
        description: `Para publicar, ${missing.join(", ")}. O que você já escreveu continua aqui.`,
        variant: "destructive",
      });
      return;
    }
    if (similarQuestions.length > 0 && !duplicateConfirmed) {
      setDuplicateConfirmed(true);
      toast({
        title: "Parece que já perguntaram isso",
        description: "Confira as dúvidas parecidas aqui. Se a sua é diferente, toque em Publicar mesmo assim.",
      });
      return;
    }
    setSaving(true);
    const created = await createQuestion({
      userId: user.id,
      question: form.question,
      subject: canonical(form.subject, subjectSuggestions),
      course: canonical(form.course, allCourseSuggestions),
      quizId: attachedQuizId,
      quizQuestionId: attachedQuestionId,
      sourceKind: attachedSourceKind,
    });
    setSaving(false);
    if (!created || !created.id) {
      toast({
        title: /duplicad/i.test(created?.error || "") ? "Dúvida duplicada" : "Não foi possível publicar",
        description: /duplicad/i.test(created?.error || "")
          ? "Você já publicou essa mesma dúvida. Abra a pergunta existente para acompanhar as respostas."
          : "Tente novamente em instantes. O que você escreveu continua aqui.",
        variant: "destructive",
      });
      return;
    }
    try {
      localStorage.setItem("passeifacil:curso-comunidade", form.course.trim());
    } catch {
      // sem armazenamento local, o curso do perfil pré-preenche da próxima vez
    }
    try { sessionStorage.removeItem("pf_rascunho_pergunta"); } catch { /* segue */ }
    setAskOpen(false);
    setDuplicateConfirmed(false);
    setForm({ question: "", subject: "", course: form.course.trim() });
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
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtrar dúvidas">
        {[
          { id: "todas" as const, label: "Todas" },
          { id: "sem-resposta" as const, label: "Sem resposta" },
          { id: "especialista" as const, label: "Com especialista" },
          { id: "resolvidas" as const, label: "Resolveu a dúvida" },
        ].map((chip) => (
          <button
            key={chip.id}
            role="tab"
            aria-selected={feedFilter === chip.id}
            onClick={() => setFeedFilter(chip.id)}
            className={`rounded-full px-4 py-2 text-sm font-extrabold transition ${
              feedFilter === chip.id
                ? "border-2 border-[#58cc02] bg-[#d7ffb8] text-[#2f6b00]"
                : "border border-slate-200 bg-white text-[#0B1F3A] hover:border-green-300"
            }`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {user && missionQuestions.length > 0 && (
        <button
          onClick={() => navigate(`/explore/pergunta/${missionQuestions[0].id}`)}
          className="flex w-full flex-wrap items-center justify-between gap-2 rounded-full border border-green-200 bg-green-50 px-4 py-2.5 text-left text-sm font-bold text-[#0B1F3A] transition hover:border-green-300"
        >
          <span className="inline-flex min-w-0 items-center gap-2">
            <Target className="h-4 w-4 shrink-0 text-green-600" />
            <span className="truncate">
              Missão: {missionQuestions.length} {missionQuestions.length === 1 ? "dúvida sem resposta" : "dúvidas sem resposta"} · bônus pra primeira resposta
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-extrabold text-green-700">
            <Timer className="h-3.5 w-3.5" /> Responder agora
          </span>
        </button>
      )}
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
        </div>
      ) : (
        <div className={lista ? "space-y-2 transition-all duration-200" : "space-y-4 transition-all duration-200"}>
          {filtered.map((q) => {
            const color = subjectColor(q.subject || q.course);
            if (lista) {
              return (
                <div key={q.id} onClick={() => navigate(`/explore/pergunta/${q.id}`)} className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border-2 border-[#e5e5e5] bg-white px-3 py-2.5 text-left shadow-[0_3px_0_#e5e5e5] transition-all duration-200 hover:border-[#b8e986] hover:bg-[#f7fff0]">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${color.soft} ${color.text}`} aria-hidden="true"><HelpCircle className="h-5 w-5" /></span>
                  <div className="min-w-0 flex-1">
                    <h3 title={displayQuestionTitle(q.title, q.body)} className="truncate font-display text-[0.98rem] font-extrabold leading-tight text-[#0B1F3A]">{displayQuestionTitle(q.title, q.body)}</h3>
                    <p className="truncate text-xs font-semibold leading-tight text-slate-500">{[q.subject || q.course || null, `${q.answersCount} ${q.answersCount === 1 ? "resposta" : "respostas"}`, q.accepted_answer_id ? "Resolveu a dúvida" : q.answersCount === 0 ? "Sem resposta" : null].filter(Boolean).join(" · ")}</p>
                  </div>
                  <span className="hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#e8f9df] px-2 py-1 text-[0.68rem] font-extrabold leading-none text-[#46a302] min-[420px]:inline-flex"><HelpCircle className="h-3 w-3" /> Pergunta</span>
                  <ShareQuestionButton questionId={q.id} title={q.title} className="h-9 shrink-0 px-2.5 text-xs" />
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-300" />
                </div>
              );
            }
            return (
              <div
                key={q.id}
                onClick={() => navigate(`/explore/pergunta/${q.id}`)}
                className="block w-full cursor-pointer rounded-3xl border border-slate-200/80 bg-white p-5 text-left shadow-[0_2px_10px_rgba(11,31,58,0.05)] transition-all hover:-translate-y-0.5 hover:shadow-[0_14px_36px_rgba(11,31,58,0.10)] sm:p-6"
              >
                <div className="flex items-start gap-4">
                  <AuthorAvatar name={q.authorName} avatar={q.authorAvatar} size="lg" />
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-lg font-extrabold leading-snug text-[#0B1F3A]">
                      {displayQuestionTitle(q.title, q.body)}
                    </h3>
                    {q.body && !isTitleDerivedFromBody(q.title, q.body) && (
                      <p className="mt-1 line-clamp-2 text-sm text-slate-500">{q.body}</p>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
                      {q.subject && (
                        <span className={`rounded-full px-2.5 py-1 ${color.soft} ${color.text}`}>
                          {q.subject}
                        </span>
                      )}
                      {q.course && normalizeCommunityText(q.course) !== normalizeCommunityText(q.subject) && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                          {q.course}
                        </span>
                      )}
                      {q.hasQuizAttachment && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-1 text-violet-700">
                          <Paperclip className="h-3.5 w-3.5" /> Questão de prova anexada
                        </span>
                      )}
                      {q.hasSpecialistAnswer && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-1 font-extrabold text-[#0B1F3A] ring-1 ring-amber-500">
                          <Crown className="h-3.5 w-3.5" /> Respondida por especialista
                        </span>
                      )}
                      {q.accepted_answer_id ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-green-600 px-2.5 py-1 font-extrabold text-white">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Resolveu a dúvida
                        </span>
                      ) : q.answersCount > 0 && !q.hasSpecialistAnswer ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-green-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Respondida
                        </span>
                      ) : q.answersCount === 0 ? (
                        <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-700">
                          Sem resposta
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                        <span className="inline-flex items-center gap-1.5">
                          por <span className="font-semibold text-slate-600">{q.authorName}</span>
                          <EditorSeal role={q.authorRole} />
                        </span>
                        <span>{formatDate(q.created_at)}</span>
                        <span className="inline-flex items-center gap-1">
                          <MessageCircle className="h-3.5 w-3.5" />
                          {q.answersCount} {q.answersCount === 1 ? "resposta" : "respostas"}
                        </span>
                      </p>
                      <ShareQuestionButton
                        questionId={q.id}
                        title={q.title}
                        className="h-9 px-4 text-sm"
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div>
        <button
          onClick={() => setShowExtras((v) => !v)}
          aria-expanded={showExtras}
          className="flex w-full items-center justify-between rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-extrabold text-[#0B1F3A] transition hover:border-green-300"
        >
          Meus pontos, ranking e especialista
          <ChevronDown className={`h-4 w-4 transition-transform ${showExtras ? "rotate-180" : ""}`} />
        </button>
        {showExtras && (
          <div className="mt-4 space-y-5">
            <PointsCard />
            <TopHelpersCard />
      {onlineSpecialists.length > 0 && (
        <section className="rounded-3xl border border-amber-200 bg-amber-50/70 p-4">
          <p className="flex items-center gap-2 font-display font-extrabold text-[#0B1F3A]">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-green-500" />
            Especialista online agora
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {onlineSpecialists.map((specialist) => (
              <span key={specialist.id} className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm font-bold text-[#0B1F3A] ring-1 ring-amber-200">
                <Crown className="h-4 w-4 text-amber-500" />
                {specialist.name} · {specialist.subjects.join(", ")}
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Pergunte na matéria dele que a chance de resposta rápida é maior.
          </p>
        </section>
      )}

      <p className="text-sm text-slate-500">
        Perguntas e respostas são gratuitas e feitas pela comunidade. Vote em{" "}
        <span className="font-semibold text-green-700">Confio</span> ou{" "}
        <span className="font-semibold text-rose-600">Não confio</span> para mostrar quais
        respostas são confiáveis. A lista atualiza sozinha, sem recarregar.
      </p>

          </div>
        )}
      </div>
      <SpecialistInviteBanner />
      <Dialog open={askOpen} onOpenChange={setAskOpen}>
        <DialogContent className="flex max-h-[94dvh] flex-col gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-2xl">
          <DialogHeader className="shrink-0 px-5 pb-2 pt-5 pr-12 text-left sm:px-6 sm:pt-6">
            <div className="flex items-center gap-3">
              <div className="relative shrink-0" aria-hidden="true">
                <PasseiCharacter variant="scratch" bodyColor="#1cb0f6" className="h-16 w-16 sm:h-20 sm:w-20" label="" />
                <span className="absolute -right-1 top-0 flex h-6 w-6 animate-bounce items-center justify-center rounded-full bg-[#1cb0f6] text-sm font-black text-white shadow-[0_3px_0_#1899d6]">?</span>
              </div>
              <div className="min-w-0">
                <DialogTitle className="font-display text-xl font-black lowercase leading-tight text-[#58cc02] sm:text-2xl">
                  tire sua dúvida
                </DialogTitle>
                <DialogDescription className="mt-1 text-sm font-semibold leading-snug text-slate-500">
                  Escreva sua dúvida. A turma responde junto com você.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-4 pt-2 sm:px-6">
            {attachedQuestionId && (
              <p className="flex min-w-0 items-center gap-2 rounded-2xl bg-violet-50 px-3 py-2 text-sm font-bold text-violet-800 ring-1 ring-violet-200">
                <Paperclip className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  Questão{attachedQuizTitle ? ` de ${attachedQuizTitle}` : " da prova"} anexada
                </span>
              </p>
            )}
            <Textarea
              placeholder="Escreva sua dúvida aqui..."
              value={form.question}
              onChange={(e) => {
                setForm({ ...form, question: e.target.value });
                setDuplicateConfirmed(false);
              }}
              className="min-h-[112px] rounded-2xl border-slate-200 bg-slate-50 p-4 text-base leading-relaxed focus-visible:ring-green-500"
              autoFocus
            />
            {duplicateConfirmed && similarQuestions.length > 0 && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2.5">
                <p className="text-sm font-extrabold text-amber-900">Já tem dúvida parecida:</p>
                <ul className="mt-1.5 space-y-1">
                  {similarQuestions.map(({ question: similar }) => (
                    <li key={similar.id} className="flex min-w-0 items-baseline gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setAskOpen(false);
                          navigate(`/explore/pergunta/${similar.id}`);
                        }}
                        className="min-w-0 truncate text-left text-sm font-bold text-green-800 underline decoration-green-300 underline-offset-2 hover:text-green-700"
                      >
                        {similar.title}
                      </button>
                      <span className="shrink-0 text-xs font-semibold text-slate-500">
                        {similar.answersCount} {similar.answersCount === 1 ? "resposta" : "respostas"}
                        {similar.accepted_answer_id ? " · já resolveu" : ""}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 text-xs font-semibold text-amber-800">
                  Se a sua é diferente, toque em Publicar mesmo assim.
                </p>
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">
                  Matéria
                </label>
                <Input
                  placeholder="Ex.: Dietoterapia"
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  className="h-11 rounded-full px-4"
                  list="materias-comunidade"
                />
                <datalist id="materias-comunidade">
                  {subjectSuggestions.map((suggestion) => (
                    <option key={suggestion} value={suggestion} />
                  ))}
                </datalist>
                {!form.subject.trim() && subjectMatches.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {subjectMatches.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => setForm({ ...form, subject: suggestion })}
                        className={`rounded-full px-3 py-1 text-xs font-bold ring-1 transition ${
                          normalizeCommunityText(form.subject) === normalizeCommunityText(suggestion)
                            ? "bg-green-600 text-white ring-green-600"
                            : "bg-white text-slate-600 ring-slate-200 hover:ring-green-300"
                        }`}
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">
                  Curso
                </label>
                <Input
                  placeholder="Ex.: Nutrição"
                  value={form.course}
                  onChange={(e) => setForm({ ...form, course: e.target.value })}
                  className="h-11 rounded-full px-4"
                  list="cursos-comunidade"
                />
                <datalist id="cursos-comunidade">
                  {allCourseSuggestions.map((suggestion) => (
                    <option key={suggestion} value={suggestion} />
                  ))}
                </datalist>
              </div>
            </div>
          </div>
          <DialogFooter className="shrink-0 flex-row gap-2 border-t border-slate-100 bg-white px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:justify-end sm:px-6">
            <Button variant="outline" className="h-12 rounded-full px-5 font-extrabold" onClick={() => setAskOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleAsk}
              disabled={saving}
              className="h-12 flex-1 rounded-full bg-[#58cc02] px-5 text-base font-black text-white shadow-[0_4px_0_#46a302] transition-transform hover:bg-[#61e002] active:translate-y-1 active:shadow-none sm:flex-none sm:px-8"
            >
              {saving ? "Publicando..." : duplicateConfirmed && similarQuestions.length > 0 ? "Publicar mesmo assim" : "Publicar dúvida"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <LoginInviteDialog action={loginInvite} onClose={() => setLoginInvite(null)} />
    </div>
  );
};

export default QuestionsTab;
