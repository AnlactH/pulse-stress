// Same scenarios as the "Stress engine" section of the Swift self-tests, plus
// a sync against a fake Google Health API. Run: node SelfTest/web/test.mjs
import { addDays, agreement, analyze, dayKey, dayStart, heartMinutes, measuredAt, restWindows } from '../../web/engine.mjs';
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
const renewal = { calls: [], reply: null };
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  if (u.href === 'https://oauth2.googleapis.com/token') {
    renewal.calls.push(Object.fromEntries(init.body));
    if (!renewal.reply) throw new TypeError('Load failed');
    return { ok: !renewal.reply.error, status: renewal.reply.error ? 400 : 200, json: async () => renewal.reply };
  }
  calls.push({ type: u.pathname.split('/')[5], filter: u.searchParams.get('filter'), host: u.host, auth: init.headers.Authorization, page: u.searchParams.get('pageToken') });
  const { status, body } = fakeHealth(url, tempStatus);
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

console.log(failures ? `\n${failures} FAILED` : '\nALL TESTS PASSED');
process.exit(failures ? 1 : 0);
