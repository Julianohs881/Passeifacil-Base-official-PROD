import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchSpectateDuel,
  formatDuration,
  type CommunityDuel,
} from "@/lib/gamification";
import DuelArena, { type MascotMood } from "@/components/Gamification/DuelMascots";
import DuelBetCard from "@/components/Gamification/DuelBetCard";

/**
 * Espectador do duelo da comunidade: só leitura. Placar parcial
 * (respondidas/acertos), série e torcida com emoji voando.
 * Nunca busca pergunta, alternativa ou gabarito, e nunca vira
 * oponente: usa só a RPC spectate_duel.
 */
interface Cheer {
  key: number;
  emoji: string;
  side: "creator" | "opponent" | "both";
  left: number;
}

const CHEER_EMOJIS = ["👏", "🔥", "🥊", "🎉", "💪", "⭐"];

export default function DuelSpectator() {
  const { id } = useParams<{ id: string }>();
  const { user, userProfile, isPro } = useAuth() as any;
  const canPlayDuel = Boolean(isPro?.());
  const [duel, setDuel] = useState<CommunityDuel | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [cheers, setCheers] = useState<Cheer[]>([]);
  const [watching, setWatching] = useState(1);
  const channelRef = useRef<any>(null);
  const cheerKey = useRef(0);

  const myFirstName = ((userProfile?.name as string) || "Aluno").split(" ")[0];

  const addCheer = useCallback((emoji: string, side: Cheer["side"]) => {
    const base = side === "creator" ? 18 : side === "opponent" ? 72 : 45;
    const cheer: Cheer = {
      key: ++cheerKey.current,
      emoji,
      side,
      left: base + Math.random() * 14 - 7,
    };
    setCheers((list) => [...list.slice(-17), cheer]);
    window.setTimeout(
      () => setCheers((list) => list.filter((c) => c.key !== cheer.key)),
      2400
    );
  }, []);

  // Placar por polling leve de 3s (respondidas/acertos dos dois).
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const load = () =>
      fetchSpectateDuel(id).then((row) => {
        if (!cancelled) { setDuel(row); setLoaded(true); }
      });
    load();
    const timer = window.setInterval(load, 3000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [id]);

  // Torcida ao vivo no mesmo canal do duelo: espectador manda emoji,
  // quem está assistindo vê voando. Jogadores ignoram o evento.
  useEffect(() => {
    if (!id || !user?.id) return;
    const channel = (supabase as any).channel(`duel-live-${id}`, {
      config: { broadcast: { self: false }, presence: { key: user.id } },
    });
    channelRef.current = channel;
    channel
      .on("broadcast", { event: "cheer" }, ({ payload }: any) => {
        if (payload?.emoji) addCheer(payload.emoji, payload.side || "both");
      })
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        setWatching(Math.max(1, Object.keys(state).length));
      })
      .subscribe(async (status: string) => {
        if (status === "SUBSCRIBED") {
          await channel.track({ spectator: true, name: myFirstName });
        }
      });
    return () => {
      channelRef.current = null;
      (supabase as any).removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.id]);

  const sendCheer = (emoji: string, side: Cheer["side"]) => {
    // Jogador não torce para si mesmo na própria arquibancada.
    if (duel && ((side === "creator" && duel.is_creator) || (side === "opponent" && duel.is_opponent))) return;
    addCheer(emoji, side);
    const channel = channelRef.current;
    if (channel) {
      void channel.send({
        type: "broadcast",
        event: "cheer",
        payload: { emoji, side, name: myFirstName, at: Date.now() },
      });
    }
  };

  if (!loaded) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10 text-center font-bold text-slate-600">
        Entrando na arquibancada... 👀
      </div>
    );
  }

  if (!duel) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-10 text-center">
        <p className="text-lg font-extrabold text-[#0B1F3A]">
          Esse duelo não está no feed da comunidade 👀
        </p>
        <p className="text-sm text-slate-600">
          Só dá para acompanhar duelo que já foi aceito pelos dois amigos.
        </p>
        <Link to="/desafios">
          <Button className="bg-green-600 font-bold hover:bg-green-700">
            Voltar para Desafios
          </Button>
        </Link>
      </div>
    );
  }

  const winner =
    duel.phase !== "finished"
      ? null
      : duel.creator_correct !== duel.opponent_correct
        ? duel.creator_correct > duel.opponent_correct ? "creator" : "opponent"
        : (duel.creator_duration ?? Infinity) === (duel.opponent_duration ?? Infinity)
          ? "tie"
          : (duel.creator_duration ?? Infinity) < (duel.opponent_duration ?? Infinity)
            ? "creator" : "opponent";
  const moodFor = (side: "creator" | "opponent"): MascotMood => {
    if (winner === "tie") return "tie";
    if (winner) return winner === side ? "win" : "bruised";
    if (duel.phase === "countdown") return "countdown";
    if (duel.phase === "live") return "cheer";
    return "waiting";
  };
  const phaseText =
    duel.phase === "live" ? "🔴 Duelando agora"
    : duel.phase === "countdown" ? "⏳ Vai começar, prepara a torcida"
    : duel.phase === "finished"
      ? winner === "tie"
        ? "🤝 Empatou!"
        : `🏆 ${winner === "creator" ? duel.creator_name : duel.opponent_name} ganhou, o outro saiu machucado 🩹`
      : duel.creator_finished !== duel.opponent_finished
        ? "💤 Duelo pausado · um lado terminou e o outro não voltou"
        : "💤 Duelo pausado";
  // Orientação fixa igual ao ringue/feed: esquerda verde x direita laranja.
  const seriesText =
    duel.series_creator_wins === 1 && duel.series_opponent_wins === 1
      ? `🔥 Série ${duel.creator_name} 1 x 1 ${duel.opponent_name} · próxima decide!`
      : `🏆 Série: ${duel.creator_name} ${duel.series_creator_wins} x ${duel.series_opponent_wins} ${duel.opponent_name}`;
  const tieBreakText =
    duel.phase === "finished" && duel.creator_correct === duel.opponent_correct
      ? (duel.creator_duration ?? Infinity) === (duel.opponent_duration ?? Infinity)
        ? `⏱️ Empate total: ${duel.creator_correct} x ${duel.opponent_correct} acertos e mesmo tempo (${formatDuration(duel.creator_duration)})`
        : `⏱️ Empate nos acertos (${duel.creator_correct} x ${duel.opponent_correct}): ${winner === "creator" ? duel.creator_name : duel.opponent_name} ganhou no tempo, ${formatDuration(Math.min(duel.creator_duration ?? Infinity, duel.opponent_duration ?? Infinity))} contra ${formatDuration(Math.max(duel.creator_duration ?? 0, duel.opponent_duration ?? 0))}`
      : null;
  const mySide = duel.is_creator ? "creator" : duel.is_opponent ? "opponent" : null;

  const scoreCard = (
    name: string, answered: number, correct: number,
    finished: boolean, duration: number | null, color: "green" | "orange"
  ) => (
    <div className="min-w-0 flex-1 rounded-2xl bg-white p-4 shadow-sm">
      <p className="truncate text-center font-extrabold text-[#0B1F3A]">{name}</p>
      <p className="mt-1 text-center text-3xl font-black text-[#0B1F3A]">
        {correct}<span className="text-base text-slate-400">/{duel.total_questions} acertos</span>
      </p>
      <div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all duration-500 ${color === "green" ? "bg-green-500" : "bg-orange-400"}`}
          style={{ width: `${Math.min(100, (correct / Math.max(duel.total_questions, 1)) * 100)}%` }}
        />
      </div>
      <p className="mt-1 text-center text-xs font-semibold text-slate-500">
        {finished
          ? `🏁 terminou em ${formatDuration(duration)} · ${answered}/${duel.total_questions} respondidas`
          : `respondendo · ${answered}/${duel.total_questions} respondidas`}
      </p>
    </div>
  );

  return (
    <div className="relative mx-auto w-full max-w-3xl space-y-4 px-4 py-8">
      <style>{`
        @keyframes cheer-float {
          0% { transform: translateY(0) scale(.6) rotate(-8deg); opacity: 0; }
          15% { opacity: 1; }
          100% { transform: translateY(-46vh) scale(1.5) rotate(10deg); opacity: 0; }
        }
        .cheer-float { animation: cheer-float 2.4s ease-out both; }
        @media (prefers-reduced-motion: reduce) { .cheer-float { animation: none; } }
      `}</style>

      {/* Emojis da torcida voando */}
      <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden>
        {cheers.map((cheer) => (
          <span
            key={cheer.key}
            className="cheer-float absolute bottom-24 text-4xl"
            style={{ left: `${cheer.left}%` }}
          >
            {cheer.emoji}
          </span>
        ))}
      </div>

      <Link to="/desafios" className="inline-flex items-center gap-1 text-sm font-bold text-green-700 hover:underline">
        <ArrowLeft className="h-4 w-4" /> Desafios
      </Link>

      <div className="text-center">
        <h1 className="flex items-center justify-center gap-2 text-2xl font-extrabold text-[#0B1F3A]">
          <Eye className="h-6 w-6 text-red-500" /> Arquibancada do duelo
        </h1>
        <p className="mt-1 text-sm font-semibold text-slate-600">
          {phaseText} · {duel.subject ? `📚 ${duel.subject}` : "📚 Duelo"} · {duel.total_questions} questões
        </p>
        <p className="text-sm font-bold text-slate-500">
          {seriesText} · 👀 {watching} assistindo
        </p>
        {tieBreakText && (
          <p className="mt-1 text-sm font-extrabold text-slate-700">{tieBreakText}</p>
        )}
        {duel.is_mine && canPlayDuel && duel.phase !== "finished" && (
          <Link to={`/duelo/${duel.id}`}>
            <Button className="mt-3 bg-green-600 font-black hover:bg-green-700">
              🥊 Esse duelo é meu, entrar para jogar
            </Button>
          </Link>
        )}
      </div>

      <DuelArena
        leftName={duel.creator_name}
        rightName={duel.opponent_name}
        leftMood={moodFor("creator")}
        rightMood={moodFor("opponent")}
      />

      <div className="flex gap-3">
        {scoreCard(duel.creator_name, duel.creator_answered, duel.creator_correct,
                   duel.creator_finished, duel.creator_duration, "green")}
        {scoreCard(duel.opponent_name, duel.opponent_answered, duel.opponent_correct,
                   duel.opponent_finished, duel.opponent_duration, "orange")}
      </div>

      <p className="-mt-1 text-center text-[11px] font-semibold text-slate-400">
        Barra = acertos de {duel.total_questions} · embaixo, quantas questões cada um já respondeu.
      </p>

      {!canPlayDuel && (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-center text-sm font-bold text-amber-800">
          👀 Você está assistindo liberado: torcida e palpite grátis nos primeiros 30s valem para todo aluno logado. Acertou o palpite, ganhou moeda grátis.
          Jogar duelo é Premium 👑
        </p>
      )}

      <DuelBetCard
        duelId={duel.id}
        creatorName={duel.creator_name}
        opponentName={duel.opponent_name}
      />

      <div className="rounded-2xl border border-amber-100 bg-white p-5 shadow-sm">
        <p className="text-center font-extrabold text-[#0B1F3A]">
          📣 Torcida: manda um emoji voando!
        </p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {CHEER_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => sendCheer(emoji, "both")}
              className="rounded-full bg-amber-50 px-4 py-2 text-2xl shadow-sm transition hover:scale-110 hover:bg-amber-100 active:scale-95"
              aria-label={`Torcer com ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <Button
            onClick={() => sendCheer("👏", "creator")}
            disabled={Boolean(duel.is_creator)}
            className="bg-green-600 font-black hover:bg-green-500 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
          >
            {duel.is_creator ? `🥊 Você é ${duel.creator_name} neste duelo` : `👏 Torcer por ${duel.creator_name}`}
          </Button>
          <Button
            onClick={() => sendCheer("👏", "opponent")}
            disabled={Boolean(duel.is_opponent)}
            className="bg-orange-500 font-black hover:bg-orange-400 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
          >
            {duel.is_opponent ? `🥊 Você é ${duel.opponent_name} neste duelo` : `👏 Torcer por ${duel.opponent_name}`}
          </Button>
        </div>
        <p className="mt-3 text-center text-xs font-semibold text-slate-500">
          {mySide ? "Você joga este duelo: torcida para si mesmo fica desligada. " : ""}Espectador só vê o placar, sem as questões. Boa torcida! 🎉
        </p>
      </div>
    </div>
  );
}
