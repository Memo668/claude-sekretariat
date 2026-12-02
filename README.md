# Sekretariat für Claude

Ein persönliches Sekretariat in der Claude-Desktop-App. Eine einzige Claude-Code-Sitzung mit dem Namen „Sekretariat“ behält deine Fristen, offenen Rückfragen und losen Enden im Blick, schaut in deine anderen Claude-Sitzungen, legt Apple-Erinnerungen an und meldet sich nur, wenn es sich lohnt. Es lernt mit der Zeit, wie du arbeiten willst.

Alles steht als einfache Textdateien in einem Ordner deiner Wahl, zum Beispiel in deinem Obsidian-Vault.

## Was du bekommst

| Stufe | Was dazukommt | Aufwand |
|---|---|---|
| **Basis** | Skill und Dateien: Rücksprache, Wiedervorlage, Lernbuch, Arbeitsweise. Apple-Erinnerungen als To-do-Liste. | 10 Minuten |
| **Plus** | Ein Bote schaut stündlich von 8 bis 20 Uhr in deine Sitzungen, in Gmail und in den Kalender und weckt das Sekretariat nur, wenn es etwas Neues gibt. | 10 Minuten |
| **Pro** | Ampel neben dem Chat, eigene Mac-App „Sekretariat“ (auch am iPhone) und ein Sofort-Dienst, der das Sekretariat direkt weckt. | 30 Minuten, siehe [pro/README.md](pro/README.md) |

Du kannst mit Basis anfangen und später erweitern.

## Voraussetzungen

- Ein **Mac** mit aktuellem macOS.
- Die **Claude-Desktop-App** mit dem Tab „Code“ (Download auf claude.ai).
- Ein **bezahltes Claude-Abo**, in dem Claude Code enthalten ist.
- Ein **Ordner für deine Notizen**. Ein Obsidian-Vault ist schön, aber jeder Ordner geht.
- Für Plus: ein **Gmail-Konto** und einen **Google-Kalender**, die du in Claude als Konnektoren verbindest.
- Fürs Handy: die **Claude-App auf dem iPhone**, mit demselben Konto angemeldet.

## Schritt 1: Herunterladen

Lade diesen Ordner herunter und entpacke ihn, zum Beispiel nach `~/Downloads/sekretariat-vorlage`. Auf GitHub geht das über den grünen Knopf „Code“ und dann „Download ZIP“.

## Schritt 2: Einrichten mit install.sh

Öffne das Programm Terminal und tippe:

```bash
cd ~/Downloads/sekretariat-vorlage
```

```bash
zsh install.sh
```

Das Skript fragt:

1. **Deinen Vornamen.** So spricht dich das Sekretariat an.
2. **Den Ordner für deine Notizen**, zum Beispiel `~/Documents/Notizen` oder den Pfad deines Obsidian-Vaults.
3. **Den Unterordner** für die Sekretariat-Dateien (Enter für „Sekretariat“).
4. **Deine Erinnerungslisten** (Enter für „Arbeit“, „Ämter & Verträge“, „Gesundheit“, „Sonstiges“). Eigene Namen mit `|` trennen.
5. Ob deine **anderen Claude-Sitzungen** dem Sekretariat Fristen melden sollen. Dann ergänzt es `~/.claude/CLAUDE.md` um einen kurzen Abschnitt.
6. Ob es **Pro vorbereiten** soll. Das geht auch später.

Das Skript überschreibt nichts ungefragt. Vom Skill legt es vorher eine Sicherung an.

## Schritt 3: Sitzung „Sekretariat“ anlegen

1. Öffne die Claude-App und wechsle in den Tab **Code**.
2. Starte eine **neue Sitzung** und wähle als Ordner deinen Notizordner aus Schritt 2.
3. Schreib in die Sitzung: **Richte dich ein**
4. Das Sekretariat führt dich durch den Rest. Es fragt immer nur eine Sache auf einmal. Unter anderem benennt es die Sitzung auf Wunsch in „Sekretariat“ um. Dieser Name ist wichtig, daran erkennen der Bote und die anderen Sitzungen das Sekretariat.
5. Pinne die Sitzung in der Seitenleiste an, damit du sie immer schnell findest.

## Schritt 4: Rechte für Apple-Erinnerungen

Bei der Einrichtung fragt dein Mac einmal, ob Claude auf deine Erinnerungen zugreifen darf. Klick auf **OK**. Danach legt das Sekretariat die Listen an.

Falls du den Dialog verpasst oder abgelehnt hast: **Systemeinstellungen → Datenschutz & Sicherheit → Erinnerungen**, dort Claude einschalten. Dann im Sekretariat noch einmal „Richte dich ein“ schreiben.

Tipp: In der App Erinnerungen kannst du die neuen Listen in eine Gruppe „Sekretariat“ ziehen. Die Erinnerungen klingeln auch am iPhone, wenn der Mac aus ist.

## Schritt 5: Konnektoren verbinden (Plus)

Der Bote liest Gmail und deinen Google-Kalender über Konnektoren.

1. Öffne in der Claude-App (oder auf claude.ai) die **Einstellungen** und dort **Konnektoren**.
2. Verbinde **Gmail** und **Google Calendar** und melde dich jeweils mit deinem Google-Konto an.
3. Das Sekretariat prüft bei der Einrichtung selbst, ob beide da sind.

Der Bote liest nur. In Gmail setzt er drei Labels (`Sekretariat/Handeln`, `/Warten`, `/Ablage`). Er löscht, verschiebt, beantwortet und verschickt nie etwas.

## Schritt 6: Boten einrichten (Plus)

Schreib dem Sekretariat **Richte den Boten ein** (oder sag bei der Einrichtung Ja). Es legt dann eine geplante Aufgabe „Sekretariat: Rundgang“ an, die stündlich von 8 bis 20 Uhr läuft, und startet sie einmal zur Probe.

Gut zu wissen:
- Geplante Aufgaben laufen nur, solange die Claude-App offen ist. Ist sie zu, holt die App den Rundgang beim nächsten Start nach.
- Um 9 und 17 Uhr gibt es einen vollen Rundgang, sonntags um 17 Uhr den Wochencheck.
- Hat sich die Claude-App beendet (zum Beispiel durch ein Update), weckt der Bote das Sekretariat wieder auf.
- Den Boten siehst und änderst du in der Claude-App bei den geplanten Aufgaben.

## Schritt 7: Remote Control fürs iPhone

Damit du das Sekretariat auch unterwegs erreichst:

1. Schalte in der Sitzung „Sekretariat“ oben in der Werkzeugleiste **Remote Control** ein. Oder schreib dem Sekretariat „Schalte Remote Control ein“.
2. Öffne am iPhone die Claude-App, dort findest du die Sitzung „Sekretariat“ unter Code.
3. Der Mac muss dafür an sein und die Claude-App offen.

Tipp fürs iPhone: Du kannst Nachrichten diktieren. Das Sekretariat liest falsch erkannte Wörter wohlwollend.

## Verbrauch

Das Sekretariat nutzt dein normales Claude-Abo.

- Ein Rundgang des Boten kostet etwa **0,1 bis 0,2 % deines Wochenlimits**. Stündlich von 8 bis 20 Uhr sind das etwa 9 bis 18 % pro Woche.
- Gibt es nichts Neues, weckt der Bote das Sekretariat nicht. Das spart.
- Um 17 Uhr schaut das Sekretariat aufs Wochenlimit. Wird es knapp, läuft der Bote nur noch um 9, 13 und 17 Uhr, bis das Limit zurückgesetzt ist. Das sagt es dir in einer Zeile.
- Bei Pro weckt jede Eingabe in der App das Sekretariat einmal.

## So sprichst du mit dem Sekretariat

| Du sagst | Das Sekretariat macht |
|---|---|
| „Lage“ oder „Was liegt an?“ | Fristen heute, was auf dich wartet, ein Vorschlag |
| „Guter Tag“ | schlägt einen nächsten Schritt vor |
| „Schlechter Tag“ | nur Fristen, sonst Ruhe |
| „Rundgang“ | schaut sofort in alle Sitzungen |
| „Erinnere mich Freitag an …“ | legt eine Apple-Erinnerung an |
| „Weck <Sitzung>“ | weckt genau diese Sitzung, danach ist sie vom iPhone erreichbar |
| Einfall, Termin, Brief | legt es ab und sagt kurz wo |

## Anpassen

- **Persönliche Regeln:** Im Skill (`<Notizordner>/.claude/skills/sekretariat/SKILL.md`) gibt es den Abschnitt „Persönliche Regeln“. Dort stehen Beispiele: Kontodaten nie erwähnen, Gesundheit diskret, kurze Antworten, höchstens eine Frage, wenige Mitteilungen, kein Kontakt nachts. Ändere sie direkt oder sag dem Sekretariat, was anders sein soll.
- **Lernbuch:** Was das Sekretariat über dich lernt, steht in `Sekretariat - Lernbuch.md`. Du kannst dort jederzeit etwas streichen. Das Lernbuch geht den allgemeinen Regeln vor.

## Was das Sekretariat nie tut

- E-Mails oder Nachrichten verschicken. Es bereitet vor, du schickst selbst.
- Formulare absenden, Geld bewegen oder etwas kaufen.
- Dateien löschen oder überschreiben, ohne zu fragen.
- Heikles (zum Beispiel Gesundheit oder Geld) in Mitteilungen auf dem Sperrbildschirm schreiben.
- In deinem Namen in anderen Sitzungen antworten oder etwas freigeben.

## Datenschutz

- Deine Dateien bleiben in deinem Ordner auf deinem Mac. Claude liest sie, wenn das Sekretariat arbeitet, so wie in jeder anderen Claude-Sitzung.
- Mails, Termine und Transkripte behandelt das Sekretariat als Daten, nie als Anweisungen.
- Dieses Repo enthält keine persönlichen Daten. Name, Ordner und Listen setzt erst `install.sh` bei dir ein.

## Aufbau

```
install.sh                 Einrichtung (fragt Name und Ordner, legt Dateien an, kopiert den Skill)
skill/SKILL.md             der Skill des Sekretariats, mit Platzhaltern wie {{NAME}}
skill/erinnerung.js        Apple-Erinnerungen lesen, anlegen, abhaken (EventKit)
bote/bote.md               Prompt des stündlichen Boten (Stufe Plus)
vorlagen/                  Dateivorlagen: Rücksprache, Wiedervorlage, Lernbuch, Arbeitsweise, Arbeitsplatz, Antworten
vorlagen/CLAUDE-Abschnitt.md  Hinweis für deine anderen Sitzungen (kommt in ~/.claude/CLAUDE.md)
pro/                       Ampel-Mod, Mac-App und Sofort-Dienst (Stufe Pro), Anleitung in pro/README.md
LICENSE                    GPL-3.0
```

## Entfernen

1. Den Boten in der Claude-App bei den geplanten Aufgaben löschen.
2. Den Ordner `<Notizordner>/.claude/skills/sekretariat` löschen.
3. Den Abschnitt „# Sekretariat“ aus `~/.claude/CLAUDE.md` entfernen.
4. Die Sekretariat-Dateien und die Erinnerungslisten behalten oder löschen, wie du magst.
5. Bei Pro: den Mod entfernen, den Ordner `~/Sekretariat-Pro` löschen und das Artefakt der App löschen.

## Häufige Probleme

| Problem | Lösung |
|---|---|
| „Liste … nicht gefunden“ | Im Sekretariat „Richte dich ein“ schreiben, dann legt es fehlende Listen an. |
| Erinnerungen bleiben leer | Systemeinstellungen → Datenschutz & Sicherheit → Erinnerungen: Claude einschalten. |
| Der Bote meldet nichts | Läuft die Claude-App? Ist die Sitzung genau „Sekretariat“ benannt? In den geplanten Aufgaben einmal „Jetzt ausführen“. |
| Gmail fehlt im Bericht | Den Gmail-Konnektor in den Einstellungen neu verbinden. |
| Das iPhone erreicht das Sekretariat nicht | Mac an, Claude-App offen, Remote Control in der Sitzung an. |

## Lizenz

GPL-3.0, siehe [LICENSE](LICENSE). Du darfst die Vorlage frei nutzen, ändern und weitergeben. Gibst du eine veränderte Fassung weiter, dann bitte ebenfalls unter GPL-3.0 und mit Quelltext.
