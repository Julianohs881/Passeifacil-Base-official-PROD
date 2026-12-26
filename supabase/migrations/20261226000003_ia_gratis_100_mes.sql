-- IA gratis para crescer (homologacao): aluno logado cria quiz com
-- IA sem bater na parede dos 3 testes. Teto escondido no servidor:
-- gratis 100 questoes de IA por mes civil (America/Sao_Paulo),
-- Premium 300/mes (mais IA que o gratis), admin ilimitado.
-- A tela nao anuncia quantidade: so diz que pode criar grátis e,
-- ao atingir o teto, que renova no dia 1o e Premium libera mais.
--
-- Contexto create_quiz exige quiz do proprio aluno (gratis e
-- Premium). Qualquer outro contexto (Mandar prova) segue Premium.
-- O contador mensal e o mesmo para gratis e Premium: quem usou no
-- gratis e assina no mesmo mes continua do ponto onde estava, com
-- o teto maior do Premium. Virar o mes zera sozinho, sem acumular.
-- Reserva atomica antes de gastar token; acerto devolve o que nao
-- foi gerado. Reservas antigas do teste de 3 quizzes ainda abertas
-- sao acertadas pela regra antiga, sem queimar contador novo.
--
-- Aplicar manualmente SO no Supabase de HOMOLOGACAO
-- (ref gshegbecgsalstsebqjq), depois de
-- 20261226000002_toda_prova_abre_25.sql. Producao nao.
-- Depois aplicar, atualizar a Edge Function generate-question
-- (mensagens sem quantidade) no mesmo projeto de homologacao.

ALTER TABLE public.ai_quota_reservations
  ADD COLUMN IF NOT EXISTS quota_limit INTEGER;

CREATE OR REPLACE FUNCTION public.reserve_ai_question_quota(
  p_count INTEGER, p_context TEXT DEFAULT 'premium', p_quiz_id UUID DEFAULT NULL)
RETURNS TABLE(reservation_id UUID, is_admin BOOLEAN, used INTEGER,
              remaining INTEGER, "limit" INTEGER, is_free_trial BOOLEAN,
              free_trial_quizzes_used INTEGER, free_trial_quizzes_remaining INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_month TEXT := to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM');
  v_premium BOOLEAN;
  v_limit INTEGER;
  v_used INTEGER;
  v_id UUID;
  v_trial_used INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF p_count IS NULL OR p_count < 1 OR p_count > 30 THEN
    RAISE EXCEPTION 'quantidade de IA invalida';
  END IF;
  IF public.is_app_admin() THEN
    RETURN QUERY SELECT NULL::UUID, true, 0, 300, 300, false, 0, 0;
    RETURN;
  END IF;

  v_premium := public.duel_user_is_premium(auth.uid());
  v_limit := CASE WHEN v_premium THEN 300 ELSE 100 END;

  IF coalesce(p_context, '') = 'create_quiz' THEN
    IF p_quiz_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.quizzes q
       WHERE q.id = p_quiz_id AND q.user_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'quiz de IA nao encontrado';
    END IF;
  ELSIF NOT v_premium THEN
    -- Mandar prova e demais contextos seguem Premium.
    RAISE EXCEPTION 'premium necessario para usar IA';
  END IF;

  -- Trava o perfil: duas geracoes simultaneas nao furam o teto.
  SELECT CASE WHEN p.ai_questions_month = v_month
              THEN coalesce(p.ai_questions_created, 0) ELSE 0 END,
         coalesce(p.ai_free_trial_quizzes_used, 0)
    INTO v_used, v_trial_used
  FROM public.profiles p WHERE p.id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'perfil nao encontrado'; END IF;

  IF v_used + p_count > v_limit THEN
    RAISE EXCEPTION 'limite_ia_mes: teto mensal de IA atingido';
  END IF;

  PERFORM set_config('app.ai_quota_update', '1', true);
  UPDATE public.profiles
     SET ai_questions_created = v_used + p_count,
         ai_questions_month = v_month
   WHERE id = auth.uid();

  INSERT INTO public.ai_quota_reservations(
    user_id, month_key, reserved_count, context, quiz_id,
    is_free_trial, trial_quiz_was_new, quota_limit)
  VALUES (auth.uid(), v_month, p_count,
          coalesce(nullif(p_context, ''), 'premium'), p_quiz_id,
          false, false, v_limit)
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_id, false, v_used + p_count,
                      v_limit - (v_used + p_count), v_limit,
                      NOT v_premium, coalesce(v_trial_used, 0), 0;
END $$;
REVOKE ALL ON FUNCTION public.reserve_ai_question_quota(INTEGER, TEXT, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_ai_question_quota(INTEGER, TEXT, UUID)
  TO authenticated;

-- Acerto: devolve questao nao gerada ao contador mensal. Reserva
-- antiga do teste de 3 quizzes (is_free_trial) acerta pela regra
-- antiga para nao queimar nem liberar contador errado.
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
  v_limit INTEGER;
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
                        true, v_trial_used, 0;
    RETURN;
  END IF;

  v_limit := coalesce(r.quota_limit,
    CASE WHEN public.duel_user_is_premium(auth.uid()) THEN 300 ELSE 100 END);
  SELECT CASE WHEN p.ai_questions_month = v_month
              THEN coalesce(p.ai_questions_created, 0) ELSE 0 END
    INTO v_used FROM public.profiles p WHERE p.id = auth.uid();
  v_used := coalesce(v_used, 0);
  RETURN QUERY SELECT v_used, greatest(v_limit - v_used, 0), v_limit,
                      NOT public.duel_user_is_premium(auth.uid()),
                      v_trial_used, 0;
END $$;
REVOKE ALL ON FUNCTION public.settle_ai_question_quota(UUID, INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_ai_question_quota(UUID, INTEGER)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

SELECT proname FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('reserve_ai_question_quota', 'settle_ai_question_quota')
ORDER BY proname;

-- Conferencia: nenhum contador mensal negativo.
SELECT count(*) AS perfis_contador_ia_negativo
FROM public.profiles
WHERE coalesce(ai_questions_created, 0) < 0;
