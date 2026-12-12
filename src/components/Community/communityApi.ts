import { supabase } from "@/integrations/supabase/client";

// As tabelas da Comunidade são novas e ainda não estão nos tipos gerados do
// Supabase. Usamos um cliente sem tipagem aqui até os tipos serem regenerados.
const db = supabase as any;

export interface CommunityQuestion {
  id: string;
  user_id: string;
  title: string;
  body: string;
  subject: string;
  course: string;
  created_at: string;
  authorName: string;
  answersCount: number;
}

export interface CommunityAnswer {
  id: string;
  question_id: string;
  user_id: string;
  body: string;
  created_at: string;
  authorName: string;
  trustVotes: number;
  distrustVotes: number;
  /** voto do usuário atual: true = confio, false = não confio, null = sem voto */
  myVote: boolean | null;
  /** total de votos "Confio" que o autor já recebeu em todas as respostas */
  authorTrustTotal: number;
}

export interface Activity {
  id: string;
  user_id: string;
  title: string;
  description: string;
  subject: string;
  course: string;
  course_year: string;
  file_path: string;
  file_name: string;
  file_type: string;
  file_size: number;
  created_at: string;
  authorName: string;
}

export function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

export function trustPercent(answer: Pick<CommunityAnswer, "trustVotes" | "distrustVotes">): number | null {
  const total = answer.trustVotes + answer.distrustVotes;
  if (total === 0) return null;
  return Math.round((answer.trustVotes / total) * 100);
}

async function authorNames(userIds: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0) return {};
  const { data } = await db.from("profiles").select("id, name").in("id", unique);
  const map: Record<string, string> = {};
  (data || []).forEach((p: any) => {
    map[p.id] = p.name || "Aluno";
  });
  return map;
}

/** Retorna null quando as tabelas ainda não existem (migration não aplicada). */
export async function fetchQuestions(): Promise<CommunityQuestion[] | null> {
  const { data, error } = await db
    .from("community_questions")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return null;

  const questions = data || [];
  const names = await authorNames(questions.map((q: any) => q.user_id));

  let counts: Record<string, number> = {};
  if (questions.length > 0) {
    const { data: answers } = await db
      .from("community_answers")
      .select("question_id")
      .in("question_id", questions.map((q: any) => q.id));
    (answers || []).forEach((a: any) => {
      counts[a.question_id] = (counts[a.question_id] || 0) + 1;
    });
  }

  return questions.map((q: any) => ({
    ...q,
    authorName: names[q.user_id] || "Aluno",
    answersCount: counts[q.id] || 0,
  }));
}

export async function fetchQuestion(id: string): Promise<CommunityQuestion | null> {
  const { data, error } = await db
    .from("community_questions")
    .select("*")
    .eq("id", id)
    .single();
  if (error || !data) return null;
  const names = await authorNames([data.user_id]);
  return { ...data, authorName: names[data.user_id] || "Aluno", answersCount: 0 };
}

export async function createQuestion(input: {
  userId: string;
  title: string;
  body: string;
  subject: string;
  course: string;
}): Promise<{ id: string } | null> {
  const { data, error } = await db
    .from("community_questions")
    .insert({
      user_id: input.userId,
      title: input.title.trim(),
      body: input.body.trim(),
      subject: input.subject.trim(),
      course: input.course.trim(),
    })
    .select("id")
    .single();
  if (error) return null;
  return data;
}

/** Respostas de uma pergunta, já com votos agregados e reputação dos autores. */
export async function fetchAnswers(
  questionId: string,
  currentUserId?: string | null
): Promise<CommunityAnswer[] | null> {
  const { data, error } = await db
    .from("community_answers")
    .select("*")
    .eq("question_id", questionId)
    .order("created_at", { ascending: true });
  if (error) return null;

  const answers = data || [];
  const names = await authorNames(answers.map((a: any) => a.user_id));

  const votesByAnswer: Record<string, { trust: number; distrust: number; mine: boolean | null }> = {};
  const trustByAuthor: Record<string, number> = {};

  if (answers.length > 0) {
    const { data: votes } = await db
      .from("community_answer_votes")
      .select("answer_id, user_id, trust")
      .in("answer_id", answers.map((a: any) => a.id));
    (votes || []).forEach((v: any) => {
      const entry = votesByAnswer[v.answer_id] || { trust: 0, distrust: 0, mine: null };
      if (v.trust) entry.trust += 1;
      else entry.distrust += 1;
      if (currentUserId && v.user_id === currentUserId) entry.mine = v.trust;
      votesByAnswer[v.answer_id] = entry;
    });

    // Reputação: total de votos "Confio" recebidos por cada autor
    const authorIds = [...new Set(answers.map((a: any) => a.user_id))];
    const { data: authorAnswers } = await db
      .from("community_answers")
      .select("id, user_id")
      .in("user_id", authorIds);
    if (authorAnswers && authorAnswers.length > 0) {
      const answerAuthor: Record<string, string> = {};
      authorAnswers.forEach((a: any) => {
        answerAuthor[a.id] = a.user_id;
      });
      const { data: allVotes } = await db
        .from("community_answer_votes")
        .select("answer_id, trust")
        .in("answer_id", authorAnswers.map((a: any) => a.id))
        .eq("trust", true);
      (allVotes || []).forEach((v: any) => {
        const author = answerAuthor[v.answer_id];
        if (author) trustByAuthor[author] = (trustByAuthor[author] || 0) + 1;
      });
    }
  }

  const enriched: CommunityAnswer[] = answers.map((a: any) => ({
    ...a,
    authorName: names[a.user_id] || "Aluno",
    trustVotes: votesByAnswer[a.id]?.trust || 0,
    distrustVotes: votesByAnswer[a.id]?.distrust || 0,
    myVote: votesByAnswer[a.id]?.mine ?? null,
    authorTrustTotal: trustByAuthor[a.user_id] || 0,
  }));

  // Ordena por confiança: primeiro quem tem votos, maior % e saldo no topo
  enriched.sort((a, b) => {
    const pa = trustPercent(a);
    const pb = trustPercent(b);
    if (pa === null && pb === null) return 0;
    if (pa === null) return 1;
    if (pb === null) return -1;
    if (pb !== pa) return pb - pa;
    return b.trustVotes - b.distrustVotes - (a.trustVotes - a.distrustVotes);
  });

  return enriched;
}

export async function createAnswer(input: {
  questionId: string;
  userId: string;
  body: string;
}): Promise<boolean> {
  const { error } = await db.from("community_answers").insert({
    question_id: input.questionId,
    user_id: input.userId,
    body: input.body.trim(),
  });
  return !error;
}

/** Vota, troca o voto ou remove o voto (clicar de novo no mesmo). */
export async function voteAnswer(input: {
  answerId: string;
  userId: string;
  trust: boolean;
  currentVote: boolean | null;
}): Promise<boolean> {
  if (input.currentVote === input.trust) {
    const { error } = await db
      .from("community_answer_votes")
      .delete()
      .eq("answer_id", input.answerId)
      .eq("user_id", input.userId);
    return !error;
  }
  const { error } = await db.from("community_answer_votes").upsert(
    { answer_id: input.answerId, user_id: input.userId, trust: input.trust },
    { onConflict: "answer_id,user_id" }
  );
  return !error;
}

export async function reportContent(input: {
  reporterId: string;
  questionId?: string;
  answerId?: string;
  reason: string;
}): Promise<boolean> {
  const { error } = await db.from("community_reports").insert({
    reporter_id: input.reporterId,
    question_id: input.questionId || null,
    answer_id: input.answerId || null,
    reason: input.reason.trim(),
  });
  return !error;
}

/** Retorna null quando a tabela ainda não existe (migration não aplicada). */
export async function fetchActivities(): Promise<Activity[] | null> {
  const { data, error } = await db
    .from("activities")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return null;
  const activities = data || [];
  const names = await authorNames(activities.map((a: any) => a.user_id));
  return activities.map((a: any) => ({ ...a, authorName: names[a.user_id] || "Aluno" }));
}

export async function uploadActivity(input: {
  userId: string;
  title: string;
  description: string;
  subject: string;
  course: string;
  courseYear: string;
  file: File;
}): Promise<boolean> {
  const safeName = input.file.name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${input.userId}/${Date.now()}-${safeName}`;

  const { error: uploadError } = await db.storage
    .from("atividades")
    .upload(path, input.file, { contentType: input.file.type || undefined });
  if (uploadError) return false;

  const { error } = await db.from("activities").insert({
    user_id: input.userId,
    title: input.title.trim(),
    description: input.description.trim(),
    subject: input.subject.trim(),
    course: input.course.trim(),
    course_year: input.courseYear.trim(),
    file_path: path,
    file_name: input.file.name,
    file_type: input.file.type || "",
    file_size: input.file.size,
  });
  if (error) {
    await db.storage.from("atividades").remove([path]);
    return false;
  }
  return true;
}

export function activityFileUrl(filePath: string): string {
  const { data } = db.storage.from("atividades").getPublicUrl(filePath);
  return data?.publicUrl || "";
}
