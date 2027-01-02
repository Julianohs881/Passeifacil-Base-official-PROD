import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Swords, Timer, Share2, Trophy, Copy, Check, Flame,
  Volume2, VolumeX, Hourglass, Play, RotateCcw, MessageCircle,
} from "lucide-react";
import {
  fetchDuel, fetchDuelDetailed, fetchDuelQuestions, startDuelAttempt, finishQuizAttempt,
  acceptDuelDetailed, cancelDuel, declineDuel, forfeitDuel, answerDuelQuestion, createDuelDetailed, fetchMyDuels,
  fetchWrongQuestions, formatDuration, DuelInfo, DuelQuestion, WrongQuestion,
} from "@/lib/gamification";
import { copyText, duelInviteText, shareOrCopyText, whatsappShareUrl } from "@/lib/shareLink";
import { useDuelTrial } from "@/lib/useDuelTrial";
import DuelArena, { DuelMascot, MascotMood } from "@/components/Gamification/DuelMascots";
import { useAuth } from "@/context/AuthContext";
import DuelPremiumGate from "@/components/Gamification/DuelPremiumGate";
import { DuelCoinPot } from "@/components/Gamification/DuelCoinsCard";
import DuelResultChat from "@/components/Gamification/DuelResultChat";
import { supabase } from "@/integrations/supabase/client";
import PasseiAvatar from "@/components/PasseiAvatar";
import PasseiCoin from "@/components/Gamification/PasseiCoin";
import { detectTrueFalse, trueFalseLabel } from "@/lib/trueFalse";
import { FlashcardFlip } from "@/components/Flashcards";

const QUESTION_SECONDS = 30;
const firstName = (n?: string | null) => (n || "").trim().split(" ")[0] || "amigo";

interface LiveProgress {
  userId: string;
  answered: number;
  current: number;
  finished: boolean;
  at: number;
  // Só o efeito do soco (acertou/errou), nunca alternativa ou gabarito.
  mood?: "correct" | "wrong" | "timeout" | "cheer";
  /** Hora local em que o pacote chegou (expira o "ao vivo"). */
  receivedAt?: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHEER_EMOJIS = ["👏", "🔥", "🥊", "🎉", "💪", "⭐"];
const WAITING_MESSAGES = [
  "Estamos chamando seu oponente",
  "Isso pode demorar um pouco",
  "Não desista",
  "Manda o link pra turma enquanto espera",
];
/** Sem pacote novo do adversário por esse tempo, o progresso ao
 * vivo some (o heartbeat dele é a cada 4s). */
const OTHER_LIVE_TTL_MS = 12000;

/** Sons leves gerados no navegador (sem arquivo): acerto, erro,
 * contagem e vitória. Botão de silenciar guarda a escolha. */
function playTone(kind: "correct" | "wrong" | "count" | "go" | "win" | "punch" | "combo" | "hurt", muted: boolean) {
  if (muted || typeof window === "undefined") return;
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const notes: Record<string, [number, number][]> = {
      correct: [[659, 0], [880, 0.09]],
      wrong: [[220, 0], [165, 0.12]],
      count: [[440, 0]],
      go: [[880, 0], [1175, 0.1]],
      win: [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.36]],
      punch: [[180, 0], [659, 0.06], [880, 0.14]],
      combo: [[659, 0], [880, 0.08], [1175, 0.16], [1568, 0.24]],
      hurt: [[330, 0], [262, 0.1], [196, 0.2]],
    };
    // Soco: ruído curto filtrado, tipo impacto de desenho animado.
    if (kind === "punch" || kind === "combo") {
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.12, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(900, ctx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(180, ctx.currentTime + 0.12);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.22, ctx.currentTime);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.13);
      noise.connect(filter).connect(noiseGain).connect(ctx.destination);
      noise.start();
    }
    for (const [freq, delay] of notes[kind]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.12, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.25);
    }
    setTimeout(() => void ctx.close().catch(() => {}), 900);
  } catch {
    // Sem áudio, o duelo segue igual.
  }
}

const duelCss = `
@keyframes duel-pop { 0%{transform:scale(.6);opacity:0} 60%{transform:scale(1.15)} 100%{transform:scale(1);opacity:1} }
@keyframes duel-shake { 0%,100%{transform:translateX(0)} 20%{transform:translateX(-8px)} 40%{transform:translateX(8px)} 60%{transform:translateX(-6px)} 80%{transform:translateX(6px)} }
@keyframes duel-bounce-soft { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-8px)} }
@keyframes duel-flame { 0%,100%{transform:scale(1) rotate(-3deg)} 50%{transform:scale(1.25) rotate(3deg)} }
@keyframes duel-confetti { 0%{transform:translateY(-14px) translateX(0) rotate(0) scale(1);opacity:1} 35%{transform:translateY(110px) translateX(14px) rotate(260deg) scale(1.1);opacity:1} 70%{transform:translateY(250px) translateX(-12px) rotate(520deg);opacity:.9} 100%{transform:translateY(390px) translateX(8px) rotate(760deg) scale(.85);opacity:0} }
@keyframes duel-count { 0%{transform:scale(1.8);opacity:0} 40%{transform:scale(1);opacity:1} 100%{transform:scale(.9);opacity:.9} }
@keyframes duel-pulse-ring { 0%{box-shadow:0 0 0 0 rgba(34,197,94,.45)} 100%{box-shadow:0 0 0 18px rgba(34,197,94,0)} }
.duel-pop{animation:duel-pop .35s ease both}
.duel-shake{animation:duel-shake .45s ease both}
.duel-bounce-soft{animation:duel-bounce-soft 1.2s ease-in-out infinite}
.duel-flame{animation:duel-flame .5s ease-in-out infinite}
.duel-count{animation:duel-count .8s ease both}
.duel-pulse-ring{animation:duel-pulse-ring 1s ease-out infinite}
@keyframes duel-cheer-float { 0%{transform:translateY(0) scale(.6) rotate(-8deg);opacity:0} 15%{opacity:1} 100%{transform:translateY(-46vh) scale(1.5) rotate(10deg);opacity:0} }
.duel-cheer-float{animation:duel-cheer-float 2.4s ease-out both}
@keyframes duel-radar { 0%{transform:scale(.35);opacity:.75} 100%{transform:scale(1.9);opacity:0} }
@keyframes duel-wait-msg { 0%{transform:translateY(8px);opacity:0} 12%,88%{transform:translateY(0);opacity:1} 100%{transform:translateY(-8px);opacity:0} }
@keyframes duel-wait-dot { 0%,100%{transform:translateY(0);opacity:.35} 50%{transform:translateY(-6px);opacity:1} }
.duel-radar-ring{animation:duel-radar 2.1s ease-out infinite}
.duel-wait-msg{animation:duel-wait-msg 3.2s ease-in-out both}
.duel-wait-dot{animation:duel-wait-dot 1s ease-in-out infinite}
@media (prefers-reduced-motion: reduce){.duel-cheer-float,.duel-radar-ring,.duel-wait-msg,.duel-wait-dot{animation:none}}
`;

/**
 * Duelo simultâneo de 10 ou 25 questões, 30 segundos por questão.
 * Criador aguarda o amigo aceitar; no aceite o servidor marca o
 * início (+10s) e os dois começam juntos após a contagem.
 * Progresso do adversário ao vivo (sem gabarito) por Realtime,
 * com polling de reserva. No resultado, só quem perdeu pede revanche;
 * quem ganhou vê o pedido ao vivo na mesma tela e aceita outra rodada
 * (empate: os dois podem pedir). Sem migration: broadcast no canal do
 * duelo + polling de my_duels como reserva.
 */
export default function Duel() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, isPro, isAdmin, isProfileLoaded, userProfile, refreshProfile } = useAuth() as any;
  useEffect(() => { refreshProfile?.(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const { trial, refreshTrial } = useDuelTrial(user?.id, id);
  const hasPremiumAccess = Boolean(isPro?.() || isAdmin || trial?.is_premium);
  // Duelo da comunidade é Premium. Duelo de quiz de usuário é
  // grátis e ilimitado para os dois, revanche incluída.
  const canPlayCommunityDuel = Boolean(
    hasPremiumAccess || trial?.can_play || trial?.can_play_this_duel
  );
  const canCreateCommunityDuel = Boolean(hasPremiumAccess || trial?.can_play);
  const trialLoaded = trial !== null || hasPremiumAccess;
  const premiumGate = Boolean(isProfileLoaded && userProfile && trialLoaded && !canPlayCommunityDuel);
  const myId: string | null = user?.id || null;

  const [duel, setDuel] = useState<DuelInfo | null>(null);
  // Grátis só com o carimbo is_own_quiz do servidor (quiz privado
  // de usuário). Quiz público/prova enviada é comunidade Premium.
  const ownQuizDuel = Boolean(duel?.is_own_quiz);
  const canPlayDuel = canPlayCommunityDuel || ownQuizDuel;
  const canCreateDuel = canCreateCommunityDuel || ownQuizDuel;
  const [duelAvatars, setDuelAvatars] = useState<Record<string, string | null>>({});
  const [questions, setQuestions] = useState<DuelQuestion[]>([]);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<{ correct: number; total: number; duration: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [acceptedFeedback, setAcceptedFeedback] = useState(false);
  const [finishingUi, setFinishingUi] = useState(false);
  const [rematching, setRematching] = useState(false);
  // Revanche na tela de resultado: pedido que eu fiz (aguardando o
  // amigo aceitar) e pedido que o amigo fez (aguardando eu aceitar).
  const [rematchSentId, setRematchSentId] = useState<string | null>(null);
  const [rematchCallId, setRematchCallId] = useState<string | null>(null);
  const [acceptingRematch, setAcceptingRematch] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [confirmingForfeit, setConfirmingForfeit] = useState(false);
  const [forfeiting, setForfeiting] = useState(false);
  const [rematchDeclined, setRematchDeclined] = useState(false);
  const [correctIndices, setCorrectIndices] = useState<Record<string, number>>({});
  const [showReview, setShowReview] = useState(false);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewQuestions, setReviewQuestions] = useState<WrongQuestion[]>([]);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [questionLeft, setQuestionLeft] = useState(QUESTION_SECONDS);
  const [feedback, setFeedback] = useState<"correct" | "wrong" | "timeout" | null>(null);
  const [correctIndex, setCorrectIndex] = useState<number | null>(null);
  // Seleção/feedback pertencem a UMA questão. Não derivar do mapa
  // answers: no celular o hover/foco do toque anterior fica preso no
  // botão da mesma posição e a próxima questão já nascia "respondida"
  // em verde. Ao trocar de questão, isto zera antes de mostrar a nova.
  const [selected, setSelected] = useState<{ questionId: string; option: number } | null>(null);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [otherLive, setOtherLive] = useState<LiveProgress | null>(null);
  const [series, setSeries] = useState<{ mine: number; other: number; history: ("mine" | "other" | "tie")[] } | null>(null);
  // Torcida da arquibancada: emoji voando também na tela dos jogadores.
  const [cheers, setCheers] = useState<{ key: number; emoji: string; name: string; side: string; left: number }[]>([]);
  const [spectators, setSpectators] = useState(0);
  const [waitingMsgIdx, setWaitingMsgIdx] = useState(0);
  const [waitingSeconds, setWaitingSeconds] = useState(0);
  // Retomada fora do simultâneo: voltou depois do início sincronizado.
  const [resumed, setResumed] = useState<{ saved: number; lateSeconds: number; otherFinished: boolean } | null>(null);
  const cheerKeyRef = useRef(0);
  const [virado, setVirado] = useState(false);
  const [flashInfo, setFlashInfo] = useState<Record<string, { correct_index: number; explanation?: string | null }>>({});
  const ehFlashcards = /^flashcards\b/i.test(String(duel?.subject || ""));
  useEffect(() => { setVirado(false); }, [index]);
  useEffect(() => {
    if (!ehFlashcards || !id) return;
    let cancelado = false;
    (async () => {
      const { data, error } = await (supabase as any).rpc("get_duel_flashcards", { p_duel_id: id });
      let rows = !error && data?.length ? data : null;
      if (!rows && duel?.source_quiz_id) {
        const r = await (supabase as any).from("questions")
          .select("id, correct_index, explanation").eq("quiz_id", duel.source_quiz_id);
        rows = r.data;
      }
      if (cancelado || !rows) return;
      const map: Record<string, { correct_index: number; explanation?: string | null }> = {};
      rows.forEach((r: any) => { if (r?.id != null) map[r.id] = r; });
      setFlashInfo(map);
    })();
    return () => { cancelado = true; };
  }, [ehFlashcards, id, duel?.source_quiz_id]);
  const [muted, setMuted] = useState(() => {
    try { return localStorage.getItem("duel-muted") === "1"; } catch { return false; }
  });

  const finishing = useRef(false);
  const starting = useRef(false);
  const answering = useRef(false);
  const deadlineRef = useRef<number | null>(null);
  const serverOffsetRef = useRef(0);
  const channelRef = useRef<any>(null);
  const liveChannelRef = useRef<any>(null);
  // Quem são os dois jogadores (do servidor), para só aceitar
  // progresso/revanche do adversário de verdade.
  const participantsRef = useRef<{ creatorId: string | null; opponentId: string | null }>({
    creatorId: null, opponentId: null,
  });
  const lastCheerAtRef = useRef(0);
  const progressRef = useRef<LiveProgress>({ userId: "", answered: 0, current: 1, finished: false, at: 0 });
  const totalQuestionsRef = useRef(10);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const lastCountRef = useRef<number | null>(null);
  const rematchSentRef = useRef<string | null>(null);
  const rematchCallRef = useRef<string | null>(null);

  // Revanche navega /duelo/:id -> /duelo/:novoId na mesma rota: sem
  // zerar, resultado/tentativa/questões do duelo anterior travam a
  // contagem sincronizada da nova rodada. Zera tudo a cada id novo.
  useEffect(() => {
    setDuel(null);
    setQuestions([]);
    setAttemptId(null);
    setStartedAt(null);
    setElapsed(0);
    setIndex(0);
    setAnswers({});
    setResult(null);
    setError(null);
    setLoadError(null);
    setCopied(false);
    setShareMsg(null);
    setAccepting(false);
    setAcceptedFeedback(false);
    setFinishingUi(false);
    setRematching(false);
    setRematchSentId(null);
    setRematchCallId(null);
    setAcceptingRematch(false);
    setDeclining(false);
    setConfirmingForfeit(false);
    setForfeiting(false);
    setRematchDeclined(false);
    setCorrectIndices({});
    setShowReview(false);
    setReviewLoading(false);
    setReviewQuestions([]);
    setReviewError(null);
    setCountdown(null);
    setQuestionLeft(QUESTION_SECONDS);
    setFeedback(null);
    setCorrectIndex(null);
    setSelected(null);
    setCombo(0);
    setBestCombo(0);
    setHearts(3);
    setOtherLive(null);
    setSeries(null);
    setCheers([]);
    setSpectators(0);
    setResumed(null);
    finishing.current = false;
    starting.current = false;
    answering.current = false;
    deadlineRef.current = null;
    lastCountRef.current = null;
    rematchSentRef.current = null;
    rematchCallRef.current = null;
    progressRef.current = { userId: "", answered: 0, current: 1, finished: false, at: 0 };
    participantsRef.current = { creatorId: null, opponentId: null };
  }, [id]);

  const reload = useCallback(async () => {
    if (!id) return;
    const { data: d, error: duelError } = await fetchDuelDetailed(id);
    if (d) {
      if (d.server_now) {
        serverOffsetRef.current = new Date(d.server_now).getTime() - Date.now();
      }
      setLoadError(null);
      participantsRef.current = {
        creatorId: d.creator_id || null,
        opponentId: d.opponent_id || null,
      };
      setDuel(d);
    } else {
      // Erro aparece na tela (com tentar de novo), nunca carregando
      // infinito. Polling continua e limpa sozinho se voltar.
      setLoadError(duelError || "Não deu para carregar o duelo.");
    }
  }, [id]);

  useEffect(() => { void reload(); }, [reload]);

  // Foto ou desenho escolhido no perfil aparece no placar do duelo.
  useEffect(() => {
    const ids = [duel?.creator_id, duel?.opponent_id].filter(Boolean) as string[];
    if (ids.length === 0) return;
    let alive = true;
    void (supabase as any).from("profiles").select("id, avatar_url").in("id", ids)
      .then(({ data }: any) => {
        if (!alive || !data) return;
        setDuelAvatars(Object.fromEntries(data.map((row: any) => [row.id, row.avatar_url || null])));
      });
    return () => { alive = false; };
  }, [duel?.creator_id, duel?.opponent_id]);

  // Polling de reserva: aceite, início e resultado do amigo aparecem
  // mesmo se o Realtime falhar. Para quando os dois terminaram.
  const bothDone = Boolean(duel?.forfeited_by ||
    ((result || duel?.my_correct != null) && duel?.other_finished));
  useEffect(() => {
    if (bothDone) return;
    const t = setInterval(() => void reload(), 3000);
    return () => clearInterval(t);
  }, [reload, bothDone]);

  const broadcastProgress = useCallback((answered: number, current: number, finished: boolean, mood?: LiveProgress["mood"]) => {
    if (!myId) return;
    const cap = Math.max(1, totalQuestionsRef.current);
    progressRef.current = {
      userId: myId,
      answered: Math.max(0, Math.min(answered, cap)),
      current: Math.max(1, Math.min(current, cap)),
      finished, at: Date.now(), mood,
    };
    const channel = channelRef.current;
    if (channel) {
      void channel.send({ type: "broadcast", event: "progress", payload: progressRef.current });
    }
  }, [myId]);

  // Progresso ao vivo do adversário: questão atual e respondidas,
  // nunca a alternativa nem o gabarito. Dois canais privados:
  //  - duel-progress-<id>: SÓ os dois jogadores (policy no servidor),
  //    progresso e revanche. Espectador/anonimo não entra nem forja.
  //  - duel-live-<id>: arquibancada. Jogador só escuta a torcida e
  //    anuncia presença de jogador; quem torce é só espectador
  //    (broadcast de jogador é barrado na policy do servidor).
  // Quem chega pelo link ainda não é jogador: o canal de progresso
  // (só jogadores) barra a entrada. Ao aceitar, isto vira true e os
  // canais são recriados já como jogador.
  const iAmParticipant = Boolean(
    duel && myId && (duel.creator_id === myId || duel.opponent_id === myId));
  useEffect(() => {
    if (!id || !myId) return;
    let cancelled = false;
    const otherParticipantId = () => {
      const { creatorId, opponentId } = participantsRef.current;
      if (creatorId === myId) return opponentId;
      if (opponentId === myId) return creatorId;
      return null;
    };
    const progressChannel = (supabase as any).channel(`duel-progress-${id}`, {
      config: { private: true, broadcast: { self: false } },
    });
    const liveChannel = (supabase as any).channel(`duel-live-${id}`, {
      config: { private: true, broadcast: { self: false }, presence: { key: myId } },
    });
    channelRef.current = progressChannel;
    liveChannelRef.current = liveChannel;
    progressChannel
      .on("broadcast", { event: "progress" }, ({ payload }: any) => {
        // Só o adversário deste duelo manda progresso. Qualquer
        // outro remetente (espectador, outro aluno, pacote forjado)
        // é ignorado, mesmo com userId parecido.
        const otherId = otherParticipantId();
        if (!otherId || !payload || payload.userId !== otherId) return;
        const cap = Math.max(1, totalQuestionsRef.current);
        const answered = Number(payload.answered);
        const current = Number(payload.current);
        const at = Number(payload.at);
        if (!Number.isInteger(answered) || answered < 0 || answered > cap) return;
        if (!Number.isInteger(current) || current < 1 || current > cap) return;
        if (typeof payload.finished !== "boolean") return;
        if (payload.finished && answered !== cap) return;
        if (current < Math.min(cap, answered + 1) && !payload.finished) return;
        if (!Number.isFinite(at) || at > Date.now() + 60000) return;
        const mood = ["correct", "wrong", "timeout", "cheer"].includes(payload.mood)
          ? payload.mood : undefined;
        const incoming: LiveProgress = {
          userId: otherId, answered, current,
          finished: payload.finished, at, mood, receivedAt: Date.now(),
        };
        setOtherLive((prev) => {
          // Pacote velho ou repetido não faz o placar andar para trás.
          if (prev && prev.userId === incoming.userId && incoming.at < prev.at) return prev;
          if (prev && prev.userId === incoming.userId && !incoming.finished) {
            incoming.answered = Math.max(prev.answered, incoming.answered);
            incoming.current = Math.max(prev.current, incoming.current);
          }
          return incoming;
        });
      })
      .on("broadcast", { event: "rematch" }, ({ payload }: any) => {
        // Revanche só do adversário, com id de duelo de verdade.
        const otherId = otherParticipantId();
        if (!otherId || !payload || payload.from !== otherId) return;
        if (typeof payload.newDuelId !== "string" || !UUID_RE.test(payload.newDuelId)) return;
        if (payload.type === "request") {
          // Amigo machucado pediu revanche: aparece aqui no resultado.
          if (rematchCallRef.current !== payload.newDuelId) {
            rematchCallRef.current = payload.newDuelId;
            setRematchCallId(payload.newDuelId);
            playTone("combo", mutedRef.current);
          }
        } else if (
          payload.type === "declined" &&
          rematchSentRef.current === payload.newDuelId
        ) {
          setRematchDeclined(true);
          rematchSentRef.current = null;
          setRematchSentId(null);
        } else if (
          payload.type === "accepted" &&
          rematchSentRef.current === payload.newDuelId
        ) {
          // Amigo aceitou outra rodada: entra na contagem junto.
          navigate(`/duelo/${payload.newDuelId}`);
        }
      });
    liveChannel
      .on("broadcast", { event: "cheer" }, ({ payload }: any) => {
        // Torcida de quem assiste: só emoji conhecido voando, com o
        // primeiro nome de quem torceu. Jogador não torce (nem para
        // o adversário, nem "para os dois"): remetente que é um dos
        // jogadores é ignorado aqui e barrado na policy do servidor.
        if (!payload || !CHEER_EMOJIS.includes(payload.emoji)) return;
        const { creatorId, opponentId } = participantsRef.current;
        if (typeof payload.senderId !== "string" || !UUID_RE.test(payload.senderId)) return;
        if (payload.senderId === myId || payload.senderId === creatorId ||
            payload.senderId === opponentId) return;
        if (!["creator", "opponent", "both"].includes(payload.side)) return;
        const now = Date.now();
        if (now - lastCheerAtRef.current < 250) return;
        lastCheerAtRef.current = now;
        const side = payload.side;
        const name = String(payload.name || "Torcedor").replace(/[^\p{L}\p{N} ]/gu, "")
          .trim().split(" ")[0].slice(0, 20) || "Torcedor";
        const base = side === "creator" ? 18 : side === "opponent" ? 72 : 45;
        const cheer = {
          key: ++cheerKeyRef.current, emoji: payload.emoji, name, side,
          left: base + Math.random() * 14 - 7,
        };
        setCheers((list) => [...list.slice(-17), cheer]);
        window.setTimeout(
          () => setCheers((list) => list.filter((c) => c.key !== cheer.key)), 2400);
        playTone("combo", mutedRef.current);
      })
      .on("presence", { event: "sync" }, () => {
        // Assistindo = espectador de verdade: chave UUID distinta,
        // anúncio de espectador com o mesmo id da chave e sem ser
        // um dos jogadores. Jogador na tela não conta como torcida.
        const state = liveChannel.presenceState();
        const { creatorId, opponentId } = participantsRef.current;
        const watching = Object.entries(state).filter(([key, metas]: [string, any]) =>
          UUID_RE.test(key) && key !== creatorId && key !== opponentId &&
          Array.isArray(metas) &&
          metas.some((m: any) => m?.spectator === true && m?.id === key) &&
          !metas.some((m: any) => m?.player === true)).length;
        setSpectators(watching);
      });
    const subscribeAll = async () => {
      // Canal privado exige o JWT no Realtime antes de entrar.
      try { await (supabase as any).realtime.setAuth(); } catch { /* segue */ }
      if (cancelled) return;
      progressChannel.subscribe((status: string) => {
        if (status === "SUBSCRIBED" && progressRef.current.userId) {
          void progressChannel.send({
            type: "broadcast", event: "progress",
            payload: { ...progressRef.current, at: Date.now(), mood: undefined },
          });
        }
      });
      liveChannel.subscribe(async (status: string) => {
        if (status === "SUBSCRIBED") {
          await liveChannel.track(iAmParticipant
            ? { player: true, id: myId }
            : { spectator: true, id: myId });
        }
      });
    };
    void subscribeAll();
    const heartbeat = setInterval(() => {
      if (progressRef.current.userId) {
        // Heartbeat renova a hora (sem repetir o soco): é ele que
        // mantém o "ao vivo" do outro lado e permite expirar.
        void progressChannel.send({
          type: "broadcast", event: "progress",
          payload: { ...progressRef.current, at: Date.now(), mood: undefined },
        });
      }
    }, 4000);
    // Adversário sumiu (fechou a aba, caiu): o progresso ao vivo
    // expira em vez de ficar congelado na tela para sempre.
    const expiry = setInterval(() => {
      setOtherLive((prev) => {
        if (!prev) return prev;
        const seenAt = prev.receivedAt ?? prev.at;
        return Date.now() - seenAt > OTHER_LIVE_TTL_MS ? null : prev;
      });
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(heartbeat);
      clearInterval(expiry);
      channelRef.current = null;
      liveChannelRef.current = null;
      (supabase as any).removeChannel(progressChannel);
      (supabase as any).removeChannel(liveChannel);
    };
  }, [id, myId, navigate, iAmParticipant]);

  // Servidor confirmou que o adversário terminou: o ao vivo sai e
  // vale o placar oficial do polling.
  useEffect(() => {
    if (duel?.other_finished) setOtherLive(null);
  }, [duel?.other_finished]);

  const isCreator = Boolean(duel && myId && duel.creator_id === myId);
  const isOpponent = Boolean(duel && myId && duel.opponent_id === myId);
  const isParticipant = isCreator || isOpponent;
  const accepted = Boolean(duel?.accepted_at && duel?.starts_at);
  // Espera do criador: mensagem girando e relógio da espera.
  // Só visual, não mexe em convite, expiração nem aceite.
  useEffect(() => {
    if (!isCreator || accepted || duel?.status === "expired") return;
    setWaitingSeconds(0);
    setWaitingMsgIdx(0);
    const tick = setInterval(() => setWaitingSeconds((v) => v + 1), 1000);
    const rotate = setInterval(
      () => setWaitingMsgIdx((v) => (v + 1) % WAITING_MESSAGES.length), 3200);
    return () => { clearInterval(tick); clearInterval(rotate); };
  }, [isCreator, accepted, duel?.id, duel?.status]);
  const totalQuestions = questions.length || duel?.question_count || 10;
  totalQuestionsRef.current = totalQuestions;
  const legacy = Boolean(duel && duel.accepted_at === undefined);
  const myDone = result || (duel?.my_correct != null
    ? { correct: duel.my_correct, total: totalQuestions, duration: duel.my_duration || 0 } : null);

  // Pré-carrega as questões na contagem, sem mostrar. Antes do
  // aceite o servidor não entrega questão do duelo.
  useEffect(() => {
    if (!id || !accepted || !canPlayDuel || !isParticipant || questions.length > 0 || myDone) return;
    void fetchDuelQuestions(id).then((qs) => { if (qs.length) setQuestions(qs); });
  }, [id, accepted, canPlayDuel, isParticipant, questions.length, myDone]);

  const beginAttempt = useCallback(async () => {
    if (!id || !canPlayDuel || starting.current || attemptId || result || duel?.forfeited_by) return;
    starting.current = true;
    const [qs, att] = await Promise.all([
      questions.length ? Promise.resolve(questions) : fetchDuelQuestions(id),
      startDuelAttempt(id),
    ]);
    starting.current = false;
    if (!att || qs.length === 0) {
      setError("Não deu para começar o duelo agora. Recarregue a página.");
      return;
    }
    // Retoma respostas já travadas neste aparelho, se recarregou.
    let saved: Record<string, number> = {};
    try {
      saved = JSON.parse(localStorage.getItem(`duel-answers-${id}-${myId}`) || "{}");
    } catch { saved = {}; }
    const savedInDuel: Record<string, number> = {};
    for (const q of qs) {
      if (saved[q.id] !== undefined) savedInDuel[q.id] = saved[q.id];
    }
    saved = savedInDuel;
    const answeredIds = qs.filter((q) => saved[q.id] !== undefined);
    const firstOpen = qs.findIndex((q) => saved[q.id] === undefined);
    // Começou bem depois do starts_at ou já tinha respostas: não é
    // mais simultâneo com o amigo, avisa na tela (tempo total segue
    // contando no servidor desde a tentativa original).
    const lateSeconds = duel?.starts_at
      ? Math.floor((Date.now() + serverOffsetRef.current - new Date(duel.starts_at).getTime()) / 1000)
      : 0;
    if (answeredIds.length > 0 || lateSeconds > 90 || duel?.other_finished) {
      setResumed({ saved: answeredIds.length, lateSeconds: Math.max(0, lateSeconds), otherFinished: Boolean(duel?.other_finished) });
    }
    setQuestions(qs);
    setAnswers(saved);
    setSelected(null);
    setFeedback(null);
    setCorrectIndex(null);
    setIndex(firstOpen === -1 ? qs.length - 1 : firstOpen);
    setAttemptId(att.attempt_id);
    setStartedAt(Date.now());
    deadlineRef.current = Date.now() + QUESTION_SECONDS * 1000;
    setQuestionLeft(QUESTION_SECONDS);
    broadcastProgress(answeredIds.length, firstOpen === -1 ? qs.length : firstOpen + 1, firstOpen === -1, "cheer");
    if (firstOpen === -1) {
      // Já tinha respondido tudo neste aparelho: fecha o placar sem
      // mostrar questão de novo nem contar resposta outra vez.
      finishing.current = false;
      void finishRef.current(saved, qs, att.attempt_id);
    }
    playTone("go", mutedRef.current);
  }, [id, canPlayDuel, attemptId, result, questions, myId, broadcastProgress, duel?.starts_at, duel?.other_finished]);

  // Contagem sincronizada pelo relógio do servidor: 10..1 e começa
  // para os dois no mesmo instante (starts_at gravado no aceite).
  useEffect(() => {
    if (!duel?.starts_at || duel.status === "expired" || !canPlayDuel || attemptId || myDone || !isParticipant) return;
    const tick = () => {
      const startsMs = new Date(duel.starts_at as string).getTime();
      const nowServer = Date.now() + serverOffsetRef.current;
      const diff = startsMs - nowServer;
      if (diff <= 0) {
        setCountdown(0);
        void beginAttempt();
        return;
      }
      const secs = Math.ceil(diff / 1000);
      setCountdown(secs);
      if (secs <= 3 && lastCountRef.current !== secs) {
        lastCountRef.current = secs;
        playTone("count", mutedRef.current);
      }
    };
    tick();
    const t = setInterval(tick, 200);
    return () => clearInterval(t);
  }, [duel?.starts_at, duel?.status, canPlayDuel, attemptId, myDone, isParticipant, beginAttempt]);

  // Cronômetro total + 30s por questão (timeout registra erro e avança).
  useEffect(() => {
    if (!startedAt || result) return;
    const t = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
      if (deadlineRef.current && !answering.current) {
        const left = Math.max(0, (deadlineRef.current - Date.now()) / 1000);
        setQuestionLeft(Math.ceil(left));
        if (left <= 0) void answerRef.current(-1);
      }
    }, 200);
    return () => clearInterval(t);
  }, [startedAt, result]);

  const finish = useCallback(async (
    finalAnswers: Record<string, number>, qs: DuelQuestion[], explicitAttemptId?: string
  ) => {
    const attId = explicitAttemptId || attemptId;
    if (!attId || finishing.current) return;
    finishing.current = true;
    setFinishingUi(true);
    const r = await finishQuizAttempt(
      attId,
      qs.map((qq) => ({ question_id: qq.id, selected_option: finalAnswers[qq.id] ?? -1 }))
    );
    setFinishingUi(false);
    if (r) {
      // Placar nunca passa do total de questões deste duelo, mesmo
      // se o servidor tiver resposta antiga acumulada na tentativa.
      const total = qs.length || r.total_questions;
      setResult({
        correct: Math.max(0, Math.min(r.correct_count, total)),
        total,
        duration: r.duration_seconds,
      });
      setError(null);
      broadcastProgress(qs.length, qs.length, true, "cheer");
    } else {
      finishing.current = false;
      setError("Não deu para fechar o duelo. Toque em fechar o placar de novo.");
    }
    void reload();
  }, [attemptId, broadcastProgress, reload]);
  const finishRef = useRef(finish);
  finishRef.current = finish;

  const answer = useCallback(async (option: number) => {
    const q = questions[index];
    if (!q || !attemptId || answering.current || result) return;
    // Questão já travada (toque duplo, retomada ou id repetido) nunca
    // responde de novo: pula para a próxima sem resposta ou fecha.
    if (selected?.questionId === q.id) return;
    if (answers[q.id] !== undefined) {
      const nextOpen = questions.findIndex(
        (qq, i) => i > index && answers[qq.id] === undefined);
      if (nextOpen !== -1) {
        setSelected(null); setFeedback(null); setCorrectIndex(null);
        setIndex(nextOpen);
        deadlineRef.current = Date.now() + QUESTION_SECONDS * 1000;
        setQuestionLeft(QUESTION_SECONDS);
      } else if (!result) {
        void finish(answers, questions);
      }
      return;
    }
    answering.current = true;
    setSelected({ questionId: q.id, option });
    setFeedback(null);
    setCorrectIndex(null);
    const next = { ...answers, [q.id]: option };
    setAnswers(next);
    try {
      localStorage.setItem(`duel-answers-${id}-${myId}`, JSON.stringify(next));
    } catch { /* sem armazenamento, segue */ }

    // Trava no servidor e recebe acerto/erro para o efeito/combo.
    const locked = await answerDuelQuestion(attemptId, q.id, option);
    const isCorrect = locked ? locked.is_correct : null;
    // Resposta já travada no servidor: pode destacar a certa no erro.
    setCorrectIndex(locked?.correct_index ?? null);
    if (locked?.correct_index != null) {
      setCorrectIndices((prev) => ({ ...prev, [q.id]: locked.correct_index }));
    }
    if (option === -1) {
      setFeedback("timeout");
      setCombo(0);
      setHearts((h) => Math.max(0, h - 1));
      playTone("hurt", mutedRef.current);
    } else if (isCorrect === true) {
      setFeedback("correct");
      setCombo((c) => {
        const nextCombo = c + 1;
        setBestCombo((b) => Math.max(b, nextCombo));
        return nextCombo;
      });
      // Combo recupera energia: acerto em sequência devolve 1 coração.
      if (combo + 1 >= 2) setHearts((h) => Math.min(3, h + 1));
      playTone(combo + 1 >= 2 ? "combo" : "punch", mutedRef.current);
    } else if (isCorrect === false) {
      setFeedback("wrong");
      setCombo(0);
      setHearts((h) => Math.max(0, h - 1));
      playTone("hurt", mutedRef.current);
    }
    broadcastProgress(
      questions.filter((qq) => next[qq.id] !== undefined).length,
      Math.min(index + 2, questions.length), false,
      option === -1 ? "timeout" : isCorrect === true ? "correct" : isCorrect === false ? "wrong" : "cheer"
    );

    // Pausa curta para o efeito aparecer antes de avançar.
    setTimeout(() => {
      // Zera seleção/feedback ANTES de trocar o índice: a próxima
      // questão nasce limpa, sem verde/vermelho da anterior. Blur
      // tira o foco preso do botão tocado no celular.
      setFeedback(null);
      setCorrectIndex(null);
      setSelected(null);
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      answering.current = false;
      const nextOpen = questions.findIndex(
        (qq, i) => i > index && next[qq.id] === undefined);
      if (nextOpen !== -1) {
        setIndex(nextOpen);
        deadlineRef.current = Date.now() + QUESTION_SECONDS * 1000;
        setQuestionLeft(QUESTION_SECONDS);
      } else {
        void finish(next, questions);
      }
    }, isCorrect === null && option !== -1 ? 150 : isCorrect === false || option === -1 ? 1400 : 900);
  }, [questions, index, attemptId, result, answers, selected, id, myId, broadcastProgress, finish, combo]);

  const answerRef = useRef(answer);
  answerRef.current = answer;

  const accept = async () => {
    if (!id || !canPlayDuel || accepting) return;
    setAccepting(true);
    setError(null);
    const { data: r, error: acceptError } = await acceptDuelDetailed(id);
    void refreshTrial();
    if (!r) {
      setAccepting(false);
      setError(
        acceptError?.includes("moedas insuficientes")
          ? "Moedas insuficientes para a entrada do duelo da comunidade."
          : acceptError?.includes("criador sem moedas")
            ? "Seu amigo está sem moedas para a entrada do duelo. Peça para ele criar outro desafio quando tiver saldo."
            : acceptError?.includes("premium_necessario_duelo_comunidade")
              ? "Duelo da comunidade é Premium 👑 Duelo de quiz de usuário continua grátis."
              : acceptError?.includes("sem duelos gratis restantes")
                ? "Quem criou não é Premium. Ele pode assistir, torcer e palpitar, ou assinar para jogar na comunidade."
                : "Não deu para aceitar agora. Recarregue e tente de novo."
      );
      return;
    }
    const deslocamento = new Date(r.server_now).getTime() - Date.now();
    if (Number.isFinite(deslocamento)) serverOffsetRef.current = deslocamento;
    // Feedback na hora: mostra aceito e a contagem sem esperar o
    // polling/reload confirmar (aceitar não fica sem resposta).
    setAcceptedFeedback(true);
    participantsRef.current = {
      creatorId: participantsRef.current.creatorId,
      opponentId: participantsRef.current.opponentId || myId,
    };
    setDuel((prev) => prev ? {
      ...prev,
      opponent_id: prev.opponent_id || myId,
      accepted_at: r.accepted_at,
      starts_at: r.starts_at,
    } : prev);
    setCountdown(Math.max(0, Math.ceil(
      (new Date(r.starts_at).getTime() - (Date.now() + serverOffsetRef.current)) / 1000)));
    setAccepting(false);
    await reload();
  };

  const otherId = duel ? (isCreator ? duel.opponent_id : duel.creator_id) : null;
  const otherName = duel
    ? firstName(isCreator ? duel.opponent_name : duel.creator_name)
    : "amigo";

  // Só quem perdeu (ou empatou) pede revanche, e fica na tela de
  // resultado aguardando: o pedido aparece ao vivo para o vencedor.
  const rematch = async () => {
    if (!duel || !canCreateDuel || !otherId || rematching || rematchSentId) return;
    setRematching(true);
    setError(null);
    const { id: newId, error: rematchError } = await createDuelDetailed(
      duel.subject || undefined, otherId, totalQuestions === 25 ? 25 : 10,
      ownQuizDuel ? duel.source_quiz_id : null
    );
    setRematching(false);
    void refreshTrial();
    if (!newId) {
      setError(rematchError?.includes("moedas insuficientes")
        ? "Moedas insuficientes para a entrada da revanche da comunidade."
        : rematchError?.includes("premium_necessario_duelo_comunidade")
          ? "Duelo da comunidade é Premium 👑 Assine para pedir revanche."
          : rematchError?.includes("sem duelos gratis restantes")
            ? "Seu amigo não é Premium. Para revanche na comunidade, ele precisa assinar."
            : `Não deu para criar a revanche: ${rematchError || "tente de novo"}`);
      return;
    }
    rematchSentRef.current = newId;
    setRematchSentId(newId);
    playTone("count", mutedRef.current);
    const channel = channelRef.current;
    if (channel) {
      void channel.send({
        type: "broadcast", event: "rematch",
        payload: { type: "request", from: myId, newDuelId: newId },
      });
    }
  };

  // Vencedor (ou empate) aceita outra rodada aqui mesmo: o servidor
  // marca o início sincronizado e os dois caem na contagem juntos.
  const acceptRematch = async () => {
    if (!rematchCallId || !canCreateDuel || acceptingRematch) return;
    setAcceptingRematch(true);
    setError(null);
    const { data: r, error: acceptError } = await acceptDuelDetailed(rematchCallId);
    setAcceptingRematch(false);
    void refreshTrial();
    if (!r) {
      setError(
        acceptError?.includes("moedas")
          ? "Moedas insuficientes para a entrada da revanche da comunidade."
          : acceptError?.includes("premium_necessario_duelo_comunidade")
            ? "Duelo da comunidade é Premium 👑 Assine para aceitar outra rodada."
            : acceptError?.includes("sem duelos gratis restantes")
              ? "Seu amigo não é Premium. Para outra rodada na comunidade, ele precisa assinar."
              : "Não deu para aceitar outra rodada agora. Tente de novo."
      );
      return;
    }
    const deslocamento = new Date(r.server_now).getTime() - Date.now();
    if (Number.isFinite(deslocamento)) serverOffsetRef.current = deslocamento;
    const channel = channelRef.current;
    if (channel) {
      void channel.send({
        type: "broadcast", event: "rematch",
        payload: { type: "accepted", from: myId, newDuelId: rematchCallId },
      });
    }
    navigate(`/duelo/${rematchCallId}`);
  };

  const declineRematch = async () => {
    if (!rematchCallId || declining) return;
    setDeclining(true);
    await declineDuel(rematchCallId);
    void refreshTrial();
    const channel = channelRef.current;
    if (channel) {
      void channel.send({ type: "broadcast", event: "rematch",
        payload: { type: "declined", from: myId, newDuelId: rematchCallId } });
    }
    setDeclining(false);
    rematchCallRef.current = null;
    setRematchCallId(null);
  };


  // Revisar meus erros: só as questões que EU errei neste duelo,
  // na mesma tela. Revanche é outra rodada, com questões novas da
  // mesma matéria (sorteio do servidor já evita repetir a rodada).
  const toggleReview = async () => {
    if (showReview) { setShowReview(false); return; }
    setShowReview(true);
    if (reviewQuestions.length > 0 || reviewLoading) return;
    setReviewLoading(true);
    setReviewError(null);
    try {
      const qs = questions.length ? questions : (id ? await fetchDuelQuestions(id) : []);
      const wrong = await fetchWrongQuestions(50);
      const wrongById = new Map(wrong.map((w) => [w.id, w]));
      let saved: Record<string, number> = {};
      try { saved = JSON.parse(localStorage.getItem(`duel-answers-${id}-${myId}`) || "{}"); } catch { saved = {}; }
      const mine = { ...saved, ...answers };
      const review = qs.flatMap((q) => {
        const fromServer = wrongById.get(q.id);
        const correct = fromServer?.correct_index ?? correctIndices[q.id];
        const selectedOption = mine[q.id];
        const isMineWrong = fromServer
          ? true
          : correct != null && selectedOption !== undefined && selectedOption !== correct;
        if (!isMineWrong || correct == null) return [];
        return [{
          id: q.id,
          statement: q.statement,
          options: q.options,
          correct_index: correct,
          explanation: fromServer?.explanation ?? null,
          quiz_title: duel?.subject || "",
          selected_option: selectedOption,
        } as WrongQuestion & { selected_option?: number }];
      });
      setReviewQuestions(review);
      if (review.length === 0) {
        setReviewError("Não deu para carregar seus erros agora. Tente de novo em instantes.");
      }
    } catch {
      setReviewError("Não deu para carregar seus erros agora. Tente de novo em instantes.");
    } finally {
      setReviewLoading(false);
    }
  };

  const cancelChallenge = async () => {
    if (!id || declining) return;
    setDeclining(true);
    await cancelDuel(id);
    void refreshTrial();
    setDeclining(false);
    navigate("/desafios");
  };

  const declineChallenge = async () => {
    if (!id || declining) return;
    setDeclining(true);
    await declineDuel(id);
    void refreshTrial();
    setDeclining(false);
    navigate("/desafios");
  };

  const toggleMute = () => {
    setMuted((m) => {
      try { localStorage.setItem("duel-muted", m ? "0" : "1"); } catch { /* segue */ }
      return !m;
    });
  };

  const duelUrl = typeof window !== "undefined" ? window.location.href : "";
  const inviteText = duelInviteText(duel?.subject, duelUrl, Boolean(duel?.is_own_quiz));
  const share = async () => {
    const shareResult = await shareOrCopyText(inviteText, "Duelo no Passei Fácil");
    setCopied(shareResult === "copied");
    setShareMsg(
      shareResult === "shared"
        ? "Convite enviado."
        : shareResult === "copied"
          ? "Convite copiado. Manda no grupo ou para o seu amigo!"
          : "Não deu para copiar sozinho. Selecione o link acima e copie."
    );
  };
  const copyLink = async () => {
    const ok = await copyText(duelUrl);
    setCopied(ok);
    setShareMsg(ok ? "Link copiado. Manda para o seu amigo!" : "Selecione o link acima e copie.");
  };
  const copyInvite = async () => {
    const ok = await copyText(inviteText);
    setCopied(ok);
    setShareMsg(ok ? "Convite copiado. Manda no grupo ou para o seu amigo!" : "Selecione o link acima e copie.");
  };

  const forfeitedBy = duel?.forfeited_by || null;
  const iForfeited = Boolean(forfeitedBy && myId && forfeitedBy === myId);
  const otherForfeited = Boolean(forfeitedBy && otherId && forfeitedBy === otherId);
  const answeredCountForForfeit = () =>
    questions.filter((q) => answers[q.id] !== undefined).length;
  const forfeitDuelNow = async () => {
    if (!id || forfeiting) return;
    setForfeiting(true);
    setError(null);
    const ok = await forfeitDuel(id);
    setForfeiting(false);
    setConfirmingForfeit(false);
    if (!ok) {
      setError("Não deu para desistir agora. Tente de novo.");
      return;
    }
    setDuel((prev) => prev ? { ...prev, forfeited_by: myId, status: "finished" } : prev);
    broadcastProgress(answeredCountForForfeit(), totalQuestions, true, "hurt");
    void refreshTrial();
    await reload();
  };
  const iWon = otherForfeited || Boolean(!forfeitedBy && myDone && duel?.other_finished && duel.other_correct != null &&
    (myDone.correct > duel.other_correct ||
      (myDone.correct === duel.other_correct && myDone.duration < (duel.other_duration || Infinity))));
  const tied = Boolean(!forfeitedBy && myDone && duel?.other_finished && duel.other_correct != null &&
    myDone.correct === duel.other_correct && myDone.duration === duel.other_duration);

  // Confete + som de vitória uma vez, quando o resultado fecha.
  const celebrated = useRef(false);
  useEffect(() => {
    if (iWon && !celebrated.current) {
      celebrated.current = true;
      playTone("win", mutedRef.current);
    } else if (bothDone && !iWon && !tied && !celebrated.current) {
      celebrated.current = true;
      playTone("hurt", mutedRef.current);
    }
  }, [iWon, bothDone, tied]);


  // Série melhor de 3 contra o mesmo amigo/matéria, sem migration:
  // lê os duelos recentes do par e conta vitórias; quem faz 2 fecha
  // a série e a próxima rodada começa série nova.
  useEffect(() => {
    if (!bothDone || !duel || !otherId || !myId) return;
    let cancelled = false;
    (async () => {
      const mine = (await fetchMyDuels()) as any[];
      const pair = mine
        .filter((d) => d.accepted_at && (d.subject || "") === (duel.subject || "") && (d.question_count || 10) === totalQuestions)
        .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
        .slice(-9);
      let myWins = 0, otherWins = 0;
      const history: ("mine" | "other" | "tie")[] = [];
      for (const d of pair) {
        const info = await fetchDuel(d.id);
        if (cancelled) return;
        if (!info || info.my_correct == null || !info.other_finished || info.other_correct == null) continue;
        const other = info.creator_id === myId ? info.opponent_id : info.creator_id;
        if (other !== otherId) continue;
        const iWonDuel = info.forfeited_by
          ? info.forfeited_by === other
          : info.my_correct > info.other_correct ||
            (info.my_correct === info.other_correct && (info.my_duration ?? Infinity) < (info.other_duration ?? Infinity));
        const tiedDuel = !info.forfeited_by &&
          info.my_correct === info.other_correct && info.my_duration === info.other_duration;
        if (myWins >= 2 || otherWins >= 2) { myWins = 0; otherWins = 0; history.length = 0; }
        if (tiedDuel) { history.push("tie"); continue; }
        if (iWonDuel) { myWins += 1; history.push("mine"); }
        else { otherWins += 1; history.push("other"); }
      }
      if (!cancelled && (myWins > 0 || otherWins > 0)) setSeries({ mine: myWins, other: otherWins, history });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bothDone, duel?.id, otherId, myId]);

  // Reserva sem broadcast: na tela de resultado, procura a revanche
  // que o amigo pediu (duelo novo dele para mim, mesma matéria,
  // criado depois que este duelo terminou) e confere se o amigo já
  // aceitou o meu pedido. Polling leve de 3s em my_duels/get_duel.
  useEffect(() => {
    if (!bothDone || !duel || !otherId || !myId) return;
    let cancelled = false;
    const check = async () => {
      if (rematchSentRef.current) {
        const sent = await fetchDuel(rematchSentRef.current);
        if (!cancelled && sent && sent.status !== "open" && !sent.accepted_at) {
          setRematchDeclined(true);
          rematchSentRef.current = null;
          setRematchSentId(null);
          return;
        }
        if (!cancelled && sent?.accepted_at) {
          navigate(`/duelo/${rematchSentRef.current}`);
          return;
        }
      }
      const mine = (await fetchMyDuels()) as any[];
      if (cancelled) return;
      const current = mine.find((d) => d.id === duel.id);
      // Fim aproximado deste duelo: início sincronizado + maior tempo.
      // Chamada antiga (antes do fim) não conta como pedido novo.
      const finishMs = duel.starts_at
        ? new Date(duel.starts_at).getTime() +
          Math.max(myDone?.duration || 0, duel.other_duration || 0) * 1000 - 10000
        : current?.created_at
          ? new Date(current.created_at).getTime()
          : 0;
      const norm = (v: string | null | undefined) =>
        (v || "").trim().toLowerCase();
      const candidates = mine
        .filter((d) =>
          d.id !== duel.id &&
          !d.i_am_creator &&
          !d.accepted_at &&
          d.status === "open" &&
          norm(d.subject) === norm(duel.subject) &&
          (d.question_count || 10) === totalQuestions &&
          new Date(d.created_at).getTime() > finishMs)
        .sort((a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      for (const cand of candidates) {
        const info = await fetchDuel(cand.id);
        if (cancelled) return;
        if (info && info.creator_id === otherId && info.opponent_id === myId) {
          if (rematchCallRef.current !== cand.id) {
            rematchCallRef.current = cand.id;
            setRematchCallId(cand.id);
            playTone("combo", mutedRef.current);
          }
          break;
        }
      }
    };
    void check();
    const t = setInterval(() => void check(), 3000);
    return () => { cancelled = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bothDone, duel?.id, otherId, myId, navigate]);

  if (!duel) {
    const needsLogin = Boolean(isProfileLoaded && !user);
    return (
      <div className="mx-auto max-w-2xl p-6 text-center">
        <style>{duelCss}</style>
        <Swords className="duel-bounce-soft mx-auto h-10 w-10 text-green-600" />
        {needsLogin ? (
          <>
            <p className="mt-2 text-lg font-extrabold text-[#0B1F3A]">Entre para ver este duelo</p>
            <p className="mt-1 text-sm text-slate-600">
              O link continua valendo. Depois de entrar, volte para ele para aceitar o desafio.
            </p>
            <Link to="/login">
              <Button className="mt-4 bg-green-600 font-black hover:bg-green-500">Entrar</Button>
            </Link>
          </>
        ) : loadError ? (
          <>
            <p className="mt-2 text-lg font-extrabold text-[#0B1F3A]">Não deu para carregar o duelo</p>
            <p className="mt-1 text-sm text-slate-600">
              {loadError.includes("nao encontrado") || loadError.includes("não encontrado")
                ? "Este link não encontrou um duelo. Confira se o link veio completo."
                : "Pode ser conexão ou sessão vencida. Tenta de novo; se continuar, entra de novo na conta."}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button onClick={() => void reload()} className="bg-green-600 font-black hover:bg-green-500">
                Tentar de novo
              </Button>
              <Link to="/desafios">
                <Button variant="outline" className="font-bold">Ver Desafios</Button>
              </Link>
            </div>
          </>
        ) : (
          <p className="mt-2 font-bold text-[#0B1F3A]">Carregando duelo...</p>
        )}
      </div>
    );
  }

  // Feedback só vale para a questão selecionada agora; trocou de
  // questão, nenhum efeito da anterior aparece na nova.
  const currentFeedback = selected && questions[index] && selected.questionId === questions[index].id
    ? feedback : null;
  const answeredCount = Math.min(
    questions.length
      ? questions.filter((q) => answers[q.id] !== undefined).length
      : Object.keys(answers).length,
    totalQuestions);
  const myProgressPct = Math.min(100, Math.round((answeredCount / totalQuestions) * 100));
  const otherAnswered = duel.other_finished
    ? totalQuestions
    : Math.min(otherLive?.answered ?? 0, totalQuestions);
  const otherProgressPct = Math.min(100, Math.round((otherAnswered / totalQuestions) * 100));
  const myCorrectShown = myDone ? Math.min(myDone.correct, totalQuestions) : 0;
  const otherCorrectShown = duel.other_correct != null
    ? Math.min(duel.other_correct, totalQuestions) : null;
  const timerPct = Math.max(0, Math.min(100, (questionLeft / QUESTION_SECONDS) * 100));
  // Expirado vale também depois do aceite: aceitou e um dos dois
  // não entrou em 2 minutos, o servidor expira e devolve as
  // moedas (migration 32). A tela para de jogar e mostra o aviso.
  const callExpired = Boolean(duel && duel.status === "expired");
  // Abrir o link não reserva oponente (migration 29): vaga livre
  // mostra Aceitar para quem chegou pelo link/convite aberto.
  const hasVacancy = !duel.opponent_id && !isCreator;
  const waitingAccept = (isParticipant || hasVacancy) && !accepted && !legacy && !myDone && !callExpired;
  const counting = accepted && !forfeitedBy && !callExpired && !attemptId && !myDone && countdown !== null && countdown > 0;
  // Batalha começou (contagem ou respondendo): só a caixinha da
  // batalha e as perguntas, sem título, descrição nem pote.
  const inBattle = counting || Boolean(attemptId && !result && !callExpired && !forfeitedBy);
  const canForfeit = isParticipant && accepted && !callExpired && !forfeitedBy &&
    !(myDone && duel.other_finished);

  // Mascotes de luva: você à esquerda, rival à direita.
  const leftName = isParticipant
    ? (isCreator ? duel.creator_name : duel.opponent_name || "Você")
    : duel.creator_name;
  const rightName = isParticipant
    ? (isCreator ? duel.opponent_name || "Aguardando amigo" : duel.creator_name)
    : duel.opponent_name || "Aguardando amigo";
  const otherMoodFresh = otherLive?.mood &&
    Date.now() - (otherLive.receivedAt ?? otherLive.at) < 1400
    ? otherLive.mood : null;
  let leftMood: MascotMood = "cheer";
  let rightMood: MascotMood = "cheer";
  if (waitingAccept || (legacy && !attemptId && !myDone)) {
    leftMood = "waiting"; rightMood = "waiting";
  } else if (counting) {
    leftMood = "countdown"; rightMood = "countdown";
  } else if (forfeitedBy || (myDone && duel.other_finished)) {
    leftMood = tied ? "tie" : iWon ? "win" : "lose";
    rightMood = tied ? "tie" : iWon ? "lose" : "win";
  } else if (currentFeedback === "correct") {
    leftMood = combo >= 2 ? "combo" : "punch"; rightMood = "hurt";
  } else if (currentFeedback === "wrong" || currentFeedback === "timeout") {
    // Erro não é soco do rival: só o Ai! de quem errou, sem POW.
    leftMood = "hurt"; rightMood = "cheer";
  } else if (otherMoodFresh === "correct") {
    rightMood = "punch"; leftMood = "hurt";
  } else if (otherMoodFresh === "wrong" || otherMoodFresh === "timeout") {
    rightMood = "hurt"; leftMood = "cheer";
  }

  const lastCheer = cheers[cheers.length - 1];
  const cheerForMe = lastCheer && isParticipant &&
    ((isCreator && lastCheer.side === "creator") ||
     (!isCreator && lastCheer.side === "opponent"));
  return (
    <div className={`mx-auto w-full max-w-2xl scroll-mt-24 px-4 ${inBattle ? "py-3" : "py-8"}`}>
      <style>{duelCss}</style>
      {/* Emojis da torcida voando na tela dos jogadores também */}
      <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden>
        {cheers.map((cheer) => (
          <span key={cheer.key} className="duel-cheer-float absolute bottom-24 text-4xl"
                style={{ left: `${cheer.left}%` }}>
            {cheer.emoji}
          </span>
        ))}
      </div>
      <div className={`relative rounded-3xl border-2 border-green-100 bg-white shadow-sm ${inBattle ? "p-3 sm:p-4" : "p-6"}`}>
        {iWon && (
          <div className="pointer-events-none absolute inset-0 z-20 flex justify-around overflow-hidden rounded-3xl" aria-hidden>
            {Array.from({ length: 28 }).map((_, i) => {
              const colors = ["#22c55e", "#f59e0b", "#ec4899", "#3b82f6", "#a855f7", "#facc15"];
              const round = i % 3 === 0;
              return (
                <span key={i} style={{
                  width: round ? 9 : 8 + (i % 3) * 2,
                  height: round ? 9 : 14 + (i % 4) * 3,
                  borderRadius: round ? "50%" : 3,
                  background: colors[i % colors.length],
                  animation: `duel-confetti ${1.5 + (i % 5) * 0.28}s cubic-bezier(.2,.7,.4,1) ${(i % 9) * 0.11}s both`,
                }} />
              );
            })}
          </div>
        )}

        {!inBattle ? (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-xl font-extrabold text-[#0B1F3A]">
                <Swords className="h-6 w-6 text-green-600" /> Duelo simultâneo
              </div>
              <button type="button" onClick={toggleMute} aria-label={muted ? "Ativar som" : "Silenciar"}
                      className="rounded-full border border-slate-200 p-2 text-slate-500 hover:bg-slate-50">
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>
            <p className="mt-1 text-sm font-semibold text-slate-600">
              {firstName(duel.creator_name)} × {duel.opponent_name ? firstName(duel.opponent_name) : "amigo"}
              {duel.subject ? ` · ${duel.subject}` : ""} · {totalQuestions} questões · 30s cada
            </p>
            {!ownQuizDuel && <DuelCoinPot duelId={duel.id} />}
          </>
        ) : (
          <div className="mb-2 flex justify-end">
            <button type="button" onClick={toggleMute} aria-label={muted ? "Ativar som" : "Silenciar"}
                    className="rounded-full border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50">
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        )}
        {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {premiumGate && !ownQuizDuel && !myDone && (
          <div className="mt-4 space-y-3">
            <DuelPremiumGate compact trial={trial} />
            <div className="flex flex-wrap justify-center gap-2">
              <Link to={`/duelo/${duel.id}/assistir`}>
                <Button variant="outline" className="font-extrabold">👀 Assistir na arquibancada</Button>
              </Link>
              <Link to="/desafios">
                <Button variant="ghost" className="font-bold text-slate-600">Ver duelos da comunidade</Button>
              </Link>
            </div>
          </div>
        )}

        {(spectators > 0 || lastCheer) && (
          <p className="mt-2 text-center text-sm font-extrabold text-amber-700" aria-live="polite">
            {spectators > 0 ? `👀 ${spectators} assistindo na arquibancada` : "📣 Torcida na arquibancada"}
            {lastCheer ? ` · ${lastCheer.name} torceu ${lastCheer.emoji}${cheerForMe ? " pra você!" : ""}` : ""}
          </p>
        )}

        <DuelArena
          leftName={leftName}
          rightName={rightName}
          leftLabel={isParticipant ? "Você" : "Desafiante"}
          rightLabel="Rival"
          leftMood={leftMood}
          rightMood={rightMood}
          combo={combo}
          countdown={counting ? countdown : null}
          rightWaiting={!duel.opponent_id}
          topContent={isParticipant && (accepted || attemptId || myDone) ? (
            // Placar compacto acima dos mascotes, dentro da arena
            // fixa: continua aparecendo ao rolar no celular.
            <>
            <div className="grid grid-cols-2 gap-3 rounded-xl bg-white/90 px-2.5 py-2 shadow-sm ring-1 ring-slate-200/70">
              <div className="min-w-0">
                <div className="mb-1 flex items-baseline justify-between gap-1 text-[11px] font-bold text-slate-600">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <PasseiAvatar value={userProfile?.avatar_url} name={userProfile?.name || "Você"} className="h-6 w-6 text-[10px]" />
                    <span className="truncate">Você{combo >= 2 && <span className="text-orange-600"> · 🔥x{combo}</span>}</span>
                  </span>
                  <span className="shrink-0">{myDone ? `${myCorrectShown}/${totalQuestions} acertos` : `${answeredCount}/${totalQuestions} respondidas`}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                  <div className={`h-full rounded-full bg-green-500 ${bothDone ? "" : "transition-all duration-500"}`}
                       style={{ width: `${myDone ? Math.min(100, (myCorrectShown / totalQuestions) * 100) : myProgressPct}%` }} />
                </div>
              </div>
              <div className="min-w-0">
                <div className="mb-1 flex items-baseline justify-between gap-1 text-[11px] font-bold text-slate-600">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <PasseiAvatar value={duelAvatars[(isCreator ? duel.opponent_id : duel.creator_id) || ""]} name={firstName(isCreator ? duel.opponent_name : duel.creator_name)} className="h-6 w-6 text-[10px]" />
                    <span className="truncate">{firstName(isCreator ? duel.opponent_name : duel.creator_name)}</span>
                  </span>
                  <span className="shrink-0">
                    {duel.other_finished
                      ? `terminou · ${otherCorrectShown}/${totalQuestions} acertos`
                      : otherLive
                        ? `questão ${Math.min(otherLive.current, totalQuestions)} de ${totalQuestions}`
                        : counting
                          ? "na contagem 🥊"
                          : accepted
                            ? "preparando"
                            : "aguardando"}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                  <div className={`h-full rounded-full bg-amber-400 ${bothDone ? "" : "transition-all duration-500"}`}
                       style={{ width: `${duel.other_finished && otherCorrectShown != null ? Math.min(100, (otherCorrectShown / totalQuestions) * 100) : otherProgressPct}%` }} />
                </div>
              </div>
            </div>
            {attemptId && !result && !callExpired && questions[index] && answeredCount < totalQuestions && (
              <div className="mt-2 rounded-xl bg-white/90 px-2.5 py-2 shadow-sm ring-1 ring-slate-200/70">
                <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-slate-700 sm:text-xs">
                  <span>{ehFlashcards ? "Flashcard" : "Questão"} {index + 1} de {questions.length}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className={`flex items-center gap-1 ${questionLeft <= 5 ? "text-red-600" : ""}`}>
                      <Timer className="h-3.5 w-3.5" /> questão: {questionLeft}s
                    </span>
                    <span className="text-slate-400">total: {formatDuration(elapsed)}</span>
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200">
                  <div className={`h-full rounded-full transition-all duration-200 ${
                         questionLeft <= 5 ? "bg-red-500" : questionLeft <= 10 ? "bg-amber-400" : "bg-green-500"}`}
                       style={{ width: `${timerPct}%` }} />
                </div>
                <div className="mt-1.5 flex items-center gap-2" aria-label={`Energia ${hearts} de 3`}>
                  <span className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">Energia</span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full border border-red-100 bg-red-50">
                    <div className={`h-full rounded-full transition-all duration-700 ${
                           hearts === 3 ? "bg-gradient-to-r from-red-500 to-rose-400"
                             : hearts === 2 ? "bg-gradient-to-r from-orange-500 to-amber-400"
                               : "animate-pulse bg-gradient-to-r from-red-700 to-red-500"}`}
                         style={{ width: `${(hearts / 3) * 100}%` }} />
                  </div>
                  <span className="text-[11px] font-black text-red-500">{hearts === 0 ? "sem energia, segue jogando" : `${hearts}/3 ❤️`}</span>
                </div>
              </div>
            )}
            </>
          ) : undefined}
        />

        {forfeitedBy && isParticipant && (
          <p className={`duel-pop mt-4 rounded-2xl p-4 text-center text-base font-extrabold ${otherForfeited ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-700"}`} role="status">
            {otherForfeited
              ? `🏳️ ${otherName} desistiu. Você ganhou o duelo! 🎉`
              : `🏳️ Você desistiu. ${otherName} ganhou o duelo.`}
          </p>
        )}
        {canForfeit && !confirmingForfeit && (
          <div className="mt-3 flex justify-center">
            <Button variant="ghost" size="sm" onClick={() => setConfirmingForfeit(true)}
                    className="font-bold text-slate-500 hover:text-red-600">
              🏳️ Desistir
            </Button>
          </div>
        )}
        {canForfeit && confirmingForfeit && (
          <div className="mt-3 rounded-2xl border-2 border-red-200 bg-red-50 p-4 text-center">
            <p className="font-extrabold text-[#0B1F3A]">Desistir do duelo?</p>
            <p className="mt-1 text-sm font-semibold text-slate-600">
              {otherName} ganha o duelo{ownQuizDuel ? "" : " e o pote de moedas"} na hora. Não dá para voltar atrás.
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Button onClick={() => void forfeitDuelNow()} disabled={forfeiting}
                      className="h-11 bg-red-500 px-6 font-extrabold text-white shadow-[0_3px_0_#dc2626] hover:bg-red-400">
                {forfeiting ? "Desistindo..." : "Sim, desistir"}
              </Button>
              <Button variant="outline" onClick={() => setConfirmingForfeit(false)} disabled={forfeiting}
                      className="h-11 border-2 border-slate-200 bg-white px-6 font-extrabold text-slate-700">
                Continuar jogando
              </Button>
            </div>
          </div>
        )}

        {callExpired && (
          <div className="mt-6 rounded-2xl bg-slate-100 p-5 text-center">
            <p className="text-lg font-extrabold text-[#0B1F3A]">⌛ Esse duelo expirou</p>
            <p className="mt-1 text-sm text-slate-600">
              {accepted
                ? ownQuizDuel ? "Passou de 2 minutos sem os dois entrarem. Crie outro convite grátis do quiz quando quiser." : "Passou de 2 minutos sem os dois entrarem. As moedas da entrada voltaram para os dois."
                : "Chamada direta vale 24h e convite aberto vale 2 horas. Crie um desafio novo em Desafios para jogar ao mesmo tempo."}
            </p>
            <Link to="/desafios"><Button className="mt-3 bg-green-600 font-black hover:bg-green-500">Novo desafio</Button></Link>
          </div>
        )}

        {/* Aguardando aceite / aceitar */}
        {waitingAccept && (
          <div className="mt-6 text-center">
            {!isCreator && <Hourglass className="duel-bounce-soft mx-auto h-12 w-12 text-amber-500" />}
            {isCreator ? (
              <>
                <div className="relative mx-auto mt-2 flex h-28 w-28 items-center justify-center" aria-hidden>
                  <span className="duel-radar-ring absolute inset-0 rounded-full border-4 border-green-300" />
                  <span className="duel-radar-ring absolute inset-0 rounded-full border-4 border-green-200" style={{ animationDelay: "0.7s" }} />
                  <span className="duel-radar-ring absolute inset-0 rounded-full border-4 border-amber-200" style={{ animationDelay: "1.4s" }} />
                  <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-[#D7FFB8] text-3xl shadow-[0_4px_0_#61B800]">🥊</span>
                </div>
                <p key={waitingMsgIdx} className="duel-wait-msg mt-2 min-h-7 text-xl font-black text-[#0B1F3A]" role="status" aria-live="polite">
                  {WAITING_MESSAGES[waitingMsgIdx]}
                  <span className="duel-wait-dot inline-block">.</span>
                  <span className="duel-wait-dot inline-block" style={{ animationDelay: "0.15s" }}>.</span>
                  <span className="duel-wait-dot inline-block" style={{ animationDelay: "0.3s" }}>.</span>
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-600">
                  Quando aceitar, começa para os dois.
                </p>
                <p className="mx-auto mt-3 inline-flex items-center gap-2 rounded-full bg-green-50 px-4 py-1.5 text-sm font-extrabold text-green-700 ring-1 ring-green-200">
                  <Timer className="h-4 w-4" />
                  Esperando há {String(Math.floor(waitingSeconds / 60)).padStart(2, "0")}:{String(waitingSeconds % 60).padStart(2, "0")}
                </p>
                <div>
                  <Button onClick={cancelChallenge} disabled={declining} variant="outline"
                          className="mt-4 h-11 border-2 border-slate-200 px-6 font-extrabold text-slate-600 hover:bg-slate-50">
                    {declining ? "Cancelando..." : "Cancelar desafio"}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="mt-3 text-lg font-extrabold text-[#0B1F3A]">
                  {firstName(duel.creator_name)} te desafiou!
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {ownQuizDuel
                    ? <>{totalQuestions} questões ao mesmo tempo · 30s cada · grátis.</>
                    : <>Entrada de 20 moedas · pote de 40 · {totalQuestions} questões · 30s cada.
                      {!hasPremiumAccess ? " Comunidade é Premium." : ""}</>}
                </p>
                {(ownQuizDuel || !trialLoaded || canPlayDuel) && (
                  <Button onClick={accept} disabled={accepting || (!ownQuizDuel && !trialLoaded)}
                          className="duel-pulse-ring mt-4 h-12 bg-green-600 px-8 text-base font-extrabold hover:bg-green-700">
                    <Play className="mr-2 h-5 w-5" />
                    {!ownQuizDuel && !trialLoaded ? "Preparando..." : accepting ? "Aceitando..." : ownQuizDuel ? "Aceitar desafio grátis" : <>Aceitar desafio · entrada 20 <PasseiCoin className="h-[1.15em] w-[1.15em]" /></>}
                  </Button>
                )}
                <Button onClick={declineChallenge} disabled={accepting || declining} variant="outline"
                        className="ml-2 mt-4 h-12 border-2 border-red-200 px-6 font-extrabold text-red-600 hover:bg-red-50">
                  {declining ? "Recusando..." : "Recusar desafio"}
                </Button>
              </>
            )}
            <div className="mt-5 rounded-xl bg-slate-50 p-3 text-left">
              <p className="text-sm font-bold text-slate-700">Convite para mandar:</p>
              <p className="mt-1 max-w-full break-words rounded-lg bg-white px-3 py-2 text-sm font-semibold text-slate-700 [overflow-wrap:anywhere]">{inviteText}</p>
              <div className="mt-2 flex max-w-full flex-wrap gap-2">
                <Input readOnly value={duelUrl} onFocus={(e) => e.target.select()} className="h-11 min-w-0 basis-full break-all bg-white text-xs sm:basis-auto sm:flex-1" />
                <Button variant="outline" onClick={copyLink} className="h-11 min-w-0 max-w-full flex-1 whitespace-normal font-bold sm:flex-none">
                  {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                  {copied ? "Copiado" : "Copiar link"}
                </Button>
                <a href={whatsappShareUrl(inviteText)} target="_blank" rel="noreferrer" className="min-w-0 max-w-full flex-1 sm:flex-none">
                  <Button className="h-11 min-w-0 max-w-full flex-1 whitespace-normal bg-[#25d366] font-bold shadow-[0_3px_0_#128c4a] hover:bg-[#2ee06f]">
                    <MessageCircle className="mr-2 h-4 w-4" /> WhatsApp
                  </Button>
                </a>
                <Button variant="outline" onClick={copyInvite} className="h-11 min-w-0 max-w-full flex-1 whitespace-normal font-bold sm:flex-none">
                  <Copy className="mr-2 h-4 w-4" /> Copiar convite
                </Button>
                <Button variant="outline" onClick={share} className="h-11 min-w-0 max-w-full flex-1 whitespace-normal font-bold sm:flex-none">
                  <Share2 className="mr-2 h-4 w-4" /> Compartilhar
                </Button>
              </div>
              {shareMsg && <p className="mt-2 text-sm text-green-700">{shareMsg}</p>}
            </div>
          </div>
        )}

        {!isParticipant && !hasVacancy && !myDone && (
          <p className="mt-6 rounded-xl bg-amber-50 p-4 text-center font-bold text-amber-800">
            {canCreateDuel ? "Este duelo já tem os dois jogadores. Crie o seu em Desafios!" : "Este duelo já tem os dois jogadores. Você pode assistir, torcer e palpitar na arquibancada."}
          </p>
        )}

        {acceptedFeedback && accepted && !attemptId && !myDone && (
          <p className="duel-pop mt-4 text-center text-base font-extrabold text-green-700" role="status">
            ✅ Desafio aceito! Preparando a contagem para os dois...
          </p>
        )}
        {attemptId && !result && !forfeitedBy && answeredCount >= totalQuestions && (
          <div className="mt-6 text-center">
            <p className="font-extrabold text-[#0B1F3A]">
              {finishingUi ? "Fechando seu placar..." : "Você respondeu tudo!"}
            </p>
            <Button
              onClick={() => void finish(answers, questions)}
              disabled={finishingUi}
              className="mt-3 h-12 bg-green-600 px-8 font-extrabold hover:bg-green-700">
              {finishingUi ? "Fechando..." : "Fechar meu placar"}
            </Button>
          </div>
        )}

        {/* Contagem sincronizada */}
        {counting && (
          <p className="mt-3 text-center text-sm font-extrabold text-slate-600" role="status">
            Prepare-se! Começa em {countdown}...
          </p>
        )}

        {/* Legado: duelo antigo, antes do simultâneo */}
        {legacy && canPlayDuel && !attemptId && !myDone && !callExpired && isParticipant && (
          <div className="mt-6 flex flex-wrap gap-3">
            <Button onClick={() => void beginAttempt()} className="bg-green-600 font-bold hover:bg-green-700">
              Começar duelo
            </Button>
            <Button variant="outline" onClick={share}><Share2 className="mr-2 h-4 w-4" /> Compartilhar link</Button>
          </div>
        )}

        {resumed && attemptId && !result && !callExpired && (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-center text-sm font-bold text-amber-800" role="status">
            ⚠️ Duelo retomado: vocês não estão mais respondendo ao mesmo tempo.
            {resumed.saved > 0 ? ` Suas ${resumed.saved} resposta${resumed.saved === 1 ? "" : "s"} já travada${resumed.saved === 1 ? "" : "s"} continua${resumed.saved === 1 ? "" : "m"} valendo.` : ""}
            {resumed.otherFinished ? " Seu amigo já terminou." : ""}
            {" "}O tempo total continua contando e decide empate nos acertos.
          </p>
        )}
        {legacy && canPlayDuel && !attemptId && !myDone && !callExpired && isParticipant && (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-center text-sm font-bold text-amber-800">
            ⚠️ Duelo antigo: cada um no seu tempo.
          </p>
        )}

        {/* Jogo */}
        {attemptId && !result && !forfeitedBy && !callExpired && questions[index] && (
          <div className="mt-4">

            <div className={currentFeedback === "wrong" || currentFeedback === "timeout" ? "duel-shake" : ""}>
              {!ehFlashcards && <p className="whitespace-pre-wrap font-semibold text-[#0B1F3A]">{questions[index].statement}</p>}
              {questions[index].image_url && (
                <img src={questions[index].image_url} alt="" className="mt-3 max-h-64 rounded-xl" />
              )}
              {ehFlashcards ? (() => {
                const info = flashInfo[questions[index].id];
                const certa = info ? questions[index].options[info.correct_index] : null;
                const marcar = (ok: boolean) => {
                  if (!info) return;
                  const errada = (info.correct_index + 1) % Math.max(1, questions[index].options.length);
                  void answer(ok ? info.correct_index : errada);
                };
                return (
                <div className="mt-4 grid gap-3">
                  <FlashcardFlip
                    pergunta={questions[index].statement}
                    resposta={certa ?? "Carregando resposta..."}
                    explicacao={info?.explanation}
                    virado={virado}
                    onVirar={() => setVirado((v) => !v)}
                    indice={index}
                  />
                  {virado && (
                    <div className="flex gap-2">
                      <button type="button" disabled={!info || selected?.questionId === questions[index].id} onClick={() => marcar(false)}
                        className="flex h-12 flex-1 items-center justify-center rounded-2xl bg-red-500 px-5 text-sm font-extrabold text-white shadow-[0_4px_0_#dc2626] disabled:opacity-50">✕ Errei</button>
                      <button type="button" disabled={!info || selected?.questionId === questions[index].id} onClick={() => marcar(true)}
                        className="flex h-12 flex-1 items-center justify-center rounded-2xl bg-[#58cc02] px-5 text-sm font-extrabold text-white shadow-[0_4px_0_#46a302] disabled:opacity-50">✓ Acertei</button>
                    </div>
                  )}
                </div> );
              })() : (() => { const trueFalse = detectTrueFalse(questions[index].options); return (
              <div className={trueFalse ? "mt-4 grid grid-cols-2 gap-3" : "mt-4 space-y-2"}>
                {questions[index].options.map((opt, i) => {
                  // Só acende se a seleção for DESTA questão. answers é
                  // histórico; usar ele aqui vazava verde pra próxima.
                  const chosen = selected?.questionId === questions[index].id && selected.option === i;
                  const isRight = selected?.questionId === questions[index].id && feedback !== null && correctIndex === i;
                  const style = isRight
                    ? "border-green-600 bg-green-100 ring-2 ring-green-300 duel-pop"
                    : chosen && currentFeedback === "correct"
                      ? "border-green-500 bg-green-100 duel-pop"
                      : chosen && (currentFeedback === "wrong" || currentFeedback === "timeout")
                        ? "border-red-400 bg-red-50"
                        : chosen
                          ? "border-green-500 bg-green-50"
                          : "border-slate-200 [@media(hover:hover)]:hover:border-green-500 [@media(hover:hover)]:hover:bg-green-50";
                  return (
                    <button key={`${questions[index].id}-${i}`}
                            onClick={(e) => { e.currentTarget.blur(); void answer(i); }}
                            disabled={selected?.questionId === questions[index].id}
                            className={`w-full rounded-xl border-2 p-3 text-left font-medium transition-colors duration-200 focus:outline-none [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow active:scale-[0.98] ${style}`}>
                      <span className={trueFalse ? "flex flex-col items-center gap-2 text-center" : "flex items-center justify-between gap-2"}>
                        {trueFalse ? (<>
                          <span className={`flex h-14 w-14 items-center justify-center rounded-full text-2xl font-black text-white ${trueFalse[i] === "F" ? "bg-[#FF9600]" : "bg-[#1CB0F6]"}`}>{trueFalse[i]}</span>
                          <span className="font-extrabold">{trueFalseLabel(trueFalse[i])}</span>
                        </>) : <span>{opt}</span>}
                        {isRight && <span className="shrink-0 rounded-full bg-green-600 px-2 py-0.5 text-xs font-black text-white">✅ certa</span>}
                        {chosen && currentFeedback === "wrong" && !isRight && <span className="shrink-0 text-sm">❌</span>}
                      </span>
                    </button>
                  );
                })}
              </div> ); })()}
            </div>

            {currentFeedback === "correct" && (
              <p className="duel-pop mt-4 text-center text-lg font-extrabold text-green-600">
                {combo >= 3 ? `🔥 Combo x${combo}! Mandou bem!` : "✅ Acertou!"}
              </p>
            )}
            {currentFeedback === "wrong" && (
              <p className="duel-pop mt-4 text-center text-lg font-extrabold text-red-500">
                ❌ Errou!{correctIndex != null ? " A certa está destacada em verde." : ""}
              </p>
            )}
            {currentFeedback === "timeout" && (
              <p className="duel-pop mt-4 text-center text-lg font-extrabold text-red-500">
                ⏰ Tempo esgotado!{correctIndex != null ? " A certa está destacada em verde." : ""}
              </p>
            )}
          </div>
        )}

        {/* Resultado / aguardando amigo terminar */}
        {myDone && !callExpired && (
          <div className={`text-center ${duel.other_finished || forfeitedBy ? "mt-3" : `mt-6 rounded-2xl p-5 ${iWon ? "bg-green-50" : tied ? "bg-amber-50" : "bg-slate-50"}`}`}>
            {!duel.other_finished && (<>
            <Trophy className={`mx-auto h-12 w-12 ${iWon ? "duel-bounce-soft text-amber-500" : "text-slate-400"}`} />
            <div className="mt-2 text-xl font-extrabold text-[#0B1F3A]">
              {duel.other_finished
                ? tied ? "🤝 Empate!" : iWon ? "🎉 Você ganhou o duelo!" : "🩹 Você perdeu e saiu machucado"
                : "Você terminou! Agora espera seu amigo terminar"}
            </div>
            {duel.other_finished && !tied && (
              <p className="mt-1 text-sm font-bold text-slate-600">
                {iWon
                  ? "Seu amigo saiu machucado, de curativo e olho roxo. 🥊"
                  : "Curativo, olho roxo e estrelinhas... pede a revanche! 🥊"}
              </p>
            )}
            <p className="mt-2 text-sm text-slate-700">
              Você: {myCorrectShown}/{totalQuestions} em {formatDuration(myDone.duration)}
              {bestCombo >= 2 && <> · maior combo x{bestCombo} 🔥</>}
              {duel.other_finished && duel.other_correct != null &&
                <> · Amigo: {otherCorrectShown}/{totalQuestions} em {formatDuration(duel.other_duration)}</>}
            </p>
            </>)}
            {!forfeitedBy && duel.other_finished && duel.other_correct != null && myDone.correct === duel.other_correct && (
              <p className="mx-auto mt-3 w-fit rounded-full bg-amber-100 px-4 py-1.5 text-sm font-extrabold text-amber-900">
                {tied
                  ? `⏱️ Empate total: ${myDone.correct} x ${duel.other_correct} acertos e mesmo tempo (${formatDuration(myDone.duration)})`
                  : `⏱️ Empate nos acertos (${myDone.correct} x ${duel.other_correct}): ${iWon ? "você ganhou" : `${otherName} ganhou`} no tempo, ${formatDuration(Math.min(myDone.duration, duel.other_duration || 0))} contra ${formatDuration(Math.max(myDone.duration, duel.other_duration || 0))} (${Math.abs(myDone.duration - (duel.other_duration || 0))}s mais rápido)`}
              </p>
            )}
            {duel.other_finished && series && (
              <p className="mx-auto mt-1 w-fit rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-extrabold text-slate-700">
                🏆 Série {series.mine} - {series.other} · {series.mine >= 2 ? "você fechou a série!" : series.other >= 2 ? `${otherName} fechou a série` : series.mine === 1 && series.other === 1 ? "próxima decide!" : "quem fizer 2 vitórias leva"}
              </p>
            )}
            {!duel.other_finished && otherLive && (
              <p className="mt-1 text-sm font-bold text-amber-700">
                Amigo respondendo agora: questão {Math.min(otherLive.current, totalQuestions)} de {totalQuestions}
              </p>
            )}

            {/* Fim do duelo, só dois botões claros: Revanche (questões
                novas da mesma matéria) e Revisar meus erros (só os
                meus). Conversinha fica discreta, abaixo dos botões. */}
            {duel.other_finished && otherId && (
              <div className="mx-auto mt-4 max-w-md">
                {rematchCallId && (
                  <p className="duel-pop mb-2 text-sm font-black text-[#0B1F3A]">
                    {tied ? `🤝 ${otherName} quer outra rodada!` : `🩹 ${otherName} pediu revanche!`}
                  </p>
                )}
                <div className="grid grid-cols-1 gap-3 [&>*]:min-w-0 [&_button]:w-full [&_button]:whitespace-normal [&_button]:leading-tight">
                  {rematchCallId && canCreateDuel ? (
                    <Button onClick={acceptRematch} disabled={acceptingRematch}
                            className="duel-pulse-ring h-14 rounded-full bg-[#58CC02] px-5 text-base font-black text-white shadow-[0_4px_0_#46A302] transition hover:bg-[#61E002] active:translate-y-0.5 active:shadow-none">
                      <Play className="mr-2 h-5 w-5" />
                      {acceptingRematch ? "Entrando..." : "Aceitar revanche"}
                    </Button>
                  ) : !canCreateDuel ? (
                    <Link to="/subscription" className="block">
                      <Button className="h-14 w-full rounded-full bg-[#58CC02] px-5 text-base font-black text-white shadow-[0_4px_0_#46A302] transition hover:bg-[#61E002] active:translate-y-0.5 active:shadow-none">
                        👑 Assinar para revanche
                      </Button>
                    </Link>
                  ) : iWon && !tied ? (
                    <Button disabled className="h-14 rounded-full bg-slate-100 px-5 text-base font-black text-slate-500">
                      <Hourglass className="mr-2 h-5 w-5" />
                      Aguardando revanche
                    </Button>
                  ) : (
                    <Button onClick={rematch} disabled={rematching || Boolean(rematchSentId)}
                            className="duel-pulse-ring h-14 rounded-full bg-[#58CC02] px-5 text-base font-black text-white shadow-[0_4px_0_#46A302] transition hover:bg-[#61E002] active:translate-y-0.5 active:shadow-none">
                      <RotateCcw className="mr-2 h-5 w-5" />
                      {rematching ? "Pedindo revanche..." : rematchSentId ? "Revanche pedida!" : "Revanche"}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void toggleReview()}
                    disabled={myDone.total - myDone.correct <= 0}
                    className="h-14 rounded-full border-2 border-[#58CC02] bg-white px-5 text-base font-black text-[#46A302] shadow-[0_4px_0_#D7FFB8] transition hover:bg-[#F4FFE8] active:translate-y-0.5 active:shadow-none disabled:border-slate-200 disabled:text-slate-400 disabled:shadow-none"
                  >
                    {myDone.total - myDone.correct > 0
                      ? `${showReview ? "Fechar" : "Revisar"} meus erros (${myDone.total - myDone.correct})`
                      : "Você acertou tudo 🎉"}
                  </Button>
                  <Link to="/desafios" className="block">
                    <Button
                      type="button"
                      variant="outline"
                      className="h-14 w-full rounded-full border-2 border-slate-200 bg-white px-5 text-base font-black text-slate-600 shadow-[0_4px_0_#E5E5E5] transition hover:bg-slate-50 active:translate-y-0.5 active:shadow-none"
                    >
                      Encerrar
                    </Button>
                  </Link>
                </div>
                <p className="mt-2 text-xs font-semibold text-slate-500">
                  Revanche: questões novas. Encerrar sai do duelo.
                </p>
                {rematchCallId && canPlayDuel && (
                  <Button onClick={declineRematch} disabled={acceptingRematch || declining} variant="ghost" size="sm"
                          className="mt-1 font-bold text-slate-500 hover:text-red-600">
                    {declining ? "Recusando..." : "Recusar revanche"}
                  </Button>
                )}
                {rematchDeclined && (
                  <p className="duel-pop mt-2 text-sm font-extrabold text-slate-600">
                    😢 {otherName} recusou a revanche.
                  </p>
                )}
                {rematchSentId && !rematchCallId && (
                  <p className="duel-pop mt-2 flex items-center justify-center gap-2 text-sm font-extrabold text-amber-700">
                    <Hourglass className="duel-bounce-soft h-4 w-4" />
                    Pedido enviado! Aguardando {otherName} aceitar.
                  </p>
                )}

                {showReview && (
                  <div className="mt-4 space-y-3 text-left">
                    {reviewLoading && (
                      <p className="rounded-2xl border-2 border-slate-200 bg-white p-4 text-center text-sm font-bold text-slate-600">
                        Carregando seus erros...
                      </p>
                    )}
                    {!reviewLoading && reviewError && (
                      <p className="rounded-2xl border-2 border-amber-200 bg-amber-50 p-4 text-center text-sm font-bold text-amber-900">
                        {reviewError}
                      </p>
                    )}
                    {!reviewLoading && reviewQuestions.map((q, qi) => {
                      const selectedOption = (q as WrongQuestion & { selected_option?: number }).selected_option;
                      return (
                        <article key={q.id} className="rounded-2xl border-2 border-slate-200 bg-white p-4 shadow-[0_3px_0_#E5E5E5]">
                          <p className="text-xs font-black uppercase tracking-wide text-[#46A302]">Meu erro {qi + 1}</p>
                          <p className="mt-1 whitespace-pre-wrap font-extrabold text-[#0B1F3A]">{q.statement}</p>
                          <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">
                            Sua resposta: {selectedOption == null || selectedOption < 0 ? "não respondeu" : q.options[selectedOption] || "não respondeu"}
                          </p>
                          <p className="mt-2 rounded-xl bg-[#D7FFB8] px-3 py-2 text-sm font-bold text-[#2F6B00]">
                            Certa: {q.options[q.correct_index]}
                          </p>
                          {q.explanation && (
                            <p className="mt-2 text-sm font-semibold text-slate-600">{q.explanation}</p>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}

                <DuelResultChat
                  duelId={duel.id}
                  myName={isCreator ? duel.creator_name : duel.opponent_name || "Você"}
                  otherName={otherName}
                  iWon={iWon}
                  tied={tied}
                />
              </div>
            )}

            {!duel.other_finished && (
              <div className="mt-4 flex justify-center">
                <Button variant="ghost" size="sm" onClick={share} className="text-slate-500">
                  <Share2 className="mr-1.5 h-3.5 w-3.5" /> Mandar link
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
