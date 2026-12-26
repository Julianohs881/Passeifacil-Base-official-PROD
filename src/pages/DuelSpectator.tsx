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
import { useDuelTrial } from "@/lib/useDuelTrial";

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
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function DuelSpectator() {
  const { id } = useParams<{ id: string }>();
  const { user, userProfile, isPro, isAdmin } = useAuth() as any;
  const { trial } = useDuelTrial(user?.id, id);
  const hasPremiumAccess = Boolean(isPro?.() || isAdmin || trial?.is_premium);
  const canPlayDuel = Boolean(
    hasPremiumAccess || trial?.can_play || trial?.can_play_this_duel
  );
  const [duel, setDuel] = useState<CommunityDuel | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [cheers, setCheers] = useState<Cheer[]>([]);
  const [watching, setWatching] = useState(0);
  const channelRef = useRef<any>(null);
  const cheerKey = useRef(0);
  const lastCheerAtRef = useRef(0);
  const lastSentCheerAtRef = useRef(0);

  const myFirstName = ((userProfile?.name as string) || "Aluno").split(" ")[0];

  const addCheer = useCallback((emoji: string, side: Cheer["side"]) => {
    // Só emoji da torcida e lado conhecido: nada de texto livre,
    // emoji inventado ou lado forjado voando na arquibancada.
    if (!CHEER_EMOJIS.includes(emoji)) return;
    if (!["creator", "opponent", "both"].includes(side)) return;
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

  // Torcida ao vivo no canal privado da arquibancada: espectador
  // manda emoji, quem assiste vê voando e o jogador só escuta.
  // Jogador não torce neste duelo (nem para si, nem para o
  // adversário, nem "para os dois" pelos emojis): a tela desliga,
  // quem recebe ignora remetente jogador e a policy do servidor
  // barra broadcast de jogador neste canal.
  const iAmPlayer = Boolean(duel?.is_mine);
  useEffect(() => {
    if (!id || !user?.id) return;
    let cancelled = false;
    const channel = (supabase as any).channel(`duel-live-${id}`, {
      config: { private: true, broadcast: { self: false }, presence: { key: user.id } },
    });
    channelRef.current = channel;
    channel
      .on("broadcast", { event: "cheer" }, ({ payload }: any) => {
        if (!payload || !CHEER_EMOJIS.includes(payload.emoji)) return;
        if (!["creator", "opponent", "both"].includes(payload.side)) return;
        if (typeof payload.senderId !== "string" || !UUID_RE.test(payload.senderId)) return;
        if (payload.senderId === user.id) return;
        const now = Date.now();
        if (now - lastCheerAtRef.current < 250) return;
        lastCheerAtRef.current = now;
        addCheer(payload.emoji, payload.side);
      })
      .on("presence", { event: "sync" }, () => {
        // Assistindo só conta espectador: chave UUID distinta,
        // anúncio de espectador com o mesmo id da chave e nenhum
        // anúncio de jogador na mesma chave. Os dois jogadores
        // anunciam player:true e ficam fora da contagem.
        const state = channel.presenceState();
        const count = Object.entries(state).filter(([key, metas]: [string, any]) =>
          UUID_RE.test(key) && Array.isArray(metas) &&
          metas.some((m: any) => m?.spectator === true && m?.id === key) &&
          !metas.some((m: any) => m?.player === true)).length;
        setWatching(count);
      });
    const subscribe = async () => {
      try { await (supabase as any).realtime.setAuth(); } catch { /* segue */ }
      if (cancelled) return;
      channel.subscribe(async (status: string) => {
        if (status === "SUBSCRIBED") {
          await channel.track(iAmPlayer
            ? { player: true, id: user.id }
            : { spectator: true, id: user.id, name: myFirstName });
        }
      });
    };
    void subscribe();
    return () => {
      cancelled = true;
      channelRef.current = null;
      (supabase as any).removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.id, iAmPlayer]);

  const sendCheer = (emoji: string, side: Cheer["side"]) => {
    // Jogador não torce no próprio duelo: nenhum lado e nenhum
    // emoji (o "both" dos emojis também fica desligado).
    if (!duel || duel.is_mine) return;
    if (!CHEER_EMOJIS.includes(emoji)) return;
    if (!["creator", "opponent", "both"].includes(side)) return;
    const now = Date.now();
    if (now - lastSentCheerAtRef.current < 400) return;
    lastSentCheerAtRef.current = now;
    addCheer(emoji, side);
    const channel = channelRef.current;
    if (channel && user?.id) {
      void channel.send({
        type: "broadcast",
        event: "cheer",
        payload: { emoji, side, senderId: user.id, name: myFirstName, at: now },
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
    name: string, answeredRaw: number, correctRaw: number,
    finished: boolean, duration: number | null, color: "green" | "orange"
  ) => {
    // Placar nunca passa do total, mesmo se a RPC antiga contar
    // resposta repetida antes da migration nova ser aplicada.
    const answered = Math.max(0, Math.min(answeredRaw || 0, duel.total_questions));
    const correct = Math.max(0, Math.min(correctRaw || 0, duel.total_questions));
    return (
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
  };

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
          {seriesText} · 👀 {Math.max(watching, duel.is_mine ? 0 : 1)} assistindo
        </p>
        {tieBreakText && (
          <p className="mt-1 text-sm font-extrabold text-slate-700">{tieBreakText}</p>
        )}
        {duel.is_mine && duel.phase !== "finished" && (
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


      {!hasPremiumAccess && (
        <div className={`rounded-2xl border p-3 text-center text-sm font-bold ${canPlayDuel ? "border-green-200 bg-green-50 text-green-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
          <p>
            👀 Assistir, torcer e palpitar é grátis sempre.{" "}
            Duelo de quiz de usuário é grátis; duelo da comunidade é Premium 👑
          </p>
          {!canPlayDuel && (
            <Link to="/subscription">
              <Button className="mt-2 bg-amber-500 font-black text-white hover:bg-amber-400">
                Assinar Premium
              </Button>
            </Link>
          )}
        </div>
      )}

      <DuelBetCard
        duelId={duel.id}
        creatorName={duel.creator_name}
        opponentName={duel.opponent_name}
      />

      <div className="rounded-3xl border-2 border-[#E5E5E5] border-b-4 bg-white p-4 shadow-sm">
        <p className="text-center text-lg font-black lowercase text-[#58CC02]">
          torcida
        </p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {CHEER_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              disabled={Boolean(duel.is_mine)}
              onClick={() => sendCheer(emoji, "both")}
              className="rounded-full bg-amber-50 px-4 py-2 text-2xl shadow-sm transition hover:scale-110 hover:bg-amber-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
              aria-label={`Torcer com ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <Button
            onClick={() => sendCheer("👏", "creator")}
            disabled={Boolean(duel.is_mine)}
            className="bg-green-600 font-black hover:bg-green-500 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
          >
            {duel.is_creator ? `🥊 Você é ${duel.creator_name} neste duelo` : `👏 Torcer por ${duel.creator_name}`}
          </Button>
          <Button
            onClick={() => sendCheer("👏", "opponent")}
            disabled={Boolean(duel.is_mine)}
            className="bg-orange-500 font-black hover:bg-orange-400 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
          >
            {duel.is_opponent ? `🥊 Você é ${duel.opponent_name} neste duelo` : `👏 Torcer por ${duel.opponent_name}`}
          </Button>
        </div>
        <p className="mt-3 text-center text-xs font-semibold text-slate-500">
          {mySide ? "Você joga este duelo: a torcida fica desligada para você. " : ""}Espectador só vê o placar, sem as questões. Boa torcida! 🎉
        </p>
      </div>
    </div>
  );
}
