-- Holo: tabell för feedback och anonym användningsdata.
-- Kör hela filen en gång i Supabase: SQL Editor -> New query -> Run.

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  client_id text,
  category text not null check (category in ('idea', 'bug', 'praise', 'other')),
  rating smallint check (rating between 1 and 5),
  message text not null check (char_length(message) between 1 and 2000),
  email text check (email is null or char_length(email) <= 254),
  consent boolean not null check (consent = true),
  usage jsonb,
  app_version text,
  user_agent text check (user_agent is null or char_length(user_agent) <= 500),
  language text check (language is null or char_length(language) <= 20)
);

-- Radnivåskydd: appen (anon-nyckeln) får bara LÄGGA TILL rader, aldrig läsa,
-- ändra eller radera. Du läser feedbacken i Supabase (Table Editor).
alter table public.feedback enable row level security;

drop policy if exists "Appen kan skicka feedback" on public.feedback;
create policy "Appen kan skicka feedback"
  on public.feedback
  for insert
  to anon
  with check (consent = true);

revoke all on public.feedback from anon, authenticated;
grant insert on public.feedback to anon;
