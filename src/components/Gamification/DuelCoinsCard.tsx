import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  fetchCoinStatement,
  fetchDuelCoinState,
  fetchMyCoins,
  type CoinStatementRow,
  type CoinWallet,
  type DuelCoinState,
} from "@/lib/gamification";

/**
 * Moedas do duelo: saldo separado dos pontos da Comunidade.
 * Ponto vale acesso; moeda é só para brincar no duelo, não vira
 * dinheiro, não compra acesso e não troca por ponto. Assinante
 * ganha 200 moedas por período, entrada do jogador é 20 e o pote
 * de 40 vai para o vencedor. Espectador só palpita grátis nos
 * primeiros 30s e, se acertar, ganha moeda grátis com limite
 * diário. Sem a migration, o card some.
 */
export default function DuelCoinsCard() {
  const [wallet, setWallet] = useState<CoinWallet | null>(null);
  const [statement, setStatement] = useState<CoinStatementRow[]>([]);
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetchMyCoins().then((w) => { if (!cancelled && w) setWallet(w); });
      fetchCoinStatement(20).then((rows) => { if (!cancelled) setStatement(rows); });
    };
    load();
    const timer = window.setInterval(load, 15000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  if (!wallet) return null;
  const held = wallet.held_entry_coins;

  // Saldo compacto em 1 linha; extrato e regras só atrás de um toque.
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-extrabold text-[#0B1F3A]">
          🪙 {wallet.balance} moedas
          <span className="font-semibold text-slate-500">
            {" "}· entrada {wallet.entry_coins} · pote de {wallet.entry_coins * 2} por duelo
            {held > 0
              ? ` · 🔒 ${held} travadas em ${Math.max(1, Math.round(held / wallet.entry_coins))} duelo${held > wallet.entry_coins ? "s" : ""}`
              : ""}
          </span>
        </p>
        <Button size="sm" variant="outline" className="h-7 shrink-0 bg-white font-bold"
                aria-expanded={showDetails}
                onClick={() => setShowDetails((v) => !v)}>
          {showDetails ? "Fechar" : "Extrato e regras"}
        </Button>
      </div>
      {wallet.balance < wallet.entry_coins && (
        <p className="mt-2 rounded-xl bg-amber-100 px-3 py-2 text-sm font-bold text-amber-900">
          Você precisa de {wallet.entry_coins} moedas para entrar num duelo.
          {wallet.is_subscriber
            ? ` Vença um pote ou acerte um palpite grátis na arquibancada (${wallet.guess_reward_coins} moedas por acerto, até ${wallet.guess_daily_reward_cap}/dia).`
            : ` Assinando, entram ${wallet.subscription_coins} moedas na hora.`}
        </p>
      )}
      {showDetails && (
        <div className="mt-3 border-t border-amber-200 pt-3">
          <p className="text-xs font-semibold text-slate-600">
            Assinante ganha {wallet.subscription_coins} moedas por período. Entrada de{" "}
            {wallet.entry_coins} de cada jogador, pote de {wallet.entry_coins * 2} para o
            vencedor (empate nos acertos decide no tempo). Moeda não vira dinheiro, não
            compra acesso e não troca por ponto. Espectador palpita grátis nos primeiros
            30s e ganha {wallet.guess_reward_coins} moedas se acertar.
            {" "}🏆 {wallet.pot_wins} pote{wallet.pot_wins === 1 ? "" : "s"} ganho{wallet.pot_wins === 1 ? "" : "s"}
            {" · "}🎯 {wallet.guesses_won} palpite{wallet.guesses_won === 1 ? "" : "s"} certo{wallet.guesses_won === 1 ? "" : "s"}.
          </p>
          <p className="mt-3 text-sm font-extrabold text-[#0B1F3A]">🧾 Extrato</p>
          {statement.length === 0 ? (
            <p className="mt-1 text-sm text-slate-500">Nenhum movimento ainda.</p>
          ) : (
            <ul className="mt-2 max-h-56 space-y-1.5 overflow-auto pr-1">
              {statement.map((row) => (
                <li key={row.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-1.5 text-sm shadow-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-slate-700">
                      {row.description || row.kind}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-400">
                      {new Date(row.created_at).toLocaleString("pt-BR", {
                        day: "2-digit", month: "2-digit",
                        hour: "2-digit", minute: "2-digit",
                      })} · saldo {row.balance_after}
                    </span>
                  </span>
                  <span className={`shrink-0 font-black ${row.amount > 0 ? "text-green-600" : "text-red-500"}`}>
                    {row.amount > 0 ? "+" : ""}{row.amount} 🪙
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Selo do pote dentro do duelo: entrada, pote e meu resultado em
 * moedas. Polling leve para o pote fechar quando o amigo aceitar e
 * o prêmio aparecer quando o duelo terminar.
 */
export function DuelCoinPot({ duelId }: { duelId: string }) {
  const [state, setState] = useState<DuelCoinState | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchDuelCoinState(duelId).then((row) => {
        if (!cancelled && row) setState(row);
      });
    load();
    const timer = window.setInterval(load, 3000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [duelId]);

  if (!state || state.entry_coins <= 0) return null;

  const mine = state.my_entry_status;
  const text =
    mine === "won"
      ? `🪙 Você levou o pote de ${state.my_entry_payout} moedas!`
      : mine === "lost"
        ? `🪙 Seu amigo levou o pote de ${state.pot_coins} moedas.`
        : mine === "refunded"
          ? `↩️ Entrada devolvida: suas ${state.entry_coins} moedas voltaram.`
          : state.pot_coins >= state.entry_coins * 2
            ? `🪙 Pote de ${state.pot_coins} moedas: ${state.entry_coins} de cada jogador. Vencedor leva tudo, empate nos acertos decide no tempo.`
            : `🪙 Entrada de ${state.entry_coins} moedas por jogador · pote de ${state.entry_coins * 2} quando o amigo aceitar.`;

  return (
    <p className="mx-auto mt-3 w-fit max-w-full rounded-full bg-amber-100 px-4 py-1.5 text-center text-sm font-extrabold text-amber-900">
      {text}
      {mine === "held" && <> · seu saldo livre: {state.balance} 🪙</>}
    </p>
  );
}
