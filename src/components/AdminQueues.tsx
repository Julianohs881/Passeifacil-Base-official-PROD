import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  LifeBuoy,
  MessageCircleQuestion,
  Sparkles,
} from "lucide-react";
import {
  AI_DAILY_CALLS_LIMIT,
  AI_DAILY_COST_LIMIT_USD,
  fetchDisputeQueue,
  fetchOwnerAiCost,
  fetchSupportQueue,
  resolveQuestionDispute,
  resolveSupportRequest,
  type DisputeQueue,
  type OwnerAiCost,
  type SupportQueue,
} from "@/lib/suporteRevisao";

// Painéis do Admin: suporte do aluno, fila de revisão das
// questões discordadas na Duda e custo de IA do dono. Cada um
// carrega sozinho e, se a migration ainda não foi aplicada neste
// ambiente, mostra aviso curto sem quebrar o resto do painel.

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

function friendlyError(err: unknown, label: string): string {
  const message = err instanceof Error ? err.message : "";
  if (/could not find the function|function .* does not exist/i.test(message)) {
    return `${label} ainda não foi aplicado neste ambiente (migration pendente).`;
  }
  return message || `Não deu para carregar ${label.toLowerCase()}.`;
}

const CATEGORY_LABELS: Record<string, string> = {
  conta: "Conta",
  pagamento: "Pagamento",
  outro: "Outro",
};

export function SupportQueuePanel() {
  const [data, setData] = useState<SupportQueue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await fetchSupportQueue());
      setError(null);
    } catch (err) {
      setError(friendlyError(err, "O suporte"));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const resolve = async (id: string) => {
    setResolving(id);
    try {
      await resolveSupportRequest(id);
      await load();
    } catch (err) {
      setError(friendlyError(err, "O suporte"));
    } finally {
      setResolving(null);
    }
  };

  return (
    <section className="mt-6 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
      <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#0B1F3A]">
        <LifeBuoy className="h-5 w-5 text-green-600" />
        Suporte do aluno{" "}
        {data && <span className="text-green-700">({data.open_count} aberto{data.open_count === 1 ? "" : "s"})</span>}
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        Pedidos de ajuda com conta e pagamento, mais recentes primeiro.
        Responda no e-mail do aluno e marque resolvido.
      </p>
      {error && (
        <div className="mt-4 rounded-2xl bg-amber-50 p-4 font-semibold text-amber-900 ring-1 ring-amber-200">
          {error}
        </div>
      )}
      {data && data.requests.length === 0 && (
        <p className="mt-4 rounded-2xl bg-slate-50 p-4 text-slate-600">
          Nenhum pedido aberto. Quando um aluno pedir ajuda, aparece aqui.
        </p>
      )}
      {data && data.requests.length > 0 && (
        <ul className="mt-4 space-y-3">
          {data.requests.map((request) => (
            <li
              key={request.id}
              className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="text-sm">
                  <span className="font-extrabold text-[#0B1F3A]">
                    {request.name || "Aluno"}
                  </span>{" "}
                  <span className="text-slate-500">{request.email}</span>
                  <div className="font-semibold text-slate-600">
                    {CATEGORY_LABELS[request.category] || request.category} ·{" "}
                    {formatDateTime(request.created_at)}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={resolving === request.id}
                  onClick={() => void resolve(request.id)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-green-600 px-3.5 py-1.5 text-sm font-extrabold text-white transition-colors hover:bg-green-700 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {resolving === request.id ? "Resolvendo..." : "Resolvido"}
                </button>
              </div>
              <p className="mt-2 whitespace-pre-line text-sm font-semibold text-slate-700">
                {request.message}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const LETTERS = ["A", "B", "C", "D", "E", "F"];

export function DisputeQueuePanel() {
  const [data, setData] = useState<DisputeQueue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await fetchDisputeQueue());
      setError(null);
    } catch (err) {
      setError(friendlyError(err, "A fila de revisão"));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const resolve = async (id: string) => {
    setResolving(id);
    try {
      await resolveQuestionDispute(id);
      await load();
    } catch (err) {
      setError(friendlyError(err, "A fila de revisão"));
    } finally {
      setResolving(null);
    }
  };

  return (
    <section className="mt-6 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
      <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#0B1F3A]">
        <MessageCircleQuestion className="h-5 w-5 text-green-600" />
        Questões discordadas na Duda{" "}
        {data && (
          <span className="text-green-700">
            ({data.pending_count} pendente{data.pending_count === 1 ? "" : "s"})
          </span>
        )}
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        Aluno tocou em "Não concordo, mandar pra Perguntas". Confira o
        gabarito e marque resolvida. Nada é publicado sozinho por aqui: a
        pergunta na Comunidade só sai se o aluno confirmar lá.
      </p>
      {error && (
        <div className="mt-4 rounded-2xl bg-amber-50 p-4 font-semibold text-amber-900 ring-1 ring-amber-200">
          {error}
        </div>
      )}
      {data && data.disputes.length === 0 && (
        <p className="mt-4 rounded-2xl bg-slate-50 p-4 text-slate-600">
          Nenhuma discordância pendente.
        </p>
      )}
      {data && data.disputes.length > 0 && (
        <ul className="mt-4 space-y-3">
          {data.disputes.map((dispute) => (
            <li
              key={dispute.id}
              className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="text-sm">
                  <span className="font-extrabold text-[#0B1F3A]">
                    {dispute.student_name}
                  </span>{" "}
                  <span className="text-slate-500">{dispute.student_email}</span>
                  <div className="font-semibold text-slate-600">
                    {[dispute.subject, dispute.quiz_title]
                      .filter(Boolean)
                      .join(" · ") || "sem matéria"}{" "}
                    · {formatDateTime(dispute.created_at)}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={resolving === dispute.id}
                  onClick={() => void resolve(dispute.id)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-green-600 px-3.5 py-1.5 text-sm font-extrabold text-white transition-colors hover:bg-green-700 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {resolving === dispute.id ? "Resolvendo..." : "Resolvida"}
                </button>
              </div>
              {dispute.statement && (
                <p className="mt-2 whitespace-pre-line text-sm font-semibold text-slate-700">
                  {dispute.statement}
                </p>
              )}
              {dispute.options.length > 0 && (
                <ul className="mt-2 space-y-1 text-sm font-semibold text-slate-600">
                  {dispute.options.map((option, index) => (
                    <li key={index}>
                      {LETTERS[index] || index + 1}) {option}
                      {index === dispute.correct_index ? " · gabarito" : ""}
                      {index === dispute.selected_index
                        ? " · marcada pelo aluno"
                        : ""}
                    </li>
                  ))}
                </ul>
              )}
              {dispute.doubt && (
                <p className="mt-2 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-100">
                  Dúvida do aluno: {dispute.doubt}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const SOURCE_LABELS: Record<string, string> = {
  duda: "Duda",
  geracao: "Geração de questões",
};

function formatUsd(value: number): string {
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

export function AiCostPanel() {
  const [data, setData] = useState<OwnerAiCost | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchOwnerAiCost(14)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (!cancelled) setError(friendlyError(err, "O custo de IA"));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const today = data?.today;
  const overCost = Boolean(
    today && today.cost_usd > AI_DAILY_COST_LIMIT_USD
  );
  const overCalls = Boolean(today && today.calls > AI_DAILY_CALLS_LIMIT);
  const noPrice = Boolean(today && today.tokens > 0 && today.cost_usd === 0);

  return (
    <section className="mt-6 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
      <h2 className="flex items-center gap-2 text-xl font-extrabold text-[#0B1F3A]">
        <Sparkles className="h-5 w-5 text-green-600" />
        Custo de IA
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        Chamadas da Duda e da geração de questões por dia, com tokens e
        custo estimado. Limite diário do aviso:{" "}
        {formatUsd(AI_DAILY_COST_LIMIT_USD)} ou{" "}
        {AI_DAILY_CALLS_LIMIT.toLocaleString("pt-BR")} chamadas
        (configurável nas variáveis do site). Só você vê isto.
      </p>
      {error && (
        <div className="mt-4 rounded-2xl bg-amber-50 p-4 font-semibold text-amber-900 ring-1 ring-amber-200">
          {error}
        </div>
      )}
      {today && (overCost || overCalls) && (
        <div className="mt-4 flex items-start gap-2 rounded-2xl bg-red-50 p-4 font-extrabold text-red-800 ring-1 ring-red-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>
            IA passou do limite de hoje: {today.calls.toLocaleString("pt-BR")}{" "}
            chamadas e {formatUsd(today.cost_usd)} estimados. Vale conferir
            se é uso de aluno mesmo ou abuso.
          </span>
        </div>
      )}
      {today && (
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
            <div className="text-sm font-bold text-slate-500">Hoje, chamadas</div>
            <div className="mt-1 text-2xl font-extrabold text-[#0B1F3A]">
              {today.calls.toLocaleString("pt-BR")}
            </div>
          </div>
          <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
            <div className="text-sm font-bold text-slate-500">Hoje, custo estimado</div>
            <div className="mt-1 text-2xl font-extrabold text-[#0B1F3A]">
              {formatUsd(today.cost_usd)}
            </div>
          </div>
          <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
            <div className="text-sm font-bold text-slate-500">Hoje, tokens</div>
            <div className="mt-1 text-2xl font-extrabold text-[#0B1F3A]">
              {today.tokens.toLocaleString("pt-BR")}
            </div>
          </div>
          <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
            <div className="text-sm font-bold text-slate-500">Duda do cache hoje</div>
            <div className="mt-1 text-2xl font-extrabold text-[#0B1F3A]">
              {today.cached_calls.toLocaleString("pt-BR")}
            </div>
            <div className="text-sm text-slate-500">sem gastar token</div>
          </div>
        </div>
      )}
      {noPrice && (
        <p className="mt-3 text-sm font-semibold text-amber-800">
          Custo em US$ 0 porque o preço por token ainda não foi configurado
          no servidor (AI_COST_INPUT_USD_PER_1M_TOKENS e
          AI_COST_OUTPUT_USD_PER_1M_TOKENS). Chamadas e tokens já estão
          sendo registrados.
        </p>
      )}
      {data && data.days.length === 0 && !error && (
        <p className="mt-4 rounded-2xl bg-slate-50 p-4 text-slate-600">
          Nenhuma chamada de IA registrada ainda. O registro começa quando a
          Duda ou a geração forem usadas depois desta atualização.
        </p>
      )}
      {data && data.days.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <th className="pb-3 pr-4">Dia</th>
                <th className="pb-3 pr-4">Uso</th>
                <th className="pb-3 pr-4">Chamadas</th>
                <th className="pb-3 pr-4">Tokens</th>
                <th className="pb-3">Custo estimado</th>
              </tr>
            </thead>
            <tbody>
              {data.days.map((day) => (
                <tr
                  key={`${day.day}-${day.source}`}
                  className="border-b border-slate-100 last:border-0"
                >
                  <td className="py-3 pr-4 font-semibold text-slate-700">
                    {new Intl.DateTimeFormat("pt-BR", {
                      day: "2-digit",
                      month: "2-digit",
                      timeZone: "America/Sao_Paulo",
                    }).format(new Date(`${day.day}T12:00:00`))}
                  </td>
                  <td className="py-3 pr-4 font-semibold text-slate-700">
                    {SOURCE_LABELS[day.source] || day.source}
                    {day.cached_calls
                      ? ` · ${day.cached_calls} do cache`
                      : ""}
                  </td>
                  <td className="py-3 pr-4 font-semibold text-slate-700">
                    {day.calls.toLocaleString("pt-BR")}
                  </td>
                  <td className="py-3 pr-4 font-semibold text-slate-700">
                    {day.tokens.toLocaleString("pt-BR")}
                  </td>
                  <td className="py-3 font-semibold text-slate-700">
                    {formatUsd(day.cost_usd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
