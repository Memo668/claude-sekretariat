// Baut die eine Seite für das Artefakt: seite.html mit eingesetztem CSS, Logik und App.
// Start: node build.mjs  →  dist/sekretariat.html
//
// Platzhalter wie {{NAME}} kommen aus ../sekretariat.konfig (Zeilen KEY=Wert, legt install.sh an).
// Pfade unter deinem Benutzerordner werden als ~/… eingesetzt, so liest sie die Desktop-Schnittstelle.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const lies = name => readFileSync(join(root, 'src', name), 'utf8')

const KONFIG = join(root, '..', 'sekretariat.konfig')
const werte = {}
if (existsSync(KONFIG)) {
  for (const zeile of readFileSync(KONFIG, 'utf8').split('\n')) {
    const m = /^([A-Z_]+)=(.*)$/.exec(zeile.trim())
    if (m) werte[m[1]] = m[2].replace(/^"(.*)"$/, '$1')
  }
}
const home = homedir()
const tilde = v => (v === home ? '~' : v.startsWith(home + '/') ? '~' + v.slice(home.length) : v)
const fuellen = text =>
  text.replace(/\{\{([A-Z_]+)\}\}/g, (ganz, key) => {
    if (!(key in werte)) return ganz
    const v = werte[key]
    return ['ABLAGE', 'PRO_DIR', 'SKILL_DIR', 'VAULT'].includes(key) ? tilde(v) : v
  })

const css = lies('seite.css')
const logik = lies('logik.js')
const app = lies('app.js')
for (const [name, text] of [['logik.js', logik], ['app.js', app]]) {
  if (/<\/script/i.test(text)) throw new Error(`${name} enthält </script>`)
}
const html = fuellen(lies('seite.html').replace('/*CSS*/', () => css).replace('/*LOGIK*/', () => logik).replace('/*APP*/', () => app))
if (!html.slice(0, 8192).includes('<title>')) throw new Error('Titel fehlt in den ersten 8 KB')

const offen = [...new Set(html.match(/\{\{[A-Z_]+\}\}/g) || [])]
if (werte.SITZUNG_LINK === '') console.warn(`SITZUNG_LINK ist leer: Der Knopf „Sitzung öffnen“ geht erst, wenn der Link in ${KONFIG} steht.`)
if (offen.length) console.warn(`Noch nicht gesetzt: ${offen.join(', ')} (in ${KONFIG} eintragen und neu bauen)`)

mkdirSync(join(root, 'dist'), { recursive: true })
writeFileSync(join(root, 'dist', 'sekretariat.html'), html)
console.log(`dist/sekretariat.html: ${(html.length / 1024).toFixed(1)} KB`)
