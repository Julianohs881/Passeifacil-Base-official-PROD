alter table public.duels add column if not exists invite_token text;

create unique index if not exists duels_invite_token_unique_idx
  on public.duels(invite_token)
  where invite_token is not null;
