
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Quiz, VisibilityOption } from "@/types";
import { useAuth } from "@/context/AuthContext";

export const useHomePageQuizzes = () => {
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const { user, userProfile } = useAuth();

  const fetchQuizzes = async () => {
    if (!user) return;

    try {
      setIsLoading(true);
      
      console.log("Fetching quizzes for user:", user.id, "Profile plan:", userProfile?.plan);
      
      const { data, error } = await supabase
        .from("quizzes")
        .select("*, questions(count)")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });

      if (error) throw error;

      const base = ((data || []) as any[]).map((q) => ({
        ...q,
        questions_count: Array.isArray(q.questions) ? q.questions[0]?.count ?? null : null,
      })) as Quiz[];
      // Último resultado por material, quando houver respostas registradas.
      try {
        const { data: respostas } = await supabase
          .from("quiz_answers")
          .select("is_correct, updated_at, questions!inner(quiz_id)")
          .eq("user_id", user.id)
          .order("updated_at", { ascending: false })
          .limit(500);
        const porQuiz = new Map<string, { certas: number; total: number }>();
        for (const r of (respostas || []) as any[]) {
          const quizId = r.questions?.quiz_id;
          if (!quizId) continue;
          const atual = porQuiz.get(quizId) || { certas: 0, total: 0 };
          atual.total += 1;
          if (r.is_correct) atual.certas += 1;
          porQuiz.set(quizId, atual);
        }
        for (const q of base) {
          const r = porQuiz.get(q.id);
          if (r && r.total > 0) q.last_result = `${r.certas}/${r.total} acertos`;
        }
      } catch { /* sem resultado registrado, card segue sem esse dado */ }
      setQuizzes(base);
    } catch (error) {
      console.error("Error fetching quizzes:", error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchQuizzes();
  }, [user, userProfile?.plan]); // Re-fetch quizzes when the user or their plan changes

  const handleToggleVisibility = async (quiz: Quiz, newVisibility: VisibilityOption) => {
    try {
      const { error } = await supabase
        .from("quizzes")
        .update({ visibility: newVisibility })
        .eq("id", quiz.id);

      if (error) throw error;

      // Update the local state to reflect the new visibility
      setQuizzes(
        quizzes.map((q) => (q.id === quiz.id ? { ...q, visibility: newVisibility } : q))
      );
    } catch (error) {
      console.error("Error toggling visibility:", error);
    }
  };

  return {
    quizzes,
    isLoading,
    fetchQuizzes,
    handleToggleVisibility,
  };
};
