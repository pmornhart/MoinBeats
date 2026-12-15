import { PROVIDERS, isProviderId, parseMusicLink, providerInfo, type ProviderId, type ProviderInfo, type Track } from '@moinbeats/core';
import { getJsonSetting, getSetting, setJsonSetting, setSetting, type Db } from '../db.ts';
import { entryToTrack, type LibraryService } from '../library.ts';
import { ProviderError, type ProviderAdapter, type ProviderField, type ProviderSettings } from './types.ts';

const DEFAULT_SEARCH_KEY = 'search.default';
const MAX_VALUE_LENGTH = 4000;
const settingsKey = (id: ProviderId): string => `provider.${id}`;

export interface PublicField extends Omit<ProviderField, never> {
  /** Wert für nicht geheime Felder. */
  readonly value?: string;
  /** Ob ein Wert hinterlegt ist. */
  readonly set: boolean;
}

export interface PublicProvider extends ProviderInfo {
  readonly enabled: boolean;
  /** Schon eingebaut? (Sonst kommt der Anbieter in einem späteren Baustein.) */
  readonly available: boolean;
  readonly searchReady: boolean;
  readonly fields: readonly PublicField[];
}

export type Resolved = { readonly track: Track; readonly error?: undefined } | { readonly track?: undefined; readonly error: string };

/** Eigene Dateien als Anbieter – immer an. */
export function localAdapter(library: LibraryService): ProviderAdapter {
  return {
    id: 'local',
    fields: [],
    canSearch: () => true,
    async resolve(trackId) {
      const entry = library.get(trackId);
      if (!entry) throw new ProviderError('Datei nicht gefunden.');
      return entryToTrack(entry);
    },
    async search(query) {
      return library.list(query).map(entryToTrack);
    },
  };
}

const errorText = (err: unknown): string => (err instanceof ProviderError ? err.message : 'Der Anbieter ist gerade nicht erreichbar.');

export class ProviderRegistry {
  private readonly db: Db;
  private readonly adapters: ReadonlyMap<ProviderId, ProviderAdapter>;

  constructor(db: Db, adapters: readonly ProviderAdapter[]) {
    this.db = db;
    this.adapters = new Map(adapters.map((adapter) => [adapter.id, adapter]));
  }

  adapter(id: ProviderId): ProviderAdapter | undefined {
    return this.adapters.get(id);
  }

  settings(id: ProviderId): ProviderSettings {
    const stored = getJsonSetting<Partial<ProviderSettings>>(this.db, settingsKey(id), {});
    return { enabled: id === 'local' || stored.enabled === true, values: stored.values ?? {} };
  }

  /** Speichert Einstellungen. Leere geheime Felder behalten den alten Wert, außer sie stehen in clear. */
  save(id: ProviderId, enabled: boolean, values: Record<string, unknown>, clear: readonly string[] = []): void {
    const adapter = this.adapters.get(id);
    if (!adapter) throw new ProviderError(`${providerInfo(id).name} kommt in einem späteren Baustein.`);
    const old = this.settings(id).values;
    const next = Object.fromEntries(
      adapter.fields.map((field) => {
        const raw = typeof values[field.key] === 'string' ? (values[field.key] as string).trim().slice(0, MAX_VALUE_LENGTH) : '';
        const keepOld = field.secret && raw === '' && !clear.includes(field.key);
        return [field.key, keepOld ? (old[field.key] ?? '') : raw];
      }),
    );
    const problem = adapter.validate?.(next);
    if (problem) throw new ProviderError(problem);
    setJsonSetting(this.db, settingsKey(id), { enabled, values: next });
  }

  /** Gewählter Standard für die Suche oder „auto“. */
  defaultSearch(): ProviderId | 'auto' {
    const stored = getSetting(this.db, DEFAULT_SEARCH_KEY) ?? 'auto';
    return isProviderId(stored) ? stored : 'auto';
  }

  setDefaultSearch(id: string): void {
    setSetting(this.db, DEFAULT_SEARCH_KEY, isProviderId(id) ? id : 'auto');
  }

  /** Anbieter, die gerade suchen können – gewählter Standard zuerst, eigene Dateien zuletzt. */
  searchOrder(): ProviderId[] {
    const stored = getSetting(this.db, DEFAULT_SEARCH_KEY);
    const ready = PROVIDERS.map((p) => p.id).filter((id) => {
      const adapter = this.adapters.get(id);
      const settings = this.settings(id);
      return adapter?.search !== undefined && settings.enabled && (adapter.canSearch?.(settings) ?? true);
    });
    const preferred = ready.filter((id) => id === stored);
    const others = ready.filter((id) => id !== stored && id !== 'local');
    const local = ready.filter((id) => id === 'local' && id !== stored);
    return [...preferred, ...others, ...local];
  }

  publicList(): PublicProvider[] {
    return PROVIDERS.map((info) => {
      const adapter = this.adapters.get(info.id);
      const settings = this.settings(info.id);
      return {
        ...info,
        enabled: settings.enabled,
        available: adapter !== undefined,
        searchReady: adapter?.search !== undefined && (adapter.canSearch?.(settings) ?? true),
        fields: (adapter?.fields ?? []).map((field) => ({
          ...field,
          set: (settings.values[field.key] ?? '') !== '',
          value: field.secret ? undefined : (settings.values[field.key] ?? ''),
        })),
      };
    });
  }

  async resolveId(provider: ProviderId, trackId: string): Promise<Resolved> {
    const adapter = this.adapters.get(provider);
    const name = providerInfo(provider).name;
    if (!adapter) return { error: `${name} kommt in einem späteren Baustein.` };
    const settings = this.settings(provider);
    if (!settings.enabled) return { error: `${name} ist ausgeschaltet.` };
    try {
      return { track: await adapter.resolve(trackId, settings) };
    } catch (err) {
      return { error: errorText(err) };
    }
  }

  /** Link oder Suchbegriff in einen Song verwandeln. Sucht der Reihe nach bei allen bereiten Anbietern. */
  async resolveText(text: string): Promise<Resolved> {
    const query = text.trim();
    if (!query) return { error: 'Bitte Link oder Suchbegriff angeben.' };
    const link = parseMusicLink(query);
    if (link) return this.resolveId(link.provider, link.id);
    const order = this.searchOrder();
    if (order.length === 0) return { error: 'Kein Anbieter kann gerade suchen. Bitte einen Link schicken.' };
    const attempt = async (index: number, lastError: string): Promise<Resolved> => {
      const id = order[index];
      if (!id) return { error: lastError };
      const adapter = this.adapters.get(id);
      try {
        const [hit] = (await adapter?.search?.(query, this.settings(id))) ?? [];
        return hit ? { track: hit } : attempt(index + 1, lastError);
      } catch (err) {
        return attempt(index + 1, errorText(err));
      }
    };
    return attempt(0, `Nichts gefunden für „${query}“.`);
  }
}
