-- Standard-Geräte-Limit neuer Konten: 2 statt 3 (Nutzerentscheidung vom 13.12.2026).
-- Bestehende Konten behalten ihren Wert; Admins ändern ihn bei Bedarf in der Benutzerverwaltung.

alter table public.profiles alter column max_devices set default 2;

create or replace function public.device_limit_for(p_user_id uuid) returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.max_devices::integer from public.profiles p where p.id = p_user_id), 2)
$$;

revoke execute on function public.device_limit_for(uuid) from public, anon, authenticated;
