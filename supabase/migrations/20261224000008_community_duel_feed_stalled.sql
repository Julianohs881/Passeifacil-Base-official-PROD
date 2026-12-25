-- HOMOLOG gshegbecgsalstsebqjq only. Feed v3: duelo antigo travado
-- (um terminou, outro no 0) vira Pausado depois de 30 minutos do
-- início/aceite. Antes, qualquer resposta mantinha "live" para sempre.
select (select count(*) from duels where opponent_id is not null and coalesce(accepted_at,created_at)>=now()-interval'7 days') aceitos_7d,(select count(*) from duels) duels;
create or replace function public.community_duel_feed(p_limit int default 8,p_duel_id uuid default null)
returns table(id uuid,subject text,created_at timestamptz,accepted_at timestamptz,starts_at timestamptz,server_now timestamptz,phase text,creator_name text,opponent_name text,total_questions int,creator_answered int,creator_correct int,creator_finished bool,creator_duration int,opponent_answered int,opponent_correct int,opponent_finished bool,opponent_duration int,series_creator_wins int,series_opponent_wins int,is_mine bool)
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
 coalesce(s.creator_wins,0),coalesce(s.opponent_wins,0),auth.uid() in (b.creator_id,b.opp_id)
from base b left join lateral duel_series_wins(b.id) s on true
where b.opp_id is not null
order by case when b.c_fin and b.o_fin then 2 when b.starts_at>now() then 1 when coalesce(b.starts_at,b.acc)>=now()-interval'30 minutes' then 0 else 3 end,b.acc desc
limit least(greatest(coalesce(p_limit,8),1),20)
$$;
create or replace function public.spectate_duel(p_duel_id uuid)
returns table(id uuid,subject text,created_at timestamptz,accepted_at timestamptz,starts_at timestamptz,server_now timestamptz,phase text,creator_name text,opponent_name text,total_questions int,creator_answered int,creator_correct int,creator_finished bool,creator_duration int,opponent_answered int,opponent_correct int,opponent_finished bool,opponent_duration int,series_creator_wins int,series_opponent_wins int,is_mine bool)
language sql security definer set search_path=public as $$ select * from community_duel_feed(1,p_duel_id) $$;
grant execute on function public.community_duel_feed(int,uuid),public.spectate_duel(uuid) to authenticated;
select proname from pg_proc where pronamespace='public'::regnamespace and proname in('community_duel_feed','spectate_duel','duel_series_wins') order by 1;
select (select count(*) from profiles)profiles,(select count(*) from quizzes)quizzes,(select count(*) from questions)questions,(select count(*) from quiz_answers)quiz_answers,(select count(*) from duels)duels;
