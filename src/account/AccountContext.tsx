import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { clearAccountCaches } from '../practice/storage'
import { isProfileActive, type Profile } from './profile'

/** Konten sind nur aktiv, wenn beim Build eine Supabase-Konfiguration vorlag. */
export const accountsEnabled = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)

export type AccountState =
  | { status: 'disabled' | 'loading' | 'signed-out' }
  | { status: 'signed-in'; profile: Profile }
  /** Limit voll: Dieses Gerät wartet auf die Freigabe durch einen Admin und erhält bis dahin keine Daten. */
  | { status: 'device-pending'; profile: Profile }

interface AccountValue {
  state: AccountState
  /** Hinweis für das Anmeldefenster, z. B. abgelaufener Zugang */
  notice: string | null
  signIn: (username: string, code: string) => Promise<string | null>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

const AccountContext = createContext<AccountValue | null>(null)

/** Abstand der Aktivitätsmeldungen; „online“ heißt in der Benutzerverwaltung: Meldung in den letzten 3 Minuten. */
const heartbeatInterval = 60_000
/** Abstand der Prüfung, solange ein Gerät auf Freigabe wartet. */
const pendingInterval = 15_000

// Die Supabase-Bibliothek wird erst nach dem ersten Rendern nachgeladen.
const loadClient = () => import('./client')

/** Antworten des Herzschlags, die zur Abmeldung führen, mit Hinweis für die Anmeldeseite. */
const signOutNotices: Record<string, string> = {
  replaced: 'Dieses Gerät wurde abgemeldet, zum Beispiel von einem Admin. Du kannst dich neu anmelden.',
  rejected: 'Die Anfrage für dieses Gerät wurde von einem Admin abgelehnt.',
  inactive: 'Dein Zugang ist abgelaufen. Wende dich an einen Admin.',
}

/** Herzschlag senden: 'ok', 'pending', 'rejected', 'replaced', 'inactive' oder null bei Fehlern. */
async function sendHeartbeat(): Promise<string | null> {
  const { supabase } = await loadClient()
  const { data, error } = await supabase.rpc('heartbeat')
  return error ? null : data as string
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AccountState>({ status: accountsEnabled ? 'loading' : 'disabled' })
  const [notice, setNotice] = useState<string | null>(null)
  const userIdRef = useRef<string | null>(null)

  const loadProfile = useCallback(async (userId: string | null) => {
    userIdRef.current = userId
    if (!userId) { setState({ status: 'signed-out' }); return }
    const { supabase } = await loadClient()
    const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle<Profile>()
    if (userIdRef.current !== userId) return
    if (error) {
      setNotice('Das Konto konnte nicht geladen werden. Bitte die Seite später neu laden.')
      setState({ status: 'signed-out' })
      return
    }
    if (!data || !isProfileActive(data)) {
      setNotice(data ? 'Dein Zugang ist abgelaufen. Wende dich an einen Admin.' : 'Zu diesem Zugang gibt es kein Konto mehr.')
      await supabase.auth.signOut({ scope: 'local' })
      return
    }
    // Erst prüfen, ob dieses Gerät einen Platz hat; vorher liefern die Zugriffsregeln keine Daten.
    const device = await sendHeartbeat()
    if (userIdRef.current !== userId) return
    if (device && signOutNotices[device]) {
      setNotice(signOutNotices[device])
      await supabase.auth.signOut({ scope: 'local' })
      return
    }
    setState({ status: device === 'pending' ? 'device-pending' : 'signed-in', profile: data })
  }, [])

  useEffect(() => {
    if (!accountsEnabled) return
    let unsubscribe: (() => void) | undefined
    let cancelled = false
    loadClient().then(({ supabase }) => {
      if (cancelled) return
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        // Keine Supabase-Aufrufe direkt im Callback (Sperre im Auth-Client), daher entkoppelt.
        if (event === 'SIGNED_OUT') {
          // Zwischengespeicherte Ergebnisse nicht auf (womöglich geteilten) Geräten zurücklassen
          clearAccountCaches()
          userIdRef.current = null
          setState({ status: 'signed-out' })
          return
        }
        if (event === 'TOKEN_REFRESHED' && session?.user.id === userIdRef.current) return
        setTimeout(() => { void loadProfile(session?.user.id ?? null) }, 0)
      })
      unsubscribe = () => data.subscription.unsubscribe()
    }).catch(() => setState({ status: 'signed-out' }))
    return () => { cancelled = true; unsubscribe?.() }
  }, [loadProfile])

  const signIn = useCallback(async (username: string, code: string) => {
    const { supabase, loginEmail, normalizeCode } = await loadClient()
    setNotice(null)
    const email = loginEmail(username)
    // Zuerst wie eingegeben (von Hand gesetzte Passwörter, z. B. beim ersten Admin), dann als erzeugter Code normalisiert.
    const typed = code.trim()
    let { error } = await supabase.auth.signInWithPassword({ email, password: typed })
    if (error?.status === 400 && normalizeCode(typed) !== typed) {
      ({ error } = await supabase.auth.signInWithPassword({ email, password: normalizeCode(typed) }))
    }
    if (!error) return null
    if (error.status === 429) return 'Zu viele Anmeldeversuche. Bitte später erneut versuchen.'
    if (error.status === 400) return 'Benutzername oder Zugangscode ist falsch.'
    return 'Die Anmeldung ist fehlgeschlagen. Bitte später erneut versuchen.'
  }, [])

  const signOut = useCallback(async () => {
    const { supabase } = await loadClient()
    setNotice(null)
    await supabase.auth.signOut({ scope: 'local' })
  }, [])

  const refreshProfile = useCallback(() => loadProfile(userIdRef.current), [loadProfile])

  // Herzschlag, solange die Seite sichtbar ist: Online-Status für Admins und Prüfung des Geräts.
  // Wartet das Gerät auf Freigabe, wird häufiger geprüft und nach der Freigabe automatisch weitergemacht.
  // Wurde es abgemeldet oder die Anfrage abgelehnt, folgt die Abmeldung mit Hinweis.
  useEffect(() => {
    if (state.status !== 'signed-in' && state.status !== 'device-pending') return
    const pending = state.status === 'device-pending'
    let stopped = false
    const beat = async () => {
      if (document.visibilityState !== 'visible') return
      const result = await sendHeartbeat()
      if (stopped || !result) return
      if (signOutNotices[result]) {
        setNotice(signOutNotices[result])
        const { supabase } = await loadClient()
        await supabase.auth.signOut({ scope: 'local' })
      } else if ((result === 'ok') === pending) {
        // Freigegeben (Profil neu laden, das Limit hat sich geändert) oder wieder in die Warteschlange
        void loadProfile(userIdRef.current)
      }
    }
    void beat()
    const timer = window.setInterval(() => { void beat() }, pending ? pendingInterval : heartbeatInterval)
    const onVisible = () => { if (document.visibilityState === 'visible') void beat() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [state.status, loadProfile])

  const value = useMemo(() => ({ state, notice, signIn, signOut, refreshProfile }), [state, notice, signIn, signOut, refreshProfile])
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>
}

export function useAccount(): AccountValue {
  const value = useContext(AccountContext)
  if (!value) throw new Error('useAccount außerhalb von AccountProvider')
  return value
}

/** Profil eines angemeldeten, gültigen Admin-Kontos, sonst null. */
export function useAdminProfile(): Profile | null {
  const { state } = useAccount()
  return state.status === 'signed-in' && state.profile.is_admin ? state.profile : null
}

/** Darf das Abiturarchiv samt Prüfungsbezügen sehen? Ohne eingerichtete Konten (lokal) ja. */
export function useCanViewArchive(): boolean {
  const { state } = useAccount()
  if (!accountsEnabled) return true
  return state.status === 'signed-in' && state.profile.can_view_archive
}
