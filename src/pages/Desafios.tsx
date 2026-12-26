import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Flame, Target, Swords, RotateCcw, Users, Copy, Check, Share2, MessageCircle } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  acceptDuelDetailed,
  cancelDuel,
  createDuelDetailed,
  declineDuel,
  duelDeclinedLocally,
  fetchDuelSubjectSuggestions,
  fetchDuelWeekRanking,
  fetchMyDuels,
  fetchOpenDuelChallenges,
  fetchOpenDuelChallengesDetailed,
  fetchStudyStreak,
  duelCallExpired,
  isOpenDuelDuplicateError,
  OPEN_DUEL_DUPLICATE_MESSAGE,
  type DuelQuestionCount,
  type DuelSubjectSuggestion,
} from "@/lib/gamification";
import { normalizeSubject, subjectMatches, useDuelPresence } from "@/lib/duelPresence";
import CommunityDuelFeed from "@/components/Gamification/CommunityDuelFeed";
import { DuelMascot, duelMascotCss, type MascotMood } from "@/components/Gamification/DuelMascots";
import { detectDuelRematch, type DuelRematchInfo } from "@/lib/duelRematch";
import { copyText, duelInviteText, shareOrCopyText, whatsappShareUrl } from "@/lib/shareLink";
import { useDuelTrial } from "@/lib/useDuelTrial";
import DuelPremiumGate, { isDuelPremiumError } from "@/components/Gamification/DuelPremiumGate";
import DuelCoinsCard from "@/components/Gamification/DuelCoinsCard";
import PasseiCharacter from "@/components/PasseiCharacters";
import PasseiCoin from "@/components/Gamification/PasseiCoin";

/**
 * Desafios (teste): sequência/meta do dia, duelo com quem está online
 * ou por link, só chamadas pendentes, revisão de erradas e top ajudantes.
 */
export default function Desafios() {
  const { user, userProfile, isPro, isAdmin, isProfileLoaded, refreshProfile } = useAuth() as any;
  const { trial, refreshTrial } = useDuelTrial(user?.id);
  const hasPremiumAccess = Boolean(isPro?.() || isAdmin || trial?.is_premium);
  const canPlayDuel = Boolean(hasPremiumAccess || trial?.can_play);
  const trialLoaded = trial !== null || hasPremiumAccess;
  const premiumGate = Boolean(isProfileLoaded && userProfile && trialLoaded && !canPlayDuel);
  const navigate = useNavigate();
  const location = useLocation();
  // Meta sem piscar "-": mostra a última conhecida DESTE usuário
  // NESTE dia (America/Sao_Paulo) enquanto busca a nova. Cache antigo
  // sem usuário/data vazava a meta de outra conta e do dia anterior.
  type StudyStreak = { streak_days: number; answered_today: number; daily_goal: number };
  const streakCacheKey = (userId: string) =>
    `pf_streak_cache:${userId}:${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date())}`;
  const readStreakCache = (userId?: string | null): StudyStreak | null => {
    try {
      localStorage.removeItem("pf_streak_cache");
      if (!userId) return null;
      const parsed = JSON.parse(localStorage.getItem(streakCacheKey(userId)) || "null");
      if (!parsed || typeof parsed.streak_days !== "number" ||
          typeof parsed.answered_today !== "number" ||
          typeof parsed.daily_goal !== "number") return null;
      return parsed;
    } catch { return null; }
  };
  const [streak, setStreak] = useState<StudyStreak | null>(null);
  const [weekRanking, setWeekRanking] = useState<any[] | null>(null);
  const [showRanking, setShowRanking] = useState(false);
  const [subject, setSubject] = useState("");
  const [questionCount, setQuestionCount] = useState<DuelQuestionCount>(10);
  const [suggestions, setSuggestions] = useState<DuelSubjectSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [duels, setDuels] = useState<any[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdLink, setCreatedLink] = useState<string | null>(null);
  const [createdSubject, setCreatedSubject] = useState<string>("");
  const [inviteCopied, setInviteCopied] = useState(false);
  const [copied, setCopied] = useState(false);
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [rematches, setRematches] = useState<Record<string, DuelRematchInfo | null>>({});
  const [openChallenges, setOpenChallenges] = useState<any[]>([]);
  const [openChallengesError, setOpenChallengesError] = useState<string | null>(null);
  const [acceptingOpenId, setAcceptingOpenId] = useState<string | null>(null);
  const rematchCache = useRef<Record<string, DuelRematchInfo | null>>({});

  // Premium concedido com a página aberta libera sem recarregar.
  useEffect(() => { refreshProfile?.(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setStreak(readStreakCache(user?.id));
    if (!user?.id) return;
    const userId = user.id;
    fetchStudyStreak().then((s) => {
      if (s) {
        setStreak(s);
        try { localStorage.setItem(streakCacheKey(userId), JSON.stringify(s)); } catch { /* segue */ }
      }
    });
    fetchMyDuels().then(setDuels);
    fetchDuelSubjectSuggestions().then(setSuggestions);
    fetchDuelWeekRanking().then((rows) => setWeekRanking(rows ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Convites abertos: só chama a RPC com usuário logado (chamar
  // antes da sessão restaurar devolvia erro no painel) e repete a
  // cada 8s para o convite lançado de dentro do quiz aparecer aqui
  // e o erro sumir sozinho quando a RPC voltar.
  const loadOpenChallenges = () =>
    fetchOpenDuelChallengesDetailed(10).then((result) => {
      setOpenChallenges(result.data);
      setOpenChallengesError(result.error);
    });
  useEffect(() => {
    if (!user) return;
    loadOpenChallenges();
    const t = window.setInterval(loadOpenChallenges, 8000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Link "Ver em Desafios" do painel Desafiar no quiz cai direto
  // na seção de convites abertos, mesmo ela só montando depois
  // que a lista carrega.
  useEffect(() => {
    if (location.hash !== "#convites-abertos") return;
    if (openChallenges.length === 0 && !openChallengesError) return;
    document.getElementById("convites-abertos")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [location.hash, openChallenges.length, openChallengesError]);

  const acceptOpen = async (duelId: string, ownQuiz = false) => {
    // Confere perfil e teste frescos antes de travar: acesso pode
    // ter sido liberado agora, com a tela já aberta.
    if (!ownQuiz && !canPlayDuel) {
      const [profileOk, freshTrial] = await Promise.all([
        refreshProfile?.(),
        refreshTrial(),
      ]);
      if (!profileOk && !freshTrial?.can_play && !freshTrial?.is_premium) {
        navigate("/subscription");
        return;
      }
    }
    if (acceptingOpenId) return;
    setAcceptingOpenId(duelId);
    setError(null);
    const { data: accepted, error: acceptError } = await acceptDuelDetailed(duelId);
    setAcceptingOpenId(null);
    void refreshTrial();
    if (accepted) {
      navigate(`/duelo/${duelId}`);
    } else if (acceptError?.includes("premium_necessario_duelo_comunidade")) {
      setError("Duelo da comunidade é Premium. Duelo de quiz de usuário continua grátis.");
    } else if (acceptError?.includes("sem duelos gratis restantes")) {
      setError("Quem criou não é Premium. Ele pode assistir, torcer e palpitar, ou assinar para jogar na comunidade.");
    } else {
      setError(ownQuiz ? "Não deu para aceitar esse convite. Ele pode já ter sido aceito por outra pessoa." : "Não deu para aceitar esse convite. Confira suas moedas da entrada ou ele já foi aceito por outra pessoa.");
      fetchOpenDuelChallenges(10).then(setOpenChallenges);
    }
  };

  // Presença com matéria: anuncia a matéria digitada aqui e enxerga
  // quem está fazendo prova ou em Desafios. Com matéria selecionada,
  // a lista de "Desafiar" só mostra quem está naquela matéria; o link
  // continua valendo para qualquer amigo.
  // Digitar já filtra e anuncia: além do texto digitado, anuncia a
  // matéria real das sugestões que casam com o começo digitado, para
  // o outro lado enxergar sem precisar clicar na sugestão.
  const typedNow = normalizeSubject(subject);
  const canonicalSubjects = typedNow
    ? suggestions
        .filter((sug) =>
          normalizeSubject(sug.subject).includes(typedNow) ||
          sug.quizTitles.some((t) => normalizeSubject(t).includes(typedNow)))
        .map((sug) => sug.subject)
        .slice(0, 3)
    : [];
  const online = useDuelPresence({
    userId: user?.id,
    name: userProfile?.name,
    subjects: subject.trim() ? [subject.trim(), ...canonicalSubjects] : [],
    activity: "desafios",
    canPlay: canPlayDuel,
  });
  const onlineNaMateria = online.filter((u) =>
    subjectMatches(subject, u.subjects) ||
    canonicalSubjects.some((c) => subjectMatches(c, u.subjects)));

  // Quem digita o título da prova (ex.: "Alimentos Funcionais") quer
  // aquela matéria, mas o banco sorteia por course/area ("Alimentos").
  // Traduz título digitado para a matéria da sugestão antes de criar.
  const resolvedSubject = () => {
    const typedSubject = normalizeSubject(subject);
    if (!typedSubject) return "";
    const byTitle = suggestions.find((sug) =>
      sug.quizTitles.some((t) => normalizeSubject(t) === typedSubject)
    );
    return byTitle ? byTitle.subject : subject.trim();
  };

  const newDuel = async (opponentId?: string) => {
    if (!canPlayDuel) return;
    setCreating(true); setError(null); setCreatedLink(null); setCopied(false); setInviteCopied(false);
    const duelSubject = resolvedSubject();
    const { id, error: duelError } = await createDuelDetailed(duelSubject, opponentId, questionCount);
    setCreating(false);
    if (id && opponentId) {
      navigate(`/duelo/${id}`);
    } else if (id) {
      // Link visível na tela para copiar e mandar, sem depender de
      // botão de compartilhar do navegador.
      setCreatedLink(`${window.location.origin}/duelo/${id}`);
      setCreatedSubject(duelSubject);
      fetchMyDuels().then(setDuels);
      void refreshTrial();
    } else if (isOpenDuelDuplicateError(duelError)) {
      setError(OPEN_DUEL_DUPLICATE_MESSAGE);
      fetchOpenDuelChallengesDetailed(30).then((result) => {
        setOpenChallenges(result.data);
        window.setTimeout(() => {
          document.getElementById("convites-abertos")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 50);
      });
    } else if (duelError && duelError.includes("moedas insuficientes")) {
      setError("Moedas insuficientes para a entrada do duelo da comunidade. Vença um pote ou acerte um palpite grátis na arquibancada para recuperar.");
    } else if (duelError && duelError.includes("amigo sem duelos gratis restantes")) {
      setError("Seu amigo não é Premium 👑 Para jogar na comunidade, ele precisa assinar.");
    } else if (duelError && duelError.includes("premium_necessario_duelo_comunidade")) {
      setError("Duelo da comunidade é Premium 👑 Duelo de quiz de usuário continua grátis.");
      void refreshTrial();
    } else if (isDuelPremiumError(duelError)) {
      setError("Duelo da comunidade é Premium 👑 Duelo de quiz de usuário continua grátis.");
    } else if (duelError && normalizeSubject(duelError).includes("questoes insuficientes")) {
      setError(
        duelSubject
          ? `Não tem ${questionCount} questões públicas de ${duelSubject} para o duelo ${questionCount === 25 ? "longo" : "rápido"}. ${questionCount === 25 ? "Tente o rápido de 10 ou " : ""}escolha outra matéria da lista ou crie sem matéria.`
          : `Não tem ${questionCount} questões públicas suficientes para o duelo agora.`
      );
    } else {
      setError(`Não deu para criar o duelo: ${duelError || "tente de novo"}`);
    }
  };

  const copyCreatedLink = async () => {
    if (!createdLink) return;
    setCopied(await copyText(createdLink));
  };
  const createdInviteText = createdLink
    ? duelInviteText(createdSubject, createdLink)
    : "";
  const copyCreatedInvite = async () => {
    if (!createdInviteText) return;
    setInviteCopied(await copyText(createdInviteText));
  };
  const shareCreatedInvite = async () => {
    if (!createdInviteText) return;
    const result = await shareOrCopyText(createdInviteText, "Duelo no Passei Fácil");
    setInviteCopied(result === "copied");
  };

  // Autocomplete: enquanto digita, sugere matérias reais das provas
  // públicas (e reconhece pelo título da prova). Selecionar preenche a
  // matéria, filtra o online e o duelo sorteia dessa matéria.
  const typed = normalizeSubject(subject);
  const visibleSuggestions = suggestions
    .filter(
      (sug) =>
        !typed ||
        normalizeSubject(sug.subject).includes(typed) ||
        sug.quizTitles.some((t) => normalizeSubject(t).includes(typed))
    )
    .slice(0, 8);


  // Só chamadas pendentes aparecem aqui: duelo aguardando aceite
  // (meu pedido esperando o amigo, ou chamada/revanche para eu
  // aceitar). Histórico de duelos aceitos/concluídos fica fora para
  // não poluir a tela. Chamadas repetidas do mesmo par/matéria
  // juntam numa só, a mais recente, e no máximo 3 aparecem.
  const declineCall = async (duelId: string) => {
    if (decliningId) return;
    setDecliningId(duelId);
    await declineDuel(duelId);
    setDuels((list) => list.filter((d) => d.id !== duelId));
    setDecliningId(null);
    void refreshTrial();
  };
  const cancelCall = async (duelId: string) => {
    if (decliningId) return;
    setDecliningId(duelId);
    await cancelDuel(duelId);
    setDuels((list) => list.filter((d) => d.id !== duelId));
    setDecliningId(null);
    void refreshTrial();
  };

  const openChallengeIds = new Set(openChallenges.map((o) => o.id));
  const pendingRaw = duels.filter(
    (d) =>
      // Convite aberto meu aparece na secao propria abaixo, sem duplicar.
      !openChallengeIds.has(d.id) &&
      !duelDeclinedLocally(d.id) &&
      !d.accepted_at &&
      d.status === "open" &&
      // Chamada direta antiga expira em 24h (banco também expira);
      // link sem oponente segue o expires_at de 7 dias.
      !duelCallExpired(d)
  );
  const pendingSeen = new Set<string>();
  const pendingDuels = pendingRaw
    .filter((d) => {
      const other = d.i_am_creator ? (d.opponent_name || "") : d.creator_name;
      const key = `${normalizeSubject(other)}|${normalizeSubject(d.subject || "")}|${d.question_count || 10}|${d.i_am_creator}`;
      if (pendingSeen.has(key)) return false;
      pendingSeen.add(key);
      return true;
    })
    .slice(0, 3);

  // Revanche nas chamadas: vencedor de troféu x perdedor machucado,
  // igual ao aviso global. Detecta uma vez por chamada (cache).
  const pendingIds = pendingDuels.map((d) => d.id).join(",");
  useEffect(() => {
    if (!pendingIds) return;
    let cancelled = false;
    (async () => {
      for (const call of pendingDuels) {
        if (call.id in rematchCache.current) continue;
        const info = await detectDuelRematch(call, duels);
        if (info !== undefined) rematchCache.current[call.id] = info;
      }
      if (!cancelled) setRematches({ ...rematchCache.current });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingIds]);

  return (
    <div className="pf-type-body mx-auto min-h-full w-full max-w-3xl space-y-4 bg-white px-4 py-5 sm:py-7">
      <style>{duelMascotCss}</style>
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="pf-type-display text-4xl leading-none text-[#58cc02] sm:text-5xl">desafios</h1>
          <p className="mt-2 text-sm font-bold text-[#777]">Desafie um colega e revise junto.</p>
        </div>
        <PasseiCharacter variant="box" bodyColor="#58cc02" skinColor="#8d5524" hairColor="#3c3c3c" className="h-24 w-24 shrink-0 sm:h-32 sm:w-32" label="Personagem verde de luvas pronto para o duelo" />
      </header>
      <div className="rounded-[24px] border-2 border-[#e5e5e5] bg-white p-4 shadow-[0_5px_0_#58cc02] sm:p-5">
        <div className="pf-type-card-title flex items-center gap-2 text-lg text-[#4b4b4b]">
          <Swords className="h-6 w-6 text-green-600" /> Criar duelo da comunidade
        </div>
        <p className="mt-1 text-sm font-semibold text-[#777]">
          Mesmas questões, ao mesmo tempo. 30s por questão.
        </p>
        {premiumGate && (
          <div className="mt-2">
            <DuelPremiumGate trial={trial} />
          </div>
        )}
        <div className="mt-4 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tamanho do duelo">
          {([
            { count: 10 as DuelQuestionCount, title: "⚡ Rápido · 10", detail: "" },
            { count: 25 as DuelQuestionCount, title: "🔥 Longo · 25", detail: "" },
          ]).map((option) => (
            <button key={option.count} type="button" role="radio"
                    aria-checked={questionCount === option.count}
                    onClick={() => setQuestionCount(option.count)}
                    className={`rounded-2xl border-2 px-3 py-3 text-left transition ${
                      questionCount === option.count
                        ? "border-[#58cc02] bg-[#eaf9df] shadow-[0_4px_0_#58cc02]"
                        : "border-[#e5e5e5] bg-white shadow-[0_4px_0_#e5e5e5] hover:border-[#84d8ff]"
                    }`}>
              <span className="pf-type-card-title block text-sm text-[#4b4b4b] sm:text-base">{option.title}</span>
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-col gap-3">
          <div className="relative w-full">
            <Input placeholder="Digite a matéria, ex.: Anatomia" value={subject}
                   onChange={(e) => { setSubject(e.target.value); setShowSuggestions(true); }}
                   onFocus={() => setShowSuggestions(true)}
                   onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                   className="h-12 rounded-2xl border-2 border-[#e5e5e5] font-bold shadow-[0_3px_0_#e5e5e5]" autoComplete="off" />
            {showSuggestions && visibleSuggestions.length > 0 && (
              <ul className="mt-2 max-h-56 overflow-auto rounded-2xl border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#e5e5e5]">
                {visibleSuggestions.map((sug) => (
                  <li key={sug.subject}>
                    <button type="button"
                            className="block w-full px-4 py-2 text-left hover:bg-green-50"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => { setSubject(sug.subject); setShowSuggestions(false); }}>
                      <span className="font-semibold text-slate-800">{sug.subject}</span>
                      <span className="text-xs text-slate-500">
                        {" "}· {sug.quizCount} prova{sug.quizCount === 1 ? "" : "s"}
                      </span>
                      {sug.quizTitles.length > 0 && (
                        <span className="block truncate text-xs text-slate-500">
                          {sug.quizTitles.join(" · ")}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Button onClick={() => canPlayDuel ? newDuel() : navigate("/subscription")} disabled={creating || !trialLoaded}
                  className={`pf-type-button h-12 w-full rounded-2xl transition active:translate-y-1 active:shadow-none ${canPlayDuel ? "bg-[#58cc02] shadow-[0_4px_0_#46a302] hover:bg-[#61e002]" : "border-2 border-[#ffc800] bg-[#fff8db] text-[#4b4b4b] shadow-[0_4px_0_#e0a800] hover:bg-[#fff1a8]"}`}>
            {creating ? "Criando..." : !trialLoaded ? "Preparando..." : canPlayDuel ? "Criar duelo" : "👑 Assinar Premium"}
          </Button>
        </div>
        {canPlayDuel && <p className="mt-2 text-center text-xs font-bold text-[#999]">Entrada 20 moedas · pote de 40</p>}
        {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {createdLink && (
          <div className="mt-3 rounded-xl bg-green-50 p-3">
            <p className="text-sm font-bold text-green-800">Duelo criado. Mande o convite no grupo ou copie para o seu amigo:</p>
            <p className="mt-1 max-w-full break-words rounded-lg bg-white px-3 py-2 text-sm font-semibold text-slate-700 [overflow-wrap:anywhere]">{createdInviteText}</p>
            <div className="mt-2 flex max-w-full flex-wrap gap-2">
              <Input readOnly value={createdLink} onFocus={(e) => e.target.select()} className="h-11 min-w-0 basis-full break-all bg-white text-xs sm:basis-auto sm:flex-1" />
              <Button onClick={copyCreatedLink} className="pf-type-button h-12 min-w-0 max-w-full flex-1 whitespace-normal rounded-2xl sm:flex-none bg-[#1cb0f6] shadow-[0_4px_0_#1899d6] transition hover:bg-[#35baf7] active:translate-y-1 active:shadow-none">
                {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                {copied ? "Copiado" : "Copiar link"}
              </Button>
              <a href={whatsappShareUrl(createdInviteText)} target="_blank" rel="noreferrer" className="min-w-0 max-w-full flex-1 sm:flex-none">
                <Button className="pf-type-button h-12 w-full rounded-2xl bg-[#25d366] shadow-[0_4px_0_#128c4a] transition hover:bg-[#2ee06f] active:translate-y-1 active:shadow-none">
                  <MessageCircle className="mr-2 h-4 w-4" /> WhatsApp
                </Button>
              </a>
              <Button onClick={copyCreatedInvite} variant="outline" className="pf-type-button h-12 min-w-0 max-w-full flex-1 whitespace-normal rounded-2xl sm:flex-none border-2 border-[#e5e5e5] bg-white text-[#1899d6] shadow-[0_4px_0_#e5e5e5] active:translate-y-1 active:shadow-none">
                {inviteCopied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                {inviteCopied ? "Convite copiado" : "Copiar convite"}
              </Button>
              <Button onClick={shareCreatedInvite} variant="outline" className="pf-type-button h-12 min-w-0 max-w-full flex-1 whitespace-normal rounded-2xl sm:flex-none border-2 border-[#e5e5e5] bg-white text-[#1899d6] shadow-[0_4px_0_#e5e5e5] active:translate-y-1 active:shadow-none">
                <Share2 className="mr-2 h-4 w-4" /> Compartilhar
              </Button>
              <Link to={createdLink.replace(window.location.origin, "")} className="min-w-0 max-w-full flex-1 sm:flex-none">
                <Button variant="outline" className="pf-type-button h-12 w-full rounded-2xl border-2 border-[#e5e5e5] bg-white text-[#1899d6] shadow-[0_4px_0_#e5e5e5] active:translate-y-1 active:shadow-none">Abrir duelo</Button>
              </Link>
            </div>
          </div>
        )}

        {(<div className="mt-5 border-t-2 border-[#f0f0f0] pt-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-700">
            <Users className="h-4 w-4" />{" "}
            {subject.trim()
              ? `Online fazendo ${subject.trim()}`
              : "Online agora"}
          </div>
          {onlineNaMateria.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">
              {subject.trim()
                ? canPlayDuel ? `Ninguém online fazendo ${subject.trim()} agora. Crie o duelo e mande o link para o seu amigo.` : `Ninguém online fazendo ${subject.trim()} agora.`
                : canPlayDuel ? "Ninguém online agora. Crie o duelo e mande o link para o seu amigo." : "Ninguém online agora. Você pode assistir aos duelos da comunidade aqui embaixo."}
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {onlineNaMateria.map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-2 rounded-2xl border-2 border-[#e5e5e5] bg-white px-3 py-2 shadow-[0_3px_0_#e5e5e5]">
                  <span>
                    <span className="font-semibold">🟢 {(u.name || "Aluno").split(" ")[0]}</span>
                    {u.subjects.length > 0 && (
                      <span className="block text-xs text-slate-500">
                        {u.activity === "quiz" ? "Fazendo prova de " : "Em Desafios · "}
                        {u.subjects.join(", ")}
                      </span>
                    )}
                  </span>
                  {canPlayDuel && u.canPlay !== false ? (
                    <Button size="sm" disabled={creating} onClick={() => newDuel(u.id)}
                            className="pf-type-button duel-pulse-ring shrink-0 rounded-2xl bg-[#58cc02] px-4 shadow-[0_4px_0_#46a302] transition hover:bg-[#61e002] active:translate-y-1 active:shadow-none">🥊 Desafiar agora</Button>
                  ) : (
                    <span className="shrink-0 text-right">
                      {canPlayDuel ? (
                        <span className="inline-block rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-800" title="Duelo da comunidade é Premium; pode assistir, torcer e palpitar">
                          👀 assistindo
                        </span>
                      ) : (
                        <button type="button" onClick={() => navigate("/subscription")} className="inline-block rounded-full border-2 border-[#ffc800] bg-[#fff8db] px-3 py-1 text-xs font-extrabold text-[#4b4b4b] shadow-[0_3px_0_#e0a800]" title="Duelo da comunidade é Premium; assistir, torcer e palpitar é liberado">
                          👑 Assinar para jogar
                        </button>
                      )}
                      <span className="mt-0.5 block text-[11px] font-semibold text-slate-500">
                        {canPlayDuel ? "comunidade Premium · torce e palpita" : "assistir/torcer/palpitar liberado"}
                      </span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>)}

        {pendingDuels.length > 0 && (
          <div className="mt-5">
            <style>{duelMascotCss}</style>
            <div className="text-sm font-bold text-slate-700">🥊 Chamadas de duelo</div>
            <ul className="mt-2 space-y-3">
              {pendingDuels.map((d) => {
                const rematch = rematches[d.id] || null;
                const creatorFirst = (d.creator_name || "Um amigo").split(" ")[0];
                const opponentFirst = (d.opponent_name || "seu amigo").split(" ")[0];
                // Eu sempre de verde, rival de laranja; criador à
                // esquerda encarando o oponente à direita.
                const creatorMood: MascotMood = rematch
                  ? (rematch.creatorWon ? "win" : "bruised")
                  : "waiting";
                const opponentMood: MascotMood = rematch
                  ? (rematch.creatorWon ? "bruised" : "win")
                  : d.i_am_creator ? "ghost" : "waiting";
                const bubble = rematch
                  ? rematch.creatorWon
                    ? `🏆 ${creatorFirst} ganhou a última e quer revanche!`
                    : `🩹 ${creatorFirst} saiu machucado e quer revanche!`
                  : d.i_am_creator
                    ? "Vem pra luta! 🥊"
                    : `${creatorFirst}: Eu te desafio! 🥊`;
                const detail = rematch
                  ? d.i_am_creator
                    ? `Aguardando ${opponentFirst} aceitar a revanche`
                    : "Aceite a revanche para começar ao mesmo tempo"
                  : d.i_am_creator
                    ? `Aguardando ${opponentFirst} aceitar · quando aceitar, a contagem começa para os dois`
                    : (canPlayDuel || d.is_own_quiz) ? "Aceite para começar ao mesmo tempo" : "Duelo da comunidade é Premium. Você pode recusar ou assinar para aceitar.";
                const acceptCall = !d.i_am_creator && (canPlayDuel || d.is_own_quiz);
                return (
                <li key={d.id}>
                  <Link to={`/duelo/${d.id}`}
                        onClick={(e) => {
                          // Aceitar na chamada aceita de verdade,
                          // sem precisar aceitar de novo na tela.
                          if (acceptCall) { e.preventDefault(); void acceptOpen(d.id, Booleand.is_own_quiz); }
                        }}
                        className={`relative block overflow-hidden rounded-3xl px-4 pb-3 pt-4 transition hover:-translate-y-0.5 ${
                          d.i_am_creator
                            ? "border-2 border-[#e5e5e5] bg-white shadow-[0_5px_0_#84d8ff] hover:border-[#84d8ff]"
                            : "border-2 border-[#58cc02] bg-white shadow-[0_5px_0_#58cc02]"
                        }`}>
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-[#58cc02]" aria-hidden />
                    <div className="speech-bubble relative mx-auto w-fit max-w-full rounded-2xl rounded-bl-sm bg-[#58cc02] px-3 py-1.5 text-center text-white shadow-[0_3px_0_#46a302]">
                      <p className="truncate text-sm font-black leading-tight sm:text-base">{bubble}</p>
                      <p className="truncate text-xs font-semibold text-green-50">
                        {d.subject ? `Duelo de ${d.subject}` : "Duelo"} · {d.question_count || 10} questões · 30s por questão
                      </p>
                    </div>
                    <div className="flex items-end justify-center gap-1" aria-hidden>
                      <div className="-mb-5 origin-bottom scale-[0.58] sm:scale-[0.68]">
                        <DuelMascot mood={creatorMood} variant={d.i_am_creator ? "green" : "orange"} />
                      </div>
                      <span className="mb-9 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-4 border-white bg-[#4b4b4b] text-xs font-black text-white shadow-[0_3px_0_#e5e5e5]">
                        VS
                      </span>
                      <div className="-mb-5 origin-bottom scale-[0.58] sm:scale-[0.68]">
                        <DuelMascot mood={opponentMood} variant={d.i_am_creator ? "orange" : "green"} flip />
                      </div>
                    </div>
                    <div className="flex justify-between px-2 text-xs font-extrabold text-slate-600 sm:px-8">
                      <span className="max-w-[45%] truncate">
                        {d.i_am_creator ? "Você" : creatorFirst}
                        {rematch ? (rematch.creatorWon ? " 🏆" : " 🩹") : ""}
                      </span>
                      <span className="max-w-[45%] truncate">
                        {d.i_am_creator ? opponentFirst : "Você"}
                        {rematch ? (rematch.creatorWon ? " 🩹" : " 🏆") : ""}
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-3">
                      <span className="min-w-0 truncate text-xs font-bold text-amber-600">{detail}</span>
                      <span className={`shrink-0 rounded-full px-4 py-2 text-sm font-extrabold ${
                        d.i_am_creator
                          ? "border-2 border-[#e5e5e5] bg-white text-[#1899d6] shadow-[0_3px_0_#e5e5e5]"
                          : "bg-[#58cc02] text-white shadow-[0_4px_0_#46a302]"
                      }`}>
                        {d.i_am_creator ? "Abrir" : !(canPlayDuel || d.is_own_quiz) ? "👑 Assinar para aceitar" : acceptingOpenId === d.id ? "Aceitando..." : rematch ? "Aceitar revanche" : "Aceitar desafio"}
                      </span>
                    </div>
                  </Link>
                  <div className="mt-1.5 flex justify-end">
                    {d.i_am_creator ? (
                      <Button size="sm" variant="outline" disabled={decliningId === d.id}
                              onClick={() => cancelCall(d.id)}
                              className="border-2 border-slate-200 font-bold text-slate-600 hover:bg-slate-50">
                        {decliningId === d.id ? "Cancelando..." : "Cancelar chamada"}
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" disabled={decliningId === d.id}
                              onClick={() => declineCall(d.id)}
                              className="border-2 border-red-200 font-bold text-red-600 hover:bg-red-50">
                        {decliningId === d.id ? "Recusando..." : rematch ? "Recusar revanche" : "Recusar desafio"}
                      </Button>
                    )}
                  </div>
                </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-2 text-xs font-bold text-[#999]">
        <span className="inline-flex items-center gap-1"><Flame className="h-4 w-4 text-[#ff9600]" />{streak ? `${streak.streak_days} dia${streak.streak_days === 1 ? "" : "s"} de sequência de estudos` : "Sua sequência de estudos"}</span>
        <span className="inline-flex items-center gap-1"><Target className="h-4 w-4 text-[#58cc02]" />Meta de hoje: {streak ? `${Math.min(streak.answered_today, streak.daily_goal)}/${streak.daily_goal}` : "carregando..."}{streak && streak.answered_today >= streak.daily_goal ? " · meta batida" : ""}</span>
      </div>
      <DuelCoinsCard />

      {(openChallenges.length > 0 || openChallengesError) && (
        <div id="convites-abertos" className="scroll-mt-24 rounded-[24px] border-2 border-[#e5e5e5] bg-white p-4 shadow-[0_5px_0_#1cb0f6] sm:p-5">
          <div className="pf-type-card-title flex items-center gap-2 text-lg text-[#4b4b4b]">
            <Swords className="h-6 w-6 text-green-600" /> Convites abertos
          </div>
          <p className="mt-1 text-sm font-semibold text-[#777]">
            Quem estava fazendo prova lançou o convite. Aceita e os dois jogam ao mesmo tempo.
            Um convite por pessoa, vale por 2 horas. Duelo do quiz do colega é grátis.
          </p>
          {openChallengesError && openChallenges.length === 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3">
              <p className="text-sm font-bold text-amber-800">
                Não deu para carregar os convites abertos agora.
              </p>
              <Button size="sm" variant="outline" onClick={loadOpenChallenges}
                      className="shrink-0 border-2 border-amber-300 bg-white font-bold text-amber-800 hover:bg-amber-100">
                Tentar de novo
              </Button>
            </div>
          )}
          <ul className="mt-3 space-y-2">
            {openChallenges.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[#e5e5e5] bg-white px-3 py-3 shadow-[0_3px_0_#e5e5e5]">
                <span className="min-w-0">
                  <span className="block font-black text-[#0B1F3A]">
                    {o.is_mine
                      ? `🥊 Seu convite aberto${o.subject ? ` em ${o.subject}` : ""} · aguardando alguém aceitar`
                      : `🥊 ${(o.creator_name || "Um aluno").split(" ")[0]} te desafia${o.subject ? ` em ${o.subject}` : ""}`}
                  </span>
                  <span className="block text-xs font-bold text-slate-500">
{o.question_count || 10} questões · 30s por questão · {o.is_own_quiz ? "duelo do quiz dele, grátis" : <>entrada 20 <PasseiCoin className="h-[1.15em] w-[1.15em]" /> de cada um · pote fecha em 40 no aceite</>}
                  </span>
                </span>
                {o.is_mine ? (
                  <span className="flex min-w-0 max-w-full flex-wrap gap-2">
                    <a
                      href={whatsappShareUrl(duelInviteText(o.subject, `${window.location.origin}/duelo/${o.id}`, Boolean(o.is_own_quiz)))}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Button size="sm" className="pf-type-button rounded-2xl bg-[#25d366] shadow-[0_3px_0_#128c4a] active:translate-y-0.5 active:shadow-none">
                        <MessageCircle className="mr-1.5 h-4 w-4" /> WhatsApp
                      </Button>
                    </a>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void copyText(duelInviteText(o.subject, `${window.location.origin}/duelo/${o.id}`, Boolean(o.is_own_quiz)))}
                      className="border-2 border-[#e5e5e5] bg-white font-bold text-[#1899d6] hover:bg-slate-50"
                    >
                      <Copy className="mr-1.5 h-4 w-4" /> Copiar convite
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={decliningId === o.id}
                      onClick={async () => {
                        await cancelCall(o.id);
                        fetchOpenDuelChallenges(10).then(setOpenChallenges);
                      }}
                      className="border-2 border-slate-200 bg-white font-bold text-slate-600 hover:bg-slate-50"
                    >
                      {decliningId === o.id ? "Cancelando..." : "Cancelar convite"}
                    </Button>
                  </span>
                ) : (
                  <Button
                    size="sm"
                    disabled={acceptingOpenId === o.id}
                    onClick={() => acceptOpen(o.id, Boolean(o.is_own_quiz))}
                    className="pf-type-button shrink-0 rounded-2xl bg-[#58cc02] px-4 shadow-[0_4px_0_#46a302] transition hover:bg-[#61e002] active:translate-y-1 active:shadow-none"
                  >
                    {acceptingOpenId === o.id ? "Entrando..." : (canPlayDuel || o.is_own_quiz) ? "Aceitar desafio" : "👑 Assinar para aceitar"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Link to="/revisao" className="block rounded-[24px] border-2 border-[#e5e5e5] bg-white p-4 shadow-[0_5px_0_#58cc02] sm:p-5 hover:bg-green-50">
        <div className="pf-type-card-title flex items-center gap-2 text-lg text-[#4b4b4b]">
          <RotateCcw className="h-6 w-6 text-green-600" /> Revisar questões que errei
        </div>
        <p className="mt-1 text-sm font-semibold text-[#777]">Lote de 10 questões erradas para fixar antes da prova.</p>
      </Link>


      <div className="rounded-[24px] border-2 border-[#e5e5e5] bg-white p-4 shadow-[0_5px_0_#ffc800] sm:p-5" aria-busy={weekRanking === null}>
          <button type="button" aria-expanded={showRanking}
                  onClick={() => setShowRanking((v) => !v)}
                  className="flex w-full items-center justify-between font-extrabold text-[#0B1F3A]">
            <span>🏆 Ranking de duelos da semana</span>
            <span className="text-sm font-bold text-green-700">{showRanking ? "Fechar" : "Ver"}</span>
          </button>
          {showRanking && (<>
          {weekRanking === null ? (
            <ol className="mt-3 space-y-2" aria-label="Carregando ranking da semana">
              {[0, 1, 2].map((i) => (
                <li key={i} className="flex animate-pulse items-center justify-between rounded-xl bg-amber-50 px-4 py-2.5">
                  <span className="h-4 w-28 rounded-full bg-amber-100" />
                  <span className="h-4 w-36 rounded-full bg-amber-100" />
                </li>
              ))}
            </ol>
          ) : weekRanking.length === 0 ? (
            <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-center text-sm font-semibold text-slate-600">
              Nenhum duelo terminado esta semana ainda. Quem jogar primeiro aparece aqui 👑
            </p>
          ) : (
          <ol className="mt-3 space-y-2">
            {weekRanking.map((r, i) => (
              <li key={r.user_id} className="flex items-center justify-between rounded-xl bg-amber-50 px-4 py-2">
                <span className="font-bold text-slate-800">
                  {i === 0 ? "👑" : `${i + 1}.`} {(r.name || "Aluno").split(" ")[0]}
                  {user?.id === r.user_id ? " (você)" : ""}
                </span>
                <span className="text-sm font-extrabold text-amber-700">
                  {r.wins} vitória{Number(r.wins) === 1 ? "" : "s"} · {r.duels} duelo{Number(r.duels) === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ol>
          )}
                </>)}
      </div>

      <CommunityDuelFeed />
    </div>
  );
}
