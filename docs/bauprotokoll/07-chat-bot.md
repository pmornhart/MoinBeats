# 07 – Chat-Bot für Twitch & Kick (0.7.0)

## Ziel
Song-Wünsche und Steuerung direkt aus dem Twitch- und Kick-Chat, mit den Befehlen, die Streamer von gängigen Song-Request-Bots kennen.

## Umsetzung
- `packages/core/src/chat.ts`: Liste der 15 Befehle mit Zweitnamen, Rollen (Alle → Abonnenten → VIPs → Mods → Streamer), Einstellungen (Zeichen vor Befehlen, eigene Namen, an/aus, Stimmen für !voteskip, Wartezeit, Wünsche offen) und die Erkennung einer Nachricht.
- `apps/server/src/chat/commands.ts`: führt die Befehle aus (Warteschlange, Anbieter-Suche, Player) und baut die Antwort. Mods kommen an den Regeln und an geschlossenen Wünschen vorbei.
- `apps/server/src/chat/oauth.ts`: gemeinsame Anmeldung. Leere Secrets behalten den alten Wert und gehen nie an den Browser; Tokens werden kurz vor Ablauf und nach 401 erneuert.
- `apps/server/src/chat/twitch.ts`: EventSub per WebSocket (`channel.chat.message`) mit Keepalive, `session_reconnect` und Neuverbindung mit Wartezeit; Antworten über `POST /helix/chat/messages`. Die Rolle kommt aus den Abzeichen.
- `apps/server/src/chat/kick.ts`: Webhook `/api/chat/kick/webhook`. Prüft RSA-SHA256 über `id.zeit.body` mit dem öffentlichen Schlüssel von Kick (bei Fehlschlag einmal frisch geladen), lehnt Zustellungen über 10 Minuten Alter ab und filtert doppelte heraus. Das Abo `chat.message.sent` wird angelegt, Antworten gehen über `POST /public/v1/chat`.
- `apps/web/src/pages/ChatPage.tsx`: Einrichtung für Twitch und Kick mit Anleitung, Redirect- und Webhook-URL, Test-Chat, Befehlstabelle und die letzten Chat-Befehle.

## Tests
- Core: 3 Tests (Erkennung, eigene Namen, Präfix, Rollen, Grenzen). Server: 4 Tests (alle Befehle, Rechte, voteskip, Wartezeit, Rollen aus Abzeichen, Kick-Webhook mit echter RSA-Signatur). Insgesamt 36.
- Klick-Test 24/24. Neu: Test-Chat mit !sr, !queue, !skip ohne Recht, !wrongsong, !sroff/!sron, ein eigener Befehlsname, Twitch-Einrichtung (Secret bleibt geheim, Verbinden-Link geht zu id.twitch.tv) und ein Kick-Webhook ohne Signatur (wird abgelehnt).

![Chat & Befehle](img/07-chat-befehle.jpg)

## Grenzen (ehrlich)
- Ohne echte Twitch- und Kick-Apps getestet. Die Anmeldung und der Chat mit echten Konten müssen bei Philip laufen.
- Kick schickt Chat-Nachrichten nur per Webhook. MoinBeats muss dafür aus dem Internet per HTTPS erreichbar sein (z. B. über den Reverse-Proxy auf Proxmox). Twitch braucht das nicht.
- Philips bisheriges Tool („MrBoostLive“?) ist noch unbekannt. Fehlende Befehle aus seiner Liste werden nachgezogen.
