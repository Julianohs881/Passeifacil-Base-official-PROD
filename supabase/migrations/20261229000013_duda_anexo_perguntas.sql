-- Duda -> Perguntas: a questao vai anexada de verdade.
-- Quiz, flashcards e Estudo Inteligente publicam a duvida com
-- enunciado e opcoes em snapshot, sem gabarito. O snapshot e
-- montado no servidor a partir do item real, nunca do cliente.
-- So HOMOLOGACAO nesta etapa.

ALTER TABLE public.community_question_quiz_attachments
  ALTER COLUMN quiz_id DROP NOT NULL,
  ALTER COLUMN quiz_question_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS source_kind TEXT NOT NULL DEFAULT 'quiz',
  ADD COLUMN IF NOT EXISTS source_item_id UUID,
  ADD COLUMN IF NOT EXISTS statement TEXT,
  ADD COLUMN IF NOT EXISTS options JSONB,
  ADD COLUMN IF NOT EXISTS image_url TEXT,
  ADD COLUMN IF NOT EXISTS source_subject TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source_path TEXT;

CREATE OR REPLACE FUNCTION public.create_community_question_with_attachment_v2(
  p_title TEXT,
  p_body TEXT,
  p_subject TEXT,
  p_course TEXT,
  p_source_kind TEXT,
  p_quiz_id UUID,
  p_source_item_id UUID
)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_question_id UUID;
  v_title TEXT;
  v_subject TEXT := '';
  v_statement TEXT;
  v_options JSONB;
  v_image_url TEXT;
  v_path TEXT;
  v_quiz_question_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'É preciso estar logado'; END IF;
  IF p_source_kind NOT IN ('quiz', 'flashcard', 'smart_study') THEN
    RAISE EXCEPTION 'Origem da dúvida não reconhecida';
  END IF;

  IF p_source_kind IN ('quiz', 'flashcard') THEN
    SELECT z.title, coalesce(nullif(qq.subject, ''), z.course, ''),
           qq.statement,
           CASE WHEN p_source_kind = 'flashcard' THEN NULL
                ELSE to_jsonb(qq.options) END,
           qq.image_url
      INTO v_title, v_subject, v_statement, v_options, v_image_url
    FROM public.quizzes z
    JOIN public.questions qq ON qq.quiz_id = z.id
    WHERE z.id = p_quiz_id AND qq.id = p_source_item_id;
    IF v_statement IS NULL THEN RAISE EXCEPTION 'Questão não encontrada'; END IF;
    v_quiz_question_id := p_source_item_id;
    v_path := CASE WHEN p_source_kind = 'flashcard'
                   THEN '/flashcards/' || p_quiz_id::text
                   ELSE '/quiz/' || p_quiz_id::text END;
  ELSE
    SELECT z.title, coalesce(nullif(s.subject, ''), z.course, ''),
           i.prompt,
           CASE i.format
             WHEN 'multiple_choice' THEN i.payload->'options'
             WHEN 'fill_blank' THEN i.payload->'options'
             WHEN 'true_false' THEN '["Verdadeiro", "Falso"]'::jsonb
             WHEN 'select_all' THEN (
               SELECT jsonb_agg(x->>'text' ORDER BY ord)
               FROM jsonb_array_elements(coalesce(i.payload->'statements', '[]'::jsonb))
                    WITH ORDINALITY AS t(x, ord))
             WHEN 'matching' THEN (
               SELECT jsonb_agg(x->>'right' ORDER BY md5((x->>'right') || i.id::text))
               FROM jsonb_array_elements(coalesce(i.payload->'pairs', '[]'::jsonb)) AS t(x))
             WHEN 'ordering' THEN (
               SELECT jsonb_agg(x ORDER BY md5(x || i.id::text))
               FROM jsonb_array_elements_text(coalesce(i.payload->'steps', '[]'::jsonb)) AS t(x))
             WHEN 'classify' THEN (
               SELECT jsonb_agg(x->>'text' ORDER BY md5((x->>'text') || i.id::text))
               FROM jsonb_array_elements(coalesce(i.payload->'items', '[]'::jsonb)) AS t(x))
             ELSE NULL
           END
      INTO v_title, v_subject, v_statement, v_options
    FROM public.smart_study_items i
    JOIN public.smart_study_sessions s ON s.id = i.session_id
    JOIN public.quizzes z ON z.id = s.quiz_id
    WHERE i.id = p_source_item_id
      AND s.quiz_id = p_quiz_id
      AND i.user_id = auth.uid();
    IF v_statement IS NULL THEN RAISE EXCEPTION 'Item do Estudo Inteligente não encontrado'; END IF;
    v_path := '/estudo-inteligente/' || p_quiz_id::text;
  END IF;

  INSERT INTO public.community_questions(user_id, title, body, subject, course)
  VALUES (auth.uid(), p_title, p_body, p_subject, p_course)
  RETURNING id INTO v_question_id;

  INSERT INTO public.community_question_quiz_attachments(
    question_id, quiz_id, quiz_question_id, quiz_title, attached_by,
    source_kind, source_item_id, statement, options, image_url,
    source_subject, source_path)
  VALUES (
    v_question_id, p_quiz_id, v_quiz_question_id, coalesce(v_title, ''), auth.uid(),
    p_source_kind, p_source_item_id, v_statement, v_options, v_image_url,
    coalesce(v_subject, ''), v_path);

  RETURN v_question_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_community_question_with_attachment_v2(TEXT, TEXT, TEXT, TEXT, TEXT, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_community_question_with_attachment_v2(TEXT, TEXT, TEXT, TEXT, TEXT, UUID, UUID) TO authenticated;

DROP FUNCTION IF EXISTS public.get_community_quiz_attachment(UUID);
CREATE FUNCTION public.get_community_quiz_attachment(p_question_id UUID)
RETURNS TABLE(
  quiz_id UUID,
  quiz_question_id UUID,
  quiz_title TEXT,
  subject TEXT,
  can_view_statement BOOLEAN,
  statement TEXT,
  options JSONB,
  image_url TEXT,
  source_kind TEXT,
  source_path TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.quiz_id,
         a.quiz_question_id,
         coalesce(nullif(a.quiz_title, ''), z.title, ''),
         coalesce(nullif(a.source_subject, ''), z.course, ''),
         CASE WHEN a.statement IS NOT NULL THEN true
              ELSE public.community_can_view_quiz(a.quiz_id) END,
         CASE WHEN a.statement IS NOT NULL THEN a.statement
              WHEN public.community_can_view_quiz(a.quiz_id) THEN qq.statement
              ELSE NULL END,
         CASE WHEN a.statement IS NOT NULL THEN a.options
              WHEN public.community_can_view_quiz(a.quiz_id) THEN to_jsonb(qq.options)
              ELSE NULL END,
         coalesce(a.image_url,
              CASE WHEN public.community_can_view_quiz(a.quiz_id) THEN qq.image_url END),
         a.source_kind,
         coalesce(a.source_path,
              CASE WHEN a.quiz_id IS NOT NULL THEN '/quiz/' || a.quiz_id::text END)
  FROM public.community_question_quiz_attachments a
  LEFT JOIN public.quizzes z ON z.id = a.quiz_id
  LEFT JOIN public.questions qq ON qq.id = a.quiz_question_id
  WHERE a.question_id = p_question_id
$$;
REVOKE ALL ON FUNCTION public.get_community_quiz_attachment(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_community_quiz_attachment(UUID) TO anon, authenticated;
