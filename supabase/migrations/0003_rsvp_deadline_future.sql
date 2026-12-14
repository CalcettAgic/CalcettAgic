-- AGIC FOOTBALL CLUB - Step 1.1: la scadenza conferme non può essere nel passato.
-- In modifica il controllo vale solo se la scadenza cambia (es. si possono ancora cambiare le note).

create or replace function public.create_match(
  p_venue_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_rsvp_deadline timestamptz,
  p_players_per_team integer,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  v_id uuid;
begin
  c := private.lock_active_caller();
  perform private.check_match_fields(p_venue_id, p_starts_at, p_ends_at, p_rsvp_deadline);
  if p_rsvp_deadline <= now() then
    raise exception 'La scadenza conferme deve essere nel futuro' using errcode = '22023';
  end if;

  insert into public.matches (venue_id, starts_at, ends_at, rsvp_deadline, players_per_team, notes, created_by)
  values (p_venue_id, p_starts_at, p_ends_at, p_rsvp_deadline, p_players_per_team,
          nullif(btrim(coalesce(p_notes, '')), ''), c.caller_id)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.update_match(
  p_match_id uuid,
  p_venue_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_rsvp_deadline timestamptz,
  p_players_per_team integer,
  p_notes text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.matches;
  v_confirmed integer;
begin
  m := private.lock_managed_match(p_match_id);
  perform private.check_match_fields(p_venue_id, p_starts_at, p_ends_at, p_rsvp_deadline);
  if p_rsvp_deadline is distinct from m.rsvp_deadline and p_rsvp_deadline <= now() then
    raise exception 'La scadenza conferme deve essere nel futuro' using errcode = '22023';
  end if;

  v_confirmed := private.confirmed_count(p_match_id);
  if v_confirmed > 2 * p_players_per_team then
    raise exception 'Ci sono % confermati: sposta qualcuno in lista d''attesa prima di ridurre la modalità', v_confirmed
      using errcode = '22023';
  end if;

  update public.matches
  set venue_id = p_venue_id,
      starts_at = p_starts_at,
      ends_at = p_ends_at,
      rsvp_deadline = p_rsvp_deadline,
      players_per_team = p_players_per_team,
      notes = nullif(btrim(coalesce(p_notes, '')), ''),
      updated_at = now()
  where id = p_match_id;
end;
$$;
