-- AGIC FOOTBALL CLUB - Step 4.5: colleghi creati in anticipo ("segnaposto") e scelta di "chi sei".
-- Flusso: gli admin creano l'elenco -> al primo accesso il collega sceglie il suo nome -> un admin conferma
-- -> il profilo prende nome (e ruolo/piede se impostati). Dopo la conferma l'account Google resta legato a
-- quel profilo. Nome e cognome li cambiano solo gli admin.

-- ---------------------------------------------------------------- elenco colleghi
create table public.roster_entries (
  id             uuid primary key default gen_random_uuid(),
  full_name      text not null check (char_length(btrim(full_name)) between 2 and 100),
  preferred_role public.player_role,
  foot           public.preferred_foot,
  claimed_by     uuid unique references public.profiles (id) on delete set null,
  claimed_at     timestamptz,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now()
);
create unique index roster_entries_name_key on public.roster_entries (lower(btrim(full_name)));

-- Richiesta di identità in corso (solo per profili in attesa): un nome può essere richiesto da una persona sola.
alter table public.profiles add column claim_entry_id uuid references public.roster_entries (id) on delete set null;
create unique index profiles_claim_entry_key on public.profiles (claim_entry_id) where claim_entry_id is not null;

alter table public.roster_entries enable row level security;
revoke all on public.roster_entries from anon, authenticated;
grant select on public.roster_entries to authenticated;
create policy roster_entries_admin_select on public.roster_entries
  for select to authenticated using ((select public.is_admin()));

-- ---------------------------------------------------------------- helper: libera i posti futuri di un membro
create function private.free_future_seats(p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1
  from public.matches m
  where m.status = 'scheduled'
    and m.starts_at > now()
    and exists (select 1 from public.attendances a
                where a.match_id = m.id and a.player_id = p_player_id and a.status <> 'declined')
  order by m.id
  for update;

  update public.attendances a
  set status = 'declined', waitlist_pos = null, updated_at = now()
  from public.matches m
  where a.match_id = m.id
    and a.player_id = p_player_id
    and a.status <> 'declined'
    and m.status = 'scheduled'
    and m.starts_at > now();
end;
$$;

revoke all on function private.free_future_seats(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- scelta di "chi sei" (profili in attesa)
-- Elenco dei nomi ancora liberi (non presi e non già richiesti da altri) + la scelta fatta da chi chiama.
create function public.get_free_roster()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_claim uuid;
begin
  select p.claim_entry_id into v_claim
  from public.profiles p where p.id = auth.uid() and p.status = 'pending';
  if not found then
    raise exception 'Disponibile solo per chi è in attesa di approvazione' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'mine', (select jsonb_build_object('id', e.id, 'full_name', e.full_name) from public.roster_entries e where e.id = v_claim),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'full_name', e.full_name) order by e.full_name)
      from public.roster_entries e
      where e.claimed_by is null
        and not exists (select 1 from public.profiles p where p.claim_entry_id = e.id and p.id <> auth.uid())
    ), '[]'::jsonb));
end;
$$;

create function public.claim_roster_entry(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
begin
  select p.id into v_me from public.profiles p where p.id = auth.uid() and p.status = 'pending' for update;
  if not found then
    raise exception 'Disponibile solo per chi è in attesa di approvazione' using errcode = '42501';
  end if;
  -- Il lock sulla riga evita di scegliere un nome mentre un'approvazione concorrente lo sta assegnando.
  perform 1 from public.roster_entries where id = p_entry_id and claimed_by is null for update;
  if not found then
    raise exception 'Questo nome non è disponibile' using errcode = 'P0002';
  end if;

  begin
    update public.profiles set claim_entry_id = p_entry_id where id = v_me;
  exception when unique_violation then
    raise exception 'Questo nome è già stato scelto da un altro collega' using errcode = '23505';
  end;
end;
$$;

create function public.cancel_roster_claim()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set claim_entry_id = null where id = auth.uid() and status = 'pending';
end;
$$;

-- ---------------------------------------------------------------- admin: gestione elenco
create function public.admin_add_roster_entry(p_full_name text, p_role public.player_role, p_foot public.preferred_foot)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_full_name, ''));
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 100 then
    raise exception 'Nome e cognome devono avere tra 2 e 100 caratteri' using errcode = '22023';
  end if;
  if exists (select 1 from public.roster_entries where lower(btrim(full_name)) = lower(v_name))
     or exists (select 1 from public.profiles where status = 'active' and lower(btrim(full_name)) = lower(v_name)) then
    raise exception 'Esiste già un collega con questo nome' using errcode = '23505';
  end if;

  insert into public.roster_entries (full_name, preferred_role, foot, created_by)
  values (v_name, p_role, p_foot, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create function public.admin_update_roster_entry(
  p_entry_id uuid, p_full_name text, p_role public.player_role, p_foot public.preferred_foot
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_full_name, ''));
  v_claimed uuid;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  select claimed_by into v_claimed from public.roster_entries where id = p_entry_id for update;
  if not found then
    raise exception 'Collega non trovato' using errcode = 'P0002';
  end if;
  if v_claimed is not null then
    raise exception 'Il collega ha già un profilo: cambia il nome dal suo profilo' using errcode = '22023';
  end if;
  if char_length(v_name) not between 2 and 100 then
    raise exception 'Nome e cognome devono avere tra 2 e 100 caratteri' using errcode = '22023';
  end if;
  if exists (select 1 from public.roster_entries where id <> p_entry_id and lower(btrim(full_name)) = lower(v_name))
     or exists (select 1 from public.profiles where status = 'active' and lower(btrim(full_name)) = lower(v_name)) then
    raise exception 'Esiste già un collega con questo nome' using errcode = '23505';
  end if;

  update public.roster_entries set full_name = v_name, preferred_role = p_role, foot = p_foot where id = p_entry_id;
end;
$$;

create function public.admin_delete_roster_entry(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claimed uuid;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  select claimed_by into v_claimed from public.roster_entries where id = p_entry_id for update;
  if not found then
    raise exception 'Collega non trovato' using errcode = 'P0002';
  end if;
  if v_claimed is not null then
    raise exception 'Il collega ha già un profilo: non si può eliminare' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles where claim_entry_id = p_entry_id) then
    raise exception 'Qualcuno ha chiesto questo nome: gestisci prima la richiesta' using errcode = '22023';
  end if;
  delete from public.roster_entries where id = p_entry_id;
end;
$$;

-- Elenco con stato: libero / richiesto (da chi) / preso (da chi).
create function public.admin_list_roster()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', e.id,
      'full_name', e.full_name,
      'preferred_role', e.preferred_role,
      'foot', e.foot,
      'state', case when e.claimed_by is not null then 'claimed' when r.id is not null then 'requested' else 'free' end,
      'member', case when e.claimed_by is not null or r.id is not null then
        jsonb_build_object('id', coalesce(c.id, r.id), 'email', coalesce(cu.email, ru.email)) end
    ) order by e.full_name)
    from public.roster_entries e
    left join public.profiles c on c.id = e.claimed_by
    left join auth.users cu on cu.id = c.id
    left join public.profiles r on r.claim_entry_id = e.id
    left join auth.users ru on ru.id = r.id
  ), '[]'::jsonb);
end;
$$;

-- Chi ha scelto il nome sbagliato: il profilo torna in attesa e potrà scegliere di nuovo.
create function public.admin_release_roster_entry(p_entry_id uuid, p_expected_member uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claimed uuid;
  v_role public.app_role;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  select claimed_by into v_claimed from public.roster_entries where id = p_entry_id for update;
  if not found then
    raise exception 'Collega non trovato' using errcode = 'P0002';
  end if;
  if v_claimed is null then
    raise exception 'Questo nome non è stato preso da nessuno' using errcode = '22023';
  end if;
  if p_expected_member is not null and p_expected_member <> v_claimed then
    raise exception 'Il collegamento è cambiato: ricarica la pagina' using errcode = '40001';
  end if;
  select app_role into v_role from public.profiles where id = v_claimed for update;
  if v_role = 'admin' then
    raise exception 'Non puoi scollegare un admin' using errcode = '42501';
  end if;

  perform private.free_future_seats(v_claimed);
  -- Il profilo perde l'identità copiata dall'elenco: torna al nome dell'account Google.
  update public.profiles p
  set status = 'pending',
      claim_entry_id = null,
      full_name = left(coalesce(
        (select u.raw_user_meta_data ->> 'full_name' from auth.users u where u.id = p.id),
        (select u.raw_user_meta_data ->> 'name' from auth.users u where u.id = p.id), ''), 100)
  where p.id = v_claimed;
  update public.roster_entries set claimed_by = null, claimed_at = null where id = p_entry_id;
end;
$$;

-- Un admin toglie la richiesta di identità a un profilo in attesa (resta in attesa e può sceglierne un'altra).
create function public.admin_clear_claim(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  update public.profiles set claim_entry_id = null where id = target and status = 'pending';
end;
$$;

-- Nome e cognome: li cambiano solo gli admin.
create function public.admin_set_member_name(target uuid, p_full_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_full_name, ''));
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 100 then
    raise exception 'Nome e cognome devono avere tra 2 e 100 caratteri' using errcode = '22023';
  end if;
  update public.profiles set full_name = v_name where id = target;
  if not found then
    raise exception 'Membro non trovato' using errcode = 'P0002';
  end if;
end;
$$;

-- ---------------------------------------------------------------- stato dei membri (approvazione con identità)
-- p_expected_claim: l'identità che l'admin aveva davanti; se nel frattempo è cambiata l'approvazione viene rifiutata.
drop function public.admin_set_member_status(uuid, public.member_status);
create function public.admin_set_member_status(target uuid, new_status public.member_status, p_expected_claim uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role;
  v_claim uuid;
  v_name text;
  e public.roster_entries;
begin
  if not public.is_admin() then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;

  if target = auth.uid() then
    raise exception 'Non puoi cambiare il tuo stato' using errcode = '42501';
  end if;

  select app_role, claim_entry_id, btrim(full_name) into v_role, v_claim, v_name from public.profiles where id = target for update;
  if not found then
    raise exception 'Membro non trovato' using errcode = 'P0002';
  end if;
  if v_role = 'admin' then
    raise exception 'Non puoi cambiare lo stato di un admin' using errcode = '42501';
  end if;
  if new_status = 'active' then
    if v_claim is distinct from p_expected_claim then
      raise exception 'La richiesta di questo collega è cambiata: ricarica la pagina' using errcode = '40001';
    end if;
    if v_claim is null and v_name = '' then
      raise exception 'Questo profilo non ha un nome: impostalo con il pulsante Nome prima di approvare' using errcode = '22023';
    end if;
  end if;

  update public.profiles
  set status      = new_status,
      approved_at = case when new_status = 'active' then now() else approved_at end,
      approved_by = case when new_status = 'active' then auth.uid() else approved_by end
  where id = target;

  -- Approvazione con identità: il profilo prende nome, ruolo e piede del collega scelto.
  if new_status = 'active' and v_claim is not null then
    select * into e from public.roster_entries where id = v_claim for update;
    if not found or e.claimed_by is not null then
      raise exception 'Il nome scelto non è più disponibile: togli la richiesta e fallo scegliere di nuovo' using errcode = '22023';
    end if;
    update public.roster_entries set claimed_by = target, claimed_at = now() where id = e.id;
    update public.profiles
    set full_name = e.full_name,
        preferred_role = coalesce(e.preferred_role, preferred_role),
        foot = coalesce(e.foot, foot),
        claim_entry_id = null
    where id = target;
  elsif new_status in ('disabled', 'rejected') then
    update public.profiles set claim_entry_id = null where id = target;
  end if;

  if new_status in ('disabled', 'rejected') then
    perform private.free_future_seats(target);
  end if;
end;
$$;

-- Elenco membri per gli admin, con l'identità richiesta (cambia il tipo di ritorno: va ricreata).
drop function public.admin_list_members();
create function public.admin_list_members()
returns table (
  id uuid,
  email text,
  full_name text,
  avatar_url text,
  status public.member_status,
  app_role public.app_role,
  created_at timestamptz,
  claim_entry_id uuid,
  claim_name text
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
    select p.id, u.email::text, p.full_name, p.avatar_url, p.status, p.app_role, p.created_at,
           p.claim_entry_id, e.full_name
    from public.profiles p
    join auth.users u on u.id = p.id
    left join public.roster_entries e on e.id = p.claim_entry_id
    order by p.created_at desc;
end;
$$;

-- ---------------------------------------------------------------- profilo: il nome non si cambia da soli
-- Stessa firma di prima (i client non si rompono): se il nome inviato è diverso da quello registrato, errore.
create or replace function public.update_my_profile(
  p_full_name text,
  p_nickname text,
  p_preferred_role public.player_role,
  p_secondary_roles public.player_role[],
  p_foot public.preferred_foot
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_current text;
  v_nick text := nullif(btrim(coalesce(p_nickname, '')), '');
begin
  c := private.lock_active_caller();

  select btrim(full_name) into v_current from public.profiles where id = c.caller_id;
  -- Il nome si può impostare da soli solo se manca del tutto (account senza nome).
  if v_current <> '' and v_name is distinct from v_current then
    raise exception 'Nome e cognome li può cambiare solo un admin' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 100 then
    raise exception 'Il nome deve avere tra 2 e 100 caratteri' using errcode = '22023';
  end if;
  if v_nick is not null and char_length(v_nick) > 30 then
    raise exception 'Il nickname può avere al massimo 30 caratteri' using errcode = '22023';
  end if;
  if v_nick is not null and exists (
    select 1 from public.profiles where id <> c.caller_id and lower(btrim(nickname)) = lower(v_nick)
  ) then
    raise exception 'Il nickname "%" è già usato da un altro giocatore', v_nick using errcode = '23505';
  end if;

  begin
    update public.profiles
    set full_name = v_name,
        nickname = v_nick,
        preferred_role = p_preferred_role,
        secondary_roles = coalesce((
          select array_agg(distinct r order by r)
          from unnest(coalesce(p_secondary_roles, '{}')) as r
          where r is distinct from p_preferred_role
        ), '{}'),
        foot = p_foot
    where id = c.caller_id;
  exception when unique_violation then
    raise exception 'Il nickname "%" è già usato da un altro giocatore', v_nick using errcode = '23505';
  end;
end;
$$;

-- ---------------------------------------------------------------- permessi RPC
revoke execute on function public.get_free_roster() from public, anon;
revoke execute on function public.claim_roster_entry(uuid) from public, anon;
revoke execute on function public.cancel_roster_claim() from public, anon;
revoke execute on function public.admin_add_roster_entry(text, public.player_role, public.preferred_foot) from public, anon;
revoke execute on function public.admin_update_roster_entry(uuid, text, public.player_role, public.preferred_foot) from public, anon;
revoke execute on function public.admin_delete_roster_entry(uuid) from public, anon;
revoke execute on function public.admin_list_roster() from public, anon;
revoke execute on function public.admin_release_roster_entry(uuid, uuid) from public, anon;
revoke execute on function public.admin_set_member_status(uuid, public.member_status, uuid) from public, anon;
revoke execute on function public.admin_clear_claim(uuid) from public, anon;
revoke execute on function public.admin_set_member_name(uuid, text) from public, anon;
revoke execute on function public.admin_list_members() from public, anon;

grant execute on function public.get_free_roster() to authenticated;
grant execute on function public.claim_roster_entry(uuid) to authenticated;
grant execute on function public.cancel_roster_claim() to authenticated;
grant execute on function public.admin_add_roster_entry(text, public.player_role, public.preferred_foot) to authenticated;
grant execute on function public.admin_update_roster_entry(uuid, text, public.player_role, public.preferred_foot) to authenticated;
grant execute on function public.admin_delete_roster_entry(uuid) to authenticated;
grant execute on function public.admin_list_roster() to authenticated;
grant execute on function public.admin_release_roster_entry(uuid, uuid) to authenticated;
grant execute on function public.admin_set_member_status(uuid, public.member_status, uuid) to authenticated;
grant execute on function public.admin_clear_claim(uuid) to authenticated;
grant execute on function public.admin_set_member_name(uuid, text) to authenticated;
grant execute on function public.admin_list_members() to authenticated;
