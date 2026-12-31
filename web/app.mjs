import { addDays, dayOf, measuredAt, wakingDay } from './engine.mjs';
import { api, finishSignIn, forgetToken, pasteCode, secret, setSecret, signIn, signOut, signedIn, snapshot, staysSignedIn, takeAnswer } from './health.mjs';
import { sync } from './sync.mjs';
import { ageOn, learnMix, scorer } from './personal.mjs';
import { demoData } from './demo.mjs';
import { DRINKS, amountFor, asDrink } from './habits.mjs';
import { glow } from './draw.mjs';
import { tick } from './food.mjs';
import { TICK, haptics, tapTicks } from './haptic.mjs';
import { pack, unpack } from './move.mjs';
import { stopGliding, swipe } from './swipe.mjs';
import { MARKERS, SLIDES, ageNote, caffeineCard, content, daysAgo, dock, esc, mood, reminder, welcome, whichDay } from './screens.mjs';

const STORE = 'pulse-stress.data';
const app = document.getElementById('app');
app.innerHTML = '<div class="view"></div><div class="bar"></div>';
const [view, bar] = app.children;
const today = () => wakingDay(Date.now());

const load = () => {
  const blank = { clientId: '', age: '', birthday: '', sex: '', height: '', weight: '', habit: '', adjust: true, days: {}, checkIns: [], drinks: [], plans: [], had: null, syncedAt: null, sentAt: null };
  try {
    const known = { ...blank, ...JSON.parse(localStorage.getItem(STORE)) };
    return { ...known, drinks: known.drinks.map(asDrink).filter(Boolean) };
  } catch { return blank; }
};
const freshView = (picked = today()) => ({
  tab: 'today', picked, organ: null, part: null, metric: 'stress', range: 14, pick: null, week: null, cell: null,
  weight: 'hrv', how: null, study: null, row: null, goal: 'mood', nights: null, more: null, logged: null, sheet: false, log: 'feel', amounts: {}, saved: null, // saved: time of the check-in just made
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
const scores = { standard: scorer(), tuned: scorer() };
function compute() {
  data.age = String(ageOn(data.birthday, today()) ?? data.age); // one year older on every birthday
  standard = scores.standard(data.days, data.age);
  for (const c of data.checkIns) {
    // An earlier result only stays when its day is gone. Otherwise it was during exercise, for example.
    const known = standard[dayOf(c.t, data.days)]?.daytime.windows.length;
    c.score = measuredAt(c.t, standard) ?? (known ? null : c.score ?? null);
  }
  learned = learnMix(data.checkIns, standard);
  tuned = learned.mix ? scores.tuned(data.days, data.age, learned.mix) : standard;
  results = data.adjust ? tuned : standard;
}
const maxHR = () => 208 - 0.7 * (Number(data.age) || 30);

// MARK: Drawing the page

const state = () => ({ data, results, tuned, standard, learned, demo, busy, note, now: Date.now(), ui });
let drawn = '';
let drawnOn = today();
const stored = () => snapshot() + localStorage.getItem(STORE);

const ground = document.createElement('div');
ground.className = 'ground';
document.body.prepend(ground);
let shown = ''; // the colors of the background
let wanted = '';
let fading = false;
/**
 * Fades the background to other colors. A veil with them gets more solid over the old ones, so the page itself is not
 * painted again for each step. There is one veil at a time, as each is as large as the page: whoever goes through the
 * days quickly sees the colors of the last one. They are not on the body, or everything in it would be styled again.
 */
function tint([light, deep]) {
  wanted = `--glow: ${light}; --glow-deep: ${deep}`;
  if (!fading) fade();
}
function fade() {
  if (wanted === shown) return;
  const colors = wanted;
  const settle = () => { ground.style.cssText = shown = colors; };
  if (!shown) { settle(); return; }
  fading = true;
  const veil = document.createElement('div');
  veil.className = 'veil';
  veil.style.cssText = colors;
  document.body.append(veil);
  setTimeout(() => { settle(); veil.remove(); fading = false; fade(); }, 750);
}

/** @param keep keep what is being typed, for updates that the user did not ask for */
function render({ keep = false } = {}) {
  if (tapping) { planned = { keep: keep && (planned?.keep ?? true) }; return; } // see tap()
  if (keep && (sliding || rolling)) { waiting = true; return; } // not under a finger, nor while the page moves
  planned = null;
  sliding = waiting = false;
  delete document.body.dataset.sliding;
  drawn = stored();
  // Left open overnight: move on with the day.
  if (!demo && drawnOn !== today()) { if (ui.picked === drawnOn) ui.picked = today(); drawnOn = today(); compute(); }
  const typed = keep ? [...app.querySelectorAll('input, select')].map((field) => [field.id, field.value]) : [];
  const active = document.activeElement?.id;
  const s = state();
  const first = !demo && !data.syncedAt && !busy;
  tint(glow(first ? null : mood(s)));
  view.innerHTML = first ? welcome(s) : content(s);
  drawBar(first ? '' : dock(s));
  for (const [id, value] of typed) { const field = document.getElementById(id); if (field) field.value = value; }
  if (keep && active) document.getElementById(active)?.focus({ preventScroll: true });
  for (const host of app.querySelectorAll('[data-marker]')) bindMarker(host, s);
  for (const host of app.querySelectorAll('[data-slide]')) bindChart(host);
  ticks.cover(app.querySelectorAll(ANY));
}
/**
 * The bar at the bottom stays the same element all along, and only what differs in it is changed. Made anew
 * each time the page is drawn, an iPhone can leave it out for a while when the page is moving.
 */
function drawBar(html) {
  const box = document.createElement('template');
  box.innerHTML = html;
  const [old, now] = [bar, box.content].map((from) => ({ dock: from.querySelector('.dock'), tabs: from.querySelector('.tabs'), sheet: from.querySelector('.sheet'), scrim: from.querySelector('.scrim') }));
  if (!old.dock || !now.dock) { bar.replaceChildren(box.content); return; }
  if (!old.scrim !== !now.scrim) old.scrim ? old.scrim.remove() : bar.prepend(now.scrim);
  old.sheet?.remove();
  if (now.sheet) old.dock.prepend(now.sheet);
  adopt(old.tabs, now.tabs);
  [...old.tabs.children].forEach((button, i) => {
    const fresh = now.tabs.children[i];
    adopt(button, fresh);
    const [was, is] = [button, fresh].map((x) => x.querySelector('svg'));
    if (!was.isEqualNode(is)) was.replaceWith(is);
  });
}
const adopt = (old, now) => { for (const { name, value } of now.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value); };
function tell(text) { note = text; render(); scrollTo({ top: 0 }); }

let tapping = false; // a tap is being handled
let planned = null; // how to draw the page once the taps are through
let sliding = false; // a finger is on a chart
let rolling = false; // the page is moving
let waiting = false; // an update that came in meanwhile
const seen = {}; // where the marker of each chart was left

/** A chart with a marker: only that moves, so the chart is never drawn again. */
function bindMarker(host, s) {
  const name = host.dataset.marker;
  const chart = host.querySelector('svg');
  const readout = host.nextElementSibling.querySelector('[aria-live]');
  const [line, label] = host.querySelectorAll('.pin');
  const [title, text] = label.querySelectorAll('text');
  const { of, count, start, now, pin } = MARKERS[name](s);
  const left = seen[name]?.of === of ? seen[name] : null;
  const known = [];
  let at = null;
  /** @returns whether the marker moved */
  const show = (column) => {
    const next = Math.min(Math.max(column, 0), count - 1);
    if (next === at) return false;
    const p = known[next] ??= pin(next);
    line.style.transform = `translateX(${p.line}%)`;
    label.style.transform = `translateX(${p.label}%)`;
    title.textContent = p.title;
    text.textContent = p.text;
    if (at != null || left) {
      if (readout.textContent !== p.readout) readout.textContent = p.readout;
      seen[name] = { of, column: next === now ? null : next };
    }
    chart.setAttribute('aria-valuenow', next);
    chart.setAttribute('aria-valuetext', p.spoken);
    at = next;
    return true;
  };
  show(left?.column ?? start);
  slide(host, { move: (x) => show(Math.floor(x * count)), hover: true, alone: true });
  chart.onkeydown = (event) => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (by) { event.preventDefault(); show(at + by); }
  };
}

const ALONE = ['week', 'cell']; // nothing but their own card depends on what is picked on these
/** The other charts: a finger picks what is nearest, and only that card is drawn again until it lifts. */
function bindChart(host) {
  const name = host.dataset.slide;
  const { width, height } = host.querySelector('svg').viewBox.baseVal;
  const spots = [...host.querySelectorAll(`[data-${name}]`)].map((spot) => {
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((a) => Number(spot.getAttribute(a)));
    return { value: spot.dataset[name], x: x + w / 2, y: y + h / 2 };
  });
  let at = null;
  slide(host, {
    alone: ALONE.includes(name),
    move(x, y) {
      const far = (p) => Math.hypot(p.x - x * width, p.y - y * height);
      const next = spots.reduce((best, p) => (far(p) < far(best) ? p : best)).value;
      if (next === at) return false;
      at = next;
      picks[name](next);
      redraw(host, SLIDES[name](state()));
      return true;
    },
  });
}
/** Draws a card again around its chart. The switch over the chart has to stay, or the finger on it is lost. */
function redraw(host, html) {
  const box = document.createElement('template');
  box.innerHTML = html;
  const fresh = box.content.querySelector('.slider');
  if (!fresh) return;
  const card = [...fresh.parentElement.childNodes];
  const middle = card.indexOf(fresh);
  for (const node of [...host.parentElement.childNodes]) if (node !== host) node.remove();
  host.before(...card.slice(0, middle));
  host.after(...card.slice(middle + 1));
  // Most of the chart stays the same from step to step, so only the parts that differ are changed.
  const [old, now] = [host, fresh].map((slider) => slider.querySelector('svg'));
  const [from, to] = [[...old.children], [...now.children]];
  if (from.length !== to.length) old.replaceWith(now);
  else from.forEach((part, i) => { if (!part.isEqualNode(to[i])) part.replaceWith(to[i]); });
}

/**
 * Sliding along a chart. A sideways finger belongs to the chart, any other scrolls the page.
 * @param o.move shows what is at x and y, both as shares of the chart, and returns whether that is something new
 * @param o.hover a mouse needs no button
 * @param o.alone the page is not drawn again when the finger lifts, only for updates that came in meanwhile
 */
function slide(host, { move, hover = false, alone = false }) {
  const feel = haptics(host);
  let finger = null;
  let changed = false;
  const step = (event) => {
    const box = finger?.box ?? host.getBoundingClientRect();
    const moved = move((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
    if (moved && !alone) changed = true;
    return moved;
  };
  // A little later, as the tap itself still needs the switch. See haptic.mjs
  const settle = () => setTimeout(() => {
    if (!changed && !waiting) return;
    if (host.isConnected) render({ keep: true });
  }, 60);
  host.onpointerdown = (event) => {
    if (event.pointerType !== 'touch') { host.setPointerCapture(event.pointerId); step(event); return; }
    if (finger) return;
    sliding = true;
    finger = { id: event.pointerId, x: event.clientX, y: event.clientY, way: null, box: host.getBoundingClientRect(), swipe: null };
  };
  host.onpointermove = (event) => {
    if (event.pointerType !== 'touch') { if (hover || event.buttons) step(event); return; }
    if (event.pointerId !== finger?.id) return;
    const [dx, dy] = [Math.abs(event.clientX - finger.x), Math.abs(event.clientY - finger.y)];
    if (!finger.way && Math.max(dx, dy) >= 4) {
      finger.way = dx >= dy ? 'along' : 'page';
      if (finger.way === 'page') { if (feel.holds()) finger.swipe = swipe(event); feel.leave(); }
      else document.body.dataset.sliding = '';
    }
    if (finger.way === 'along') { if (step(event)) feel.step(); }
    else finger.swipe?.move(event);
  };
  host.onpointerup = host.onpointercancel = (event) => {
    if (event.pointerType !== 'touch') { settle(); return; }
    if (event.pointerId !== finger?.id) return;
    const { way, swipe } = finger;
    if (event.type === 'pointercancel') feel.leave();
    else {
      if (!way) { if (step(event)) feel.step(); }
      swipe?.end(event);
      feel.up();
    }
    finger = null;
    sliding = false;
    delete document.body.dataset.sliding;
    settle();
  };
  host.addEventListener('touchstart', (event) => feel.down(event.target), { passive: true }); // now the touch belongs to the switch
  // Once the finger slides, the page stays still. The switch takes care of that itself when it is ready.
  host.addEventListener('touchmove', (event) => { if (finger?.way === 'along' && !feel.ready() && event.cancelable) event.preventDefault(); }, { passive: false });
}

let still = 0;
/**
 * While the page moves, the switches let go of the charts. A finger that lands then belongs to the browser, which
 * scrolls more smoothly than a script can. Updates wait until the page stands still.
 */
addEventListener('scroll', () => {
  if (!rolling) { rolling = true; document.body.dataset.rolling = ''; }
  clearTimeout(still);
  still = setTimeout(() => {
    rolling = false;
    delete document.body.dataset.rolling;
    if (waiting && !sliding) render({ keep: true });
  }, 150);
}, { passive: true });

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
    refocus = () => document.querySelector(ui.sheet ? '.sheet [aria-pressed=true]' : '.add');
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
  for (const [name, least, most] of [['height', 120, 230], ['weight', 25, 300]]) {
    if (read(name) && !(Number(read(name)) >= least && Number(read(name)) <= most)) { tell(`Please enter a ${name} between ${least} and ${most}, or leave it empty.`); return false; }
  }
  if (data.birthday && !read('birthday')) data.age = ''; // taken out again
  data.birthday = read('birthday');
  data.sex = read('sex');
  data.height = read('height');
  data.weight = read('weight');
  data.habit = read('habit');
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
/** What can be picked on a chart, by a tap or by sliding along. */
const picks = {
  day(value) { ui.picked = value; },
  pick(value) { ui.pick = value; },
  debt(value) { ui.pick = value; }, // the same day, on the sleep debt
  bed(value) { ui.pick = value; }, // or on the bedtimes
  week(value) { ui.week = value; },
  cell(value) { const [day, hour] = value.split(','); ui.cell = [day, Number(hour)]; },
};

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
  ...Object.fromEntries(Object.entries(picks).map(([name, set]) => [name, (value) => { set(value); render(); }])),
  organ: toggle('organ'),
  part: toggle('part'),
  metric: choose('metric'),
  range: choose('range', Number),
  weight: choose('weight'),
  how: toggle('how'),
  study: toggle('study'),
  row: toggle('row'),
  goal: choose('goal'),
  had(id) { data.had = tick(data.had, today(), id); save(); render(); },
  nights: toggle('nights'),
  more: toggle('more'),
  logged: toggle('logged'),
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
  drink(what) { const t = Date.now(); data.drinks.push({ id: t, t, what, amount: amountFor(what, data.drinks, ui.amounts) }); save(); render(); },
  amount(value) {
    const [what, way] = value.split(',');
    const { step, least, most } = DRINKS[what];
    ui.amounts[what] = Math.min(Math.max(amountFor(what, data.drinks, ui.amounts) + Number(way) * step, least), most);
    render();
  },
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
const ticks = tapTicks();
const COPIES = ['copySecret', 'copyData']; // the browser only allows these during the tap itself

let refocus = null; // finds the control that gets the focus back once the page is drawn again
function giveFocus() { refocus?.()?.focus({ preventScroll: true }); refocus = null; }
/** Taps that come in faster than the page can be drawn all count, but only what they lead to is drawn. */
function tap(event) {
  const target = event.target.closest(ANY);
  if (!target || target.disabled) return;
  const name = Object.keys(taps).find((n) => n in target.dataset);
  const value = target.dataset[name];
  const run = () => {
    refocus = name === 'do' ? null : () => [...app.querySelectorAll(`[data-${name}]`)].find((x) => x.dataset[name] === value && x.tabIndex >= 0);
    tapping = true;
    try { taps[name](value); } finally { tapping = false; }
    if (planned) requestAnimationFrame(() => {
      if (planned) render(planned);
      giveFocus();
    });
  };
  ticks.tap();
  // The label flips the switch after this. Drawn again before that, it would be gone.
  if (event.target.htmlFor === TICK && !COPIES.includes(value)) setTimeout(run);
  else run();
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
addEventListener('pointerdown', () => { delete document.body.dataset.keys; stopGliding(); }, true);
app.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && ui.sheet) { actions.sheet(); giveFocus(); }
  else if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('rect[tabindex]')) { event.preventDefault(); tap(event); }
});

// The Scriptable widget's sign-in also comes back to this page. It is only
// passed on: the code is useless without the secret stored in Scriptable.
function widgetAnswer(answer) {
  if (!answer?.state.startsWith('widget-')) return false;
  const pass = ['code', 'state', 'error'].filter((k) => answer[k]).map((k) => `${k}=${encodeURIComponent(answer[k])}`).join('&');
  view.innerHTML = `<div class="heading"><h1>One last step</h1></div><section><p>Google is done. Go back to Scriptable to finish your widget.</p>
    <a class="button main" href="scriptable:///run/Stress%20Widget?${esc(pass)}">Open Scriptable</a></section>`;
  return true;
}

function showCode(code) {
  view.innerHTML = `<div class="heading"><h1>Almost done</h1></div><section><p>Google is done, but your iPhone opened this in a separate window. Copy the code, open <b>Stress</b> from your Home Screen and paste it there within a few minutes.</p>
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

/** What is left of the caffeine changes by the minute, so its card is drawn again while it is there. */
function freshen() {
  const host = app.querySelector('[data-marker="caf"]');
  if (!host || sliding || rolling || document.visibilityState === 'hidden') return;
  const s = state();
  const html = caffeineCard(s);
  if (!html) { render({ keep: true }); return; } // all gone, or a new day
  const focused = host.contains(document.activeElement);
  host.closest('section').outerHTML = html;
  const fresh = app.querySelector('[data-marker="caf"]');
  bindMarker(fresh, s);
  if (focused) fresh.querySelector('svg').focus({ preventScroll: true });
}

/** The note that the numbers are only a guide, over the page until it is closed. What is being typed stays. */
function remind() {
  if (document.visibilityState === 'hidden' || document.querySelector('.popup')) return;
  const popup = document.createElement('div');
  popup.className = 'popup';
  popup.innerHTML = reminder();
  document.body.append(popup);
  app.inert = true;
  const button = popup.querySelector('button');
  ticks.cover([button]);
  button.focus({ preventScroll: true });
  const close = () => { popup.remove(); app.inert = false; };
  popup.addEventListener('click', (event) => {
    if (event.target !== popup && !button.contains(event.target)) return;
    if (event.target !== popup) ticks.tap();
    setTimeout(close); // after the vibration, see tap()
  });
  popup.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
}

const given = takeAnswer();
const forWidget = widgetAnswer(given);
const answer = forWidget ? null : await finishSignIn(given);
compute();
if (forWidget) { /* already drawn */ }
else if (answer === 'retry') signIn(data.clientId, false);
else if (answer === 'ok') runSync();
else if (answer?.handOver) showCode(answer.handOver);
else { note = answer?.error ?? null; render(); remind(); resume(true); }
if (!forWidget && !answer?.handOver) {
  document.addEventListener('visibilitychange', () => { remind(); resume(); freshen(); });
  addEventListener('pageshow', (event) => { if (event.persisted) { remind(); resume(); freshen(); } });
  setInterval(freshen, 60_000);
  addEventListener('storage', resume);
}
