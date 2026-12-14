-- AGIC FOOTBALL CLUB - Step 5: highlights (video di gol, giocate e parate).
-- I video NON stanno sul sito: restano su Google Drive. Qui si salva solo l'ID del file (estratto da un link di Drive) e chi compare.
-- Aggiungono, modificano ed eliminano solo gli admin (RPC). Tutti i membri attivi li vedono.
-- Ogni partita puo' avere anche il link alla cartella Drive con la registrazione completa.

create type public.highlight_kind as enum ('goal', 'play', 'save');

create table public.highlights (
  id            uuid primary key default gen_random_uuid(),
  kind          public.highlight_kind not null,
  title         text not null check (char_length(btrim(title)) between 2 and 100),
  drive_file_id text not null check (drive_file_id ~ '^[A-Za-z0-9_-]{10,100}$'),
  match_id      uuid references public.matches (id) on delete set null,
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now()
);
create index highlights_created_idx on public.highlights (created_at desc);
create index highlights_match_idx on public.highlights (match_id);

create table public.highlight_players (
  highlight_id uuid not null references public.highlights (id) on delete cascade,
  player_id    uuid not null references public.profiles (id) on delete cascade,
  primary key (highlight_id, player_id)
);
create index highlight_players_player_idx on public.highlight_players (player_id);

alter table public.matches
  add column video_folder_id text check (video_folder_id is null or video_folder_id ~ '^[A-Za-z0-9_-]{10,100}$');

-- ---------------------------------------------------------------- RLS: sola lettura per membri attivi
alter table public.highlights enable row level security;
alter table public.highlight_players enable row level security;

revoke all on public.highlights, public.highlight_players from anon, authenticated;
grant select on public.highlights, public.highlight_players to authenticated;

create policy highlights_select on public.highlights
  for select to authenticated using ((select public.is_active_member()));
create policy highlight_players_select on public.highlight_players
  for select to authenticated using ((select public.is_active_member()));

-- ---------------------------------------------------------------- link di Google Drive -> ID
-- Accetta solo link https://drive.google.com (file: /file/d/ID, /open?id=ID; cartella: /drive/folders/ID), anche con /a/dominio/ e /u/N/.
-- Restituisce null per qualsiasi altro indirizzo: nessun altro dominio puo' finire nel sito.
create function private.drive_id(p_url text, p_kind text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := btrim(coalesce(p_url, ''));
  m text[];
begin
  if char_length(v) > 500 then
    return null;
  end if;
  if p_kind = 'file' then
    -- /file/d/ID, /file/u/0/d/ID (con eventuale /a/dominio/) e /open?...id=ID con id in qualsiasi posizione.
    m := regexp_match(v, '^https://drive\.google\.com/(?:a/[A-Za-z0-9.-]+/)?file/(?:u/[0-9]{1,2}/)?d/([A-Za-z0-9_-]{10,100})(?:[/?#].*)?$');
    if m is null then
      m := regexp_match(v, '^https://drive\.google\.com/open\?(?:[^#]*&)?id=([A-Za-z0-9_-]{10,100})(?:[&#].*)?$');
    end if;
  else
    m := regexp_match(v, '^https://drive\.google\.com/(?:a/[A-Za-z0-9.-]+/)?drive/(?:u/[0-9]{1,2}/)?folders/([A-Za-z0-9_-]{10,100})(?:[/?#].*)?$');
  end if;
  return m[1];
end;
$$;

revoke all on function private.drive_id(text, text) from public, anon, authenticated;

-- Controlli comuni di aggiunta e modifica. Restituisce l'ID del file.
create function private.check_highlight(p_title text, p_url text, p_match_id uuid, p_player_ids uuid[])
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_file text;
  v_ids uuid[] := coalesce(p_player_ids, '{}');
begin
  if char_length(btrim(coalesce(p_title, ''))) not between 2 and 100 then
    raise exception 'Il titolo deve avere tra 2 e 100 caratteri' using errcode = '22023';
  end if;
  v_file := private.drive_id(p_url, 'file');
  if v_file is null then
    raise exception 'Incolla il link di un file di Google Drive (Condividi, poi Copia link)' using errcode = '22023';
  end if;
  if cardinality(v_ids) > 12 then
    raise exception 'Al massimo 12 giocatori per highlight' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(v_ids) as x) <> cardinality(v_ids) then
    raise exception 'Un giocatore compare più volte' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(v_ids) as x
    where not exists (select 1 from public.profiles pr where pr.id = x and pr.status = 'active')
  ) then
    raise exception 'Giocatore non valido o non attivo' using errcode = '22023';
  end if;
  if p_match_id is not null and not exists (select 1 from public.matches where id = p_match_id) then
    raise exception 'Partita non trovata' using errcode = 'P0002';
  end if;
  if cardinality(v_ids) = 0 and p_match_id is null then
    raise exception 'Indica almeno un giocatore o una partita' using errcode = '22023';
  end if;
  return v_file;
end;
$$;

revoke all on function private.check_highlight(text, text, uuid, uuid[]) from public, anon, authenticated;

-- ---------------------------------------------------------------- RPC (solo admin)
create function public.admin_add_highlight(
  p_kind public.highlight_kind, p_title text, p_url text, p_match_id uuid, p_player_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_file text;
  v_id uuid;
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  v_file := private.check_highlight(p_title, p_url, p_match_id, p_player_ids);

  insert into public.highlights (kind, title, drive_file_id, match_id, created_by)
  values (p_kind, btrim(p_title), v_file, p_match_id, c.caller_id)
  returning id into v_id;
  insert into public.highlight_players (highlight_id, player_id)
  select v_id, x from unnest(coalesce(p_player_ids, '{}')) as x;
  return v_id;
end;
$$;

create function public.admin_update_highlight(
  p_id uuid, p_kind public.highlight_kind, p_title text, p_url text, p_match_id uuid, p_player_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_file text;
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  perform 1 from public.highlights where id = p_id for update;
  if not found then
    raise exception 'Highlight non trovato' using errcode = 'P0002';
  end if;
  v_file := private.check_highlight(p_title, p_url, p_match_id, p_player_ids);

  update public.highlights
  set kind = p_kind, title = btrim(p_title), drive_file_id = v_file, match_id = p_match_id
  where id = p_id;
  delete from public.highlight_players where highlight_id = p_id;
  insert into public.highlight_players (highlight_id, player_id)
  select p_id, x from unnest(coalesce(p_player_ids, '{}')) as x;
end;
$$;

create function public.admin_delete_highlight(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  delete from public.highlights where id = p_id;
  if not found then
    raise exception 'Highlight non trovato' using errcode = 'P0002';
  end if;
end;
$$;

-- Link alla cartella Drive con la registrazione completa della partita (vuoto = rimuovi).
create function public.admin_set_match_video(p_match_id uuid, p_url text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_folder text;
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  if btrim(coalesce(p_url, '')) <> '' then
    v_folder := private.drive_id(p_url, 'folder');
    if v_folder is null then
      raise exception 'Incolla il link di una cartella di Google Drive (Condividi, poi Copia link)' using errcode = '22023';
    end if;
  end if;
  update public.matches set video_folder_id = v_folder, updated_at = now() where id = p_match_id;
  if not found then
    raise exception 'Partita non trovata' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.admin_add_highlight(public.highlight_kind, text, text, uuid, uuid[]) from public, anon;
revoke execute on function public.admin_update_highlight(uuid, public.highlight_kind, text, text, uuid, uuid[]) from public, anon;
revoke execute on function public.admin_delete_highlight(uuid) from public, anon;
revoke execute on function public.admin_set_match_video(uuid, text) from public, anon;

grant execute on function public.admin_add_highlight(public.highlight_kind, text, text, uuid, uuid[]) to authenticated;
grant execute on function public.admin_update_highlight(uuid, public.highlight_kind, text, text, uuid, uuid[]) to authenticated;
grant execute on function public.admin_delete_highlight(uuid) to authenticated;
grant execute on function public.admin_set_match_video(uuid, text) to authenticated;
