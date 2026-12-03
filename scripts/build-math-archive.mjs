// Erzeugt src/content/math-archive.json aus den Dateinamen in local-material/mathe/.
// Enthält nur Metadaten (Kurs, Jahr, Termin, Teil, Dateiname), keine Prüfungstexte.
// Die PDFs selbst liegen ausschließlich lokal bzw. im privaten Supabase-Speicher unter mathe/.
// Aufruf: node scripts/build-math-archive.mjs
import fs from 'node:fs'

const sourceDir = 'local-material/mathe/'
const target = 'src/content/math-archive.json'

const files = fs.existsSync(sourceDir)
  ? fs.readdirSync(sourceDir).filter((file) => file.toLowerCase().endsWith('.pdf')).sort()
  : []

// Bestandteile, die nur Fach oder Dokumentart bezeichnen und nicht in den Teil gehören
const ignored = new Set(['MA', 'MAT', 'MATHE', 'MATHEMATIK', 'AUFG', 'AUFGABE', 'AUFGABEN', 'PRFL', 'PDF'])

const unparsed = []
const exams = files.flatMap((file) => {
  const tokens = file.replace(/\.pdf$/i, '').split(/[-_\s]+/).filter(Boolean)
  let year = null
  let term = 'HT'
  let course = null
  const part = []
  for (const token of tokens) {
    const upper = token.toUpperCase()
    const short = upper.match(/^LA(\d\d)(NT)?$/)
    if (short) { year = 2000 + Number(short[1]); if (short[2]) term = 'NT'; continue }
    const long = upper.match(/^(20\d\d)(NT)?$/)
    if (long) { year = Number(long[1]); if (long[2]) term = 'NT'; continue }
    if (upper === 'NT') { term = 'NT'; continue }
    if (upper === 'HT') continue
    if (upper === 'LK' || upper === 'GK') { course = upper; continue }
    if (ignored.has(upper)) continue
    part.push(token)
  }
  if (!year || !course) { unparsed.push(file); return [] }
  const partLabel = part.join(' ')
  return [{ id: `${year}-${term}-${course}${partLabel ? `-${partLabel.replace(/\s+/g, '-')}` : ''}`, course, year, term, part: partLabel, file }]
})

if (unparsed.length > 0) {
  console.error('Jahr oder Kurs (LK/GK) nicht aus dem Dateinamen erkennbar:')
  for (const file of unparsed) console.error(`- ${file}`)
  process.exit(1)
}
const ids = new Set()
for (const exam of exams) {
  if (ids.has(exam.id)) { console.error(`Doppelte Prüfung ${exam.id}`); process.exit(1) }
  ids.add(exam.id)
}

exams.sort((a, b) => b.year - a.year || a.term.localeCompare(b.term) || a.course.localeCompare(b.course)
  || a.part.localeCompare(b.part, 'de', { numeric: true }))

fs.writeFileSync(target, `${JSON.stringify({ schemaVersion: 1, source: 'Dateinamen in local-material/mathe/', exams }, null, 2)}\n`)
console.log(`${exams.length} Mathe-Prüfungen nach ${target} geschrieben.`)
