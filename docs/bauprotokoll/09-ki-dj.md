# 09 – KI-DJ (0.9.0)

## Ziel
Dem DJ per Prompt sagen, was laufen soll – auf der Webseite und mit `!dj` im Chat. Die KI ist wählbar.

## Umsetzung
- `apps/server/src/dj.ts` (`DjService`): Wunsch plus die letzten 15 Songs (damit nichts doppelt kommt) an die KI. Die Antwort ist JSON `{"songs":[{artist,title}]}`. Jeder Vorschlag wird über die eingeschalteten Anbieter gesucht und kommt mit Quelle „dj“ in die Warteschlange (an den Regeln vorbei wie ein Mod). Was nicht gefunden wird, steht mit Grund in der Antwort.
- **Claude:** offizielles SDK `@anthropic-ai/sdk`, Standardmodell `claude-opus-5-5`, `effort: low` (einfache Aufgabe), Antwortformat per JSON-Schema. Server-Fallback (`fallbacks: "default"`), falls ein Wunsch abgelehnt wird. Fehler werden über die SDK-Fehlerklassen in verständliche Sätze übersetzt.
- **OpenAI-kompatibel:** `POST <Adresse>/chat/completions`. Damit gehen OpenAI, Google Gemini, Groq, OpenRouter, Ollama und LM Studio. Ohne Schlüssel wird kein Authorization-Header geschickt (Ollama).
- Der Schlüssel bleibt auf dem Server; leer speichern behält den alten.
- Seite „KI-DJ“: Wunschfeld mit Ideen-Knöpfen und Anzahl Songs, Einrichtung mit Vorlagen für die Adressen. `!dj` im Chat nutzt den gleichen Dienst.

## Tests
- 3 neue Unit-Tests: Antwort lesen (auch mit Text oder ``` drumherum), OpenAI-kompatibel mit falschem Dienst, Claude über das SDK mit falschem Server (Modell, Schlüssel, Fehler 401). Insgesamt 42.
- Klick-Test 26/26. Neu: KI-DJ mit einem kleinen nachgestellten KI-Dienst einrichten, auflegen, danach `!dj` im Test-Chat.

![KI-DJ](img/09-ki-dj.jpg)

## Grenzen (ehrlich)
- Mit echten KI-Diensten nicht getestet (kein Schlüssel hier). Claude-Anfragen kosten pro Wunsch etwas.
- Die KI kann Songs vorschlagen, die es beim gewählten Anbieter nicht gibt. Die stehen dann unter „Nicht gefunden“.
