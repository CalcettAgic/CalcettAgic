-- AGIC FOOTBALL CLUB - Step 0: profili, approvazione accessi, ruoli.
-- Regola: "autenticato" NON significa "collega attivo". Ogni accesso ai dati
-- passa da public.is_active_member() o public.is_admin().

create type public.member_status as enum ('pending', 'active', 'rejected', 'disabled');
create type public.app_role as enum ('user', 'admin');

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null default '' check (char_length(full_name) <= 100),
  avatar_url  text check (avatar_url is null or avatar_url like 'https://%'),
  status      public.member_status not null default 'pending',
  app_role    public.app_role not null default 'user',
  created_at  timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references public.profiles (id) on delete set null
);

alter table public.profiles enable row level security;

-- Nessuna scrittura diretta dal client: solo trigger e RPC controllate.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

-- Helper usati dalle policy. SECURITY DEFINER evita la ricorsione RLS su profiles.
create function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'active'
  );
$$;

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'active' and app_role = 'admin'
  );
$$;

revoke execute on function public.is_active_member() from public, anon;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_active_member() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- Ognuno vede il proprio profilo (anche se in attesa).
-- I membri attivi vedono solo i profili attivi. Gli admin vedono tutto.
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (status = 'active' and (select public.is_active_member()))
    or (select public.is_admin())
  );

-- Primo accesso (Google): crea il profilo in stato 'pending'.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_avatar text := new.raw_user_meta_data ->> 'avatar_url';
begin
  insert into public.profiles (id, full_name, avatar_url)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 100),
    case when v_avatar like 'https://%' then v_avatar end
  );
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Admin: elenco membri con email (l'email non è esposta agli altri utenti).
create function public.admin_list_members()
returns table (
  id uuid,
  email text,
  full_name text,
  avatar_url text,
  status public.member_status,
  app_role public.app_role,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;

  return query
    select p.id, u.email::text, p.full_name, p.avatar_url, p.status, p.app_role, p.created_at
    from public.profiles p
    join auth.users u on u.id = p.id
    order by p.created_at desc;
end;
$$;

-- Admin: approva / rifiuta / disattiva / riattiva un membro.
-- Un admin non può cambiare lo stato di sé stesso o di un altro admin.
create function public.admin_set_member_status(target uuid, new_status public.member_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;

  if target = auth.uid() then
    raise exception 'Non puoi cambiare il tuo stato' using errcode = '42501';
  end if;

  select app_role into v_role from public.profiles where id = target for update;
  if not found then
    raise exception 'Membro non trovato' using errcode = 'P0002';
  end if;
  if v_role = 'admin' then
    raise exception 'Non puoi cambiare lo stato di un admin' using errcode = '42501';
  end if;

  update public.profiles
  set status      = new_status,
      approved_at = case when new_status = 'active' then now() else approved_at end,
      approved_by = case when new_status = 'active' then auth.uid() else approved_by end
  where id = target;
end;
$$;

revoke execute on function public.admin_list_members() from public, anon;
revoke execute on function public.admin_set_member_status(uuid, public.member_status) from public, anon;
grant execute on function public.admin_list_members() to authenticated;
grant execute on function public.admin_set_member_status(uuid, public.member_status) to authenticated;
