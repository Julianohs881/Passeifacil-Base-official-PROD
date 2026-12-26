import { supabase } from "@/integrations/supabase/client";

/**
 * Mais questões a partir do quiz: no resultado, "Gerar mais 25
 * questões novas" sorteia do banco a mesma matéria da prova, sem
 * repetir o histórico do aluno, e abre outro quiz em tela cheia
 * com as 25 sorteadas. Zerou a matéria, volta para as vistas há
 * mais tempo, misturadas. Sem aba separada e sem responder
 * embutido na tela de resultado.
 */

const db = supabase as any;

export interface TrainingSubject {
  subject: string;
  subject_key: string;
  total_approved: number;
  seen_by_me: number;
  remaining_new: number;
  last_trained_at: string | null;
}

export interface TrainingQuestion {
  id: string;
  statement: string;
  options: string[];
  image_url: string | null;
  topic: string;
  difficulty: string;
  institution: string;
}

export interface TrainingSession {
  sessionId: string;
  subject: string;
  requestedCount: number;
  total: number;
  newCount: number;
  repeatedCount: number;
  remainingNew: number;
  questions: TrainingQuestion[];
}

export async function fetchTrainingSubjects(): Promise<{
  rows: TrainingSubject[];
  error: string | null;
}> {
  const { data, error } = await db.rpc("training_subjects");
  if (error) {
    return {
      rows: [],
      error: error.message || "Não deu para carregar as matérias do treino.",
    };
  }
  return { rows: (data as TrainingSubject[]) || [], error: null };
}

export async function startSubjectTraining(
  subject: string,
  count: 10 | 25
): Promise<{ session: TrainingSession | null; error: string | null }> {
  const { data, error } = await db.rpc("start_subject_training", {
    p_subject: subject,
    p_count: count,
  });
  if (error || !Array.isArray(data) || !data[0]) {
    return {
      session: null,
      error: error?.message || "Não deu para gerar o treino agora.",
    };
  }
  const row = data[0];
  return {
    session: {
      sessionId: row.session_id,
      subject: row.subject,
      requestedCount: Number(row.requested_count || count),
      total: Math.min(Number(row.total || 0), 25),
      newCount: Number(row.new_count || 0),
      repeatedCount: Number(row.repeated_count || 0),
      remainingNew: Number(row.remaining_new || 0),
      questions: ((row.questions as TrainingQuestion[]) || []).slice(0, 25),
    },
    error: null,
  };
}

export async function answerSubjectTraining(
  sessionId: string,
  questionId: string,
  selectedOption: number
): Promise<{
  isCorrect: boolean;
  correctIndex: number;
  explanation: string;
  answered: number;
  total: number;
  correctSoFar: number;
  finished: boolean;
} | null> {
  const { data, error } = await db.rpc("answer_subject_training", {
    p_session_id: sessionId,
    p_question_id: questionId,
    p_selected_option: selectedOption,
  });
  if (error || !Array.isArray(data) || !data[0]) return null;
  const row = data[0];
  return {
    isCorrect: Boolean(row.is_correct),
    correctIndex: Number(row.correct_index),
    explanation: row.explanation || "",
    answered: Number(row.answered || 0),
    total: Math.min(Number(row.total || 0), 25),
    correctSoFar: Number(row.correct_so_far || 0),
    finished: Boolean(row.finished),
  };
}

export interface QuizBankDraw {
  isBank: boolean;
  sessionId: string | null;
  subject: string | null;
  totalPool: number;
  questionIds: string[];
}

/**
 * Abertura do quiz da matéria/banco: 25 questões sorteadas sem
 * repetir o histórico, nunca o banco inteiro junto (ex.: 46).
 * A sessão é estável por aluno/quiz; no resultado, Gerar mais 25
 * sorteia as próximas.
 */
export async function startQuizBankQuestions(
  quizId: string
): Promise<{ draw: QuizBankDraw | null; error: string | null }> {
  const { data, error } = await db.rpc("start_quiz_bank_questions", {
    p_quiz_id: quizId,
  });
  if (error || !Array.isArray(data) || !data[0]) {
    return {
      draw: null,
      error: error?.message || "Não deu para sortear as 25 questões agora.",
    };
  }
  const row = data[0];
  return {
    draw: {
      isBank: Boolean(row.is_bank),
      sessionId: row.session_id || null,
      subject: row.subject || null,
      totalPool: Number(row.total_pool || 0),
      questionIds: ((row.question_ids as string[]) || []).slice(0, 25),
    },
    error: null,
  };
}

/** Gera mais 25 questões novas da mesma matéria deste quiz. */
export async function startQuizMoreQuestions(
  quizId: string
): Promise<{ session: TrainingSession | null; error: string | null }> {
  const { data, error } = await db.rpc("start_quiz_more_questions", {
    p_quiz_id: quizId,
    p_count: 25,
  });
  if (error || !Array.isArray(data) || !data[0]) {
    return {
      session: null,
      error: error?.message || "Não deu para gerar mais questões agora.",
    };
  }
  const row = data[0];
  return {
    session: {
      sessionId: row.session_id,
      subject: row.subject,
      requestedCount: Number(row.requested_count || 25),
      total: Math.min(Number(row.total || 0), 25),
      newCount: Number(row.new_count || 0),
      repeatedCount: Number(row.repeated_count || 0),
      remainingNew: Number(row.remaining_new || 0),
      questions: ((row.questions as TrainingQuestion[]) || []).slice(0, 25),
    },
    error: null,
  };
}

export interface QuizMoreSession {
  sessionId: string;
  sourceQuizId: string | null;
  subject: string;
  total: number;
  newCount: number;
  repeatedCount: number;
  questionIds: string[];
}

/**
 * Sessão do "Gerar mais 25": o botão sorteia e abre outro quiz em
 * tela cheia (/quiz/:id/mais-25/:sessionId). Esta leitura traz as
 * 25 sorteadas da sessão do próprio aluno para montar esse quiz
 * igual ao normal. Sem a migration 26 ainda, lê a própria sessão
 * direto da tabela (RLS: só a dele).
 */
export async function fetchQuizMoreSession(
  sessionId: string
): Promise<{ session: QuizMoreSession | null; error: string | null }> {
  const { data, error } = await db.rpc("get_quiz_more_session", {
    p_session_id: sessionId,
  });
  if (!error && Array.isArray(data) && data[0]) {
    const row = data[0];
    return {
      session: {
        sessionId: row.session_id,
        sourceQuizId: row.source_quiz_id || null,
        subject: row.subject || "",
        total: Math.min(Number(row.total || 0), 25),
        newCount: Number(row.new_count || 0),
        repeatedCount: Number(row.repeated_count || 0),
        questionIds: ((row.question_ids as string[]) || []).slice(0, 25),
      },
      error: null,
    };
  }

  const direct = await db
    .from("subject_training_sessions")
    .select("id, source_quiz_id, subject_label, question_ids, new_count, repeated_count")
    .eq("id", sessionId)
    .maybeSingle();
  if (direct.error || !direct.data) {
    return {
      session: null,
      error: error?.message || direct.error?.message || "Quiz de mais 25 não encontrado.",
    };
  }
  const row = direct.data;
  const questionIds = ((row.question_ids as string[]) || []).slice(0, 25);
  return {
    session: {
      sessionId: row.id,
      sourceQuizId: row.source_quiz_id || null,
      subject: row.subject_label || "",
      total: questionIds.length,
      newCount: Number(row.new_count || 0),
      repeatedCount: Number(row.repeated_count || 0),
      questionIds,
    },
    error: null,
  };
}

/** Refazer no quiz de mais 25 limpa as respostas da sessão no servidor. */
export async function resetQuizMoreSession(
  sessionId: string,
  questionIds?: string[]
): Promise<void> {
  await db.rpc("reset_quiz_more_session", {
    p_session_id: sessionId,
    p_question_ids: questionIds && questionIds.length > 0 ? questionIds : null,
  });
}
