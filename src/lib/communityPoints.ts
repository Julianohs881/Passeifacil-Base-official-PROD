import { supabase } from "@/integrations/supabase/client";

// Pontos da Comunidade. Os números oficiais ficam na tabela
// community_points_settings no banco, fáceis de ajustar sem mexer no
// código. Aqui só lemos o saldo e pedimos a troca; quem credita ponto
// e libera acesso é o banco, nunca o navegador.
const db = supabase as any;

export interface CommunityPoints {
  balance: number;
  balanceCap: number;
  redeemCost: number;
  redeemDays: number;
  dailyEarned: number;
  dailyCap: number;
  weeklyEarned: number;
  answerPoints: number;
  acceptedPoints: number;
  trustPoints: number;
  accessUntil: string | null;
  isPaidPremium: boolean;
  isAdmin: boolean;
}

export async function fetchMyCommunityPoints(): Promise<CommunityPoints | null> {
  const { data, error } = await db.rpc("my_community_points");
  if (error || !data || data.length === 0) return null;
  const row = data[0];
  return {
    balance: row.balance ?? 0,
    balanceCap: row.balance_cap ?? 150,
    redeemCost: row.redeem_cost ?? 150,
    redeemDays: row.redeem_days ?? 1,
    dailyEarned: row.daily_earned ?? 0,
    dailyCap: row.daily_cap ?? 25,
    weeklyEarned: row.weekly_earned ?? 0,
    answerPoints: row.answer_points ?? 5,
    acceptedPoints: row.accepted_points ?? 15,
    trustPoints: row.trust_points ?? 2,
    accessUntil: row.access_until ?? null,
    isPaidPremium: !!row.is_paid_premium,
    isAdmin: !!row.is_admin,
  };
}

export type RedeemStatus = "redeemed" | "insufficient" | "already_premium" | "admin" | "error";

export async function redeemCommunityPoints(): Promise<{
  status: RedeemStatus;
  balance: number;
  accessUntil: string | null;
}> {
  const { data, error } = await db.rpc("redeem_community_points");
  if (error || !data || data.length === 0) {
    return { status: "error", balance: 0, accessUntil: null };
  }
  return {
    status: data[0].status as RedeemStatus,
    balance: data[0].balance ?? 0,
    accessUntil: data[0].access_until ?? null,
  };
}
