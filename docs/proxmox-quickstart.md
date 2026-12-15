# 🎧 MoinBeats – Proxmox Quick-Start

**Musik für deinen Stream: Song-Wünsche aus Twitch/Kick, Overlays für OBS und ein KI-DJ – als eigener Container auf deinem Proxmox.**

## Installieren

In der **Proxmox-Shell** (Weboberfläche → Node → Shell) als root:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/pmornhart/MoinBeats/main/proxmox/moinbeats.sh)"
```

Der Assistent fragt „Standard“ oder „Erweitert“ (ID, Hostname, CPU, RAM, Festplatte, Bridge, feste IP, VLAN, DNS, Port) und den Speicherort. Danach läuft alles von allein (ca. 3–5 Minuten).

## Ressourcen

| | Standard | Hinweis |
|---|---|---|
| CPU | 2 Kerne | 1 reicht im Betrieb |
| RAM | 2048 MB | der erste Bau braucht etwas mehr, im Betrieb ~150 MB |
| Festplatte | 8 GB | mehr, wenn du viel eigene Musik hochlädst |
| System | Debian 13 (LXC, unprivilegiert) | |
| Port | 3100 | |

## Danach

1. `http://<IP>:3100` im Browser öffnen.
2. Den **Einrichtungs-Code** eingeben, den das Skript am Ende zeigt, und ein Passwort festlegen.
3. Musik-Anbieter, Chat (Twitch/Kick), Overlays und KI-DJ im Dashboard einrichten.

Code vergessen? Im Container: `grep SETUP_CODE /opt/moinbeats/.env` (oder `journalctl -u moinbeats | grep Einrichtungs-Code`).

## Von außen erreichbar machen (für Spotify, Kick und Overlays übers Internet)

1. Reverse-Proxy (z. B. Nginx Proxy Manager) mit HTTPS auf `http://<IP>:3100` zeigen lassen, z. B. `musik.deine-domain.de`.
2. Im Container `/opt/moinbeats/.env` öffnen und `PUBLIC_URL=https://musik.deine-domain.de` setzen.
3. `systemctl restart moinbeats`

## Wichtige Pfade

| Was | Wo |
|---|---|
| Programm | `/opt/moinbeats` |
| Einstellungen | `/opt/moinbeats/.env` |
| Daten (Datenbank, eigene Musik) | `/opt/moinbeats/data` |
| Sicherungen vor Updates | `/opt/moinbeats/data/backups` (die letzten 5) |
| Dienst | `systemctl status moinbeats` · Protokoll `journalctl -u moinbeats -f` |

## Update

Im Dashboard: **Einstellungen → Update → „Auf … aktualisieren“**. Oder im Container:

```bash
update            # sichert, holt die neue Version, baut, startet neu, prüft
update --check    # nur schauen, ob es etwas Neues gibt
```

Startet die neue Version nicht, stellt `update` automatisch die alte wieder her (Code und Datenbank).

## Wenn etwas klemmt

- **„Der Host erreicht github.com nicht“:** Weboberfläche → Node → System → DNS (z. B. Router-IP oder 1.1.1.1) und Gateway prüfen.
- **Container bekommt kein Netzwerk:** Bridge, DHCP bzw. feste IP/Gateway und VLAN-Tag prüfen.
- **Seite geht nicht auf:** im Container `systemctl status moinbeats` und `journalctl -u moinbeats -n 50`.
- **Bau bricht ab (wenig RAM):** dem Container kurz mehr RAM geben (`pct set <ID> --memory 3072`) und `update --force`.
