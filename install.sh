#!/usr/bin/env bash
# MoinBeats – Installation auf Debian/Ubuntu (im Proxmox-Container oder auf jedem Server).
#   bash -c "$(curl -fsSL https://raw.githubusercontent.com/pmornhart/MoinBeats/main/install.sh)"
# Einstellbar über Umgebungsvariablen: MB_REPO, MB_BRANCH, MB_DIR, MB_PORT, MB_PUBLIC_URL, MB_GIT_URL (eigener Fork/Spiegel)
set -Eeuo pipefail

MB_REPO="${MB_REPO:-pmornhart/MoinBeats}"
MB_BRANCH="${MB_BRANCH:-main}"
MB_DIR="${MB_DIR:-/opt/moinbeats}"
MB_PORT="${MB_PORT:-3100}"
MB_USER="moinbeats"
NODE_MAJOR=24

ok()   { echo -e " \e[32m✔\e[0m $*"; }
info() { echo -e " \e[36m➜\e[0m $*"; }
fail() { echo -e " \e[31m✖\e[0m $*" >&2; exit 1; }
trap 'fail "Abgebrochen in Zeile $LINENO – siehe Meldung oben."' ERR

[[ $EUID -eq 0 ]] || fail "Bitte als root ausführen."
command -v apt-get >/dev/null || fail "Nur für Debian/Ubuntu (apt). Für alles andere: Docker, siehe README."

info "Pakete installieren …"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl git ca-certificates >/dev/null
ok "Pakete da"

if ! command -v node >/dev/null || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt $NODE_MAJOR ]]; then
  info "Node.js ${NODE_MAJOR} installieren …"
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
ok "Node.js $(node -v)"

if [[ -d "$MB_DIR/.git" ]]; then
  info "MoinBeats ist schon da – hole den neuesten Stand …"
  git -C "$MB_DIR" fetch --quiet origin "$MB_BRANCH"
  git -C "$MB_DIR" reset --quiet --hard "origin/$MB_BRANCH"
else
  info "MoinBeats herunterladen …"
  git clone --quiet --branch "$MB_BRANCH" "${MB_GIT_URL:-https://github.com/${MB_REPO}.git}" "$MB_DIR"
fi
ok "Code in $MB_DIR ($(cat "$MB_DIR/VERSION"))"

PNPM_VERSION="$(node -p "require('$MB_DIR/package.json').packageManager.split('@')[1]")"
command -v pnpm >/dev/null && [[ "$(pnpm -v)" == "$PNPM_VERSION" ]] || npm install -g --silent "pnpm@${PNPM_VERSION}" >/dev/null
info "Bauen (dauert 1–2 Minuten) …"
(cd "$MB_DIR" && pnpm install --frozen-lockfile --silent && pnpm build >/dev/null)
ok "Gebaut"

id "$MB_USER" >/dev/null 2>&1 || useradd --system --home-dir "$MB_DIR" --shell /usr/sbin/nologin "$MB_USER"
mkdir -p "$MB_DIR/data"
chown -R "$MB_USER:$MB_USER" "$MB_DIR/data"

if [[ ! -f "$MB_DIR/.env" ]]; then
  IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
  cat > "$MB_DIR/.env" <<ENV
# MoinBeats – Einstellungen (nach Änderungen: systemctl restart moinbeats)
PORT=${MB_PORT}
# Öffentliche Adresse ohne / am Ende. Mit Reverse-Proxy z. B. https://musik.deine-domain.de
PUBLIC_URL=${MB_PUBLIC_URL:-http://${IP:-127.0.0.1}:${MB_PORT}}
DATA_DIR=${MB_DIR}/data
SETUP_CODE=${MB_SETUP_CODE:-}
# Installationsart – schaltet den Update-Knopf im Dashboard frei
MB_INSTALL=lxc
ENV
fi
chown "root:$MB_USER" "$MB_DIR/.env"
chmod 640 "$MB_DIR/.env"
ok ".env angelegt"

cat > /etc/systemd/system/moinbeats.service <<UNIT
[Unit]
Description=MoinBeats – Musik für Streamer
After=network-online.target
Wants=network-online.target

[Service]
User=${MB_USER}
WorkingDirectory=${MB_DIR}
ExecStart=$(command -v node) apps/server/src/main.ts
Restart=always
RestartSec=3
Environment=NODE_ENV=production
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=${MB_DIR}/data
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT

# Update-Knopf im Dashboard: MoinBeats legt data/.update-request an, systemd startet das Update als root.
cat > /etc/systemd/system/moinbeats-update.service <<UNIT
[Unit]
Description=MoinBeats-Update

[Service]
Type=oneshot
ExecStart=/usr/bin/update --quiet
UNIT
cat > /etc/systemd/system/moinbeats-update.path <<UNIT
[Unit]
Description=MoinBeats-Update auf Knopfdruck

[Path]
PathExists=${MB_DIR}/data/.update-request

[Install]
WantedBy=multi-user.target
UNIT

install -m 755 "$MB_DIR/update.sh" /usr/bin/update
ln -sf /usr/bin/update /usr/bin/moinbeats-update
systemctl daemon-reload
systemctl enable --now moinbeats.service moinbeats-update.path >/dev/null 2>&1
systemctl restart moinbeats.service
ok "Dienst läuft"

for _ in $(seq 1 30); do
  curl --noproxy "*" -fsS "http://127.0.0.1:${MB_PORT}/api/health" >/dev/null 2>&1 && break
  sleep 1
done
curl --noproxy "*" -fsS "http://127.0.0.1:${MB_PORT}/api/health" >/dev/null || fail "MoinBeats antwortet nicht – journalctl -u moinbeats zeigt warum."

URL="$(grep '^PUBLIC_URL=' "$MB_DIR/.env" | cut -d= -f2-)"
CODE="$(journalctl -u moinbeats --no-pager -n 50 2>/dev/null | grep -o 'Einrichtungs-Code für den ersten Start: .*' | tail -n1 | cut -d: -f2- | xargs || true)"
echo
echo -e " 🎧 \e[1mMoinBeats ist fertig!\e[0m"
echo "    Adresse:          ${URL}"
[[ -n "$CODE" ]] && echo "    Einrichtungs-Code: ${CODE}"
echo "    Update:           update   (oder im Dashboard unter Einstellungen)"
echo
