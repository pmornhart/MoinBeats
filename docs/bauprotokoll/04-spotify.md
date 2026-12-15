# 04 – Spotify (0.4.0)

**Datum:** 15.12.2026

## Was gebaut wurde
- **Anmeldung** (`providers/spotify.ts`, `SpotifyClient`): Authorization Code mit PKCE. Client-ID/Secret als Anbieter-Felder (Secret geheim). Anmelde-„state“ gilt 10 Minuten und nur einmal. Tokens in der Datenbank (`spotify.tokens`), Erneuerung 1 Minute vor Ablauf und nach einem 401.
- Verständliche Fehler: Premium fehlt (403), kein Gerät offen (404), Spotify bremst (429), Konto nicht in „User Management“ (403 bei `/me`).
- **Links und Suche** über die Web API (`/tracks`, `/search`, Markt des Kontos).
- **Dirigent** (`spotify-conductor.ts`): Ist der aktuelle Wunsch ein Spotify-Song, startet MoinBeats ihn in der Spotify-App (`PUT /me/player/play` mit der Song-URI), fragt alle 3 s den Zustand ab und schaltet weiter, wenn der Song zu Ende ist (anderer Song oder gestoppt bei Position 0, nachdem er lief). Kommt danach ein YouTube- oder eigener Song, wird Spotify angehalten. So geht eine **gemischte Warteschlange**.
- Ist kein Gerät offen, bleibt der Wunsch stehen und MoinBeats versucht es alle 3 s neu (statt alles zu überspringen).
- Pause/Weiter/Lautstärke werden an Spotify weitergegeben; der Spotify-Zustand erscheint im Dashboard, zählt aber nicht als „Player-Fenster offen“.
- Webseite: Spotify-Kasten mit Anleitung und exakter Redirect-URI, „Mit Spotify verbinden“, „Verbindung prüfen“, „Trennen“ (mit Nachfrage). Das Player-Fenster zeigt bei Spotify-Songs „Läuft in deiner Spotify-App“.
- Standard-Adresse jetzt `http://127.0.0.1:3100`, weil Spotify seit 2025 kein `localhost` mehr als Redirect-URI erlaubt.

## Fehler gefunden und behoben
- Der Player stürzte ab („pauseVideo is not a function“), wenn der Song wechselte, während der YouTube-Player noch lud. Jetzt wird das YouTube-Objekt erst nach `onReady` benutzt; `onReady` übernimmt den dann aktuellen Song.

## Tests
- 21 Unit/API-Tests, darunter ein falsches Spotify: Anmeldung mit PKCE, state nur einmal, Token-Erneuerung nach 401, Suche, Dirigent (kein Gerät → später nochmal, Ende erkennen, Überspringen hält Spotify an).
- Klick-Test 20/20: Spotify einrichten, Redirect-URI, Verbinden-Link führt zu Spotify mit der Client-ID, abgelaufene Anmeldung wird erklärt, Secret nie in der Seite.

## Grenzen
- Nicht mit einem echten Spotify-Konto getestet (braucht Philips App + Premium).
- Zwischen zwei Spotify-Songs entsteht eine kurze Pause (bis zu 3 s Abfrage-Abstand).

![Anbieter-Seite mit Spotify](img/04-anbieter-spotify.png)
