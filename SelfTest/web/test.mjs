// Same scenarios as the "Stress engine" section of the Swift self-tests, plus
// a sync against a fake Google Health API. Run: node SelfTest/web/test.mjs
import { readFileSync } from 'node:fs';
import { addDays, agreement, analyze, dayKey, dayStart, heartMinutes, levelOf, measuredAt, restWindows, sleepBalance, sleepNeed, sleepPerformance } from '../../web/engine.mjs';
import { AGE_DAYS, NEED, bodyAge, learnMix, typicalFitness } from '../../web/personal.mjs';
import { fakeHealth } from './fake-health.mjs';

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? '✓' : '✗'} ${name}`); if (!ok) failures++; };
const near = (a, b, d) => a != null && Math.abs(a - b) < d;
const H = 3_600_000;
const M = 60_000;

function record(key, hrv, rhr, extra = () => 0, options = {}) {
  const start = dayStart(key);
  const day = { date: key, hrv, rhr, sleeps: [{ start: start - H, end: start + 7 * H, asleep: 460, main: true }], workouts: options.workouts ?? [] };
  const heart = [];
  for (let m = 0; m < (options.until ?? 1440); m++) {
    const hour = m / 60;
    let bpm = 70 + (Math.floor(m / 60) % 3) * 2;
    if (hour < 7 || hour >= 23) bpm = 55;
    if (hour >= 12 && hour < 12 + 20 / 60) bpm = 100;
    heart.push([start + m * M, bpm + extra(hour)]);
  }
  const steps = Array.from({ length: 20 }, (_, i) => [start + (720 + i) * M, 90]);
  return { day, heart, steps };
}
function run(records) {
  const days = Object.fromEntries(records.map((r) => [r.day.date, r.day]));
  for (const r of records) r.day.rest = restWindows(r.day, days[addDays(r.day.date, 1)], heartMinutes(r.heart), r.steps, 187);
  return analyze(days, {});
}
const KEY = '2026-06-11';
const history = (n) => Array.from({ length: n }, (_, i) => record(addDays('2026-06-01', i), [58, 60, 62][i % 3], [54, 55, 56][i % 3]));
// The following night is included because it decides when the day ended.
const result = (r, n = 10) => run([...history(n), r, record(addDays(KEY, 1), 60, 55)])[KEY];
const bump = (a, b, by) => (h) => (h >= a && h < b ? by : 0);

const calm = result(record(KEY, 60, 55));
check(near(calm.night.score, 50, 3) && near(calm.daytime.score, 50, 3), 'Usual night and day score about 50');
check(calm.daytime.typical === 72, 'Typical heart rate at rest = 72');
check(calm.daytime.windows.every((w) => w.bpm <= 74), 'Walking and sleep are left out');
check(calm.daytime.episodes.length === 0, 'Calm day has no episode');
const tense = result(record(KEY, 40, 62, bump(14, 15.5, 20)));
check(tense.night.score > 90, 'Low HRV and high resting HR give a high night score');
check(tense.daytime.episodes.length === 1 && tense.daytime.episodes[0].end - tense.daytime.episodes[0].start === 90 * M, 'One 90-minute episode');
check(near(tense.daytime.score, 74.7, 0.5), `Episode day scores 74.7, as in the reference (${tense.daytime.score.toFixed(1)})`);
const blip = result(record(KEY, 60, 55, bump(14, 14.5, 20)));
check(blip.daytime.episodes.length === 0 && near(blip.daytime.score, 58.9, 0.5), '30 minutes are no episode, day scores 58.9');
check(result(record(KEY, 75, 50)).night.score < 10, 'Good night scores low');
check(near(result(record(KEY, 60, 55, (h) => (h >= 7 ? 8 : 0))).daytime.score, 98.8, 0.5), 'Raised all day scores 98.8');
const rhythm = (h) => (h >= 7 ? h * 0.6 : 0);
const noon = run([...Array.from({ length: 10 }, (_, i) => record(addDays('2026-06-01', i), 60, 55, rhythm)), record(KEY, 60, 55, rhythm, { until: 720 })])[KEY];
check(near(noon.daytime.score, 50, 3), 'Unfinished day with a normal rhythm scores about 50 at noon');
const yoga = record(KEY, 60, 55, bump(14, 15.5, 20), { workouts: [{ start: dayStart(KEY) + 14 * H, end: dayStart(KEY) + 14.75 * H }] });
check(result(yoga).daytime.episodes.length === 0, 'Workout and the hour after it are not stress');
const early = result(record(KEY, 60, 55), 4);
check(early.daytime.status === 'calibrating' && early.daytime.days === 4 && early.score === null, 'Four earlier days: still learning');
check(measuredAt(dayStart(KEY) + 15 * H, { [KEY]: tense }) > 90, 'Check-in during the episode has a high measured score');
const felt = (level, scores) => scores.map((score) => ({ level, score }));
check(agreement([...felt(5, [80, 85, 90, 82, 88]), ...felt(1, [45, 50, 40, 48, 52])]).matches === true, 'Clear difference: score matches the feeling');
check(agreement(felt(5, [80, 85, 90, 82, 88])) === null, 'One group only: no statement');

// MARK: Personal mix

const tenseDays = { ...Object.fromEntries([...history(10), record(KEY, 40, 62, bump(14, 15.5, 20)), record(addDays(KEY, 1), 60, 55)].map((r) => [r.day.date, r])) };
const scored = (mix) => {
  const all = Object.fromEntries(Object.values(tenseDays).map((r) => [r.day.date, r.day]));
  for (const r of Object.values(tenseDays)) r.day.rest = restWindows(r.day, all[addDays(r.day.date, 1)], heartMinutes(r.heart), r.steps, 187);
  return analyze(all, undefined, mix)[KEY];
};
const plain = scored();
const same = scored({ day: 0.5, signals: { hrv: 0.4, rhr: 0.25, sleep: 0.2, resp: 0.1, temp: 0.05 } });
check(near(plain.score, (plain.night.score + plain.daytime.score) / 2, 1e-9) && near(same.score, plain.score, 1e-9), 'Standard weights give the standard score');
const nightly = scored({ day: 0.2, signals: { hrv: 0.4, rhr: 0.25, sleep: 0.2, resp: 0.1, temp: 0.05 } });
check(near(nightly.score, 0.2 * plain.daytime.score + 0.8 * plain.night.score, 1e-9), 'A personal balance of day and night is applied');

// People whose feelings follow a known mix, so what is learned can be checked.
function person(seed, count, follows, noise = 0.8) {
  let s = seed;
  const u = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  const g = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  const at = (z) => 100 / (1 + Math.exp(-1.1 * z));
  const results = {};
  const checkIns = [];
  for (let d = 0; d < count; d++) {
    const key = addDays('2026-01-01', d);
    const z = { hrv: g(), rhr: g(), sleep: g(), resp: g(), temp: g() };
    const windows = [];
    for (const hour of [10, 15, 20]) {
      const now = g();
      windows.push({ start: dayStart(key) + hour * H, score: at(now) });
      const felt = Object.entries(follows).reduce((a, [k, v]) => a + v * (k === 'day' ? now : z[k]), 0) + noise * g();
      checkIns.push({ t: dayStart(key) + hour * H + M, level: Math.min(5, Math.max(1, Math.round(3 + felt))) });
    }
    results[key] = { night: { score: 50, components: Object.entries(z).map(([signal, v]) => ({ signal, score: at(v) })) }, daytime: { windows } };
  }
  return [checkIns, results];
}
const hrvPerson = learnMix(...person(5, 25, { hrv: 1.2, day: 0.2 }));
check(hrvPerson.status === 'personal' && hrvPerson.mix.signals.hrv > 0.5 && hrvPerson.mix.day < 0.45, `Learns that nights and HRV matter most (HRV ${hrvPerson.mix?.signals.hrv.toFixed(2)}, day ${hrvPerson.mix?.day.toFixed(2)})`);
const dayPerson = learnMix(...person(6, 25, { day: 1.3 }));
check(dayPerson.status === 'personal' && dayPerson.mix.day > 0.6, `Learns that the day matters most (${dayPerson.mix?.day.toFixed(2)})`);
check([hrvPerson, dayPerson].every((l) => near(Object.values(l.mix.signals).reduce((a, v) => a + v, 0), 1, 1e-9) && Object.values(l.mix.signals).every((v) => v > 0) && l.mix.day < 1 && l.after > l.before), 'Weights stay valid, and every signal still counts');
const unrelated = Array.from({ length: 40 }, (_, i) => learnMix(...person(100 + i, 20, {})).status);
check(unrelated.filter((s) => s === 'personal').length <= 4, `Feelings unrelated to the body rarely change the score (${unrelated.filter((s) => s === 'personal').length} of 40)`);
const [some, theirs] = person(5, 25, { hrv: 1.2 });
check(learnMix([], {}).status === 'learning' && learnMix(some.slice(0, NEED.checkIns - 1), theirs).status === 'learning', 'Too few check-ins change nothing');
check(learnMix(some.map((c) => ({ ...c, level: 5 })), theirs).have.calm === 0 && learnMix(some.map((c) => ({ ...c, level: 5 })), theirs).status === 'learning', 'Only stressed check-ins change nothing');
check(learnMix([...some, ...some.map((c) => ({ ...c, t: c.t + M }))], theirs).have.checkIns === some.length, 'Tapping again within minutes counts once');
check(learnMix(some, {}).have.checkIns === 0, 'Check-ins without measurements do not count');

// MARK: Body age

const TODAY = '2026-06-30';
const life = (n, v) => Object.fromEntries(Array.from({ length: n }, (_, i) => {
  const date = addDays(TODAY, -i);
  return [date, { date, worn: 1300, sleeps: [{ start: dayStart(date) - H, end: dayStart(date) + 7 * H, asleep: v.sleep * 60, main: true }], ...v }];
}));
const ageOf = (v, profile, n = 30) => bodyAge(life(n, v), profile, TODAY);
for (const [age, sex, vo2, rhr] of [[25, 'male', 48.0, 64], [45, 'female', 26.7, 66.4], [65, 'male', 28.2, 64]]) {
  const r = ageOf({ rhr, vo2, steps: 6800, sleep: 7 }, { age, sex });
  check(near(r.age, age, 0.1), `Typical ${sex} of ${age} has a body age of ${r.age.toFixed(1)}`);
}
const thirty = { age: '30', sex: 'male' };
const fit = ageOf({ rhr: 50, vo2: 56, steps: 11000, sleep: 7.5 }, thirty);
const unfit = ageOf({ rhr: 80, vo2: 34, steps: 3000, sleep: 5.5 }, thirty);
check(fit.age < 26 && unfit.age > 35 && !fit.early, `Fit is younger, unfit is older (${fit.age.toFixed(1)}, ${unfit.age.toFixed(1)})`);
check([fit, unfit].every((r) => near(r.parts.reduce((a, p) => a + p.years, 0), r.delta, 1e-9)), 'The parts add up to the result');
const wild = ageOf({ rhr: 200, vo2: 1, steps: 0, sleep: 1 }, thirty);
check(wild.parts.every((p) => Math.abs(p.years) <= 6), 'No single part counts more than 6 years');
const bare = ageOf({ rhr: 74, steps: 6800, sleep: 7 }, thirty);
const withFitness = ageOf({ rhr: 74, vo2: 45.2, steps: 6800, sleep: 7 }, thirty);
check(bare.parts.length === 3 && near(bare.delta, 2 * withFitness.delta, 0.05), 'Without a cardio fitness value, the pulse counts fully');
check(ageOf({ rhr: 64 , sleep: 7 }, thirty, AGE_DAYS - 1).status === 'learning' && ageOf({ rhr: 64, sleep: 7 }, thirty, AGE_DAYS).early === true, `First estimate after ${AGE_DAYS} days, marked as early`);
check(bodyAge({}, { age: '' }).status === 'profile' && bodyAge({}, thirty).status === 'learning' && ageOf({ rhr: 60, sleep: 7 }, { age: 16 }).status === 'young', 'Missing age, no data and under 18 are handled');
const noWear = life(30, { rhr: 64, steps: 6800, sleep: 7 });
for (const d of Object.values(noWear).slice(0, 10)) { d.worn = 200; d.steps = 100; }
check(near(bodyAge(noWear, thirty, TODAY).parts.find((p) => p.key === 'steps').value, 6800, 1), 'Days without the band do not count as days without steps');
check(near(typicalFitness(30, 'male'), 45.2, 1e-9) && typicalFitness(19, 'male') === 48 && typicalFitness(90, 'female') === 18.3 && near(typicalFitness(25, ''), 42.8, 1e-9), 'Typical fitness is read between the table’s ages');

// MARK: Sync against a fake Google Health API

const saved = new Map([['pulse-stress.token', JSON.stringify({ value: 'fake', expires: Date.now() + H })]]);
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
globalThis.location = { origin: 'https://example.test', pathname: '/app/', hash: '', search: '' };
globalThis.history = { replaceState: () => { location.hash = ''; location.search = ''; } };
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (f) => realTimeout(f, 0); // skips the request spacing
const { api, signIn, finishSignIn, token, setSecret, secret, signedIn, staysSignedIn, signOut, awaitingCode, pasteCode } = await import('../../web/health.mjs');
const { sync } = await import('../../web/sync.mjs');

const today = dayKey(Date.now());
const calls = [];
let tempStatus = 200;
let fitnessStatus = 200;
const renewal = { calls: [], reply: null };
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  if (u.href === 'https://oauth2.googleapis.com/token') {
    renewal.calls.push(Object.fromEntries(init.body));
    if (!renewal.reply) throw new TypeError('Load failed');
    return { ok: !renewal.reply.error, status: renewal.reply.error ? 400 : 200, json: async () => renewal.reply };
  }
  calls.push({ type: u.pathname.split('/')[5], filter: u.searchParams.get('filter'), host: u.host, auth: init.headers.Authorization, page: u.searchParams.get('pageToken') });
  const { status, body } = fakeHealth(url, tempStatus, fitnessStatus);
  return { ok: status === 200, status, headers: new Headers(), json: async () => body };
};

const days = {};
check((await sync(days, 187, () => {}, api)).length === 0, 'Sync loads every signal');
check(calls.every((c) => c.host === 'health.googleapis.com' && c.auth === 'Bearer fake'), 'Only Google is contacted');
check(calls.every((c) => c.filter.includes(' >= ') && c.filter.includes(' < ') && !c.filter.includes('<=')), 'Only the documented filter operators are used');
check(calls.some((c) => c.type === 'heart-rate' && c.page === 'p2'), 'Further pages are loaded');
check(analyze(days)[today].night.score > 80, 'Synced night is scored');
const yesterday = analyze(days)[addDays(today, -1)];
check(yesterday.daytime.status === 'ready' && near(yesterday.daytime.score, 50, 5), 'Synced day is scored');
check(!JSON.stringify(days).includes('beatsPerMinute') && JSON.stringify(days).length < 400_000, `Stored data stays small (${Math.round(JSON.stringify(days).length / 1024)} KB)`);
check(days[today].vo2 === 41.5 && days[addDays(today, -3)].steps === 80 && days[addDays(today, -3)].worn === 1440, 'Cardio fitness, steps and wearing time are stored');
// Days saved by the version before this one have no step totals yet.
const old = [5, 6].map((i) => days[addDays(today, -i)]);
for (const d of old) { delete d.steps; delete d.worn; }
calls.length = 0;
await sync(days, 187, () => {}, api, { fitness: false });
check(!old[0].steps && !calls.some((c) => c.type === 'daily-vo2-max'), 'The widget does not load what only the body age needs');
fitnessStatus = 403;
check((await sync(days, 187, () => {}, api)).join() === 'cardio fitness' && old.every((d) => d.steps === 80), 'Older days get their steps, and refused cardio fitness stops nothing');
fitnessStatus = 200;
calls.length = 0;
tempStatus = 400;
const problems = await sync(days, 187, () => {}, api);
check(new Set(calls.filter((c) => c.type === 'heart-rate').map((c) => c.filter)).size === 2, 'Next sync reloads only today and yesterday');
check(problems.join() === 'skin temperature', 'One failing signal does not stop the rest');
tempStatus = 403;
check(await sync(days, 187, () => {}, api).then(() => false, (e) => e.status === 403), 'Missing permission is reported');

// With a cache only new minutes are loaded, and the result is the same.
tempStatus = 200;
const cached = {};
const cache = {};
await sync(cached, 187, () => {}, api, { cache });
const whole = JSON.stringify(cached[today].rest);
check(Object.keys(cache).length === 2, 'Cache keeps today and yesterday');
for (const k of ['heart', 'steps']) cache[today][k] = cache[today][k].slice(0, -90);
calls.length = 0;
await sync(cached, 187, () => {}, api, { cache, nightDays: 2, heartDays: 1 });
const reload = calls.find((c) => c.type === 'heart-rate').filter.match(/"([^"]+)"/)[1];
check(JSON.stringify(cached[today].rest) === whole, 'Loading only new minutes gives the same result');
check(Date.now() - Date.parse(reload) < 93 * M, 'Only the missing 90 minutes are loaded');

// MARK: Sign-in answer

const scope = ['health_metrics_and_measurements', 'sleep', 'activity_and_fitness'].map((s) => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`).join(' ');
// As seen at the real Google: a token comes behind a #, a code always behind a ?.
const arrive = (values) => { location[values.code ? 'search' : 'hash'] = `${values.code ? '?' : '#'}${new URLSearchParams({ iss: 'https://accounts.google.com', ...values })}`; };
const answer = (hash, pending) => { saved.delete('pulse-stress.token'); saved.set('pulse-stress.signin', JSON.stringify(pending)); arrive(hash); return finishSignIn(); };
check(await answer({ state: 'a', access_token: 't', expires_in: 3600, scope }, { state: 'a' }) === 'ok' && token() === 't' && location.hash === '', 'Sign-in is stored and removed from the address');
check((await answer({ state: 'b', access_token: 't', scope }, { state: 'a' })).error && !token(), 'Sign-in with a wrong state is refused');
check((await answer({ state: 'a', access_token: 't', scope: '' }, { state: 'a' })).error && !token(), 'Missing permissions are explained');
check(await answer({ state: 'a', error: 'interaction_required' }, { state: 'a', quiet: true }) === 'retry', 'Quiet sign-in falls back to Google’s screen');

let opened;
location.assign = (url) => { opened = new URL(url); };
signIn('123-abc.apps.googleusercontent.com', true);
const asked = Object.fromEntries(opened.searchParams);
check(opened.host === 'accounts.google.com' && asked.redirect_uri === 'https://example.test/app/' && asked.response_type === 'token' && asked.scope === scope && asked.prompt === 'none', 'Sign-in opens Google with the right details');
check(JSON.parse(saved.get('pulse-stress.signin')).state === asked.state && asked.state.length > 30, 'Sign-in uses a fresh random state');

// MARK: Staying signed in

const ID = '123-abc.apps.googleusercontent.com';
const lasting = (reply) => { setSecret(ID, 'hush'); renewal.calls.length = 0; renewal.reply = reply; return answer({ state: 'a', code: '4/x+y' }, { state: 'a' }); };
setSecret(ID, 'hush');
check(!signedIn(), 'A new secret first needs one sign-in');
signIn(ID, true);
const long = Object.fromEntries(opened.searchParams);
check(long.response_type === 'code' && long.access_type === 'offline' && long.prompt === 'consent' && !opened.href.includes('hush'), 'With a secret, a lasting sign-in is requested and the secret is not in the address');
check(await lasting({ access_token: 'A1', refresh_token: 'R1', expires_in: 3599, scope }) === 'ok' && token() === 'A1' && staysSignedIn() && location.search === '', 'Lasting sign-in is stored and removed from the address');
check(renewal.calls.length === 1 && renewal.calls[0].code === '4/x+y' && renewal.calls[0].redirect_uri === 'https://example.test/app/', 'The one-time code is exchanged once');
const hourLater = () => { saved.set('pulse-stress.token', JSON.stringify({ value: 'A1', expires: Date.now() - 1 })); renewal.calls.length = 0; };
hourLater();
renewal.reply = { access_token: 'A2', expires_in: 3599, scope };
opened = null; calls.length = 0;
check(signedIn() && (await sync(days, 187, () => {}, api)).length === 0 && opened === null, 'An hour later, sync works without opening Google');
check(renewal.calls.length === 1 && renewal.calls[0].refresh_token === 'R1' && calls.every((c) => c.auth === 'Bearer A2'), 'The sign-in is renewed once per hour');
hourLater(); renewal.reply = null;
check(await api.token().then(() => false, (e) => !e.status && !e.code) && staysSignedIn(), 'Offline: the sign-in is kept');
renewal.reply = { error: 'internal_failure' };
const before = JSON.stringify(days);
check(await sync(days, 187, () => {}, api).then(() => false, (e) => e.code === 'internal_failure') && JSON.stringify(days) === before && staysSignedIn(), 'A failed renewal stops the sync and changes nothing');
renewal.reply = { error: 'invalid_grant' };
check(await api.token() === null && !signedIn() && secret() === 'hush', 'Withdrawn access asks for a new sign-in and keeps the secret');
check((await lasting({ error: 'invalid_client', error_description: 'bad' })).error.includes('client secret') && secret() === null, 'A wrong secret is explained and forgotten');
check((await lasting({ access_token: 'A1', refresh_token: 'R1', scope: '' })).error && !staysSignedIn(), 'A lasting sign-in also needs all three permissions');
// iOS may return to a window with its own storage. There the code is only shown.
signOut();
setSecret(ID, 'hush');
signIn(ID, false);
const { state } = Object.fromEntries(opened.searchParams);
const app = new Map(saved);
check(awaitingCode(), 'The app knows that a sign-in is under way');
saved.clear(); renewal.calls.length = 0;
arrive({ state, code: '4/x+y' });
const handed = await finishSignIn();
check(handed.handOver === `stress:${state}:4/x+y` && renewal.calls.length === 0 && saved.size === 0, 'Another window hands the code over and stores nothing');
app.forEach((v, k) => saved.set(k, v));
renewal.reply = { access_token: 'A1', refresh_token: 'R1', expires_in: 3599, scope };
check((await pasteCode('hello')).error && (await pasteCode('stress:other:4/x+y')).error && renewal.calls.length === 0, 'Wrong or foreign codes are refused');
check(await pasteCode(` ${handed.handOver}\n`) === 'ok' && staysSignedIn() && !awaitingCode(), 'Pasting the code finishes the sign-in');
signOut(); setSecret(ID, 'hush');
renewal.reply = { access_token: 'A1', expires_in: 3599, scope };
await answer({ state: 'a', code: 'c' }, { state: 'a' }); // answer() clears the token first
check(signedIn(), 'Without a lasting sign-in, the current hour is still used');
await lasting({ access_token: 'A1', refresh_token: 'R1', expires_in: 3599, scope });
signOut();
check(![...saved.values()].join().match(/hush|R1|A1/), 'Deleting everything removes the sign-in');

// MARK: Screens
{
const { demoData } = await import('../../web/demo.mjs');
const { mood, page, pin, welcome } = await import('../../web/screens.mjs');
const { glow } = await import('../../web/draw.mjs');
const TODAY = dayKey(Date.now());
const VIEW = { tab: 'today', organ: null, part: null, metric: 'stress', range: 14, pick: null, cell: null, weight: 'hrv', how: null, study: null, row: null, sheet: false, saved: null };
const scored = new Map(); // scoring takes longer than drawing, so do it once for each data set
function score(data) {
  const slept = sleepPerformance(data.days, data.age);
  const standard = analyze(data.days, slept);
  for (const c of data.checkIns) c.score = measuredAt(c.t, standard) ?? c.score;
  const learned = learnMix(data.checkIns, standard);
  scored.set(data, { standard, learned, tuned: learned.mix ? analyze(data.days, slept, learned.mix) : standard });
}
function screen(data, view = {}, more = {}) {
  if (!scored.has(data)) score(data);
  const { standard, learned, tuned } = scored.get(data);
  return { data, standard, tuned, learned, results: data.adjust ? tuned : standard, demo: false, busy: null, note: null, ...more, ui: { ...VIEW, picked: TODAY, ...view } };
}
let drawnScreens = 0;
const wrong = [];
/** Draws a screen and looks for holes in the text and open tags. */
function shows(data, view, more) {
  const s = screen(data, view, more);
  const html = page(s) + JSON.stringify(pin(s, 30)) + glow(mood(s));
  drawnScreens++;
  const at = html.search(/undefined|NaN|null|Infinity|\[object|°F/);
  const hole = at < 0 ? null : html.slice(Math.max(0, at - 30), at + 20);
  const tags = {};
  for (const [, close, tag] of html.matchAll(/<(\/?)(section|div|button|svg|g|p|span|label|nav)\b/g)) tags[tag] = (tags[tag] ?? 0) + (close ? -1 : 1);
  const open = Object.keys(tags).find((t) => tags[t]);
  if (hole || open) wrong.push(`${JSON.stringify(view)}: ${hole ?? `<${open}>`}`);
  return html;
}
const only = (days, n) => Object.fromEntries(Object.entries(days).sort().slice(-n));
const sample = () => ({ ...demoData(), syncedAt: Date.now(), sentAt: Date.now() });
const cases = [sample()];
for (const n of [0, 1, 2, 5, 6, 7, 8, 20]) cases.push({ ...sample(), days: only(sample().days, n), checkIns: n > 6 ? sample().checkIns.slice(-n) : [], age: n % 2 ? '38' : '' });
for (const gone of ['hrv', 'rhr', 'resp', 'temp', 'sleeps', 'rest', 'vo2', 'steps']) {
  const d = sample();
  for (const k of Object.keys(d.days)) delete d.days[k][gone];
  cases.push(d);
}
cases.push({ ...sample(), days: { [TODAY]: { date: TODAY } } }, { ...sample(), age: '16' }, { ...sample(), age: '90', sex: 'male' }, { ...sample(), adjust: false });
for (const d of cases) {
  for (const back of [0, 1, 5, 24]) for (const organ of [null, 'heart', 'sleep', 'resp', 'hrv', 'rhr', 'temp']) shows(d, { picked: addDays(TODAY, -back), organ });
  for (const metric of ['stress', 'hrv', 'rhr', 'sleep']) for (const range of [14, 30]) shows(d, { tab: 'trends', metric, range, pick: addDays(TODAY, -3), cell: [addDays(TODAY, -1), 9] });
  for (const part of [null, 'sleep', 'fitness', 'pulse', 'steps']) shows(d, { tab: 'body', part });
  for (const how of ['score', 'reading', 'day', 'night', 'tuning', 'age']) for (const row of ['google', 'about', 'widget', 'data']) shows(d, { tab: 'score', how, row, weight: how === 'day' ? 'day' : 'temp' });
}
check(wrong.length === 0, `${drawnScreens} screens drawn without holes${wrong.length ? `: ${wrong.slice(0, 5).join(' // ')}` : ''}`);
const plain = (html) => html.replace(/<svg.*?<\/svg>/gs, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const tuesday = sample();
check(/Stress was .+ your normal/.test(plain(shows(tuesday, { picked: addDays(TODAY, -5) }))) && plain(shows(tuesday, { picked: addDays(TODAY, -5) })).includes('°C'), 'A day says how it was, with skin temperature in Celsius');
check(plain(shows({ ...sample(), days: only(sample().days, 4) })).includes('Learning your normal'), 'The first days say that the normal is being learned');
const now = Date.now();
check(plain(shows({ ...sample(), checkIns: [{ t: now, level: 4, score: null }] }, { sheet: true, saved: now })).includes('Saved as tense'), 'A check-in is confirmed');
// What the page says has to be what the formulas do.
check(Array.from({ length: 1001 }, (_, i) => i / 10).every((v) => levelOf(v) === levelOf(Math.round(v))), 'The level always fits the number shown');
const sums = [true, false].map((adjust) => {
  const text = plain(shows({ ...sample(), adjust }, { tab: 'score', how: 'night' }));
  const read = (from, to, count) => [...text.split(from)[1].split(to)[0].matchAll(/(\d+)%/g)].slice(0, count).reduce((a, m) => a + Number(m[1]), 0);
  return [read('What it counts', 'How it works', 6), read('Night score', 'Tuning', 5)];
}).flat();
check(sums.every((v) => v === 100), `The weights shown add up to 100% (${sums.join(', ')})`);
const unfit = sample();
for (const d of Object.values(unfit.days)) delete d.vo2;
const ageText = (d) => plain(shows(d, { tab: 'score', how: 'age' }));
check(ageText(sample()).includes('Pulse and steps count half') && !ageText(unfit).includes('Pulse and steps count half') && ageText(unfit).includes('Steps count half'), 'Body age explains how much the pulse counts, with and without cardio fitness');
const nights = (...hours) => Object.fromEntries(hours.map((h, i) => [`2026-01-0${i + 1}`, { sleeps: h ? [{ start: 0, end: 1, asleep: h * 60, main: true }] : [] }]));
check([13, 14, 17, 18, 40, 64, 65, '', undefined, 0].map((age) => sleepNeed(age) / 60).join() === '10,9,9,8,8,8,7.5,8,8,8', 'The sleep need is the middle of the recommended hours for each age');
const debts = (...hours) => Object.values(sleepBalance(nights(...hours), 40)).map((b) => +(b.debt / 60).toFixed(2));
check(String(debts(7, 8, 10)) === '1,1,0' && String(debts(4.5, 2, 9)) === '3.5,9.5,8.5' && String(debts(4, 4, 4).at(-1)) === '12' && String(debts(10, 7, 7)) === '0,0,0' && debts(...Array(9).fill(7)).at(-1) === 9 && Math.abs(sleepBalance(nights(2, 2, 8), 40)['2026-01-03'].share - 800 / 9.5) < 1e-9 && String(debts(7, 0, 7)) === '1,2' && sleepBalance(nights(7), 65)['2026-01-01'].debt === 30 && Math.abs(sleepBalance(nights(6, 8), 40)['2026-01-02'].share - 800 / 8.6) < 1e-9, 'Sleep debt grows with short nights and is paid back by long ones, and at most 1.5 h of it count for the score');
const rested = sample();
Object.values(rested.days).forEach((d, i) => d.sleeps.forEach((n) => { n.asleep = i % 9 < 4 ? 400 : 510; }));
rested.age = '40';
const owed = Object.values(sleepBalance(rested.days, 40)).at(-1).debt;
const cards = (data, view) => Object.fromEntries(shows(data, { tab: 'trends', ...view }).split('<section').map(plain).flatMap((t) => ['Day by day', 'Sleep debt'].filter((n) => t.includes(n)).map((n) => [n, t])));
const [byDay, debtCard] = Object.values(cards(rested, { metric: 'sleep' }));
check(/Average sleep \d\.\d h/.test(byDay) && !byDay.includes('The band is') && !byDay.includes('Sleep debt'), 'The sleep chart gives the average in plain words');
check(debtCard.includes(`${(owed / 60).toFixed(1)} h`) && /Slept \d\.\d h\s*Needed \d\.\d h/.test(debtCard) && ['stress', 'hrv', 'rhr'].every((metric) => Object.keys(cards(rested, { metric })).join() === 'Day by day,Sleep debt'), 'Sleep debt has its own card below the day by day chart');
// What the card shows has to add up: debt of the day before + needed - slept = debt.
const account = Object.keys(rested.days).slice(-14).map((pick) => cards(rested, { pick })['Sleep debt'].match(/([\d.]+) h\s*Slept ([\d.]+) h\s*Needed ([\d.]+) h/)).map((m) => ({ debt: +m[1], slept: +m[2], need: +m[3] }));
const listed = (view) => {
  const table = shows(rested, { nights: 'on', ...view }).match(/<table class="nights">.*?<\/table>/s)[0];
  const minutes = (text) => (/^−/.test(text) ? -1 : 1) * ((text.match(/(\d+)h/)?.[1] ?? 0) * 60 + Number(text.match(/(\d+)m/)?.[1] ?? 0));
  const rows = [...table.matchAll(/<th scope="row">([^<]+)<\/th><td>([^<]+)<\/td><td(?: class="\w*")?>([^<]+)<\/td>/g)].map((m) => ({ night: m[1], slept: minutes(m[2]), owed: minutes(m[3]) }));
  return { rows: rows.slice(0, -1), total: rows.at(-1) };
};
const sum = (list) => list.reduce((a, v) => a + v, 0);
const lists = Object.keys(rested.days).slice(-14).map((pick) => listed({ tab: 'trends', pick }));
check(lists.every(({ rows, total }, i) => rows.length === Math.min(12 + i, 14) && total.night === `${rows.length} nights` && account[i].need === 8 && (total.owed / 60).toFixed(1) === account[i].debt.toFixed(1) && (rows[0].slept / 60).toFixed(1) === account[i].slept.toFixed(1)
  && rows.every((n) => n.owed === 480 - n.slept) && sum(rows.map((n) => n.slept)) === total.slept && Math.max(sum(rows.map((n) => n.owed)), 0) === total.owed), `The nights listed add up to the sleep debt shown, to the minute (${account.map((n) => n.debt).join(' ')})`);
check(JSON.stringify(listed({})) === JSON.stringify(lists.at(-1)) && !shows(rested).includes('class="nights"') && !shows(rested, { tab: 'trends' }).includes('class="nights"'), 'The nights open on Today as well, and are closed at first');
const ageless = { ...rested, age: '' };
const how = plain(shows(rested, { tab: 'score', how: 'debt' }));
check(debtCard.includes('At 40, you need 8 h a night') && plain(shows(rested)).includes('At 40, you need 8 h a night') && cards(ageless)['Sleep debt'].includes('Adults need 8 h a night') && cards(ageless)['Sleep debt'].includes('add your age') && how.includes('7 to 9 h at 40') && /14 × 8h − \d+h( \d+m)? = \d+h( \d+m)?/.test(how) && cards({ ...rested, age: '70' })['Sleep debt'].includes('At 70, you need 7.5 h'), 'Sleep debt says what is needed at the age entered');
const tired = sample();
for (const d of Object.values(tired.days)) for (const n of d.sleeps) n.asleep = 300;
const awake = sample();
for (const d of Object.values(awake.days)) d.sleeps = [];
const missed = sample();
missed.days[TODAY].sleeps = [];
check(cards(tired)['Sleep debt'].includes('42.0 h') && !cards(awake)['Sleep debt'] && cards(missed)['Sleep debt'].includes('No sleep reading') && plain(shows(rested)).includes('Sleep debt'), 'Sleep debt shows every hour owed, and says when there is no reading');
const { ageOn } = await import('../../web/personal.mjs');
check([['1986-12-27', 40], ['1986-12-28', 39], ['1986-01-01', 40], ['1988-02-29', 38], ['2026-12-28', null], ['1900-01-01', null], ['', null], [undefined, null], ['27.12.1986', null]].every(([born, age]) => ageOn(born, '2026-12-27') === age)
  && ageOn('1988-02-29', '2027-02-28') === 38 && ageOn('1988-02-29', '2027-03-01') === 39, 'The age follows from the birthday, and changes on the day');
const fields = (birthday, data = {}) => shows({ ...sample(), birthday, ...data }, { tab: 'score', row: 'about' });
check(/id="age"[^>]*readonly/.test(fields('1986-03-04')) && fields('1986-03-04').includes('value="1986-03-04"') && !/id="age"[^>]*readonly/.test(fields('')) && !fields('').includes('undefined')
  && fields('').indexOf('id="birthday"') > fields('').indexOf('id="age"') && shows({ ...sample(), age: '' }, { tab: 'body' }).includes('id="body-birthday"'), 'The birthday is below the age, which it then decides');
const inSample = shows(sample(), { tab: 'score', row: 'about' }, { demo: true });
const ownPage = shows(sample(), { tab: 'score' });
check(inSample.includes('id="birthday"') && !/data-row="(google|widget|data)"|data-do="wipe"/.test(inSample) && ['google', 'about', 'widget', 'data'].every((id) => ownPage.includes(`data-row="${id}"`))
  && [ownPage, inSample].every((html) => html.indexOf('data-row="about"') < html.indexOf('data-how=')), 'Settings are above the explanations, and the sample has only those that leave the real data alone');
const calm = glow(20);
check(String(glow(35)) === String(calm) && calm[0].includes('#93ad62 100%') && glow(85)[0].includes('#b9655c 100%') && glow(100)[0] === glow(85)[0] && String(glow(null)) === String(glow(50)) && glow(50)[0].includes(' 0%'), 'The background goes from green over neutral to a soft red');
const felt = (view) => mood(screen(rested, view));
const day = analyze(rested.days, sleepPerformance(rested.days, 40))[TODAY];
const of = (signal) => day.night.components.find((c) => c.signal === signal).score;
check(['hrv', 'rhr', 'sleep'].every((metric) => felt({ tab: 'trends', metric }) === of(metric)) && ['sleep', 'resp', 'hrv', 'temp'].every((organ) => felt({ organ }) === of(organ))
  && felt({ organ: 'heart' }) === Math.max(of('hrv'), of('rhr')) && felt({ tab: 'trends', metric: 'hrv', pick: addDays(TODAY, -1) }) !== of('hrv') && felt({ tab: 'body' }) < 50 && mood(screen({ ...sample(), days: {} }, { organ: 'hrv' })) == null, 'The background follows the reading that is open');
const topics = ['stress', 'debt', 'fitness', 'pulse', 'steps', 'sleep', 'years'].map((study) => shows(sample(), { tab: 'score', study }));
const papers = topics.map((html) => [...html.matchAll(/<a href="https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)\/" target="_blank" rel="noopener">[A-Z][\w ]+ 20\d\d, /g)].map((m) => m[1]));
check(papers.every((p) => p.length) && new Set(papers.flat()).size === 11 && plain(topics[0]).indexOf('Research') > plain(topics[0]).indexOf('How it works'), 'The score page lists the 11 studies behind the formulas');
const pages = [{}, { tab: 'body' }, { tab: 'trends' }, { tab: 'score' }].map((view) => plain(shows(sample(), view))).join(' ');
check(!/to see why|give or take|What shapes it|large studies/i.test(pages), 'The pages leave out the hints that were removed');
const spots = Array.from({ length: 72 }, (_, i) => pin(screen(sample()), i));
check(spots.every((p, i) => p.label >= 0 && p.label <= 60.2 && (!i || (p.line > spots[i - 1].line && p.label >= spots[i - 1].label))), 'The marker on the day chart moves evenly and its label stays inside');

// The vibration, with the rules of WebKit's switch: following starts 200 ms after the finger
// lands, and it ticks each time the finger is on another side of the switch's middle.
{
  const [realClock, realTimer] = [performance.now, globalThis.setTimeout];
  let clock = 1000;
  const later = [];
  const box = { style: {}, checked: false, setAttribute() {}, offsetWidth: 333 };
  globalThis.HTMLInputElement = class {};
  HTMLInputElement.prototype.switch = true;
  globalThis.document = { createElement: () => box };
  performance.now = () => clock;
  globalThis.setTimeout = (run) => later.push(run);
  const { haptics } = await import('../../web/haptic.mjs');
  const right = () => 100 - (parseFloat(/X\((.*)px/.exec(box.style.transform)?.[1]) || 0) > 333 / 2;
  const slide = (checked, ms) => {
    box.checked = checked;
    const feel = haptics({ append() {} });
    feel.down();
    const landed = clock;
    let [side, steps, ticks] = [null, 0, 0];
    while (clock < landed + ms) {
      clock += 40;
      if (feel.ready()) steps++;
      feel.step();
      if (clock >= landed + 200) { if (side != null && right() !== side) ticks++; side = right(); }
    }
    return steps > 5 && ticks === steps;
  };
  check(slide(false, 900) && slide(true, 940), 'Each step of a slide gives one vibration on an iPhone');
  const feel = haptics({ append() {} });
  feel.down();
  feel.leave();
  const gone = box.style.display === 'none';
  later.splice(0).forEach((run) => run());
  check(gone && box.style.display === '' && box.style.transform === '', 'Scrolling the page over the chart gives none');
  performance.now = realClock;
  globalThis.setTimeout = realTimer;
  delete globalThis.document;
  delete globalThis.HTMLInputElement;
}
const css = readFileSync(new URL('../../web/style.css', import.meta.url), 'utf8');
const invisible = /className = '(.+?)'/.exec(readFileSync(new URL('../../web/haptic.mjs', import.meta.url), 'utf8'))[1];
const drawn = readFileSync(new URL('../../web/screens.mjs', import.meta.url), 'utf8');
check(css.includes(`\n.${invisible} { position: absolute;`) && !new RegExp(`class="[^"]*\\b${invisible}\\b`).test(drawn), 'The invisible vibration switch shares its style with nothing on the screens');
const rules = [...css.matchAll(/^(\.[a-z][\w-]*) \{/gm)].map((m) => m[1]);
check(new Set(rules).size === rules.length, 'No style is given twice under the same name');
check(css.includes('html { scrollbar-width: none; }'), 'No line shows at the side while the page scrolls');
check(css.includes('#app :focus { outline: none; }') && css.includes('-webkit-tap-highlight-color: transparent'), 'A tapped chart gets no colored frame from the browser');
const worse = [['hrv', 0.8], ['rhr', 1.1], ['resp', 1.1], ['temp', 1.05]].every(([signal, factor]) => {
  const [a, b] = [sample(), sample()];
  b.days[TODAY][signal] *= factor;
  return analyze(b.days)[TODAY].score > analyze(a.days)[TODAY].score;
});
const slept = sample();
slept.days[TODAY].sleeps[0].asleep -= 90;
check(worse && analyze(slept.days)[TODAY].score > analyze(sample().days)[TODAY].score, 'Lower HRV, less sleep, and a higher pulse, breathing rate or temperature each raise the score');
const tag = '<img src=x>';
check(![shows({ ...sample(), clientId: tag, age: tag }, { tab: 'score', row: 'google' }, { note: tag, busy: tag }), welcome(screen({ ...sample(), clientId: tag }, {}, { note: tag }))].join().includes(tag), 'Text from outside is never read as HTML');
{
  const { pack, unpack } = await import('../../web/move.mjs');
  const mine = { ...sample(), clientId: '12-ab.apps.googleusercontent.com', birthday: '1986-03-04', age: '40', sex: 'female', adjust: false, checkIns: [{ t: now - 5e7, level: 2, score: 41.5 }, { t: now, level: 5, score: null }] };
  const text = pack(mine, 'GOCSPX-made_up-1');
  const back = unpack(`  ${text}\n`, TODAY);
  const { clientId, birthday, age, sex, adjust } = mine;
  check(JSON.stringify(back) === JSON.stringify({ secret: 'GOCSPX-made_up-1', about: { clientId, birthday, age, sex, adjust }, checkIns: mine.checkIns }), 'Check-ins and settings arrive unchanged in a new copy of the app');
  const inside = atob(text.split(':')[1]);
  check(!/"(days|refresh|token|hrv|rhr|sleeps)"/.test(inside) && inside.length < 1000, 'The copied text holds no readings and no Google sign-in');
  const odd = (value) => unpack(`stress-data:${btoa(JSON.stringify(value))}`, TODAY);
  const bad = odd({ clientId: '<img src=x>', secret: 'a b', birthday: '2999-01-01', age: '<b>', sex: 'x', checkIns: [[now, 9, 1], ['x', 1, 1], [now, 3, '<i>'], null, [now, 1, 500]] });
  check(JSON.stringify(bad) === JSON.stringify({ secret: '', about: { clientId: '', birthday: '', age: '', sex: '', adjust: true }, checkIns: [{ t: now, level: 3, score: null }, { t: now, level: 1, score: null }] })
    && ['', 'hello', 'stress-data:%%', 'stress-data:bnVsbA==', btoa('{"checkIns":[]}')].every((x) => unpack(x, TODAY) === null) && odd({}) === null, 'Text from elsewhere cannot bring in anything odd');
  check(shows(sample(), { tab: 'score', row: 'data' }).includes('data-do="copyData"') && !shows({ ...sample(), show: TODAY }, { tab: 'score', row: 'data' }, { demo: true }).includes('copyData'), 'The data can be copied in the settings, but not from the sample');
  check(welcome(screen({ ...sample(), clientId: '' }, {})).includes('id="moved"') && !welcome(screen({ ...sample(), clientId }, {})).includes('id="moved"'), 'A new copy of the app offers to take the data over');
}
const icon = readFileSync(new URL('../../web/icon.png', import.meta.url));
check(icon.readUInt32BE(16) === 512 && icon.readUInt32BE(20) === 512 && icon[25] === 2, 'The icon is 512 px wide and has no see-through parts, which iPhones would fill with black');
setSecret('id', 'hidden-value');
check(!['google', 'widget'].some((row) => shows(sample(), { tab: 'score', row }).includes('hidden-value')), 'The client secret never appears on the page');
}

console.log(failures ? `\n${failures} FAILED` : '\nALL TESTS PASSED');
process.exit(failures ? 1 : 0);
