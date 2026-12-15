import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { isDesktopCommand, type DesktopHub } from '../desktop.ts';
import type { PlayerHub } from '../player.ts';

const HTTP_BAD_REQUEST = 400;
const HELPER_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../desktop/MoinBeats-Helfer.ps1');
const BOM = '﻿';
const SCRIPT_MARK = '#MOINBEATS-SKRIPT#';

/** PowerShell-Text sicher in einfache Anführungszeichen setzen. */
const psQuote = (value: string): string => value.replaceAll("'", "''");

/**
 * Baut die .cmd zum Doppelklicken: oben ein paar Zeilen Batch, die den PowerShell-Teil
 * aus derselben Datei lesen und starten. Adresse und Player-Schlüssel sind schon eingetragen.
 */
export function buildHelperCmd(url: string, key: string, template = readFileSync(HELPER_FILE, 'utf8')): string {
  const script = template
    .replace(BOM, '')
    .replace('__MOINBEATS_URL__', psQuote(url))
    .replace('__MOINBEATS_KEY__', psQuote(key));
  const batch = [
    '@echo off',
    'chcp 65001 >nul',
    'set "MB_SELF=%~f0"',
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:MB_SELF,[Text.Encoding]::UTF8); $i=$t.LastIndexOf('${SCRIPT_MARK}'); & ([scriptblock]::Create($t.Substring($i)))"`,
    'echo.',
    'pause',
    'exit /b',
    SCRIPT_MARK,
  ];
  return `${batch.join('\r\n')}\r\n${script.replaceAll('\r\n', '\n').replaceAll('\n', '\r\n')}`;
}

export async function desktopRoutes(app: FastifyInstance, deps: { readonly desktop: DesktopHub; readonly player: PlayerHub }): Promise<void> {
  const { desktop } = deps;

  // Vom Helfer (mit Player-Schlüssel): Zustand melden, Befehle abholen.
  app.post<{ Body: Record<string, unknown> }>('/api/play/desktop', async (request) => ({ commands: desktop.report(request.body ?? {}) }));

  app.get('/api/desktop', async () => ({ state: desktop.state() ?? null }));

  app.post<{ Body: { type?: unknown } }>('/api/desktop/command', async (request, reply) => {
    const type = request.body?.type;
    if (!isDesktopCommand(type)) return reply.code(HTTP_BAD_REQUEST).send({ error: 'Unbekannter Befehl.' });
    desktop.command(type);
    return { ok: true };
  });

  // Download für den Windows-PC: die Adresse ist die, über die der Browser gerade zugreift.
  app.get('/api/desktop/helper.cmd', async (request, reply) => {
    const url = `${request.protocol}://${request.headers.host ?? 'localhost'}`;
    return reply
      .header('content-type', 'application/octet-stream')
      .header('content-disposition', 'attachment; filename="MoinBeats-Helfer.cmd"')
      .send(buildHelperCmd(url, deps.player.key()));
  });
}
