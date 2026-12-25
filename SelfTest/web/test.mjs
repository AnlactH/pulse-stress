// Same scenarios as the "Stress engine" section of the Swift self-tests, plus
// a sync against a fake Google Health API. Run: node SelfTest/web/test.mjs
import { addDays, agreement, analyze, dayKey, dayStart, heartMinutes, measuredAt, restWindows } from '../../web/engine.mjs';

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

// MARK: Sync against a fake Google Health API

const saved = new Map([['pulse-stress.token', JSON.stringify({ value: 'fake', expires: Date.now() + H })]]);
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
globalThis.location = { origin: 'https://example.test', pathname: '/app/', hash: '' };
globalThis.history = { replaceState: () => { location.hash = ''; } };
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (f) => realTimeout(f, 0); // skips the request spacing
const { sync, signIn, finishSignIn, token } = await import('../../web/health.mjs');

const today = dayKey(Date.now());
const dateOf = (key) => { const [year, month, day] = key.split('-').map(Number); return { year, month, day }; };
const isoOf = (t) => new Date(t).toISOString();
const calls = [];
let tempStatus = 200;
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  const type = u.pathname.split('/')[5];
  const filter = u.searchParams.get('filter');
  calls.push({ type, filter, host: u.host, auth: init.headers.Authorization, page: u.searchParams.get('pageToken') });
  const reply = (dataPoints, nextPageToken = '') => ({ ok: true, status: 200, json: async () => ({ dataPoints, nextPageToken }) });
  const [from, to] = [...filter.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const keys = Array.from({ length: 35 }, (_, i) => addDays(today, -i));
  const daily = (name, field, value) => reply(keys.map((k, i) => ({ [name]: { date: dateOf(k), [field]: value(i) } })));
  if (type === 'sleep') return reply(keys.map((k) => ({ sleep: { interval: { startTime: isoOf(dayStart(k) - H), endTime: isoOf(dayStart(k) + 7 * H) }, summary: { minutesAsleep: '450' }, metadata: { mainSleep: true } } })));
  if (type === 'heart-rate-variability') return reply(keys.map((k, i) => ({ heartRateVariability: { sampleTime: { physicalTime: isoOf(dayStart(k) + 3 * H) }, rootMeanSquareOfSuccessiveDifferencesMilliseconds: i ? 58 + (i % 3) * 2 : 40 } })));
  if (type === 'daily-resting-heart-rate') return daily('dailyRestingHeartRate', 'beatsPerMinute', (i) => String(i ? 54 + (i % 3) : 62));
  if (type === 'daily-respiratory-rate') return daily('dailyRespiratoryRate', 'breathsPerMinute', () => 14.5);
  if (type === 'daily-sleep-temperature-derivations') return tempStatus === 200 ? daily('dailySleepTemperatureDerivations', 'nightlyTemperatureCelsius', () => 34.1) : { ok: false, status: tempStatus, headers: new Headers(), json: async () => ({ error: { message: 'no' } }) };
  if (type === 'exercise') return reply([]);
  const start = Date.parse(from);
  const minutes = Math.floor((Date.parse(to) - start) / M);
  if (type === 'heart-rate') {
    const all = Array.from({ length: minutes }, (_, m) => ({ heartRate: { sampleTime: { physicalTime: isoOf(start + m * M) }, beatsPerMinute: String(70 + (Math.floor(m / 60) % 3) * 2) } }));
    // Two pages, as with a real day.
    return u.searchParams.get('pageToken') ? reply(all.slice(700)) : reply(all.slice(0, 700), all.length > 700 ? 'p2' : '');
  }
  return reply(Array.from({ length: minutes }, (_, m) => ({ steps: { interval: { startTime: isoOf(start + m * M) }, ...(m === 720 ? { count: '80' } : {}) } })));
};

const days = {};
check((await sync(days, 187, () => {})).length === 0, 'Sync loads every signal');
check(calls.every((c) => c.host === 'health.googleapis.com' && c.auth === 'Bearer fake'), 'Only Google is contacted');
check(calls.every((c) => c.filter.includes(' >= ') && c.filter.includes(' < ') && !c.filter.includes('<=')), 'Only the documented filter operators are used');
check(calls.some((c) => c.type === 'heart-rate' && c.page === 'p2'), 'Further pages are loaded');
check(analyze(days)[today].night.score > 80, 'Synced night is scored');
const yesterday = analyze(days)[addDays(today, -1)];
check(yesterday.daytime.status === 'ready' && near(yesterday.daytime.score, 50, 5), 'Synced day is scored');
check(!JSON.stringify(days).includes('beatsPerMinute') && JSON.stringify(days).length < 400_000, `Stored data stays small (${Math.round(JSON.stringify(days).length / 1024)} KB)`);
calls.length = 0;
tempStatus = 400;
const problems = await sync(days, 187, () => {});
check(new Set(calls.filter((c) => c.type === 'heart-rate').map((c) => c.filter)).size === 2, 'Next sync reloads only today and yesterday');
check(problems.join() === 'skin temperature', 'One failing signal does not stop the rest');
tempStatus = 403;
check(await sync(days, 187, () => {}).then(() => false, (e) => e.status === 403), 'Missing permission is reported');

// MARK: Sign-in answer

const scope = ['health_metrics_and_measurements', 'sleep', 'activity_and_fitness'].map((s) => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`).join(' ');
const answer = (hash, pending) => { saved.delete('pulse-stress.token'); saved.set('pulse-stress.signin', JSON.stringify(pending)); location.hash = `#${new URLSearchParams(hash)}`; return finishSignIn(); };
check(answer({ state: 'a', access_token: 't', expires_in: 3600, scope }, { state: 'a' }) === 'ok' && token() === 't' && location.hash === '', 'Sign-in is stored and removed from the address');
check(answer({ state: 'b', access_token: 't', scope }, { state: 'a' }).error && !token(), 'Sign-in with a wrong state is refused');
check(answer({ state: 'a', access_token: 't', scope: '' }, { state: 'a' }).error && !token(), 'Missing permissions are explained');
check(answer({ state: 'a', error: 'interaction_required' }, { state: 'a', quiet: true }) === 'retry', 'Quiet sign-in falls back to Google’s screen');

let opened;
location.assign = (url) => { opened = new URL(url); };
signIn('123-abc.apps.googleusercontent.com', true);
const asked = Object.fromEntries(opened.searchParams);
check(opened.host === 'accounts.google.com' && asked.redirect_uri === 'https://example.test/app/' && asked.response_type === 'token' && asked.scope === scope && asked.prompt === 'none', 'Sign-in opens Google with the right details');
check(JSON.parse(saved.get('pulse-stress.signin')).state === asked.state && asked.state.length > 30, 'Sign-in uses a fresh random state');

console.log(failures ? `\n${failures} FAILED` : '\nALL TESTS PASSED');
process.exit(failures ? 1 : 0);
