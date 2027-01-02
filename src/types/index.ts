import { Session, User } from "@supabase/supabase-js";

export type ColorOption = "bg-gray-50";

export const QUIZ_COLORS: ColorOption[] = ["bg-gray-50"];

export type VisibilityOption = "public" | "private";
export type UserPlan = "gratuito" | "pro" | "assinante" | "cancelado" | "sem assinatura";
export type QuestionStatus = "unanswered" | "correct" | "incorrect";

export interface Quiz {
  id: string;
  created_at: string;
  title: string;
  color: ColorOption;
  visibility: VisibilityOption;
  user_id: string;
  faculty?: string;
  course_year?: string;
  course?: string;
  description?: string;
  area_of_interest?: string | null;
  subarea_of_interest?: string | null;
  share_code: string | null;
  cover_icon?: string | null;
  youtube_video_id?: string | null;
  youtube_title?: string | null;
  youtube_channel?: string | null;
  from_student_submissions?: boolean | null;
  kind?: "quiz" | "flashcards" | "smart_study" | null;
  questions_count?: number | null;
  last_result?: string | null;
}

export interface Question {
  id: string;
  created_at: string;
  quiz_id: string;
  statement: string;
  options: string[];
  correct_index: number;
  explanation?: string;
  image_url?: string;
  user_id?: string;
  share_code: string | null;
  source_url?: string | null;
  source_start_seconds?: number | null;
}

export interface Comment {
  id: string;
  created_at: string;
  question_id: string;
  user_id: string;
  content: string;
  user_answer?: number;
}

export interface QuizAnswer {
  id: string;
  question_id: string;
  user_id: string;
  selected_option: number;
  is_correct: boolean;
  created_at: string;
  updated_at: string;
}

export interface AnswerStats {
  optionIndex: number;
  count: number;
  percentage: number;
  isCorrect: boolean;
}

export interface QuizResult {
  correctAnswers: number;
  // Questões respondidas/acessíveis que entraram no resultado.
  totalQuestions: number;
  percentage: number;
  incorrectAnswers?: number;
  quizTotalQuestions?: number;
  lockedQuestions?: number;
}

export interface UserProfile {
  id: string;
  email: string;
  plan: UserPlan;
  name?: string;
  avatar_url?: string;
  ai_questions_created?: number;
  ai_questions_month?: string | null;
  ai_free_trial_quizzes_used?: number;
  ai_month_column_missing?: boolean;
  interest_areas?: string[];
  // Cadastro leve opcional (curso, turma/ano, matéria da prova)
  university?: string | null;
  course?: string | null;
  class_year?: string | null;
  exam_subject?: string | null;
  interest_subareas?: string[];
  created_at?: string;
  // Subscription related fields
  has_access?: boolean;
  manual_access?: boolean;
  stripe_customer_id?: string | null;
  subscription_id?: string | null;
  subscription_status?: string | null;
  subscription_end_date?: string | null;
}

export interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string) => Promise<any>;
  signOut: () => Promise<void>;
  userProfile: UserProfile | null;
  isPro: () => boolean;
  hasReachedAILimit: () => boolean;
  updateAIQuestionsCreated: (incrementBy?: number) => Promise<void>;
  updateUserProfile: () => Promise<void>;
  updateProfile?: (data: { name?: string, avatarUrl?: string }) => Promise<boolean>;
  getAIUsageStats?: () => {
    used: number;
    limit: number;
    remaining: number;
    percentUsed: number;
    renewsAtLabel?: string;
  };
  resetAIQuestionsCount?: () => Promise<void>;
}

// Helper function to parse a string to a valid ColorOption
export const parseColorOption = (color: string | undefined): ColorOption => {
  // Always return the default color
  return "bg-gray-50";
};
