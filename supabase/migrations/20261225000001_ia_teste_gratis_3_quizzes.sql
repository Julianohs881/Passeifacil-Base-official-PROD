-- IA teste grátis (homologação): criar quiz direto com IA.
-- Grátis testa 3 quizzes, até 10 questões IA em cada quiz; o quarto
-- quiz é barrado na reserva, antes de gastar token. Assinante segue
-- 50 questões/mês, admin ilimitado. Mandar questão segue Premium.
-- Aplicar SÓ na homologação (ref gshegbecgsalstsebqjq), depois da 21.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS ai_free_trial_quizzes_used INTEGER NOT NULL DEFAULT 0
    CHECK (ai_free_trial_quizzes_used BETWEEN 0 AND 3);

CREATE TABLE IF NOT EXISTS public.ai_free_trial_quiz_usage (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  quiz_id UUID NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  questions_used INTEGER NOT NULL DEFAULT 0 CHECK (questions_used BETWEEN 0 AND 10),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, quiz_id)
);
ALTER TABLE public.ai_free_trial_quiz_usage ENABLE ROW LEVEL SECURITY;
-- Sem policy direta: só RPC SECURITY DEFINER.

ALTER TABLE public.ai_quota_reservations
  ADD COLUMN IF NOT EXISTS context TEXT NOT NULL DEFAULT 'premium',
  ADD COLUMN IF NOT EXISTS quiz_id UUID REFERENCES public.quizzes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_free_trial BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS trial_quiz_was_new BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.guard_ai_trial_counter()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.ai_free_trial_quizzes_used IS DISTINCT FROM OLD.ai_free_trial_quizzes_used
     AND auth.uid() IS NOT NULL
     AND coalesce(current_setting('app.ai_quota_update', true), '') <> '1' THEN
    RAISE EXCEPTION 'contador de teste de IA so muda pelo servidor';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_ai_trial_counter ON public.profiles;
CREATE TRIGGER trg_guard_ai_trial_counter
  BEFORE UPDATE OF ai_free_trial_quizzes_used ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_ai_trial_counter();

-- Nova reserva com contexto. Contexto create_quiz exige quiz do
-- próprio aluno; qualquer outro contexto segue Premium obrigatório.
CREATE OR REPLACE FUNCTION public.reserve_ai_question_quota(
  p_count INTEGER, p_context TEXT DEFAULT 'premium', p_quiz_id UUID DEFAULT NULL)
RETURNS TABLE(reservation_id UUID, is_admin BOOLEAN, used INTEGER,
              remaining INTEGER, "limit" INTEGER, is_free_trial BOOLEAN,
              free_trial_quizzes_used INTEGER, free_trial_quizzes_remaining INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_month TEXT := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');
  v_used INTEGER;
  v_id UUID;
  v_trial_used INTEGER;
  v_quiz_questions INTEGER;
  v_quiz_new BOOLEAN := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF p_count IS NULL OR p_count < 1 OR p_count > 30 THEN
    RAISE EXCEPTION 'quantidade de IA invalida';
  END IF;
  IF public.is_app_admin() THEN
    RETURN QUERY SELECT NULL::UUID, true, 0, 50, 50, false, 0, 3;
    RETURN;
  END IF;

  IF NOT public.duel_user_is_premium(auth.uid()) THEN
    IF coalesce(p_context, '') <> 'create_quiz' OR p_quiz_id IS NULL THEN
      RAISE EXCEPTION 'premium necessario para usar IA';
    END IF;
    IF p_count > 10 THEN
      RAISE EXCEPTION 'teste_gratis_ia_10_por_quiz: no teste gratis sao ate 10 questoes por quiz';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.quizzes q
                   WHERE q.id = p_quiz_id AND q.user_id = auth.uid()) THEN
      RAISE EXCEPTION 'quiz do teste de IA nao encontrado';
    END IF;
    -- Trava o perfil para duas gerações simultâneas não furarem 3 quizzes.
    SELECT coalesce(p.ai_free_trial_quizzes_used, 0) INTO v_trial_used
    FROM public.profiles p WHERE p.id = auth.uid() FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'perfil nao encontrado'; END IF;

    SELECT u.questions_used INTO v_quiz_questions
    FROM public.ai_free_trial_quiz_usage u
    WHERE u.user_id = auth.uid() AND u.quiz_id = p_quiz_id FOR UPDATE;
    IF NOT FOUND THEN
      IF v_trial_used >= 3 THEN
        RAISE EXCEPTION 'teste_gratis_ia_esgotado: assine para criar mais quizzes com IA';
      END IF;
      v_quiz_new := true;
      v_quiz_questions := 0;
      INSERT INTO public.ai_free_trial_quiz_usage(user_id, quiz_id, questions_used)
      VALUES (auth.uid(), p_quiz_id, p_count);
      v_trial_used := v_trial_used + 1;
      PERFORM set_config('app.ai_quota_update', '1', true);
      UPDATE public.profiles SET ai_free_trial_quizzes_used = v_trial_used
       WHERE id = auth.uid();
    ELSE
      IF v_quiz_questions + p_count > 10 THEN
        RAISE EXCEPTION 'teste_gratis_ia_10_por_quiz: este quiz ja usou % de 10 questoes do teste', v_quiz_questions;
      END IF;
      UPDATE public.ai_free_trial_quiz_usage
         SET questions_used = questions_used + p_count, updated_at = now()
       WHERE user_id = auth.uid() AND quiz_id = p_quiz_id;
    END IF;
    INSERT INTO public.ai_quota_reservations(
      user_id, month_key, reserved_count, context, quiz_id, is_free_trial, trial_quiz_was_new)
    VALUES (auth.uid(), v_month, p_count, 'create_quiz', p_quiz_id, true, v_quiz_new)
    RETURNING id INTO v_id;
    RETURN QUERY SELECT v_id, false, v_quiz_questions + p_count,
                        10 - (v_quiz_questions + p_count), 10, true,
                        v_trial_used, greatest(3 - v_trial_used, 0);
    RETURN;
  END IF;

  SELECT CASE WHEN p.ai_questions_month = v_month
              THEN coalesce(p.ai_questions_created, 0) ELSE 0 END,
         coalesce(p.ai_free_trial_quizzes_used, 0)
    INTO v_used, v_trial_used
  FROM public.profiles p WHERE p.id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'perfil nao encontrado'; END IF;
  IF v_used + p_count > 50 THEN
    RAISE EXCEPTION 'limite_ia_50_mes: usadas % de 50 neste mes', v_used;
  END IF;
  PERFORM set_config('app.ai_quota_update', '1', true);
  UPDATE public.profiles
     SET ai_questions_created = v_used + p_count, ai_questions_month = v_month
   WHERE id = auth.uid();
  INSERT INTO public.ai_quota_reservations(user_id, month_key, reserved_count, context, quiz_id)
  VALUES (auth.uid(), v_month, p_count, coalesce(p_context, 'premium'), p_quiz_id)
  RETURNING id INTO v_id;
  RETURN QUERY SELECT v_id, false, v_used + p_count, 50 - (v_used + p_count), 50,
                      false, v_trial_used, greatest(3 - v_trial_used, 0);
END $$;
REVOKE ALL ON FUNCTION public.reserve_ai_question_quota(INTEGER, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_ai_question_quota(INTEGER, TEXT, UUID) TO authenticated;

-- Acerto devolve questão não gerada. No teste, geração zerada em
-- quiz novo devolve também o quiz de teste, para erro não queimar.
DROP FUNCTION IF EXISTS public.settle_ai_question_quota(UUID, INTEGER);
CREATE FUNCTION public.settle_ai_question_quota(
  p_reservation_id UUID, p_actual_count INTEGER)
RETURNS TABLE(used INTEGER, remaining INTEGER, "limit" INTEGER,
              is_free_trial BOOLEAN, free_trial_quizzes_used INTEGER,
              free_trial_quizzes_remaining INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.ai_quota_reservations%ROWTYPE;
  v_month TEXT := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');
  v_actual INTEGER;
  v_used INTEGER;
  v_trial_used INTEGER;
  v_quiz_questions INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  SELECT * INTO r FROM public.ai_quota_reservations
   WHERE id = p_reservation_id AND user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'reserva de IA nao encontrada'; END IF;
  SELECT coalesce(p.ai_free_trial_quizzes_used, 0) INTO v_trial_used
  FROM public.profiles p WHERE p.id = auth.uid() FOR UPDATE;

  IF r.status = 'reserved' THEN
    v_actual := least(greatest(coalesce(p_actual_count, 0), 0), r.reserved_count);
    PERFORM set_config('app.ai_quota_update', '1', true);
    IF r.is_free_trial THEN
      UPDATE public.ai_free_trial_quiz_usage
         SET questions_used = greatest(questions_used - (r.reserved_count - v_actual), 0),
             updated_at = now()
       WHERE user_id = auth.uid() AND quiz_id = r.quiz_id
       RETURNING questions_used INTO v_quiz_questions;
      IF r.trial_quiz_was_new AND coalesce(v_quiz_questions, 0) = 0 THEN
        DELETE FROM public.ai_free_trial_quiz_usage
         WHERE user_id = auth.uid() AND quiz_id = r.quiz_id;
        v_trial_used := greatest(v_trial_used - 1, 0);
        UPDATE public.profiles SET ai_free_trial_quizzes_used = v_trial_used
         WHERE id = auth.uid();
      END IF;
    ELSE
      UPDATE public.profiles
         SET ai_questions_created = greatest(
               coalesce(ai_questions_created, 0) - (r.reserved_count - v_actual), 0)
       WHERE id = auth.uid() AND ai_questions_month = r.month_key;
    END IF;
    UPDATE public.ai_quota_reservations
       SET status = 'settled', settled_count = v_actual, settled_at = now()
     WHERE id = r.id;
  END IF;

  IF r.is_free_trial THEN
    SELECT coalesce(u.questions_used, 0) INTO v_quiz_questions
    FROM public.ai_free_trial_quiz_usage u
    WHERE u.user_id = auth.uid() AND u.quiz_id = r.quiz_id;
    RETURN QUERY SELECT coalesce(v_quiz_questions, 0),
                        greatest(10 - coalesce(v_quiz_questions, 0), 0), 10,
                        true, v_trial_used, greatest(3 - v_trial_used, 0);
    RETURN;
  END IF;
  SELECT CASE WHEN p.ai_questions_month = v_month
              THEN coalesce(p.ai_questions_created, 0) ELSE 0 END
    INTO v_used FROM public.profiles p WHERE p.id = auth.uid();
  v_used := coalesce(v_used, 0);
  RETURN QUERY SELECT v_used, greatest(50 - v_used, 0), 50,
                      false, v_trial_used, greatest(3 - v_trial_used, 0);
END $$;
REVOKE ALL ON FUNCTION public.settle_ai_question_quota(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_ai_question_quota(UUID, INTEGER) TO authenticated;
