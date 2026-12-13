import { useState } from 'react'
import { useAccount } from '../account/AccountContext'
import './AccountDialog.css'

/** Anzeige für ein Gerät, das wegen vollem Geräte-Limit auf die Freigabe durch einen Admin wartet. */
export function DevicePending() {
  const { state, refreshProfile, signOut } = useAccount()
  const [checking, setChecking] = useState(false)
  if (state.status !== 'device-pending') return null
  const limit = state.profile.max_devices ?? 3

  const check = async () => {
    setChecking(true)
    await refreshProfile()
    setChecking(false)
  }

  return <div>
    <div className="section-kicker">GERÄT WARTET AUF FREIGABE</div>
    <h2 id="login-title">Hallo {state.profile.display_name}</h2>
    <p className="account-intro">
      Dein Konto ist bereits auf {limit === 1 ? 'einem Gerät' : `${limit} Geräten`} angemeldet, mehr sind nicht vorgesehen.
      Für dieses Gerät wurde deshalb eine Anfrage an die Admins geschickt. Sobald sie angenommen ist, geht es hier automatisch weiter.
    </p>
    <p className="account-intro">Meldest du dich auf einem deiner anderen Geräte ab, wird dort ein Platz frei, und dieses Gerät kommt ohne Anfrage herein.</p>
    <div className="account-actions">
      <button className="primary-button" type="button" disabled={checking} onClick={() => { void check() }}>{checking ? 'Wird geprüft …' : 'Erneut prüfen'}</button>
      <button className="account-secondary" type="button" onClick={() => { void signOut() }}>Abbrechen und abmelden</button>
    </div>
  </div>
}
