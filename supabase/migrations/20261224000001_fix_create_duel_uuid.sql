-- Correção homologação: quizzes.area_of_interest é UUID, então
-- area_of_interest ILIKE text gerava "operator does not exist: uuid ~~* text"
-- ao criar duelo com matéria (ex.: Dietoterapia).
-- Matéria passa a casar por course OU title (ambos TEXT).
-- Aplicar SÓ no Supabase de HOMOLOGAÇÃO (ref gshegbecgsalstsebqjq).

CREATE OR REPLACE FUNCTION public.create_duel(p_subject TEXT DEFAULT NULL, p_opponent UUID DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ids UUID[]; v_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT array_agg(id) INTO v_ids FROM (
    SELECT q.id FROM public.questions q JOIN public.quizzes z ON z.id = q.quiz_id
    WHERE z.visibility = 'public'
      AND (p_subject IS NULL OR p_subject = '' OR z.course ILIKE '%'||p_subject||'%'
           OR z.title ILIKE '%'||p_subject||'%')
    ORDER BY random() LIMIT 10) s;
  IF v_ids IS NULL OR array_length(v_ids,1) < 10 THEN
    RAISE EXCEPTION 'questoes insuficientes para duelo';
  END IF;
  INSERT INTO public.duels(creator_id, opponent_id, subject, question_ids)
  VALUES (auth.uid(), p_opponent, nullif(p_subject,''), v_ids) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

GRANT EXECUTE ON FUNCTION public.create_duel(TEXT, UUID) TO authenticated;
