-- TrainerApp · estructura de la base (pegar entero en Supabase → SQL Editor → Run)

-- Perfiles: quién es entrenador y a qué cliente corresponde cada cuenta
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'client' check (role in ('trainer','client')),
  client_code text unique,
  created_at timestamptz not null default now()
);

-- Documentos de la app (misma forma que en la versión dentro de Claude)
create table if not exists public.docs (
  col text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (col, id)
);
create index if not exists docs_col_idx on public.docs(col);

alter table public.profiles enable row level security;
alter table public.docs enable row level security;

-- Ayudantes
create or replace function public.is_trainer() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where user_id = auth.uid() and role = 'trainer')
$$;
create or replace function public.my_code() returns text
language sql stable security definer set search_path = public as $$
  select client_code from profiles where user_id = auth.uid()
$$;

-- Al crear una cuenta: la primera es el entrenador; las demás, clientes
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(user_id, role)
  values (new.id, case when exists(select 1 from profiles where role='trainer') then 'client' else 'trainer' end)
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Crea el perfil si la cuenta se hizo antes de crear la base
create or replace function public.ensure_profile() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into profiles(user_id, role)
  values (auth.uid(), case when exists(select 1 from profiles where role='trainer') then 'client' else 'trainer' end)
  on conflict do nothing;
end $$;

-- El cliente vincula su cuenta con el código que le dio el entrenador
create or replace function public.claim_code(code text) returns text
language plpgsql security definer set search_path = public as $$
declare c text := upper(trim(code)); old_id text;
begin
  if auth.uid() is null then raise exception 'Sin sesión'; end if;
  if (select role from profiles where user_id = auth.uid()) = 'trainer' then raise exception 'El entrenador no necesita código'; end if;
  if not exists(select 1 from docs where col='clients' and id=c) then raise exception 'Ese código no existe. Pídeselo a tu entrenador.'; end if;
  if exists(select 1 from profiles where client_code=c and user_id<>auth.uid()) then raise exception 'Ese código ya está en uso por otra cuenta.'; end if;
  update profiles set client_code=c where user_id=auth.uid();
  -- registros importados de la versión anterior: pasan a esta cuenta
  select id into old_id from docs where col='logs' and id like 'old:%' and data->>'clientId'=c order by updated_at desc limit 1;
  if old_id is not null and not exists(select 1 from docs where col='logs' and id=auth.uid()::text) then
    update docs set id=auth.uid()::text where col='logs' and id=old_id;
  end if;
  return c;
end $$;

-- Fusión profunda de JSON (para update)
create or replace function public.jsonb_deep_merge(a jsonb, b jsonb) returns jsonb
language sql immutable as $$
  select case
    when jsonb_typeof(a)='object' and jsonb_typeof(b)='object' then
      (select coalesce(jsonb_object_agg(k, case when a ? k and b ? k then public.jsonb_deep_merge(a->k, b->k) when b ? k then b->k else a->k end), '{}'::jsonb)
       from (select jsonb_object_keys(a) k union select jsonb_object_keys(b)) s)
    else b end
$$;

-- ¿Puede este usuario leer / escribir este documento?
create or replace function public.can_read(c text, i text, d jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.is_trainer() then true
    when auth.uid() is null then false
    when c = 'library' then true
    when c = 'clients' then i = public.my_code()
    when c = 'plans' then i like public.my_code() || '\_\_%'
    when c in ('acct','ans','chat') then i = public.my_code()
    when c = 'logs' then i = auth.uid()::text
    when c = 'msgs' then d->>'to' = 'all' or (jsonb_typeof(d->'to')='array' and d->'to' ? public.my_code())
    else false end
$$;
create or replace function public.can_write(c text, i text, d jsonb) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.is_trainer() then true
    when auth.uid() is null then false
    when c = 'logs' then i = auth.uid()::text and d->>'clientId' = public.my_code()
    else false end
$$;

drop policy if exists docs_read on public.docs;
drop policy if exists docs_ins on public.docs;
drop policy if exists docs_upd on public.docs;
drop policy if exists docs_del on public.docs;
create policy docs_read on public.docs for select using (public.can_read(col, id, data));
create policy docs_ins on public.docs for insert with check (public.can_write(col, id, data));
create policy docs_upd on public.docs for update using (public.can_write(col, id, data)) with check (public.can_write(col, id, data));
create policy docs_del on public.docs for delete using (public.is_trainer());

drop policy if exists prof_read on public.profiles;
create policy prof_read on public.profiles for select using (user_id = auth.uid() or public.is_trainer());

-- update con fusión profunda, respetando los permisos
create or replace function public.doc_merge(c text, i text, patch jsonb) returns void
language plpgsql security invoker set search_path = public as $$
begin
  insert into docs(col,id,data,updated_at) values (c,i,patch,now())
  on conflict (col,id) do update set data = public.jsonb_deep_merge(docs.data, excluded.data), updated_at = now();
end $$;

-- Tiempo real
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when others then null; end $$;
alter table public.docs replica identity full;

-- Videos de ejercicios
insert into storage.buckets (id, name, public, file_size_limit)
values ('videos','videos', true, 52428800)
on conflict (id) do nothing;
drop policy if exists videos_trainer_write on storage.objects;
create policy videos_trainer_write on storage.objects for all
  using (bucket_id = 'videos' and public.is_trainer())
  with check (bucket_id = 'videos' and public.is_trainer());

-- Permisos para la app (los proyectos nuevos de Supabase no los dan solos)
grant usage on schema public to anon, authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.docs to authenticated;
grant execute on function public.is_trainer(), public.my_code(), public.ensure_profile(), public.claim_code(text),
  public.jsonb_deep_merge(jsonb, jsonb), public.can_read(text, text, jsonb), public.can_write(text, text, jsonb),
  public.doc_merge(text, text, jsonb) to authenticated;
-- ===== Avisos al celular (Web Push) =====
create table if not exists public.push_subs (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists push_own on public.push_subs;
create policy push_own on public.push_subs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Guardar o quitar el celular del usuario
create or replace function public.push_save(sub jsonb) returns void
language sql security definer set search_path = public as $$
  insert into push_subs (endpoint, user_id, p256dh, auth)
  values (sub->>'endpoint', auth.uid(), sub->'keys'->>'p256dh', sub->'keys'->>'auth')
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
$$;
create or replace function public.push_delete(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subs where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- A quién puede avisar quien llama: un cliente, solo al entrenador; el entrenador, a sus clientes
create or replace function public.push_targets(p_to jsonb) returns table (endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if public.is_trainer() then
    return query select s.endpoint, s.p256dh, s.auth from push_subs s join profiles p on p.user_id = s.user_id
      where p.role = 'client' and s.user_id <> auth.uid()
        and (p_to = '"all"'::jsonb or (jsonb_typeof(p_to) = 'array' and p.client_code in (select jsonb_array_elements_text(p_to))));
  else
    return query select s.endpoint, s.p256dh, s.auth from push_subs s join profiles p on p.user_id = s.user_id
      where p.role = 'trainer';
  end if;
end $$;

-- Borra celulares que ya no existen (el servicio de avisos respondió 404/410)
create or replace function public.push_gone(p_endpoints text[]) returns void
language sql security definer set search_path = public as $$
  delete from push_subs where endpoint = any(p_endpoints);
$$;

grant select, insert, update, delete on public.push_subs to authenticated;
grant execute on function public.push_save(jsonb), public.push_delete(text), public.push_targets(jsonb), public.push_gone(text[]) to authenticated;
