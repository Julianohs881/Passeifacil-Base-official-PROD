-- Estudo Inteligente (29/12/2026, aprovado pelo Juliano)
-- Sessao salva por aluno, itens nos 8 formatos e progresso para
-- retomar de onde parou. So homologacao nesta rodada.

alter table public.quizzes
  add column if not exists kind text not null default 'quiz';

update public.quizzes
set kind = 'flashcards'
where kind = 'quiz' and title ilike 'flashcards%';

alter table public.quizzes
  drop constraint if exists quizzes_kind_check;
alter table public.quizzes
  add constraint quizzes_kind_check
  check (kind in ('quiz', 'flashcards', 'smart_study'));

create table if not exists public.smart_study_sessions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null unique references public.quizzes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null default '',
  source_type text not null default 'text',
  source_text text not null default '',
  source_summary text not null default '',
  topics jsonb not null default '[]'::jsonb,
  current_position integer not null default 0 check (current_position >= 0),
  difficulty_level integer not null default 1 check (difficulty_level between 1 and 3),
  total_points integer not null default 0 check (total_points >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.smart_study_items (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.smart_study_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  position integer not null check (position >= 0),
  format text not null check (format in (
    'multiple_choice', 'true_false', 'matching', 'ordering',
    'select_all', 'fill_blank', 'classify', 'flashcard'
  )),
  topic text not null default '',
  concept text not null default '',
  concept_key text not null default '',
  difficulty integer not null default 1 check (difficulty between 1 and 3),
  points integer not null default 10 check (points > 0),
  prompt text not null,
  payload jsonb not null default '{}'::jsonb,
  explanation text not null default '',
  source_start_seconds integer,
  created_at timestamptz not null default now(),
  unique (session_id, position)
);

create table if not exists public.smart_study_progress (
  session_id uuid not null references public.smart_study_sessions(id) on delete cascade,
  item_id uuid not null references public.smart_study_items(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('correct', 'wrong', 'skipped', 'shown')),
  points_earned integer not null default 0 check (points_earned >= 0),
  attempts integer not null default 1 check (attempts >= 1),
  answer jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (session_id, item_id)
);

create index if not exists smart_study_sessions_user_idx
  on public.smart_study_sessions(user_id, updated_at desc);
create index if not exists smart_study_items_session_position_idx
  on public.smart_study_items(session_id, position);
create index if not exists smart_study_progress_user_idx
  on public.smart_study_progress(user_id, updated_at desc);

alter table public.smart_study_sessions enable row level security;
alter table public.smart_study_items enable row level security;
alter table public.smart_study_progress enable row level security;

drop policy if exists smart_study_sessions_own on public.smart_study_sessions;
create policy smart_study_sessions_own on public.smart_study_sessions
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists smart_study_items_own on public.smart_study_items;
create policy smart_study_items_own on public.smart_study_items
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists smart_study_progress_own on public.smart_study_progress;
create policy smart_study_progress_own on public.smart_study_progress
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update, delete on public.smart_study_sessions to authenticated;
grant select, insert, update, delete on public.smart_study_items to authenticated;
grant select, insert, update, delete on public.smart_study_progress to authenticated;
