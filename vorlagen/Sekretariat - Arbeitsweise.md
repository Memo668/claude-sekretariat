---
tags: [bereich, sekretariat, claude]
status: aktiv
date: {{DATUM}}
---

# Sekretariat: Arbeitsweise

Claude arbeitet für mich wie ein Sekretariat. Eingerichtet am {{DATUM}}. Diese Notiz ist die Kurzfassung für mich, die vollständigen Anweisungen stehen im Skill `.claude/skills/sekretariat/SKILL.md`.

## Wer was macht

- **Das Sekretariat ist eine einzige Claude-Code-Sitzung** mit dem Namen „Sekretariat“. Sie ist in der Claude-App angepinnt und arbeitet in diesem Ordner.
- **Die anderen Sitzungen** machen ihre eigene Arbeit. Steht eine Frist an, wartet eine Sitzung auf mich oder ist etwas dringend, schicken sie dem Sekretariat eine kurze Nachricht. Das steht in `~/.claude/CLAUDE.md`.
- **Das Sekretariat kann in alle Sitzungen hineinschauen** und sammelt, wo eine Antwort von mir fehlt oder etwas hängt.

## Was das Sekretariat macht

- Behält Fristen, offene Rückfragen und lose Enden im Blick: [[Sekretariat - Wiedervorlage]], [[Sekretariat - Rücksprache]]
- Bereitet vor statt zu fragen. Wenn ich entscheiden muss: ein Satz zur Lage, eine Empfehlung, Knöpfe
- Lernt dazu, wie ich arbeiten will, und schreibt es ins [[Sekretariat - Lernbuch]]. Was dort steht, kann ich jederzeit ändern

## Termine und Erinnerungen

- To-dos mit Datum: Apple Erinnerungen, eine Liste je Thema ({{LISTEN_TEXT}})
- Feste Termine: Apple Kalender
- Was ich sage, trägt das Sekretariat sofort ein. Daten, die es selbst vorschlägt, zeigt es mir vorher

## Spielregeln

- Antworten kurz, höchstens 5 Zeilen
- Höchstens eine Frage auf einmal
- Höchstens 2 Mitteilungen am Tag, keine zwischen 21 und 8 Uhr, nie dasselbe zweimal
- In Mitteilungen keine Details zu Gesundheit oder Geld
- E-Mails nur vorbereiten, ich schicke selbst

## So nutze ich es

| Ich sage | Sekretariat macht |
|---|---|
| „Lage“ oder „Was liegt an?“ | Fristen heute, was auf mich wartet, ein Vorschlag |
| „Guter Tag“ | ein nächster Schritt |
| „Schlechter Tag“ | nur Fristen, sonst Ruhe |
| „Rundgang“ | schaut sofort in alle Sitzungen |
| „Weck <Sitzung>“ | weckt genau diese Sitzung, danach ist sie vom iPhone erreichbar |
| Einfall, Termin, Brief | legt es ab und sagt kurz wo |

## Takt (ab Stufe Plus)

- Rundgang jede Stunde von 8 bis 20 Uhr (geplante Aufgabe „sekretariat-rundgang“, läuft nur bei offener Claude-App). Ein Bote sieht alle Sitzungen, neue Mails und Termine durch und weckt das Sekretariat nur, wenn es etwas Neues gibt
- Um 9 und 17 Uhr der volle Rundgang mit Abgleich der Erinnerungen
- Um 17 Uhr prüft das Sekretariat das Wochenlimit. Wird es knapp, läuft der Rundgang nur noch um 9, 13 und 17 Uhr
- Zusätzlich sofort, wenn eine andere Sitzung sich meldet
- Sonntags um 17 Uhr der Wochencheck
- Nachts zwischen 21 und 8 Uhr keine Mitteilungen

## Warum so

Gute Assistenzen denken voraus, nehmen Arbeit ab, bündeln Rückfragen und kommen mit einer Empfehlung statt mit einer offenen Frage. Ein kurzer, fester Abgleich spart mehr Zeit als viele einzelne Störungen.
