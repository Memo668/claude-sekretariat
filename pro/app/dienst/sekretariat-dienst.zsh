#!/bin/zsh
# Sekretariat-Dienst für die App „Sekretariat“.
#
# Läuft als Hintergrundaufgabe der Sitzung „Sekretariat“ und damit mit deren Rechten
# für Erinnerungen und Kalender (die Claude-App selbst darf beides nicht lesen).
#
#   zsh sekretariat-dienst.zsh pruefen    sagt, ob der Dienst läuft (Vordergrund, endet sofort)
#   zsh sekretariat-dienst.zsh            der Dienst selbst (im Hintergrund starten)
#
# Was er tut:
#   1. Jede Minute: Erinnerungen der Sekretariat-Listen und die Kalendertermine der nächsten
#      14 Tage (ohne gesperrte Kalender, Google und Geburtstage) nach ../laufzeit/ schreiben. Die App liest sie dort.
#   2. Hakt eine Erinnerung ab, wenn du das in der App angeklickt hast (Zeile „Erinnerung · Titel [ID]“).
#   3. Fragt macOS einmal nach Kalenderzugriff, wenn du in der App „Kalender freigeben“ drückst.
#   4. Endet, sobald du in der App etwas eingibst, worauf das Sekretariat reagieren soll, und gibt
#      diese Zeilen aus. Das weckt das Sekretariat. Es antwortet mit einer Zeile „· Sekretariat ·“ in der
#      Antworten-Datei und startet den Dienst neu.
#
# Er ändert keine Datei im Vault. Er schreibt nur in ../laufzeit/.

setopt no_unset pipe_fail
export LC_ALL=de_DE.UTF-8 2>/dev/null

HIER="${0:A:h}"
# Für den Prüfstand umlenkbar: SEK_LAUFZEIT, SEK_ANTWORTEN, SEK_TROCKEN=1 (hakt nichts ab, fragt nichts an)
LZ="${SEK_LAUFZEIT:-${HIER:h}/laufzeit}"
# Diese Werte setzt install.sh.
NAME='{{NAME}}'
ABLAGE='{{ABLAGE}}'
SKILL_DIR='{{SKILL_DIR}}'
ANTW="${SEK_ANTWORTEN:-$ABLAGE/Sekretariat - Antworten.md}"
TROCKEN="${SEK_TROCKEN:-0}"
ERINNERUNG="$SKILL_DIR/erinnerung.js"
KALENDER="$HIER/kalender.js"
PIDDATEI="$LZ/dienst.pid"
TAKT=2          # Sekunden zwischen zwei Blicken in die Antworten-Datei
DATEN_TAKT=60   # Sekunden zwischen zwei Abzügen von Erinnerungen und Kalender

mkdir -p "$LZ"

laeuft() {
  [[ -f "$PIDDATEI" ]] || return 1
  local p
  p=$(<"$PIDDATEI")
  [[ "$p" == <-> ]] && kill -0 "$p" 2>/dev/null && ps -o command= -p "$p" | grep -q "sekretariat-dienst"
}

if [[ "${1:-}" == "pruefen" ]]; then
  if laeuft; then
    alter="?"
    [[ -f "$LZ/dienst.json" ]] && alter=$(( $(date +%s) - $(stat -f %m "$LZ/dienst.json") ))
    print -r -- "Dienst läuft (PID $(<"$PIDDATEI"), letzter Puls vor ${alter} s)."
  else
    print -r -- "Dienst läuft nicht."
  fi
  exit 0
fi

if laeuft; then
  print -r -- "Dienst läuft schon (PID $(<"$PIDDATEI")). Nichts zu tun."
  exit 0
fi
print -r -- $$ > "$PIDDATEI"

schreibe_atomar() {  # schreibe_atomar <Ziel>  (Inhalt von stdin)
  local tmp="$1.tmp.$$"
  cat > "$tmp" && mv -f "$tmp" "$1"
}

SEIT=$(date +%s)
puls() {  # puls <zustand>
  printf '{"v":1,"zustand":"%s","pid":%d,"seit":%d,"puls":%d}\n' "$1" $$ "$SEIT" "$(date +%s)" | schreibe_atomar "$LZ/dienst.json"
}

daten() {
  local roh rc
  roh=$(/usr/bin/osascript -l JavaScript "$ERINNERUNG" list 2>&1); rc=$?
  if (( rc == 0 )); then
    print -r -- "$roh" | schreibe_atomar "$LZ/erinnerungen.txt"
    rm -f "$LZ/erinnerungen.fehler"
  else
    print -r -- "$roh" | tail -n 3 | schreibe_atomar "$LZ/erinnerungen.fehler"
  fi
  roh=$(/usr/bin/osascript -l JavaScript "$KALENDER" termine 14 2>&1); rc=$?
  if (( rc == 0 )) && [[ "$roh" == \{* ]]; then
    print -r -- "$roh" | schreibe_atomar "$LZ/kalender.json"
    rm -f "$LZ/kalender.fehler"
  else
    print -r -- "$roh" | tail -n 3 | schreibe_atomar "$LZ/kalender.fehler"
  fi
}

# Eingaben aus der App nach der letzten Antwort des Sekretariats.
# Ausgabe je Zeile: <Zeilennummer>\t<Zeile>
offene_zeilen() {
  [[ -f "$ANTW" ]] || return 0
  awk '
    /^- [0-9]+\.[0-9]+\. [0-9][0-9]:[0-9][0-9] · / {
      if ($0 ~ /^- [^·]+ · Sekretariat · /) { n = 0 }
      else { n++; z[n] = NR "\t" $0 }
    }
    END { for (i = 1; i <= n; i++) print z[i] }
  ' "$ANTW"
}

# Zeilen, die der Dienst selbst erledigt, merkt er sich hier (Zeilennummer + Zeile).
ERLEDIGT="$LZ/dienst-erledigt.txt"
touch "$ERLEDIGT"
schon_erledigt() { grep -qxF -- "$1" "$ERLEDIGT" }
merke() { print -r -- "$1" >> "$ERLEDIGT" }

selbst_erledigen() {  # selbst_erledigen <nr\tzeile>  → 0, wenn der Dienst sie erledigt (kein Wecken nötig)
  local eintrag="$1" zeile="${1#*$'\t'}" id
  if [[ "$zeile" == *" · Erinnerung · "* ]]; then
    schon_erledigt "$eintrag" && return 0
    id=$(print -r -- "$zeile" | sed -nE 's/.*\[([A-Za-z0-9-]{8,80})\]( · iPhone)?$/\1/p')
    if [[ -n "$id" ]] && grep -qF -- "| $id" "$LZ/erinnerungen.txt" 2>/dev/null \
       && grep -F -- "| $id" "$LZ/erinnerungen.txt" | grep -q '^\[ \]'; then
      if [[ "$TROCKEN" == 1 ]]; then print -r -- "done $id" >> "$LZ/trocken.log"; else /usr/bin/osascript -l JavaScript "$ERINNERUNG" done "$id" >/dev/null 2>&1; fi
      DATEN_JETZT=1
    fi
    merke "$eintrag"
    return 0
  fi
  if [[ "$zeile" == *" · Freigabe · Kalender"* ]]; then
    schon_erledigt "$eintrag" && return 0
    merke "$eintrag"
    if [[ "$TROCKEN" == 1 ]]; then print -r -- "freigeben" >> "$LZ/trocken.log"; else ( /usr/bin/osascript -l JavaScript "$KALENDER" freigeben >/dev/null 2>&1 ) & fi
    return 0
  fi
  if [[ "$zeile" == *" · Mappe · "*": Später (ruht bis "* ]]; then
    return 0
  fi
  return 1
}

trap 'rm -f "$PIDDATEI"; puls aus; exit 0' INT TERM HUP

puls "hört zu"
daten
letzte_daten=$(date +%s)
letzter_puls=$letzte_daten
letzte_mtime=""
DATEN_JETZT=0

while true; do
  jetzt=$(date +%s)
  mtime=$(stat -f %m "$ANTW" 2>/dev/null || print 0)
  if [[ "$mtime" != "$letzte_mtime" ]]; then
    letzte_mtime=$mtime
    wecken=()
    for e in "${(@f)$(offene_zeilen)}"; do
      [[ -z "$e" ]] && continue
      selbst_erledigen "$e" || wecken+=("${e#*$'\t'}")
    done
    if (( ${#wecken} )); then
      sleep 3   # kurz warten, falls gleich noch mehr kommt
      wecken=()
      for e in "${(@f)$(offene_zeilen)}"; do
        [[ -z "$e" ]] && continue
        selbst_erledigen "$e" || wecken+=("${e#*$'\t'}")
      done
      if (( ${#wecken} )); then
        puls "geweckt"
        rm -f "$PIDDATEI"
        print -r -- "Neu aus der App „Sekretariat“ (eigene Eingaben von $NAME):"
        for z in "${wecken[@]}"; do print -r -- "$z"; done
        print -r -- ""
        print -r -- "Danach: Antwortzeile „- T.M. HH:MM · Sekretariat · …“ per printf >> anhängen und den Dienst neu starten."
        exit 0
      fi
    fi
  fi
  if (( DATEN_JETZT || jetzt - letzte_daten >= DATEN_TAKT )); then
    daten; letzte_daten=$(date +%s); DATEN_JETZT=0
  fi
  if (( jetzt - letzter_puls >= 10 )); then
    puls "hört zu"; letzter_puls=$jetzt
  fi
  sleep $TAKT
done
