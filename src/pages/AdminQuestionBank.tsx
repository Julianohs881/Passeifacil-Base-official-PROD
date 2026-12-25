import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  CopyCheck,
  Database,
  Flag,
  Layers3,
  RefreshCw,
  Search,
  ShieldCheck,
  Tags,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import {
  BankStats,
  DuplicateCandidate,
  QUESTION_PRODUCTS,
  QuestionProduct,
  ReviewQuestion,
  answerStatusLabel,
  bulkReviewQuestions,
  difficultyLabel,
  fetchDuplicateCandidates,
  fetchQuestionBankStats,
  fetchReviewQueue,
  markQuestionDuplicates,
  productLabel,
} from "@/lib/questionBank";

const STATUS_OPTIONS = [
  { id: "pendente", label: "Pendentes" },
  { id: "duvidosa", label: "Gabarito duvidoso" },
  { id: "reclamadas", label: "Reclamadas" },
  { id: "duplicada", label: "Duplicadas" },
  { id: "aprovada", label: "Aprovadas" },
  { id: "todas", label: "Todas" },
];

export default function AdminQuestionBank() {
  const { isAdmin, loading } = useAuth();
  const { toast } = useToast();
  const [rows, setRows] = useState<ReviewQuestion[]>([]);
  const [stats, setStats] = useState<BankStats[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [product, setProduct] = useState("");
  const [subject, setSubject] = useState("");
  const [status, setStatus] = useState("pendente");
  const [search, setSearch] = useState("");
  const [loadingRows, setLoadingRows] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [duplicates, setDuplicates] = useState<Record<string, DuplicateCandidate[]>>({});
  const [form, setForm] = useState({
    subject: "",
    topic: "",
    institution: "",
    examBoard: "",
    examYear: "",
    difficulty: "",
    sourceType: "",
    sourceDetail: "",
    notes: "",
  });
  const [productLines, setProductLines] = useState<QuestionProduct[]>([]);

  const load = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingRows(true);
    const [queue, nextStats] = await Promise.all([
      fetchReviewQueue({ product, subject, status, search, limit: 50 }),
      fetchQuestionBankStats(),
    ]);
    setRows(queue.rows);
    setError(queue.error);
    setStats(nextStats);
    setSelected(new Set());
    setLoadingRows(false);
  }, [isAdmin, product, subject, status, search]);

  useEffect(() => {
    const timer = window.setTimeout(load, 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  const selectedIds = useMemo(() => Array.from(selected), [selected]);
  const allSelected = rows.length > 0 && selected.size === rows.length;

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runBulk = async (
    action: "aprovar" | "rejeitar" | "duvidosa" | "errada" | "etiquetar" | "reabrir"
  ) => {
    if (!selectedIds.length) return;
    setSaving(true);
    const result = await bulkReviewQuestions({
      ids: selectedIds,
      action,
      subject: form.subject,
      topic: form.topic,
      productLines,
      educationLevel: productLines[0] || "",
      institution: form.institution,
      examBoard: form.examBoard,
      examYear: form.examYear,
      difficulty: form.difficulty,
      sourceType: form.sourceType,
      sourceDetail: form.sourceDetail,
      notes: form.notes,
    });
    setSaving(false);
    toast({
      title: result.ok ? `${result.total} questão(ões) atualizada(s)` : "Não deu para revisar",
      description: result.ok
        ? "Etiqueta, gabarito e qualidade já foram recalculados."
        : result.error || "Tenta de novo em alguns segundos.",
      variant: result.ok ? "default" : "destructive",
    });
    if (result.ok) load();
  };

  const showDuplicates = async (questionId: string) => {
    if (duplicates[questionId]) {
      setDuplicates((current) => {
        const next = { ...current };
        delete next[questionId];
        return next;
      });
      return;
    }
    const candidates = await fetchDuplicateCandidates(questionId);
    setDuplicates((current) => ({ ...current, [questionId]: candidates }));
  };

  const markDuplicate = async (canonicalId: string, duplicateId: string) => {
    const result = await markQuestionDuplicates(canonicalId, [duplicateId]);
    toast({
      title: result.ok ? "Duplicada marcada" : "Não deu para marcar",
      description: result.ok
        ? "Ela sai do banco, da busca e do duelo, sem apagar histórico."
        : result.error || "Tenta de novo.",
      variant: result.ok ? "default" : "destructive",
    });
    if (result.ok) load();
  };

  if (!loading && !isAdmin) {
    return (
      <div className="container py-12">
        <div className="mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <ShieldCheck className="mx-auto h-10 w-10 text-green-600" />
          <h1 className="mt-3 font-display text-2xl font-extrabold text-[#0B1F3A]">
            Banco de questões
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            A fila de revisão é só para admin/editor do Passei Fácil.
          </p>
        </div>
      </div>
    );
  }

  const inputClass = "h-11 rounded-full";
  const selectClass =
    "h-11 rounded-full border border-slate-200 bg-white px-4 text-sm font-semibold text-[#0B1F3A] outline-none focus:border-green-500";

  return (
    <div className="container py-8 sm:py-12">
      <header className="mb-6">
        <span className="inline-flex items-center gap-2 rounded-full bg-green-100 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-green-700">
          <Database className="h-3.5 w-3.5" /> Admin · Banco forte
        </span>
        <h1 className="page-title mt-3">Banco de questões</h1>
        <p className="page-subtitle mt-2 max-w-3xl">
          Um banco só para Faculdade, ENEM, Concursos e Escola. Revise em lote,
          etiquete, confira gabarito, junte duplicada e veja a qualidade pelo uso.
        </p>
      </header>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {QUESTION_PRODUCTS.map((item) => {
          const stat = stats.find((row) => row.product === item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setProduct(product === item.id ? "" : item.id)}
              className={`rounded-3xl border bg-white p-5 text-left shadow-sm transition hover:border-green-300 ${
                product === item.id ? "border-green-500 ring-2 ring-green-100" : "border-slate-200"
              }`}
            >
              <span className="inline-flex items-center gap-2 text-sm font-extrabold text-[#0B1F3A]">
                <Layers3 className="h-4 w-4 text-green-600" /> {item.label}
              </span>
              <span className="mt-2 block font-display text-3xl font-extrabold text-[#0B1F3A]">
                {stat?.total ?? 0}
              </span>
              <span className="mt-1 block text-xs font-semibold text-slate-500">
                {stat?.approved ?? 0} aprovadas · {stat?.pending ?? 0} pendentes ·{" "}
                {stat?.doubtful ?? 0} duvidosas · {stat?.duplicates ?? 0} duplicadas ·{" "}
                {stat?.subjects ?? 0} matérias
              </span>
            </button>
          );
        })}
      </div>

      <div className="mb-5 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <label className="relative xl:col-span-2">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar enunciado ou matéria"
              className="h-11 rounded-full pl-11"
            />
          </label>
          <Input
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Filtrar matéria"
            className={inputClass}
          />
          <select value={status} onChange={(event) => setStatus(event.target.value)} className={selectClass}>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          <Button type="button" variant="outline" onClick={load} className="h-11 rounded-full font-bold">
            <RefreshCw className="mr-2 h-4 w-4" /> Atualizar
          </Button>
        </div>
      </div>

      <div className="mb-5 rounded-3xl border border-green-200 bg-green-50/70 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 font-extrabold text-[#0B1F3A]">
            <Tags className="h-5 w-5 text-green-700" /> Revisão em lote
          </span>
          <span className="rounded-full bg-white px-3 py-1 text-xs font-extrabold text-green-700">
            {selected.size} selecionada(s)
          </span>
          <button
            type="button"
            onClick={() => setSelected(allSelected ? new Set() : new Set(rows.map((row) => row.id)))}
            className="text-sm font-bold text-green-700 underline-offset-4 hover:underline"
          >
            {allSelected ? "Limpar seleção" : "Selecionar página"}
          </button>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Matéria" className={inputClass} />
          <Input value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} placeholder="Assunto" className={inputClass} />
          <Input value={form.institution} onChange={(e) => setForm({ ...form, institution: e.target.value })} placeholder="Faculdade / instituição" className={inputClass} />
          <Input value={form.examBoard} onChange={(e) => setForm({ ...form, examBoard: e.target.value })} placeholder="Banca" className={inputClass} />
          <Input value={form.examYear} onChange={(e) => setForm({ ...form, examYear: e.target.value })} placeholder="Ano" inputMode="numeric" className={inputClass} />
          <select value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })} className={selectClass}>
            <option value="">Dificuldade</option>
            <option value="facil">Fácil</option>
            <option value="media">Média</option>
            <option value="dificil">Difícil</option>
          </select>
          <select value={form.sourceType} onChange={(e) => setForm({ ...form, sourceType: e.target.value })} className={selectClass}>
            <option value="">Fonte</option>
            <option value="comunidade">Comunidade</option>
            <option value="aluno">Aluno</option>
            <option value="grupo">Grupo</option>
            <option value="prova_oficial">Prova oficial</option>
            <option value="importacao">Importação</option>
            <option value="manual">Manual</option>
            <option value="outro">Outro</option>
          </select>
          <Input value={form.sourceDetail} onChange={(e) => setForm({ ...form, sourceDetail: e.target.value })} placeholder="Detalhe da fonte" className={inputClass} />
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {QUESTION_PRODUCTS.map((item) => {
            const active = productLines.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  setProductLines((current) =>
                    active ? current.filter((value) => value !== item.id) : [...current, item.id]
                  )
                }
                className={`rounded-full px-3 py-1.5 text-xs font-extrabold ${
                  active ? "bg-[#0B1F3A] text-white" : "border border-slate-200 bg-white text-slate-600"
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <Input
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Nota da revisão"
            className="h-9 min-w-52 flex-1 rounded-full bg-white"
          />
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={!selected.size || saving} onClick={() => runBulk("aprovar")} className="rounded-full bg-green-600 font-bold text-white hover:bg-green-700">
            <CheckCircle2 className="mr-2 h-4 w-4" /> Aprovar gabarito
          </Button>
          <Button disabled={!selected.size || saving} variant="outline" onClick={() => runBulk("etiquetar")} className="rounded-full font-bold">
            <Tags className="mr-2 h-4 w-4" /> Só etiquetar
          </Button>
          <Button disabled={!selected.size || saving} variant="outline" onClick={() => runBulk("duvidosa")} className="rounded-full font-bold text-amber-700">
            <AlertTriangle className="mr-2 h-4 w-4" /> Duvidosa
          </Button>
          <Button disabled={!selected.size || saving} variant="outline" onClick={() => runBulk("errada")} className="rounded-full font-bold text-red-700">
            <XCircle className="mr-2 h-4 w-4" /> Gabarito errado
          </Button>
          <Button disabled={!selected.size || saving} variant="outline" onClick={() => runBulk("rejeitar")} className="rounded-full font-bold text-red-700">
            Rejeitar
          </Button>
          <Button disabled={!selected.size || saving} variant="ghost" onClick={() => runBulk("reabrir")} className="rounded-full font-bold">
            Reabrir
          </Button>
        </div>
      </div>

      {loadingRows ? (
        <div className="space-y-3">
          {[0, 1, 2].map((item) => (
            <div key={item} className="h-40 animate-pulse rounded-3xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-center">
          <AlertTriangle className="mx-auto h-8 w-8 text-amber-600" />
          <p className="mt-2 font-bold text-[#0B1F3A]">Fila ainda não liberada neste ambiente</p>
          <p className="text-sm text-slate-600">{error}</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <BadgeCheck className="mx-auto h-9 w-9 text-green-600" />
          <p className="mt-2 font-bold text-[#0B1F3A]">Nada nessa fila</p>
          <p className="text-sm text-slate-500">Troca o filtro ou volta quando entrar questão nova.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {rows.map((question) => {
            const correctRate =
              question.usage_attempts > 0
                ? Math.round((question.usage_correct / question.usage_attempts) * 100)
                : null;
            const candidates = duplicates[question.id];
            return (
              <article key={question.id} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={selected.has(question.id)}
                    onChange={() => toggle(question.id)}
                    className="mt-1 h-5 w-5 accent-green-600"
                    aria-label="Selecionar questão"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap gap-2 text-xs font-bold">
                      <span className="rounded-full bg-green-100 px-2.5 py-1 text-green-700">
                        {question.subject || "Sem matéria"}
                      </span>
                      {question.topic && <span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-700">{question.topic}</span>}
                      {question.product_lines.map((item) => (
                        <span key={item} className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                          {productLabel(item)}
                        </span>
                      ))}
                      <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-700">
                        {answerStatusLabel(question.answer_status)}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                        {question.review_status}
                      </span>
                      {question.report_count > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-1 text-red-700">
                          <Flag className="h-3.5 w-3.5" /> {question.report_count} reclamação(ões)
                        </span>
                      )}
                    </div>
                    <p className="mt-3 whitespace-pre-wrap font-semibold leading-relaxed text-[#0B1F3A]">
                      {question.statement}
                    </p>
                    <ol className="mt-3 grid gap-2 text-sm">
                      {question.options.map((option, index) => (
                        <li
                          key={`${question.id}-${index}`}
                          className={`rounded-2xl border px-3 py-2 ${
                            index === question.correct_index
                              ? "border-green-500 bg-green-50 font-bold text-green-800"
                              : "border-slate-200 text-slate-600"
                          }`}
                        >
                          {String.fromCharCode(65 + index)}) {option}
                          {index === question.correct_index ? " · gabarito" : ""}
                        </li>
                      ))}
                    </ol>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-slate-500">
                      <span>Prova: {question.quiz_title}</span>
                      <span>{difficultyLabel(question.difficulty)}</span>
                      <span>Qualidade {Math.round(question.quality_score)}</span>
                      <span>
                        Uso: {question.usage_attempts} respostas
                        {correctRate !== null ? ` · ${correctRate}% acerto` : ""}
                      </span>
                      {(question.institution || question.exam_board || question.exam_year) && (
                        <span>
                          {[question.institution, question.exam_board, question.exam_year]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                      <span>Fonte: {question.source_detail || question.source_type}</span>
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => showDuplicates(question.id)}
                        className="rounded-full font-bold"
                      >
                        <CopyCheck className="mr-2 h-4 w-4" />
                        Duplicadas parecidas ({question.duplicate_candidates})
                      </Button>
                    </div>
                    {candidates && (
                      <div className="mt-3 space-y-2 rounded-2xl bg-slate-50 p-3">
                        {candidates.length === 0 ? (
                          <p className="text-sm font-semibold text-slate-500">
                            Nenhuma parecida acima do limite.
                          </p>
                        ) : (
                          candidates.map((candidate) => (
                            <div key={candidate.id} className="rounded-2xl border border-slate-200 bg-white p-3">
                              <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                                <span className={candidate.exact_hash ? "text-red-700" : "text-amber-700"}>
                                  {candidate.exact_hash
                                    ? "Duplicada exata"
                                    : `${Math.round(candidate.similarity_score * 100)}% parecida`}
                                </span>
                                <span className="text-slate-500">{candidate.quiz_title}</span>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="ml-auto rounded-full font-bold"
                                  onClick={() => markDuplicate(question.id, candidate.id)}
                                >
                                  Marcar como duplicada desta
                                </Button>
                              </div>
                              <p className="mt-2 line-clamp-3 text-sm text-slate-600">{candidate.statement}</p>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
