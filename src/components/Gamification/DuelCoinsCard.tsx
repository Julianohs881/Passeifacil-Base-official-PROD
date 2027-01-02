import PasseiCoin from "@/components/Gamification/PasseiCoin";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  fetchCoinStatement,
  fetchDuelCoinState,
  fetchDuelTrialState,
  fetchMyCoins,
  type CoinStatementRow,
  type CoinWallet,
  type DuelCoinState,
} from "@/lib/gamification";

/**
 * Moedas do duelo: saldo separado dos pontos da Comunidade.
 * Ponto vale acesso; moeda é só para brincar no duelo, não vira
 * dinheiro, não compra acesso e não troca por ponto. Duelo de
 * quiz de usuário não cobra entrada. Assinante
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
    const load = async () => {
      // Atualiza o estado Premium antes de ler saldo/extrato.
      await fetchDuelTrialState();
      const [w, rows] = await Promise.all([
        fetchMyCoins(),
        fetchCoinStatement(20),
      ]);
      if (!cancelled && w) setWallet(w);
      if (!cancelled) setStatement(rows);
    };
    load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  if (!wallet) return null;
  const held = wallet.held_entry_coins;

  // Caixa de moedas escondida: só um link discreto "Ver moedas".
  // Saldo, extrato e regras só aparecem depois do clique.
  if (!showDetails) {
    return (
      <div className="flex justify-center">
        <button type="button" aria-expanded={false}
                onClick={() => setShowDetails(true)}
                className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-bold text-[#999] hover:text-[#1899d6]">
          <PasseiCoin className="h-4 w-4" /> Ver moedas
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-[20px] border-2 border-[#e5e5e5] bg-white px-3 py-2 shadow-[0_4px_0_#ffc800]">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 pf-type-card-title truncate text-sm text-[#4b4b4b]">
          <PasseiCoin animated className="h-7 w-7" /> {wallet.balance} moedas
          {held > 0 && (
            <span className="font-semibold text-slate-500">
              {" "}· 🔒 {held} travadas em {Math.max(1, Math.round(held / wallet.entry_coins))} duelo{held > wallet.entry_coins ? "s" : ""}
            </span>
          )}
        </p>
        <Button size="sm" variant="outline" className="pf-type-button h-8 shrink-0 rounded-xl border-2 border-[#e5e5e5] bg-white px-3 text-[11px] text-[#1899d6] shadow-[0_3px_0_#e5e5e5] active:translate-y-0.5 active:shadow-none"
                aria-expanded={showDetails}
                onClick={() => setShowDetails(false)}>
          Fechar
        </Button>
      </div>
      {wallet.balance < wallet.entry_coins && (
        <p className="mt-2 rounded-xl bg-amber-100 px-3 py-2 text-sm font-bold text-amber-900">
          Você precisa de {wallet.entry_coins} moedas para entrar num duelo.
          {wallet.is_subscriber
            ? ` Vença um pote ou acerte um palpite grátis na arquibancada (${wallet.guess_reward_coins} moedas por acerto, até ${wallet.guess_daily_reward_cap}/dia).`
            : ` Duelo de quiz de usuário não cobra entrada. Acerte um palpite grátis na arquibancada para ganhar moedas.`}
        </p>
      )}
      {showDetails && (
        <div className="mt-3 border-t-2 border-[#f0f0f0] pt-3">
          <p className="text-xs font-semibold text-slate-600">
            Duelo de quiz de usuário não cobra entrada. Duelo da comunidade é Premium.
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
                    className="flex items-center justify-between gap-2 rounded-xl border-2 border-[#f0f0f0] bg-white px-3 py-1.5 text-sm">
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
                    {row.amount > 0 ? "+" : ""}{row.amount} <PasseiCoin className="h-[1.15em] w-[1.15em]" />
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
  // Depois de liquidar, pot_coins do servidor só soma held+won e
  // cai para 20; o pote de verdade é entrada dos dois jogadores.
  const fullPot = Math.max(state.pot_coins, state.entry_coins * 2);
  const text =
    mine === "won"
      ? `Você levou o pote de ${fullPot} moedas!`
      : mine === "lost"
        ? `Seu amigo levou o pote de ${fullPot} moedas.`
        : mine === "refunded"
          ? `↩️ Entrada devolvida: suas ${state.entry_coins} moedas voltaram.`
          : state.pot_coins >= state.entry_coins * 2
            ? `Pote de ${state.pot_coins} moedas · vencedor leva tudo`
            : `Entrada de ${state.entry_coins} moedas · pote de ${state.entry_coins * 2}`;

  return (
    <p className="mx-auto mt-3 w-fit max-w-full rounded-full border-2 border-[#ffe28a] bg-[#fff8db] px-4 py-1.5 text-center text-sm font-extrabold text-[#8a6d00] shadow-[0_3px_0_#ffe28a]">
      <PasseiCoin animated className="mr-1.5 h-6 w-6" />{text}
      {mine === "held" && <> · saldo: {state.balance} <PasseiCoin className="h-[1.15em] w-[1.15em]" /></>}
    </p>
  );
}
