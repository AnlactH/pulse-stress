// The stress scoring, a sync against a fake Google Health API and the sign-in. The screens are in
// screens-test.mjs, and accuracy.mjs measures how accurate the scores are. Run: node SelfTest/web/test.mjs
import { SIGNALS, addDays, agreement, analyze, combine, dayKey, dayOf, dayStart, heartMinutes, measuredAt, momentAt, normal, restWindows, scoreOf, sitting, swing, wakingDay } from '../../web/engine.mjs';
import { AGE_DAYS, AGE_WEEKS, NEED, fitnessAge, fitnessTrend, learnMix, typicalFitness } from '../../web/personal.mjs';
import { fake, fakeHealth } from './fake-health.mjs';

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
check(tense.daytime.score > 65 && tense.daytime.score < 80, `90 stressful minutes raise the day (${tense.daytime.score.toFixed(1)})`);
const blip = result(record(KEY, 60, 55, bump(14, 14.5, 20)));
check(blip.daytime.episodes.length === 0 && blip.daytime.score > 50 && blip.daytime.score < tense.daytime.score, `30 minutes are no episode, and raise it less (${blip.daytime.score.toFixed(1)})`);
check(result(record(KEY, 75, 50)).night.score < 10, 'Good night scores low');
check(result(record(KEY, 60, 55, (h) => (h >= 7 ? 8 : 0))).daytime.score > 95, 'Raised all day scores high');
const rhythm = (h) => (h >= 7 ? h * 0.6 : 0);
const noon = run([...Array.from({ length: 10 }, (_, i) => record(addDays('2026-06-01', i), 60, 55, rhythm)), record(KEY, 60, 55, rhythm, { until: 720 })])[KEY];
check(near(noon.daytime.score, 50, 3), 'Unfinished day with a normal rhythm scores about 50 at noon');
const yoga = record(KEY, 60, 55, bump(14, 15.5, 20), { workouts: [{ start: dayStart(KEY) + 14 * H, end: dayStart(KEY) + 14.75 * H }] });
check(result(yoga).daytime.episodes.length === 0, 'A workout and the time until the pulse settles are not stress');
const early = result(record(KEY, 60, 55), 4);
check(early.daytime.status === 'calibrating' && early.daytime.days === 4 && early.score === null, 'Four earlier days: still learning');
check(measuredAt(dayStart(KEY) + 15 * H, { [KEY]: tense }) > 90, 'Check-in during the episode has a high measured score');
const felt = (level, scores) => scores.map((score) => ({ level, score }));
check(agreement([...felt(5, [80, 85, 90, 82, 88]), ...felt(1, [45, 50, 40, 48, 52])]).matches === true, 'Clear difference: score matches the feeling');
check(agreement(felt(5, [80, 85, 90, 82, 88])) === null, 'One group only: no statement');

// MARK: The formulas

const list = (n, v) => Array.from({ length: n }, (_, i) => (typeof v === 'function' ? v(i) : v));
check(near(swing([50, 52], 3), Math.sqrt(((5.6 * 9 + 2) / 6.6) * 1.5), 1e-9) && swing(list(30, (i) => (i % 2) * 10), 2) > 5 && near(swing(list(5, 50), 3), Math.sqrt((5 / 9) * 9 * 1.2), 1e-9), 'With few nights the swing is close to the typical one, with many it is the own one');
{
  const nights = (n) => Object.fromEntries(list(n + 1, (i) => addDays('2026-06-01', i)).map((date, i) => [date, { date, hrv: 50 + (i * 7) % 11, rhr: 60 + (i * 5) % 6, resp: 14 + (i % 4) / 2, temp: 34 + (i % 5) / 5, sleeps: [], workouts: [] }]));
  const total = (n) => { const days = nights(n); return analyze(days, Object.fromEntries(Object.keys(days).map((k, i) => [k, 80 + (i * 3) % 17])))[addDays('2026-06-01', n)].score; };
  const before = [total(10), total(30)];
  const typical = Object.values(SIGNALS).map((s) => s.typical);
  Object.values(SIGNALS).forEach((s) => { s.typical *= 3; });
  const after = [total(10), total(30)];
  Object.values(SIGNALS).forEach((s, i) => { s.typical = typical[i]; });
  check(before[0] !== after[0] && before[1] === after[1], 'After 30 nights, what is typical for other people changes nothing');
}
check(normal(list(20, 60), 30) === 60 && normal([...list(60, 60), ...list(30, 70)], 30) === 65 && near(normal([...list(15, 60), ...list(30, 70)], 30), 67.5, 1e-9) && normal([...list(60, 0), ...list(60, 60), ...list(30, 70)], 30) === 65, 'Older nights pull what is normal back, up to halfway');
check(near(combine([[1, 1]]), 1, 1e-9) && near(combine([[1, 0.5], [1, 0.5]]), 1 / Math.sqrt(0.65), 1e-9) && near(combine([[2, 0.9], [-1, 0.3]]), combine([[2, 3], [-1, 1]]), 1e-9) && combine([[1, 0.5], [-1, 0.5]]) === 0, 'Two signs of stress count for more than one, opposite ones even out');
check(near(calm.share, 0.5, 1e-9) && near(result(record(KEY, 60, 55, () => 0, { until: 10.5 * 60 })).share, (0.5 * 12) / 24, 1e-9), 'After 3 hours at rest, the day counts for half of its weight');
check(near(tense.z, combine([[tense.daytime.z, 0.5], [tense.night.z, 0.5]]), 1e-9) && near(tense.score, scoreOf(tense.z), 1e-9) && near(tense.night.z, combine(tense.night.components.map((c) => [c.z, { hrv: 0.4, rhr: 0.25, sleep: 0.2, resp: 0.1, temp: 0.05 }[c.signal]])), 1e-9), 'The total is made from distances, not from scores');

// MARK: Signs of an illness

{
  const nights = analyze(Object.fromEntries(list(30, (i) => { const date = addDays(KEY, i - 29); const last = i === 29; return [date, { date, hrv: 60 + (i % 3), rhr: 55 + (i % 3), resp: 14 + ((i + 1) % 3) * 0.3, temp: 34 + ((i + 2) % 3) * 0.2, ...(last && { rhr: 60, resp: 15.6, temp: 35 }) }]; })), {});
  check(nights[KEY].night.sick && !Object.values(nights).slice(0, -1).some((r) => r.night.sick), 'Temperature, breathing and pulse all up look like an illness');
  const without = (change) => { const days = Object.fromEntries(list(30, (i) => { const date = addDays(KEY, i - 29); return [date, { date, hrv: 60 + (i % 3), rhr: 55 + (i % 3), resp: 14 + (i % 3) * 0.3, temp: 34 + (i % 3) * 0.2, ...(i === 29 && { rhr: 60, resp: 15.6, temp: 35, ...change }) }]; })); return analyze(days, {})[KEY].night.sick; };
  check(!without({ temp: 34.2 }) && !without({ resp: 14.3 }) && !without({ rhr: 56 }) && !without({ temp: undefined }) && !without({ hrv: undefined, rhr: undefined }), 'Two of the three are not enough, and neither is a missing reading');
}

// MARK: From waking up to falling asleep

{
  const night = (key, from, to) => ({ date: key, rhr: 55, sleeps: [{ start: dayStart(key) + from * H, end: dayStart(key) + to * H, asleep: 420, main: true }], workouts: [] });
  const next = addDays(KEY, 1);
  const beats = (bpm) => list(48 * 60, (m) => [dayStart(KEY) + m * M, bpm(m / 60)]);
  const day = night(KEY, -1, 7);
  const windows = (later, bpm = () => 70, workouts = [], still = []) => restWindows({ ...day, workouts }, later, beats(bpm), [[dayStart(KEY), 0]], 187, still);
  const late = windows(night(next, 1.5, 9));
  check(late.at(-1).slot === 101 && late[0].slot === 30, 'A day goes on after midnight until falling asleep');
  check(windows(night(next, -1.5, 7)).at(-1).slot === 89 && windows(undefined).at(-1).slot === 87, 'It ends before midnight for early sleepers, and at 22:00 when the next night is unknown');
  const days = { [KEY]: day, [next]: night(next, 1.5, 9) };
  const at = (key, hour) => dayStart(key) + hour * H;
  check(dayOf(at(next, 0.7), days) === KEY && dayOf(at(next, 10), days) === next && dayOf(at(KEY, 1), days) === KEY && dayOf(at(next, 0.7), {}) === KEY && dayOf(at(next, 4.1), {}) === next && dayOf(at(next, 3), { [next]: night(next, -3, 2.8) }) === next, 'Moments after midnight belong to the day before, until sleep or 4:00');
  check(wakingDay(at(next, 3.9)) === KEY && wakingDay(at(next, 4)) === next, 'At 4:00 a new day begins');
  const scored = { [KEY]: { daytime: { windows: late.map((w) => ({ ...w, z: 1, score: 75 })) } }, [next]: { daytime: { windows: [] } } };
  check(near(measuredAt(at(next, 0.7), scored), 75, 1e-9) && momentAt(at(next, 0.7), scored).date === KEY && measuredAt(at(next, 5), scored) === null, 'A check-in after midnight counts, for the day before');

  // Sitting: from 8:00 to 14:00 and from 16:00 to 20:00. In between and later, pulse 85 without any steps.
  const sat = [[at(KEY, 8), at(KEY, 14)], [at(KEY, 16), at(KEY, 20)]];
  const seated = windows(night(next, -1, 7), (h) => (h >= 14 && h < 16 ? 85 : 70), [], sat);
  check(!seated.some((w) => w.bpm > 70 || w.slot < 32) && seated.some((w) => w.slot === 55) && seated.some((w) => w.slot === 64), 'Time on the feet without steps is left out');
  check(seated.some((w) => w.slot >= 88), 'After the last known sitting time, only steps count');
  check(windows(night(next, -1, 7), () => 70, [], [[at(KEY, 21), at(KEY, 22.5)]]).length === windows(night(next, -1, 7)).length, 'Sitting times that cover almost nothing are not believed');
  const nap = { ...day, sleeps: [...day.sleeps, { start: at(KEY, 13), end: at(KEY, 13.5), asleep: 25 }] };
  check(sitting(nap, night(next, -5, 7), [[at(KEY, 5), at(KEY, 14)], ...sat.slice(1)]) === (6.5 + 3) * 60 && sitting(day, undefined, []) === null && sitting({ ...day, sleeps: [] }, undefined, sat) === null, 'Sitting is counted from waking up to falling asleep, without naps');

  // Workouts: until when is it left out, in hours of the day?
  const back = (extra) => {
    const rest = windows(night(next, 1.5, 9), (h) => 70 + (h < 18.5 ? 0 : extra(h - 18.5)), [{ start: at(KEY, 17), end: at(KEY, 18.5) }]);
    check(rest.every((w) => w.slot < 68 || w.slot >= 76), 'A workout and the half hour after it never count');
    return rest.find((w) => w.slot >= 68).slot / 4;
  };
  const [easy, hard, stuck] = [back(() => 0), back((h) => 24 * 0.5 ** (h / 0.75)), back(() => 20)];
  check(easy === 19 && hard > 20 && hard < 21 && stuck === 21.5, `After a workout the day goes on when the pulse has settled (${easy}, ${hard}, at the latest ${stuck})`);
}

// MARK: Personal mix

const tenseDays = { ...Object.fromEntries([...history(10), record(KEY, 40, 62, bump(14, 15.5, 20)), record(addDays(KEY, 1), 60, 55)].map((r) => [r.day.date, r])) };
const scored = (mix) => {
  const all = Object.fromEntries(Object.values(tenseDays).map((r) => [r.day.date, r.day]));
  for (const r of Object.values(tenseDays)) r.day.rest = restWindows(r.day, all[addDays(r.day.date, 1)], heartMinutes(r.heart), r.steps, 187);
  return analyze(all, undefined, mix)[KEY];
};
const plain = scored();
const same = scored({ day: 0.5, signals: { hrv: 0.4, rhr: 0.25, sleep: 0.2, resp: 0.1, temp: 0.05 } });
check(near(plain.z, combine([[plain.daytime.z, 0.5], [plain.night.z, 0.5]]), 1e-9) && near(same.score, plain.score, 1e-9), 'Standard weights give the standard score');
const nightly = scored({ day: 0.2, signals: { hrv: 0.4, rhr: 0.25, sleep: 0.2, resp: 0.1, temp: 0.05 } });
check(near(nightly.z, combine([[plain.daytime.z, 0.2], [plain.night.z, 0.8]]), 1e-9), 'A personal balance of day and night is applied');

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
      windows.push({ start: dayStart(key) + hour * H, z: now, score: at(now) });
      const felt = Object.entries(follows).reduce((a, [k, v]) => a + v * (k === 'day' ? now : z[k]), 0) + noise * g();
      checkIns.push({ t: dayStart(key) + hour * H + M, level: Math.min(5, Math.max(1, Math.round(3 + felt))) });
    }
    results[key] = { night: { score: 50, components: Object.entries(z).map(([signal, v]) => ({ signal, z: v, score: at(v) })) }, daytime: { windows } };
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

// MARK: Fitness age

const TODAY = '2026-06-30';
const life = (n, v) => Object.fromEntries(Array.from({ length: n }, (_, i) => {
  const date = addDays(TODAY, -i);
  return [date, { date, worn: 1300, sleeps: [{ start: dayStart(date) - H, end: dayStart(date) + 7 * H, asleep: v.sleep * 60, main: true }], ...v }];
}));
const ageOf = (v, profile, n = 30) => fitnessAge(life(n, v), profile, TODAY);
for (const [age, sex, vo2, rhr] of [[25, 'male', 48.0, 64], [45, 'female', 26.7, 66.4], [65, 'male', 28.2, 64]]) {
  const r = ageOf({ rhr, vo2, steps: 6800, sleep: 7 }, { age, sex });
  check(near(r.age, age, 0.1), `Typical ${sex} of ${age} has a fitness age of ${r.age.toFixed(1)}`);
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
check(fitnessAge({}, { age: '' }).status === 'profile' && fitnessAge({}, thirty).status === 'learning' && ageOf({ rhr: 60, sleep: 7 }, { age: 16 }).status === 'young', 'Missing age, no data and under 18 are handled');
const napping = life(30, { rhr: 64, sleep: 5.5 });
for (const d of Object.values(napping)) d.sleeps.push({ start: dayStart(d.date) + 13 * H, end: dayStart(d.date) + 14.2 * H, asleep: 66 });
check(near(fitnessAge(napping, thirty, TODAY).parts.find((p) => p.key === 'sleep').value, 6.6, 1e-9), 'Naps count as sleep');
{
  const getting = life(110, { rhr: 70, steps: 6800, sleep: 7 }); // the pulse falls by 1 bpm every 11 days
  Object.values(getting).forEach((d, i) => { d.rhr = 60 + i / 11; if (i >= 40) delete d.steps; });
  const trend = fitnessTrend(getting, thirty, TODAY);
  check(trend.at(-1).date === TODAY && near(trend.at(-1).delta, fitnessAge(getting, thirty, TODAY).delta, 1e-9) && trend.every((w, i) => !i || (w.delta < trend[i - 1].delta && w.date === addDays(trend[i - 1].date, 7))), `The trend shows a falling pulse week by week (${trend.map((w) => w.delta.toFixed(1)).join(', ')})`);
  check(trend.length === 5 && fitnessTrend(life(110, { rhr: 60, sleep: 7 }), thirty, TODAY).length === AGE_WEEKS, 'Weeks from before the steps were known are not compared with today');
  check(fitnessTrend(life(3, { rhr: 60, sleep: 7 }), thirty, TODAY).length === 0, 'No trend before the first fitness age');
}
const noWear = life(30, { rhr: 64, steps: 6800, sleep: 7 });
for (const d of Object.values(noWear).slice(0, 10)) { d.worn = 200; d.steps = 100; }
check(near(fitnessAge(noWear, thirty, TODAY).parts.find((p) => p.key === 'steps').value, 6800, 1), 'Days without the band do not count as days without steps');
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
  const body = init.body && JSON.parse(init.body);
  calls.push({ type: u.pathname.split('/')[5], filter: u.searchParams.get('filter'), rolled: body?.range, host: u.host, auth: init.headers.Authorization, page: body?.pageToken ?? u.searchParams.get('pageToken') });
  return answered(fakeHealth(url, tempStatus, fitnessStatus, init.method === 'POST' ? init.body : null));
};
const answered = ({ status, body }) => {
  return { ok: status === 200, status, headers: new Headers(), json: async () => body };
};

const days = {};
check((await sync(days, 187, () => {}, api)).length === 0, 'Sync loads every signal');
check(calls.every((c) => c.host === 'health.googleapis.com' && c.auth === 'Bearer fake'), 'Only Google is contacted');
check(calls.every((c) => c.rolled || c.filter.includes(' >= ') && c.filter.includes(' < ') && !c.filter.includes('<=')) && calls.some((c) => c.rolled), 'Only the documented filter operators are used');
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
check(new Set(calls.filter((c) => c.type === 'heart-rate').map((c) => c.rolled.startTime)).size === 2, 'Next sync reloads only today and yesterday');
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
const reload = calls.find((c) => c.type === 'heart-rate').rolled.startTime;
check(JSON.stringify(cached[today].rest) === whole, 'Loading only new minutes gives the same result');
check(Date.now() - Date.parse(reload) < 93 * M, 'Only the missing 90 minutes are loaded');

// Days end with falling asleep, so a late night needs heart rate from the next date.
{
  fake.bed = 1.5;
  const late = {};
  await sync(late, 187, () => {}, api);
  const wanted = addDays(today, -5);
  const untilBed = (days) => days[wanted].rest.at(-1).slot;
  check(untilBed(late) === 101, 'After a late night, the day before is loaded until falling asleep');
  late[wanted].final = false; // as if it had failed, while the next day is finished
  delete late[wanted].rest;
  calls.length = 0;
  await sync(late, 187, () => {}, api);
  check(untilBed(late) === 101 && calls.filter((c) => c.type === 'heart-rate').some((c) => c.rolled.startTime.slice(0, 16) === new Date(dayStart(addDays(wanted, 1))).toISOString().slice(0, 16) && Date.parse(c.rolled.endTime) - Date.parse(c.rolled.startTime) === 1.5 * H), 'Also when only that day is loaded again');
  for (const d of Object.values(late)) if (d.final) d.final = true; // as the version before this one saved it
  calls.length = 0;
  await sync(late, 187, () => {}, api);
  check(new Set(calls.filter((c) => c.type === 'heart-rate').map((c) => c.rolled.startTime)).size === 20, 'Days from an earlier version are loaded once more');
  const nights = () => (Date.now() - Date.parse(calls.find((c) => c.type === 'sleep').filter.match(/"([^"]+)"/)[1])) / (24 * H);
  const before = nights();
  late[addDays(today, -80)] = { date: addDays(today, -80) };
  late[addDays(today, -130)] = { date: addDays(today, -130) };
  calls.length = 0;
  await sync(late, 187, () => {}, api);
  check(before > 90 && before < 93 && nights() > 34 && nights() < 36, 'Older nights are loaded until there are some, then only the last weeks');
  check(late[addDays(today, -80)] && !late[addDays(today, -130)], 'Days are kept for four months');
  fake.bed = -1;
}
// Google works out the averages by minute. If it should refuse, every single reading is loaded.
{
  const fast = {};
  await sync(fast, 187, () => {}, api);
  fake.byMinute = false;
  calls.length = 0;
  const slow = {};
  const problems = await sync(slow, 187, () => {}, api);
  check(problems.length === 0 && calls.filter((c) => c.rolled).length === 1 && calls.some((c) => c.type === 'heart-rate' && c.filter) && JSON.stringify(slow[addDays(today, -3)]) === JSON.stringify(fast[addDays(today, -3)]), 'Without averages from Google, single readings give the same result');
  fake.byMinute = 'empty';
  const { sync: fresh } = await import('../../web/sync.mjs?again'); // one that Google has not refused yet
  const checked = {};
  await fresh(checked, 187, () => {}, api);
  check(JSON.stringify(checked[addDays(today, -3)]) === JSON.stringify(fast[addDays(today, -3)]), 'An empty answer is checked with single readings');
  fake.byMinute = true;

  // Sitting times are a help, not a must.
  const day3 = addDays(today, -3);
  check(!fast[day3].rest.some((w) => w.slot >= 60 && w.slot < 64) && fast[day3].sat === 15 * 60, 'The hour without sitting is left out, and sitting is added up');
  fake.still = 403;
  const steps = {};
  const said = await sync(steps, 187, () => {}, api);
  check(said.length === 0 && steps[day3].rest.length === fast[day3].rest.length + 4 && steps[day3].sat === null && steps[day3].final, 'If Google refuses them, steps decide alone');
  fake.still = 500;
  const later = {};
  await sync(later, 187, () => {}, api);
  check(later[day3].rest && !later[day3].final, 'If Google has a problem, they are asked for again next time');
  fake.still = 200;

  // The band was not synced for days, then sends everything at once.
  fake.away = 4;
  const gap = {};
  await sync(gap, 187, () => {}, api);
  const [lost, before] = [addDays(today, -2), addDays(today, -5)];
  check(!gap[lost].worn && !gap[lost].final && gap[before].final, 'Days whose data is still in the band stay open');
  calls.length = 0;
  await sync(gap, 187, () => {}, api, { heartDays: 8 });
  check(calls.filter((c) => c.type === 'steps').length === 3, 'Until something arrives, only today, yesterday and the last day with data are asked for');
  fake.away = 0;
  await sync(gap, 187, () => {}, api, { heartDays: 8 });
  check(gap[lost].worn > 1000 && gap[addDays(today, -3)].worn > 1000 && gap[lost].final, 'When the band has synced, those days are filled in');
}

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
