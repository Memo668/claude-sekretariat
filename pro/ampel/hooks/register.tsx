// Sekretariat-Ampel, Stand „Arbeitsplatz v2“: ein Bereich neben dem Chat mit Werkzeugleiste,
// Seitenleiste (Ansichten, Lagebericht, Sitzungen, Woche), Mitte (Plan, Strahl, Agenda) und
// Inspektor (Mappe, Wartet auf andere, Ohne Datum); dazu eine Zeile über dem Eingabefeld und die
// Tagesform im Systemprompt. Kein Netz, kein Modell-Aufruf: ein Turn entsteht nur, wenn du
// in der Mappe antwortet.

import { atom, read, update } from 'claude-code'
import type { ElementTable, EngineInterface, Register, RenderChildren, RenderElement, Timer } from 'claude-code'

import type { Arbeitsplatz, Gesendet, Herkunft, Mappenpunkt, Merk, PlanEintrag, Punkt, Reminder, Tagesform, Wartend } from '../types'
import {
  EMPTY_PLATZ,
  ampelWort,
  asDaten,
  asPlaene,
  eiligOf,
  entscheidenTag,
  grundOf,
  hinweisOf,
  iconSvg,
  inTagen,
  kurz,
  kwOf,
  langDatum,
  mappeMarken,
  mitDaten,
  parseArbeitsplatz,
  planStand,
  planVorschlag,
  planZusatz,
  pruneDaten,
  prunePlaene,
  spalten,
  spaltenDatum,
  strahlBand,
  strahlPixels,
  tippIndex,
  wochenIndex,
  wochenSvg,
  wochenZahlen,
  zielTag,
} from './arbeitsplatz'
import type { PlanStand, Spalten } from './arbeitsplatz'
import {
  BLUE,
  COLOR,
  EMPTY_MERK,
  MUTED,
  STALE_MS,
  PROJEKT,
  THEMEN,
  VORRANG,
  addDays,
  asMerk,
  asSavedForm,
  asSent,
  calmOf,
  cleanAnswer,
  dayLabel,
  daysBetween,
  formFor,
  formSentence,
  hashOf,
  isBoteStill,
  isHart,
  isVorrangUeberfaellig,
  isMeilenstein,
  isSessionAddress,
  isUndated,
  ohneBetrag,
  parseBote,
  parseReminders,
  parseRuecksprache,
  parseWiedervorlage,
  placeOf,
  pointId,
  pruneMerk,
  pruneSent,
  punkteOf,
  shortDate,
  shorten,
  signOf,
  sortByPlace,
  sourceSuffix,
  stampLabel,
  strahlLine,
  strahlPoints,
  summary,
  timeOf,
  todayOf,
  topicAmpel,
  weekdayOf,
} from './logic'

const PANE = 'sekretariat'
const TITLE = 'Sekretariat'
const FORM_KEY = 'tagesform'
const MERK_KEY = 'merk'
const SENT_KEY = 'gesendet'
const PLAENE_KEY = 'plaene'
const DATEN_KEY = 'daten'
// Diese Pfade setzt install.sh.
const SCRIPT = '{{SKILL_DIR}}/erinnerung.js'
const OSA = ['osascript', '-l', 'JavaScript', SCRIPT]
const BEREICH = '{{ABLAGE}}'
const RUECKSPRACHE = `${BEREICH}/Sekretariat - Rücksprache.md`
const WIEDERVORLAGE = `${BEREICH}/Sekretariat - Wiedervorlage.md`
const ARBEITSPLATZ = `${BEREICH}/Sekretariat - Arbeitsplatz.md`
const EVERY_FIVE_MINUTES = 5 * 60 * 1000

// Jede Quelle hat ihren eigenen Stand. Die Marken wechseln, wenn sich die Form ändert.
const erinnerungen = atom({ plugin: 'sekretariat-ampel', key: 'erinnerungen' } as const, null, { shape: 'erinnerungen-1' })
const ruecksprache = atom({ plugin: 'sekretariat-ampel', key: 'ruecksprache' } as const, null, { shape: 'ruecksprache-2' })
const wiedervorlage = atom({ plugin: 'sekretariat-ampel', key: 'wiedervorlage' } as const, null, { shape: 'wiedervorlage-2' })
const arbeitsplatz = atom({ plugin: 'sekretariat-ampel', key: 'arbeitsplatz' } as const, null, { shape: 'arbeitsplatz-1' })
const jetzt = atom({ plugin: 'sekretariat-ampel', key: 'jetzt' } as const, 0)
const saved = atom({ plugin: 'sekretariat-ampel', key: 'form' } as const, null, { shape: 'form-1' })
const showAll = atom({ plugin: 'sekretariat-ampel', key: 'showAll' } as const, false)
const ansicht = atom({ plugin: 'sekretariat-ampel', key: 'ansicht' } as const, 'agenda')
const pull = atom({ plugin: 'sekretariat-ampel', key: 'pull' } as const, {}, { shape: 'pull-1' })
const sent = atom({ plugin: 'sekretariat-ampel', key: 'sent' } as const, {}, { shape: 'sent-2' })
const merk = atom({ plugin: 'sekretariat-ampel', key: 'merk' } as const, EMPTY_MERK, { shape: 'merk-1' })
const plaene = atom({ plugin: 'sekretariat-ampel', key: 'plaene' } as const, {}, { shape: 'plaene-1' })
const daten = atom({ plugin: 'sekretariat-ampel', key: 'daten' } as const, {}, { shape: 'daten-1' })
const drafts = atom({ plugin: 'sekretariat-ampel', key: 'drafts' } as const, {}, { shape: 'drafts-1' })
const fields = atom({ plugin: 'sekretariat-ampel', key: 'fields' } as const, {}, { shape: 'fields-1' })
const expanded = atom({ plugin: 'sekretariat-ampel', key: 'expanded' } as const, {}, { shape: 'expanded-1' })
const zeigen = atom({ plugin: 'sekretariat-ampel', key: 'zeigen' } as const, {}, { shape: 'zeigen-1' })
const limitHint = atom({ plugin: 'sekretariat-ampel', key: 'limitHint' } as const, false)
const notiert = atom({ plugin: 'sekretariat-ampel', key: 'notiert' } as const, {}, { shape: 'notiert-1' })
const geoeffnet = atom({ plugin: 'sekretariat-ampel', key: 'geoeffnet' } as const, {}, { shape: 'geoeffnet-1' })
const pick = atom({ plugin: 'sekretariat-ampel', key: 'pick' } as const, false)
const schritt = atom({ plugin: 'sekretariat-ampel', key: 'schritt' } as const, '')
const strahlNeu = atom({ plugin: 'sekretariat-ampel', key: 'strahlNeu' } as const, true)
const balken = atom({ plugin: 'sekretariat-ampel', key: 'balken' } as const, null as number | null)

type Ui = ElementTable

// ---------- Daten lesen ----------

let queue: Promise<void> = Promise.resolve()
/** Der Griff des Takts; vor dem Neuanlegen gestoppt, damit nach einem zweiten session.start nichts doppelt läuft. */
let timer: Timer | undefined
let strahlTimer: Timer | undefined
let balkenTimer: Timer | undefined

/** Liest alle Quellen neu; Durchgänge laufen nacheinander. */
function reload($: EngineInterface): Promise<void> {
  queue = queue.then(() => load($)).catch(() => undefined)
  return queue
}

async function load($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  const today = todayOf(now)
  await update($, jetzt, () => now)
  await loadErinnerungen($, now)
  await loadRuecksprache($, now, today)
  await loadWiedervorlage($, now, today)
  await loadArbeitsplatz($, now)
  const before = await read($, merk)
  const pruned = pruneMerk(before, today)
  if (JSON.stringify(pruned) !== JSON.stringify(before)) await saveMerk($, () => pruned)
  const plans = await read($, plaene)
  const keptPlans = prunePlaene(plans, today)
  if (Object.keys(keptPlans).length !== Object.keys(plans).length) await savePlaene($, () => keptPlans)
  const dates = await read($, daten)
  const keptDates = pruneDaten(dates, today)
  if (Object.keys(keptDates).length !== Object.keys(dates).length) await saveDaten($, () => keptDates)
}

async function loadErinnerungen($: EngineInterface, now: number): Promise<void> {
  const error = 'Die Erinnerungen ließen sich gerade nicht lesen.'
  try {
    const run = await $.process.run([...OSA, 'list'], { timeoutMs: 60_000 })
    if (run.exitCode !== 0) throw new Error('exit')
    const value = parseReminders(run.stdout)
    await update($, erinnerungen, () => ({ value, readAt: now, error: '' }))
  } catch {
    await update($, erinnerungen, prev => (prev ? { ...prev, error } : { value: [], readAt: 0, error }))
  }
}

async function loadRuecksprache($: EngineInterface, now: number, today: string): Promise<void> {
  const error = 'Die Rücksprache ließ sich gerade nicht lesen.'
  try {
    const markdown = await $.fs.read(RUECKSPRACHE)
    const mappe = parseRuecksprache(markdown)
    await update($, ruecksprache, () => ({ value: { mappe, bote: parseBote(markdown, today) }, readAt: now, error: '' }))
    // Ändert sich die Zeile oder verschwindet sie, gilt die Antwort als verarbeitet.
    const before = await read($, sent)
    const kept = pruneSent(before, mappe)
    if (Object.keys(kept).length !== Object.keys(before).length) {
      await update($, sent, () => kept)
      await $.store.set(SENT_KEY, kept).catch(() => undefined)
    }
  } catch {
    await update($, ruecksprache, prev => (prev ? { ...prev, error } : { value: { mappe: [], bote: '' }, readAt: 0, error }))
  }
}

async function loadWiedervorlage($: EngineInterface, now: number, today: string): Promise<void> {
  const error = 'Die Wiedervorlage ließ sich gerade nicht lesen.'
  try {
    const markdown = await $.fs.read(WIEDERVORLAGE)
    const value = { rows: parseWiedervorlage(markdown, today) }
    await update($, wiedervorlage, () => ({ value, readAt: now, error: '' }))
  } catch {
    await update($, wiedervorlage, prev => (prev ? { ...prev, error } : { value: { rows: [] }, readAt: 0, error }))
  }
}

async function loadArbeitsplatz($: EngineInterface, now: number): Promise<void> {
  const error = 'Die Arbeitsplatz-Datei ließ sich gerade nicht lesen.'
  try {
    const value = parseArbeitsplatz(await $.fs.read(ARBEITSPLATZ))
    await update($, arbeitsplatz, () => ({ value, readAt: now, error: '' }))
  } catch {
    await update($, arbeitsplatz, prev => (prev ? { ...prev, error } : { value: EMPTY_PLATZ, readAt: 0, error }))
  }
}

// ---------- Handeln ----------

async function saveMerk($: EngineInterface, fn: (m: Merk) => Merk): Promise<void> {
  await update($, merk, m => fn(m ?? EMPTY_MERK))
  await $.store.set(MERK_KEY, await read($, merk)).catch(() => undefined)
}

async function savePlaene($: EngineInterface, fn: (all: Record<string, PlanEintrag>) => Record<string, PlanEintrag>): Promise<void> {
  await update($, plaene, all => fn(all ?? {}))
  await $.store.set(PLAENE_KEY, await read($, plaene)).catch(() => undefined)
}

async function saveDaten($: EngineInterface, fn: (all: Record<string, string>) => Record<string, string>): Promise<void> {
  await update($, daten, all => fn(all ?? {}))
  await $.store.set(DATEN_KEY, await read($, daten)).catch(() => undefined)
}

/** Eine stille Notiz an die Sitzung, ohne Turn. */
async function note($: EngineInterface, text: string): Promise<void> {
  // Nicht darauf warten: Die Zeile kann bis zum nächsten Turn liegen, ein Knopf darf daran nicht hängen.
  void $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } }).catch(() => undefined)
}

const todayNow = async ($: EngineInterface) => todayOf(await $.clock.now())

/** Merkt sich den heutigen Balken vor dem Abhaken, damit er danach einmal wächst. */
async function mitBalken($: EngineInterface, action: () => Promise<void>): Promise<void> {
  const today = await todayNow($)
  const reminders = (await read($, erinnerungen))?.value ?? []
  const before = wochenZahlen(reminders, (await read($, merk)) ?? EMPTY_MERK, today)[wochenIndex(today)] ?? 0
  await update($, balken, () => before)
  await action()
  balkenTimer?.cancel()
  balkenTimer = $.clock.after(700, () => {
    void update($, balken, () => null)
  })
}

/** Erledigt: eine Erinnerung hakt osascript ab, eine Frist wird lokal ausgeblendet und still vermerkt. */
async function markDone($: EngineInterface, p: Punkt): Promise<void> {
  await mitBalken($, async () => {
    if (p.kind === 'frist') {
      const today = await todayNow($)
      await saveMerk($, m => ({ ...m, erledigt: { ...m.erledigt, [p.id]: today } }))
      await note($, `Aus dem Bereich: Frist „${p.title}“ (${shortDate(p.deadline)}) als erledigt gemeldet.`)
      $.ui.toast('Als erledigt vermerkt')
      return
    }
    try {
      const run = await $.process.run([...OSA, 'done', p.id], { timeoutMs: 60_000 })
      $.ui.toast(run.exitCode === 0 ? 'Abgehakt' : 'Abhaken hat nicht geklappt.')
    } catch {
      $.ui.toast('Abhaken hat nicht geklappt.')
    }
    await reload($)
  })
}

/** Morgen: der Punkt fehlt bis morgen in der Agenda. */
async function postpone($: EngineInterface, p: Punkt): Promise<void> {
  const tomorrow = addDays(await todayNow($), 1)
  await saveMerk($, m => ({ ...m, morgen: { ...m.morgen, [p.key]: tomorrow } }))
}

/**
 * Öffnet die Sitzung in der Desktop-App: `open <adresse>`, ohne Shell. Läuft nur für eine
 * Adresse, die die Sicherheitsregel besteht (isSessionAddress).
 */
async function openSession($: EngineInterface, href: string): Promise<void> {
  if (!isSessionAddress(href)) return
  try {
    const run = await $.process.run(['open', href], { timeoutMs: 30_000 })
    if (run.exitCode !== 0) {
      $.ui.toast('Konnte die Sitzung nicht öffnen.')
      return
    }
    await update($, geoeffnet, all => ({ ...all, [href]: true }))
  } catch {
    $.ui.toast('Konnte die Sitzung nicht öffnen.')
  }
}

/** Schickt den Wortlaut an die Sitzung; vermerkt ihn erst, wenn submit ihn angenommen hat. */
async function submitToSession($: EngineInterface, p: Mappenpunkt, answer: string, prompt: string): Promise<boolean> {
  let dropped = ''
  try {
    const result = await $.prompt.submit({ text: prompt, asUser: true })
    if (result.drop !== undefined) dropped = result.drop || 'abgelehnt'
  } catch {
    $.ui.toast('Die Antwort ließ sich nicht schicken.')
    return false
  }
  if (dropped) {
    $.ui.toast(`Nicht geschickt: ${shorten(dropped, 120)}`)
    return false
  }
  const entry: Gesendet = { text: answer, prompt, at: await $.clock.now(), line: p.line }
  await update($, sent, all => ({ ...all, [p.topic]: entry }))
  await $.store.set(SENT_KEY, await read($, sent)).catch(() => undefined)
  $.ui.toast('An das Sekretariat geschickt')
  return true
}

/** Eine Antwort der Mappe: geht als Entscheidung an die Sitzung, gleicher Wortlaut wie bisher. */
async function decide($: EngineInterface, p: Mappenpunkt, answer: string): Promise<void> {
  await submitToSession($, p, answer, `Entscheidung aus der Mappe: ${p.topic}: ${answer}${sourceSuffix(p.source)}`)
}

/** Später: kein Turn, drei Tage Ruhe und eine stille Notiz. */
async function later($: EngineInterface, p: Mappenpunkt): Promise<void> {
  const until = addDays(await todayNow($), 3)
  await saveMerk($, m => ({ ...m, spaeter: { ...m.spaeter, [p.topic]: until } }))
  await note($, `Aus dem Bereich: „${p.topic}“ auf später gestellt.`)
}

/** Erneut senden: derselbe Wortlaut noch einmal. */
async function resend($: EngineInterface, p: Mappenpunkt): Promise<void> {
  const before = (await read($, sent))[p.topic]
  if (before) await submitToSession($, p, before.text, before.prompt)
}

/** Merkt sich, was im Feld steht, und nimmt den Hinweis weg, sobald getippt wird. */
async function typed($: EngineInterface, p: Mappenpunkt, value: string): Promise<void> {
  const key = p.topic
  await update($, drafts, all => ({ ...all, [key]: value }))
  if ((await read($, fields))[key]?.isEmpty) {
    await update($, fields, all => ({ ...all, [key]: { runs: all[key]?.runs ?? 0, isEmpty: false } }))
  }
}

/** Schickt die eigene Antwort; ein leeres Feld sendet nichts. */
async function sendAnswer($: EngineInterface, p: Mappenpunkt, raw: string): Promise<void> {
  const key = p.topic
  const text = cleanAnswer(raw)
  if (text === '') {
    await update($, fields, all => ({ ...all, [key]: { runs: all[key]?.runs ?? 0, isEmpty: true } }))
    return
  }
  const isSent = await submitToSession($, p, text, `Antwort aus der Mappe: ${p.topic}: ${text}${sourceSuffix(p.source)}`)
  if (!isSent) return
  await update($, drafts, all => ({ ...all, [key]: '' }))
  await update($, fields, all => ({ ...all, [key]: { runs: (all[key]?.runs ?? 0) + 1, isEmpty: false } }))
}

/** Ein Wechsel setzt nur einen unbestätigten Plan auf den neuen Vorschlag; ein bestätigter bleibt. */
async function setForm($: EngineInterface, form: Tagesform): Promise<void> {
  const now = await $.clock.now()
  const today = todayOf(now)
  const ziel = zielTag(now)
  const value = { date: today, form }
  await $.store.set(FORM_KEY, value)
  await update($, saved, () => value)
  await update($, showAll, () => false)
  await update($, pull, () => ({}))
  await update($, ansicht, () => 'agenda')
  await update($, limitHint, () => false)
  if ((await read($, plaene))[ziel]?.isConfirmed === false) {
    await savePlaene($, all => Object.fromEntries(Object.entries(all).filter(([day]) => day !== ziel)))
  }
  // Der Systemprompt eines laufenden Fadens bleibt stehen; die Notiz sagt den Wechsel sofort.
  await note($, formSentence(form, today))
}

async function setAnsicht($: EngineInterface, next: string): Promise<void> {
  await update($, limitHint, () => false)
  await update($, ansicht, () => next)
}

async function planBestaetigen($: EngineInterface, ziel: string, items: Punkt[]): Promise<void> {
  await savePlaene($, all => ({ ...all, [ziel]: { ids: items.map(p => p.key), isConfirmed: true, isEdited: false } }))
  await update($, limitHint, () => false)
  await note($, `Aus dem Bereich: Plan für ${dayLabel(ziel)} bestätigt: ${items.map(p => p.title).join(', ')}.`)
}

async function planRaus($: EngineInterface, ziel: string, ids: string[], key: string): Promise<void> {
  await update($, limitHint, () => false)
  await savePlaene($, all => ({
    ...all,
    [ziel]: { ids: (all[ziel]?.ids ?? ids).filter(id => id !== key), isConfirmed: false, isEdited: true },
  }))
}

async function planRein($: EngineInterface, ziel: string, plan: PlanStand, open: Set<string>, key: string): Promise<void> {
  await update($, limitHint, () => false)
  await savePlaene($, all => {
    const current = (all[ziel]?.ids ?? plan.ids).filter(id => open.has(id))
    if (current.includes(key) || current.length >= plan.limit) return all
    return { ...all, [ziel]: { ids: [...current, key], isConfirmed: false, isEdited: true } }
  })
}

/** „nachfassen“: kein Turn, eine stille Notiz, die Zeile sagt „Notiert“. */
async function nachfassen($: EngineInterface, w: Wartend, key: string): Promise<void> {
  await update($, notiert, all => ({ ...all, [key]: true }))
  await note($, `Aus dem Bereich: Bei ${w.wer} nachfassen (${w.was}).`)
}

/** „Datum setzen“: merkt das Datum lokal, die Erinnerung selbst bleibt unverändert. */
async function datumSetzen($: EngineInterface, items: Punkt[], day: string): Promise<void> {
  await saveDaten($, all => ({ ...all, ...Object.fromEntries(items.map(p => [p.key, day])) }))
  await update($, pick, () => false)
  for (const p of items) await note($, `Aus dem Bereich: Datum für „${p.title}“ auf ${dayLabel(day)} gesetzt.`)
}

async function schrittWaehlen($: EngineInterface, wahl: string): Promise<void> {
  await update($, schritt, () => wahl)
  await note($, `Aus dem Bereich: Heute ein Schritt für ${wahl}.`)
}

/** So lange wartet ein Knopf höchstens. Die Engine bricht ihn nach 10 Sekunden ab. */
const PRESS_WAIT_MS = 8_000

/** Führt eine Knopf-Aktion aus, ohne das Zeitlimit zu reißen. Was länger dauert, läuft im Hintergrund weiter. */
async function withinBudget($: EngineInterface, action: () => unknown): Promise<void> {
  let wait: Timer | undefined
  const work = Promise.resolve()
    .then(action)
    .then(() => undefined)
    .catch(() => $.ui.toast('Das hat gerade nicht geklappt.'))
  const limit = new Promise<void>(resolve => {
    wait = $.clock.after(PRESS_WAIT_MS, resolve)
  })
  await Promise.race([work, limit])
  wait?.cancel()
}

/** Ein Knopf: Er kehrt spätestens nach PRESS_WAIT_MS zurück. */
const act = ($: EngineInterface, action: () => unknown) => () => withinBudget($, action)

// ---------- Was die Ansicht braucht ----------

/**
 * Alles zum Zeichnen, nur aus dem Zustand. `isRich` ist falsch im Terminal, `canHover` nur auf dem
 * Desktop wahr. `$` reist als eigener Parameter mit: in einem Objekt lädt die Engine es nicht.
 */
type View = {
  ui: Ui
  surface: string
  isRich: boolean
  canHover: boolean
  sp: Spalten
  now: number
  today: string
  ziel: string
  form: Tagesform
  /** Alle offenen Punkte */
  punkte: Punkt[]
  /** Offen und nicht auf morgen geschoben */
  offen: Punkt[]
  reminders: Reminder[]
  mappe: Mappenpunkt[]
  merk: Merk
  platz: Arbeitsplatz
  ansicht: string
  thema: string | null
  isCalm: boolean
  plan: PlanStand
  limitHint: boolean
  pull: Record<string, boolean>
  notiert: Record<string, boolean>
  geoeffnet: Record<string, boolean>
  isPicking: boolean
  schritt: string
  isStrahlNeu: boolean
  balken: number | null
  sent: Record<string, Gesendet>
  fields: Record<string, { runs: number; isEmpty: boolean }>
  expanded: Record<string, boolean>
  zeigen: Record<string, boolean>
}

const FILL = '#8e8e931f'
const FILL2 = '#8e8e9338'
const LINE = '#8e8e9333'
const SIDE_FILL = '#8e8e930f'
const NBSP = ' '
const LONG_CONTEXT = 150

const sessionOf = (p: Mappenpunkt) => (p.source.kind === 'sitzung' && isSessionAddress(p.source.href) ? p.source.href : null)

/** Die drei Gruppen der Mappe: offen, ruhend, nur in ihrer Sitzung. */
function mappeTeile(v: Pick<View, 'mappe' | 'merk' | 'today' | 'zeigen'>) {
  const restUntil = (p: Mappenpunkt) => v.merk.spaeter[p.topic] ?? ''
  const isLocalRest = (p: Mappenpunkt) => restUntil(p) > v.today
  const isFileRest = (p: Mappenpunkt) => p.isResting && v.zeigen[p.topic] !== true
  return {
    restUntil,
    isLocalRest,
    there: v.mappe.filter(p => p.isOnlyThere),
    resting: v.mappe.filter(p => !p.isOnlyThere && (isLocalRest(p) || p.isResting)),
    active: v.mappe.filter(p => !p.isOnlyThere && !isLocalRest(p) && !isFileRest(p)),
  }
}

// ---------- Bausteine ----------

function hairline(v: View) {
  const { Box } = v.ui
  return v.isRich ? <Box height={0.05} flexShrink={0} backgroundColor={LINE} /> : null
}

/** Zeilen, je mit einer feinen Linie dazwischen. */
function lined(v: View, items: (RenderElement | null | false)[]) {
  return items.filter(item => item !== null && item !== false).flatMap((item, i) => (i === 0 ? [item] : [hairline(v), item]))
}

/** Ein Text-Knopf ohne Rahmen, blau wie die Links der Vorlage. */
function link(v: View, key: string, label: string, onPress: () => Promise<void>) {
  const { Button, Text } = v.ui
  return (
    <Button key={key} plain label={label} onPress={onPress}>
      <Text color={BLUE} size="footnote">
        {label}
      </Text>
    </Button>
  )
}

/** Ein Knopf mit Rahmen: Die Desktop-App füllt ihre Knöpfe, der Rahmen trägt einen schlichten. */
function pill(v: View, key: string, label: string, onPress: () => Promise<void>) {
  const { Box, Button } = v.ui
  if (!v.isRich) return <Button key={key} label={label} onPress={onPress} />
  return (
    <Box borderStyle="round" borderColor="promptBorder" padding={0} flexShrink={0}>
      <Button key={key} plain label={`${NBSP}${NBSP}${label}${NBSP}${NBSP}`} onPress={onPress} />
    </Box>
  )
}

/** Erscheint auf dem Desktop beim Überfahren der Zeile, sonst steht es dauerhaft da. */
function reveal(v: View, child: RenderChildren) {
  const { Box } = v.ui
  return v.canHover ? (
    <Box display="none" hover={{ display: 'flex' }} flexShrink={0}>
      {child}
    </Box>
  ) : (
    <Box flexShrink={0}>{child}</Box>
  )
}

/** Überschrift eines Abschnitts mit Zähler und optionalem Knopf. */
function sectionHead(v: View, title: string, count?: string, extra?: RenderElement | false) {
  const { Box, Text } = v.ui
  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
      <Text color={MUTED} size="footnote" weight="semibold">
        {title}
      </Text>
      <Box flexDirection="row" alignItems="center" gap="sm" flexShrink={0}>
        {count !== undefined && (
          <Text color={MUTED} size="footnote">
            {count}
          </Text>
        )}
        {extra}
      </Box>
    </Box>
  )
}

function icon(v: View, kind: string) {
  if (!('Svg' in v.ui) || !v.isRich) return null
  return <v.ui.Svg source={iconSvg(kind)} alt="" width={16} height={16} />
}

const pullToggle = ($: EngineInterface, v: View, key: string) =>
  link(v, `pull-${key}`, v.pull[key] ? 'einklappen' : 'zeigen', act($, () => update($, pull, all => ({ ...all, [key]: !all[key] }))))

// ---------- Werkzeugleiste ----------

type Stand = { readAt: number; bote: string; errors: string[] }

function standText(v: View, stand: Stand) {
  const { Text } = v.ui
  const when = stand.readAt > 0 ? `Stand ${stampLabel(todayOf(stand.readAt), timeOf(stand.readAt), v.today)}` : 'Stand unbekannt'
  const [boteDay = '', boteTime = ''] = stand.bote.split(' ')
  return (
    <Text color={MUTED} size="footnote">
      {when} ·{' '}
      {stand.bote === '' ? (
        'Bote unbekannt'
      ) : isBoteStill(stand.bote, v.now) ? (
        <Text color={COLOR.gelb}>Bote still seit {stampLabel(boteDay, boteTime, v.today)}</Text>
      ) : (
        `Bote ${stampLabel(boteDay, boteTime, v.today)}`
      )}
    </Text>
  )
}

function segmented($: EngineInterface, v: View, isFull: boolean) {
  const { Box, Text, Button } = v.ui
  const grow = isFull ? { flexGrow: 1, justifyContent: 'center' as const } : {}
  const segment = (choice: Tagesform, label: string) =>
    choice === v.form ? (
      <Box flexDirection="row" paddingX="sm" paddingY="xs" {...grow} {...(v.isRich ? { backgroundColor: FILL2 } : {})}>
        <Text weight="semibold" size="footnote">
          {v.isRich ? label : `[${label}]`}
        </Text>
      </Box>
    ) : (
      <Box flexDirection="row" paddingY="xs" {...grow}>
        <Button key={`form-${choice}`} plain label={`${NBSP}${NBSP}${label}${NBSP}${NBSP}`} onPress={act($, () => setForm($, choice))} />
      </Box>
    )
  return (
    <Box flexDirection="row" alignItems="center" borderStyle="round" borderColor="promptBorder" padding={0} overflow="hidden" {...(isFull ? { flexGrow: 1 } : {})}>
      {segment('gut', 'Gut')}
      {segment('mittel', 'Mittel')}
      {segment('schlecht', 'Schlecht')}
    </Box>
  )
}

function toolbar($: EngineInterface, v: View, stand: Stand) {
  const { Box, Text } = v.ui
  const errors =
    stand.errors.length > 0 ? (
      <Box paddingX="md">
        <Text dimColor>{stand.errors.join(' ')}</Text>
      </Box>
    ) : null
  if (v.sp.layout === 'eins') {
    return (
      <Box flexDirection="column" gap="xs" paddingX="md">
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap="sm">
          <Text size="title" weight="semibold">
            {`${langDatum(v.today).split(',')[0]}, ${shortDate(v.today)}`}
          </Text>
          {standText(v, stand)}
        </Box>
        <Text color={MUTED} size="footnote">
          {v.isCalm ? `Nur harte Fristen, bis ${dayLabel(addDays(v.today, 2))}` : lageText(v)}
        </Text>
        <Box flexDirection="row">{segmented($, v, true)}</Box>
        {errors}
      </Box>
    )
  }
  return (
    <Box flexDirection="column" gap="xs">
      <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap="md" paddingX="md">
        <Text>
          <Text weight="semibold">{langDatum(v.today)}</Text>
          <Text color={MUTED} size="footnote">
            {'  '}KW {String(kwOf(v.today))}
          </Text>
        </Text>
        <Box flexDirection="row" alignItems="center" gap="sm">
          <Text color={MUTED} size="footnote">
            Tagesform
          </Text>
          {segmented($, v, false)}
        </Box>
        {standText(v, stand)}
      </Box>
      {hairline(v)}
      {errors}
    </Box>
  )
}

// ---------- Seitenleiste ----------

function zaehler(v: View) {
  const dated = v.offen.filter(p => !isUndated(p))
  const week = addDays(v.today, 7)
  return {
    dated: dated.length,
    over: dated.filter(p => placeOf(p) < v.today).length,
    woche: dated.filter(p => placeOf(p) > v.today && placeOf(p) <= week).length,
    ohne: v.offen.length - dated.length,
  }
}

function lageText(v: View): string {
  const { active, there } = mappeTeile(v)
  const open = active.filter(p => v.sent[p.topic] === undefined).length
  const decisions = open === 0 ? 'keine Entscheidung offen' : open === 1 ? '1 Entscheidung' : `${open} Entscheidungen`
  return `${zaehler(v).over} überfällig · ${decisions} · ${there.length} ${there.length === 1 ? 'Sitzung' : 'Sitzungen'}`
}

function navRow($: EngineInterface, v: View, view: string, label: string, count: string, kind: string) {
  const { Box, Text, Button } = v.ui
  return (
    <Box
      key={`nav-${view}`}
      flexDirection="row"
      alignItems="center"
      gap="sm"
      paddingX="sm"
      paddingY="xs"
      {...(v.isRich ? { hover: { backgroundColor: FILL }, ...(v.ansicht === view ? { backgroundColor: FILL2 } : {}) } : {})}
    >
      {icon(v, kind)}
      <Box flexGrow={1} flexShrink={1}>
        <Button key={`ansicht-${view}`} plain label={!v.isRich && v.ansicht === view ? `› ${label}` : label} onPress={act($, () => setAnsicht($, view))} />
      </Box>
      <Text color={MUTED} size="footnote">
        {count}
      </Text>
    </Box>
  )
}

function navList($: EngineInterface, v: View) {
  const { Box } = v.ui
  const c = zaehler(v)
  const planCount = v.form === 'schlecht' ? String(v.plan.items.length) : `${v.plan.items.length}/${v.plan.limit}`
  return (
    <Box flexDirection="column">
      {navRow($, v, 'agenda', 'Agenda', String(c.dated), 'agenda')}
      {navRow($, v, 'plan', 'Plan', planCount, 'plan')}
      {navRow($, v, 'woche', 'Diese Woche', String(c.woche), 'woche')}
      {navRow($, v, 'ohne', 'Ohne Datum', String(c.ohne), 'ohne')}
    </Box>
  )
}

function lagebericht($: EngineInterface, v: View) {
  const { Box, Text, Button } = v.ui
  const themen = THEMEN.map(t => ({ name: t.name, items: v.punkte.filter(p => p.topic === t.name) })).filter(
    t => t.name !== PROJEKT || t.items.length > 0,
  )
  const showReason = v.form !== 'schlecht' || !v.isCalm
  return (
    <Box flexDirection="column" gap="xs">
      {sectionHead(v, 'Lagebericht')}
      {themen.map(({ name, items }) => {
        const ampel = topicAmpel(items, v.today)
        const view = `th:${name}`
        return (
          <Box
            key={`thema-${name}`}
            flexDirection="row"
            gap="sm"
            paddingX="sm"
            paddingY="xs"
            {...(v.isRich ? { hover: { backgroundColor: FILL }, ...(v.ansicht === view ? { backgroundColor: FILL2 } : {}) } : {})}
          >
            <Text color={COLOR[ampel]}>●</Text>
            <Box flexDirection="column" flexGrow={1} flexShrink={1}>
              <Box flexDirection="row" alignItems="center" gap="sm">
                <Box flexGrow={1} flexShrink={1}>
                  <Button key={`thema-knopf-${name}`} plain label={name} onPress={act($, () => setAnsicht($, view))} />
                </Box>
                <Text color={MUTED} size="caption">
                  {ampelWort(ampel, items.length > 0)}
                </Text>
                <Text color={MUTED} size="footnote">
                  {String(items.length)}
                </Text>
              </Box>
              {showReason && (
                <Text color={MUTED} size="caption">
                  {grundOf(items, v.today)}
                </Text>
              )}
            </Box>
          </Box>
        )
      })}
    </Box>
  )
}

/** „Warten in ihrer Sitzung“: seitlich mit Pfeil, auf dem iPhone mit „Sitzung öffnen“. */
function sitzungen($: EngineInterface, v: View) {
  const { Box, Text, Button } = v.ui
  const { there } = mappeTeile(v)
  const isShown = !v.isCalm || v.pull['sess'] === true
  const isPhone = v.sp.layout === 'eins'
  return (
    <Box flexDirection="column" gap="xs">
      {sectionHead(v, 'Warten in ihrer Sitzung', String(there.length), v.isCalm && pullToggle($, v, 'sess'))}
      {isShown &&
        there.map(p => {
          const session = sessionOf(p)
          const id = pointId(p)
          const isOpened = session !== null && v.geoeffnet[session] === true
          return (
            <Box key={`sitzung-${id}`} flexDirection="row" gap="sm" paddingX="sm" paddingY="xs" {...(v.isRich ? { hover: { backgroundColor: FILL } } : {})}>
              {!isPhone && icon(v, 'sess')}
              <Box flexDirection="column" flexGrow={1} flexShrink={1}>
                {session !== null && !isPhone ? (
                  <Button key={`sitzung-name-${id}`} plain label={p.topic} onPress={act($, () => openSession($, session))} />
                ) : (
                  <Text>{p.topic}</Text>
                )}
                {p.anliegen !== '' && (
                  <Text color={MUTED} size="caption">
                    {p.anliegen}
                  </Text>
                )}
              </Box>
              {session !== null &&
                link(
                  v,
                  `sitzung-oeffnen-${id}`,
                  isPhone ? (isOpened ? 'Geöffnet' : 'Sitzung öffnen') : isOpened ? '✓' : '↗',
                  act($, () => openSession($, session)),
                )}
            </Box>
          )
        })}
    </Box>
  )
}

function metaRow(v: View, left: string, right: string) {
  const { Box, Text } = v.ui
  return (
    <Box flexDirection="row" justifyContent="space-between" gap="sm">
      <Text color={MUTED} size="caption">
        {left}
      </Text>
      <Text color={MUTED} size="caption">
        {right}
      </Text>
    </Box>
  )
}

function wochenblock(v: View) {
  const { Box, Text } = v.ui
  const values = wochenZahlen(v.reminders, v.merk, v.today)
  const total = values.reduce((a, b) => a + b, 0)
  const bars = wochenSvg(values, wochenIndex(v.today), v.balken)
  return (
    <Box flexDirection="column" gap="xs">
      {hairline(v)}
      <Text color={MUTED} size="caption">
        Erledigt diese Woche
      </Text>
      <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end" gap="sm">
        <Text size="title" weight="semibold">
          {String(total)}
        </Text>
        {'Svg' in v.ui && v.isRich ? (
          <v.ui.Svg source={bars.svg} alt={`Erledigt je Tag, Mo bis So: ${values.join(', ')}`} isInteractive width={bars.width} height={bars.height} />
        ) : (
          <Text color={MUTED} size="caption">
            {values.join(' ')}
          </Text>
        )}
      </Box>
      {hairline(v)}
      {metaRow(v, 'Lage', 'morgens, 17 Uhr')}
      {metaRow(v, 'Wochencheck', 'sonntags')}
    </Box>
  )
}

function seitenleiste($: EngineInterface, v: View) {
  const { Box } = v.ui
  return (
    <Box flexDirection="column" gap="md" flexGrow={1}>
      {navList($, v)}
      {lagebericht($, v)}
      {sitzungen($, v)}
      <Box flexGrow={1} />
      {wochenblock(v)}
    </Box>
  )
}

// ---------- Zeilen der Agenda ----------

function checkButton($: EngineInterface, v: View, prefix: string, p: Punkt) {
  const { Button, Text } = v.ui
  return (
    <Button key={`${prefix}-done-${p.key}`} plain label={`Erledigt: ${p.title}`} onPress={act($, () => markDone($, p))}>
      <Text color={MUTED}>○</Text>
    </Button>
  )
}

const timeFor = (p: Punkt) => (p.deadline ? p.deadlineTime : p.time)

/** Die kleine Zeile unter dem Titel: Frist oder Meilenstein, Thema, Hinweis. */
function subParts(v: View, p: Punkt, withDate: boolean): string {
  const parts: string[] = []
  const day = placeOf(p)
  if (day !== '' && day < v.today) parts.push(`seit ${shortDate(day)}`)
  else if (withDate && day !== '') parts.push(`${p.isVor ? 'vor ' : ''}${dayLabel(day)}${timeFor(p) ? ` ${timeFor(p)}` : ''}`)
  if (isMeilenstein(p)) parts.push('◇ Meilenstein')
  else if (p.deadline) parts.push(p.isVor && !withDate ? `◆ Frist vor ${dayLabel(p.deadline)}` : '◆ Frist')
  parts.push(p.topic)
  const hint = hinweisOf(p, v.platz.hinweise)
  if (hint) parts.push(hint)
  return parts.join(' · ')
}

function planKnopf($: EngineInterface, v: View, p: Punkt) {
  const { Button } = v.ui
  const open = new Set(v.punkte.map(x => x.key))
  if (v.plan.canAdd) return reveal(v, link(v, `plan-rein-${p.key}`, 'In den Plan', act($, () => planRein($, v.ziel, v.plan, open, p.key))))
  if (v.sp.layout === 'eins') return null
  const message = v.form === 'schlecht' ? 'Bei Schlecht nur harte Fristen' : 'Limit erreicht, erst etwas herausnehmen'
  const button = (
    <Button key={`plan-voll-${p.key}`} plain dimColor label={v.canHover ? message : 'In den Plan'} onPress={act($, () => update($, limitHint, () => true))} />
  )
  return reveal(v, button)
}

type RowOptions = { gutter?: string; hasPlanMark?: boolean; canPostpone?: boolean; withDate?: boolean; hasPlanButton?: boolean; prefix?: string }

function zeile($: EngineInterface, v: View, p: Punkt, o: RowOptions) {
  const { Box, Text } = v.ui
  const prefix = o.prefix ?? 'zeile'
  const hasGutter = o.gutter !== undefined && v.sp.layout !== 'eins'
  const gutter = hasGutter ? (
    <Box width={7} flexShrink={0}>
      <Text size="footnote" weight="medium">
        {o.gutter === '' ? NBSP : o.gutter}
      </Text>
    </Box>
  ) : null
  const rowProps = {
    key: `${prefix}-${p.key}`,
    flexDirection: 'row' as const,
    gap: 'sm' as const,
    paddingY: 'xs' as const,
    ...(v.isRich ? { hover: { backgroundColor: FILL } } : {}),
  }
  if (o.hasPlanMark && v.plan.items.some(x => x.key === p.key)) {
    return (
      <Box {...rowProps}>
        {gutter}
        {checkButton($, v, prefix, p)}
        <Box flexGrow={1} flexShrink={1} minWidth={0}>
          <Text color={MUTED} wrap="truncate-end">
            {p.title}
          </Text>
        </Box>
        <Text color={MUTED} size="caption">
          <Text color={BLUE}>●</Text> Im Plan
        </Text>
      </Box>
    )
  }
  const inDays = daysBetween(v.today, placeOf(p))
  const right = timeFor(p) || (isMeilenstein(p) && !o.withDate ? inTagen(inDays) : '')
  const planButton = o.hasPlanButton ? planKnopf($, v, p) : null
  return (
    <Box {...rowProps}>
      {gutter}
      {checkButton($, v, prefix, p)}
      <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
        <Text>{p.title}</Text>
        <Box flexDirection="row" flexWrap="wrap" gap="sm">
          <Text color={MUTED} size="caption">
            {subParts(v, p, o.withDate === true)}
          </Text>
          {planButton}
        </Box>
      </Box>
      {(o.canPostpone || right !== '') && (
        <Box flexDirection="row" gap="sm" flexShrink={0} alignItems="flex-start">
          {o.canPostpone && reveal(v, link(v, `morgen-${prefix}-${p.key}`, 'Morgen', act($, () => postpone($, p))))}
          {right !== '' && (
            <Text color={MUTED} size="footnote">
              {right}
            </Text>
          )}
        </Box>
      )}
    </Box>
  )
}

function agendaZeilen($: EngineInterface, v: View, items: Punkt[]) {
  const out: RenderElement[] = []
  let lastDay = ''
  for (const p of sortByPlace(items)) {
    const day = placeOf(p)
    out.push(zeile($, v, p, { gutter: day === lastDay ? '' : spaltenDatum(day, v.today), hasPlanMark: true, canPostpone: true, hasPlanButton: true }))
    lastDay = day
  }
  return lined(v, out)
}

function agendaListe($: EngineInterface, v: View, items: Punkt[]) {
  const { Box, Text } = v.ui
  const over = items.filter(p => placeOf(p) < v.today)
  const next = items.filter(p => placeOf(p) >= v.today)
  return (
    <Box flexDirection="column" gap="sm">
      {over.length > 0 && (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between">
            <Text size="footnote" weight="semibold">
              <Text color={COLOR.rot}>●</Text> Überfällig
            </Text>
            <Text color={MUTED} size="footnote">
              {String(over.length)}
            </Text>
          </Box>
          {agendaZeilen($, v, over)}
        </Box>
      )}
      {next.length > 0 && (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between">
            <Text size="footnote" weight="semibold">
              Kommend
            </Text>
            <Text color={MUTED} size="footnote">
              {String(next.length)}
            </Text>
          </Box>
          {agendaZeilen($, v, next)}
        </Box>
      )}
    </Box>
  )
}

// ---------- Plan ----------

function planZeile($: EngineInterface, v: View, p: Punkt) {
  const { Box, Text, Button } = v.ui
  const day = placeOf(p)
  const parts: RenderChildren[] = [p.topic]
  if (day !== '' && day < v.today) {
    parts.push(' · ', <Text color={COLOR.rot}>●</Text>, ` überfällig seit ${shortDate(day)}`)
  } else if (p.deadline && !isMeilenstein(p)) {
    parts.push(' · ', <Text>◆ Frist {dayLabel(p.deadline)}{p.deadlineTime ? ` ${p.deadlineTime}` : ''}</Text>)
  } else if (day !== '') {
    parts.push(` · ${dayLabel(day)}${timeFor(p) ? ` ${timeFor(p)}` : ''}`)
  }
  const extra = planZusatz(p, v.platz, v.ziel) || hinweisOf(p, v.platz.hinweise)
  if (extra) parts.push(' · ', <Text>{extra}</Text>)
  return (
    <Box key={`plan-${p.key}`} flexDirection="row" gap="sm" paddingY="xs" {...(v.isRich ? { hover: { backgroundColor: FILL } } : {})}>
      {checkButton($, v, 'plan', p)}
      <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
        <Text>{p.title}</Text>
        <Text color={MUTED} size="caption">
          {parts}
        </Text>
      </Box>
      {reveal(v, <Button key={`plan-raus-${p.key}`} plain dimColor label="aus dem Plan" onPress={act($, () => planRaus($, v.ziel, v.plan.ids, p.key))} />)}
    </Box>
  )
}

function planKarte($: EngineInterface, v: View) {
  const { Box, Text, Button } = v.ui
  const { plan } = v
  const isBad = v.form === 'schlecht'
  const count = plan.items.length
  const countText = !isBad ? `${count} von ${plan.limit}` : plan.isConfirmed ? `${count} im Plan` : `${count} ${count === 1 ? 'Frist' : 'Fristen'}`
  const hasSoftItems = isBad && plan.isConfirmed && plan.items.some(p => !isHart(p, v.today))
  const status = plan.isConfirmed ? (
    <Text color={MUTED} size="footnote">
      <Text color={BLUE}>●</Text> Bestätigt
    </Text>
  ) : (
    <Text color={MUTED} size="footnote">
      {plan.isEdited ? 'Angepasst, noch nicht bestätigt' : 'Vorschlag vom Sekretariat'}
    </Text>
  )
  const confirm =
    !plan.isConfirmed && count > 0 ? (
      <Button key="plan-bestaetigen" variant="primary" label="Plan bestätigen" onPress={act($, () => planBestaetigen($, v.ziel, plan.items))} />
    ) : null
  const titel = (
    <Text size="heading" weight="semibold">
      Plan für {dayLabel(v.ziel)}
    </Text>
  )
  const zahl = (
    <Text color={MUTED} size="footnote">
      {countText}
    </Text>
  )
  return (
    <Box flexDirection="column" borderStyle="round" paddingX="lg" paddingY="md" gap="xs" {...(v.isRich ? { backgroundColor: SIDE_FILL } : {})}>
      {v.sp.layout === 'eins' ? (
        <Box flexDirection="column" gap="xs">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            {titel}
            {zahl}
          </Box>
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap="sm">
            {status}
            {confirm}
          </Box>
        </Box>
      ) : (
        <Box flexDirection="row" alignItems="center" flexWrap="wrap" gap="sm">
          {titel}
          <Box flexGrow={1} flexShrink={1}>
            {status}
          </Box>
          <Box flexDirection="row" alignItems="center" gap="sm" flexShrink={0}>
            {zahl}
            {confirm}
          </Box>
        </Box>
      )}
      {isBad && !plan.isConfirmed && (
        <Text color={MUTED} size="caption">
          Tagesform Schlecht: nur harte Fristen.
        </Text>
      )}
      {hasSoftItems && !v.limitHint && (
        <Text color={MUTED} size="caption">
          Bei Schlecht nur harte Fristen.
        </Text>
      )}
      {plan.isOver && (
        <Text color={MUTED} size="caption">
          Mehr als das Limit von {String(plan.limit)}, erst etwas herausnehmen.
        </Text>
      )}
      {v.limitHint && (
        <Text color={MUTED} size="caption">
          {isBad ? 'Bei Schlecht nur harte Fristen.' : 'Limit erreicht, erst etwas herausnehmen.'}
        </Text>
      )}
      {count > 0 ? (
        lined(v, plan.items.map(p => planZeile($, v, p)))
      ) : (
        <Text color={MUTED} size="footnote">
          Nichts im Plan. Aus der Agenda mit „In den Plan“ holen.
        </Text>
      )}
    </Box>
  )
}

// ---------- Strahl ----------

function strahl(v: View, cols: number) {
  const { Box, Text } = v.ui
  const { active } = mappeTeile(v)
  const marken = mappeMarken(active, p => v.sent[p.topic] === undefined, v.today)
  const head = (
    <Box flexDirection="row" justifyContent="space-between" flexWrap="wrap" gap="sm">
      <Text color={MUTED} size="footnote" weight="semibold">
        Strahl
      </Text>
      <Text color={MUTED} size="caption">
        ● Erinnerung{'   '}◆ Frist{'   '}◇ Meilenstein
      </Text>
    </Box>
  )
  if (!('Svg' in v.ui) || !v.isRich) {
    const line = strahlLine(strahlPoints(v.offen, v.today))
    return (
      <Box flexDirection="column" gap="xs">
        {head}
        <Text>
          {line.overdue.length > 0 ? 'überfällig ' : ''}
          {line.overdue.map(p => (
            <Text color={COLOR[p.ampel]}>{signOf(p.punkt)}</Text>
          ))}
          <Text color={BLUE}>{line.overdue.length > 0 ? ' │ ' : '│ '}</Text>
          {line.days.map((d, i) => (
            <Text>
              {i > 0 ? ' · ' : ''}
              {d.label}{' '}
              {d.points.map(p => (
                <Text color={COLOR[p.ampel]}>{signOf(p.punkt)}</Text>
              ))}
            </Text>
          ))}
        </Text>
      </Box>
    )
  }
  const band = strahlBand(v.offen, v.today, marken, {
    width: strahlPixels(v.surface, cols),
    isAnimated: v.isStrahlNeu,
    thema: v.thema,
  })
  const over = v.offen.filter(p => !isUndated(p) && placeOf(p) < v.today).length
  const coming = v.offen.filter(p => !isUndated(p) && placeOf(p) >= v.today && placeOf(p) <= addDays(v.today, 8)).length
  return (
    <Box flexDirection="column" gap="xs">
      {head}
      <Box overflow="hidden">
        <v.ui.Svg
          source={band.svg}
          alt={`Strahl bis ${dayLabel(addDays(v.today, 8))}: ${over} überfällig, ${coming} kommend`}
          isInteractive
          width={band.width}
          height={band.height}
        />
      </Box>
    </Box>
  )
}

// ---------- Mitte ----------

function heading(v: View): [string, string] {
  if (v.isCalm) return ['Agenda', `Nur harte Fristen, bis ${dayLabel(addDays(v.today, 2))}`]
  if (v.thema !== null) {
    const items = v.punkte.filter(p => p.topic === v.thema)
    const over = items.filter(p => !isUndated(p) && placeOf(p) < v.today).length
    const undated = items.filter(isUndated).length
    const bits = [ampelWort(topicAmpel(items, v.today), items.length > 0)]
    if (over > 0) bits.push(`${over} überfällig`)
    bits.push(`${items.length - over - undated} kommend`)
    if (undated > 0) bits.push(`${undated} ohne Datum`)
    return [v.thema, bits.join(' · ')]
  }
  if (v.ansicht === 'plan') return ['Plan', `für ${v.ziel === v.today ? 'heute' : 'morgen'}, ${dayLabel(v.ziel)}`]
  if (v.ansicht === 'woche') {
    const from = addDays(v.today, 1)
    const to = addDays(v.today, 7)
    return ['Diese Woche', `${weekdayOf(from)} ${Number(from.slice(8, 10))}. bis ${dayLabel(to)}`]
  }
  if (v.ansicht === 'ohne') return ['Ohne Datum', `${zaehler(v).ohne} Punkte`]
  return ['Agenda', lageText(v)]
}

function viewItems(v: View): Punkt[] {
  const week = addDays(v.today, 7)
  if (v.ansicht === 'woche') return v.offen.filter(p => !isUndated(p) && placeOf(p) > v.today && placeOf(p) <= week)
  if (v.ansicht === 'ohne') return v.offen.filter(isUndated)
  if (v.thema !== null) return v.offen.filter(p => p.topic === v.thema && !isUndated(p))
  return v.offen.filter(p => !isUndated(p))
}

function postponedRow($: EngineInterface, v: View) {
  const { Box, Text } = v.ui
  const n = v.punkte.length - v.offen.length
  if (n === 0) return null
  return (
    <Box flexDirection="row" alignItems="center" gap="sm" paddingY="xs">
      <Text color={MUTED} size="footnote">
        {String(n)} auf morgen geschoben
      </Text>
      {link(v, 'morgen-zeigen', 'zeigen', act($, () => saveMerk($, m => ({ ...m, morgen: {} }))))}
    </Box>
  )
}

function calmBlock($: EngineInterface, v: View) {
  const { Box, Text } = v.ui
  const hard = new Set(calmOf(v.punkte, v.today, v.merk.morgen).map(p => p.key))
  const rest = v.offen.filter(p => !hard.has(p.key))
  const undated = rest.filter(isUndated).length
  const overdue = rest.filter(p => isVorrangUeberfaellig(p, v.today)).length
  return (
    <Box flexDirection="column" gap="xs" paddingY="xs">
      <Text color={MUTED}>
        Alles andere wartet: {String(rest.length - undated)} mit Datum, {String(undated)} ohne Datum.
      </Text>
      {overdue > 0 && (
        <Text color={MUTED} size="footnote">
          <Text color={COLOR.rot}>●</Text> Darunter {String(overdue)} überfällig, im Lagebericht rot.
        </Text>
      )}
      <Box marginTop="xs">{pill(v, 'show-all', 'Trotzdem alles zeigen', act($, () => update($, showAll, () => true)))}</Box>
    </Box>
  )
}

/** Für „Ein Schritt für …“: die ersten zwei Themen ohne „Sonstiges“ und ohne Vorrang-Themen. */
const SCHRITT_THEMEN = THEMEN.map(t => t.name).filter(n => n !== 'Sonstiges' && !VORRANG.has(n)).slice(0, 2)

function schrittRow($: EngineInterface, v: View) {
  const { Box, Text } = v.ui
  if (SCHRITT_THEMEN.length === 0) return null
  return (
    <Box flexDirection="column" gap="xs" paddingTop="sm">
      <Text size="footnote" weight="semibold">
        Wenn du magst
      </Text>
      <Box flexDirection="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap="sm">
        <Text>Ein Schritt für {SCHRITT_THEMEN.join(' oder ')}</Text>
        {v.schritt !== '' ? (
          <Text color={MUTED} size="footnote">
            Geschickt: {v.schritt}
          </Text>
        ) : (
          <Box flexDirection="row" gap="xs">
            {SCHRITT_THEMEN.map((t, i) => pill(v, `schritt-${i}`, t, act($, () => schrittWaehlen($, t))))}
          </Box>
        )}
      </Box>
    </Box>
  )
}

function mitte($: EngineInterface, v: View) {
  const { Box, Text } = v.ui
  const [title, subline] = heading(v)
  const items = viewItems(v)
  const showsPlan = v.ansicht === 'agenda' || v.ansicht === 'plan'
  const head = (
    <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end" flexWrap="wrap" gap="sm">
      <Text size="title" weight="semibold">
        {title}
      </Text>
      <Text color={MUTED} size="footnote">
        {subline}
      </Text>
    </Box>
  )
  if (v.isCalm) {
    return (
      <Box flexDirection="column" gap="md">
        {head}
        {planKarte($, v)}
        {postponedRow($, v)}
        {calmBlock($, v)}
      </Box>
    )
  }
  if (v.ansicht === 'plan') {
    return (
      <Box flexDirection="column" gap="md">
        {head}
        {planKarte($, v)}
        <Box flexDirection="row" alignItems="center" gap="sm">
          <Text color={MUTED} size="footnote">
            Alles andere steht in der Agenda.
          </Text>
          {link(v, 'agenda-zeigen', 'Agenda zeigen', act($, () => setAnsicht($, 'agenda')))}
        </Box>
      </Box>
    )
  }
  const later =
    v.ansicht === 'woche' ? v.offen.filter(p => !isUndated(p) && placeOf(p) > addDays(v.today, 7)) : []
  return (
    <Box flexDirection="column" gap="md">
      {head}
      {showsPlan && planKarte($, v)}
      {v.ansicht !== 'ohne' && strahl(v, v.sp.center)}
      {v.ansicht === 'ohne' ? (
        <Box flexDirection="column">{lined(v, items.map(p => zeile($, v, p, {})))}</Box>
      ) : (
        agendaListe($, v, items)
      )}
      {later.length > 0 && (
        <Box flexDirection="row" alignItems="center" flexWrap="wrap" gap="sm">
          <Text color={MUTED} size="footnote">
            Danach: {String(later.length)} ({sortByPlace(later).map(p => `${dayLabel(placeOf(p))} ${kurz(p.title)}`).join(', ')})
          </Text>
          {link(v, 'danach-zeigen', 'zeigen', act($, () => setAnsicht($, 'agenda')))}
        </Box>
      )}
      {postponedRow($, v)}
      {v.ansicht === 'agenda' && v.form === 'gut' && schrittRow($, v)}
      {v.ansicht === 'agenda' && v.form === 'schlecht' && (
        <Box paddingY="xs">{pill(v, 'show-less', 'Wieder einklappen', act($, () => update($, showAll, () => false)))}</Box>
      )}
    </Box>
  )
}

// ---------- Inspektor ----------

function mappePunkt($: EngineInterface, v: View, p: Mappenpunkt, withHotkeys: boolean) {
  const { Box, Text, Input, Button } = v.ui
  const id = pointId(p)
  const answer = v.sent[p.topic]
  const field = v.fields[p.topic] ?? { runs: 0, isEmpty: false }
  const session = sessionOf(p)
  const isOpen = v.expanded[p.topic] === true
  const isStale = answer !== undefined && v.now - answer.at >= STALE_MS
  const raw = p.answers.length > 0 ? p.answers.slice(0, 4) : ['Ja', 'Nein']
  const options = raw.map((a, i) => ({ a, folge: p.folgen[i] ?? '' })).filter(o => o.a.toLowerCase() !== 'später')
  const tipIndex = tippIndex(options.map(o => o.a), p.tip)
  const showsNumber = withHotkeys && v.surface === 'desktop'
  const keyProps = (i: number) => (withHotkeys && i < 4 ? { hotkey: String(i + 1) } : {})

  const answerRow = (key: string, label: string, folge: string, i: number, isTip: boolean, onPress: () => Promise<void>) => (
    <Box key={`zeile-${key}`} flexDirection="row" gap="sm" paddingX="sm" paddingY="xs" {...(v.isRich ? { hover: { backgroundColor: FILL } } : {})}>
      <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
        <Button key={key} plain label={ohneBetrag(label)} {...keyProps(i)} onPress={onPress} />
        {folge !== '' && (
          <Text color={MUTED} size="caption">
            {folge}
          </Text>
        )}
      </Box>
      {isTip && (
        <Text color={BLUE} size="caption" weight="medium">
          Tipp
        </Text>
      )}
      {showsNumber && i < 4 && (
        <Text color={MUTED} size="caption">
          {String(i + 1)}
        </Text>
      )}
    </Box>
  )

  return (
    <Box flexDirection="column" gap="xs">
      {session !== null ? (
        <Button key={`sitzung-oeffnen-${id}`} plain label={`${p.topic}, Sitzung öffnen`} onPress={act($, () => openSession($, session))}>
          <Text color={MUTED} size="caption">
            {p.topic}
          </Text>
        </Button>
      ) : (
        <Text color={MUTED} size="caption">
          {p.topic}
        </Text>
      )}
      <Text size="heading" weight="semibold">
        {p.question}
      </Text>
      {p.entscheidenBis !== '' && (
        <Text size="footnote">
          <Text color={MUTED}>Empfehlung:</Text> Entscheiden bis {ohneBetrag(p.entscheidenBis)}
        </Text>
      )}
      {p.context !== '' && (
        <Text color={MUTED} size="footnote" {...(isOpen ? {} : { maxLines: 2 })}>
          {p.context}
        </Text>
      )}
      {p.context.length > LONG_CONTEXT && (
        <Box>{link(v, `mehr-${id}`, isOpen ? 'weniger' : 'mehr', act($, () => update($, expanded, all => ({ ...all, [p.topic]: !isOpen }))))}</Box>
      )}
      {p.tip !== '' && (
        <Text size="footnote">
          <Text color={BLUE} weight="semibold">
            Tipp
          </Text>{' '}
          {p.tip}
        </Text>
      )}
      {answer ? (
        <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap="sm">
          <Text color={COLOR.grün}>●</Text>
          <Text weight="medium">Geschickt</Text>
          <Text color={MUTED} size="footnote">
            {timeOf(answer.at)}: {shorten(answer.text, 60)}
            {isStale ? ' · noch nicht verarbeitet' : ''}
          </Text>
          {isStale && pill(v, `erneut-${id}`, 'Erneut senden', act($, () => resend($, p)))}
        </Box>
      ) : (
        <Box flexDirection="column" borderStyle="round" borderColor="promptBorder">
          {lined(v, [
            ...options.map((o, i) =>
              answerRow(
                `mappe-${id}-${o.a === 'Ja' ? 'ja' : o.a === 'Nein' ? 'nein' : `a${i}`}`,
                o.a,
                o.folge,
                i,
                i === tipIndex,
                act($, () => decide($, p, o.a)),
              ),
            ),
            answerRow(`mappe-${id}-spaeter`, 'Später', '', options.length, false, act($, () => later($, p))),
          ])}
        </Box>
      )}
      <Box flexDirection="row" alignItems="center" gap="sm">
        <Box flexGrow={1} flexShrink={1}>
          <Input
            key={`antwort-${id}-${field.runs}`}
            placeholder="Eigene Antwort"
            {...(v.isRich ? {} : { submitLabel: 'senden' })}
            onInput={value => typed($, p, value)}
            onSubmit={value => withinBudget($, () => sendAnswer($, p, value))}
          />
        </Box>
        {pill(v, `antwort-senden-${id}`, 'Senden', act($, async () => sendAnswer($, p, (await read($, drafts))[p.topic] ?? '')))}
      </Box>
      {field.isEmpty && (
        <Text color={MUTED} size="caption">
          Schreib erst etwas hinein.
        </Text>
      )}
    </Box>
  )
}

function ruhendRow($: EngineInterface, v: View, p: Mappenpunkt) {
  const { Box, Text } = v.ui
  const { isLocalRest, restUntil } = mappeTeile(v)
  const id = pointId(p)
  const isLocal = isLocalRest(p)
  const isShown = !isLocal && v.zeigen[p.topic] === true
  const text = isLocal ? `Ruhend: ${p.topic}, bis ${dayLabel(restUntil(p))}` : isShown ? `Ruhend: ${p.topic}, ruht bis zur nächsten Lage` : `Ruhend: ${p.topic}`
  return (
    <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
      <Text color={MUTED} size="footnote">
        {text}
      </Text>
      {link(
        v,
        `zeigen-${id}`,
        isShown ? 'ausblenden' : 'zeigen',
        act($, () =>
          isLocal
            ? saveMerk($, m => ({ ...m, spaeter: Object.fromEntries(Object.entries(m.spaeter).filter(([t]) => t !== p.topic)) }))
            : update($, zeigen, all => ({ ...all, [p.topic]: !isShown })),
        ),
      )}
    </Box>
  )
}

function mappeSektion($: EngineInterface, v: View) {
  const { Box, Text } = v.ui
  const { active, resting } = mappeTeile(v)
  const openCount = active.filter(p => v.sent[p.topic] === undefined).length
  const isFolded = v.isCalm && v.pull['mappe'] !== true
  const firstOpen = active.find(p => v.sent[p.topic] === undefined)
  return (
    <Box flexDirection="column" gap="sm">
      {sectionHead(v, 'Unterschriftenmappe', String(openCount), v.isCalm && pullToggle($, v, 'mappe'))}
      {isFolded ? (
        active.map(p => <Text>{p.question}</Text>)
      ) : (
        <Box flexDirection="column" gap="md">
          {active.map(p => mappePunkt($, v, p, p === firstOpen && v.sp.layout !== 'eins'))}
          {active.length === 0 && resting.length === 0 && <Text dimColor>Nichts wartet auf deine Unterschrift.</Text>}
          {resting.map(p => ruhendRow($, v, p))}
        </Box>
      )}
    </Box>
  )
}

function warteZeile($: EngineInterface, v: View, w: Wartend) {
  const { Box, Text } = v.ui
  const key = hashOf(`${w.wer}|${w.was}`)
  const when = w.seit ? `seit ${w.seit}` : w.termin ? `Termin ${w.termin}` : ''
  return (
    <Box key={`warte-${key}`} flexDirection="column" paddingX="sm" paddingY="xs" {...(v.isRich ? { hover: { backgroundColor: FILL } } : {})}>
      <Box flexDirection="row" justifyContent="space-between" gap="sm">
        <Text weight="medium">{w.wer}</Text>
        <Text color={MUTED} size="footnote">
          {when}
        </Text>
      </Box>
      <Box flexDirection="row" justifyContent="space-between" flexWrap="wrap" gap="sm">
        <Text color={MUTED} size="caption">
          {w.was}
          {w.thema ? ` · ${w.thema}` : ''}
        </Text>
        {v.notiert[key] ? (
          <Text color={MUTED} size="caption">
            Notiert
          </Text>
        ) : (
          reveal(v, link(v, `nachfassen-${key}`, 'nachfassen', act($, () => nachfassen($, w, key))))
        )}
      </Box>
      {w.blockiert !== '' && (
        <Text size="caption">
          <Text color={COLOR.gelb}>●</Text> blockiert: {w.blockiert}
        </Text>
      )}
    </Box>
  )
}

function warteSektion($: EngineInterface, v: View) {
  const { Box, Text } = v.ui
  const isShown = !v.isCalm || v.pull['wait'] === true
  return (
    <Box flexDirection="column" gap="sm">
      {sectionHead(v, 'Wartet auf andere', String(v.platz.wartet.length), v.isCalm && pullToggle($, v, 'wait'))}
      {isShown &&
        (v.platz.wartet.length > 0 ? (
          <Box flexDirection="column" borderStyle="round" borderColor="promptBorder">
            {lined(v, v.platz.wartet.map(w => warteZeile($, v, w)))}
          </Box>
        ) : (
          <Text dimColor>Gerade wartest du auf niemanden.</Text>
        ))}
    </Box>
  )
}

function ohneSektion($: EngineInterface, v: View) {
  const { Box, Text } = v.ui
  if (v.ansicht === 'ohne') return null
  const all = v.offen.filter(isUndated)
  const list = v.thema !== null ? all.filter(p => p.topic === v.thema) : all
  const count = v.thema !== null ? `${list.length} von ${all.length}` : String(all.length)
  const eilig = eiligOf(v.offen, v.platz.eilig)
  const days = [1, 2, 3].map(n => addDays(v.today, n))
  const items = eilig.map(e => e.punkt)
  return (
    <Box flexDirection="column" gap="sm">
      {sectionHead(v, 'Ohne Datum', count, pullToggle($, v, 'ohne'))}
      {v.pull['ohne'] === true && <Box flexDirection="column">{lined(v, list.map(p => zeile($, v, p, { prefix: 'ohne' })))}</Box>}
      {eilig.length > 0 && (
        <Box flexDirection="column" gap="sm" paddingX="md" paddingY="sm" {...(v.isRich ? { backgroundColor: FILL } : {})}>
          <Text size="footnote">
            <Text color={MUTED}>
              {String(eilig.length)} davon {eilig.length > 1 ? 'sind' : 'ist'} eilig:
            </Text>{' '}
            {eilig.map(e => e.name).join(', ')}
          </Text>
          {v.isPicking ? (
            <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap="xs">
              {days.map((day, i) => pill(v, `datum-${i + 1}`, i === 0 ? 'Morgen' : weekdayOf(day), act($, () => datumSetzen($, items, day))))}
              {link(v, 'datum-abbrechen', 'Abbrechen', act($, () => update($, pick, () => false)))}
            </Box>
          ) : (
            <Box>{pill(v, 'datum-setzen', 'Datum setzen', act($, () => update($, pick, () => true)))}</Box>
          )}
        </Box>
      )}
    </Box>
  )
}

function inspektor($: EngineInterface, v: View) {
  const { Box } = v.ui
  return (
    <Box flexDirection="column" gap="lg">
      {mappeSektion($, v)}
      {hairline(v)}
      {warteSektion($, v)}
      {v.ansicht !== 'ohne' && hairline(v)}
      {ohneSektion($, v)}
    </Box>
  )
}

// ---------- Zusammensetzen ----------

/** Schmal oder iPhone: eine Spalte in der Reihenfolge der iPhone-Vorlage. */
function eineSpalte($: EngineInterface, v: View) {
  const { Box, Text } = v.ui
  const items = viewItems(v)
  const showsPlan = v.ansicht === 'agenda' || v.ansicht === 'plan'
  const isFull = !v.plan.canAdd && v.form !== 'schlecht'
  return (
    <Box flexDirection="column" gap="lg" paddingX="md">
      {v.ansicht !== 'agenda' && (
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
          <Text size="footnote">
            <Text color={MUTED}>Ansicht:</Text> {heading(v)[0]}
          </Text>
          {link(v, 'alle-zeigen', 'Alle zeigen', act($, () => setAnsicht($, 'agenda')))}
        </Box>
      )}
      {showsPlan && planKarte($, v)}
      {mappeSektion($, v)}
      {v.isCalm ? (
        calmBlock($, v)
      ) : (
        v.ansicht !== 'plan' && (
          <Box flexDirection="column" gap="lg">
            {v.ansicht !== 'ohne' && strahl(v, v.sp.center)}
            {items.length > 0 && (
              <Box flexDirection="column" gap="xs">
                {sectionHead(v, v.ansicht === 'ohne' ? 'Ohne Datum' : 'Kommend', String(items.length))}
                {v.ansicht !== 'ohne' && isFull && (
                  <Text color={MUTED} size="caption">
                    Plan voll, {String(v.plan.items.length)} von {String(v.plan.limit)}. Erst etwas herausnehmen.
                  </Text>
                )}
                {lined(
                  v,
                  sortByPlace(items).map(p =>
                    zeile($, v, p, { withDate: true, hasPlanMark: !isUndated(p), hasPlanButton: !isUndated(p), canPostpone: !isUndated(p) && placeOf(p) < v.today }),
                  ),
                )}
              </Box>
            )}
            {postponedRow($, v)}
            {v.ansicht === 'agenda' && v.form === 'gut' && schrittRow($, v)}
          </Box>
        )
      )}
      {warteSektion($, v)}
      {lagebericht($, v)}
      {sitzungen($, v)}
      {ohneSektion($, v)}
      {wochenblock(v)}
    </Box>
  )
}

function arbeitsplatzView($: EngineInterface, v: View) {
  const { Box } = v.ui
  const { layout, side, insp } = v.sp
  if (layout === 'eins') return eineSpalte($, v)
  const center = (
    <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} paddingX="md">
      {mitte($, v)}
    </Box>
  )
  const inspector = (
    <Box flexDirection="column" width={insp} flexShrink={0} paddingX="md" paddingY="sm" {...(v.isRich ? { backgroundColor: SIDE_FILL } : {})}>
      {inspektor($, v)}
    </Box>
  )
  if (layout === 'zwei') {
    return (
      <Box flexDirection="column" gap="md">
        <Box flexDirection="row">
          {center}
          {inspector}
        </Box>
        <Box flexDirection="column" paddingX="md">
          {seitenleiste($, v)}
        </Box>
      </Box>
    )
  }
  return (
    <Box flexDirection="row">
      <Box flexDirection="column" width={side} flexShrink={0} paddingX="sm" paddingY="sm" {...(v.isRich ? { backgroundColor: SIDE_FILL } : {})}>
        {seitenleiste($, v)}
      </Box>
      {center}
      {inspector}
    </Box>
  )
}

/** Alles, was das Zeichnen braucht, aus dem Zustand. */
async function snapshot($: EngineInterface) {
  const e = await read($, erinnerungen)
  const r = await read($, ruecksprache)
  const w = await read($, wiedervorlage)
  const a = await read($, arbeitsplatz)
  const now = await read($, jetzt)
  const today = todayOf(now)
  const m = (await read($, merk)) ?? EMPTY_MERK
  const dates = await read($, daten)
  const reminders = e?.value ?? []
  const fristRows = w?.value.rows ?? []
  const withPrev = (q: { readAt: number; error: string } | null) =>
    q && q.error ? (q.readAt > 0 ? `${q.error.replace(/\.$/, '')} (Stand ${stampLabel(todayOf(q.readAt), timeOf(q.readAt), today)}).` : q.error) : ''
  return {
    isLoaded: now > 0,
    now,
    today,
    merk: m,
    reminders,
    mappe: r?.value.mappe ?? [],
    platz: a?.value ?? EMPTY_PLATZ,
    punkte: mitDaten(punkteOf(reminders, fristRows, today, m.erledigt), dates),
    stand: {
      readAt: Math.max(e?.readAt ?? 0, r?.readAt ?? 0, w?.readAt ?? 0, a?.readAt ?? 0),
      bote: r?.value.bote ?? '',
      errors: [withPrev(e), withPrev(r), withPrev(w), withPrev(a)].filter(x => x !== ''),
    },
  }
}

// ---------- Hooks ----------

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    timer?.cancel()
    timer = undefined
    await $.command.register({ name: 'ampel', description: 'Öffnet den Bereich „Sekretariat“ mit der Ampel' })
    const stored = asSavedForm(await $.store.get(FORM_KEY))
    await update($, saved, () => stored)
    const storedMerk = asMerk(await $.store.get(MERK_KEY))
    await update($, merk, () => storedMerk)
    const storedSent = asSent(await $.store.get(SENT_KEY))
    await update($, sent, () => storedSent)
    const storedPlaene = asPlaene(await $.store.get(PLAENE_KEY))
    await update($, plaene, () => storedPlaene)
    const storedDaten = asDaten(await $.store.get(DATEN_KEY))
    await update($, daten, () => storedDaten)
    $.ui.open({ id: PANE, title: TITLE }).catch(() => undefined)
    void reload($).then(() => {
      // Das Einzeichnen läuft beim ersten Zeichnen je Sitzung, danach nicht mehr.
      strahlTimer?.cancel()
      strahlTimer = $.clock.after(1_500, () => {
        void update($, strahlNeu, () => false)
      })
    })
    timer = $.clock.every(EVERY_FIVE_MINUTES, () => void reload($))
    return started
  })

  on('command.run', { command: 'ampel' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    void reload($)
    return { text: 'Der Bereich „Sekretariat“ ist offen.' }
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    const today = todayOf(await $.clock.now())
    const form = formFor(asSavedForm(await $.store.get(FORM_KEY)), today)
    const section = { id: 'sekretariat-ampel:tagesform', text: formSentence(form, today), scope: 'session' } as const
    return { sections: [...composed.sections, section] }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const s = await snapshot($)
    const form = formFor(await read($, saved), s.today)

    if (e.props.placement === 'widget') {
      const counts = summary(s.punkte, s.reminders, s.today, s.merk)
      return (
        <Box flexDirection="column">
          <Text weight="semibold">Sekretariat</Text>
          <Text>
            {String(counts.dran)} dran · <Text color={COLOR.rot}>{String(counts.red)} rot</Text>
          </Text>
        </Box>
      )
    }

    const view = await read($, ansicht)
    const isShowingAll = await read($, showAll)
    const ziel = zielTag(s.now)
    const offen = s.punkte.filter(p => !((s.merk.morgen[p.key] ?? '') > s.today))
    const entry = (await read($, plaene))[ziel]
    const vorschlag = planVorschlag(s.punkte, s.platz, form, ziel, s.today)
    const v: View = {
      ui,
      surface: e.surface,
      isRich: e.surface !== 'terminal',
      canHover: e.surface === 'desktop',
      sp: spalten(e.surface, e.props.bodyColumns),
      now: s.now,
      today: s.today,
      ziel,
      form,
      punkte: s.punkte,
      offen,
      reminders: s.reminders,
      mappe: s.mappe,
      merk: s.merk,
      platz: s.platz,
      ansicht: view,
      thema: view.startsWith('th:') ? view.slice(3) : null,
      isCalm: form === 'schlecht' && !isShowingAll && view === 'agenda',
      plan: planStand(entry, vorschlag, s.punkte, form),
      limitHint: await read($, limitHint),
      pull: await read($, pull),
      notiert: await read($, notiert),
      geoeffnet: await read($, geoeffnet),
      isPicking: await read($, pick),
      schritt: await read($, schritt),
      isStrahlNeu: await read($, strahlNeu),
      balken: await read($, balken),
      sent: await read($, sent),
      fields: await read($, fields),
      expanded: await read($, expanded),
      zeigen: await read($, zeigen),
    }

    return (
      <Box flexDirection="column" gap="sm">
        {toolbar($, v, s.stand)}
        {s.isLoaded ? arbeitsplatzView($, v) : <Text dimColor>Lese die Lage …</Text>}
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const s = await snapshot($)
    if (e.props.hasSurvey || !s.isLoaded) return next(e)
    const counts = summary(s.punkte, s.reminders, s.today, s.merk)
    if (counts.dran === 0 && counts.red === 0) return next(e)
    const { Text } = $.ui.resolve(e)
    return (
      <Text wrap="truncate-end">
        Heute: {String(counts.dran)} dran · <Text color={COLOR.rot}>{String(counts.red)} rot</Text> ·{' '}
        {String(counts.doneWeek)} erledigt diese Woche
      </Text>
    )
  })
}
