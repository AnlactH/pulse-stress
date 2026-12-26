import { SIGNALS, WINDOW, addDays, agreement, analyze, dayKey, dayStart, levelOf, measuredAt } from './engine.mjs';
import { api, awaitingCode, finishSignIn, forgetToken, pasteCode, redirectURI, secret, setSecret, signIn, signOut, signedIn, snapshot, staysSignedIn, takeAnswer } from './health.mjs';
import { sync } from './sync.mjs';
import { AGE_DAYS, AGE_SETTLED, NEED, bodyAge, learnMix } from './personal.mjs';
import { demoData } from './demo.mjs';

const STORE = 'pulse-stress.data';
const app = document.getElementById('app');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayName = (key, style = { weekday: 'long', month: 'short', day: 'numeric' }) => {
  const today = dayKey(Date.now());
  if (key === today) return 'Today';
  if (key === addDays(today, -1)) return 'Yesterday';
  return new Date(dayStart(key)).toLocaleDateString([], style);
};
const FEEL = ['Calm', 'Okay', 'So-so', 'Tense', 'Stressed'];
const VERDICT = { low: 'Calmer than your normal', usual: 'About your normal', raised: 'Higher than your normal', high: 'Much higher than your normal' };

const load = () => {
  const blank = { clientId: '', age: '', sex: '', adjust: true, days: {}, checkIns: [], syncedAt: null };
  try { return { ...blank, ...JSON.parse(localStorage.getItem(STORE)) }; } catch { return blank; }
};
let data = load();
let demo = false;
let busy = null; // progress text while syncing
let note = null;
let picked = dayKey(Date.now());
let results = {};
let learned = { status: 'learning', have: { checkIns: 0, days: 0, calm: 0, tense: 0 } };
let standard = {}; // the same days without personal weights

function save() {
  if (demo) return;
  try { localStorage.setItem(STORE, JSON.stringify(data)); } catch { note = 'This phone is out of storage, so the last change was not saved.'; }
}
function compute() {
  standard = analyze(data.days);
  for (const c of data.checkIns) c.score = measuredAt(c.t, standard) ?? c.score ?? null;
  learned = learnMix(data.checkIns, standard);
  results = learned.mix && data.adjust ? analyze(data.days, undefined, learned.mix) : standard;
}
const maxHR = () => 208 - 0.7 * (Number(data.age) || 30);

// MARK: Parts of the page

const scoreBlock = (day) => {
  if (day?.daytime.status === 'calibrating') return learning(day);
  if (day?.score == null) return `<p class="verdict">No score yet</p><p class="soft">${esc(why(day))}</p>`;
  const score = Math.round(day.score);
  const parts = [
    day.night.score != null && `night ${Math.round(day.night.score)}`,
    day.daytime.score != null && `day ${Math.round(day.daytime.score)}`,
  ].filter(Boolean);
  return `<div class="now"><span class="big">${score}</span><div><p class="verdict">${VERDICT[levelOf(day.score)]}</p><p class="soft">From ${parts.join(' and ')}</p></div></div>
    <div class="scale" role="img" aria-label="${score} out of 100, 50 is your normal"><i style="left:${Math.min(Math.max(score, 1), 99)}%"></i></div>
    <div class="ends"><span>Calm</span><span>50 = your normal</span><span>High</span></div>
    ${day.daytime.score == null ? `<p class="soft">${esc(why(day))}</p>` : ''}`;
};

function learning(day) {
  const had = day.daytime.days;
  const left = 5 - had;
  const when = day.date !== dayKey(Date.now()) ? 'There were too few earlier days for a score on this day.'
    : `Your Fitbit is connected. The first score needs 5 earlier days to compare with and should come ${left === 1 ? 'tomorrow' : `in about ${left} days`}, if you keep wearing the band.`;
  return `<p class="verdict">Learning your normal: ${had} of 5 days</p>
    <div class="steps" aria-hidden="true">${Array.from({ length: 5 }, (_, i) => `<i class="${i < had ? 'done' : ''}"></i>`).join('')}</div>
    <p class="soft">${when}</p>`;
}

function why(day) {
  if (!day) return 'No data for this day. Wear your Fitbit, open the Google Health app so it syncs, then tap Sync here.';
  const d = day.daytime;
  if (d.status === 'calibrating') return `Still learning your normal: ${d.days} of 5 days so far.`;
  return {
    tooLittleRest: 'The daytime score needs about two hours of sitting still. Check back later.',
    noHeartRate: 'No heart rate arrived for this day yet.',
    noMovementData: 'No step data for this day, so walking can’t be told apart from stress.',
  }[d.status] ?? '';
}

function timeline(key, day) {
  const windows = day?.daytime.windows ?? [];
  if (!windows.length) return '';
  const start = dayStart(key);
  const [W, HEIGHT, from, to] = [340, 120, 6, 24];
  const x = (t) => ((t - start) / 3_600_000 - from) / (to - from) * W;
  const shown = windows.filter((w) => x(w.start) >= 0);
  const bars = shown.map((w) => {
    const h = Math.max(3, w.score);
    return `<rect class="${levelOf(w.score)}" x="${x(w.start).toFixed(1)}" y="${(100 - h).toFixed(1)}" width="3.7" height="${h.toFixed(1)}" rx="1"/>`;
  }).join('');
  const hours = [6, 9, 12, 15, 18, 21, 24].map((h) => {
    const label = new Date(start + h * 3_600_000).toLocaleTimeString([], { hour: 'numeric' });
    return `<text x="${(h - from) / (to - from) * W}" y="${HEIGHT - 2}" text-anchor="${h === 6 ? 'start' : h === 24 ? 'end' : 'middle'}">${esc(label)}</text>`;
  }).join('');
  const marks = data.checkIns.filter((c) => dayKey(c.t) === key && x(c.t) >= 0)
    .map((c) => `<circle class="mark" cx="${x(c.t).toFixed(1)}" cy="-6" r="3.5"/>`).join('');
  const { episodes } = day.daytime;
  const list = episodes.length
    ? episodes.map((e) => `<p><span class="dot high"></span>${clock(e.start)} to ${clock(e.end)}, about ${Math.round(e.bpm)} bpm</p>`).join('')
    : '<p>No long stretches of high stress.</p>';
  return `<section><h2>Through the day</h2>
    <svg id="timeline" viewBox="0 -12 ${W} ${HEIGHT + 12}" role="img" aria-label="Stress through the day, ${episodes.length} long high stretches">
    ${bars}<line class="grid" x1="0" x2="${W}" y1="50" y2="50"/>${marks}${hours}<rect class="hit" x="0" y="-12" width="${W}" height="112"/></svg>
    <p class="soft" id="readout" aria-live="polite">Tap the chart for details. Gaps are when you were moving, asleep or not wearing the band.</p>
    <div class="stack">${list}</div></section>`;
}

/** Plain readings for the first days, when there is nothing to compare them with. */
function readings(key) {
  const d = data.days[key];
  if (!d) return '';
  const night = (d.sleeps ?? []).reduce((a, b) => (b.asleep > (a?.asleep ?? 0) ? b : a), null);
  const still = (d.rest ?? []).map((w) => w.bpm).sort((a, b) => a - b);
  const rows = [
    night && ['Sleep', `${Math.floor(night.asleep / 60)} h ${Math.round(night.asleep % 60)} min`],
    d.hrv != null && ['Heart rate variability', `${Math.round(d.hrv)} ms`],
    d.rhr != null && ['Resting heart rate', `${Math.round(d.rhr)} bpm`],
    d.resp != null && ['Breaths per minute', d.resp.toFixed(1)],
    d.temp != null && ['Skin temperature', degrees(d.temp)],
    still.length && ['Heart rate while sitting still', `${Math.round(still[still.length >> 1])} bpm`],
  ].filter(Boolean);
  if (!rows.length) return '';
  return `<section><h2>Readings from your Fitbit</h2><table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table></section>`;
}
const degrees = (v) => (/^en-US/.test(navigator.language) ? `${(v * 1.8 + 32).toFixed(1)} °F` : `${v.toFixed(1)} °C`);

function lastNight(day) {
  const parts = day?.night.components ?? [];
  if (!parts.length) return readings(picked);
  const info = {
    hrv: ['Heart rate variability', (v) => `${Math.round(v)} ms`],
    rhr: ['Resting heart rate', (v) => `${Math.round(v)} bpm`],
    sleep: ['Sleep vs need', (v) => `${Math.round(v)}%`],
    resp: ['Breaths per minute', (v) => v.toFixed(1)],
    temp: ['Skin temperature', degrees],
  };
  const rows = parts.map((c) => {
    const [name, format] = info[c.signal];
    const level = levelOf(c.score);
    return `<tr><td><span class="dot ${level}" role="img" aria-label="${VERDICT[level]}"></span>${name}</td><td>${format(c.value)}</td><td class="soft">${format(c.typical)}</td></tr>`;
  }).join('');
  return `<section><h2>${day.date === dayKey(Date.now()) ? 'Last night' : 'The night before'}</h2><table><tr><th>Dot shows its stress level</th><th>Night</th><th>Usual</th></tr>${rows}</table></section>`;
}

function trend() {
  const today = dayKey(Date.now());
  const keys = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  if (!keys.some((k) => results[k]?.score != null)) return '';
  const step = 340 / 14;
  const bars = keys.map((key, i) => {
    const score = results[key]?.score;
    const label = new Date(dayStart(key)).toLocaleDateString([], { weekday: 'narrow' });
    const h = Math.max(3, score ?? 0);
    return `${key === picked ? `<rect class="picked" x="${i * step}" y="-4" width="${step}" height="124" rx="5"/>` : ''}
      ${score == null ? '' : `<rect class="${levelOf(score)}" x="${i * step + 4}" y="${100 - h}" width="${step - 8}" height="${h}" rx="3"/>`}
      <text x="${(i + 0.5) * step}" y="115" text-anchor="middle">${esc(label)}</text>
      <rect class="hit" data-day="${key}" x="${i * step}" y="-4" width="${step}" height="124" tabindex="0" role="button" aria-label="${esc(dayName(key))}: ${score == null ? 'no score' : Math.round(score)}"/>`;
  }).join('');
  return `<section><h2>Last two weeks</h2><svg viewBox="0 -4 340 124">${bars}<line class="grid" x1="0" x2="340" y1="50" y2="50" pointer-events="none"/></svg><p class="soft">Tap a day to open it.</p></section>`;
}

function feelings() {
  const today = data.checkIns.filter((c) => dayKey(c.t) === picked);
  const match = agreement(data.checkIns);
  const sentence = match
    ? match.matches
      ? `The score fits how you feel: ${Math.round(match.stressed)} on average when you felt stressed, ${Math.round(match.calm)} when calm.`
      : `So far the score doesn’t clearly follow how you feel (${Math.round(match.stressed)} when stressed, ${Math.round(match.calm)} when calm).`
    : 'Check in a few times a day, when you feel calm as well as when you feel stressed.';
  return `<section><h2>How do you feel right now?</h2>
    <div class="feel">${FEEL.map((f, i) => `<button data-feel="${i + 1}"><b>${i + 1}</b>${f}</button>`).join('')}</div>
    ${today.length ? `<p>${today.map((c) => `${clock(c.t)} ${FEEL[c.level - 1].toLowerCase()}`).join(', ')} <button data-do="undo">Undo last</button></p>` : ''}
    <p class="soft">${sentence}</p></section>`;
}

const NAMES = { day: 'Heart rate while still', hrv: 'Heart rate variability', rhr: 'Resting heart rate', sleep: 'Sleep', resp: 'Breathing', temp: 'Skin temperature' };
const percent = (v) => `${Math.round(v * 100)}%`;

/** How the score adjusts itself to the check-ins. */
function personal() {
  const { status, have, before, after, mix } = learned;
  if (status === 'learning') {
    const left = Object.fromEntries(Object.entries(NEED).map(([k, n]) => [k, Math.max(0, n - have[k])]));
    const more = Math.max(left.checkIns, left.days, left.calm + left.tense);
    const both = [left.calm && `${left.calm} calm (1 or 2)`, left.tense && `${left.tense} stressed (4 or 5)`].filter(Boolean).join(' and ');
    const missing = `${more} more ${more === 1 ? 'check-in' : 'check-ins'}${left.days ? ` on ${left.days} more ${left.days === 1 ? 'day' : 'days'}` : ''}${both ? `, at least ${both}` : ''}`;
    return `<section><h2>Adjusting to you</h2>
      <p>The score learns from your check-ins which body signals follow how you feel.</p>
      <div class="bar" role="img" aria-label="${have.checkIns} of ${NEED.checkIns} check-ins"><i style="width:${Math.min(100, (have.checkIns / NEED.checkIns) * 100)}%"></i></div>
      <p class="soft">Still needed: ${missing}. A check-in counts after the next update, if there is a night score and you were sitting still around that time.</p></section>`;
  }
  if (status === 'standard') {
    return `<section><h2>Adjusting to you</h2><p>The standard score already fits you best, so nothing was changed.</p>
      <p class="soft">Tested on ${have.checkIns} check-ins from ${have.days} days. It is tested again after every check-in.</p></section>`;
  }
  const rows = [['day', mix.day, 0.5], ...Object.entries(mix.signals).map(([k, v]) => [k, v * (1 - mix.day), SIGNALS[k].weight / 2])]
    .map(([k, now, was]) => `<tr><td>${NAMES[k]}</td><td>${percent(now)}</td><td class="soft">${percent(was)}</td></tr>`).join('');
  const [mine, usual] = [results[picked]?.score, standard[picked]?.score];
  return `<section><h2>${data.adjust ? 'Adjusted to you' : 'Adjustment is off'}</h2>
    <p>Of two moments, your adjusted score picks the more stressful one ${percent(after)} of the time. The standard score manages ${percent(before)}.</p>
    ${data.adjust && mine != null ? `<p>${esc(dayName(picked))}: <b>${Math.round(mine)}</b>, standard score ${Math.round(usual)}.</p>` : ''}
    <table><tr><th>Counts towards the score</th><th>You</th><th>Standard</th></tr>${rows}</table>
    <p class="soft">Learned from ${have.checkIns} check-ins and tested on days it had not seen. It keeps learning.${demo ? '' : ' Your widget keeps the last version you sent.'}</p>
    <div class="row"><button data-do="adjust">${data.adjust ? 'Use the standard score' : 'Use my adjusted score'}</button>
    ${demo ? '' : `<a class="button" href="scriptable:///run/Stress%20Widget?mix=${encodeURIComponent(data.adjust ? JSON.stringify(mix) : 'standard')}">Send to my widget</a>`}</div></section>`;
}

const sexField = (id) => `<label>Sex (typical values differ)<select id="${id}">${[['', 'Rather not say'], ['female', 'Female'], ['male', 'Male']]
  .map(([v, name]) => `<option value="${v}" ${v === data.sex ? 'selected' : ''}>${name}</option>`).join('')}</select></label>`;

function bodyAgeCard() {
  const r = bodyAge(data.days, data);
  const card = (inner) => `<section><h2>Body age</h2>${inner}</section>`;
  if (r.status === 'profile') {
    return card(`<p>Compares your fitness, pulse, steps and sleep with what is typical for your age.</p>
      <label>Your age<input id="body-age" type="number" inputmode="numeric" min="18" max="110"></label>${sexField('body-sex')}
      <button class="main" data-do="profile">Work out my body age</button><p class="soft">Both stay on this phone.</p>`);
  }
  if (r.status === 'young') return card('<p>The studies behind this only looked at adults, so there is no body age under 18.</p>');
  if (r.status === 'learning') {
    return card(`<p>Needs ${AGE_DAYS} days with a resting heart rate. You have ${r.days} so far.</p><div class="bar" aria-hidden="true"><i style="width:${(r.days / AGE_DAYS) * 100}%"></i></div>`);
  }
  const off = Math.round(Math.abs(r.delta));
  const verdict = off < 1 ? 'About your real age' : `${off} ${off === 1 ? 'year' : 'years'} ${r.delta < 0 ? 'younger' : 'older'} than you are`;
  const show = {
    fitness: ['Cardio fitness', (v) => v.toFixed(0)],
    pulse: ['Resting heart rate', (v) => `${Math.round(v)} bpm`],
    steps: ['Steps a day', (v) => Math.round(v / 100) * 100],
    sleep: ['Sleep', (v) => `${v.toFixed(1)} h`],
  };
  const signed = (v) => (Math.abs(v) < 0.05 ? '0' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`);
  const rows = r.parts.map((p) => {
    const [name, format] = show[p.key];
    return `<tr><td>${name}</td><td>${format(p.value).toLocaleString()}</td><td class="soft">${format(p.typical).toLocaleString()}</td><td>${signed(p.years)}</td></tr>`;
  }).join('');
  return card(`<div class="now"><span class="big">${Number(data.age) + Math.sign(r.delta) * off}</span><div><p class="verdict">${verdict}</p><p class="soft">Give or take ${Math.ceil(r.range)} years</p></div></div>
    <table><tr><th></th><th>You</th><th>Typical</th><th>Years</th></tr>${rows}</table>
    <p class="soft">${r.early ? `Early estimate from ${r.days} days. It settles after ${AGE_SETTLED}. ` : 'From your last 30 days. '}${r.parts.some((p) => p.key === 'fitness') ? '' : 'Your Fitbit has not worked out a cardio fitness value yet, which would make this more exact. '}Based on large studies of how habits and life expectancy go together. It is an estimate, not a medical result.</p>`);
}

const settings = () => `<details id="settings"><summary>Settings</summary>
  <label>Your age (used to tell exercise from stress)<input id="age" type="number" inputmode="numeric" min="10" max="110" value="${esc(data.age)}"></label>
  ${sexField('sex')}
  <label>Google client ID<input id="client" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(data.clientId)}"></label>
  <div class="row"><button data-do="settings">Save</button><button data-do="wipe">Delete everything on this phone</button></div>
  ${staysSignedIn() ? '<p>Signed in. This page renews it by itself.</p><div class="row"><button data-do="copySecret">Copy client secret for the widget</button></div>' : ''}
  <p><a href="widget.html">Add a Home Screen widget</a></p>
  <p class="soft">Your readings go straight from Google to this phone and stay here. The score shows how worked up your body is, not why: coffee, illness, heat and excitement raise it too. It is not medical advice.</p></details>`;

const secretField = () => `<label>Client secret<input id="secret" type="password" ${secret() ? 'placeholder="Saved on this phone"' : ''} autocomplete="off" autocapitalize="off" spellcheck="false"></label>`;
const secretHelp = `Find it in your <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noopener">Google project</a>: open Stress tracker, tap Add secret and copy the new one. Treat it like a password. It is stored only on this phone and sent only to Google.`;

const stay = () => (staysSignedIn() ? '' : `<section><h2>Stay signed in</h2>
  <p>Google asks you to sign in again every hour. Add your client secret once and this page renews the sign-in by itself.</p>
  ${secretField()}<button class="main" data-do="stay">Stay signed in</button><p class="soft">${secretHelp}</p></section>`);

const finish = () => (awaitingCode() ? `<section><h2>Finish signing in</h2>
  <p>If Google left you with a code, paste it here.</p>
  <label>Code<input id="code" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
  <button class="main" data-do="paste">Finish</button></section>` : '');

const welcome = () => `<header><h1>Stress</h1></header>
  ${note ? `<section><p class="note">${esc(note)}</p></section>` : ''}${finish()}
  <section><p class="verdict">See how stressed your body is, using your Fitbit.</p>
  <p>You get one score a day. 50 is your own normal, higher means more stress.</p>
  <button data-do="demo">Look around with sample data</button></section>
  <section><h2>Connect your Fitbit</h2>
  <label>Google client ID<input id="client" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="…apps.googleusercontent.com" value="${esc(data.clientId)}"></label>
  ${secretField()}
  <button class="main" data-do="connect">Connect Google Health</button>
  <p class="soft">The secret keeps you signed in. Without it, Google asks again every hour. ${secretHelp}</p>
  <p class="soft">You make the ID once, in your own Google account. Address to enter there: <br><b>${esc(redirectURI())}</b></p></section>`;

let drawn = '';
const stored = () => snapshot() + localStorage.getItem(STORE);

function render() {
  drawn = stored();
  if (!demo && !data.syncedAt && !busy) { app.innerHTML = welcome(); return; }
  const day = results[picked];
  const synced = data.syncedAt ? `Updated ${dayKey(data.syncedAt) === dayKey(Date.now()) ? clock(data.syncedAt) : dayName(dayKey(data.syncedAt))}` : '';
  app.innerHTML = `<header><div><h1>${esc(dayName(picked))}</h1><p class="soft">${esc(demo ? 'Sample data' : synced)}</p></div>
    ${demo ? '<button data-do="leave">Close sample</button>' : `<button class="main" data-do="sync" ${busy ? 'disabled' : ''}>Sync</button>`}</header>
    ${busy ? `<section aria-live="polite"><p id="progress">${esc(busy)}</p></section>` : ''}
    ${note ? `<section><p class="note">${esc(note)}</p></section>` : ''}${demo ? '' : finish()}
    <section>${scoreBlock(day)}</section>
    ${picked === dayKey(Date.now()) ? feelings() : ''}
    ${timeline(picked, day)}${lastNight(day)}${trend()}${personal()}${bodyAgeCard()}${demo ? '' : stay() + settings()}`;
}

// MARK: Actions

async function runSync() {
  busy = 'Starting…';
  note = null;
  render();
  try {
    const problems = await sync(data.days, maxHR(), (text) => {
      busy = text;
      const line = document.getElementById('progress');
      if (line) line.textContent = text;
    }, api);
    data.syncedAt = Date.now();
    if (problems.length) note = `Google didn’t deliver ${problems.join(', ')}. Everything else is up to date.`;
  } catch (e) {
    if (e.code) note = `Google didn’t renew your sign-in (${e.message}).${staysSignedIn() ? ' Tap Sync to try again.' : ' Please add your client secret again.'}`;
    else if (e.status === 401) { forgetToken(); note = 'Your Google sign-in ended. Tap Sync to continue.'; }
    else if (e.status === 403) note = `Google refused access. Check that the Google Health API is switched on in your Google project. (${e.message})`;
    else note = 'No connection to Google. Check your internet and tap Sync again.';
  }
  busy = null;
  compute();
  save();
  render();
}

const startSync = () => (signedIn() ? runSync() : signIn(data.clientId, Boolean(data.syncedAt)));
const readClient = () => document.getElementById('client').value.trim();
const readSecret = () => document.getElementById('secret').value.trim() || secret();
const validClient = (id) => /^[\w-]+\.apps\.googleusercontent\.com$/.test(id);

const actions = {
  demo() { demo = true; note = null; data = demoData(); compute(); picked = data.show; render(); },
  leave() { demo = false; data = load(); picked = dayKey(Date.now()); compute(); render(); },
  sync: startSync,
  connect() {
    if (!validClient(readClient())) { note = 'That doesn’t look like a Google client ID. It ends in .apps.googleusercontent.com'; render(); return; }
    data.clientId = readClient();
    save();
    if (readSecret()) setSecret(data.clientId, readSecret());
    startSync();
  },
  stay() {
    if (!readSecret()) { note = 'Please paste your client secret first.'; render(); scrollTo({ top: 0 }); return; }
    setSecret(data.clientId, readSecret());
    startSync();
  },
  async paste() {
    const done = await pasteCode(document.getElementById('code').value);
    if (done === 'ok') { runSync(); return; }
    note = done.error;
    render();
    scrollTo({ top: 0 });
  },
  async copySecret() {
    try { await navigator.clipboard.writeText(secret()); note = 'Client secret copied. Paste it only into Scriptable.'; } catch { note = 'Copying was blocked. Please try again.'; }
    render();
    scrollTo({ top: 0 });
  },
  settings() {
    if (!validClient(readClient())) { note = 'That doesn’t look like a Google client ID, so nothing was saved.'; render(); return; }
    if (readClient() !== data.clientId) signOut(); // the old sign-in belongs to the old ID
    data.age = document.getElementById('age').value;
    data.sex = document.getElementById('sex').value;
    data.clientId = readClient();
    note = 'Saved.';
    save();
    render();
  },
  adjust() {
    data.adjust = !data.adjust;
    compute();
    save();
    render();
  },
  profile() {
    const age = Number(document.getElementById('body-age').value);
    if (!(age >= 1 && age <= 110)) { note = 'Please enter your age first.'; render(); scrollTo({ top: 0 }); return; }
    data.age = String(Math.round(age));
    data.sex = document.getElementById('body-sex').value;
    save();
    render();
  },
  wipe() {
    if (!confirm('Delete all scores and check-ins on this phone? Your data at Google is not touched.')) return;
    signOut();
    localStorage.removeItem(STORE);
    data = load();
    note = null;
    compute();
    render();
  },
  undo() {
    const last = data.checkIns.findLastIndex((c) => dayKey(c.t) === picked);
    if (last >= 0) data.checkIns.splice(last, 1);
    compute();
    save();
    render();
  },
};

function pickDay(target) {
  picked = target.dataset.day;
  render();
  scrollTo({ top: 0 });
}

app.addEventListener('click', (event) => {
  const target = event.target.closest('[data-do], [data-feel], [data-day], #timeline');
  if (!target) return;
  if (target.dataset.do) actions[target.dataset.do]();
  else if (target.dataset.feel) {
    data.checkIns.push({ t: Date.now(), level: Number(target.dataset.feel), score: null });
    compute();
    save();
    render();
  } else if (target.dataset.day) pickDay(target);
  else {
    const box = target.getBoundingClientRect();
    const t = dayStart(picked) + (6 + ((event.clientX - box.left) / box.width) * 18) * 3_600_000;
    const w = results[picked].daytime.windows.reduce((a, b) => (Math.abs(b.start + WINDOW / 2 - t) < Math.abs(a.start + WINDOW / 2 - t) ? b : a));
    document.getElementById('readout').textContent = `${clock(w.start)}: ${Math.round(w.bpm)} bpm while still, stress ${Math.round(w.score)}`;
  }
});
app.addEventListener('keydown', (event) => {
  if ((event.key === 'Enter' || event.key === ' ') && event.target.dataset?.day) { event.preventDefault(); pickDay(event.target); }
});

// The Scriptable widget's sign-in also comes back to this page. It is only
// passed on: the code is useless without the secret stored in Scriptable.
function widgetAnswer(answer) {
  if (!answer?.state.startsWith('widget-')) return false;
  const pass = ['code', 'state', 'error'].filter((k) => answer[k]).map((k) => `${k}=${encodeURIComponent(answer[k])}`).join('&');
  app.innerHTML = `<header><h1>One last step</h1></header><section><p>Google is done. Go back to Scriptable to finish your widget.</p>
    <a class="button main" href="scriptable:///run/Stress%20Widget?${esc(pass)}">Open Scriptable</a></section>`;
  return true;
}

function showCode(code) {
  app.innerHTML = `<header><h1>Almost done</h1></header><section><p>Google is done, but your iPhone opened this in a separate window. Copy the code, open <b>Stress</b> from your Home Screen and paste it there within a few minutes.</p>
    <button class="main" id="hand">Copy the code</button><p class="soft" id="handed" aria-live="polite"></p></section>`;
  document.getElementById('hand').addEventListener('click', async () => {
    let text = 'Copied. Now open Stress from your Home Screen and paste it under “Finish signing in”.';
    try { await navigator.clipboard.writeText(code); } catch { text = 'Copying was blocked. Please tap again.'; }
    document.getElementById('handed').textContent = text;
  });
}

/** Coming back to the app: take over what another window did, then update. */
function resume() {
  if (demo || busy || document.visibilityState === 'hidden') return;
  if (stored() !== drawn) { data = load(); compute(); render(); }
  if (staysSignedIn() && Date.now() - (data.syncedAt ?? 0) > 15 * 60_000) runSync();
}

const given = takeAnswer();
const forWidget = widgetAnswer(given);
const answer = forWidget ? null : await finishSignIn(given);
compute();
if (forWidget) { /* already drawn */ }
else if (answer === 'retry') signIn(data.clientId, false);
else if (answer === 'ok') runSync();
else if (answer?.handOver) showCode(answer.handOver);
else { note = answer?.error ?? null; render(); resume(); }
if (!forWidget && !answer?.handOver) {
  document.addEventListener('visibilitychange', resume);
  addEventListener('pageshow', (event) => { if (event.persisted) resume(); });
  addEventListener('storage', resume);
}
