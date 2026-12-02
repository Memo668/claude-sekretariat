#!/bin/zsh
# Richtet das Sekretariat ein: fragt Name und Ordner ab, legt die Dateien aus den Vorlagen an
# und kopiert den Skill. Bestehende Dateien werden nicht ungefragt überschrieben.
#
#   zsh install.sh
#
# Ohne Rückfragen (z. B. zum Testen) gehen auch Umgebungsvariablen:
#   SEK_NAME, SEK_VAULT, SEK_ORDNER, SEK_LISTEN, SEK_CLAUDE_MD (j/n), SEK_PRO (j/n), SEK_PRO_DIR, SEK_UEBERSCHREIBEN (j/n)

setopt err_exit no_unset pipe_fail
HIER="${0:A:h}"

fehler() { print -r -- "Fehler: $*" >&2; exit 1 }
hinweis() { print -r -- "  $*" }

frage() {  # frage <Variable> <Text> <Vorgabe> [<Umgebungsvariable>]
  local var="$1" text="$2" vorgabe="$3" env="${4:-}" antwort=""
  if [[ -n "$env" && -n "${(P)env:-}" ]]; then
    antwort="${(P)env}"
  else
    if [[ -n "$vorgabe" ]]; then
      read -r "antwort?$text [$vorgabe]: " || true
    else
      read -r "antwort?$text: " || true
    fi
  fi
  [[ -z "$antwort" ]] && antwort="$vorgabe"
  typeset -g "$var=$antwort"
}

ja() {  # ja <Text> <Vorgabe j|n> [<Umgebungsvariable>]
  local a
  frage a "$1 (j/n)" "$2" "${3:-}"
  [[ "$a" == [jJyY]* ]]
}

pfad() {  # ~ am Anfang auflösen, abschließenden / entfernen
  local p="$1"
  [[ "$p" == "~" ]] && p="$HOME"
  [[ "$p" == "~/"* ]] && p="$HOME/${p#\~/}"
  p="${p%/}"
  print -r -- "$p"
}

[[ "$(uname)" == "Darwin" ]] || fehler "Das Sekretariat läuft nur auf einem Mac."
[[ -f "$HIER/skill/SKILL.md" ]] || fehler "Bitte install.sh aus dem heruntergeladenen Ordner starten (dort, wo auch skill/ liegt)."

print -r -- ""
print -r -- "Sekretariat einrichten"
print -r -- "======================"
print -r -- ""

# ---------- Fragen ----------

frage NAME "Dein Vorname" "" SEK_NAME
[[ -n "$NAME" ]] || fehler "Ohne Vornamen geht es nicht."
[[ "$NAME" != *[\'\"\\\|\`\$]* ]] || fehler "Bitte den Namen ohne Anführungszeichen, \\, |, \` oder \$."

frage VAULT "Ordner für deine Notizen (z. B. dein Obsidian-Vault)" "$HOME/Documents/Sekretariat" SEK_VAULT
VAULT=$(pfad "$VAULT")
[[ "$VAULT" == /* ]] || fehler "Bitte einen vollständigen Pfad angeben, z. B. ~/Documents/Notizen."
[[ "$VAULT" != *[\'\\]* ]] || fehler "Der Pfad darf kein ' und kein \\ enthalten."

frage ORDNER "Unterordner für die Sekretariat-Dateien" "Sekretariat" SEK_ORDNER
ORDNER="${ORDNER%/}"
[[ "$ORDNER" != *[\'\\]* && "$ORDNER" != /* ]] || fehler "Bitte einen einfachen Ordnernamen ohne ' und \\."

frage LISTEN "Erinnerungslisten, mit | getrennt" "Arbeit|Ämter & Verträge|Gesundheit|Sonstiges" SEK_LISTEN
[[ "$LISTEN" != *[\'\"\\\`\$]* ]] || fehler "Die Listennamen bitte ohne Anführungszeichen, \\, \` oder \$."
LISTEN=$(print -r -- "$LISTEN" | tr -s '|' | sed -e 's/^ *| *//' -e 's/ *| *$//' -e 's/ *| */|/g')
[[ "|$LISTEN|" == *"|Sonstiges|"* ]] || LISTEN="$LISTEN|Sonstiges"

ABLAGE="$VAULT/$ORDNER"
SKILL_DIR="$VAULT/.claude/skills/sekretariat"
DATUM=$(date +%Y-%m-%d)
LISTEN_TEXT=$(print -r -- "$LISTEN" | sed -e 's/|/“, „/g' -e 's/^/„/' -e 's/$/“/')
VORRANG=""
[[ "|$LISTEN|" == *"|Gesundheit|"* ]] && VORRANG="Gesundheit"
PRO_DIR="$HOME/Sekretariat-Pro"

typeset -A WERTE
WERTE=(
  NAME "$NAME"
  VAULT "$VAULT"
  ABLAGE "$ABLAGE"
  SKILL_DIR "$SKILL_DIR"
  LISTEN "$LISTEN"
  LISTEN_TEXT "$LISTEN_TEXT"
  VORRANG "$VORRANG"
  PROJEKT ""
  KALENDER_GESPERRT "Familie"
  DATUM "$DATUM"
)

fuellen() {  # fuellen <Quelle> <Ziel>: Platzhalter {{KEY}} ersetzen
  local text k
  text=$(<"$1")
  for k in ${(k)WERTE}; do
    text=${text//"{{$k}}"/${WERTE[$k]}}
  done
  print -r -- "$text" > "$2"
}

konfig() {  # konfig <Ziel>: alle Werte als KEY=Wert, ein schon eingetragener SITZUNG_LINK bleibt
  local link="" k
  [[ -f "$1" ]] && link=$(sed -n 's/^SITZUNG_LINK=//p' "$1" | tail -n 1)
  {
    print -r -- "# Einstellungen des Sekretariats, angelegt von install.sh am $DATUM."
    print -r -- "# SITZUNG_LINK trägt das Sekretariat bei der Einrichtung von Pro selbst ein."
    for k in ${(ok)WERTE}; do print -r -- "$k=${WERTE[$k]}"; done
    print -r -- "SITZUNG_LINK=$link"
  } > "$1"
}

# ---------- Dateien im Notizordner ----------

print -r -- ""
print -r -- "Dateien in $ABLAGE"
mkdir -p "$ABLAGE"
for q in "$HIER"/vorlagen/Sekretariat\ -\ *.md; do
  z="$ABLAGE/${q:t}"
  if [[ -e "$z" ]]; then
    hinweis "bleibt wie sie ist: ${q:t}"
  else
    fuellen "$q" "$z"
    hinweis "angelegt: ${q:t}"
  fi
done

# ---------- Skill ----------

print -r -- ""
if [[ -e "$SKILL_DIR/SKILL.md" ]]; then
  if ja "Der Skill ist schon da. Überschreiben? (Eine Sicherung bleibt daneben liegen)" "n" SEK_UEBERSCHREIBEN; then
    sicherung="$SKILL_DIR.sicherung-$(date +%Y%m%d-%H%M%S)"
    cp -R "$SKILL_DIR" "$sicherung"
    hinweis "Sicherung: $sicherung"
  else
    hinweis "Skill bleibt unverändert."
    SKILL_SPRINGEN=1
  fi
fi

# ---------- Hinweis für andere Sitzungen ----------

print -r -- ""
CLAUDE_MD="$HOME/.claude/CLAUDE.md"
if [[ -f "$CLAUDE_MD" ]] && grep -q '^# Sekretariat' "$CLAUDE_MD"; then
  hinweis "~/.claude/CLAUDE.md hat schon einen Abschnitt „Sekretariat“, bleibt unverändert."
elif ja "Sollen deine anderen Claude-Sitzungen dem Sekretariat Fristen melden? (ergänzt ~/.claude/CLAUDE.md)" "j" SEK_CLAUDE_MD; then
  mkdir -p "$HOME/.claude"
  tmp="$(mktemp)"
  fuellen "$HIER/vorlagen/CLAUDE-Abschnitt.md" "$tmp"
  cat "$tmp" >> "$CLAUDE_MD"
  rm -f "$tmp"
  hinweis "Abschnitt „Sekretariat“ an ~/.claude/CLAUDE.md angehängt."
fi

# ---------- Stufe Pro (optional) ----------

print -r -- ""
if ja "Stufe Pro vorbereiten (Ampel, Mac-App, Sofort-Dienst)? Geht auch später." "n" SEK_PRO; then
  frage PRO_DIR "Ordner für Pro" "$PRO_DIR" SEK_PRO_DIR
  PRO_DIR=$(pfad "$PRO_DIR")
  [[ "$PRO_DIR" == /* && "$PRO_DIR" != *[\'\\]* ]] || fehler "Bitte einen vollständigen Pfad ohne ' und \\."
  WERTE[PRO_DIR]="$PRO_DIR"
  if [[ -e "$PRO_DIR" ]]; then
    ja "$PRO_DIR gibt es schon. Trotzdem hineinkopieren? (Dateien mit gleichem Namen werden ersetzt)" "n" SEK_UEBERSCHREIBEN || fehler "Abgebrochen, nichts an Pro geändert."
  fi
  mkdir -p "$PRO_DIR"
  (cd "$HIER/pro" && find . -type f ! -name '.DS_Store') | while read -r datei; do
    datei="${datei#./}"
    mkdir -p "$PRO_DIR/${datei:h}"
    if [[ "$datei" == app/src/* ]]; then
      cp "$HIER/pro/$datei" "$PRO_DIR/$datei"   # füllt build.mjs aus sekretariat.konfig (Pfade als ~/…)
    else
      fuellen "$HIER/pro/$datei" "$PRO_DIR/$datei"
    fi
  done
  konfig "$PRO_DIR/sekretariat.konfig"
  hinweis "Pro liegt in $PRO_DIR. Weiter geht es mit: Sag dem Sekretariat „Richte Pro ein“."
else
  WERTE[PRO_DIR]="$PRO_DIR"
fi

# ---------- Skill schreiben (nennt den Pro-Ordner auch, wenn Pro noch nicht eingerichtet ist) ----------

if [[ -z "${SKILL_SPRINGEN:-}" ]]; then
  mkdir -p "$SKILL_DIR"
  fuellen "$HIER/skill/SKILL.md" "$SKILL_DIR/SKILL.md"
  fuellen "$HIER/skill/erinnerung.js" "$SKILL_DIR/erinnerung.js"
  fuellen "$HIER/bote/bote.md" "$SKILL_DIR/bote.md"
  konfig "$SKILL_DIR/sekretariat.konfig"
  print -r -- ""
  print -r -- "Skill in $SKILL_DIR"
  hinweis "angelegt: SKILL.md, erinnerung.js, bote.md, sekretariat.konfig"
fi

# ---------- Fertig ----------

print -r -- ""
print -r -- "Fertig. So geht es weiter (Details in der README):"
print -r -- "  1. Claude-App öffnen, Tab „Code“, neue Sitzung im Ordner:"
print -r -- "     $VAULT"
print -r -- "  2. Die Sitzung „Sekretariat“ nennen und anpinnen."
print -r -- "  3. In die Sitzung schreiben: Richte dich ein"
print -r -- ""
