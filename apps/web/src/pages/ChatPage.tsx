import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { CHAT_ROLES, ROLE_LABELS, type ChatRole, type ChatSettings, type CommandId, type CommandInfo } from '@moinbeats/core';
import { api } from '../api.ts';
import { LinkBox } from './LinkBox.tsx';

interface Account {
  readonly clientId: string;
  readonly hasSecret: boolean;
  readonly channel: string;
  readonly connectedAs: string;
  readonly state: string;
  readonly error: string;
  readonly redirectUri: string;
  readonly webhookUrl?: string;
  readonly lastEventAt?: number;
}

interface LogEntry {
  readonly at: number;
  readonly platform: string;
  readonly user: string;
  readonly text: string;
  readonly reply?: string;
  readonly error?: string;
  readonly via?: 'moin_julia';
}

interface ChatData {
  readonly settings: ChatSettings;
  readonly commands: readonly CommandInfo[];
  readonly twitch: Account;
  readonly kick: Account;
  readonly log: readonly LogEntry[];
}

type Platform = 'twitch' | 'kick';

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const RELOAD_MS = 5000;
const STATE_LABEL: Readonly<Record<string, string>> = { aus: '⚪ nicht verbunden', verbinde: '🟡 verbinde …', verbunden: '🟢 verbunden', fehler: '🔴 Fehler' };

const GUIDE: Readonly<Record<Platform, ReactElement>> = {
  twitch: (
    <>
      Auf <a href="https://dev.twitch.tv/console/apps" target="_blank" rel="noreferrer">dev.twitch.tv/console/apps</a> eine App anlegen (Kategorie „Chat Bot“, Client-Typ „Vertraulich“).
    </>
  ),
  kick: (
    <>
      Auf <a href="https://kick.com/settings/developer" target="_blank" rel="noreferrer">kick.com/settings/developer</a> eine App anlegen und „Webhooks“ einschalten.
    </>
  ),
};

function PlatformBox({ platform, account, reload }: { readonly platform: Platform; readonly account: Account; readonly reload: () => Promise<void> }): ReactElement {
  const name = platform === 'twitch' ? 'Twitch' : 'Kick';
  const [clientId, setClientId] = useState(account.clientId);
  const [secret, setSecret] = useState('');
  const [channel, setChannel] = useState(account.channel);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get(platform);
    if (result === 'ok') setMessage(`${name} ist verbunden. 🎉`);
    else if (result) setError(result);
    if (result) window.history.replaceState(null, '', window.location.pathname);
  }, [platform, name]);

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setMessage('');
    setError('');
    try {
      await api(`/api/chat/${platform}`, { clientId, clientSecret: secret, channel });
      setSecret('');
      setMessage('Gespeichert.');
      await reload();
    } catch (err) {
      setError(errorText(err));
    }
  };

  const disconnect = async (): Promise<void> => {
    await api(`/api/chat/${platform}/disconnect`, {});
    setMessage(`${name} getrennt.`);
    await reload();
  };

  return (
    <section className="card" data-chat={platform}>
      <h2>
        {name} <span className="muted small">{STATE_LABEL[account.state] ?? account.state}</span>
      </h2>
      <ol className="steps small">
        <li>{GUIDE[platform]}</li>
        <li>
          Als Redirect-URL genau das eintragen: <code>{account.redirectUri}</code>
        </li>
        {platform === 'kick' && (
          <li>
            Als Webhook-URL eintragen: <code>{account.webhookUrl}</code> (muss aus dem Internet per HTTPS erreichbar sein)
          </li>
        )}
        <li>Client-ID und Client-Secret hier speichern, dann „Verbinden“.</li>
      </ol>
      <form className="grid-form" onSubmit={(event) => void save(event)}>
        <label>
          Client-ID
          <input id={`${platform}-clientId`} value={clientId} onChange={(event) => setClientId(event.target.value)} autoComplete="off" />
        </label>
        <label>
          Client-Secret
          <input
            id={`${platform}-secret`}
            type="password"
            value={secret}
            placeholder={account.hasSecret ? '•••••• gespeichert' : ''}
            onChange={(event) => setSecret(event.target.value)}
            autoComplete="off"
          />
        </label>
        {platform === 'twitch' && (
          <label>
            Dein Kanal (Name)
            <input id="twitch-channel" value={channel} onChange={(event) => setChannel(event.target.value)} placeholder="z. B. moinmornhart" />
          </label>
        )}
        <div className="row wrap">
          <button className="primary" type="submit">
            Speichern
          </button>
          {account.connectedAs ? (
            <button type="button" className="ghost" onClick={() => void disconnect()}>
              Trennen ({account.connectedAs})
            </button>
          ) : (
            <a className={`button${account.hasSecret ? '' : ' disabled'}`} href={`/api/chat/${platform}/connect`}>
              Mit {name} verbinden
            </a>
          )}
        </div>
      </form>
      {platform === 'twitch' && (
        <p className="muted small">
          Angemeldet wird das Konto, das im Chat antwortet: ein eigener Bot-Account (dann im Kanal zum Mod machen: <code>/mod botname</code>) oder dein eigenes Konto.
        </p>
      )}
      {platform === 'kick' && <p className="muted small">Bei Kick meldest du dich mit deinem Kanal an; der Bot antwortet unter deinem Namen.</p>}
      {account.error && <p className="error">{account.error}</p>}
      {message && <p className="ok">{message}</p>}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/** Twitch und Kick verbinden, alle Befehle einstellen und im Test-Chat ausprobieren. */
export function ChatPage(): ReactElement {
  const [data, setData] = useState<ChatData>();
  const [settings, setSettings] = useState<ChatSettings>();
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const [testUser, setTestUser] = useState('Testzuschauer');
  const [testRole, setTestRole] = useState<ChatRole>('viewer');
  const [testText, setTestText] = useState('!sr ');
  const [chatLines, setChatLines] = useState<ReadonlyArray<{ readonly who: string; readonly text: string }>>([]);
  const chatBox = useRef<HTMLDivElement>(null);

  // Neueste Zeile im Test-Chat immer sichtbar halten.
  useEffect(() => {
    chatBox.current?.scrollTo({ top: chatBox.current.scrollHeight });
  }, [chatLines]);

  const reload = async (): Promise<void> => {
    try {
      const next = await api<ChatData>('/api/chat');
      setData(next);
      setSettings((old) => old ?? next.settings);
    } catch (err) {
      setError(errorText(err));
    }
  };

  useEffect(() => {
    void reload();
    const timer = setInterval(() => void reload(), RELOAD_MS);
    return () => clearInterval(timer);
  }, []);

  if (!data || !settings) return <p className="muted">Lädt …</p>;

  const setCommand = (id: CommandId, patch: Partial<ChatSettings['commands'][CommandId]>): void =>
    setSettings({ ...settings, commands: { ...settings.commands, [id]: { ...settings.commands[id], ...patch } } });

  const save = async (): Promise<void> => {
    setSaved('');
    setError('');
    try {
      const result = await api<{ settings: ChatSettings }>('/api/chat/settings', settings);
      setSettings(result.settings);
      setSaved('Gespeichert.');
    } catch (err) {
      setError(errorText(err));
    }
  };

  const test = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!testText.trim()) return;
    try {
      const { reply } = await api<{ reply: string | null }>('/api/chat/test', { user: testUser, role: testRole, text: testText });
      setChatLines((lines) => [...lines, { who: testUser, text: testText }, { who: '🤖 MoinBeats', text: reply ?? '(keine Antwort – kein Befehl)' }]);
      setTestText(`${settings.prefix}`);
      setSettings((await api<ChatData>('/api/chat')).settings);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <div className="page">
      <h1>💬 Chat & Befehle</h1>
      <p className="muted">Zuschauer wünschen Songs per Chat. Verbinde Twitch und/oder Kick – oder probiere unten alles im Test-Chat aus.</p>
      <div className="two-col">
        <PlatformBox platform="twitch" account={data.twitch} reload={reload} />
        <PlatformBox platform="kick" account={data.kick} reload={reload} />
      </div>

      <section className="card">
        <h2>Test-Chat</h2>
        <p className="muted small">Schreib wie ein Zuschauer – die Befehle wirken echt (Wünsche landen in der Warteschlange).</p>
        <div className="test-chat" id="test-chat" ref={chatBox}>
          {chatLines.map((line, index) => (
            <p key={index}>
              <strong>{line.who}:</strong> {line.text}
            </p>
          ))}
        </div>
        <form className="row wrap" onSubmit={(event) => void test(event)}>
          <input id="test-user" value={testUser} onChange={(event) => setTestUser(event.target.value)} aria-label="Name" className="short" />
          <select id="test-role" value={testRole} onChange={(event) => setTestRole(event.target.value as ChatRole)} aria-label="Rolle">
            {CHAT_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
          <input id="test-text" value={testText} onChange={(event) => setTestText(event.target.value)} aria-label="Nachricht" className="grow" />
          <button className="primary" type="submit">
            Senden
          </button>
        </form>
      </section>

      <section className="card">
        <h2>Befehle</h2>
        <div className="row wrap">
          <label>
            Zeichen vor Befehlen
            <input id="chat-prefix" className="short" value={settings.prefix} onChange={(event) => setSettings({ ...settings, prefix: event.target.value })} />
          </label>
          <label>
            Stimmen für !voteskip
            <input
              id="chat-votes"
              className="short"
              type="number"
              min={1}
              value={settings.voteskipNeeded}
              onChange={(event) => setSettings({ ...settings, voteskipNeeded: Number(event.target.value) })}
            />
          </label>
          <label>
            Wartezeit zwischen !sr (Sek.)
            <input
              id="chat-cooldown"
              className="short"
              type="number"
              min={0}
              value={settings.cooldownSeconds}
              onChange={(event) => setSettings({ ...settings, cooldownSeconds: Number(event.target.value) })}
            />
          </label>
          <label className="check">
            <input type="checkbox" checked={settings.requestsOpen} onChange={(event) => setSettings({ ...settings, requestsOpen: event.target.checked })} /> Wünsche offen
          </label>
          <label className="check">
            <input type="checkbox" checked={settings.replies} onChange={(event) => setSettings({ ...settings, replies: event.target.checked })} /> Bot antwortet im Chat
          </label>
        </div>
        <div className="commands-wrap">
        <table className="commands">
          <thead>
            <tr>
              <th>An</th>
              <th>Befehl</th>
              <th>Was er macht</th>
              <th>Wer darf</th>
              <th>Eigene Namen</th>
            </tr>
          </thead>
          <tbody>
            {data.commands.map((command) => {
              const current = settings.commands[command.id];
              return (
                <tr key={command.id} data-command={command.id}>
                  <td>
                    <input type="checkbox" aria-label={`${command.names[0]} an`} checked={current.enabled} onChange={(event) => setCommand(command.id, { enabled: event.target.checked })} />
                  </td>
                  <td>
                    <code>{command.usage.replace('!', settings.prefix)}</code>
                    <div className="muted small">{command.names.slice(1).map((name) => `${settings.prefix}${name}`).join(' ')}</div>
                  </td>
                  <td>{command.description}</td>
                  <td>
                    <select value={current.role} aria-label={`${command.names[0]} Rolle`} onChange={(event) => setCommand(command.id, { role: event.target.value as ChatRole })}>
                      {CHAT_ROLES.map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABELS[role]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      aria-label={`${command.names[0]} eigene Namen`}
                      value={current.aliases.join(' ')}
                      placeholder="z. B. wunsch"
                      onChange={(event) => setCommand(command.id, { aliases: event.target.value.split(' ') })}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        <div className="row">
          <button id="chat-save" className="primary" onClick={() => void save()}>
            Befehle speichern
          </button>
          {saved && <span className="ok">{saved}</span>}
        </div>
        {error && <p className="error">{error}</p>}
      </section>

      <LinkBox />

      {data.log.length > 0 && (
        <section className="card">
          <h2>Zuletzt im Chat</h2>
          <ul className="chat-log">
            {data.log.map((entry, index) => (
              <li key={`${entry.at}-${index}`}>
                <span className="muted small">{new Date(entry.at).toLocaleTimeString('de-DE')} · {entry.platform}
                  {entry.via === 'moin_julia' && ' · über Moin_Julia'}
                </span> <strong>{entry.user}:</strong> {entry.text}
                {entry.reply && <div>↳ {entry.reply}</div>}
                {entry.error && <div className="error">↳ {entry.error}</div>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
