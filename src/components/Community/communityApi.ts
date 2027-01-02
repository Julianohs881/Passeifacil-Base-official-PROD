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
  authorAvatar?: string | null;
  answersCount: number;
  accepted_answer_id?: string | null;
  /** algum especialista da matéria já respondeu esta pergunta */
  hasSpecialistAnswer?: boolean;
  /** editor/admin da equipe (luan é editor; dono é admin) */
  authorRole?: "admin" | "editor" | null;
  /** dúvida nasceu de uma questão de prova anexada */
  hasQuizAttachment?: boolean;
}

export type CommunityEditorRole = "admin" | "editor";

/** Papel público de equipe, sem expor e-mail. Degrada vazio sem a migration. */
export async function fetchEditorRoles(
  userIds: string[]
): Promise<Record<string, CommunityEditorRole>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0) return {};
  const { data, error } = await db.rpc("public_community_editor_roles", { p_ids: unique });
  if (error || !data) return {};
  const map: Record<string, CommunityEditorRole> = {};
  data.forEach((row: any) => {
    if (row.role === "admin" || row.role === "editor") map[row.user_id] = row.role;
  });
  return map;
}

export function normalizeCommunityText(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOP_WORDS = new Set(["a","o","e","de","da","do","das","dos","em","no","na","nos","nas","um","uma","que","qual","quais","como","por","para","pra","com","sem","se","ao","aos","eu","me","minha","meu","isso","essa","esse","esta","este","sao","é","foi","ser","tem","mais","muito"]);
export function questionSimilarity(a: string, b: string): number {
  const tokens = (value: string) => new Set(normalizeCommunityText(value).split(" ").filter((w) => w.length > 2 && !STOP_WORDS.has(w)));
  const left = tokens(a); const right = tokens(b);
  if (left.size === 0 || right.size === 0) return 0;
  let common = 0; left.forEach((w) => { if (right.has(w)) common += 1; });
  return common / Math.max(left.size, right.size);
}
export function findSimilarQuestions(text: string, questions: CommunityQuestion[], limit = 3) {
  if (normalizeCommunityText(text).length < 12) return [];
  return questions
    .map((q) => ({ question: q, score: Math.max(questionSimilarity(text, q.title), questionSimilarity(text, q.body)) }))
    .filter((item) => item.score >= 0.45)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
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
  authorAvatar?: string | null;
  reactions: Record<string, number>;
  myReaction: string | null;
  isAccepted: boolean;
  authorStats: UserCommunityStats;
  authorRole?: "admin" | "editor" | null;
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

async function authorProfiles(
  userIds: string[]
): Promise<Record<string, { name: string; avatar: string | null }>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0) return {};
  const { data } = await db.from("profiles").select("id, name, avatar_url").in("id", unique);
  const map: Record<string, { name: string; avatar: string | null }> = {};
  (data || []).forEach((p: any) => {
    map[p.id] = { name: p.name || "Aluno", avatar: p.avatar_url || null };
  });
  // Visitante sem login não lê a tabela profiles. Nome e foto vêm então da
  // função pública, que devolve só id, nome e foto, nunca email. Se a
  // migration ainda não foi aplicada, o nome cai para "Aluno" sem quebrar.
  const missing = unique.filter((id) => !map[id]);
  if (missing.length > 0) {
    const { data: publicData } = await db.rpc("public_author_profiles", { p_ids: missing });
    (publicData || []).forEach((p: any) => {
      map[p.id] = { name: p.name || "Aluno", avatar: p.avatar_url || null };
    });
  }
  return map;
}

async function authorNames(userIds: string[]): Promise<Record<string, string>> {
  const profiles = await authorProfiles(userIds);
  const map: Record<string, string> = {};
  Object.entries(profiles).forEach(([id, p]) => {
    map[id] = p.name;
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
  const [profiles, editorRoles] = await Promise.all([
    authorProfiles(questions.map((q: any) => q.user_id)),
    fetchEditorRoles(questions.map((q: any) => q.user_id)),
  ]);

  let counts: Record<string, number> = {};
  const specialistAnswered = new Set<string>();
  const attached = new Set<string>();
  if (questions.length > 0) {
    const [{ data: answers }, specialists, attachments] = await Promise.all([
      db
        .from("community_answers")
        .select("question_id, user_id")
        .in("question_id", questions.map((q: any) => q.id)),
      fetchSpecialists(),
      db
        .from("community_question_quiz_attachments")
        .select("question_id")
        .in("question_id", questions.map((q: any) => q.id)),
    ]);
    const subjectByQuestion: Record<string, string> = {};
    const authorByQuestion: Record<string, string> = {};
    questions.forEach((q: any) => {
      subjectByQuestion[q.id] = q.subject;
      authorByQuestion[q.id] = q.user_id;
    });
    (answers || []).forEach((a: any) => {
      counts[a.question_id] = (counts[a.question_id] || 0) + 1;
      // Autorresposta de especialista não vira selo no feed.
      if (a.user_id !== authorByQuestion[a.question_id] && isSpecialistIn(specialists, a.user_id, subjectByQuestion[a.question_id])) {
        specialistAnswered.add(a.question_id);
      }
    });
    (attachments.data || []).forEach((row: any) => attached.add(row.question_id));
  }

  return questions.map((q: any) => ({
    ...q,
    authorName: profiles[q.user_id]?.name || "Aluno",
    authorAvatar: profiles[q.user_id]?.avatar || null,
    answersCount: counts[q.id] || 0,
    hasSpecialistAnswer: specialistAnswered.has(q.id),
    authorRole: editorRoles[q.user_id] || null,
    hasQuizAttachment: attached.has(q.id),
  }));
}

export async function fetchQuestion(id: string): Promise<CommunityQuestion | null> {
  const { data, error } = await db
    .from("community_questions")
    .select("*")
    .eq("id", id)
    .single();
  if (error || !data) return null;
  const [profiles, editorRoles, attachment] = await Promise.all([
    authorProfiles([data.user_id]),
    fetchEditorRoles([data.user_id]),
    db.from("community_question_quiz_attachments").select("question_id").eq("question_id", id).maybeSingle(),
  ]);
  return {
    ...data,
    authorName: profiles[data.user_id]?.name || "Aluno",
    authorAvatar: profiles[data.user_id]?.avatar || null,
    authorRole: editorRoles[data.user_id] || null,
    hasQuizAttachment: !!attachment.data,
    answersCount: 0,
  };
}

/**
 * A pessoa escreve só a dúvida, sem título. A tabela espera um título,
 * então ele nasce do começo da pergunta, cortado com reticências.
 * O texto completo fica no corpo, e perguntas antigas não mudam.
 */
export function deriveQuestionTitle(question: string): string {
  const clean = question.trim().replace(/\s+/g, " ");
  if (clean.length <= 90) return clean;
  const cut = clean.slice(0, 90);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim()}...`;
}

/**
 * Título para mostrar no card. Título antigo gravado cortado no meio da
 * palavra (ex.: 200 caracteres sem reticências) não vai para a tela:
 * quando o título é só o começo do corpo e o corpo continua, mostra o
 * começo do corpo cortado numa palavra inteira, com reticências.
 */
export function displayQuestionTitle(title: string, body?: string | null): string {
  const cleanTitle = (title || "").trim().replace(/\s+/g, " ");
  const cleanBody = (body || "").trim().replace(/\s+/g, " ");
  if (cleanBody && cleanTitle && cleanBody.length > cleanTitle.length && cleanBody.startsWith(cleanTitle.replace(/\.\.\.$/, "").trim())) {
    return deriveQuestionTitle(cleanBody);
  }
  return cleanTitle;
}

/** Verdadeiro quando o título veio do começo do corpo, para não repetir o texto na lista. */
export function isTitleDerivedFromBody(title: string, body: string): boolean {
  const cleanBody = (body || "").trim().replace(/\s+/g, " ");
  const cleanTitle = (title || "").trim().replace(/\.\.\.$/, "").trim();
  return !!cleanBody && !!cleanTitle && cleanBody.startsWith(cleanTitle);
}

/**
 * Cursos cadastrados como áreas de interesse, para sugerir no formulário
 * e pré-preencher com o curso do perfil quando a pessoa já escolheu um.
 */
export async function fetchCourseSuggestions(
  profileInterestAreaIds?: string[] | null
): Promise<{ suggestions: string[]; profileCourse: string }> {
  const { data, error } = await db.from("interest_areas").select("id, name").order("name");
  if (error || !data) return { suggestions: [], profileCourse: "" };
  const areas = (data as { id: string; name: string }[]).filter((a) => a.id && a.name);
  const profileCourse =
    areas.find((a) => (profileInterestAreaIds || []).includes(a.id))?.name || "";
  return { suggestions: areas.map((a) => a.name), profileCourse };
}

export async function createQuestion(input: {
  userId: string;
  question: string;
  subject: string;
  course: string;
  quizId?: string | null;
  quizQuestionId?: string | null;
  sourceKind?: string | null;
}): Promise<{ id: string; error?: string } | null> {
  const question = input.question.trim();
  const payload = {
    user_id: input.userId,
    title: deriveQuestionTitle(question),
    body: question,
    subject: input.subject.trim().replace(/\s+/g, " "),
    course: input.course.trim().replace(/\s+/g, " "),
  };
  if (input.quizId && input.quizQuestionId) {
    // Com questao de origem, publicar sem anexo e bug: se o
    // anexo falhar, nao publica solto e o aluno tenta de novo.
    const { data, error } = await db.rpc("create_community_question_with_attachment_v2", {
      p_title: payload.title,
      p_body: payload.body,
      p_subject: payload.subject,
      p_course: payload.course,
      p_source_kind: input.sourceKind || "quiz",
      p_quiz_id: input.quizId,
      p_source_item_id: input.quizQuestionId,
    });
    if (!error && data) return { id: data as string };
    return { id: "", error: error?.message || "Não foi possível publicar com a questão anexada" };
  }
  const { data, error } = await db
    .from("community_questions")
    .insert(payload)
    .select("id")
    .single();
  if (error) return { id: "", error: error.message || "Não foi possível publicar" };
  return data;
}

export interface QuizQuestionAttachment {
  quiz_id: string | null;
  quiz_question_id: string;
  quiz_title: string;
  subject: string;
  can_view_statement: boolean;
  statement: string | null;
  options: string[] | null;
  image_url: string | null;
  source_kind?: string | null;
  source_path?: string | null;
}

/** Questão de prova anexada. Enunciado só volta para quem pode ver a prova. */
export async function fetchQuizAttachment(questionId: string): Promise<QuizQuestionAttachment | null> {
  const { data, error } = await db.rpc("get_community_quiz_attachment", { p_question_id: questionId });
  if (error || !data?.[0]) return null;
  return data[0] as QuizQuestionAttachment;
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
  const [profiles, editorRoles] = await Promise.all([
    authorProfiles(answers.map((a: any) => a.user_id)),
    fetchEditorRoles(answers.map((a: any) => a.user_id)),
  ]);

  const { data: questionRow } = await db
    .from("community_questions")
    .select("user_id, accepted_answer_id")
    .eq("id", questionId)
    .single();
  const acceptedAnswerId = questionRow?.accepted_answer_id || null;
  const questionAuthorId = questionRow?.user_id || null;

  const reactionsByAnswer: Record<string, Record<string, number>> = {};
  const myReactionByAnswer: Record<string, string | null> = {};
  if (answers.length > 0) {
    const { data: reactions } = await db
      .from("community_answer_reactions")
      .select("answer_id, user_id, emoji")
      .in("answer_id", answers.map((a: any) => a.id));
    (reactions || []).forEach((r: any) => {
      reactionsByAnswer[r.answer_id] = reactionsByAnswer[r.answer_id] || {};
      reactionsByAnswer[r.answer_id][r.emoji] =
        (reactionsByAnswer[r.answer_id][r.emoji] || 0) + 1;
      if (currentUserId && r.user_id === currentUserId) {
        myReactionByAnswer[r.answer_id] = r.emoji;
      }
    });
  }

  const statsByAuthor = await fetchUsersStats([
    ...new Set(answers.map((a: any) => a.user_id)),
  ]);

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
    authorName: profiles[a.user_id]?.name || "Aluno",
    authorAvatar: profiles[a.user_id]?.avatar || null,
    trustVotes: votesByAnswer[a.id]?.trust || 0,
    distrustVotes: votesByAnswer[a.id]?.distrust || 0,
    myVote: votesByAnswer[a.id]?.mine ?? null,
    authorTrustTotal: trustByAuthor[a.user_id] || 0,
    reactions: reactionsByAnswer[a.id] || {},
    myReaction: myReactionByAnswer[a.id] ?? null,
    isAccepted: a.id === acceptedAnswerId,
    authorStats: statsByAuthor[a.user_id] || emptyStats(),
    authorRole: editorRoles[a.user_id] || null,
  }));

  // Melhor resposta primeiro: aceita no topo, depois maior saldo de
  // confiança ("Confio" - "Não confio"), depois cronológica.
  enriched.sort((a, b) => {
    const aAccepted = a.isAccepted && a.user_id !== questionAuthorId;
    const bAccepted = b.isAccepted && b.user_id !== questionAuthorId;
    if (aAccepted && !bAccepted) return -1;
    if (!aAccepted && bAccepted) return 1;
    const netA = a.trustVotes - a.distrustVotes;
    const netB = b.trustVotes - b.distrustVotes;
    if (netB !== netA) return netB - netA;
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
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

// ---------------------------------------------------------------------------
// Comunidade v2: bate-papo, reações, emblemas, especialistas e painel admin.
// Tudo degrada com graça: se as tabelas novas ainda não existirem, as funções
// retornam vazio e a Comunidade atual continua funcionando.
// ---------------------------------------------------------------------------

export const REACTION_EMOJIS = ["❤️", "🔥", "👏", "😂"] as const;

export interface UserCommunityStats {
  questions: number;
  answers: number;
  accepted: number;
  trustReceived: number;
  distrustReceived: number;
}

export function emptyStats(): UserCommunityStats {
  return { questions: 0, answers: 0, accepted: 0, trustReceived: 0, distrustReceived: 0 };
}

export interface Badge {
  id: string;
  label: string;
  emoji: string;
  description: string;
}

/** Emblemas calculados a partir das contagens do aluno. */
export function badgesForStats(stats: UserCommunityStats): Badge[] {
  const badges: Badge[] = [];
  if (stats.answers >= 200)
    badges.push({ id: "mestre", label: "Mestre das Respostas", emoji: "🏆", description: "200 respostas na comunidade" });
  else if (stats.answers >= 50)
    badges.push({ id: "ajudante", label: "Ajudante", emoji: "🤝", description: "50 respostas na comunidade" });
  else if (stats.answers >= 10)
    badges.push({ id: "respondedor", label: "Respondedor", emoji: "💬", description: "10 respostas na comunidade" });

  if (stats.questions >= 50)
    badges.push({ id: "explorador", label: "Explorador", emoji: "🧭", description: "50 perguntas na comunidade" });
  else if (stats.questions >= 10)
    badges.push({ id: "curioso", label: "Curioso", emoji: "🔎", description: "10 perguntas na comunidade" });

  if (stats.accepted >= 50)
    badges.push({ id: "confiavel-ouro", label: "Resposta Confiável Ouro", emoji: "🥇", description: "50 respostas que resolveram a dúvida" });
  else if (stats.accepted >= 20)
    badges.push({ id: "confiavel-prata", label: "Resposta Confiável Prata", emoji: "🥈", description: "20 respostas que resolveram a dúvida" });
  else if (stats.accepted >= 5)
    badges.push({ id: "confiavel-bronze", label: "Resposta Confiável Bronze", emoji: "🥉", description: "5 respostas que resolveram a dúvida" });
  else if (stats.trustReceived >= 10)
    badges.push({ id: "confiavel", label: "Ajudante confiável", emoji: "✅", description: "10 votos de confiança recebidos" });

  return badges;
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return days === 1 ? "há 1 dia" : `há ${days} dias`;
  return formatDate(iso);
}

export async function fetchUsersStats(
  userIds: string[]
): Promise<Record<string, UserCommunityStats>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  const map: Record<string, UserCommunityStats> = {};
  unique.forEach((id) => (map[id] = emptyStats()));
  if (unique.length === 0) return map;

  const [{ data: questions }, { data: answers }] = await Promise.all([
    db.from("community_questions").select("user_id, accepted_answer_id").in("user_id", unique),
    db.from("community_answers").select("id, user_id, question_id").in("user_id", unique),
  ]);
  (questions || []).forEach((q: any) => {
    if (map[q.user_id]) map[q.user_id].questions += 1;
  });
  const answerAuthor: Record<string, string> = {};
  (answers || []).forEach((a: any) => {
    answerAuthor[a.id] = a.user_id;
    if (map[a.user_id]) map[a.user_id].answers += 1;
  });

  if (answers && answers.length > 0) {
    const answerIds = answers.map((a: any) => a.id);
    const [{ data: acceptedRows }, { data: votes }] = await Promise.all([
      db.from("community_questions").select("user_id, accepted_answer_id").in("accepted_answer_id", answerIds),
      db.from("community_answer_votes").select("answer_id, user_id, trust").in("answer_id", answerIds),
    ]);
    (acceptedRows || []).forEach((row: any) => {
      const author = answerAuthor[row.accepted_answer_id];
      // Autorresposta marcada não conta como resolveu nem rende selo.
      if (author && author !== row.user_id && map[author]) map[author].accepted += 1;
    });
    (votes || []).forEach((v: any) => {
      const author = answerAuthor[v.answer_id];
      if (!author || author === v.user_id || !map[author]) return;
      if (v.trust) map[author].trustReceived += 1;
      else map[author].distrustReceived += 1;
    });
  }
  return map;
}

export interface Specialist {
  user_id: string;
  subject: string;
  source: "automatic" | "manual";
  created_at: string;
  authorName?: string;
  authorAvatar?: string | null;
}

export async function fetchSpecialists(): Promise<Specialist[]> {
  const { data, error } = await db
    .from("community_specialists")
    .select("user_id, subject, source, created_at")
    .order("created_at", { ascending: true });
  if (error || !data) return [];
  const profiles = await authorProfiles(data.map((s: any) => s.user_id));
  return data.map((s: any) => ({
    ...s,
    authorName: profiles[s.user_id]?.name || "Aluno",
    authorAvatar: profiles[s.user_id]?.avatar || null,
  }));
}

export function isSpecialistIn(
  specialists: Specialist[],
  userId: string,
  subject?: string | null
): boolean {
  if (!subject) return false;
  return specialists.some(
    (s) => s.user_id === userId && normalizeCommunityText(s.subject) === normalizeCommunityText(subject)
  );
}

/** Reage, troca a reação ou remove (clicar de novo na mesma). */
export async function reactAnswer(input: {
  answerId: string;
  userId: string;
  emoji: string;
  currentReaction: string | null;
}): Promise<boolean> {
  const { data: answer } = await db
    .from("community_answers")
    .select("user_id")
    .eq("id", input.answerId)
    .maybeSingle();
  if (!answer || answer.user_id === input.userId) return false;
  if (input.currentReaction === input.emoji) {
    const { error } = await db
      .from("community_answer_reactions")
      .delete()
      .eq("answer_id", input.answerId)
      .eq("user_id", input.userId);
    return !error;
  }
  const { error } = await db.from("community_answer_reactions").upsert(
    { answer_id: input.answerId, user_id: input.userId, emoji: input.emoji },
    { onConflict: "answer_id,user_id" }
  );
  return !error;
}

/** Quem perguntou marca ou desmarca a resposta que resolveu a dúvida. */
export async function setAcceptedAnswer(input: {
  questionId: string;
  answerId: string | null;
}): Promise<boolean> {
  const { error } = await db
    .from("community_questions")
    .update({ accepted_answer_id: input.answerId })
    .eq("id", input.questionId);
  return !error;
}

export interface SpecialistInvite {
  subject: string;
  status: "pending" | "accepted" | "declined";
}

/**
 * Pede ao banco para gerar convites nas matérias em que o aluno já respondeu.
 * O critério (30 aceitas e 80% de confiança) é validado na função do banco.
 * Retorna os convites pendentes do aluno.
 */
export async function checkSpecialistInvites(userId: string): Promise<SpecialistInvite[]> {
  const { data: myAnswers } = await db
    .from("community_answers")
    .select("question_id")
    .eq("user_id", userId)
    .limit(500);
  if (myAnswers && myAnswers.length > 0) {
    const questionIds = [...new Set(myAnswers.map((a: any) => a.question_id))];
    const { data: questions } = await db
      .from("community_questions")
      .select("subject")
      .in("id", questionIds);
    const subjects = [...new Set((questions || []).map((q: any) => q.subject).filter(Boolean))];
    for (const subject of subjects.slice(0, 10)) {
      await db.rpc("request_specialist_invite", { p_subject: subject });
    }
  }
  const { data, error } = await db
    .from("community_specialist_invites")
    .select("subject, status")
    .eq("user_id", userId)
    .eq("status", "pending");
  if (error || !data) return [];
  return data;
}

export async function respondSpecialistInvite(input: {
  subject: string;
  accept: boolean;
}): Promise<boolean> {
  const { data, error } = await db.rpc("respond_specialist_invite", {
    p_subject: input.subject,
    p_accept: input.accept,
  });
  return !error && (data === "accepted" || data === "declined");
}

// Painel do Juliano. Só ele concede ou remove título de Especialista e
// só ele gerencia administradores, mesmo existindo outros admins com
// acesso total. A interface só mostra para o e-mail dele, mas quem barra
// de verdade é o banco: policies e funções exigem o e-mail do dono.
export const COMMUNITY_ADMIN_EMAILS = ["julianohs881@gmail.com"];

export function isCommunityAdmin(email?: string | null): boolean {
  return !!email && COMMUNITY_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

export interface AdminProfileResult {
  id: string;
  name: string;
  email: string;
  avatar_url: string | null;
}

export async function adminSearchProfiles(term: string): Promise<AdminProfileResult[] | null> {
  const { data, error } = await db.rpc("admin_search_profiles", { p_term: term.trim() });
  if (error) return null;
  return data || [];
}

export async function grantSpecialist(input: {
  userId: string;
  subject: string;
  grantedBy: string;
}): Promise<boolean> {
  const { error } = await db.from("community_specialists").upsert(
    {
      user_id: input.userId,
      subject: input.subject.trim(),
      source: "manual",
      granted_by: input.grantedBy,
    },
    { onConflict: "user_id,subject" }
  );
  return !error;
}

export async function revokeSpecialist(input: {
  userId: string;
  subject: string;
}): Promise<boolean> {
  const { error } = await db
    .from("community_specialists")
    .delete()
    .eq("user_id", input.userId)
    .eq("subject", input.subject);
  return !error;
}

// ---------------------------------------------------------------------------
// Comunidade v3: poderes do Especialista, só na matéria dele.
// Editar/excluir conteúdo alheio passa por funções do banco que validam
// autor, admin ou especialista da matéria e registram a ação. Sem a
// migration v3, as chamadas falham e a interface avisa; nada quebra.
// ---------------------------------------------------------------------------

/** Pode moderar conteúdo desta matéria? Admin ou especialista dela. */
export function canModerateSubject(
  specialists: Specialist[],
  userId: string | null | undefined,
  email: string | null | undefined,
  subject?: string | null,
  isAdmin?: boolean
): boolean {
  if (!userId) return false;
  // Administrador modera qualquer matéria; especialista, só a dele.
  if (isAdmin || isCommunityAdmin(email)) return true;
  return isSpecialistIn(specialists, userId, subject);
}

/** Matérias em que o aluno é especialista. */
export function specialistSubjectsOf(specialists: Specialist[], userId: string): string[] {
  return specialists.filter((s) => s.user_id === userId).map((s) => s.subject);
}

/** A prova não tem matéria própria: vale curso, área, subárea ou faculdade. */
export function quizSubjects(quiz: {
  course?: string | null;
  area_of_interest?: string | null;
  subarea_of_interest?: string | null;
  faculty?: string | null;
}): string[] {
  return [quiz.course, quiz.area_of_interest, quiz.subarea_of_interest, quiz.faculty]
    .map((s) => (s || "").trim())
    .filter(Boolean);
}

export function canModerateQuiz(
  specialists: Specialist[],
  userId: string | null | undefined,
  email: string | null | undefined,
  quiz: {
    course?: string | null;
    area_of_interest?: string | null;
    subarea_of_interest?: string | null;
    faculty?: string | null;
  },
  isAdmin?: boolean
): boolean {
  if (!userId) return false;
  if (isAdmin || isCommunityAdmin(email)) return true;
  return quizSubjects(quiz).some((subject) => isSpecialistIn(specialists, userId, subject));
}

export async function moderateUpdateQuestion(input: {
  questionId: string;
  title: string;
  body: string;
}): Promise<boolean> {
  const { error } = await db.rpc("moderate_update_question", {
    p_question_id: input.questionId,
    p_title: input.title.trim(),
    p_body: input.body,
  });
  return !error;
}

export async function moderateDeleteQuestion(questionId: string): Promise<boolean> {
  const { error } = await db.rpc("moderate_delete_question", { p_question_id: questionId });
  return !error;
}

export async function moderateUpdateAnswer(input: {
  answerId: string;
  body: string;
}): Promise<boolean> {
  const { error } = await db.rpc("moderate_update_answer", {
    p_answer_id: input.answerId,
    p_body: input.body.trim(),
  });
  return !error;
}

export async function moderateDeleteAnswer(answerId: string): Promise<boolean> {
  const { error } = await db.rpc("moderate_delete_answer", { p_answer_id: answerId });
  return !error;
}

export async function moderateUpdateActivity(input: {
  activityId: string;
  title: string;
  description: string;
  subject: string;
  course: string;
  courseYear: string;
}): Promise<boolean> {
  const { error } = await db.rpc("moderate_update_activity", {
    p_activity_id: input.activityId,
    p_title: input.title.trim(),
    p_description: input.description,
    p_subject: input.subject.trim(),
    p_course: input.course.trim(),
    p_course_year: input.courseYear.trim(),
  });
  return !error;
}

/** Exclui o material e tenta remover o arquivo do bucket. */
export async function moderateDeleteActivity(activityId: string): Promise<boolean> {
  const { data, error } = await db.rpc("moderate_delete_activity", {
    p_activity_id: activityId,
  });
  if (error) return false;
  if (data) {
    // Se a remoção do arquivo falhar, o registro já saiu da lista; o arquivo
    // órfão no bucket não aparece para ninguém.
    await db.storage.from("atividades").remove([data]);
  }
  return true;
}

export async function moderateUpdateQuiz(input: {
  quizId: string;
  title: string;
  description: string;
  course: string;
  faculty: string;
  courseYear: string;
  area: string;
  subarea: string;
}): Promise<boolean> {
  const { error } = await db.rpc("moderate_update_quiz", {
    p_quiz_id: input.quizId,
    p_title: input.title.trim(),
    p_description: input.description,
    p_course: input.course.trim(),
    p_faculty: input.faculty.trim(),
    p_course_year: input.courseYear.trim(),
    p_area: input.area.trim(),
    p_subarea: input.subarea.trim(),
  });
  return !error;
}

export async function moderateDeleteQuiz(quizId: string): Promise<boolean> {
  const { error } = await db.rpc("moderate_delete_quiz", { p_quiz_id: quizId });
  return !error;
}

export interface ModerationLogEntry {
  id: string;
  actor_id: string;
  actor_name: string;
  action: "edit" | "delete";
  target_type: "question" | "answer" | "activity" | "quiz";
  target_id: string;
  subject: string;
  details: Record<string, unknown>;
  created_at: string;
}

/** Histórico de moderação para o painel do Juliano. Null sem a migration. */
export async function fetchModerationLog(limit = 50): Promise<ModerationLogEntry[] | null> {
  const { data, error } = await db.rpc("admin_moderation_log", { p_limit: limit });
  if (error) return null;
  return data || [];
}

export interface HelpStreak {
  current_streak: number;
  helped_today: boolean;
  helped_last_7_days: number;
}

/** Sequência de dias ajudando colegas (autorresposta não conta). */
export async function fetchHelpStreak(userId?: string | null): Promise<HelpStreak | null> {
  const { data, error } = await db.rpc("community_help_streak", { p_user: userId || null });
  if (error || !data?.[0]) return null;
  return data[0] as HelpStreak;
}
