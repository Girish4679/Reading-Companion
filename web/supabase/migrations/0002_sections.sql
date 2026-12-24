-- Milestone 2: where a source came from, and its section list. The text itself stays on the laptop (D42-D46).

alter table public.sources
  add column url text check (url ~ '^https://' and char_length(url) <= 500),
  add column version text check (char_length(version) between 1 and 50),
  -- Importing the same paper twice can't create a second copy.
  add unique (user_id, url);

create table public.sections (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source_id uuid not null,
  -- A readable path such as 'chapter-9/unreliable-networks'. It stays the same when the source is imported again.
  key text not null check (char_length(key) between 1 and 500),
  parent text,
  position integer not null check (position >= 0),
  title text not null check (char_length(title) between 1 and 300),
  -- Printed pages of the section's own text, up to the next heading. Empty for sources without pages.
  start_page integer check (start_page between 1 and 100000),
  end_page integer check (end_page between 1 and 100000),
  primary key (source_id, key),
  check ((start_page is null) = (end_page is null) and end_page >= start_page),
  -- Sections can be imported again, so unlike notes they are removed with their source.
  foreign key (source_id, user_id) references public.sources (id, user_id) on delete cascade,
  foreign key (source_id, parent) references public.sections (source_id, key)
);

alter table public.sections enable row level security;
create policy "own rows" on public.sections for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.sections from anon;
grant select, insert, update, delete on public.sections to authenticated;

-- Replaces a source's section list in one transaction, so a failed import never leaves half a list.
-- Runs as the caller, so row-level security still applies.
create function public.replace_sections(source uuid, items jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  -- The lock makes two imports of the same source take turns.
  perform 1 from public.sources where id = source for update;
  if not found then
    raise exception 'source not found' using errcode = 'P0002';
  end if;

  insert into public.sections (source_id, key, parent, position, title, start_page, end_page)
  select source, i.key, i.parent, i.position, i.title, i.start_page, i.end_page
  from jsonb_to_recordset(items)
    as i(key text, parent text, position integer, title text, start_page integer, end_page integer)
  on conflict (source_id, key) do update set
    parent = excluded.parent, position = excluded.position, title = excluded.title,
    start_page = excluded.start_page, end_page = excluded.end_page;

  delete from public.sections s
  where s.source_id = source and not exists (select 1 from jsonb_array_elements(items) i where i ->> 'key' = s.key);
end $$;

revoke all on function public.replace_sections(uuid, jsonb) from public, anon;
grant execute on function public.replace_sections(uuid, jsonb) to authenticated;
