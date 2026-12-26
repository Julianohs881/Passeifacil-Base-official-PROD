import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { CheckCircle2, Crown, Flame, Star } from "lucide-react";
import { redeemCommunityPoints } from "@/lib/communityPoints";
import { fetchHelpStreak, HelpStreak } from "./communityApi";
import PasseiCoin from "@/components/Gamification/PasseiCoin";

/**
 * Saldo de pontos da Comunidade, com progresso até a troca.
 * Responder rende pontos; juntar o custo libera Provas e Atividades
 * por alguns dias. No teto, para de acumular até trocar.
 */
const PointsCard = ({ compact = false }: { compact?: boolean }) => {
  const { user, communityPoints, refreshCommunityPoints, isAdmin } = useAuth();
  const { toast } = useToast();
  const [redeeming, setRedeeming] = useState(false);
  const [streak, setStreak] = useState<HelpStreak | null>(null);
  useEffect(() => {
    if (user) fetchHelpStreak(user.id).then(setStreak);
  }, [user, communityPoints?.balance]);

  if (!user || !communityPoints) return null;

  const points = communityPoints;
  const redeemDaysLabel = points.redeemDays === 1 ? "1 dia" : `${points.redeemDays} dias`;
  const progress = Math.min(100, Math.round((points.balance / points.redeemCost) * 100));
  const atCap = points.balance >= points.balanceCap;
  const canRedeem =
    points.balance >= points.redeemCost && !points.isPaidPremium && !isAdmin;
  const accessUntilLabel = points.accessUntil
    ? new Date(points.accessUntil).toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
    : null;

  const handleRedeem = async () => {
    setRedeeming(true);
    const result = await redeemCommunityPoints();
    setRedeeming(false);
    if (result.status === "redeemed") {
      toast({
        title: "Provas e Atividades liberadas",
        description: `Seus pontos viraram ${redeemDaysLabel} de acesso integral a Provas e Atividades. Aproveite para estudar.`,
      });
    } else if (result.status === "already_premium" || result.status === "admin") {
      toast({
        title: "Você já tem acesso total",
        description: "Assinante e administrador não precisam trocar pontos.",
      });
    } else if (result.status === "insufficient") {
      toast({
        title: "Pontos insuficientes",
        description: `Junte ${points.redeemCost} pontos respondendo na Comunidade para trocar.`,
        variant: "destructive",
      });
    } else {
      toast({
        title: "Não foi possível trocar agora",
        description: "Tente novamente em instantes. Seus pontos continuam guardados.",
        variant: "destructive",
      });
    }
    await refreshCommunityPoints();
  };

  return (
    <section className="rounded-3xl border border-amber-200 bg-gradient-to-r from-amber-50 to-white p-5 shadow-[0_2px_10px_rgba(11,31,58,0.05)] sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 font-display text-lg font-extrabold text-[#0B1F3A]">
            <PasseiCoin animated className="h-6 w-6" /> Meus pontos da Comunidade
          </p>
          <p className="mt-1 max-w-xl text-sm text-slate-600">
            Responder colega rende {points.answerPoints} pontos, resolver a dúvida rende mais{" "}
            {points.acceptedPoints}, cada Confio rende {points.trustPoints} e responder
            dúvida sem resposta em até 2h rende bônus de missão. Juntando{" "}
            {points.redeemCost} pontos, você libera {redeemDaysLabel} de acesso integral a
            Provas e Atividades.
          </p>
        </div>
        <div className="rounded-2xl bg-white px-4 py-2 text-center ring-1 ring-amber-200">
          <p className="flex items-center justify-center gap-1 font-display text-2xl font-extrabold text-[#0B1F3A]">
            <Star className="h-5 w-5 fill-amber-400 text-amber-400" /> {points.balance}
          </p>
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            saldo atual · meta {points.redeemCost}
          </p>
        </div>
      </div>

      <div
        className="mt-4 h-3 overflow-hidden rounded-full bg-amber-100"
        role="progressbar"
        aria-valuenow={points.balance}
        aria-valuemin={0}
        aria-valuemax={points.redeemCost}
        aria-label="Progresso até a troca de pontos"
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-amber-400 to-green-500 transition-all"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold text-slate-600">
          {accessUntilLabel ? (
            <span className="inline-flex items-center gap-1.5 text-green-700">
              <CheckCircle2 className="h-4 w-4" /> Acesso liberado pelos pontos até{" "}
              {accessUntilLabel}
            </span>
          ) : points.isPaidPremium || isAdmin ? (
            <span className="inline-flex items-center gap-1.5 text-green-700">
              <Crown className="h-4 w-4" /> Você já tem acesso total, não precisa trocar pontos
            </span>
          ) : atCap ? (
            <span className="text-amber-800">
              Você atingiu o teto de {points.balanceCap} pontos. Troque agora para voltar a
              acumular.
            </span>
          ) : (
            <>
              Faltam {Math.max(points.redeemCost - points.balance, 0)} pontos para trocar.
              Hoje: {points.dailyEarned} de {points.dailyCap} possíveis · Últimos 7 dias:{" "}
              {points.weeklyEarned} pontos ajudando.
            </>
          )}
        </p>
        {streak && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-100 px-3 py-1.5 text-sm font-extrabold text-orange-800 ring-1 ring-orange-300">
            <Flame className="h-4 w-4" />
            {streak.current_streak > 0
              ? `${streak.current_streak} ${streak.current_streak === 1 ? "dia" : "dias"} de sequência ajudando na Comunidade`
              : "Sequência ajudando na Comunidade: ajude hoje e acenda o foguinho"}
            {streak.helped_today ? " · hoje já ajudou" : ""}
          </span>
        )}
        {!compact && canRedeem && (
          <Button
            onClick={handleRedeem}
            disabled={redeeming}
            className="rounded-full bg-green-600 px-6 font-extrabold text-white hover:bg-green-700"
          >
            {redeeming
              ? "Trocando..."
              : `Trocar ${points.redeemCost} pontos por ${redeemDaysLabel}`}
          </Button>
        )}
      </div>
    </section>
  );
};

export default PointsCard;
