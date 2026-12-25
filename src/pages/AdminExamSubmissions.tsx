import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  CopyCheck,
  ExternalLink,
  FileUp,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  TriangleAlert,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import {
  COMPLETENESS_FIELDS,
  ExamQueueFile,
  MISSING_FIELDS,
  completenessLabel,
  completenessScore,
  bulkReviewExamFiles,
  examFileSignedUrl,
  examStatusLabel,
  fetchExamQueue,
  saveExamTranscription,
  setExamSubmissionSubject,
  ExamDraftQuestion,
  approveExamFileForAI,
  transcribeExamFileWithAI,
  fetchExamDrafts,
  saveExamDraft,
  finalApproveExamDrafts,
  rejectExamDrafts,
  StudentBankQuiz,
  fetchStudentBankQuizzes,
  renameStudentBankQuiz,
  chatGptPrompt,
  chatGptUrl,
  importChatGptQuestions,
} from "@/lib/examSubmission";

const STATUS_OPTIONS = [
  { id: "pendente", label: "Aguardando revisão" },
  { id: "aprovada", label: "Aprovadas" },
  { id: "duplicada", label: "Duplicadas" },
  { id: "rejeitada", label: "Não aproveitadas" },
  { id: "todas", label: "Todas" },
];

interface Draft {
  statement: string;
  optionsText: string;
  correctIndex: number;
  explanation: string;
  topic: string;
  difficulty: string;
  aiCompletedFields: string[];
  missingFields: string[];
  completenessNotes: string;
  replaceMatched: boolean;
}

function draftOf(row: ExamQueueFile): Draft {
  return {
    statement: row.statement || row.extracted_text || "",
    optionsText: (row.options || []).join("\n"),
    correctIndex: row.correct_index || 0,
    explanation: row.explanation || "",
    topic: row.topic || "",
    difficulty: row.difficulty || "media",
    aiCompletedFields: row.ai_completed_fields || [],
    missingFields: row.missing_fields || [],
    completenessNotes: row.completeness_notes || "",
    replaceMatched: row.replace_matched !== false,
  };
}

export default function AdminExamSubmissions() {
  const { isAdmin, loading } = useAuth();
  const { toast } = useToast();
  const [rows, setRows] = useState<ExamQueueFile[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState("pendente");
  const [search, setSearch] = useState("");
  const [loadingRows, setLoadingRows] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [subjectDrafts, setSubjectDrafts] = useState<Record<string, string>>({});
  const [aiDrafts, setAiDrafts] = useState<Record<string, ExamDraftQuestion[]>>({});
  const [selectedDrafts, setSelectedDrafts] = useState<Set<string>>(new Set());
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [chatGptOpen, setChatGptOpen] = useState<Set<string>>(new Set());
  const [chatGptCode, setChatGptCode] = useState<Record<string, string>>({});
  const [chatGptAppend, setChatGptAppend] = useState<Record<string, boolean>>({});
  const [bankQuizzes, setBankQuizzes] = useState<StudentBankQuiz[]>([]);
  const [quizTitleDrafts, setQuizTitleDrafts] = useState<Record<string, string>>({});
  const [renameDrafts, setRenameDrafts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingRows(true);
    const result = await fetchExamQueue(status, search);
    setRows(result.rows);
    setError(result.error);
    setDrafts(
      Object.fromEntries(result.rows.map((row) => [row.id, draftOf(row)]))
    );
    setSelected(new Set());
    setSelectedDrafts(new Set());
    const conference = result.rows.filter(
      (row) => row.workflow_stage === "aguardando_conferencia"
    );
    const entries = await Promise.all(
      conference.map(async (row) => [row.id, await fetchExamDrafts(row.id)] as const)
    );
    setAiDrafts(Object.fromEntries(entries));
    const quizzes = await fetchStudentBankQuizzes();
    setBankQuizzes(quizzes);
    setRenameDrafts(Object.fromEntries(quizzes.map((q) => [q.id, q.title])));
    setLoadingRows(false);
  }, [isAdmin, status, search]);

  useEffect(() => {
    const timer = window.setTimeout(load, 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  const selectedIds = useMemo(() => Array.from(selected), [selected]);

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const openFile = async (row: ExamQueueFile) => {
    const url = await examFileSignedUrl(row.storage_path);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
    else
      toast({
        title: "Arquivo sem link",
        description: "Duplicada reconhecida antes do upload não guarda arquivo.",
        variant: "destructive",
      });
  };

  const saveDraft = async (row: ExamQueueFile): Promise<boolean> => {
    const draft = drafts[row.id] || draftOf(row);
    const options = draft.optionsText
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean);
    const result = await saveExamTranscription({
      id: row.id,
      statement: draft.statement,
      options,
      correctIndex: draft.correctIndex,
      explanation: draft.explanation,
      topic: draft.topic,
      difficulty: draft.difficulty,
      aiCompletedFields: draft.aiCompletedFields,
      missingFields: draft.missingFields,
      completenessNotes: draft.completenessNotes,
      replaceMatched: draft.replaceMatched,
    });
    if (!result.ok) {
      toast({
        title: "Não salvou a transcrição",
        description: result.error || "Confere os campos e tenta de novo.",
        variant: "destructive",
      });
    }
    return result.ok;
  };

  const correctSubject = async (row: ExamQueueFile, subject: string) => {
    if (!subject.trim() || saving) return;
    setSaving(true);
    const result = await setExamSubmissionSubject(row.submission_id, subject);
    setSaving(false);
    if (!result.ok) {
      toast({
        title: "Não deu para corrigir a matéria",
        description: result.error || "Tenta de novo em instantes.",
        variant: "destructive",
      });
      return;
    }
    toast({ title: "Matéria corrigida", description: `Envio agora está em ${subject.trim()}.` });
    void load();
  };

  // Passo 1: aprova a foto/PDF e a mesma IA do Criar com IA transcreve.
  const approveAndTranscribe = async (row: ExamQueueFile, start = 1) => {
    if (aiBusy) return;
    setAiBusy(row.id);
    if (start === 1) {
      const approved = await approveExamFileForAI(row.id);
      if (!approved.ok) {
        setAiBusy(null);
        toast({ title: "Não aprovou a foto", description: approved.error || "Tenta de novo.", variant: "destructive" });
        return;
      }
    }
    toast({ title: "IA transcrevendo", description: "Mesma IA do Criar com IA. Nada entra no quiz ainda." });
    const result = await transcribeExamFileWithAI(row, start);
    setAiBusy(null);
    if (!result.ok) {
      toast({ title: "IA não conseguiu transcrever", description: result.error || "Tenta de novo.", variant: "destructive" });
    } else {
      toast({
        title: "Transcrição pronta para conferir",
        description: `${result.saved} questão(ões) aguardando seu OK final (passo 2).`,
      });
    }
    void load();
  };


  // Opção economizar: abrir no ChatGPT com prompt pronto (sem token do site).
  const openInChatGpt = async (row: ExamQueueFile, start = 1) => {
    const url = await examFileSignedUrl(row.storage_path);
    if (!url) {
      toast({ title: "Arquivo sem link", description: "Duplicada reconhecida antes do upload não guarda arquivo.", variant: "destructive" });
      return;
    }
    const prompt = chatGptPrompt(row, url, start);
    try { await navigator.clipboard.writeText(prompt); } catch { /* prompt vai na URL */ }
    window.open(chatGptUrl(prompt), "_blank", "noopener,noreferrer");
    setChatGptOpen((current) => new Set(current).add(row.id));
    toast({
      title: "ChatGPT aberto com o prompt pronto",
      description: "O link do arquivo vale 30 minutos. Se ele não conseguir abrir, anexa o arquivo na conversa. Depois cola o código que ele devolver aqui.",
    });
  };

  const importFromChatGpt = async (row: ExamQueueFile, append: boolean) => {
    if (saving) return;
    setSaving(true);
    const result = await importChatGptQuestions(row, chatGptCode[row.id] || "", append);
    setSaving(false);
    if (!result.ok) {
      toast({ title: "Não importou o código", description: result.error || "Confere o código colado.", variant: "destructive" });
      return;
    }
    toast({
      title: "Rascunhos do ChatGPT na conferência",
      description: `${result.saved} questão(ões) aguardando seu OK final (passo 2). Nada entrou no quiz ainda.`,
    });
    setChatGptCode((current) => ({ ...current, [row.id]: "" }));
    void load();
  };

  const chatGptBox = (row: ExamQueueFile, appendDefault: boolean) =>
    chatGptOpen.has(row.id) ? (
      <div className="mt-3 w-full rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
        <p className="text-sm font-bold text-emerald-950">
          Cola aqui o código que o ChatGPT devolver. Vira rascunho na
          conferência, igual ao da IA do site, sem gastar token.
        </p>
        <textarea
          value={chatGptCode[row.id] || ""}
          onChange={(e) => setChatGptCode((current) => ({ ...current, [row.id]: e.target.value }))}
          rows={5}
          placeholder='[{"statement":"...","options":["...","..."],"correct_index":0}]'
          className="mt-2 w-full rounded-2xl border border-emerald-200 bg-white p-3 font-mono text-xs"
          aria-label="Código de questões devolvido pelo ChatGPT"
        />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm font-bold text-emerald-950">
            <input
              type="checkbox"
              checked={chatGptAppend[row.id] ?? appendDefault}
              onChange={(e) => setChatGptAppend((current) => ({ ...current, [row.id]: e.target.checked }))}
              className="h-4 w-4 accent-emerald-700"
            />
            Acrescentar aos rascunhos que já estão na conferência
          </label>
          <Button
            disabled={saving || !(chatGptCode[row.id] || "").trim()}
            onClick={() => importFromChatGpt(row, chatGptAppend[row.id] ?? appendDefault)}
            className="rounded-full bg-emerald-700 font-extrabold text-white hover:bg-emerald-800"
          >
            Importar código e conferir
          </Button>
        </div>
      </div>
    ) : null;

  const updateDraft = (fileId: string, draftId: string, patch: Partial<ExamDraftQuestion>) =>
    setAiDrafts((current) => ({
      ...current,
      [fileId]: (current[fileId] || []).map((d) => (d.id === draftId ? { ...d, ...patch } : d)),
    }));

  const pendingDrafts = (row: ExamQueueFile) =>
    (aiDrafts[row.id] || []).filter((d) => d.status === "aguardando_conferencia");

  const selectedPendingDrafts = (row: ExamQueueFile) =>
    pendingDrafts(row).filter((d) => selectedDrafts.has(d.id));

  const selectAllDrafts = (row: ExamQueueFile) =>
    setSelectedDrafts((current) => {
      const next = new Set(current);
      pendingDrafts(row).forEach((d) => next.add(d.id));
      return next;
    });

  const clearDraftSelection = (row: ExamQueueFile) =>
    setSelectedDrafts((current) => {
      const next = new Set(current);
      pendingDrafts(row).forEach((d) => next.delete(d.id));
      return next;
    });

  // Nome do quiz é escolha do Juliano na aprovação (ex.: "Prova de
  // Nutrição Humana"). Sugestão inicial: nome que já existe para a
  // matéria/faculdade; nome antigo automático vira "Prova de ...".
  const suggestedQuizTitle = (row: ExamQueueFile) => {
    const norm = (v: string) => v.trim().toLowerCase();
    const existing = bankQuizzes.find(
      (q) =>
        norm(q.course || "") === norm(row.subject) &&
        norm(q.faculty || "") === norm(row.institution)
    );
    if (existing && !/^banco enviado pelos alunos/i.test(existing.title)) {
      return existing.title;
    }
    return `Prova de ${row.subject}`;
  };

  const renameQuiz = async (quiz: StudentBankQuiz) => {
    const title = (renameDrafts[quiz.id] ?? quiz.title).trim();
    if (title.length < 3 || saving) return;
    setSaving(true);
    const result = await renameStudentBankQuiz(quiz.id, title);
    setSaving(false);
    if (!result.ok) {
      toast({ title: "Não deu para renomear", description: result.error || "Tenta de novo.", variant: "destructive" });
      return;
    }
    toast({ title: "Nome trocado", description: `Agora o quiz se chama "${title}".` });
    void load();
  };

  // Passo 2: OK final publica no quiz da comunidade e pontua.
  const finalApprove = async (row: ExamQueueFile) => {
    const drafts = (aiDrafts[row.id] || []).filter(
      (d) => d.status === "aguardando_conferencia" && selectedDrafts.has(d.id)
    );
    if (drafts.length === 0 || saving) return;
    const quizTitle = (quizTitleDrafts[row.id] ?? suggestedQuizTitle(row)).trim();
    if (quizTitle.length < 3) {
      toast({ title: "Escolhe o nome do quiz", description: "Escreve o nome que vai aparecer para o aluno, ex.: Prova de " + row.subject + ".", variant: "destructive" });
      return;
    }
    setSaving(true);
    for (const draft of drafts) {
      const saved = await saveExamDraft(draft, draft.options);
      if (!saved.ok) {
        setSaving(false);
        toast({ title: "Não salvou a conferência", description: saved.error || "Confere os campos.", variant: "destructive" });
        return;
      }
    }
    const result = await finalApproveExamDrafts(drafts.map((d) => d.id), quizTitle);
    setSaving(false);
    if (!result.ok) {
      toast({ title: "OK final não entrou", description: result.error || "Tenta de novo.", variant: "destructive" });
      return;
    }
    toast({
      title: `Publicado em "${quizTitle}"`,
      description: `${result.approved} questão(ões) aprovada(s)${result.replaced ? `, ${result.replaced} substituindo versão menos completa` : ""}, ${result.points} pts para quem mandou${result.duplicates ? `, ${result.duplicates} duplicada(s) sem ponto` : ""}${result.skipped ? `, ${result.skipped} pulada(s)` : ""}.`,
    });
    void load();
  };

  const rejectDrafts = async (row: ExamQueueFile) => {
    const ids = (aiDrafts[row.id] || [])
      .filter((d) => d.status === "aguardando_conferencia" && selectedDrafts.has(d.id))
      .map((d) => d.id);
    if (ids.length === 0 || saving) return;
    setSaving(true);
    const result = await rejectExamDrafts(ids);
    setSaving(false);
    toast({
      title: result.ok ? "Rascunhos não aproveitados" : "Não deu para rejeitar",
      description: result.error || `${ids.length} questão(ões) fora, sem ponto.`,
      variant: result.ok ? undefined : "destructive",
    });
    void load();
  };

  const runBulk = async (
    action: "aprovar" | "rejeitar" | "duplicada" | "reabrir"
  ) => {
    if (selectedIds.length === 0 || saving) return;
    setSaving(true);
    if (action === "aprovar") {
      for (const row of rows.filter((item) => selected.has(item.id))) {
        const ok = await saveDraft(row);
        if (!ok) {
          setSaving(false);
          return;
        }
      }
    }
    const result = await bulkReviewExamFiles(selectedIds, action);
    setSaving(false);
    if (!result.ok) {
      toast({
        title: "Não deu para revisar",
        description: result.error || "Tenta de novo em instantes.",
        variant: "destructive",
      });
      return;
    }
    toast({
      title: "Fila atualizada",
      description:
        action === "aprovar"
          ? `${result.approved} questão(ões) aprovada(s)${result.replaced ? `, ${result.replaced} substituindo versão menos completa` : ""}, ${result.points} pts para os alunos${result.duplicates ? `, ${result.duplicates} duplicada(s) igual ou menos completa` : ""}${result.skipped ? `, ${result.skipped} pulada(s) por transcrição incompleta` : ""}.`
          : `${result.processed} arquivo(s) processado(s)${result.skipped ? `, ${result.skipped} pulado(s)` : ""}.`,
    });
    void load();
  };

  if (loading) return null;
  if (!isAdmin) {
    return (
      <div className="container py-10">
        <p className="rounded-3xl bg-white p-6 font-bold text-[#0B1F3A] shadow-sm">
          Fila de provas enviadas é só para admin/editor.
        </p>
      </div>
    );
  }

  return (
    <div className="container space-y-5 py-8">
      <header>
        <span className="inline-flex items-center gap-2 rounded-full bg-green-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-green-700">
          <FileUp className="h-3.5 w-3.5" /> Admin
        </span>
        <h1 className="page-title mt-2">Questões enviadas pelos alunos</h1>
        <p className="page-subtitle mt-1 max-w-2xl">
          Passo 1: você aprova a foto/PDF e a mesma IA do Criar com IA
          transcreve e completa o que falta. Passo 2: você confere
          enunciado, alternativas e gabarito e dá o OK final. Só aí entra
          no quiz da comunidade e quem mandou ganha os pontos. Para economizar token, dá para abrir o arquivo no ChatGPT com o prompt pronto e colar o código de volta aqui.
        </p>
      </header>

      {bankQuizzes.length > 0 && (
        <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="font-extrabold text-[#0B1F3A]">Quizzes das questões aprovadas</h2>
          <p className="mt-1 text-sm text-slate-500">
            Nome que o aluno vê. Troca aqui quando quiser, ex.: Prova de Nutrição Humana.
          </p>
          <div className="mt-3 space-y-2">
            {bankQuizzes.map((quiz) => (
              <div key={quiz.id} className="flex flex-wrap items-center gap-2">
                <Input
                  value={renameDrafts[quiz.id] ?? quiz.title}
                  onChange={(e) => setRenameDrafts((current) => ({ ...current, [quiz.id]: e.target.value }))}
                  className="min-w-56 flex-1 bg-white font-bold"
                  aria-label={`Nome do quiz ${quiz.title}`}
                />
                <span className="text-sm text-slate-500">
                  {quiz.course || "matéria"}{quiz.faculty ? ` · ${quiz.faculty}` : ""} · {quiz.question_count} questão(ões)
                </span>
                <Button
                  variant="outline"
                  disabled={saving || (renameDrafts[quiz.id] ?? quiz.title).trim().length < 3 || (renameDrafts[quiz.id] ?? quiz.title).trim() === quiz.title}
                  onClick={() => renameQuiz(quiz)}
                  className="rounded-full font-bold"
                >
                  <Save className="mr-2 h-4 w-4" /> Salvar nome
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {STATUS_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => setStatus(option.id)}
            className={`rounded-full px-4 py-2 text-sm font-extrabold ${
              status === option.id
                ? "bg-[#0B1F3A] text-white"
                : "border border-slate-200 bg-white text-[#0B1F3A]"
            }`}
          >
            {option.label}
          </button>
        ))}
        <label className="relative ml-auto min-w-52 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Matéria, faculdade ou arquivo"
            className="bg-white pl-9"
          />
        </label>
        <Button variant="outline" onClick={load} className="rounded-full font-bold">
          <RefreshCw className="mr-2 h-4 w-4" /> Atualizar
        </Button>
      </div>

      <div className="sticky top-[84px] z-10 flex flex-wrap items-center gap-2 rounded-3xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur">
        <label className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
          <input
            type="checkbox"
            checked={rows.length > 0 && selected.size === rows.length}
            onChange={(e) =>
              setSelected(
                e.target.checked ? new Set(rows.map((row) => row.id)) : new Set()
              )
            }
            className="h-4 w-4 accent-green-600"
          />
          {selected.size} selecionada(s)
        </label>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={saving || selected.size === 0}
            onClick={() => runBulk("duplicada")}
            className="rounded-full font-bold"
          >
            <CopyCheck className="mr-2 h-4 w-4" /> Duplicada
          </Button>
          <Button
            variant="outline"
            disabled={saving || selected.size === 0}
            onClick={() => runBulk("rejeitar")}
            className="rounded-full font-bold text-red-700"
          >
            <XCircle className="mr-2 h-4 w-4" /> Não aproveitar
          </Button>
          <Button
            variant="outline"
            disabled={saving || selected.size === 0}
            onClick={() => runBulk("reabrir")}
            className="rounded-full font-bold"
          >
            <RotateCcw className="mr-2 h-4 w-4" /> Reabrir
          </Button>
        </div>
      </div>

      {error && (
        <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Fila ainda não liberada nesta versão: {error}
        </p>
      )}
      {loadingRows && <p className="text-sm text-slate-500">Carregando fila...</p>}
      {!loadingRows && !error && rows.length === 0 && (
        <p className="rounded-3xl bg-white p-6 text-sm text-slate-500 shadow-sm">
          Nada nesta fila. Quando aluno mandar prova nova, aparece aqui.
        </p>
      )}

      <div className="space-y-4">
        {rows.map((row) => {
          const draft = drafts[row.id] || draftOf(row);
          const options = draft.optionsText
            .split("\n")
            .map((item) => item.trim())
            .filter(Boolean);
          return (
            <article
              key={row.id}
              className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
            >
              <div className="flex flex-wrap items-start gap-3">
                <input
                  type="checkbox"
                  checked={selected.has(row.id)}
                  onChange={() => toggle(row.id)}
                  className="mt-1 h-5 w-5 accent-green-600"
                  aria-label={`Selecionar ${row.file_name}`}
                />
                <div className="min-w-0 flex-1">
                  <strong className="text-[#0B1F3A]">
                    {row.subject} · {row.institution}
                  </strong>
                  <p className="text-sm text-slate-500">
                    {row.student_name}
                    {row.course ? ` · ${row.course}` : ""}
                    {row.exam_year ? ` · ${row.exam_year}` : ""} ·{" "}
                    {new Date(row.created_at).toLocaleString("pt-BR")}
                  </p>
                  <p className="mt-1 break-all text-xs text-slate-400">
                    {row.file_name} · {(row.file_size / 1024 / 1024).toFixed(1)} MB
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                  {examStatusLabel(row.status)}
                  {row.points_awarded > 0 ? ` · +${row.points_awarded} pts` : ""}
                </span>
                <Button
                  variant="outline"
                  onClick={() => openFile(row)}
                  className="rounded-full font-bold"
                >
                  <ExternalLink className="mr-2 h-4 w-4" /> Ver arquivo
                </Button>
              </div>

              {(() => {
                const liveScore = completenessScore({
                  statement: draft.statement,
                  options: draft.optionsText.split("\n").map((i) => i.trim()).filter(Boolean),
                  correctIndex: draft.correctIndex,
                  explanation: draft.explanation,
                });
                const shownScore = row.status === "pendente" ? liveScore : row.completeness_score || liveScore;
                return (
                  <div className="mt-3 rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-700">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-[#0B1F3A]">
                        Completude {shownScore}/100 · {completenessLabel(shownScore)}
                      </strong>
                      {row.original_completeness_score != null && (
                        <span>original da imagem: {row.original_completeness_score}/100</span>
                      )}
                      {(draft.aiCompletedFields.length > 0 || row.ai_completed) && (
                        <span className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-bold text-violet-800">
                          Completada pela IA: {(draft.aiCompletedFields.length ? draft.aiCompletedFields : row.ai_completed_fields || []).join(", ")}
                        </span>
                      )}
                      {row.possible_upgrade && (
                        <span className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-bold text-sky-800">
                          Possível versão mais completa
                        </span>
                      )}
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                      <div className="h-full rounded-full bg-green-600" style={{ width: `${shownScore}%` }} />
                    </div>
                    {row.upgrade_candidate_reason && (
                      <p className="mt-2">{row.upgrade_candidate_reason}</p>
                    )}
                    {row.matched_question_id && (
                      <div className="mt-2 rounded-xl bg-white px-3 py-2">
                        <p className="font-bold text-[#0B1F3A]">
                          Mesma questão já no banco: {row.matched_completeness_score ?? "?"}/100
                          {row.matched_ai_completed ? " · completada pela IA" : ""}
                          {row.match_similarity != null ? ` · semelhança ${Math.round(Number(row.match_similarity) * 100)}%` : ""}
                          {" "}x nova {shownScore}/100
                        </p>
                        {row.matched_statement && (
                          <p className="mt-1 line-clamp-2 text-slate-500">{row.matched_statement}</p>
                        )}
                        <p className="mt-1 font-bold">
                          {shownScore > (row.matched_completeness_score || 0)
                            ? "Mais completa: aprovar substitui na mesma questão, histórico e respostas preservados."
                            : "Igual ou menos completa: aprovar marca duplicada, sem ponto."}
                        </p>
                      </div>
                    )}
                    {!row.matched_question_id && row.upgrade_verdict && (
                      <p className="mt-2 font-bold">{row.upgrade_verdict}</p>
                    )}
                  </div>
                );
              })()}

              {row.subject_suspect && row.status === "pendente" && (
                <div className="mt-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <p className="flex items-start gap-2 font-bold">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    Matéria suspeita: {row.suspect_reason || "confere a matéria antes de aprovar"}
                    {row.suggested_subject ? ` · parece ${row.suggested_subject}` : ""}
                  </p>
                  <p className="mt-1 text-amber-800">
                    Nada entra no banco nem no treino sem aprovação. Corrige a
                    matéria aqui se o aluno mandou na matéria errada; matéria
                    nova só aparece para o aluno depois da primeira aprovação.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Input
                      value={subjectDrafts[row.id] ?? row.suggested_subject ?? row.subject}
                      onChange={(e) =>
                        setSubjectDrafts((current) => ({ ...current, [row.id]: e.target.value }))
                      }
                      placeholder="Matéria correta"
                      className="min-w-52 flex-1 bg-white sm:max-w-xs"
                    />
                    <Button
                      variant="outline"
                      disabled={saving}
                      onClick={() =>
                        correctSubject(row, subjectDrafts[row.id] ?? row.suggested_subject ?? row.subject)
                      }
                      className="rounded-full bg-white font-bold"
                    >
                      Corrigir matéria
                    </Button>
                    {row.suggested_subject && (
                      <Button
                        variant="outline"
                        disabled={saving}
                        onClick={() => correctSubject(row, row.suggested_subject || "")}
                        className="rounded-full bg-white font-bold"
                      >
                        Usar {row.suggested_subject}
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {row.duplicate_reason && (
                <p className="mt-3 rounded-2xl bg-slate-50 px-3 py-2 text-sm text-slate-600">
                  Dedupe: {row.duplicate_reason}
                </p>
              )}

              {(row.status === "pendente" || row.workflow_stage === "aguardando_conferencia") && (
                <div className="mt-4 rounded-3xl border border-violet-200 bg-violet-50 p-4">
                  {(!row.workflow_stage || row.workflow_stage === "aguardando_foto") && (
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="min-w-56 flex-1 text-sm font-bold text-violet-950">
                        Passo 1: aprovar esta foto/PDF para a IA do Criar com IA
                        transcrever e completar o que falta. Nada entra no quiz ainda.
                      </p>
                      <Button
                        disabled={aiBusy === row.id}
                        onClick={() => approveAndTranscribe(row)}
                        className="rounded-full bg-violet-700 font-extrabold text-white hover:bg-violet-800"
                      >
                        <Sparkles className="mr-2 h-4 w-4" />
                        {aiBusy === row.id ? "IA transcrevendo..." : "1. Aprovar foto e transcrever com IA"}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => openInChatGpt(row)}
                        className="rounded-full bg-white font-extrabold text-emerald-800"
                      >
                        <ExternalLink className="mr-2 h-4 w-4" /> Abrir no ChatGPT (economizar)
                      </Button>
                      {chatGptBox(row, false)}
                    </div>
                  )}
                  {row.workflow_stage === "erro_ia" && (
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="min-w-56 flex-1 text-sm font-bold text-red-800">
                        A IA não conseguiu: {row.ai_error || "tenta de novo."}
                      </p>
                      <Button
                        disabled={aiBusy === row.id}
                        onClick={() => approveAndTranscribe(row)}
                        className="rounded-full bg-violet-700 font-extrabold text-white hover:bg-violet-800"
                      >
                        <Sparkles className="mr-2 h-4 w-4" />
                        {aiBusy === row.id ? "IA transcrevendo..." : "Tentar transcrever de novo"}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => openInChatGpt(row)}
                        className="rounded-full bg-white font-extrabold text-emerald-800"
                      >
                        <ExternalLink className="mr-2 h-4 w-4" /> Abrir no ChatGPT (economizar)
                      </Button>
                      {chatGptBox(row, false)}
                    </div>
                  )}
                  {row.workflow_stage === "aguardando_conferencia" && (
                    <div>
                      <p className="text-sm font-extrabold text-violet-950">
                        Passo 2: confira enunciado, alternativas e gabarito.
                        Só o OK final publica no quiz da comunidade e pontua.
                      </p>
                      <label className="mt-3 block rounded-2xl bg-white p-3 shadow-sm">
                        <span className="text-sm font-extrabold text-[#0B1F3A]">
                          Nome do quiz onde vai entrar *
                        </span>
                        <Input
                          value={quizTitleDrafts[row.id] ?? suggestedQuizTitle(row)}
                          onChange={(e) => setQuizTitleDrafts((current) => ({ ...current, [row.id]: e.target.value }))}
                          placeholder={`Ex.: Prova de ${row.subject}`}
                          className="mt-1 bg-white font-bold"
                        />
                        <span className="mt-1 block text-xs text-slate-500">
                          Você escolhe: prova, simulado, revisão... Nome que já existe junta as questões nele. Nome novo cria outro quiz.
                        </span>
                      </label>
                      {row.ai_summary && (
                        <p className="mt-1 text-sm text-violet-900">
                          {row.ai_summary}
                          {row.ai_model ? ` · ${row.ai_model}` : ""}
                          {row.ai_questions_found ? ` · ${row.ai_questions_found} questão(ões) no arquivo` : ""}
                        </p>
                      )}
                      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm">
                        <Button
                          variant="outline"
                          disabled={saving || pendingDrafts(row).length === 0 || selectedPendingDrafts(row).length === pendingDrafts(row).length}
                          onClick={() => selectAllDrafts(row)}
                          className="rounded-full bg-white font-extrabold text-green-800"
                        >
                          Selecionar tudo
                        </Button>
                        <Button
                          variant="outline"
                          disabled={saving || selectedPendingDrafts(row).length === 0}
                          onClick={() => clearDraftSelection(row)}
                          className="rounded-full bg-white font-bold text-slate-700"
                        >
                          Desmarcar tudo
                        </Button>
                        <span className="text-sm font-extrabold text-violet-950">
                          {selectedPendingDrafts(row).length} de {pendingDrafts(row).length} selecionada(s)
                        </span>
                        <Button
                          disabled={saving || selectedPendingDrafts(row).length === 0}
                          onClick={() => finalApprove(row)}
                          className="rounded-full bg-green-600 font-extrabold text-white hover:bg-green-700"
                        >
                          <BadgeCheck className="mr-2 h-4 w-4" />
                          2. OK final em lote ({selectedPendingDrafts(row).length})
                        </Button>
                      </div>
                      <div className="mt-3 space-y-3">
                        {(aiDrafts[row.id] || []).map((draft) => (
                          <div key={draft.id} className="rounded-2xl bg-white p-3 shadow-sm">
                            <label className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-[#0B1F3A]">
                              <input
                                type="checkbox"
                                disabled={draft.status !== "aguardando_conferencia"}
                                checked={selectedDrafts.has(draft.id)}
                                onChange={(e) =>
                                  setSelectedDrafts((current) => {
                                    const next = new Set(current);
                                    if (e.target.checked) next.add(draft.id);
                                    else next.delete(draft.id);
                                    return next;
                                  })
                                }
                                className="h-5 w-5 accent-green-600"
                              />
                              Questão {draft.position} · completude {draft.completeness_score}/100
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">
                                {draft.status === "aguardando_conferencia" ? "aguardando seu OK" : draft.status}
                                {draft.points_awarded > 0 ? ` · +${draft.points_awarded} pts` : ""}
                              </span>
                              {draft.ai_completed_fields?.length > 0 && (
                                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-800">
                                  IA completou: {draft.ai_completed_fields.join(", ")}
                                </span>
                              )}
                            </label>
                            {draft.status === "aguardando_conferencia" ? (
                              <div className="mt-3 grid gap-3 lg:grid-cols-2">
                                <textarea
                                  value={draft.statement}
                                  onChange={(e) => updateDraft(row.id, draft.id, { statement: e.target.value })}
                                  rows={5}
                                  className="w-full rounded-2xl border border-slate-200 p-3 text-sm"
                                  aria-label={`Enunciado da questão ${draft.position}`}
                                />
                                <textarea
                                  value={draft.options.join("\n")}
                                  onChange={(e) =>
                                    updateDraft(row.id, draft.id, {
                                      options: e.target.value.split("\n"),
                                    })
                                  }
                                  rows={5}
                                  className="w-full rounded-2xl border border-slate-200 p-3 text-sm"
                                  aria-label={`Alternativas da questão ${draft.position}, uma por linha`}
                                />
                                <label className="text-sm font-bold text-[#0B1F3A]">
                                  Gabarito conferido *
                                  <select
                                    value={draft.correct_index}
                                    onChange={(e) => updateDraft(row.id, draft.id, { correct_index: Number(e.target.value) })}
                                    className="mt-1 h-11 w-full rounded-2xl border border-slate-200 bg-white px-3 font-normal"
                                  >
                                    {draft.options.filter((o) => o.trim()).map((option, index) => (
                                      <option key={index} value={index}>
                                        {String.fromCharCode(65 + index)}) {option.slice(0, 80)}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className="text-sm font-bold text-[#0B1F3A]">
                                  Explicação
                                  <Input
                                    value={draft.explanation}
                                    onChange={(e) => updateDraft(row.id, draft.id, { explanation: e.target.value })}
                                    className="mt-1"
                                  />
                                </label>
                              </div>
                            ) : (
                              <p className="mt-2 line-clamp-2 text-sm text-slate-600">{draft.statement}</p>
                            )}
                            {draft.completeness_notes && (
                              <p className="mt-2 text-xs text-slate-500">{draft.completeness_notes}</p>
                            )}
                          </div>
                        ))}
                        {(aiDrafts[row.id] || []).length === 0 && (
                          <p className="text-sm text-violet-900">Carregando rascunhos da IA...</p>
                        )}
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <Button
                          disabled={saving || !(aiDrafts[row.id] || []).some((d) => d.status === "aguardando_conferencia" && selectedDrafts.has(d.id))}
                          onClick={() => finalApprove(row)}
                          className="rounded-full bg-green-600 font-extrabold text-white hover:bg-green-700"
                        >
                          <BadgeCheck className="mr-2 h-4 w-4" /> 2. OK final em lote: publicar e pontuar ({selectedPendingDrafts(row).length})
                        </Button>
                        <Button
                          variant="outline"
                          disabled={saving || !(aiDrafts[row.id] || []).some((d) => d.status === "aguardando_conferencia" && selectedDrafts.has(d.id))}
                          onClick={() => rejectDrafts(row)}
                          className="rounded-full bg-white font-bold text-red-700"
                        >
                          Não aproveitar selecionadas ({selectedPendingDrafts(row).length})
                        </Button>
                        {row.ai_questions_found && row.ai_next_question_start && row.ai_next_question_start <= row.ai_questions_found ? (
                          <Button
                            variant="outline"
                            disabled={aiBusy === row.id}
                            onClick={() => approveAndTranscribe(row, row.ai_next_question_start)}
                            className="rounded-full bg-white font-bold"
                          >
                            <Sparkles className="mr-2 h-4 w-4" />
                            {aiBusy === row.id ? "IA transcrevendo..." : `Transcrever próximas a partir da ${row.ai_next_question_start}`}
                          </Button>
                        ) : null}
                        <Button
                          variant="outline"
                          onClick={() => openInChatGpt(row, row.ai_next_question_start || 1)}
                          className="rounded-full bg-white font-bold text-emerald-800"
                        >
                          <ExternalLink className="mr-2 h-4 w-4" /> Abrir no ChatGPT (economizar)
                        </Button>
                      </div>
                      {chatGptBox(row, true)}
                    </div>
                  )}
                </div>
              )}

              {row.status === "pendente" && row.workflow_stage === "erro_ia" && (
                <div className="mt-4 grid gap-3 lg:grid-cols-2">
                  <label className="text-sm font-bold text-[#0B1F3A]">
                    Enunciado conferido *
                    <textarea
                      value={draft.statement}
                      onChange={(e) =>
                        setDrafts((current) => ({
                          ...current,
                          [row.id]: { ...draft, statement: e.target.value },
                        }))
                      }
                      rows={5}
                      className="mt-1 w-full rounded-2xl border border-slate-200 p-3 font-normal"
                      placeholder="Transcreve a questão da foto/PDF"
                    />
                  </label>
                  <label className="text-sm font-bold text-[#0B1F3A]">
                    Alternativas, uma por linha *
                    <textarea
                      value={draft.optionsText}
                      onChange={(e) =>
                        setDrafts((current) => ({
                          ...current,
                          [row.id]: { ...draft, optionsText: e.target.value },
                        }))
                      }
                      rows={5}
                      className="mt-1 w-full rounded-2xl border border-slate-200 p-3 font-normal"
                      placeholder={"Alternativa A\nAlternativa B\nAlternativa C\nAlternativa D"}
                    />
                  </label>
                  <label className="text-sm font-bold text-[#0B1F3A]">
                    Gabarito *
                    <select
                      value={draft.correctIndex}
                      onChange={(e) =>
                        setDrafts((current) => ({
                          ...current,
                          [row.id]: {
                            ...draft,
                            correctIndex: Number(e.target.value),
                          },
                        }))
                      }
                      className="mt-1 h-11 w-full rounded-2xl border border-slate-200 bg-white px-3 font-normal"
                    >
                      {(options.length ? options : ["Preenche as alternativas"]).map(
                        (option, index) => (
                          <option key={index} value={index}>
                            {String.fromCharCode(65 + index)}) {option.slice(0, 80)}
                          </option>
                        )
                      )}
                    </select>
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-sm font-bold text-[#0B1F3A]">
                      Assunto
                      <Input
                        value={draft.topic}
                        onChange={(e) =>
                          setDrafts((current) => ({
                            ...current,
                            [row.id]: { ...draft, topic: e.target.value },
                          }))
                        }
                        className="mt-1"
                      />
                    </label>
                    <label className="text-sm font-bold text-[#0B1F3A]">
                      Dificuldade
                      <select
                        value={draft.difficulty}
                        onChange={(e) =>
                          setDrafts((current) => ({
                            ...current,
                            [row.id]: { ...draft, difficulty: e.target.value },
                          }))
                        }
                        className="mt-1 h-11 w-full rounded-2xl border border-slate-200 bg-white px-3 font-normal"
                      >
                        <option value="facil">Fácil</option>
                        <option value="media">Média</option>
                        <option value="dificil">Difícil</option>
                      </select>
                    </label>
                  </div>
                  <fieldset className="rounded-2xl border border-violet-200 bg-violet-50 p-3">
                    <legend className="px-1 text-sm font-bold text-violet-900">
                      O que a IA completou
                    </legend>
                    <div className="flex flex-wrap gap-3">
                      {COMPLETENESS_FIELDS.map((field) => (
                        <label key={field.id} className="flex items-center gap-1.5 text-sm font-normal">
                          <input
                            type="checkbox"
                            checked={draft.aiCompletedFields.includes(field.id)}
                            onChange={(e) =>
                              setDrafts((current) => ({
                                ...current,
                                [row.id]: {
                                  ...draft,
                                  aiCompletedFields: e.target.checked
                                    ? [...draft.aiCompletedFields, field.id]
                                    : draft.aiCompletedFields.filter((x) => x !== field.id),
                                },
                              }))
                            }
                            className="h-4 w-4 accent-violet-700"
                          />
                          {field.label}
                        </label>
                      ))}
                    </div>
                    <p className="mt-1 text-xs text-violet-800">
                      Marcado fica visível como completada pela IA até chegar imagem completa.
                    </p>
                  </fieldset>
                  <fieldset className="rounded-2xl border border-slate-200 p-3">
                    <legend className="px-1 text-sm font-bold text-[#0B1F3A]">
                      O que faltava na imagem
                    </legend>
                    <div className="flex flex-wrap gap-3">
                      {MISSING_FIELDS.map((field) => (
                        <label key={field.id} className="flex items-center gap-1.5 text-sm font-normal">
                          <input
                            type="checkbox"
                            checked={draft.missingFields.includes(field.id)}
                            onChange={(e) =>
                              setDrafts((current) => ({
                                ...current,
                                [row.id]: {
                                  ...draft,
                                  missingFields: e.target.checked
                                    ? [...draft.missingFields, field.id]
                                    : draft.missingFields.filter((x) => x !== field.id),
                                },
                              }))
                            }
                            className="h-4 w-4 accent-green-600"
                          />
                          {field.label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  {row.matched_question_id && (
                    <label className="flex items-start gap-2 rounded-2xl border border-sky-200 bg-sky-50 p-3 text-sm font-bold text-sky-900 lg:col-span-2">
                      <input
                        type="checkbox"
                        checked={draft.replaceMatched}
                        onChange={(e) =>
                          setDrafts((current) => ({
                            ...current,
                            [row.id]: { ...draft, replaceMatched: e.target.checked },
                          }))
                        }
                        className="mt-0.5 h-4 w-4 accent-sky-700"
                      />
                      Se for mais completa, substituir a questão que já está no banco
                      mantendo histórico, respostas e duelos. Desmarca só se for
                      questão diferente de verdade.
                    </label>
                  )}
                  <label className="text-sm font-bold text-[#0B1F3A] lg:col-span-2">
                    Nota de completude
                    <Input
                      value={draft.completenessNotes}
                      onChange={(e) =>
                        setDrafts((current) => ({
                          ...current,
                          [row.id]: { ...draft, completenessNotes: e.target.value },
                        }))
                      }
                      placeholder="Ex.: foto cortou alternativa D e gabarito, completado pelo contexto"
                      className="mt-1"
                    />
                  </label>
                  <label className="text-sm font-bold text-[#0B1F3A] lg:col-span-2">
                    Explicação
                    <Input
                      value={draft.explanation}
                      onChange={(e) =>
                        setDrafts((current) => ({
                          ...current,
                          [row.id]: { ...draft, explanation: e.target.value },
                        }))
                      }
                      className="mt-1"
                    />
                  </label>
                  <div>
                    <Button
                      variant="outline"
                      disabled={saving}
                      onClick={async () => {
                        if (await saveDraft(row))
                          toast({ title: "Transcrição salva" });
                      }}
                      className="rounded-full font-bold"
                    >
                      <Save className="mr-2 h-4 w-4" /> Salvar transcrição
                    </Button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
