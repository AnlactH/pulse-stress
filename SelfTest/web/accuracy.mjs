// How accurate are the scores? Invented people whose stress is known go through the real
// scoring. Every run draws the same people, so a change here comes from a changed formula.
// Run: node SelfTest/web/accuracy.mjs
import { HOUR, WINDOW, addDays, analyze, dayStart, mean, sleepPerformance } from '../../web/engine.mjs';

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
    swing: { hrv: 0.18 * own(), rhr: 1.7 * own(), resp: 0.7 * own(), temp: 0.3 * own(), sleep: 45 * own(), day: 2.2 * own() },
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
  return analyze(days, sleepPerformance(days), null, date)[date];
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
    share(all.flatMap((r) => r.night.components.filter((c) => c.signal !== 'sleep').map((c) => c.score)), high),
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
check(told > 0.92 && share(stressed, (v) => v >= 64.5) > 90, `A clearly stressful day scores higher than an ordinary one ${show(100 * told)} of the time`);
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
    const [truth, taken, left] = [clean, strained(true), strained(false)].map((days) => analyze(days, sleepPerformance(days), null, date)[date].night.score);
    off.taken.push(taken - truth);
    off.left.push(left - truth);
  }
  return [mean(off.left), mean(off.taken)];
};
const [[, nothing], [before, after]] = [errors(0), errors(0.8)];
check(Math.abs(nothing) < 2.5 && before > 6 && Math.abs(after) < before / 2, `A night after hard exercise scores ${after.toFixed(1)} points too high instead of ${before.toFixed(1)}, and ${nothing.toFixed(1)} if exercise does nothing to someone's nights`);

console.log(failures ? `\n${failures} FAILED` : '\nACCURATE ENOUGH');
process.exit(failures ? 1 : 0);
