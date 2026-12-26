import PasseiCoin from "@/components/Gamification/PasseiCoin";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  fetchDuelCoinState,
  placeDuelCoinGuess,
  type DuelBetSide,
  type DuelCoinState,
} from "@/lib/gamification";

/**
 * Palpite grátis do espectador, só na arquibancada e só nos
 * primeiros 30 segundos do duelo. Não aposta nem trava moeda:
 * acertou, ganha moeda grátis (limite diário no servidor).
 * Jogador não palpita no próprio duelo; a entrada dele (20 moedas)
 * já está no pote. Sem a migration aplicada, o card não aparece.
 */
export default function DuelBetCard({
  duelId,
  creatorName,
  opponentName,
}: {
  duelId: string;
  creatorName: string;
  opponentName: string;
}) {
  const [state, setState] = useState<DuelCoinState | null>(null);
  const [side, setSide] = useState<DuelBetSide | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchDuelCoinState(duelId).then((row) => {
        if (cancelled || !row) return;
        setState(row);
      });
    load();
    const timer = window.setInterval(load, 3000);
    return () => { cancelled = true; window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duelId]);

  if (!state) return null;

  const nameFor = (s: DuelBetSide) => (s === "creator" ? creatorName : opponentName);
  const guessesFor = (s: DuelBetSide) =>
    s === "creator" ? state.creator_guesses : state.opponent_guesses;
  const totalGuesses = state.creator_guesses + state.opponent_guesses;
  const creatorPct = totalGuesses > 0
    ? Math.round((state.creator_guesses / totalGuesses) * 100)
    : 50;
  const guessDisabled = !state.guessing_open || Boolean(state.my_side);
  const closesIn = state.closes_at
    ? Math.max(0, Math.ceil((new Date(state.closes_at).getTime() - nowMs) / 1000))
    : null;

  const submit = async () => {
    if (!side || sending) return;
    setSending(true);
    setError(null);
    const result = await placeDuelCoinGuess(duelId, side);
    setSending(false);
    if (result.error) {
      setError(result.error);
      setConfirming(false);
      const fresh = await fetchDuelCoinState(duelId);
      if (fresh) setState(fresh);
      return;
    }
    if (result.state) setState(result.state);
    setConfirming(false);
  };

  const myResult = (() => {
    if (!state.my_side) return null;
    const who = nameFor(state.my_side);
    if (state.my_status === "open") {
      return `🎯 Palpite em ${who}. Acertou, ganhou ${state.guess_reward_coins} moedas.`;
    }
    if (state.my_status === "won") {
      return state.my_payout && state.my_payout > 0
        ? `🎉 Acertou! Ganhou ${state.my_payout} moedas.`
        : "🎉 Acertou! Teto de moedas de hoje já batido.";
    }
    if (state.my_status === "lost") {
      return `🩹 Não foi dessa vez. Não perdeu nada.`;
    }
    return "↩️ Palpite cancelado. Não perdeu nada.";
  })();

  const sideButton = (s: DuelBetSide) => (
    <button
      key={s}
      type="button"
      disabled={guessDisabled}
      onClick={() => { setSide(s); setConfirming(false); setError(null); }}
      className={`min-w-0 flex-1 rounded-2xl border-2 px-3 py-3 text-left transition ${
        guessDisabled
          ? "cursor-not-allowed border-slate-200 bg-slate-50 opacity-60 grayscale-[35%]"
          : "active:scale-[0.98]"
      } ${
        !guessDisabled && side === s
          ? s === "creator"
            ? "border-green-600 bg-green-50 shadow-sm"
            : "border-orange-500 bg-orange-50 shadow-sm"
          : !guessDisabled
            ? "border-slate-200 bg-white hover:border-slate-300"
            : ""
      } ${state.my_side === s ? "ring-2 ring-amber-400" : ""}`}
      aria-pressed={side === s || state.my_side === s}
      aria-disabled={guessDisabled}
    >
      <span className="block truncate font-black text-[#0B1F3A]">
        {s === "creator" ? "🟢" : "🟠"} {nameFor(s)}
      </span>
      <span className="mt-0.5 block text-xs font-semibold text-slate-500">
        {guessesFor(s)} palpite{guessesFor(s) === 1 ? "" : "s"}
      </span>
      {!state.guessing_open || state.my_side ? (
        <span className="mt-0.5 block text-xs font-bold text-slate-400">
          {state.my_side === s ? "🎯 seu palpite" : "🔒 palpite fechado"}
        </span>
      ) : null}
    </button>
  );

  const potCoins = state.entry_coins > 0 ? state.entry_coins * 2 : state.pot_coins;

  return (
    <div className="rounded-3xl border-2 border-[#E5E5E5] border-b-4 bg-white p-4 shadow-sm sm:p-5">
      <p className="text-center text-xl font-black lowercase text-[#58CC02]">
        palpite grátis
      </p>
      <p className="mt-1 text-center text-sm font-semibold text-slate-600">
        Escolha quem ganha nos primeiros {state.guess_window_seconds}s. Acertou, ganhou {state.guess_reward_coins} moedas.
      </p>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs font-extrabold text-slate-500">
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-2.5 py-1">
          Saldo {state.balance} <PasseiCoin className="h-[1.15em] w-[1.15em]" />
        </span>
        <span className="rounded-full bg-slate-50 px-2.5 py-1">
          Palpites hoje {state.daily_guesses}/{state.guess_daily_limit}
        </span>
        {potCoins > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">
            Pote {potCoins} <PasseiCoin className="h-[1.15em] w-[1.15em]" />
          </span>
        )}
      </div>
      {state.guessing_open && !state.my_side && closesIn !== null && closesIn > 0 && (
        <p className="mx-auto mt-3 w-fit animate-pulse rounded-full bg-[#58CC02] px-3 py-1 text-xs font-black text-white shadow">
          Fecha em {closesIn}s
        </p>
      )}
      <div
        className="mt-4"
        aria-label={`Palpites: ${creatorName} ${state.creator_guesses}, ${opponentName} ${state.opponent_guesses}`}
      >
        <div className={`flex h-3 overflow-hidden rounded-full bg-slate-200 ${guessDisabled ? "opacity-60" : ""}`}>
          <div className="h-full bg-[#58CC02] transition-all duration-500" style={{ width: `${creatorPct}%` }} />
          <div className="h-full bg-orange-400 transition-all duration-500" style={{ width: `${100 - creatorPct}%` }} />
        </div>
        <div className="mt-1 flex justify-between gap-2 text-[11px] font-extrabold text-slate-500">
          <span className="min-w-0 truncate">🟢 {creatorName} · {totalGuesses > 0 ? `${creatorPct}%` : "0"}</span>
          <span className="min-w-0 truncate text-right">{totalGuesses > 0 ? `${100 - creatorPct}%` : "0"} · {opponentName} 🟠</span>
        </div>
      </div>

      <div className="mt-3 flex gap-3">
        {sideButton("creator")}
        {sideButton("opponent")}
      </div>

      {myResult && (
        <p className="mt-3 rounded-2xl bg-[#D7FFB8]/60 px-4 py-2.5 text-center text-sm font-extrabold text-slate-700">
          {myResult}
        </p>
      )}

      {state.guessing_open && !state.my_side && (
        !confirming ? (
          <Button
            onClick={() => {
              if (!side) { setError("Escolha quem você acha que ganha primeiro"); return; }
              setError(null);
              setConfirming(true);
            }}
            className="mt-3 w-full bg-[#58CC02] font-black uppercase text-white shadow-[0_4px_0_#46A302] hover:bg-[#61E002]"
          >
            Palpitar{side ? ` em ${nameFor(side)}` : ""}
          </Button>
        ) : (
          <div className="mt-3 rounded-2xl border-2 border-[#E5E5E5] bg-white p-3 text-center">
            <p className="text-sm font-bold text-slate-700">
              Confirmar palpite em {side ? nameFor(side) : ""}?
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                onClick={() => setConfirming(false)}
                disabled={sending}
                className="font-bold"
              >
                Voltar
              </Button>
              <Button
                onClick={submit}
                disabled={sending}
                className="bg-[#58CC02] font-black uppercase text-white shadow-[0_4px_0_#46A302] hover:bg-[#61E002]"
              >
                {sending ? "Registrando..." : "Confirmar"}
              </Button>
            </div>
          </div>
        )
      )}

      {!state.guessing_open && !state.my_side && state.reason && (
        <p className="mt-3 text-center text-sm font-semibold text-slate-500">
          {state.reason}
        </p>
      )}

      {error && (
        <p className="mt-3 rounded-2xl bg-red-50 px-4 py-2 text-center text-sm font-bold text-red-700">
          {error}
        </p>
      )}

      <details className="mt-3 text-center">
        <summary className="cursor-pointer text-xs font-extrabold text-slate-400">
          Como funciona
        </summary>
        <p className="mt-2 text-[11px] font-semibold leading-relaxed text-slate-400">
          Palpite grátis, sem apostar moeda. Só espectador, nos primeiros{" "}
          {state.guess_window_seconds} segundos. Jogador não palpita no
          próprio duelo. Máx. {state.guess_daily_limit} palpites e{" "}
          {state.guess_daily_reward_cap} moedas grátis por dia. Errou, não
          perde nada. Moeda não vira dinheiro nem ponto de acesso.
          {state.entry_coins > 0 &&
            ` Pote: ${state.entry_coins} moedas de entrada de cada jogador, vencedor leva ${potCoins}.`}
        </p>
      </details>
    </div>
  );
}
