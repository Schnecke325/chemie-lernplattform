import { useEffect, useMemo, useState } from 'react'
import { accountsEnabled, useAccount, useAdminProfile, useCanViewArchive } from '../account/AccountContext'
import { Icon } from '../components/Icon'
import archiveData from '../content/math-archive.json'
import '../components/LoginGate.css'
import './ArchivePage.css'
import './MathPage.css'

/** Eintrag aus src/content/math-archive.json (erzeugt von scripts/build-math-archive.mjs). */
interface MathFile {
  id: string
  course: 'LK' | 'GK'
  year: number
  /** HT Haupttermin, NT Nachtermin, NT2 zweiter Nachtermin */
  term: 'HT' | 'NT' | 'NT2'
  /** Vorschlag laut Dateiname, z. B. „B1“ oder „C2.1“; bei Deckblättern null */
  proposal: string | null
  /** Deckblatt eines Termins mit Ablauf und Auswahl */
  cover: boolean
  /** Sachgebiet laut Überschrift im PDF; „hilfsmittelfrei“ für Prüfungsteil 1 ab 2019 */
  area: 'analysis' | 'geometrie' | 'stochastik' | 'hilfsmittelfrei' | null
  /** Zugelassene Rechner laut Dateiname und Kopfzeile; TR älterer Prüfungen ist als WTR geführt */
  calculators: Array<'WTR' | 'GTR' | 'CAS'>
  file: string
}
interface MathExam { key: string; course: MathFile['course']; year: number; term: MathFile['term']; cover?: MathFile; proposals: MathFile[] }

const files = archiveData.exams as MathFile[]
const areaLabels: Record<NonNullable<MathFile['area']>, string> = {
  analysis: 'Analysis', geometrie: 'Lineare Algebra / Analytische Geometrie', stochastik: 'Stochastik', hilfsmittelfrei: 'Hilfsmittelfreier Teil',
}
const termLabels: Record<MathFile['term'], string> = { HT: 'Haupttermin', NT: 'Nachtermin', NT2: '2. Nachtermin' }
// Prüfungen = Termine; die Liste ist bereits nach Jahr, Termin und Vorschlag sortiert
const allExams: MathExam[] = []
for (const file of files) {
  const key = `${file.year}-${file.term}-${file.course}`
  let exam = allExams.find((entry) => entry.key === key)
  if (!exam) { exam = { key, course: file.course, year: file.year, term: file.term, proposals: [] }; allExams.push(exam) }
  if (file.cover) exam.cover = file
  else exam.proposals.push(file)
}
const proposalCount = files.filter((file) => !file.cover).length
const years = [...new Set(files.map((file) => file.year))]
const courses = [...new Set(files.map((file) => file.course))]
const terms = (['HT', 'NT', 'NT2'] as const).filter((term) => files.some((file) => file.term === term))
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
  const [area, setArea] = useState('')
  const [calculator, setCalculator] = useState('')
  const [opening, setOpening] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [uploaded, setUploaded] = useState<Set<string> | null>(null)

  // Upload-Kontrolle für Admins: Welche PDFs fehlen noch im Ordner mathe/?
  useEffect(() => {
    if (!admin || files.length === 0) return
    import('../practice/remote').then((remote) => remote.listArchiveFiles(folder)).then(setUploaded).catch(() => setUploaded(null))
  }, [admin])

  const matches = (file: MathFile) => (!area || file.area === area)
    && (!calculator || (calculator === 'ohne' ? file.calculators.length === 0 : file.calculators.includes(calculator as MathFile['calculators'][number])))
  const exams = useMemo(() => allExams
    .filter((exam) => (!course || exam.course === course) && (!year || exam.year === Number(year)) && (!term || exam.term === term))
    .map((exam) => ({ ...exam, proposals: exam.proposals.filter(matches) }))
    .filter((exam) => exam.proposals.length > 0), [course, year, term, area, calculator])
  const shown = exams.reduce((sum, exam) => sum + exam.proposals.length, 0)
  const missing = uploaded ? files.filter((file) => !uploaded.has(file.file)) : []
  const fileLabel = (file: MathFile) => `${file.year} ${termLabels[file.term]}, ${file.cover ? 'Deckblatt' : `Vorschlag ${file.proposal}`}`

  const openPdf = async (file: MathFile) => {
    setError(null)
    setOpening(file.id)
    // Fenster sofort öffnen, sonst blockieren Browser das Pop-up nach dem Warten auf den Link
    const target = window.open('', '_blank')
    try {
      const { signedArchiveUrl } = await import('../practice/remote')
      const url = await signedArchiveUrl(`${folder}/${file.file}`)
      if (target) target.location.href = url
      else window.location.href = url
    } catch {
      target?.close()
      setError(`Das PDF zu ${fileLabel(file)} konnte nicht geöffnet werden. Ist es im Archivspeicher unter ${folder}/ hochgeladen?`)
    }
    setOpening(null)
  }

  return <div className="archive-page">
    <div className="eyebrow"><span className="eyebrow-line"/> ABITURARCHIV</div>
    <h1 className="archive-heading">Mathe-Abiturarchiv</h1>
    <p className="archive-intro">Hessische Mathematik-Prüfungen, nach Termin gruppiert, jeder Vorschlag einzeln mit Sachgebiet und zugelassenen Rechnern. Ältere Prüfungen nennen den wissenschaftlich-technischen Taschenrechner „TR“; er ist hier als WTR geführt. Das zeigt historische Prüfungen, nicht welche Inhalte im aktuellen Abitur verbindlich sind; dafür gelten KCGO und der jeweilige Abiturerlass.</p>

    {files.length === 0
      ? <section className="archive-panel"><p className="archive-muted">Noch keine Prüfungen eingetragen. Sie erscheinen hier, sobald die PDFs ergänzt sind.</p></section>
      : <>
        {admin && uploaded && <p className={`archive-upload ${missing.length ? 'is-incomplete' : ''}`}>
          {missing.length === 0 ? `Alle ${files.length} PDFs sind im Archivspeicher.` : `${files.length - missing.length} von ${files.length} PDFs im Archivspeicher unter ${folder}/. Es fehlen: ${missing.slice(0, 6).map((file) => file.file).join(', ')}${missing.length > 6 ? ` und ${missing.length - 6} weitere` : ''}`}
        </p>}
        <div className="archive-filters">
          {courses.length > 1 && <label>Kurs<select value={course} onChange={(event) => setCourse(event.target.value)}><option value="">LK und GK</option><option value="LK">Leistungskurs</option><option value="GK">Grundkurs</option></select></label>}
          <label>Jahr<select value={year} onChange={(event) => setYear(event.target.value)}><option value="">Alle</option>{years.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
          <label>Termin<select value={term} onChange={(event) => setTerm(event.target.value)}><option value="">Alle Termine</option>{terms.map((value) => <option key={value} value={value}>{termLabels[value]}</option>)}</select></label>
          <label>Sachgebiet<select value={area} onChange={(event) => setArea(event.target.value)}><option value="">Alle</option>{Object.entries(areaLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Rechner<select value={calculator} onChange={(event) => setCalculator(event.target.value)}><option value="">Alle</option><option value="WTR">WTR (früher TR)</option><option value="GTR">GTR</option><option value="CAS">CAS</option><option value="ohne">Ohne (hilfsmittelfrei)</option></select></label>
          <span className="archive-count">{shown} von {proposalCount} Vorschlägen</span>
        </div>
        {error && <p className="account-message is-error" role="alert">{error}</p>}
        {exams.length === 0 && <section className="archive-panel"><p className="archive-muted">Keine Vorschläge passen zu diesen Filtern.</p></section>}
        <div className="archive-list">
          {exams.map((exam) => <article key={exam.key} className="archive-exam math-exam">
            <div className="archive-exam-head">
              <h2>{exam.year} · {termLabels[exam.term]}</h2>
              <div className="math-exam-meta">
                {courses.length > 1 && <span className="archive-exam-id">{exam.course}</span>}
                {exam.cover && <button className="math-cover" disabled={!accountsEnabled || opening === exam.cover.id} onClick={() => { void openPdf(exam.cover!) }}>{opening === exam.cover.id ? 'Wird geöffnet …' : 'Deckblatt'}</button>}
              </div>
            </div>
            <ul className="math-proposals">
              {exam.proposals.map((file) => <li key={file.id}>
                <span className="math-proposal">{file.proposal}</span>
                <span className="math-area">{file.area ? areaLabels[file.area] : ''}</span>
                <span className="math-tools">{file.calculators.length > 0 ? file.calculators.map((name) => <span key={name}>{name}</span>) : <span className="is-free">ohne Hilfsmittel</span>}</span>
                <button className="primary-button" disabled={!accountsEnabled || opening === file.id} onClick={() => { void openPdf(file) }}>{opening === file.id ? 'Wird geöffnet …' : 'PDF öffnen'}</button>
              </li>)}
            </ul>
          </article>)}
        </div>
      </>}
  </div>
}
