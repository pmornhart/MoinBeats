# MoinBeats-Helfer (Windows)

Am einfachsten im Dashboard unter **Player → Player am PC → „MoinBeats-Helfer.cmd herunterladen“**. In dieser Datei sind Adresse und Player-Schlüssel schon eingetragen: doppelklicken, Fenster offen lassen.

`MoinBeats-Helfer.ps1` ist die Vorlage dafür (UTF-8 mit BOM, Windows PowerShell 5.1). Sie liest über die Windows-Mediensteuerung (SMTC), was am PC läuft, meldet es alle 2 Sekunden an `/api/play/desktop` und führt die Befehle aus, die als Antwort zurückkommen (play, pause, toggle, next, previous).
