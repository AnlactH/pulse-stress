// Runs the finished Scriptable widget against a stand-in for Scriptable and a
// fake Google. Run: node SelfTest/web/widget-test.mjs [folder for HTML previews]
import { readFileSync, writeFileSync } from 'node:fs';
import { widgetSource } from '../../widget/build.mjs';
import { fakeHealth } from './fake-health.mjs';
import { analyze, dayKey } from '../../web/engine.mjs';
import { sync } from '../../web/sync.mjs';

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? '✓' : '✗'} ${name}`); if (!ok) failures++; };
const source = readFileSync(new URL('../../web/stress-widget.txt', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
check(source === widgetSource(), 'web/stress-widget.txt is up to date (node widget/build.mjs)');

const keychain = new Map();
const disk = new Map();
const google = { online: true, refresh: 'ok', scope: 'all', code: 'good/code+1' };
let calls = [];
let phone = [375, 667]; // the smallest one with Lock Screen widgets
const AsyncFunction = (async () => {}).constructor;

// Only what Scriptable documents, as it ignores or refuses anything else.
const KNOWN = {
  widget: ['url', 'refreshAfterDate', 'backgroundGradient', 'backgroundColor', 'spacing', 'addAccessoryWidgetBackground'],
  stack: ['size', 'spacing', 'backgroundColor', 'url'],
  text: ['font', 'textColor', 'lineLimit', 'minimumScaleFactor'],
  image: ['imageSize'],
  spacer: [],
};
class Node {
  constructor(kind, value) {
    Object.assign(this, { kind, value, children: [], vertical: false, align: '', padding: null });
    return new Proxy(this, { set: (node, name, v) => { if (!(name in node) && !KNOWN[kind].includes(name)) throw new Error(`${kind} has no ${String(name)}`); node[name] = v; return true; } });
  }
  add(kind, value) { const n = new Node(kind, value); this.children.push(n); return n; }
  addText(v) { if (typeof v !== 'string' || /undefined|NaN|null/.test(v)) throw new Error(`addText got ${v}`); return this.add('text', v); }
  addSpacer(v) { return this.add('spacer', v ?? null); }
  addStack() { return this.add('stack'); }
  addImage(v) { return this.add('image', v); }
  layoutVertically() { this.vertical = true; }
  centerAlignContent() { this.align = 'center'; }
  bottomAlignContent() { this.align = 'flex-end'; }
  setPadding(...p) { this.padding = p; }
  get words() { return [this.kind === 'text' ? this.value : this.value?.words ?? '', ...this.children.map((c) => c.words)].filter(Boolean).join(' | '); }
}

/** One run of the script, as Scriptable would do it. */
async function run({ app = false, family = 'small', query = {}, name = 'Stress Widget', taps = [], form = [] } = {}) {
  const out = { alerts: [], opened: null, widget: null, shown: null, complete: false };
  calls = [];
  class Alert {
    constructor() { this.actions = []; this.fields = []; }
    addAction(a) { this.actions.push(a); }
    addCancelAction() {}
    addTextField(p, v) { if (typeof v !== 'string') throw new Error('text field needs a string'); this.fields.push(v); }
    addSecureTextField(p, v) { this.addTextField(p, v); }
    async presentAlert() { out.alerts.push(this); return taps.length ? taps.shift() : 0; }
    textFieldValue(i) { return form[i] ?? this.fields[i]; }
  }
  class Request {
    constructor(url) { this.url = url; this.method = 'GET'; }
    async loadString() {
      const u = new URL(this.url);
      calls.push({ host: u.host, type: u.pathname.split('/')[5], filter: u.searchParams.get('filter'), size: u.searchParams.get('pageSize'), body: this.body, auth: this.headers?.Authorization });
      if (!google.online) throw new Error('The Internet connection appears to be offline.');
      if (u.host === 'oauth2.googleapis.com') {
        const b = Object.fromEntries(new URLSearchParams(this.body));
        const scope = ['health_metrics_and_measurements', 'sleep', 'activity_and_fitness'].slice(google.scope === 'all' ? 0 : 1).map((s) => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`).join(' ');
        this.response = { statusCode: 200, headers: {} };
        if (b.client_secret !== 'hush') return JSON.stringify({ error: 'invalid_client', error_description: 'The provided client secret is invalid.' });
        if (b.grant_type === 'authorization_code') return JSON.stringify(b.code === google.code ? { access_token: 'A1', refresh_token: 'R1', expires_in: 3599, scope } : { error: 'invalid_grant' });
        return JSON.stringify(google.refresh === 'ok' && b.refresh_token === 'R1' ? { access_token: 'A2', expires_in: 3599, scope } : { error: 'invalid_grant' });
      }
      const { status, body } = fakeHealth(this.url);
      this.response = { statusCode: status, headers: {} };
      return JSON.stringify(body);
    }
    async loadJSON() { return JSON.parse(await this.loadString()); }
  }
  class ListWidget extends Node { constructor() { super('widget'); } }
  for (const f of ['presentLarge', 'presentMedium', 'presentSmall']) ListWidget.prototype[f] = async function () { out.shown = this; };
  class DrawContext {
    constructor() { this.dots = []; this.texts = []; }
    setFillColor(c) { this.color = c; }
    setTextColor() {}
    setFont(f) { this.font = f; }
    setTextAlignedCenter() {}
    fillEllipse(r) {
      if (![r.x, r.y, r.w, r.h].every(Number.isFinite)) throw new Error('bad rect');
      if (r.x < -0.01 || r.y < -0.7 || r.x + r.w > this.size.width + 0.01 || r.y + r.h > this.size.height + 0.7) throw new Error(`dot outside the picture: ${JSON.stringify(r)}`);
      this.dots.push({ ...r, color: this.color });
    }
    drawTextInRect(value, rect) { if (typeof value !== 'string') throw new Error('drawTextInRect needs a string'); this.texts.push({ value, rect, font: this.font }); }
    getImage() { return { size: this.size, dots: this.dots, texts: this.texts, words: this.texts.map((t) => t.value).join(' ') }; }
  }
  class Color { constructor(hex, alpha = 1) { if (!/^#[0-9a-f]{6}$/.test(hex) || !(alpha > 0 && alpha <= 1)) throw new Error(`bad color ${hex} ${alpha}`); this.hex = hex; this.alpha = alpha; } }
  const world = {
    Alert, Request, ListWidget, DrawContext, Color,
    LinearGradient: class {},
    Point: class { constructor(x, y) { this.x = x; this.y = y; } },
    Size: class { constructor(w, h) { if (!(w > 0 && h > 0)) throw new Error('bad size'); this.width = w; this.height = h; } },
    Rect: class { constructor(x, y, w, h) { Object.assign(this, { x, y, w, h }); } },
    Font: Object.fromEntries(['systemFont', 'mediumSystemFont', 'semiboldSystemFont'].map((style) => [style, (size) => ({ style, size })])),
    Keychain: {
      contains: (k) => keychain.has(k), set: (k, v) => { if (typeof v !== 'string') throw new Error('Keychain needs a string'); keychain.set(k, v); }, remove: (k) => keychain.delete(k),
      get: (k) => { if (!keychain.has(k)) throw new Error('not in the Keychain'); return keychain.get(k); },
    },
    FileManager: { local: () => ({
      documentsDirectory: () => '/docs', joinPath: (a, b) => `${a}/${b}`, fileExists: (p) => disk.has(p), remove: (p) => disk.delete(p), writeString: (p, v) => disk.set(p, v),
      readString: (p) => { if (!disk.has(p)) throw new Error('no file'); return disk.get(p); },
    }) },
    Timer: { schedule: (ms, repeats, f) => setImmediate(f) },
    UUID: { string: () => crypto.randomUUID() },
    Safari: { open: (url) => { out.opened = new URL(url); } },
    Device: { locale: () => 'en_US', screenSize: () => ({ width: phone[0], height: phone[1] }) },
    Script: { name: () => name, setWidget: (w) => { out.widget = w; }, complete: () => { out.complete = true; } },
    args: { queryParameters: query },
    config: { runsInApp: app, runsInWidget: !app, widgetFamily: app ? null : family },
    console: { log: () => {} },
  };
  await new AsyncFunction(...Object.keys(world), source)(...Object.values(world));
  if (!out.complete) throw new Error('Script.complete() is missing');
  return out;
}
const file = () => JSON.parse([...disk.values()][0]);
const words = async (family) => (await run({ family })).widget.words;

// MARK: Setup
check((await words('small')).includes('Tap to sign in') && calls.length === 0, 'New widget asks to sign in and contacts nobody');
check((await run({ app: true, name: 'Untitled' })).alerts[0].title === 'Rename this script', 'Wrong script name is explained');
const ID = '123-abc.apps.googleusercontent.com';
check((await run({ app: true, form: ['nonsense', '', ''] })).opened === null, 'Incomplete setup does not open Google');
let r = await run({ app: true, form: [` ${ID} `, 'hush', '30'] });
const asked = Object.fromEntries(r.opened.searchParams);
check(r.opened.host === 'accounts.google.com' && asked.response_type === 'code' && asked.access_type === 'offline' && asked.client_id === ID && asked.scope.split(' ').every((s) => s.endsWith('.readonly')) && asked.scope.split(' ').length === 3, 'Google opens with a lasting, read-only request');
check(!r.opened.href.includes('hush'), 'The secret is never part of an address');
check((await run({ app: true, query: { code: google.code, state: 'widget-other' } })).alerts[0].title === 'Please sign in again' && calls.length === 0, 'Answer with a wrong state is refused');

const signIn = async () => {
  const { opened } = await run({ app: true, taps: keychain.has('stress-widget.refresh') ? [2, 0] : [], form: [ID, 'hush', '30'] });
  return { app: true, query: { code: google.code, state: opened.searchParams.get('state') } };
};
google.scope = 'some';
check((await run(await signIn())).alerts[0].title === 'One permission is missing' && !keychain.has('stress-widget.refresh'), 'Missing permission is explained');
google.scope = 'all';
r = await run(await signIn());
check(r.alerts.length === 1 && r.alerts[0].title === 'Connected' && r.shown.words.includes('Last night'), 'Sign-in loads the last weeks and shows them');
check(calls.every((c) => ['oauth2.googleapis.com', 'health.googleapis.com'].includes(c.host)), 'Only Google is contacted');
check(calls.filter((c) => c.host.startsWith('oauth2')).length === 1, 'Google’s one-time code is used once');
check(!/hush|R1|"A1"|apps\.googleusercontent/.test([...disk.values()].join()), 'Sign-in details are only in the Keychain');

// MARK: Widget
check(!keychain.has('stress-widget.state'), 'The sign-in state is used up');
const small = await words('small');
check(/^\d+ \| Stress \| \d+:\d\d[^|]* \| .+ your normal$/.test(small) && calls.length <= 16, `Small widget shows the score (${small})`);
check(calls.filter((c) => c.type === 'heart-rate').every((c) => Date.now() - Date.parse(c.filter.match(/"([^"]+)"/)[1]) < 26 * 3_600_000 && c.size === '2000'), 'The widget loads only what is new, in small pages');
for (const f of ['medium', 'large', 'extraLarge', 'accessoryRectangular', 'accessoryCircular', 'accessoryInline']) check((await words(f)).length > 0, `Draws ${f}: ${(await words(f)).slice(0, 90)}`);
const large = await words('large');
check(/Skin \| [\d.]+ \| [\d.]+ \| °C/.test(large) && !large.includes('°F') && ['Sleep', 'Breathing', 'HRV', 'Resting pulse'].every((n) => large.includes(n)), 'The large widget lists the night, always in Celsius');
const pictures = (n) => [...(n.kind === 'image' ? [n] : []), ...n.children.flatMap(pictures)];
r = await run({ family: 'large' });
check(pictures(r.widget)[0].value.dots.length > 2000 && r.widget.backgroundGradient.colors.length === 2, 'It draws the dotted body');
r = await run({ family: 'medium' });
check(r.widget.url === 'scriptable:///run/Stress%20Widget?show=1' && r.widget.refreshAfterDate > new Date(), 'Tapping opens the script, and iOS is asked to refresh');

const score = small.match(/\d+/)[0];
const own = {}; // the web tracker, loading the same data by itself
await sync(own, 208 - 0.7 * 30, () => {}, { token: () => 'T', wait: async () => {}, fetch: async (url) => { const { status, body } = fakeHealth(url); return { ok: status === 200, status, json: async () => body, headers: { get: () => null } }; } });
const theirs = Math.round(analyze(own)[dayKey(Date.now())].score);
check(String(theirs) === score, `Tracker and widget give the same score (${theirs} and ${score})`);
keychain.set('stress-widget.access', JSON.stringify({ value: 'A1', expires: Date.now() - 1 }));
check((await words('small')).includes(score) && calls[0].body?.includes('grant_type=refresh_token') && calls.at(-1).auth === 'Bearer A2', 'An expired sign-in renews itself');
google.online = false;
check((await words('small')).includes(score), 'Offline: the last score stays');
r = await run({ app: true, query: { show: '1' } });
check(r.alerts[0].message.startsWith('No connection') && r.shown, 'Offline in the app: explained, last state shown');
google.online = true;
const closed = new Map(keychain); keychain.clear();
check((await words('small')).includes(score) && file().connected, 'Locked Keychain: the last score stays');
closed.forEach((v, k) => keychain.set(k, v));
const expire = () => keychain.set('stress-widget.access', JSON.stringify({ value: 'A1', expires: 0 }));
expire(); keychain.set('stress-widget.secret', 'wrong');
r = await run({ app: true, query: { show: '1' } });
check(r.alerts[0].message.includes('client secret is invalid') && keychain.has('stress-widget.refresh'), 'Wrong secret is named as the reason');
keychain.set('stress-widget.secret', 'hush');


// MARK: Personal weights from the web tracker
const signals = { hrv: 0.1, rhr: 0.1, sleep: 0.7, resp: 0.05, temp: 0.05 };
for (const bad of ['nonsense', '{}', 'null', JSON.stringify({ day: 5, signals }), JSON.stringify({ day: '0.5', signals }), JSON.stringify({ day: 0.5, signals: { hrv: 1 } })]) {
  r = await run({ app: true, query: { mix: bad } });
  if (r.alerts[0].title !== 'That did not work' || file().mix) check(false, `Refuses ${bad}`);
}
check((await words('small')).includes(score), 'Broken weights are refused and change nothing');
const mix = { day: 0.2, signals };
r = await run({ app: true, query: { mix: JSON.stringify({ ...mix, extra: 'x' }) } });
check(r.alerts[0].title === 'Your widget is up to date' && JSON.stringify(file().mix) === JSON.stringify(mix), 'Weights from the tracker are stored, and nothing else');
const adjusted = (await words('small')).match(/\d+/)[0];
check(adjusted !== score, `The widget uses them (${score} becomes ${adjusted})`);
await run({ app: true, query: { mix: 'standard' } });
check((await words('small')).includes(score) && file().mix === null, 'And returns to the standard score');
check(!calls.some((c) => c.type === 'daily-vo2-max'), 'The widget does not ask for cardio fitness');

if (process.argv[2]) await previews(process.argv[2]);

google.refresh = 'revoked'; expire();
check((await words('small')).includes('Tap to sign in'), 'Withdrawn access asks to sign in again');
google.refresh = 'ok';
await run(await signIn());
r = await run({ app: true, taps: [3] });
check(keychain.size === 0 && disk.size === 0 && r.shown === null, 'Remove deletes everything from the phone');

/** HTML drawings at real widget sizes, to look at the layout. A red outline marks what does not fit. */
async function previews(folder) {
  const color = (c) => c.hex + Math.round(c.alpha * 255).toString(16).padStart(2, '0');
  const font = (f) => `${{ systemFont: 400, mediumSystemFont: 500, semiboldSystemFont: 600 }[f.style]} ${f.size}px/1.2 -apple-system,'Segoe UI',system-ui,sans-serif`;
  const draw = (n) => {
    if (n.kind === 'spacer') return `<i style="flex:${n.value == null ? '1 1 0' : `0 0 ${n.value}px`}"></i>`;
    if (n.kind === 'text') return `<span style="font:${font(n.font)};color:${color(n.textColor)};${n.lineLimit > 1 ? '' : 'white-space:nowrap;'}flex:none;max-width:100%">${n.value}</span>`;
    if (n.kind === 'image') return `<svg style="flex:none;overflow:visible" width="${n.imageSize.width}" height="${n.imageSize.height}">${n.value.dots.map((q) => `<circle cx="${(q.x + q.w / 2).toFixed(2)}" cy="${(q.y + q.h / 2).toFixed(2)}" r="${(q.w / 2).toFixed(2)}" fill="${color(q.color)}"/>`).join('')}${n.value.texts.map((t) => `<text x="${t.rect.x + t.rect.w / 2}" y="${t.rect.y + t.font.size}" text-anchor="middle" fill="#fff" style="font:${font(t.font)}">${t.value}</text>`).join('')}</svg>`;
    const column = n.kind === 'widget' || n.vertical;
    const box = [n.size && `width:${n.size.width}px;height:${n.size.height}px;flex:none`, n.padding && `padding:${n.padding.map((p) => `${p}px`).join(' ')}`, n.spacing && `gap:${n.spacing}px`, n.backgroundColor && `background:${color(n.backgroundColor)}`].filter(Boolean).join(';');
    return `<div class="${n.kind}" style="display:flex;box-sizing:border-box;flex-direction:${column ? 'column' : 'row'};align-items:${n.align || (column ? 'stretch' : 'flex-start')};${box}">${n.children.map(draw).join('')}</div>`;
  };
  let html = `<!DOCTYPE html><meta charset="utf-8"><style>body{background:#567;display:flex;flex-wrap:wrap;gap:14px;margin:10px}.w{border-radius:22px;overflow:hidden}.w>.widget{height:100%}.lock{background:#24211f;border-radius:0}</style>`;
  // Early in the day there is little to see, so draw the evening.
  const [clock, saved] = [Date.now, new Map(disk)];
  const evening = new Date().setHours(19, 30, 0, 0);
  Date.now = () => evening;
  await run({ family: 'small' });
  const full = [...disk.values()][0];
  const states = [() => full, () => JSON.stringify({ ...JSON.parse(full), days: Object.fromEntries(Object.entries(JSON.parse(full).days).sort().slice(-4)) }), () => JSON.stringify({ ...JSON.parse(full), connected: false })];
  google.online = false; // so that the state stays as it is
  for (const state of states) for (const [screen, sizes] of [[[375, 667], [['small', 148, 148], ['medium', 321, 148], ['large', 321, 324]]], [[393, 852], [['small', 158, 158], ['medium', 338, 158], ['large', 338, 354]]]]) {
    phone = screen;
    for (const [family, w, h] of [...sizes, ['accessoryCircular', 68, 68], ['accessoryRectangular', 153, 68], ['accessoryInline', 230, 26]]) {
      disk.set([...disk.keys()][0], state());
      const { widget } = await run({ family });
      const g = widget.backgroundGradient;
      html += `<div class="w${g ? '' : ' lock'}" data-family="${family}" style="width:${w}px;height:${h}px;${g ? `background:linear-gradient(200deg,${color(g.colors[0])},${color(g.colors[1])} ${g.locations[1] * 100}%)` : ''}">${draw(widget)}</div>`;
    }
  }
  phone = [375, 667];
  Date.now = clock;
  google.online = true;
  saved.forEach((v, k) => disk.set(k, v));
  writeFileSync(`${folder}/${process.argv[3] ?? 'widget-preview'}.html`, `${html}<script>for (const w of document.querySelectorAll('.w')) { w.dataset.fits = [...w.querySelectorAll('div, span, svg, i')].every((x) => { const [r, b] = [x, x.parentElement].map((y) => y.getBoundingClientRect()); return r.right <= b.right + .5 && r.bottom <= b.bottom + .5; }); if (w.dataset.fits === 'false') w.style.outline = '2px solid red'; }</script>`);
}

console.log(failures ? `\n${failures} FAILED` : '\nALL TESTS PASSED');
process.exit(failures ? 1 : 0);
