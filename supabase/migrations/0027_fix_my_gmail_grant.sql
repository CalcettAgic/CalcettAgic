-- CalcettAgic - Step 5.11.1: correzione di my_gmail_grant (0026).
-- Era dichiarata "stable": PostgREST esegue le funzioni stable in una transazione di sola lettura, dove il blocco "for share" di
-- private.lock_active_caller non e' ammesso, e dal sito la chiamata falliva. Ora e' una funzione normale (volatile).

create or replace function public.my_gmail_grant()
returns jsonb
language plpgsql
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

revoke execute on function public.my_gmail_grant() from public, anon;
grant execute on function public.my_gmail_grant() to authenticated;
