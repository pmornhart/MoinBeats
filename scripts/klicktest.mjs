// Klick-Test für MoinBeats: klickt die Webseite wie ein Mensch durch.
// Erwartet einen frisch gestarteten Server mit SETUP_CODE=TEST-1234.
// Aufruf: node scripts/klicktest.mjs --url http://localhost:3101 [--shots ordner]
import { chromium, request } from 'playwright';
import { generateKeyPairSync } from 'node:crypto';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const URL = arg('url', 'http://localhost:3100');
const SHOTS = arg('shots', '');
const PASSWORD = 'klicktest-passwort-1';

/** Stille als WAV (sekunden lang) – zum Hochladen. */
const wav = (seconds) => {
  const rate = 8000;
  const data = rate * 2 * seconds;
  const b = Buffer.alloc(44 + data);
  b.write('RIFF', 0); b.writeUInt32LE(36 + data, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(data, 40);
  return b;
};

let ok = 0;
let fail = 0;
const step = async (name, fn) => {
  try {
    await fn();
    ok += 1;
    console.log(`✅ ${name}`);
  } catch (err) {
    fail += 1;
    console.log(`❌ ${name}: ${err.message.split('\n')[0]}`);
  }
};
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await step('Einrichtung mit falschem Code wird abgelehnt', async () => {
  await page.goto(URL);
  await page.fill('input[placeholder="ABCD-1234"]', 'FALSCH-00');
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button.primary');
  await page.getByText('Der Einrichtungs-Code stimmt nicht.').waitFor();
});

await step('Einrichtung klappt', async () => {
  await page.fill('input[placeholder="ABCD-1234"]', 'test-1234');
  await page.click('button.primary');
  await page.locator('.sidebar').waitFor();
});

await step('Anbieter-Seite zeigt 9 Anbieter', async () => {
  await page.click('.sidebar >> text=Musik-Anbieter');
  await page.locator('.provider').nth(8).waitFor();
  if ((await page.locator('.provider').count()) !== 9) throw new Error('nicht 9 Anbieter');
});

await step('Musik hochladen', async () => {
  await page.click('.sidebar >> text=Player');
  await page.setInputFiles('#library-upload', [
    { name: 'Erster_Song.wav', mimeType: 'audio/wav', buffer: wav(1) },
    { name: 'Zweiter Song.wav', mimeType: 'audio/wav', buffer: wav(1) },
    { name: 'notiz.txt', mimeType: 'text/plain', buffer: Buffer.from('x') },
  ]);
  await page.getByText('2 Datei(en) hochgeladen. Nicht übernommen: notiz.txt').waitFor();
  await page.getByText('Erster Song').waitFor();
});

await step('Suche in eigener Musik', async () => {
  await page.fill('#library-search', 'zweit');
  await page.waitForFunction(() => document.querySelectorAll('.queue li').length === 1);
  await page.fill('#library-search', '');
  await page.waitForFunction(() => document.querySelectorAll('.queue li').length === 2);
});

await step('Songs in die Warteschlange', async () => {
  await page.locator('.queue li', { hasText: 'Erster Song' }).getByLabel('In die Warteschlange').click();
  await page.getByText('Erster Song ist in der Warteschlange.').waitFor();
  await page.locator('.queue li', { hasText: 'Zweiter Song' }).getByLabel('In die Warteschlange').click();
  await page.getByText('Zweiter Song ist in der Warteschlange.').waitFor();
});

await step('Doppelter Wunsch wird abgelehnt', async () => {
  await page.locator('.queue li', { hasText: 'Erster Song' }).getByLabel('In die Warteschlange').click();
  await page.getByText('Der Song ist schon in der Warteschlange.').waitFor();
});

await step('Warteschlange sortieren', async () => {
  await page.click('.sidebar >> text=Song-Wünsche');
  await page.getByText('Warteschlange (2)').waitFor();
  await page.locator('.queue li', { hasText: 'Zweiter Song' }).getByLabel('Nach oben').click();
  await page.waitForFunction(() => document.querySelector('.queue li .item strong')?.textContent === 'Zweiter Song');
  await shot(page, '02-wuensche');
});

await step('Spotify-Link wird erklärt', async () => {
  await page.fill('#add-text', 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');
  await page.click('form.card.row button');
  await page.getByText('Spotify ist ausgeschaltet.').waitFor();
});

await step('Regeln speichern', async () => {
  await page.fill('#rule-maxPerUser', '5');
  await page.fill('#rule-blocked', 'böse band');
  await page.click('text=Regeln speichern');
  await page.getByText('Gespeichert.').waitFor();
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#rule-maxPerUser')?.value === '5');
});

await step('YouTube einschalten, Schlüssel bleibt geheim', async () => {
  await page.click('.sidebar >> text=Musik-Anbieter');
  await page.check('#enable-youtube');
  await page.fill('#youtube-apiKey', 'test-schluessel-123');
  await page.locator('[data-provider=youtube] button.primary').click();
  await page.locator('[data-provider=youtube]').getByText('Gespeichert.').waitFor();
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#youtube-apiKey')?.placeholder.includes('gespeichert'));
  if ((await page.content()).includes('test-schluessel-123')) throw new Error('Schlüssel steht in der Seite');
  await page.locator('[data-provider=youtube]').getByText('Schlüssel entfernen').click();
  await page.locator('[data-provider=youtube]').getByText('Entfernt.').waitFor();
  if (!(await page.isChecked('#enable-youtube'))) throw new Error('YouTube nicht mehr an');
});

await step('Ausprobieren findet eigene Datei', async () => {
  await page.selectOption('#default-search', 'local');
  await page.fill('#provider-test', 'Erster');
  await page.getByRole('button', { name: 'Ausprobieren' }).click();
  await page.getByText('Gefunden: Erster Song').waitFor();
});

await step('Spotify einrichten: Redirect-URI, Verbinden-Link, abgelaufene Anmeldung', async () => {
  await page.check('#enable-spotify');
  await page.fill('#spotify-clientId', '0123456789abcdef0123456789abcdef');
  await page.fill('#spotify-clientSecret', 'geheimes-secret');
  await page.locator('[data-provider=spotify] button.primary').click();
  await page.locator('[data-provider=spotify]').getByText('Gespeichert.').waitFor();
  await page.locator('#spotify-redirect').waitFor();
  const redirect = await page.locator('#spotify-redirect').textContent();
  if (!redirect.endsWith('/api/spotify/callback')) throw new Error(`Redirect ${redirect}`);
  const res = await page.request.get(`${URL}/api/spotify/connect`, { maxRedirects: 0 });
  const location = res.headers().location ?? '';
  if (!location.startsWith('https://accounts.spotify.com/authorize') || !location.includes('client_id=0123456789abcdef')) throw new Error(location);
  await page.goto(`${URL}/api/spotify/callback?code=x&state=falsch`);
  await page.getByText('Die Anmeldung ist abgelaufen').waitFor();
  if ((await page.content()).includes('geheimes-secret')) throw new Error('Secret steht in der Seite');
  await shot(page, '04-anbieter-spotify');
});

await step('Apple Music einrichten: falscher Schlüssel abgelehnt, richtiger gespeichert, Token kommt', async () => {
  const pem = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const card = page.locator('[data-provider=applemusic]');
  await page.check('#enable-applemusic');
  await page.fill('#applemusic-teamId', 'ABCDE12345');
  await page.fill('#applemusic-keyId', 'KEY1234567');
  await page.fill('#applemusic-privateKey', 'kein schlüssel');
  await card.locator('button.primary').click();
  await card.getByText('lässt sich nicht lesen').waitFor();
  await page.fill('#applemusic-privateKey', pem);
  await card.locator('button.primary').click();
  await card.getByText('Gespeichert.').waitFor();
  if ((await page.content()).includes('PRIVATE KEY-----\n')) throw new Error('Schlüssel steht in der Seite');
  const token = await (await page.request.get(`${URL}/api/apple/token`)).json();
  if (!token.token?.startsWith('ey') || token.storefront !== 'de') throw new Error(JSON.stringify(token));
  await page.fill('#provider-test', 'https://music.apple.com/de/album/x/1440857781?i=1440857796');
  await page.getByRole('button', { name: 'Ausprobieren' }).click();
  const text = await page.locator('form.row.wrap p').first().textContent({ timeout: 15000 });
  if (!/Apple lehnt den Schlüssel ab|nicht erreichbar/.test(text)) throw new Error(text);
});

let ytAdded = false;
await step('YouTube-Link als Wunsch (echtes Netz, oEmbed)', async () => {
  await page.click('.sidebar >> text=Song-Wünsche');
  await page.fill('#add-text', 'https://youtu.be/dQw4w9WgXcQ');
  await page.click('form.card.row button');
  const result = await Promise.race([
    page.getByText('Hinzugefügt.').waitFor().then(() => 'ok'),
    page.locator('p.error').waitFor().then(() => 'fehler'),
  ]);
  if (result === 'ok') {
    await page.getByText('Never Gonna Give You Up').first().waitFor();
    ytAdded = true;
  } else {
    console.log(`   ⚠️ YouTube nicht erreichbar: ${await page.locator('p.error').textContent()}`);
  }
});

const embedsAdded = [];
await step('Deezer und SoundCloud einschalten, Links als Wunsch (echtes Netz)', async () => {
  await page.click('.sidebar >> text=Musik-Anbieter');
  for (const id of ['deezer', 'soundcloud']) {
    await page.check(`#enable-${id}`);
    await page.locator(`[data-provider=${id}] button.primary`).click();
    await page.locator(`[data-provider=${id}]`).getByText('Gespeichert.').waitFor();
  }
  await page.click('.sidebar >> text=Song-Wünsche');
  const links = [
    ['deezer', 'https://www.deezer.com/de/track/3135556', 'Harder, Better, Faster, Stronger'],
    ['soundcloud', 'https://soundcloud.com/forss/flickermood', 'Flickermood'],
  ];
  for (const [id, link, title] of links) {
    await page.fill('#add-text', link);
    await page.click('form.card.row button');
    const result = await Promise.race([
      page.getByText(title).first().waitFor({ timeout: 15000 }).then(() => 'ok'),
      page.locator('p.error').waitFor({ timeout: 15000 }).then(() => 'fehler'),
    ]);
    if (result === 'ok') embedsAdded.push([id, title]);
    else console.log(`   ⚠️ ${id} nicht erreichbar: ${await page.locator('p.error').textContent()}`);
  }
});

let playerUrl = '';
await step('Player-Link vorhanden', async () => {
  await page.click('.sidebar >> text=Player');
  await page.waitForFunction(() => document.querySelector('#player-url')?.value.includes('/play?key='));
  playerUrl = await page.inputValue('#player-url');
});

await step('Player spielt beide Songs nacheinander ab', async () => {
  const player = await context.newPage();
  player.on('pageerror', (e) => errors.push(`Player: ${e.message}`));
  await player.goto(playerUrl);
  await player.click('text=Player starten');
  await player.getByText('Zweiter Song').first().waitFor();
  await page.getByText('● Player verbunden').waitFor({ timeout: 15000 });
  if (ytAdded) {
    await player.locator('h1', { hasText: 'Never Gonna Give You Up' }).waitFor({ timeout: 15000 });
    await player.locator('.yt-box iframe').waitFor({ timeout: 15000 });
    await shot(player, '03-player-youtube');
    await page.click('text=Überspringen');
  }
  for (const [id, title] of embedsAdded) {
    await player.locator('h1', { hasText: title }).waitFor({ timeout: 15000 });
    await player.locator('iframe.embed-player').waitFor({ timeout: 15000 });
    await player.waitForTimeout(3000);
    await shot(player, `06-player-${id}`);
    await page.click('text=Überspringen');
  }
  await player.getByText('Keine Wünsche in der Warteschlange').waitFor({ timeout: 15000 });
  await shot(player, '02-player-fenster');
  await player.close();
});

await step('Verlauf zeigt beide als gespielt', async () => {
  await page.click('.sidebar >> text=Song-Wünsche');
  await page.waitForFunction((n) => document.querySelectorAll('li.played').length === n, (ytAdded ? 3 : 2) + embedsAdded.length);
});

const chatSay = async (text, expected) => {
  const before = await page.locator('#test-chat p').count();
  await page.fill('#test-text', text);
  await page.click('#test-chat + form button');
  await page.waitForFunction((n) => document.querySelectorAll('#test-chat p').length >= n + 2, before);
  const answer = await page.locator('#test-chat p').last().textContent();
  if (!expected.test(answer ?? '')) throw new Error(`${text} → ${answer}`);
};

await step('Chat & Befehle: 15 Befehle, Test-Chat mit !sr, Rechten, !queue, !wrongsong', async () => {
  await page.click('.sidebar >> text=Chat & Befehle');
  await page.locator('tr[data-command]').nth(14).waitFor();
  await page.fill('#test-user', 'Anna');
  await chatSay('!sr Zweiter Song', /✅/);
  await chatSay('!queue', /1\. /);
  await chatSay('!skip', /nur für Mods/);
  await chatSay('!wrongsong', /ist raus/);
  await chatSay('!mysong', /keinen offenen Wunsch/);
  await page.selectOption('#test-role', 'mod');
  await chatSay('!sroff', /geschlossen/);
  await page.selectOption('#test-role', 'viewer');
  await chatSay('!sr Erster Song', /gerade geschlossen/);
  await page.selectOption('#test-role', 'mod');
  await chatSay('!sron', /offen/);
});

await step('Eigener Befehlsname und Twitch einrichten (Secret bleibt geheim, Verbinden-Link)', async () => {
  await page.fill('tr[data-command=sr] input[aria-label="sr eigene Namen"]', 'wunsch');
  await page.click('#chat-save');
  await page.getByText('Gespeichert.').first().waitFor();
  await page.selectOption('#test-role', 'viewer');
  await chatSay('!wunsch Erster Song', /✅/);
  await page.selectOption('#test-role', 'broadcaster');
  await chatSay('!srclear', /gelöscht/);
  await page.fill('#twitch-clientId', 'test-client-id');
  await page.fill('#twitch-secret', 'test-geheim-456');
  await page.fill('#twitch-channel', '@MeinKanal');
  await page.locator('[data-chat=twitch] button.primary').click();
  await page.locator('[data-chat=twitch]').getByText('Gespeichert.').waitFor();
  await shot(page, '07-chat-befehle');
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#twitch-secret')?.placeholder.includes('gespeichert'));
  if ((await page.content()).includes('test-geheim-456')) throw new Error('Secret steht in der Seite');
  if ((await page.inputValue('#twitch-channel')) !== 'meinkanal') throw new Error('Kanalname nicht bereinigt');
  const res = await page.request.get(`${URL}/api/chat/twitch/connect`, { maxRedirects: 0 });
  const location = res.headers().location ?? '';
  if (!location.startsWith('https://id.twitch.tv/oauth2/authorize') || !location.includes('client_id=test-client-id')) throw new Error(`falscher Link: ${location}`);
  const anon = await request.newContext();
  const hook = await anon.post(`${URL}/api/chat/kick/webhook`, { data: { content: '!skip' } });
  await anon.dispose();
  if (hook.status() !== 400) throw new Error(`Kick-Webhook ohne Signatur gab ${hook.status()}`);
});

await step('Player am PC: Helfer-Download, Meldung vom Helfer, Befehl, !song im Chat', async () => {
  await page.click('.sidebar >> text=Player');
  await page.locator('#desktop-box').getByText('Helfer nicht gestartet').waitFor();
  const download = await page.request.get(`${URL}/api/desktop/helper.cmd`);
  const body = await download.text();
  if (!body.startsWith('@echo off\r\n') || !body.includes('/api/play/desktop')) throw new Error('Helfer-Datei falsch');
  const key = body.match(/\$MoinKey = '([^']+)'/)?.[1];
  if (!key) throw new Error('kein Schlüssel in der Helfer-Datei');
  const report = (data) => page.request.post(`${URL}/api/play/desktop?key=${key}`, { data });
  await report({ app: 'AppleInc.AppleMusicWin_x!App', title: 'Bürolied', artist: 'Die Ärzte', playing: true, positionMs: 61000, durationMs: 200000 });
  await page.locator('#desktop-box').getByText('Helfer verbunden').waitFor();
  await page.locator('#desktop-box').getByText('Bürolied').waitFor();
  await page.locator('#desktop-box').getByLabel('Weiter').click();
  const answer = await (await report({ app: 'AppleInc.AppleMusicWin_x!App', title: 'Bürolied', artist: 'Die Ärzte', playing: true })).json();
  if (answer.commands?.[0] !== 'next') throw new Error(`Befehl nicht angekommen: ${JSON.stringify(answer)}`);
  await shot(page, '08-player-am-pc');
  await page.click('.sidebar >> text=Chat & Befehle');
  await page.fill('#test-text', '!song');
  await page.click('#test-chat + form button');
  await page.locator('#test-chat p', { hasText: 'Gerade läuft (Apple Music): Bürolied – Die Ärzte' }).waitFor();
});

await step('KI-DJ: OpenAI-kompatiblen Dienst einrichten, Wunsch auflegen, !dj im Chat', async () => {
  const { createServer } = await import('node:http');
  const ai = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: '{"songs":[{"artist":"","title":"Erster Song"},{"artist":"","title":"Zweiter Song"}]}' } }] }));
  });
  await new Promise((resolve) => ai.listen(3199, '127.0.0.1', resolve));
  try {
    await page.click('.sidebar >> text=KI-DJ');
    await page.selectOption('#dj-provider', 'openai');
    await page.fill('#dj-baseUrl', 'http://127.0.0.1:3199/v1');
    await page.fill('#dj-model', 'test-modell');
    await page.click('form.grid-form button.primary');
    await page.getByText('Gespeichert.').waitFor();
    await page.fill('#dj-prompt', 'was Ruhiges');
    await page.click('#dj-play');
    await page.locator('#dj-result').getByText('In der Warteschlange').waitFor({ timeout: 20000 });
    await shot(page, '09-ki-dj');
    await page.click('.sidebar >> text=Chat & Befehle');
    await page.selectOption('#test-role', 'mod');
    await page.fill('#test-text', '!srclear');
    await page.click('#test-chat + form button');
    await page.locator('#test-chat p', { hasText: 'gelöscht' }).last().waitFor();
    await page.fill('#test-text', '!dj noch was Ruhiges');
    await page.click('#test-chat + form button');
    await page.locator('#test-chat p', { hasText: 'KI-DJ legt auf' }).last().waitFor({ timeout: 20000 });
    await page.fill('#test-text', '!srclear');
    await page.click('#test-chat + form button');
  } finally {
    ai.close();
  }
});

await step('Overlays: Vorschau, Aussehen speichern, Links für OBS, Läuft gerade und Hinweis live', async () => {
  await page.click('.sidebar >> text=Overlays');
  await page.locator('.overlay-grid iframe').nth(2).waitFor();
  if ((await page.locator('.overlay-grid iframe').count()) !== 3) throw new Error('nicht 3 Vorschauen');
  await page.selectOption('#overlay-theme', 'neon');
  await page.fill('#overlay-hint', 'Wünsch dir was mit {prefix}sr <Song>');
  await page.click('#overlay-save');
  await page.getByText('Gespeichert – die Overlays').waitFor();
  await page.locator('#overlay-laeuft').getByText('Link zeigen').click();
  const link = await page.locator('#overlay-laeuft .overlay-link').inputValue();
  if (!link.includes('/overlay?typ=laeuft&key=')) throw new Error(`Link falsch: ${link}`);
  await page.locator('#overlay-laeuft').getByText('Link verstecken').click();
  await page.frameLocator('#overlay-hinweis iframe').locator('#ov-hint', { hasText: 'Wünsch dir was mit !sr <Song>' }).waitFor();
  await shot(page, '10-overlays');
  const key = new globalThis.URL(link).searchParams.get('key');
  await page.request.post(`${URL}/api/play/desktop?key=${key}`, { data: { app: 'AppleInc.AppleMusicWin_x!App', title: 'Bürolied', artist: 'Die Ärzte', playing: true, positionMs: 61000, durationMs: 200000 } });
  const obs = await context.newPage();
  obs.on('pageerror', (err) => errors.push(`Overlay: ${err.message}`));
  await obs.setViewportSize({ width: 640, height: 160 });
  await obs.goto(link);
  await obs.locator('#ov-now .ov-title').waitFor();
  const bg = await obs.evaluate(() => getComputedStyle(document.body).backgroundColor);
  if (bg !== 'rgba(0, 0, 0, 0)') throw new Error(`Hintergrund nicht durchsichtig: ${bg}`);
  await obs.addStyleTag({ content: 'html.overlay-page body { background: #3b3f70 !important; }' });
  await obs.waitForTimeout(800);
  await shot(obs, '10-overlay-laeuft');
  await obs.goto(link.replace('typ=laeuft', 'typ=gibtsnicht'));
  await obs.getByText('Unbekanntes Overlay').waitFor();
  await obs.close();
});

await step('Moin_Julia-Anbindung: einschalten, Schlüssel, Befehl von außen, Eintrag im Verlauf', async () => {
  await page.click('.sidebar >> text=Chat & Befehle');
  await page.locator('#link-box').getByText('Anbindung aus').waitFor();
  await page.check('#link-enabled');
  await page.locator('#link-box p.ok', { hasText: 'Anbindung an.' }).waitFor();
  const token = await page.locator('#link-token').inputValue();
  if (!token.startsWith('mb_')) throw new Error('kein Schlüssel');
  const julia = await request.newContext();
  const denied = await julia.get(`${URL}/api/ext/status`, { headers: { authorization: 'Bearer falsch' } });
  if (denied.status() !== 401) throw new Error(`falscher Schlüssel: ${denied.status()}`);
  const answer = await (await julia.post(`${URL}/api/ext/chat`, { headers: { authorization: `Bearer ${token}` }, data: { platform: 'twitch', user: 'juliatest', role: 'viewer', text: '!queue' } })).json();
  await julia.dispose();
  if (!answer.handled || !answer.reply) throw new Error(`Antwort: ${JSON.stringify(answer)}`);
  await page.reload();
  await page.locator('.chat-log li', { hasText: 'juliatest' }).getByText('über Moin_Julia').waitFor();
  await page.locator('#link-box').scrollIntoViewIfNeeded();
  await shot(page, '12-moin-julia');
});

await step('Update: neue Version erkannt, Knopf stößt das Update an (Server mit MB_INSTALL=lxc und MB_VERSION_URL auf :3198)', async () => {
  const { createServer } = await import('node:http');
  const github = createServer((req, res) => res.end('99.0.0\n'));
  await new Promise((resolve) => github.listen(3198, '127.0.0.1', resolve));
  try {
    await page.click('.sidebar >> text=Einstellungen');
    await page.locator('#update-box').getByText('Jetzt nach Updates suchen').click();
    await page.locator('#update-start', { hasText: 'Auf 99.0.0 aktualisieren' }).click();
    await page.locator('#update-box').getByText('Update läuft').waitFor();
    const status = await (await page.request.get(`${URL}/api/system`)).json();
    if (!status.requested) throw new Error('Update wurde nicht angefordert');
    await shot(page, '11-update');
  } finally {
    github.close();
  }
});

await step('Unterseite neu laden bleibt auf der Seite', async () => {
  await page.goto(`${URL}/wuensche`);
  await page.getByText('Regeln für Wünsche').waitFor();
});

await step('Ohne Anmeldung und mit falschem Schlüssel gibt es nichts', async () => {
  const anon = await request.newContext();
  const checks = [`${URL}/api/play/start?key=falsch`, `${URL}/api/queue/clear`, `${URL}/api/library`];
  const codes = await Promise.all(checks.map(async (url) => (await anon.post(url)).status()));
  await anon.dispose();
  if (codes.some((c) => c !== 401)) throw new Error(`Status ${codes.join(', ')}`);
});

await step('Keine Fehler in der Browser-Konsole', async () => {
  if (errors.length) throw new Error(errors.join(' | '));
});

await browser.close();
console.log(`FERTIG ${ok}/${ok + fail}`);
process.exit(fail ? 1 : 0);
