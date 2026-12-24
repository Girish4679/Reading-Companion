-- Saves a source's link and version in the same transaction as its sections, so they always match.
-- `origin` is optional: without it, the link and version stay as they are.

drop function public.replace_sections(uuid, jsonb);

create function public.replace_sections(source uuid, items jsonb, origin jsonb default null) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  -- The lock makes two imports of the same source take turns.
  perform 1 from public.sources where id = source for update;
  if not found then
    raise exception 'source not found' using errcode = 'P0002';
  end if;

  if origin is not null then
    update public.sources set url = origin ->> 'url', version = origin ->> 'version' where id = source;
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

revoke all on function public.replace_sections(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.replace_sections(uuid, jsonb, jsonb) to authenticated;
