# 10 – Overlays für OBS (0.10.0)

## Ziel
Im Stream zeigen, was läuft, was als Nächstes kommt und wie man sich etwas wünscht – als Browserquelle für OBS, ohne Anmeldung.

## Umsetzung
- Drei Overlays unter `/overlay?typ=…&key=<Player-Schlüssel>`:
  - `laeuft` – „Läuft gerade“: Cover, Titel, Künstler, Quelle, wer es gewünscht hat, Fortschrittsbalken (zählt zwischen den Abfragen selbst weiter). Neuer Song = Einblend-Animation.
  - `warteschlange` – „Als Nächstes“ mit 1–15 Songs.
  - `hinweis` – „Wünsch dir einen Song: !sr …“; sind Wünsche zu (`!sroff`), steht dort der Text für „geschlossen“. `{prefix}` wird zum eingestellten Befehls-Zeichen.
- Was läuft: zuerst der laufende Song aus der Warteschlange (Browser-Player, Spotify …), sonst das, was der Helfer am PC meldet (Apple-Music-App, Amazon Music …). Reine Logik in `packages/core/src/overlay.ts`.
- Der Server liefert alles auf einmal unter `/api/play/overlay` (mit Player-Schlüssel). Das Overlay fragt alle 1,5 s nach – robust, auch wenn OBS die Quelle lange offen hält.
- Hintergrund durchsichtig, 4 Stile (Dunkel, Hell, Glas, Neon), Akzentfarbe, Schalter für Cover/Wünscher/Fortschritt und „ausblenden, wenn nichts läuft“.
- Seite „Overlays“: Live-Vorschau jedes Overlays in Originalgröße (verkleinert), mit Beispiel-Daten, wenn gerade nichts läuft. Die Links sind versteckt, bis man „Link zeigen“ drückt, und lassen sich kopieren.

## Tests
- 4 neue Unit-Tests: Einstellungen bereinigen, „was läuft“ (Warteschlange vor PC), Hinweis-Text, Overlay-Schnittstelle mit Schlüssel. Insgesamt 46.
- Klick-Test 27/27. Neu: Stil und Hinweis speichern, Vorschau zeigt den neuen Hinweis, Link holen, Helfer meldet einen Song, Overlay in eigener Seite (640 × 160) zeigt ihn, Hintergrund ist durchsichtig, falscher Typ gibt eine Meldung.

![Seite Overlays](img/10-overlays.jpg)

„Läuft gerade“ im Stil Neon (hier auf blauem Hintergrund, in OBS durchsichtig):

![Läuft gerade](img/10-overlay-laeuft.jpg)

## Grenzen (ehrlich)
- Cover gibt es nur, wenn der Anbieter eins liefert; Songs vom PC zeigen ein Musik-Symbol.
- Der Fortschritt bei Deezer und TIDAL ist geschätzt (deren Einbett-Player melden keine Position).
