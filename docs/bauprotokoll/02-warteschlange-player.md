# 02 – Warteschlange & Player (0.2.0)

**Datum:** 15.12.2026

## Was gebaut wurde
- **Warteschlange** (`apps/server/src/queue.ts`): in SQLite, Status `queued → playing → played/skipped` (oder `removed`). Sortieren (hoch/runter/nach vorne), entfernen, alles löschen, Verlauf der letzten 50. Schon vorbereitet für den Chat: `removeLastOf` (!wrongsong) und `positionOf` (!mysong).
- **Regeln** (`packages/core/src/queue.ts`, `checkRequest`): offene Wünsche pro Person, Höchstlänge, Größe der Warteschlange, keine Doppelten, anstößige Songs, gesperrte Wörter/IDs. Mods und der Streamer überspringen die Grenzen pro Person und Größe, nicht aber Sperren und Länge.
- **Eigene Musik** (`library.ts`): Upload mehrerer Dateien (bis 100 MB), Titel/Künstler/Länge aus den Tags (`music-metadata`), sonst aus dem Dateinamen. Dateien bekommen zufällige Namen; ausgeliefert nur über `/media/<16 hex>.<endung>`.
- **Player-Fenster** `/play?key=…`: für Browser oder OBS-Browserquelle. Spielt den aktuellen Song, meldet „fertig“ (nur wenn der gemeldete Song noch der aktuelle ist – verhindert doppeltes Weiterspringen), meldet alle 5 s Pause/Lautstärke/Position. Songs von noch nicht verbundenen Anbietern werden nach 3 s übersprungen.
- **Geheimer Player-Schlüssel**: öffnet nur `/api/play/*`, `/api/events` und `/media/*`, nie das Dashboard. „Neuer Link“ macht den alten ungültig und lädt offene Player neu.
- **Live-Aktualisierung** über Server-Sent Events (`/api/events`): Warteschlange, Player-Zustand, Befehle an den Player.
- Dashboard: Seiten **Player** (Steuerung, Link, eigene Musik) und **Song-Wünsche** (Hinzufügen, Warteschlange, Regeln, Verlauf). Gefährliche Knöpfe fragen mit einem zweiten Klick nach.

## Tests
- 13 Unit/API-Tests (u. a. Upload einer echten WAV-Datei, Schlüssel-Schutz, Weiterschalten).
- Neuer Klick-Test `scripts/klicktest.mjs`: 16/16 – Einrichtung, Upload, Suche, Wünsche, Doppelte, Sortieren, Regeln, Player spielt zwei Songs nacheinander im echten Browser ab, Verlauf, Schutz ohne Anmeldung.

## Grenzen
- Noch nicht mit echtem OBS getestet (Browserquelle sollte reichen, Autoplay ist dort erlaubt).

![Song-Wünsche](img/02-wuensche.png)
![Player-Fenster](img/02-player-fenster.png)
