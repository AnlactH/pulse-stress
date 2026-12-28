// Stress widget for Scriptable. widget/build.mjs puts web/engine.mjs, web/sync.mjs
// and web/figure.mjs in front of this file and writes web/stress-widget.txt.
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
  const blank = { days: {}, cache: {}, age: '', syncedAt: 0, nightsAt: 0, connected: false, mix: null, alerts: { on: false, times: [] }, told: null };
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
  async fetch(url, { method, headers, body }) {
    const request = new Request(url);
    if (body) { request.method = method; request.body = body; }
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

/** Whether the last weeks were worked out by an earlier version of this script. */
const outdated = () => Object.values(data.days).some((d) => d.date > addDays(dayKey(Date.now()), -HEART_DAYS) && d.final && d.final !== RULES);

const RECENT = 8; // days to look at. Finished ones are not loaded again
/** @param everything reload all days, otherwise only what is new */
async function update(everything) {
  const today = dayKey(Date.now());
  // Last night's values show up some time after waking, so look until they do.
  const nights = everything || dayKey(data.nightsAt) !== today
    || (data.days[today]?.hrv == null && Date.now() - data.nightsAt > 45 * MINUTE);
  if (everything) data.cache = {};
  await sync(data.days, 208 - 0.7 * (Number(data.age) || 30), (text) => console.log(text), api, {
    nights, fitness: false, nightDays: everything ? NIGHT_DAYS : RECENT, heartDays: everything ? HEART_DAYS : RECENT, cache: data.cache,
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

const INK = new Color('#ffffff');
const SOFT = new Color('#beb5ab');
const LEVEL = { low: '#a8f04a', usual: '#d8cdc1', raised: '#ff9a3d', high: '#f2392b' };
const GLOW = { low: '#43571f', usual: '#6b4720', raised: '#99501c', high: '#94290f' };
const VERDICT = { low: 'Below your normal', usual: 'About your normal', raised: 'Above your normal', high: 'Far above your normal' };
const SIGNAL_ROWS = [['sleep', 'Sleep', 'h', 1], ['resp', 'Breathing', 'a min', 1], ['hrv', 'HRV', 'ms', 0], ['rhr', 'Resting pulse', 'bpm', 0], ['temp', 'Skin', '°C', 1]];
const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const tint = (score) => (score == null || levelOf(score) === 'usual' ? null : LEVEL[levelOf(score)]);

/** Points for the content, by the width of the iPhone. Never more than it has. */
function sizes() {
  const screen = Device.screenSize();
  const phone = Math.min(screen.width, screen.height);
  const [small, wide, high] = [[428, 170, 364, 382], [414, 157, 348, 357], [390, 158, 338, 354], [375, 148, 321, 324], [0, 141, 292, 311]].find(([from]) => phone >= from).slice(1);
  const edge = small < 157 ? 14 : 16;
  return { edge, small: small - 2 * edge, wide: wide - 2 * edge, high: high - 2 * edge };
}

function text(parent, value, size, color = INK, lines = 1, style = 'systemFont') {
  const t = parent.addText(String(value));
  t.font = Font[style](size);
  t.textColor = color;
  t.lineLimit = lines;
  t.minimumScaleFactor = 0.7;
  return t;
}

function row(parent, spacing = 0) {
  const s = parent.addStack();
  s.spacing = spacing;
  return s;
}
function column(parent, width, height, spacing = 0) {
  const s = row(parent, spacing);
  s.layoutVertically();
  s.size = new Size(width, height);
  return s;
}

/** What to show today. */
function summary() {
  const today = wakingDay(Date.now());
  const result = analyze(data.days, sleepPerformance(data.days, data.age), data.mix, today)[today];
  const until = data.cache[today]?.heart.at(-1)?.[0];
  const base = { today, result, until };
  if (!data.connected) return { ...base, title: 'Tap to sign in', hint: 'Google sign-in needed' };
  if (result?.score == null) {
    const days = result?.daytime.status === 'calibrating' ? result.daytime.days : null;
    return { ...base, title: 'No score yet', hint: days == null ? 'Waiting for data from your Fitbit' : `Learning your normal: ${days} of 5 days` };
  }
  const level = levelOf(result.score);
  return { ...base, level, score: Math.round(result.score), title: result.night.sick ? 'Maybe getting sick' : VERDICT[level] };
}

function picture(width, height, paint) {
  const draw = new DrawContext();
  draw.size = new Size(width, height);
  draw.opaque = false;
  draw.respectScreenScale = true;
  const colors = {};
  paint(draw, (x, y, size, hex, alpha = 1) => {
    draw.setFillColor(colors[hex + alpha] ??= new Color(hex, alpha));
    draw.fillEllipse(new Rect(x - size / 2, y - size / 2, size, size));
  });
  return draw.getImage();
}

function addPicture(parent, image, width, height) {
  const p = parent.addImage(image);
  p.imageSize = new Size(width, height);
  return p;
}

/** The day in dots: one column for every `join` quarter hours from 6:00 to midnight. */
function addMatrix(parent, s, width, rows, join, plain) {
  const count = 72 / join;
  const pitch = width / count;
  const height = Math.ceil(rows * pitch);
  const scores = Array(72).fill(null);
  for (const w of s.result?.daytime.windows ?? []) if (w.slot >= 24) scores[w.slot - 24] = w.score;
  return addPicture(parent, picture(width, height, (_, dot) => {
    for (let i = 0; i < count; i++) {
      const known = scores.slice(i * join, (i + 1) * join).filter((v) => v != null);
      const [x, ground] = [(i + 0.5) * pitch, (rows - 0.5) * pitch];
      if (!known.length) { dot(x, ground, pitch * 0.4, plain ?? '#857b71', plain ? 0.5 : 0.7); continue; }
      const level = levelOf(mean(known));
      const tall = Math.min(rows, Math.max(1, Math.round((mean(known) / 100) * rows)));
      for (let r = 0; r < tall; r++) dot(x, ground - r * pitch, pitch * (plain ? 0.72 : 0.62), plain ?? LEVEL[level], !plain && level === 'usual' ? 0.62 : 1);
    }
  }), width, height);
}

const BODY = 110; // the dotted body down to the hips
/** The body with last night's readings as light. */
function addBody(parent, scores, scale) {
  const heart = [scores.hrv, scores.rhr].filter((v) => v != null);
  const light = {
    brain: scores.sleep == null ? null : LEVEL[levelOf(scores.sleep)],
    lungs: scores.resp == null ? null : LEVEL[levelOf(scores.resp)],
    heart: heart.length ? LEVEL[levelOf(Math.max(...heart))] : null,
    skin: tint(scores.temp),
  };
  const [width, height] = [Math.round(68 * scale), Math.round(BODY * scale)];
  return addPicture(parent, picture(width, height, (_, dot) => {
    for (const [part, levels] of Object.entries(figureDots(BODY))) {
      const organ = ['brain', 'lungs', 'heart'].includes(part);
      for (const [level, points] of Object.entries(levels)) {
        const size = PITCH * (organ ? 0.8 : 0.42 + 0.07 * level) * scale;
        const shown = organ ? (light[part] ? 1 : 0.5) : light[part] ? 0.95 : [0.13, 0.22, 0.34, 0.48, 0.64, 0.85][level];
        for (const [x, y] of points) {
          const fade = organ ? 1 : Math.min(1, (BODY - y) / (BODY * 0.28)); // soft end at the hips
          dot((x + 34) * scale, y * scale, size, light[part] ?? '#e6d9cb', Math.ceil(shown * fade * 20) / 20);
        }
      }
    }
  }), width, height);
}

function drawSmall(w, s, size) {
  const top = row(w);
  if (s.score != null) text(top, s.score, s.score > 99 ? 36 : 44);
  else text(top, 'Stress', 13, SOFT);
  top.addSpacer();
  if (s.score != null) {
    const side = top.addStack();
    side.layoutVertically();
    side.setPadding(5, 0, 0, 0);
    text(side, 'Stress', 13, SOFT);
    if (s.until) text(side, time(s.until), 11, SOFT);
  }
  w.addSpacer();
  text(w, s.title, s.score == null ? 15 : 13);
  if (s.hint) { w.addSpacer(3); text(w, s.hint, 12, SOFT, 3); w.addSpacer(); return; }
  w.addSpacer();
  addMatrix(w, s, size.small, 11, 2);
}

function drawMedium(w, s, size) {
  const all = row(w, 14);
  const left = column(all, 98, size.small);
  text(left, 'Stress', 13, SOFT);
  left.addSpacer();
  if (s.score != null) text(left, s.score, 44);
  text(left, s.title, 13, INK, 2);
  if (s.hint) text(left, s.hint, 12, SOFT, 3);
  left.addSpacer();
  if (s.until) text(left, `As of ${time(s.until)}`, 11, SOFT);
  const width = size.wide - 112;
  const right = column(all, width, size.small);
  right.addSpacer();
  addMatrix(right, s, width, 26, 1);
  right.addSpacer(5);
  const hours = row(right);
  hours.size = new Size(width, 13);
  [6, 12, 18, 24].forEach((h, i) => {
    if (i) hours.addSpacer();
    text(hours, new Date(dayStart(s.today) + h * 60 * MINUTE).toLocaleTimeString([], { hour: 'numeric' }), 10, SOFT);
  });
  const last = s.result?.daytime.episodes.at(-1);
  if (last) { right.addSpacer(4); text(right, `High ${time(last.start)} to ${time(last.end)}`, 11, SOFT); }
  right.addSpacer();
}

function drawLarge(w, s, size) {
  const night = SIGNAL_ROWS.map(([signal]) => nightReading(data.days, s.today, signal, s.result?.night.components));
  const known = night.some((n) => n.value != null);
  const compared = night.some((n) => n.usual != null);
  const top = row(w, 14);
  top.centerAlignContent();
  if (s.score != null) text(top, s.score, 46);
  const words = top.addStack();
  words.layoutVertically();
  words.spacing = 1;
  text(words, s.score == null || s.result.night.sick ? s.title : `Stress is ${s.title.toLowerCase()}`, 14);
  if (s.hint) text(words, s.hint, 12, SOFT, 2);
  if (s.until) text(words, `As of ${time(s.until)}`, 12, SOFT);
  if (known) text(words, compared ? 'Last night, with your usual' : 'Last night', 12, SOFT);
  w.addSpacer();
  if (!known) { addMatrix(w, s, size.wide, 26, 1); w.addSpacer(); return; }
  const line = Math.min(50, Math.floor((size.high - 66) / 5));
  const scale = (5 * line) / BODY;
  const below = row(w, 8);
  addBody(below, Object.fromEntries(SIGNAL_ROWS.map(([signal], i) => [signal, night[i].score])), scale);
  const width = size.wide - Math.round(68 * scale) - 8;
  const rows = column(below, width, 5 * line);
  SIGNAL_ROWS.forEach(([, name, unit, digits], i) => {
    const { value, usual, score } = night[i];
    if (i) { const rule = row(rows); rule.size = new Size(width, 1); rule.backgroundColor = new Color('#ffffff', 0.12); }
    const one = column(rows, width, line - (i ? 1 : 0));
    one.addSpacer();
    const names = row(one);
    text(names, name, 12, SOFT);
    names.addSpacer();
    if (usual != null) text(names, usual.toFixed(digits), 12, SOFT);
    const values = row(one, 3);
    values.bottomAlignContent();
    const color = new Color(tint(score) ?? '#ffffff');
    text(values, value == null ? '–' : value.toFixed(digits), 17, color);
    if (value != null) text(values, unit, 12, color);
    one.addSpacer();
  });
}

/** Lock Screen: iOS picks the color and only uses the brightness. */
function drawAccessory(w, family, s) {
  if (family === 'accessoryRectangular') {
    text(w, s.score == null ? s.title : `Stress ${s.score}, ${s.title.toLowerCase().replace('your ', '')}`, 13, INK, 1, 'semiboldSystemFont');
    w.addSpacer(5);
    if (s.score == null) text(w, s.hint, 12, INK, 2);
    else addMatrix(w, s, 148, 8, 2, '#ffffff');
  } else if (family === 'accessoryCircular') {
    addPicture(w, picture(60, 60, (draw, dot) => {
      const arc = (share, hex) => { for (let a = 0; a <= 270 * share; a += 2) { const at = ((135 + a) * Math.PI) / 180; dot(30 + 26 * Math.cos(at), 30 + 26 * Math.sin(at), 5, hex); } };
      arc(1, '#404040');
      if (s.score != null) arc(s.score / 100, '#ffffff');
      draw.setFont(Font.mediumSystemFont(20));
      draw.setTextColor(INK);
      draw.setTextAlignedCenter();
      draw.drawTextInRect(String(s.score ?? '–'), new Rect(0, 18, 60, 26));
    }), 60, 60);
  } else text(w, `Stress ${s.score ?? '–'}`, 14);
}

function build(family, s) {
  const size = sizes();
  const w = new ListWidget();
  w.url = `${RUN}?show=1`;
  // A request, not a promise: iOS decides when widgets refresh.
  // Between 1:00 and 6:00 there is nothing new, so it rests.
  const hour = new Date().getHours();
  w.refreshAfterDate = hour >= 1 && hour < 6 ? atTime(dayKey(Date.now()), '06:00') : new Date(Date.now() + 30 * MINUTE);
  if (family.startsWith('accessory')) { drawAccessory(w, family, s); return w; }
  const glow = new LinearGradient();
  glow.colors = [new Color(GLOW[s.level ?? 'usual']), new Color('#1a120c')];
  glow.locations = [0, 0.62];
  glow.startPoint = new Point(0.67, 0);
  glow.endPoint = new Point(0.33, 1);
  w.backgroundGradient = glow;
  w.setPadding(size.edge, size.edge, size.edge, size.edge);
  ({ small: drawSmall, medium: drawMedium }[family] ?? drawLarge)(w, s, size);
  return w;
}

// MARK: Alerts and reminders
//
// iOS keeps the reminders and shows them on time, so nothing has to run for that. Whenever the
// widget updates, which it does anyway, it puts the newest score into the next reminders and
// looks for something that is worth an alert.

const BEST_TIMES = ['13:00', '20:00'];
const AHEAD = 3; // days. So the reminders end by themselves when the widget is gone
const [EARLIEST, LATEST] = [8, 22]; // hours in which alerts may come
const MOST_ALERTS = 2; // for high stress, per day
const ALERT_GAP = 3 * 60 * MINUTE; // between two alerts, and how old news may be

/** '13:00' on a day, as a Date. */
function atTime(day, clock) {
  const date = new Date(dayStart(day));
  date.setHours(...clock.split(':').map(Number), 0, 0);
  return date;
}

async function post(id, title, body, date) {
  const n = new Notification();
  n.identifier = key(id);
  n.threadIdentifier = 'stress-widget';
  n.title = title;
  n.body = body;
  n.sound = 'default';
  n.openURL = `${RUN}?show=1`;
  if (date) n.setTriggerDate(date);
  await n.schedule();
}

/** Plans the reminders of the next days again. Today's carry the score that is known now. */
async function remind(s) {
  const wanted = {};
  for (let i = 0; i < AHEAD; i++) {
    const day = addDays(dayKey(Date.now()), i);
    for (const clock of data.alerts.times) if (atTime(day, clock) > Date.now()) wanted[`reminder.${day}.${clock}`] = [day, atTime(day, clock)];
  }
  const ours = (await Notification.allPending()).map((n) => n.identifier).filter((id) => id.startsWith(key('reminder.')));
  const old = ours.filter((id) => !Object.keys(wanted).some((w) => key(w) === id));
  if (old.length) await Notification.removePending(old);
  for (const [id, [day, date]] of Object.entries(wanted)) {
    if (day === s.today && s.score != null) await post(id, `Stress ${s.score}: ${s.title.toLowerCase()}`, `${s.until ? `As of ${time(s.until)}, with 50 as your normal. ` : ''}How do you feel? Open Stress and tap + to check in.`, date);
    else await post(id, 'Time to check your stress', 'Tap to see your score. Then open Stress and tap + to say how you feel.', date);
  }
}

/** An alert for high stress that lasts, or signs of an illness. Each one comes once. */
async function alertFor(s, quietly) {
  const now = Date.now();
  const told = data.told?.day === s.today ? data.told : { day: s.today, sick: false, until: 0, at: 0, count: 0 };
  const awake = new Date(now).getHours() >= EARLIEST && new Date(now).getHours() < LATEST;
  if (s.result?.night.sick && !told.sick && (awake || quietly)) {
    if (!quietly) await post('sick', 'You may be getting sick', 'Skin temperature, breathing and pulse were all up last night. Alcohol or a hot room can do this too.');
    told.sick = true;
  }
  const last = s.result?.daytime.episodes.at(-1);
  // The same stretch can grow with later data. That is no news.
  if (last && last.start >= told.until) {
    const due = awake && last.end > now - ALERT_GAP && told.at < now - ALERT_GAP && told.count < MOST_ALERTS;
    if (due && !quietly) {
      await post('high', 'Your stress is unusually high', `${time(last.start)} to ${time(last.end)}, around ${Math.round(last.bpm)} bpm while sitting. A short break can help.`);
      Object.assign(told, { at: now, count: told.count + 1 });
    }
    if (due || quietly) told.until = last.end;
  }
  data.told = told;
}

/** @param quietly the user is looking at the score right now, so an alert would say nothing new */
async function notify(s, quietly) {
  try {
    if (data.alerts.on) await alertFor(s, quietly);
    await remind(s);
    save();
  } catch (e) { console.log(String(e)); } // never keeps the widget from drawing
}

async function chooseAlerts() {
  const { on, times } = data.alerts;
  const spoken = (list) => list.map((clock) => time(atTime(dayKey(Date.now()), clock)));
  const both = (alerts, list) => [alerts && 'alerts', ...spoken(list)].filter(Boolean).join(', ');
  const choice = await say('Alerts and reminders', `Alerts come when your stress stays unusually high, or when you may be getting sick. Reminders show your score at set times.\n\nNow: ${both(on, times) || 'all off'}`,
    `Recommended: ${both(true, BEST_TIMES)}`, 'Only alerts', 'Choose my own times', 'Turn everything off', 'Back');
  if (choice === 4) return;
  let chosen = [{ on: true, times: BEST_TIMES }, { on: true, times: [] }, null, { on: false, times: [] }][choice];
  if (!chosen) {
    const count = await say('How many reminders a day?', 'Next, pick a time for each of them.', '1', '2', '3', '4') + 1;
    const own = [];
    for (let i = 0; i < count; i++) {
      const picker = new DatePicker();
      picker.minuteInterval = 5;
      picker.initialDate = atTime(dayKey(Date.now()), times[i] ?? ['13:00', '20:00', '10:00', '17:00'][i]);
      const picked = await picker.pickTime();
      own.push(`${String(picked.getHours()).padStart(2, '0')}:${String(picked.getMinutes()).padStart(2, '0')}`);
    }
    chosen = { times: [...new Set(own)].sort(), on: await say('Alerts as well?', 'When your stress stays unusually high, or when you may be getting sick.', 'Yes', 'No') === 0 };
  }
  data.alerts = chosen;
  save();
  await notify(summary(), true);
  if (!chosen.on && !chosen.times.length) { await say('All off', 'There are no more alerts and reminders.'); return; }
  // Also makes iOS ask for permission, which only works while the app is open.
  await post('test', 'This is how it looks', `On: ${both(chosen.on, chosen.times)}`);
  await say('Saved', `On: ${both(chosen.on, chosen.times)}\n\nIf your iPhone asks, allow notifications for Scriptable. A first one was sent just now as a test.`);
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
  } else if (asked.alerts && secret.get('refresh')) await chooseAlerts();
  else if (asked.error) await say('Not connected', 'Google sign-in was cancelled.');
  else if (!secret.get('refresh')) { await setUp(); show = false; }
  else if (!show) {
    const choice = await say('Stress widget', 'Add it to your Home Screen as a Scriptable widget and choose this script.', 'Show my stress', 'Alerts and reminders', 'Reload the last weeks', 'Sign in again', 'Remove everything from this phone');
    show = choice === 0 || choice === 2;
    everything = choice === 2;
    if (choice === 1) await chooseAlerts();
    if (choice === 3) await setUp();
    if (choice === 4) {
      data.alerts = { on: false, times: [] };
      await notify(summary(), true);
      ['client', 'secret', 'refresh', 'access', 'state'].forEach(secret.remove);
      if (files.fileExists(path)) files.remove(path);
      await say('Removed', 'You can now delete the widget and this script.');
    }
  }
  if (show) {
    try { await update(everything || !data.syncedAt || outdated()); } catch (e) {
      await say('Could not update', e.status === 403 ? `Google refused access. Is the Google Health API switched on in your project? (${e.message})` : e.status === 401 ? 'Your Google sign-in ended. Run this script and sign in again.' : e.refused || e.status ? `Google answered: ${e.message}` : 'No connection to Google. This is the last saved state.');
    }
    const s = summary();
    await notify(s, true);
    await build('large', s).presentLarge();
  }
} else {
  // On any problem the widget keeps showing the last saved state and its time.
  try { if (data.connected && data.syncedAt) await update(false); } catch (e) { console.log(String(e)); }
  const s = summary();
  await notify(s, false);
  Script.setWidget(build(config.widgetFamily ?? 'small', s));
}
Script.complete();
