import { useState } from "react";
import { Crown, Shuffle } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { resetQuizMoreSession, startQuizMoreQuestions } from "@/lib/subjectTraining";

type PendingSession = {
  sessionId: string;
  total: number;
  newCount: number;
  repeatedCount: number;
};

/**
 * Gerar mais questões da mesma matéria, até 25.
 * Antes de abrir, se vier menos que 25 novas ou tiver revisão,
 * mostra a quantidade real para o aluno decidir.
 */
export default function MoreQuestions({ quizId }: { quizId?: string }) {
  const { isPro, isAdmin } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);
  const [pending, setPending] = useState<PendingSession | null>(null);

  const premium = isPro() || isAdmin;

  if (!quizId) return null;

  const openSession = async (sessionId: string) => {
    // Rodada nova do Gerar mais começa zerada: se o servidor
    // reaproveitar uma sessão ainda aberta, as respostas dela
    // não podem vir junto. Limpa servidor e aparelho antes de abrir.
    await resetQuizMoreSession(sessionId);
    try {
      const marker = `_mais25_${sessionId}_`;
      Object.keys(localStorage)
        .filter((key) => key.includes(marker))
        .forEach((key) => localStorage.removeItem(key));
    } catch {
      // sem localStorage, segue o jogo
    }
    navigate(`/quiz/${quizId}/mais-25/${sessionId}`);
  };

  const start = async () => {
    if (starting) return;
    setStarting(true);
    const result = await startQuizMoreQuestions(quizId);
    setStarting(false);
    if (!result.session) {
      toast({
        title: "Não deu para gerar mais questões",
        description:
          result.error === "materia sem questao aprovada ainda"
            ? "Ainda não tem questão aprovada dessa matéria no banco. Assim que aprovar, aparece aqui."
            : result.error || "Tenta de novo em instantes.",
        variant: "destructive",
      });
      return;
    }
    const session = result.session;
    if (session.total >= 25 && session.newCount >= 25 && session.repeatedCount === 0) {
      void openSession(session.sessionId);
      return;
    }
    setPending({
      sessionId: session.sessionId,
      total: session.total,
      newCount: session.newCount,
      repeatedCount: session.repeatedCount,
    });
  };

  return (
    <Card className="border-slate-200 bg-white shadow-sm">
      <CardContent className="p-6 text-center">
        <h3 className="font-display text-xl font-extrabold text-[#0B1F3A]">
          Quer continuar estudando essa matéria?
        </h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
          Abre um novo quiz com até 25 questões do banco, da mesma matéria:
          as novas primeiro. Se as novas acabarem, entra revisão das antigas
          e a gente te avisa antes de abrir.
        </p>
        {pending ? (
          <div className="mx-auto mt-4 max-w-md rounded-2xl bg-amber-50 px-4 py-3 text-left text-sm font-semibold text-amber-900">
            <p>
              Dessa vez {pending.total === 1 ? "veio" : "vieram"} {pending.total} {pending.total === 1 ? "questão" : "questões"}:
              {" "}{pending.newCount} nova{pending.newCount === 1 ? "" : "s"}
              {pending.repeatedCount > 0
                ? ` e ${pending.repeatedCount} de revisão das que você já viu`
                : ""}.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                onClick={() => void openSession(pending.sessionId)}
                className="rounded-full bg-green-600 font-extrabold text-white hover:bg-green-700"
              >
                Abrir mesmo assim
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setPending(null)}
                className="rounded-full font-extrabold"
              >
                Agora não
              </Button>
            </div>
          </div>
        ) : premium ? (
          <Button
            onClick={start}
            disabled={starting}
            size="lg"
            className="mt-4 h-14 rounded-full bg-green-600 px-8 font-extrabold text-white hover:bg-green-700"
          >
            <Shuffle className="mr-2 h-5 w-5" />
            {starting ? "Gerando..." : "Gerar mais questões"}
          </Button>
        ) : (
          <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-amber-100 px-4 py-2 text-sm font-extrabold text-amber-800">
            <Crown className="h-4 w-4" /> Gerar mais questões é Premium
          </p>
        )}
      </CardContent>
    </Card>
  );
}
