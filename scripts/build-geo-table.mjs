// Erzeugt die Geo-Tabelle public.geo_ranges aus „DB-IP IP to City Lite“ (CC BY 4.0, https://db-ip.com).
//
// Aufruf: node scripts/build-geo-table.mjs <dbip-city-lite-JJJJ-MM.csv.gz>
//
// Die Datei lädt der Nutzer selbst von https://db-ip.com/db/download/ip-to-city-lite herunter.
// Übernommen werden nur Adressbereiche in Deutschland, Österreich und der Schweiz; direkt
// aufeinanderfolgende Bereiche mit gleichem Ort werden zusammengefasst. Ausgabe sind CSV-Dateien
// mit höchstens 100 000 Zeilen unter local-material/geo/ (nicht in Git), die im Supabase-Dashboard
// in die Tabelle geo_ranges importiert werden (siehe supabase/EINRICHTUNG.md).

import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import zlib from 'node:zlib'

const countries = new Set(['DE', 'AT', 'CH'])
const rowsPerFile = 100_000
const outDir = path.resolve('local-material/geo')

const input = process.argv[2]
if (!input || !fs.existsSync(input)) {
  console.error('Aufruf: node scripts/build-geo-table.mjs <dbip-city-lite-JJJJ-MM.csv.gz>')
  process.exit(1)
}

/** Eine CSV-Zeile nach RFC 4180 zerlegen (Felder in Anführungszeichen, "" als Anführungszeichen). */
export function parseCsvLine(line) {
  const fields = []
  let field = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') { field += '"'; i++ }
      else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === ',') { fields.push(field); field = '' }
    else field += char
  }
  fields.push(field)
  return fields
}

/** IP-Adresse als Zahl, damit lückenlos aufeinanderfolgende Bereiche erkannt werden. */
export function ipToBigInt(ip) {
  if (ip.includes('.') && !ip.includes(':')) {
    return ip.split('.').reduce((value, part) => (value << 8n) + BigInt(Number(part)), 0n)
  }
  const [head, tail = ''] = ip.split('::')
  const headParts = head ? head.split(':') : []
  const tailParts = ip.includes('::') && tail ? tail.split(':') : []
  const missing = 8 - headParts.length - tailParts.length
  const parts = [...headParts, ...Array(ip.includes('::') ? missing : 0).fill('0'), ...tailParts]
  if (parts.length !== 8) throw new Error(`Ungültige IPv6-Adresse: ${ip}`)
  return parts.reduce((value, part) => (value << 16n) + BigInt(parseInt(part || '0', 16)), 0n)
}

const csvField = (value) => /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value

fs.mkdirSync(outDir, { recursive: true })
for (const file of fs.readdirSync(outDir)) if (/^geo_ranges-\d+\.csv$/.test(file)) fs.rmSync(path.join(outDir, file))

const lines = readline.createInterface({ input: fs.createReadStream(input).pipe(zlib.createGunzip()), crlfDelay: Infinity })
let current = null
let total = 0
let written = 0
let fileIndex = 0
let out = null
const perCountry = {}

const flush = () => {
  if (!current) return
  if (!out || written % rowsPerFile === 0) {
    out?.end()
    fileIndex++
    out = fs.createWriteStream(path.join(outDir, `geo_ranges-${fileIndex}.csv`))
    out.write('ip_start,ip_end,country,region,city\n')
  }
  out.write([current.start, current.end, current.country, current.region, current.city].map(csvField).join(',') + '\n')
  written++
  perCountry[current.country] = (perCountry[current.country] ?? 0) + 1
  current = null
}

for await (const line of lines) {
  if (!line) continue
  total++
  const [start, end, , country, region, city] = parseCsvLine(line)
  if (start === 'ip_start') continue
  if (!countries.has(country)) { flush(); continue }
  const v6 = start.includes(':')
  if (current && current.v6 === v6 && current.country === country && current.region === region && current.city === city
    && ipToBigInt(start) === current.endValue + 1n) {
    current.end = end
    current.endValue = ipToBigInt(end)
    continue
  }
  flush()
  current = { start, end, endValue: ipToBigInt(end), v6, country, region, city }
}
flush()
out?.end()

console.log(`${total} Zeilen gelesen, ${written} Bereiche geschrieben (${Object.entries(perCountry).map(([c, n]) => `${c}: ${n}`).join(', ')}).`)
console.log(`${fileIndex} Datei(en) in ${outDir}`)
