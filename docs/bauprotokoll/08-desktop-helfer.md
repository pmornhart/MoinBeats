# 08 – Player am PC: Windows-Helfer (0.8.0)

## Ziel
Musik, die nicht im Browser läuft (Apple-Music-App, Amazon Music, jeder andere Player), trotzdem in MoinBeats sehen und steuern.

## Umsetzung
- `desktop/MoinBeats-Helfer.ps1`: läuft mit Windows PowerShell 5.1 (bei Windows 10/11 dabei). Liest über `GlobalSystemMediaTransportControlsSessionManager` (WinRT) die Sitzung, die gerade spielt: App, Titel, Künstler, Album, Position und Länge. Meldet das alle 2 Sekunden an `/api/play/desktop` (mit Player-Schlüssel) und führt die Befehle aus der Antwort aus (`TryPlayAsync`, `TryPauseAsync`, `TrySkipNextAsync` …). Bricht die Verbindung ab, versucht es still weiter.
- `GET /api/desktop/helper.cmd`: baut eine einzige `.cmd` zum Doppelklicken. Oben stehen ein paar Batch-Zeilen, die den PowerShell-Teil aus derselben Datei starten. Adresse (die, über die der Browser gerade zugreift) und Player-Schlüssel sind schon eingesetzt. Zeilenenden CRLF, Umlaute UTF-8.
- `apps/server/src/desktop.ts`: Zustand mit Längenbegrenzung, online-Erkennung (10 s) und lesbaren App-Namen. Befehle warten in einer Liste, bis der Helfer sie abholt.
- Dashboard: Kasten „Player am PC“ auf der Player-Seite (Download und Anleitung oder aktueller Song mit Zurück, Play/Pause, Weiter).
- Chat: `!song` nennt den PC-Song, wenn die Warteschlange leer ist; `!skip`, `!pause` und `!play` gehen dann an den PC.

## Tests
- 3 neue Unit-Tests (Meldung und Befehle, App-Namen, Aufbau der .cmd). Insgesamt 39.
- Klick-Test 25/25. Neu: Helfer-Datei laden, als Helfer melden, „Weiter“ klicken und den Befehl abholen, danach `!song` im Test-Chat.
- Das Skript wurde mit PowerShell 7 auf Fehler geprüft. Die Schleife (Melden, Befehle) lief gegen den echten Server, nur die Windows-Mediensteuerung war dabei simuliert.

![Player am PC](img/08-player-am-pc.jpg)

## Grenzen (ehrlich)
- Unter echtem Windows noch nicht ausprobiert, das muss Philip testen.
- Wünsche *in* die Apple-Music-App oder Amazon Music schicken geht so nicht. Windows erlaubt nur Lesen und Play/Pause/Weiter. Für Apple-Music-Wünsche gibt es den Apple-Player im Browser (B5).
- Lautstärke einzelner Apps steuert der Helfer nicht.
- Beim ersten Start kann Windows SmartScreen warnen („Weitere Informationen“ → „Trotzdem ausführen“).
