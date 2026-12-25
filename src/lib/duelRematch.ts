import { fetchDuel } from "@/lib/gamification";

/** Revanche detectada sem migration: existe duelo anterior concluído
 * entre os mesmos dois, mesma matéria, até 7 dias antes desta
 * chamada. Quem ganhou aquela aparece de troféu chamando, quem
 * perdeu aparece machucado (curativo e olho roxo). */
export interface DuelRematchInfo {
  creatorWon: boolean;
}

interface DuelLike {
  id: string;
  subject: string | null;
  created_at: string;
  creator_name: string;
  opponent_name: string | null;
  i_am_creator: boolean;
  accepted_at: string | null;
  question_count?: number | null;
}

/**
 * Retorna a revanche da chamada, `null` se for chamada comum
 * (sem duelo anterior ou empate) e `undefined` se o duelo anterior
 * ainda não terminou para os dois (tentar de novo depois).
 */
export async function detectDuelRematch(
  call: DuelLike,
  duels: DuelLike[]
): Promise<DuelRematchInfo | null | undefined> {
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
  if (!previous) return null;
  const info = await fetchDuel(previous.id);
  if (!info || info.my_correct == null || !info.other_finished || info.other_correct == null) {
    return undefined;
  }
  const myScore = info.my_correct;
  const otherScore = info.other_correct;
  const myDuration = info.my_duration ?? Infinity;
  const otherDuration = info.other_duration ?? Infinity;
  if (myScore === otherScore && myDuration === otherDuration) return null; // empate
  const iWonPrevious =
    myScore > otherScore || (myScore === otherScore && myDuration < otherDuration);
  return { creatorWon: call.i_am_creator ? iWonPrevious : !iWonPrevious };
}
