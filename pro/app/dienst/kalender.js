// Termine aus dem Apple-Kalender lesen, nur lesend, über EventKit. Teil des Sekretariat-Dienstes.
//
//   osascript -l JavaScript kalender.js termine [Tage]   JSON mit den Terminen von heute an (Standard 14 Tage)
//   osascript -l JavaScript kalender.js status           Zugriff: voll | nur-schreiben | keiner | offen
//   osascript -l JavaScript kalender.js freigeben        fragt macOS einmal nach Lesezugriff (Dialog, du klickst selbst)
//
// Nie gelesen: die gesperrten Kalender (Einstellung KALENDER_GESPERRT, z. B. „Familie“), Google-Kalender, Geburtstage, Exchange.
// Erlaubt sind nur Kalender aus iCloud, „On My Mac“ und abonnierte Kalender (z. B. Feiertage).
// Termine mit Kontodaten im Titel fallen weg.
//
// Achtung: Die JXA-Brücke liefert Zahlen wie `count`, `type` und `sourceType` als Text („2“).
// Darum wird alles mit Number() verglichen. Eine leere Kalenderliste darf nie an EventKit gehen,
// sonst liefert es ALLE Kalender (Fehler vom 28.11.2026, behoben).

ObjC.import('EventKit');
ObjC.import('Foundation');

// Gesperrte Kalender, durch „|“ getrennt. Setzt install.sh.
var GESPERRT = ('{{KALENDER_GESPERRT}}'.indexOf('{' + '{') === 0 ? '' : '{{KALENDER_GESPERRT}}')
  .split('|').map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean);
var GESPERRT_TEXT = /google|gmail/i;
var KONTODATEN = /kontostand|\bdispo|ums[aä]tze|kontowecker|kontoauszug|kontobewegung/i;
// EKSourceType: 0 Local, 1 Exchange, 2 CalDAV, 3 MobileMe, 4 Subscribed, 5 Birthdays
// EKCalendarType: 0 Local, 1 CalDAV, 2 Exchange, 3 Subscription, 4 Birthday

function text(v) {
  if (!v || (v.isNil && v.isNil())) return '';
  return ObjC.unwrap(v) || '';
}

function erlaubt(cal) {
  if (!cal || cal.isNil()) return false;
  var titel = text(cal.title);
  if (GESPERRT.indexOf(titel.trim().toLowerCase()) >= 0 || GESPERRT_TEXT.test(titel)) return false;
  var typ = Number(cal.type);
  if (typ === 4 || typ === 2) return false;
  var q = cal.source;
  if (!q || q.isNil()) return false;
  var qTitel = text(q.title);
  if (GESPERRT_TEXT.test(qTitel)) return false;
  var art = Number(q.sourceType);
  if (art === 0 || art === 4) return true;
  if (art === 2 && /^icloud$/i.test(qTitel.trim())) return true;
  return false;
}

function zugriff() {
  // EKAuthorizationStatus: 0 offen, 1 eingeschränkt, 2 abgelehnt, 3 voll, 4 nur schreiben
  var s = Number($.EKEventStore.authorizationStatusForEntityType(0));
  return { 0: 'offen', 1: 'keiner', 2: 'keiner', 3: 'voll', 4: 'nur-schreiben' }[s] || 'keiner';
}

function iso(d) {
  var f = $.NSDateFormatter.alloc.init;
  f.locale = $.NSLocale.localeWithLocaleIdentifier('en_US_POSIX');
  f.dateFormat = "yyyy-MM-dd'T'HH:mm";
  return ObjC.unwrap(f.stringFromDate(d));
}

function warte(flag, ms) {
  var bis = Date.now() + ms;
  while (!flag.fertig && Date.now() < bis) {
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.1));
  }
}

function run(argv) {
  var cmd = argv[0] || 'termine';

  if (cmd === 'status') return zugriff();

  if (cmd === 'freigeben') {
    if (zugriff() === 'voll') return 'voll';
    var store0 = $.EKEventStore.alloc.init;
    var flag = { fertig: false, ok: false };
    store0.requestFullAccessToEventsWithCompletion(function (ok) { flag.ok = ok; flag.fertig = true; });
    warte(flag, 300000);
    return zugriff();
  }

  if (cmd !== 'termine') throw new Error('Unbekannter Befehl: ' + cmd);

  var stand = zugriff();
  if (stand !== 'voll') return JSON.stringify({ zugriff: stand, kalender: [], termine: [] });

  var tage = Math.max(1, Math.min(31, parseInt(argv[1] || '14', 10) || 14));
  var store = $.EKEventStore.alloc.init;
  var alle = store.calendarsForEntityType(0);
  var arr = $.NSMutableArray.array;
  var namen = [];
  var anzahl = Number(alle.count) || 0;
  for (var i = 0; i < anzahl; i++) {
    var c = alle.objectAtIndex(i);
    if (!erlaubt(c)) continue;
    arr.addObject(c);
    namen.push(text(c.title));
  }
  if (namen.length === 0 || Number(arr.count) !== namen.length) return JSON.stringify({ zugriff: stand, kalender: [], termine: [] });

  var kal = $.NSCalendar.currentCalendar;
  var start = kal.startOfDayForDate($.NSDate.date);
  var ende = $.NSDate.dateWithTimeIntervalSinceDate(tage * 86400, start);
  var treffer = store.eventsMatchingPredicate(store.predicateForEventsWithStartDateEndDateCalendars(start, ende, arr));
  var out = [];
  var n = Number(treffer.count) || 0;
  for (var j = 0; j < n; j++) {
    var e = treffer.objectAtIndex(j);
    // Doppelt abgesichert: nur Termine aus erlaubten Kalendern
    if (!erlaubt(e.calendar) || namen.indexOf(text(e.calendar.title)) < 0) continue;
    var titel = text(e.title).replace(/\s+/g, ' ').trim();
    if (!titel || KONTODATEN.test(titel)) continue;
    out.push({
      titel: titel.slice(0, 140),
      start: iso(e.startDate),
      ende: iso(e.endDate),
      ganztag: e.allDay === true || String(e.allDay) === 'true' || String(e.allDay) === '1',
      kalender: text(e.calendar.title),
      ort: text(e.location).replace(/\s+/g, ' ').trim().slice(0, 80),
    });
  }
  out.sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
  return JSON.stringify({ zugriff: stand, kalender: namen.sort(), termine: out.slice(0, 200) });
}
