import { useCanViewArchive } from '../account/AccountContext'
import { Icon } from '../components/Icon'
import archiveData from '../content/math-archive.json'
import type { PageId } from '../types/navigation'

// Kennzahlen des Mathe-Archivs; die Karte erscheint nur mit dem Recht „Abiturarchiv“.
const files = archiveData.exams as Array<{ year: number; cover: boolean }>
const proposals = files.filter((file) => !file.cover).length
const years = files.map((file) => file.year)

/** Bereiche im Aufbau; jeder öffnet seine Seite „Soon™“. */
const areas: Array<{ page: PageId; label: string; hint: string; icon: string }> = [
  { page: 'lernen', label: 'LERNBEREICH', hint: 'Erklärungen zu den Themen', icon: 'sigma' },
  { page: 'uebungen', label: 'ÜBUNGSBEREICH', hint: 'Aufgaben zum Üben', icon: 'book' },
  { page: 'fortschritt', label: 'LERNFORTSCHRITT', hint: 'Dein Stand je Thema', icon: 'chart' },
]

/** Dashboard im Fach Mathematik. Ohne Mathe-Aufgaben gibt es noch keine Kennzahlen zum eigenen Stand. */
export function MathDashboardPage({ onNavigate }: { onNavigate: (page: PageId) => void }) {
  const canViewArchive = useCanViewArchive()

  return <div className="dashboard-page">
    <div className="eyebrow"><span className="eyebrow-line"/> DEIN DIGITALER LERNRAUM</div>
    <section className="hero">
      <div className="hero-copy"><div className="hero-kicker"><span/> HESSEN · MATHEMATIK</div>
        <h1>Zusammenhänge sehen.<br/><span>Sicher rechnen.</span></h1>
        <p>Dein Raum für die Vorbereitung auf das Mathematik-Landesabitur. Lernseiten und Übungen sind im Aufbau.</p>
        <button className="primary-button" onClick={() => onNavigate('lernen')}>Lernbereich ansehen <Icon name="arrow" size={17}/></button>
        <div className="hero-note"><Icon name="spark" size={15}/> In deinem Tempo. Schritt für Schritt.</div>
      </div>
      <div className="hero-visual" aria-hidden="true">
        <div className="orbital orbital-one"/><div className="orbital orbital-two"/><div className="orbital orbital-three"/>
        <div className="molecule molecule-center"><span>∫</span></div>
        <div className="molecule molecule-top"><span>π</span></div>
        <div className="molecule molecule-right"><span>Σ</span></div>
        <div className="molecule molecule-left"><span>x²</span></div>
        <div className="molecule molecule-bottom"><span>∞</span></div>
        <span className="visual-label label-one">FUNKTIONEN <i/></span><span className="visual-label label-two"><i/> MATHEMATIK</span>
        <div className="visual-coordinate">50°06′ N<br/>08°41′ E</div>
      </div>
      <div className="hero-index">01 <span/> LERNEN</div>
    </section>

    <section className="overview-section">
      <div className="section-heading"><div><div className="section-kicker">DEIN STARTPUNKT</div><h2>Deine Bereiche</h2></div></div>
      <div className="stats-grid">{areas.map((area, index) => <button className="stat-card math-area-card" key={area.page} onClick={() => onNavigate(area.page)}>
        <div className="stat-card-top"><span className="stat-icon"><Icon name={area.icon} size={18}/></span><span className="stat-index">0{index + 1}</span></div>
        <div className="stat-value">Soon<sup>™</sup></div><div className="stat-label">{area.label}</div><p>{area.hint}</p>
      </button>)}</div>
    </section>

    <section className={`lower-grid${canViewArchive ? '' : ' is-single'}`}>
      <article className="continue-card"><div className="card-heading"><div><div className="section-kicker">WEITERLERNEN</div><h3>Dein nächster Schritt</h3></div><span className="card-heading-icon"><Icon name="arrow" size={18}/></span></div>
        <div className="empty-state"><span className="empty-icon"><Icon name="spark" size={20}/></span>
          <div><strong>Der Mathe-Bereich ist im Aufbau.</strong><p>Sobald Lernseiten und Übungen fertig sind, geht es hier weiter.</p></div>
        </div>
      </article>
      {canViewArchive && <article className="focus-card"><div className="section-kicker">ABITURVORBEREITUNG</div><h3>Systematisch<br/>zum Überblick.</h3><p>Hessische Mathematik-Prüfungen {Math.min(...years)}–{Math.max(...years)}, {proposals} Vorschläge nach Termin, Sachgebiet und Rechner.</p><div className="focus-foot"><span/><button className="icon-button" aria-label="Zum Abiturarchiv" onClick={() => onNavigate('abiturarchiv')}><Icon name="arrow" size={17}/></button></div><span className="focus-watermark">f(x)</span></article>}
    </section>
  </div>
}
