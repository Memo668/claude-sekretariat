// Reine Logik der App „Sekretariat“: Parsen, Fristen, Verknüpfen, Ampel, Plan, Mappe.
// Übernommen aus der Mod „sekretariat-ampel“ (hooks/logic.ts und hooks/arbeitsplatz.ts),
// ohne Typen, damit sie im Artefakt und in Node gleich läuft. Kein DOM, kein Netz.
// Abweichungen von der Mod stehen jeweils als Kommentar dabei.

(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else root.SEK = api
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  // ---------- Einstellungen (setzt install.sh bzw. build.mjs aus sekretariat.konfig) ----------

  /** „a|b|c“ als Liste; ein nicht ersetzter Platzhalter ergibt eine leere Liste. */
  const teile = s => (s.startsWith('{' + '{') ? [] : s.split('|').map(x => x.trim()).filter(Boolean))
  /** Die Erinnerungslisten des Sekretariats in dieser Reihenfolge. */
  const LISTEN = teile('{{LISTEN}}')
  /** Themen mit Vorrang: Überfälliges daraus bleibt auch an einem schlechten Tag sichtbar (z. B. Gesundheit). */
  const VORRANG = new Set(teile('{{VORRANG}}'))
  /** Optional: ein Projekt ohne eigene Liste. Zeilen der Wiedervorlage, die mit „Projekt:“ beginnen, gehören dazu, seine Termine sind Meilensteine. */
  const PROJEKT = teile('{{PROJEKT}}')[0] || ''
  /** Kalender, die nie gelesen werden, z. B. ein geteilter Familienkalender. Google liest die App ohnehin nie. */
  const GESPERRTE_KALENDER = teile('{{KALENDER_GESPERRT}}')

  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const PROJEKT_ANFANG = PROJEKT ? new RegExp('^\\s*' + esc(PROJEKT) + '(?=[\\s:]|$)', 'i') : null
  const istProjekt = text => !!PROJEKT_ANFANG && PROJEKT_ANFANG.test(text || '')
  const ohneProjekt = text => (PROJEKT_ANFANG ? String(text || '').replace(PROJEKT_ANFANG, '').replace(/^\s*:\s*/, '') : String(text || ''))
  const kalGesperrt = name =>
    /google|gmail/i.test(name || '') || GESPERRTE_KALENDER.some(g => g.toLowerCase() === String(name || '').trim().toLowerCase())

  // ---------- Themen und Listen ----------

  /** Die Themen in dieser Reihenfolge: je Liste ein Thema, dann das Projekt, zuletzt „Sonstiges“. */
  const THEMEN = [
    ...LISTEN.filter(l => l !== 'Sonstiges').map(l => ({ name: l, list: l })),
    ...(PROJEKT ? [{ name: PROJEKT, list: null }] : []),
    { name: 'Sonstiges', list: LISTEN.includes('Sonstiges') ? 'Sonstiges' : null },
  ]

  /** Nur die Listen des Sekretariats zählen. Alle anderen Listen bleiben draußen. */
  const ERLAUBTE_LISTEN = LISTEN

  /** Kontodaten erscheinen nie: Zeilen, die davon sprechen, fallen ganz weg. */
  const KONTODATEN = /kontostand|\bdispo|ums[aä]tze|kontowecker|kontoauszug|kontobewegung/i

  const istKontodaten = text => KONTODATEN.test(text || '')

  function topicOfList(list) {
    const t = THEMEN.find(x => x.list === list)
    return t ? t.name : 'Sonstiges'
  }

  // ---------- Daten ----------

  const DAY = /^\d{4}-\d{2}-\d{2}$/
  const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
  const TAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag']
  const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

  const pad = n => (n < 10 ? '0' : '') + n

  function todayOf(ms) {
    const d = new Date(ms)
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  }

  function timeOf(ms) {
    const d = new Date(ms)
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`
  }

  function utcOf(day) {
    const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, d))
  }

  function addDays(day, n) {
    const d = utcOf(day)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  }

  function daysBetween(from, to) {
    return Math.round((utcOf(to).getTime() - utcOf(from).getTime()) / 86400000)
  }

  function mondayOf(day) {
    const weekday = utcOf(day).getUTCDay()
    return addDays(day, -((weekday + 6) % 7))
  }

  const weekdayOf = day => WEEKDAYS[utcOf(day).getUTCDay()] || ''
  const shortDate = day => `${Number(day.slice(8, 10))}.${Number(day.slice(5, 7))}.`
  const dayLabel = day => `${weekdayOf(day)} ${shortDate(day)}`

  /** „Freitag, 27. November“ */
  function langDatum(day) {
    const d = utcOf(day)
    return `${TAGE[d.getUTCDay()]}, ${d.getUTCDate()}. ${MONATE[d.getUTCMonth()]}`
  }

  /** „Samstag“ */
  const tagName = day => TAGE[utcOf(day).getUTCDay()]

  /** Kalenderwoche nach ISO 8601. */
  function kwOf(day) {
    const thursday = addDays(mondayOf(day), 3)
    return Math.floor(daysBetween(`${thursday.slice(0, 4)}-01-01`, thursday) / 7) + 1
  }

  /** „18:42“ von heute, sonst „21.11. 18:42“. */
  const stampLabel = (day, time, today) => (day === today ? time : `${shortDate(day)} ${time}`)

  /**
   * Ein Datum „T.M.“ oder „TT.MM.“ mit optionalem Jahr als JJJJ-MM-TT. Ohne Jahr das
   * laufende; läge es damit über 60 Tage zurück, das nächste. Ungültiges ergibt leer.
   */
  function dateOf(dayText, monthText, yearText, today) {
    const d = Number(dayText)
    const m = Number(monthText)
    if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12)) return ''
    let y = Number(today.slice(0, 4))
    if (yearText) y = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText)
    let day = `${y}-${pad(m)}-${pad(d)}`
    if (!yearText && daysBetween(day, today) > 60) day = `${y + 1}-${pad(m)}-${pad(d)}`
    return addDays(day, 0) === day ? day : ''
  }

  const WD = '(?:Mo|Di|Mi|Do|Fr|Sa|So)\\.?\\s+'
  const DATE = '(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4}|\\d{2}(?!\\d))?'
  const TIME = '(?:\\s*,?\\s*(\\d{1,2})[:.](\\d{2})(?:\\s*Uhr)?)?'
  const CELL = new RegExp(`^(?:(?:bis|vor|spätestens)\\s+)?(?:${WD})?${DATE}${TIME}`, 'i')
  const WANN = new RegExp(`^(?:${WD})?${DATE}`, 'i')
  const TITLE_DEADLINE = new RegExp(`\\s*\\((?:bis|fällig|Frist)\\s+(?:${WD})?${DATE}${TIME}\\)`, 'i')

  const timeText = (h, min) => (h !== undefined && min !== undefined && Number(h) < 24 ? `${pad(Number(h))}:${min}` : '')

  function parseDeadlineCell(cell, today) {
    const m = CELL.exec(cell.trim())
    if (!m) return null
    const date = dateOf(m[1] || '', m[2] || '', m[3], today)
    return date ? { date, time: timeText(m[4], m[5]) } : null
  }

  function titleDeadline(title, today) {
    const m = TITLE_DEADLINE.exec(title)
    if (!m) return null
    const date = dateOf(m[1] || '', m[2] || '', m[3], today)
    return date ? { date, time: timeText(m[4], m[5]) } : null
  }

  const titleWithoutDeadline = title => title.replace(TITLE_DEADLINE, '').trim()

  // ---------- Erinnerungen ----------

  /**
   * Liest die Ausgabe von `erinnerung.js list`: `[ ] | Liste | JJJJ-MM-TT HH:MM | Titel | ID`,
   * bei `[x]` dahinter das Erledigt-Datum. Abweichung zur Mod: Nur die Listen der Gruppe
   * „Sekretariat“ bleiben, und Zeilen mit Kontodaten fallen weg.
   */
  function parseReminders(stdout) {
    const reminders = []
    for (const raw of String(stdout || '').split('\n')) {
      const parts = raw.trim().split(' | ')
      const [status = '', list = '', due = ''] = parts
      if ((status !== '[ ]' && status !== '[x]') || parts.length < 5) continue
      if (!ERLAUBTE_LISTEN.includes(list)) continue
      const isDone = status === '[x]'
      const last = parts[parts.length - 1] || ''
      const hasDoneOn = isDone && parts.length >= 6 && DAY.test(last)
      const idAt = hasDoneOn ? parts.length - 2 : parts.length - 1
      const date = DAY.test(due.slice(0, 10)) ? due.slice(0, 10) : ''
      const title = parts.slice(3, idAt).join(' | ').trim()
      if (istKontodaten(title)) continue
      reminders.push({
        id: (parts[idAt] || '').trim(),
        list,
        title,
        date,
        time: date ? due.slice(11, 16) : '',
        isDone,
        doneOn: hasDoneOn ? last : '',
      })
    }
    return reminders
  }

  // ---------- Wiedervorlage ----------

  function hashOf(text) {
    let hash = 0
    for (const ch of text) hash = (hash * 31 + (ch.codePointAt(0) || 0)) >>> 0
    return hash.toString(36)
  }

  function parseWiedervorlage(markdown, today) {
    const rows = []
    for (const line of String(markdown || '').split('\n')) {
      if (/^##\s+Erledigt/.test(line)) break
      if (!line.trim().startsWith('|')) continue
      const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())
      if (cells.length < 3 || /^:?-+:?$/.test(cells[0] || '')) continue
      const [wannCell = '', text = '', fristCell = ''] = cells
      const deadline = parseDeadlineCell(fristCell, today)
      if (!deadline || text === '') continue
      if (istKontodaten(text)) continue
      const wann = WANN.exec(wannCell)
      const row = {
        key: hashOf(`${text}|${fristCell}`),
        text,
        wann: wann ? dateOf(wann[1] || '', wann[2] || '', wann[3], today) : '',
        deadline: deadline.date,
        deadlineTime: deadline.time,
      }
      if (/^vor\b/i.test(fristCell)) row.isVor = true
      rows.push(row)
    }
    return rows
  }

  const plain = text => text.replace(/\*\*/g, '').trim()

  const BETRAG = /(?:(?:bis zu|bis|ab|rund|ca\.?|etwa|je|über|unter)\s+)?(?:(?:€|EUR)\s?\d[\d.,]*|\d[\d.,]*\s?(?:€|EUR\b|Euro\b))/gi

  /** Keine Geldbeträge: „Paket bis 500 € versichert“ wird „Paket versichert“. */
  function ohneBetrag(text) {
    text = String(text || '')
    if (!/€|EUR|Euro/i.test(text)) return text
    return text
      .replace(BETRAG, '')
      .replace(/\(\s*\)/g, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/\s+([,.;:)])/g, '$1')
      .trim()
  }

  const withoutLeadingRemark = text => plain(text).replace(/^\([^)]*\)\s*/, '')

  function headOf(text) {
    const t = withoutLeadingRemark(text)
    const colon = t.indexOf(':')
    if (colon > 0 && colon < 40) return t.slice(0, colon).trim()
    return t.split(/\s+/).slice(0, 2).join(' ')
  }

  const words = text =>
    new Set(
      text
        .toLowerCase()
        .split(/[^\p{L}]+/u)
        .filter(w => w.length >= 6),
    )

  function linkOf(row, reminders, today) {
    const cutoff = addDays(today, -14)
    const pool = reminders.filter(r => !r.isDone || (r.doneOn !== '' && r.doneOn >= cutoff))
    const head = headOf(row.text).toLowerCase()
    const onDay = (r, day) => {
      if (day === '') return false
      if (r.date === day) return true
      const t = titleDeadline(r.title, today)
      return !!t && t.date === day
    }
    const byHead = head === '' ? [] : pool.filter(r => r.title.toLowerCase().includes(head))
    if (byHead.length === 1) return byHead[0]
    if (byHead.length > 1) {
      const same = byHead.filter(r => onDay(r, row.deadline))
      if (same.length === 1) return same[0]
      const open = byHead.filter(r => !r.isDone)
      return open.length === 1 ? open[0] : null
    }
    const rowWords = words(plain(row.text))
    const near = pool.filter(r => (onDay(r, row.deadline) || onDay(r, row.wann)) && [...words(r.title)].some(w => rowWords.has(w)))
    return near.length === 1 ? near[0] : null
  }

  function shorten(text, max = 160) {
    if (text.length <= max) return text
    const cut = text.slice(0, max)
    const space = cut.lastIndexOf(' ')
    return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()} …`
  }

  function fristTitle(text, topic) {
    let t = plain(text).replace(/\s*\([^)]*\)/g, '')
    const end = /[.!?](?=\s+[A-ZÄÖÜ]|\s*$)/.exec(t)
    if (end) t = t.slice(0, end.index)
    if (PROJEKT && topic === PROJEKT) t = ohneProjekt(t)
    return shorten(ohneBetrag(t.trim()), 80)
  }

  /**
   * Alle offenen Punkte: Erinnerungen, je mit Titel-Frist oder der Frist ihrer Zeile, und die
   * unverknüpften Fristen der Wiedervorlage. Zeilen einer erledigten Erinnerung fallen weg,
   * lokal erledigte Fristen auch. Dieselbe Sache steht nur einmal da.
   */
  function punkteOf(reminders, rows, today, erledigt = {}) {
    const fromRows = new Map()
    const fristen = []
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
      const p = {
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
      }
      if (row.isVor) p.isVor = true
      fristen.push(p)
    }
    const erinnerungen = reminders
      .filter(r => !r.isDone)
      .map(r => {
        const deadline = titleDeadline(r.title, today) || fromRows.get(r.id) || { date: '', time: '' }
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

  function ampelOf(p, today) {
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

  const isDran = (p, today) => (p.date !== '' && p.date <= today) || (p.deadline !== '' && p.deadline <= today)
  const isUndated = p => p.date === '' && p.deadline === ''
  const placeOf = p => p.deadline || p.date

  const RANK = { rot: 0, gelb: 1, grün: 2, grau: 3 }

  const whenKey = p => {
    const a = p.date ? `${p.date} ${p.time || '99'}` : '9999'
    const b = p.deadline ? `${p.deadline} ${p.deadlineTime || '99'}` : '9999'
    return a < b ? a : b
  }

  function sortPunkte(items, today) {
    return [...items].sort((a, b) => RANK[ampelOf(a, today)] - RANK[ampelOf(b, today)] || whenKey(a).localeCompare(whenKey(b)))
  }

  function sortByPlace(items) {
    const key = p => `${placeOf(p)} ${(p.deadline ? p.deadlineTime : p.time) || '99'}`
    return [...items].sort((a, b) => key(a).localeCompare(key(b)))
  }

  const at = time => (time ? ` ${time}` : '')

  /** „überfällig seit 19.11.“, „heute 10:00“, „morgen“, „dran seit 23.11. · Frist Mo 30.11.“, „ohne Datum“. */
  function dueLabel(p, today) {
    if (isUndated(p)) return 'ohne Datum'
    if (p.deadline) {
      if (p.deadline < today) return `überfällig seit ${shortDate(p.deadline)}`
      const day = p.deadline === today ? 'heute' : dayLabel(p.deadline)
      const frist = `${p.isTermin ? '' : p.isVor ? 'vor ' : 'Frist '}${day}${at(p.deadlineTime)}`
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

  const isMeilenstein = p => p.kind === 'frist' && p.isTermin && PROJEKT !== '' && p.topic === PROJEKT
  const isVorrangUeberfaellig = (p, today) => VORRANG.has(p.topic) && !isUndated(p) && placeOf(p) < today
  const isHart = (p, today) => p.deadline !== '' && p.deadline <= addDays(today, 2) && !isMeilenstein(p) && !isVorrangUeberfaellig(p, today)

  function doneThisWeek(items, today) {
    const monday = mondayOf(today)
    return items.filter(r => r.isDone && r.doneOn >= monday && r.doneOn <= today)
  }

  /** Erledigt je Tag, Montag bis Sonntag: abgehakte Erinnerungen und lokal erledigte Fristen. */
  function wochenZahlen(reminders, erledigt, today) {
    const monday = mondayOf(today)
    const counts = [0, 0, 0, 0, 0, 0, 0]
    const add = day => {
      const i = daysBetween(monday, day)
      if (i >= 0 && i < 7 && day <= today) counts[i] += 1
    }
    doneThisWeek(reminders, today).forEach(r => add(r.doneOn))
    Object.values(erledigt || {}).forEach(add)
    return counts
  }

  // ---------- Rücksprache ----------

  function parseSource(piece) {
    const session = /^\[(.+)\]\((claude:\/\/[^)\s]+)\)$/.exec(piece)
    if (session) return { kind: 'sitzung', title: (session[1] || '').trim(), href: session[2] || '' }
    const chat = /^Chat\s+[„“"](.+)[“”"]\s*\((https:\/\/[^)\s]+)\)$/.exec(piece)
    if (chat) return { kind: 'chat', title: (chat[1] || '').trim(), href: chat[2] || '' }
    const note = /^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/.exec(piece)
    if (note) return { kind: 'sekretariat', note: (note[1] || '').trim() }
    return null
  }

  const SESSION_ADDRESS = /^claude:\/\/claude\.ai\/epitaxy\/local_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

  /** Nur eine Adresse, die vollständig die Form einer Claude-Code-Sitzung hat, darf geöffnet werden. */
  const isSessionAddress = href => SESSION_ADDRESS.test(href)

  function sentences(text) {
    return text
      .split(/(?<=[.!?])\s+(?=\S)/)
      .map(s => s.trim())
      .filter(s => s !== '')
  }

  function splitQuestion(text) {
    const parts = sentences(text)
    let index = -1
    parts.forEach((s, i) => {
      if (s.endsWith('?')) index = i
    })
    if (index < 0) return { question: text, context: '' }
    return { question: parts[index] || '', context: parts.filter((_, i) => i !== index).join(' ') }
  }

  /**
   * Die offenen Punkte unter `## Wartet auf mich`:
   * `- [ ] **Thema**: Kontext · Frage: … · Tipp: … · Antworten: A | B · Entscheiden bis: … · seit … · nur dort · Später … · [Sitzung](claude://…)`.
   * Unbekannte Stücke kommen zum Text, nie zur Herkunft. Abweichung zur Mod: Punkte mit Kontodaten fallen weg.
   */
  function parseRuecksprache(markdown) {
    const punkte = []
    let isInside = false
    for (const line of String(markdown || '').split('\n')) {
      if (line.startsWith('## ')) {
        isInside = line.trim() === '## Wartet auf mich'
        continue
      }
      if (!isInside) continue
      const match = /^\s*- \[ \] \*\*(.+?)\*\*:?\s*(.*)$/.exec(line)
      if (!match) continue
      if (istKontodaten(line)) continue
      const [first = '', ...pieces] = (match[2] || '').split(' · ').map(p => p.trim())
      const text = [first]
      let question = ''
      let tip = ''
      let answers = []
      let since = ''
      let source = null
      let isOnlyThere = false
      let isResting = false
      let entscheidenBis = ''
      let folgen = []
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
        topic: (match[1] || '').trim(),
        text: whole,
        question: ohneBetrag(split.question),
        context: ohneBetrag(split.context),
        tip: ohneBetrag(tip),
        answers,
        folgen,
        entscheidenBis,
        anliegen,
        since,
        source: source || { kind: 'sekretariat', note: '' },
        isOnlyThere,
        isResting,
        line: line.trim(),
      })
    }
    return punkte
  }

  /** „Letzter Rundgang: 22.11.2026 19:05 (…)“ als „JJJJ-MM-TT HH:MM“, sonst leer. */
  function parseBote(markdown, today) {
    const m = /letzter\s+rundgang\s*:?\s*(?:[A-Za-z]{2}\.?\s+)?(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?\s*,?\s*(?:um\s+)?(\d{1,2})[:.](\d{2})/i.exec(markdown || '')
    if (!m) return ''
    const day = dateOf(m[1] || '', m[2] || '', m[3], today)
    const time = timeText(m[4], m[5])
    return day && time ? `${day} ${time}` : ''
  }

  function msOf(stamp) {
    const [day = '', time = '00:00'] = stamp.split(' ')
    const [y = 0, mo = 1, d = 1] = day.split('-').map(Number)
    const [h = 0, mi = 0] = time.split(':').map(Number)
    return new Date(y, mo - 1, d, h, mi).getTime()
  }

  /** Zwischen 08:30 und 20:30 und mehr als 5 Stunden seit dem letzten Rundgang. */
  function isBoteStill(bote, now) {
    if (!bote) return false
    const d = new Date(now)
    const minutes = d.getHours() * 60 + d.getMinutes()
    if (minutes < 8 * 60 + 30 || minutes > 20 * 60 + 30) return false
    return now - msOf(bote) > 5 * 60 * 60 * 1000
  }

  /** Eine eigene Antwort: Zeilenumbrüche zu Leerzeichen, getrimmt, höchstens 2000 Zeichen (gesprochene Texte sind länger). */
  const cleanAnswer = raw => String(raw || '').replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 2000).trimEnd()

  function pointId(p) {
    return hashOf(`${p.topic}|${p.text}`)
  }

  /** Gesendete Antworten, deren Zeile sich geändert hat oder verschwunden ist, fallen weg. */
  function pruneSent(sent, mappe) {
    const lines = new Map(mappe.map(p => [p.topic, p.line]))
    return Object.fromEntries(Object.entries(sent || {}).filter(([topic, s]) => s && lines.get(topic) === s.line))
  }

  /**
   * Welche Antwort der Tipp empfiehlt: die erste, deren Wortlaut im Tipp steht. Abweichung zur
   * Mod: sonst die, deren erstes Wort dem ersten Wort des Tipps gleicht („Tipp: Ja“ → „Ja, archivieren“).
   */
  function tippIndex(answers, tip) {
    if (!tip) return -1
    const lower = tip.toLowerCase()
    const exact = answers.findIndex(a => lower.includes(a.toLowerCase()))
    if (exact >= 0) return exact
    const firstWord = s => (s.toLowerCase().match(/^[\p{L}]+/u) || [''])[0]
    const w = firstWord(tip)
    if (!w || w.length < 2) return -1
    const hits = answers.map((a, i) => [firstWord(a), i]).filter(([fw]) => fw === w)
    return hits.length === 1 ? hits[0][1] : -1
  }

  /** Die Antwortknöpfe eines Punkts: aus „Antworten:“, sonst Ja und Nein, ohne „Später“ (das kommt eigens). */
  function antwortenOf(p) {
    const raw = p.answers.length > 0 ? p.answers.slice(0, 4) : ['Ja', 'Nein']
    return raw.map((a, i) => ({ text: ohneBetrag(a), folge: p.folgen[i] || '' })).filter(o => o.text.toLowerCase() !== 'später')
  }

  /** Der Tag aus „Mo 23.11., damit …“ als JJJJ-MM-TT, sonst leer. */
  function entscheidenTag(text, today) {
    const m = /(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2}(?!\d))?/.exec(text || '')
    return m ? dateOf(m[1] || '', m[2] || '', m[3], today) : ''
  }

  /** „seit 27.11.“ ist heute? */
  function sinceDay(since, today) {
    const m = /(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2}(?!\d))?/.exec(since || '')
    return m ? dateOf(m[1] || '', m[2] || '', m[3], today) : ''
  }

  /** Die Sitzung eines Mappe-Punkts, nur mit gültiger Adresse. */
  const sessionOf = p => (p.source.kind === 'sitzung' && isSessionAddress(p.source.href) ? p.source : null)

  /**
   * Die Gruppen der Mappe. `active`: hier zu beantworten; `there`: nur in ihrer Sitzung;
   * `resting`: ruht laut Datei („Später …“) oder lokal (3 Tage nach „Später“).
   */
  function mappeTeile(mappe, spaeter, today, zeigen = {}) {
    const restUntil = p => (spaeter || {})[p.topic] || ''
    const isLocalRest = p => restUntil(p) > today
    const isFileRest = p => p.isResting && zeigen[p.topic] !== true
    return {
      restUntil,
      there: mappe.filter(p => p.isOnlyThere),
      resting: mappe.filter(p => !p.isOnlyThere && (isLocalRest(p) || isFileRest(p))),
      active: mappe.filter(p => !p.isOnlyThere && !isLocalRest(p) && !isFileRest(p)),
    }
  }

  // ---------- Arbeitsplatz ----------

  const EMPTY_PLATZ = { planFuer: '', plan: [], wartet: [], hinweise: [], eilig: [] }

  function parseArbeitsplatz(markdown) {
    const out = { planFuer: '', plan: [], wartet: [], hinweise: [], eilig: [] }
    let section = ''
    for (const raw of String(markdown || '').split('\n')) {
      const line = raw.trim()
      if (line.startsWith('## ')) {
        section = line.slice(3).trim().toLowerCase()
        continue
      }
      if (section === 'plan') {
        const fuer = /^Für:\s*(\d{4}-\d{2}-\d{2})\s*$/i.exec(line)
        if (fuer) {
          out.planFuer = fuer[1] || ''
          continue
        }
      }
      if (!line.startsWith('- ')) continue
      const body = line.slice(2).trim()
      if (istKontodaten(body)) continue
      const [first = '', ...rest] = body.split(' · ').map(p => p.trim())
      if (section === 'plan' && first !== '') out.plan.push({ anfang: first, zusatz: ohneBetrag(rest.join(' · ')) })
      else if (section === 'hinweise' && first !== '' && rest.length > 0) out.hinweise.push({ anfang: first, text: ohneBetrag(rest.join(' · ')) })
      else if (section === 'eilig' && body !== '') out.eilig.push(body)
      else if (section === 'wartet auf andere') {
        const m = /^\*\*(.+?)\*\*:?\s*(.*)$/.exec(body)
        if (!m) continue
        const [was = '', ...pieces] = (m[2] || '').split(' · ').map(p => p.trim())
        const entry = { wer: (m[1] || '').trim(), was: ohneBetrag(was), thema: '', seit: '', termin: '', blockiert: '' }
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

  const beginsWith = (title, start) => title.toLowerCase().startsWith(start.toLowerCase())
  const punktZu = (items, start) => items.find(p => beginsWith(p.title, start))
  const hinweisOf = (p, hinweise) => {
    const h = hinweise.find(x => beginsWith(p.title, x.anfang))
    return h ? h.text : ''
  }
  const isErstNach = (p, hinweise) => /^erst nach\b/i.test(hinweisOf(p, hinweise))

  /** Die eiligen Punkte ohne Datum, mit dem Namen aus der Datei. */
  function eiligOf(items, eilig) {
    const out = []
    for (const name of eilig) {
      const punkt = items.find(p => isUndated(p) && beginsWith(p.title, name))
      if (punkt && !out.some(o => o.punkt.key === punkt.key)) out.push({ punkt, name })
    }
    return out
  }

  const PLAN_LIMIT = { gut: 5, mittel: 3, schlecht: 0 }

  /** Bis 17:59 Uhr gilt der Plan für heute, ab 18:00 Uhr für morgen. */
  function zielTag(ms) {
    const today = todayOf(ms)
    return new Date(ms).getHours() < 18 ? today : addDays(today, 1)
  }

  const unique = ids => [...new Set(ids)]

  function autoVorschlag(items, platz, today) {
    const pool = items.filter(p => !isUndated(p) && !isMeilenstein(p) && !isErstNach(p, platz.hinweise))
    const vorrang = sortByPlace(pool.filter(p => isVorrangUeberfaellig(p, today)))
    const fristen = sortByPlace(pool.filter(p => p.deadline !== '' && p.deadline >= today))
    return unique([...vorrang, ...fristen, ...sortByPlace(pool)].map(p => p.key))
  }

  /** Wie in der Mod: der Vorschlag für den Zieltag bei dieser Tagesform, als Schlüssel. */
  function planVorschlag(items, platz, form, ziel, today) {
    if (form === 'schlecht') return sortPunkte(items.filter(p => isHart(p, today)), today).map(p => p.key)
    const auto = autoVorschlag(items, platz, today)
    const ausDatei = platz.planFuer === ziel ? platz.plan.flatMap(z => {
      const p = punktZu(items, z.anfang)
      return p ? [p.key] : []
    }) : []
    const base = ausDatei.length > 0 ? ausDatei : auto
    return unique(form === 'gut' ? [...base, ...auto] : base).slice(0, PLAN_LIMIT[form])
  }

  /**
   * Der Plan als Einträge zum Zeichnen. Wie die Mod, mit einer Abweichung: Eine Zeile aus
   * „## Plan“, zu der kein offener Punkt passt, fällt nicht weg, sondern steht als eigene Zeile da
   * (zum lokalen Abhaken). Jeder Eintrag: { key, punkt (oder null), titel, zusatz, ausDatei }.
   */
  function planOf(items, platz, form, ziel, today, erledigtPlan = {}) {
    const entry = p => ({ key: p.key, punkt: p, titel: p.title, zusatz: planZusatz(p, platz, ziel) || hinweisOf(p, platz.hinweise), ausDatei: false })
    if (form === 'schlecht') return sortPunkte(items.filter(p => isHart(p, today)), today).map(entry)
    const auto = autoVorschlag(items, platz, today).map(k => items.find(p => p.key === k)).filter(Boolean).map(entry)
    let base = auto
    if (platz.planFuer === ziel && platz.plan.length > 0) {
      base = platz.plan
        .map(z => {
          const p = punktZu(items, z.anfang)
          if (p) return { key: p.key, punkt: p, titel: p.title, zusatz: z.zusatz, ausDatei: true }
          const key = `plan-${ziel}-${hashOf(z.anfang)}`
          return { key, punkt: null, titel: ohneBetrag(z.anfang), zusatz: z.zusatz, ausDatei: true, erledigt: erledigtPlan[key] !== undefined }
        })
    }
    const seen = new Set()
    const list = (form === 'gut' ? [...base, ...auto] : base).filter(e => (seen.has(e.key) ? false : (seen.add(e.key), true)))
    return list.slice(0, PLAN_LIMIT[form])
  }

  function planZusatz(p, platz, ziel) {
    if (platz.planFuer !== ziel) return ''
    const z = platz.plan.find(x => beginsWith(p.title, x.anfang))
    return z ? z.zusatz : ''
  }

  // ---------- Fristen-Strahl über 14 Tage ----------

  /** Ein „Termin Do 3.12.“ aus „Wartet auf andere“ als Datum, sonst leer. */
  function terminTag(text, today) {
    const m = /(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2}(?!\d))?/.exec(text || '')
    return m ? dateOf(m[1] || '', m[2] || '', m[3], today) : ''
  }

  /**
   * Die Zeilen des Strahls: offene datierte Punkte bis heute + `tage` und Überfälliges (links),
   * dazu Termine aus „Wartet auf andere“. Sortiert nach Tag.
   */
  function strahlZeilen(items, platz, today, tage = 14) {
    const end = addDays(today, tage)
    const rows = sortByPlace(items.filter(p => !isUndated(p) && placeOf(p) <= end)).map(p => {
      const day = placeOf(p)
      const offset = daysBetween(today, day)
      return {
        key: p.key,
        punkt: p,
        titel: p.title,
        wann: dueLabel(p, today),
        offset,
        istFrist: p.deadline !== '',
        art: offset < 0 ? 'over' : isMeilenstein(p) ? 'projekt' : offset <= 2 ? 'soon' : istProjekt(p.title) || (PROJEKT && p.topic === PROJEKT) ? 'projekt' : '',
      }
    })
    for (const w of platz.wartet) {
      const day = terminTag(w.termin, today)
      if (!day || day < today || day > end) continue
      rows.push({ key: `w-${hashOf(w.wer + w.was)}`, punkt: null, titel: `${w.wer}: ${w.was.split(' · ')[0]}`, wann: `Termin ${dayLabel(day)}`, offset: daysBetween(today, day), istFrist: false, art: 'andere' })
    }
    return rows.sort((a, b) => a.offset - b.offset)
  }

  // ---------- Chips ----------

  /** Ein kurzes Etikett für ein Thema: das Projekt, ein Vorrang-Thema oder eine der Listen, sonst leer. */
  function chipOf(topic, title) {
    if (istProjekt(title) || istProjekt(topic) || (PROJEKT && topic === PROJEKT)) return { text: PROJEKT, cls: 'projekt' }
    if (VORRANG.has(topic)) return { text: topic, cls: 'kg' }
    if (topic && topic !== 'Sonstiges' && LISTEN.includes(topic)) return { text: topic, cls: '' }
    return null
  }

  /** Der Titel eines Mappe-Punkts ohne den Projektnamen vorn, wenn das Etikett es schon sagt. */
  const mappeTitel = topic => ohneProjekt(topic).trim().replace(/^./, c => c.toUpperCase())

  // ---------- Zeile für die Antworten-Datei ----------

  /** `- 27.11. 22:10 · Mappe · Thema: Antwort`, ohne Zeilenumbrüche und ohne „ · “-Trenner im Inhalt. */
  function antwortZeile(ms, art, inhalt, herkunft) {
    const d = new Date(ms)
    const stamp = `${d.getDate()}.${d.getMonth() + 1}. ${pad(d.getHours())}:${pad(d.getMinutes())}`
    const text = cleanAnswer(inhalt).replace(/\s·\s/g, ', ')
    return `- ${stamp} · ${art} · ${text}${herkunft ? ` · ${herkunft}` : ''}`
  }

  /** Die Zeilen der Antworten-Datei (nur „- “-Zeilen), neueste zuerst. */
  function antwortenListe(markdown, max = 30) {
    return String(markdown || '')
      .split('\n')
      .filter(l => /^- \d{1,2}\.\d{1,2}\. \d{2}:\d{2} · /.test(l))
      .reverse()
      .slice(0, max)
  }

  // ---------- Kalender (vom Sekretariat-Dienst) ----------


  /**
   * Die Datei kalender.json des Dienstes, geprüft: nur Termine mit Titel und Datum, nie aus
   * gesperrten Kalendern oder Google, nie mit Kontodaten. Ergebnis: { zugriff, kalender, termine }.
   */
  function parseKalender(text) {
    let d = null
    try {
      d = JSON.parse(String(text || ''))
    } catch (e) {
      d = null
    }
    const leer = { zugriff: 'unbekannt', kalender: [], termine: [] }
    if (!d || typeof d !== 'object') return leer
    const zugriff = ['voll', 'nur-schreiben', 'keiner', 'offen'].includes(d.zugriff) ? d.zugriff : 'unbekannt'
    const kalender = (Array.isArray(d.kalender) ? d.kalender : []).filter(k => typeof k === 'string' && !kalGesperrt(k)).map(k => k.slice(0, 60))
    const zeit = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
    const termine = (Array.isArray(d.termine) ? d.termine : [])
      .filter(t => t && typeof t.titel === 'string' && zeit.test(t.start || '') && zeit.test(t.ende || '') && typeof t.kalender === 'string')
      .filter(t => !kalGesperrt(t.kalender) && !istKontodaten(t.titel))
      .map(t => ({
        titel: ohneBetrag(t.titel.replace(/\s+/g, ' ').trim()).slice(0, 140),
        start: t.start,
        ende: t.ende,
        ganztag: !!t.ganztag,
        kalender: t.kalender.slice(0, 60),
        ort: typeof t.ort === 'string' ? t.ort.slice(0, 80) : '',
      }))
      .filter(t => t.titel)
      .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
    return { zugriff, kalender, termine }
  }

  /** Termine, die an `tag` stattfinden (ganztägige über mehrere Tage eingeschlossen). */
  function termineAm(termine, tag) {
    return (termine || []).filter(t => {
      const von = t.start.slice(0, 10)
      if (!t.ganztag) return von === tag
      // Ganztägig: Ende ist der Folgetag 00:00
      const bis = t.ende.slice(0, 10)
      return von <= tag && tag < (bis > von ? bis : addDays(von, 1))
    })
  }

  /** „10:00“ oder „ganztägig“. */
  const terminZeit = t => (t.ganztag ? 'ganztags' : t.start.slice(11, 16))

  /** Zeilen für den Strahl: ein Eintrag je Termin in den nächsten `tage` Tagen. */
  function terminZeilen(termine, today, tage = 14) {
    const end = addDays(today, tage)
    const rows = []
    for (const t of termine || []) {
      const day = t.start.slice(0, 10)
      if (day < today || day > end) continue
      rows.push({
        key: `k-${hashOf(t.titel + t.start)}`,
        punkt: null,
        titel: t.titel,
        wann: `Termin ${dayLabel(day)}${t.ganztag ? '' : ` ${t.start.slice(11, 16)}`}`,
        offset: daysBetween(today, day),
        istFrist: false,
        art: 'termin',
      })
    }
    return rows
  }

  const FUELLWORT = /^(an|in|im|am|der|die|das|den|dem|des|zum|zur|für|bei|von|vom|mit|und|oder|auf|aus|nach|ein|eine|einen)$/

  /** Schlüssel für „dieselbe Sache am selben Tag“: die ersten zwei Wörter ohne Füllwörter, dazu der Tag. */
  function strahlSchluessel(z) {
    const woerter = String(z.titel || '')
      .toLowerCase()
      .replace(/\(.*?\)/g, ' ')
      .replace(/[^a-z0-9äöüß]+/g, ' ')
      .trim()
      .split(' ')
      .filter(w => w && !FUELLWORT.test(w))
    return `${woerter.slice(0, 2).join(' ')}|${z.offset}`
  }

  /**
   * Doppelte Zeilen im Strahl zusammenlegen (z. B. dasselbe Paket als Erinnerung und in der
   * Wiedervorlage). Es bleibt die aussagekräftigste: Frist vor Termin, Erinnerung vor Tabelle.
   */
  function strahlEindeutig(rows) {
    const rang = z => (z.istFrist ? 4 : 0) + (z.punkt && z.punkt.kind === 'erinnerung' ? 2 : 0) + (z.art === 'termin' ? 0 : 1)
    const beste = new Map()
    rows.forEach((z, i) => {
      const k = strahlSchluessel(z)
      const alt = beste.get(k)
      if (!alt || rang(z) > rang(alt.z)) beste.set(k, { z, i: alt ? alt.i : i })
    })
    return [...beste.values()].sort((a, b) => a.z.offset - b.z.offset || a.i - b.i).map(x => x.z)
  }

  /**
   * Strahl aus Fristen und Terminen: Fristen gehen vor. Zugeklappt passen `max` Zeilen hinein,
   * Termine füllen nur auf, was die Fristen frei lassen. Ergebnis nach Tagen sortiert.
   */
  function strahlMitTerminen(fristZeilen, kalZeilen, max) {
    const alle = strahlEindeutig([...fristZeilen, ...kalZeilen])
    fristZeilen = alle.filter(z => z.art !== 'termin')
    kalZeilen = alle.filter(z => z.art === 'termin')
    if (!max || alle.length <= max) return { zeilen: alle, alle }
    const frei = Math.max(0, max - fristZeilen.length)
    const kurz = [...fristZeilen.slice(0, max), ...kalZeilen.slice(0, frei)].sort((a, b) => a.offset - b.offset)
    return { zeilen: kurz, alle }
  }

  // ---------- Gespräch (Antworten-Datei) ----------

  const ZEILE_RE = /^- (\d{1,2})\.(\d{1,2})\. (\d{2}):(\d{2}) · ([^·]+?) · (.*)$/

  /** Arten, die der Dienst selbst erledigt oder die kein Gespräch brauchen. */
  const istStill = (art, text) => art === 'Erinnerung' || art === 'Freigabe' || (art === 'Mappe' && /: Später \(ruht bis /.test(text))

  /**
   * Die Antworten-Datei als Gespräch, älteste zuerst. Jede Zeile:
   * { nr, tag: 'T.M.', zeit: 'HH:MM', art, text, von: 'nutzer'|'sekretariat', iphone, still }.
   * `text` ist ohne „· iPhone“ und bei Erinnerungen ohne die ID.
   */
  function gespraechOf(markdown) {
    const out = []
    String(markdown || '')
      .split('\n')
      .forEach((l, i) => {
        const m = ZEILE_RE.exec(l)
        if (!m) return
        const art = m[5].trim()
        let text = m[6]
        const iphone = / · iPhone$/.test(text)
        if (iphone) text = text.replace(/ · iPhone$/, '')
        const von = art === 'Sekretariat' ? 'sekretariat' : 'nutzer'
        if (art === 'Erinnerung') text = text.replace(/\s*\[[A-Za-z0-9-]{8,80}\]$/, '')
        out.push({ nr: i + 1, tag: `${m[1]}.${m[2]}.`, zeit: `${m[3]}:${m[4]}`, art, text: shorten(text, 1200), von, iphone, still: von === 'nutzer' && istStill(art, m[6]) })
      })
    return out
  }

  /**
   * Eingaben des Nutzers, die noch auf das Sekretariat warten: alles nach der letzten Zeile
   * „· Sekretariat ·“, ohne die stillen Arten. Gleiche Regel wie im Dienst.
   */
  function offeneEingaben(gespraech) {
    const g = gespraech || []
    let ab = 0
    g.forEach((z, i) => {
      if (z.von === 'sekretariat') ab = i + 1
    })
    return g.slice(ab).filter(z => z.von === 'nutzer' && !z.still)
  }

  // ---------- Sekretariat-Dienst ----------

  /**
   * Zustand des Dienstes aus dienst.json und dem Alter der Datei.
   * 'live' (hört zu), 'geweckt' (Sekretariat liest gerade), 'aus' (kein Puls seit über 45 s).
   */
  function dienstZustand(text, mtimeMs, nowMs) {
    let d = null
    try {
      d = JSON.parse(String(text || ''))
    } catch (e) {
      d = null
    }
    if (!d || typeof d !== 'object') return { zustand: 'aus', puls: 0 }
    const puls = typeof d.puls === 'number' ? d.puls * 1000 : mtimeMs || 0
    if (d.zustand === 'geweckt') return { zustand: nowMs - puls < 20 * 60000 ? 'geweckt' : 'aus', puls }
    if (d.zustand === 'hört zu' && nowMs - puls < 45000) return { zustand: 'live', puls }
    return { zustand: 'aus', puls }
  }

  /** Eine Antworten-Zeile zum Abhaken einer Erinnerung: „Titel [ID]“. */
  function erinnerungInhalt(titel, id) {
    if (!/^[A-Za-z0-9-]{8,80}$/.test(String(id || ''))) return ''
    const t = cleanAnswer(String(titel || '')).replace(/\[|\]/g, '').slice(0, 160) || 'Erinnerung'
    return `${t} [${id}]`
  }

  // ---------- Mitteilungen ----------

  /**
   * Was heute gemeldet werden darf: Fristen am selben Tag, höchstens 2 Mitteilungen am Tag,
   * keine zwischen 21 und 8 Uhr, nie dieselbe Frist zweimal. Der Text nennt nie den Inhalt.
   * `log` ist { date, count, keys }. Ergebnis: { body, log } oder null.
   */
  function mitteilungFuer(items, now, log) {
    const today = todayOf(now)
    const hour = new Date(now).getHours()
    if (hour < 8 || hour >= 21) return null
    const l = log && log.date === today ? log : { date: today, count: 0, keys: [] }
    if (l.count >= 2) return null
    const heute = items.filter(p => p.deadline === today).map(p => p.key)
    const neu = heute.filter(k => !l.keys.includes(k))
    if (neu.length === 0) return null
    const body = heute.length === 1 ? 'Frist heute, Details im Sekretariat' : `${heute.length} Fristen heute, Details im Sekretariat`
    return { body, log: { date: today, count: l.count + 1, keys: [...l.keys, ...neu] } }
  }

  return {
    parseKalender,
    termineAm,
    terminZeit,
    terminZeilen,
    strahlMitTerminen,
    strahlEindeutig,
    gespraechOf,
    offeneEingaben,
    dienstZustand,
    erinnerungInhalt,
    LISTEN,
    VORRANG,
    PROJEKT,
    GESPERRTE_KALENDER,
    istProjekt,
    ohneProjekt,
    kalGesperrt,
    THEMEN,
    ERLAUBTE_LISTEN,
    PLAN_LIMIT,
    EMPTY_PLATZ,
    istKontodaten,
    topicOfList,
    pad,
    todayOf,
    timeOf,
    addDays,
    daysBetween,
    mondayOf,
    weekdayOf,
    shortDate,
    dayLabel,
    langDatum,
    tagName,
    kwOf,
    stampLabel,
    dateOf,
    parseDeadlineCell,
    titleDeadline,
    titleWithoutDeadline,
    parseReminders,
    hashOf,
    parseWiedervorlage,
    ohneBetrag,
    headOf,
    linkOf,
    shorten,
    fristTitle,
    punkteOf,
    ampelOf,
    isDran,
    isUndated,
    placeOf,
    sortPunkte,
    sortByPlace,
    dueLabel,
    isMeilenstein,
    isVorrangUeberfaellig,
    isHart,
    doneThisWeek,
    wochenZahlen,
    parseSource,
    isSessionAddress,
    splitQuestion,
    parseRuecksprache,
    parseBote,
    msOf,
    isBoteStill,
    cleanAnswer,
    pointId,
    pruneSent,
    tippIndex,
    antwortenOf,
    entscheidenTag,
    sinceDay,
    sessionOf,
    mappeTeile,
    parseArbeitsplatz,
    punktZu,
    hinweisOf,
    eiligOf,
    zielTag,
    autoVorschlag,
    planVorschlag,
    planOf,
    terminTag,
    strahlZeilen,
    chipOf,
    mappeTitel,
    antwortZeile,
    antwortenListe,
    mitteilungFuer,
  }
})
