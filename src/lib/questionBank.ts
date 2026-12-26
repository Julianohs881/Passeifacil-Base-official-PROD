import { supabase } from "@/integrations/supabase/client";

/**
 * Banco de questões forte: um banco só, filtrado por produto
 * (Faculdade, ENEM, Concursos e Escola). Sem IA: etiqueta, duplicada,
 * qualidade e revisão são regra no banco. Se a migration ainda não foi
 * aplicada na homologação, as buscas voltam vazias sem quebrar a tela.
 */

export type QuestionProduct = "faculdade" | "enem" | "concursos" | "escola";
export type QuestionDifficulty = "facil" | "media" | "dificil";
export type AnswerStatus = "pendente" | "conferida" | "duvidosa" | "errada";
export type ReviewStatus = "pendente" | "aprovada" | "rejeitada" | "duplicada";
export type ReportReason =
  | "gabarito_errado"
  | "enunciado"
  | "confusa"
  | "duplicada"
  | "outro";

export const QUESTION_PRODUCTS: Array<{
  id: QuestionProduct;
  label: string;
  hint: string;
}> = [
  { id: "faculdade", label: "Faculdade", hint: "Provas da comunidade" },
  { id: "enem", label: "ENEM", hint: "Mesmo banco, filtro ENEM" },
  { id: "concursos", label: "Concursos", hint: "Banca e ano na etiqueta" },
  { id: "escola", label: "Escola", hint: "Ensino fundamental e médio" },
];

export interface BankQuestion {
  id: string;
  quiz_id: string;
  quiz_title: string;
  statement: string;
  options: string[];
  image_url: string | null;
  subject: string;
  topic: string;
  product_lines: QuestionProduct[];
  education_level: string;
  institution: string;
  exam_board: string;
  exam_year: number | null;
  difficulty: QuestionDifficulty;
  source_type: string;
  source_detail: string;
  answer_status: AnswerStatus;
  quality_score: number;
  usage_attempts: number;
  usage_correct: number;
  report_count: number;
}

export interface ReviewQuestion extends BankQuestion {
  correct_index: number;
  explanation: string;
  review_status: ReviewStatus;
  duplicate_of: string | null;
  duplicate_candidates: number;
  review_notes: string;
  created_at: string;
}

export interface BankFacet {
  kind: string;
  value: string;
  total: number;
}

export interface BankStats {
  product: QuestionProduct;
  total: number;
  approved: number;
  pending: number;
  doubtful: number;
  duplicates: number;
  reported: number;
  subjects: number;
}

export interface DuplicateCandidate {
  id: string;
  quiz_title: string;
  statement: string;
  subject: string;
  similarity_score: number;
  exact_hash: boolean;
  answer_status: AnswerStatus;
  review_status: ReviewStatus;
  created_at: string;
}

const db = supabase as unknown as {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message?: string; code?: string } | null }>;
};

function clean(value?: string | null): string | null {
  const text = (value || "").replace(/\s+/g, " ").trim();
  return text ? text : null;
}

/** Chave de dedup: sem acento/caixa/pontuação/espaço sobrando.
 *  "UNICESUMAR", " Unicesumar " e "Unicesumar." são a mesma instituição. */
export function normalizeFacetKey(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function facetDisplayScore(value: string): number {
  // Prefere a grafia legível: caixa mista ganha de TUDO MAIÚSCULO/minúsculo.
  const letters = value.replace(/[^A-Za-zÀ-ÿ]/g, "");
  if (!letters) return 0;
  const mixed = letters !== letters.toUpperCase() && letters !== letters.toLowerCase();
  return mixed ? 2 : 1;
}

/** Junta facets repetidas pela chave normalizada, somando os totais
 *  e mantendo a grafia mais frequente/legível como rótulo. */
export function dedupeFacets(facets: BankFacet[]): BankFacet[] {
  const byKey = new Map<string, BankFacet & { bestTotal: number }>();
  for (const facet of facets) {
    const value = (facet.value || "").replace(/\s+/g, " ").trim();
    if (!value) continue;
    const key = `${facet.kind}:${normalizeFacetKey(value)}`;
    const current = byKey.get(key);
    if (!current) {
      byKey.set(key, { kind: facet.kind, value, total: facet.total, bestTotal: facet.total });
      continue;
    }
    current.total += facet.total;
    const better =
      facet.total > current.bestTotal ||
      (facet.total === current.bestTotal &&
        facetDisplayScore(value) > facetDisplayScore(current.value));
    if (better) {
      current.value = value;
      current.bestTotal = facet.total;
    }
  }
  return [...byKey.values()]
    .map(({ kind, value, total }) => ({ kind, value, total }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || b.total - a.total || a.value.localeCompare(b.value));
}

export async function searchQuestionBank(filters: {
  product: QuestionProduct;
  subject?: string;
  topic?: string;
  difficulty?: string;
  institution?: string;
  examBoard?: string;
  examYear?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ rows: BankQuestion[]; error: string | null }> {
  const { data, error } = await db.rpc("search_question_bank", {
    p_product: filters.product,
    p_subject: clean(filters.subject),
    p_topic: clean(filters.topic),
    p_difficulty: clean(filters.difficulty),
    p_institution: clean(filters.institution),
    p_exam_board: clean(filters.examBoard),
    p_exam_year: filters.examYear ? Number(filters.examYear) : null,
    p_search: clean(filters.search),
    p_limit: filters.limit ?? 20,
    p_offset: filters.offset ?? 0,
  });
  if (error) return { rows: [], error: error.message || "Não deu para buscar no banco agora." };
  return { rows: (data as BankQuestion[]) || [], error: null };
}

export async function fetchQuestionBankFacets(
  product: QuestionProduct
): Promise<BankFacet[]> {
  const { data, error } = await db.rpc("question_bank_facets", {
    p_product: product,
  });
  if (error) return [];
  return dedupeFacets((data as BankFacet[]) || []);
}

export async function checkQuestionBankAnswer(
  questionId: string,
  selectedOption: number
): Promise<{ isCorrect: boolean; correctIndex: number; explanation: string } | null> {
  const { data, error } = await db.rpc("check_question_bank_answer", {
    p_question_id: questionId,
    p_selected_option: selectedOption,
  });
  if (error || !Array.isArray(data) || !data[0]) return null;
  const row = data[0] as {
    is_correct: boolean;
    correct_index: number;
    explanation: string;
  };
  return {
    isCorrect: row.is_correct,
    correctIndex: row.correct_index,
    explanation: row.explanation || "",
  };
}

export async function reportQuestion(
  questionId: string,
  reason: ReportReason,
  details = ""
): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await db.rpc("report_question", {
    p_question_id: questionId,
    p_reason: reason,
    p_details: details,
  });
  return { ok: !error, error: error?.message || null };
}

export async function fetchReviewQueue(filters: {
  product?: string;
  subject?: string;
  status?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ rows: ReviewQuestion[]; error: string | null }> {
  const { data, error } = await db.rpc("question_bank_review_queue", {
    p_product: clean(filters.product),
    p_subject: clean(filters.subject),
    p_status: clean(filters.status) || "pendente",
    p_search: clean(filters.search),
    p_limit: filters.limit ?? 30,
    p_offset: filters.offset ?? 0,
  });
  if (error) return { rows: [], error: error.message || "Não deu para carregar a fila." };
  return { rows: (data as ReviewQuestion[]) || [], error: null };
}

export async function fetchQuestionBankStats(): Promise<BankStats[]> {
  const { data, error } = await db.rpc("question_bank_stats");
  if (error) return [];
  return (data as BankStats[]) || [];
}

export async function fetchDuplicateCandidates(
  questionId: string
): Promise<DuplicateCandidate[]> {
  const { data, error } = await db.rpc("question_duplicate_candidates", {
    p_question_id: questionId,
  });
  if (error) return [];
  return (data as DuplicateCandidate[]) || [];
}

export async function bulkReviewQuestions(input: {
  ids: string[];
  action: "aprovar" | "rejeitar" | "duvidosa" | "errada" | "etiquetar" | "reabrir";
  subject?: string;
  topic?: string;
  productLines?: QuestionProduct[];
  educationLevel?: string;
  institution?: string;
  examBoard?: string;
  examYear?: string;
  difficulty?: string;
  sourceType?: string;
  sourceDetail?: string;
  notes?: string;
}): Promise<{ ok: boolean; total: number; error: string | null }> {
  const { data, error } = await db.rpc("bulk_review_questions", {
    p_ids: input.ids,
    p_action: input.action,
    p_subject: clean(input.subject),
    p_topic: clean(input.topic),
    p_product_lines: input.productLines?.length ? input.productLines : null,
    p_education_level: clean(input.educationLevel),
    p_institution: clean(input.institution),
    p_exam_board: clean(input.examBoard),
    p_exam_year: input.examYear ? Number(input.examYear) : null,
    p_difficulty: clean(input.difficulty),
    p_source_type: clean(input.sourceType),
    p_source_detail: clean(input.sourceDetail),
    p_notes: clean(input.notes),
  });
  return {
    ok: !error,
    total: typeof data === "number" ? data : 0,
    error: error?.message || null,
  };
}

export async function markQuestionDuplicates(
  canonicalId: string,
  duplicateIds: string[]
): Promise<{ ok: boolean; total: number; error: string | null }> {
  const { data, error } = await db.rpc("mark_question_duplicates", {
    p_canonical_id: canonicalId,
    p_duplicate_ids: duplicateIds,
  });
  return {
    ok: !error,
    total: typeof data === "number" ? data : 0,
    error: error?.message || null,
  };
}

export function productLabel(product: string): string {
  return QUESTION_PRODUCTS.find((item) => item.id === product)?.label || product;
}

export function difficultyLabel(difficulty: string): string {
  if (difficulty === "facil") return "Fácil";
  if (difficulty === "dificil") return "Difícil";
  return "Média";
}

export function answerStatusLabel(status: string): string {
  if (status === "conferida") return "Gabarito conferido";
  if (status === "duvidosa") return "Gabarito duvidoso";
  if (status === "errada") return "Gabarito errado";
  return "Gabarito pendente";
}
