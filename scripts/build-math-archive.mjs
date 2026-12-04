// Erzeugt src/content/math-archive.json aus den PDFs in local-material/mathe/.
// Kurs, Jahr, Termin, Vorschlag und Rechner stammen aus dem Dateinamen; das Sachgebiet aus der
// Überschrift auf den ersten Seiten (pdftotext, z. B. aus Git for Windows / Poppler). Die im Kopf
// genannten Rechner werden mit dem Dateinamen abgeglichen. Ins Ergebnis kommen nur Metadaten,
// keine Prüfungstexte; die PDFs liegen ausschließlich lokal bzw. im privaten Speicher unter mathe/.
// Aufruf: node scripts/build-math-archive.mjs
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'

const sourceDir = 'local-material/mathe/'
const target = 'src/content/math-archive.json'

const files = fs.existsSync(sourceDir)
  ? fs.readdirSync(sourceDir).filter((file) => file.toLowerCase().endsWith('.pdf')).sort()
  : []

// TR heißt in älteren Prüfungen der wissenschaftlich-technische Taschenrechner, später WTR.
const calculatorOrder = ['WTR', 'GTR', 'CAS']
const normalizeCalculator = (name) => (name === 'TR' ? 'WTR' : name)
const ignored = new Set(['M', 'MA', 'MAT', 'MATHE', 'AUFG', 'PRFL'])

const areas = [
  { id: 'analysis', heading: /^Analysis$/, field: 'Analysis' },
  { id: 'geometrie', heading: /^(Lineare Algebra|Analytische Geometrie)(\s*\/\s*(Lineare Algebra|Analytische Geometrie))?$/, field: 'Lineare Algebra' },
  { id: 'stochastik', heading: /^Stochastik$/, field: 'Stochastik' },
]

function pdfText(file) {
  const raw = execFileSync('pdftotext', ['-l', '3', '-enc', 'UTF-8', sourceDir + file, '-'], { maxBuffer: 16 * 1024 * 1024 })
  return raw.toString('utf8').replace(/­/g, '-')
}

const problems = []
const exams = files.flatMap((file) => {
  const tokens = file.replace(/\.pdf$/i, '').split(/[-_\s]+/).filter(Boolean)
  let year = null
  let term = null
  let course = null
  let proposal = null
  let cover = false
  const calculators = new Set()
  for (const token of tokens) {
    const upper = token.toUpperCase()
    const short = upper.match(/^LA(\d\d)(NT2?)?$/)
    if (short) { year = 2000 + Number(short[1]); term = short[2] ?? 'HT'; continue }
    const long = upper.match(/^(20\d\d)(NP)?$/)
    if (long) { year = Number(long[1]); term = long[2] ? 'NT' : 'HT'; continue }
    if (upper === 'LK' || upper === 'GK') { course = upper; continue }
    if (['TR', 'WTR', 'GTR', 'CAS'].includes(upper)) { calculators.add(normalizeCalculator(upper)); continue }
    if (upper === 'DECK') { cover = true; continue }
    if (/^[A-D]\d?(\.\d)?$/.test(upper)) { proposal = upper; continue }
    if (ignored.has(upper)) continue
    problems.push(`${file}: unbekannter Bestandteil „${token}“`)
  }
  if (!year || !term || !course || (!proposal && !cover)) { problems.push(`${file}: Jahr, Termin, Kurs oder Vorschlag nicht erkennbar`); return [] }

  const text = pdfText(file)
  const lines = text.split(/\r?\n/).map((line) => line.trim())
  // Rechner laut Kopfzeile, z. B. „Leistungskurs (TR / GTR / CAS)“ oder „Mathematik (WTR)“
  const header = text.match(/(?:Leistungskurs|Grundkurs|Mathematik)\s*\(([A-Z /]+)\)/)
  const headerCalculators = header ? [...new Set(header[1].split('/').map((name) => normalizeCalculator(name.trim())))].sort() : []
  const calculatorList = calculatorOrder.filter((name) => calculators.has(name))
  if (headerCalculators.join() !== [...calculatorList].sort().join()) {
    problems.push(`${file}: Rechner im Dateinamen (${calculatorList.join('/') || 'keine'}) und im Kopf (${headerCalculators.join('/') || 'keine'}) weichen ab`)
  }

  let area = null
  const toolFree = /hilfsmittelfreie[rn]? Teil/.test(text)
  if (cover) area = null
  else if (toolFree) area = 'hilfsmittelfrei'
  else {
    // Überschrift als eigene Zeile; sonst die Angabe „aus dem Fachgebiet …“ in den Hinweisen
    let found = areas.filter(({ heading }) => lines.some((line) => heading.test(line))).map(({ id }) => id)
    if (found.length === 0) found = areas.filter(({ field }) => text.replace(/\s+/g, ' ').includes(`aus dem Fachgebiet ${field}`)).map(({ id }) => id)
    if (found.length === 1) area = found[0]
    else problems.push(`${file}: Sachgebiet nicht eindeutig (${found.join(', ') || 'keins gefunden'})`)
  }

  const id = `${year}-${term}-${course}-${cover ? 'DECK' : proposal}`
  return [{ id, course, year, term, proposal: cover ? null : proposal, cover, area, calculators: calculatorList, file }]
})

const ids = new Set()
for (const exam of exams) {
  if (ids.has(exam.id)) problems.push(`Doppelte Prüfung ${exam.id}`)
  ids.add(exam.id)
}
if (problems.length > 0) {
  console.error('Die Mathe-Liste wurde nicht geschrieben:')
  for (const problem of problems) console.error(`- ${problem}`)
  process.exit(1)
}

const termOrder = { HT: 0, NT: 1, NT2: 2 }
exams.sort((a, b) => b.year - a.year || termOrder[a.term] - termOrder[b.term] || a.course.localeCompare(b.course)
  || Number(b.cover) - Number(a.cover) || (a.proposal ?? '').localeCompare(b.proposal ?? '', 'de', { numeric: true }))

fs.writeFileSync(target, `${JSON.stringify({ schemaVersion: 2, source: 'local-material/mathe/ (Dateinamen und Kopfzeilen der PDFs)', exams }, null, 2)}\n`)
console.log(`${exams.length} Mathe-Dateien nach ${target} geschrieben.`)
