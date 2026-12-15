# 03 – YouTube / YouTube Music (0.3.0)

**Datum:** 15.12.2026

## Was gebaut wurde
- **Anbieter-Schnittstelle** (`apps/server/src/providers/`): jeder Anbieter ist ein `ProviderAdapter` (`resolve`, optional `search`, Eingabefelder). Die `ProviderRegistry` speichert pro Anbieter „an/aus“ und Werte, löst Links auf und sucht der Reihe nach (gewählter Standard zuerst, eigene Dateien zuletzt).
- **Geheime Felder** (z. B. API-Schlüssel) gehen nie zurück an den Browser, nur „gesetzt ja/nein“. Leeres Feld beim Speichern behält den Schlüssel; „Schlüssel entfernen“ löscht ihn.
- **YouTube-Adapter:**
  - Ohne Schlüssel: Links über oEmbed (Titel, Kanal, Vorschaubild). Länge unbekannt → Längen-Regel greift dann nicht.
  - Mit Schlüssel (YouTube Data API v3): Videos mit Länge, Altersbeschränkung (zählt als „anstößig“), Einbett-Sperre; Suche in der Kategorie Musik, nicht einbettbare Treffer werden übersprungen.
  - Titel werden aufgeräumt: „Rick Astley - Never Gonna Give You Up (Official Video)“ → Titel + Künstler; „ - Topic“ und „VEVO“ fallen weg.
  - Verständliche Fehler (falscher Schlüssel/Tageslimit, Video nicht gefunden).
- **Player:** YouTube-IFrame-API; Video sichtbar im Player-Fenster, bei eigenen Dateien versteckt. Ende → nächster Song, Fehler → nach 3 s überspringen. Pause/Weiter/Lautstärke wirken auf beide Abspielarten.
- **Anbieter-Seite:** Einschalten, Felder ausfüllen, „Zuerst suchen bei“, „Ausprobieren“-Feld.

## Tests
- 18 Unit/API-Tests, darunter ein falscher YouTube-Server (oEmbed, Suche, Einbett-Sperre, Schlüssel geheim, Fehler 403).
- Klick-Test 19/19: YouTube einschalten, Schlüssel speichern/verstecken/entfernen, Ausprobieren, echter YouTube-Link als Wunsch, Player lädt das YouTube-Video.

## Grenzen
- Die YouTube-Suche kostet 100 Einheiten vom Tageslimit (10.000) – also rund 100 Suchen pro Tag mit einem kostenlosen Schlüssel. Links kosten fast nichts.
- Echtes Abspielen bis zum Ende nicht im Test (Video dauert 3,5 Minuten); im Test wird übersprungen.

![Player mit YouTube](img/03-player-youtube.png)
