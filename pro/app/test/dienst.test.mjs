// Prüft den Sekretariat-Dienst im Probebetrieb (SEK_TROCKEN=1: hakt nichts ab, fragt nichts an)
// und die Kalender- und Gesprächslogik der App. Schreibt nur in einen Ordner unter /tmp bzw. TMPDIR.
// Start: node --test test/dienst.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, appendFileSync, readFileSync, existsSync } from 'node:fs'
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const SEK = require('../src/logik.js')
const DIENST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dienst', 'sekretariat-dienst.zsh')

const KOPF = '---\ntags: [test]\n---\n\n## Eingang\n\n'

function sandbox(zeilen) {
  const dir = mkdtempSync(join(tmpdir(), 'sek-dienst-'))
  const antw = join(dir, 'antworten.md')
  writeFileSync(antw, KOPF + zeilen.map(z => `${z}\n`).join(''))
  return { dir, antw, lz: join(dir, 'lz') }
}

function starte(sb) {
  const env = { ...process.env, SEK_LAUFZEIT: sb.lz, SEK_ANTWORTEN: sb.antw, SEK_TROCKEN: '1' }
  const cp = spawn('/bin/zsh', [DIENST], { env })
  let out = ''
  cp.stdout.on('data', c => (out += c))
  const ende = new Promise(res => cp.on('close', code => res({ code, out })))
  return { cp, ende }
}

const warte = ms => new Promise(r => setTimeout(r, ms))

test('Dienst weckt bei einer Frage und gibt nur die offenen Zeilen aus', { timeout: 60000 }, async () => {
  const sb = sandbox(['- 28.11. 10:00 · Frage · alt', '- 28.11. 10:01 · Sekretariat · beantwortet'])
  const { cp, ende } = starte(sb)
  await warte(5000)
  assert.equal(cp.exitCode, null, 'Dienst darf ohne neue Eingabe nicht enden')
  appendFileSync(sb.antw, '- 28.11. 10:05 · Mappe · Garten: Später (ruht bis 1.12.)\n')
  appendFileSync(sb.antw, '- 28.11. 10:05 · Erinnerung · Fremd [ABCDEFGH-0000-1111]\n')
  await warte(5000)
  assert.equal(cp.exitCode, null, '„Später“ und Erinnerungen wecken nicht')
  appendFileSync(sb.antw, '- 28.11. 10:06 · Frage · Was steht Montag an? · iPhone\n')
  const { code, out } = await ende
  assert.equal(code, 0)
  assert.match(out, /Was steht Montag an\? · iPhone/)
  assert.doesNotMatch(out, /alt|Später|Fremd/)
  const puls = JSON.parse(readFileSync(join(sb.lz, 'dienst.json'), 'utf8'))
  assert.equal(puls.zustand, 'geweckt')
  // Eine fremde ID wird nie abgehakt
  assert.ok(!existsSync(join(sb.lz, 'trocken.log')) || !/ABCDEFGH/.test(readFileSync(join(sb.lz, 'trocken.log'), 'utf8')))
})

test('Dienst wacht sofort auf, wenn beim Start schon etwas offen ist', { timeout: 30000 }, async () => {
  const sb = sandbox(['- 28.11. 10:01 · Sekretariat · ok', '- 28.11. 10:02 · Notiz · Bitte Zahnarzt eintragen'])
  const { ende } = starte(sb)
  const { code, out } = await ende
  assert.equal(code, 0)
  assert.match(out, /Bitte Zahnarzt eintragen/)
})

test('App und Dienst sehen dieselben offenen Eingaben', () => {
  const md = KOPF + ['- 28.11. 10:00 · Frage · alt', '- 28.11. 10:01 · Sekretariat · ok', '- 28.11. 10:02 · Erinnerung · X [ABCDEFGH-1]', '- 28.11. 10:03 · Freigabe · Kalender', '- 28.11. 10:04 · Mappe · A: Später (ruht bis 1.12.)', '- 28.11. 10:05 · Tagesform · Gut'].join('\n')
  const offen = SEK.offeneEingaben(SEK.gespraechOf(md))
  assert.deepEqual(offen.map(z => z.art), ['Tagesform'])
})

test('Kalender: nie gesperrte Kalender, nie Google, nie Kontodaten', () => {
  const gesperrt = SEK.GESPERRTE_KALENDER[0] || 'Gesperrt (Probe)'
  if (!SEK.GESPERRTE_KALENDER.length) SEK.GESPERRTE_KALENDER.push(gesperrt)
  const k = SEK.parseKalender(JSON.stringify({
    zugriff: 'voll',
    kalender: ['Privat', gesperrt, 'Google Arbeit'],
    termine: [
      { titel: 'Zahnarzt', start: '2026-11-30T10:00', ende: '2026-11-30T11:00', ganztag: false, kalender: 'Privat' },
      { titel: 'Geburtstag', start: '2026-11-29T00:00', ende: '2026-11-30T00:00', ganztag: true, kalender: gesperrt },
      { titel: 'Termin', start: '2026-11-29T09:00', ende: '2026-11-29T10:00', ganztag: false, kalender: 'Google Arbeit' },
      { titel: 'Kontostand prüfen', start: '2026-11-29T09:00', ende: '2026-11-29T09:30', ganztag: false, kalender: 'Privat' },
      { titel: 'Rechnung 49,90 € fällig', start: '2026-12-01T00:00', ende: '2026-12-02T00:00', ganztag: true, kalender: 'Privat' },
    ],
  }))
  assert.deepEqual(k.kalender, ['Privat'])
  assert.deepEqual(k.termine.map(t => t.titel), ['Zahnarzt', 'Rechnung fällig'])
  assert.equal(SEK.termineAm(k.termine, '2026-12-01').length, 1)
  assert.equal(SEK.termineAm(k.termine, '2026-12-02').length, 0)
})

test('Strahl: Termine füllen nur auf, Fristen gehen vor', () => {
  const frist = Array.from({ length: 7 }, (_, i) => ({ key: `f${i}`, titel: `Frist ${i}`, offset: i + 3, istFrist: true, art: '' }))
  const kal = Array.from({ length: 5 }, (_, i) => ({ key: `k${i}`, titel: `Termin ${i}`, offset: i, istFrist: false, art: 'termin' }))
  const s = SEK.strahlMitTerminen(frist, kal, 8)
  assert.equal(s.zeilen.length, 8)
  assert.equal(s.zeilen.filter(z => z.istFrist).length, 7)
  assert.equal(s.alle.length, 12)
})

test('Strahl: dieselbe Sache am selben Tag nur einmal', () => {
  const rows = [
    { titel: 'Paket in der Packstation am Bahnhof abholen', offset: 5, istFrist: true, art: '', punkt: { kind: 'erinnerung' } },
    { titel: 'Router: Zugangsdaten eintragen', offset: 5, istFrist: true, art: '', punkt: { kind: 'erinnerung' } },
    { titel: 'Paket in der Packstation 123, Bahnhofstraße 1, Musterstadt abholen', offset: 5, istFrist: true, art: '', punkt: { kind: 'frist' } },
    { titel: 'Anbieter: Umzug der Festnetznummer', offset: 5, istFrist: false, art: 'andere', punkt: null },
    { titel: 'Brief an die Versicherung', offset: 2, istFrist: true, art: '' },
    { titel: 'Brief an den Vermieter', offset: 2, istFrist: true, art: '' },
  ]
  const e = SEK.strahlEindeutig(rows)
  assert.equal(e.length, 5)
  assert.equal(e.filter(z => /Paket/.test(z.titel)).length, 1)
  assert.equal(e.find(z => /Paket/.test(z.titel)).punkt.kind, 'erinnerung')
})

test('Dienst-Zustand aus dem Puls', () => {
  const now = 1_800_000_000_000
  assert.equal(SEK.dienstZustand(JSON.stringify({ zustand: 'hört zu', puls: now / 1000 - 5 }), 0, now).zustand, 'live')
  assert.equal(SEK.dienstZustand(JSON.stringify({ zustand: 'hört zu', puls: now / 1000 - 90 }), 0, now).zustand, 'aus')
  assert.equal(SEK.dienstZustand(JSON.stringify({ zustand: 'geweckt', puls: now / 1000 - 60 }), 0, now).zustand, 'geweckt')
  assert.equal(SEK.dienstZustand('kaputt', 0, now).zustand, 'aus')
  assert.equal(SEK.erinnerungInhalt('Titel', 'nicht gültig!'), '')
})

test('Kalender-Leser am echten Mac: nie gesperrte Kalender, nie Google', { timeout: 60000 }, () => {
  const out = execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', join(dirname(fileURLToPath(import.meta.url)), '..', 'dienst', 'kalender.js'), 'termine', '14'], { encoding: 'utf8' })
  const d = JSON.parse(out)
  if (d.zugriff !== 'voll') return
  const namen = new Set([...d.kalender, ...d.termine.map(t => t.kalender)])
  for (const n of namen) assert.ok(!SEK.kalGesperrt(n), `Kalender ${n} darf nicht gelesen werden`)
  for (const t of d.termine) assert.ok(d.kalender.includes(t.kalender), `Termin aus nicht erlaubtem Kalender ${t.kalender}`)
})
