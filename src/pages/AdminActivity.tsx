import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../account/client'
import { formatDate } from '../account/profile'

/** Aktivität und Geräte je Konto für die Benutzerverwaltung (Datenbankfunktionen aus 20261104180000_devices_activity.sql). */
export interface Activity { lastSeenAt: string | null; lastSignInAt: string | null; everSignedIn: boolean; devices: number; logins7d: number }
interface Device { sessionId: string; userAgent: string | null; signedInAt: string; lastUsedAt: string; allowed: boolean; pending: boolean; location: string | null }

const onlineWindow = 3 * 60_000
const refreshEvery = 60_000

export function useAdminActivity() {
  const [activity, setActivity] = useState<Map<string, Activity> | null>(null)
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_activity')
    if (error) return
    setActivity(new Map((data as Array<{ user_id: string; last_seen_at: string | null; last_sign_in_at?: string | null; ever_signed_in: boolean; devices: number; logins_7d: number }>)
      .map((row) => [row.user_id, { lastSeenAt: row.last_seen_at, lastSignInAt: row.last_sign_in_at ?? null, everSignedIn: row.ever_signed_in, devices: row.devices, logins7d: row.logins_7d }])))
  }, [])
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => { void load() }, refreshEvery)
    return () => window.clearInterval(timer)
  }, [load])
  return { activity, reloadActivity: load }
}

function relative(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'gerade eben'
  if (minutes < 60) return `vor ${minutes} Min.`
  if (minutes < 24 * 60) return `vor ${Math.round(minutes / 60)} Std.`
  return `am ${formatDate(new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' }))}`
}

/** Grün online, grau offline, orange noch nie angemeldet. */
export function ActivityStatus({ activity }: { activity?: Activity }) {
  if (!activity) return null
  if (!activity.everSignedIn && !activity.lastSeenAt) return <span className="activity-status is-never"><span className="activity-dot"/>noch nie angemeldet</span>
  const online = activity.lastSeenAt !== null && Date.now() - Date.parse(activity.lastSeenAt) < onlineWindow
  if (online) return <span className="activity-status is-online"><span className="activity-dot"/>online</span>
  // Vor dem ersten Herzschlag gibt es noch keine Aktivität; dann ersatzweise die letzte Anmeldung
  const since = activity.lastSeenAt ? `zuletzt online ${relative(activity.lastSeenAt)}`
    : activity.lastSignInAt ? `zuletzt angemeldet ${relative(activity.lastSignInAt)}` : null
  return <span className="activity-status is-offline"><span className="activity-dot"/>offline{since && ` · ${since}`}</span>
}

/** Grobe Gerätebeschreibung aus der Browser-Kennung, z. B. „Chrome auf Windows“. */
export function describeAgent(agent: string | null): string {
  if (!agent) return 'Unbekanntes Gerät'
  const browser = /Edg\//.test(agent) ? 'Edge' : /OPR\//.test(agent) ? 'Opera' : /Firefox\//.test(agent) ? 'Firefox'
    : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Browser'
  const system = /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? 'Android'
    : /Windows/.test(agent) ? 'Windows' : /Mac OS X/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : 'unbekanntem System'
  return `${browser} auf ${system}`
}

/** Kurzinfo zu den Geräten eines Kontos; aufklappbar mit Liste und „Alle Geräte abmelden“. */
export function DeviceInfo({ userId, isAdmin, limit, activity, onChanged }: { userId: string; isAdmin: boolean; limit: number; activity?: Activity; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const [devices, setDevices] = useState<Device[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!activity) return null

  const load = async () => {
    setError(null)
    const { data, error: loadError } = await supabase.rpc('admin_user_devices', { p_user_id: userId })
    if (loadError) { setError('Die Geräte konnten nicht geladen werden.'); return }
    setDevices((data as Array<{ session_id: string; user_agent: string | null; signed_in_at: string; last_used_at: string; allowed: boolean; pending?: boolean; location?: string | null }>)
      .map((row) => ({ sessionId: row.session_id, userAgent: row.user_agent, signedInAt: row.signed_in_at, lastUsedAt: row.last_used_at, allowed: row.allowed, pending: row.pending ?? false, location: row.location ?? null })))
  }

  const signOutDevice = async (device: Device) => {
    if (!window.confirm(`${describeAgent(device.userAgent)} abmelden? Der Platz wird frei; auf dem Gerät muss man sich neu anmelden.`)) return
    const { error: signOutError } = await supabase.rpc('admin_sign_out_device', { p_session_id: device.sessionId })
    if (signOutError) { setError('Das Gerät konnte nicht abgemeldet werden.'); return }
    await load()
    onChanged()
  }

  const signOutAll = async () => {
    if (!window.confirm('Alle Geräte dieses Kontos abmelden? Die Person muss sich danach neu anmelden.')) return
    const { error: signOutError } = await supabase.rpc('admin_sign_out_all', { p_user_id: userId })
    if (signOutError) { setError('Die Geräte konnten nicht abgemeldet werden.'); return }
    await load()
    onChanged()
  }

  return <div className="device-info">
    <button type="button" className="device-toggle" aria-expanded={open} onClick={() => { setOpen(!open); if (!open) void load() }}>
      Geräte: {activity.devices}{isAdmin ? ' (ohne Limit)' : ` / ${limit}`} · {activity.logins7d} {activity.logins7d === 1 ? 'Anmeldung' : 'Anmeldungen'} in 7 Tagen
    </button>
    {open && <div className="device-panel">
      {error && <p className="account-message is-error">{error}</p>}
      {!devices && !error && <p className="admin-muted">Geräte werden geladen …</p>}
      {devices?.length === 0 && <p className="admin-muted">Kein Gerät angemeldet.</p>}
      {devices && devices.length > 0 && <ul>
        {devices.map((device) => <li key={device.sessionId} className={device.allowed ? '' : 'is-blocked'}>
          <div className="device-row">
            <strong>{describeAgent(device.userAgent)}</strong>
            <button type="button" className="admin-action" onClick={() => { void signOutDevice(device) }}>Abmelden</button>
          </div>
          {device.location && <span className="device-location">Ungefährer Standort: {device.location}</span>}
          <span>angemeldet {relative(device.signedInAt)} · zuletzt verlängert {relative(device.lastUsedAt)}{device.pending ? ' · wartet auf Freigabe' : !device.allowed && ' · ohne Zugriff'}</span>
        </li>)}
      </ul>}
      {devices?.some((device) => device.location) && <GeoAttribution/>}
      {devices && devices.length > 0 && <button type="button" className="admin-action is-danger" onClick={() => { void signOutAll() }}>Alle Geräte abmelden</button>}
    </div>}
  </div>
}

/** Quellenangabe für die Standorte (Lizenzbedingung von DB-IP Lite, CC BY 4.0). */
function GeoAttribution() {
  return <p className="device-attribution">Standort grob aus der IP-Adresse, ohne Gewähr: <a href="https://db-ip.com" target="_blank" rel="noreferrer">IP Geolocation by DB-IP</a></p>
}

interface DeviceRequest { sessionId: string; userId: string; userAgent: string | null; requestedAt: string; location: string | null }

/** Offene Anfragen weiterer Geräte (Konto hat sein Limit voll); Admins nehmen an (Limit +1) oder lehnen ab. */
export function DeviceRequests({ users, onChanged }: { users: Array<{ id: string; display_name: string; username: string; max_devices?: number }>; onChanged: () => void }) {
  const [requests, setRequests] = useState<DeviceRequest[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase.rpc('admin_device_requests')
    // Vor der Migration gibt es die Funktion noch nicht; dann einfach nichts anzeigen.
    if (loadError) { setRequests([]); return }
    setRequests((data as Array<{ session_id: string; user_id: string; user_agent: string | null; requested_at: string; location: string | null }>)
      .map((row) => ({ sessionId: row.session_id, userId: row.user_id, userAgent: row.user_agent, requestedAt: row.requested_at, location: row.location })))
  }, [])
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => { void load() }, refreshEvery)
    return () => window.clearInterval(timer)
  }, [load])

  const decide = async (request: DeviceRequest, approve: boolean) => {
    const user = users.find((entry) => entry.id === request.userId)
    const name = user?.display_name ?? 'dieses Konto'
    const question = approve
      ? `Weiteres Gerät für ${name} zulassen? Das Geräte-Limit des Kontos steigt dabei um 1.`
      : `Anfrage für ${name} ablehnen? Das Gerät wird abgemeldet.`
    if (!window.confirm(question)) return
    setBusyId(request.sessionId)
    setError(null)
    const { data, error: decideError } = await supabase.rpc('admin_decide_device_request', { p_session_id: request.sessionId, p_approve: approve })
    if (decideError) setError('Die Entscheidung konnte nicht gespeichert werden.')
    else if (data === 'limit') setError(`${name} hat bereits das Höchstlimit von 10 Geräten. Bitte zuerst ein altes Gerät abmelden.`)
    else if (data === 'missing') setError('Dieses Gerät ist nicht mehr angemeldet; die Anfrage ist erledigt.')
    setBusyId(null)
    await load()
    onChanged()
  }

  if (!requests || requests.length === 0) return null
  return <section className="device-requests" aria-labelledby="device-requests-title">
    <h2 id="device-requests-title">Geräteanfragen ({requests.length})</h2>
    <p className="admin-muted">Diese Konten haben ihr Geräte-Limit erreicht und möchten ein weiteres Gerät nutzen. Annehmen erhöht das Limit des Kontos um 1, Ablehnen meldet das Gerät ab.</p>
    {error && <p className="account-message is-error" role="alert">{error}</p>}
    <ul>
      {requests.map((request) => {
        const user = users.find((entry) => entry.id === request.userId)
        return <li key={request.sessionId}>
          <div className="device-request-text">
            <strong>{user ? `${user.display_name} (${user.username})` : 'Unbekanntes Konto'}</strong>
            <span>{describeAgent(request.userAgent)} · angefragt {relative(request.requestedAt)}{user && ` · Limit bisher ${user.max_devices ?? 3}`}</span>
            {request.location && <span className="device-location">Ungefährer Standort: {request.location}</span>}
          </div>
          <div className="admin-actions">
            <button type="button" className="primary-button" disabled={busyId !== null} onClick={() => { void decide(request, true) }}>Annehmen</button>
            <button type="button" className="admin-action is-danger" disabled={busyId !== null} onClick={() => { void decide(request, false) }}>Ablehnen</button>
          </div>
        </li>
      })}
    </ul>
    {requests.some((request) => request.location) && <GeoAttribution/>}
  </section>
}
