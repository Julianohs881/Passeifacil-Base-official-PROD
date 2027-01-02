import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { acceptDuelDetailed, declineDuel, duelCallExpired, duelDeclinedLocally, fetchDuel, fetchMyDuels, fetchOpenDuelChallenges, duelQuizLabel } from "@/lib/gamification";
import { useDuelTrial } from "@/lib/useDuelTrial";
import { normalizeSubject } from "@/lib/duelPresence";
import { DuelMascot, duelMascotCss } from "./DuelMascots";
import PasseiCoin from "@/components/Gamification/PasseiCoin";

interface PendingDuel {
  id: string;
  subject: string | null;
  status: string;
  created_at: string;
  creator_name: string;
  opponent_name: string | null;
  i_am_creator: boolean;
  accepted_at: string | null;
  question_count?: number | null;
  is_own_quiz?: boolean | null;
  source_quiz_id?: string | null;
  source_quiz_title?: string | null;
  source_quiz_subject?: string | null;
  kind?: "direct" | "open";
}

/** Revanche detectada sem migration: existe duelo anterior concluído
 * entre os mesmos dois, mesma matéria, criado antes desta chamada.
 * Quem ganhou aquela aparece de troféu chamando, quem perdeu aparece
 * machucado (curativo e olho roxo). */
interface RematchInfo {
  creatorWon: boolean;
}

const POLL_MS = 8000;
// Caixinha do convite aberto (para todos online): aparece no canto
// como mensagem rápida, fica poucos segundos e sai sozinha, sem
// travar a tela de quem está estudando. Cada convite aparece uma
// vez só neste aparelho; depois continua achável em Desafios.
const OPEN_TOAST_MS = 12000;
const OPEN_TOAST_SEEN_KEY = "pf_open_duel_toast_seen_v1";
function readOpenToastSeen(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(OPEN_TOAST_SEEN_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : [];
  } catch { return []; }
}
function writeOpenToastSeen(ids: string[]) {
  try {
    localStorage.setItem(OPEN_TOAST_SEEN_KEY, JSON.stringify(ids.slice(-80)));
  } catch { /* segue sem guardar */ }
}
// "Não aceitar agora" esconde o mascotinho até começar outro quiz:
// guarda em qual quiz a pessoa estava (ou nenhum) e se já saiu dele.
const SNOOZE_KEY = "pf_duel_notice_snooze_until_quiz";
interface SnoozeState { quizPath: string; leftQuiz: boolean; duelIds?: string[] }
function readSnooze(): SnoozeState | null {
  try {
    const raw = localStorage.getItem(SNOOZE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SnoozeState;
    // Adiamento antigo era global e escondia convite NOVO no quiz:
    // sem duelIds, descarta para o mascotinho voltar a aparecer.
    if (!Array.isArray(parsed.duelIds) || parsed.duelIds.length === 0) {
      localStorage.removeItem(SNOOZE_KEY);
      return null;
    }
    return parsed;
  } catch { return null; }
}
function writeSnooze(state: SnoozeState | null) {
  try {
    if (state) localStorage.setItem(SNOOZE_KEY, JSON.stringify(state));
    else localStorage.removeItem(SNOOZE_KEY);
  } catch { /* segue sem guardar */ }
}
/** Mesmo amigo + mesma matéria + mesmo tamanho = mesmo convite na
 * tela, mesmo com ids diferentes (direto + aberto, ou vários
 * abertos). Sem juntar, "Não aceitar agora" fechava um e o gêmeo
 * aparecia na hora, parecendo que o botão não fechava. */
function callKey(d: Pick<PendingDuel, "creator_name" | "subject" | "question_count">) {
  return `${normalizeSubject(d.creator_name)}|${normalizeSubject(d.subject || "")}|${d.question_count || 10}`;
}

const noticeCss = `
@keyframes duel-notice-in { 0%{transform:translateY(28px) scale(.92) rotate(2deg);opacity:0} 60%{transform:translateY(-6px) scale(1.02) rotate(-1deg);opacity:1} 100%{transform:translateY(0) scale(1) rotate(0);opacity:1} }
@keyframes duel-notice-wiggle { 0%,100%{transform:rotate(0)} 25%{transform:rotate(-1.2deg)} 75%{transform:rotate(1.2deg)} }
@keyframes duel-toast-bar { from{width:100%} to{width:0%} }
.duel-toast-bar{animation:duel-toast-bar 12s linear both}
.duel-notice{animation:duel-notice-in .45s cubic-bezier(.2,1.4,.4,1) both}
.duel-notice-card{animation:duel-notice-wiggle 1.6s ease-in-out infinite}
@media (prefers-reduced-motion: reduce){.duel-notice,.duel-notice-card,.duel-toast-bar{animation:none!important}}
`;


/**
 * Mascotinho global do desafiado: quando existe duelo aguardando o
 * aceite do usuário logado, ele aparece pulando em qualquer tela
 * (home, quiz, Desafios...) chamando "Eu te desafio!".
 * Aceitar grava o aceite no servidor e entra no duelo já na
 * contagem sincronizada. "Não aceitar agora" esconde o mascotinho
 * e ele só volta quando começar outro quiz, sem apagar o desafio.
 * Também mostra convite aberto da comunidade (botão Desafiar de
 * dentro do quiz) e avisa o criador quando alguém aceita o dele.
 * Polling leve de 8s.
 */
export default function DuelChallengeNotice() {
  const { user, isPro, isAdmin, isProfileLoaded, userProfile, refreshProfile } = useAuth() as any;
  const { trial, refreshTrial } = useDuelTrial(user?.id);
  const hasPremiumAccess = Boolean(isPro?.() || isAdmin || trial?.is_premium);
  const canPlayDuel = Boolean(hasPremiumAccess || trial?.can_play);
  const premiumGate = Boolean(isProfileLoaded && userProfile && !hasPremiumAccess);
  const navigate = useNavigate();
  const location = useLocation();
  const [pending, setPending] = useState<PendingDuel[]>([]);
  const [acceptedMine, setAcceptedMine] = useState<PendingDuel | null>(null);
  const [rematches, setRematches] = useState<Record<string, RematchInfo | null>>({});
  const rematchCache = useRef<Record<string, RematchInfo | null>>({});
  const [accepting, setAccepting] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Adiados em estado do React (não só localStorage lido no render):
  // clicar "Não aceitar agora" fecha na hora mesmo se o navegador
  // barrar localStorage.
  const [snoozedIds, setSnoozedIds] = useState<string[]>(() => readSnooze()?.duelIds || []);
  const acceptingRef = useRef(false);
  // Caixinha rápida do convite aberto: foto do convite exibido,
  // ids já vistos neste aparelho e o instante em que a tela abriu
  // (só avisa desafio aberto com a pessoa online, sem despejar
  // convite antigo de até 2h ao entrar no site).
  const [openToast, setOpenToast] = useState<PendingDuel | null>(null);
  const [openToastSeen, setOpenToastSeen] = useState<string[]>(() => readOpenToastSeen());
  const mountedAtRef = useRef(Date.now());
  const openToastTimerRef = useRef<number | null>(null);

  const onDuelPage = location.pathname.startsWith("/duelo/");
  // Em Desafios as chamadas já são cards na tela: popup duplicaria.
  const onDesafiosPage = location.pathname === "/desafios";
  const onAuthPage = ["/login", "/register", "/auth/callback", "/forgot-password", "/reset-password"]
    .includes(location.pathname);

  const refresh = useCallback(async () => {
    if (!user) {
      setPending([]);
      return;
    }
    // Diretos e abertos em paralelo: convite aberto lançado de
    // dentro do quiz aparece no mascotinho do recebedor mesmo se
    // my_duels demorar ou falhar.
    const [duels, openChallenges] = await Promise.all([
      fetchMyDuels() as Promise<PendingDuel[]>,
      fetchOpenDuelChallenges(5),
    ]);
    const now = Date.now();
    const pendingRaw = duels.filter(
      (d) =>
        !d.i_am_creator &&
        !duelDeclinedLocally(d.id) &&
        !d.accepted_at &&
        d.status === "open" &&
        // Chamada direta velha expira em 24h e não fica chamando
        // para sempre (banco também expira em my_duels).
        !duelCallExpired(d)
    );
    // Chamadas repetidas do mesmo amigo/matéria viram uma só, a mais
    // recente (my_duels vem do mais novo para o mais antigo).
    const seenCalls = new Set<string>();
    const pendingList = pendingRaw.filter((d) => {
      if (seenCalls.has(callKey(d))) return false;
      seenCalls.add(callKey(d));
      return true;
    });
    // Convite aberto da comunidade (Desafiar de dentro do quiz):
    // entra na mesma fila do mascotinho, depois dos diretos.
    const openAsPending: PendingDuel[] = openChallenges
      .filter((o) => !o.is_mine && !duelDeclinedLocally(o.id))
      .map((o) => ({
        id: o.id, subject: o.subject, status: "open",
        created_at: o.created_at, creator_name: o.creator_name,
        opponent_name: null, i_am_creator: false, accepted_at: null,
        question_count: o.question_count,
        is_own_quiz: Boolean(o.is_own_quiz),
        source_quiz_id: o.source_quiz_id,
        source_quiz_title: o.source_quiz_title,
        source_quiz_subject: o.source_quiz_subject,
        kind: "open" as const,
      }));
    // Junta direto + aberto e abertos repetidos do mesmo amigo:
    // um card só por amigo/matéria/tamanho.
    const seenAll = new Set(pendingList.map(callKey));
    const openUnique = openAsPending.filter((o) => {
      if (seenAll.has(callKey(o))) return false;
      seenAll.add(callKey(o));
      return true;
    });
    setPending([...pendingList, ...openUnique]);

    // Alguém aceitou o meu duelo (direto ou aberto): mascotinho
    // chama para entrar, mesmo no meio de um quiz, mas só por
    // 2 minutos. Demorou, o servidor expira (migration 32),
    // devolve as moedas dos dois e o mascotinho some sozinho,
    // liberando o próximo convite da fila. Quem estava com o
    // app fechado não volta e encontra convite velho chamando.
    const acceptedCandidates = duels
      .filter(
        (d) =>
          d.accepted_at && d.status === "open" &&
          Date.now() - new Date(d.accepted_at).getTime() < 2 * 60 * 1000 &&
          !duelDeclinedLocally(`accepted_${d.id}`)
      )
      .sort((a, b) =>
        new Date(b.accepted_at as string).getTime() -
        new Date(a.accepted_at as string).getTime());
    // Duelo aceito que eu já entrei/terminei não chama de novo:
    // sem isto o aviso abria o duelo antigo enquanto o novo esperava.
    let mineAccepted: PendingDuel | null = null;
    for (const cand of acceptedCandidates) {
      const info = await fetchDuel(cand.id);
      if (info && (info.my_attempt_id || info.my_correct != null)) continue;
      mineAccepted = cand;
      break;
    }
    setAcceptedMine(mineAccepted);

    // Revanche? Procura duelo anterior aceito entre os mesmos dois,
    // mesma matéria, até 7 dias antes desta chamada, e confere o
    // resultado dele uma vez por chamada (cache). Sem migration:
    // my_duels + get_duel que já existem.
    for (const call of pendingList.slice(0, 3)) {
      if (call.id in rematchCache.current) continue;
      const previous = duels.find(
        (d) =>
          d.id !== call.id &&
          d.accepted_at &&
          (d.question_count || 10) === (call.question_count || 10) &&
          (d.subject || "") === (call.subject || "") &&
          new Date(d.created_at).getTime() < new Date(call.created_at).getTime() &&
          new Date(call.created_at).getTime() - new Date(d.created_at).getTime() <
            7 * 24 * 60 * 60 * 1000 &&
          ((d.creator_name === call.creator_name && d.opponent_name === call.opponent_name) ||
            (d.creator_name === call.opponent_name && d.opponent_name === call.creator_name))
      );
      if (!previous) {
        rematchCache.current[call.id] = null;
        continue;
      }
      const info = await fetchDuel(previous.id);
      if (!info || info.my_correct == null || !info.other_finished || info.other_correct == null) {
        // Anterior ainda não terminou para os dois: tenta de novo no
        // próximo polling, sem gravar no cache.
        continue;
      }
      const creatorScore = info.other_correct;
      const myScore = info.my_correct;
      const creatorDuration = info.other_duration ?? Infinity;
      const myDuration = info.my_duration ?? Infinity;
      if (creatorScore === myScore && creatorDuration === myDuration) {
        rematchCache.current[call.id] = null; // empate: chamada comum
      } else {
        rematchCache.current[call.id] = {
          creatorWon:
            creatorScore > myScore ||
            (creatorScore === myScore && creatorDuration < myDuration),
        };
      }
    }
    setRematches({ ...rematchCache.current });
  }, [user]);

  useEffect(() => {
    if (!user) return;
    refresh();
    const timer = window.setInterval(refresh, POLL_MS);
    const onFocus = () => refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user, refresh, location.pathname]);

  // Adiamento até o próximo quiz: saiu do quiz em que adiou, o
  // próximo quiz que abrir libera o mascotinho de novo.
  const quizPath = location.pathname.startsWith("/quiz/") ? location.pathname : "";
  useEffect(() => {
    const snooze = readSnooze();
    if (!snooze) return;
    if (!quizPath && snooze.quizPath) {
      writeSnooze({ ...snooze, leftQuiz: true });
    } else if (quizPath && (snooze.leftQuiz || snooze.quizPath !== quizPath)) {
      writeSnooze(null);
      setSnoozedIds([]);
    }
  }, [quizPath]);

  // Adiamento vale só para o convite adiado: convite novo que chega
  // com a pessoa fazendo quiz aparece na hora no mascotinho.
  const snoozedSet = new Set(snoozedIds);
  // Um convite por vez na tela: o aceito aguardando entrada vem
  // primeiro, depois o desafio direto (mascotinho). Convite aberto
  // para todos NÃO entra nessa fila persistente: vira só a
  // caixinha rápida no canto, uma vez por convite.
  const directDuel =
    (acceptedMine && !snoozedSet.has(acceptedMine.id) ? acceptedMine : null) ||
    pending.find((d) => d.kind !== "open" && !snoozedSet.has(d.id)) ||
    null;

  // Caixinha rápida: próximo convite aberto ainda não visto,
  // aberto com a pessoa online (folga de 20s do polling) e que
  // não é dela (is_mine já filtrado na busca). Sem caixinha por
  // cima do mascotinho de desafio direto/aceito.
  const openToastSeenSet = new Set(openToastSeen);
  const nextOpenToast = !directDuel && !openToast
    ? pending.find((d) =>
        d.kind === "open" &&
        !openToastSeenSet.has(d.id) &&
        !snoozedSet.has(d.id) &&
        new Date(d.created_at).getTime() >= mountedAtRef.current - 20000)
    : undefined;
  useEffect(() => {
    if (!nextOpenToast || onDuelPage || onAuthPage) return;
    setOpenToast(nextOpenToast);
    setOpenToastSeen((ids) => {
      const next = [...new Set([...ids, nextOpenToast.id])];
      writeOpenToastSeen(next);
      return next;
    });
    setError(null);
    if (openToastTimerRef.current) window.clearTimeout(openToastTimerRef.current);
    openToastTimerRef.current = window.setTimeout(() => {
      setOpenToast(null);
      setError(null);
    }, OPEN_TOAST_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextOpenToast?.id, onDuelPage, onAuthPage]);
  useEffect(() => () => {
    if (openToastTimerRef.current) window.clearTimeout(openToastTimerRef.current);
  }, []);

  if (!user || onDuelPage || onAuthPage) return null;
  // Em Desafios o desafio direto já é card na tela (mascotinho
  // duplicaria), mas a caixinha rápida do convite aberto aparece
  // igual para todos online, inclusive ali.
  const duel = directDuel && !onDesafiosPage ? directDuel : openToast;
  if (!duel) return null;
  const isOpenToast = Boolean(openToast && duel.id === openToast.id && duel.kind === "open");
  const isAcceptedMine = Boolean(acceptedMine && duel.id === acceptedMine.id);

  const firstName = ((isAcceptedMine
    ? (duel.i_am_creator ? duel.opponent_name : duel.creator_name)
    : duel.creator_name) || "Um amigo").split(" ")[0];
  const rematch = isAcceptedMine ? null : rematches[duel.id] || null;
  const canPlayThisDuel = canPlayDuel || Boolean(duel.is_own_quiz);

  const accept = async () => {
    if (isAcceptedMine) {
      try { localStorage.setItem(`pf_duel_declined_accepted_${duel.id}`, "1"); } catch { /* segue */ }
      setAcceptedMine(null);
      navigate(`/duelo/${duel.id}`);
      return;
    }
    if (acceptingRef.current) return;
    setAccepting(true);
    setError(null);
    if (!canPlayThisDuel) {
      const [profileOk, freshTrial] = await Promise.all([
        refreshProfile?.(),
        refreshTrial(),
      ]);
      if (!profileOk && !freshTrial?.can_play && !freshTrial?.is_premium) {
        setAccepting(false);
        navigate("/subscription");
        return;
      }
    }
    acceptingRef.current = true;
    const { data: accepted, error: acceptError } = await acceptDuelDetailed(duel.id);
    acceptingRef.current = false;
    setAccepting(false);
    void refreshTrial();
    if (accepted) {
      // Entra no duelo já aceito: a tela mostra a contagem
      // sincronizada e os dois começam juntos.
      if (openToastTimerRef.current) window.clearTimeout(openToastTimerRef.current);
      setOpenToast(null);
      navigate(`/duelo/${duel.id}`);
    } else {
      // Erro na caixinha: ela fica até a pessoa fechar, para dar
      // tempo de ler (não some no meio da leitura).
      if (isOpenToast && openToastTimerRef.current) {
        window.clearTimeout(openToastTimerRef.current);
        openToastTimerRef.current = null;
      }
      setError(
        acceptError?.includes("premium_necessario_duelo_comunidade")
          ? "Duelo da comunidade é Premium. Assine para aceitar."
          : acceptError?.includes("sem duelos gratis restantes")
            ? "Quem criou não é Premium. Para jogar na comunidade, ele precisa assinar."
            : duel.is_own_quiz ? "Não deu para aceitar agora. Tenta de novo." : "Não deu para aceitar agora. Confira suas moedas da entrada e tenta de novo."
      );
      refresh();
    }
  };

  const decline = async () => {
    if (declining) return;
    setDeclining(true);
    await declineDuel(duel.id);
    void refreshTrial();
    setDeclining(false);
    // Recusou: some a fila inteira desse amigo, sem pipocar o próximo.
    setPending((list) => list.filter((d) => d.creator_name !== duel.creator_name));
    refresh();
  };

  const snooze = () => {
    // Não aceitou agora: este convite some na hora e só volta no
    // próximo quiz. Esconde também os gêmeos (mesmo amigo/matéria/
    // tamanho com outro id), senão o próximo da fila parece o
    // mesmo card e o botão parece não fechar. Convite de outro
    // amigo continua aparecendo neste quiz.
    const twins = pending.filter((d) => callKey(d) === callKey(duel)).map((d) => d.id);
    const nextIds = [...new Set([...snoozedIds, duel.id, ...twins])];
    setSnoozedIds(nextIds);
    writeSnooze({ quizPath, leftQuiz: false, duelIds: nextIds });
    if (isAcceptedMine) {
      try { localStorage.setItem(`pf_duel_declined_accepted_${duel.id}`, "1"); } catch { /* segue */ }
      setAcceptedMine(null);
    }
    setError(null);
  };

  // Caixinha pequena do convite aberto: canto da tela, sem travar
  // nada, some sozinha em poucos segundos. "Agora não" só fecha
  // aqui; o convite continua aberto para os outros e em Desafios.
  if (isOpenToast) {
    const dismissToast = () => {
      if (openToastTimerRef.current) window.clearTimeout(openToastTimerRef.current);
      setOpenToast(null);
      setError(null);
    };
    return (
      <div className="duel-notice fixed bottom-20 right-3 z-50 w-[calc(100vw-1.5rem)] max-w-[320px] sm:bottom-4 sm:right-4" role="status" aria-live="polite">
        <style>{noticeCss}</style>
        <div className="relative overflow-hidden rounded-2xl border-2 border-green-300 bg-white p-3 shadow-2xl">
          <p className="text-sm font-black leading-tight text-slate-800">
            🥊 {firstName} abriu um desafio
          </p>
          {duelQuizLabel(duel) && (
            <p className="mt-0.5 text-xs font-bold leading-snug text-slate-700">
              📚 {duelQuizLabel(duel)}
            </p>
          )}
          <p className="mt-0.5 text-xs font-semibold text-slate-500">
            {!duelQuizLabel(duel) && duel.subject ? `${duel.subject} · ` : ""}{duel.question_count || 10} {/^flashcards\b/i.test(String(duel.source_quiz_title || duel.subject || "")) ? "cartões" : "questões"} · {duel.is_own_quiz ? "grátis" : "entrada 20 moedas · pote de 40"}
          </p>
          {error && <p className="mt-2 rounded-lg bg-red-50 px-2 py-1.5 text-xs font-semibold text-red-700">{error}</p>}
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <Button
              onClick={accept}
              disabled={accepting}
              className="h-9 bg-green-600 text-sm font-black shadow-[0_3px_0_#166534] transition hover:bg-green-500 active:translate-y-0.5 active:shadow-none"
            >
              {accepting ? "Entrando..." : !canPlayThisDuel ? "👑 Premium" : "Aceitar"}
            </Button>
            <Button
              onClick={dismissToast}
              disabled={accepting}
              variant="outline"
              className="h-9 border-2 text-sm font-bold text-slate-600"
            >
              Agora não
            </Button>
          </div>
          {!error && (
            <div className="absolute inset-x-0 bottom-0 h-1 bg-green-100" aria-hidden>
              <div className="duel-toast-bar h-full bg-green-500" />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="duel-notice fixed bottom-4 left-4 right-4 z-50 mx-auto w-auto max-w-sm sm:left-auto sm:mx-0" role="alert">
      <style>{duelMascotCss + noticeCss}</style>
      <div className="duel-notice-card relative overflow-hidden rounded-3xl border-2 border-green-300 bg-white p-4 shadow-2xl">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-2 bg-gradient-to-r from-green-500 via-yellow-400 to-orange-500" aria-hidden />
        {rematch ? (
          <div>
            <div className="speech-bubble relative rounded-2xl rounded-bl-sm bg-green-600 px-3 py-2 text-white shadow">
              <p className="text-base font-black leading-tight">
                {rematch.creatorWon
                  ? `🏆 ${firstName} ganhou a última e quer revanche!`
                  : `🩹 ${firstName} saiu machucado e quer revanche!`}
              </p>
              <p className="mt-0.5 text-sm font-semibold text-green-50">
                {rematch.creatorWon
                  ? "Você saiu machucado... vai deixar assim?"
                  : "Você é o vencedor. Defende o troféu?"}{" "}
{duel.subject ? `Revanche de ${duel.subject}` : "Revanche"} · {duel.question_count || 10} questões · {duel.is_own_quiz ? "grátis" : <>entrada 20 <PasseiCoin className="h-[1.15em] w-[1.15em]" /> · pote fecha em 40 no aceite</>}
              </p>
            </div>
            <div className="mt-1 flex items-end justify-center gap-1" aria-hidden>
              <div className="-mb-4 origin-bottom scale-[0.62]">
                <DuelMascot mood={rematch.creatorWon ? "win" : "bruised"} variant="orange" flip />
              </div>
              <span className="mb-8 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-4 border-white bg-[#0B1F3A] text-xs font-black text-white shadow-lg">
                VS
              </span>
              <div className="-mb-4 origin-bottom scale-[0.62]">
                <DuelMascot mood={rematch.creatorWon ? "bruised" : "win"} variant="green" />
              </div>
            </div>
            <div className="flex justify-between px-4 text-xs font-extrabold text-slate-600">
              <span className="max-w-[45%] truncate">{firstName} {rematch.creatorWon ? "🏆" : "🩹"}</span>
              <span>Você {rematch.creatorWon ? "🩹" : "🏆"}</span>
            </div>
            {pending.length > 1 && (
              <p className="mt-1.5 text-xs font-bold text-slate-500">
                +{pending.length - 1} outro{pending.length > 2 ? "s" : ""} desafio{pending.length > 2 ? "s" : ""} esperando
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-end gap-2">
            <div className="-mb-3 -ml-2 shrink-0 origin-bottom-left scale-[0.72]">
              <DuelMascot mood="waiting" variant="orange" flip />
            </div>
            <div className="min-w-0 flex-1 pb-1">
              <div className="speech-bubble relative rounded-2xl rounded-bl-sm bg-green-600 px-3 py-2 text-white shadow">
                <p className="text-base font-black leading-tight">
                  {isAcceptedMine
                    ? (duel.i_am_creator
                      ? `${firstName} aceitou seu desafio! 🥊`
                      : `Seu duelo com ${firstName} já foi aceito! 🥊`)
                    : `${firstName}: Eu te desafio! 🥊`}
                </p>
                <p className="mt-0.5 text-sm font-semibold text-green-50">
{duel.subject ? `Duelo de ${duel.subject}` : "Duelo"} · {duel.question_count || 10} questões · {duel.is_own_quiz ? "grátis" : <>entrada 20 <PasseiCoin className="h-[1.15em] w-[1.15em]" /> · {isAcceptedMine ? "entra em até 2 minutos, senão expira e devolve as moedas" : "pote fecha em 40 no aceite"}</>}
                </p>
              </div>
              {pending.length > 1 && (
                <p className="mt-1.5 text-xs font-bold text-slate-500">
                  +{pending.length - 1} outro{pending.length > 2 ? "s" : ""} desafio{pending.length > 2 ? "s" : ""} esperando
                </p>
              )}
            </div>
          </div>
        )}
        {premiumGate && !duel.is_own_quiz && !isAcceptedMine && (
          <p className={`mt-2 rounded-lg px-3 py-2 text-sm font-bold ${canPlayDuel ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-800"}`}>
            {canPlayDuel
              ? "Premium ativo para duelo da comunidade."
              : "Duelo da comunidade é Premium 👑 Assistir, torcer e palpitar continua liberado."}
          </p>
        )}
        {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button
            onClick={accept}
            disabled={accepting}
            className="col-span-2 h-11 bg-green-600 text-base font-black shadow-[0_4px_0_#166534] transition hover:bg-green-500 active:translate-y-0.5 active:shadow-none"
          >
            {accepting ? "Entrando..." : isAcceptedMine ? "Entrar no duelo agora 🥊" : !canPlayThisDuel ? "👑 Assinar Premium para jogar" : duel.is_own_quiz ? (rematch ? "Aceitar revanche grátis" : "Aceitar desafio grátis") : rematch ? <>Aceitar revanche · 20 <PasseiCoin className="h-[1.15em] w-[1.15em]" /></> : <>Aceitar desafio · 20 <PasseiCoin className="h-[1.15em] w-[1.15em]" /></>}
          </Button>
          {!isAcceptedMine && (
          <Button
            onClick={decline}
            disabled={accepting || declining}
            variant="outline"
            className="h-11 border-2 border-red-200 font-bold text-red-600 hover:bg-red-50"
          >
            {declining ? "Recusando..." : "Recusar"}
          </Button>
          )}
          <Button
            onClick={snooze}
            disabled={accepting}
            variant="outline"
            className={`h-11 border-2 font-bold text-slate-600 ${isAcceptedMine ? "col-span-2" : ""}`}
          >
            Não aceitar agora
          </Button>
        </div>
      </div>
    </div>
  );
}
