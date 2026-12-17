# Änderungen

## 0.12.1 – 17.12.2026
- Neu: **KI-DJ kostenlos mit NVIDIA.** Schlüssel auf build.nvidia.com holen (beginnt mit „nvapi-“), im KI-DJ „OpenAI-kompatibel“ wählen, Knopf „NVIDIA (kostenlos)“ drücken (setzt Adresse und Modell), Schlüssel eintragen, fertig.
- Besser: Antworten von Denk-Modellen (`<think>…</think>`) werden richtig gelesen; ein abgelehnter Schlüssel (403) wird als „lehnt den Schlüssel ab“ gemeldet.

## 0.12.0 – 15.12.2026
- Neu: **Anbindung an Moin_Julia** (Seite „Chat & Befehle“ → „Über Moin_Julia“). Einschalten, Adresse und Schlüssel in Moin_Julia eintragen (Chatbot → Spotify → MoinBeats) – dann reicht Julia die Musik-Befehle aus dem Twitch-/Kick-Chat an MoinBeats weiter und schreibt die Antwort in den Chat. Ein eigener Bot in MoinBeats ist dann nicht nötig.
- Der Schlüssel ist geheim (versteckt, kopieren, neu erzeugen mit Nachfrage); ohne gültigen Schlüssel kommt niemand rein.
- Im Chat-Verlauf steht „über Moin_Julia“ bei weitergereichten Befehlen.
- Gesamttest aller Bausteine.

## 0.11.0 – 15.12.2026
- Neu: **Proxmox-Einzeiler** – ein Befehl in der Proxmox-Shell legt einen Debian-Container an und installiert MoinBeats als Dienst (Standard oder alles selbst einstellen, feste IP, VLAN …). Am Ende stehen Adresse und Einrichtungs-Code da.
- Neu: **Docker** (`docker compose up -d --build`), Daten im Volume.
- Neu: **Installation auf jedem Debian/Ubuntu-Server** mit `install.sh`.
- Neu: **Update** per Knopf im Dashboard (Einstellungen → Update) oder mit `update` im Container. Vorher wird gesichert (Datenbank, Einstellungen); startet die neue Version nicht, geht es automatisch zurück zur alten. Das Dashboard zeigt, ob es eine neue Version gibt, und das Protokoll.
- Anleitung: `docs/proxmox-quickstart.md`.

## 0.10.0 – 15.12.2026
- Neu: **Overlays für OBS** (Seite „Overlays“): „Läuft gerade“ mit Cover, Wünscher und Fortschrittsbalken, „Als Nächstes“ mit den nächsten Wünschen und ein Wunsch-Hinweis („Wünsch dir einen Song: !sr …“ bzw. „Wünsche geschlossen“).
- Durchsichtiger Hintergrund, Link als Browserquelle einfügen, fertig. Änderungen am Aussehen kommen ohne Neuladen in OBS an.
- 4 Stile (Dunkel, Hell, Glas, Neon), eigene Akzentfarbe, Cover/Wünscher/Fortschritt an- und abschaltbar, Anzahl Songs einstellbar, eigene Hinweis-Texte.
- „Läuft gerade“ zeigt auch Songs vom PC (Apple-Music-App, Amazon Music …) über den Helfer.
- Live-Vorschau im Dashboard in Originalgröße; die Links bleiben versteckt, bis man „Link zeigen“ drückt (sicher fürs Streamen).

## 0.9.0 – 15.12.2026
- Neu: **KI-DJ**. Einen Wunsch eingeben („was Ruhiges zum Chillen“, „90er Eurodance“), die KI sucht passende Songs bei deinen Musik-Anbietern und stellt sie in die Warteschlange.
- Im Chat: `!dj <Wunsch>` (Standard: Mods), Anzahl Songs einstellbar.
- KI wählbar: Claude (Anthropic, Standard „claude-opus-5-5“) oder jeder OpenAI-kompatible Dienst – OpenAI, Google Gemini, Groq, OpenRouter oder kostenlos und lokal mit Ollama. Der Schlüssel bleibt geheim.
- Bei Claude springt automatisch ein anderes Modell ein, falls ein Wunsch abgelehnt wird (Server-Fallback).

## 0.8.0 – 15.12.2026
- Neu: **Player am PC** (Windows). Der MoinBeats-Helfer liest, was in der Apple-Music-App, bei Amazon Music, Spotify, VLC, im Browser oder in jedem anderen Player läuft, und steuert ihn (Zurück, Play/Pause, Weiter).
- Der Helfer ist eine einzige Datei zum Doppelklicken (Player → „MoinBeats-Helfer.cmd herunterladen“). Adresse und Schlüssel sind schon eingetragen, nichts zu installieren.
- Im Chat: `!song` nennt den Song vom PC, wenn die Warteschlange leer ist; `!skip`, `!pause` und `!play` steuern dann den PC-Player.

## 0.7.0 – 15.12.2026
- Neue Seite „Chat & Befehle“: Twitch und Kick verbinden (eigene App, sichere Anmeldung), der Bot liest den Chat und antwortet.
- 15 Befehle: !sr, !song, !queue, !wrongsong, !mysong, !lastsong, !voteskip, !skip, !pause, !play, !volume, !srclear, !sron, !sroff, !dj – mit den bekannten Zweitnamen (!songrequest, !currentsong, !songlist, !removesong …).
- Pro Befehl einstellbar: an/aus, wer ihn darf (Alle, Abonnenten, VIPs, Mods, Streamer) und eigene Namen (z. B. !wunsch). Dazu Zeichen vor Befehlen, Stimmen für !voteskip, Wartezeit zwischen Wünschen, Wünsche offen/zu.
- Test-Chat im Dashboard: alles ausprobieren, ohne Twitch oder Kick zu verbinden.
- Twitch läuft ohne öffentliche Adresse (EventSub per WebSocket). Kick braucht eine öffentlich erreichbare HTTPS-Adresse für den Webhook; jede Kick-Nachricht wird per Signatur geprüft.

## 0.6.0 – 15.12.2026
- Deezer: Links und Suche ohne Schlüssel, der Player spielt den Deezer-Player ab (ganze Songs mit Deezer-Konto, sonst 30-Sekunden-Vorschau). Nicht abspielbare Songs werden gleich abgelehnt.
- SoundCloud: Wünsche per Link (Titel und Künstler werden erkannt), Abspielen im SoundCloud-Player mit Pause, Weiter und Lautstärke.
- TIDAL: Client-ID und Secret einer kostenlosen TIDAL-App eintragen, dann Links und Suche; der Player bettet den TIDAL-Player ein.
- Bei Deezer und TIDAL erkennt MoinBeats das Song-Ende an der Länge (diese Player lassen sich nicht fernsteuern); Pause hält die Uhr an.

## 0.5.0 – 15.12.2026
- Apple Music: Team-ID, Key-ID und .p8-Schlüssel eintragen (werden geprüft), Links und Suche im Apple-Katalog (Land wählbar).
- Der Player spielt Apple-Music-Songs mit deinem Abo ab (MusicKit). Beim ersten Mal im Player-Fenster einmal anmelden.
- Anstößige Songs werden bei Apple Music erkannt (für die Regel „anstößige Songs sperren“).

## 0.4.0 – 15.12.2026
- Spotify: mit dem eigenen Konto verbinden (sichere Anmeldung mit PKCE), Links und Suche als Wünsche.
- Spotify-Songs laufen in deiner Spotify-App; MoinBeats startet sie aus der Warteschlange, merkt das Ende und macht mit dem nächsten Wunsch weiter – auch gemischt mit YouTube und eigenen Dateien.
- Pause, Weiter und Lautstärke aus dem Dashboard steuern auch Spotify.
- Standard-Adresse ist jetzt http://127.0.0.1:3100 (Spotify erlaubt kein „localhost“).
- Fehler behoben: Der Player stürzte ab, wenn der Song wechselte, während YouTube noch lud.

## 0.3.0 – 15.12.2026
- YouTube / YouTube Music: Links als Wunsch (auch ohne Schlüssel), Suche mit kostenlosem API-Schlüssel, Länge und Altersbeschränkung werden erkannt, nicht einbettbare Videos übersprungen.
- Der Player spielt YouTube-Videos ab (Video sichtbar im Player-Fenster).
- Musik-Anbieter einschalten und einrichten, geheime Schlüssel bleiben geheim (nie zurück an den Browser).
- Wählbar, bei welchem Anbieter zuerst gesucht wird, und ein „Ausprobieren“-Feld.

## 0.2.0 – 15.12.2026
- Warteschlange: Wünsche hinzufügen, sortieren, nach vorne holen, entfernen, alle löschen, Verlauf.
- Regeln für Wünsche: pro Person, Höchstlänge, Größe, keine Doppelten, anstößige Songs, gesperrte Wörter.
- Eigene Musik hochladen (MP3, M4A, AAC, OGG, OPUS, FLAC, WAV) mit Titel/Künstler aus den Tags.
- Player-Fenster für Browser und OBS mit geheimem Link: spielt die Warteschlange ab, Pause/Weiter/Lautstärke/Überspringen aus dem Dashboard.
- Live-Aktualisierung aller Seiten.

## 0.1.0 – 15.12.2026
- Grundgerüst: Server, Webseite, Einrichtung und Anmeldung.
- Übersicht aller Musik-Anbieter mit ehrlichen Grenzen.
- Erkennt Song-Links von Spotify, Apple Music, YouTube, SoundCloud, Deezer und TIDAL.

Verfasst mit Claude 🤖
