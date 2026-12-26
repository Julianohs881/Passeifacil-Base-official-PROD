import { useState, useEffect } from 'react';
import { supabase } from '@/utils/supabase';
import { AnswerStats } from '@/types';

/**
 * Estatísticas da comunidade só depois de responder.
 * Sem migration neste pacote: ainda lê as respostas da questão,
 * mas só quando liberado, cobre alternativa E e usa o gabarito
 * atual para marcar a certa. Agregar no servidor fica para depois.
 */
export const useAnswerStats = (
  questionId: string | undefined,
  enabled = true,
  optionCount = 4,
  correctIndex?: number,
) => {
  const [stats, setStats] = useState<AnswerStats[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (!questionId || !enabled) {
      setStats([]);
      setLoading(false);
      setError(null);
      return () => { alive = false; };
    }

    const fetchAnswerStats = async () => {
      try {
        setLoading(true);
        setError(null);
        const { data: answers, error: fetchError } = await supabase
          .from('quiz_answers')
          .select('selected_option')
          .eq('question_id', questionId);
        if (fetchError) throw fetchError;
        if (!alive) return;
        if (!answers || answers.length === 0) {
          setStats([]);
          return;
        }
        const totalAnswers = answers.length;
        const counts = Array.from({ length: Math.max(optionCount, 0) }, () => 0);
        answers.forEach((answer) => {
          const optionIndex = answer.selected_option;
          if (optionIndex >= 0 && optionIndex < counts.length) counts[optionIndex] += 1;
        });
        setStats(counts.map((count, optionIndex) => ({
          optionIndex,
          count,
          percentage: totalAnswers > 0 ? Math.round((count / totalAnswers) * 100) : 0,
          isCorrect: correctIndex === optionIndex,
        })));
      } catch (err) {
        if (!alive) return;
        console.error('Erro ao buscar estatísticas das respostas:', err);
        setError('Erro ao carregar estatísticas');
        setStats([]);
      } finally {
        if (alive) setLoading(false);
      }
    };

    fetchAnswerStats();
    return () => { alive = false; };
  }, [questionId, enabled, optionCount, correctIndex]);

  return { stats, loading, error };
};
