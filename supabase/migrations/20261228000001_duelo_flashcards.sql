-- Desafio de flashcards: os dois viram os mesmos cartões do quiz
-- de origem. Só participante de duelo aceito com assunto
-- "Flashcards..." recebe gabarito/explicação para virar o cartão;
-- placar segue nas RPCs de duelo que já existem.
-- Aplicar SÓ no Supabase de HOMOLOGAÇÃO (ref gshegbecgsalstsebqjq).
CREATE OR REPLACE FUNCTION public.get_duel_flashcards(p_duel_id UUID)
RETURNS TABLE(id UUID, correct_index INTEGER, explanation TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT q.id, q.correct_index, q.explanation
    FROM public.duels d
    JOIN public.questions q ON q.id = ANY(d.question_ids)
   WHERE d.id = p_duel_id
     AND d.accepted_at IS NOT NULL
     AND d.subject ILIKE 'flashcards%'
     AND auth.uid() IN (d.creator_id, d.opponent_id)
     AND public.duel_user_can_play(auth.uid(), p_duel_id)
$$;
GRANT EXECUTE ON FUNCTION public.get_duel_flashcards(UUID) TO authenticated;
