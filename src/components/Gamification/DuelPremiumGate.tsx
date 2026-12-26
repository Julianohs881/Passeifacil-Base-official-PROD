import { Link } from "react-router-dom";
import { Crown } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DuelTrialState } from "@/lib/gamification";

/**
 * Duelo de quiz de usuário é grátis e ilimitado. Duelo e provas
 * da comunidade são Premium. Assistir, torcer e palpitar é grátis.
 */
export const DUEL_PREMIUM_MESSAGE =
  "Duelo de quiz de usuário é grátis. Duelo da comunidade é Premium 👑 Assistir, torcer e palpitar continua liberado.";

export function isDuelPremiumError(error: string | null | undefined): boolean {
  return Boolean(error && /premium/i.test(error));
}

export function isDuelTrialExhaustedError(
  error: string | null | undefined
): boolean {
  return isDuelPremiumError(error);
}

export default function DuelPremiumGate({
  trial,
}: {
  compact?: boolean;
  trial?: DuelTrialState | null;
}) {
  if (trial?.is_premium) {
    return (
      <p className="text-center text-sm font-extrabold text-[#46a302]">
        Premium ativo para jogar duelo 👑
      </p>
    );
  }

  return (
    <div className="text-center">
      <p className="text-sm font-extrabold text-[#4b4b4b]">
        🥊 Duelo de quiz de usuário é grátis
      </p>
      <details className="mt-1 text-sm font-semibold text-[#777]">
        <summary className="cursor-pointer font-bold text-[#1899d6]">
          Como funciona
        </summary>
        <p className="mx-auto mt-1 max-w-md">
          Desafie no seu quiz ou aceite o quiz de outro aluno, sem limite e
          sem moedas. Duelo e provas da comunidade são Premium. Assistir,
          torcer e palpitar continua liberado.
        </p>
      </details>
      <Link to="/subscription">
        <Button className="mt-2 h-10 bg-amber-500 px-6 font-black text-white shadow-[0_3px_0_#b45309] transition hover:bg-amber-400 active:translate-y-0.5 active:shadow-none">
          <Crown className="mr-2 h-5 w-5" /> Assinar Premium
        </Button>
      </Link>
    </div>
  );
}
