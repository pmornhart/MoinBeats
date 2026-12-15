Lies zuerst den Projektstand: @STAND.md

# MoinBeats – Hinweise für Claude

- Musik-Zentrale für Streamer (Webseite): Song-Wünsche aus Twitch/Kick, „Läuft gerade“, Player, Overlays, KI-DJ. Gehört zur Familie von Moin_Julia (pmornhart/Moin_Julia).
- **Alle Musik-Anbieter** sollen gehen (Wunsch Philip): Spotify, Apple Music, YouTube/YouTube Music, SoundCloud, Deezer, TIDAL, Amazon Music (nur über Desktop-Helfer), jeder Player am PC, eigene Dateien. Grenzen ehrlich anzeigen.
- Arbeitsweise: Bausteine aus `FORTSCHRITT.md` der Reihe nach, pro Durchgang genau EIN Baustein, danach Commit + Push, nicht auf „weiter“ warten.
- Neue Wünsche von Philip ans ENDE der Liste in `FORTSCHRITT.md`; „dringend“ und Fehlermeldungen von seiner Installation sofort.
- Ideen nicht sofort bauen, sondern in `IDEEN.md` notieren.
- Nach jedem Baustein die Fortschrittsseite aktualisieren: https://claude.ai/artifact/2u5sw1KHxmZQXr62d2BgCf
- Bauprotokoll: `docs/bauprotokoll/NN-name.md` + Zeile in `docs/bauprotokoll/README.md`.
- Sprache: Oberfläche, Bot-Texte, Doku und Commits auf Deutsch.
- **Git-Texte:** Jede Commit-Message, jeder PR-/Issue-Text endet mit einer Leerzeile und `Verfasst mit Claude 🤖`. README hat den Hinweis als Fußzeile.
- **Repo ist öffentlich:** keine Secrets committen (`.env` und `data/` sind in `.gitignore`).
- Jede neue Version: `VERSION` hochzählen und Eintrag in `CHANGELOG.md`.
- Technik: Node 24 führt TypeScript direkt aus (Type-Stripping) – keine Enums, keine Parameter-Properties, Importe mit `.ts`-Endung.
