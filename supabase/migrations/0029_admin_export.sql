-- CalcettAgic - Step 5.13: copia dei dati scaricabile da un admin ("Scarica una copia dei dati" nella pagina Admin).
-- Contiene tutto cio' che si puo' ricostruire a mano senza problemi di privacy: profili e elenco colleghi (senza email), partite, presenze,
-- squadre, marcatori, valutazioni e storico, highlights e reazioni, impostazioni. NON contiene i voti singoli, gli MVP votati e le risposte
-- "com'e' stata la partita" (restano segreti anche per gli admin), ne' le email dei colleghi, ne' i permessi Gmail.

create function public.admin_export_data()
returns jsonb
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

  return jsonb_build_object(
    'app', 'CalcettAgic',
    'exported_at', now(),
    'note', 'Copia dei dati senza voti singoli, MVP votati, risposte sulla partita, email e permessi Gmail.',
    'profiles', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from public.profiles t),
    'roster_entries', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from public.roster_entries t),
    'venues', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from public.venues t),
    'matches', (select coalesce(jsonb_agg(to_jsonb(t) order by t.starts_at), '[]'::jsonb) from public.matches t),
    'attendances', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.attendances t),
    'match_teams', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.match_teams t),
    'match_player_stats', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.match_player_stats t),
    'player_attributes', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.player_attributes t),
    'attribute_history', (select coalesce(jsonb_agg(to_jsonb(t) order by t.changed_at), '[]'::jsonb) from public.attribute_history t),
    'highlights', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at), '[]'::jsonb) from public.highlights t),
    'highlight_players', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.highlight_players t),
    'highlight_reactions', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.highlight_reactions t),
    'notification_settings', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.notification_settings t),
    'email_opt_out', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.email_opt_out t),
    'admin_acceptances', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.admin_acceptances t)
  );
end;
$$;

revoke execute on function public.admin_export_data() from public, anon;
grant execute on function public.admin_export_data() to authenticated;
