# 06 – Deezer, TIDAL, SoundCloud (0.6.0)

## Ziel
Drei weitere Anbieter in die gemischte Warteschlange bringen: Wünsche per Link (und Suche, wo es geht) und Abspielen im Player-Fenster.

## Umsetzung
- `apps/server/src/providers/web-embeds.ts`
  - **Deezer:** öffentliche API `api.deezer.com` ohne Schlüssel. Unbekannte IDs liefern 200 mit `error`-Feld, das wird abgefangen. Songs mit `readable: false` (im Land gesperrt) werden gleich abgelehnt.
  - **SoundCloud:** oEmbed (`soundcloud.com/oembed`) liefert „Titel by Künstler“. Neue API-Schlüssel vergibt SoundCloud nicht mehr, deshalb nur Links. Die Länge ist erst beim Abspielen bekannt.
  - **TIDAL:** Client-Credentials-Token von `auth.tidal.com` (wird zwischengespeichert), dann `openapi.tidal.com/v2` im JSON:API-Format (`/tracks/{id}?include=artists`, Suche über `/searchResults/{q}?include=tracks`). Land wählbar, Standard DE.
- `apps/web/src/engines/embeds.ts` + `PlayerView.tsx`
  - SoundCloud: Einbett-Player plus Widget-API (`w.soundcloud.com/player/api.js`). Ende (FINISH), Pause, Weiter und Lautstärke gehen.
  - Deezer (`widget.deezer.com`) und TIDAL (`embed.tidal.com`) haben keine Steuer-API. Das Ende wird über die Songlänge plus 4 s Ladepuffer erkannt. Pause aus dem Dashboard hält nur diese Uhr an, nicht den fremden Player.
- Core: Deezer und TIDAL melden ehrlich `control: false` und `volume: false`.

## Tests
- `web-embeds.test.ts`: 5 neue Tests mit falschem Server (Deezer-Fehlerfeld, Sperre, Suche; SoundCloud-Titel; TIDAL-Token-Cache und Länderkennung). Insgesamt 29.
- Klick-Test 22/22. Neu ist ein Schritt mit echtem Netz: Deezer- und SoundCloud-Link als Wunsch, danach spielt der Player beide.

![SoundCloud im Player-Fenster](img/06-player-soundcloud.png)

## Grenzen (ehrlich)
- Der Deezer-Einbett-Player blieb im Test-Browser (headless, ohne Konto) schwarz. Titel und Ablauf stimmen, das echte Abspielen muss Philip mit seinem Konto testen.
- TIDAL ist ohne eigene App-Zugangsdaten nicht getestet, nur mit falschem Server.
- Ganze Songs gibt es bei Deezer und TIDAL nur, wenn man im Player-Fenster angemeldet ist (in OBS: Rechtsklick → „Interagieren“).
