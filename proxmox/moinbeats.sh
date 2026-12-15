#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  MoinBeats – Proxmox VE Installer (LXC-Container)
#
#  In der Proxmox-Shell (als root):
#    bash -c "$(curl -fsSL https://raw.githubusercontent.com/pmornhart/MoinBeats/main/proxmox/moinbeats.sh)"
#
#  Bedienung angelehnt an die Proxmox VE Community Scripts
#  (github.com/community-scripts/ProxmoxVE, MIT) – eigenständig umgesetzt.
#  Alle var_*-Werte lassen sich per Umgebungsvariable vorbelegen.
# ─────────────────────────────────────────────────────────────────────────────
set -Eeuo pipefail

REPO="${MB_REPO:-pmornhart/MoinBeats}"
BRANCH="${MB_BRANCH:-main}"
RAW="https://raw.githubusercontent.com/${REPO}/${BRANCH}"
TITLE="MoinBeats Installer"

var_hostname="${var_hostname:-moinbeats}"
var_cpu="${var_cpu:-2}"
var_ram="${var_ram:-2048}"
var_disk="${var_disk:-8}"
var_bridge="${var_bridge:-vmbr0}"
var_net="${var_net:-dhcp}"
var_gateway="${var_gateway:-}"
var_vlan="${var_vlan:-}"
var_dns="${var_dns:-}"
var_port="${var_port:-3100}"

# ── Ausgabe ──────────────────────────────────────────────────────────────────
RD=$'\e[31m'; GN=$'\e[32m'; YW=$'\e[33m'; BL=$'\e[36m'; BD=$'\e[1m'; CL=$'\e[0m'
SPINNER_PID=""
MSG=""

spinner() {
  local frames='⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏' i
  while :; do
    for ((i = 0; i < ${#frames}; i++)); do
      printf '\r %s%s%s %s' "$YW" "${frames:i:1}" "$CL" "$MSG"
      sleep 0.1
    done
  done
}
stop_spinner() {
  if [[ -n "$SPINNER_PID" ]]; then
    kill "$SPINNER_PID" 2>/dev/null || true
    wait "$SPINNER_PID" 2>/dev/null || true
    SPINNER_PID=""
    printf '\r\e[2K'
  fi
}
msg_info()  { stop_spinner; MSG="$1"; spinner & SPINNER_PID=$!; }
msg_ok()    { stop_spinner; printf ' %s✓%s %s\n' "$GN" "$CL" "$1"; }
msg_warn()  { stop_spinner; printf ' %s!%s %s\n' "$YW" "$CL" "$1"; }
msg_error() { stop_spinner; printf ' %s✗%s %s\n' "$RD" "$CL" "$1" >&2; }

CTID=""
CT_CREATED=0
TMP_DIR="$(mktemp -d)"
chmod 700 "$TMP_DIR"
trap 'stop_spinner; rm -rf "$TMP_DIR"' EXIT

abort() {
  stop_spinner
  : >"$TMP_DIR/.aborted" 2>/dev/null || true
  [[ "$BASHPID" == "$$" ]] || exit 1
  printf '\n %sAbgebrochen – es wurde nichts verändert.%s\n\n' "$YW" "$CL"
  exit 0
}

on_error() {
  local line="$1" cmd="$2"
  [[ -f "$TMP_DIR/.aborted" ]] && abort
  msg_error "Fehler in Zeile ${line}: ${cmd}"
  if ((CT_CREATED)) && [[ -n "$CTID" ]]; then
    if whiptail --title "$TITLE" --yesno "Die Installation ist fehlgeschlagen.\n\nSoll der halb fertige Container ${CTID} wieder gelöscht werden?" 11 60 </dev/tty; then
      pct stop "$CTID" >/dev/null 2>&1 || true
      pct destroy "$CTID" --purge >/dev/null 2>&1 || true
      msg_ok "Container ${CTID} gelöscht"
    else
      msg_warn "Container ${CTID} bleibt zur Fehlersuche bestehen (pct enter ${CTID})."
    fi
  fi
  printf '\n Hilfe: docs/proxmox-quickstart.md im Repo (Abschnitt „Wenn etwas klemmt“).\n\n' >&2
  exit 1
}
trap 'on_error $LINENO "$BASH_COMMAND"' ERR

ask_input() { whiptail --title "$TITLE" --inputbox "$1" 11 70 "${2:-}" 3>&1 1>&2 2>&3 </dev/tty || abort; }

header() {
  clear
  cat <<'ART'

    __  ___      _       ____             __
   /  |/  /___  (_)___  / __ )___  ____ _/ /______
  / /|_/ / __ \/ / __ \/ __  / _ \/ __ `/ __/ ___/
 / /  / / /_/ / / / / / /_/ /  __/ /_/ / /_(__  )
/_/  /_/\____/_/_/ /_/_____/\___/\__,_/\__/____/

ART
  printf '   %sMusik für deinen Stream: Wünsche, Overlays, KI-DJ%s\n\n' "$BL" "$CL"
}

# ── Prüfungen ────────────────────────────────────────────────────────────────
preflight() {
  [[ $EUID -eq 0 ]] || { msg_error "Bitte als root in der Proxmox-Shell ausführen."; exit 1; }
  command -v pveversion >/dev/null 2>&1 || { msg_error "Das ist kein Proxmox-VE-Host (pveversion fehlt). Für andere Server: install.sh oder Docker."; exit 1; }
  local ver
  ver="$(pveversion | grep -oE 'pve-manager/[0-9]+\.[0-9]+' | cut -d/ -f2)"
  [[ "$ver" =~ ^(8|9)\. ]] || { msg_error "Proxmox VE ${ver:-?} wird nicht unterstützt (8.x oder 9.x)."; exit 1; }
  [[ "$(dpkg --print-architecture)" == "amd64" ]] || { msg_error "Nur amd64 wird unterstützt."; exit 1; }
  command -v whiptail >/dev/null 2>&1 || { msg_error "whiptail fehlt (apt install whiptail)."; exit 1; }
  [[ -r /dev/tty ]] || { msg_error "Kein Terminal – bitte in einer interaktiven Shell starten."; exit 1; }
  msg_ok "Proxmox VE ${ver} erkannt"
  if ! getent hosts github.com >/dev/null 2>&1; then
    msg_error "Der Host erreicht github.com nicht. Weboberfläche → Node → System → DNS/Netzwerk prüfen."
    exit 1
  fi
  msg_ok "Internet und DNS funktionieren"
  if [[ -z "$var_dns" ]]; then
    var_dns="$(awk '/^nameserver/ && $2 !~ /^127\./ {print $2; exit}' /etc/resolv.conf)"
    var_dns="${var_dns:-1.1.1.1}"
  fi
}

id_in_use() { pvesh get /cluster/resources --type vm --output-format json 2>/dev/null | grep -E "\"vmid\":${1}[,}]" >/dev/null; }

select_storage() {
  local content="$1" label="$2" lines=() name type avail
  while read -r name type _ _ _ avail _; do
    [[ -n "$name" ]] || continue
    lines+=("$name" "${type}, frei: $((avail / 1024 / 1024)) GB")
  done < <(pvesm status -content "$content" 2>/dev/null | awk 'NR>1')
  if ((${#lines[@]} == 0)); then
    msg_error "Kein Storage für den Inhalt ${content} gefunden."
    exit 1
  elif ((${#lines[@]} == 2)); then
    printf '%s' "${lines[0]}"
  else
    whiptail --title "$TITLE" --menu "Storage für ${label} wählen:" 16 70 6 "${lines[@]}" 3>&1 1>&2 2>&3 </dev/tty || abort
  fi
}

# ── Einstellungen ────────────────────────────────────────────────────────────
choose_settings() {
  whiptail --title "$TITLE" --yesno "MoinBeats auf diesem Proxmox-Host installieren?\n\nEs wird ein neuer LXC-Container (Debian) angelegt und MoinBeats darin als Dienst gestartet." 12 66 </dev/tty || abort
  local mode
  mode="$(whiptail --title "$TITLE" --menu "Einstellungen" 13 70 2 \
    "standard" "Standard (${var_cpu} CPU, ${var_ram} MB RAM, ${var_disk} GB, DHCP)" \
    "erweitert" "Erweitert – alles selbst festlegen" 3>&1 1>&2 2>&3 </dev/tty)" || abort

  CTID="${var_id:-$(pvesh get /cluster/nextid)}"
  if [[ "$mode" == "erweitert" ]]; then
    while :; do
      CTID="$(ask_input "ID für den Container:" "$CTID")"
      [[ "$CTID" =~ ^[0-9]+$ ]] && ((CTID >= 100)) && ! id_in_use "$CTID" && break
      whiptail --title "$TITLE" --msgbox "ID ${CTID} ist ungültig oder schon vergeben." 8 50 </dev/tty
    done
    var_hostname="$(ask_input "Hostname:" "$var_hostname")"
    var_cpu="$(ask_input "CPU-Kerne:" "$var_cpu")"
    var_ram="$(ask_input "RAM in MB (mind. 1024, für den ersten Bau 2048 empfohlen):" "$var_ram")"
    var_disk="$(ask_input "Festplatte in GB (mind. 6, mehr für eigene Musik):" "$var_disk")"
    var_bridge="$(ask_input "Netzwerk-Bridge:" "$var_bridge")"
    if whiptail --title "$TITLE" --yesno "IP-Adresse per DHCP beziehen?\n\n(Nein = feste IP eingeben)" 10 60 </dev/tty; then
      var_net="dhcp"
    else
      var_net="$(ask_input "Feste IP mit Netzmaske, z. B. 192.168.1.60/24:" "")"
      [[ "$var_net" =~ ^[0-9.]+/[0-9]+$ ]] || { msg_error "Ungültige IP: $var_net"; exit 1; }
      var_gateway="$(ask_input "Gateway, z. B. 192.168.1.1:" "")"
    fi
    var_vlan="$(ask_input "VLAN-Tag (leer = keins):" "$var_vlan")"
    var_dns="$(ask_input "DNS-Server (leer = wie der Host):" "$var_dns")"
    var_port="$(ask_input "Port für die Webseite:" "$var_port")"
  fi
  STORAGE="$(select_storage rootdir "die Container-Festplatte")"
  TEMPLATE_STORAGE="$(select_storage vztmpl "das Debian-Template")"
}

confirm() {
  local net="$var_net"
  [[ "$var_net" == "dhcp" ]] || net="${var_net} (GW ${var_gateway})"
  whiptail --title "$TITLE" --yesno "Bitte prüfen:\n
  Container-ID ... ${CTID}
  Hostname ....... ${var_hostname}
  CPU / RAM ...... ${var_cpu} Kerne / ${var_ram} MB
  Festplatte ..... ${var_disk} GB auf ${STORAGE}
  Netzwerk ....... ${var_bridge}, ${net}${var_vlan:+, VLAN ${var_vlan}}
  Port ........... ${var_port}
  Repository ..... ${REPO} (${BRANCH})

Jetzt installieren?" 19 70 </dev/tty || abort
}

new_setup_code() {
  local chars
  chars="$(head -c 600 /dev/urandom | tr -dc 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' | cut -c1-8)"
  printf '%s-%s' "${chars:0:4}" "${chars:4:4}"
}

create_lxc() {
  msg_info "Suche aktuelles Debian-Template"
  pveam update >/dev/null 2>&1 || true
  local template
  template="$(pveam available --section system | awk '{print $2}' | grep -E '^debian-13-standard_.*_amd64\.tar\.zst$' | sort -V | tail -n1 || true)"
  [[ -n "$template" ]] || template="$(pveam available --section system | awk '{print $2}' | grep -E '^debian-12-standard_.*_amd64\.tar\.zst$' | sort -V | tail -n1)"
  if ! pveam list "$TEMPLATE_STORAGE" 2>/dev/null | grep -F "$template" >/dev/null; then
    msg_info "Lade ${template} herunter"
    pveam download "$TEMPLATE_STORAGE" "$template" >/dev/null
  fi
  msg_ok "Template: ${template}"

  msg_info "Lege Container ${CTID} an"
  local net="name=eth0,bridge=${var_bridge},ip=${var_net}"
  [[ "$var_net" != "dhcp" && -n "$var_gateway" ]] && net+=",gw=${var_gateway}"
  [[ -n "$var_vlan" ]] && net+=",tag=${var_vlan}"
  pct create "$CTID" "${TEMPLATE_STORAGE}:vztmpl/${template}" \
    --hostname "$var_hostname" \
    --cores "$var_cpu" --memory "$var_ram" --swap 512 \
    --rootfs "${STORAGE}:${var_disk}" \
    --net0 "$net" --nameserver "$var_dns" \
    --unprivileged 1 --features nesting=1 \
    --ostype debian --onboot 1 --timezone host \
    --tags moinbeats \
    --description "MoinBeats · Musik für Streamer · github.com/${REPO}" >/dev/null
  CT_CREATED=1
  msg_ok "Container ${CTID} angelegt (unprivilegiert)"

  msg_info "Starte Container und warte auf Netzwerk"
  pct start "$CTID"
  local i
  for i in $(seq 1 60); do
    pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1 && break
    sleep 2
    ((i == 60)) && { msg_error "Der Container bekommt kein Netzwerk (Bridge/DHCP/VLAN prüfen)."; false; }
  done
  msg_ok "Netzwerk steht ($(pct exec "$CTID" -- hostname -I | awk '{print $1}'))"

  msg_info "Hole Installationsskript"
  pct exec "$CTID" -- bash -c "apt-get update -qq && apt-get install -y -qq curl ca-certificates >/dev/null"
  curl -fsSL "${RAW}/install.sh" -o "$TMP_DIR/install.sh"
  pct push "$CTID" "$TMP_DIR/install.sh" /root/moinbeats-install.sh --perms 700
  stop_spinner
  SETUP_CODE="$(new_setup_code)"
  pct exec "$CTID" -- env MB_REPO="$REPO" MB_BRANCH="$BRANCH" MB_PORT="$var_port" MB_SETUP_CODE="$SETUP_CODE" bash /root/moinbeats-install.sh
  CT_IP="$(pct exec "$CTID" -- hostname -I | awk '{print $1}')"
}

summary() {
  local url="http://${CT_IP:-<IP>}:${var_port}"
  cat <<EOF

 ${GN}${BD}✓ MoinBeats ist installiert!${CL}

 ${BD}Jetzt einrichten – im Browser:${CL}
   1. Öffnen ............ ${BL}${url}${CL}
   2. Einrichtungs-Code . ${YW}${BD}${SETUP_CODE}${CL}
   3. Passwort festlegen – fertig. Danach Musik-Anbieter und Chat einrichten.

 ${BD}Von außen (Spotify, Kick, Overlays über das Internet)${CL}
   • Reverse-Proxy (z. B. Nginx Proxy Manager) auf ${url} zeigen lassen, mit HTTPS
   • Im Container in /opt/moinbeats/.env PUBLIC_URL=https://musik.deine-domain.de setzen,
     dann: systemctl restart moinbeats

 ${BD}Verwaltung${CL}
   Konsole ..... pct enter ${CTID}
   Status ...... systemctl status moinbeats
   Protokoll ... journalctl -u moinbeats -f
   Update ...... update   (oder im Dashboard: Einstellungen → Update)


EOF
}

main() {
  header
  preflight
  choose_settings
  confirm
  header
  create_lxc
  summary
}

main "$@"
