# Stufe Pro: Ampel, Mac-App und Sofort-Dienst

Pfade wie `{{PRO_DIR}}` setzt `install.sh` beim Kopieren ein. Pro ist freiwillig. Basis und Plus laufen auch ohne. Pro bringt drei Dinge:

| Teil | Was es ist | Kostet Tokens? |
|---|---|---|
| **Ampel** (`{{PRO_DIR}}/ampel`) | ein Mod für die Claude-App: Bereich „Sekretariat“ neben dem Chat mit Tagesform, Unterschriftenmappe, Lagebericht und Zeitstrahl | nein, nur wenn du in der Mappe antwortest |
| **Mac-App „Sekretariat“** (`{{PRO_DIR}}/app`) | eigenes Fenster mit Mappe, Plan, Fristen, Terminen und einem Gespräch mit dem Sekretariat, auch als Spiegel am iPhone | jede Eingabe weckt das Sekretariat einmal |
| **Sofort-Dienst** (`{{PRO_DIR}}/app/dienst`) | kleines Skript im Hintergrund der Sitzung „Sekretariat“: liefert der App Erinnerungen und Termine und weckt das Sekretariat, sobald du in der App etwas eingibst | nein, nur das Wecken |

## Einrichten

Am einfachsten sagst du dem Sekretariat: **„Richte Pro ein“**. Es geht diese Schritte mit dir durch, mit höchstens einer Frage pro Nachricht.

Voraussetzung: `install.sh` ist mit „Stufe Pro vorbereiten: j“ gelaufen. Dann liegen die Dateien in `{{PRO_DIR}}` und die Einstellungen in `{{PRO_DIR}}/sekretariat.konfig`. Für den Bau der App braucht es Node.js (`node --version`; sonst von nodejs.org installieren).

### 1. Ampel

1. Das Sekretariat richtet den Ordner `{{PRO_DIR}}/ampel` mit dem eingebauten Skill „plugin-authoring“ als Mod ein.
2. Danach erscheint neben dem Chat der Bereich „Sekretariat“. Der Befehl `/ampel` öffnet ihn wieder.
3. Die Ampel liest alle 5 Minuten die Erinnerungen, die Rücksprache, die Wiedervorlage und den Arbeitsplatz. Sie schreibt nichts in deine Dateien.

### 2. Sofort-Dienst

1. Probe: `zsh "{{PRO_DIR}}/app/dienst/sekretariat-dienst.zsh" pruefen` sagt, ob er läuft.
2. Das Sekretariat startet ihn als Hintergrundaufgabe seiner Sitzung: `zsh "{{PRO_DIR}}/app/dienst/sekretariat-dienst.zsh"`. Ab dann prüft es ihn bei jeder Nachricht und startet ihn neu, wenn er aus ist.
3. Kalender: In der App „Kalender freigeben“ drücken. macOS fragt einmal, ob Claude den Kalender lesen darf, dann „Erlauben“ klicken. Gesperrte Kalender (Einstellung `KALENDER_GESPERRT`, z. B. „Familie“), Google-Kalender und Geburtstage liest der Dienst nie.

### 3. Mac-App

1. Das Sekretariat trägt seinen eigenen Sitzungslink ein: Feld `link` aus `list_sessions` für die Sitzung „Sekretariat“, als Zeile `SITZUNG_LINK=claude://…` in `{{PRO_DIR}}/sekretariat.konfig`.
2. Bauen: `cd "{{PRO_DIR}}/app" && node build.mjs`. Ergebnis: `dist/sekretariat.html`.
3. Das Sekretariat veröffentlicht diese Datei als privates Artefakt mit den Fähigkeiten `desktop`, `db` und `user`.
4. Du öffnest den Link, erlaubst die Rechte und klickst auf „Installieren“. Dann ist „Sekretariat“ ein eigenes Programm auf deinem Mac.
5. Am iPhone öffnest du denselben Link in der Claude-App. Dort zeigt die App einen Spiegel. Eingaben vom iPhone landen in einer Warteschlange, die die Mac-App überträgt.

Nach jeder Änderung an `src/` oder der Konfiguration: neu bauen und das Artefakt mit derselben Datei und demselben Link neu veröffentlichen. Jede neue Version fragt die Rechte einmal neu ab.

## Was die App liest und schreibt

- **Liest:** `Sekretariat - Rücksprache.md`, `- Wiedervorlage.md`, `- Arbeitsplatz.md`, `- Antworten.md` und die Dateien in `app/laufzeit/`. Alle 3 Sekunden wird nur das Änderungsdatum geprüft.
- **Schreibt:** nur neue Zeilen in `Sekretariat - Antworten.md` (`- T.M. HH:MM · Art · Inhalt`, vom iPhone mit `· iPhone`). Legt die Datei nur an, wenn sie fehlt.
- **Öffnet:** nur Sitzungsadressen `claude://…`, die die Prüfregel bestehen. Keine Shell, kein osascript aus der App.
- **Spiegel:** `data/users/<id>/stand` in der privaten Datenbank des Artefakts, Warteschlange vom iPhone unter `data/users/<id>/eingang/zeilen`.
- **Kontodaten** zeigt die App nie, Beträge streicht sie aus allen Texten.

## Einstellungen

In `{{PRO_DIR}}/sekretariat.konfig`:

| Schlüssel | Bedeutung |
|---|---|
| `LISTEN` | die Erinnerungslisten, mit `\|` getrennt |
| `VORRANG` | Themen, deren Überfälliges auch an schlechten Tagen sichtbar bleibt (Vorgabe: Gesundheit) |
| `PROJEKT` | optional ein Projekt ohne eigene Liste: Zeilen der Wiedervorlage, die mit „Projekt:“ beginnen, gehören dazu, seine Termine erscheinen als Meilensteine |
| `KALENDER_GESPERRT` | Kalender, die nie gelesen werden, mit `\|` getrennt (Vorgabe: Familie) |
| `SITZUNG_LINK` | Link der Sitzung „Sekretariat“, trägt das Sekretariat selbst ein |

Änderst du `LISTEN`, `VORRANG`, `PROJEKT` oder `KALENDER_GESPERRT`, lass `install.sh` noch einmal laufen (Pro: j). Danach die Ampel neu laden und die App neu bauen. Ein eingetragener `SITZUNG_LINK` bleibt erhalten.

## Prüfen

```bash
cd "{{PRO_DIR}}/app" && node --test test/dienst.test.mjs
```

Der Test startet den Dienst im Probebetrieb in einem Ordner unter TMPDIR. Er hakt nichts ab und fragt nichts an. Der letzte Test liest einmal deinen echten Kalender (nur lesend) und prüft, dass gesperrte Kalender und Google draußen bleiben.
