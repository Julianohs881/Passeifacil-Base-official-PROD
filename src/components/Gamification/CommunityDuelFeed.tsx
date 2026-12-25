import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Eye, Radio } from "lucide-react";
import {
  fetchCommunityDuels,
  formatDuration,
  type CommunityDuel,
} from "@/lib/gamification";
import { DuelMascot, duelMascotCss, type MascotMood } from "@/components/Gamification/DuelMascots";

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

  return (
    <div className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm">
      <style>{duelMascotCss}</style>
      <div className="flex items-center gap-2 font-extrabold text-[#0B1F3A]">
        <Radio className="h-6 w-6 text-red-500" /> Duelando agora e duelos recentes 🥊
      </div>
      <p className="mt-1 text-sm text-slate-600">
        Assistir, torcer e palpitar grátis é liberado. Jogar é Premium 👑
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
                  ? "border-2 border-red-300 bg-gradient-to-b from-red-50 via-amber-50 to-green-50 shadow-md"
                  : "border-2 border-slate-100 bg-gradient-to-b from-sky-50 to-green-50"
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
                <span className="mb-8 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-4 border-white bg-[#0B1F3A] text-xs font-black text-white shadow-lg">
                  VS
                </span>
                <div className="origin-bottom scale-[0.5] sm:scale-[0.6]">
                  <DuelMascot mood={moodFor(duel, "opponent")} variant="orange" flip />
                </div>
              </div>

              <div className="relative z-10 -mt-2 flex items-start gap-3 rounded-2xl bg-white/70 px-2 py-1.5">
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
                  🎯 Palpite grátis aberto · fecha em {guessSeconds}s · acertou ganha 10 🪙
                </p>
              )}
              {ago && <p className="mt-2 text-center text-xs font-bold text-slate-500">🏁 {ago}</p>}
              {tieBreak && <p className="mt-1 text-center text-xs font-extrabold text-slate-600">⏱️ {tieBreak}</p>}

              <div className="mt-3 flex justify-center">
                {duel.is_mine && duel.phase !== "finished" ? (
                  <Link
                    to={`/duelo/${duel.id}`}
                    className="duel-pulse-ring rounded-full bg-green-600 px-5 py-2 text-sm font-black text-white shadow-[0_3px_0_#166534] transition hover:bg-green-500 active:translate-y-0.5 active:shadow-none"
                  >
                    🥊 Entrar no meu duelo
                  </Link>
                ) : (
                  <Link
                    to={`/duelo/${duel.id}/assistir`}
                    className={`inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-sm font-black transition active:translate-y-0.5 ${
                      duel.phase === "live" || duel.phase === "countdown"
                        ? "duel-pulse-ring bg-red-500 text-white shadow-[0_3px_0_#991b1b] hover:bg-red-400 active:shadow-none"
                        : "border-2 border-green-600 bg-white text-green-700 hover:bg-green-50"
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
                  className="rounded-full border-2 border-green-600 bg-white px-5 py-1.5 text-sm font-extrabold text-green-700 hover:bg-green-50">
            {showAll ? "Ver menos" : `Ver mais duelos (${duels.length - 2})`}
          </button>
        </div>
      )}
      {duels.length > 0 && (
        <p className="mt-3 text-center text-[11px] font-semibold text-slate-400">
          Barra = acertos do total do duelo (10 ou 25) · embaixo de cada nome, respondidas e tempo.
          Duelo parado há mais de 30 minutos aparece como Pausado.
        </p>
      )}
    </div>
  );
}
