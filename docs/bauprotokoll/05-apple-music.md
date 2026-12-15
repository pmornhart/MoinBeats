# 05 – Apple Music (0.5.0)

**Datum:** 15.12.2026

## Was gebaut wurde
- **Einrichtung** (`providers/apple.ts`): Felder Team-ID, Key-ID, privater Schlüssel (.p8, mehrzeilig, geheim) und Land des Katalogs (Standard „de“). Vor dem Speichern geprüft: Format der IDs, Schlüssel lesbar und vom Typ EC.
- **Developer-Token:** JWT mit ES256 (`node:crypto`, Signatur im Format ieee-p1363), 30 Tage gültig, im Speicher zwischengespeichert und einen Tag vor Ablauf erneuert. Abrufbar für das Dashboard (`/api/apple/token`) und das Player-Fenster mit Schlüssel (`/api/play/apple-token`).
- **Katalog:** Links (`?i=` an Album-Links und `/song/…`) und Suche (`types=songs`), mit Länge, Cover (300 px) und „explicit“.
- **Abspielen** im Player-Fenster mit MusicKit JS v3: Beim ersten Apple-Song erscheint „Mit Apple Music anmelden“; MusicKit merkt sich die Anmeldung in diesem Browser. Ende des Songs → nächster Wunsch. Pause/Weiter/Lautstärke wie bei den anderen.
- Allgemein: Anbieter können jetzt Eingaben prüfen (`validate`) und mehrzeilige Felder haben.

## Warum so
- Die Apple Music API selbst kann nichts abspielen und kennt kein „Läuft gerade“. MusicKit JS im Browser kann mit dem Abo des Nutzers ganze Songs abspielen – darum läuft Apple Music im MoinBeats-Player (Browser oder OBS-Browserquelle). Die Apple-Music-App auf Windows wird später über den Desktop-Helfer (B8) unterstützt.

## Tests
- 24 Unit/API-Tests: JWT wird mit dem öffentlichen Schlüssel geprüft, Eingabeprüfung (auch RSA-Schlüssel abgelehnt), Links/Suche gegen falsches Apple, 401 wird erklärt, Schlüssel nie zurück an den Browser.
- Klick-Test 21/21: falscher Schlüssel abgelehnt, echter Test-Schlüssel gespeichert, Token kommt, ein echter Apple-Link wird an Apple geschickt und die Ablehnung des Test-Schlüssels verständlich angezeigt.

## Grenzen
- Nicht mit Philips echtem Apple-Developer-Konto getestet.
- Die Anmeldung in der OBS-Browserquelle braucht „Interagieren“ und ein Popup; falls das in OBS nicht klappt: Player im normalen Browser öffnen und den Ton über OBS aufnehmen.
