-- Geräte-Limit pro Konto einstellbar (Nutzerentscheidung vom 13.12.2026).
-- Bisher galt für alle Konten fest 3. Admins legen den Wert jetzt je Konto fest (1 bis 10,
-- Standard 3). Admin-Konten bleiben unbegrenzt.

alter table public.profiles
  add column max_devices smallint not null default 3 check (max_devices between 1 and 10);
comment on column public.profiles.max_devices is 'Höchstzahl gleichzeitig angemeldeter Geräte; gilt nicht für Admins.';

grant update (max_devices) on public.profiles to authenticated;

-- Limit eines bestimmten Kontos.
create function public.device_limit_for(p_user_id uuid) returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.max_devices::integer from public.profiles p where p.id = p_user_id), 3)
$$;

-- Limit des angemeldeten Kontos (bisher fest 3).
create or replace function public.device_limit() returns integer
language sql stable security definer set search_path = ''
as $$ select public.device_limit_for(auth.uid()) $$;

-- Übersicht für Admins: Geräte je Konto mit dessen eigenem Limit.
create or replace function public.admin_activity()
returns table (user_id uuid, last_seen_at timestamptz, last_sign_in_at timestamptz, ever_signed_in boolean, devices integer, logins_7d integer)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.last_seen_at, u.last_sign_in_at, u.last_sign_in_at is not null,
    (select least(count(*), case when p.is_admin then count(*) else p.max_devices end)::integer
       from auth.sessions s where s.user_id = p.id),
    (select count(*)::integer from public.session_log l where l.user_id = p.id and l.first_seen > now() - interval '7 days')
  from public.profiles p
  join auth.users u on u.id = p.id
  where public.is_active_admin()
$$;

-- Geräteliste eines Kontos: „erlaubt“ richtet sich nach dem Limit dieses Kontos.
create or replace function public.admin_user_devices(p_user_id uuid)
returns table (session_id uuid, user_agent text, signed_in_at timestamptz, last_used_at timestamptz, allowed boolean)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.user_agent, s.created_at, coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at),
    (select p.is_admin from public.profiles p where p.id = p_user_id)
      or row_number() over (order by s.created_at desc) <= public.device_limit_for(p_user_id)
  from auth.sessions s
  where s.user_id = p_user_id and public.is_active_admin()
  order by s.created_at desc
$$;

-- Nur intern aus den Funktionen oben aufrufbar, nicht direkt über die API.
revoke execute on function public.device_limit_for(uuid) from public, anon, authenticated;
