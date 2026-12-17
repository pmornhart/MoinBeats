<div align="center">

# 🎧 MoinBeats

**Die Musik-Zentrale für deinen Stream – Song-Wünsche, „Läuft gerade“ und ein KI-DJ.**

![Version](https://img.shields.io/badge/version-0.12.1-ff4fa3) ![Node](https://img.shields.io/badge/node-24-7c5cff) ![Plattform](https://img.shields.io/badge/läuft_auf-Proxmox%20·%20Docker%20·%20Windows-3ddc97)

![Anbieter-Übersicht](docs/bauprotokoll/img/01-anbieter.png)

</div>

## ✨ Was MoinBeats kann

- 🎵 **Alle großen Musik-Anbieter:** Spotify, Apple Music, YouTube / YouTube Music, SoundCloud, Deezer, TIDAL, Amazon Music*, jeder Player am PC* und eigene MP3s
- 🙋 **Song-Wünsche aus dem Chat** (Twitch & Kick): `!sr`, `!song`, `!queue`, `!wrongsong`, `!skip`, `!voteskip` …
- ▶️ **Player** im Browser oder als OBS-Quelle
- 🤖 **KI-DJ:** „spiel was Ruhiges“ – Julia sucht passende Songs aus (auch kostenlos mit einem NVIDIA-Schlüssel)
- 🖼️ **Overlays** für OBS: „Läuft gerade“ (mit Cover und Fortschritt), „Als Nächstes“ und Wunsch-Hinweis – 4 Stile, eigene Farbe
- 🤝 **Anbindung an [Moin_Julia](https://github.com/pmornhart/Moin_Julia):** Läuft Julia schon in deinem Chat, reicht sie die Musik-Befehle an MoinBeats weiter – kein zweiter Bot nötig
- 📦 **Ein Befehl zum Installieren** auf Proxmox (oder Docker), Update per Knopf mit Sicherung

\* über den Desktop-Helfer für Windows

> ✅ Alle geplanten Bausteine sind fertig (Verlauf in [FORTSCHRITT.md](FORTSCHRITT.md), Änderungen in [CHANGELOG.md](CHANGELOG.md)).

## 📦 Installation

### Proxmox (empfohlen) – ein Befehl in der Proxmox-Shell

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/pmornhart/MoinBeats/main/proxmox/moinbeats.sh)"
```

Legt einen Debian-Container an, installiert MoinBeats als Dienst und zeigt am Ende Adresse und Einrichtungs-Code.

| | Standard |
|---|---|
| CPU / RAM / Festplatte | 2 Kerne · 2048 MB · 8 GB |
| System | Debian 13 (LXC, unprivilegiert) |
| Port | **3100** → `http://<IP>:3100` |
| Programm / Daten | `/opt/moinbeats` · `/opt/moinbeats/data` |

Alles Weitere: [docs/proxmox-quickstart.md](docs/proxmox-quickstart.md)

### Docker

```bash
git clone https://github.com/pmornhart/MoinBeats.git && cd MoinBeats
docker compose up -d --build
docker compose logs moinbeats   # zeigt den Einrichtungs-Code
```

### Anderer Linux-Server (Debian/Ubuntu)

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/pmornhart/MoinBeats/main/install.sh)"
```

## 🔄 Update

- **Proxmox/Linux:** im Dashboard unter *Einstellungen → Update* auf den Knopf drücken – oder im Container `update` eingeben. Vorher wird gesichert; startet die neue Version nicht, geht es automatisch zurück zur alten.
- **Docker:** `git pull && docker compose up -d --build`

## 🚀 Starten (Entwicklung)

```bash
pnpm install
pnpm build
cp .env.example .env   # anpassen
pnpm start             # http://localhost:3100
```

Beim ersten Start steht der **Einrichtungs-Code** im Log. Damit legst du auf der Webseite dein Passwort fest.

## 🧪 Tests

```bash
pnpm test
pnpm typecheck
node scripts/klicktest.mjs --url http://localhost:3100   # frischer Server mit SETUP_CODE=TEST-1234
```

---

<sub>Schwesterprojekt von [Moin_Julia](https://github.com/pmornhart/Moin_Julia) · Verfasst mit Claude 🤖</sub>
