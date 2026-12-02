// Reine Logik des Arbeitsplatzes, ohne $: die neue Datei, Plan, Spalten, Lage, Strahl und Wochenbalken.

import type { Arbeitsplatz, Hinweis, Mappenpunkt, Merk, PlanEintrag, Punkt, Reminder, Tagesform } from '../types'
import {
  BLUE,
  COLOR,
  addDays,
  dateOf,
  dayLabel,
  daysBetween,
  doneThisWeek,
  escapeXml,
  isVorrangUeberfaellig,
  isMeilenstein,
  isHart,
  isUndated,
  mondayOf,
  ohneBetrag,
  placeOf,
  shortDate,
  sortByPlace,
  sortPunkte,
  todayOf,
  weekdayOf,
} from './logic'

// ---------- Datei „Sekretariat - Arbeitsplatz.md“ ----------

export const EMPTY_PLATZ: Arbeitsplatz = { planFuer: '', plan: [], wartet: [], hinweise: [], eilig: [] }

/** Liest die vier Abschnitte. Unbekanntes bleibt liegen, eine leere Datei ergibt einen leeren Arbeitsplatz. */
export function parseArbeitsplatz(markdown: string): Arbeitsplatz {
  const out: Arbeitsplatz = { planFuer: '', plan: [], wartet: [], hinweise: [], eilig: [] }
  let section = ''
  for (const raw of markdown.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('## ')) {
      section = line.slice(3).trim().toLowerCase()
      continue
    }
    if (section === 'plan') {
      const fuer = /^Für:\s*(\d{4}-\d{2}-\d{2})\s*$/i.exec(line)
      if (fuer) {
        out.planFuer = fuer[1] ?? ''
        continue
      }
    }
    if (!line.startsWith('- ')) continue
    const body = line.slice(2).trim()
    const [first = '', ...rest] = body.split(' · ').map(p => p.trim())
    if (section === 'plan' && first !== '') out.plan.push({ anfang: first, zusatz: ohneBetrag(rest.join(' · ')) })
    else if (section === 'hinweise' && first !== '' && rest.length > 0) out.hinweise.push({ anfang: first, text: ohneBetrag(rest.join(' · ')) })
    else if (section === 'eilig' && body !== '') out.eilig.push(body)
    else if (section === 'wartet auf andere') {
      const m = /^\*\*(.+?)\*\*:?\s*(.*)$/.exec(body)
      if (!m) continue
      const [was = '', ...pieces] = (m[2] ?? '').split(' · ').map(p => p.trim())
      const entry = { wer: (m[1] ?? '').trim(), was: ohneBetrag(was), thema: '', seit: '', termin: '', blockiert: '' }
      for (const piece of pieces) {
        if (/^thema:/i.test(piece)) entry.thema = piece.slice(6).trim()
        else if (/^seit\s/i.test(piece)) entry.seit = piece.slice(5).trim()
        else if (/^termin\s/i.test(piece)) entry.termin = piece.slice(7).trim()
        else if (/^blockiert:/i.test(piece)) entry.blockiert = ohneBetrag(piece.slice(10).trim())
        else if (piece !== '') entry.was = `${entry.was} · ${ohneBetrag(piece)}`
      }
      out.wartet.push(entry)
    }
  }
  return out
}

const beginsWith = (title: string, start: string) => title.toLowerCase().startsWith(start.toLowerCase())

/** Der erste offene Punkt, dessen Titel so beginnt. */
export const punktZu = (items: Punkt[], start: string) => items.find(p => beginsWith(p.title, start))

export const hinweisOf = (p: Punkt, hinweise: Hinweis[]) => hinweise.find(h => beginsWith(p.title, h.anfang))?.text ?? ''

/** Ein Hinweis, der mit „erst nach“ beginnt, schließt den Punkt vom automatischen Vorschlag aus. */
export const isErstNach = (p: Punkt, hinweise: Hinweis[]) => /^erst nach\b/i.test(hinweisOf(p, hinweise))

/** Der Zusatz einer Planzeile für diesen Punkt, wenn der Plan der Datei für den Zieltag gilt. */
export function planZusatz(p: Punkt, platz: Arbeitsplatz, ziel: string): string {
  if (platz.planFuer !== ziel) return ''
  return platz.plan.find(z => beginsWith(p.title, z.anfang))?.zusatz ?? ''
}

/** Die eiligen Punkte ohne Datum, mit dem Namen aus der Datei. */
export function eiligOf(items: Punkt[], eilig: string[]): { punkt: Punkt; name: string }[] {
  const out: { punkt: Punkt; name: string }[] = []
  for (const name of eilig) {
    const punkt = items.find(p => isUndated(p) && beginsWith(p.title, name))
    if (punkt && !out.some(o => o.punkt.key === punkt.key)) out.push({ punkt, name })
  }
  return out
}

/** Lokal gesetzte Daten: Sie gelten nur für Punkte, die selbst kein Datum haben. */
export function mitDaten(items: Punkt[], daten: Record<string, string>): Punkt[] {
  return items.map(p => (isUndated(p) && daten[p.key] ? { ...p, date: daten[p.key] ?? '' } : p))
}

export function asDaten(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) return {}
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(([, v]) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)),
  ) as Record<string, string>
}

export function asPlaene(value: unknown): Record<string, PlanEintrag> {
  if (typeof value !== 'object' || value === null) return {}
  const out: Record<string, PlanEintrag> = {}
  for (const [day, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw !== 'object' || raw === null) continue
    const { ids, isConfirmed, isEdited } = raw as Record<string, unknown>
    if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string')) continue
    out[day] = { ids: ids as string[], isConfirmed: isConfirmed === true, isEdited: isEdited === true }
  }
  return out
}

/** Pläne vergangener Tage fallen weg, lokale Daten nach 30 Tagen. */
export function prunePlaene(plaene: Record<string, PlanEintrag>, today: string): Record<string, PlanEintrag> {
  return Object.fromEntries(Object.entries(plaene).filter(([day]) => day >= today))
}

export function pruneDaten(daten: Record<string, string>, today: string): Record<string, string> {
  return Object.fromEntries(Object.entries(daten).filter(([, day]) => daysBetween(day, today) <= 30))
}

// ---------- Plan ----------

export const PLAN_LIMIT: Record<Tagesform, number> = { gut: 5, mittel: 3, schlecht: 0 }

/** Bis 17:59 Uhr plant der Bereich für heute, ab 18:00 Uhr für morgen. */
export function zielTag(ms: number): string {
  const today = todayOf(ms)
  return new Date(ms).getHours() < 18 ? today : addDays(today, 1)
}

const unique = (ids: string[]) => [...new Set(ids)]

/** Der eigene Vorschlag: Überfälliges aus Vorrang-Themen, nächste Fristen, das Übrige mit Datum. */
export function autoVorschlag(items: Punkt[], platz: Arbeitsplatz, today: string): string[] {
  const pool = items.filter(p => !isUndated(p) && !isMeilenstein(p) && !isErstNach(p, platz.hinweise))
  const vorrang = sortByPlace(pool.filter(p => isVorrangUeberfaellig(p, today)))
  const fristen = sortByPlace(pool.filter(p => p.deadline !== '' && p.deadline >= today))
  return unique([...vorrang, ...fristen, ...sortByPlace(pool)].map(p => p.key))
}

/** Der Vorschlag für den Zieltag bei dieser Tagesform. */
export function planVorschlag(items: Punkt[], platz: Arbeitsplatz, form: Tagesform, ziel: string, today: string): string[] {
  if (form === 'schlecht') return sortPunkte(items.filter(p => isHart(p, today)), today).map(p => p.key)
  const auto = autoVorschlag(items, platz, today)
  const ausDatei = platz.planFuer === ziel ? platz.plan.flatMap(z => punktZu(items, z.anfang)?.key ?? []) : []
  const base = ausDatei.length > 0 ? ausDatei : auto
  return unique(form === 'gut' ? [...base, ...auto] : base).slice(0, PLAN_LIMIT[form])
}

export type PlanStand = {
  items: Punkt[]
  /** Was als Plan gilt: der gespeicherte oder der Vorschlag */
  ids: string[]
  isConfirmed: boolean
  isEdited: boolean
  limit: number
  canAdd: boolean
  /** Ein bestätigter Plan, der über dem Limit der Tagesform liegt */
  isOver: boolean
}

export function planStand(entry: PlanEintrag | undefined, vorschlag: string[], items: Punkt[], form: Tagesform): PlanStand {
  const ids = entry?.ids ?? vorschlag
  const planned = ids.flatMap(id => items.find(p => p.key === id) ?? [])
  const limit = form === 'schlecht' ? planned.length : PLAN_LIMIT[form]
  return {
    items: planned,
    ids,
    isConfirmed: entry?.isConfirmed === true,
    isEdited: entry?.isEdited === true,
    limit,
    canAdd: form !== 'schlecht' && planned.length < limit,
    isOver: form !== 'schlecht' && planned.length > limit,
  }
}

// ---------- Spalten ----------

export type Spalten = { layout: 'drei' | 'zwei' | 'eins'; side: number; center: number; insp: number }

export const SIDE_COLS = 24

/**
 * Ab 110 Spalten drei, darunter zwei (die Seitenleiste rückt nach unten), schmal oder auf dem
 * iPhone eine. Bei 122 Spalten (rund 1000 Pixel) ergibt das 24, 60 und 38, wie 196, 496 und 308
 * Pixel in der Vorlage.
 */
export function spalten(surface: string, columns: number): Spalten {
  if (surface === 'mobile' || columns < 72) return { layout: 'eins', side: columns, center: columns, insp: columns }
  if (columns >= 110) {
    const insp = Math.max(32, Math.min(44, Math.round(columns * 0.31)))
    return { layout: 'drei', side: SIDE_COLS, center: columns - SIDE_COLS - insp, insp }
  }
  const insp = Math.max(30, Math.min(40, Math.round(columns * 0.38)))
  return { layout: 'zwei', side: columns, center: columns - insp, insp }
}

/** Die feste Breite des Strahls in Pixeln: etwas schmaler als die Spalte, damit nichts abgeschnitten wird. */
export const strahlPixels = (surface: string, cols: number) =>
  Math.max(240, Math.min(900, Math.round((cols - 3) * (surface === 'mobile' ? 7 : 7.6))))

// ---------- Texte ----------

const TAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag']
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

/** „Sonntag, 22. November“ */
export function langDatum(day: string): string {
  const d = new Date(`${day}T12:00:00Z`)
  return `${TAGE[d.getUTCDay()]}, ${d.getUTCDate()}. ${MONATE[d.getUTCMonth()]}`
}

/** Kalenderwoche nach ISO 8601. */
export function kwOf(day: string): number {
  const thursday = addDays(mondayOf(day), 3)
  const newYear = `${thursday.slice(0, 4)}-01-01`
  return Math.floor(daysBetween(newYear, thursday) / 7) + 1
}

/** „Mo 23“ in der Datumsspalte, Überfälliges als „19.11.“ */
export const spaltenDatum = (day: string, today: string) =>
  day < today ? shortDate(day) : `${weekdayOf(day)} ${Number(day.slice(8, 10))}`

/** Kurzname eines Punkts: der Text vor dem Doppelpunkt. */
export function kurz(title: string): string {
  const colon = title.indexOf(':')
  return (colon > 0 ? title.slice(0, colon) : title).trim()
}

export const inTagen = (n: number) => (n === 0 ? 'heute' : n === 1 ? 'morgen' : `in ${n} Tagen`)

/** Das Wort zur Ampel eines Themas. */
export function ampelWort(ampel: string, hasItems: boolean): string {
  if (ampel === 'rot') return 'Rot'
  if (ampel === 'gelb') return 'Gelb'
  if (ampel === 'grün') return 'Grün'
  return hasItems ? 'Ohne Datum' : 'Ruht'
}

/** Der Grund im Lagebericht: „überfällig seit 19.11.“, „Frist Di 24.11. 09:54“, „morgen Steuer“. */
export function grundOf(items: Punkt[], today: string): string {
  const dated = sortByPlace(items.filter(p => !isUndated(p)))
  const over = dated.find(p => placeOf(p) < today)
  if (over) return `überfällig seit ${shortDate(placeOf(over))}`
  const next = dated[0]
  if (next) {
    const day = placeOf(next)
    if (next.deadline && !isMeilenstein(next)) return `Frist ${dayLabel(day)}${next.deadlineTime ? ` ${next.deadlineTime}` : ''}`
    if (daysBetween(today, day) === 1) return `morgen ${kurz(next.title)}`
    return `${dayLabel(day)} ${kurz(next.title)}`
  }
  return items.length > 0 ? `${items.length} ohne Datum` : 'nichts offen'
}

/** Der Tag aus „Mo 23.11., damit …“ als JJJJ-MM-TT, sonst leer. */
export function entscheidenTag(text: string, today: string): string {
  const m = /(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2}(?!\d))?/.exec(text)
  return m ? dateOf(m[1] ?? '', m[2] ?? '', m[3], today) : ''
}

/** Welche Antwort der Tipp empfiehlt: die erste, deren Wortlaut im Tipp steht, sonst -1. */
export function tippIndex(answers: string[], tip: string): number {
  if (tip === '') return -1
  const lower = tip.toLowerCase()
  return answers.findIndex(a => lower.includes(a.toLowerCase()))
}

// ---------- Strahl ----------

export type Marke = { day: string; topic: string; text: string }

/** Die blauen Mappe-Marken: offene Punkte mit „Entscheiden bis“. */
export function mappeMarken(mappe: Mappenpunkt[], isOpen: (p: Mappenpunkt) => boolean, today: string): Marke[] {
  return mappe.flatMap(p => {
    if (!isOpen(p) || p.entscheidenBis === '') return []
    const day = entscheidenTag(p.entscheidenBis, today)
    return day ? [{ day, topic: p.topic, text: `Mappe: ${p.topic}, entscheiden bis ${shortDate(day)}` }] : []
  })
}

const VARS =
  'svg{--f:#f2f2f7;--bg:#1c1c1e;--l1:rgba(255,255,255,.92);--l2:rgba(235,235,245,.62);--l3:rgba(235,235,245,.42);--sep:rgba(255,255,255,.2);--hov:rgba(255,255,255,.05)}' +
  '@media (prefers-color-scheme:light){svg{--f:#1c1c1e;--bg:#fff;--l1:rgba(0,0,0,.88);--l2:rgba(60,60,67,.62);--l3:rgba(60,60,67,.42);--sep:rgba(0,0,0,.2);--hov:rgba(0,0,0,.05)}}'

export type BandOptionen = { width: number; isAnimated: boolean; thema: string | null }

/**
 * Der Strahl als Band über neun Tage, wie im Prototyp: links die Überfälligen, ein atmender
 * Heute-Strich, ● Erinnerung, ◆ Frist, ◇ Meilenstein, blau die Mappe. Das Einzeichnen läuft nur
 * bei `isAnimated`; `prefers-reduced-motion` schaltet jede Bewegung ab.
 */
export function strahlBand(items: Punkt[], today: string, marken: Marke[], o: BandOptionen): { svg: string; width: number; height: number } {
  const W = o.width
  const H = 76
  const x0 = 72
  const tail = 20
  const p = (W - x0 - tail) / 8
  const Y = 36
  const compact = W < 400
  const X = (d: number) => Math.round((x0 + d * p) * 10) / 10
  const dated = sortByPlace(items.filter(i => !isUndated(i)))
  const offset = (i: Punkt) => daysBetween(today, placeOf(i))
  const dim = (topic: string) => (o.thema && topic !== o.thema ? ' dim' : '')
  let n = 0
  const diamond = (x: number, r: number) => `M${x} ${Y - r}L${x + r} ${Y}L${x} ${Y + r}L${x - r} ${Y}Z`
  const mark = (i: Punkt, x: number) => {
    const st = `style="--i:${n++}"`
    if (isMeilenstein(i)) return `<path class="m me${dim(i.topic)}" ${st} d="${diamond(x, 6)}" stroke-width="1.5" stroke-linejoin="round"/>`
    if (i.deadline) return `<path class="m fr${dim(i.topic)}" ${st} d="${diamond(x, 4.5)}"/>`
    return `<circle class="m${dim(i.topic)}" ${st} cx="${x}" cy="${Y}" r="3" fill="${COLOR.grau}"/>`
  }

  const over = dated.filter(i => offset(i) < 0)
  const overStep = over.length > 1 ? Math.min(12, (x0 - 22) / (over.length - 1)) : 12
  let out = `<g class="c"><rect x="0" y="0" width="${x0 - 6}" height="${H}" rx="4" fill="transparent"/>`
  over.forEach((i, k) => {
    out += `<circle class="m${dim(i.topic)}" style="--i:${n++}" cx="${Math.round((8 + k * overStep) * 10) / 10}" cy="${Y}" r="3" fill="${COLOR.rot}"/>`
  })
  if (over.length > 0) {
    out += `<text x="0" y="56" class="s2">${over.length} überfällig</text><title>Überfällig: ${escapeXml(over.map(i => kurz(i.title)).join(', '))}</title>`
  }
  out += '</g>'

  for (let d = 0; d <= 8; d++) {
    const day = addDays(today, d)
    const x = X(d)
    const onDay = dated.filter(i => offset(i) === d)
    const mp = marken.filter(m => m.day === day)
    const wd = weekdayOf(day)
    const isWeekend = wd === 'Sa' || wd === 'So'
    const tips = [...mp.map(m => m.text), ...onDay.map(i => kurz(i.title))]
    out += `<g class="c"><rect x="${(x - p / 2).toFixed(1)}" y="0" width="${p.toFixed(1)}" height="${H}" rx="4" fill="transparent"/>`
    if (d > 0 && (!compact || d % 2 === 0)) {
      out += `<text x="${x}" y="14" text-anchor="middle" class="${isWeekend ? 's3' : 's2'}">${wd} ${Number(day.slice(8, 10))}</text>`
    }
    const pre = onDay.filter(i => i.isVor)
    const norm = onDay.filter(i => !i.isVor)
    const total = norm.length + mp.length
    if (d > 0 && total < 2) out += `<line x1="${x}" x2="${x}" y1="${Y - 3}" y2="${Y + 3}" class="tick"/>`
    const spread = total > 1 ? Math.min(total === 2 ? 11 : 9, (p - 6) / (total - 1)) : 0
    const at = (k: number) => Math.round((x + (k - (total - 1) / 2) * spread) * 10) / 10
    pre.forEach(i => {
      out += mark(i, Math.round((x - Math.max(p * 0.32, 14)) * 10) / 10)
    })
    mp.forEach((m, k) => {
      const c = o.thema && m.topic.split(' ')[0] !== o.thema ? ' dim' : ''
      out += `<path class="m${c}" style="--i:${n++}" d="${diamond(at(k), 4.5)}" fill="${BLUE}"/>`
    })
    if (mp.length > 0) out += `<text x="${x}" y="27" text-anchor="middle" class="s1b">Mappe</text>`
    norm.forEach((i, k) => {
      out += mark(i, at(k + mp.length))
    })
    norm.filter(isMeilenstein).forEach(i => {
      out += `<text x="${x}" y="56" text-anchor="middle" class="s1">${escapeXml(kurz(i.title))}</text><text x="${x}" y="70" text-anchor="middle" class="s2">${inTagen(d)}</text>`
    })
    if (tips.length > 0) out += `<title>${escapeXml(`${dayLabel(day)}: ${tips.join(', ')}`)}</title>`
    out += '</g>'
  }

  const motion = o.isAnimated
    ? `.bl{stroke-dasharray:${W};stroke-dashoffset:${W};animation:dr 320ms cubic-bezier(0,0,.58,1) forwards}` +
      '.m{opacity:0;animation:fi 180ms cubic-bezier(0,0,.58,1) forwards;animation-delay:calc(90ms + var(--i)*14ms)}' +
      '@keyframes dr{to{stroke-dashoffset:0}}@keyframes fi{to{opacity:1}}'
    : ''
  const css =
    VARS +
    'text{font:400 11px -apple-system,BlinkMacSystemFont,sans-serif;font-variant-numeric:tabular-nums}' +
    `.s1{fill:var(--l1);font-weight:500}.s1b{fill:${BLUE};font-weight:500}.s2{fill:var(--l2)}.s3{fill:var(--l3)}.nw{fill:${BLUE};font-weight:600}` +
    '.bl,.tick{stroke:var(--sep)}.fr{fill:var(--f)}.me{fill:var(--bg);stroke:var(--f)}' +
    '.c:hover rect{fill:var(--hov)}' +
    '.m{transform-box:fill-box;transform-origin:center;transition:transform 160ms cubic-bezier(0,0,.58,1)}' +
    '.c:hover .m{transform:scale(1.24)}.dim{opacity:.2!important}' +
    '.now{animation:br 3600ms ease-in-out infinite}@keyframes br{0%,100%{opacity:1}50%{opacity:.6}}' +
    motion +
    '@media (prefers-reduced-motion:reduce){.bl,.m,.now{animation:none!important;opacity:1;stroke-dashoffset:0}.dim{opacity:.2!important}.m{transition:none}.c:hover .m{transform:none}}'
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Strahl: Fristen und Meilensteine bis ${dayLabel(addDays(today, 8))}"><style>${css}</style>` +
    `<line class="bl" x1="0" x2="${W}" y1="${Y}" y2="${Y}"/>` +
    out +
    `<text x="${X(0)}" y="14" text-anchor="middle" class="nw">Heute</text>` +
    `<line class="now" x1="${X(0)}" x2="${X(0)}" y1="20" y2="52" stroke="${BLUE}" stroke-width="1.5" stroke-linecap="round"/></svg>`
  return { svg, width: W, height: H }
}

// ---------- Wochenbalken ----------

/** Erledigt je Tag, Montag bis Sonntag der laufenden Woche: abgehakte Erinnerungen und lokal erledigte Fristen. */
export function wochenZahlen(reminders: Reminder[], merk: Merk, today: string): number[] {
  const monday = mondayOf(today)
  const counts = [0, 0, 0, 0, 0, 0, 0]
  const add = (day: string) => {
    const i = daysBetween(monday, day)
    if (i >= 0 && i < 7 && day <= today) counts[i] = (counts[i] ?? 0) + 1
  }
  doneThisWeek(reminders, today).forEach(r => add(r.doneOn))
  Object.values(merk.erledigt).forEach(add)
  return counts
}

export const wochenIndex = (today: string) => daysBetween(mondayOf(today), today)

/** Die Balken der Woche. Mit `vorher` wächst der heutige Balken einmal in 300 ms. */
export function wochenSvg(values: number[], todayIndex: number, vorher: number | null): { svg: string; width: number; height: number } {
  const max = Math.max(5, ...values)
  const hh = (n: number) => (n > 0 ? Math.max(3, Math.round((n / max) * 22)) : 0)
  const bw = 8
  const step = 14
  const W = bw + 6 * step
  const H = 36
  const base = 24
  const letters = 'MDMDFSS'
  const names = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
  let bars = ''
  values.forEach((n, k) => {
    const x = k * step
    const h = hh(n)
    const isToday = k === todayIndex
    bars += n
      ? `<rect${isToday ? ' class="td"' : ''} x="${x}" y="${base - h}" width="${bw}" height="${h}" rx="2" fill="${isToday ? COLOR.grün : '#30d1586b'}"><title>${names[k]}: ${n} erledigt</title></rect>`
      : `<rect class="zero" x="${x}" y="${base - 1}" width="${bw}" height="1"><title>${names[k]}: nichts erledigt</title></rect>`
    bars += `<text x="${x + bw / 2}" y="${H - 2}" text-anchor="middle" class="${isToday ? 'd1' : 'd2'}">${letters[k]}</text>`
  })
  const now = values[todayIndex] ?? 0
  const grows = vorher !== null && now > vorher && hh(now) > 0
  const from = grows ? (hh(vorher) / hh(now)).toFixed(3) : '1'
  const css =
    VARS +
    'text{font:500 9px -apple-system,BlinkMacSystemFont,sans-serif}.d1{fill:var(--l1)}.d2{fill:var(--l3)}.zero{fill:var(--sep)}' +
    (grows
      ? `.td{transform-box:fill-box;transform-origin:50% 100%;animation:gr 300ms cubic-bezier(0,0,.58,1) both}@keyframes gr{from{transform:scaleY(${from})}to{transform:scaleY(1)}}`
      : '') +
    '@media (prefers-reduced-motion:reduce){.td{animation:none}}'
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Erledigt je Tag, Mo bis So: ${values.join(', ')}"><style>${css}</style>${bars}</svg>`,
    width: W,
    height: H,
  }
}

// ---------- Symbole ----------

const ICONS: Record<string, string> = {
  agenda: `<circle cx="3" cy="4" r="1" fill="${BLUE}"/><circle cx="3" cy="8" r="1" fill="${BLUE}"/><circle cx="3" cy="12" r="1" fill="${BLUE}"/><path d="M6.5 4h7M6.5 8h7M6.5 12h7" stroke="${BLUE}" stroke-width="1.3" stroke-linecap="round"/>`,
  plan: `<rect x="2" y="3" width="12" height="11" rx="2.5" fill="none" stroke="${BLUE}" stroke-width="1.3"/><path d="M2 6.5h12" stroke="${BLUE}" stroke-width="1.3"/><circle cx="5.5" cy="10" r="1.3" fill="${BLUE}"/>`,
  woche: `<rect x="2" y="3" width="12" height="11" rx="2.5" fill="none" stroke="${BLUE}" stroke-width="1.3"/><path d="M2 6.5h12" stroke="${BLUE}" stroke-width="1.3"/><circle cx="5" cy="10.2" r=".9" fill="${BLUE}"/><circle cx="8" cy="10.2" r=".9" fill="${BLUE}"/><circle cx="11" cy="10.2" r=".9" fill="${BLUE}"/>`,
  sess: `<rect x="2" y="3" width="12" height="10" rx="2.5" fill="none" stroke="${BLUE}" stroke-width="1.3"/><path d="M5 6.3 7 8l-2 1.7M8.6 10h2.4" fill="none" stroke="${BLUE}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`,
  ohne: `<circle cx="8" cy="8" r="5.6" fill="none" stroke="${BLUE}" stroke-width="1.3" stroke-dasharray="2.2 2"/>`,
}

export const iconSvg = (kind: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">${ICONS[kind] ?? ''}</svg>`
