import { supabase } from "@/integrations/supabase/client";

// Suporte do aluno, fila de revisão das questões discordadas na
// Duda e custo de IA (29/12/2026). Tudo passa por RPC no banco:
// aluno só cria o próprio pedido/discordância, Admin/especialista
// lê a fila e marca resolvida, custo de IA só o dono lê. Se a
// migration ainda não foi aplicada neste ambiente, as telas
// mostram aviso simples e nada quebra para o aluno.

const db = supabase as unknown as {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { message?: string } | null }>;
};

export function isMissingRpc(error: { message?: string } | null): boolean {
  return /could not find the function|function .* does not exist/i.test(
    error?.message || ""
  );
}

// Destino externo opcional do suporte, configurável sem código:
// se o Juliano definir e-mail ou WhatsApp de suporte nas variáveis
// do site, o botão aparece na página de contato. Sem variável,
// nada é inventado e o pedido fica só registrado para o Admin.
export const SUPPORT_EMAIL =
  (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined)?.trim() || "";
export const SUPPORT_WHATSAPP_URL =
  (import.meta.env.VITE_SUPPORT_WHATSAPP_URL as string | undefined)?.trim() ||
  "";

export type SupportCategory = "conta" | "pagamento" | "outro";

export async function createSupportRequest(input: {
  category: SupportCategory;
  message: string;
  email?: string;
}): Promise<void> {
  const { error } = await db.rpc("create_support_request", {
    p_category: input.category,
    p_message: input.message,
    p_email: input.email?.trim() || null,
  });
  if (error) {
    throw new Error(
      isMissingRpc(error)
        ? "O suporte dentro do site ainda está sendo ligado. Tenta de novo em instantes."
        : error.message || "Não deu para enviar agora. Tenta de novo."
    );
  }
}

export interface SupportRequest {
  id: string;
  email: string;
  category: SupportCategory;
  message: string;
  status: string;
  created_at: string;
  name: string;
}

export interface SupportQueue {
  open_count: number;
  requests: SupportRequest[];
}

export async function fetchSupportQueue(): Promise<SupportQueue> {
  const { data, error } = await db.rpc("get_admin_support_queue");
  if (error) throw new Error(error.message || "Não deu para carregar.");
  return data as SupportQueue;
}

export async function resolveSupportRequest(id: string): Promise<void> {
  const { error } = await db.rpc("resolve_support_request", { p_id: id });
  if (error) throw new Error(error.message || "Não deu para resolver.");
}

// Discordância na Duda: registra para a fila de revisão sem travar
// o fluxo atual. Se falhar (ex.: migration pendente), o aluno
// segue para Perguntas do mesmo jeito.
export async function reportQuestionDispute(input: {
  questionId: string;
  quizId: string;
  selectedIndex: number;
  doubt: string;
  subject: string;
}): Promise<void> {
  try {
    await db.rpc("report_question_dispute", {
      p_question_id: input.questionId,
      p_quiz_id: input.quizId || null,
      p_selected_index: input.selectedIndex,
      p_doubt: input.doubt.slice(0, 500),
      p_subject: input.subject.slice(0, 200),
    });
  } catch {
    // segue para Perguntas sem travar o aluno
  }
}

export interface QuestionDispute {
  id: string;
  question_id: string;
  quiz_id: string | null;
  quiz_title: string;
  subject: string;
  selected_index: number;
  doubt: string;
  created_at: string;
  student_name: string;
  student_email: string;
  statement: string;
  options: string[];
  correct_index: number | null;
}

export interface DisputeQueue {
  pending_count: number;
  disputes: QuestionDispute[];
}

export async function fetchDisputeQueue(): Promise<DisputeQueue> {
  const { data, error } = await db.rpc("get_admin_dispute_queue");
  if (error) throw new Error(error.message || "Não deu para carregar.");
  return data as DisputeQueue;
}

export async function resolveQuestionDispute(id: string): Promise<void> {
  const { error } = await db.rpc("resolve_question_dispute", { p_id: id });
  if (error) throw new Error(error.message || "Não deu para resolver.");
}

// Custo de IA: limite diário só do painel do dono, configurável
// por variável do site. Nunca aparece para o aluno.
export const AI_DAILY_COST_LIMIT_USD =
  Number(import.meta.env.VITE_AI_DAILY_COST_LIMIT_USD) > 0
    ? Number(import.meta.env.VITE_AI_DAILY_COST_LIMIT_USD)
    : 5;
export const AI_DAILY_CALLS_LIMIT =
  Number(import.meta.env.VITE_AI_DAILY_CALLS_LIMIT) > 0
    ? Number(import.meta.env.VITE_AI_DAILY_CALLS_LIMIT)
    : 500;

export interface AiCostDay {
  day: string;
  source: "duda" | "geracao";
  calls: number;
  cached_calls: number;
  tokens: number;
  cost_usd: number;
}

export interface OwnerAiCost {
  generated_at: string;
  today: {
    calls: number;
    cached_calls: number;
    tokens: number;
    cost_usd: number;
  };
  days: AiCostDay[];
}

export async function fetchOwnerAiCost(days = 14): Promise<OwnerAiCost> {
  const { data, error } = await db.rpc("get_owner_ai_cost", {
    p_days: days,
  });
  if (error) throw new Error(error.message || "Não deu para carregar.");
  return data as OwnerAiCost;
}
