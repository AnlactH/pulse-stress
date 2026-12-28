// How accurate are the scores? Invented people whose stress is known go through the real
// scoring. Every run draws the same people, so a change here comes from a changed formula.
// Run: node SelfTest/web/accuracy.mjs
import { HOUR, SIGNALS, WINDOW, addDays, analyze, dayStart, levelOf, mean, nightReading, percentile, readDay, sd, smoothed } from '../../web/engine.mjs';

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? '✓' : '✗'} ${name}`); if (!ok) failures++; };
const FIRST = '2026-01-05';

let seed = 20260105;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const bell = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());

/** People differ in their levels and in how much their nights and days swing. */
function person() {
  const own = () => Math.exp(bell() * 0.35);
  return {
    level: { hrv: 30 + random() * 50, rhr: 52 + random() * 16, resp: 12 + random() * 5, temp: 33 + random() * 2, sleep: 430 + random() * 60 },
    swing: { hrv: 0.18 * own(), rhr: 1.7 * own(), resp: 0.7 * own(), temp: 0.4 * own(), sleep: 75 * own(), day: 2.2 * own() },
  };
}
/** One day. `stress` moves every signal by that many of the person's own swings, in the direction of stress. */
function live(p, date, stress = 0) {
  const body = bell(); // what all signals of a day have in common
  const z = () => Math.sqrt(0.3) * body + Math.sqrt(0.7) * bell() + stress;
  const start = dayStart(date);
  const rest = [];
  const level = p.swing.day * (Math.sqrt(0.2) * body + Math.sqrt(0.8) * bell() + stress);
  let moment = bell() * 4; // the pulse also drifts within the day
  for (let slot = 30; slot < 90; slot++) {
    moment = moment * 0.8 + bell() * 2.4;
    if (random() > 0.35) rest.push({ start: start + slot * WINDOW, slot, bpm: 70 + 4 * Math.sin((slot - 30) / 14) + level + moment });
  }
  return {
    date, rest, workouts: [],
    hrv: p.level.hrv * Math.exp(-p.swing.hrv * z()), rhr: p.level.rhr + p.swing.rhr * z(), resp: p.level.resp + p.swing.resp * z(), temp: p.level.temp + p.swing.temp * z(),
    sleeps: [{ start: start - HOUR, end: start + 7 * HOUR, asleep: Math.round(p.level.sleep - p.swing.sleep * z()), main: true }],
  };
}
/** The score of the last of `count` days. `ill` is how many swings an illness adds to pulse, breathing and temperature. */
function last(count, stress = () => 0, ill = [0, 0, 0]) {
  const p = person();
  const days = Object.fromEntries(Array.from({ length: count }, (_, i) => [addDays(FIRST, i), live(p, addDays(FIRST, i), stress(i))]));
  const date = addDays(FIRST, count - 1);
  ['rhr', 'resp', 'temp'].forEach((signal, i) => { days[date][signal] += ill[i] * p.swing[signal]; });
  return analyze(days, '', null, date)[date];
}
const people = (n, make) => Array.from({ length: n }, make);
const share = (list, test) => (100 * list.filter(test).length) / list.length;
const high = (score) => Math.round(score) >= 85;
const inside = (v, from, to) => v >= from && v <= to;
const show = (...v) => v.map((x) => `${x.toFixed(1)}%`).join(', ');

// A bell curve is above 85 points 5.7% of the time. All scores should be, wherever they appear.
for (const [days, n] of [[5, 1500], [14, 500], [30, 400]]) {
  const all = people(n, () => last(days + 1));
  const parts = [
    share(all.flatMap((r) => r.night.components.map((c) => c.score)), high),
    share(all.map((r) => r.night.score), high), share(all.map((r) => r.daytime.score), high), share(all.map((r) => r.score), high),
  ];
  check(parts.every((v) => inside(v, 3, 11)), `Ordinary days after ${days} days: high for one reading, night, day, total ${show(...parts)}`);
  const alerts = share(all, (r) => r.daytime.episodes.length > 0);
  check(alerts < 10, `Ordinary days after ${days} days: unusually high for 45 minutes on ${show(alerts)}`);
  const sick = share(all, (r) => r.night.sick);
  check(sick < 4, `Ordinary nights after ${days} days: taken for an illness ${show(sick)}`);
}
const flu = share(people(400, () => last(31, () => 0, [3, 3, 2.5])), (r) => r.night.sick);
check(flu > 75, `Nights with a clear illness are recognized ${show(flu)} of the time`);
const ordinary = people(300, () => last(31).score);
const stressed = people(300, () => last(31, (i) => (i === 30 ? 2 : 0)).score);
const told = mean(stressed.map((a) => mean(ordinary.map((b) => (a > b ? 1 : a === b ? 0.5 : 0)))));
check(told > 0.92 && share(stressed, (v) => v >= 74.5) > 90, `A clearly stressful day scores higher than an ordinary one ${show(100 * told)} of the time`);
const lasting = [1, 14, 35, 90].map((n) => mean(people(120, () => last(45 + n, (i) => (i >= 45 ? 1.5 : 0)).score)));
check(lasting[0] > 80 && lasting[1] > 68 && lasting[2] > 62 && lasting[3] < 58, `Stress that lasts still shows after weeks: ${lasting.map(Math.round).join(', ')} on day 1, 14, 35 and 90`);

// Exercise three times a week raises the pulse and lowers HRV in the night after, by `effect` swings.
// How far is the score then from that of the same nights without exercise, and from the old way?
const errors = (effect) => {
  const off = { taken: [], left: [] };
  for (let n = 0; n < 120; n++) {
    const p = person();
    const clean = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [addDays(FIRST, i), { ...live(p, addDays(FIRST, i)), rest: [] }]));
    const played = (i) => [1, 3, 5].includes(i % 7);
    const strained = (known) => Object.fromEntries(Object.values(clean).map((d, i) => [d.date, {
      ...d, hrv: d.hrv * Math.exp(-p.swing.hrv * effect * played(i - 1)), rhr: d.rhr + p.swing.rhr * effect * played(i - 1), sport: known && played(i) ? [{ start: 0, end: 1, until: 1, load: 100 }] : [],
    }]));
    const date = addDays(FIRST, 44); // the night after exercise
    const [truth, taken, left] = [clean, strained(true), strained(false)].map((days) => analyze(days, '', null, date)[date].night.score);
    off.taken.push(taken - truth);
    off.left.push(left - truth);
  }
  return [mean(off.left), mean(off.taken)];
};
const [[, nothing], [before, after]] = [errors(0), errors(0.8)];
check(Math.abs(nothing) < 2.5 && before > 6 && Math.abs(after) < before / 2, `A night after hard exercise scores ${after.toFixed(1)} points too high instead of ${before.toFixed(1)}, and ${nothing.toFixed(1)} if exercise does nothing to someone's nights`);

// The people above follow the formula's own assumptions. These don't: HRV and pulse belong together far more than
// the rest, one day is like the one before, there are odd nights and long weekends, and values come rounded.
function uneven(count, stress = () => 0) {
  const own = () => Math.exp(bell() * 0.4);
  const level = { hrv: 25 + random() * 60, rhr: 50 + random() * 20, resp: 12 + random() * 6, temp: 33 + random() * 2, sleep: 390 + random() * 110 };
  const swing = { hrv: 0.16 * own(), rhr: 1.4 * own(), resp: 0.6 * own(), temp: 0.35 * own(), sleep: 60 * own(), day: 2.2 * own() };
  let slow = 0;
  return Object.fromEntries(Array.from({ length: count }, (_, i) => {
    slow = 0.35 * slow + 0.94 * bell();
    const body = (Math.sqrt(0.5) * bell() + Math.sqrt(0.15) * slow) / Math.sqrt(0.65);
    const odd = random() < 1 / 15 && i < count - 1 ? 1.5 + random() * 1.5 : 0;
    const z = (link) => link * body + Math.sqrt(1 - link * link) * bell() + stress(i);
    const date = addDays(FIRST, i);
    const start = dayStart(date);
    const [day, rest] = [swing.day * z(0.4), []];
    let moment = 0;
    for (let slot = 30; slot < 90; slot++) {
      moment = 0.8 * moment + 2.4 * bell();
      if (random() > 0.35) rest.push({ start: start + slot * WINDOW, slot, bpm: 72 + 4 * Math.sin((slot - 30) / 14) + day + moment });
    }
    const asleep = Math.round(level.sleep + (i % 7 > 4 ? 50 : 0) - swing.sleep * z(0.15));
    return [date, {
      date, rest, workouts: [], hrv: Math.round(level.hrv * Math.exp(-swing.hrv * (z(0.8) + odd))), rhr: Math.round(level.rhr + swing.rhr * (z(0.8) + odd)),
      resp: Math.round(5 * (level.resp + swing.resp * z(0.2))) / 5, temp: level.temp + swing.temp * z(0.1), sleeps: [{ start: start - HOUR, end: start + 7 * HOUR, asleep, main: true }],
    }];
  }));
}
{
  const above = (score) => score != null && Math.round(score) >= 75;
  const after = (n, stress) => people(220, () => {
    const days = uneven(n + 1, (i) => (i === n ? stress : 0));
    const date = addDays(FIRST, n);
    return { days, date, ...analyze(days, '', null, date)[date] };
  });
  const [few, many, tense] = [after(7, 0), after(45, 0), after(45, 1.5)];
  const said = [few, many].map((all) => [...Object.keys(SIGNALS).map((signal) => share(all.flatMap((r) => r.night.components.filter((c) => c.signal === signal)), (c) => above(c.score))),
    share(all, (r) => above(r.night.score)), share(all, (r) => above(r.daytime.score)), share(all, (r) => above(r.score))]);
  check(said.flat().every((v) => v < 22) && said.every((v) => v.at(-1) < 17), `Ordinary days of uneven people: raised or high for HRV, pulse, sleep, breathing, skin, night, day, total ${said.map((v) => show(...v)).join(' after 7 days, ')} after 45`);
  check(share(tense, (r) => above(r.score)) > 75, `Their stressful days are raised or high ${show(share(tense, (r) => above(r.score)))} of the time`);
  // The word next to two numbers has to fit them.
  const wrong = [...few, ...many, ...tense].flatMap((r) => Object.entries(SIGNALS).filter(([signal, { direction }]) => {
    const { value, usual, score } = nightReading(r.days, r.date, signal, r.night.components);
    const digits = signal === 'hrv' || signal === 'rhr' ? 0 : 1;
    return score != null && levelOf(score) !== 'usual' && !(direction * Math.sign(score - 50) * (value.toFixed(digits) - usual.toFixed(digits)) > 0);
  }));
  check(wrong.length === 0, `Whatever is called better or worse than usual also shows it in its numbers (${wrong.length} of ${(few.length + many.length + tense.length) * 5} don't)`);
  const fortnights = people(40, () => mean(Object.values(analyze(uneven(60), '', null, addDays(FIRST, 46))).map((r) => r.score)));
  check(sd(fortnights) < 8 && Math.abs(mean(fortnights) - 50) < 3, `The average of 14 ordinary days is ${mean(fortnights).toFixed(0)}, give or take ${sd(fortnights).toFixed(1)}`);
}

// The pulse at rest, on days by the minute whose true pulse while sitting is known. They have walks,
// chores without steps, a match, noise and 2% wrong readings.
{
  const MIN = 60_000;
  const errors = Array.from({ length: 60 }, (_, n) => {
    const date = addDays(FIRST, n);
    const start = dayStart(date);
    const [resting, match] = [52 + random() * 20, n % 2 === 0];
    const [heart, steps, seats, truth] = [[], [], [], []];
    let [mode, left, bpm, from] = ['sit', 30, resting + 12, 450];
    for (let m = 420; m < 1380; m++) {
      const sat = resting + 11 + 3 * Math.sin(((m / 60 - 9) / 14) * Math.PI);
      const play = match && m >= 1080 && m < 1155;
      if (--left < 0) {
        const last = mode;
        mode = last !== 'sit' ? 'sit' : random() < 0.7 ? 'walk' : 'chores';
        left = mode === 'sit' ? 25 + random() * 80 : 4 + random() * 20;
        if (last === 'sit') seats.push([start + from * MIN, start + m * MIN]);
        if (mode === 'sit') from = m;
      }
      const goal = play ? resting + 80 : sat + { sit: 0, walk: 30, chores: 15 }[mode];
      bpm += (goal - bpm) * (goal > bpm ? 0.5 : match && m >= 1155 && m < 1260 ? 0.05 : 0.35);
      heart.push([start + m * MIN, random() < 0.02 ? bpm + (random() < 0.5 ? 55 : -30) : bpm + 1.5 * bell()]);
      if (play || mode === 'walk') steps.push([start + m * MIN, 80 + random() * 30]);
      if (mode === 'sit' && !play && m > 450) truth.push(sat);
    }
    if (mode === 'sit') seats.push([start + from * MIN, start + 23 * HOUR]);
    const sleep = (at) => [{ start: at - HOUR, end: at + 7 * HOUR, asleep: 440, main: true }];
    const { rest } = readDay({ date, rhr: resting, workouts: [], sleeps: sleep(start) }, { date: addDays(date, 1), sleeps: sleep(dayStart(addDays(date, 1))) }, smoothed(heart), steps, 190, seats);
    return percentile(rest.map((w) => w.bpm), 0.5) - percentile(truth, 0.5);
  });
  const most = Math.max(...errors.map(Math.abs));
  check(most < 1.5 && Math.abs(mean(errors)) < 0.5, `The pulse while still is off by ${mean(errors).toFixed(1)} bpm on average and ${most.toFixed(1)} at most, also with matches and wrong readings`);
}

console.log(failures ? `\n${failures} FAILED` : '\nACCURATE ENOUGH');
process.exit(failures ? 1 : 0);
