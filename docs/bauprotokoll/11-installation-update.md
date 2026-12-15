# 11 – Installation & Update (0.11.0)

## Ziel
MoinBeats mit einem Befehl auf Proxmox installieren, alternativ mit Docker oder auf jedem Debian/Ubuntu-Server – und per Knopf aktualisieren, ohne Daten zu verlieren.

## Umsetzung
- **`proxmox/moinbeats.sh`** (auf dem Proxmox-Host, Stil wie die Community Scripts): prüft Proxmox 8/9, amd64, Internet/DNS; Standard (2 CPU, 2048 MB, 8 GB, DHCP) oder Erweitert; Speicher wählen; neuestes Debian-Template; unprivilegierter LXC mit `nesting=1`; wartet aufs Netzwerk; holt `install.sh` und startet es im Container mit einem frisch erzeugten Einrichtungs-Code. Bei einem Fehler fragt es, ob der halbe Container wieder weg soll.
- **`install.sh`** (im Container oder auf jedem Debian/Ubuntu): Node 24 von NodeSource, pnpm in der Version aus `package.json`, Code nach `/opt/moinbeats`, bauen, eigener Benutzer `moinbeats`, `.env` mit `PUBLIC_URL` (IP des Containers) und `MB_INSTALL=lxc`, systemd-Dienst mit Schutz (`ProtectSystem=strict`, nur `data/` beschreibbar). Lässt sich gefahrlos erneut ausführen.
- **`update.sh`** → `/usr/bin/update`: holt den neuen Stand, stoppt den Dienst, sichert Datenbank und `.env` nach `data/backups/<Zeit>` (die letzten 5 bleiben), baut, startet und prüft `/api/health`. Klappt etwas nicht, geht es automatisch zurück: alter Code, neu bauen, Datenbank aus der Sicherung, Neustart. `--check` sagt nur, ob es etwas Neues gibt; `--force` baut auch ohne neue Version neu. Läuft es aus dem Repo heraus, arbeitet es mit einer Kopie von sich selbst.
- **Update-Knopf:** Der Dienst läuft absichtlich nicht als root. Darum legt MoinBeats nur die Datei `data/.update-request` an; der systemd-Wächter `moinbeats-update.path` sieht sie und startet `moinbeats-update.service` (als root). Kein sudo nötig. Das Dashboard zeigt installierte und neueste Version (aus `VERSION` auf GitHub, 10 Minuten zwischengespeichert), den Knopf und das Protokoll; während des Neustarts wartet es und meldet sich, wenn die neue Version läuft.
- **Docker:** zweistufiges `Dockerfile` (bauen, dann nur Laufzeit-Pakete), läuft als Benutzer `node`, Daten im Volume `/data`, Healthcheck. `docker-compose.yml` mit Port und `PUBLIC_URL`. Bei Docker zeigt das Dashboard statt des Knopfs den passenden Befehl.

## Tests
- 3 neue Unit-Tests (Versionen vergleichen, neue Version erkennen mit Zwischenspeicher und Fehlern, Update nur bei LXC anstoßen, Protokoll lesen). Insgesamt 49.
- Klick-Test 28/28. Neu: Einstellungen → „Jetzt nach Updates suchen“ (nachgestelltes GitHub meldet 99.0.0) → Knopf → Update ist angefordert.
- `install.sh` echt in einem frischen Debian-13-Container: Pakete, Node 24 von NodeSource, Bau, Dienst als Benutzer `moinbeats`, Einrichtungs-Code, `/api/health` antwortet (systemd dabei durch ein kleines Ersatzskript gestartet, weil Container hier kein systemd haben).
- `update.sh` echt gegen ein lokales „GitHub“: Update 0.10.0 → 0.10.1 mit Sicherung; danach absichtlich kaputte Version 0.10.2 → Healthcheck schlägt fehl → automatisch zurück auf 0.10.1, läuft wieder.
- Docker-Image gebaut (475 MB) und mit `docker compose up -d` gestartet: „healthy“, läuft als `node`, Daten im Volume.
- `proxmox/moinbeats.sh` mit nachgestellten `pct`/`pveam`/`whiptail`-Befehlen durchlaufen; alle Skripte ohne Warnungen in shellcheck.

![Update in den Einstellungen](img/11-update.jpg)

## Grenzen (ehrlich)
- Auf einem echten Proxmox-Host noch nicht gelaufen – bitte einmal testen.
- Der Update-Knopf geht nur bei der Proxmox-/Linux-Installation (systemd). Bei Docker: `git pull && docker compose up -d --build`.
