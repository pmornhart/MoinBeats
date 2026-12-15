# MoinBeats-Helfer für Windows
# Liest über die Windows-Mediensteuerung, was am PC läuft (Apple-Music-App, Amazon Music,
# Spotify, VLC, Browser …), meldet es an MoinBeats und führt Befehle aus (Play, Pause, Weiter).
# Läuft mit Windows PowerShell 5.1 (bei Windows 10/11 dabei). Beenden: Fenster schließen oder Strg+C.

$MoinUrl = '__MOINBEATS_URL__'
$MoinKey = '__MOINBEATS_KEY__'
$IntervalMs = 2000

$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'MoinBeats-Helfer'
Write-Host ''
Write-Host '  MoinBeats-Helfer' -ForegroundColor Magenta
Write-Host "  Verbindet mit $MoinUrl - Fenster einfach offen lassen." -ForegroundColor Gray
Write-Host ''

if ($PSVersionTable.PSEdition -eq 'Core') {
  Write-Host 'Bitte mit Windows PowerShell starten (Doppelklick auf MoinBeats-Helfer.cmd), nicht mit PowerShell 7.' -ForegroundColor Red
  return
}

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() |
  Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } |
  Select-Object -First 1

# Wartet auf eine WinRT-Operation und gibt ihr Ergebnis zurück.
function Wait-WinRt($Operation, [Type]$ResultType) {
  $task = $asTask.MakeGenericMethod($ResultType).Invoke($null, @($Operation))
  [void]$task.Wait(-1)
  return $task.Result
}

[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$manager = Wait-WinRt ($managerType::RequestAsync()) $managerType

# Bevorzugt eine Sitzung, die gerade spielt; sonst die, die Windows als aktuell meldet.
function Get-ActiveSession {
  $sessions = @($manager.GetSessions())
  $playing = $sessions | Where-Object { $_.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing' } | Select-Object -First 1
  if ($playing) { return $playing }
  return $manager.GetCurrentSession()
}

function Get-Report {
  $session = Get-ActiveSession
  if (-not $session) { return @{ app = ''; title = ''; artist = ''; album = ''; playing = $false; positionMs = 0; durationMs = 0 } }
  $props = Wait-WinRt ($session.TryGetMediaPropertiesAsync()) $propsType
  $timeline = $session.GetTimelineProperties()
  return @{
    app        = [string]$session.SourceAppUserModelId
    title      = [string]$props.Title
    artist     = [string]$props.Artist
    album      = [string]$props.AlbumTitle
    playing    = ($session.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing')
    positionMs = [math]::Round($timeline.Position.TotalMilliseconds)
    durationMs = [math]::Round(($timeline.EndTime - $timeline.StartTime).TotalMilliseconds)
  }
}

function Invoke-Command-OnPlayer([string]$Command) {
  $session = Get-ActiveSession
  if (-not $session) { return }
  switch ($Command) {
    'play'     { [void](Wait-WinRt ($session.TryPlayAsync()) ([bool])) }
    'pause'    { [void](Wait-WinRt ($session.TryPauseAsync()) ([bool])) }
    'toggle'   { [void](Wait-WinRt ($session.TryTogglePlayPauseAsync()) ([bool])) }
    'next'     { [void](Wait-WinRt ($session.TrySkipNextAsync()) ([bool])) }
    'previous' { [void](Wait-WinRt ($session.TrySkipPreviousAsync()) ([bool])) }
  }
  Write-Host ("  > Befehl: {0}" -f $Command) -ForegroundColor Cyan
}

$endpoint = "$MoinUrl/api/play/desktop?key=$([uri]::EscapeDataString($MoinKey))"
$lastShown = ''
$lastError = ''
while ($true) {
  try {
    $report = Get-Report
    $body = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $report -Compress))
    $answer = Invoke-RestMethod -Method Post -Uri $endpoint -Body $body -ContentType 'application/json; charset=utf-8' -TimeoutSec 10
    if ($lastError) { Write-Host '  Wieder verbunden.' -ForegroundColor Green; $lastError = '' }
    foreach ($command in @($answer.commands)) { if ($command) { Invoke-Command-OnPlayer $command } }
    $shown = if ($report.title) { "{0} - {1}" -f $report.title, $report.artist } else { '(nichts)' }
    if ($shown -ne $lastShown) {
      Write-Host ("  Läuft am PC: {0}" -f $shown)
      $lastShown = $shown
    }
  } catch {
    $message = $_.Exception.Message
    if ($message -ne $lastError) {
      Write-Host "  Keine Verbindung zu MoinBeats: $message" -ForegroundColor Yellow
      Write-Host '  Ich versuche es weiter ...' -ForegroundColor Gray
      $lastError = $message
    }
  }
  Start-Sleep -Milliseconds $IntervalMs
}
