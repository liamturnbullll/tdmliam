-- WBAK Tutor (its own Supabase project, not the Equipment Hub's): who may use it, what it knows, and a daily cap on questions.
-- The content itself is confidential and this repo is public, so it is loaded
-- straight into the database and never committed.

create table public.tutor_members (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);

create table public.tutor_content (
  key text primary key check (key in ('handbook', 'instructions', 'ui')),
  body text not null,
  updated_at timestamptz not null default now()
);

create table public.tutor_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  questions int not null default 0,
  primary key (user_id, day)
);

-- One-time links that let a new starter choose their own password.
-- Only the SHA-256 of each code is stored.
create table public.tutor_invites (
  code_hash text primary key,
  expires_at timestamptz not null default now() + interval '14 days',
  used_at timestamptz,
  used_by text
);

alter table public.tutor_members enable row level security;
alter table public.tutor_content enable row level security;
alter table public.tutor_usage enable row level security;
alter table public.tutor_invites enable row level security;

revoke all on public.tutor_members, public.tutor_content, public.tutor_usage, public.tutor_invites from anon, authenticated;
grant select on public.tutor_members, public.tutor_content to authenticated;
grant all on public.tutor_members, public.tutor_content, public.tutor_usage, public.tutor_invites to service_role;

-- An account alone is not enough: the email must also be on the member list,
-- so a stranger who signs up against this project still sees nothing.
create policy "own membership" on public.tutor_members
  for select to authenticated
  using (email = lower(auth.jwt() ->> 'email'));

create policy "members read content" on public.tutor_content
  for select to authenticated
  using (key in ('handbook', 'ui') and exists (select 1 from public.tutor_members));

-- Counts one question and returns today's total. Server only.
create function public.tutor_count_question(p_user uuid)
returns int language sql set search_path = '' as $$
  insert into public.tutor_usage as u (user_id, day, questions)
  values (p_user, (now() at time zone 'Europe/London')::date, 1)
  on conflict (user_id, day) do update set questions = u.questions + 1
  returning questions;
$$;
revoke all on function public.tutor_count_question(uuid) from public, anon, authenticated;
grant execute on function public.tutor_count_question(uuid) to service_role;
