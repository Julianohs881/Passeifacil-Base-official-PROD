-- Homologação: expirar chamadas antigas + meu lado no feed.
-- Chamada direta (oponente escolhido) sem aceite expira em 24h;
-- link sem oponente segue expires_at (7 dias). Sem apagar histórico:
-- status vira 'expired', igual recusar/cancelar. Aplicar SÓ no
-- Supabase de HOMOLOGAÇÃO (ref gshegbecgsalstsebqjq). Produção não.
SELECT (SELECT COUNT(*) FROM public.profiles) AS profiles,(SELECT COUNT(*) FROM public.quizzes) AS quizzes,(SELECT COUNT(*) FROM public.questions) AS questions,(SELECT COUNT(*) FROM public.quiz_answers) AS quiz_answers,(SELECT COUNT(*) FROM public.duels) AS duels,(SELECT COUNT(*) FROM public.duels WHERE status='open' AND accepted_at IS NULL AND opponent_id IS NOT NULL AND created_at < now()-interval '24 hours') AS chamadas_velhas;

CREATE OR REPLACE FUNCTION public.expire_old_duel_calls()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  UPDATE public.duels SET status = 'expired'
   WHERE status = 'open' AND accepted_at IS NULL
     AND ((opponent_id IS NOT NULL AND created_at < now() - interval '24 hours')
          OR expires_at < now());
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.expire_old_duel_calls() FROM PUBLIC, anon, authenticated;

-- Limpa as chamadas velhas que já estavam penduradas.
SELECT public.expire_old_duel_calls() AS chamadas_expiradas_agora;

-- my_duels expira as velhas antes de listar e devolve expires_at
-- para a tela mostrar/esconder chamada morta sem adivinhar.
DROP FUNCTION IF EXISTS public.my_duels();
CREATE FUNCTION public.my_duels()
RETURNS TABLE(id UUID, subject TEXT, status TEXT, created_at TIMESTAMPTZ,
              creator_name TEXT, opponent_name TEXT, i_am_creator BOOLEAN,
              accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ, expires_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.expire_old_duel_calls();
  RETURN QUERY
  SELECT d.id, d.subject, d.status, d.created_at,
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE id=d.creator_id),
    (SELECT coalesce(name,'Aluno') FROM public.profiles WHERE id=d.opponent_id),
    d.creator_id = auth.uid(), d.accepted_at, d.starts_at, d.expires_at
  FROM public.duels d
  WHERE auth.uid() IN (d.creator_id, d.opponent_id)
  ORDER BY d.created_at DESC LIMIT 20;
END $$;
GRANT EXECUTE ON FUNCTION public.my_duels() TO authenticated;

-- Aceitar chamada direta com mais de 24h: expira e recusa, em vez
-- de começar duelo "simultâneo" de chamada velha. (Base: gate
-- Premium da migration 20261224000010, sem mudar a regra.)
CREATE OR REPLACE FUNCTION public.accept_duel(p_duel_id UUID)
RETURNS TABLE(accepted_at TIMESTAMPTZ, starts_at TIMESTAMPTZ, server_now TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.duels%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login necessario'; END IF;
  IF NOT public.duel_user_is_premium(auth.uid()) THEN
    RAISE EXCEPTION 'premium necessario para jogar duelo';
  END IF;
  SELECT * INTO d FROM public.duels WHERE id = p_duel_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duelo nao encontrado'; END IF;
  IF d.accepted_at IS NULL AND d.status = 'open'
     AND ((d.opponent_id IS NOT NULL AND d.created_at < now() - interval '24 hours')
          OR d.expires_at < now()) THEN
    UPDATE public.duels SET status = 'expired' WHERE id = p_duel_id;
    RAISE EXCEPTION 'chamada expirada';
  END IF;
  IF d.status <> 'open' AND d.accepted_at IS NULL THEN
    RAISE EXCEPTION 'chamada expirada';
  END IF;
  IF auth.uid() = d.creator_id THEN
    RAISE EXCEPTION 'criador aguarda o aceite do amigo';
  END IF;
  IF NOT public.duel_user_is_premium(d.creator_id) THEN
    RAISE EXCEPTION 'criador nao assinante para jogar duelo';
  END IF;
  IF d.opponent_id IS NULL THEN
    UPDATE public.duels SET opponent_id = auth.uid() WHERE id = p_duel_id;
    d.opponent_id := auth.uid();
  ELSIF d.opponent_id <> auth.uid() THEN
    RAISE EXCEPTION 'duelo ja tem oponente';
  END IF;
  IF d.accepted_at IS NULL THEN
    UPDATE public.duels
       SET accepted_at = now(), starts_at = now() + interval '5 seconds'
     WHERE id = p_duel_id
     RETURNING duels.accepted_at, duels.starts_at INTO d.accepted_at, d.starts_at;
  END IF;
  RETURN QUERY SELECT d.accepted_at, d.starts_at, now();
END $$;
GRANT EXECUTE ON FUNCTION public.accept_duel(UUID) TO authenticated;

-- Feed/arquibancada ganham is_creator/is_opponent (qual lado é meu)
-- para desligar torcida para si mesmo e palpite no próprio duelo.
-- Retorno muda: precisa DROP antes de recriar.
DROP FUNCTION IF EXISTS public.spectate_duel(UUID);
DROP FUNCTION IF EXISTS public.community_duel_feed(INTEGER, UUID);
create or replace function public.community_duel_feed(p_limit int default 8,p_duel_id uuid default null)
returns table(id uuid,subject text,created_at timestamptz,accepted_at timestamptz,starts_at timestamptz,server_now timestamptz,phase text,creator_name text,opponent_name text,total_questions int,creator_answered int,creator_correct int,creator_finished bool,creator_duration int,opponent_answered int,opponent_correct int,opponent_finished bool,opponent_duration int,series_creator_wins int,series_opponent_wins int,is_mine bool,is_creator bool,is_opponent bool)
language sql security definer set search_path=public as $$
with base as (
 select d.id,d.subject,d.created_at,coalesce(d.accepted_at,d.created_at) acc,d.starts_at,d.creator_id,
  coalesce(d.opponent_id,(select t.user_id from quiz_attempts t where t.duel_id=d.id and t.user_id<>d.creator_id order by t.started_at limit 1)) opp_id,
  d.question_ids,d.status,
  (select count(*)::int from quiz_attempt_answers aa join quiz_attempts t on t.id=aa.attempt_id where t.duel_id=d.id and t.user_id=d.creator_id and t.mode='duel') c_ans,
  (select count(*)::int from quiz_attempt_answers aa join quiz_attempts t on t.id=aa.attempt_id where t.duel_id=d.id and t.user_id=d.creator_id and t.mode='duel' and aa.is_correct) c_cor,
  exists(select 1 from quiz_attempts t where t.duel_id=d.id and t.user_id=d.creator_id and t.mode='duel' and t.finished_at is not null) c_fin,
  (select t.duration_seconds from quiz_attempts t where t.duel_id=d.id and t.user_id=d.creator_id and t.mode='duel' and t.finished_at is not null order by t.finished_at desc limit 1) c_dur,
  (select count(*)::int from quiz_attempt_answers aa join quiz_attempts t on t.id=aa.attempt_id where t.duel_id=d.id and t.user_id=coalesce(d.opponent_id,(select t2.user_id from quiz_attempts t2 where t2.duel_id=d.id and t2.user_id<>d.creator_id order by t2.started_at limit 1)) and t.mode='duel') o_ans,
  (select count(*)::int from quiz_attempt_answers aa join quiz_attempts t on t.id=aa.attempt_id where t.duel_id=d.id and t.user_id=coalesce(d.opponent_id,(select t2.user_id from quiz_attempts t2 where t2.duel_id=d.id and t2.user_id<>d.creator_id order by t2.started_at limit 1)) and t.mode='duel' and aa.is_correct) o_cor,
  exists(select 1 from quiz_attempts t where t.duel_id=d.id and t.user_id=coalesce(d.opponent_id,(select t2.user_id from quiz_attempts t2 where t2.duel_id=d.id and t2.user_id<>d.creator_id order by t2.started_at limit 1)) and t.mode='duel' and t.finished_at is not null) o_fin,
  (select t.duration_seconds from quiz_attempts t where t.duel_id=d.id and t.user_id=coalesce(d.opponent_id,(select t2.user_id from quiz_attempts t2 where t2.duel_id=d.id and t2.user_id<>d.creator_id order by t2.started_at limit 1)) and t.mode='duel' and t.finished_at is not null order by t.finished_at desc limit 1) o_dur
 from duels d
 where auth.uid() is not null and d.status<>'expired'
  and (p_duel_id is not null or coalesce(d.accepted_at,d.created_at)>=now()-interval'7 days')
  and (p_duel_id is null or d.id=p_duel_id)
)
select b.id,b.subject,b.created_at,b.acc,b.starts_at,now(),
 case when b.c_fin and b.o_fin then 'finished' when b.starts_at>now() then 'countdown' when coalesce(b.starts_at,b.acc)>=now()-interval'30 minutes' then 'live' else 'stalled' end,
 split_part(coalesce((select p.name from profiles p where p.id=b.creator_id),'Aluno'),' ',1),
 split_part(coalesce((select p.name from profiles p where p.id=b.opp_id),'Aluno'),' ',1),
 coalesce(array_length(b.question_ids,1),10),b.c_ans,b.c_cor,b.c_fin,b.c_dur,b.o_ans,b.o_cor,b.o_fin,b.o_dur,
 coalesce(s.creator_wins,0),coalesce(s.opponent_wins,0),auth.uid() in (b.creator_id,b.opp_id),auth.uid()=b.creator_id,auth.uid()=b.opp_id
from base b left join lateral duel_series_wins(b.id) s on true
where b.opp_id is not null
order by case when b.c_fin and b.o_fin then 2 when b.starts_at>now() then 1 when coalesce(b.starts_at,b.acc)>=now()-interval'30 minutes' then 0 else 3 end,b.acc desc
limit least(greatest(coalesce(p_limit,8),1),20)
$$;
create or replace function public.spectate_duel(p_duel_id uuid)
returns table(id uuid,subject text,created_at timestamptz,accepted_at timestamptz,starts_at timestamptz,server_now timestamptz,phase text,creator_name text,opponent_name text,total_questions int,creator_answered int,creator_correct int,creator_finished bool,creator_duration int,opponent_answered int,opponent_correct int,opponent_finished bool,opponent_duration int,series_creator_wins int,series_opponent_wins int,is_mine bool,is_creator bool,is_opponent bool)
language sql security definer set search_path=public as $$ select * from community_duel_feed(1,p_duel_id) $$;
grant execute on function public.community_duel_feed(int,uuid),public.spectate_duel(uuid) to authenticated;

NOTIFY pgrst, 'reload schema';
SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('expire_old_duel_calls','my_duels','accept_duel','community_duel_feed','spectate_duel') ORDER BY proname;
SELECT (SELECT COUNT(*) FROM public.profiles) AS profiles,(SELECT COUNT(*) FROM public.quizzes) AS quizzes,(SELECT COUNT(*) FROM public.questions) AS questions,(SELECT COUNT(*) FROM public.quiz_answers) AS quiz_answers,(SELECT COUNT(*) FROM public.duels) AS duels,(SELECT COUNT(*) FROM public.duels WHERE status='open' AND accepted_at IS NULL AND opponent_id IS NOT NULL AND created_at < now()-interval '24 hours') AS chamadas_velhas;
