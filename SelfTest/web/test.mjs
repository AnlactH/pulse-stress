// The stress scoring, a sync against a fake Google Health API and the sign-in. The screens are in
// screens-test.mjs, and accuracy.mjs measures how accurate the scores are. Run: node SelfTest/web/test.mjs
import './clock.mjs';
import { SIGNALS, addDays, agreement, analyze, combine, dayKey, dayOf, dayStart, heartMinutes, levelOf, mean, measuredAt, momentAt, normal, readDay, scoreOf, sitting, strainOf, swing, wakingDay } from '../../web/engine.mjs';
import { AGE_DAYS, AGE_WEEKS, NEED, fitnessAge, fitnessTrend, learnMix, scorer, typicalFitness } from '../../web/personal.mjs';
import { fake, fakeHealth } from './fake-health.mjs';
import { demoData } from '../../web/demo.mjs';
import { TYPICAL, asDrink, bodyWater, caffeineOf, hoursBefore, bedAndRise, drankBefore, effectOf, longSleep, napPlan, nextPlan, rhythm as bedtimes, weekBefore } from '../../web/habits.mjs';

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
  for (const r of records) Object.assign(r.day, readDay(r.day, days[addDays(r.day.date, 1)], heartMinutes(r.heart), r.steps, 187));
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
  const windows = (later, bpm = () => 70, workouts = [], still = []) => readDay({ ...day, workouts }, later, beats(bpm), [[dayStart(KEY), 0]], 187, still).rest;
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

  // Exercise: until when is it left out, in hours of the day?
  const played = (during, extra, { logged = true, steps = 70, still = [] } = {}) => {
    const walked = list(90, (i) => [at(KEY, 17) + i * M, steps]);
    return readDay({ ...day, workouts: logged ? [{ start: at(KEY, 17), end: at(KEY, 18.5), name: 'Tennis' }] : [] }, night(next, 1.5, 9), beats((h) => 70 + (h < 17 ? 0 : h < 18.5 ? during : extra(h - 18.5))), [[dayStart(KEY), 0], ...walked], 187, still);
  };
  const back = (...x) => {
    const { rest, sport } = played(...x);
    check(sport.length === 1 && rest.every((w) => w.slot < 68 || w.slot >= 76), 'A match and the half hour after it never count');
    return rest.find((w) => w.slot >= 68).slot / 4;
  };
  const slow = (h) => 24 * 0.5 ** (h / 0.75);
  const [easy, hard, stuck, loose] = [back(70, () => 0), back(70, slow), back(70, () => 20), back(5, () => 20)];
  check(easy === 19 && hard > 20 && hard < 21 && stuck > 21.5 && stuck <= 23.5 && loose === 20, `After exercise the day goes on when the pulse has settled (${easy}, ${hard}, at the latest ${stuck}, or ${loose} if hardly any was measured)`);
  const [seen, missed] = [played(70, slow), played(70, slow, { logged: false })];
  check(missed.sport.length === 1 && near(missed.sport[0].start, at(KEY, 17), 5 * M) && near(missed.sport[0].end, at(KEY, 18.5), 5 * M) && JSON.stringify(missed.rest) === JSON.stringify(seen.rest) && missed.sport[0].name === null && seen.sport[0].name === 'Tennis', 'A match that Google did not log is found by pulse and steps, with the same result');
  const lifting = played(60, slow, { logged: false, steps: 0, still: [[at(KEY, 8), at(KEY, 17)], [at(KEY, 18.6), at(KEY, 24)]] });
  check(lifting.sport.length === 1 && !lifting.rest.some((w) => w.slot >= 68 && w.slot < 78), 'So is lifting weights, with hardly any steps');
  const panic = played(35, () => 0, { logged: false, steps: 0, still: [[at(KEY, 8), at(KEY, 24)]] });
  check(panic.sport.length === 0 && panic.rest.some((w) => w.slot === 70 && w.bpm === 105), 'A high pulse while sitting stays stress');
  const stroll = readDay({ ...day, workouts: [{ start: at(KEY, 17), end: at(KEY, 17.25), name: 'Walk' }] }, night(next, 1.5, 9), beats((h) => (h >= 17 && h < 17.25 ? 95 : h >= 17.25 ? 82 : 70)), list(15, (i) => [at(KEY, 17) + i * M, 100]), 187);
  check(stroll.rest.some((w) => w.slot === 73), 'After a short walk, a raised pulse soon counts as stress again');
  const lateMatch = { sport: seen.sport, date: KEY, daytime: { windows: seen.rest.map((w) => ({ ...w, z: 0, score: 50 })) } };
  check(momentAt(at(KEY, 17.3), { [KEY]: lateMatch }) === null && momentAt(at(KEY, 16.8), { [KEY]: lateMatch }) !== null, 'A check-in during exercise has no measured score');
  check(near(sitting(day, night(next, -1, 7), [[at(KEY, 16), at(KEY, 20)]], seen.sport), 150, 6), 'Breaks during exercise are no sitting time');
}

// MARK: The night after exercise

{
  const nights = (effect, n = 60) => Object.fromEntries(list(n, (i) => {
    const date = addDays('2026-06-01', i);
    const after = i % 3 === 1 ? effect : 0; // played the day before
    return [date, { date, hrv: 55 * Math.exp(-0.1 * (((i * 7) % 11) / 5 - 1 + after)), rhr: 56 + 1.7 * (((i * 5) % 9) / 4 - 1 + after), sleeps: [], workouts: [], sport: i % 3 ? [] : [{ start: 0, end: 1, until: 1, load: 100, name: 'Tennis' }] }];
  }));
  const last = addDays('2026-06-01', 58); // a night after a match
  const [none, some] = [analyze(nights(0), {})[last].night, analyze(nights(0.6), {})[last].night];
  const plain = nights(0.6);
  for (const d of Object.values(plain)) d.sport = [];
  const blind = analyze(plain, {})[last].night;
  check(some.score - none.score < (blind.score - none.score) / 2 && blind.score > none.score + 8, `What matches do to the night after is learned and taken out (${[none, some, blind].map((x) => x.score.toFixed(0)).join(', ')})`);
  check(some.components.every((c) => c.sport) && !analyze(nights(0.6), {})[addDays(last, 1)].night.components.some((c) => c.sport), 'It is only mentioned for nights after exercise');
  check(strainOf([]) === 0 && strainOf(list(30, (i) => [i % 2, -(i % 2)])) === 0 && strainOf(list(90, (i) => [i % 2, 5 * (i % 2)])) === 1 && strainOf(list(4, (i) => [i % 2, i % 2])) < 0.3, 'A few nights prove little, exercise never counts as calming, and it has a limit');
}

// MARK: Personal mix

const tenseDays = { ...Object.fromEntries([...history(10), record(KEY, 40, 62, bump(14, 15.5, 20)), record(addDays(KEY, 1), 60, 55)].map((r) => [r.day.date, r])) };
const scored = (mix) => {
  const all = Object.fromEntries(Object.values(tenseDays).map((r) => [r.day.date, r.day]));
  for (const r of Object.values(tenseDays)) Object.assign(r.day, readDay(r.day, all[addDays(r.day.date, 1)], heartMinutes(r.heart), r.steps, 187));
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

// MARK: Levels

check([14, 25, 26, 50, 74, 75, 84, 85].map(levelOf).join() === 'low,low,usual,usual,usual,raised,raised,high' && levelOf(scoreOf(0.95)) === 'usual' && levelOf(scoreOf(1.01)) === 'raised' && levelOf(scoreOf(-1.01)) === 'low', 'Raised and calm start one usual swing from the normal');

// MARK: Resting pulse

{
  // Invented nights around 62 bpm, in whole beats as from Google.
  const last = (bpm) => {
    const all = Object.fromEntries(list(41, (i) => { const date = addDays('2026-01-01', i); const start = dayStart(date); return [date, { date, hrv: 50 + (i * 7) % 5, rhr: i === 40 ? bpm : 61 + (i * 5) % 3, workouts: [], rest: [], sleeps: [{ start, end: start + 7 * H, asleep: 420, main: true }] }]; }));
    return analyze(all)[addDays('2026-01-01', 40)].night.components.find((c) => c.signal === 'rhr');
  };
  const levels = [58, 61, 62, 63, 66].map((bpm) => levelOf(last(bpm).score));
  check(levels.join() === 'low,usual,usual,usual,high' && near(last(62).typical, 62, 0.1), `One beat more or less is usual, four are not (${levels.join(', ')})`);
}

// MARK: Skin temperature

{
  // Invented nights. `temp(i)` is the skin temperature, `load(i)` the exercise of that day.
  const skin = (n, temp, load = () => 0) => {
    const all = Object.fromEntries(list(n, (i) => {
      const date = addDays('2026-01-01', i);
      const start = dayStart(date);
      return [date, { date, hrv: 50 + (i * 7) % 5, rhr: 58 + (i * 5) % 3, resp: 15 + (i % 3) / 4, temp: temp(i), workouts: [], sport: load(i) ? [{ start: start + 18 * H, end: start + 19 * H, until: start + 20 * H, load: load(i) }] : [], sleeps: [{ start, end: start + 7 * H, asleep: 420, main: true }], rest: [] }];
    }));
    const results = analyze(all);
    return Object.keys(all).sort().map((k) => ({ sick: results[k].night.sick, ...results[k].night.components.find((c) => c.signal === 'temp') }));
  };
  const warm = (c) => ['raised', 'high'].includes(levelOf(c.score));
  const wave = (i) => ((i * 7) % 10 - 4.5) / 18; // up to 0.25 °C either way
  const first = skin(6, (i) => [34.0, 34.2, 32.9, 34.1, 34.3, 34.35][i])[5];
  check(near(first.typical, 34.1, 1e-9) && !warm(first), `One cold night does not make the next one warm (${first.score.toFixed(0)})`);
  const ordinary = skin(60, (i) => 34 + wave(i)).slice(5);
  check(ordinary.every((c) => levelOf(c.score) === 'usual'), `Small swings from the room count as usual (${Math.min(...ordinary.map((c) => c.score)).toFixed(0)} to ${Math.max(...ordinary.map((c) => c.score)).toFixed(0)})`);
  const heated = skin(130, (i) => 34 + wave(i) + (i >= 90 ? 0.8 : 0));
  check(warm(heated[95]) && !heated.slice(108).some(warm) && near(heated[129].typical, 34.8, 0.1), `When the heating comes on, the usual follows within weeks (warm for ${heated.slice(90).filter(warm).length} nights)`);
  const fever = skin(61, (i) => 34 + (i === 60 ? 1 : wave(i)))[60];
  check(warm(fever) && fever.z > 2, `One degree more still shows (${fever.score.toFixed(0)})`);
  const tennis = (does) => skin(61, (i) => 34 + wave(i) + (i && (i - 1) % 3 === 0 ? does : 0), (i) => (i % 3 === 0 ? 100 : 0)).filter((c, i) => i > 30 && (i - 1) % 3 === 0);
  const [does, nothing] = [tennis(0.4), tennis(0)];
  check(does.every((c) => c.sport) && mean(does.map((c) => c.z)) < 0.45 && Math.abs(mean(nothing.map((c) => c.z))) < 0.35, `What matches do to the skin the night after is learned and taken out (${mean(does.map((c) => c.z)).toFixed(2)} and ${mean(nothing.map((c) => c.z)).toFixed(2)} swings)`);
}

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
const partOf = (key, v, age) => ageOf({ rhr: 64, steps: 6800, sleep: 7, ...v }, { age, sex: 'male' }).parts.find((p) => p.key === key).years;
check([6.5, 7, 8.2, 9].every((sleep) => partOf('sleep', { sleep }, 22) === 0) && partOf('sleep', { sleep: 9.5 }, 22) > 0 && partOf('sleep', { sleep: 6 }, 22) > 0 && partOf('sleep', { sleep: 8.5 }, 70) > 0, 'Sleep within the recommended hours never makes anyone older');
check(partOf('steps', { steps: 10000 }, 40) === partOf('steps', { steps: 20000 }, 40) && partOf('steps', { steps: 8000 }, 70) === partOf('steps', { steps: 20000 }, 70) && partOf('steps', { steps: 8000 }, 40) > partOf('steps', { steps: 10000 }, 40), 'More steps help until the studies level off');
const young = ageOf({ rhr: 45, vo2: 60, steps: 15000, sleep: 8 }, { age: '20', sex: 'male' });
check(young.age === 18 && young.delta === -2 && ageOf({ rhr: 45, vo2: 60, steps: 15000, sleep: 8 }, { age: '40', sex: 'male' }).age < 35, 'The fitness age never goes below 18');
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
// The pulse is only loaded for 20 days, so older days have steps without a wearing time.
const month = life(30, { rhr: 64, steps: 4000, sleep: 7 });
Object.values(month).slice(20).forEach((d, i) => { delete d.worn; d.steps = 10000; if (i > 6) { delete d.rhr; d.steps = 50; } });
check(near(fitnessAge(month, thirty, TODAY).parts.find((p) => p.key === 'steps').value, (19 * 4000 + 7 * 10000) / 26, 1), 'Steps count for all 30 days, not only the days with a loaded pulse');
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
check(days[today].vo2 === 41.5 && days[addDays(today, -3)].steps === 100 && days[addDays(today, -3)].worn === 1440, 'Cardio fitness, Google’s step totals and wearing time are stored');
check(days[today].until > Date.now() - 3 * M && days[today].until <= Date.now(), 'The time of the newest reading is kept');
// Days saved by the version before this one have no step totals yet.
const old = [5, 6].map((i) => days[addDays(today, -i)]);
for (const d of old) { delete d.steps; delete d.worn; }
calls.length = 0;
await sync(days, 187, () => {}, api, { fitness: false });
check(!old[0].steps && !calls.some((c) => c.type === 'daily-vo2-max'), 'The widget does not load what only the body age needs');
fitnessStatus = 403;
check((await sync(days, 187, () => {}, api)).join() === 'cardio fitness' && old.every((d) => d.steps === 100), 'Older days get their steps, and refused cardio fitness stops nothing');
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
  check(problems.length === 0 && calls.filter((c) => c.rolled && c.type === 'heart-rate').length === 1 && calls.some((c) => c.type === 'heart-rate' && c.filter) && JSON.stringify(slow[addDays(today, -3)]) === JSON.stringify(fast[addDays(today, -3)]), 'Without averages from Google, single readings give the same result');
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

  // A night without the band: Google then goes by the hours awake.
  const [awake, slept] = [structuredClone(fast), fast[addDays(today, -2)].rhr];
  fake.awake = [2, 6];
  await sync(awake, 187, () => {}, api);
  const compared = analyze(awake)[addDays(today, -2)].night.components;
  check(slept > 50 && awake[addDays(today, -2)].rhr === null && !compared.some((c) => c.signal === 'rhr') && fitnessAge(awake, { age: '30', sex: 'male' }).parts.find((p) => p.key === 'pulse').value < 60, 'A resting pulse without sleep is not compared with other nights');
  fake.awake = [];
  await sync(awake, 187, () => {}, api);
  check(awake[addDays(today, -2)].rhr === slept, 'Once the sleep has arrived, it counts again');

  // Google changes the sleep or resting pulse of a finished day: only the days it touches are worked out again.
  {
    const key = addDays(today, -6);
    const sorted = (d) => JSON.stringify(Object.entries(d).sort(([a], [b]) => (a < b ? -1 : 1)));
    const [right, loaded] = [sorted(fast[key]), () => [...new Set(calls.filter((c) => c.type === 'heart-rate').map((c) => dayKey(Date.parse(c.rolled?.startTime ?? c.filter.match(/"([^"]+)"/)[1]))))].filter((k) => k < addDays(today, -1)).sort()];
    const changed = async (change) => { const d = structuredClone(fast); change(d); calls.length = 0; await sync(d, 187, () => {}, api); return [sorted(d[key]) === right, loaded().join()]; };
    const slept = await changed((d) => { d[key].sleeps[0].end += 3 * H; d[key].rest = d[key].rest.slice(12); });
    check(slept[0] && slept[1] === `${addDays(key, -1)},${key}`, 'When Google corrects a sleep later, the days on both sides of it are worked out again');
    const pulse = await changed((d) => { d[key].rhr += 9; d[key].rest = []; });
    check(pulse[0] && pulse[1] === key, 'When it corrects a resting pulse, that day is');
    check((await changed(() => {}))[1] === '', 'When nothing changed, finished days are not loaded again');
  }

  // Steps that a phone or band sends late still reach days that were finished long ago.
  calls.length = 0;
  fake.totals = 9000;
  await sync(fast, 187, () => {}, api);
  const asked = calls.filter((c) => c.type === 'steps' && c.rolled);
  const at = ({ date: d }) => dayStart(`${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`);
  check([0, 1, 3, 12, 25].every((i) => fast[addDays(today, -i)].steps === 9000) && !calls.some((c) => c.type === 'heart-rate' && Date.parse(c.rolled?.startTime) < dayStart(addDays(today, -1))), 'Steps that arrive late are taken over on every day, without loading its pulse again');
  check(asked.length === 1 && at(asked[0].rolled.start) === dayStart(addDays(today, -89)) && at(asked[0].rolled.end) === dayStart(addDays(today, 1)), 'One request asks for the 90 days that Google allows');
  check(fitnessAge(fast, { age: '30', sex: 'male' }).parts.find((p) => p.key === 'steps').value === 9000, 'They count in the fitness age right away');
  fake.totals = null;
  const minutes = {};
  check((await sync(minutes, 187, () => {}, api)).length === 0 && minutes[day3].steps === 80, 'Without totals from Google, the minutes are added up');
  fake.totals = 100;

  // The band was not synced for days, then sends everything at once.
  fake.away = 4;
  const gap = {};
  await sync(gap, 187, () => {}, api);
  const [lost, before] = [addDays(today, -2), addDays(today, -5)];
  check(!gap[lost].worn && !gap[lost].final && gap[before].final, 'Days whose data is still in the band stay open');
  calls.length = 0;
  await sync(gap, 187, () => {}, api, { heartDays: 8 });
  check(calls.filter((c) => c.type === 'steps' && !c.rolled).length === 3, 'Until something arrives, only today, yesterday and the last day with data are asked for');
  fake.away = 0;
  await sync(gap, 187, () => {}, api, { heartDays: 8 });
  check(gap[lost].worn > 1000 && gap[addDays(today, -3)].worn > 1000 && gap[lost].final, 'When the band has synced, those days are filled in');

  // Tennis three days ago from 15:00 to 16:40, logged by Google or not.
  const [tennis, quiet] = [{ ago: 3, from: 15, to: 16 + 2 / 3 }, fast[day3].rest];
  const play = async (match, days = {}, options = {}) => { fake.match = match; calls.length = 0; await sync(days, 187, () => {}, api, options); return days; };
  const [with_, without] = [await play({ ...tennis, logged: true }), await play({ ...tennis, logged: false })];
  check(with_[day3].workouts[0].name === 'Tennis' && with_[day3].workouts[0].load > 80 && with_[day3].sport[0].name === 'Tennis' && with_[day3].sport.length === 1 && without[day3].workouts.length === 0 && without[day3].sport.length === 1, 'A logged match is kept with its name and load, a missed one is found');
  check(JSON.stringify(with_[day3].rest) === JSON.stringify(without[day3].rest) && without[day3].rest.length < quiet.length && Math.max(...without[day3].rest.map((w) => w.bpm)) <= 78, 'Both give the same quarter hours, none of them raised by the match');
  const [scoreWith, scoreNever] = [without, fast].map((d) => analyze(d)[day3].daytime);
  check(near(scoreWith.score, scoreNever.score, 6) && !scoreWith.episodes.length, `The day scores as without the match (${scoreWith.score.toFixed(0)} and ${scoreNever.score.toFixed(0)})`);
  await play({ ...tennis, logged: true }, without);
  check(without[day3].sport[0].name === 'Tennis' && calls.filter((c) => c.type === 'steps' && !c.rolled).length === 3, 'A workout added later is picked up, and only that day is loaded again');
  await play(null, without);
  check(!without[day3].workouts.length && !without[day3].sport.length && without[day3].rest.length === quiet.length, 'A workout that was deleted counts no more');
  await play({ ago: 0, from: 0, to: 0.1, logged: true }, without, { nights: false, nightDays: 8, heartDays: 8 });
  check(calls.filter((c) => c.type === 'exercise').length === 1 && !calls.some((c) => c.type === 'sleep'), 'Workouts are asked for at every check, not just once a day');
  fake.match = null;
  fake.nap = 4;
  const napped = await play(null);
  check(napped[addDays(today, -4)].hrv === fast[addDays(today, -4)].hrv && napped[addDays(today, -4)].sleeps.length === 2, 'HRV during a nap does not mix with that of the night');
  fake.nap = null;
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

// Bedtimes, drinks and big days
{
  const H = 3_600_000;
  const day = (n) => addDays('2026-03-20', n);
  const night = (n, from, to, asleep = (to - from) * 54) => ({ date: day(n), sleeps: [{ start: dayStart(day(n)) + from * H, end: dayStart(day(n)) + to * H, asleep, main: true }] });
  const made = (froms) => Object.fromEntries(froms.map((from, n) => [day(n), night(n, from, 7)]));
  const close = (a, b) => Math.abs(a - b) < 0.02;
  const usual = bedtimes(made([-1, -0.5, 0.25, -0.75, -0.5, 1, -0.5]), day(6));
  check(close(usual.bed, -0.5) && close(usual.rise, 7) && usual.nights.map((n) => n.off).join() === '-30,0,45,-15,0,90,0' && usual.onTime === 5, 'The usual bedtime is right around midnight, and 30 minutes either way are on time');
  check(bedtimes(made([-1, -1, -1, -1]), day(3)) === null && bedtimes({}, day(0)) === null, 'There is no usual bedtime before the fifth night');
  const abroad = { sleeps: [{ start: Date.UTC(2026, 2, 21, 22, 30), end: Date.UTC(2026, 2, 22, 6), asleep: 420, main: true, zone: [60, 60] }] };
  check(close(bedAndRise(abroad).bed, -0.5) && close(bedAndRise(abroad).rise, 7), 'A bedtime is the time on the clock where the user was');
  check(bedAndRise({ sleeps: [{ start: 0, end: 2 * H, asleep: 110, main: true }] }) === null && bedAndRise({}) === null, 'A nap is no bedtime');
  const part = (from, to, main) => ({ start: dayStart(day(1)) + from * H, end: dayStart(day(1)) + to * H, asleep: (to - from) * 55, main });
  const whole = { date: day(1), sleeps: [part(-1, 8, true)] };
  const split = { date: day(1), sleeps: [part(-1, 2.5, false), part(3.7, 8, true)] };
  check(close(bedAndRise(split).bed, -1) && close(bedAndRise(split).rise, 8), 'A night that Google splits in two is one night');
  const nap = { date: day(1), sleeps: [part(-1, 7, true), part(8.5, 9.5, false), part(15, 16, false)] };
  check(close(bedAndRise(nap).rise, 7), 'A nap after getting up does not belong to the night');
  const before = { date: day(0), rhr: 55, workouts: [], sleeps: [{ start: dayStart(day(0)) - H, end: dayStart(day(0)) + 7 * H, asleep: 440, main: true }] };
  const [pulse, sat] = [[], [[dayStart(day(0)) + 8 * H, dayStart(day(1)) + 8 * H]]];
  for (let t = dayStart(day(0)) + 7 * H; t < dayStart(day(1)) + 8 * H; t += 60_000) pulse.push([t, 70]);
  const both = [whole, split].map((next) => JSON.stringify([readDay(before, next, pulse, [[dayStart(day(0)) + 9 * H, 50]], 190, sat), sitting(before, next, sat, [])]));
  check(both[0] === both[1], 'No part of a split night counts as sitting still in the evening');
  const days = made([-1, -1, -1]);
  const drink = (n, h, what, amount = 1) => ({ id: n * 100 + h, t: dayStart(day(n)) + h * H, what, amount });
  const ref = caffeineOf({});
  const bedAt = 24 + bedAndRise(days[day(1)]).bed;
  const isLate = (...cups) => drankBefore(days, cups.map(([before, mg]) => drink(0, bedAt - before, 'caffeine', mg)), day(1)).caffeine.length > 0;
  check(!isLate([8.9, 107]) && isLate([8.7, 107]) && !isLate([13.3, 217.5]) && isLate([13.1, 217.5]), 'Caffeine counts as late from 8.8 hours before bed for 107 mg and from 13.2 for 217.5 mg, as studied');
  check(!isLate([10, 100]) && isLate([10, 100], [10.5, 100]) && hoursBefore(20, 0, ref) === 0 && hoursBefore(50, ref.limit, ref) === Infinity && hoursBefore(100, 10, ref) > hoursBefore(100, 0, ref), 'Several cups add up');
  check(Math.abs(hoursBefore(107, 0, ref) - 8.8) < 0.02 && Math.abs(hoursBefore(217.5, 0, ref) - 13.2) < 0.02 && Math.abs(ref.half - 4.3) < 0.01, 'The typical body gives back both limits the studies measured, 8.8 h for 107 mg and 13.2 for 217.5');
  // Watson 1980, worked out by hand: 2.447 − 0.09156 × 30 + 0.1074 × 175 + 0.3362 × 70
  check(Math.abs(bodyWater(TYPICAL) - 42.03) < 0.01 && bodyWater({ ...TYPICAL, sex: 'female' }) < bodyWater(TYPICAL) && Math.abs(bodyWater({ ...TYPICAL, sex: '' }) - (bodyWater(TYPICAL) + bodyWater({ ...TYPICAL, sex: 'female' })) / 2) < 1e-9, 'Body water follows height, weight, age and sex');
  const half = (body) => caffeineOf(body).half;
  // Seng 2009 measured 3.0 ± 0.7 h in smokers, Patwardhan 1980 a longer half-life on the pill.
  check(Math.abs(half({ ...TYPICAL, habit: 'smoke' }) - 3.0) < 0.7 && half({ ...TYPICAL, habit: 'pill' }) > ref.half * 1.3 && half({ ...TYPICAL, weight: 110, height: 175 }) < ref.half && half({ ...TYPICAL, weight: 50, height: 175 }) > ref.half, 'Smoking, hormones and a bigger body each move the speed the way the studies found');
  check(!caffeineOf({ age: 20, sex: 'male', height: 175 }).own && !caffeineOf({ age: 20, height: 400, weight: 70 }).own && caffeineOf({ age: 20, height: 175, weight: 70 }).own
    && [{}, { age: '', height: '', weight: '' }, { age: 'x', height: null, weight: 0 }, { height: 999, weight: 999, age: 999 }].every((odd) => Math.abs(caffeineOf(odd).half - ref.half) < 1e-9), 'Without a height and weight, or with an impossible one, the typical adult is used');
  const sizes = [[18, 150, 45], [18, 195, 110], [75, 150, 45], [75, 195, 110], [40, 170, 70]].flatMap(([age, height, weight]) => ['male', 'female'].map((sex) => half({ age, sex, height, weight })));
  check(Math.min(...sizes) > 3 && Math.max(...sizes) < 5.5, `Body size alone moves the half-life only a little: ${Math.min(...sizes).toFixed(1)} to ${Math.max(...sizes).toFixed(1)} h`);
  check(caffeineOf({ age: 20, sex: 'male', height: 175, weight: 65 }).limit < ref.limit && caffeineOf({ age: 20, sex: 'male', height: 195, weight: 110 }).limit > ref.limit, 'A bigger body may hold more caffeine at bedtime, since it is spread wider');
  check(drankBefore(days, [drink(0, 21, 'alcohol', 2), drink(1, 21, 'alcohol')], day(1)).alcohol.length === 1, 'Alcohol belongs to the night after it');
  check(JSON.stringify([asDrink({ id: 1, t: 2, what: 'strong' }), asDrink({ id: 1, t: 2, what: 'coffee' }), asDrink({ id: 1, t: 2, what: 'alcohol' })].map((d) => [d.what, d.amount])) === '[["caffeine",200],["caffeine",100],["alcohol",1]]' && asDrink({ id: 1, t: 2, what: 'x' }) === null, 'Drinks logged before there were amounts stay');
  const late = { [day(0)]: night(0, -1, 7), [day(1)]: night(1, 2, 9) };
  check(drankBefore(late, [{ id: 1, t: dayStart(day(1)) + H, what: 'alcohol' }], day(1)).alcohol.length === 1, 'A drink after midnight belongs to the night that follows');
  check(effectOf('alcohol', days, analyze(days), []) === null && effectOf('alcohol', days, analyze(days), [drink(0, 21, 'alcohol')]).parts.length === 0, 'A few nights say nothing about a drink');
  const plans = [{ date: day(9), kind: 'exam' }, { date: day(5), kind: 'match' }];
  check(nextPlan(plans, day(1)).kind === 'match' && nextPlan(plans, day(6)).kind === 'exam' && nextPlan(plans, day(10)) === null && nextPlan([plans[0]], day(1)) === null, 'The next big day counts from a week before');
  const week = made(Array(8).fill(-1));
  const [match, exam] = ['match', 'exam'].map((kind) => weekBefore(week, { date: day(9), kind }, day(7), 24));
  check(match.goal === 540 && exam.goal === 480 && match.nights.length === 5 && match.average === 432 && close(match.bed, 7 - 9 / 0.9), 'The week before a match has the goal of 9 hours, others 8, with the bedtime for it');
}

// Long sleep: a single night, a habit, and what was owed before.
{
  const last = '2026-07-15';
  const of = (hours, age = '20') => longSleep(Object.fromEntries(hours.map((h, i) => { const date = addDays(last, i - hours.length + 1); return [date, { date, sleeps: h ? [].concat(h).map((x) => ({ asleep: x * 60 })) : [] }]; })), last, age);
  const ten = (h, n = 10) => Array(n).fill(h);
  check(of([...ten(8), 9]) === null && of([...ten(8), 0]) === null && of([]) === null && of(ten(9)) === null, 'Up to 9 hours, or without a night, nothing is said about long sleep');
  const once = of([...ten(7), 10]);
  check(once.slept === 600 && !once.often && once.average === Math.round(4800 / 11) && once.nights === 11, 'One night over 9 hours is long, but no habit');
  check(of([...ten(8), [8, 1.5]]).slept === 570, 'Naps count');
  const often = of([...ten(9.5), 8]);
  check(often.often && often.slept === 480 && often.average === Math.round((95 + 8) * 60 / 11) && often.nights === 11, 'An average over 9 hours is a habit, also after a normal night');
  check(!of(ten(9.5, 6)).often && of(ten(9.5, 7)).often && !of([...ten(12, 20), ...ten(8, 13), 9.5]).often, 'It needs 7 nights, and only the last 14 count');
  check(of([...ten(8), 9.5], '16') === null && of([...ten(8), 8.5], '70').longest === 480, 'What is long follows the age');
}

// Naps. All on a day in summer, far from a change of the clocks.
{
  const key = '2026-07-15';
  const t = (h) => dayStart(key) + h * 3_600_000;
  const night = (asleep, end = 8, start = 0) => ({ start: t(start), end: t(end), asleep, main: true });
  const at = (h, sleeps, plans = [], age = '20') => napPlan({ [key]: { date: key, sleeps } }, plans, t(h), age);
  const match = [{ date: key, kind: 'match' }];
  const hours = (n) => [n.status, (n.from - t(0)) / 3_600_000, (n.to - t(0)) / 3_600_000, n.minutes.join('-')].join(' ');
  check(at(9, [night(450)]).status === 'none' && at(9, [night(420)]).status === 'none' && hours(at(9, [night(419)])) === 'open 13 16 10-20', 'A nap is suggested after less than 7 hours of sleep');
  check(at(9, [night(430)], [], '16').status === 'open' && at(9, [night(430)], [], '70').status === 'none', 'What counts as a short night follows the age');
  check(hours(at(9, [night(480)], match)) === 'open 13 16 30-60' && at(9, [night(480)], [{ date: key, kind: 'exam' }]).status === 'none' && at(9, [night(480)], [{ date: '2026-07-16', kind: 'match' }]).status === 'none', 'On the day of a match it is longer, on other days nothing changes');
  check(hours(at(14.5, [night(300)])) === 'open 14.5 16 10-20' && at(15.8, [night(300)]).status === 'open' && at(15.9, [night(300)]).status === 'late' && at(15.6, [night(300)], match).status === 'late' && at(25, [night(300)]).status === 'late', 'It has to be over by 16:00');
  check(hours(at(12, [night(300, 11, 5)])) === 'open 15 16 10-20' && at(13, [night(300, 12.5, 6)]).status === 'late', 'Whoever gets up late waits four hours');
  const taken = at(15, [night(300), { start: t(13.5), end: t(14), asleep: 26.4, main: false }], match);
  check(taken.status === 'taken' && taken.minutes === 26 && taken.start === t(13.5) && at(15, [night(300), { start: t(-3), end: t(-2.5), asleep: 26, main: false }]).status === 'open', 'A nap that was taken is not suggested again, one of the evening before does not count');
  check(at(9, []) === null && napPlan({}, match, t(9), '20') === null, 'Without a night, nothing is said about naps');
}

// Scores that are remembered: the same as working out every day again, whatever changed.
{
  const { days } = demoData();
  const keys = Object.keys(days).sort();
  const mix = { day: 0.4, signals: { hrv: 0.5, rhr: 0.2, sleep: 0.1, resp: 0.1, temp: 0.1 } };
  const remembered = scorer();
  const same = (age, weights) => JSON.stringify(remembered(days, age, weights)) === JSON.stringify(analyze(days, age, weights));
  const first = same('20', null) && remembered(days, '20', null);
  const again = remembered(days, '20', null) === first;
  const steps = [
    () => { days[keys.at(-1)].rest.pop(); },
    () => { days[keys.at(-1)].rest[3].bpm += 9; },
    () => { days[keys.at(-3)].sleeps[0].asleep -= 90; },
    () => { days[keys[8]].rest = days[keys[8]].rest.slice(5); },
    () => { delete days[keys[0]]; },
    () => { delete days[keys.at(-2)]; },
    () => { days[addDays(keys.at(-1), 1)] = structuredClone(days[keys.at(-3)]); days[addDays(keys.at(-1), 1)].date = addDays(keys.at(-1), 1); },
  ];
  check(first && again && steps.every((change) => { change(); return same('20', null); }) && same('45', null) && same('45', mix) && same('20', null), 'Remembered scores are the same as new ones, after every kind of change');
  const before = remembered(days, '20', null);
  days[keys.at(-1)].rest[0].bpm += 5;
  const after = remembered(days, '20', null);
  check(Object.keys(after).every((key) => (after[key] === before[key]) === (key < keys.at(-1))), 'Only the days from the change on are worked out again');
}

console.log(failures ? `\n${failures} FAILED` : '\nALL TESTS PASSED');
process.exit(failures ? 1 : 0);
