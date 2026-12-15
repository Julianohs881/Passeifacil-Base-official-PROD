import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BookOpen,
  CalendarClock,
  Clock3,
  Crown,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { isOwnerEmail } from "@/lib/appAdmin";
import {
  fetchOwnerSubscribersDashboard,
  fetchOwnerUsageDashboard,
  type OwnerSubscribersDashboard,
  type OwnerUsageDashboard,
  type UsageArea,
  type UsageTodayUser,
} from "@/lib/usageTracking";

const AREA_LABELS: Record<UsageArea, string> = {
  inicio: "Início",
  meus_quizzes: "Meus Quizzes",
  provas: "Provas",
  atividades: "Atividades",
  comunidade: "Comunidade",
  criar_quiz: "Criar quiz",
  perfil: "Perfil",
  assinatura: "Assinatura",
  admin: "Admin",
  outra: "Outra área",
};

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds || 0));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}min` : `${hours}h`;
}

function usageSummary(user: UsageTodayUser): string {
  const parts: string[] = [];
  if (user.opened_provas) parts.push(`Provas ${user.opened_provas}x`);
  if (user.opened_atividades) {
    parts.push(`Atividades ${user.opened_atividades}x`);
  }
  if (user.opened_comunidade) {
    parts.push(`Comunidade ${user.opened_comunidade}x`);
  }
  if (user.opened_meus_quizzes) {
    parts.push(`Meus Quizzes ${user.opened_meus_quizzes}x`);
  }
  if (user.quiz_answers) {
    parts.push(`${user.quiz_answers} questões respondidas`);
  }
  if (user.questions_asked) parts.push(`${user.questions_asked} perguntas`);
  if (user.community_answers) {
    parts.push(`${user.community_answers} respostas na Comunidade`);
  }
  if (user.activities_uploaded) {
    parts.push(`${user.activities_uploaded} atividades enviadas`);
  }
  if (user.ai_questions) parts.push(`${user.ai_questions} com IA`);
  if (parts.length) return parts.join(" · ");
  if (user.areas.length) {
    return user.areas.map((area) => AREA_LABELS[area] || area).join(" · ");
  }
  return "Entrou, sem ação registrada ainda";
}

const KIND_LABELS: Record<string, string> = {
  novo: "Novo assinante",
  retorno: "Voltou a assinar",
  manual: "Liberação manual",
};

const METHOD_LABELS: Record<string, string> = {
  pix: "Pix",
  cartao: "Cartão",
  mercadopago: "Mercado Pago",
  manual: "Manual",
};

function formatMoney(value: number | null | undefined): string {
  if (value === null || value === undefined) return "sem registro";
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return value.toLocaleString("pt-BR");
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

function monthLabel(value: string): string {
  const [year, month] = value.split("-").map(Number);
  const label = new Intl.DateTimeFormat("pt-BR", {
    month: "short",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(Date.UTC(year, month - 1, 15)));
  return label.replace(".", "");
}

function StatCard({
  icon,
  label,
  value,
  detail,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
      <div className="flex items-center gap-2 text-sm font-bold text-slate-500">
        <span className="text-green-600">{icon}</span>
        {label}
      </div>
      <div className="mt-2 text-3xl font-extrabold text-[#0B1F3A]">{value}</div>
      {detail && <div className="mt-1 text-sm text-slate-500">{detail}</div>}
    </div>
  );
}

export default function OwnerUsage() {
  const { user } = useAuth();
  const [days, setDays] = useState<7 | 30>(30);
  const [data, setData] = useState<OwnerUsageDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [subscribers, setSubscribers] =
    useState<OwnerSubscribersDashboard | null>(null);
  const [subscribersError, setSubscribersError] = useState<string | null>(
    null
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchOwnerUsageDashboard(days));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Não foi possível carregar.";
      setError(
        /could not find the function|function .* does not exist/i.test(message)
          ? "A atualização do painel de uso ainda não foi aplicada neste ambiente."
          : message
      );
    } finally {
      setLoading(false);
    }
  }, [days]);

  const loadSubscribers = useCallback(async () => {
    try {
      setSubscribers(await fetchOwnerSubscribersDashboard(12));
      setSubscribersError(null);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Não foi possível carregar.";
      setSubscribersError(
        /could not find the function|function .* does not exist/i.test(message)
          ? "O histórico de assinantes ainda não foi aplicado neste ambiente."
          : message
      );
    }
  }, []);

  useEffect(() => {
    if (!isOwnerEmail(user?.email)) return;
    void load();
    void loadSubscribers();
    const interval = window.setInterval(() => void load(), 60000);
    return () => window.clearInterval(interval);
  }, [load, loadSubscribers, user?.email]);

  const maxUsers = useMemo(
    () => Math.max(1, ...(data?.series.map((day) => day.users) || [1])),
    [data]
  );

  const maxNewSubscribers = useMemo(
    () =>
      Math.max(
        1,
        ...(subscribers?.months.map(
          (month) =>
            (month.new_subscribers || 0) + (month.returning_subscribers || 0)
        ) || [1])
      ),
    [subscribers]
  );

  if (!isOwnerEmail(user?.email)) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <div className="rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200">
          <ShieldCheck className="mx-auto h-10 w-10 text-green-600" />
          <h1 className="mt-4 text-2xl font-extrabold text-[#0B1F3A]">
            Área restrita ao dono
          </h1>
          <p className="mt-2 text-slate-600">
            O painel de uso só aparece para o dono do Passei Fácil.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-green-700">
            <Activity className="h-4 w-4" />
            Somente para você
          </div>
          <h1 className="mt-2 text-3xl font-extrabold text-[#0B1F3A]">
            Uso do Passei Fácil
          </h1>
          <p className="mt-2 max-w-3xl text-slate-600">
            Quem entrou hoje, o que usou e quanto tempo ficou com a aba aberta
            e visível. Tempo e áreas contam a partir da implantação do painel;
            perguntas, respostas e atividades de hoje vêm dos registros que já
            existiam.
          </p>
          {data?.tracking_started_at && (
            <p className="mt-1 text-sm text-slate-500">
              Registro de presença desde{" "}
              {formatDateTime(data.tracking_started_at)}.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {([7, 30] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setDays(option)}
              className={`rounded-full px-4 py-2 text-sm font-extrabold transition-colors ${
                days === option
                  ? "bg-[#0B1F3A] text-white"
                  : "bg-white text-[#0B1F3A] ring-1 ring-slate-200 hover:bg-green-50"
              }`}
            >
              {option} dias
            </button>
          ))}
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-2 rounded-full bg-green-600 px-4 py-2 text-sm font-extrabold text-white transition-colors hover:bg-green-700"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </button>
        </div>
      </div>

      {error && (
        <div className="mt-6 rounded-3xl bg-amber-50 p-5 font-semibold text-amber-900 ring-1 ring-amber-200">
          {error}
        </div>
      )}

      {loading && !data && (
        <div className="mt-10 flex items-center justify-center gap-3 text-slate-600">
          <span className="h-6 w-6 animate-spin rounded-full border-2 border-green-600 border-t-transparent" />
          Carregando o uso de hoje...
        </div>
      )}

      {data && (
        <>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <StatCard
              icon={<Users className="h-5 w-5" />}
              label="Entraram hoje"
              value={String(data.totals.entered_today)}
              detail="pessoas diferentes"
            />
            <StatCard
              icon={<span className="h-2.5 w-2.5 rounded-full bg-green-500" />}
              label="Online agora"
              value={String(data.totals.online_now)}
              detail="últimos 90 segundos"
            />
            <StatCard
              icon={<Clock3 className="h-5 w-5" />}
              label="Tempo hoje"
              value={formatDuration(data.totals.total_seconds_today)}
              detail="aba aberta e visível"
            />
            <StatCard
              icon={<BookOpen className="h-5 w-5" />}
              label="Alunos no total"
              value={data.totals.students.toLocaleString("pt-BR")}
            />
            <StatCard
              icon={<Crown className="h-5 w-5" />}
              label="Assinantes ativos"
              value={data.totals.active_subscribers.toLocaleString("pt-BR")}
            />
            <StatCard
              icon={<UserPlus className="h-5 w-5" />}
              label="Cadastros hoje"
              value={String(data.totals.new_today)}
            />
          </div>

          <section className="mt-8 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-xl font-extrabold text-[#0B1F3A]">
                  Quem entrou hoje
                </h2>
                <p className="text-sm text-slate-500">
                  Atualiza sozinho a cada minuto. Horários de Brasília.
                </p>
              </div>
              <span className="text-sm font-bold text-slate-500">
                {data.today_users.length} pessoa
                {data.today_users.length === 1 ? "" : "s"}
              </span>
            </div>

            {data.today_users.length === 0 ? (
              <div className="mt-6 rounded-2xl bg-slate-50 p-6 text-center text-slate-600">
                Ninguém registrado ainda hoje. Assim que um aluno entrar, ele
                aparece aqui.
              </div>
            ) : (
              <div className="mt-5 overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                      <th className="pb-3 pr-4">Aluno</th>
                      <th className="pb-3 pr-4">Primeiro acesso</th>
                      <th className="pb-3 pr-4">Último acesso</th>
                      <th className="pb-3 pr-4">Tempo</th>
                      <th className="pb-3">O que usou</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.today_users.map((todayUser) => (
                      <tr
                        key={todayUser.user_id}
                        className="border-b border-slate-100 align-top last:border-0"
                      >
                        <td className="py-4 pr-4">
                          <div className="flex items-center gap-3">
                            {todayUser.avatar_url ? (
                              <img
                                src={todayUser.avatar_url}
                                alt=""
                                className="h-10 w-10 rounded-full object-cover"
                              />
                            ) : (
                              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-green-100 font-extrabold text-green-800">
                                {todayUser.name.charAt(0).toUpperCase()}
                              </span>
                            )}
                            <div>
                              <div className="flex items-center gap-2 font-extrabold text-[#0B1F3A]">
                                {todayUser.name}
                                {todayUser.online && (
                                  <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-extrabold text-green-800">
                                    online
                                  </span>
                                )}
                              </div>
                              <div className="text-slate-500">
                                {todayUser.email || "sem e-mail"}
                              </div>
                              <div className="text-xs font-bold uppercase text-slate-400">
                                {todayUser.plan}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-4 pr-4 font-semibold text-slate-700">
                          {formatTime(todayUser.first_seen_at)}
                        </td>
                        <td className="py-4 pr-4 font-semibold text-slate-700">
                          {formatTime(todayUser.last_seen_at)}
                        </td>
                        <td className="py-4 pr-4 font-extrabold text-[#0B1F3A]">
                          {formatDuration(todayUser.seconds)}
                          <div className="text-xs font-semibold text-slate-500">
                            {todayUser.sessions} sessão
                            {todayUser.sessions === 1 ? "" : "ões"}
                          </div>
                        </td>
                        <td className="py-4 text-slate-700">
                          {usageSummary(todayUser)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="mt-8 grid gap-6 lg:grid-cols-3">
            <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6 lg:col-span-2">
              <h2 className="text-xl font-extrabold text-[#0B1F3A]">
                Acessos nos últimos {data.days} dias
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Pessoas diferentes por dia, a partir do registro de presença.
              </p>
              <div className="mt-6 flex h-48 items-end gap-1.5 overflow-x-auto pb-2">
                {data.series.map((day) => (
                  <div
                    key={day.date}
                    className="flex min-w-7 flex-1 flex-col items-center justify-end gap-2"
                    title={`${day.date}: ${day.users} pessoas, ${formatDuration(day.seconds)}`}
                  >
                    <span className="text-xs font-extrabold text-[#0B1F3A]">
                      {day.users || ""}
                    </span>
                    <div
                      className="w-full max-w-9 rounded-t-xl bg-green-500"
                      style={{
                        height: `${Math.max(4, (day.users / maxUsers) * 128)}px`,
                        opacity: day.users ? 1 : 0.18,
                      }}
                    />
                    <span className="text-[10px] font-bold text-slate-500">
                      {day.date.slice(8, 10)}/{day.date.slice(5, 7)}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
              <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#0B1F3A]">
                <Sparkles className="h-5 w-5 text-green-600" />
                Matérias em alta
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Perguntas, atividades e provas abertas no período.
              </p>
              {data.top_subjects.length === 0 ? (
                <p className="mt-5 text-slate-600">
                  Ainda sem matéria registrada no período.
                </p>
              ) : (
                <ol className="mt-5 space-y-3">
                  {data.top_subjects.map((item, index) => (
                    <li
                      key={`${item.subject}-${index}`}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="font-semibold text-slate-700">
                        {index + 1}. {item.subject}
                      </span>
                      <span className="rounded-full bg-green-50 px-2.5 py-1 text-xs font-extrabold text-green-800">
                        {item.count}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          <section className="mt-6 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
            <h2 className="text-xl font-extrabold text-[#0B1F3A]">
              Provas mais abertas
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Contagem a partir da implantação do painel.
            </p>
            {data.top_quizzes.length === 0 ? (
              <p className="mt-5 text-slate-600">
                Nenhuma prova aberta registrada ainda no período.
              </p>
            ) : (
              <div className="mt-5 grid gap-3 md:grid-cols-2">
                {data.top_quizzes.map((quiz) => (
                  <div
                    key={quiz.quiz_id}
                    className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100"
                  >
                    <div className="font-extrabold text-[#0B1F3A]">
                      {quiz.title}
                    </div>
                    <div className="mt-1 text-sm text-slate-600">
                      {quiz.course || "Curso não informado"} · {quiz.opens}{" "}
                      abertura{quiz.opens === 1 ? "" : "s"} · {quiz.users}{" "}
                      aluno{quiz.users === 1 ? "" : "s"}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <section className="mt-10">
        <div className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-green-700">
          <Crown className="h-4 w-4" />
          Assinantes
        </div>
        <h2 className="mt-2 text-2xl font-extrabold text-[#0B1F3A]">
          Novos assinantes e histórico
        </h2>
        <p className="mt-2 max-w-3xl text-slate-600">
          Cadastros por mês valem para todo o passado. Novos assinantes,
          renovações e receita vêm do registro de pagamentos, que começou na
          implantação: mês sem registro aparece como “—”, nunca como zero.
          {subscribers?.payments_started_at
            ? ` Primeiro pagamento registrado em ${formatDate(
                subscribers.payments_started_at
              )}.`
            : " Ainda nenhum pagamento registrado."}
        </p>

        {subscribersError && (
          <div className="mt-6 rounded-3xl bg-amber-50 p-5 font-semibold text-amber-900 ring-1 ring-amber-200">
            {subscribersError}
          </div>
        )}

        {subscribers && (
          <>
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <StatCard
                icon={<UserPlus className="h-5 w-5" />}
                label="Novos no mês"
                value={formatCount(
                  subscribers.current_month.new_subscribers
                )}
                detail={`+ ${formatCount(
                  subscribers.current_month.returning_subscribers
                )} voltaram a assinar`}
              />
              <StatCard
                icon={<Repeat className="h-5 w-5" />}
                label="Renovações no mês"
                value={formatCount(subscribers.current_month.renewals)}
                detail="pagaram com validade vigente"
              />
              <StatCard
                icon={<Users className="h-5 w-5" />}
                label="Cadastros no mês"
                value={formatCount(subscribers.current_month.signups)}
                detail="contas novas criadas"
              />
              <StatCard
                icon={<TrendingUp className="h-5 w-5" />}
                label="Conversão do mês"
                value={
                  subscribers.current_month.conversion_pct === null
                    ? "—"
                    : `${subscribers.current_month.conversion_pct.toLocaleString(
                        "pt-BR"
                      )}%`
                }
                detail={`${subscribers.current_month.conversion_subscribers} de ${subscribers.current_month.conversion_signups} cadastros já assinam`}
              />
              <StatCard
                icon={<Wallet className="h-5 w-5" />}
                label="Receita registrada no mês"
                value={formatMoney(subscribers.current_month.revenue_total)}
                detail={`Pix ${formatMoney(
                  subscribers.current_month.revenue_pix
                )} · Cartão ${formatMoney(
                  subscribers.current_month.revenue_card
                )}`}
              />
              <StatCard
                icon={<CalendarClock className="h-5 w-5" />}
                label="Vencendo em 7 dias"
                value={formatCount(subscribers.current_month.expiring_7_days)}
                detail="assinaturas perto do fim"
              />
            </div>

            <div className="mt-6 grid gap-6 lg:grid-cols-3">
              <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6 lg:col-span-2">
                <h3 className="text-xl font-extrabold text-[#0B1F3A]">
                  Novos assinantes por mês
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Novos mais quem voltou a assinar, pelo registro de
                  pagamentos.
                </p>
                <div className="mt-6 flex h-48 items-end gap-1.5 overflow-x-auto pb-2">
                  {subscribers.months.map((month) => {
                    const total =
                      month.new_subscribers === null
                        ? null
                        : month.new_subscribers +
                          (month.returning_subscribers || 0);
                    return (
                      <div
                        key={month.month}
                        className="flex min-w-9 flex-1 flex-col items-center justify-end gap-2"
                        title={
                          total === null
                            ? `${monthLabel(month.month)}: sem registro de pagamentos`
                            : `${monthLabel(month.month)}: ${total} novos e retornos${
                                month.payments_partial
                                  ? " (registro começou neste mês)"
                                  : ""
                              }`
                        }
                      >
                        <span className="text-xs font-extrabold text-[#0B1F3A]">
                          {total === null ? "—" : total || ""}
                        </span>
                        <div
                          className={`w-full max-w-10 rounded-t-xl ${
                            total === null ? "bg-slate-200" : "bg-green-500"
                          }`}
                          style={{
                            height: `${
                              total === null
                                ? 10
                                : Math.max(
                                    4,
                                    (total / maxNewSubscribers) * 128
                                  )
                            }px`,
                            opacity: total ? 1 : 0.35,
                          }}
                        />
                        <span className="text-[10px] font-bold text-slate-500">
                          {monthLabel(month.month)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
                <h3 className="text-xl font-extrabold text-[#0B1F3A]">
                  Vencendo nos próximos 7 dias
                </h3>
                {subscribers.expiring_7_days.length === 0 ? (
                  <p className="mt-4 text-slate-600">
                    Nenhuma assinatura vencendo nos próximos 7 dias.
                  </p>
                ) : (
                  <ul className="mt-4 space-y-3">
                    {subscribers.expiring_7_days.map((entry) => (
                      <li key={entry.user_id} className="text-sm">
                        <div className="font-extrabold text-[#0B1F3A]">
                          {entry.name}
                        </div>
                        <div className="text-slate-500">{entry.email}</div>
                        <div className="font-semibold text-slate-700">
                          Vence em {formatDate(entry.end_date)}
                          {entry.status === "canceled"
                            ? " · cancelamento já pedido"
                            : ""}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <section className="mt-6 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
              <h3 className="text-xl font-extrabold text-[#0B1F3A]">
                Quem assinou neste mês
              </h3>
              <p className="mt-1 text-sm text-slate-500">
                Novos, quem voltou a assinar e liberações manuais, pelo
                registro de pagamentos.
              </p>
              {subscribers.new_this_month.length === 0 ? (
                <p className="mt-5 text-slate-600">
                  Nenhum novo assinante registrado neste mês ainda.
                </p>
              ) : (
                <div className="mt-5 overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                        <th className="pb-3 pr-4">Aluno</th>
                        <th className="pb-3 pr-4">Tipo</th>
                        <th className="pb-3 pr-4">Pagamento</th>
                        <th className="pb-3 pr-4">Data</th>
                        <th className="pb-3">Validade até</th>
                      </tr>
                    </thead>
                    <tbody>
                      {subscribers.new_this_month.map((entry) => (
                        <tr
                          key={`${entry.user_id}-${entry.paid_at}`}
                          className="border-b border-slate-100 align-top last:border-0"
                        >
                          <td className="py-4 pr-4">
                            <div className="font-extrabold text-[#0B1F3A]">
                              {entry.name}
                            </div>
                            <div className="text-slate-500">{entry.email}</div>
                            <div className="text-xs font-bold uppercase text-slate-400">
                              {entry.plan}
                            </div>
                          </td>
                          <td className="py-4 pr-4 font-semibold text-slate-700">
                            {KIND_LABELS[entry.kind] || entry.kind}
                          </td>
                          <td className="py-4 pr-4 font-semibold text-slate-700">
                            {METHOD_LABELS[entry.method] || entry.method}
                            {entry.amount !== null
                              ? ` · ${formatMoney(entry.amount)}`
                              : ""}
                          </td>
                          <td className="py-4 pr-4 font-semibold text-slate-700">
                            {formatDate(entry.paid_at)}
                          </td>
                          <td className="py-4 font-semibold text-slate-700">
                            {entry.end_date
                              ? formatDate(entry.end_date)
                              : "sem data de fim"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="mt-6 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
              <h3 className="text-xl font-extrabold text-[#0B1F3A]">
                Histórico mês a mês
              </h3>
              <p className="mt-1 text-sm text-slate-500">
                Últimos {subscribers.months_count} meses. “—” é mês sem
                registro, não é zero.
              </p>
              <div className="mt-5 overflow-x-auto">
                <table className="w-full min-w-[920px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                      <th className="pb-3 pr-4">Mês</th>
                      <th className="pb-3 pr-4">Cadastros</th>
                      <th className="pb-3 pr-4">Novos</th>
                      <th className="pb-3 pr-4">Voltaram</th>
                      <th className="pb-3 pr-4">Renovações</th>
                      <th className="pb-3 pr-4">Receita registrada</th>
                      <th className="pb-3 pr-4">Validades terminadas</th>
                      <th className="pb-3">Ativos no fim do mês</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...subscribers.months].reverse().map((month) => (
                      <tr
                        key={month.month}
                        className="border-b border-slate-100 last:border-0"
                      >
                        <td className="py-3 pr-4 font-extrabold text-[#0B1F3A]">
                          {monthLabel(month.month)}
                          {month.is_current_month ? " (atual)" : ""}
                          {month.payments_partial
                            ? " · registro parcial"
                            : ""}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-slate-700">
                          {formatCount(month.signups)}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-slate-700">
                          {formatCount(month.new_subscribers)}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-slate-700">
                          {formatCount(month.returning_subscribers)}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-slate-700">
                          {formatCount(month.renewals)}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-slate-700">
                          {formatMoney(month.revenue_total)}
                          {month.revenue_total !== null && (
                            <span className="block text-xs text-slate-500">
                              Pix {formatMoney(month.revenue_pix)} · Cartão{" "}
                              {formatMoney(month.revenue_card)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-slate-700">
                          {formatCount(month.ended_validities)}
                        </td>
                        <td className="py-3 font-semibold text-slate-700">
                          {formatCount(month.active_at_month_end)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-5 space-y-1 text-sm text-slate-500">
                <p>
                  Receita é só pagamento registrado no site, Pix e cartão,
                  sem taxas das plataformas.
                </p>
                <p>
                  Validades terminadas usa a validade atual de cada perfil:
                  quem terminou e renovou depois já tem validade nova, então
                  é um mínimo, não o total de saídas.
                </p>
                <p>
                  Ativos no fim do mês só existe da implantação do registro
                  de estado em diante
                  {subscribers.state_started_at
                    ? ` (${formatDate(subscribers.state_started_at)})`
                    : ""}
                  . No mês atual é a contagem de agora.
                </p>
              </div>
            </section>
          </>
        )}
      </section>
    </div>
  );
}
