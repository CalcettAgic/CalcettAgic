-- CalcettAgic - Step 5.9: avvisi via email (nuova partita, risultato e votazioni aperte, promemoria per votare, partita chiusa).
-- Il database non invia email: avvisa una funzione di Supabase (Edge Function "notify") con una chiamata HTTP (pg_net); la funzione
-- chiede qui i destinatari e il testo e invia con Gmail. Se pg_net o la configurazione mancano, tutto questo non fa nulla e il resto
-- del sito funziona come prima: un avviso fallito non blocca mai la creazione di una partita o la chiusura delle votazioni.
--   * notification_settings: quali avvisi sono accesi; li accendono e spengono solo gli admin (di partenza sono spenti).
--   * email_opt_out: chi non vuole le email (di default le ricevono tutti); ognuno vede e cambia solo la propria riga.
--   * private.app_config: indirizzo della funzione e segreto condiviso (si inseriscono a mano, vedi supabase/email_setup.sql).
--   * private.notification_log: ogni avviso parte una sola volta per partita (nuova, risultato, promemoria, chiusa).

create table public.email_opt_out (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.email_opt_out enable row level security;
revoke all on public.email_opt_out from anon, authenticated;
grant select on public.email_opt_out to authenticated;
create policy email_opt_out_select on public.email_opt_out
  for select to authenticated using (profile_id = (select auth.uid()));

create table private.app_config (key text primary key, value text not null);
create table private.notification_log (
  match_id uuid not null references public.matches (id) on delete cascade,
  kind text not null check (kind in ('new_match', 'result_open', 'reminder', 'closed')),
  sent_at timestamptz not null default now(),
  primary key (match_id, kind)
);

-- Quali avvisi sono accesi: li decidono solo gli admin (di partenza sono tutti spenti).
create table public.notification_settings (
  kind text primary key check (kind in ('new_match', 'result_open', 'reminder', 'closed')),
  enabled boolean not null default false,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.notification_settings (kind) values ('new_match'), ('result_open'), ('reminder'), ('closed');
alter table public.notification_settings enable row level security;
revoke all on public.notification_settings from anon, authenticated;
grant select on public.notification_settings to authenticated;
create policy notification_settings_select on public.notification_settings
  for select to authenticated using ((select public.is_admin()));

create function public.admin_set_notification(p_kind text, p_enabled boolean)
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
  if p_enabled is null then
    raise exception 'Valore non valido' using errcode = '22023';
  end if;
  update public.notification_settings set enabled = p_enabled, updated_by = c.caller_id, updated_at = now() where kind = p_kind;
  if not found then
    raise exception 'Tipo di avviso non valido' using errcode = '22023';
  end if;
end;
$$;

-- ---------------------------------------------------------------- preferenza personale
create function public.set_email_notifications(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
begin
  c := private.lock_active_caller();
  if p_enabled is null then
    raise exception 'Valore non valido' using errcode = '22023';
  end if;
  if p_enabled then
    delete from public.email_opt_out where profile_id = c.caller_id;
  else
    insert into public.email_opt_out (profile_id) values (c.caller_id) on conflict do nothing;
  end if;
end;
$$;

-- ---------------------------------------------------------------- invio dell'avviso alla funzione
-- Mai un errore verso chi chiama: al massimo l'avviso non parte.
create function private.notify_event(p_kind text, p_match_id uuid, p_profile_id uuid default null)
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
  -- Gli avvisi li accendono gli admin; la prova (solo admin) parte sempre.
  if p_kind <> 'test' and not coalesce((select enabled from public.notification_settings where kind = p_kind), false) then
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

create function private.matches_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.notify_event('new_match', new.id);
  else
    if old.result_at is null and new.result_at is not null then
      perform private.notify_event('result_open', new.id);
    end if;
    if old.finalized_at is null and new.finalized_at is not null then
      perform private.notify_event('closed', new.id);
    end if;
  end if;
  return null;
end;
$$;

create trigger matches_notify_insert after insert on public.matches
  for each row execute function private.matches_notify();
create trigger matches_notify_update after update of result_at, finalized_at on public.matches
  for each row execute function private.matches_notify();

-- Promemoria: partite con le votazioni aperte e meno di 24 ore alla chiusura (le chiama pg_cron ogni ora).
create function private.send_due_reminders()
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
    select m.id from public.matches m
    where m.status = 'scheduled' and m.result_at is not null and m.finalized_at is null
      and m.ratings_close_at > now() and m.ratings_close_at <= now() + interval '24 hours'
      and not exists (select 1 from private.notification_log l where l.match_id = m.id and l.kind = 'reminder')
  loop
    if private.notify_event('reminder', r.id) then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------- dati per la funzione (solo service_role)
-- Segna l'avviso come inviato (una volta sola per partita) e restituisce partita e destinatari.
-- Le email dei colleghi escono solo da qui e solo verso la funzione.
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
begin
  if p_kind not in ('new_match', 'result_open', 'reminder', 'closed', 'test') then
    raise exception 'Tipo di avviso non valido' using errcode = '22023';
  end if;

  if p_kind <> 'test' then
    if not coalesce((select enabled from public.notification_settings where kind = p_kind), false) then
      return jsonb_build_object('skip', true, 'reason', 'avviso disattivato');
    end if;
    select * into m from public.matches where id = p_match_id;
    if not found then
      return jsonb_build_object('skip', true, 'reason', 'partita non trovata');
    end if;
    if m.status <> 'scheduled'
       or (p_kind = 'result_open' and m.result_at is null)
       or (p_kind = 'closed' and m.finalized_at is null)
       or (p_kind = 'reminder' and (m.result_at is null or m.finalized_at is not null or m.ratings_close_at <= now())) then
      return jsonb_build_object('skip', true, 'reason', 'avviso non più necessario');
    end if;
    -- Freno agli abusi: chiunque puo' creare partite, quindi al massimo 5 avvisi di nuova partita ogni 24 ore per tutto il gruppo.
    if p_kind = 'new_match'
       and (select count(*) from private.notification_log where kind = 'new_match' and sent_at > now() - interval '24 hours') >= 5 then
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

  return jsonb_build_object('skip', false, 'kind', p_kind, 'match', v_match, 'recipients', v_recipients);
end;
$$;

-- ---------------------------------------------------------------- email di prova (solo admin)
create function public.admin_send_test_email()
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
  if not private.notify_event('test', null, c.caller_id) then
    raise exception 'Le email non sono ancora configurate (vedi supabase/email_setup.sql)' using errcode = '22023';
  end if;
end;
$$;

-- ---------------------------------------------------------------- permessi
revoke execute on function public.set_email_notifications(boolean) from public, anon;
grant execute on function public.set_email_notifications(boolean) to authenticated;
revoke execute on function public.admin_set_notification(text, boolean) from public, anon;
grant execute on function public.admin_set_notification(text, boolean) to authenticated;
revoke execute on function public.admin_send_test_email() from public, anon;
grant execute on function public.admin_send_test_email() to authenticated;
revoke execute on function public.notification_payload(text, uuid, uuid) from public, anon, authenticated;
revoke execute on function private.notify_event(text, uuid, uuid) from public, anon, authenticated;
revoke execute on function private.send_due_reminders() from public, anon, authenticated;
revoke execute on function private.matches_notify() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.notification_payload(text, uuid, uuid) to service_role;
  end if;
end;
$$;
