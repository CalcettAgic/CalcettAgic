-- CalcettAgic - Step 5.10: presa visione dei poteri da parte degli admin.
-- Alla prima apertura da admin (e a ogni versione nuova delle regole) il sito mostra poteri, novità e responsabilita' e chiede di
-- accettare; qui resta scritto chi ha accettato quale versione e quando. Ognuno vede solo le proprie righe.

create table public.admin_acceptances (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  version integer not null check (version between 1 and 1000),
  accepted_at timestamptz not null default now(),
  primary key (profile_id, version)
);
alter table public.admin_acceptances enable row level security;
revoke all on public.admin_acceptances from anon, authenticated;
grant select on public.admin_acceptances to authenticated;
create policy admin_acceptances_select on public.admin_acceptances
  for select to authenticated using (profile_id = (select auth.uid()));

create function public.accept_admin_terms(p_version integer)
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
  if p_version is null or p_version not between 1 and 1000 then
    raise exception 'Versione non valida' using errcode = '22023';
  end if;
  insert into public.admin_acceptances (profile_id, version) values (c.caller_id, p_version) on conflict do nothing;
end;
$$;

revoke execute on function public.accept_admin_terms(integer) from public, anon;
grant execute on function public.accept_admin_terms(integer) to authenticated;
