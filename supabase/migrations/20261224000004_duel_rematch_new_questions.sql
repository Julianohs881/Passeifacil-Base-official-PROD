-- Homologação: revanche sorteia questões diferentes da rodada anterior
-- do mesmo par/matéria quando o banco permite (questões novas primeiro;
-- se a matéria só tem 11, repete o mínimo necessário em outra ordem).
CREATE OR REPLACE FUNCTION public.create_duel(p_subject TEXT DEFAULT NULL, p_opponent UUID DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ids UUID[]; v_id UUID; v_prev UUID[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT d.question_ids INTO v_prev
  FROM public.duels d
  WHERE p_opponent IS NOT NULL
    AND ((d.creator_id = auth.uid() AND d.opponent_id = p_opponent)
      OR (d.creator_id = p_opponent AND d.opponent_id = auth.uid()))
    AND coalesce(d.subject,'') = coalesce(nullif(p_subject,''),'')
  ORDER BY d.created_at DESC LIMIT 1;
  SELECT array_agg(id) INTO v_ids FROM (
    SELECT q.id FROM public.questions q JOIN public.quizzes z ON z.id = q.quiz_id
    WHERE z.visibility = 'public'
      AND (p_subject IS NULL OR p_subject = '' OR z.course ILIKE '%'||p_subject||'%'
           OR z.title ILIKE '%'||p_subject||'%')
    ORDER BY (v_prev IS NOT NULL AND q.id = ANY(v_prev)) ASC, random()
    LIMIT 10) s;
  IF v_ids IS NULL OR array_length(v_ids,1) < 10 THEN
    RAISE EXCEPTION 'questoes insuficientes para duelo';
  END IF;
  INSERT INTO public.duels(creator_id, opponent_id, subject, question_ids)
  VALUES (auth.uid(), p_opponent, nullif(p_subject,''), v_ids) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

GRANT EXECUTE ON FUNCTION public.create_duel(TEXT, UUID) TO authenticated;
