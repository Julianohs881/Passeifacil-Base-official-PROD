import { useState } from "react";
import { Crown, Shuffle } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { startQuizMoreQuestions } from "@/lib/subjectTraining";

/**
 * "Gerar mais 25 questões novas" no resultado do quiz.
 * Sorteia do banco a mesma matéria desta prova, sem repetir o
 * histórico do aluno (zerou, volta para as mais antigas misturadas)
 * e abre OUTRO quiz em tela cheia, igual ao que ele estava
 * respondendo. Nada de responder embutido na tela de resultado.
 */
export default function MoreQuestions({ quizId }: { quizId?: string }) {
  const { isPro, isAdmin } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);

  const premium = isPro() || isAdmin;

  if (!quizId) return null;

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
    navigate(`/quiz/${quizId}/mais-25/${result.session.sessionId}`);
  };

  return (
    <Card className="border-green-200 bg-gradient-to-r from-green-50 to-emerald-50 shadow-lg">
      <CardContent className="p-6 text-center">
        <h3 className="font-display text-xl font-extrabold text-[#0B1F3A]">
          Quer continuar estudando essa matéria?
        </h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
          Abre um novo quiz com 25 questões do banco, da mesma matéria
          desta prova: as novas primeiro, sem repetir o que você já fez.
          Quando zerar a matéria, volta para as mais antigas, misturadas.
        </p>
        {premium ? (
          <Button
            onClick={start}
            disabled={starting}
            size="lg"
            className="mt-4 h-14 rounded-full bg-green-600 px-8 font-extrabold text-white hover:bg-green-700"
          >
            <Shuffle className="mr-2 h-5 w-5" />
            {starting ? "Gerando..." : "Gerar mais 25 questões novas"}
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
