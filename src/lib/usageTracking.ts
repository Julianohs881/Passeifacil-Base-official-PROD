import { supabase } from "@/integrations/supabase/client";
import { trackEvent } from "./analytics";

/**
 * Registro leve de uso para o painel do dono.
 *
 * Só metadados: área aberta, presença com a aba visível, uso de IA e questão
 * de prova respondida. Nunca envia texto digitado, pergunta, resposta ou
 * conteúdo de atividade. Se a migration ainda não foi aplicada neste
 * ambiente, o registro desliga em silêncio nesta aba e o site segue normal.
 */

export type UsageArea =
  | "inicio"
  | "meus_quizzes"
  | "provas"
  | "atividades"
  | "comunidade"
  | "criar_quiz"
  | "perfil"
  | "assinatura"
  | "admin"
  | "outra";

const db = supabase as unknown as {
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: unknown }>;
};

const SESSION_KEY = "pf_uso_sessao";
let trackingDisabled = false;

function isMissingFunction(error: unknown): boolean {
  const err = error as { code?: string; message?: string } | null;
  return (
    err?.code === "PGRST202" ||
    err?.code === "42883" ||
    /could not find the function|function .* does not exist/i.test(
      err?.message || ""
    )
  );
}

export function getUsageSessionId(userId: string): string {
  try {
    const saved = sessionStorage.getItem(SESSION_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as { userId?: string; id?: string };
      if (parsed.userId === userId && parsed.id) return parsed.id;
    }
  } catch {
    // segue gerando uma sessão nova
  }

  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
          const random = Math.floor(Math.random() * 16);
          const value = char === "x" ? random : (random & 0x3) | 0x8;
          return value.toString(16);
        });

  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ userId, id }));
  } catch {
    // sem armazenamento, a sessão vale só nesta página
  }
  return id;
}

export function areaFromLocation(pathname: string, search: string): {
  area: UsageArea;
  quizId: string | null;
} {
  if (pathname === "/explore") {
    const tab = new URLSearchParams(search).get("aba");
    if (tab === "atividades") return { area: "atividades", quizId: null };
    if (tab === "perguntas") return { area: "comunidade", quizId: null };
    return { area: "provas", quizId: null };
  }
  if (pathname.startsWith("/explore/pergunta/")) {
    return { area: "comunidade", quizId: null };
  }
  const quizMatch = pathname.match(/^\/quiz\/([0-9a-f-]{36})$/i);
  if (quizMatch) return { area: "provas", quizId: quizMatch[1] };
  if (pathname === "/quizzes") return { area: "meus_quizzes", quizId: null };
  if (pathname.startsWith("/quizzes/")) {
    return { area: "criar_quiz", quizId: null };
  }
  if (pathname === "/profile") return { area: "perfil", quizId: null };
  if (["/subscription", "/success", "/cancel"].includes(pathname)) {
    return { area: "assinatura", quizId: null };
  }
  if (pathname.startsWith("/admin/")) return { area: "admin", quizId: null };
  if (
    ["/", "/sobre", "/contato", "/termos", "/privacidade"].includes(pathname)
  ) {
    return { area: "inicio", quizId: null };
  }
  return { area: "outra", quizId: null };
}

export async function recordUsageHeartbeat(
  userId: string,
  area: UsageArea
): Promise<void> {
  if (trackingDisabled || document.visibilityState !== "visible") return;
  try {
    const { error } = await db.rpc("record_app_usage_heartbeat", {
      p_session_id: getUsageSessionId(userId),
      p_area: area,
    });
    if (error && isMissingFunction(error)) trackingDisabled = true;
  } catch {
    // uso é acompanhamento, nunca pode atrapalhar o aluno
  }
}

export async function recordUsageEvent(
  userId: string,
  eventType: "opened_area" | "used_ai" | "answered_quiz_question",
  area: UsageArea,
  options?: { quizId?: string | null; quantity?: number }
): Promise<void> {
  // Ativacao no GA: primeiro uso de IA ou primeira questao
  // respondida neste aparelho, uma vez so.
  if (eventType === "used_ai" || eventType === "answered_quiz_question") {
    try {
      if (!localStorage.getItem("pf_ativacao_ga")) {
        localStorage.setItem("pf_ativacao_ga", "1");
        trackEvent("activation", { tipo: eventType });
      }
    } catch { /* segue */ }
  }
  if (trackingDisabled) return;
  try {
    const { error } = await db.rpc("record_app_usage_event", {
      p_session_id: getUsageSessionId(userId),
      p_event_type: eventType,
      p_area: area,
      p_quiz_id: options?.quizId || null,
      p_quantity: options?.quantity || 1,
    });
    if (error && isMissingFunction(error)) trackingDisabled = true;
  } catch {
    // uso é acompanhamento, nunca pode atrapalhar o aluno
  }
}

export interface UsageTodayUser {
  user_id: string;
  name: string;
  email: string;
  avatar_url: string | null;
  plan: string;
  first_seen_at: string;
  last_seen_at: string;
  seconds: number;
  sessions: number;
  online: boolean;
  areas: UsageArea[];
  opened_provas: number;
  opened_atividades: number;
  opened_comunidade: number;
  opened_meus_quizzes: number;
  questions_asked: number;
  community_answers: number;
  quiz_answers: number;
  activities_uploaded: number;
  ai_questions: number;
}

export interface OwnerUsageDashboard {
  generated_at: string;
  days: number;
  tracking_started_at: string | null;
  totals: {
    students: number;
    active_subscribers: number;
    new_today: number;
    online_now: number;
    entered_today: number;
    total_seconds_today: number;
  };
  today_users: UsageTodayUser[];
  series: Array<{
    date: string;
    users: number;
    sessions: number;
    seconds: number;
  }>;
  top_subjects: Array<{ subject: string; count: number }>;
  top_quizzes: Array<{
    quiz_id: string;
    title: string;
    course: string | null;
    opens: number;
    users: number;
  }>;
}

export async function fetchOwnerUsageDashboard(
  days: 7 | 30
): Promise<OwnerUsageDashboard> {
  const { data, error } = await db.rpc("get_owner_usage_dashboard", {
    p_days: days,
  });
  if (error) throw error;
  return data as OwnerUsageDashboard;
}

/**
 * Histórico de assinantes do painel do dono.
 *
 * Cadastros por mês vêm de profiles.created_at e valem para todo o
 * passado. Novos assinantes, renovações e receita vêm do registro de
 * pagamentos, que só existe a partir da implantação: meses anteriores
 * voltam com null, nunca com zero inventado. Ativos no fim do mês só
 * existem da foto inicial de estado em diante.
 */
export type SubscriberKind = "novo" | "retorno" | "manual";
export type SubscriberMethod = "pix" | "cartao" | "mercadopago" | "manual";

export interface OwnerSubscriberEntry {
  user_id: string;
  name: string;
  email: string;
  avatar_url: string | null;
  plan: string;
  kind: SubscriberKind;
  method: SubscriberMethod;
  amount: number | null;
  paid_at: string;
  end_date: string | null;
}

export interface OwnerExpiringSubscriber {
  user_id: string;
  name: string;
  email: string;
  avatar_url: string | null;
  plan: string;
  status: string | null;
  end_date: string;
}

export interface OwnerSubscriberMonth {
  month: string;
  signups: number;
  new_subscribers: number | null;
  returning_subscribers: number | null;
  renewals: number | null;
  revenue_pix: number | null;
  revenue_card: number | null;
  revenue_other: number | null;
  revenue_total: number | null;
  ended_validities: number;
  active_at_month_end: number | null;
  is_current_month: boolean;
  payments_partial: boolean;
}

export interface OwnerSubscribersDashboard {
  generated_at: string;
  months_count: number;
  payments_started_at: string | null;
  state_started_at: string | null;
  current_month: {
    new_subscribers: number | null;
    returning_subscribers: number | null;
    renewals: number | null;
    signups: number;
    revenue_pix: number | null;
    revenue_card: number | null;
    revenue_other: number | null;
    revenue_total: number;
    expiring_7_days: number;
    conversion_signups: number;
    conversion_subscribers: number;
    conversion_pct: number | null;
  };
  new_this_month: OwnerSubscriberEntry[];
  expiring_7_days: OwnerExpiringSubscriber[];
  months: OwnerSubscriberMonth[];
}

export async function fetchOwnerSubscribersDashboard(
  months: 6 | 12 = 12
): Promise<OwnerSubscribersDashboard> {
  const { data, error } = await db.rpc("get_owner_subscribers_dashboard", {
    p_months: months,
  });
  if (error) throw error;
  return data as OwnerSubscribersDashboard;
}

/**
 * KPIs comerciais do painel do dono (29/12/2026).
 *
 * Complementa os dois painéis acima sem duplicar: MRR normalizado
 * (mensal R$ 19,90, anual R$ 9,90/mês pelo último pagamento registrado),
 * ticket médio, pagantes sem trial nem manual, conversão da turma de
 * 30 dias, churn estimado mínimo e base alimentada pelos alunos.
 * Visitas, CAC e ativação não têm registro confiável e a tela mostra
 * "sem registro", nunca zero inventado.
 */
export interface OwnerKpisDashboard {
  generated_at: string;
  active_paying: number;
  active_trial: number;
  active_manual: number;
  monthly_count: number;
  annual_count: number;
  unknown_period_count: number;
  mrr: number;
  ticket_medio: number | null;
  signups_30d: number;
  signups_7d: number;
  conversion_cohort_signups: number;
  conversion_cohort_paid: number;
  conversion_cohort_pct: number | null;
  churned_30d: number;
  churn_base_30d: number;
  churn_pct_30d: number | null;
  exam_submissions_30d: number;
  exam_files_approved_30d: number;
  questions_asked_30d: number;
  questions_answered_30d: number;
  community_answers_30d: number;
  duels_created_30d: number;
  duels_accepted_30d: number;
}

export async function fetchOwnerKpisDashboard(): Promise<OwnerKpisDashboard> {
  const { data, error } = await db.rpc("get_owner_kpis_dashboard", {});
  if (error) throw error;
  return data as OwnerKpisDashboard;
}

/**
 * CRM simples do painel do dono (29/12/2026). Só leitura: etapas do
 * aluno, fila de ação do dia e lista de alunos. Nenhum disparo de
 * mensagem. Origem do cadastro não é registrada e volta nula.
 */
export interface OwnerCrmQueueEntry {
  name: string;
  email: string;
  end_date?: string | null;
  signed_up_at?: string | null;
  last_seen_at: string | null;
  course?: string | null;
  faculty?: string | null;
}

export interface OwnerCrmStudent {
  name: string;
  email: string;
  stage: string;
  plan: string;
  end_date: string | null;
  status: string | null;
  signed_up_at: string;
  last_seen_at: string | null;
  course: string | null;
  faculty: string | null;
  course_year: string | null;
  exam_subject?: string | null;
  origin: string | null;
  uploaded: boolean;
  invited: boolean;
  at_risk: boolean;
  ambassador: boolean;
  recovered: boolean;
}

export interface OwnerCrmDashboard {
  generated_at: string;
  stages: {
    cadastro: number;
    ativado: number;
    trial: number;
    pagante: number;
    vencido: number;
    manual: number;
    risco: number;
    recuperado: number;
    embaixador: number;
  };
  queue: {
    trial_ending_2d: OwnerCrmQueueEntry[];
    pix_expiring_3d: OwnerCrmQueueEntry[];
    inactive_paying_14d: OwnerCrmQueueEntry[];
    not_activated: OwnerCrmQueueEntry[];
    expired_not_renewed: OwnerCrmQueueEntry[];
    recent_uploaders: OwnerCrmQueueEntry[];
  };
  students: OwnerCrmStudent[];
}

export async function fetchOwnerCrmDashboard(
  limit: number = 50
): Promise<OwnerCrmDashboard> {
  const { data, error } = await db.rpc("get_owner_crm_dashboard", {
    p_limit: limit,
  });
  if (error) throw error;
  return data as OwnerCrmDashboard;
}
