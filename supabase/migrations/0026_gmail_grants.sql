-- CalcettAgic - Step 5.11: le email partono dal Gmail degli admin (al posto di un account unico).
-- Ogni admin collega il proprio Gmail (permesso "invia email a nome mio"); il permesso e' conservato cifrato in private.gmail_grants,
-- leggibile solo dalla funzione del server (service_role). Quando scade, un banner chiede di rinnovarlo.
--   * Nuova partita: NON parte da sola, la manda a mano un admin (admin_request_notification).
--   * Risultato e votazioni aperte, promemoria, partita chiusa: partono da soli dal Gmail di chi ha creato la partita (se e' un admin
--     con permesso valido), da chi ha chiuso le votazioni in anticipo, altrimenti dal primo admin con un permesso valido.
--   * Se nessuno puo' inviare, l'avviso non si perde: un controllo orario (pg_cron) lo riprova per 3 giorni.
-- Sostituisce le parti della 0024 legate a un invio automatico della "nuova partita" e a un unico account.

-- ---------------------------------------------------------------- permessi Gmail (solo server)
create table private.gmail_grants (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  email text not null check (char_length(email) between 3 and 320),
  token_cipher text not null check (char_length(token_cipher) between 20 and 4000),
  status text not null default 'ok' check (status in ('ok', 'expired')),
  granted_at timestamptz not null default now(),
  last_ok_at timestamptz
);

-- Da chi deve partire un avviso, quando non e' chi ha creato la partita (es. chi chiude le votazioni in anticipo).
create table private.sender_hints (
  match_id uuid not null references public.matches (id) on delete cascade,
  kind text not null check (kind in ('new_match', 'result_open', 'reminder', 'closed')),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  primary key (match_id, kind)
);

-- ---------------------------------------------------------------- stato del mio permesso (per il banner)
create function public.my_gmail_grant()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c record;
  g private.gmail_grants;
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    return jsonb_build_object('status', 'none');
  end if;
  select * into g from private.gmail_grants where profile_id = c.caller_id;
  if not found then
    return jsonb_build_object('status', 'none');
  end if;
  return jsonb_build_object('status', g.status, 'email', g.email, 'granted_at', g.granted_at);
end;
$$;

-- ---------------------------------------------------------------- funzioni solo per il server (service_role)
create function public.store_gmail_grant(p_profile uuid, p_email text, p_cipher text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles where id = p_profile and status = 'active' and app_role = 'admin') then
    raise exception 'Solo un admin attivo può collegare il Gmail' using errcode = '42501';
  end if;
  insert into private.gmail_grants (profile_id, email, token_cipher, status, granted_at, last_ok_at)
  values (p_profile, p_email, p_cipher, 'ok', now(), now())
  on conflict (profile_id) do update set
    email = excluded.email, token_cipher = excluded.token_cipher, status = 'ok', granted_at = now(), last_ok_at = now();
end;
$$;

create function public.gmail_grants_for(p_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'profile_id', g.profile_id, 'email', g.email, 'cipher', g.token_cipher,
           'name', coalesce(nullif(btrim(p.nickname), ''), split_part(p.full_name, ' ', 1)))), '[]'::jsonb)
  from private.gmail_grants g
  join public.profiles p on p.id = g.profile_id and p.status = 'active' and p.app_role = 'admin'
  where g.profile_id = any (p_ids) and g.status = 'ok';
$$;

create function public.mark_gmail_grant(p_profile uuid, p_ok boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.gmail_grants
  set status = case when p_ok then 'ok' else 'expired' end,
      last_ok_at = case when p_ok then now() else last_ok_at end
  where profile_id = p_profile;
$$;

-- Rimette l'avviso tra quelli da inviare (la funzione non e' riuscita a spedirlo): il controllo orario lo riprova.
create function public.release_notification(p_kind text, p_match_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.notification_log where match_id = p_match_id and kind = p_kind;
$$;

-- ---------------------------------------------------------------- chiamata alla funzione
-- Come nella 0024, ma con p_force: la richiesta manuale di un admin non dipende dagli interruttori degli avvisi automatici.
drop function private.notify_event(text, uuid, uuid);
create function private.notify_event(p_kind text, p_match_id uuid, p_profile_id uuid default null, p_force boolean default false)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select value into v_url from private.app_config where key = 'notify_url';
  select value into v_secret from private.app_config where key = 'notify_secret';
  if v_url is null or v_secret is null or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    return false;
  end if;
  if not p_force and p_kind <> 'test'
     and not coalesce((select enabled from public.notification_settings where kind = p_kind), false) then
    return false;
  end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('kind', p_kind, 'match_id', p_match_id, 'profile_id', p_profile_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-notify-secret', v_secret));
  return true;
exception when others then
  return false;
end;
$$;

-- La nuova partita non parte piu' da sola: la manda un admin.
drop trigger matches_notify_insert on public.matches;
create or replace function private.matches_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.result_at is null and new.result_at is not null then
    perform private.notify_event('result_open', new.id);
  end if;
  if old.finalized_at is null and new.finalized_at is not null then
    perform private.notify_event('closed', new.id);
  end if;
  return null;
end;
$$;

-- Controllo orario (pg_cron): promemoria, e nuovo tentativo per gli avvisi che non sono potuti partire (ultimi 3 giorni).
drop function private.send_due_reminders();
create function private.send_pending_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    select m.id, k.kind
    from public.matches m
    cross join (values ('result_open'), ('reminder'), ('closed')) as k (kind)
    where m.status = 'scheduled'
      and not exists (select 1 from private.notification_log l where l.match_id = m.id and l.kind = k.kind)
      and case k.kind
        when 'result_open' then m.result_at is not null and m.finalized_at is null and m.result_at > now() - interval '3 days'
        when 'closed' then m.finalized_at is not null and m.finalized_at > now() - interval '3 days'
        else m.result_at is not null and m.finalized_at is null
             and m.ratings_close_at > now() and m.ratings_close_at <= now() + interval '24 hours'
      end
  loop
    if private.notify_event(r.kind, r.id) then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------- dati per la funzione: ora con i possibili mittenti
drop function public.notification_payload(text, uuid, uuid);
create function public.notification_payload(p_kind text, p_match_id uuid default null, p_profile_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.matches;
  v_claimed integer;
  v_match jsonb := null;
  v_recipients jsonb;
  v_preferred uuid;
  v_senders jsonb;
begin
  if p_kind not in ('new_match', 'result_open', 'reminder', 'closed', 'test') then
    raise exception 'Tipo di avviso non valido' using errcode = '22023';
  end if;

  if p_kind <> 'test' then
    select * into m from public.matches where id = p_match_id;
    if not found then
      return jsonb_build_object('skip', true, 'reason', 'partita non trovata');
    end if;
    if m.status <> 'scheduled'
       or (p_kind = 'result_open' and (m.result_at is null or m.finalized_at is not null))
       or (p_kind = 'closed' and m.finalized_at is null)
       or (p_kind = 'reminder' and (m.result_at is null or m.finalized_at is not null or m.ratings_close_at <= now())) then
      return jsonb_build_object('skip', true, 'reason', 'avviso non più necessario');
    end if;
    -- Gli avvisi automatici li accendono gli admin; la nuova partita e' sempre una richiesta manuale (notify_event con p_force).
    if p_kind <> 'new_match' and not coalesce((select enabled from public.notification_settings where kind = p_kind), false) then
      return jsonb_build_object('skip', true, 'reason', 'avviso disattivato');
    end if;
  end if;

  -- Mittente preferito: chi ha chiesto l'invio (prova, nuova partita), chi ha chiuso in anticipo, altrimenti chi ha creato la partita.
  v_preferred := case
    when p_kind = 'test' then p_profile_id
    else coalesce((select h.profile_id from private.sender_hints h where h.match_id = m.id and h.kind = p_kind), m.created_by)
  end;
  select coalesce(jsonb_agg(g.profile_id order by (g.profile_id = v_preferred) desc, g.granted_at), '[]'::jsonb)
  into v_senders
  from private.gmail_grants g
  join public.profiles p on p.id = g.profile_id and p.status = 'active' and p.app_role = 'admin'
  where g.status = 'ok' and (p_kind <> 'test' or g.profile_id = p_profile_id);
  -- Senza nessun admin con permesso valido non si segna nulla come inviato: il controllo orario riprovera'.
  if jsonb_array_length(v_senders) = 0 then
    return jsonb_build_object('skip', true, 'reason', 'nessun admin con il Gmail collegato', 'no_sender', true);
  end if;

  if p_kind <> 'test' then
    if p_kind = 'new_match' and (select count(*) from private.notification_log where kind = 'new_match' and sent_at > now() - interval '24 hours') >= 5 then
      return jsonb_build_object('skip', true, 'reason', 'troppi avvisi di nuove partite nelle ultime 24 ore');
    end if;
    insert into private.notification_log (match_id, kind) values (m.id, p_kind) on conflict do nothing;
    get diagnostics v_claimed = row_count;
    if v_claimed = 0 then
      return jsonb_build_object('skip', true, 'reason', 'già inviato');
    end if;

    select jsonb_build_object(
      'id', m.id, 'starts_at', m.starts_at, 'rsvp_deadline', m.rsvp_deadline, 'players_per_team', m.players_per_team,
      'venue', v.name, 'address', v.address, 'score_a', m.score_a, 'score_b', m.score_b,
      'ratings_close_at', m.ratings_close_at, 'match_quality', m.match_quality,
      'mvp', (select coalesce(nullif(btrim(p.nickname), ''), split_part(p.full_name, ' ', 1)) from public.profiles p where p.id = m.mvp_id),
      'voters', (select count(distinct rater_id) from public.ratings where match_id = m.id),
      'roster', (select count(*) from public.match_teams where match_id = m.id))
    into v_match
    from public.venues v where v.id = m.venue_id;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'email', u.email,
           'name', coalesce(nullif(btrim(p.nickname), ''), split_part(p.full_name, ' ', 1)))), '[]'::jsonb)
  into v_recipients
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.status = 'active' and u.email is not null
    and (p_kind = 'test' or not exists (select 1 from public.email_opt_out o where o.profile_id = p.id))
    and case p_kind
      when 'test' then p.id = p_profile_id
      when 'new_match' then p.id is distinct from m.created_by
      when 'result_open' then exists (select 1 from public.match_teams t where t.match_id = m.id and t.player_id = p.id)
      when 'reminder' then exists (select 1 from public.match_teams t where t.match_id = m.id and t.player_id = p.id)
        and not exists (select 1 from public.ratings x where x.match_id = m.id and x.rater_id = p.id)
      else true
    end;

  return jsonb_build_object('skip', false, 'kind', p_kind, 'match', v_match, 'recipients', v_recipients, 'senders', v_senders);
end;
$$;

-- ---------------------------------------------------------------- email di prova e nuova partita (solo admin)
create or replace function public.admin_send_test_email()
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
  if not exists (select 1 from private.gmail_grants where profile_id = c.caller_id and status = 'ok') then
    raise exception 'Collega prima il tuo Gmail (pagina Admin)' using errcode = '22023';
  end if;
  if not private.notify_event('test', null, c.caller_id, true) then
    raise exception 'Le email non sono ancora configurate (vedi supabase/email_setup.sql)' using errcode = '22023';
  end if;
end;
$$;

-- La nuova partita la manda a mano un admin, dal proprio Gmail.
create function public.admin_request_notification(p_kind text, p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  m public.matches;
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  if p_kind <> 'new_match' then
    raise exception 'Tipo di avviso non valido' using errcode = '22023';
  end if;
  m := private.lock_match(p_match_id);
  if m.status <> 'scheduled' or m.starts_at <= now() then
    raise exception 'La partita non è più in programma' using errcode = '22023';
  end if;
  if exists (select 1 from private.notification_log where match_id = m.id and kind = p_kind) then
    raise exception 'L''email di questa partita è già stata inviata' using errcode = '22023';
  end if;
  if not exists (select 1 from private.gmail_grants where profile_id = c.caller_id and status = 'ok') then
    raise exception 'Collega prima il tuo Gmail (pagina Admin)' using errcode = '22023';
  end if;
  insert into private.sender_hints (match_id, kind, profile_id) values (m.id, p_kind, c.caller_id)
  on conflict (match_id, kind) do update set profile_id = excluded.profile_id;
  if not private.notify_event(p_kind, m.id, c.caller_id, true) then
    raise exception 'Le email non sono ancora configurate (vedi supabase/email_setup.sql)' using errcode = '22023';
  end if;
end;
$$;

-- Chiusura anticipata: l'email di chiusura parte dal Gmail di chi ha chiuso. (Resto come nella 0020.)
create or replace function public.admin_close_voting(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  m public.matches;
begin
  c := private.lock_active_caller();
  if not c.caller_is_admin then
    raise exception 'Operazione riservata agli admin' using errcode = '42501';
  end if;
  m := private.lock_match(p_match_id);
  if m.finalized_at is not null then
    raise exception 'Le votazioni sono già chiuse' using errcode = '22023';
  end if;
  if m.result_at is null then
    raise exception 'Inserisci prima il risultato della partita' using errcode = '22023';
  end if;

  insert into private.sender_hints (match_id, kind, profile_id) values (m.id, 'closed', c.caller_id)
  on conflict (match_id, kind) do update set profile_id = excluded.profile_id;
  -- Se la scadenza e' gia' passata si lascia com'e'; poi si chiude la partita come allo scadere delle 48 ore.
  update public.matches set ratings_close_at = now(), updated_at = now() where id = p_match_id and ratings_close_at > now();
  perform public.finalize_match(p_match_id);
end;
$$;

-- ---------------------------------------------------------------- permessi
revoke execute on function public.my_gmail_grant() from public, anon;
grant execute on function public.my_gmail_grant() to authenticated;
revoke execute on function public.admin_request_notification(text, uuid) from public, anon;
grant execute on function public.admin_request_notification(text, uuid) to authenticated;
revoke execute on function public.store_gmail_grant(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.gmail_grants_for(uuid[]) from public, anon, authenticated;
revoke execute on function public.mark_gmail_grant(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.release_notification(text, uuid) from public, anon, authenticated;
revoke execute on function public.notification_payload(text, uuid, uuid) from public, anon, authenticated;
revoke execute on function private.notify_event(text, uuid, uuid, boolean) from public, anon, authenticated;
revoke execute on function private.send_pending_notifications() from public, anon, authenticated;
revoke execute on function public.admin_send_test_email() from public, anon;
grant execute on function public.admin_send_test_email() to authenticated;
revoke execute on function public.admin_close_voting(uuid) from public, anon;
grant execute on function public.admin_close_voting(uuid) to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.notification_payload(text, uuid, uuid) to service_role;
    grant execute on function public.store_gmail_grant(uuid, text, text) to service_role;
    grant execute on function public.gmail_grants_for(uuid[]) to service_role;
    grant execute on function public.mark_gmail_grant(uuid, boolean) to service_role;
    grant execute on function public.release_notification(text, uuid) to service_role;
  end if;
end;
$$;
