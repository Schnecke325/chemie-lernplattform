-- Ungefährer Standort für alle Konten (Nutzerentscheidung vom 14.12.2026).
--
-- Bisher sahen Admins den Standort nur bei Konten mit dem Recht „Abiturarchiv“ (ohne Admins).
-- Jetzt gilt er für jedes Konto, damit sich schon vor der Vergabe des Archiv-Rechts erkennen
-- lässt, ob ein Zugang bereits weitergegeben wurde. Ermittlung wie bisher: IP der Sitzung aus
-- auth.sessions gegen die eigene Tabelle geo_ranges, ohne Übermittlung und ohne Speicherung.
-- Der Parameter p_user_id bleibt, damit die aufrufenden Funktionen unverändert bleiben.

create or replace function public.device_location(p_user_id uuid, p_ip inet) returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when p_ip is null then 'unbekannt'
    when not exists (select 1 from public.geo_ranges) then 'Standortdaten nicht eingerichtet'
    else coalesce(public.geo_label(p_ip), 'außerhalb von DE/AT/CH oder unbekannt')
  end
$$;

revoke execute on function public.device_location(uuid, inet) from public, anon, authenticated;
