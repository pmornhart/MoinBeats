/** Kleine Hilfe für Aufrufe an den MoinBeats-Server. Fehler kommen als deutsche Meldung zurück. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new ApiError(response.status, data.error ?? `Fehler ${response.status}`);
  return data as T;
}

export interface Status {
  readonly version: string;
  readonly setUp: boolean;
  readonly loggedIn: boolean;
}

/** Fehler still schlucken (für Hintergrund-Meldungen, bei denen es egal ist, ob sie ankommen). */
export async function quiet<T>(promise: Promise<T>): Promise<T | undefined> {
  try {
    return await promise;
  } catch {
    return undefined;
  }
}
