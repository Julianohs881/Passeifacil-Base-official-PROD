import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  BookOpenCheck,
  Building2,
  CalendarDays,
  CheckCircle2,
  Flag,
  Gauge,
  Layers3,
  Search,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import {
  BankFacet,
  BankQuestion,
  QUESTION_PRODUCTS,
  QuestionProduct,
  ReportReason,
  answerStatusLabel,
  checkQuestionBankAnswer,
  difficultyLabel,
  fetchQuestionBankFacets,
  productLabel,
  reportQuestion,
  searchQuestionBank,
} from "@/lib/questionBank";

const REPORT_OPTIONS: Array<{ id: ReportReason; label: string }> = [
  { id: "gabarito_errado", label: "Gabarito errado" },
  { id: "enunciado", label: "Enunciado com problema" },
  { id: "confusa", label: "Questão confusa" },
  { id: "duplicada", label: "Duplicada" },
  { id: "outro", label: "Outro problema" },
];

function facetValues(facets: BankFacet[], kind: string): BankFacet[] {
  return facets.filter((facet) => facet.kind === kind).slice(0, 30);
}

export default function QuestionBankTab() {
  const { toast } = useToast();
  const [product, setProduct] = useState<QuestionProduct>("faculdade");
  const [search, setSearch] = useState("");
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [institution, setInstitution] = useState("");
  const [examBoard, setExamBoard] = useState("");
  const [examYear, setExamYear] = useState("");
  const [facets, setFacets] = useState<BankFacet[]>([]);
  const [rows, setRows] = useState<BankQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<
    Record<string, { selected: number; correctIndex: number; explanation: string }>
  >({});
  const [reporting, setReporting] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [result, nextFacets] = await Promise.all([
      searchQuestionBank({
        product,
        search,
        subject,
        topic,
        difficulty,
        institution,
        examBoard,
        examYear,
        limit: 20,
      }),
      fetchQuestionBankFacets(product),
    ]);
    setRows(result.rows);
    setError(result.error);
    setFacets(nextFacets);
    setLoading(false);
  }, [product, search, subject, topic, difficulty, institution, examBoard, examYear]);

  useEffect(() => {
    const timer = window.setTimeout(load, 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  const subjects = useMemo(() => facetValues(facets, "subject"), [facets]);
  const topics = useMemo(() => facetValues(facets, "topic"), [facets]);
  const institutions = useMemo(() => facetValues(facets, "institution"), [facets]);
  const boards = useMemo(() => facetValues(facets, "exam_board"), [facets]);
  const years = useMemo(() => facetValues(facets, "exam_year"), [facets]);

  const answer = async (question: BankQuestion, selected: number) => {
    if (answers[question.id]) return;
    const result = await checkQuestionBankAnswer(question.id, selected);
    if (!result) {
      toast({
        title: "Não deu para conferir agora",
        description: "Tenta de novo em alguns segundos.",
        variant: "destructive",
      });
      return;
    }
    setAnswers((current) => ({
      ...current,
      [question.id]: {
        selected,
        correctIndex: result.correctIndex,
        explanation: result.explanation,
      },
    }));
  };

  const report = async (questionId: string, reason: ReportReason) => {
    const result = await reportQuestion(questionId, reason);
    setReporting(null);
    toast({
      title: result.ok ? "Reclamação enviada" : "Não deu para enviar",
      description: result.ok
        ? "A questão entra na fila de revisão. Obrigado por avisar."
        : result.error || "Tenta de novo em alguns segundos.",
      variant: result.ok ? "default" : "destructive",
    });
    if (result.ok) load();
  };

  const selectClass =
    "h-11 rounded-full border border-slate-200 bg-white px-4 text-sm font-semibold text-[#0B1F3A] outline-none focus:border-green-500";

  return (
    <section className="space-y-5">
      <div className="rounded-3xl border border-green-200 bg-gradient-to-r from-green-50 to-emerald-50 p-5 sm:p-6">
        <span className="inline-flex items-center gap-2 rounded-full bg-green-600 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-white">
          <Layers3 className="h-3.5 w-3.5" /> Um banco só
        </span>
        <h2 className="mt-3 font-display text-2xl font-extrabold text-[#0B1F3A]">
          Banco de questões Passei Fácil
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          As questões de faculdade filtram o mesmo banco. Cada questão
          carrega matéria, assunto, faculdade ou banca, ano, dificuldade, fonte e
          estado do gabarito.
        </p>
        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Produto do banco">
          {QUESTION_PRODUCTS.filter((item) => item.id === "faculdade").map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={product === item.id}
              onClick={() => setProduct(item.id)}
              className={`rounded-full px-4 py-2 text-sm font-extrabold transition ${
                product === item.id
                  ? "bg-[#0B1F3A] text-white shadow"
                  : "border border-slate-200 bg-white text-[#0B1F3A] hover:border-green-300"
              }`}
              title={item.hint}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <label className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar enunciado, matéria ou assunto"
              className="h-11 rounded-full pl-11"
            />
          </label>
          <select value={subject} onChange={(event) => setSubject(event.target.value)} className={selectClass}>
            <option value="">Todas as matérias</option>
            {subjects.map((facet) => (
              <option key={facet.value} value={facet.value}>
                {facet.value} ({facet.total})
              </option>
            ))}
          </select>
          <select value={topic} onChange={(event) => setTopic(event.target.value)} className={selectClass}>
            <option value="">Todos os assuntos</option>
            {topics.map((facet) => (
              <option key={facet.value} value={facet.value}>
                {facet.value} ({facet.total})
              </option>
            ))}
          </select>
          <select value={difficulty} onChange={(event) => setDifficulty(event.target.value)} className={selectClass}>
            <option value="">Toda dificuldade</option>
            <option value="facil">Fácil</option>
            <option value="media">Média</option>
            <option value="dificil">Difícil</option>
          </select>
          <select value={institution} onChange={(event) => setInstitution(event.target.value)} className={selectClass}>
            <option value="">Faculdade / instituição</option>
            {institutions.map((facet) => (
              <option key={facet.value} value={facet.value}>
                {facet.value} ({facet.total})
              </option>
            ))}
          </select>
          <select value={examBoard} onChange={(event) => setExamBoard(event.target.value)} className={selectClass}>
            <option value="">Banca</option>
            {boards.map((facet) => (
              <option key={facet.value} value={facet.value}>
                {facet.value} ({facet.total})
              </option>
            ))}
          </select>
          <select value={examYear} onChange={(event) => setExamYear(event.target.value)} className={selectClass}>
            <option value="">Ano</option>
            {years.map((facet) => (
              <option key={facet.value} value={facet.value}>
                {facet.value} ({facet.total})
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3" aria-label="Carregando banco de questões">
          {[0, 1, 2].map((item) => (
            <div key={item} className="h-44 animate-pulse rounded-3xl border border-slate-200 bg-white p-5">
              <div className="h-4 w-40 rounded-full bg-slate-100" />
              <div className="mt-4 h-4 w-full rounded-full bg-slate-100" />
              <div className="mt-2 h-4 w-2/3 rounded-full bg-slate-100" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-center">
          <AlertTriangle className="mx-auto h-8 w-8 text-amber-600" />
          <p className="mt-2 font-bold text-[#0B1F3A]">Banco ainda não liberado neste ambiente</p>
          <p className="mx-auto mt-1 max-w-xl text-sm text-slate-600">
            {error.includes("premium")
              ? "O banco de Faculdade é Premium, igual às provas da comunidade."
              : "Assim que a atualização do banco entrar, as questões aparecem aqui."}
          </p>
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <BookOpenCheck className="mx-auto h-9 w-9 text-green-600" />
          <p className="mt-2 font-bold text-[#0B1F3A]">
            Nenhuma questão de {productLabel(product)} com esses filtros
          </p>
          <p className="text-sm text-slate-500">
            O banco é o mesmo para todos os produtos. Conforme as questões forem
            etiquetadas e aprovadas, elas aparecem aqui.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {rows.map((question) => {
            const answered = answers[question.id];
            const correctRate =
              question.usage_attempts > 0
                ? Math.round((question.usage_correct / question.usage_attempts) * 100)
                : null;
            return (
              <article key={question.id} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                  <span className="rounded-full bg-green-100 px-2.5 py-1 text-green-700">
                    {question.subject || "Sem matéria"}
                  </span>
                  {question.topic && (
                    <span className="rounded-full bg-blue-50 px-2.5 py-1 text-blue-700">{question.topic}</span>
                  )}
                  {question.product_lines.map((item) => (
                    <span key={item} className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                      {productLabel(item)}
                    </span>
                  ))}
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${
                      question.answer_status === "conferida"
                        ? "bg-emerald-100 text-emerald-700"
                        : question.answer_status === "duvidosa"
                          ? "bg-amber-100 text-amber-700"
                          : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    <BadgeCheck className="h-3.5 w-3.5" />
                    {answerStatusLabel(question.answer_status)}
                  </span>
                </div>

                <p className="mt-4 whitespace-pre-wrap font-semibold leading-relaxed text-[#0B1F3A]">
                  {question.statement}
                </p>
                {question.image_url && (
                  <img
                    src={question.image_url}
                    alt="Imagem da questão"
                    className="mt-4 max-h-80 w-full rounded-2xl border border-slate-200 object-contain"
                  />
                )}

                <div className="mt-4 grid gap-2">
                  {question.options.map((option, index) => {
                    const isSelected = answered?.selected === index;
                    const isCorrect = answered?.correctIndex === index;
                    return (
                      <button
                        key={`${question.id}-${index}`}
                        type="button"
                        disabled={Boolean(answered)}
                        onClick={() => answer(question, index)}
                        className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-left text-sm font-semibold transition ${
                          answered && isCorrect
                            ? "border-green-500 bg-green-50 text-green-800"
                            : answered && isSelected
                              ? "border-red-400 bg-red-50 text-red-700"
                              : "border-slate-200 bg-white text-slate-700 hover:border-green-300 hover:bg-green-50/50"
                        }`}
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-extrabold">
                          {String.fromCharCode(65 + index)}
                        </span>
                        <span className="flex-1">{option}</span>
                        {answered && isCorrect && <CheckCircle2 className="h-5 w-5 shrink-0 text-green-600" />}
                        {answered && isSelected && !isCorrect && <XCircle className="h-5 w-5 shrink-0 text-red-500" />}
                      </button>
                    );
                  })}
                </div>

                {answered?.explanation && (
                  <p className="mt-3 rounded-2xl bg-green-50 px-4 py-3 text-sm text-green-800">
                    {answered.explanation}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 pt-4 text-xs font-semibold text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Gauge className="h-3.5 w-3.5" /> {difficultyLabel(question.difficulty)} · qualidade {Math.round(question.quality_score)}
                  </span>
                  {(question.institution || question.exam_board) && (
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="h-3.5 w-3.5" />
                      {[question.institution, question.exam_board].filter(Boolean).join(" · ")}
                    </span>
                  )}
                  {question.exam_year && (
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="h-3.5 w-3.5" /> {question.exam_year}
                    </span>
                  )}
                  <span>Fonte: {question.source_detail || question.source_type}</span>
                  {correctRate !== null && (
                    <span>
                      {correctRate}% de acerto em {question.usage_attempts} respostas
                    </span>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="ml-auto rounded-full font-bold text-slate-500 hover:text-red-600"
                    onClick={() => setReporting(reporting === question.id ? null : question.id)}
                  >
                    <Flag className="mr-1 h-4 w-4" /> Reclamar
                  </Button>
                </div>

                {reporting === question.id && (
                  <div className="mt-3 flex flex-wrap gap-2 rounded-2xl bg-red-50 p-3">
                    {REPORT_OPTIONS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => report(question.id, option.id)}
                        className="rounded-full border border-red-200 bg-white px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
