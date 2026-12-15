# 12 – Anbindung an Moin_Julia & Gesamttest (0.12.0)

## Ziel
Läuft Moin_Julia schon im Twitch-/Kick-Chat, soll MoinBeats keinen zweiten Bot brauchen: Julia reicht die Musik-Befehle weiter, MoinBeats antwortet.

![Anbindung](img/12-moin-julia.jpg)

## Umsetzung
- **MoinBeats** (`apps/server/src/link.ts`, Seite „Chat & Befehle“ → „Über Moin_Julia“):
  - Anbindung an/aus.
  - Geheimer Schlüssel (`mb_…`, zufällig): versteckt, kopieren, neu erzeugen mit Nachfrage.
  - Einstellung `link.settings`.
- **Schnittstelle für Moin_Julia** (nur mit `Authorization: Bearer <Schlüssel>`, sonst 401 mit Hinweis):
  - `GET /api/ext/status`: Version, Befehlszeichen, ob Wünsche offen sind, alle Befehlsnamen (mit eigenen Zusatznamen), was läuft, die nächsten 3.
  - `POST /api/ext/chat` mit `{ platform, user, role, text }` liefert `{ handled, reply }`.
    - Unbekannte Nachrichten: `handled: false`; Julia macht dann selbst weiter.
    - Bekannte Befehle laufen wie im eigenen Bot (Rechte, Wartezeit, KI-DJ …).
    - Die Antwort schickt Moin_Julia in den Chat, nicht MoinBeats.
- Im Chat-Verlauf steht „über Moin_Julia“.
- **Moin_Julia 0.78.0:** Chatbot → Spotify → Karte „🎧 MoinBeats“ (Adresse, Schlüssel verschlüsselt, Verbindung testen). Der Bot fragt MoinBeats vor den eigenen Spotify-Befehlen; ist MoinBeats nicht erreichbar, läuft Julia normal weiter.

## Tests
- Unit/API: 50 (neu: Anbindung – Schlüssel nötig, aus = gesperrt, neuer Schlüssel macht alten ungültig, Befehl erkannt/nicht erkannt, falsche Eingaben).
- Klick-Test 29/29 (neu: Anbindung einschalten, Schlüssel lesen, Befehl über `/api/ext/chat`, „über Moin_Julia“ im Verlauf).
- **Echt zusammen mit Moin_Julia:**
  - Der Verbindungstest im Moin_Julia-Dashboard meldet „Verbunden mit MoinBeats 0.11.0“.
  - Der Bot-Code von Moin_Julia schickt `!queue`, `!song` und `!sroff`; MoinBeats antwortet richtig.
  - „hallo zusammen“ bleibt bei Julia.
- **Gesamttest:** `pnpm test`, `pnpm typecheck`, `pnpm build`, Klick-Test über alle Bausteine.
