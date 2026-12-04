import type { NavigationItem, PageId } from '../types/navigation'
import { Icon } from './Icon'
import type { SubjectId } from './SubjectPicker'

/** Menü und Markenzeichen je Fach; beide Fächer haben dieselben Bereiche. */
const subjectNav: Record<SubjectId, { brand: string; tagline: string; icon: string }> = {
  chemie: { brand: 'chemie', tagline: 'LERNRAUM · LK', icon: 'flask' },
  mathe: { brand: 'mathe', tagline: 'LERNRAUM · LK/GK', icon: 'sigma' },
}
const items = (subject: SubjectId): NavigationItem[] => [
  { id: 'dashboard', label: 'Dashboard', icon: 'grid' },
  { id: 'lernen', label: 'Lernbereich', icon: subjectNav[subject].icon },
  { id: 'uebungen', label: 'Übungsbereich', icon: 'book' },
  { id: 'abiturarchiv', label: 'Abiturarchiv', icon: 'archive' },
  { id: 'fortschritt', label: 'Lernfortschritt', icon: 'chart' },
]

const adminItem: NavigationItem = { id: 'admin', label: 'Benutzerverwaltung', icon: 'shield' }

interface SidebarProps { subject: SubjectId; activePage: PageId; onNavigate: (page: PageId) => void; open: boolean; onClose: () => void; showAdmin: boolean; showArchive: boolean; onLeaveSubject: () => void }

export function Sidebar({ subject, activePage, onNavigate, open, onClose, showAdmin, showArchive, onLeaveSubject }: SidebarProps) {
  const navButton = (item: NavigationItem) => <button key={item.id} className={`nav-item ${activePage === item.id ? 'active' : ''}`} onClick={() => { onNavigate(item.id); onClose() }} aria-current={activePage === item.id ? 'page' : undefined}>
    <Icon name={item.icon}/><span>{item.label}</span>{activePage === item.id && <span className="nav-indicator"/>}
  </button>
  return <>
    <button className={`sidebar-backdrop ${open ? 'is-visible' : ''}`} aria-label="Navigation schließen" onClick={onClose} />
    <aside className={`sidebar ${open ? 'is-open' : ''}`}>
      <a className="brand" href="#dashboard" onClick={(event) => { event.preventDefault(); onNavigate('dashboard') }}>
        <span className="brand-mark"><Icon name={subjectNav[subject].icon} size={22}/></span>
        <span className="brand-copy"><strong>{subjectNav[subject].brand}<span>.</span></strong><small>{subjectNav[subject].tagline}</small></span>
      </a>
      <button className="sidebar-back" onClick={onLeaveSubject}><Icon name="arrow" size={13}/> ALLE FÄCHER</button>
      <div className="nav-label">LERNEN</div>
      <nav className="main-nav" aria-label="Hauptnavigation">
        {items(subject).filter((item) => showArchive || item.id !== 'abiturarchiv').map(navButton)}
      </nav>
      {showAdmin && <>
        <div className="nav-label nav-label-admin">VERWALTUNG</div>
        <nav className="main-nav" aria-label="Verwaltung">{navButton(adminItem)}</nav>
      </>}
      <div className="sidebar-footer">
        <div className="syllabus-card"><span className="syllabus-icon"><Icon name="spark" size={17}/></span><div><strong>Dein Lernraum</strong><p>Schritt für Schritt zum Ziel.</p></div></div>
        <div className="sidebar-meta"><span className="status-dot"/> BETA · IN AUFBAU</div>
      </div>
    </aside>
  </>
}
