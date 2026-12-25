import { Link } from "react-router-dom";
import { Crown, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Regra do Juliano: assistir, torcer e palpitar é para todo aluno
 * logado. Jogar o duelo é Premium, porque as questões vêm das
 * provas da comunidade, que são pagas. Admin/premium (isPro) passa.
 */
export const DUEL_PREMIUM_MESSAGE =
  "Jogar duelo é Premium 👑 As questões vêm das provas da comunidade. Assine para desafiar e aceitar duelos. Assistir, torcer e palpitar continua liberado para você.";

export function isDuelPremiumError(error: string | null | undefined): boolean {
  return Boolean(error && /premium/i.test(error));
}

export default function DuelPremiumGate({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`rounded-2xl border-2 border-amber-200 bg-amber-50 text-center ${compact ? "p-4" : "p-5"}`}>
      <Crown className="mx-auto h-9 w-9 text-amber-500" />
      <p className="mt-2 text-base font-extrabold text-[#0B1F3A]">
        Jogar duelo é Premium 👑
      </p>
      <p className="mx-auto mt-1 max-w-md text-sm font-semibold text-slate-600">
        As questões do duelo vêm das provas da comunidade. Assine para
        desafiar um amigo e aceitar duelos.
      </p>
      <p className="mt-2 flex items-center justify-center gap-1 text-sm font-bold text-green-700">
        <Eye className="h-4 w-4" /> Assistir, torcer e palpitar já está liberado para você.
      </p>
      <Link to="/subscription">
        <Button className="mt-3 h-11 bg-amber-500 px-7 font-black text-white shadow-[0_3px_0_#b45309] transition hover:bg-amber-400 active:translate-y-0.5 active:shadow-none">
          <Crown className="mr-2 h-5 w-5" /> Assinar Premium
        </Button>
      </Link>
    </div>
  );
}
