-- Contagem para começar a batalha: de 30 para 10 segundos.
-- Só muda o starts_at no aceite; tempo por questão e demais regras ficam iguais.
do $$
declare
  v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'accept_duel'
  limit 1;
  if v_def is null then
    raise exception 'accept_duel não encontrada';
  end if;
  v_def := replace(v_def, 'interval ''30 seconds''', 'interval ''10 seconds''');
  execute v_def;
end $$;
