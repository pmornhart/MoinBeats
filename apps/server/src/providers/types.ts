import type { ProviderId, Track } from '@moinbeats/core';

export type FetchFn = typeof fetch;

/** Ein Eingabefeld für die Einrichtung eines Anbieters (z. B. API-Schlüssel). */
export interface ProviderField {
  readonly key: string;
  readonly label: string;
  /** Geheim: wird nie an den Browser zurückgegeben, nur „gesetzt ja/nein“. */
  readonly secret: boolean;
  readonly help: string;
  readonly optional?: boolean;
  /** Mehrzeiliges Feld (z. B. Schlüsseldatei). */
  readonly multiline?: boolean;
}

export interface ProviderSettings {
  readonly enabled: boolean;
  readonly values: Readonly<Record<string, string>>;
}

/** Was ein Anbieter auf dem Server können muss. Fehlt search, gehen nur Links. */
export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly fields: readonly ProviderField[];
  /** Song anhand der ID beim Anbieter laden. Wirft ProviderError mit deutscher Meldung. */
  resolve(trackId: string, settings: ProviderSettings): Promise<Track>;
  search?(query: string, settings: ProviderSettings): Promise<Track[]>;
  /** Eingaben vor dem Speichern prüfen; gibt eine Fehlermeldung zurück. */
  validate?(values: Readonly<Record<string, string>>): string | undefined;
  /** Ob die Einstellungen für die Suche reichen. */
  canSearch?(settings: ProviderSettings): boolean;
}

export class ProviderError extends Error {}
