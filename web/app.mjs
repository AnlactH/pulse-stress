import { addDays, analyze, dayOf, measuredAt, wakingDay } from './engine.mjs';
import { api, finishSignIn, forgetToken, pasteCode, secret, setSecret, signIn, signOut, signedIn, snapshot, staysSignedIn, takeAnswer } from './health.mjs';
import { sync } from './sync.mjs';
import { ageOn, learnMix } from './personal.mjs';
import { demoData } from './demo.mjs';
import { glow } from './draw.mjs';
import { haptics } from './haptic.mjs';
import { pack, unpack } from './move.mjs';
import { ageNote, columns, daysAgo, esc, mood, page, pin, welcome, whichDay } from './screens.mjs';

const STORE = 'pulse-stress.data';
const app = document.getElementById('app');
const today = () => wakingDay(Date.now());

const load = () => {
  const blank = { clientId: '', age: '', birthday: '', sex: '', adjust: true, days: {}, checkIns: [], drinks: [], plans: [], syncedAt: null, sentAt: null };
  try { return { ...blank, ...JSON.parse(localStorage.getItem(STORE)) }; } catch { return blank; }
};
const freshView = (picked = today()) => ({
  tab: 'today', picked, organ: null, part: null, metric: 'stress', range: 14, pick: null, week: null, cell: null,
  weight: 'hrv', how: null, study: null, row: null, nights: null, more: null, sheet: false, log: 'feel', saved: null, // saved: time of the check-in just made
});
let data = load();
let demo = false;
let busy = null; // progress text while syncing
let note = null;
let ui = freshView();
let results = {};
let learned = { status: 'learning', have: { checkIns: 0, days: 0, calm: 0, tense: 0 } };
let standard = {}; // the days without personal weights
let tuned = {}; // and with them

function save() {
  if (demo) return;
  try { localStorage.setItem(STORE, JSON.stringify(data)); } catch { note = 'This phone is out of storage, so the last change was not saved.'; }
}
function compute() {
  data.age = String(ageOn(data.birthday, today()) ?? data.age); // one year older on every birthday
  standard = analyze(data.days, data.age);
  for (const c of data.checkIns) {
    // An earlier result only stays when its day is gone. Otherwise it was during exercise, for example.
    const known = standard[dayOf(c.t, data.days)]?.daytime.windows.length;
    c.score = measuredAt(c.t, standard) ?? (known ? null : c.score ?? null);
  }
  learned = learnMix(data.checkIns, standard);
  tuned = learned.mix ? analyze(data.days, data.age, learned.mix) : standard;
  results = data.adjust ? tuned : standard;
}
const maxHR = () => 208 - 0.7 * (Number(data.age) || 30);

// MARK: Drawing the page

const state = () => ({ data, results, tuned, standard, learned, demo, busy, note, ui });
let drawn = '';
let drawnOn = today();
const stored = () => snapshot() + localStorage.getItem(STORE);

/** @param keep keep what is being typed, for updates that the user did not ask for */
function render({ keep = false } = {}) {
  if (keep && sliding) { waiting = true; return; } // not under a moving finger
  drawn = stored();
  // Left open overnight: move on with the day.
  if (!demo && drawnOn !== today()) { if (ui.picked === drawnOn) ui.picked = today(); drawnOn = today(); compute(); }
  const typed = keep ? [...app.querySelectorAll('input, select')].map((field) => [field.id, field.value]) : [];
  const active = document.activeElement?.id;
  const s = state();
  const first = !demo && !data.syncedAt && !busy;
  const [light, deep] = glow(first ? null : mood(s));
  document.body.style.setProperty('--glow', light);
  document.body.style.setProperty('--glow-deep', deep);
  app.innerHTML = first ? welcome(s) : page(s);
  for (const [id, value] of typed) { const field = document.getElementById(id); if (field) field.value = value; }
  if (keep && active) document.getElementById(active)?.focus({ preventScroll: true });
  bindDay();
}
function tell(text) { note = text; render(); scrollTo({ top: 0 }); }

let sliding = false; // a finger moves along the day chart
let waiting = false; // an update that came in meanwhile
let seen = null; // where the marker was left

/** Sliding along the day chart. A sideways finger moves the marker, any other scrolls the page. */
function bindDay() {
  const host = document.getElementById('slider');
  if (!host) return;
  const chart = document.getElementById('day');
  const readout = document.getElementById('readout');
  const [line, label] = host.querySelectorAll('.pin');
  const [title, text] = label.querySelectorAll('text');
  const day = ui.picked;
  const all = columns(results[day]);
  const known = [];
  let at = null;
  /** @returns whether the marker moved */
  const show = (column) => {
    const next = Math.min(Math.max(column, 0), all.length - 1);
    if (next === at) return false;
    const p = known[next] ??= pin(state(), next);
    line.style.transform = `translateX(${p.line}%)`;
    label.style.transform = `translateX(${p.label}%)`;
    title.textContent = p.title;
    text.textContent = p.text;
    if (at != null || seen?.day === day) {
      if (readout.textContent !== p.readout) readout.textContent = p.readout;
      seen = { day, column: next };
    }
    chart.setAttribute('aria-valuenow', next);
    chart.setAttribute('aria-valuetext', p.spoken);
    at = next;
    return true;
  };
  show(seen?.day === day ? seen.column : all.reduce((best, w, i) => (w && w.score > (all[best]?.score ?? -1) ? i : best), 0));

  const feel = haptics(host);
  let finger = null;
  const under = (event) => {
    const box = finger?.box ?? host.getBoundingClientRect();
    return Math.floor(((event.clientX - box.left) / box.width) * all.length);
  };
  const step = (event) => { if (show(under(event))) feel.step(); };
  host.onpointerdown = (event) => {
    if (event.pointerType !== 'touch') { show(under(event)); return; }
    if (finger) return;
    finger = { id: event.pointerId, x: event.clientX, y: event.clientY, last: event.clientY, way: null, box: host.getBoundingClientRect() };
  };
  host.onpointermove = (event) => {
    if (event.pointerType !== 'touch') { show(under(event)); return; }
    if (event.pointerId !== finger?.id) return;
    const [dx, dy] = [Math.abs(event.clientX - finger.x), Math.abs(event.clientY - finger.y)];
    if (!finger.way && Math.max(dx, dy) >= 4) {
      finger.way = dx >= dy ? 'along' : 'page';
      if (finger.way === 'page') feel.leave();
      else { sliding = true; document.body.dataset.sliding = ''; }
    }
    if (finger.way === 'along') step(event);
    // The browser scrolls and cancels the touch before this. If it doesn't, scroll for it.
    else if (finger.way === 'page' && dy > 24) scrollBy(0, finger.last - event.clientY);
    finger.last = event.clientY;
  };
  host.onpointerup = host.onpointercancel = (event) => {
    if (event.pointerId !== finger?.id) return;
    if (event.type === 'pointercancel') feel.leave();
    else { if (!finger.way) step(event); feel.up(); }
    finger = null;
    sliding = false;
    delete document.body.dataset.sliding;
    if (waiting) { waiting = false; render({ keep: true }); }
  };
  host.addEventListener('touchstart', () => feel.down(), { passive: true }); // now the touch belongs to the switch
  // Once the finger slides, the page stays still. The switch takes care of that itself when it is ready.
  host.addEventListener('touchmove', (event) => { if (finger?.way === 'along' && !feel.ready() && event.cancelable) event.preventDefault(); }, { passive: false });
  chart.onkeydown = (event) => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (by) { event.preventDefault(); show(at + by); }
  };
}

// MARK: Actions

async function runSync() {
  busy = 'Starting…';
  note = null;
  render({ keep: true });
  let shown = false;
  try {
    const problems = await sync(data.days, maxHR(), (text, share) => {
      busy = text;
      // Nights, steps and fitness are in, so show them. The pulse of each day can take half a minute more.
      if (share && !shown) { shown = true; compute(); save(); render({ keep: true }); return; }
      if (share) save(); // whoever leaves now keeps what is loaded
      const line = document.getElementById('progress');
      if (line) line.textContent = text;
    }, api);
    data.syncedAt = Date.now();
    if (problems.length) note = `Google didn’t deliver ${problems.join(', ')}. Everything else is up to date.`;
  } catch (e) {
    if (e.code) note = `Google didn’t renew your sign-in (${e.message}).${staysSignedIn() ? ' Tap Sync to try again.' : ' Please add your client secret again under Settings.'}`;
    else if (e.status === 401) { forgetToken(); note = 'Your Google sign-in ended. Tap Sync to continue.'; }
    else if (e.status === 403) note = `Google refused access. Check that the Google Health API is switched on in your Google project. (${e.message})`;
    else note = 'No connection to Google. Check your internet and tap Sync again.';
  }
  busy = null;
  compute();
  save();
  render({ keep: true });
}

const startSync = () => (signedIn() ? runSync() : signIn(data.clientId, Boolean(data.syncedAt)));
const readClient = () => document.getElementById('client').value.trim();
const readSecret = () => document.getElementById('secret').value.trim() || secret();
const validClient = (id) => /^[\w-]+\.apps\.googleusercontent\.com$/.test(id);

const actions = {
  demo() { demo = true; note = null; data = demoData(); compute(); ui = freshView(data.show); render(); scrollTo({ top: 0 }); },
  leave() { demo = false; data = load(); ui = freshView(); compute(); render(); scrollTo({ top: 0 }); },
  sync: startSync,
  connect() {
    if (!validClient(readClient())) { tell('That doesn’t look like a Google client ID. It ends in .apps.googleusercontent.com'); return; }
    data.clientId = readClient();
    save();
    if (readSecret()) setSecret(data.clientId, readSecret());
    startSync();
  },
  stay() {
    if (!readSecret()) { tell('Please paste your client secret first.'); return; }
    setSecret(data.clientId, readSecret());
    startSync();
  },
  async paste() {
    const done = await pasteCode(document.getElementById('code').value);
    if (done === 'ok') runSync();
    else tell(done.error);
  },
  async copySecret() {
    let text = 'Client secret copied. Paste it only into Scriptable.';
    try { await navigator.clipboard.writeText(secret()); } catch { text = 'Copying was blocked. Please try again.'; }
    tell(text);
  },
  async copyData() {
    let text = 'Copied. Paste it only into the new Stress app. It holds your client secret, check-ins and logs.';
    try { await navigator.clipboard.writeText(pack(data, secret())); } catch { text = 'Copying was blocked. Please try again.'; }
    tell(text);
  },
  takeData() {
    const given = unpack(document.getElementById('moved').value, today());
    if (!given) { tell('That isn’t the text from your old app. Please copy it there again.'); return; }
    const known = new Set(given.checkIns.map((c) => c.t));
    const checkIns = [...given.checkIns, ...data.checkIns.filter((c) => !known.has(c.t))].sort((a, b) => a.t - b.t);
    const mine = (field, by) => [...given[field], ...data[field].filter((x) => !given[field].some((y) => y[by] === x[by]))];
    data = { ...data, ...given.about, checkIns, drinks: mine('drinks', 'id'), plans: mine('plans', 'date') };
    save();
    if (data.clientId && given.secret) setSecret(data.clientId, given.secret);
    compute();
    if (data.clientId) startSync();
    else tell('Your check-ins are here. Now connect your Fitbit below.');
  },
  saveClient() {
    if (!validClient(readClient())) { tell('That doesn’t look like a Google client ID, so nothing was saved.'); return; }
    if (readClient() !== data.clientId) signOut(); // the old sign-in belongs to the old ID
    data.clientId = readClient();
    save();
    tell('Saved.');
  },
  saveAbout() { if (takeAbout('')) tell(demo ? 'Changed in the sample.' : 'Saved.'); },
  profile() {
    if (!document.getElementById('body-birthday').value) { tell('Please enter your birthday first.'); return; }
    note = null;
    if (takeAbout('body-')) render();
  },
  wipe() {
    if (!confirm('Delete all scores, check-ins and logs on this phone? Your data at Google is not touched.')) return;
    signOut();
    localStorage.removeItem(STORE);
    data = load();
    note = null;
    ui = freshView();
    compute();
    render();
    scrollTo({ top: 0 });
  },
  sheet() {
    ui.sheet = !ui.sheet;
    ui.saved = null;
    render();
    document.querySelector(ui.sheet ? '.sheet [aria-pressed=true]' : '.add')?.focus({ preventScroll: true });
  },
  undo() {
    const last = data.checkIns.findLastIndex((c) => (ui.saved ? c.t === ui.saved : dayOf(c.t, data.days) === today()));
    if (last >= 0) data.checkIns.splice(last, 1);
    ui.saved = null;
    compute();
    save();
    render();
  },
  openDay() { openDay(ui.pick ?? today()); },
};

/** Takes over birthday and sex from a form. The age follows from the birthday, see compute(). */
function takeAbout(form) {
  const read = (name) => document.getElementById(form + name).value;
  if (read('birthday') && ageOn(read('birthday'), today()) == null) { tell('That birthday can’t be right. Please check the year.'); return false; }
  if (data.birthday && !read('birthday')) data.age = ''; // taken out again
  data.birthday = read('birthday');
  data.sex = read('sex');
  compute();
  save();
  return true;
}

function openDay(key) {
  ui.tab = 'today';
  ui.picked = key;
  render();
  scrollTo({ top: 0 });
}
const toggle = (name) => (value) => { ui[name] = ui[name] === value ? null : value; render(); };
const choose = (name, convert = (v) => v) => (value) => { ui[name] = convert(value); render(); };

/** What a tap on data-<name> does. */
const taps = {
  do: (value) => actions[value](),
  tab(value) {
    const same = ui.tab === value;
    ui.tab = value;
    ui.sheet = false;
    ui.saved = null;
    note = null;
    if (same && value === 'today') ui.picked = demo ? data.show : today();
    render();
    scrollTo({ top: 0 });
  },
  go(value) {
    const next = addDays(ui.picked, Number(value));
    if (daysAgo(next) >= 0) { ui.picked = next; render(); }
  },
  day: choose('picked'),
  organ: toggle('organ'),
  part: toggle('part'),
  metric: choose('metric'),
  range: choose('range', Number),
  pick: choose('pick'),
  debt: choose('pick'), // the same day, tapped on the sleep debt
  bed: choose('pick'), // or on the bedtimes
  week: choose('week'),
  cell: choose('cell', (v) => [v.split(',')[0], Number(v.split(',')[1])]),
  weight: choose('weight'),
  how: toggle('how'),
  study: toggle('study'),
  row: toggle('row'),
  nights: toggle('nights'),
  more: toggle('more'),
  log: choose('log'),
  adjust(value) { data.adjust = value === 'tuned'; compute(); save(); render(); },
  feel(value) {
    // Tapping another feeling right away corrects the first one.
    if (ui.saved) data.checkIns = data.checkIns.filter((c) => c.t !== ui.saved);
    ui.saved = Date.now();
    data.checkIns.push({ t: ui.saved, level: Number(value), score: null });
    compute();
    save();
    render();
  },
  drink(what) { const t = Date.now(); data.drinks.push({ id: t, t, what }); save(); render(); },
  undrink(id) { data.drinks = data.drinks.filter((d) => d.id !== Number(id)); save(); render(); },
  plan(kind) {
    const { value } = document.getElementById('plan-date');
    if (!/^\d{4}-\d\d-\d\d$/.test(value) || value < today()) return;
    data.plans = [...data.plans.filter((p) => p.date !== value), { date: value, kind }];
    save();
    render({ keep: true });
  },
  unplan(date) { data.plans = data.plans.filter((p) => p.date !== date); save(); render({ keep: true }); },
  sent() { data.sentAt = Date.now(); save(); },
};
const ANY = Object.keys(taps).map((name) => `[data-${name}]`).join();

function tap(event) {
  const target = event.target.closest(ANY);
  if (!target || target.disabled) return;
  const name = Object.keys(taps).find((n) => n in target.dataset);
  const value = target.dataset[name];
  taps[name](value);
  // The page was drawn again, so give the focus back to the same control.
  if (name !== 'do') [...app.querySelectorAll(`[data-${name}]`)].find((x) => x.dataset[name] === value && x.tabIndex >= 0)?.focus({ preventScroll: true });
}
app.addEventListener('click', tap);
// The age below follows the birthday while it is being entered.
app.addEventListener('input', ({ target }) => {
  if (target.type === 'time') { drankAt(Number(target.id.split('-')[1]), target.value); return; }
  if (!target.id.endsWith('birthday')) return;
  document.getElementById(target.id.replace('birthday', 'age')).textContent = ageNote(target.value, data.birthday ? '' : data.age);
});
/** Another time for a logged drink. One that is still to come today was yesterday. The page is not drawn again, as that would close the clock on an iPhone. */
function drankAt(id, value) {
  const drink = data.drinks.find((d) => d.id === id);
  if (!drink || !/^\d\d:\d\d$/.test(value)) return;
  const t = new Date();
  t.setHours(...value.split(':').map(Number), 0, 0);
  if (t > Date.now()) t.setDate(t.getDate() - 1);
  drink.t = t.getTime();
  save();
  document.getElementById(`on-${id}`).textContent = whichDay(drink.t);
}
// The frame around the current control only helps with a keyboard, so a tap takes it away.
addEventListener('keydown', (event) => { if (event.key === 'Tab' || event.key.startsWith('Arrow')) document.body.dataset.keys = ''; }, true);
addEventListener('pointerdown', () => { delete document.body.dataset.keys; }, true);
app.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && ui.sheet) actions.sheet();
  else if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('rect[tabindex]')) { event.preventDefault(); tap(event); }
});

// The Scriptable widget's sign-in also comes back to this page. It is only
// passed on: the code is useless without the secret stored in Scriptable.
function widgetAnswer(answer) {
  if (!answer?.state.startsWith('widget-')) return false;
  const pass = ['code', 'state', 'error'].filter((k) => answer[k]).map((k) => `${k}=${encodeURIComponent(answer[k])}`).join('&');
  app.innerHTML = `<div class="heading"><h1>One last step</h1></div><section><p>Google is done. Go back to Scriptable to finish your widget.</p>
    <a class="button main" href="scriptable:///run/Stress%20Widget?${esc(pass)}">Open Scriptable</a></section>`;
  return true;
}

function showCode(code) {
  app.innerHTML = `<div class="heading"><h1>Almost done</h1></div><section><p>Google is done, but your iPhone opened this in a separate window. Copy the code, open <b>Stress</b> from your Home Screen and paste it there within a few minutes.</p>
    <button class="main" id="hand">Copy the code</button><p class="soft" id="handed" aria-live="polite"></p></section>`;
  document.getElementById('hand').addEventListener('click', async () => {
    let text = 'Copied. Now open Stress from your Home Screen and paste it under “Finish signing in”.';
    try { await navigator.clipboard.writeText(code); } catch { text = 'Copying was blocked. Please tap again.'; }
    document.getElementById('handed').textContent = text;
  });
}

/** Opening or coming back to the app: take over what another window did, then update. */
function resume(opened) {
  if (demo || busy || document.visibilityState === 'hidden') return;
  if (stored() !== drawn || drawnOn !== today()) { data = load(); compute(); render({ keep: true }); }
  if (staysSignedIn() && Date.now() - (data.syncedAt ?? 0) > (opened === true ? 1 : 5) * 60_000) runSync();
}

const given = takeAnswer();
const forWidget = widgetAnswer(given);
const answer = forWidget ? null : await finishSignIn(given);
compute();
if (forWidget) { /* already drawn */ }
else if (answer === 'retry') signIn(data.clientId, false);
else if (answer === 'ok') runSync();
else if (answer?.handOver) showCode(answer.handOver);
else { note = answer?.error ?? null; render(); resume(true); }
if (!forWidget && !answer?.handOver) {
  document.addEventListener('visibilitychange', resume);
  addEventListener('pageshow', (event) => { if (event.persisted) resume(); });
  addEventListener('storage', resume);
}
