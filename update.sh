#!/usr/bin/env bash
# MoinBeats – Update. Im Container einfach: update
#   update            Update mit Sicherung, Neustart und Prüfung (bei Fehler zurück zur alten Version)
#   update --check    nur schauen, ob es eine neue Version gibt
#   update --force    auch ohne neue Version neu bauen
set -Eeuo pipefail

MB_DIR="${MB_DIR:-/opt/moinbeats}"
MB_SERVICE="${MB_SERVICE:-moinbeats}"
KEEP_BACKUPS=5
CHECK=0; FORCE=0; QUIET=0
for arg in "$@"; do
  case "$arg" in
    --check) CHECK=1 ;;
    --force) FORCE=1 ;;
    --quiet) QUIET=1 ;;
    -h|--help) sed -n '2,6p' "$0"; exit 0 ;;
    *) echo "Unbekannte Option: $arg"; exit 2 ;;
  esac
done

# Läuft das Skript direkt aus dem Repo, würde git es mitten im Lauf ändern – darum erst eine Kopie.
if [[ "$(readlink -f "$0")" == "$(readlink -f "$MB_DIR")"/* && -z "${MB_REEXEC:-}" ]]; then
  copy="$(mktemp)"; cp "$0" "$copy"; MB_REEXEC=1 exec bash "$copy" "$@"
fi

[[ $EUID -eq 0 || -n "${MB_TEST:-}" ]] || { echo "Bitte als root ausführen."; exit 1; }
cd "$MB_DIR"
DATA="$MB_DIR/data"
LOG="$DATA/update.log"
mkdir -p "$DATA"
rm -f "$DATA/.update-request"
# Ausgabe auch ins Protokoll (das Dashboard zeigt es an).
[[ $CHECK -eq 1 ]] || { : > "$LOG"; exec > >(tee -a "$LOG") 2>&1; }

say() { [[ $QUIET -eq 1 && "${2:-}" != "!" ]] || echo "$(date '+%H:%M:%S') $1"; }
PORT="$(grep -E '^PORT=' .env 2>/dev/null | cut -d= -f2 || true)"; PORT="${PORT:-3100}"

# Dienst steuern (für Tests ersetzbar).
svc() {
  if [[ -n "${MB_TEST:-}" ]]; then eval "${MB_SVC_CMD:-true} $1"; else systemctl "$1" "$MB_SERVICE"; fi
}
healthy() {
  for _ in $(seq 1 "${MB_HEALTH_TRIES:-40}"); do
    curl --noproxy "*" -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}
build() {
  local pnpm_version
  pnpm_version="$(node -p "require('./package.json').packageManager.split('@')[1]")"
  command -v pnpm >/dev/null && [[ "$(pnpm -v)" == "$pnpm_version" ]] || npm install -g --silent "pnpm@${pnpm_version}" >/dev/null
  pnpm install --frozen-lockfile --silent
  pnpm build >/dev/null
}

BRANCH="$(git rev-parse --abbrev-ref HEAD)"
git fetch --quiet origin "$BRANCH"
OLD="$(git rev-parse HEAD)"
NEW="$(git rev-parse "origin/$BRANCH")"
OLD_VERSION="$(cat VERSION)"
NEW_VERSION="$(git show "origin/$BRANCH:VERSION")"

if [[ $CHECK -eq 1 ]]; then
  if [[ "$OLD" == "$NEW" ]]; then echo "Aktuell: ${OLD_VERSION}"; exit 0; fi
  echo "Neue Version: ${NEW_VERSION} (installiert: ${OLD_VERSION})"; exit 10
fi
if [[ "$OLD" == "$NEW" && $FORCE -eq 0 ]]; then say "Schon aktuell (${OLD_VERSION})." "!"; exit 0; fi

say "Update ${OLD_VERSION} → ${NEW_VERSION} …" "!"
STAMP="$(date '+%Y-%m-%d_%H-%M-%S')"
BACKUP="$DATA/backups/$STAMP"
svc stop
mkdir -p "$BACKUP"
cp -a "$DATA"/moinbeats.db* "$BACKUP"/ 2>/dev/null || true
cp -a .env "$BACKUP"/ 2>/dev/null || true
echo "$OLD" > "$BACKUP/commit"
say "Sicherung: $BACKUP"
# Alte Sicherungen aufräumen (die neuesten ${KEEP_BACKUPS} bleiben).
find "$DATA/backups" -mindepth 1 -maxdepth 1 -type d | sort | head -n -"$KEEP_BACKUPS" | xargs -r rm -rf

rollback() {
  say "❌ Update fehlgeschlagen – zurück zu ${OLD_VERSION} …" "!"
  git reset --quiet --hard "$OLD"
  build || true
  cp -a "$BACKUP"/moinbeats.db* "$DATA"/ 2>/dev/null || true
  [[ -n "${MB_TEST:-}" ]] || chown -R moinbeats:moinbeats "$DATA" 2>/dev/null || true
  svc start
  healthy && say "Alte Version läuft wieder." "!" || say "Auch die alte Version startet nicht – bitte journalctl -u ${MB_SERVICE} ansehen." "!"
  exit 1
}
trap rollback ERR

git reset --quiet --hard "origin/$BRANCH"
say "Code geholt ($(git rev-parse --short HEAD))"
build
say "Gebaut"
if [[ -z "${MB_TEST:-}" ]]; then
  install -m 755 update.sh /usr/bin/update.new && mv -f /usr/bin/update.new /usr/bin/update
  chown -R moinbeats:moinbeats "$DATA" 2>/dev/null || true
fi
svc start
healthy || false
trap - ERR
say "✅ Fertig – MoinBeats ${NEW_VERSION} läuft." "!"
