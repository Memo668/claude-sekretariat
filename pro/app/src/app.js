// App „Sekretariat“: liest am Mac live Rücksprache, Wiedervorlage, Arbeitsplatz und was der
// Sekretariat-Dienst liefert (Erinnerungen der Gruppe „Sekretariat“, Kalendertermine, sein Puls),
// zeigt alles im Glas-Look der Skizze v1 und schreibt nur neue Zeilen in „Sekretariat - Antworten.md“.
// Der Dienst läuft als Hintergrundaufgabe der Sitzung „Sekretariat“: Er weckt sie, sobald hier eine
// Eingabe steht, und das Sekretariat antwortet mit einer Zeile „· Sekretariat ·“ in derselben Datei.
// Ohne Mac-App (iPhone, Browser) zeigt die App den Spiegel aus der db; Eingaben gehen dort in eine
// Warteschlange, die die Mac-App in die Antworten-Datei überträgt.

;(function () {
  'use strict'
  const S = window.SEK
  const $ = id => document.getElementById(id)

  // ---------- Feste Werte ----------

  const NAME = '{{NAME}}'
  const BEREICH = '{{ABLAGE}}'
  const DATEI = {
    ruecksprache: `${BEREICH}/Sekretariat - Rücksprache.md`,
    wiedervorlage: `${BEREICH}/Sekretariat - Wiedervorlage.md`,
    arbeitsplatz: `${BEREICH}/Sekretariat - Arbeitsplatz.md`,
    antworten: `${BEREICH}/Sekretariat - Antworten.md`,
  }
  const LAUFZEIT = '{{PRO_DIR}}/app/laufzeit'
  const DIENST = {
    erinnerungen: `${LAUFZEIT}/erinnerungen.txt`,
    erinnerungenFehler: `${LAUFZEIT}/erinnerungen.fehler`,
    kalender: `${LAUFZEIT}/kalender.json`,
    kalenderFehler: `${LAUFZEIT}/kalender.fehler`,
    puls: `${LAUFZEIT}/dienst.json`,
  }
  // Adresse der Sitzung „Sekretariat“ (Feld `link` aus list_sessions). Trägt das Sekretariat beim Einrichten selbst ein.
  const SEKRETARIAT_SITZUNG = '{{SITZUNG_LINK}}'
  const FENSTER = { titleBarStyle: 'hiddenInset', dragHeight: 40, minWidth: 400, minHeight: 560 }
  const FORMEN = { gut: 'Gut', mittel: 'Mittel', schlecht: 'Schlecht' }
  const ART = { mappe: 'Mappe', tagesform: 'Tagesform', frage: 'Frage', notiz: 'Notiz', erledigt: 'Erledigt', erinnerung: 'Erinnerung', freigabe: 'Freigabe' }
  const ART_WARTE = { mappe: 'Mappe', spaeter: 'Mappe', tagesform: 'Tagesform', frage: 'Frage', notiz: 'Notiz', erledigt: 'Erledigt', 'erledigt-frist': 'Erledigt', 'erledigt-plan': 'Erledigt' }
  const DATEI_TAKT_MS = 3000
  const ABHAKEN_WARTEN_MS = 4000

  function antwortenKopf(today) {
    return [
      '---',
      'tags: [bereich, sekretariat, antworten]',
      'status: aktiv',
      `date: ${today}`,
      '---',
      '',
      '# Sekretariat: Antworten',
      '',
      'Gespräch mit der App „Sekretariat“. Die App hängt hier nur neue Zeilen an, sie ändert und löscht nichts. Das Sekretariat antwortet mit Zeilen „· Sekretariat ·“. Regeln: [[Sekretariat - Arbeitsweise]].',
      '',
      'Format: `- T.M. HH:MM · Art · Inhalt`, vom iPhone mit `· iPhone` am Ende. Arten: Mappe (Antwort oder „Später“), Tagesform, Frage, Notiz, Erledigt, Erinnerung (abhaken), Freigabe, Sekretariat (Antwort).',
      '',
      '## Eingang',
      '',
      '',
    ].join('\n')
  }

  // ---------- Speicher im Browser (nur Bequemlichkeit, nie Pflicht) ----------

  const store = {
    get(k, fallback) {
      try {
        const v = localStorage.getItem(`sek.${k}`)
        return v == null ? fallback : JSON.parse(v)
      } catch (e) {
        return fallback
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(`sek.${k}`, JSON.stringify(v))
      } catch (e) {
        /* privater Modus: dann eben nur für diese Sitzung */
      }
    },
  }

  const leer = () => ({ text: '', value: null, mtime: 0, readAt: 0, error: '' })
  const dayMap = v => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, d]) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))) : {})
  const normMerk = v => ({ spaeter: dayMap(v && v.spaeter), erledigt: dayMap(v && v.erledigt), planErledigt: dayMap(v && v.planErledigt) })

  const st = {
    modus: 'start',
    desktop: null,
    db: null,
    uid: null,
    rechte: {},
    quellen: { reminders: leer(), ruecksprache: leer(), wiedervorlage: leer(), arbeitsplatz: leer(), antworten: leer() },
    lz: { erinnerungen: leer(), erinnerungenFehler: leer(), kalender: leer(), kalenderFehler: leer(), puls: leer() },
    kalFehler: '',
    gelesen: store.get('gelesen', ''),
    letzteAntwort: null,
    kalSpaeter: store.get('kalSpaeter', ''),
    merk: normMerk(store.get('merk', {})),
    sent: store.get('sent', {}) || {},
    form: store.get('form', null),
    heute: store.get('heute', null),
    filter: 'all',
    zeigeRuhend: false,
    zeigeOhne: false,
    zeigeAlleFristen: false,
    offen: {},
    eigene: {},
    aendern: {},
    askMode: 'frage',
    spiegel: null,
    spiegelGeladen: false,
    spiegelFehler: '',
    spiegelZuletzt: store.get('spiegelZuletzt', 0),
    spiegelHash: '',
    warteschlange: [],
    lokal: store.get('lokal', { sent: {}, spaeter: {}, form: null }) || { sent: {}, spaeter: {}, form: null },
    uebertragen: store.get('uebertragen', []) || [],
    pending: {},
    mappeDirty: false,
    installState: 'unavailable',
    lastFocusLoad: 0,
    trayKey: '',
  }

  // ---------- Kleine Helfer ----------

  function h(tag, attrs, ...kids) {
    const n = document.createElement(tag)
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue
      if (k === 'class') n.className = v
      else if (k === 'text') n.textContent = v
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v)
      else if (k === 'hidden') n.hidden = true
      else n.setAttribute(k, v === true ? '' : String(v))
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue
      n.append(kid instanceof Node ? kid : document.createTextNode(String(kid)))
    }
    return n
  }

  function icon(id) {
    const ns = 'http://www.w3.org/2000/svg'
    const s = document.createElementNS(ns, 'svg')
    s.setAttribute('class', 'i')
    s.setAttribute('aria-hidden', 'true')
    const u = document.createElementNS(ns, 'use')
    u.setAttribute('href', `#${id}`)
    s.appendChild(u)
    return s
  }

  const jetzt = () => Date.now()

  // ---------- Einsprechen ----------
  // Mit der Fähigkeit „dictation“ (Chromium-Tab, Hauptfenster der Claude-App) nimmt der Mikrofon-Knopf selbst auf.
  // Sonst (installierte Mac-App, iPhone) setzt er den Cursor ins Feld und sagt, wie die Diktierfunktion des Systems geht.
  const diktat = { ns: null, aus: false, feld: null, basis: '', startOffen: false }
  const MAX_TEXT = 2000

  function micHinweis() {
    return matchMedia('(pointer:coarse)').matches || /iPhone|iPad|iPod|Android/.test(navigator.userAgent)
      ? 'Zum Einsprechen tippe auf der Tastatur auf das Mikrofon.'
      : 'Zum Einsprechen zweimal die Fn-Taste drücken (oder die Mikrofontaste). Einschalten unter System Settings › Keyboard › Dictation.'
  }

  function wachse(el) {
    if (!el || el.tagName !== 'TEXTAREA') return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`
  }

  function setzeFeld(el, text) {
    el.value = String(text).slice(0, MAX_TEXT)
    wachse(el)
    el.scrollLeft = el.scrollWidth
    el.scrollTop = el.scrollHeight
  }

  function micKnopf(feldId) {
    return h('button', { type: 'button', class: 'mic', 'data-mic': feldId, 'aria-label': 'Einsprechen', title: 'Einsprechen' }, icon('i-mic'))
  }

  function zeigeMic(zustand) {
    const id = diktat.feld && diktat.feld.id
    document.querySelectorAll('.mic').forEach(b => {
      const an = zustand !== 'idle' && b.dataset.mic === id
      if (an) b.dataset.z = zustand
      else delete b.dataset.z
      b.setAttribute('aria-pressed', an ? 'true' : 'false')
      b.setAttribute('aria-label', an ? 'Einsprechen beenden' : 'Einsprechen')
    })
  }

  function diktatMeldung(code) {
    if (!code || code === 'stopped' || code === 'viewer_stopped' || code === 'hidden' || code === 'dismissed') return
    if (code === 'not_granted') {
      diktat.aus = true
      return toast('Einsprechen ist für diese App nicht erlaubt. Die Diktierfunktion des Systems geht trotzdem.')
    }
    if (code === 'unavailable') {
      diktat.aus = true
      return toast(micHinweis())
    }
    if (code === 'time_limit') return toast('Einsprechen nach 60 Minuten beendet.')
    if (code === 'rate_limited') return toast('Einsprechen ist gerade belegt. Versuch es gleich noch mal.')
    toast('Einsprechen hat nicht geklappt. Versuch es noch mal.')
  }

  function micKlick(btn) {
    const feld = document.getElementById(btn.dataset.mic)
    if (!feld) return
    const ns = diktat.aus ? null : diktat.ns
    if (!ns) {
      feld.focus()
      toast(micHinweis())
      return
    }
    if (ns.active() && diktat.feld === feld) {
      ns.stop().catch(() => {})
      return
    }
    if (ns.active()) ns.stop().catch(() => {})
    diktat.feld = feld
    diktat.basis = feld.value
    diktat.startOffen = true
    // start() muss direkt im Klick laufen, vor jedem await
    ns.start().then(() => { diktat.startOffen = false }, e => { diktat.startOffen = false; diktatMeldung(e && e.code) })
    zeigeMic('starting')
    feld.focus()
  }

  function verbindeDiktat() {
    if (!window.claude) return
    window.claude.use('dictation').then(ns => {
      if (!ns) return
      diktat.ns = ns
      document.documentElement.classList.add('hat-diktat')
      ns.onPartial(({ text }) => {
        if (!diktat.feld) return
        const b = diktat.basis
        const t = String(text || '').trim()
        setzeFeld(diktat.feld, t ? `${b}${b && !/\s$/.test(b) ? ' ' : ''}${t}` : b)
      })
      ns.onFinal(({ text }) => {
        if (!diktat.feld) return
        let t = String(text || '')
        if (!diktat.basis.trim()) t = t.replace(/^\s+/, '')
        else if (!/^\s/.test(t) && !/\s$/.test(diktat.basis)) t = ` ${t}`
        diktat.basis = (diktat.basis + t).slice(0, MAX_TEXT)
        setzeFeld(diktat.feld, diktat.basis)
      })
      ns.onState(({ state, reason }) => {
        if (state === 'idle') {
          const f = diktat.feld
          diktat.feld = null
          if (f) setzeFeld(f, diktat.basis)
          zeigeMic('idle')
          if (!diktat.startOffen) diktatMeldung(reason)
          return
        }
        zeigeMic(state)
      })
    }).catch(() => {})
  }

  function verdrahteEingaben() {
    document.addEventListener('click', ev => {
      const b = ev.target.closest && ev.target.closest('.mic')
      if (b) micKlick(b)
    })
    document.addEventListener('input', ev => {
      const t = ev.target
      if (t && t.tagName === 'TEXTAREA') wachse(t)
      if (t && t === diktat.feld) diktat.basis = t.value
    })
    document.addEventListener('keydown', ev => {
      const t = ev.target
      if (!t || t.tagName !== 'TEXTAREA' || ev.key !== 'Enter' || ev.shiftKey || ev.isComposing) return
      const form = t.closest('form')
      if (!form) return
      ev.preventDefault()
      form.requestSubmit()
    })
    // Beim Absenden endet das Einsprechen, damit späte Wörter nicht wieder im leeren Feld landen
    document.addEventListener('submit', ev => {
      if (diktat.feld && ev.target.contains(diktat.feld)) {
        diktat.feld = null
        diktat.basis = ''
        if (diktat.ns) diktat.ns.stop().catch(() => {})
        zeigeMic('idle')
      }
    }, true)
  }
  const heuteTag = () => S.todayOf(jetzt())
  const fehlerText = e => {
    const m = String((e && (e.message || e.code)) || e || 'unbekannt')
    if (/^EPERM/.test(m)) return 'keine Erlaubnis'
    if (/^ENOENT/.test(m)) return 'Datei nicht gefunden'
    if (/^ETIMEDOUT/.test(m)) return 'dauert zu lange'
    if (/nicht gefunden \(-2700\)|Liste „.*“ nicht gefunden/.test(m)) return 'kein Zugriff auf die Erinnerungen'
    return S.shorten(m.replace(/^[A-Z]+:\s*/, ''), 80)
  }
  const zahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`

  let toastTimer = null
  function toast(msg, opts = {}) {
    const el = $('toast')
    const kids = [h('span', { text: msg })]
    if (opts.action) kids.push(h('button', { type: 'button', text: opts.action.label, onclick: () => { el.hidden = true; opts.action.fn() } }))
    el.replaceChildren(...kids)
    el.hidden = false
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => (el.hidden = true), opts.ms || (opts.action ? 5000 : 3800))
  }

  // ---------- Zustand: Tagesform, Vermerke, Heute erledigt ----------

  function formHeute() {
    const today = heuteTag()
    const lokal = st.lokal.form && st.lokal.form.date === today ? st.lokal.form.form : ''
    if (st.modus === 'web' && lokal) return lokal
    if (st.modus === 'web' && st.spiegel && st.spiegel.form && st.spiegel.form.date === today && FORMEN[st.spiegel.form.form]) return st.spiegel.form.form
    return st.form && st.form.date === today && FORMEN[st.form.form] ? st.form.form : 'mittel'
  }

  function heuteListe() {
    const today = heuteTag()
    if (!st.heute || st.heute.date !== today) st.heute = { date: today, items: {} }
    return st.heute.items
  }

  function merkJetzt() {
    if (st.modus === 'web' && st.spiegel) {
      const m = normMerk(st.spiegel.merk || {})
      return { ...m, spaeter: { ...m.spaeter, ...dayMap(st.lokal.spaeter) } }
    }
    return st.merk
  }

  function sentJetzt() {
    if (st.modus === 'web') {
      const base = (st.spiegel && st.spiegel.sent) || {}
      return { ...base, ...(st.lokal.sent || {}) }
    }
    return st.sent
  }

  function pruneMerk() {
    const today = heuteTag()
    const keep = (map, ok) => Object.fromEntries(Object.entries(map).filter(([, d]) => ok(d)))
    st.merk = {
      spaeter: keep(st.merk.spaeter, d => d > today),
      erledigt: keep(st.merk.erledigt, d => S.daysBetween(d, today) <= 60),
      planErledigt: keep(st.merk.planErledigt, d => S.daysBetween(d, today) <= 14),
    }
    store.set('merk', st.merk)
  }

  // ---------- Rohdaten und Modell ----------

  function roh() {
    if (st.modus === 'mac') {
      const q = st.quellen
      if (!q.ruecksprache.readAt && !q.reminders.readAt && !q.wiedervorlage.readAt && !q.arbeitsplatz.readAt) return null
      const today = heuteTag()
      return {
        reminders: q.reminders.value || [],
        mappe: S.parseRuecksprache(q.ruecksprache.text),
        bote: S.parseBote(q.ruecksprache.text, today),
        rows: S.parseWiedervorlage(q.wiedervorlage.text, today),
        platz: q.arbeitsplatz.text ? S.parseArbeitsplatz(q.arbeitsplatz.text) : S.EMPTY_PLATZ,
        planStand: q.arbeitsplatz.mtime,
        antworten: S.antwortenListe(q.antworten.text, 40),
        kal: kalJetzt(),
        readAt: Math.max(q.reminders.readAt, q.ruecksprache.readAt, q.wiedervorlage.readAt, q.arbeitsplatz.readAt),
      }
    }
    if (st.spiegel && st.spiegel.roh) return st.spiegel.roh
    return null
  }

  /** Kalender aus kalender.json des Dienstes (Mac) oder aus dem Spiegel. */
  function kalJetzt() {
    if (st.modus === 'mac') {
      const q = st.lz.kalender
      return q.text ? S.parseKalender(q.text) : { zugriff: 'unbekannt', kalender: [], termine: [] }
    }
    return (st.spiegel && st.spiegel.roh && st.spiegel.roh.kal) || { zugriff: 'unbekannt', kalender: [], termine: [] }
  }

  /** Zustand des Sekretariat-Dienstes: 'live', 'geweckt' oder 'aus'. Ohne frischen Spiegel gilt er am iPhone als aus. */
  function dienstJetzt() {
    if (st.modus === 'mac') {
      const q = st.lz.puls
      return q.text ? S.dienstZustand(q.text, q.mtime, jetzt()) : { zustand: 'aus', puls: 0 }
    }
    const sp = st.spiegel
    if (!sp || !sp.dienst || !sp.lebt || jetzt() - sp.lebt > 12 * 60000) return { zustand: 'aus', puls: 0 }
    return { zustand: sp.dienst.zustand, puls: sp.dienst.seit || 0 }
  }

  /** Das Gespräch aus der Antworten-Datei (Mac) oder den gespiegelten Zeilen, älteste zuerst. */
  function gespraechJetzt(r) {
    if (st.modus === 'mac') return S.gespraechOf(st.quellen.antworten.text)
    return S.gespraechOf([...((r && r.antworten) || [])].reverse().join('\n'))
  }

  function modell() {
    const r = roh()
    if (!r) return null
    const now = jetzt()
    const today = S.todayOf(now)
    const merk = merkJetzt()
    const sent = S.pruneSent(sentJetzt(), r.mappe)
    const form = formHeute()
    const heute = heuteListe()
    const alle = S.punkteOf(r.reminders, r.rows, today, merk.erledigt)
    const punkte = alle.filter(p => !heute[p.key])
    const teile = S.mappeTeile(r.mappe, merk.spaeter, today, {})
    const hierOffen = teile.active.filter(p => !sent[p.topic] || st.aendern[p.topic])
    const wartet = hierOffen.length + teile.there.length
    const ziel = S.zielTag(now)
    const plan = S.planOf(punkte, r.platz, form, ziel, today, merk.planErledigt)
    const planErledigt = Object.entries(heute)
      .filter(([, v]) => v.ziel === ziel && v.inPlan)
      .map(([key, v]) => ({ key, punkt: null, titel: v.titel, zusatz: v.zusatz, chip: v.chip, erledigt: true }))
    const strahl = S.strahlEindeutig(S.strahlZeilen(punkte, r.platz, today, 14))
    const ohne = S.sortPunkte(punkte.filter(S.isUndated), today)
    const woche = S.wochenZahlen(r.reminders, { ...merk.erledigt, ...prefixed(merk.planErledigt) }, today)
    const sitzungen = []
    for (const p of teile.there) {
      const src = S.sessionOf(p)
      const key = src ? src.href : `ohne-${p.topic}`
      let s = sitzungen.find(x => x.key === key)
      if (!s) sitzungen.push((s = { key, href: src ? src.href : '', title: src ? src.title : p.topic, punkte: [] }))
      s.punkte.push(p)
    }
    const neuHeute = [...teile.active, ...teile.there].filter(p => S.sinceDay(p.since, today) === today).length
    const ueberfaellig = strahl.filter(z => z.offset < 0).length
    const naechste = strahl.find(z => z.offset >= 0 && z.istFrist)
    const kal = r.kal || { zugriff: 'unbekannt', kalender: [], termine: [] }
    const gespraech = gespraechJetzt(r)
    const offene = S.offeneEingaben(gespraech)
    const dienst = dienstJetzt()
    return { r, now, today, merk, sent, form, punkte, teile, hierOffen, wartet, ziel, plan, planErledigt, strahl, ohne, woche, sitzungen, neuHeute, ueberfaellig, naechste, eilig: S.eiligOf(punkte, r.platz.eilig), kal, gespraech, offene, dienst }
  }

  const prefixed = map => Object.fromEntries(Object.entries(map || {}).map(([k, v]) => [`p:${k}`, v]))

  // ---------- Mac: Dateien und Erinnerungen lesen ----------

  async function liesDatei(name) {
    const q = st.quellen[name]
    const fs = st.desktop.fs
    try {
      const stat = await fs.stat(DATEI[name])
      if (stat.mtimeMs === q.mtime && q.readAt) return false
      const text = await fs.readFile(DATEI[name], 'utf8')
      Object.assign(q, { text, mtime: stat.mtimeMs, readAt: jetzt(), error: '' })
      return true
    } catch (e) {
      const msg = String((e && e.message) || e)
      if (name === 'antworten' && /^ENOENT/.test(msg)) {
        Object.assign(q, { text: '', mtime: 0, readAt: jetzt(), error: '' })
        return false
      }
      q.error = fehlerText(e)
      return true
    }
  }

  /** Eine Datei des Dienstes lesen, wenn sie sich geändert hat. Fehlt sie, ist `text` leer. */
  async function liesLaufzeit(name) {
    const q = st.lz[name]
    const fs = st.desktop.fs
    try {
      const stat = await fs.stat(DIENST[name])
      if (stat.mtimeMs === q.mtime && q.readAt) return false
      const text = await fs.readFile(DIENST[name], 'utf8')
      Object.assign(q, { text, mtime: stat.mtimeMs, readAt: jetzt(), error: '' })
      return true
    } catch (e) {
      const fehlt = /^ENOENT/.test(String((e && e.message) || e))
      const war = q.text || q.error || !q.readAt
      Object.assign(q, { text: '', mtime: 0, readAt: jetzt(), error: fehlt ? '' : fehlerText(e) })
      return !!war
    }
  }

  /** Erinnerungen und Kalender aus dem, was der Dienst geliefert hat. */
  function uebernimmLaufzeit() {
    const lz = st.lz
    const q = st.quellen.reminders
    const neuerFehler = (f, d) => f.text && (!d.mtime || f.mtime > d.mtime)
    if (lz.erinnerungen.text || lz.erinnerungen.mtime) {
      Object.assign(q, { value: S.parseReminders(lz.erinnerungen.text), readAt: lz.erinnerungen.mtime || jetzt(), error: neuerFehler(lz.erinnerungenFehler, lz.erinnerungen) ? fehlerText(lz.erinnerungenFehler.text.trim().split('\n').pop()) : '' })
    } else {
      Object.assign(q, { value: [], readAt: 0, error: lz.erinnerungenFehler.text ? fehlerText(lz.erinnerungenFehler.text.trim().split('\n').pop()) : lz.erinnerungen.error || 'kommen über den Sekretariat-Dienst, der noch nichts geliefert hat' })
    }
    st.kalFehler = neuerFehler(lz.kalenderFehler, lz.kalender) ? fehlerText(lz.kalenderFehler.text.trim().split('\n').pop()) : ''
  }

  async function ladeDienst() {
    const geaendert = await Promise.all(Object.keys(DIENST).map(liesLaufzeit))
    uebernimmLaufzeit()
    return geaendert.some(Boolean)
  }

  async function ladeDateien() {
    const geaendert = await Promise.all(Object.keys(DATEI).map(liesDatei))
    return geaendert.some(Boolean)
  }

  async function ladeAlles() {
    await Promise.all([ladeDateien(), ladeDienst()])
    pruneMerk()
    renderAll()
  }

  // ---------- Mac: schreiben (nur Antworten-Datei und „erledigt“) ----------

  let schreibKette = Promise.resolve()
  function schreibe(art, inhalt, herkunft, ms) {
    const zeile = S.antwortZeile(ms || jetzt(), art, inhalt, herkunft)
    const job = schreibKette.then(async () => {
      const fs = st.desktop.fs
      let vorher = ''
      if (await fs.exists(DATEI.antworten)) vorher = await fs.readFile(DATEI.antworten, 'utf8')
      else {
        vorher = antwortenKopf(heuteTag())
        await fs.writeFile(DATEI.antworten, vorher, 'utf8')
      }
      const sep = vorher === '' || vorher.endsWith('\n') ? '' : '\n'
      await fs.appendFile(DATEI.antworten, `${sep}${zeile}\n`, 'utf8')
      st.quellen.antworten.mtime = 0
      await liesDatei('antworten')
    })
    schreibKette = job.catch(() => {})
    return job
  }

  /** Abhaken läuft über den Dienst: Die App schreibt „Erinnerung · Titel [ID]“, der Dienst hakt ab. */
  async function erinnerungErledigt(id, herkunft, ms) {
    const offen = (st.quellen.reminders.value || []).find(r => r.id === id && !r.isDone)
    const inhalt = offen ? S.erinnerungInhalt(offen.title, id) : ''
    if (!inhalt) throw new Error('Diese Erinnerung ist nicht mehr offen.')
    await schreibe(ART.erinnerung, inhalt, herkunft, ms)
    return offen
  }

  async function sitzungOeffnen(href) {
    if (!S.isSessionAddress(href)) return
    if (st.modus !== 'mac') {
      toast('Sitzungen öffnet die Mac-App.')
      return
    }
    await new Promise((resolve, reject) => {
      const cp = st.desktop.childProcess.spawn('/usr/bin/open', [href])
      cp.on('error', reject)
      cp.on('close', code => (code === 0 ? resolve() : reject(new Error(`Exit ${code}`))))
    }).catch(e => toast(`Konnte die Sitzung nicht öffnen: ${fehlerText(e)}`))
  }

  // ---------- Handlungen (Mac schreibt direkt, sonst Warteschlange) ----------

  function kannSchreiben() {
    if (st.modus === 'mac') return st.rechte['full-access'] === 'granted'
    return !!(st.db && st.uid)
  }

  function nichtMoeglich() {
    toast(st.modus === 'mac' ? 'Erst den Zugriff erlauben, dann kann die App eintragen.' : 'Ohne Verbindung zum Mac lässt sich hier nichts eintragen.')
  }

  async function inWarteschlange(eintrag) {
    const col = st.db.doc(`data/users/${st.uid}/eingang`).collection('zeilen')
    await col.add({ ...eintrag, at: jetzt() })
  }

  function lokalSpeichern() {
    store.set('lokal', st.lokal)
  }

  async function antworten(p, text) {
    if (!kannSchreiben()) return nichtMoeglich()
    text = S.cleanAnswer(text)
    if (!text) return
    const eintrag = { text, at: jetzt(), line: p.line }
    try {
      if (st.modus === 'mac') {
        await schreibe(ART.mappe, `${p.topic}: ${text}`)
        st.sent[p.topic] = eintrag
        store.set('sent', st.sent)
      } else {
        await inWarteschlange({ art: 'mappe', thema: p.topic, text, line: p.line })
        st.lokal.sent[p.topic] = { ...eintrag, wartet: true }
        lokalSpeichern()
      }
      delete st.aendern[p.topic]
      delete st.eigene[p.topic]
      toast(st.modus !== 'mac' ? 'Gespeichert. Die Mac-App gibt es ans Sekretariat, sobald sie läuft.' : dienstJetzt().zustand === 'live' ? `„${S.shorten(text, 40)}“ ist beim Sekretariat, es kümmert sich gleich.` : `„${S.shorten(text, 40)}“ eingetragen. Das Sekretariat hört gerade nicht zu und holt es beim nächsten Rundgang ab.`)
    } catch (e) {
      toast(`Nicht eingetragen: ${fehlerText(e)}`)
    }
    renderAll(true)
  }

  async function spaeter(p) {
    if (!kannSchreiben()) return nichtMoeglich()
    const bis = S.addDays(heuteTag(), 3)
    try {
      if (st.modus === 'mac') {
        await schreibe(ART.mappe, `${p.topic}: Später (ruht bis ${S.shortDate(bis)})`)
        st.merk.spaeter[p.topic] = bis
        store.set('merk', st.merk)
      } else {
        await inWarteschlange({ art: 'spaeter', thema: p.topic })
        st.lokal.spaeter[p.topic] = bis
        lokalSpeichern()
      }
      toast(`„${p.topic}“ ruht bis ${S.dayLabel(bis)}.`)
    } catch (e) {
      toast(`Nicht eingetragen: ${fehlerText(e)}`)
    }
    renderAll(true)
  }

  let formTimer = null
  let formVorher = null
  function setzeForm(form) {
    if (!FORMEN[form] || form === formHeute()) return
    const today = heuteTag()
    if (formVorher === null) formVorher = formHeute()
    if (st.modus === 'web') {
      st.lokal.form = { date: today, form }
      lokalSpeichern()
    } else {
      st.form = { date: today, form }
      store.set('form', st.form)
    }
    renderAll(true)
    clearTimeout(formTimer)
    formTimer = setTimeout(async () => {
      const ziel = formHeute()
      const von = formVorher
      formVorher = null
      if (ziel === von || !kannSchreiben()) return
      try {
        if (st.modus === 'mac') await schreibe(ART.tagesform, FORMEN[ziel])
        else await inWarteschlange({ art: 'tagesform', form: ziel })
        toast(`Tagesform ${FORMEN[ziel]} ans Sekretariat gegeben.`)
        if (st.sheet === 'gespraech') renderSheet()
      } catch (e) {
        toast(`Tagesform nicht eingetragen: ${fehlerText(e)}`)
      }
    }, 2500)
  }

  async function sendeFrage(text, art, ausBlatt) {
    if (!kannSchreiben()) return nichtMoeglich()
    text = S.cleanAnswer(text)
    if (!text) return false
    try {
      if (st.modus === 'mac') await schreibe(ART[art], text)
      else await inWarteschlange({ art, text })
      const live = dienstJetzt().zustand !== 'aus'
      if (st.modus === 'web') !ausBlatt && toast('Gespeichert. Die Mac-App gibt es ans Sekretariat, sobald sie läuft.')
      else if (!live) toast(art === 'frage' ? 'Frage notiert. Das Sekretariat hört gerade nicht zu und antwortet nach dem nächsten Rundgang.' : 'Notiz eingetragen. Das Sekretariat holt sie beim nächsten Rundgang ab.')
      else if (!ausBlatt && art === 'notiz') toast('Notiz ist beim Sekretariat.')
      if (art === 'frage' && !ausBlatt && !talkSichtbar()) oeffneBlatt('gespraech')
      else if (st.sheet === 'gespraech') renderSheet()
      renderTalk(letztesModell)
      return true
    } catch (e) {
      toast(`Nicht eingetragen: ${fehlerText(e)}`)
      return false
    }
  }

  /** Kalender freigeben: Der Dienst fragt macOS, der Nutzer klickt im Dialog selbst. */
  async function kalenderFreigeben() {
    if (st.modus !== 'mac' || !kannSchreiben()) return toast('Das geht nur am Mac.')
    try {
      await schreibe(ART.freigabe, 'Kalender')
      st.kalAngefragt = jetzt()
      renderAll(true)
      toast('Gleich fragt macOS, ob Claude deinen Kalender lesen darf. Klick dort auf „Allow“.', { ms: 9000 })
    } catch (e) {
      toast(`Hat nicht geklappt: ${fehlerText(e)}`)
    }
  }

  /** Abhaken mit 4 Sekunden zum Zurücknehmen. `e`: { key, punkt, titel, zusatz, inPlan }. */
  function abhaken(e, m) {
    if (!kannSchreiben()) return nichtMoeglich()
    if (st.pending[e.key]) return
    const titel = e.titel
    st.pending[e.key] = setTimeout(() => ausfuehren(e, m.ziel), ABHAKEN_WARTEN_MS)
    renderAll(true)
    toast(`„${S.shorten(titel, 46)}“ wird abgehakt.`, {
      ms: ABHAKEN_WARTEN_MS,
      action: {
        label: 'Zurück',
        fn: () => {
          clearTimeout(st.pending[e.key])
          delete st.pending[e.key]
          renderAll(true)
        },
      },
    })
  }

  async function ausfuehren(e, ziel) {
    delete st.pending[e.key]
    const p = e.punkt
    const today = heuteTag()
    const chip = p ? S.chipOf(p.topic, p.title) : null
    try {
      if (st.modus === 'mac') {
        if (p && p.kind === 'erinnerung') await erinnerungErledigt(p.id)
        else {
          if (p && p.kind === 'frist') st.merk.erledigt[p.id] = today
          else st.merk.planErledigt[e.key] = today
          store.set('merk', st.merk)
          await schreibe(ART.erledigt, e.titel)
        }
      } else {
        const art = p && p.kind === 'erinnerung' ? 'erledigt' : p && p.kind === 'frist' ? 'erledigt-frist' : 'erledigt-plan'
        await inWarteschlange({ art, id: p ? p.id : '', key: e.key, titel: e.titel })
      }
      heuteListe()[e.key] = { titel: e.titel, zusatz: e.zusatz || '', chip: chip ? chip.text : '', ziel, inPlan: !!e.inPlan, at: jetzt() }
      store.set('heute', st.heute)
      const ueberDienst = p && p.kind === 'erinnerung'
      toast(st.modus !== 'mac' ? 'Abgehakt. Die Mac-App trägt es ein.' : ueberDienst && dienstJetzt().zustand !== 'live' ? 'Vorgemerkt. Der Dienst des Sekretariats hakt die Erinnerung ab, sobald er wieder läuft.' : 'Abgehakt.')
    } catch (err) {
      toast(`Abhaken hat nicht geklappt: ${fehlerText(err)}`)
    }
    renderAll(true)
  }

  // ---------- Rendern ----------

  let letztesModell = null

  function renderAll(sofort) {
    const m = modell()
    letztesModell = m
    renderKopf(m)
    renderBanner(m)
    if (!m) {
      renderLeer()
      renderBell(null)
      renderTalk(null)
      return
    }
    renderPlan(m)
    renderStats(m)
    renderStrahl(m)
    if (mappeHatFokus()) st.mappeDirty = true
    else renderMappe(m)
    renderSitzungen(m)
    renderBell(m)
    $('dock-badge').textContent = m.wartet ? String(m.wartet) : ''
    $('dock-badge').parentElement.setAttribute('aria-label', m.wartet ? `Mappe, ${m.wartet} offen` : 'Mappe')
    if (st.modus === 'mac') {
      macAussen(m)
      spiegeln(m, sofort)
    }
    if (st.sheet) renderSheet()
    renderTalk(m)
  }

  function mappeHatFokus() {
    const a = document.activeElement
    if (diktat.feld && ($('decisions').contains(diktat.feld) || $('resting').contains(diktat.feld))) return true
    return !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.classList.contains('mic')) && ($('decisions').contains(a) || $('resting').contains(a)))
  }

  function renderKopf(m) {
    const hour = new Date().getHours()
    $('greet').textContent = `${hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend'}, ${NAME}`
    document.querySelectorAll('[data-form]').forEach(b => b.setAttribute('aria-pressed', b.dataset.form === formHeute() ? 'true' : 'false'))
    const z = m ? m.dienst.zustand : st.modus === 'start' ? '' : 'aus'
    const zText = { live: 'hört zu', geweckt: 'liest gerade', aus: 'antwortet beim Rundgang' }[z] || ''
    $('who-sub').textContent = st.modus === 'start' ? `für ${NAME}` : `${st.modus === 'mac' ? 'Mac' : 'vom Mac'} · ${zText || `für ${NAME}`}`
    const orb = $('ask-orb')
    orb.dataset.z = z || 'start'
    orb.title = z === 'live' ? 'Das Sekretariat hört zu und antwortet gleich.' : z === 'geweckt' ? 'Das Sekretariat liest gerade.' : z === 'aus' ? 'Das Sekretariat hört gerade nicht zu. Eingaben kommen mit dem nächsten Rundgang an.' : ''
    if (st.askMode !== 'notiz') $('ask-input').placeholder = z === 'aus' || !z ? 'Frag das Sekretariat, z. B. „Was liegt morgen an?“' : 'Frag das Sekretariat, es antwortet gleich hier'
    gespraechPunkt(m)
    const stamp = $('stamp')
    const sub = $('sub')
    if (!m) {
      sub.textContent = `${S.langDatum(heuteTag())} · ${st.modus === 'start' ? 'Der Stand wird geladen …' : 'Noch kein Stand da.'}`
      stamp.textContent = st.modus === 'start' ? 'lädt' : 'kein Stand'
      stamp.className = 'stamp'
      return
    }
    sub.replaceChildren(
      `${S.langDatum(m.today)} · `,
      h('b', { text: m.wartet === 1 ? '1 Entscheidung' : `${m.wartet} Entscheidungen` }),
      m.wartet === 1 ? ' wartet' : ' warten',
      m.naechste ? `, die nächste Frist ist ${naechsteText(m.naechste, m.today)}` : ', keine Frist in Sicht',
    )
    const fehler = Object.keys(fehlerJetzt()).length
    if (st.modus === 'mac') {
      stamp.textContent = `Stand ${S.timeOf(m.r.readAt || jetzt())}${fehler ? ` · ${zahl(fehler, 'Fehler', 'Fehler')}` : ''}`
      stamp.className = fehler ? 'stamp warn' : 'stamp'
      stamp.title = 'Die App sieht alle 3 Sekunden nach Änderungen. Erinnerungen und Termine liefert der Dienst des Sekretariats jede Minute.'
    } else {
      const g = (st.spiegel && st.spiegel.geaendert) || 0
      stamp.textContent = `${g ? `Stand vom Mac ${S.stampLabel(S.todayOf(g), S.timeOf(g), m.today)}` : 'Stand vom Mac'}${fehler ? ` · ${zahl(fehler, 'Fehler', 'Fehler')}` : ''}`
      stamp.className = fehler || (g && jetzt() - g > 3 * 3600000) ? 'stamp warn' : 'stamp'
      stamp.title = 'Diese Ansicht zeigt den letzten Stand, den die Mac-App gespiegelt hat.'
    }
  }

  function naechsteText(z, today) {
    const p = z.punkt
    if (!p) return z.wann
    const day = S.placeOf(p)
    const d = S.daysBetween(today, day)
    const tag = d === 0 ? 'heute' : d === 1 ? 'morgen' : S.dayLabel(day)
    return `${p.isVor ? 'vor ' : ''}${tag}${p.deadlineTime ? ` um ${p.deadlineTime} Uhr` : ''}`
  }

  function renderBanner(m) {
    const box = $('banner')
    const kids = []
    const zugriffOk = st.modus !== 'mac' || st.rechte['full-access'] === 'granted'
    if (m && zugriffOk && m.dienst.zustand === 'aus' && (st.modus === 'mac' ? st.lz.puls.readAt > 0 : st.spiegelGeladen)) {
      const stand = m.r.reminders.length && st.quellen.reminders.readAt ? ` Erinnerungen und Termine zeigen den Stand von ${S.stampLabel(S.todayOf(st.quellen.reminders.readAt), S.timeOf(st.quellen.reminders.readAt), m.today)}.` : ' Erinnerungen und Termine fehlen, bis er läuft.'
      kids.push(
        banner(
          'Das Sekretariat hört gerade nicht zu',
          st.modus === 'mac'
            ? `Sein Dienst läuft nicht. Was du hier eingibst, kommt trotzdem an, aber erst mit dem nächsten Rundgang (stündlich 8 bis 20 Uhr).${stand} Schreib dem Sekretariat „Dienst starten“, dann geht es wieder sofort.`
            : 'Am Mac läuft der Dienst des Sekretariats gerade nicht, oder die Mac-App ist zu. Eingaben von hier kommen an, aber später.',
          st.modus === 'mac' ? [h('button', { type: 'button', class: 'btn-dark', onclick: () => sitzungOeffnen(SEKRETARIAT_SITZUNG) }, icon('i-out'), 'Sekretariat öffnen')] : [],
        ),
      )
    }
    if (m && st.modus === 'mac' && zugriffOk && m.dienst.zustand !== 'aus' && st.lz.kalender.readAt && m.kal.zugriff !== 'voll' && st.kalSpaeter !== m.today) {
      kids.push(
        st.kalAngefragt && jetzt() - st.kalAngefragt < 3 * 60000
          ? banner('Kalender: Freigabe angefragt', 'macOS zeigt jetzt einen Dialog, ob Claude auf deinen Kalender zugreifen darf. Klick dort auf „Allow“. Die Termine erscheinen dann innerhalb einer Minute.', [])
          : banner('Kalender freigeben', 'Damit deine Termine hier stehen, braucht das Sekretariat einmal Lesezugriff auf den Kalender. Gesperrte Kalender und Google liest es nie. Nach dem Klick fragt macOS, dann klickst du auf „Allow“.', [
              h('button', { type: 'button', class: 'btn-dark', onclick: kalenderFreigeben }, icon('i-cal'), 'Kalender freigeben'),
              h('button', { type: 'button', class: 'btn-soft', onclick: () => { st.kalSpaeter = m.today; store.set('kalSpaeter', m.today); renderAll(true) } }, 'Heute nicht'),
            ]),
      )
    }
    if (st.modus === 'mac' && 'full-access' in st.rechte && st.rechte['full-access'] !== 'granted') {
      const denied = st.rechte['full-access'] === 'denied'
      const unavailable = st.rechte['full-access'] === 'unavailable'
      kids.push(
        banner(
          denied ? 'Zugriff abgelehnt' : 'Einmal einrichten',
          denied
            ? 'Ohne Zugriff kann die App deine Sekretariat-Dateien und Erinnerungen nicht lesen. Du kannst ihn in den Berechtigungen der App erlauben.'
            : unavailable
              ? 'Der Zugriff ist gerade nicht verfügbar. Prüf, ob in der Claude-App dein eigenes Konto ausgewählt ist, und versuch es gleich noch einmal.'
              : 'Die App liest deine Sekretariat-Dateien im Vault und die Erinnerungen der Gruppe „Sekretariat“. Schreiben darf sie nur neue Zeilen in „Sekretariat - Antworten.md“. macOS fragt einmal nach.',
          denied
            ? [h('button', { type: 'button', class: 'btn-dark', onclick: () => st.desktop.permissions.manage().then(pruefeRechte).catch(() => toast('Öffne die Berechtigungen über das App-Menü.')) }, icon('i-sliders'), 'Berechtigungen öffnen')]
            : [h('button', { type: 'button', class: 'btn-dark', onclick: einrichten }, icon('i-check'), 'Zugriff erlauben')],
        ),
      )
    }
    if (st.modus === 'web') {
      if (st.installState === 'available') {
        kids.push(
          banner('Als Mac-App installieren', 'Als eigenes Programm liest die Übersicht deine Dateien live, zeigt die Zahl der offenen Punkte in der Menüleiste und trägt Antworten direkt ein.', [
            h('button', { type: 'button', class: 'btn-dark', onclick: installieren }, icon('i-plus'), 'Installieren'),
          ]),
        )
      }
      if (!st.db || !st.uid) {
        if (st.installState !== 'available') kids.push(banner('Nur in der Mac-App', 'Diese Übersicht liest deine Dateien am Mac. Hier fehlt die Verbindung zum Spiegel, öffne sie angemeldet in der Claude-App.', []))
      } else if (st.spiegelGeladen && !st.spiegel) {
        kids.push(banner('Noch kein Stand vom Mac', 'Öffne die installierte Mac-App einmal. Danach erscheint hier ihr Stand, und Antworten von hier landen über die Mac-App beim Sekretariat.', []))
      } else if (st.spiegelFehler) {
        kids.push(banner('Spiegel gerade nicht erreichbar', `${st.spiegelFehler} Angezeigt wird der letzte bekannte Stand.`, []))
      }
    }
    box.replaceChildren(...kids)
  }

  function banner(titel, text, acts) {
    return h('div', { class: 'banner' }, h('span', { class: 'orb', 'aria-hidden': 'true' }), h('div', {}, h('strong', { text: titel }), h('p', { text })), h('div', { class: 'acts' }, acts))
  }

  function renderLeer() {
    const leerText = st.modus === 'start' ? 'lädt …' : 'Noch nichts da.'
    $('plan-h').textContent = 'Plan'
    $('plan-hint').textContent = ''
    $('plan-chip').textContent = ''
    $('plan-list').replaceChildren(h('li', {}, h('div'), h('div', {}, h('div', { class: 'loading-line' }), h('div', { class: 'loading-line short' })), h('span')))
    $('plan-foot').textContent = leerText
    $('loose').hidden = true
    $('eilig').hidden = true
    $('stats').replaceChildren(statKachel('Wartet auf dich', 'i-folder', '–', [leerText], 'teal', '#mappe'), statKachel('Fristen', 'i-cal', '–', [], '', '#fristen'), statKachel('Sitzungen', 'i-layers', '–', [], '', '#sitzungen'), statKachel('Diese Woche', 'i-chart', '–', [], ''))
    $('tl').replaceChildren(h('p', { class: 'empty', text: leerText }))
    $('fr-chip').textContent = ''
    $('decisions').replaceChildren(h('li', {}, h('p', { class: 'empty', text: leerText })))
    $('resting').hidden = true
    $('sessions').replaceChildren(h('li', {}, h('p', { class: 'empty', text: leerText })))
    $('others').replaceChildren()
    $('s-hint').textContent = ''
    $('dock-badge').textContent = ''
  }

  // Plan

  function planZeile(e, m, inPlan = true) {
    const p = e.punkt
    const erledigt = !!e.erledigt
    const wartet = !!st.pending[e.key]
    const chip = p ? S.chipOf(p.topic, p.title) : e.chip ? { text: e.chip, cls: '' } : null
    const due = p && !S.isUndated(p) ? S.dueLabel(p, m.today) : ''
    const btn = h('button', {
      type: 'button',
      class: `check${wartet ? ' wait' : ''}`,
      'aria-pressed': erledigt || wartet ? 'true' : 'false',
      'aria-label': `${e.titel} abhaken`,
      disabled: erledigt || undefined,
      onclick: () => abhaken({ ...e, inPlan }, m),
    }, icon('i-check'))
    const small = h('small', {}, e.zusatz || '', e.zusatz && due ? ' · ' : '', due ? h('span', { class: /überfällig/.test(due) ? 'over' : '', text: due }) : '')
    return h('li', { class: erledigt || wartet ? 'done' : '' }, btn, h('div', {}, h('strong', { text: e.titel }), e.zusatz || due ? small : null), chip ? h('span', { class: `chip ${chip.cls}`, text: chip.text }) : h('span'))
  }

  function renderTermine(m) {
    const box = $('termine')
    const liste = S.termineAm(m.kal.termine, m.ziel)
    box.hidden = liste.length === 0
    if (box.hidden) return box.replaceChildren()
    const tag = m.ziel === m.today ? 'heute' : S.tagName(m.ziel)
    box.replaceChildren(
      h('h3', { text: `${liste.length === 1 ? 'Termin' : 'Termine'} ${tag}` }),
      h('ul', {}, liste.slice(0, 6).map(t => h('li', {}, h('time', { text: S.terminZeit(t) }), h('div', {}, h('strong', { text: t.titel }), t.ort ? h('small', { text: t.ort }) : null)))),
      ...(liste.length > 6 ? [h('p', { class: 'hint', text: `und ${liste.length - 6} weitere` })] : []),
    )
  }

  function renderPlan(m) {
    renderTermine(m)
    $('plan-h').textContent = m.ziel === m.today ? 'Plan für heute' : `Plan für ${S.tagName(m.ziel)}`
    $('plan-chip').textContent = S.shortDate(m.ziel)
    const note = { gut: '5 Punkte', mittel: '3 Punkte', schlecht: `nur Fristen bis ${S.dayLabel(S.addDays(m.today, 2))}, sonst nichts` }[m.form]
    $('plan-hint').textContent = `Tagesform ${FORMEN[m.form]} · ${note}`
    const ausDatei = m.r.platz.planFuer === m.ziel && m.r.platz.plan.length > 0
    const zeilen = [...m.plan.map(e => planZeile(e, m)), ...m.planErledigt.filter(d => !m.plan.some(e => e.key === d.key)).map(e => planZeile(e, m))]
    if (zeilen.length === 0) zeilen.push(h('li', {}, h('span'), h('div', {}, h('strong', { text: m.form === 'schlecht' ? 'Keine harte Frist bis übermorgen.' : 'Nichts geplant.' }), h('small', { text: m.form === 'schlecht' ? 'Heute zählt nur, dass es dir besser geht.' : 'Das Sekretariat plant am Abend.' })), h('span')))
    $('plan-list').replaceChildren(...zeilen)

    const eilig = $('eilig')
    eilig.hidden = m.eilig.length === 0
    eilig.replaceChildren(...m.eilig.map(x => h('span', { class: 'chip red', text: `Eilig: ${x.name}` })))

    const stamp = m.r.planStand ? ` ${S.stampLabel(S.todayOf(m.r.planStand), S.timeOf(m.r.planStand), m.today)}` : ''
    const foot = [ausDatei && m.form !== 'schlecht' ? `Vom Sekretariat geplant, Stand${stamp}.` : m.form === 'schlecht' ? 'An schlechten Tagen zählen nur harte Fristen.' : `Noch kein Plan vom Sekretariat für ${S.dayLabel(m.ziel)}, das ist ein Vorschlag aus den Fristen.`]
    if (m.ohne.length > 0) foot.push(h('button', { type: 'button', class: 'linkbtn', 'aria-expanded': st.zeigeOhne ? 'true' : 'false', onclick: () => ((st.zeigeOhne = !st.zeigeOhne), renderPlan(m)), text: st.zeigeOhne ? `${m.ohne.length} ohne Datum ausblenden` : `Dazu ${m.ohne.length} ohne Datum` }))
    $('plan-foot').replaceChildren(...foot)

    const loose = $('loose')
    loose.hidden = !st.zeigeOhne || m.ohne.length === 0
    if (!loose.hidden) {
      loose.replaceChildren(h('ul', { class: 'loose-list' }, m.ohne.map(p => planZeile({ key: p.key, punkt: p, titel: p.title, zusatz: S.hinweisOf(p, m.r.platz.hinweise) }, m, false))))
    }
  }

  // Kennzahlen

  function statKachel(label, ic, value, foot, cls, href, extra) {
    const kids = [h('div', { class: 'label' }, label, icon(ic)), extra || h('div', { class: 'value', text: value }), h('div', { class: 'foot' }, foot)]
    return href ? h('a', { class: `stat ${cls}`, href }, kids) : h('div', { class: `stat ${cls}` }, kids)
  }

  function renderStats(m) {
    const bis = S.shortDate(S.addDays(m.today, 14))
    const fristen = m.strahl.filter(z => z.istFrist || z.offset < 0).length
    const total = m.woche.reduce((a, b) => a + b, 0)
    const max = Math.max(3, ...m.woche)
    const ti = S.daysBetween(S.mondayOf(m.today), m.today)
    const bars = h('div', { 'aria-hidden': 'true' }, h('div', { class: 'bars' }, m.woche.map((n, i) => h('i', { class: i === ti ? 'today' : n ? 'on' : '', style: `height:${n ? Math.max(5, Math.round((n / max) * 40)) : 2}px` }))), h('div', { class: 'bars-days' }, 'MDMDFSS'.split('').map(c => h('span', { text: c }))))
    const week = h('div', { class: 'weekwrap' }, h('div', { class: 'value', style: 'margin-top:0', text: String(total) }), bars)
    $('stats').replaceChildren(
      statKachel('Wartet auf dich', 'i-folder', String(m.wartet), m.neuHeute ? [h('span', { class: 'delta', text: `${m.neuHeute} neu` }), 'seit heute früh'] : ['nichts Neues heute'], 'teal', '#mappe'),
      statKachel(`Fristen bis ${bis}`, 'i-cal', String(fristen), m.ueberfaellig ? [h('span', { class: 'delta red', text: `${m.ueberfaellig} überfällig` })] : ['nichts überfällig'], '', '#fristen'),
      statKachel('Sitzungen', 'i-layers', String(m.sitzungen.length), [m.sitzungen.length === 1 ? 'wartet auf dich' : 'warten auf dich'], '', '#sitzungen'),
      statKachel('Diese Woche', 'i-chart', '', [`erledigt · KW ${S.kwOf(m.today)}`], '', null, week),
    )
  }

  // Fristen

  /** „Brief an die Versicherung: Kündigung …“ wird „Brief an die Versicherung“, „Projekt: Freigabe …“ wird „Freigabe …“. */
  function kurzTitel(t) {
    if (S.istProjekt(t)) return S.ohneProjekt(t)
    const c = t.indexOf(':')
    if (c > 2 && c < 32 && /\s/.test(t.slice(0, c).trim())) return t.slice(0, c)
    if (c > 2 && c < 32) return t
    return t.replace(/\s+(in|an|bei|für|zum|zur|vom|von|der|die|das)\s.*$/i, '').replace(/,.*$/, '')
  }

  function renderStrahl(m) {
    const TAGE = 14
    const pos = d => `${(Math.max(0, Math.min(TAGE, d)) / TAGE) * 100}%`
    const kalZeilen = S.terminZeilen(m.kal.termine, m.today, TAGE)
    const strahl = S.strahlMitTerminen(m.strahl, kalZeilen, st.zeigeAlleFristen ? 0 : 8)
    const zeilen = strahl.zeilen
    const rows = zeilen.map(z => {
      const what = h('div', { class: 'what' }, h('strong', { text: z.art === 'termin' ? S.shorten(z.titel, 60) : kurzTitel(z.titel), title: z.titel }), h('small', { text: z.wann, title: z.wann }))
      const inner = h('div', { class: 'inner' }, h('div', { class: 'span', style: `width:${pos(z.offset)}` }), h('div', { class: 'today' }), h('div', { class: `pin ${z.istFrist ? 'frist ' : ''}${z.art}`, style: `left:${pos(z.offset)}`, title: `${z.titel} · ${z.wann}`, role: 'img', 'aria-label': `${z.titel} · ${z.wann}` }))
      return h('div', { class: `tl-row${z.offset < 0 ? ' over' : ''}` }, what, h('div', { class: 'track' }, inner))
    })
    if (rows.length === 0) rows.push(h('p', { class: 'empty', text: 'In den nächsten 14 Tagen steht keine Frist und kein Termin an.' }))
    const scale = [0, 3, 7, 10, 14].map(d => {
      const day = S.addDays(m.today, d)
      const label = d === 0 ? 'heute' : d === 7 || d === 14 ? `${S.weekdayOf(day)} ${S.shortDate(day)}` : `${S.weekdayOf(day)} ${Number(day.slice(8))}.`
      return h('span', { style: `left:${pos(d)}`, text: label })
    })
    rows.push(h('div', { class: 'tl-row scale-row' }, h('div', { class: 'what' }), h('div', { class: 'scale' }, h('div', { class: 'inner' }, scale))))
    if (strahl.alle.length > 8) rows.push(h('button', { type: 'button', class: 'linkbtn', onclick: () => ((st.zeigeAlleFristen = !st.zeigeAlleFristen), renderStrahl(m)), text: st.zeigeAlleFristen ? 'Weniger zeigen' : `${strahl.alle.length - zeilen.length} weitere zeigen` }))
    $('tl').replaceChildren(...rows)
    const chip = $('fr-chip')
    chip.textContent = m.ueberfaellig ? `${m.ueberfaellig} überfällig` : 'nichts überfällig'
    chip.className = m.ueberfaellig ? 'chip red' : 'chip ok'
  }

  // Mappe

  function mappePunkt(p, m, ruhtBis) {
    const answered = m.sent[p.topic]
    const isAnswered = !!answered && !st.aendern[p.topic]
    const chip = S.chipOf(p.topic, p.topic)
    const li = h('li', { class: isAnswered ? 'done' : '', 'data-kind': p.isOnlyThere ? 'there' : 'here' })
    const titel = chip && chip.cls === 'projekt' ? S.mappeTitel(p.topic) : p.topic
    const bis = p.entscheidenBis ? S.entscheidenTag(p.entscheidenBis, m.today) : ''
    const dueText = ruhtBis ? `ruht bis ${S.shortDate(ruhtBis)}` : bis ? `bis ${S.dayLabel(bis)}` : p.since ? `seit ${p.since}` : ''
    li.append(h('div', { class: 'd-top' }, chip ? h('span', { class: `chip ${chip.cls}`, text: chip.text }) : null, h('strong', { text: titel }), dueText ? h('span', { class: `due${bis && S.daysBetween(m.today, bis) <= 1 ? ' hot' : ''}`, text: dueText }) : null))

    const frage = p.isOnlyThere ? p.anliegen || p.question : p.question
    const kontext = p.isOnlyThere ? (p.anliegen ? p.text : '') : p.context
    if (frage) li.append(h('p', { class: 'q', text: frage }))
    if (kontext && kontext !== frage) {
      const offen = !!st.offen[p.topic]
      li.append(h('p', { class: `ctx${offen ? ' open' : ''}`, text: kontext }))
      if (kontext.length > 150) li.append(h('button', { type: 'button', class: 'linkbtn more', 'aria-expanded': offen ? 'true' : 'false', text: offen ? 'Weniger' : 'Mehr', onclick: () => ((st.offen[p.topic] = !offen), renderMappe(letztesModell)) }))
    }
    if (p.tip) li.append(h('div', { class: 'tipline' }, icon('i-spark'), h('span', { text: `Tipp: ${p.tip}` })))

    if (p.isOnlyThere) {
      const src = S.sessionOf(p)
      if (src) li.append(h('div', { class: 'src' }, icon('i-layers'), h('span', { text: `Sitzung: ${src.title}`, title: src.title })))
      const acts = h('div', { class: 'answers' })
      if (src && st.modus === 'mac') acts.append(h('button', { type: 'button', class: 'a ghost', onclick: () => sitzungOeffnen(src.href) }, icon('i-out'), 'In der Sitzung öffnen'))
      else acts.append(h('span', { class: 'hint', text: src ? 'In der Sitzung am Mac erledigen.' : 'Nur in der Sitzung zu erledigen.' }))
      li.append(acts)
      return li
    }

    if (isAnswered) {
      const zeit = answered.at ? S.timeOf(answered.at) : ''
      li.append(
        h(
          'div',
          { class: 'answered' },
          icon('i-check'),
          h('span', {}, 'Eingetragen: ', h('b', { text: answered.text }), zeit ? ` · ${zeit}` : ''),
          answered.wartet ? h('span', { class: 'wait', text: '· wartet auf die Mac-App' }) : h('span', { class: 'wait', text: `· ${uebergabeText(m)}` }),
          h('button', { type: 'button', class: 'linkbtn', text: 'Ändern', onclick: () => ((st.aendern[p.topic] = true), renderAll(true)) }),
        ),
      )
      return li
    }

    const opts = S.antwortenOf(p)
    const ti = S.tippIndex(opts.map(o => o.text), p.tip)
    const acts = h('div', { class: 'answers' })
    opts.forEach((o, i) => acts.append(h('button', { type: 'button', class: `a${i === ti ? ' primary' : ''}`, title: o.folge || undefined, 'aria-label': i === ti ? `${o.text}, empfohlen` : undefined, onclick: () => antworten(p, o.text) }, o.text, i === ti ? icon('i-spark') : null)))
    if (!ruhtBis) acts.append(h('button', { type: 'button', class: 'a quiet', onclick: () => spaeter(p), text: 'Später' }))
    acts.append(h('button', { type: 'button', class: 'a quiet', 'aria-expanded': st.eigene[p.topic] ? 'true' : 'false', onclick: () => ((st.eigene[p.topic] = !st.eigene[p.topic]), renderMappe(letztesModell), st.eigene[p.topic] && setTimeout(() => { const f = document.getElementById(`own-${S.pointId(p)}`); if (f) f.focus() }, 0)), text: 'Eigene Antwort' }))
    if (opts.some(o => o.folge)) li.append(h('ul', { class: 'folgen' }, opts.filter(o => o.folge).map(o => h('li', { text: `${o.text}: ${o.folge}` }))))
    li.append(acts)
    if (st.eigene[p.topic]) {
      const id = `own-${S.pointId(p)}`
      const input = h('textarea', { id, rows: '1', maxlength: String(MAX_TEXT), placeholder: 'Deine Antwort, getippt oder gesprochen …', 'aria-label': `Eigene Antwort zu ${p.topic}` })
      const form = h('form', { class: 'own', onsubmit: ev => (ev.preventDefault(), antworten(p, input.value)) }, input, micKnopf(id), h('button', { type: 'submit', class: 'send', 'aria-label': 'Antwort eintragen' }, icon('i-up')))
      li.append(form)
    }
    return li
  }

  /** Wo eine Eingabe gerade steht: beim Sekretariat, wartet auf den Rundgang oder schon beantwortet. */
  function uebergabeText(m) {
    if (!m.offene.length) return 'Sekretariat hat übernommen'
    return { live: 'geht gleich ans Sekretariat', geweckt: 'Sekretariat liest gerade', aus: 'kommt beim nächsten Rundgang an' }[m.dienst.zustand]
  }

  function renderMappe(m) {
    if (!m) return
    st.mappeDirty = false
    const here = m.teile.active
    const there = m.teile.there
    const zeigen = st.filter === 'here' ? here : st.filter === 'there' ? there : [...here, ...there]
    const items = zeigen.map(p => mappePunkt(p, m, ''))
    if (items.length === 0) items.push(h('li', {}, h('p', { class: 'empty', text: st.filter === 'there' ? 'Keine Sitzung wartet auf dich.' : 'Nichts wartet auf dich. Schön.' })))
    $('decisions').replaceChildren(...items)
    const counts = { all: here.length + there.length, here: here.length, there: there.length }
    document.querySelectorAll('#seg [data-filter]').forEach(b => {
      const f = b.dataset.filter
      b.textContent = `${{ all: 'Alle', here: 'Hier', there: 'In der Sitzung' }[f]} ${counts[f]}`
      b.setAttribute('aria-pressed', f === st.filter ? 'true' : 'false')
    })
    const offenHier = m.hierOffen.length
    $('mappe-hint').textContent = offenHier + there.length === 0 ? 'Alles beantwortet' : `${zahl(offenHier, 'Frage', 'Fragen')} hier, ${zahl(there.length, 'Anliegen', 'Anliegen')} in Sitzungen`

    const rest = $('resting')
    const ruhend = m.teile.resting
    rest.hidden = ruhend.length === 0 || st.filter === 'there'
    if (!rest.hidden) {
      const kids = [h('p', {}, `${zahl(ruhend.length, 'Punkt ruht', 'Punkte ruhen')}: ${ruhend.map(p => p.topic).join(', ')}`, h('button', { type: 'button', class: 'linkbtn', 'aria-expanded': st.zeigeRuhend ? 'true' : 'false', text: st.zeigeRuhend ? 'Ausblenden' : 'Zeigen', onclick: () => ((st.zeigeRuhend = !st.zeigeRuhend), renderMappe(letztesModell)) }))]
      if (st.zeigeRuhend) kids.push(h('ul', { class: 'decisions' }, ruhend.map(p => mappePunkt(p, m, m.teile.restUntil(p) > m.today ? m.teile.restUntil(p) : ''))))
      rest.replaceChildren(...kids)
    }
  }

  // Sitzungen

  function renderSitzungen(m) {
    const rows = m.sitzungen.map(s => {
      const first = s.punkte[0]
      const text = `${S.shorten(first.anliegen || first.question, 90)}${s.punkte.length > 1 ? ` · ${zahl(s.punkte.length, 'Anliegen', 'Anliegen')}` : ''}`
      const kids = [h('span', { class: 'status' }), h('div', {}, h('strong', { text: s.title }), h('small', { text })), st.modus === 'mac' && s.href ? icon('i-out') : h('span')]
      return h('li', {}, st.modus === 'mac' && s.href ? h('button', { type: 'button', class: 'row', title: 'In der Sitzung öffnen', onclick: () => sitzungOeffnen(s.href) }, kids) : h('div', { class: 'row' }, kids))
    })
    const bote = m.r.bote
    const still = S.isBoteStill(bote, m.now)
    const boteText = bote ? `letzter Rundgang ${S.stampLabel(bote.slice(0, 10), bote.slice(11), m.today)}${still ? ', seitdem still' : ''}` : 'noch kein Rundgang vermerkt'
    rows.push(h('li', {}, h('div', { class: 'row' }, h('span', { class: `status ${still ? '' : bote ? 'run' : 'idle'}` }), h('div', {}, h('strong', { text: 'Bote' }), h('small', { text: boteText })), h('span'))))
    $('sessions').replaceChildren(...rows)
    $('s-hint').textContent = `${m.sitzungen.length === 0 ? 'Keine wartet auf dich' : `${m.sitzungen.length} ${m.sitzungen.length === 1 ? 'wartet' : 'warten'} auf dich`}, der Bote ${still ? 'ist still' : bote ? 'läuft' : 'hat sich noch nicht gemeldet'}`
    const others = m.r.platz.wartet.map(w => h('li', {}, h('strong', { text: w.wer }), h('span', { text: w.was.split(' · ')[0] }), h('em', { text: w.termin ? w.termin : w.seit ? `seit ${w.seit}` : '' })))
    $('others').replaceChildren(...(others.length ? others : [h('li', {}, h('span', { text: 'Gerade wartest du auf niemanden.' }))]))
  }

  // Meldungen

  function meldungen(m) {
    const out = []
    for (const [name, err] of Object.entries(fehlerJetzt())) {
      out.push({ cls: 'red', titel: `${QUELLNAME[name]} ${st.modus === 'mac' ? '' : 'am Mac '}nicht lesbar`, text: err, wichtig: true })
    }
    if (!m) return out
    if (S.isBoteStill(m.r.bote, m.now)) out.push({ cls: '', titel: 'Der Bote ist still', text: `Letzter Rundgang ${m.r.bote.slice(11)} Uhr, das ist über 5 Stunden her.`, wichtig: true })
    for (const e of m.eilig) out.push({ cls: 'red', titel: `Eilig: ${e.name}`, text: 'Steht ohne Datum, das Sekretariat hält es für eilig.', wichtig: true })
    if (m.ueberfaellig) out.push({ cls: 'red', titel: `${zahl(m.ueberfaellig, 'Punkt', 'Punkte')} überfällig`, text: 'Stehen links im Fristen-Strahl.' })
    if (m.neuHeute) out.push({ cls: 'run', titel: `${m.neuHeute} neu in der Mappe`, text: 'Seit heute früh dazugekommen.' })
    if (st.modus === 'web' && st.warteschlange.length) out.push({ cls: 'idle', titel: `${zahl(st.warteschlange.length, 'Eintrag wartet', 'Einträge warten')} auf die Mac-App`, text: 'Sie überträgt sie in die Antworten-Datei, sobald sie läuft.' })
    return out
  }

  function renderBell(m) {
    const list = meldungen(m)
    $('bell-dot').hidden = !list.some(x => x.wichtig)
    const pop = $('pop')
    if (pop.hidden) return
    pop.replaceChildren(h('h3', { text: 'Meldungen' }), list.length ? h('ul', {}, list.map(x => h('li', {}, h('span', { class: `status ${x.cls}` }), h('div', {}, h('strong', { text: x.titel }), h('small', { text: x.text }))))) : h('p', { class: 'empty', text: 'Nichts Besonderes.' }))
  }

  // ---------- Blätter: Verlauf und Einstellungen ----------

  st.sheet = ''

  function oeffneBlatt(name) {
    if (name === 'verlauf') name = 'gespraech'
    if (name === 'gespraech' && talkSichtbar()) {
      $('talk-input').focus()
      return
    }
    const neu = st.sheet !== name
    st.sheet = name
    if (neu) $('sheet-wrap').replaceChildren()
    renderSheet()
    const wrap = $('sheet-wrap')
    wrap.hidden = false
    const ziel = name === 'gespraech' ? wrap.querySelector('#chat-input') : wrap.querySelector('.x')
    if (ziel) ziel.focus()
  }

  function schliesseBlatt() {
    st.sheet = ''
    $('sheet-wrap').hidden = true
    $('sheet-wrap').replaceChildren()
  }

  function kopfZeile(titel, sub) {
    return h('header', {}, h('div', {}, h('h2', { text: titel }), sub ? h('p', { class: 'hint', text: sub }) : null), h('button', { type: 'button', class: 'x', 'aria-label': 'Schließen', onclick: schliesseBlatt }, icon('i-x')))
  }

  function renderSheet() {
    const wrap = $('sheet-wrap')
    if (st.sheet === 'gespraech') return renderGespraech()
    const body = einstellungenInhalt(kopfZeile)
    wrap.replaceChildren(h('div', { class: 'sheet glass', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Einstellungen' }, body))
  }

  // Gespräch: deine Eingaben und die Antworten des Sekretariats, älteste oben

  const STILL_TEXT = { Erinnerung: 'Abgehakt', Freigabe: 'Freigabe angefragt', Tagesform: 'Tagesform', Erledigt: 'Erledigt' }

  function chatZeile(z) {
    if (z.von === 'sekretariat') return h('li', { class: 'msg sek' }, h('p', { text: z.text }), h('time', { text: `${z.tag} ${z.zeit}` }))
    if (z.still || z.art === 'Tagesform' || z.art === 'Erledigt') {
      const text = z.art === 'Mappe' ? z.text.replace(/: Später \(ruht bis (.+)\)$/, ' ruht bis $1') : `${STILL_TEXT[z.art] || z.art}: ${z.text}`
      return h('li', { class: 'msg sys' }, h('span', { text: `${text} · ${z.zeit}${z.iphone ? ' · iPhone' : ''}` }))
    }
    const label = z.art === 'Mappe' ? 'Antwort aus der Mappe' : z.art === 'Notiz' ? 'Notiz' : ''
    return h('li', { class: 'msg ich' }, label ? h('small', { text: label }) : null, h('p', { text: z.text }), h('time', { text: `${z.tag} ${z.zeit}${z.iphone ? ' · iPhone' : ''}` }))
  }

  function chatStatus(m) {
    if (!m) return ''
    const z = m.dienst.zustand
    if (st.modus === 'web' && !st.spiegel) return 'Noch kein Stand vom Mac.'
    if (z === 'live') return 'Das Sekretariat hört zu und antwortet in der Regel nach wenigen Sekunden.'
    if (z === 'geweckt') return 'Das Sekretariat liest gerade.'
    return 'Das Sekretariat hört gerade nicht zu. Eingaben kommen an und werden mit dem nächsten Rundgang beantwortet (stündlich 8 bis 20 Uhr).'
  }

  function renderGespraech() {
    const wrap = $('sheet-wrap')
    const m = letztesModell
    let sheet = wrap.querySelector('.sheet.chat')
    if (!sheet) {
      const input = h('textarea', { id: 'chat-input', rows: '1', maxlength: String(MAX_TEXT), placeholder: 'Schreib oder sprich dem Sekretariat …', 'aria-label': 'Nachricht an das Sekretariat' })
      const form = h('form', { class: 'chat-form', autocomplete: 'off', onsubmit: async ev => {
        ev.preventDefault()
        if (!input.value.trim()) return
        const ok = await sendeFrage(input.value, 'frage', true)
        if (ok) setzeFeld(input, '')
        input.focus()
      } }, input, micKnopf('chat-input'), h('button', { type: 'submit', class: 'send', 'aria-label': 'Senden' }, icon('i-up')))
      sheet = h('div', { class: 'sheet glass chat', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Gespräch mit dem Sekretariat' }, kopfZeile('Gespräch', ''), h('ul', { class: 'chat-log', id: 'chat-log', 'aria-live': 'polite' }), h('p', { class: 'chat-status', id: 'chat-status' }), form)
      wrap.replaceChildren(sheet)
    }
    sheet.querySelector('header .hint') || sheet.querySelector('header div').append(h('p', { class: 'hint' }))
    sheet.querySelector('header .hint').textContent = 'Steht in „Sekretariat - Antworten.md“. Fragen, Mappe-Antworten und Notizen landen hier.'
    fuelleChat(sheet.querySelector('#chat-log'), sheet.querySelector('#chat-status'), m)
    merkeGelesen(m)
  }

  /** Verlauf und Zustand in ein Gespräch schreiben (Blatt oder Spalte rechts). */
  function fuelleChat(log, status, m) {
    const unten = log.scrollHeight - log.scrollTop - log.clientHeight < 40
    const zeilen = (m ? m.gespraech : []).slice(-60)
    const items = zeilen.map(chatZeile)
    for (const w of st.modus === 'web' ? [...st.warteschlange].reverse() : []) {
      const text = w.thema ? `${w.thema}: ${w.text || 'Später'}` : w.text || w.titel || FORMEN[w.form] || ''
      items.push(h('li', { class: 'msg ich pending' }, h('small', { text: `${ART_WARTE[w.art] || 'Eintrag'} · wartet auf die Mac-App` }), h('p', { text })))
    }
    if (m && m.offene.length && m.dienst.zustand !== 'aus') items.push(h('li', { class: 'msg sek tippt', 'aria-label': 'Das Sekretariat schreibt' }, h('span', { class: 'dots' }, h('i'), h('i'), h('i'))))
    if (items.length === 0) items.push(h('li', { class: 'msg sys' }, h('span', { text: 'Noch nichts geschrieben. Frag zum Beispiel: Was liegt morgen an?' })))
    const neu = items.map(x => x.outerHTML).join('')
    if (neu !== log.dataset.inhalt) {
      log.replaceChildren(...items)
      log.dataset.inhalt = neu
      if (unten || !log.dataset.da) log.scrollTop = log.scrollHeight
    }
    log.dataset.da = '1'
    status.textContent = chatStatus(m)
    status.dataset.z = m ? m.dienst.zustand : ''
  }

  /** Breites Fenster: Das Gespräch steht dauernd rechts. */
  const talkSichtbar = () => getComputedStyle($('talk')).display !== 'none'

  function renderTalk(m) {
    if (!talkSichtbar()) return
    const z = m ? m.dienst.zustand : st.modus === 'start' ? 'start' : 'aus'
    $('talk-orb').dataset.z = z
    $('talk-sub').textContent = { live: 'hört zu, antwortet in Sekunden', geweckt: 'liest gerade', aus: 'hört gerade nicht zu', start: 'lädt …' }[z] || ''
    fuelleChat($('talk-log'), $('talk-status'), m)
    merkeGelesen(m)
  }

  /** Neueste Antwort des Sekretariats als Schlüssel, damit der Punkt am Gespräch-Knopf stimmt. */
  const antwortSchluessel = z => (z ? `${z.tag} ${z.zeit} ${S.hashOf(z.text)}` : '')
  const letzteAntwortOf = m => (m ? [...m.gespraech].reverse().find(z => z.von === 'sekretariat') || null : null)

  function merkeGelesen(m) {
    const k = antwortSchluessel(letzteAntwortOf(m))
    if (k && k !== st.gelesen) {
      st.gelesen = k
      store.set('gelesen', k)
    }
    document.querySelectorAll('[data-sheet="gespraech"]').forEach(b => b.classList.remove('neu'))
  }

  /** Punkt am Gespräch-Knopf und ein kurzer Hinweis, sobald eine neue Antwort da ist. */
  function gespraechPunkt(m) {
    if (!m) return
    const z = letzteAntwortOf(m)
    const k = antwortSchluessel(z)
    if (st.sheet === 'gespraech' || talkSichtbar()) {
      st.letzteAntwort = k
      return
    }
    const ungelesen = !!k && k !== st.gelesen
    document.querySelectorAll('[data-sheet="gespraech"]').forEach(b => b.classList.toggle('neu', ungelesen))
    if (st.letzteAntwort === null) {
      st.letzteAntwort = k
      return
    }
    if (k && k !== st.letzteAntwort) {
      st.letzteAntwort = k
      if (ungelesen) toast(`Sekretariat: ${S.shorten(z.text, 90)}`, { ms: 9000, action: { label: 'Öffnen', fn: () => oeffneBlatt('gespraech') } })
    }
  }

  function rechtChip(state) {
    const t = { granted: ['erlaubt', 'ok'], prompt: ['noch nicht gefragt', ''], denied: ['abgelehnt', 'red'], unavailable: ['nicht verfügbar', ''] }[state] || ['unbekannt', '']
    return h('span', { class: `chip ${t[1]}`, text: t[0] })
  }

  function einstellungenInhalt(kopf) {
    const out = [kopf('Einstellungen', st.modus === 'mac' ? 'Was die Mac-App darf und woher sie liest.' : 'Diese Ansicht zeigt den Spiegel der Mac-App.')]
    const prefs = []
    if (st.modus === 'mac') {
      const r = st.rechte
      const req = name => h('button', { type: 'button', class: 'btn-soft', onclick: () => st.desktop.permissions.request([name]).then(pruefeRechte).catch(e => toast(fehlerText(e))) }, 'Erlauben')
      prefs.push(
        h('li', {}, h('div', {}, h('strong', { text: 'Dateien' }), h('p', { text: 'Liest Rücksprache, Wiedervorlage, Arbeitsplatz und was der Dienst des Sekretariats liefert. Schreibt nur neue Zeilen in die Antworten-Datei.' })), h('div', { class: 'acts' }, rechtChip(r['full-access']), r['full-access'] === 'prompt' ? req('full-access') : null)),
        dienstZeile(),
        kalenderZeile(),
        h('li', {}, h('div', {}, h('strong', { text: 'Menüleiste' }), h('p', { text: 'Zeigt oben rechts die Zahl der offenen Punkte in der Mappe, ohne Inhalte.' })), h('div', { class: 'acts' }, rechtChip(r['menu-bar']), r['menu-bar'] === 'prompt' ? req('menu-bar') : null, r['menu-bar'] === 'granted' ? h('button', { type: 'button', class: 'btn-soft', onclick: () => { store.set('tray', !trayAn()); st.trayKey = ''; if (letztesModell) macAussen(letztesModell); renderSheet() } }, trayAn() ? 'Ausblenden' : 'Zeigen') : null)),
        h('li', {}, h('div', {}, h('strong', { text: 'Mitteilungen' }), h('p', { text: `Nur für Fristen am selben Tag, höchstens 2 am Tag, nie zwischen 21 und 8 Uhr. Der Text nennt keine Inhalte. Heute gemeldet: ${mitteilungLog().count} von 2.` })), h('div', { class: 'acts' }, rechtChip(r.notifications), r.notifications === 'prompt' ? req('notifications') : null)),
        h('li', {}, h('div', {}, h('strong', { text: 'iPhone-Spiegel' }), h('p', { text: st.db && st.uid ? `Die App legt ihren Stand privat in die Datenbank dieses Artefakts. Am iPhone erscheint er, und Antworten von dort trägt die App hier ein.${st.spiegelZuletzt ? ` Zuletzt gespiegelt: ${S.stampLabel(S.todayOf(st.spiegelZuletzt), S.timeOf(st.spiegelZuletzt), heuteTag())}.` : ''}` : 'Gerade nicht verfügbar: Die Datenbank des Artefakts ist in diesem Fenster nicht erreichbar.' })), h('div', { class: 'acts' }, h('span', { class: `chip ${st.db && st.uid ? 'ok' : ''}`, text: st.db && st.uid ? 'aktiv' : 'aus' }))),
      )
      out.push(h('ul', { class: 'prefs' }, prefs))
      const dateien = Object.entries(st.quellen).map(([name, q]) => h('li', {}, h('code', { text: name === 'reminders' ? 'Erinnerungen (vom Dienst)' : DATEI[name].split('/').pop() }), h('span', { class: q.error ? 'bad' : '', text: q.error ? q.error : q.readAt ? `Stand ${S.timeOf(q.readAt)}` : name === 'antworten' ? 'noch leer' : '–' })))
      const kq = st.lz.kalender
      dateien.push(h('li', {}, h('code', { text: 'Kalender (vom Dienst)' }), h('span', { class: st.kalFehler ? 'bad' : '', text: st.kalFehler || (kq.mtime ? `Stand ${S.timeOf(kq.mtime)}` : '–') })))
      out.push(h('ul', { class: 'files' }, dateien))
      out.push(h('div', { class: 'acts' }, h('button', { type: 'button', class: 'btn-soft', onclick: () => st.desktop.permissions.manage().then(pruefeRechte).catch(() => toast('Die Berechtigungen öffnen sich nur nach einem Klick im Fenster.')) }, icon('i-sliders'), 'Berechtigungen verwalten')))
    } else {
      prefs.push(
        h('li', {}, h('div', {}, h('strong', { text: 'Mac-App' }), h('p', { text: st.installState === 'installed' ? 'Auf diesem Computer installiert.' : st.installState === 'available' ? 'Hier installierbar: Sie liest die Dateien live und trägt Antworten ein.' : 'Installieren geht in der Claude-App am Mac.' })), h('div', { class: 'acts' }, st.installState === 'available' ? h('button', { type: 'button', class: 'btn-soft', onclick: installieren }, 'Installieren') : h('span', { class: 'chip', text: st.installState === 'installed' ? 'installiert' : 'am Mac' }))),
        h('li', {}, h('div', {}, h('strong', { text: 'Spiegel vom Mac' }), h('p', { text: st.spiegel ? `Letzte Änderung ${S.stampLabel(S.todayOf(st.spiegel.geaendert), S.timeOf(st.spiegel.geaendert), heuteTag())}. Antworten von hier gehen in eine Warteschlange, die Mac-App trägt sie in die Antworten-Datei ein.` : 'Noch kein Stand gespiegelt.' })), h('div', { class: 'acts' }, h('span', { class: `chip ${st.spiegel ? 'ok' : ''}`, text: st.spiegel ? 'verbunden' : 'leer' }))),
      )
      out.push(h('ul', { class: 'prefs' }, prefs))
    }
    out.push(h('p', { class: 'fine', text: 'Kontodaten zeigt die App nie, Beträge streicht sie aus allen Texten. Vom Kalender kommen nur iCloud, „On My Mac“ und abonnierte Kalender wie Feiertage, nie gesperrte Kalender oder Google. Erinnerungen nur aus den Listen des Sekretariats.' }))
    return out
  }

  function dienstZeile() {
    const z = dienstJetzt()
    const chip = { live: ['hört zu', 'ok'], geweckt: ['liest gerade', 'ok'], aus: ['aus', 'red'] }[z.zustand]
    const text = 'Läuft im Hintergrund der Sitzung „Sekretariat“. Er weckt sie, sobald du hier etwas eingibst, liefert jede Minute Erinnerungen und Termine und hakt Erinnerungen auf deinen Klick ab.'
    return h('li', {}, h('div', {}, h('strong', { text: 'Dienst des Sekretariats' }), h('p', { text: z.puls ? `${text} Letzter Puls ${S.timeOf(z.puls)}.` : text })), h('div', { class: 'acts' }, h('span', { class: `chip ${chip[1]}`, text: chip[0] }), z.zustand === 'aus' && st.modus === 'mac' ? h('button', { type: 'button', class: 'btn-soft', onclick: () => sitzungOeffnen(SEKRETARIAT_SITZUNG) }, 'Sekretariat öffnen') : null))
  }

  function kalenderZeile() {
    const k = kalJetzt()
    const chip = { voll: ['freigegeben', 'ok'], 'nur-schreiben': ['nur Eintragen', ''], keiner: ['abgelehnt', 'red'], offen: ['noch nicht gefragt', ''] }[k.zugriff] || ['unbekannt', '']
    const text = k.zugriff === 'voll' ? `Liest ${k.kalender.length ? k.kalender.join(', ') : 'deine Kalender'}, 14 Tage im Voraus.` : k.zugriff === 'keiner' ? 'macOS hat den Lesezugriff abgelehnt. Erlauben kannst du ihn unter System Settings › Privacy & Security › Calendars.' : 'Das Sekretariat darf Termine bisher nur eintragen, nicht lesen. Ein Klick, dann fragt macOS einmal nach.'
    const knopf = st.modus === 'mac' && k.zugriff !== 'voll' && k.zugriff !== 'keiner' && dienstJetzt().zustand !== 'aus' ? h('button', { type: 'button', class: 'btn-soft', onclick: kalenderFreigeben }, 'Freigeben') : null
    return h('li', {}, h('div', {}, h('strong', { text: 'Kalender' }), h('p', { text })), h('div', { class: 'acts' }, h('span', { class: `chip ${chip[1]}`, text: chip[0] }), knopf))
  }

  // ---------- Mac: Menüleiste, Dock, Mitteilungen, Menü ----------

  const trayAn = () => store.get('tray', true) !== false
  const mitteilungLog = () => {
    const l = store.get('mitteilung', null)
    return l && l.date === heuteTag() ? l : { date: heuteTag(), count: 0, keys: [] }
  }

  function macAussen(m) {
    const d = st.desktop
    const n = m.wartet
    d.app.dock.setBadge(n ? String(n) : '').catch(() => {})
    if (st.rechte['menu-bar'] === 'granted') {
      if (!trayAn()) {
        if (st.trayKey !== 'aus') d.tray.remove().catch(() => {})
        st.trayKey = 'aus'
      } else {
        const naechste = m.naechste ? `Nächste Frist: ${naechsteText(m.naechste, m.today)}` : 'Keine Frist in Sicht'
        const zustand = { live: 'Sekretariat hört zu', geweckt: 'Sekretariat liest gerade', aus: 'Sekretariat hört nicht zu' }[m.dienst.zustand]
        const key = `${n}|${naechste}|${zustand}`
        if (key !== st.trayKey) {
          st.trayKey = key
          d.tray
            .set({
              icon: trayIcon(),
              title: String(n),
              toolTip: n === 0 ? 'Die Mappe ist leer' : `${zahl(n, 'Punkt', 'Punkte')} in der Mappe`,
              menu: [
                { label: n === 0 ? 'Mappe leer' : `Mappe: ${n} offen`, enabled: false },
                { label: naechste, enabled: false },
                { label: zustand, enabled: false },
                { type: 'separator' },
                { label: 'Sekretariat öffnen', click: () => d.window.show().catch(() => {}) },
                { label: 'Gespräch', click: () => { d.window.show().catch(() => {}); oeffneBlatt('gespraech') } },
                { label: 'Lage holen', click: () => lageHolen() },
              ],
            })
            .catch(() => (st.trayKey = ''))
        }
      }
    }
    if (st.rechte.notifications === 'granted' && !document.hasFocus()) {
      const r = S.mitteilungFuer(m.punkte, m.now, mitteilungLog())
      if (r) {
        store.set('mitteilung', r.log)
        d.notification.show({ body: r.body }).catch(() => {})
      }
    }
  }

  function setzeMenue() {
    const d = st.desktop
    const nav = hash => () => {
      d.window.show().catch(() => {})
      navWahl = `#${hash}`
      location.hash = hash
      markNav(navWahl)
    }
    d.Menu.setApplicationMenu([
      {
        label: 'Sekretariat',
        submenu: [
          { label: 'Lage holen', accelerator: 'CmdOrCtrl+R', click: () => lageHolen() },
          { label: 'Frage stellen', accelerator: 'CmdOrCtrl+K', click: () => askFokus('frage') },
          { label: 'Notiz', accelerator: 'CmdOrCtrl+N', click: () => askFokus('notiz') },
          { type: 'separator' },
          { label: 'Gespräch', accelerator: 'CmdOrCtrl+J', click: () => { d.window.show().catch(() => {}); oeffneBlatt('gespraech') } },
          { label: 'Einstellungen …', accelerator: 'CmdOrCtrl+,', click: () => { d.window.show().catch(() => {}); oeffneBlatt('einstellungen') } },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'Ansicht',
        submenu: [
          { label: 'Heute', accelerator: 'CmdOrCtrl+1', click: nav('heute') },
          { label: 'Mappe', accelerator: 'CmdOrCtrl+2', click: nav('mappe') },
          { label: 'Fristen', accelerator: 'CmdOrCtrl+3', click: nav('fristen') },
          { label: 'Sitzungen', accelerator: 'CmdOrCtrl+4', click: nav('sitzungen') },
        ],
      },
      { role: 'windowMenu' },
    ]).catch(() => {})
  }

  // ---------- Symbole zeichnen ----------

  function rund(x, a, b, w, hgt, r) {
    x.beginPath()
    x.moveTo(a + r, b)
    x.arcTo(a + w, b, a + w, b + hgt, r)
    x.arcTo(a + w, b + hgt, a, b + hgt, r)
    x.arcTo(a, b + hgt, a, b, r)
    x.arcTo(a, b, a + w, b, r)
    x.closePath()
  }

  function ordnerPfad(x, a, b, w, hgt, r) {
    const tab = w * 0.38
    x.beginPath()
    x.moveTo(a + r, b)
    x.lineTo(a + tab - r * 0.6, b)
    x.quadraticCurveTo(a + tab, b, a + tab + r * 0.8, b + hgt * 0.12)
    x.lineTo(a + w - r, b + hgt * 0.12)
    x.arcTo(a + w, b + hgt * 0.12, a + w, b + hgt, r)
    x.arcTo(a + w, b + hgt, a, b + hgt, r)
    x.arcTo(a, b + hgt, a, b, r)
    x.arcTo(a, b, a + w, b, r)
    x.closePath()
  }

  function dockIcon() {
    const size = 256
    const c = document.createElement('canvas')
    c.width = c.height = size
    const x = c.getContext('2d')
    const s = size / 256
    rund(x, 20 * s, 20 * s, 216 * s, 216 * s, 50 * s)
    x.save()
    x.clip()
    const g = x.createLinearGradient(0, 0, size, size)
    g.addColorStop(0, '#efe1c8')
    g.addColorStop(0.5, '#c79a6c')
    g.addColorStop(1, '#6a462d')
    x.fillStyle = g
    x.fillRect(0, 0, size, size)
    x.globalAlpha = 0.28
    x.fillStyle = '#6c4426'
    for (let i = 0; i < 9; i++) x.fillRect(20 * s + i * 26 * s, 20 * s, 21 * s, 58 * s)
    x.globalAlpha = 1
    const l = x.createRadialGradient(200 * s, 45 * s, 5 * s, 200 * s, 45 * s, 150 * s)
    l.addColorStop(0, 'rgba(255,244,222,.85)')
    l.addColorStop(1, 'rgba(255,244,222,0)')
    x.fillStyle = l
    x.fillRect(0, 0, size, size)
    x.shadowColor = 'rgba(64,40,22,.35)'
    x.shadowBlur = 15 * s
    x.shadowOffsetY = 6 * s
    ordnerPfad(x, 70 * s, 78 * s, 116 * s, 102 * s, 16 * s)
    x.fillStyle = 'rgba(255,251,246,.62)'
    x.fill()
    x.shadowColor = 'transparent'
    x.lineWidth = 3 * s
    x.strokeStyle = 'rgba(255,255,255,.9)'
    x.stroke()
    rund(x, 88 * s, 140 * s, 80 * s, 18 * s, 9 * s)
    x.fillStyle = '#201a15'
    x.fill()
    const cx = 168 * s
    const cy = 102 * s
    const cg = x.createConicGradient ? x.createConicGradient(3.5, cx, cy) : null
    if (cg) {
      cg.addColorStop(0, '#1f9e8a')
      cg.addColorStop(0.35, '#d45f25')
      cg.addColorStop(0.7, '#e3ab45')
      cg.addColorStop(1, '#1f9e8a')
      x.fillStyle = cg
    } else x.fillStyle = '#1f9e8a'
    x.beginPath()
    x.arc(cx, cy, 19 * s, 0, Math.PI * 2)
    x.fill()
    x.fillStyle = 'rgba(255,255,255,.75)'
    x.beginPath()
    x.arc(cx - 6 * s, cy - 6 * s, 5 * s, 0, Math.PI * 2)
    x.fill()
    x.restore()
    return c.toDataURL('image/png')
  }

  let trayCache = ''
  function trayIcon() {
    if (trayCache) return trayCache
    const c = document.createElement('canvas')
    c.width = c.height = 36
    const x = c.getContext('2d')
    ordnerPfad(x, 3, 7, 30, 23, 4)
    x.fillStyle = '#000'
    x.fill()
    x.globalCompositeOperation = 'destination-out'
    rund(x, 9, 20, 18, 4, 2)
    x.fill()
    trayCache = c.toDataURL('image/png')
    return trayCache
  }

  // ---------- Spiegel (Mac schreibt, iPhone liest) ----------

  let spiegelTimer = null
  let spiegelKette = Promise.resolve()

  function spiegelInhalt(m) {
    const cutoff = S.addDays(m.today, -14)
    return {
      v: 1,
      roh: {
        reminders: m.r.reminders.filter(r => !r.isDone || r.doneOn >= cutoff),
        mappe: m.r.mappe,
        bote: m.r.bote,
        rows: m.r.rows,
        platz: m.r.platz,
        planStand: m.r.planStand,
        antworten: (m.r.antworten || []).slice(0, 40),
        kal: { zugriff: m.kal.zugriff, kalender: m.kal.kalender, termine: m.kal.termine.filter(t => t.start.slice(0, 10) >= m.today && t.start.slice(0, 10) <= S.addDays(m.today, 14)) },
        readAt: 0,
      },
      dienst: { zustand: m.dienst.zustand, seit: m.dienst.zustand === 'aus' ? 0 : Math.floor(m.dienst.puls / 600000) * 600000 },
      lebt: Math.floor(jetzt() / 300000) * 300000,
      merk: st.merk,
      sent: S.pruneSent(st.sent, m.r.mappe),
      form: st.form && st.form.date === m.today ? st.form : null,
      fehler: fehlerJetzt(),
    }
  }

  const QUELLNAME = { reminders: 'Erinnerungen', ruecksprache: 'Rücksprache', wiedervorlage: 'Wiedervorlage', arbeitsplatz: 'Arbeitsplatz', antworten: 'Antworten', kalender: 'Kalender' }

  /** Lesefehler: am Mac die eigenen, sonst die gespiegelten. */
  function fehlerJetzt() {
    if (st.modus === 'mac') {
      const f = Object.fromEntries(Object.entries(st.quellen).filter(([, q]) => q.error).map(([name, q]) => [name, q.error]))
      if (st.kalFehler) f.kalender = st.kalFehler
      // Ohne Dienst ist das Fehlen der Erinnerungen kein eigener Fehler, das sagt das Banner
      if (f.reminders && /noch nichts geliefert/.test(f.reminders)) delete f.reminders
      return f
    }
    return (st.spiegel && st.spiegel.fehler) || {}
  }

  function spiegeln(m, sofort) {
    if (!st.db || !st.uid || st.rechte['full-access'] !== 'granted') return
    clearTimeout(spiegelTimer)
    spiegelTimer = setTimeout(
      () => {
        const inhalt = spiegelInhalt(letztesModell || m)
        const json = JSON.stringify(inhalt)
        const hash = S.hashOf(json)
        if (hash === st.spiegelHash) return
        spiegelKette = spiegelKette
          .then(() => st.db.doc(`data/users/${st.uid}/stand`).set({ ...inhalt, geaendert: jetzt() }))
          .then(() => {
            st.spiegelHash = hash
            st.spiegelZuletzt = jetzt()
            store.set('spiegelHash', hash)
            store.set('spiegelZuletzt', st.spiegelZuletzt)
          })
          .catch(e => (st.spiegelFehler = fehlerText(e)))
      },
      sofort ? 400 : 2500,
    )
  }

  /** Mac: Einträge vom iPhone in die Antworten-Datei übertragen. */
  function hoereEingang() {
    const col = st.db.doc(`data/users/${st.uid}/eingang`).collection('zeilen')
    let laeuft = false
    let nochmal = false
    let letzte = []
    const abarbeiten = async () => {
      if (laeuft) return (nochmal = true)
      laeuft = true
      const r = st.quellen.reminders
      const bereit = st.quellen.ruecksprache.readAt > 0 && !st.quellen.ruecksprache.error && (r.readAt > 0 || !!r.error || st.lz.erinnerungen.readAt > 0)
      for (const doc of bereit ? letzte : []) {
        if (st.uebertragen.includes(doc.id)) {
          await col.doc(doc.id).delete().catch(() => {})
          continue
        }
        const d = doc.data() || {}
        try {
          await uebertrage(d)
          st.uebertragen = [...st.uebertragen, doc.id].slice(-300)
          store.set('uebertragen', st.uebertragen)
          await col.doc(doc.id).delete().catch(() => {})
        } catch (e) {
          // Nur Ungültiges oder Veraltetes fällt weg; was gerade nicht geht, bleibt liegen
          if (e && e.warten) continue
          if (!e || !e.ungueltig) break
          st.uebertragen = [...st.uebertragen, doc.id].slice(-300)
          store.set('uebertragen', st.uebertragen)
          await col.doc(doc.id).delete().catch(() => {})
          toast(`Ein Eintrag vom iPhone ließ sich nicht übertragen: ${fehlerText(e)}`)
        }
      }
      laeuft = false
      renderAll(true)
      if (nochmal) {
        nochmal = false
        abarbeiten()
      }
    }
    col.onSnapshot(
      snap => {
        letzte = [...snap.docs].sort((a, b) => ((a.data() || {}).at || 0) - ((b.data() || {}).at || 0))
        if (st.rechte['full-access'] === 'granted') abarbeiten()
      },
      () => {},
    )
  }

  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')
  const ungueltig = msg => Object.assign(new Error(msg), { ungueltig: true })

  async function uebertrage(d) {
    const at = typeof d.at === 'number' && d.at > 0 ? Math.min(d.at, jetzt()) : jetzt()
    const today = heuteTag()
    const art = str(d.art, 20)
    const r = roh()
    if (art === 'mappe' || art === 'spaeter') {
      const thema = str(d.thema, 120)
      const p = r && r.mappe.find(x => x.topic === thema)
      if (!p) throw ungueltig(`„${thema}“ steht nicht mehr in der Mappe`)
      if (art === 'mappe') {
        const text = S.cleanAnswer(str(d.text, MAX_TEXT))
        if (!text) throw ungueltig('leere Antwort')
        await schreibe(ART.mappe, `${thema}: ${text}`, 'iPhone', at)
        st.sent[thema] = { text, at, line: p.line }
        store.set('sent', st.sent)
      } else {
        const bis = S.addDays(today, 3)
        await schreibe(ART.mappe, `${thema}: Später (ruht bis ${S.shortDate(bis)})`, 'iPhone', at)
        st.merk.spaeter[thema] = bis
        store.set('merk', st.merk)
      }
    } else if (art === 'tagesform') {
      const form = str(d.form, 10)
      if (!FORMEN[form]) throw ungueltig('unbekannte Tagesform')
      st.form = { date: S.todayOf(at), form }
      store.set('form', st.form)
      await schreibe(ART.tagesform, FORMEN[form], 'iPhone', at)
    } else if (art === 'frage' || art === 'notiz') {
      const text = S.cleanAnswer(str(d.text, MAX_TEXT))
      if (!text) throw ungueltig('leerer Text')
      await schreibe(ART[art], text, 'iPhone', at)
    } else if (art === 'erledigt') {
      const id = str(d.id, 80)
      if (!st.quellen.reminders.readAt) throw Object.assign(new Error('Erinnerungen gerade nicht lesbar'), { warten: true })
      if (!(st.quellen.reminders.value || []).some(r => r.id === id && !r.isDone)) throw ungueltig('Die Erinnerung ist schon erledigt oder weg')
      await erinnerungErledigt(id, 'iPhone', at)
    } else if (art === 'erledigt-frist' || art === 'erledigt-plan') {
      const titel = S.cleanAnswer(str(d.titel, 200))
      if (art === 'erledigt-frist') st.merk.erledigt[str(d.id, 40)] = today
      else st.merk.planErledigt[str(d.key, 120)] = today
      store.set('merk', st.merk)
      await schreibe(ART.erledigt, titel || 'Punkt', 'iPhone', at)
    } else throw ungueltig('unbekannte Art')
  }

  /** Web: Spiegel und Warteschlange lesen. */
  function hoereSpiegel() {
    const zeit = setTimeout(() => {
      if (!st.spiegelGeladen) {
        st.spiegelGeladen = true
        st.spiegelFehler = 'Der Spiegel antwortet gerade nicht.'
        renderAll()
      }
    }, 10000)
    st.db.doc(`data/users/${st.uid}/stand`).onSnapshot(
      snap => {
        if (!snap.metadata.fromCache) clearTimeout(zeit)
        st.spiegelGeladen = st.spiegelGeladen || !snap.metadata.fromCache
        st.spiegelFehler = ''
        st.spiegel = snap.exists ? gueltigerSpiegel(snap.data()) : null
        aufraeumenLokal()
        renderAll()
      },
      e => {
        clearTimeout(zeit)
        st.spiegelGeladen = true
        st.spiegelFehler = e && e.code === 'revoked' ? 'Kein Zugriff mehr.' : 'Der Spiegel ist gerade nicht erreichbar.'
        renderAll()
      },
    )
    st.db
      .doc(`data/users/${st.uid}/eingang`)
      .collection('zeilen')
      .onSnapshot(
        snap => {
          st.warteschlange = snap.docs.map(d => d.data() || {}).sort((a, b) => (b.at || 0) - (a.at || 0))
          renderAll()
        },
        () => {},
      )
  }

  function gueltigerSpiegel(d) {
    if (!d || d.v !== 1 || !d.roh || !Array.isArray(d.roh.mappe) || !Array.isArray(d.roh.reminders) || !Array.isArray(d.roh.rows)) return null
    const roh = d.roh
    return {
      geaendert: typeof d.geaendert === 'number' ? d.geaendert : 0,
      roh: {
        reminders: roh.reminders.filter(r => r && typeof r.id === 'string' && typeof r.title === 'string' && S.ERLAUBTE_LISTEN.includes(r.list) && !S.istKontodaten(r.title)),
        mappe: roh.mappe.filter(p => p && typeof p.topic === 'string' && typeof p.line === 'string' && !S.istKontodaten(p.line)),
        bote: typeof roh.bote === 'string' ? roh.bote : '',
        rows: roh.rows.filter(x => x && typeof x.key === 'string' && typeof x.text === 'string'),
        platz: roh.platz && typeof roh.platz === 'object' ? { ...S.EMPTY_PLATZ, ...roh.platz } : S.EMPTY_PLATZ,
        planStand: typeof roh.planStand === 'number' ? roh.planStand : 0,
        antworten: Array.isArray(roh.antworten) ? roh.antworten.filter(x => typeof x === 'string').slice(0, 40) : [],
        kal: S.parseKalender(JSON.stringify(roh.kal || {})),
        readAt: 0,
      },
      dienst: d.dienst && ['live', 'geweckt', 'aus'].includes(d.dienst.zustand) ? { zustand: d.dienst.zustand, seit: typeof d.dienst.seit === 'number' ? d.dienst.seit : 0 } : null,
      lebt: typeof d.lebt === 'number' ? d.lebt : 0,
      merk: d.merk || {},
      sent: d.sent && typeof d.sent === 'object' ? d.sent : {},
      form: d.form || null,
      fehler: d.fehler && typeof d.fehler === 'object' ? Object.fromEntries(Object.entries(d.fehler).filter(([k, v]) => QUELLNAME[k] && typeof v === 'string').map(([k, v]) => [k, v.slice(0, 120)])) : {},
    }
  }

  function aufraeumenLokal() {
    if (!st.spiegel) return
    const mappe = st.spiegel.roh.mappe
    const sent = st.lokal.sent || {}
    for (const [topic, s] of Object.entries(sent)) {
      const p = mappe.find(x => x.topic === topic)
      if (!p || p.line !== s.line || (st.spiegel.sent[topic] && st.spiegel.sent[topic].at >= s.at - 60000)) delete sent[topic]
    }
    const today = heuteTag()
    st.lokal.spaeter = Object.fromEntries(Object.entries(st.lokal.spaeter || {}).filter(([t, d]) => d > today && !((st.spiegel.merk.spaeter || {})[t] >= d)))
    if (st.lokal.form && st.spiegel.form && st.spiegel.form.date === st.lokal.form.date && st.spiegel.form.form === st.lokal.form.form) st.lokal.form = null
    lokalSpeichern()
  }

  // ---------- Start ----------

  async function pruefeRechte() {
    try {
      st.rechte = await st.desktop.permissions.state()
    } catch (e) {
      st.rechte = {}
    }
    if (st.rechte['full-access'] === 'granted' && !st.geladen) {
      st.geladen = true
      starteTakt()
      await ladeAlles()
      if (st.db && st.uid) hoereEingang()
    } else renderAll(true)
    if (st.sheet) renderSheet()
  }

  async function einrichten() {
    try {
      await st.desktop.permissions.request(['full-access', 'menu-bar', 'notifications'])
    } catch (e) {
      toast(`Das hat nicht geklappt: ${fehlerText(e)}`)
    }
    await pruefeRechte()
  }

  async function installieren() {
    try {
      const r = await st.desktop.install.request()
      if (r === 'installed') toast('Die Claude-App installiert „Sekretariat“ als eigenes Programm.')
      else if (r === 'cancelled') toast('Abgebrochen.')
      else toast('Installieren geht hier gerade nicht.')
      st.installState = await st.desktop.install.state().catch(() => st.installState)
    } catch (e) {
      toast(`Installieren hat nicht geklappt: ${fehlerText(e)}`)
    }
    renderAll()
  }

  let dienstVorher = ''
  function starteTakt() {
    let laeuft = false
    setInterval(async () => {
      if (laeuft) return
      laeuft = true
      try {
        const [a, b] = await Promise.all([ladeDateien(), ladeDienst()])
        const z = dienstJetzt().zustand
        if (a || b || z !== dienstVorher) {
          dienstVorher = z
          renderAll()
        }
      } finally {
        laeuft = false
      }
    }, DATEI_TAKT_MS)
    const fokus = () => {
      if (document.visibilityState !== 'visible' || jetzt() - st.lastFocusLoad < 30000) return
      st.lastFocusLoad = jetzt()
      ladeAlles()
    }
    window.addEventListener('focus', fokus)
    document.addEventListener('visibilitychange', fokus)
  }

  async function startMac(d) {
    st.modus = 'mac'
    document.documentElement.classList.add('is-app')
    d.app.dock.setIcon(dockIcon()).catch(() => {})
    d.window.setOptions(FENSTER).catch(() => {})
    if (!store.get('platziert', false)) {
      d.window
        .place({ anchor: 'center', width: 1320, height: 900 })
        .then(() => store.set('platziert', true))
        .catch(() => {})
    }
    setzeMenue()
    st.spiegelHash = store.get('spiegelHash', '')
    await verbindeDb()
    renderAll()
    await pruefeRechte()
    // Ohne Zugriff (Rechte noch nicht bekannt): später noch einmal nachsehen
    if (st.rechte['full-access'] === 'unavailable') setTimeout(pruefeRechte, 4000)
  }

  async function verbindeDb() {
    try {
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')])
      st.db = db
      st.uid = user ? await user.id() : null
    } catch (e) {
      st.db = null
      st.uid = null
    }
  }

  async function startWeb(d) {
    st.modus = 'web'
    st.desktop = d
    if (d && d.install) {
      st.installState = await d.install.state().catch(() => 'unavailable')
    }
    if (window.claude) await verbindeDb()
    if (st.db && st.uid) hoereSpiegel()
    else st.spiegelGeladen = true
    renderAll()
  }

  async function start() {
    renderAll()
    verbindeDiktat()
    let d = null
    try {
      d = window.claude ? await window.claude.use('desktop') : null
    } catch (e) {
      d = null
    }
    if (d && d.fs) {
      st.desktop = d
      await startMac(d)
    } else await startWeb(d)
    setInterval(() => renderAll(), st.modus === 'mac' ? 15000 : 30000)
  }

  // ---------- Bedienung ----------

  function markNav(hash) {
    document.querySelectorAll('.dock a, .rail a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === hash))
  }

  /** Markiert beim Scrollen die Zeile, die oben steht; in einer Zeile mit zwei Karten bleibt die zuletzt gewählte. */
  const SPY = ['heute', 'fristen', 'mappe', 'sitzungen']
  let navWahl = '#heute'
  let spyFrame = 0
  function spy() {
    spyFrame = 0
    const lim = innerHeight * 0.45
    const tops = SPY.map(id => [`#${id}`, $(id).getBoundingClientRect().top])
    let rowTop = null
    for (const [, t] of tops) if (t < lim && (rowTop === null || t > rowTop)) rowTop = t
    if (rowTop === null) rowTop = Math.min(...tops.map(x => x[1]))
    const row = tops.filter(([, t]) => Math.abs(t - rowTop) < 8).map(([hash]) => hash)
    markNav(row.includes(navWahl) ? navWahl : row[0])
  }

  function askFokus(mode) {
    st.askMode = mode
    const input = $('ask-input')
    const chip = $('ask-mode')
    chip.hidden = mode !== 'notiz'
    input.placeholder = mode === 'notiz' ? 'Notiz für das Sekretariat …' : dienstJetzt().zustand === 'aus' ? 'Frag das Sekretariat, z. B. „Was liegt morgen an?“' : 'Frag das Sekretariat, es antwortet gleich hier'
    input.setAttribute('aria-label', mode === 'notiz' ? 'Notiz an das Sekretariat' : 'Frage an das Sekretariat')
    if (st.desktop && st.desktop.window && st.modus === 'mac') st.desktop.window.show().catch(() => {})
    input.focus()
  }

  async function lageHolen() {
    const btn = $('lage')
    btn.classList.add('busy')
    if (st.modus === 'mac' && st.rechte['full-access'] === 'granted') {
      Object.values(st.quellen).forEach(q => (q.mtime = 0))
      Object.values(st.lz).forEach(q => (q.mtime = 0))
      await ladeAlles()
    }
    btn.classList.remove('busy')
    const m = letztesModell
    if (!m) return toast('Noch kein Stand da.')
    const teile = [`${zahl(m.wartet, 'Punkt', 'Punkte')} in der Mappe`, `${zahl(m.plan.length, 'Punkt', 'Punkte')} im Plan für ${m.ziel === m.today ? 'heute' : S.tagName(m.ziel)}`]
    if (m.ueberfaellig) teile.push(`${m.ueberfaellig} überfällig`)
    teile.push(m.naechste ? `nächste Frist ${naechsteText(m.naechste, m.today)}` : 'keine Frist in Sicht')
    toast(`Lage: ${teile.join(', ')}.`, { ms: 6000 })
  }

  function verdrahten() {
    document.querySelectorAll('[data-form]').forEach(b => b.addEventListener('click', () => setzeForm(b.dataset.form)))
    document.querySelectorAll('#seg [data-filter]').forEach(b =>
      b.addEventListener('click', () => {
        st.filter = b.dataset.filter
        renderMappe(letztesModell)
      }),
    )
    document.addEventListener('click', ev => {
      const a = ev.target.closest && ev.target.closest('a[href^="#"]')
      if (!a) return
      navWahl = a.getAttribute('href')
      markNav(navWahl)
    })
    document.querySelectorAll('[data-sheet]').forEach(b => b.addEventListener('click', () => oeffneBlatt(b.dataset.sheet)))
    $('note').addEventListener('click', () => askFokus('notiz'))
    $('note-top').addEventListener('click', () => askFokus('notiz'))
    $('ask-mode').addEventListener('click', () => askFokus('frage'))
    $('lage').addEventListener('click', lageHolen)
    $('ask-form').addEventListener('submit', async ev => {
      ev.preventDefault()
      const input = $('ask-input')
      if (!input.value.trim()) return
      const ok = await sendeFrage(input.value, st.askMode)
      if (ok) {
        input.value = ''
        if (st.askMode === 'notiz') askFokus('frage')
      }
    })
    $('talk-form').addEventListener('submit', async ev => {
      ev.preventDefault()
      const input = $('talk-input')
      if (!input.value.trim()) return
      const ok = await sendeFrage(input.value, 'frage', true)
      if (ok) setzeFeld(input, '')
      input.focus()
    })
    verdrahteEingaben()
    let breitVorher = null
    window.addEventListener('resize', () => {
      const b = talkSichtbar()
      if (b === breitVorher) return
      breitVorher = b
      if (b && st.sheet === 'gespraech') schliesseBlatt()
      renderTalk(letztesModell)
    })
    $('bell').addEventListener('click', () => {
      const pop = $('pop')
      pop.hidden = !pop.hidden
      $('bell').setAttribute('aria-expanded', pop.hidden ? 'false' : 'true')
      renderBell(letztesModell)
    })
    document.addEventListener('click', ev => {
      const pop = $('pop')
      if (!pop.hidden && !pop.contains(ev.target) && !$('bell').contains(ev.target)) {
        pop.hidden = true
        $('bell').setAttribute('aria-expanded', 'false')
      }
    })
    $('sheet-wrap').addEventListener('click', ev => {
      if (ev.target === $('sheet-wrap')) schliesseBlatt()
    })
    document.addEventListener('keydown', ev => {
      if (ev.key !== 'Escape') return
      if (st.sheet) schliesseBlatt()
      else if (!$('pop').hidden) $('pop').hidden = true
      else if (st.askMode === 'notiz') askFokus('frage')
    })
    document.addEventListener('focusout', () =>
      setTimeout(() => {
        if (st.mappeDirty && !mappeHatFokus()) renderMappe(letztesModell)
      }, 0),
    )
    window.addEventListener('scroll', () => (spyFrame = spyFrame || requestAnimationFrame(spy)), { passive: true })
    if (location.hash && document.querySelector(`.dock a[href="${location.hash}"]`)) navWahl = location.hash
    markNav(navWahl)
  }

  verdrahten()
  start()
})()
