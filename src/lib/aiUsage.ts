// IA para crescer: aluno logado cria quiz com IA grátis, com teto
// mensal escondido no servidor (não anunciar quantidade nas telas
// do grátis). Premium tem mais IA. Mês civil America/Sao_Paulo:
// virar o mês zera sozinho e a sobra não acumula.
//
// O contador guardado em profiles.ai_questions_created só vale para
// o mês registrado em profiles.ai_questions_month (formato AAAA-MM).
// Mês diferente, ou mês vazio na transição do contador acumulado
// antigo, significa ciclo novo começando limpo. Administrador não
// usa este contador: IA ilimitada.

export const AI_FREE_MONTHLY_LIMIT = 100;
export const AI_PREMIUM_MONTHLY_LIMIT = 300;
export const AI_MONTHLY_LIMIT = AI_PREMIUM_MONTHLY_LIMIT;

export interface AIUsageProfile {
  ai_questions_created?: number | null;
  ai_questions_month?: string | null;
  ai_free_trial_quizzes_used?: number | null;
  // Verdadeiro só quando a coluna do mês ainda não existe no banco
  // (código publicado antes da migration). Nesse intervalo vale o
  // contador antigo, para não liberar nem travar ninguém por engano.
  ai_month_column_missing?: boolean;
}

export interface MonthlyAIUsage {
  used: number;
  limit: number;
  remaining: number;
  percentUsed: number;
  monthKey: string;
  renewsAtLabel: string;
}

const saoPauloParts = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { year: get("year"), month: get("month"), day: get("day") };
};

export const currentAIMonthKey = (now: Date = new Date()): string => {
  const { year, month } = saoPauloParts(now);
  return `${year}-${String(month).padStart(2, "0")}`;
};

export const aiRenewalLabel = (now: Date = new Date()): string => {
  const { year, month } = saoPauloParts(now);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return `01/${String(nextMonth).padStart(2, "0")}/${nextYear}`;
};

export const getMonthlyAIUsage = (
  profile: AIUsageProfile | null | undefined,
  now: Date = new Date(),
  premium = true
): MonthlyAIUsage => {
  const limit = premium ? AI_PREMIUM_MONTHLY_LIMIT : AI_FREE_MONTHLY_LIMIT;
  const monthKey = currentAIMonthKey(now);
  const stored = Math.max(0, Math.floor(profile?.ai_questions_created || 0));
  const used = profile?.ai_month_column_missing
    ? stored
    : profile?.ai_questions_month === monthKey
      ? stored
      : 0;
  const remaining = Math.max(0, limit - used);
  return {
    used,
    limit,
    remaining,
    percentUsed: Math.min(100, (used / limit) * 100),
    monthKey,
    renewsAtLabel: aiRenewalLabel(now),
  };
};
