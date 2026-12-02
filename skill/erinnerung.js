// Erinnerungen in den Listen des Sekretariats lesen und anlegen, über EventKit.
// AppleScript sieht Listen in Gruppen nicht, EventKit schon.
//
// Die Listen setzt install.sh (Einstellung LISTEN, durch „|“ getrennt).
//
//   osascript -l JavaScript erinnerung.js status                  Zugriff: voll | nur-schreiben | keiner | offen
//   osascript -l JavaScript erinnerung.js freigeben               fragt macOS einmal nach Zugriff (Dialog, du klickst selbst)
//   osascript -l JavaScript erinnerung.js einrichten              Zugriff holen und fehlende Listen anlegen
//   osascript -l JavaScript erinnerung.js einrichten probe        nur zeigen, welche Listen fehlen
//   osascript -l JavaScript erinnerung.js listen
//   osascript -l JavaScript erinnerung.js list ["Liste"]          (ohne Liste: alle Listen des Sekretariats)
//   osascript -l JavaScript erinnerung.js add "Liste" "Titel" "Notiz" "2026-11-18T08:00"
//   osascript -l JavaScript erinnerung.js add "Liste" "Titel" "Notiz"     (ohne Datum)
//   osascript -l JavaScript erinnerung.js move "<ID>" "Liste"
//   osascript -l JavaScript erinnerung.js done "<ID>"             (abhaken, umkehrbar)
//   osascript -l JavaScript erinnerung.js remove "<ID>"           (löschen, nur nach Ja)

ObjC.import('EventKit');
ObjC.import('Foundation');

var ROH = '{{LISTEN}}';
var LISTS = ROH.indexOf('{' + '{') === 0
  ? ['Sonstiges']
  : ROH.split('|').map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 0; });

function waitFor(flag, ms) {
  var until = Date.now() + (ms || 15000);
  while (!flag.done && Date.now() < until) {
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.05));
  }
}

function zugriff() {
  // EKAuthorizationStatus: 0 offen, 1 eingeschränkt, 2 abgelehnt, 3 voll, 4 nur schreiben
  var s = Number($.EKEventStore.authorizationStatusForEntityType($.EKEntityTypeReminder));
  return { 0: 'offen', 1: 'keiner', 2: 'keiner', 3: 'voll', 4: 'nur-schreiben' }[s] || 'keiner';
}

function freigeben(store) {
  if (zugriff() === 'voll') return 'voll';
  var flag = { done: false };
  var fertig = function () { flag.done = true; };
  if (store.respondsToSelector('requestFullAccessToRemindersWithCompletion:')) {
    store.requestFullAccessToRemindersWithCompletion(fertig);
  } else {
    store.requestAccessToEntityTypeCompletion($.EKEntityTypeReminder, fertig);
  }
  waitFor(flag, 300000);
  return zugriff();
}

function findList(store, name, optional) {
  var cals = store.calendarsForEntityType($.EKEntityTypeReminder);
  for (var i = 0; i < cals.count; i++) {
    var c = cals.objectAtIndex(i);
    if (ObjC.unwrap(c.title) === name) return c;
  }
  if (optional) return null;
  throw new Error('Liste „' + name + '“ nicht gefunden. Einmal „einrichten“ ausführen.');
}

function fmt(comps) {
  if (!comps || comps.isNil()) return '';
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  var s = comps.year + '-' + p(comps.month) + '-' + p(comps.day);
  if (comps.hour < 24) s += ' ' + p(comps.hour) + ':' + p(comps.minute);
  return s;
}

function save(store, r) {
  if (!store.saveReminderCommitError(r, true, Ref())) throw new Error('Speichern fehlgeschlagen');
}

function run(argv) {
  var store = $.EKEventStore.alloc.init;
  var cmd = argv[0] || 'list';

  if (cmd === 'listen') return LISTS.join('\n');
  if (cmd === 'status') return zugriff();
  if (cmd === 'freigeben') return freigeben(store);

  if (cmd === 'einrichten') {
    var probe = argv[1] === 'probe';
    var stand = probe ? zugriff() : freigeben(store);
    if (stand !== 'voll') return 'Zugriff: ' + stand + '. Bitte in Systemeinstellungen → Datenschutz & Sicherheit → Erinnerungen erlauben.';
    var fehlen = LISTS.filter(function (n) { return !findList(store, n, true); });
    if (fehlen.length === 0) return 'Alle Listen sind da: ' + LISTS.join(', ');
    if (probe) return 'Fehlen: ' + fehlen.join(', ');
    var standard = store.defaultCalendarForNewReminders;
    if (!standard || standard.isNil()) throw new Error('Keine Standardliste für Erinnerungen gefunden. Lege in der App Erinnerungen einmal irgendeine Liste an.');
    fehlen.forEach(function (n) {
      var cal = $.EKCalendar.calendarForEntityTypeEventStore($.EKEntityTypeReminder, store);
      cal.title = n;
      cal.source = standard.source;
      if (!store.saveCalendarCommitError(cal, true, Ref())) throw new Error('Liste „' + n + '“ ließ sich nicht anlegen');
    });
    return 'Angelegt: ' + fehlen.join(', ') + '. Optional: in der App Erinnerungen in eine Gruppe „Sekretariat“ ziehen.';
  }

  if (cmd === 'list') {
    var names = argv[1] ? [argv[1]] : LISTS;
    var arr = $.NSMutableArray.array;
    names.forEach(function (n) { arr.addObject(findList(store, n)); });
    var flag = { done: false, items: null };
    store.fetchRemindersMatchingPredicateCompletion(store.predicateForRemindersInCalendars(arr), function (items) { flag.items = items; flag.done = true; });
    waitFor(flag);
    var out = [];
    for (var i = 0; i < flag.items.count; i++) {
      var r = flag.items.objectAtIndex(i);
      var cols = [r.completed ? '[x]' : '[ ]', ObjC.unwrap(r.calendar.title), fmt(r.dueDateComponents), ObjC.unwrap(r.title), ObjC.unwrap(r.calendarItemIdentifier)];
      // Sechste Spalte nur bei erledigten: Erledigt-Datum JJJJ-MM-TT (für Ampel und App)
      if (r.completed && r.completionDate && !r.completionDate.isNil()) {
        var df = $.NSDateFormatter.alloc.init;
        df.locale = $.NSLocale.localeWithLocaleIdentifier('en_US_POSIX');
        df.dateFormat = 'yyyy-MM-dd';
        cols.push(ObjC.unwrap(df.stringFromDate(r.completionDate)));
      }
      out.push(cols.join(' | '));
    }
    return out.sort().join('\n');
  }

  if (cmd === 'add') {
    var r = $.EKReminder.reminderWithEventStore(store);
    r.calendar = findList(store, argv[1]);
    r.title = argv[2];
    if (argv[3]) r.notes = argv[3];
    if (argv[4]) {
      var m = argv[4].match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/);
      if (!m) throw new Error('Datum bitte als JJJJ-MM-TTTHH:MM');
      var c = $.NSDateComponents.alloc.init;
      c.year = +m[1]; c.month = +m[2]; c.day = +m[3];
      if (m[4]) { c.hour = +m[4]; c.minute = +m[5]; }
      r.dueDateComponents = c;
      if (m[4]) r.addAlarm($.EKAlarm.alarmWithAbsoluteDate($.NSCalendar.currentCalendar.dateFromComponents(c)));
    }
    save(store, r);
    return 'angelegt | ' + ObjC.unwrap(r.calendarItemIdentifier);
  }

  var item = argv[1] ? store.calendarItemWithIdentifier(argv[1]) : null;
  if (!item || item.isNil()) throw new Error('Eintrag nicht gefunden');

  if (cmd === 'move') { item.calendar = findList(store, argv[2]); save(store, item); return 'verschoben'; }
  if (cmd === 'done') { item.completed = true; save(store, item); return 'abgehakt'; }
  if (cmd === 'remove') {
    if (!store.removeReminderCommitError(item, true, Ref())) throw new Error('Löschen fehlgeschlagen');
    return 'gelöscht';
  }
  throw new Error('Unbekannter Befehl: ' + cmd);
}
