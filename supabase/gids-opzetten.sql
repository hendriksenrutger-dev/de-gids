-- De gids — opzetten in Supabase
-- Plak dit hele script in de SQL Editor van Supabase en klik op Run.
-- Je mag het vaker draaien: bestaande sleutels en filmpjes blijven staan.
-- Onderaan krijg je je twee persoonlijke links te zien.

-- 1. Sleutels (alleen leesbaar voor de database zelf, niet via de app)
create table if not exists public.gids_keys (
  key  text primary key,
  role text not null check (role in ('owner', 'viewer'))
);
alter table public.gids_keys enable row level security;
revoke all on public.gids_keys from anon, authenticated;

-- 2. Welke rol hoort bij de sleutel die de app meestuurt?
create or replace function public.gids_role() returns text
language sql stable security definer set search_path = public as $$
  select k.role from public.gids_keys k
  where k.key = coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-gids-key', '')
$$;
revoke all on function public.gids_role() from public;
grant execute on function public.gids_role() to anon, authenticated;

-- 3. De lijst met filmpjes
create table if not exists public.gids_items (
  id      text primary key,
  cat     text not null check (cat in ('wel', 'misschien', 'niet')),
  title   text not null default '',
  note    text not null default '',
  url     text,
  path    text,
  type    text,
  thumb   text,
  created bigint not null,
  updated bigint not null
);
alter table public.gids_items enable row level security;
grant select, insert, update, delete on public.gids_items to anon;

drop policy if exists gids_items_select on public.gids_items;
drop policy if exists gids_items_insert on public.gids_items;
drop policy if exists gids_items_update on public.gids_items;
drop policy if exists gids_items_delete on public.gids_items;
create policy gids_items_select on public.gids_items for select to anon
  using (public.gids_role() in ('owner', 'viewer'));
create policy gids_items_insert on public.gids_items for insert to anon
  with check (public.gids_role() = 'owner');
create policy gids_items_update on public.gids_items for update to anon
  using (public.gids_role() in ('owner', 'viewer'))
  with check (public.gids_role() in ('owner', 'viewer'));
create policy gids_items_delete on public.gids_items for delete to anon
  using (public.gids_role() = 'owner');

-- De ander (viewer) mag alleen de categorie veranderen; al het andere blijft zoals het was
create or replace function public.gids_viewer_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.gids_role() is distinct from 'owner' then
    new.id := old.id; new.title := old.title; new.note := old.note; new.url := old.url;
    new.path := old.path; new.type := old.type; new.thumb := old.thumb; new.created := old.created;
  end if;
  return new;
end $$;
drop trigger if exists gids_viewer_guard on public.gids_items;
create trigger gids_viewer_guard before update on public.gids_items
  for each row execute function public.gids_viewer_guard();

-- 4. Opslag voor de videobestanden (privé, max 50 MB per bestand)
insert into storage.buckets (id, name, public, file_size_limit)
values ('gids', 'gids', false, 52428800)
on conflict (id) do nothing;

drop policy if exists gids_files_select on storage.objects;
drop policy if exists gids_files_insert on storage.objects;
drop policy if exists gids_files_update on storage.objects;
drop policy if exists gids_files_delete on storage.objects;
create policy gids_files_select on storage.objects for select to anon
  using (bucket_id = 'gids' and public.gids_role() in ('owner', 'viewer'));
create policy gids_files_insert on storage.objects for insert to anon
  with check (bucket_id = 'gids' and public.gids_role() = 'owner');
create policy gids_files_update on storage.objects for update to anon
  using (bucket_id = 'gids' and public.gids_role() = 'owner');
create policy gids_files_delete on storage.objects for delete to anon
  using (bucket_id = 'gids' and public.gids_role() = 'owner');

-- 5. Twee sleutels aanmaken (alleen als ze er nog niet zijn)
insert into public.gids_keys (key, role)
select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), v.r
from (values ('owner'), ('viewer')) as v(r)
where not exists (select 1 from public.gids_keys k where k.role = v.r);

-- 6. Je links: owner = jij, viewer = de ander
select role, 'https://hendriksenrutger-dev.github.io/de-gids/#k=' || key as link
from public.gids_keys order by role;

-- Link van de ander uitgelekt? Maak een nieuwe sleutel met:
--   update public.gids_keys
--   set key = replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','')
--   where role = 'viewer';
-- en draai daarna regel 6 (de select) opnieuw.
