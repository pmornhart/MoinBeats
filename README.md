<div align="center">

# 🎧 MoinBeats

**Die Musik-Zentrale für deinen Stream – Song-Wünsche, „Läuft gerade“ und ein KI-DJ.**

![Version](https://img.shields.io/badge/version-0.10.0-ff4fa3) ![Node](https://img.shields.io/badge/node-24-7c5cff) ![Plattform](https://img.shields.io/badge/läuft_auf-Proxmox%20·%20Docker%20·%20Windows-3ddc97)

![Anbieter-Übersicht](docs/bauprotokoll/img/01-anbieter.png)

</div>

## ✨ Was MoinBeats kann

- 🎵 **Alle großen Musik-Anbieter:** Spotify, Apple Music, YouTube / YouTube Music, SoundCloud, Deezer, TIDAL, Amazon Music*, jeder Player am PC* und eigene MP3s
- 🙋 **Song-Wünsche aus dem Chat** (Twitch & Kick): `!sr`, `!song`, `!queue`, `!wrongsong`, `!skip`, `!voteskip` …
- ▶️ **Player** im Browser oder als OBS-Quelle
- 🤖 **KI-DJ:** „spiel was Ruhiges“ – Julia sucht passende Songs aus
- 🖼️ **Overlays** für OBS: „Läuft gerade“ (mit Cover und Fortschritt), „Als Nächstes“ und Wunsch-Hinweis – 4 Stile, eigene Farbe

\* über den Desktop-Helfer für Windows

> 🚧 MoinBeats wird gerade gebaut. Was schon geht, steht in [FORTSCHRITT.md](FORTSCHRITT.md).

## 🚀 Starten (Entwicklung)

```bash
pnpm install
pnpm build
cp .env.example .env   # anpassen
pnpm start             # http://localhost:3100
```

Beim ersten Start steht der **Einrichtungs-Code** im Log. Damit legst du auf der Webseite dein Passwort fest.

Proxmox-Einzeiler, Docker und Update-Befehl folgen in Baustein B11.

## 🧪 Tests

```bash
pnpm test
pnpm typecheck
node scripts/klicktest.mjs --url http://localhost:3100   # frischer Server mit SETUP_CODE=TEST-1234
```

---

<sub>Schwesterprojekt von [Moin_Julia](https://github.com/pmornhart/Moin_Julia) · Verfasst mit Claude 🤖</sub>
