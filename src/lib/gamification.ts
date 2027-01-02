// Gamificação sem IA: cronômetro/ranking, duelo, top ajudantes,
// sequência/meta e revisão de erradas. Tudo via RPC (migration
// 20261223000001_gamification_test). Se a migration ainda não foi
// aplicada, as funções retornam null/[] e a tela segue normal.
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export interface RankingRow {
  user_id: string; name: string; avatar_url: string | null;
  correct_count: number; total_questions: number;
  duration_seconds: number; finished_at: string;
}
export interface TopHelper {
  user_id: string; name: string; avatar_url: string | null;
  answers: number; accepted: number; trust_received: number; points_earned: number;
}
export type DuelQuestionCount = 10 | 25;
export interface DuelInfo {
  id: string; creator_id: string; creator_name: string;
  opponent_id: string | null; opponent_name: string | null;
  subject: string | null; status: string; expires_at: string;
  /** 10 (rápido) ou 25 (longo). Antes da migration, undefined = 10. */
  question_count?: DuelQuestionCount | number | null;
  /** Duelo simultâneo (migration 20261224000002). Antes dela, vêm
   * undefined e a tela degrada para o fluxo antigo. */
  accepted_at?: string | null; starts_at?: string | null; server_now?: string | null;
  /** Migration 29: convite aberto da comunidade (Desafiar no quiz). */
  open_challenge?: boolean | null;
  /** Duelo de quiz privado de usuário: grátis e ilimitado. */
  is_own_quiz?: boolean | null;
  source_quiz_id?: string | null;
  /** Entrada em moedas gravada no duelo. Quiz próprio = 0. */
  coin_entry_amount?: number | null;
  /** Desistência depois do aceite: quem desistiu perde, o outro ganha. */
  forfeited_by?: string | null; forfeited_at?: string | null;
  my_attempt_id: string | null; my_correct: number | null; my_duration: number | null;
  other_correct: number | null; other_duration: number | null; other_finished: boolean;
}
export interface DuelQuestion { id: string; statement: string; options: string[]; image_url: string | null }

/**
 * Duelo da comunidade é Premium. Duelo de quiz de usuário é
 * grátis e ilimitado, sem reserva nem consumo.
 */
export interface DuelTrialState {
  is_premium: boolean;
  used: number;
  reserved: number;
  remaining: number;
  can_play: boolean;
  can_play_this_duel: boolean;
  trial_coins: number;
  balance: number;
}

export async function fetchDuelTrialState(
  duelId?: string | null
): Promise<DuelTrialState | null> {
  const { data, error } = await db.rpc("my_duel_trial", {
    p_duel_id: duelId || null,
  });
  if (error) { console.error("my_duel_trial", error); return null; }
  return data?.[0] || null;
}

export function isDuelTrialExhaustedError(
  error: string | null | undefined
): boolean {
  return Boolean(error && /premium necessario|duelo da comunidade.*premium/i.test(error));
}
export interface WrongQuestion {
  id: string; statement: string; options: string[];
  correct_index: number; explanation: string | null; quiz_title: string;
}

export function formatDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null) return "--:--";
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export async function startQuizAttempt(quizId: string) {
  const { data, error } = await db.rpc("start_quiz_attempt", { p_quiz_id: quizId });
  if (error || !data?.[0]) return null;
  return data[0] as { attempt_id: string; started_at: string };
}

// Cronômetro pausa fora do quiz: servidor acumula só os
// trechos com a tela aberta e visível.
export async function pauseQuizAttempt(attemptId: string) {
  const { error } = await db.rpc("pause_quiz_attempt", {
    p_attempt_id: attemptId,
  });
  return !error;
}

export async function resumeQuizAttempt(attemptId: string) {
  const { error } = await db.rpc("resume_quiz_attempt", {
    p_attempt_id: attemptId,
  });
  return !error;
}

export async function finishQuizAttempt(
  attemptId: string,
  answers: { question_id: string; selected_option: number }[]
) {
  const { data, error } = await db.rpc("finish_quiz_attempt", {
    p_attempt_id: attemptId, p_answers: answers,
  });
  if (error || !data?.[0]) return null;
  return data[0] as { correct_count: number; total_questions: number; duration_seconds: number };
}

export async function fetchQuizRanking(quizId: string): Promise<RankingRow[]> {
  const { data, error } = await db.rpc("quiz_ranking", { p_quiz_id: quizId, p_limit: 20 });
  return error ? [] : (data || []);
}

export async function fetchTopHelpers(days = 7): Promise<TopHelper[]> {
  const { data, error } = await db.rpc("community_top_helpers", { p_days: days, p_limit: 10 });
  return error ? [] : (data || []);
}

export const OPEN_DUEL_DUPLICATE_MESSAGE =
  "Você já tem um convite aberto aguardando aceite. Cancele o atual para criar outro.";

/** Um convite aberto por pessoa: servidor pode recusar com a
 * mensagem amigável ou, em corrida/duas abas, com o nome cru do
 * índice único. A tela nunca mostra esse erro técnico. */
export function isOpenDuelDuplicateError(
  error: string | null | undefined
): boolean {
  if (!error) return false;
  const normalized = error
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return (
    normalized.includes("convite aberto ja existe") ||
    normalized.includes("voce ja tem um convite aberto") ||
    normalized.includes("duels_one_open_challenge_per_creator") ||
    (normalized.includes("duplicate key value violates unique constraint") &&
      normalized.includes("open_challenge"))
  );
}

function friendlyDuelCreateError(error: any): string {
  const message = error?.message || "erro desconhecido";
  return isOpenDuelDuplicateError(message)
    ? OPEN_DUEL_DUPLICATE_MESSAGE
    : message;
}

export async function createDuel(
  subject?: string, opponentId?: string, questionCount: DuelQuestionCount = 10,
  sourceQuizId?: string | null
): Promise<string | null> {
  const result = await createDuelDetailed(subject, opponentId, questionCount, sourceQuizId);
  return result.id;
}

/** create_duel devolve tabela (duel_id, invite_token): o PostgREST
 * entrega uma lista com a linha. Nunca usar a linha como texto,
 * senão o link sai /duelo/[object Object]. */
function parseCreatedDuel(data: any): { id: string | null; inviteToken: string | null } {
  const row = Array.isArray(data) ? data[0] : data;
  if (typeof row === "string") return { id: row, inviteToken: null };
  const id = row?.duel_id || row?.id || null;
  return {
    id: typeof id === "string" && id ? id : null,
    inviteToken: typeof row?.invite_token === "string" ? row.invite_token : null,
  };
}

/** Igual ao createDuel, mas devolve o erro real para a tela mostrar. */
export async function createDuelDetailed(
  subject?: string,
  opponentId?: string,
  questionCount: DuelQuestionCount = 10,
  sourceQuizId?: string | null
): Promise<{ id: string | null; inviteToken: string | null; error: string | null }> {
  const count: DuelQuestionCount = questionCount === 25 ? 25 : 10;
  // Sem oponente definido, o link precisa nascer como convite aberto
  // na assinatura nova; com oponente, mantém a chamada direta atual.
  const { data, error } = opponentId
    ? await db.rpc("create_duel", {
        p_subject: subject?.trim() || null, p_opponent: opponentId,
        p_question_count: count, p_source_quiz_id: sourceQuizId || null,
      })
    : await db.rpc("create_duel", {
        p_subject: subject?.trim() || null, p_question_count: count,
        p_opponent_email: null, p_open: true,
        p_source_quiz_id: sourceQuizId || null,
      });
  if (error) return { id: null, inviteToken: null, error: friendlyDuelCreateError(error) };
  const created = parseCreatedDuel(data);
  if (!created.id) return { id: null, inviteToken: null, error: "duelo criado sem id no retorno" };
  return { ...created, error: null };
}

export async function fetchDuel(duelId: string): Promise<DuelInfo | null> {
  const result = await fetchDuelDetailed(duelId);
  return result.data;
}

/** Igual ao fetchDuel, mas devolve o erro: link de duelo nunca pode
 * ficar em "Carregando" infinito quando a RPC recusa/falha. */
export async function fetchDuelDetailed(duelId: string): Promise<{
  data: DuelInfo | null; error: string | null;
}> {
  const { data, error } = await db.rpc("get_duel", { p_duel_id: duelId });
  if (error) return { data: null, error: error.message || "erro desconhecido" };
  if (!data?.[0]) return { data: null, error: "duelo nao encontrado" };
  return { data: data[0], error: null };
}

export async function fetchDuelQuestions(duelId: string): Promise<DuelQuestion[]> {
  const { data, error } = await db.rpc("get_duel_questions", { p_duel_id: duelId });
  if (error) return [];
  // Id repetido faria a próxima questão nascer já respondida (answers
  // é por id). Mantém a primeira ocorrência de cada questão.
  const seen = new Set<string>();
  return ((data || []) as DuelQuestion[]).filter((q) => {
    if (!q?.id || seen.has(q.id)) return false;
    // Mesma questão com outro id também não reaparece no duelo.
    const key = `${(q.statement || "").trim().toLowerCase().replace(/\s+/g, " ")}|${(q.options || []).join("|").toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(q.id);
    seen.add(key);
    return true;
  });
}

export async function startDuelAttempt(duelId: string) {
  const { data, error } = await db.rpc("start_duel_attempt", { p_duel_id: duelId });
  if (error || !data?.[0]) return null;
  return data[0] as { attempt_id: string; started_at: string };
}

/** Aceite do oponente: servidor grava o início sincronizado (+10s). */
export async function acceptDuel(duelId: string): Promise<{
  accepted_at: string; starts_at: string; server_now: string;
} | null> {
  const result = await acceptDuelDetailed(duelId);
  return result.data;
}

/** Igual ao acceptDuel, mas devolve o erro real (Premium, moedas). */
export async function acceptDuelDetailed(duelId: string): Promise<{
  data: { accepted_at: string; starts_at: string; server_now: string } | null;
  error: string | null;
}> {
  const { data, error } = await db.rpc("accept_duel", {
    p_duel_id: duelId, p_invite_token: null,
  });
  if (error) return { data: null, error: error.message || "erro desconhecido" };
  const row = data?.[0];
  if (!row?.starts_at) return { data: null, error: "erro desconhecido" };
  // O banco devolve duel_id e starts_at. accepted_at e server_now são
  // derivados aqui para a contagem não nascer com data inválida:
  // aceite foi 10s antes do início, e "agora" é o momento da resposta.
  const startsAt = new Date(row.starts_at).getTime();
  return {
    data: {
      accepted_at: row.accepted_at || new Date(startsAt - 10000).toISOString(),
      starts_at: row.starts_at,
      server_now: row.server_now || new Date().toISOString(),
    },
    error: null,
  };
}

/** Recusa chamada/revanche: servidor marca expirada (status existente,
 * sem apagar histórico). Se RPC ainda não aplicada, guarda local e
 * a chamada some para quem recusou neste aparelho. */
export async function declineDuel(duelId: string): Promise<boolean> {
  const { data, error } = await db.rpc("decline_duel", { p_duel_id: duelId });
  try { localStorage.setItem(`pf_duel_declined_${duelId}`, "1"); } catch { /* segue */ }
  return !error && data !== false;
}
export function duelDeclinedLocally(duelId: string): boolean {
  try { return localStorage.getItem(`pf_duel_declined_${duelId}`) === "1"; } catch { return false; }
}

/** Criador cancela a própria chamada aguardando aceite: servidor marca
 * expirada. Sem a RPC ainda, guarda local e some neste aparelho. */
export async function cancelDuel(duelId: string): Promise<boolean> {
  const { data, error } = await db.rpc("cancel_duel", { p_duel_id: duelId });
  try { localStorage.setItem(`pf_duel_declined_${duelId}`, "1"); } catch { /* segue */ }
  return !error && data !== false;
}

/** Desistir depois de aceitar: servidor fecha os dois placares,
 * marca quem desistiu e o outro ganha (pote incluído). Vale quiz
 * e flashcards, é o mesmo duelo por baixo. */
export async function forfeitDuel(duelId: string): Promise<boolean> {
  const { data, error } = await db.rpc("forfeit_duel", { p_duel_id: duelId });
  if (error) { console.error("forfeit_duel", error); return false; }
  return data !== false;
}

export interface DuelWeekRank {
  user_id: string; name: string; wins: number; duels: number; correct: number;
}
/** Ranking de duelos da semana (vitórias). null = erro/sem RPC ainda,
 * para a tela mostrar skeleton/erro em vez de "ninguém" piscando. */
export async function fetchDuelWeekRanking(): Promise<DuelWeekRank[] | null> {
  const { data, error } = await db.rpc("duel_week_ranking", { p_limit: 5 });
  if (error) { console.error("duel_week_ranking", error); return null; }
  return data || [];
}

/** Chamada direta (com oponente escolhido) vale 24h. Link sem
 * oponente segue o expires_at do duelo (7 dias). O banco expira as
 * antigas em my_duels/accept_duel (migration 20261224000011); aqui
 * é a mesma regra para a tela não mostrar chamada morta. */
export const DUEL_CALL_TTL_MS = 24 * 60 * 60 * 1000;
export function duelCallExpired(call: {
  created_at: string; accepted_at?: string | null; status?: string;
  expires_at?: string | null; opponent_id?: string | null;
  opponent_name?: string | null;
}): boolean {
  if (call.accepted_at) return false;
  if (call.status && call.status !== "open") return true;
  const now = Date.now();
  if (call.expires_at && new Date(call.expires_at).getTime() <= now) return true;
  const direct = Boolean(call.opponent_id || call.opponent_name);
  return direct && now - new Date(call.created_at).getTime() >= DUEL_CALL_TTL_MS;
}

/**
 * Trava a resposta da questão no servidor (timeout = -1) e devolve só
 * acerto/erro, para efeito visual e combo sem expor o gabarito.
 * Se a RPC ainda não existe (migration pendente), retorna null e a
 * tela segue sem feedback, como antes.
 */
export async function answerDuelQuestion(
  attemptId: string, questionId: string, selectedOption: number
): Promise<{ is_correct: boolean; answered_count: number; correct_index?: number | null } | null> {
  const { data, error } = await db.rpc("answer_duel_question", {
    p_attempt_id: attemptId, p_question_id: questionId,
    p_selected_option: selectedOption,
  });
  if (error || !data?.[0]) return null;
  return data[0];
}

export async function fetchMyDuels() {
  const { data, error } = await db.rpc("my_duels");
  return error ? [] : (data || []);
}

/**
 * Feed de duelos da comunidade + espectador (migration
 * 20261224000006): só duelos aceitos, primeiro nome, matéria,
 * placar parcial (respondidas/acertos) e série melhor de 3.
 * Nunca pergunta, alternativa ou gabarito. Sem a RPC ainda,
 * devolve vazio/null e a tela segue normal.
 */
export interface CommunityDuel {
  id: string; subject: string | null;
  created_at: string; accepted_at: string; starts_at: string | null;
  server_now: string; phase: "countdown" | "live" | "finished" | "stalled";
  creator_name: string; opponent_name: string; total_questions: number;
  creator_answered: number; creator_correct: number;
  creator_finished: boolean; creator_duration: number | null;
  opponent_answered: number; opponent_correct: number;
  opponent_finished: boolean; opponent_duration: number | null;
  series_creator_wins: number; series_opponent_wins: number;
  is_mine: boolean;
  /** Migration 20261224000011: qual lado é meu (torcida/palpite). */
  is_creator?: boolean; is_opponent?: boolean;
}

/**
 * Duelo antigo travado não é "duelando agora": se começou há mais
 * de 30 minutos e os dois não terminaram (ex.: um terminou e o
 * outro ficou no 0), vira Pausado. Vale mesmo se a RPC antiga
 * ainda devolver "live" só porque alguém respondeu alguma questão.
 */
export function normalizeCommunityDuel(duel: CommunityDuel): CommunityDuel {
  // Placar nunca passa do total: resposta repetida/recontada na RPC
  // antiga não vira 12/10 na tela (servidor conta DISTINCT agora).
  const total = Math.max(1, duel.total_questions || 10);
  const cap = (n: number) => Math.max(0, Math.min(n || 0, total));
  duel = {
    ...duel,
    total_questions: total,
    creator_answered: cap(duel.creator_answered),
    creator_correct: cap(duel.creator_correct),
    opponent_answered: cap(duel.opponent_answered),
    opponent_correct: cap(duel.opponent_correct),
  };
  if (duel.creator_finished && duel.opponent_finished) {
    return { ...duel, phase: "finished" };
  }
  const serverNow = new Date(duel.server_now).getTime();
  const starts = duel.starts_at ? new Date(duel.starts_at).getTime() : NaN;
  const accepted = new Date(duel.accepted_at).getTime();
  const reference = Number.isFinite(starts) ? starts : accepted;
  if (Number.isFinite(starts) && starts > serverNow) {
    return { ...duel, phase: "countdown" };
  }
  if (Number.isFinite(reference) && serverNow - reference > 30 * 60 * 1000) {
    return { ...duel, phase: "stalled" };
  }
  return duel;
}

const phaseRank = (phase: CommunityDuel["phase"]) =>
  phase === "live" ? 0 : phase === "countdown" ? 1 : phase === "finished" ? 2 : 3;

export async function fetchCommunityDuels(limit = 8): Promise<CommunityDuel[] | null> {
  const { data, error } = await db.rpc("community_duel_feed", { p_limit: limit, p_duel_id: null });
  if (error) { console.error("community_duel_feed", error); return null; }
  return (data || [])
    .map(normalizeCommunityDuel)
    .sort((a, b) =>
      phaseRank(a.phase) - phaseRank(b.phase) ||
      new Date(b.accepted_at).getTime() - new Date(a.accepted_at).getTime());
}

export async function fetchSpectateDuel(duelId: string): Promise<CommunityDuel | null> {
  const { data, error } = await db.rpc("spectate_duel", { p_duel_id: duelId });
  if (error) console.error("spectate_duel", error);
  return error || !data?.[0] ? null : normalizeCommunityDuel(data[0]);
}

export async function fetchStudyStreak() {
  const { data, error } = await db.rpc("my_study_streak");
  if (error || !data?.[0]) return null;
  return data[0] as { streak_days: number; answered_today: number; daily_goal: number };
}

export async function fetchWrongQuestions(limit = 10): Promise<WrongQuestion[]> {
  const { data, error } = await db.rpc("my_wrong_questions", { p_limit: limit });
  return error ? [] : (data || []);
}

export interface DuelSubjectSuggestion {
  /** Matéria que entra no duelo e no filtro de online. */
  subject: string;
  /** Quantas provas públicas têm essa matéria. */
  quizCount: number;
  /** Títulos de provas dessa matéria, para reconhecer na busca. */
  quizTitles: string[];
}

/**
 * Sugestões reais para o campo de matéria do duelo: matérias (course/
 * area_of_interest) das provas públicas, que é de onde o duelo sorteia
 * as questões do duelo (10 ou 25). Sem IA, uma consulta só.
 */
export async function fetchDuelSubjectSuggestions(): Promise<DuelSubjectSuggestion[]> {
  const { data, error } = await db
    .from("quizzes")
    .select("title, course, area_of_interest")
    .eq("visibility", "public")
    .limit(500);
  if (error || !data) return [];
  const bySubject = new Map<string, DuelSubjectSuggestion>();
  for (const quiz of data as any[]) {
    const subjects = [quiz.course, quiz.area_of_interest]
      .map((s) => (typeof s === "string" ? s.trim() : ""))
      .filter((s) => Boolean(s) && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s));
    for (const subject of [...new Set(subjects)]) {
      const key = subject.toLowerCase();
      const entry = bySubject.get(key) || { subject, quizCount: 0, quizTitles: [] };
      entry.quizCount += 1;
      if (quiz.title && entry.quizTitles.length < 3 && !entry.quizTitles.includes(quiz.title)) {
        entry.quizTitles.push(quiz.title);
      }
      bySubject.set(key, entry);
    }
  }
  return [...bySubject.values()].sort((a, b) => b.quizCount - a.quizCount);
}

/**
 * Moedas do duelo (migration 20261224000016): moeda separada dos
 * pontos da Comunidade. Ponto vale acesso; moeda não vira dinheiro,
 * não compra acesso e não troca por ponto. Assinante ganha 200
 * moedas por período, jogador paga 20 de entrada, pote de 40 para o
 * vencedor (empate nos acertos decide no tempo). Espectador só
 * palpita grátis nos primeiros 30 segundos, sem apostar moeda;
 * acertou ganha 10 moedas grátis, com limite diário. Jogador não
 * palpita no próprio duelo.
 * Sem a migration aplicada, devolve null e o card some da tela.
 */
export type DuelBetSide = "creator" | "opponent";
export interface DuelCoinState {
  guessing_open: boolean; closes_at: string | null; reason: string | null;
  creator_guesses: number; opponent_guesses: number;
  my_side: DuelBetSide | null;
  my_status: "open" | "won" | "lost" | "refunded" | null;
  my_payout: number | null;
  balance: number; held_coins: number;
  daily_guesses: number; daily_guess_reward: number;
  guess_reward_coins: number; guess_daily_limit: number;
  guess_daily_reward_cap: number; guess_window_seconds: number;
  settlement: "none" | "open" | "settled" | "refunded";
  winner_side: DuelBetSide | "tie" | null;
  entry_coins: number; pot_coins: number;
  creator_entry_status: string | null; opponent_entry_status: string | null;
  my_entry_status: "held" | "won" | "lost" | "refunded" | null;
  my_entry_payout: number | null;
}

export async function fetchDuelCoinState(duelId: string): Promise<DuelCoinState | null> {
  const { data, error } = await db.rpc("duel_coin_state", { p_duel_id: duelId });
  if (error) { console.error("duel_coin_state", error); return null; }
  return data?.[0] || null;
}

export async function placeDuelCoinGuess(
  duelId: string, side: DuelBetSide
): Promise<{ state: DuelCoinState | null; error: string | null }> {
  const { data, error } = await db.rpc("place_duel_coin_guess", {
    p_duel_id: duelId, p_side: side,
  });
  if (error) return { state: null, error: error.message || "Não deu para registrar o palpite" };
  return { state: data?.[0] || null, error: null };
}

export interface CoinWallet {
  balance: number; subscription_coins: number; entry_coins: number;
  is_subscriber: boolean; held_entry_coins: number;
  subscription_total: number; pot_wins: number; guesses_won: number;
  guess_reward_coins: number; guess_daily_limit: number;
  guess_daily_reward_cap: number; daily_guesses: number;
  daily_guess_reward: number;
}
export async function fetchMyCoins(): Promise<CoinWallet | null> {
  const { data, error } = await db.rpc("my_coins");
  if (error) { console.error("my_coins", error); return null; }
  return data?.[0] || null;
}

export interface CoinStatementRow {
  id: string; amount: number; kind: string; description: string;
  duel_id: string | null; balance_after: number; created_at: string;
}
export async function fetchCoinStatement(limit = 20): Promise<CoinStatementRow[]> {
  const { data, error } = await db.rpc("my_coin_statement", { p_limit: limit });
  if (error) { console.error("my_coin_statement", error); return []; }
  return data || [];
}

export interface CoinRankingRow {
  user_id: string; name: string; avatar_url: string | null;
  balance: number; pot_wins: number; guesses_won: number;
}
export async function fetchCoinRanking(limit = 5): Promise<CoinRankingRow[] | null> {
  const { data, error } = await db.rpc("coin_ranking", { p_limit: limit });
  if (error) { console.error("coin_ranking", error); return null; }
  return data || [];
}

/**
 * Interação do duelo (migration 20261224000027): convite aberto
 * criado de dentro do quiz (botão Desafiar) aparece na aba Desafios
 * e no mascotinho para alguém aceitar, na mesma matéria. No fim do
 * duelo, os dois trocam mensagens no balão dos bonequinhos até um
 * encerrar. Sem a migration, devolve vazio/erro amigável.
 */
export interface OpenDuelChallenge {
  id: string; subject: string | null; question_count: number;
  creator_name: string; created_at: string; is_mine?: boolean;
  expires_at?: string | null;
  is_own_quiz?: boolean | null; source_quiz_id?: string | null;
  source_quiz_title?: string | null; source_quiz_subject?: string | null;
}

/** Nome do quiz/flashcards e matéria do convite, para a pessoa
 * saber se consegue participar antes de aceitar. Sem quiz de
 * origem (comunidade), o assunto já é a matéria. */
export function duelQuizLabel(challenge: {
  subject?: string | null;
  source_quiz_title?: string | null;
  source_quiz_subject?: string | null;
}): string | null {
  const title = challenge.source_quiz_title?.trim();
  const subject = challenge.source_quiz_subject?.trim();
  if (!title && !subject) return null;
  const kind = title && /^flashcards\b/i.test(title) ? "Flashcards" : "Quiz";
  const parts: string[] = [];
  if (title) parts.push(`${kind}: ${title}`);
  if (subject && subject.toLowerCase() !== (title || "").toLowerCase()) {
    parts.push(`Matéria: ${subject}`);
  }
  return parts.join(" · ") || null;
}

export async function createOpenDuelChallenge(
  subject?: string, questionCount: DuelQuestionCount = 10,
  sourceQuizId?: string | null
): Promise<{ id: string | null; error: string | null }> {
  const { data, error } = await db.rpc("create_open_duel_challenge", {
    p_subject: subject?.trim() || null,
    p_question_count: questionCount === 25 ? 25 : 10,
    p_source_quiz_id: sourceQuizId || null,
  });
  if (error) return { id: null, error: friendlyDuelCreateError(error) };
  const created = parseCreatedDuel(data);
  if (!created.id) return { id: null, error: "duelo criado sem id no retorno" };
  return { id: created.id, error: null };
}

export async function fetchOpenDuelChallenges(limit = 10): Promise<OpenDuelChallenge[]> {
  const result = await fetchOpenDuelChallengesDetailed(limit);
  return result.data;
}

export async function fetchOpenDuelChallengesDetailed(limit = 10): Promise<{
  data: OpenDuelChallenge[]; error: string | null;
}> {
  const { data, error } = await db.rpc("open_duel_challenges", { p_limit: limit });
  if (error) {
    console.error("open_duel_challenges", error);
    return { data: [], error: error.message || "erro desconhecido" };
  }
  return { data: data || [], error: null };
}

/** Meu convite aberto atual (regra: um por pessoa, vale 2h).
 * O botão Desafiar do quiz vira Cancelar convite enquanto ele
 * existir; cancelar libera lançar outro (comunidade devolve a entrada). */
export async function fetchMyOpenDuelChallenge(): Promise<OpenDuelChallenge | null> {
  const { data } = await fetchOpenDuelChallengesDetailed(30);
  return data.find((challenge) => challenge.is_mine) || null;
}

export interface DuelMessage {
  id: string; sender_name: string; body: string; created_at: string;
  is_mine: boolean; closed_at: string | null; closed_by_me: boolean;
}

export async function fetchDuelMessages(duelId: string): Promise<DuelMessage[] | null> {
  const { data, error } = await db.rpc("duel_messages_list", { p_duel_id: duelId });
  if (error) { console.error("duel_messages_list", error); return null; }
  return data || [];
}

export async function fetchDuelMessagesState(duelId: string): Promise<{
  closed_at: string | null; closed_by_me: boolean; both_finished: boolean;
} | null> {
  const { data, error } = await db.rpc("duel_messages_state", { p_duel_id: duelId });
  if (error) { console.error("duel_messages_state", error); return null; }
  return data?.[0] || null;
}

export async function sendDuelMessage(
  duelId: string, body: string
): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await db.rpc("send_duel_message", {
    p_duel_id: duelId, p_body: body.trim(),
  });
  return error
    ? { ok: false, error: error.message || "Não deu para enviar" }
    : { ok: true, error: null };
}

export async function closeDuelMessages(duelId: string): Promise<boolean> {
  const { data, error } = await db.rpc("close_duel_messages", { p_duel_id: duelId });
  return !error && data !== false;
}
