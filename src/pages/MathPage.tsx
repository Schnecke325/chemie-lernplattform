import { useEffect, useMemo, useState } from 'react'
import { accountsEnabled, useAccount, useAdminProfile, useCanViewArchive } from '../account/AccountContext'
import { Icon } from '../components/Icon'
import archiveData from '../content/math-archive.json'
import '../components/LoginGate.css'
import './ArchivePage.css'
import './MathPage.css'

/** Eintrag aus src/content/math-archive.json (erzeugt von scripts/build-math-archive.mjs aus den Dateinamen). */
interface MathExam {
  id: string
  course: 'LK' | 'GK'
  year: number
  term: 'HT' | 'NT'
  /** Teil bzw. Vorschlag laut Dateiname, z. B. „A1“; leer, wenn der Dateiname keinen nennt */
  part: string
  file: string
}

const exams = archiveData.exams as MathExam[]
const years = [...new Set(exams.map((exam) => exam.year))]
/** Ordner der Mathe-PDFs im privaten Speicher abitur-archiv */
const folder = 'mathe'

/** Fach Mathematik: vorerst nur das Abiturarchiv, ohne Recht „Abiturarchiv“ eine Platzhalterseite. */
export default function MathPage({ onLeaveSubject }: { onLeaveSubject: () => void }) {
  const { state, signOut } = useAccount()
  const canView = useCanViewArchive()
  const signedIn = state.status === 'signed-in'

  return <div className="gate">
    <header className="gate-brand math-header">
      <span className="brand-mark"><Icon name="sigma" size={22}/></span>
      <span className="brand-copy"><strong>mathe<span>.</span></strong><small>OBERSTUFE · HESSEN</small></span>
      <button className="account-secondary subject-signout" onClick={onLeaveSubject}>← Alle Fächer</button>
      {accountsEnabled && signedIn && <button className="account-secondary" onClick={() => { void signOut() }}>Abmelden</button>}
    </header>
    <main className="math-main">
      {canView ? <MathArchive/> : <section className="math-soon">
        <div className="eyebrow"><span className="eyebrow-line"/> MATHEMATIK</div>
        <h1>Soon<sup>™</sup></h1>
        <p>Der Mathe-Bereich ist in Arbeit. Lernseiten und Übungen folgen, sobald sie fertig sind.</p>
        <button className="primary-button" onClick={onLeaveSubject}>Zurück zur Fächerauswahl</button>
      </section>}
    </main>
    <footer className="gate-footer"><span>Ein Lernprojekt für das hessische Landesabitur</span></footer>
  </div>
}

function MathArchive() {
  const admin = useAdminProfile()
  const [course, setCourse] = useState('')
  const [year, setYear] = useState('')
  const [term, setTerm] = useState('')
  const [opening, setOpening] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [uploaded, setUploaded] = useState<Set<string> | null>(null)

  // Upload-Kontrolle für Admins: Welche PDFs fehlen noch im Ordner mathe/?
  useEffect(() => {
    if (!admin || exams.length === 0) return
    import('../practice/remote').then((remote) => remote.listArchiveFiles(folder)).then(setUploaded).catch(() => setUploaded(null))
  }, [admin])

  const filtered = useMemo(() => exams.filter((exam) => (!course || exam.course === course)
    && (!year || exam.year === Number(year)) && (!term || exam.term === term)), [course, year, term])
  const missing = uploaded ? exams.filter((exam) => !uploaded.has(exam.file)) : []
  const label = (exam: MathExam) => `${exam.year} · ${exam.term} · ${exam.course}${exam.part ? ` · ${exam.part}` : ''}`

  const openPdf = async (exam: MathExam) => {
    setError(null)
    setOpening(exam.id)
    // Fenster sofort öffnen, sonst blockieren Browser das Pop-up nach dem Warten auf den Link
    const target = window.open('', '_blank')
    try {
      const { signedArchiveUrl } = await import('../practice/remote')
      const url = await signedArchiveUrl(`${folder}/${exam.file}`)
      if (target) target.location.href = url
      else window.location.href = url
    } catch {
      target?.close()
      setError(`Das PDF zu ${label(exam)} konnte nicht geöffnet werden. Ist es im Archivspeicher unter ${folder}/ hochgeladen?`)
    }
    setOpening(null)
  }

  return <div className="archive-page">
    <div className="eyebrow"><span className="eyebrow-line"/> ABITURARCHIV</div>
    <h1 className="archive-heading">Mathe-Abiturarchiv</h1>
    <p className="archive-intro">Hessische Mathematik-Prüfungen im Leistungs- und Grundkurs, jede Prüfung einzeln. Das zeigt historische Prüfungen, nicht welche Inhalte im aktuellen Abitur verbindlich sind; dafür gelten KCGO und der jeweilige Abiturerlass.</p>

    {exams.length === 0
      ? <section className="archive-panel"><p className="archive-muted">Noch keine Prüfungen eingetragen. Sie erscheinen hier, sobald die PDFs ergänzt sind.</p></section>
      : <>
        {admin && uploaded && <p className={`archive-upload ${missing.length ? 'is-incomplete' : ''}`}>
          {missing.length === 0 ? `Alle ${exams.length} PDFs sind im Archivspeicher.` : `${exams.length - missing.length} von ${exams.length} PDFs im Archivspeicher unter ${folder}/. Es fehlen: ${missing.slice(0, 6).map((exam) => exam.file).join(', ')}${missing.length > 6 ? ` und ${missing.length - 6} weitere` : ''}`}
        </p>}
        <div className="archive-filters">
          <label>Kurs<select value={course} onChange={(event) => setCourse(event.target.value)}><option value="">LK und GK</option><option value="LK">Leistungskurs</option><option value="GK">Grundkurs</option></select></label>
          <label>Jahr<select value={year} onChange={(event) => setYear(event.target.value)}><option value="">Alle</option>{years.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
          <label>Termin<select value={term} onChange={(event) => setTerm(event.target.value)}><option value="">HT und NT</option><option value="HT">Haupttermin</option><option value="NT">Nachtermin</option></select></label>
          <span className="archive-count">{filtered.length} von {exams.length}</span>
        </div>
        {error && <p className="account-message is-error" role="alert">{error}</p>}
        <div className="archive-list">
          {filtered.map((exam) => <article key={exam.id} className="archive-exam">
            <div className="archive-exam-head"><span className="archive-exam-id">{label(exam)}</span></div>
            <h2>{exam.course === 'LK' ? 'Leistungskurs' : 'Grundkurs'} {exam.year}, {exam.term === 'HT' ? 'Haupttermin' : 'Nachtermin'}{exam.part && `, ${exam.part}`}</h2>
            <div className="archive-actions">
              <button className="primary-button" disabled={!accountsEnabled || opening === exam.id} onClick={() => { void openPdf(exam) }}>{opening === exam.id ? 'Wird geöffnet …' : 'PDF öffnen'}</button>
            </div>
          </article>)}
        </div>
      </>}
  </div>
}
