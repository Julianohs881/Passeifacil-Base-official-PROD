import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { subjectColor } from "@/lib/subjectColor";
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Crown,
  Flag,
  HelpCircle,
  MessageCircle,
  MoreVertical,
  Paperclip,
  Pencil,
  Send,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  CommunityAnswer,
  CommunityQuestion,
  REACTION_EMOJIS,
  Specialist,
  canModerateSubject,
  createAnswer,
  displayQuestionTitle,
  fetchAnswers,
  fetchQuestion,
  fetchQuizAttachment,
  fetchSpecialists,
  isSpecialistIn,
  isTitleDerivedFromBody,
  moderateDeleteAnswer,
  moderateDeleteQuestion,
  moderateUpdateAnswer,
  moderateUpdateQuestion,
  normalizeCommunityText,
  QuizQuestionAttachment,
  reactAnswer,
  relativeTime,
  reportContent,
  setAcceptedAnswer,
  specialistSubjectsOf,
  trustPercent,
  voteAnswer,
} from "@/components/Community/communityApi";
import {
  AnsweredBySpecialistSeal,
  AuthorAvatar,
  AuthorProfileDialog,
  BadgeChips,
  EditorSeal,
  SpecialistSeal,
} from "@/components/Community/AuthorBadges";
import { useSpecialistPresence } from "@/lib/communityPresence";
import SpecialistInviteBanner from "@/components/Community/SpecialistInviteBanner";
import ShareQuestionButton from "@/components/Community/ShareQuestionButton";
import LoginInviteDialog from "@/components/Community/LoginInviteDialog";

const QuestionDetail = () => {
  const { id } = useParams<{ id: string }>();
  const { user, userProfile, isAdmin, refreshCommunityPoints } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const [question, setQuestion] = useState<CommunityQuestion | null>(null);
  const [answers, setAnswers] = useState<CommunityAnswer[]>([]);
  const [specialists, setSpecialists] = useState<Specialist[]>([]);
  const [attachment, setAttachment] = useState<QuizQuestionAttachment | null>(null);
  const [loading, setLoading] = useState(true);
  const [answerBody, setAnswerBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [votingId, setVotingId] = useState<string | null>(null);
  const [reactingId, setReactingId] = useState<string | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [profileTarget, setProfileTarget] = useState<{
    userId: string;
    name: string;
    avatar?: string | null;
  } | null>(null);

  const [editQuestionOpen, setEditQuestionOpen] = useState(false);
  const [editQuestionForm, setEditQuestionForm] = useState({ title: "", body: "" });
  const [deleteQuestionOpen, setDeleteQuestionOpen] = useState(false);
  const [questionMenuOpen, setQuestionMenuOpen] = useState(false);
  const [editAnswerTarget, setEditAnswerTarget] = useState<CommunityAnswer | null>(null);
  const [editAnswerBody, setEditAnswerBody] = useState("");
  const [deleteAnswerTarget, setDeleteAnswerTarget] = useState<CommunityAnswer | null>(null);
  const [moderating, setModerating] = useState(false);

  const [loginInvite, setLoginInvite] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    questionId?: string;
    answerId?: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reporting, setReporting] = useState(false);

  const isQuestionAuthor = !!user && !!question && user.id === question.user_id;
  const load = async (showSkeleton = true) => {
    if (!id) return;
    if (showSkeleton) setLoading(true);
    const [q, a, s, attached] = await Promise.all([
      fetchQuestion(id),
      fetchAnswers(id, user?.id),
      fetchSpecialists(),
      fetchQuizAttachment(id),
    ]);
    setQuestion(q);
    setAnswers(a || []);
    setSpecialists(s);
    setAttachment(attached);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // Recarrega quando o usuário é identificado, para marcar votos e reações dele
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.id]);

  // Respostas novas aparecem sem recarregar a página.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load(false);
    }, 15000);
    const onVisible = () => {
      if (document.visibilityState === "visible") load(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.id]);

  useEffect(() => {
    if (question?.title) document.title = `${displayQuestionTitle(question.title, question.body)} · Passei Fácil`;
  }, [question?.title]);

  const onlineSpecialists = useSpecialistPresence({
    userId: user?.id,
    name: userProfile?.name,
    mySubjects: user ? specialistSubjectsOf(specialists, user.id) : [],
  });

  const handleAnswer = async () => {
    if (!user) {
      setLoginInvite("responder");
      return;
    }
    if (!id || answerBody.trim().length < 2) {
      toast({
        title: "Escreva sua resposta",
        description: "Explique com suas palavras para ajudar quem perguntou.",
        variant: "destructive",
      });
      return;
    }
    setSaving(true);
    const ok = await createAnswer({ questionId: id, userId: user.id, body: answerBody });
    setSaving(false);
    if (!ok) {
      toast({
        title: "Não foi possível responder",
        description: "Tente novamente em instantes.",
        variant: "destructive",
      });
      return;
    }
    setAnswerBody("");
    toast({
      title: "Resposta publicada",
      description: isQuestionAuthor
        ? "Sua resposta na própria pergunta não rende pontos nem selo."
        : "Obrigado por ajudar a comunidade. Pontos e bônus de missão, se valer, já entram no saldo.",
    });
    await load(false);
    refreshCommunityPoints?.();
  };

  const handleVote = async (answer: CommunityAnswer, trust: boolean) => {
    if (!user) {
      setLoginInvite("votar nas respostas");
      return;
    }
    if (answer.user_id === user.id) {
      toast({ title: "Essa resposta é sua", description: "Você não pode votar na própria resposta." });
      return;
    }
    const previous = answers;
    // Contador e estado mudam na hora, sem esperar recarregar a lista.
    setAnswers((current) =>
      current.map((item) => {
        if (item.id !== answer.id) return item;
        let trustVotes = item.trustVotes;
        let distrustVotes = item.distrustVotes;
        if (item.myVote === true) trustVotes = Math.max(0, trustVotes - 1);
        if (item.myVote === false) distrustVotes = Math.max(0, distrustVotes - 1);
        const myVote = item.myVote === trust ? null : trust;
        if (myVote === true) trustVotes += 1;
        if (myVote === false) distrustVotes += 1;
        return { ...item, trustVotes, distrustVotes, myVote };
      })
    );
    setVotingId(answer.id);
    const ok = await voteAnswer({
      answerId: answer.id,
      userId: user.id,
      trust,
      currentVote: answer.myVote,
    });
    setVotingId(null);
    if (!ok) {
      setAnswers(previous);
      toast({
        title: "Não foi possível votar",
        description: "Tente novamente em instantes.",
        variant: "destructive",
      });
      return;
    }
    refreshCommunityPoints?.();
  };

  const handleReaction = async (answer: CommunityAnswer, emoji: string) => {
    if (!user) {
      setLoginInvite("reagir às respostas");
      return;
    }
    if (answer.user_id === user.id) {
      toast({ title: "Essa resposta é sua", description: "Você não pode reagir na própria resposta." });
      return;
    }
    const previous = answers;
    setAnswers((current) =>
      current.map((item) => {
        if (item.id !== answer.id) return item;
        const reactions = { ...item.reactions };
        if (item.myReaction) {
          reactions[item.myReaction] = Math.max(0, (reactions[item.myReaction] || 0) - 1);
          if (reactions[item.myReaction] === 0) delete reactions[item.myReaction];
        }
        const myReaction = item.myReaction === emoji ? null : emoji;
        if (myReaction) reactions[myReaction] = (reactions[myReaction] || 0) + 1;
        return { ...item, reactions, myReaction };
      })
    );
    setReactingId(answer.id);
    const ok = await reactAnswer({
      answerId: answer.id,
      userId: user.id,
      emoji,
      currentReaction: answer.myReaction,
    });
    setReactingId(null);
    if (!ok) {
      setAnswers(previous);
      toast({
        title: "Não foi possível reagir",
        description: "Tente novamente em instantes.",
        variant: "destructive",
      });
    }
  };

  const handleAccepted = async (answer: CommunityAnswer) => {
    if (!user || !question) return;
    setAcceptingId(answer.id);
    const ok = await setAcceptedAnswer({
      questionId: question.id,
      answerId: answer.isAccepted ? null : answer.id,
    });
    setAcceptingId(null);
    if (!ok) {
      toast({
        title: "Não foi possível marcar",
        description: "Tente novamente em instantes.",
        variant: "destructive",
      });
      return;
    }
    toast(
      answer.isAccepted
        ? { title: "Marcação removida" }
        : {
            title: "Resposta marcada como solução",
            description: "Quem respondeu ganhou reconhecimento na comunidade.",
          }
    );
    load(false);
  };

  const moderationError = () =>
    toast({
      title: "Não foi possível concluir",
      description:
        "Aluno comum só edita o próprio conteúdo. Equipe e especialista da matéria moderam o dos outros.",
      variant: "destructive",
    });

  const handleEditQuestion = async () => {
    if (!question) return;
    if (editQuestionForm.title.trim().length < 5) {
      toast({ title: "Título muito curto", variant: "destructive" });
      return;
    }
    setModerating(true);
    const ok = await moderateUpdateQuestion({
      questionId: question.id,
      title: editQuestionForm.title,
      body: editQuestionForm.body,
    });
    setModerating(false);
    if (!ok) return moderationError();
    setEditQuestionOpen(false);
    toast({ title: "Pergunta atualizada" });
    load(false);
  };

  const handleDeleteQuestion = async () => {
    if (!question) return;
    setModerating(true);
    const ok = await moderateDeleteQuestion(question.id);
    setModerating(false);
    if (!ok) return moderationError();
    toast({ title: "Pergunta excluída" });
    navigate("/explore?aba=perguntas");
  };

  const handleEditAnswer = async () => {
    if (!editAnswerTarget) return;
    if (editAnswerBody.trim().length < 1) {
      toast({ title: "Escreva a resposta", variant: "destructive" });
      return;
    }
    setModerating(true);
    const ok = await moderateUpdateAnswer({
      answerId: editAnswerTarget.id,
      body: editAnswerBody,
    });
    setModerating(false);
    if (!ok) return moderationError();
    setEditAnswerTarget(null);
    toast({ title: "Resposta atualizada" });
    load(false);
  };

  const handleDeleteAnswer = async () => {
    if (!deleteAnswerTarget) return;
    setModerating(true);
    const ok = await moderateDeleteAnswer(deleteAnswerTarget.id);
    setModerating(false);
    if (!ok) return moderationError();
    setDeleteAnswerTarget(null);
    toast({ title: "Resposta excluída" });
    load(false);
  };

  const handleReport = async () => {
    if (!user || !reportTarget) return;
    setReporting(true);
    const ok = await reportContent({
      reporterId: user.id,
      questionId: reportTarget.questionId,
      answerId: reportTarget.answerId,
      reason: reportReason,
    });
    setReporting(false);
    setReportTarget(null);
    setReportReason("");
    toast(
      ok
        ? { title: "Denúncia enviada", description: "Vamos revisar esse conteúdo." }
        : {
            title: "Não foi possível denunciar",
            description: "Tente novamente em instantes.",
            variant: "destructive",
          }
    );
  };

  if (loading) {
    return (
      <div className="container max-w-3xl py-8 sm:py-12">
        <Skeleton className="mb-4 h-10 w-40 rounded-full" />
        <Skeleton className="mb-4 h-44 rounded-3xl" />
        <Skeleton className="h-36 rounded-3xl" />
      </div>
    );
  }

  if (!question) {
    return (
      <div className="container max-w-3xl py-12">
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <h1 className="font-display text-2xl font-extrabold text-[#0B1F3A]">
            Pergunta não encontrada
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Ela pode ter sido removida ou o espaço de perguntas ainda está sendo preparado.
          </p>
          <Button asChild className="mt-5 rounded-full bg-green-600 font-bold text-white hover:bg-green-700">
            <Link to="/explore?aba=perguntas">Voltar para a Comunidade</Link>
          </Button>
        </div>
      </div>
    );
  }

  const color = subjectColor(question.subject || question.course);
  const canModerate = canModerateSubject(specialists, user?.id, user?.email, question.subject, isAdmin);
  const canEditQuestion = isQuestionAuthor || canModerate;
  const eligibleAnswers = answers.filter((a) => a.user_id !== question.user_id);
  const bestAnswerId =
    eligibleAnswers.length > 0 && eligibleAnswers.some((a) => a.trustVotes > 0)
      ? [...eligibleAnswers].sort(
          (a, b) => b.trustVotes - b.distrustVotes - (a.trustVotes - a.distrustVotes)
        )[0].id
      : null;
  const acceptedAnswer = eligibleAnswers.find((a) => a.isAccepted) || null;
  const onlineInSubject = onlineSpecialists.filter((specialist) =>
    specialist.subjects.some(
      (subject) => normalizeCommunityText(subject) === normalizeCommunityText(question.subject)
    )
  );

  return (
    <div className="container max-w-3xl py-8 sm:py-12">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" className="rounded-full font-bold text-[#0B1F3A] hover:bg-green-50">
          <Link to="/explore?aba=perguntas">
            <ArrowLeft className="mr-2 h-4 w-4" /> Perguntas e respostas
          </Link>
        </Button>
        <ShareQuestionButton questionId={question.id} title={displayQuestionTitle(question.title, question.body)} className="h-10 px-5" />
      </div>

      <div className="mb-5">
        <SpecialistInviteBanner />
      </div>

      <article className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_2px_10px_rgba(11,31,58,0.05)] sm:p-8">
        <div className="flex items-start gap-4">
          <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${color.badge}`}>
            <HelpCircle className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-xl font-extrabold leading-tight text-[#0B1F3A] sm:text-2xl">
              {displayQuestionTitle(question.title, question.body)}
            </h1>
            <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
              {question.subject && (
                <span className={`rounded-full px-2.5 py-1 ${color.soft} ${color.text}`}>
                  {question.subject}
                </span>
              )}
              {question.course && normalizeCommunityText(question.course) !== normalizeCommunityText(question.subject) && (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                  {question.course}
                </span>
              )}
              {attachment && (
                <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2.5 py-1 text-violet-700">
                  <Paperclip className="h-3.5 w-3.5" /> Questão de prova anexada
                </span>
              )}
              <span className="rounded-full bg-green-100 px-2.5 py-1 text-green-700">Gratuito</span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <button
                onClick={() =>
                  setProfileTarget({
                    userId: question.user_id,
                    name: question.authorName,
                    avatar: question.authorAvatar,
                  })
                }
                className="flex items-center gap-2 font-semibold text-slate-600 hover:text-green-700"
              >
                <AuthorAvatar name={question.authorName} avatar={question.authorAvatar} size="sm" />
                {question.authorName}
              </button>
              <EditorSeal role={question.authorRole} />
              {isSpecialistIn(specialists, question.user_id, question.subject) && (
                <SpecialistSeal subject={question.subject} />
              )}
              <span>· {relativeTime(question.created_at)}</span>
            </div>
          </div>
          <div className="relative shrink-0">
            <button
              onClick={() => setQuestionMenuOpen((open) => !open)}
              aria-label="Opções da pergunta"
              className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
            >
              <MoreVertical className="h-5 w-5" />
            </button>
            {questionMenuOpen && (
              <div className="absolute right-0 top-10 z-20 w-44 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg">
                {canModerate && !isQuestionAuthor && (
                  <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-800 ring-1 ring-amber-300">
                    <ShieldCheck className="h-3 w-3" /> {isAdmin ? "Moderação da equipe" : "Moderação do especialista"}
                  </span>
                )}
                <button
                  onClick={() => {
                    setQuestionMenuOpen(false);
                    user ? setReportTarget({ questionId: question.id }) : setLoginInvite("denunciar");
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Flag className="h-4 w-4" /> Denunciar
                </button>
                {canEditQuestion && (
                  <>
                    <button
                      onClick={() => {
                        setQuestionMenuOpen(false);
                        setEditQuestionForm({ title: question.title, body: question.body || "" });
                        setEditQuestionOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-bold text-slate-600 hover:bg-green-50 hover:text-green-700"
                    >
                      <Pencil className="h-4 w-4" /> Editar
                    </button>
                    <button
                      onClick={() => {
                        setQuestionMenuOpen(false);
                        setDeleteQuestionOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-bold text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" /> Excluir
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
        {question.body &&
          !(
            isTitleDerivedFromBody(question.title, question.body) &&
            question.body.trim().replace(/\s+/g, " ").length <=
              question.title.replace(/\.\.\.$/, "").trim().length + 2
          ) && (
            <p className="mt-5 whitespace-pre-wrap leading-relaxed text-slate-700">
              {question.body}
            </p>
          )}
      </article>

      {attachment && (
        <section className="mt-5 rounded-3xl border border-violet-200 bg-violet-50/70 p-5">
          <p className="flex flex-wrap items-center gap-2 font-display font-extrabold text-[#0B1F3A]">
            <Paperclip className="h-5 w-5 text-violet-600" />
            Questão anexada{attachment.quiz_title ? ` de “${attachment.quiz_title}”${attachment.subject ? ` · ${attachment.subject}` : ""}` : " da prova"}
          </p>
          {attachment.can_view_statement && attachment.statement ? (
            <>
              <p className="mt-3 whitespace-pre-wrap leading-relaxed text-slate-700">{attachment.statement}</p>
              {attachment.image_url && (
                <img src={attachment.image_url} alt="Imagem da questão anexada" className="mt-3 max-h-80 w-full rounded-2xl object-contain" />
              )}
              {attachment.options && attachment.options.length > 0 && (
                <ol className="mt-3 space-y-1.5 text-sm text-slate-700">
                  {attachment.options.map((option, index) => (
                    <li key={index} className="rounded-xl bg-white px-3 py-2 ring-1 ring-violet-100">
                      <span className="font-extrabold text-violet-700">{String.fromCharCode(65 + index)})</span> {option}
                    </li>
                  ))}
                </ol>
              )}
              <p className="mt-3 text-xs font-semibold text-violet-700">
                Gabarito não é mostrado aqui. A dúvida é para entender a questão.
              </p>
            </>
          ) : (
            <p className="mt-2 text-sm text-slate-600">
              O enunciado fica dentro da prova para quem tem acesso. A dúvida escrita acima é o que a comunidade responde.
            </p>
          )}
          {(attachment.source_path || attachment.quiz_id) && (
            <Button asChild variant="outline" className="mt-3 rounded-full font-bold">
              <Link to={attachment.source_path || `/quiz/${attachment.quiz_id}`}>
                {attachment.source_kind === "smart_study"
                  ? "Abrir o Estudo Inteligente"
                  : attachment.source_kind === "flashcard"
                    ? "Abrir os flashcards"
                    : "Abrir a prova"}
              </Link>
            </Button>
          )}
        </section>
      )}

      {onlineInSubject.length > 0 && (
        <p className="mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-[#0B1F3A]">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-green-500" />
          <Crown className="h-4 w-4 text-amber-500" />
          Especialista online em {question.subject}: {onlineInSubject.map((s) => s.name).join(", ")}
        </p>
      )}

      <h2 className="mb-4 mt-8 flex items-center gap-2 font-display text-xl font-extrabold text-[#0B1F3A]">
        <MessageCircle className="h-5 w-5 text-green-600" />
        {answers.length} {answers.length === 1 ? "resposta" : "respostas"} da comunidade
      </h2>

      {answers.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <p className="font-display text-lg font-extrabold text-[#0B1F3A]">
            Ainda ninguém respondeu
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Sabe a resposta? Ajude seu colega, ganhe reações e emblemas.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {acceptedAnswer && (
            <p className="rounded-2xl bg-green-600 px-4 py-3 font-display font-extrabold text-white shadow-[0_10px_24px_rgba(22,163,74,0.25)]">
              🏆 Melhor resposta em destaque: {acceptedAnswer.authorName} resolveu a dúvida.
            </p>
          )}
          {answers.map((answer) => {
            const percent = trustPercent(answer);
            const totalVotes = answer.trustVotes + answer.distrustVotes;
            const isBest = answer.id === bestAnswerId && !answer.isAccepted;
            const mine = !!user && answer.user_id === user.id;
            return (
              <article key={answer.id} className={`flex gap-3 ${mine ? "flex-row-reverse" : ""}`}>
                <button
                  onClick={() =>
                    setProfileTarget({
                      userId: answer.user_id,
                      name: answer.authorName,
                      avatar: answer.authorAvatar,
                    })
                  }
                  aria-label={`Ver perfil de ${answer.authorName}`}
                  className="mt-1 shrink-0"
                >
                  <AuthorAvatar name={answer.authorName} avatar={answer.authorAvatar} />
                </button>

                <div
                  className={`min-w-0 max-w-[85%] rounded-3xl px-5 py-4 shadow-[0_2px_10px_rgba(11,31,58,0.05)] ${
                    answer.isAccepted
                      ? "border-2 border-green-500 bg-green-50"
                      : mine
                        ? "rounded-tr-md bg-green-600 text-white"
                        : "rounded-tl-md border border-slate-200/80 bg-white"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <button
                      onClick={() =>
                        setProfileTarget({
                          userId: answer.user_id,
                          name: answer.authorName,
                          avatar: answer.authorAvatar,
                        })
                      }
                      className={`text-sm font-extrabold ${mine && !answer.isAccepted ? "text-white" : "text-[#0B1F3A]"}`}
                    >
                      {mine ? "Você" : answer.authorName}
                    </button>
                    <EditorSeal role={answer.authorRole} />
                    <BadgeChips stats={answer.authorStats} max={2} />
                    <span className={`text-xs ${mine && !answer.isAccepted ? "text-green-100" : "text-slate-400"}`}>
                      {relativeTime(answer.created_at)}
                    </span>
                  </div>

                  {answer.isAccepted && answer.user_id !== question.user_id && (
                    <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-green-600 px-3 py-1 text-xs font-extrabold text-white">
                      <CheckCircle2 className="h-3.5 w-3.5" /> 🏆 Melhor resposta · Resolveu a dúvida
                    </span>
                  )}
                  {answer.user_id === question.user_id && (
                    <span className="mt-2 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-extrabold text-slate-600">
                      Resposta do autor da pergunta · sem pontos nem selo
                    </span>
                  )}
                  {answer.user_id !== question.user_id && isSpecialistIn(specialists, answer.user_id, question.subject) && (
                    <span className="mt-2 block">
                      <AnsweredBySpecialistSeal />
                    </span>
                  )}
                  {isBest && (
                    <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#0B1F3A] px-3 py-1 text-xs font-extrabold text-white">
                      <Award className="h-3.5 w-3.5" /> Resposta mais confiável
                    </span>
                  )}

                  <p
                    className={`mt-2 whitespace-pre-wrap leading-relaxed ${
                      mine && !answer.isAccepted ? "text-white" : "text-slate-700"
                    }`}
                  >
                    {answer.body}
                  </p>

                  <div
                    className={`mt-3 flex flex-wrap items-center gap-1.5 border-t pt-3 ${
                      mine && !answer.isAccepted ? "border-white/25" : "border-slate-100"
                    }`}
                  >
                    {REACTION_EMOJIS.map((emoji) => {
                      const count = answer.reactions[emoji] || 0;
                      const active = answer.myReaction === emoji;
                      return (
                        <button
                          key={emoji}
                          onClick={() => handleReaction(answer, emoji)}
                          disabled={mine || reactingId === answer.id}
                          aria-label={`Reagir com ${emoji}${active ? " (sua reação)" : ""}`}
                          aria-pressed={active}
                          title={mine ? "Você não pode reagir na própria resposta" : active ? "Você reagiu. Toque de novo para tirar." : `Reagir com ${emoji}`}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm transition-transform hover:scale-110 ${
                            active
                              ? "bg-amber-100 ring-2 ring-amber-400"
                              : mine && !answer.isAccepted
                                ? "bg-white/15 hover:bg-white/25"
                                : "bg-slate-50 hover:bg-amber-50"
                          }`}
                        >
                          <span aria-hidden>{emoji}</span>
                          {(
                            <span
                              className={`text-xs font-bold ${
                                mine && !answer.isAccepted && !active ? "text-white" : "text-slate-600"
                              }`}
                            >
                              {count}
                            </span>
                          )}
                        </button>
                      );
                    })}

                    <span
                      className={`mx-1 hidden h-5 w-px sm:block ${
                        mine && !answer.isAccepted ? "bg-white/25" : "bg-slate-200"
                      }`}
                    />

                    <button
                      onClick={() => handleVote(answer, true)}
                      disabled={mine || votingId === answer.id}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                        answer.myVote === true
                          ? "bg-green-600 text-white ring-2 ring-green-300"
                          : mine && !answer.isAccepted
                            ? "bg-white/15 text-white hover:bg-white/25"
                            : "bg-green-50 text-green-700 hover:bg-green-100"
                      }`}
                    >
                      <ThumbsUp className="h-3.5 w-3.5" /> Confio
                      <span>({answer.trustVotes})</span>
                    </button>
                    <button
                      onClick={() => handleVote(answer, false)}
                      disabled={mine || votingId === answer.id}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                        answer.myVote === false
                          ? "bg-rose-600 text-white ring-2 ring-rose-300"
                          : mine && !answer.isAccepted
                            ? "bg-white/15 text-white hover:bg-white/25"
                            : "bg-rose-50 text-rose-600 hover:bg-rose-100"
                      }`}
                    >
                      <ThumbsDown className="h-3.5 w-3.5" /> Não confio
                      <span>({answer.distrustVotes})</span>
                    </button>

                    {percent !== null && (
                      <span
                        className={`text-xs font-semibold ${
                          mine && !answer.isAccepted ? "text-green-100" : "text-slate-400"
                        }`}
                      >
                        {percent}% confiam ({totalVotes} {totalVotes === 1 ? "voto" : "votos"})
                      </span>
                    )}

                    {isQuestionAuthor && !mine && (
                      <button
                        onClick={() => handleAccepted(answer)}
                        disabled={acceptingId === answer.id}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-extrabold transition-colors ${
                          answer.isAccepted
                            ? "bg-white text-green-700 ring-1 ring-green-300 hover:bg-green-100"
                            : "bg-[#0B1F3A] text-white hover:bg-[#14305c]"
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {answer.isAccepted ? "Desmarcar solução" : "Resolveu minha dúvida"}
                      </button>
                    )}

                    {(mine || canModerate) && (
                      <>
                        <button
                          onClick={() => {
                            setEditAnswerTarget(answer);
                            setEditAnswerBody(answer.body);
                          }}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold ${
                            mine && !answer.isAccepted
                              ? "bg-white/15 text-white hover:bg-white/25"
                              : "bg-slate-50 text-slate-600 hover:bg-green-50 hover:text-green-700"
                          }`}
                        >
                          <Pencil className="h-3.5 w-3.5" /> Editar
                        </button>
                        <button
                          onClick={() => setDeleteAnswerTarget(answer)}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold ${
                            mine && !answer.isAccepted
                              ? "bg-white/15 text-white hover:bg-rose-500"
                              : "bg-rose-50 text-rose-600 hover:bg-rose-100"
                          }`}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Excluir
                        </button>
                      </>
                    )}

                    <button
                      onClick={() =>
                        user ? setReportTarget({ answerId: answer.id }) : setLoginInvite("denunciar")
                      }
                      className={`ml-auto flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${
                        mine && !answer.isAccepted
                          ? "text-green-100 hover:bg-white/15"
                          : "text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      }`}
                    >
                      <Flag className="h-3.5 w-3.5" /> Denunciar
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <section className="sticky bottom-4 z-20 mt-8 rounded-3xl border border-slate-200/80 bg-white/95 p-3 shadow-[0_16px_40px_rgba(11,31,58,0.16)] backdrop-blur">
        <div className="flex items-end gap-2">
          <Textarea
            ref={composerRef}
            placeholder={
              user ? "Responder para a comunidade..." : "Entre para responder para a comunidade"
            }
            value={answerBody}
            onFocus={() => {
              if (!user) setLoginInvite("responder");
            }}
            onChange={(e) => setAnswerBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleAnswer();
              }
            }}
            className="max-h-36 min-h-[52px] flex-1 resize-none rounded-3xl border-slate-200 px-4 py-3"
            maxLength={5000}
            rows={1}
          />
          <Button
            onClick={handleAnswer}
            disabled={saving}
            aria-label="Enviar resposta"
            className="h-[52px] shrink-0 rounded-full bg-green-600 px-5 font-bold text-white shadow-[0_10px_24px_rgba(22,163,74,0.30)] hover:bg-green-700"
          >
            <Send className="h-5 w-5 sm:mr-2" />
            <span className="hidden sm:inline">{saving ? "Enviando..." : "Responder"}</span>
          </Button>
        </div>
        <p className="px-2 pt-2 text-xs text-slate-400">
          Enter envia, Shift + Enter quebra a linha.{" "}
          {isQuestionAuthor
            ? "Responder a própria pergunta não rende pontos nem selo. Marque a resposta de um colega quando ela resolver."
            : "Responder colega rende pontos; primeira resposta em até 2h ganha bônus de missão."}
        </p>
      </section>

      <AuthorProfileDialog
        userId={profileTarget?.userId || null}
        name={profileTarget?.name || "Aluno"}
        avatar={profileTarget?.avatar}
        open={!!profileTarget}
        onOpenChange={(open) => !open && setProfileTarget(null)}
      />

      <Dialog open={editQuestionOpen} onOpenChange={setEditQuestionOpen}>
        <DialogContent className="rounded-3xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">
              Editar pergunta
            </DialogTitle>
            <DialogDescription>
              {canModerate && !isQuestionAuthor
                ? "Você está editando conteúdo de outra pessoa como equipe ou especialista. A ação fica registrada."
                : "Ajuste o título e os detalhes da sua pergunta."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Título</label>
              <Input
                value={editQuestionForm.title}
                onChange={(e) => setEditQuestionForm({ ...editQuestionForm, title: e.target.value })}
                className="rounded-2xl"
                maxLength={200}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-bold text-[#0B1F3A]">Detalhes</label>
              <Textarea
                value={editQuestionForm.body}
                onChange={(e) => setEditQuestionForm({ ...editQuestionForm, body: e.target.value })}
                className="min-h-[110px] rounded-2xl"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setEditQuestionOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleEditQuestion}
              disabled={moderating}
              className="rounded-full bg-green-600 font-bold text-white hover:bg-green-700"
            >
              {moderating ? "Salvando..." : "Salvar alterações"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteQuestionOpen} onOpenChange={setDeleteQuestionOpen}>
        <DialogContent className="rounded-3xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">
              Excluir esta pergunta?
            </DialogTitle>
            <DialogDescription>
              {canModerate && !isQuestionAuthor
                ? "Ação de equipe/especialista: a pergunta e todas as respostas dela serão apagadas. A exclusão fica registrada para a administração e não dá para desfazer."
                : "A pergunta e todas as respostas dela serão apagadas. Não dá para desfazer."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setDeleteQuestionOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleDeleteQuestion}
              disabled={moderating}
              className="rounded-full bg-rose-600 font-bold text-white hover:bg-rose-700"
            >
              {moderating ? "Excluindo..." : "Excluir pergunta"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!editAnswerTarget}
        onOpenChange={(open) => !open && setEditAnswerTarget(null)}
      >
        <DialogContent className="rounded-3xl sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">
              Editar resposta
            </DialogTitle>
            <DialogDescription>
              {editAnswerTarget && user && editAnswerTarget.user_id !== user.id
                ? "Você está editando conteúdo de outra pessoa como equipe ou especialista. A ação fica registrada."
                : "Ajuste o texto da sua resposta."}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={editAnswerBody}
            onChange={(e) => setEditAnswerBody(e.target.value)}
            className="min-h-[130px] rounded-2xl"
            maxLength={5000}
          />
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setEditAnswerTarget(null)}>
              Cancelar
            </Button>
            <Button
              onClick={handleEditAnswer}
              disabled={moderating}
              className="rounded-full bg-green-600 font-bold text-white hover:bg-green-700"
            >
              {moderating ? "Salvando..." : "Salvar alterações"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!deleteAnswerTarget}
        onOpenChange={(open) => !open && setDeleteAnswerTarget(null)}
      >
        <DialogContent className="rounded-3xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">
              Excluir esta resposta?
            </DialogTitle>
            <DialogDescription>
              {deleteAnswerTarget && user && deleteAnswerTarget.user_id !== user.id
                ? "Ação de equipe/especialista: a resposta será apagada da conversa. A exclusão fica registrada para a administração e não dá para desfazer."
                : "A resposta será apagada da conversa. Não dá para desfazer."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setDeleteAnswerTarget(null)}>
              Cancelar
            </Button>
            <Button
              onClick={handleDeleteAnswer}
              disabled={moderating}
              className="rounded-full bg-rose-600 font-bold text-white hover:bg-rose-700"
            >
              {moderating ? "Excluindo..." : "Excluir resposta"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!reportTarget} onOpenChange={(open) => !open && setReportTarget(null)}>
        <DialogContent className="rounded-3xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">
              Denunciar conteúdo
            </DialogTitle>
            <DialogDescription>
              Conte o motivo para revisarmos. Sua denúncia não aparece para a comunidade.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            placeholder="Motivo da denúncia (opcional)"
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            className="min-h-[90px] rounded-2xl"
          />
          <DialogFooter>
            <Button variant="outline" className="rounded-full" onClick={() => setReportTarget(null)}>
              Cancelar
            </Button>
            <Button
              onClick={handleReport}
              disabled={reporting}
              className="rounded-full bg-rose-600 font-bold text-white hover:bg-rose-700"
            >
              {reporting ? "Enviando..." : "Enviar denúncia"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <LoginInviteDialog action={loginInvite} onClose={() => setLoginInvite(null)} />
    </div>
  );
};

export default QuestionDetail;
