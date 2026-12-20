-- =====================================================================
-- Nevera MVP: hogares compartidos, productos y dispositivos para avisos
-- Pegar entero en Supabase > SQL Editor > New query > Run.
-- Es idempotente en lo posible: se puede volver a ejecutar sin romper nada.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------

create table if not exists public.households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  -- 12 caracteres hexadecimales (48 bits) generados con aleatoriedad fuerte
  invite_code text not null unique
              default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  created_by  uuid references auth.users (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         text not null default 'member' check (role in ('owner', 'member')),
  joined_at    timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index if not exists household_members_user_id_idx
  on public.household_members (user_id);

create table if not exists public.products (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  quantity     integer not null default 1 check (quantity between 1 and 999),
  expires_on   date,
  -- 'home' = está en casa (vista Nevera) / 'shopping' = hay que comprarlo (vista Compra)
  status       text not null default 'home' check (status in ('home', 'shopping')),
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists products_household_status_idx
  on public.products (household_id, status);
create index if not exists products_expiring_idx
  on public.products (expires_on) where status = 'home' and expires_on is not null;

-- Un dispositivo (navegador/móvil) que recibe avisos push, ligado a un usuario.
create table if not exists public.push_devices (
  endpoint   text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade default auth.uid(),
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_devices_user_id_idx on public.push_devices (user_id);

-- updated_at automático en productos
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists products_touch_updated_at on public.products;
create trigger products_touch_updated_at
  before update on public.products
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 2. Función auxiliar para las políticas: ¿soy miembro de este hogar?
--    SECURITY DEFINER evita la recursión de RLS sobre household_members.
-- ---------------------------------------------------------------------

create or replace function public.is_household_member(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.household_members m
    where m.household_id = hid
      and m.user_id = (select auth.uid())
  );
$$;

-- ---------------------------------------------------------------------
-- 3. Seguridad por filas (RLS)
-- ---------------------------------------------------------------------

alter table public.households        enable row level security;
alter table public.household_members enable row level security;
alter table public.products          enable row level security;
alter table public.push_devices      enable row level security;

-- Los visitantes sin sesión (anon) no tocan nada de esto.
revoke all on public.households, public.household_members, public.products, public.push_devices from anon;

-- Hogares: los miembros lo ven y pueden renombrarlo. Crear/unirse va por funciones (más abajo).
revoke insert, delete on public.households from authenticated;
drop policy if exists households_select on public.households;
create policy households_select on public.households
  for select to authenticated
  using ((select public.is_household_member(id)));

drop policy if exists households_update on public.households;
create policy households_update on public.households
  for update to authenticated
  using ((select public.is_household_member(id)))
  with check ((select public.is_household_member(id)));

-- El código de invitación y el creador no se cambian desde la app.
revoke update on public.households from authenticated;
grant update (name) on public.households to authenticated;

-- Miembros: ves a los de tu hogar; solo puedes borrarte a ti (salir del hogar).
revoke insert, update on public.household_members from authenticated;
drop policy if exists members_select on public.household_members;
create policy members_select on public.household_members
  for select to authenticated
  using ((select public.is_household_member(household_id)));

drop policy if exists members_delete_self on public.household_members;
create policy members_delete_self on public.household_members
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Productos: todo permitido dentro de tu hogar, nada fuera.
drop policy if exists products_all on public.products;
create policy products_all on public.products
  for all to authenticated
  using ((select public.is_household_member(household_id)))
  with check ((select public.is_household_member(household_id)));

-- Dispositivos push: cada usuario solo los suyos.
drop policy if exists push_devices_own on public.push_devices;
create policy push_devices_own on public.push_devices
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------
-- 4. Funciones que llama la app (RPC)
-- ---------------------------------------------------------------------

-- Crear un hogar y entrar en él como propietario.
create or replace function public.create_household(p_name text)
returns public.households
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_household public.households;
begin
  if v_uid is null then
    raise exception 'Necesitas iniciar sesión' using errcode = '28000';
  end if;

  insert into public.households (name, created_by)
  values (btrim(p_name), v_uid)
  returning * into v_household;

  insert into public.household_members (household_id, user_id, role)
  values (v_household.id, v_uid, 'owner');

  return v_household;
end;
$$;

-- Unirse a un hogar con su código de invitación (admite minúsculas, espacios y guiones).
create or replace function public.join_household(p_code text)
returns public.households
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_household public.households;
begin
  if v_uid is null then
    raise exception 'Necesitas iniciar sesión' using errcode = '28000';
  end if;

  select * into v_household
  from public.households h
  where h.invite_code = upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));

  if not found then
    raise exception 'Código de invitación no válido' using errcode = 'P0002';
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (v_household.id, v_uid, 'member')
  on conflict (household_id, user_id) do nothing;

  return v_household;
end;
$$;

-- Nuevo código de invitación (solo el propietario). Invalida el anterior.
create or replace function public.regenerate_invite_code(p_household uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  if not exists (
    select 1 from public.household_members m
    where m.household_id = p_household
      and m.user_id = (select auth.uid())
      and m.role = 'owner'
  ) then
    raise exception 'Solo el propietario puede cambiar el código' using errcode = '42501';
  end if;

  update public.households
  set invite_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
  where id = p_household
  returning invite_code into v_code;

  return v_code;
end;
$$;

-- Registrar este navegador para recibir avisos. Si el mismo navegador lo usaba otra
-- cuenta antes, el dispositivo pasa a la cuenta actual.
create or replace function public.register_push_device(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Necesitas iniciar sesión' using errcode = '28000';
  end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000 then
    raise exception 'Suscripción push no válida' using errcode = '22023';
  end if;

  insert into public.push_devices (endpoint, user_id, p256dh, auth)
  values (p_endpoint, v_uid, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh  = excluded.p256dh,
        auth    = excluded.auth;
end;
$$;

-- Solo usuarios con sesión pueden llamar a las funciones.
revoke execute on function public.register_push_device(text, text, text) from public, anon;
grant  execute on function public.register_push_device(text, text, text) to authenticated;
revoke execute on function public.is_household_member(uuid)     from public, anon;
revoke execute on function public.create_household(text)        from public, anon;
revoke execute on function public.join_household(text)          from public, anon;
revoke execute on function public.regenerate_invite_code(uuid)  from public, anon;
revoke execute on function public.touch_updated_at()            from public, anon, authenticated;
grant  execute on function public.is_household_member(uuid)     to authenticated;
grant  execute on function public.create_household(text)        to authenticated;
grant  execute on function public.join_household(text)          to authenticated;
grant  execute on function public.regenerate_invite_code(uuid)  to authenticated;

-- ---------------------------------------------------------------------
-- 5. Tiempo real: que los cambios de un miembro aparezcan al instante en los demás.
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'products'
     ) then
    alter publication supabase_realtime add table public.products;
  end if;
end;
$$;
