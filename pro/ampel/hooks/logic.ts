// Reine Logik der Ampel, ohne $: Parsen, Fristen, Verknüpfen, Ampel-Regel, Daten, Tagesform, Strahl.

import type {
  Ampel,
  FristZeile,
  Gesendet,
  Herkunft,
  Mappenpunkt,
  Merk,
  Punkt,
  Reminder,
  SavedForm,
  Tagesform,
} from '../types'

// ---------- Einstellungen (setzt install.sh aus sekretariat.konfig) ----------

/** „a|b|c“ als Liste; ein nicht ersetzter Platzhalter ergibt eine leere Liste. */
const teile = (s: string): string[] => (s.startsWith('{' + '{') ? [] : s.split('|').map(x => x.trim()).filter(Boolean))
/** Die Erinnerungslisten des Sekretariats in dieser Reihenfolge. */
export const LISTEN: readonly string[] = teile('{{LISTEN}}')
/** Themen mit Vorrang: Überfälliges daraus bleibt auch an einem schlechten Tag sichtbar (z. B. Gesundheit). */
export const VORRANG: ReadonlySet<string> = new Set(teile('{{VORRANG}}'))
/** Optional: ein Projekt ohne eigene Liste. Zeilen der Wiedervorlage, die mit „Projekt:“ beginnen, gehören dazu, seine Termine sind Meilensteine. */
export const PROJEKT: string = teile('{{PROJEKT}}')[0] ?? ''

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const PROJEKT_ANFANG = PROJEKT ? new RegExp('^\\s*' + esc(PROJEKT) + '(?=[\\s:]|$)', 'i') : null
export const istProjekt = (text: string) => !!PROJEKT_ANFANG && PROJEKT_ANFANG.test(text || '')
export const ohneProjekt = (text: string) =>
  PROJEKT_ANFANG ? (text || '').replace(PROJEKT_ANFANG, '').replace(/^\s*:\s*/, '') : text || ''

/** Die Themen des Lageberichts in dieser Reihenfolge: je Liste ein Thema, dann das Projekt, zuletzt „Sonstiges“. */
export const THEMEN: readonly { name: string; list: string | null }[] = [
  ...LISTEN.filter(l => l !== 'Sonstiges').map(l => ({ name: l, list: l as string | null })),
  ...(PROJEKT ? [{ name: PROJEKT, list: null }] : []),
  { name: 'Sonstiges', list: LISTEN.includes('Sonstiges') ? 'Sonstiges' : null },
]

/** Farben aus der Vorlage „Arbeitsplatz v2“. Sie stehen nie allein: Wort oder Form sagen dasselbe. */
export const COLOR: Record<Ampel, string> = {
  rot: '#ff453a',
  gelb: '#ffd60a',
  grün: '#30d158',
  grau: '#98989d',
}

/** Gedämpftes Grau für Status und Beschriftungen, Blau für Links, heute und die Mappe. */
export const MUTED = '#98989d'
export const BLUE = '#0a84ff'

/** Das Wort zur Farbe. */
export function ampelWord(ampel: Ampel): string {
  return ampel === 'grau' ? 'ohne Datum' : ampel
}

/** Das Thema zu einer Liste; unbekannte Listen zählen zu „Sonstiges“. */
export function topicOfList(list: string): string {
  return THEMEN.find(t => t.list === list)?.name ?? 'Sonstiges'
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']

// ---------- Daten ----------

const pad = (n: number) => (n < 10 ? '0' : '') + n

/** Heutiges Datum JJJJ-MM-TT in der Ortszeit des Rechners. */
export function todayOf(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Uhrzeit HH:MM in der Ortszeit. */
export function timeOf(ms: number): string {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function utcOf(day: string): Date {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

/** Datum plus n Tage, JJJJ-MM-TT. */
export function addDays(day: string, n: number): string {
  const d = utcOf(day)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Tage von `from` bis `to` (negativ, wenn `to` davor liegt). */
export function daysBetween(from: string, to: string): number {
  return Math.round((utcOf(to).getTime() - utcOf(from).getTime()) / 86_400_000)
}

/** Montag der Woche, in der `day` liegt. */
export function mondayOf(day: string): string {
  const weekday = utcOf(day).getUTCDay()
  return addDays(day, -((weekday + 6) % 7))
}

export function weekdayOf(day: string): string {
  return WEEKDAYS[utcOf(day).getUTCDay()] ?? ''
}

/** „17.11.“, „7.12.“: ohne führende Nullen, wie in der Skizze und in der Rücksprache. */
export function shortDate(day: string): string {
  return `${Number(day.slice(8, 10))}.${Number(day.slice(5, 7))}.`
}

/** „Di 17.11.“ */
export function dayLabel(day: string): string {
  return `${weekdayOf(day)} ${shortDate(day)}`
}

/** Stand oder Bote: „18:42“ von heute, sonst „21.11. 18:42“. */
export function stampLabel(day: string, time: string, today: string): string {
  return day === today ? time : `${shortDate(day)} ${time}`
}

/**
 * Ein Datum „T.M.“ oder „TT.MM.“ mit optionalem Jahr als JJJJ-MM-TT. Ohne Jahr das
 * laufende; läge es damit über 60 Tage zurück, das nächste. Ungültiges ergibt leer.
 */
export function dateOf(dayText: string, monthText: string, yearText: string | undefined, today: string): string {
  const d = Number(dayText)
  const m = Number(monthText)
  if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12)) return ''
  let y = Number(today.slice(0, 4))
  if (yearText) y = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText)
  let day = `${y}-${pad(m)}-${pad(d)}`
  if (!yearText && daysBetween(day, today) > 60) day = `${y + 1}-${pad(m)}-${pad(d)}`
  // 31.11. und Ähnliches fallen weg.
  return addDays(day, 0) === day ? day : ''
}

const WD = '(?:Mo|Di|Mi|Do|Fr|Sa|So)\\.?\\s+'
const DATE = '(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4}|\\d{2}(?!\\d))?'
const TIME = '(?:\\s*,?\\s*(\\d{1,2})[:.](\\d{2})(?:\\s*Uhr)?)?'

/** Frist am Zellenanfang: optional „bis“, „vor“, „spätestens“, Wochentag, dann Datum, Uhrzeit optional. */
const CELL = new RegExp(`^(?:(?:bis|vor|spätestens)\\s+)?(?:${WD})?${DATE}${TIME}`, 'i')
/** Datum am Anfang der Spalte „Wann“. */
const WANN = new RegExp(`^(?:${WD})?${DATE}`, 'i')
/** Titel-Frist: „(bis <Datum>[ <Uhrzeit>])“, „(fällig <Datum>)“, „(Frist <Datum>)“. */
const TITLE_DEADLINE = new RegExp(`\\s*\\((?:bis|fällig|Frist)\\s+(?:${WD})?${DATE}${TIME}\\)`, 'i')

const timeText = (h: string | undefined, min: string | undefined) =>
  h !== undefined && min !== undefined && Number(h) < 24 ? `${pad(Number(h))}:${min}` : ''

/** Frist aus einer Zelle der Wiedervorlage, oder null, wenn die Zelle nicht mit einem Datum beginnt. */
export function parseDeadlineCell(cell: string, today: string): { date: string; time: string } | null {
  const m = CELL.exec(cell.trim())
  if (!m) return null
  const date = dateOf(m[1] ?? '', m[2] ?? '', m[3], today)
  return date ? { date, time: timeText(m[4], m[5]) } : null
}

/** Frist im Titel einer Erinnerung, oder null. */
export function titleDeadline(title: string, today: string): { date: string; time: string } | null {
  const m = TITLE_DEADLINE.exec(title)
  if (!m) return null
  const date = dateOf(m[1] ?? '', m[2] ?? '', m[3], today)
  return date ? { date, time: timeText(m[4], m[5]) } : null
}

/** Der Titel ohne die Klammer mit der Frist, die steht schon im Status. */
export function titleWithoutDeadline(title: string): string {
  return title.replace(TITLE_DEADLINE, '').trim()
}

// ---------- Erinnerungen ----------

/**
 * Liest die Ausgabe von `erinnerung.js list`, eine Zeile je Erinnerung:
 * `[ ] | Liste | JJJJ-MM-TT HH:MM | Titel | ID`, bei `[x]` dahinter das Erledigt-Datum.
 */
export function parseReminders(stdout: string): Reminder[] {
  const reminders: Reminder[] = []
  for (const raw of stdout.split('\n')) {
    const parts = raw.trim().split(' | ')
    const [status = '', list = '', due = ''] = parts
    if ((status !== '[ ]' && status !== '[x]') || parts.length < 5) continue
    const isDone = status === '[x]'
    const hasDoneOn = isDone && parts.length >= 6 && DAY.test(parts.at(-1) ?? '')
    const idAt = hasDoneOn ? parts.length - 2 : parts.length - 1
    const date = DAY.test(due.slice(0, 10)) ? due.slice(0, 10) : ''
    reminders.push({
      id: parts[idAt]?.trim() ?? '',
      list,
      title: parts.slice(3, idAt).join(' | ').trim(),
      date,
      time: date ? due.slice(11, 16) : '',
      isDone,
      doneOn: hasDoneOn ? (parts.at(-1) ?? '') : '',
    })
  }
  return reminders
}

// ---------- Wiedervorlage ----------

/** Kurzer, stabiler Name aus einem Text. */
export function hashOf(text: string): string {
  let hash = 0
  for (const ch of text) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0
  return hash.toString(36)
}

/** Zeilen der Tabelle oberhalb von „## Erledigt“, deren Spalte 3 eine Frist mit Datum hat. */
export function parseWiedervorlage(markdown: string, today: string): FristZeile[] {
  const rows: FristZeile[] = []
  for (const line of markdown.split('\n')) {
    if (/^##\s+Erledigt/.test(line)) break
    if (!line.trim().startsWith('|')) continue
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())
    if (cells.length < 3 || /^:?-+:?$/.test(cells[0] ?? '')) continue
    const [wannCell = '', text = '', fristCell = ''] = cells
    const deadline = parseDeadlineCell(fristCell, today)
    if (!deadline || text === '') continue
    const wann = WANN.exec(wannCell)
    rows.push({
      key: hashOf(`${text}|${fristCell}`),
      text,
      wann: wann ? dateOf(wann[1] ?? '', wann[2] ?? '', wann[3], today) : '',
      deadline: deadline.date,
      deadlineTime: deadline.time,
      ...(/^vor\b/i.test(fristCell) ? { isVor: true } : {}),
    })
  }
  return rows
}

const plain = (text: string) => text.replace(/\*\*/g, '').trim()

const BETRAG = /(?:(?:bis zu|bis|ab|rund|ca\.?|etwa|je|über|unter)\s+)?(?:(?:€|EUR)\s?\d[\d.,]*|\d[\d.,]*\s?(?:€|EUR\b|Euro\b))/gi

/** Der Bereich zeigt keine Geldbeträge: „Paket bis 500 € versichert“ wird „Paket versichert“. */
export function ohneBetrag(text: string): string {
  if (!/€|EUR|Euro/i.test(text)) return text
  return text
    .replace(BETRAG, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:)])/g, '$1')
    .trim()
}

/** Der Text ohne eine einleitende Bemerkung in Klammern. */
const withoutLeadingRemark = (text: string) => plain(text).replace(/^\([^)]*\)\s*/, '')

/**
 * Kopf einer Zeile: der Text bis zum ersten Doppelpunkt, wenn er in den ersten 40 Zeichen
 * steht, sonst die ersten zwei Wörter. Eine einleitende Klammer zählt nicht mit.
 */
export function headOf(text: string): string {
  const t = withoutLeadingRemark(text)
  const colon = t.indexOf(':')
  if (colon > 0 && colon < 40) return t.slice(0, colon).trim()
  return t.split(/\s+/).slice(0, 2).join(' ')
}

const words = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .filter(w => w.length >= 6),
  )

/**
 * Die Erinnerung zu einer Fristzeile, oder null. Kandidaten sind offene oder in den letzten
 * 14 Tagen erledigte Erinnerungen, deren Titel den Kopf enthält. Genau einer: der. Mehrere:
 * der mit Datum oder Titel-Frist am Fristtag, sonst der einzige offene. Ohne Kandidaten:
 * eine Erinnerung am Frist- oder Wann-Tag, die ein längeres Wort mit der Zeile teilt.
 */
export function linkOf(row: FristZeile, reminders: Reminder[], today: string): Reminder | null {
  const cutoff = addDays(today, -14)
  const pool = reminders.filter(r => !r.isDone || (r.doneOn !== '' && r.doneOn >= cutoff))
  const head = headOf(row.text).toLowerCase()
  const onDay = (r: Reminder, day: string) => day !== '' && (r.date === day || titleDeadline(r.title, today)?.date === day)
  const byHead = head === '' ? [] : pool.filter(r => r.title.toLowerCase().includes(head))
  if (byHead.length === 1) return byHead[0] ?? null
  if (byHead.length > 1) {
    const same = byHead.filter(r => onDay(r, row.deadline))
    if (same.length === 1) return same[0] ?? null
    const open = byHead.filter(r => !r.isDone)
    return open.length === 1 ? (open[0] ?? null) : null
  }
  const rowWords = words(plain(row.text))
  const near = pool.filter(
    r => (onDay(r, row.deadline) || onDay(r, row.wann)) && [...words(r.title)].some(w => rowWords.has(w)),
  )
  return near.length === 1 ? (near[0] ?? null) : null
}

/** Der erste Satz, ohne Klammern und ohne den Projektnamen am Anfang, höchstens 80 Zeichen. */
export function fristTitle(text: string, topic: string): string {
  let t = plain(text).replace(/\s*\([^)]*\)/g, '')
  const end = /[.!?](?=\s+[A-ZÄÖÜ]|\s*$)/.exec(t)
  if (end) t = t.slice(0, end.index)
  if (PROJEKT && topic === PROJEKT) t = ohneProjekt(t)
  return shorten(ohneBetrag(t.trim()), 80)
}

/**
 * Alle offenen Punkte: Erinnerungen, je mit Titel-Frist oder der Frist ihrer Zeile,
 * und die unverknüpften Fristen der Wiedervorlage. Zeilen einer erledigten Erinnerung
 * fallen weg, lokal erledigte Fristen auch. Dieselbe Sache steht nur einmal da.
 */
export function punkteOf(reminders: Reminder[], rows: FristZeile[], today: string, erledigt: Record<string, string> = {}): Punkt[] {
  const fromRows = new Map<string, { date: string; time: string }>()
  const fristen: Punkt[] = []
  for (const row of rows) {
    const link = linkOf(row, reminders, today)
    if (link) {
      if (link.isDone) continue
      const known = fromRows.get(link.id)
      if (!known || row.deadline < known.date) fromRows.set(link.id, { date: row.deadline, time: row.deadlineTime })
      continue
    }
    if (erledigt[row.key] !== undefined) continue
    const topic = istProjekt(withoutLeadingRemark(row.text)) ? PROJEKT : 'Sonstiges'
    fristen.push({
      key: `f-${row.key}`,
      kind: 'frist',
      id: row.key,
      topic,
      title: fristTitle(row.text, topic),
      date: '',
      time: '',
      deadline: row.deadline,
      deadlineTime: row.deadlineTime,
      isTermin: row.wann !== '' && row.wann === row.deadline,
      ...(row.isVor ? { isVor: true } : {}),
    })
  }
  const erinnerungen = reminders
    .filter(r => !r.isDone)
    .map((r): Punkt => {
      const deadline = titleDeadline(r.title, today) ?? fromRows.get(r.id) ?? { date: '', time: '' }
      return {
        key: `r-${r.id}`,
        kind: 'erinnerung',
        id: r.id,
        topic: topicOfList(r.list),
        title: ohneBetrag(titleWithoutDeadline(r.title)),
        date: r.date,
        time: r.time,
        deadline: deadline.date,
        deadlineTime: deadline.time,
        isTermin: false,
      }
    })
  return [...erinnerungen, ...fristen]
}

// ---------- Ampel ----------

/**
 * Mit Frist: rot, wenn sie heute ist oder vorbei; gelb, wenn sie in 7 Tagen liegt oder das
 * Erinnerungsdatum erreicht ist; sonst grün. Ohne Frist: rot ab dem Erinnerungsdatum, gelb bis
 * 7 Tage davor, sonst grün. Ohne beides: grau („ohne Datum“), nie grün.
 */
export function ampelOf(p: Punkt, today: string): Ampel {
  const week = addDays(today, 7)
  if (p.deadline) {
    if (p.deadline <= today) return 'rot'
    if (p.deadline <= week || (p.date !== '' && p.date <= today)) return 'gelb'
    return 'grün'
  }
  if (p.date) {
    if (p.date <= today) return 'rot'
    if (p.date <= week) return 'gelb'
    return 'grün'
  }
  return 'grau'
}

/** ◆, wenn eine Frist gilt; ● mit Datum; ○ ohne Datum. */
export function signOf(p: Punkt): string {
  return p.deadline ? '◆' : p.date ? '●' : '○'
}

/** Dran ist ein Punkt, wenn Erinnerungsdatum oder Frist heute oder früher liegt. */
export function isDran(p: Punkt, today: string): boolean {
  return (p.date !== '' && p.date <= today) || (p.deadline !== '' && p.deadline <= today)
}

export const isUndated = (p: Punkt) => p.date === '' && p.deadline === ''

/** Der Tag, an dem ein Punkt steht: die Frist, sonst das Erinnerungsdatum. */
export const placeOf = (p: Punkt) => p.deadline || p.date

const RANK: Record<Ampel, number> = { rot: 0, gelb: 1, grün: 2, grau: 3 }

const whenKey = (p: Punkt) => {
  const a = p.date ? `${p.date} ${p.time || '99'}` : '9999'
  const b = p.deadline ? `${p.deadline} ${p.deadlineTime || '99'}` : '9999'
  return a < b ? a : b
}

/** Rot zuerst, dann gelb, grün und ohne Datum; innerhalb nach dem frühesten Datum. */
export function sortPunkte(items: Punkt[], today: string): Punkt[] {
  return [...items].sort(
    (a, b) => RANK[ampelOf(a, today)] - RANK[ampelOf(b, today)] || whenKey(a).localeCompare(whenKey(b)),
  )
}

const at = (time: string) => (time ? ` ${time}` : '')

/**
 * Fälligkeit als kurzer Text: „überfällig seit 19.11.“, „heute 10:00“, „morgen“,
 * „dran seit 23.11. · Frist Mo 30.11.“, „Frist Di 24.11. 09:54“, „ohne Datum“.
 */
export function dueLabel(p: Punkt, today: string): string {
  if (isUndated(p)) return 'ohne Datum'
  if (p.deadline) {
    if (p.deadline < today) return `überfällig seit ${shortDate(p.deadline)}`
    const day = p.deadline === today ? 'heute' : dayLabel(p.deadline)
    const frist = `${p.isTermin ? '' : 'Frist '}${day}${at(p.deadlineTime)}`
    if (p.date !== '' && p.date < today) return `dran seit ${shortDate(p.date)} · ${frist}`
    if (p.date === today) return `heute${at(p.time)} · ${frist}`
    return frist
  }
  const diff = daysBetween(today, p.date)
  if (diff < 0) return `überfällig seit ${shortDate(p.date)}`
  if (diff === 0) return `heute${at(p.time)}`
  if (diff === 1) return 'morgen'
  return dayLabel(p.date)
}

/** „Werkstatt: Reifen wechseln“ wird „Werkstatt …“; ohne Doppelpunkt bleibt der Titel. */
export function titleHead(title: string): string {
  const colon = title.indexOf(':')
  return colon > 0 ? `${title.slice(0, colon).trim()} …` : shorten(title, 40)
}

const countText = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Ampel eines Themas: die Farbe seines dringendsten Punkts; nichts offen ist grau. */
export function topicAmpel(items: Punkt[], today: string): Ampel {
  const first = sortPunkte(items, today)[0]
  return first ? ampelOf(first, today) : 'grau'
}

/** Zeichen eines Themas: das seines dringendsten Punkts. */
export function topicSign(items: Punkt[], today: string): string {
  const first = sortPunkte(items, today)[0]
  return first ? signOf(first) : '○'
}

/** Status eines Themas: „rot · überfällig seit 19.11. · Werkstatt … · 1 ohne Datum“. */
export function topicStatus(items: Punkt[], today: string): string {
  if (items.length === 0) return 'ruht'
  const dated = sortPunkte(items.filter(p => !isUndated(p)), today)
  const undated = items.length - dated.length
  const first = dated[0]
  if (!first) return `ohne Datum · ${countText(undated, 'Punkt', 'Punkte')}`
  const tail = undated > 0 ? ` · ${undated} ohne Datum` : ''
  return `${ampelOf(first, today)} · ${dueLabel(first, today)} · ${titleHead(first.title)}${tail}`
}

/** Erledigt seit Montag dieser Woche (braucht die sechste Spalte). */
export function doneThisWeek(items: Reminder[], today: string): Reminder[] {
  const monday = mondayOf(today)
  return items.filter(r => r.isDone && r.doneOn >= monday && r.doneOn <= today)
}

/** Was heute in „Heute“ steht: dran, nicht auf morgen geschoben; rot zuerst, dann nach Datum. */
export function heuteOf(items: Punkt[], today: string, morgen: Record<string, string>): Punkt[] {
  return sortPunkte(
    items.filter(p => isDran(p, today) && !((morgen[p.key] ?? '') > today)),
    today,
  )
}

/** Auf morgen geschobene Punkte, die heute sonst dran wären. */
export function postponedOf(items: Punkt[], today: string, morgen: Record<string, string>): Punkt[] {
  return items.filter(p => isDran(p, today) && (morgen[p.key] ?? '') > today)
}

/** Ein Meilenstein: ein Termin des Projekts aus der Wiedervorlage (z. B. ein Start- oder Abgabetermin). */
export const isMeilenstein = (p: Punkt) => p.kind === 'frist' && p.isTermin && PROJEKT !== '' && p.topic === PROJEKT

/** Überfällig aus einem Vorrang-Thema: bleibt an einem schlechten Tag Zahl und rote Ampel. */
export const isVorrangUeberfaellig = (p: Punkt, today: string) =>
  VORRANG.has(p.topic) && !isUndated(p) && placeOf(p) < today

/** Eine harte Frist bis übermorgen; Überfälliges aus Vorrang-Themen zählt nicht dazu. */
export const isHart = (p: Punkt, today: string) =>
  p.deadline !== '' && p.deadline <= addDays(today, 2) && !isMeilenstein(p) && !isVorrangUeberfaellig(p, today)

/** An einem schlechten Tag: nur harte Fristen bis übermorgen. */
export function calmOf(items: Punkt[], today: string, morgen: Record<string, string>): Punkt[] {
  return sortPunkte(
    items.filter(p => isHart(p, today) && !((morgen[p.key] ?? '') > today)),
    today,
  )
}

/** „Alles andere wartet: 12 mit Datum, 8 ohne Datum.“ */
export function calmSentence(rest: Punkt[]): string {
  const undated = rest.filter(isUndated).length
  return `Alles andere wartet: ${rest.length - undated} mit Datum, ${undated} ohne Datum.`
}

/** Zahlen für die Zeile über dem Eingabefeld. */
export function summary(items: Punkt[], reminders: Reminder[], today: string, merk: Merk) {
  return {
    dran: heuteOf(items, today, merk.morgen).length,
    red: items.filter(p => ampelOf(p, today) === 'rot').length,
    doneWeek: doneThisWeek(reminders, today).length + fristenDoneThisWeek(merk, today).length,
  }
}

/** Lokal erledigte Fristen seit Montag. */
export function fristenDoneThisWeek(merk: Merk, today: string): string[] {
  const monday = mondayOf(today)
  return Object.entries(merk.erledigt)
    .filter(([, day]) => day >= monday && day <= today)
    .map(([key]) => key)
}

// ---------- Rücksprache ----------

/** Eine Sitzung, ein Chat oder eine Notiz; alles andere ist keine Herkunft (null). */
export function parseSource(piece: string): Herkunft | null {
  const session = /^\[(.+)\]\((claude:\/\/[^)\s]+)\)$/.exec(piece)
  if (session) return { kind: 'sitzung', title: (session[1] ?? '').trim(), href: session[2] ?? '' }
  const chat = /^Chat\s+[„“"](.+)[“”"]\s*\((https:\/\/[^)\s]+)\)$/.exec(piece)
  if (chat) return { kind: 'chat', title: (chat[1] ?? '').trim(), href: chat[2] ?? '' }
  const note = /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(piece)
  if (note) return { kind: 'sekretariat', note: (note[1] ?? '').trim() }
  return null
}

const SESSION_ADDRESS =
  /^claude:\/\/claude\.ai\/epitaxy\/local_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * Sicherheitsregel für „Sitzung öffnen“: Nur eine Adresse, die vollständig die Form einer
 * Claude-Code-Sitzung hat, darf an `open` gehen. Alles andere: kein Knopf, kein Aufruf.
 */
export function isSessionAddress(href: string): boolean {
  return SESSION_ADDRESS.test(href)
}

/** Die Herkunft als kurze Zeile: „Sitzung: Titel“, „Chat: Titel“, „Sekretariat · Notiz: Name“. */
export function sourceLabel(source: Herkunft): string {
  if (source.kind === 'sekretariat') return source.note ? `Sekretariat · Notiz: ${source.note}` : 'Sekretariat'
  return `${source.kind === 'chat' ? 'Chat' : 'Sitzung'}: ${source.title}`
}

/** Der Anhang für die Nachricht an die Sitzung: „ (Sitzung: Titel)“, „ (Chat: Titel)“ oder nichts. */
export function sourceSuffix(source: Herkunft): string {
  return source.kind === 'sekretariat' ? '' : ` (${sourceLabel(source)})`
}

/** Sätze eines Textes; ein Satz endet mit . ! oder ? vor einem Leerzeichen oder dem Ende. */
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=\S)/)
    .map(s => s.trim())
    .filter(s => s !== '')
}

/** Frage und Kontext: der letzte Satz mit Fragezeichen ist die Frage; ohne ihn ist alles Frage. */
export function splitQuestion(text: string): { question: string; context: string } {
  const parts = sentences(text)
  let index = -1
  parts.forEach((s, i) => {
    if (s.endsWith('?')) index = i
  })
  if (index < 0) return { question: text, context: '' }
  return {
    question: parts[index] ?? '',
    context: parts.filter((_, i) => i !== index).join(' '),
  }
}

/**
 * Liest die offenen Punkte unter `## Wartet auf mich`:
 * `- [ ] **Thema**: Kontext · Frage: … · Tipp: … · Antworten: A | B · seit … · nur dort · Später … · [Sitzung](claude://…)`.
 * Unbekannte Stücke kommen zum Text, nie zur Herkunft.
 */
export function parseRuecksprache(markdown: string): Mappenpunkt[] {
  const punkte: Mappenpunkt[] = []
  let isInside = false
  for (const line of markdown.split('\n')) {
    if (line.startsWith('## ')) {
      isInside = line.trim() === '## Wartet auf mich'
      continue
    }
    if (!isInside) continue
    const match = /^\s*- \[ \] \*\*(.+?)\*\*:?\s*(.*)$/.exec(line)
    if (!match) continue
    const [first = '', ...pieces] = (match[2] ?? '').split(' · ').map(p => p.trim())
    const text = [first]
    let question = ''
    let tip = ''
    let answers: string[] = []
    let since = ''
    let source: Herkunft | null = null
    let isOnlyThere = false
    let isResting = false
    let entscheidenBis = ''
    let folgen: string[] = []
    let anliegen = ''
    for (const piece of pieces) {
      const lower = piece.toLowerCase()
      const found = parseSource(piece)
      if (/^frage:/i.test(piece)) question = piece.slice(6).trim()
      else if (/^tipp:/i.test(piece)) tip = piece.slice(5).trim()
      else if (/^antworten:/i.test(piece)) answers = piece.slice(10).split('|').map(a => a.trim()).filter(a => a !== '')
      else if (/^folgen:/i.test(piece)) folgen = piece.slice(7).split('|').map(a => ohneBetrag(a.trim()))
      else if (/^entscheiden bis:/i.test(piece)) entscheidenBis = piece.slice(16).trim()
      else if (/^anliegen:/i.test(piece)) anliegen = ohneBetrag(piece.slice(9).trim())
      else if (lower.startsWith('seit ')) since = piece.slice(5).trim()
      else if (lower === 'nur dort') isOnlyThere = true
      else if (/^später\b/i.test(piece)) isResting = true
      else if (found) source = found
      else if (piece !== '') text.push(piece)
    }
    const whole = text.filter(t => t !== '').join(' · ')
    const split = question ? { question, context: whole } : splitQuestion(whole)
    punkte.push({
      topic: (match[1] ?? '').trim(),
      text: whole,
      question: ohneBetrag(split.question),
      context: ohneBetrag(split.context),
      tip: ohneBetrag(tip),
      answers,
      folgen,
      entscheidenBis,
      anliegen,
      since,
      source: source ?? { kind: 'sekretariat', note: '' },
      isOnlyThere,
      isResting,
      line: line.trim(),
    })
  }
  return punkte
}

/** „Letzter Rundgang: 22.11.2026 19:05 (…)“ tolerant gelesen, als „JJJJ-MM-TT HH:MM“, sonst leer. */
export function parseBote(markdown: string, today: string): string {
  const m = /letzter\s+rundgang\s*:?\s*(?:[A-Za-z]{2}\.?\s+)?(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?\s*,?\s*(?:um\s+)?(\d{1,2})[:.](\d{2})/i.exec(markdown)
  if (!m) return ''
  const day = dateOf(m[1] ?? '', m[2] ?? '', m[3], today)
  const time = timeText(m[4], m[5])
  return day && time ? `${day} ${time}` : ''
}

/** Ms-Zeitpunkt aus „JJJJ-MM-TT HH:MM“ in Ortszeit. */
export function msOf(stamp: string): number {
  const [day = '', time = '00:00'] = stamp.split(' ')
  const [y = 0, mo = 1, d = 1] = day.split('-').map(Number)
  const [h = 0, mi = 0] = time.split(':').map(Number)
  return new Date(y, mo - 1, d, h, mi).getTime()
}

/** Zwischen 08:30 und 20:30 und mehr als 5 Stunden seit dem letzten Rundgang. */
export function isBoteStill(bote: string, now: number): boolean {
  if (!bote) return false
  const minutes = new Date(now).getHours() * 60 + new Date(now).getMinutes()
  if (minutes < 8 * 60 + 30 || minutes > 20 * 60 + 30) return false
  return now - msOf(bote) > 5 * 60 * 60 * 1000
}

/** Eine eigene Antwort aus der Mappe: Zeilenumbrüche zu Leerzeichen, getrimmt, höchstens 500 Zeichen. */
export function cleanAnswer(raw: string): string {
  return raw.replace(/[\r\n]+/g, ' ').trim().slice(0, 500).trimEnd()
}

/** Kurzer, stabiler Name eines Mappenpunkts, damit sein Eingabefeld bei ihm bleibt, wenn die Liste sich ändert. */
export function pointId(p: Pick<Mappenpunkt, 'topic' | 'text'>): string {
  return hashOf(`${p.topic}|${p.text}`)
}

/** Kürzt einen Text an einer Wortgrenze. */
export function shorten(text: string, max = 160): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()} …`
}

/** Gesendete Antworten, deren Zeile sich geändert hat oder verschwunden ist, fallen weg. */
export function pruneSent(sent: Record<string, Gesendet>, mappe: Mappenpunkt[]): Record<string, Gesendet> {
  const lines = new Map(mappe.map(p => [p.topic, p.line]))
  return Object.fromEntries(Object.entries(sent).filter(([topic, s]) => lines.get(topic) === s.line))
}

export const STALE_MS = 30 * 60 * 1000

// ---------- Speicher ----------

const FORMS: readonly Tagesform[] = ['gut', 'mittel', 'schlecht']

/** Liest einen gespeicherten Wert; alles Unbekannte ist null. */
export function asSavedForm(value: unknown): SavedForm | null {
  if (typeof value !== 'object' || value === null) return null
  const { date, form } = value as Record<string, unknown>
  if (typeof date !== 'string' || !FORMS.includes(form as Tagesform)) return null
  return { date, form: form as Tagesform }
}

const dayMap = (value: unknown): Record<string, string> => {
  if (typeof value !== 'object' || value === null) return {}
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, v]) => typeof v === 'string' && DAY.test(v))) as Record<string, string>
}

export const EMPTY_MERK: Merk = { morgen: {}, spaeter: {}, erledigt: {} }

/** Liest die lokalen Vermerke; Unbekanntes fällt weg. */
export function asMerk(value: unknown): Merk {
  if (typeof value !== 'object' || value === null) return EMPTY_MERK
  const v = value as Record<string, unknown>
  return { morgen: dayMap(v['morgen']), spaeter: dayMap(v['spaeter']), erledigt: dayMap(v['erledigt']) }
}

/** Abgelaufenes fällt weg: morgen und später ab ihrem Tag, Erledigtes nach 60 Tagen. */
export function pruneMerk(merk: Merk, today: string): Merk {
  const keep = (map: Record<string, string>, ok: (day: string) => boolean) =>
    Object.fromEntries(Object.entries(map).filter(([, day]) => ok(day)))
  return {
    morgen: keep(merk.morgen, day => day > today),
    spaeter: keep(merk.spaeter, day => day > today),
    erledigt: keep(merk.erledigt, day => daysBetween(day, today) <= 60),
  }
}

/** Liest gesendete Antworten; Unbekanntes fällt weg. */
export function asSent(value: unknown): Record<string, Gesendet> {
  if (typeof value !== 'object' || value === null) return {}
  const out: Record<string, Gesendet> = {}
  for (const [topic, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw !== 'object' || raw === null) continue
    const { text, prompt, at: time, line } = raw as Record<string, unknown>
    if (typeof text === 'string' && typeof prompt === 'string' && typeof time === 'number' && typeof line === 'string') {
      out[topic] = { text, prompt, at: time, line }
    }
  }
  return out
}

/** Die Tagesform gilt nur am Tag, an dem sie gesetzt wurde; sonst Mittel. */
export function formFor(saved: SavedForm | null | undefined, today: string): Tagesform {
  return saved && saved.date === today ? saved.form : 'mittel'
}

/** Mit Datum, weil ein Abschnitt im Systemprompt für den ganzen Faden stehen bleibt. */
export function formSentence(form: Tagesform, today: string): string {
  return `Tagesform vom ${shortDate(today)} (aus dem Bereich): ${form}`
}

// ---------- Strahl ----------

export const STRAHL_DAYS = 8

export type StrahlPunkt = { punkt: Punkt; day: number; ampel: Ampel }

/** Offene datierte Punkte bis heute + 8 Tage, an der Frist oder sonst am Erinnerungsdatum; Überfälliges mit negativem Tag. */
export function strahlPoints(items: Punkt[], today: string): StrahlPunkt[] {
  const end = addDays(today, STRAHL_DAYS)
  return sortByPlace(items.filter(p => !isUndated(p) && placeOf(p) <= end)).map(p => ({
    punkt: p,
    day: daysBetween(today, placeOf(p)),
    ampel: ampelOf(p, today),
  }))
}

export function sortByPlace(items: Punkt[]): Punkt[] {
  const key = (p: Punkt) => `${placeOf(p)} ${(p.deadline ? p.deadlineTime : p.time) || '99'}`
  return [...items].sort((a, b) => key(a).localeCompare(key(b)))
}

/** Wann ein Punkt in der Legende steht: „überfällig seit 19.11.“ oder „Di 24.11. 09:54“. */
export function strahlWhen(p: StrahlPunkt): string {
  const day = placeOf(p.punkt)
  if (p.day < 0) return `überfällig seit ${shortDate(day)}`
  const time = p.punkt.deadline ? p.punkt.deadlineTime : p.punkt.time
  return `${p.day === 0 ? 'heute' : dayLabel(day)}${at(time)}`
}

/** Die Strahl-Zeile als Text: „überfällig ●●● │ Mo 23. ● · Di 24. ◆◆“. */
export function strahlLine(points: StrahlPunkt[]): { overdue: StrahlPunkt[]; days: { label: string; points: StrahlPunkt[] }[] } {
  const overdue = points.filter(p => p.day < 0)
  const days: { label: string; points: StrahlPunkt[] }[] = []
  for (const p of points.filter(q => q.day >= 0)) {
    const day = placeOf(p.punkt)
    const label = p.day === 0 ? 'heute' : `${weekdayOf(day)} ${Number(day.slice(8, 10))}.`
    const last = days.at(-1)
    if (last && last.label === label) last.points.push(p)
    else days.push({ label, points: [p] })
  }
  return { overdue, days }
}

export const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
