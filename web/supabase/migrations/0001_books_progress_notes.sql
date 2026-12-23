-- Milestone 1: books, reading log, notes. Every row belongs to one user (D36-D38).

create table public.sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  author text check (char_length(author) <= 300),
  type text not null default 'book' check (type in ('book', 'paper', 'article')),
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

-- Append a row per save. The latest row is the current page (D37).
create table public.reading_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source_id uuid not null,
  page integer not null check (page between 1 and 100000),
  created_at timestamptz not null default now(),
  -- Including user_id means a row can't point at someone else's book. No cascade: a book with history can't be deleted.
  foreign key (source_id, user_id) references public.sources (id, user_id)
);

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source_id uuid not null,
  page integer check (page between 1 and 100000),
  body text not null check (char_length(body) between 1 and 20000),
  confusing boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (source_id, user_id) references public.sources (id, user_id)
);

create index on public.sources (user_id);
create index on public.reading_log (source_id, created_at desc);
create index on public.notes (source_id, created_at desc);

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger notes_updated_at before update on public.notes
  for each row execute function public.touch_updated_at();

alter table public.sources enable row level security;
alter table public.reading_log enable row level security;
alter table public.notes enable row level security;

create policy "own rows" on public.sources for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.reading_log for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own rows" on public.notes for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Signed-in users only; anonymous visitors get nothing.
revoke all on public.sources, public.reading_log, public.notes from anon;
grant select, insert, update, delete on public.sources, public.reading_log, public.notes to authenticated;
