import { Icon } from './Icon'
import './SoonPage.css'

/** Platzhalter für Bereiche, die noch in Arbeit sind. */
export function SoonPage({ area, onBack }: { area: string; onBack: () => void }) {
  return <section className="soon-page">
    <div className="eyebrow"><span className="eyebrow-line"/> {area.toUpperCase()}</div>
    <h1>Soon<sup>™</sup></h1>
    <p>Dieser Bereich ist in Arbeit und folgt, sobald er fertig ist.</p>
    <button className="primary-button" onClick={onBack}>Zum Dashboard <Icon name="arrow" size={16}/></button>
  </section>
}
