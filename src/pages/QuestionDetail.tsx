import { useEffect, useState } from "react";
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
  BadgeCheck,
  Flag,
  HelpCircle,
  MessageCircle,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import {
  CommunityAnswer,
  CommunityQuestion,
  createAnswer,
  fetchAnswers,
  fetchQuestion,
  formatDate,
  reportContent,
  trustPercent,
  voteAnswer,
} from "@/components/Community/communityApi";

const QuestionDetail = () => {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [question, setQuestion] = useState<CommunityQuestion | null>(null);
  const [answers, setAnswers] = useState<CommunityAnswer[]>([]);
  const [loading, setLoading] = useState(true);
  const [answerBody, setAnswerBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [votingId, setVotingId] = useState<string | null>(null);

  const [reportTarget, setReportTarget] = useState<{
    questionId?: string;
    answerId?: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reporting, setReporting] = useState(false);

  const load = async () => {
    if (!id) return;
    setLoading(true);
    const [q, a] = await Promise.all([fetchQuestion(id), fetchAnswers(id, user?.id)]);
    setQuestion(q);
    setAnswers(a || []);
    setLoading(false);
  };

  useEffect(() => {
    load();
    // Recarrega quando o usuário é identificado, para marcar os votos dele
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user?.id]);

  const handleAnswer = async () => {
    if (!user) {
      navigate("/login");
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
    toast({ title: "Resposta publicada", description: "Obrigado por ajudar a comunidade." });
    load();
  };

  const handleVote = async (answer: CommunityAnswer, trust: boolean) => {
    if (!user) {
      navigate("/login");
      return;
    }
    if (answer.user_id === user.id) {
      toast({ title: "Essa resposta é sua", description: "Você não pode votar na própria resposta." });
      return;
    }
    setVotingId(answer.id);
    const ok = await voteAnswer({
      answerId: answer.id,
      userId: user.id,
      trust,
      currentVote: answer.myVote,
    });
    setVotingId(null);
    if (!ok) {
      toast({
        title: "Não foi possível votar",
        description: "Tente novamente em instantes.",
        variant: "destructive",
      });
      return;
    }
    load();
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
  const bestAnswerId =
    answers.length > 0 && answers[0].trustVotes > 0 ? answers[0].id : null;

  return (
    <div className="container max-w-3xl py-8 sm:py-12">
      <Button asChild variant="ghost" className="mb-5 rounded-full font-bold text-[#0B1F3A] hover:bg-green-50">
        <Link to="/explore?aba=perguntas">
          <ArrowLeft className="mr-2 h-4 w-4" /> Perguntas e respostas
        </Link>
      </Button>

      <article className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_2px_10px_rgba(11,31,58,0.05)] sm:p-8">
        <div className="flex items-start gap-4">
          <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${color.badge}`}>
            <HelpCircle className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl font-extrabold leading-tight text-[#0B1F3A] sm:text-3xl">
              {question.title}
            </h1>
            <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
              {question.subject && (
                <span className={`rounded-full px-2.5 py-1 ${color.soft} ${color.text}`}>
                  {question.subject}
                </span>
              )}
              {question.course && (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                  {question.course}
                </span>
              )}
              <span className="rounded-full bg-green-100 px-2.5 py-1 text-green-700">Gratuito</span>
            </div>
            <p className="mt-3 text-xs text-slate-400">
              Perguntado por{" "}
              <span className="font-semibold text-slate-600">{question.authorName}</span> ·{" "}
              {formatDate(question.created_at)}
            </p>
          </div>
          <button
            onClick={() =>
              user ? setReportTarget({ questionId: question.id }) : navigate("/login")
            }
            className="flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:bg-rose-50 hover:text-rose-600"
          >
            <Flag className="h-3.5 w-3.5" /> Denunciar
          </button>
        </div>
        {question.body && (
          <p className="mt-5 whitespace-pre-wrap leading-relaxed text-slate-700">{question.body}</p>
        )}
      </article>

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
            Sabe a resposta? Ajude seu colega e ganhe votos de confiança.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {answers.map((answer) => {
            const percent = trustPercent(answer);
            const totalVotes = answer.trustVotes + answer.distrustVotes;
            const isBest = answer.id === bestAnswerId;
            return (
              <article
                key={answer.id}
                className={`rounded-3xl border bg-white p-6 shadow-[0_2px_10px_rgba(11,31,58,0.05)] ${
                  isBest ? "border-2 border-green-500" : "border-slate-200/80"
                }`}
              >
                {isBest && (
                  <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-green-600 px-3 py-1 text-xs font-extrabold text-white">
                    <Award className="h-3.5 w-3.5" /> Resposta mais confiável
                  </span>
                )}
                <p className="whitespace-pre-wrap leading-relaxed text-slate-700">{answer.body}</p>

                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                  <span>
                    Respondido por{" "}
                    <span className="font-semibold text-slate-600">{answer.authorName}</span>
                  </span>
                  <span>{formatDate(answer.created_at)}</span>
                  {answer.authorTrustTotal > 0 && (
                    <span className="inline-flex items-center gap-1 font-semibold text-green-700">
                      <BadgeCheck className="h-3.5 w-3.5" />
                      {answer.authorTrustTotal}{" "}
                      {answer.authorTrustTotal === 1
                        ? "voto de confiança recebido"
                        : "votos de confiança recebidos"}
                      {answer.authorTrustTotal >= 10 ? " · Ajudante confiável" : ""}
                    </span>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
                  <span className="mr-1 text-sm font-bold text-[#0B1F3A]">
                    {percent === null
                      ? "Essa resposta é confiável?"
                      : `${percent}% confiam (${totalVotes} ${totalVotes === 1 ? "voto" : "votos"})`}
                  </span>
                  <button
                    onClick={() => handleVote(answer, true)}
                    disabled={votingId === answer.id}
                    className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold transition-colors ${
                      answer.myVote === true
                        ? "bg-green-600 text-white"
                        : "bg-green-50 text-green-700 hover:bg-green-100"
                    }`}
                  >
                    <ThumbsUp className="h-4 w-4" /> Confio
                    {answer.trustVotes > 0 && <span>({answer.trustVotes})</span>}
                  </button>
                  <button
                    onClick={() => handleVote(answer, false)}
                    disabled={votingId === answer.id}
                    className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold transition-colors ${
                      answer.myVote === false
                        ? "bg-rose-600 text-white"
                        : "bg-rose-50 text-rose-600 hover:bg-rose-100"
                    }`}
                  >
                    <ThumbsDown className="h-4 w-4" /> Não confio
                    {answer.distrustVotes > 0 && <span>({answer.distrustVotes})</span>}
                  </button>
                  <button
                    onClick={() =>
                      user ? setReportTarget({ answerId: answer.id }) : navigate("/login")
                    }
                    className="ml-auto flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Flag className="h-3.5 w-3.5" /> Denunciar
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <section className="mt-8 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_2px_10px_rgba(11,31,58,0.05)] sm:p-8">
        <h2 className="font-display text-xl font-extrabold text-[#0B1F3A]">Sua resposta</h2>
        <p className="mt-1 text-sm text-slate-500">
          Responda com suas palavras. A comunidade vota se confia na sua resposta.
        </p>
        <Textarea
          placeholder="Escreva sua resposta aqui..."
          value={answerBody}
          onChange={(e) => setAnswerBody(e.target.value)}
          className="mt-4 min-h-[130px] rounded-2xl"
          maxLength={5000}
        />
        <div className="mt-4 flex justify-end">
          <Button
            onClick={handleAnswer}
            disabled={saving}
            className="h-12 rounded-full bg-green-600 px-7 font-bold text-white shadow-[0_10px_24px_rgba(22,163,74,0.30)] hover:bg-green-700"
          >
            {saving ? "Publicando..." : user ? "Responder" : "Entrar para responder"}
          </Button>
        </div>
      </section>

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
    </div>
  );
};

export default QuestionDetail;
