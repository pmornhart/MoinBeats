# Fortschritt MoinBeats

Wunsch von Philip (15.12.2026): eigene Musik-Webseite für den Stream, alle Musik-Anbieter, alle gängigen Song-Befehle im Chat, KI-DJ per Prompt. Name: **MoinBeats**.

## Bausteine

- [x] **B1 Grundgerüst** (0.1.0) – Server, Webseite, Einrichtung/Anmeldung, Anbieter-Übersicht, Link-Erkennung
- [x] **B2 Warteschlange & Player** (0.2.0) – Wunschliste (sortieren, löschen, sperren), Player-Seite im Browser/OBS, eigene MP3s
- [x] **B3 YouTube / YouTube Music** (0.3.0) – Suche (API-Schlüssel), Links, Abspielen im Player
- [x] **B4 Spotify** (0.4.0) – Verbinden (PKCE), Läuft gerade, Warteschlange, Steuerung
- [x] **B5 Apple Music** (0.5.0) – Developer-Token aus .p8, Anmeldung mit MusicKit, Abspielen im Player, Suche
- [x] **B6 Deezer, TIDAL, SoundCloud** (0.6.0) – Deezer ohne Schlüssel, TIDAL mit App-Zugang, SoundCloud per Link; Abspielen über die Einbett-Player
- [x] **B7 Chat-Bot Twitch & Kick** (0.7.0) – Twitch (EventSub-WebSocket) und Kick (Webhook mit Signatur), 15 Befehle mit Zweitnamen, Rechte, eigene Namen, Wartezeit, Test-Chat
- [x] **B8 Desktop-Helfer für Windows** (0.8.0) – .cmd zum Doppelklicken (PowerShell + Windows-Mediensteuerung), „Läuft gerade“ und Steuerung für jeden Player am PC, auch per Chat
- [x] **B9 KI-DJ** (0.9.0) – Seite „KI-DJ“ und `!dj` im Chat; Claude (offizielles SDK) oder OpenAI-kompatibel (OpenAI, Gemini, Groq, OpenRouter, Ollama)
- [x] **B10 Overlays** (0.10.0) – Läuft gerade, Als Nächstes, Wunsch-Hinweis für OBS; 4 Stile, Live-Vorschau
- [x] **B11 Installation & Update** (0.11.0) – Proxmox-Einzeiler (LXC), install.sh, Docker, Update-Knopf mit Sicherung und Rückfall
- [x] **B12 Anbindung an Moin_Julia** (0.12.0) und Gesamttest – Moin_Julia 0.78.0 reicht Musik-Befehle per Schlüssel weiter

## Geplante Chat-Befehle
`!sr` / `!songrequest` (Suche oder Link), `!song` / `!currentsong`, `!queue` / `!songlist`, `!wrongsong` / `!removesong`, `!mysong` (eigene Position), `!lastsong`, `!skip`, `!voteskip`, `!pause`, `!play`, `!volume`, `!srclear`, `!sron` / `!sroff`, `!dj <wunsch>`.
Philips bisheriges Tool („MrBoostLive“?) ist noch unbekannt – die Befehle werden abgeglichen, sobald er die Liste schickt.

## Neue Wünsche (ans Ende anhängen)
- [x] **Kostenlose NVIDIA-Schlüssel (Wunsch Philip, 17.12.)** (0.12.1) – KI-DJ mit build.nvidia.com; in Moin_Julia 0.78.1 auch für Julia
