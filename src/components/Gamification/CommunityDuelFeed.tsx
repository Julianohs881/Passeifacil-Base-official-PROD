import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Eye, Radio } from "lucide-react";
import {
  fetchCommunityDuels,
  formatDuration,
  type CommunityDuel,
} from "@/lib/gamification";
import { DuelMascot, duelMascotCss, type MascotMood } from "@/components/Gamification/DuelMascots";
import PasseiCoin from "@/components/Gamification/PasseiCoin";

/**
 * Duelos da comunidade: feed leve e divertido, sem ser sério.
 * Ao vivo primeiro (dá para acompanhar como espectador), depois
 * os recentes terminados. Só primeiro nome, matéria, placar
 * parcial e série; nada de pergunta ou gabarito.
 */
function phaseBadge(duel: CommunityDuel) {
  if (duel.phase === "live") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-500 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wide text-white">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
        </span>
        Duelando agora
      </span>
    );
  }
  if (duel.phase === "countdown") {
    return <span className="rounded-full bg-amber-400 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wide text-amber-950">⏳ Vai começar</span>;
  }
  if (duel.phase === "finished") {
    return <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wide text-slate-600">🏁 Terminou</span>;
  }
  const oneFinished = duel.creator_finished !== duel.opponent_finished;
  return <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wide text-slate-500">💤 Pausado{oneFinished ? " · um lado não terminou" : ""}</span>;
}

function winnerSide(duel: CommunityDuel): "creator" | "opponent" | "tie" | null {
  if (duel.phase !== "finished") return null;
  if (duel.creator_correct !== duel.opponent_correct) {
    return duel.creator_correct > duel.opponent_correct ? "creator" : "opponent";
  }
  const c = duel.creator_duration ?? Infinity;
  const o = duel.opponent_duration ?? Infinity;
  if (c === o) return "tie";
  return c < o ? "creator" : "opponent";
}

/** Palpite grátis só abre nos primeiros 30s. Devolve quantos
 * segundos faltam para fechar, ou null se fechado. O servidor
 * confere de novo na arquibancada; aqui é o selo do feed. */
function guessClosesInSeconds(duel: CommunityDuel, nowMs: number): number | null {
  if (duel.is_mine) return null;
  if (duel.phase !== "live") return null;
  const serverNow = new Date(duel.server_now).getTime();
  const starts = duel.starts_at ? new Date(duel.starts_at).getTime() : serverNow;
  const closesAtServer = starts + 30_000;
  const remaining = Math.ceil((closesAtServer - serverNow - (nowMs - (duelFetchedAt.get(duel.id) ?? nowMs))) / 1000);
  return remaining > 0 ? remaining : null;
}
const duelFetchedAt = new Map<string, number>();

/** "terminou há 5 min" a partir do início + maior duração. */
function finishedAgo(duel: CommunityDuel): string | null {
  if (duel.phase !== "finished") return null;
  const start = duel.starts_at ? new Date(duel.starts_at).getTime() : new Date(duel.accepted_at).getTime();
  const end = start + Math.max(duel.creator_duration || 0, duel.opponent_duration || 0) * 1000;
  const mins = Math.max(0, Math.floor((new Date(duel.server_now).getTime() - end) / 60000));
  if (mins < 1) return "terminou agora há pouco";
  if (mins < 60) return `terminou há ${mins} min`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `terminou há ${h}h`;
  return `terminou há ${Math.floor(h / 24)}d`;
}

/** Desempate claro: acertos iguais, ganhou quem terminou mais rápido. */
function tieBreakText(duel: CommunityDuel): string | null {
  if (duel.phase !== "finished" || duel.creator_correct !== duel.opponent_correct) return null;
  const c = duel.creator_duration, o = duel.opponent_duration;
  if (c == null || o == null) return `Empate nos acertos (${duel.creator_correct} x ${duel.opponent_correct})`;
  if (c === o) return `Empate total: ${duel.creator_correct} x ${duel.opponent_correct} acertos e mesmo tempo (${formatDuration(c)})`;
  const faster = c < o ? duel.creator_name : duel.opponent_name;
  return `Empate nos acertos (${duel.creator_correct} x ${duel.opponent_correct}): ${faster} ganhou no tempo, ${formatDuration(Math.min(c, o))} contra ${formatDuration(Math.max(c, o))} (${Math.abs(c - o)}s mais rápido)`;
}

function CompactMascot({ duel, side }: { duel: CommunityDuel; side: "creator" | "opponent" }) {
  return (
    <div className="relative h-16 w-14 shrink-0 sm:h-24 sm:w-[5.5rem]" aria-hidden>
      <div className="absolute left-1/2 top-0 origin-top -translate-x-1/2 scale-[0.50] sm:scale-[0.60]">
        <DuelMascot
          mood={moodFor(duel, side)}
          variant={side === "creator" ? "green" : "orange"}
          flip={side === "opponent"}
        />
      </div>
    </div>
  );
}

function moodFor(duel: CommunityDuel, side: "creator" | "opponent"): MascotMood {
  const winner = winnerSide(duel);
  if (winner === "tie") return "tie";
  if (winner) return winner === side ? "win" : "bruised";
  if (duel.phase === "countdown") return "countdown";
  if (duel.phase === "live") return "cheer";
  return "waiting";
}

function PlayerScore({
  name, answered, correct, finished, duration, total, color,
}: {
  name: string; answered: number; correct: number; finished: boolean;
  duration: number | null; total: number; color: "green" | "orange";
}) {
  const pct = Math.min(100, Math.round((correct / Math.max(total, 1)) * 100));
  return (
    <div className="min-w-0 flex-1">
      <p className="truncate text-center text-xs font-extrabold text-slate-700">
        {name} · {correct} acerto{correct === 1 ? "" : "s"}
      </p>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all duration-500 ${color === "green" ? "bg-green-500" : "bg-orange-400"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="mt-0.5 text-center text-[11px] font-semibold text-slate-500">
        {finished ? `terminou em ${formatDuration(duration)} · ${answered}/${total} respondidas` : `${answered}/${total} respondidas`}
      </p>
    </div>
  );
}

export default function CommunityDuelFeed() {
  const [duels, setDuels] = useState<CommunityDuel[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showAll, setShowAll] = useState(false);
  const [showFeed, setShowFeed] = useState(false);
  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchCommunityDuels(8).then((rows) => {
        if (!cancelled) {
          if (rows === null) setFailed(true);
          else { rows.forEach((r) => duelFetchedAt.set(r.id, Date.now())); setDuels(rows); setFailed(false); }
          setLoaded(true);
        }
      });
    load();
    // Polling leve: placar parcial anda sem recarregar a página.
    const timer = window.setInterval(load, 8000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  const hasLive = duels.some((d) => d.phase === "live" || d.phase === "countdown");
  const feedOpen = showFeed || hasLive;
  return (
    <div className="rounded-[24px] border-2 border-[#e5e5e5] bg-white p-4 shadow-[0_5px_0_#1cb0f6] sm:p-5">
      <style>{duelMascotCss}</style>
      <button type="button" aria-expanded={feedOpen} onClick={() => setShowFeed((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left">
        <span className="pf-type-display flex items-center gap-2 text-2xl text-[#58cc02]">
          <Radio className={`h-6 w-6 ${hasLive ? "text-red-500" : "text-slate-300"}`} /> {hasLive ? "duelando agora 🥊" : "🏁 Recentes"}
        </span>
        {!hasLive && <span className="text-sm font-bold text-green-700">{feedOpen ? "Fechar" : "Ver"}</span>}
      </button>
      {feedOpen && (<>
      <p className="mt-1 text-sm font-semibold text-[#777]">
        Assistir, torcer e palpitar é grátis sempre.
      </p>
      {!loaded && (
        <ul className="mt-4 space-y-3" aria-busy="true" aria-label="Carregando duelos da comunidade">
          {[0, 1].map((i) => (
            <li key={i} className="animate-pulse rounded-3xl border-2 border-slate-100 bg-slate-50 px-4 py-4">
              <div className="flex items-center justify-between gap-3">
                <span className="h-5 w-28 rounded-full bg-slate-200" />
                <span className="h-4 w-36 rounded-full bg-slate-200" />
              </div>
              <div className="mx-auto mt-5 flex max-w-sm items-end justify-center gap-6">
                <span className="h-20 w-20 rounded-full bg-slate-200" />
                <span className="mb-5 h-10 w-10 rounded-full bg-slate-300" />
                <span className="h-20 w-20 rounded-full bg-slate-200" />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <span className="h-3 rounded-full bg-slate-200" />
                <span className="h-3 rounded-full bg-slate-200" />
              </div>
              <p className="mt-3 text-center text-xs font-bold text-slate-400">Carregando duelos...</p>
            </li>
          ))}
        </ul>
      )}

      {loaded && failed && duels.length === 0 && (
        <p className="mt-4 rounded-xl bg-red-50 p-4 text-center text-sm font-semibold text-red-700">
          Não deu para carregar os duelos agora. Tentando de novo em instantes...
        </p>
      )}

      {loaded && !failed && duels.length === 0 && (
        <p className="mt-4 rounded-xl bg-sky-50 p-4 text-center text-sm font-semibold text-slate-600">
          Ninguém duelando por aqui ainda 👀 Quando tiver duelo, dá para
          assistir, torcer e palpitar aqui.
        </p>
      )}

      <ul className="mt-4 space-y-3">
        {(showAll ? duels : duels.slice(0, 2)).map((duel, duelIndex) => {
          const isLiveSection = duel.phase === "live" || duel.phase === "countdown";
          const prev = duels[duelIndex - 1];
          const prevLive = prev && (prev.phase === "live" || prev.phase === "countdown");
          const showSection = duelIndex === 0 || isLiveSection !== prevLive;
          const winner = winnerSide(duel);
          // Orientação fixa igual ao ringue: esquerda (verde) x direita (laranja).
          const seriesText =
            duel.series_creator_wins === 1 && duel.series_opponent_wins === 1
              ? `🔥 Série ${duel.creator_name} 1 x 1 ${duel.opponent_name} · próxima decide!`
              : duel.series_creator_wins > 0 || duel.series_opponent_wins > 0
                ? `🏆 Série: ${duel.creator_name} ${duel.series_creator_wins} x ${duel.series_opponent_wins} ${duel.opponent_name}`
                : "🏆 Série melhor de 3 começando";
          const guessSeconds = guessClosesInSeconds(duel, nowMs);
          const ago = finishedAgo(duel);
          const tieBreak = tieBreakText(duel);
          if (duel.phase === "finished") {
            const compactAgo = ago?.replace(/^terminou /, "") ?? "";
            const compactSeries =
              duel.series_creator_wins > 0 || duel.series_opponent_wins > 0
                ? `Série ${duel.series_creator_wins} x ${duel.series_opponent_wins}`
                : "Série melhor de 3";
            const compactNote =
              winner === "tie"
                ? "empate"
                : duel.creator_correct === duel.opponent_correct
                  ? "ganhou no tempo"
                  : "";
            return (
              <Fragment key={duel.id}>
                {showSection && (
                  <li className="pt-1 text-sm font-black uppercase tracking-wide text-slate-500">
                    🏁 Recentes
                  </li>
                )}
                <li className="rounded-[22px] border-2 border-[#e5e5e5] bg-white px-2.5 py-3 shadow-[0_4px_0_#e5e5e5] sm:px-4 sm:py-3.5">
                  <div className="flex items-center gap-1.5 sm:gap-3">
                    <CompactMascot duel={duel} side="creator" />
                    <span className="flex min-w-0 flex-1 items-center gap-1 text-sm font-extrabold text-slate-800 sm:text-base" title={duel.creator_name}>
                      <span className="min-w-0 truncate">{duel.creator_name}</span>
                      {winner === "creator" && <span className="shrink-0" aria-label="vencedor">🏆</span>}
                    </span>
                    <span className="shrink-0 text-[1.7rem] font-black tabular-nums text-[#4b4b4b] sm:text-4xl">
                      {duel.creator_correct} <span className="text-base font-bold text-slate-400 sm:text-lg">x</span> {duel.opponent_correct}
                    </span>
                    <span className="flex min-w-0 flex-1 items-center justify-end gap-1 text-sm font-extrabold text-slate-800 sm:text-base" title={duel.opponent_name}>
                      {winner === "opponent" && <span className="shrink-0" aria-label="vencedor">🏆</span>}
                      <span className="min-w-0 truncate">{duel.opponent_name}</span>
                    </span>
                    <CompactMascot duel={duel} side="opponent" />
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate pl-1 text-[11px] font-semibold text-slate-500">
                      {compactSeries}
                      {compactAgo ? ` · ${compactAgo}` : ""}
                      {compactNote ? ` · ${compactNote}` : ""}
                    </p>
                    <Link
                      to={`/duelo/${duel.id}/assistir`}
                      className="pf-type-button inline-flex shrink-0 items-center gap-1 rounded-2xl border-2 border-[#e5e5e5] bg-white px-2.5 py-1.5 text-[11px] text-[#1899d6] shadow-[0_3px_0_#e5e5e5] transition hover:bg-[#ddf4ff] active:translate-y-0.5 active:shadow-none sm:px-3.5 sm:text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Ver como foi
                    </Link>
                  </div>
                </li>
              </Fragment>
            );
          }
          return (
            <Fragment key={duel.id}>
            {showSection && (
              <li key={`section-${isLiveSection ? "live" : "recent"}`} className="pt-1 text-sm font-black uppercase tracking-wide text-slate-500">
                {isLiveSection ? "🔴 Ao vivo agora" : "🏁 Recentes"}
              </li>
            )}
            <li
              key={duel.id}
              className={`relative overflow-hidden rounded-3xl px-4 pb-4 pt-3 ${
                duel.phase === "live"
                  ? "border-2 border-[#ff4b4b] bg-white shadow-[0_5px_0_#ff4b4b]"
                  : "border-2 border-[#e5e5e5] bg-white shadow-[0_5px_0_#84d8ff]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                {phaseBadge(duel)}
                <span className="truncate text-xs font-bold text-slate-500">
                  {duel.subject ? `📚 ${duel.subject}` : "📚 Duelo"} · {duel.total_questions} questões · {seriesText}
                </span>
              </div>

              <div className="flex items-end justify-center gap-1" aria-hidden>
                <div className="origin-bottom scale-[0.5] sm:scale-[0.6]">
                  <DuelMascot mood={moodFor(duel, "creator")} variant="green" />
                </div>
                <span className="mb-8 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-4 border-white bg-[#4b4b4b] text-xs font-black text-white shadow-[0_3px_0_#e5e5e5]">
                  VS
                </span>
                <div className="origin-bottom scale-[0.5] sm:scale-[0.6]">
                  <DuelMascot mood={moodFor(duel, "opponent")} variant="orange" flip />
                </div>
              </div>

              <div className="relative z-10 -mt-2 flex items-start gap-3 rounded-2xl border-2 border-[#f0f0f0] bg-white px-2 py-1.5">
                <PlayerScore
                  name={`${duel.creator_name}${winner === "creator" ? " 🏆" : winner === "opponent" ? " 🩹" : ""}`}
                  answered={duel.creator_answered} correct={duel.creator_correct}
                  finished={duel.creator_finished} duration={duel.creator_duration}
                  total={duel.total_questions} color="green"
                />
                <PlayerScore
                  name={`${duel.opponent_name}${winner === "opponent" ? " 🏆" : winner === "creator" ? " 🩹" : ""}`}
                  answered={duel.opponent_answered} correct={duel.opponent_correct}
                  finished={duel.opponent_finished} duration={duel.opponent_duration}
                  total={duel.total_questions} color="orange"
                />
              </div>

              {guessSeconds !== null && (
                <p className="mx-auto mt-3 w-fit animate-pulse rounded-full bg-amber-400 px-3 py-1 text-center text-xs font-black text-amber-950 shadow">
                  🎯 Palpite grátis aberto · fecha em {guessSeconds}s · acertou ganha 10 <PasseiCoin className="h-[1.15em] w-[1.15em]" />
                </p>
              )}
              {ago && <p className="mt-2 text-center text-xs font-bold text-slate-500">🏁 {ago}</p>}
              {tieBreak && <p className="mt-1 text-center text-xs font-extrabold text-slate-600">⏱️ {tieBreak}</p>}

              <div className="mt-3 flex justify-center">
                {duel.is_mine && duel.phase !== "finished" ? (
                  <Link
                    to={`/duelo/${duel.id}`}
                    className="pf-type-button duel-pulse-ring rounded-2xl bg-[#58cc02] px-5 py-2.5 text-sm text-white shadow-[0_4px_0_#46a302] transition hover:bg-[#61e002] active:translate-y-1 active:shadow-none"
                  >
                    🥊 Entrar no meu duelo
                  </Link>
                ) : (
                  <Link
                    to={`/duelo/${duel.id}/assistir`}
                    className={`pf-type-button inline-flex items-center gap-1.5 rounded-2xl px-5 py-2.5 text-sm transition active:translate-y-1 ${
                      duel.phase === "live" || duel.phase === "countdown"
                        ? "duel-pulse-ring bg-[#ff4b4b] text-white shadow-[0_4px_0_#d33131] hover:bg-[#ff6666] active:shadow-none"
                        : "border-2 border-[#e5e5e5] bg-white text-[#1899d6] shadow-[0_4px_0_#e5e5e5] hover:bg-[#ddf4ff] active:shadow-none"
                    }`}
                  >
                    <Eye className="h-4 w-4" />
                    {duel.phase === "live" || duel.phase === "countdown" ? "Acompanhar e torcer" : "Ver como foi"}
                  </Link>
                )}
              </div>
            </li>
            </Fragment>
          );
        })}
      </ul>
      {duels.length > 2 && (
        <div className="mt-3 text-center">
          <button type="button" aria-expanded={showAll}
                  onClick={() => setShowAll((v) => !v)}
                  className="pf-type-button rounded-2xl border-2 border-[#e5e5e5] bg-white px-5 py-2 text-xs text-[#1899d6] shadow-[0_3px_0_#e5e5e5] hover:bg-[#ddf4ff] active:translate-y-0.5 active:shadow-none">
            {showAll ? "Ver menos" : `Ver mais duelos (${duels.length - 2})`}
          </button>
        </div>
      )}
      </>)}
    </div>
  );
}
