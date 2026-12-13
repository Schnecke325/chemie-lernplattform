-- Gerätefreigaben und ungefährer Standort (Nutzerentscheidungen vom 13.12.2026).
--
-- Bisher galten die neuesten Anmeldungen bis zum Limit; ältere Geräte wurden verdrängt.
-- Jetzt behalten angemeldete Geräte ihren Platz. Ist das Limit voll, erhält ein weiteres Gerät
-- keine Daten, sondern stellt eine Anfrage, die ein Admin annimmt (Limit des Kontos +1) oder
-- ablehnt (Gerät wird abgemeldet). Admins bleiben unbegrenzt.
--
-- Standort: Für Konten mit dem Recht „Abiturarchiv“ (ohne Admins) zeigt die Benutzerverwaltung
-- Stadt/Region je Gerät. Nachgeschlagen wird die von Supabase Auth ohnehin gespeicherte IP der
-- Sitzung in einer eigenen Tabelle aus „DB-IP IP to City Lite“ (CC BY 4.0, nur DE/AT/CH).
-- Die IP verlässt Supabase nicht und wird weder angezeigt noch zusätzlich gespeichert; der
-- Standort wird bei jedem Aufruf neu ermittelt und nicht abgelegt.

-- Plätze: Sitzungen, die Daten erhalten dürfen.
create table public.device_slots (
  session_id uuid primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  granted_at timestamptz not null default now()
);
alter table public.device_slots enable row level security;
revoke all on public.device_slots from anon, authenticated;

-- Anfragen weiterer Geräte; abgelehnte bleiben 30 Tage, damit das Gerät den Grund erfährt.
create table public.device_requests (
  session_id uuid primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  requested_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'rejected')),
  decided_at timestamptz
);
alter table public.device_requests enable row level security;
revoke all on public.device_requests from anon, authenticated;

-- Bisher erlaubte Sitzungen übernehmen (die neuesten bis zum Limit), damit niemand abgemeldet wird.
insert into public.device_slots (session_id, user_id)
select s.id, s.user_id
from (
  select k.id, k.user_id, row_number() over (partition by k.user_id order by k.created_at desc) as n
  from auth.sessions k
) s
join public.profiles p on p.id = s.user_id
where not p.is_admin and s.n <= p.max_devices;

-- Geo-Tabelle (Import siehe supabase/EINRICHTUNG.md, erzeugt mit scripts/build-geo-table.mjs).
create table public.geo_ranges (
  ip_start inet primary key,
  ip_end inet not null,
  country text not null,
  region text,
  city text
);
alter table public.geo_ranges enable row level security;
revoke all on public.geo_ranges from anon, authenticated;

-- „Stadt, Region, Land“ zu einer IP, sonst null.
create function public.geo_label(p_ip inet) returns text
language sql stable security definer set search_path = ''
as $$
  select concat_ws(', ', nullif(g.city, ''), nullif(nullif(g.region, ''), g.city), g.country)
  from (select r.* from public.geo_ranges r where r.ip_start <= p_ip order by r.ip_start desc limit 1) g
  where g.ip_end >= p_ip and family(g.ip_start) = family(p_ip)
$$;

-- Standort nur für Konten mit Archiv-Recht (ohne Admins), sonst null.
create function public.device_location(p_user_id uuid, p_ip inet) returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when not exists (select 1 from public.profiles p where p.id = p_user_id and p.can_view_archive and not p.is_admin) then null
    when p_ip is null then 'unbekannt'
    when not exists (select 1 from public.geo_ranges) then 'Standortdaten nicht eingerichtet'
    else coalesce(public.geo_label(p_ip), 'außerhalb von DE/AT/CH oder unbekannt')
  end
$$;

-- Erlaubt ist eine Sitzung mit Platz; Admins sind unbegrenzt.
create or replace function public.session_allowed() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false)
    or exists (
      select 1 from public.device_slots d
      where d.session_id = (auth.jwt() ->> 'session_id')::uuid and d.user_id = auth.uid()
    )
$$;

-- Herzschlag: Aktivität vermerken und das Gerät bei Bedarf anmelden.
-- Ergebnis: 'ok', 'pending' (wartet auf Freigabe), 'rejected' (Anfrage abgelehnt),
-- 'replaced' (Gerät wurde abgemeldet) oder 'inactive' (Zugang abgelaufen).
create or replace function public.heartbeat() returns text
language plpgsql security definer set search_path = ''
as $$
declare
  me public.profiles;
  sid uuid := (auth.jwt() ->> 'session_id')::uuid;
  used integer;
begin
  -- Sperre auf dem Profil, damit zwei gleichzeitig angemeldete Geräte nicht beide den letzten Platz erhalten.
  select * into me from public.profiles where id = auth.uid() for update;
  if me.id is null or not (me.valid_until is null or me.valid_until >= public.today_berlin()) then
    return 'inactive';
  end if;

  insert into public.session_log (session_id, user_id) values (sid, me.id) on conflict (session_id) do nothing;
  delete from public.session_log where first_seen < now() - interval '30 days';
  delete from public.device_requests where status = 'rejected' and decided_at < now() - interval '30 days';

  if not me.is_admin then
    if exists (select 1 from public.device_requests r where r.session_id = sid and r.status = 'rejected') then
      return 'rejected';
    end if;
    if not exists (select 1 from auth.sessions s where s.id = sid) then
      return 'replaced';
    end if;
    if not exists (select 1 from public.device_slots d where d.session_id = sid) then
      -- Plätze und Anfragen abgemeldeter Geräte freigeben
      delete from public.device_slots d
      where d.user_id = me.id and not exists (select 1 from auth.sessions s where s.id = d.session_id);
      delete from public.device_requests r
      where r.user_id = me.id and r.status = 'pending' and not exists (select 1 from auth.sessions s where s.id = r.session_id);
      select count(*) into used from public.device_slots d where d.user_id = me.id;
      if used >= me.max_devices then
        insert into public.device_requests (session_id, user_id) values (sid, me.id) on conflict (session_id) do nothing;
        return 'pending';
      end if;
      insert into public.device_slots (session_id, user_id) values (sid, me.id);
      delete from public.device_requests where session_id = sid;
    end if;
  end if;

  update public.profiles set last_seen_at = now() where id = me.id;
  return 'ok';
end
$$;

-- Übersicht für Admins: Geräte = Sitzungen mit Platz (Admins: alle Sitzungen).
create or replace function public.admin_activity()
returns table (user_id uuid, last_seen_at timestamptz, last_sign_in_at timestamptz, ever_signed_in boolean, devices integer, logins_7d integer)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.last_seen_at, u.last_sign_in_at, u.last_sign_in_at is not null,
    case when p.is_admin
      then (select count(*)::integer from auth.sessions s where s.user_id = p.id)
      else (select count(*)::integer from public.device_slots d join auth.sessions s on s.id = d.session_id where d.user_id = p.id)
    end,
    (select count(*)::integer from public.session_log l where l.user_id = p.id and l.first_seen > now() - interval '7 days')
  from public.profiles p
  join auth.users u on u.id = p.id
  where public.is_active_admin()
$$;

-- Geräteliste eines Kontos mit Freigabestatus und ungefährem Standort (ohne IP-Adresse).
drop function public.admin_user_devices(uuid);
create function public.admin_user_devices(p_user_id uuid)
returns table (session_id uuid, user_agent text, signed_in_at timestamptz, last_used_at timestamptz, allowed boolean, pending boolean, location text)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.user_agent, s.created_at, coalesce(s.refreshed_at::timestamptz, s.updated_at, s.created_at),
    coalesce((select p.is_admin from public.profiles p where p.id = p_user_id), false)
      or exists (select 1 from public.device_slots d where d.session_id = s.id),
    exists (select 1 from public.device_requests r where r.session_id = s.id and r.status = 'pending'),
    public.device_location(p_user_id, s.ip::inet)
  from auth.sessions s
  where s.user_id = p_user_id and public.is_active_admin()
  order by s.created_at desc
$$;

-- Offene Anfragen aller Konten.
create function public.admin_device_requests()
returns table (session_id uuid, user_id uuid, user_agent text, requested_at timestamptz, location text)
language sql stable security definer set search_path = ''
as $$
  select r.session_id, r.user_id, s.user_agent, r.requested_at, public.device_location(r.user_id, s.ip::inet)
  from public.device_requests r
  join auth.sessions s on s.id = r.session_id
  where r.status = 'pending' and public.is_active_admin()
  order by r.requested_at
$$;

-- Anfrage annehmen (Limit +1, höchstens 10) oder ablehnen (Gerät wird abgemeldet).
-- Ergebnis: 'approved', 'rejected', 'limit' (Konto hat schon 10 Geräte) oder 'missing' (Gerät nicht mehr angemeldet).
create function public.admin_decide_device_request(p_session_id uuid, p_approve boolean) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  req public.device_requests;
  me public.profiles;
  used integer;
begin
  if not public.is_active_admin() then raise exception 'Keine Admin-Berechtigung.'; end if;
  select * into req from public.device_requests where session_id = p_session_id and status = 'pending';
  if req.session_id is null then return 'missing'; end if;
  if not exists (select 1 from auth.sessions s where s.id = p_session_id) then
    delete from public.device_requests where session_id = p_session_id;
    return 'missing';
  end if;

  if not p_approve then
    update public.device_requests set status = 'rejected', decided_at = now() where session_id = p_session_id;
    delete from auth.sessions where id = p_session_id;
    return 'rejected';
  end if;

  select * into me from public.profiles where id = req.user_id for update;
  delete from public.device_slots d
  where d.user_id = me.id and not exists (select 1 from auth.sessions s where s.id = d.session_id);
  select count(*) into used from public.device_slots d where d.user_id = me.id;
  -- Ist inzwischen ein Platz frei geworden, bleibt das Limit gleich.
  if used >= me.max_devices then
    if me.max_devices >= 10 then return 'limit'; end if;
    update public.profiles set max_devices = max_devices + 1 where id = me.id;
  end if;
  insert into public.device_slots (session_id, user_id) values (p_session_id, me.id) on conflict (session_id) do nothing;
  delete from public.device_requests where session_id = p_session_id;
  return 'approved';
end
$$;

-- Ein einzelnes Gerät abmelden; sein Platz wird frei.
create function public.admin_sign_out_device(p_session_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_active_admin() then raise exception 'Keine Admin-Berechtigung.'; end if;
  delete from public.device_slots where session_id = p_session_id;
  delete from public.device_requests where session_id = p_session_id;
  delete from auth.sessions where id = p_session_id;
end
$$;

-- Alle Geräte eines Kontos abmelden (jetzt samt Plätzen und Anfragen).
create or replace function public.admin_sign_out_all(p_user_id uuid) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  removed integer;
begin
  if not public.is_active_admin() then raise exception 'Keine Admin-Berechtigung.'; end if;
  delete from public.device_slots where user_id = p_user_id;
  delete from public.device_requests where user_id = p_user_id;
  delete from auth.sessions where user_id = p_user_id;
  get diagnostics removed = row_count;
  return removed;
end
$$;

revoke execute on function public.geo_label(inet) from public, anon, authenticated;
revoke execute on function public.device_location(uuid, inet) from public, anon, authenticated;
revoke execute on function public.admin_user_devices(uuid) from public, anon;
revoke execute on function public.admin_device_requests() from public, anon;
revoke execute on function public.admin_decide_device_request(uuid, boolean) from public, anon;
revoke execute on function public.admin_sign_out_device(uuid) from public, anon;
grant execute on function public.admin_user_devices(uuid) to authenticated;
grant execute on function public.admin_device_requests() to authenticated;
grant execute on function public.admin_decide_device_request(uuid, boolean) to authenticated;
grant execute on function public.admin_sign_out_device(uuid) to authenticated;
