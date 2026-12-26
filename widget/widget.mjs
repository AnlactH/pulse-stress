// Stress widget for Scriptable. widget/build.mjs puts web/engine.mjs and
// web/sync.mjs in front of this file and writes web/stress-widget.txt.
//
// Everything stays on this phone: the Google sign-in in the iOS Keychain, the
// scores in Scriptable's own folder. Requests only go to Google.

const NAME = 'Stress Widget';
const PAGE = 'https://anlacth.github.io/pulse-stress/';
const SCOPES = ['health_metrics_and_measurements', 'sleep', 'activity_and_fitness']
  .map((s) => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`);
const RUN = `scriptable:///run/${encodeURIComponent(NAME)}`;
const MINUTE = 60_000;

const files = FileManager.local();
const path = files.joinPath(files.documentsDirectory(), 'stress-widget.json');
const key = (name) => `stress-widget.${name}`;
const secret = {
  get: (name) => (Keychain.contains(key(name)) ? Keychain.get(key(name)) : null),
  set: (name, value) => Keychain.set(key(name), value),
  remove: (name) => { if (Keychain.contains(key(name))) Keychain.remove(key(name)); },
};

function load() {
  // `connected` repeats what the Keychain knows, as that can be closed while the phone is locked.
  const blank = { days: {}, cache: {}, age: '', syncedAt: 0, nightsAt: 0, connected: false, mix: null };
  try { return { ...blank, ...JSON.parse(files.readString(path)) }; } catch { return blank; }
}
let data = load();
const save = () => files.writeString(path, JSON.stringify(data));

// MARK: Google

async function askGoogle(values) {
  const request = new Request('https://oauth2.googleapis.com/token');
  request.method = 'POST';
  request.timeoutInterval = 15;
  request.headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  request.body = query({ client_id: secret.get('client'), client_secret: secret.get('secret'), ...values });
  const answer = await request.loadJSON();
  if (answer.access_token) {
    secret.set('access', JSON.stringify({ value: answer.access_token, expires: Date.now() + answer.expires_in * 1000 }));
    if (answer.refresh_token) secret.set('refresh', answer.refresh_token);
  }
  return answer;
}

function signOut() {
  secret.remove('refresh');
  secret.remove('access');
  data.connected = false;
  save();
}

const api = {
  // Widgets get little memory, so data comes in small pages there.
  pageSize: config.runsInApp ? 10_000 : 2000,
  wait: (ms) => new Promise((done) => Timer.schedule(Math.max(ms, 0), false, done)),
  async token() {
    const saved = JSON.parse(secret.get('access') ?? 'null');
    if (saved && saved.expires > Date.now() + MINUTE) return saved.value;
    const refresh = secret.get('refresh');
    if (!refresh) return null;
    const answer = await askGoogle({ grant_type: 'refresh_token', refresh_token: refresh });
    if (answer.access_token) return answer.access_token;
    if (answer.error === 'invalid_grant') { signOut(); return null; }
    throw Object.assign(new Error(answer.error_description ?? answer.error ?? 'Google did not answer'), { refused: !!answer.error });
  },
  async fetch(url, { headers }) {
    const request = new Request(url);
    request.headers = headers;
    request.timeoutInterval = 20;
    const text = await request.loadString();
    const status = request.response.statusCode;
    const sent = request.response.headers ?? {};
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => JSON.parse(text),
      headers: { get: (name) => sent[name] ?? sent[name.toLowerCase()] ?? null },
    };
  },
};

/** @param everything reload all days, otherwise only what is new */
async function update(everything) {
  const today = dayKey(Date.now());
  // Last night's values show up some time after waking, so look until they do.
  const nights = everything || dayKey(data.nightsAt) !== today
    || (data.days[today]?.hrv == null && Date.now() - data.nightsAt > 45 * MINUTE);
  if (everything) data.cache = {};
  await sync(data.days, 208 - 0.7 * (Number(data.age) || 30), (text) => console.log(text), api, {
    nights, fitness: false, nightDays: everything ? NIGHT_DAYS : 3, heartDays: everything ? HEART_DAYS : 3, cache: data.cache,
  });
  if (nights) data.nightsAt = Date.now();
  data.syncedAt = Date.now();
  save();
}

// MARK: Setup

async function say(title, message, ...buttons) {
  const alert = new Alert();
  alert.title = title;
  alert.message = message;
  (buttons.length ? buttons : ['OK']).forEach((b) => alert.addAction(b));
  return alert.presentAlert();
}

async function setUp() {
  if (Script.name() !== NAME) {
    await say('Rename this script', `Please name it exactly “${NAME}”, then run it again.`);
    return;
  }
  const form = new Alert();
  form.title = 'Set up the stress widget';
  form.message = 'Paste the client ID and client secret from your own Google project. They stay in this phone’s Keychain.';
  form.addTextField('Client ID', secret.get('client') ?? '');
  form.addSecureTextField('Client secret', secret.get('secret') ?? '');
  form.addTextField('Your age (optional)', String(data.age));
  form.addAction('Sign in to Google');
  form.addCancelAction('Cancel');
  if (await form.presentAlert() === -1) return;
  const id = form.textFieldValue(0).trim();
  const hidden = form.textFieldValue(1).trim();
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id) || !hidden) {
    await say('Something is missing', 'The client ID ends in .apps.googleusercontent.com, and the client secret can’t be empty.');
    return;
  }
  data.age = form.textFieldValue(2).trim();
  save();
  secret.set('client', id);
  secret.set('secret', hidden);
  const state = `widget-${UUID.string()}`;
  secret.set('state', state);
  Safari.open(`https://accounts.google.com/o/oauth2/v2/auth?${query({
    client_id: id, redirect_uri: PAGE, response_type: 'code',
    access_type: 'offline', prompt: 'consent', scope: SCOPES.join(' '), state,
  })}`);
}

async function finishSetUp({ code, state }) {
  const expected = secret.get('state');
  secret.remove('state');
  if (!expected || state !== expected) {
    await say('Please sign in again', 'This sign-in is out of date or was not started here.');
    return false;
  }
  const answer = await askGoogle({ grant_type: 'authorization_code', code, redirect_uri: PAGE });
  if (!answer.access_token || !secret.get('refresh')) {
    await say('Google did not accept the sign-in', answer.error_description ?? answer.error ?? 'Please check the client secret and try again.');
    return false;
  }
  if (SCOPES.some((s) => !(answer.scope ?? '').split(' ').includes(s))) {
    signOut();
    await say('One permission is missing', 'Please sign in again and tick all three boxes.');
    return false;
  }
  data.connected = true;
  save();
  await say('Connected', 'Your last weeks are loaded now. This can take a minute, so keep Scriptable open.');
  return true;
}

/** Personal weights sent by the web tracker. Anything can open a link, so check them. */
function takeMix(sent) {
  if (sent === 'standard') { data.mix = null; save(); return true; }
  try {
    const { day, signals } = JSON.parse(sent);
    const all = [day, ...Object.keys(SIGNALS).map((k) => signals[k])];
    if (!all.every((v) => typeof v === 'number' && v > 0 && v < 1)) return false;
    data.mix = { day, signals: Object.fromEntries(Object.keys(SIGNALS).map((k) => [k, signals[k]])) };
    save();
    return true;
  } catch { return false; }
}

// MARK: Drawing

const shade = (light, dark) => Color.dynamic(new Color(light), new Color(dark));
const INK = shade('#1c1f23', '#eceae5');
const SOFT = shade('#61676e', '#a2a8ae');
const TEXT = { low: shade('#2b6d97', '#6aaedb'), usual: INK, raised: shade('#94600a', '#e5a642'), high: shade('#b83a27', '#ec7460') };
const BAR = { low: new Color('#4b98c9'), usual: new Color('#8a9a94'), raised: new Color('#d9962b'), high: new Color('#d4513c') };
const VERDICT = { low: 'Below normal', usual: 'About normal', raised: 'Above normal', high: 'Far above normal' };
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function text(parent, value, font, color = INK, lines = 1) {
  const t = parent.addText(String(value));
  t.font = font;
  t.textColor = color;
  t.lineLimit = lines;
  t.minimumScaleFactor = 0.7;
  return t;
}

/** What to show today. */
function summary() {
  const today = dayKey(Date.now());
  const result = analyze(data.days, undefined, data.mix)[today];
  const until = data.cache[today]?.heart.at(-1)?.[0];
  const base = { result, until, parts: '' };
  if (!data.connected) return { ...base, title: 'Tap to sign in', hint: 'Google sign-in needed' };
  if (result?.score == null) {
    const days = result?.daytime.status === 'calibrating' ? result.daytime.days : null;
    return { ...base, title: 'No score yet', hint: days == null ? 'Waiting for data from your Fitbit' : `Learning your normal: ${days} of 5 days` };
  }
  const level = levelOf(result.score);
  return {
    ...base,
    level,
    score: Math.round(result.score),
    title: VERDICT[level],
    parts: [result.night.score != null && `Night ${Math.round(result.night.score)}`, result.daytime.score != null && `Day ${Math.round(result.daytime.score)}`].filter(Boolean).join('  '),
  };
}

function chart(result, width, height) {
  const draw = new DrawContext();
  draw.size = new Size(width, height);
  draw.opaque = false;
  draw.respectScreenScale = true;
  const from = dayStart(dayKey(Date.now())) + 6 * 60 * MINUTE;
  const slot = width / 72; // quarter hours from 6:00 to midnight
  for (const w of result?.daytime.windows ?? []) {
    const x = ((w.start - from) / WINDOW) * slot;
    if (x < 0) continue;
    const h = Math.max(3, (w.score / 100) * height);
    draw.setFillColor(BAR[levelOf(w.score)]);
    draw.fillRect(new Rect(x, height - h, slot * 0.8, h));
  }
  draw.setFillColor(new Color('#8a9a94', 0.7));
  for (let x = 0; x < width; x += 6) draw.fillRect(new Rect(x, height / 2, 3, 1));
  return draw.getImage();
}

function headline(parent, s) {
  text(parent, 'Stress', Font.semiboldSystemFont(13), SOFT);
  parent.addSpacer();
  if (s.score != null) text(parent, s.score, Font.boldRoundedSystemFont(40), TEXT[s.level]);
  text(parent, s.title, Font.semiboldSystemFont(14));
  if (s.hint) text(parent, s.hint, Font.systemFont(12), SOFT, 3);
  if (s.parts) text(parent, s.parts, Font.systemFont(12), SOFT);
  parent.addSpacer();
  if (s.until) text(parent, `As of ${clock(s.until)}`, Font.systemFont(11), SOFT);
}

function timeline(parent, s, width, height) {
  const image = parent.addImage(chart(s.result, width, height));
  image.imageSize = new Size(width, height);
  parent.addSpacer(3);
  const hours = parent.addStack();
  hours.size = new Size(width, 13);
  [6, 12, 18, 24].forEach((h, i) => {
    if (i) hours.addSpacer();
    text(hours, new Date(dayStart(dayKey(Date.now())) + h * 60 * MINUTE).toLocaleTimeString([], { hour: 'numeric' }), Font.systemFont(10), SOFT);
  });
  parent.addSpacer(5);
  const last = s.result?.daytime.episodes.at(-1);
  text(parent, last ? `High ${clock(last.start)} to ${clock(last.end)}` : 'No long high stretches', Font.systemFont(12), SOFT);
}

function nightRows(parent, s) {
  const rows = {
    hrv: ['Heart rate variability', (v) => `${Math.round(v)} ms`],
    rhr: ['Resting heart rate', (v) => `${Math.round(v)} bpm`],
    sleep: ['Sleep vs need', (v) => `${Math.round(v)}%`],
    resp: ['Breaths per minute', (v) => v.toFixed(1)],
    temp: ['Skin temperature', (v) => (Device.locale() === 'en_US' ? `${(v * 1.8 + 32).toFixed(1)} °F` : `${v.toFixed(1)} °C`)],
  };
  const parts = s.result?.night.components ?? [];
  if (!parts.length) return;
  text(parent, 'Last night, with your usual', Font.semiboldSystemFont(13), SOFT);
  for (const c of parts) {
    const [name, format] = rows[c.signal];
    parent.addSpacer(7);
    const row = parent.addStack();
    row.centerAlignContent();
    text(row, name, Font.systemFont(14));
    row.addSpacer();
    text(row, format(c.value), Font.semiboldSystemFont(14), TEXT[levelOf(c.score)]);
    row.addSpacer(8);
    text(row, format(c.typical), Font.systemFont(12), SOFT);
  }
}

function build(family) {
  const s = summary();
  const w = new ListWidget();
  w.url = `${RUN}?show=1`;
  // A request, not a promise: iOS decides when widgets refresh.
  w.refreshAfterDate = new Date(Date.now() + 30 * MINUTE);
  if (family.startsWith('accessory')) {
    if (family === 'accessoryRectangular') {
      text(w, `Stress ${s.score ?? ''}`.trim(), Font.boldSystemFont(16));
      text(w, s.title, Font.systemFont(13), INK, 2);
    } else if (family === 'accessoryCircular') {
      w.addAccessoryWidgetBackground = true;
      text(w, s.score ?? '–', Font.boldRoundedSystemFont(24)).centerAlignText();
    } else text(w, `Stress ${s.score ?? '–'}`, Font.systemFont(14));
    return w;
  }
  w.backgroundColor = shade('#ffffff', '#1f2226');
  // Fits the smallest widgets as well (321 x 148 points on an iPhone SE).
  w.setPadding(14, 14, 14, 14);
  if (family === 'small') { headline(w, s); return w; }
  const top = w.addStack();
  const left = top.addStack();
  left.layoutVertically();
  left.size = new Size(108, 118);
  top.addSpacer(10);
  const right = top.addStack();
  right.layoutVertically();
  headline(left, s);
  timeline(right, s, 170, 76);
  if (family === 'large' || family === 'extraLarge') {
    w.addSpacer(16);
    nightRows(w, s);
    w.addSpacer();
  }
  return w;
}

// MARK: Run

const asked = args.queryParameters ?? {};

if (config.runsInApp) {
  let show = asked.show === '1';
  let everything = false;
  if (asked.code) show = everything = await finishSetUp(asked);
  else if (asked.mix) {
    const taken = takeMix(asked.mix);
    await say(taken ? 'Your widget is up to date' : 'That did not work', taken ? 'It now mixes the body signals the same way as your tracker.' : 'Please open the tracker and send it again.');
    show = taken && data.connected;
  } else if (asked.error) await say('Not connected', 'Google sign-in was cancelled.');
  else if (!secret.get('refresh')) { await setUp(); show = false; }
  else if (!show) {
    const choice = await say('Stress widget', 'Add it to your Home Screen as a Scriptable widget and choose this script.', 'Show my stress', 'Reload the last weeks', 'Sign in again', 'Remove everything from this phone');
    show = choice < 2;
    everything = choice === 1;
    if (choice === 2) await setUp();
    if (choice === 3) {
      ['client', 'secret', 'refresh', 'access', 'state'].forEach(secret.remove);
      if (files.fileExists(path)) files.remove(path);
      await say('Removed', 'You can now delete the widget and this script.');
    }
  }
  if (show) {
    try { await update(everything || !data.syncedAt); } catch (e) {
      await say('Could not update', e.status === 403 ? `Google refused access. Is the Google Health API switched on in your project? (${e.message})` : e.status === 401 ? 'Your Google sign-in ended. Run this script and sign in again.' : e.refused || e.status ? `Google answered: ${e.message}` : 'No connection to Google. This is the last saved state.');
    }
    await build('large').presentLarge();
  }
} else {
  // On any problem the widget keeps showing the last saved state and its time.
  try { if (data.connected && data.syncedAt) await update(false); } catch (e) { console.log(String(e)); }
  Script.setWidget(build(config.widgetFamily ?? 'small'));
}
Script.complete();
