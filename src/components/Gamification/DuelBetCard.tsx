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
      return `🎯 Palpite grátis registrado em ${who}. Se acertar, você ganha ${state.guess_reward_coins} moedas grátis.`;
    }
    if (state.my_status === "won") {
      return state.my_payout && state.my_payout > 0
        ? `🎉 Você acertou o palpite e ganhou ${state.my_payout} moedas grátis!`
        : "🎉 Você acertou o palpite! Hoje o teto de moedas grátis já foi batido, então não entrou moeda nova.";
    }
    if (state.my_status === "lost") {
      return `🩹 Você palpitou em ${who} e não foi dessa vez. Não perdeu moeda nenhuma, palpite é grátis.`;
    }
    return "↩️ Palpite cancelado sem prêmio. Você não perdeu moeda nenhuma.";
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
        {guessesFor(s)} palpite{guessesFor(s) === 1 ? "" : "s"} da torcida
      </span>
      {state.guessing_open && !state.my_side ? (
        <span className="mt-0.5 block text-xs font-bold text-slate-600">
          Acertou, ganhou {state.guess_reward_coins} moedas grátis
        </span>
      ) : (
        <span className="mt-0.5 block text-xs font-bold text-slate-400">
          {state.my_side === s ? "🎯 seu palpite" : "🔒 palpite fechado"}
        </span>
      )}
    </button>
  );

  return (
    <div className="rounded-2xl border border-amber-200 bg-gradient-to-b from-amber-50 to-white p-5 shadow-sm">
      <p className="text-center font-extrabold text-[#0B1F3A]">
        🎯 Palpite grátis da arquibancada
      </p>
      <p className="mt-1 text-center text-xs font-semibold text-slate-600">
        Você não aposta moeda nenhuma. Só escolhe quem ganha nos
        primeiros {state.guess_window_seconds} segundos. Acertou,
        ganhou {state.guess_reward_coins} moedas grátis.
      </p>
      <p className="mt-2 text-center text-sm font-bold text-slate-700">
        Seu saldo: {state.balance} 🪙
        {state.held_coins > 0 && ` · ${state.held_coins} travadas em duelos`}
        {` · Palpites hoje: ${state.daily_guesses}/${state.guess_daily_limit}`}
        {` · Ganhou hoje: ${state.daily_guess_reward}/${state.guess_daily_reward_cap} 🪙`}
      </p>

      {state.entry_coins > 0 && (
        <p className="mt-1 text-center text-xs font-extrabold text-amber-700">
          🥊 Pote dos jogadores: {state.pot_coins} moedas
          ({state.entry_coins} de entrada de cada um, vencedor leva tudo)
        </p>
      )}
      {state.guessing_open && !state.my_side && closesIn !== null && closesIn > 0 && (
        <p className="mx-auto mt-2 w-fit animate-pulse rounded-full bg-amber-400 px-3 py-1 text-xs font-black text-amber-950 shadow">
          🎯 Palpite grátis aberto · fecha em {closesIn}s
        </p>
      )}
      <div
        className="mt-4"
        aria-label={`Palpites: ${creatorName} ${state.creator_guesses}, ${opponentName} ${state.opponent_guesses}`}
      >
        <div className={`flex h-3 overflow-hidden rounded-full bg-slate-200 ${guessDisabled ? "opacity-60" : ""}`}>
          <div className="h-full bg-green-500 transition-all duration-500" style={{ width: `${creatorPct}%` }} />
          <div className="h-full bg-orange-400 transition-all duration-500" style={{ width: `${100 - creatorPct}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-[11px] font-extrabold text-slate-500">
          <span>🟢 {creatorName} · {totalGuesses > 0 ? `${creatorPct}%` : "0 palpites"}</span>
          <span>{totalGuesses > 0 ? `${100 - creatorPct}%` : "0 palpites"} · {opponentName} 🟠</span>
        </div>
        {totalGuesses === 0 && (
          <p className="mt-0.5 text-center text-[11px] font-semibold text-slate-400">
            Ninguém palpitou ainda. Seja o primeiro da torcida!
          </p>
        )}
      </div>

      <div className="mt-3 flex gap-3">
        {sideButton("creator")}
        {sideButton("opponent")}
      </div>

      {myResult && (
        <p className="mt-4 rounded-xl bg-white px-4 py-3 text-center text-sm font-bold text-slate-700 shadow-sm">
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
            className="mt-4 w-full bg-amber-500 font-black text-white hover:bg-amber-400"
          >
            🎯 Palpitar grátis{side ? ` em ${nameFor(side)}` : ""}
          </Button>
        ) : (
          <div className="mt-4 rounded-xl border border-amber-300 bg-white p-4 text-center shadow-sm">
            <p className="text-sm font-bold text-slate-700">
              Confirmar palpite grátis em {side ? nameFor(side) : ""}?
              Não sai moeda do seu saldo. Se acertar, entram{" "}
              {state.guess_reward_coins} moedas grátis.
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
                className="bg-green-600 font-black hover:bg-green-500"
              >
                {sending ? "Registrando..." : "Confirmar palpite"}
              </Button>
            </div>
          </div>
        )
      )}

      {!state.guessing_open && !state.my_side && state.reason && (
        <p className="mt-4 text-center text-sm font-semibold text-slate-500">
          {state.reason}
        </p>
      )}

      {error && (
        <p className="mt-3 rounded-xl bg-red-50 px-4 py-2 text-center text-sm font-bold text-red-700">
          {error}
        </p>
      )}

      <p className="mt-4 text-center text-[11px] font-semibold leading-relaxed text-slate-400">
        Só espectador, só nos primeiros {state.guess_window_seconds}{" "}
        segundos. Jogador não palpita no próprio duelo. Máx.{" "}
        {state.guess_daily_limit} palpites e {state.guess_daily_reward_cap}{" "}
        moedas grátis ganhas por dia. Errou, não perde nada. Moeda não
        vira dinheiro nem ponto de acesso.
      </p>
    </div>
  );
}
