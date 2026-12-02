// Vertrag der Ampel: was der Bereich in $.state hält und was $.store kennt.

/** Ampelfarbe als Wort, damit die Farbe nie allein steht. Grau heißt „ohne Datum“ oder „ruht“. */
export type Ampel = 'rot' | 'gelb' | 'grün' | 'grau'

/** Tagesform aus dem Schalter; gilt nur für den Tag, an dem sie gesetzt wurde. */
export type Tagesform = 'gut' | 'mittel' | 'schlecht'

/** Eine Erinnerung aus `erinnerung.js list`. */
export type Reminder = {
  id: string
  list: string
  title: string
  /** JJJJ-MM-TT oder leer */
  date: string
  /** HH:MM oder leer */
  time: string
  isDone: boolean
  /** Erledigt-Datum JJJJ-MM-TT (sechste Spalte) oder leer */
  doneOn: string
}

/**
 * Woher ein Punkt der Mappe kommt: aus einer Claude-Code-Sitzung, aus einem Claude-Chat
 * (jeweils Titel und Adresse) oder vom Sekretariat selbst, dann höchstens mit dem Namen
 * einer Notiz.
 */
export type Herkunft =
  | { kind: 'sitzung' | 'chat'; title: string; href: string }
  | { kind: 'sekretariat'; note: string }

/** Ein offener Punkt aus „Wartet auf mich“ der Rücksprache. */
export type Mappenpunkt = {
  topic: string
  /** Der ganze Text: erstes Stück und alle unbekannten Stücke */
  text: string
  /** Die Frage: aus „Frage:“, sonst der letzte Satz mit Fragezeichen, sonst der ganze Text */
  question: string
  /** Was neben der Frage im Text steht, oder leer */
  context: string
  /** Aus „Tipp:“ oder leer */
  tip: string
  /** Aus „Antworten:“, mit „|“ getrennt; leer heißt Ja und Nein */
  answers: string[]
  /** Aus „Folgen:“, je Antwort eine Folge, leer erlaubt */
  folgen: string[]
  /** Aus „Entscheiden bis:“, wie es dasteht, etwa „Mo 23.11., damit Mi 25.11. hält“ */
  entscheidenBis: string
  /** Aus „Anliegen:“, zweite Zeile einer „nur dort“-Sitzung */
  anliegen: string
  /** „seit …“ ohne das Wort seit, oder leer */
  since: string
  source: Herkunft
  /** Wahr bei „nur dort“: Diesen Punkt nimmt nur die andere Sitzung selbst entgegen. */
  isOnlyThere: boolean
  /** Wahr bei einem Stück „Später…“: ruht laut Datei bis zur nächsten Lage. */
  isResting: boolean
  /** Die Zeile, wie sie in der Datei steht; ändert sie sich, gilt eine gesendete Antwort als verarbeitet. */
  line: string
}

/** Eine Zeile der Wiedervorlage mit lesbarer Frist. */
export type FristZeile = {
  /** Stabiler Name aus Text und Frist */
  key: string
  /** Spalte 2, wie sie in der Datei steht */
  text: string
  /** Datum aus Spalte 1 (JJJJ-MM-TT) oder leer */
  wann: string
  /** Frist JJJJ-MM-TT */
  deadline: string
  /** Uhrzeit der Frist HH:MM oder leer */
  deadlineTime: string
  /** Wahr, wenn die Frist „vor“ dem Datum liegt */
  isVor?: boolean
}

/** Ein Punkt der Ampel: eine offene Erinnerung oder eine unverknüpfte Frist der Wiedervorlage. */
export type Punkt = {
  /** `r-<ID>` oder `f-<Schlüssel>` */
  key: string
  kind: 'erinnerung' | 'frist'
  /** Die ID der Erinnerung oder der Schlüssel der Fristzeile */
  id: string
  /** Thema im Lagebericht */
  topic: string
  title: string
  /** Erinnerungsdatum (wann dran) JJJJ-MM-TT oder leer */
  date: string
  time: string
  /** Frist (bis wann spätestens) JJJJ-MM-TT oder leer */
  deadline: string
  deadlineTime: string
  /** Wahr, wenn die Frist ein Termin ist (Spalte 1 nennt denselben Tag) */
  isTermin: boolean
  /** Wahr, wenn die Frist „vor“ dem Datum liegt */
  isVor?: boolean
}

/** Was eine Quelle zuletzt ergab: Wert, Zeitpunkt des letzten gelungenen Lesens, Fehler oder leer. */
export type Quelle<T> = { value: T; readAt: number; error: string }

/** Was die Rücksprache ergibt: die Mappe und der letzte Rundgang des Boten (JJJJ-MM-TT HH:MM oder leer). */
export type Rueckspracheinhalt = { mappe: Mappenpunkt[]; bote: string }

/** Eine geschickte Mappen-Antwort ($.store-Schlüssel `gesendet`, je Thema). */
export type Gesendet = {
  /** Was gewählt oder geschrieben wurde */
  text: string
  /** Der Wortlaut an die Sitzung, für „Erneut senden“ */
  prompt: string
  /** Zeitpunkt in ms */
  at: number
  /** Die Zeile der Rücksprache beim Senden */
  line: string
}

/** Lokale Vermerke ($.store-Schlüssel `merk`), je Schlüssel ein Datum JJJJ-MM-TT. */
export type Merk = {
  /** Punkt-Schlüssel → Tag, ab dem der Punkt wieder in „Heute“ steht */
  morgen: Record<string, string>
  /** Thema → Tag, ab dem der Mappenpunkt wieder offen steht */
  spaeter: Record<string, string>
  /** Fristschlüssel → Tag, an dem die Frist als erledigt gemeldet wurde */
  erledigt: Record<string, string>
}

/** Das Feld für eine eigene Antwort unter einem Mappenpunkt. */
export type Antwortfeld = {
  /** Zählt die gesendeten Antworten; ein neuer Stand zeichnet ein neues, leeres Feld. */
  runs: number
  /** Wahr, solange der Hinweis „Schreib erst etwas hinein.“ steht. */
  isEmpty: boolean
}

/** Was die Wiedervorlage ergibt: die Fristen. */
export type Wiedervorlageinhalt = { rows: FristZeile[] }

/** Eine Zeile unter `## Plan`: Titelanfang und optionaler Zusatz. */
export type PlanZeile = { anfang: string; zusatz: string }

/** Eine Zeile unter `## Wartet auf andere`. */
export type Wartend = { wer: string; was: string; thema: string; seit: string; termin: string; blockiert: string }

/** Eine Zeile unter `## Hinweise`. */
export type Hinweis = { anfang: string; text: string }

/** Was „Sekretariat - Arbeitsplatz.md“ ergibt. */
export type Arbeitsplatz = {
  /** Zieltag des Plans JJJJ-MM-TT oder leer */
  planFuer: string
  plan: PlanZeile[]
  wartet: Wartend[]
  hinweise: Hinweis[]
  eilig: string[]
}

/** Ein angepasster oder bestätigter Plan ($.store-Schlüssel `plaene`, je Zieltag). */
export type PlanEintrag = { ids: string[]; isConfirmed: boolean; isEdited: boolean }

/** Tagesform mit dem Tag, für den sie gilt ($.store-Schlüssel `tagesform`). */
export type SavedForm = { date: string; form: Tagesform }

declare module 'claude-code' {
  interface PluginState {
    'sekretariat-ampel': {
      erinnerungen: Shaped<Quelle<Reminder[]> | null>
      ruecksprache: Shaped<Quelle<Rueckspracheinhalt> | null>
      wiedervorlage: Shaped<Quelle<Wiedervorlageinhalt> | null>
      arbeitsplatz: Shaped<Quelle<Arbeitsplatz> | null>
      /** Zeitpunkt des letzten Lesedurchgangs in ms, 0 vor dem ersten */
      jetzt: number
      form: Shaped<SavedForm | null>
      showAll: boolean
      /** Die Ansicht: agenda, plan, woche, ohne oder th:<Thema>. */
      ansicht: string
      /** Eingeklappte Abschnitte, die an einem schlechten Tag trotzdem offen sind. */
      pull: Shaped<Record<string, boolean>>
      /** Spiegel von $.store `plaene`, je Zieltag. */
      plaene: Shaped<Record<string, PlanEintrag>>
      /** Spiegel von $.store `daten`: Punkt → lokal gesetztes Datum. */
      daten: Shaped<Record<string, string>>
      /** Wahr, solange der Hinweis zum vollen Plan steht. */
      limitHint: boolean
      /** „nachfassen“ gedrückt, je Zeile. */
      notiert: Shaped<Record<string, boolean>>
      /** Geöffnete Sitzungen, je Adresse. */
      geoeffnet: Shaped<Record<string, boolean>>
      /** Wahr, solange die Auswahl von „Datum setzen“ offen ist. */
      pick: boolean
      /** Gewählter Schritt bei Tagesform Gut, oder leer. */
      schritt: string
      /** Wahr bis kurz nach dem ersten Zeichnen: nur dann läuft das Einzeichnen des Strahls. */
      strahlNeu: boolean
      /** Der heutige Balken vor dem Abhaken, solange er wächst, sonst null. */
      balken: number | null
      /** Geschickte Antworten je Thema, Spiegel von $.store `gesendet`. */
      sent: Shaped<Record<string, Gesendet>>
      /** Spiegel von $.store `merk`. */
      merk: Shaped<Merk>
      /** Der getippte, noch nicht gesendete Text je Punkt. */
      drafts: Shaped<Record<string, string>>
      fields: Shaped<Record<string, Antwortfeld>>
      /** Aufgeklappter Kontext je Mappenpunkt („mehr“). */
      expanded: Shaped<Record<string, boolean>>
      /** Laut Datei ruhende Punkte, die trotzdem gezeigt werden. */
      zeigen: Shaped<Record<string, boolean>>
    }
  }
}
