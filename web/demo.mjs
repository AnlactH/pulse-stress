// Invented data for looking around. It runs through the same scoring.
import { HOUR as H, addDays, dayStart, heartMinutes, readDay, sitting, wakingDay } from './engine.mjs';

const M = 60_000;

export function demoData() {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const noise = (size) => (random() + random() + random() - 1.5) * size;
  const now = Date.now();
  const today = wakingDay(now);
  const days = {};
  const raw = {};
  for (let i = 24; i >= 0; i--) {
    const key = addDays(today, -i);
    const start = dayStart(key);
    const tense = [0, 5, 6, 12].includes(i); // stressful days
    const drank = [19, 17, 15, 14, 9].includes(i); // nights after alcohol
    const ill = i === 13; // one night with the signs of a cold
    const wake = 7 + noise(0.4);
    const bed = -1.8 + noise(0.8) + (i === 4 ? 2.9 : 0); // once after midnight
    days[key] = {
      date: key,
      hrv: (tense ? 45 : drank ? 50 : 58) + noise(9),
      rhr: (tense ? 60 : ill ? 58.5 : drank ? 58.5 : 56) + noise(2),
      resp: (ill ? 15.2 : 14.4) + noise(0.5),
      temp: (ill ? 34.8 : 34.2) + noise(0.4),
      vo2: 44 + noise(0.6),
      sleeps: [{ start: start + bed * H, end: start + wake * H, asleep: (wake - bed) * 60 * (tense ? 0.72 : 0.93), main: true }],
      workouts: i % 3 === 1 ? [{ start: start + 18 * H, end: start + 18.75 * H, name: 'Tennis', load: 60 }] : [],
    };
    const heart = [];
    const steps = [];
    let drift = 0;
    for (let m = 0; m < 1440 && start + m * M < now; m++) {
      const h = m / 60;
      const walking = (h > 8 && h < 8.4) || (h > 12.2 && h < 12.6) || (h > 17 && h < 17.4);
      const workout = days[key].workouts.length && h >= 18 && h < 18.75;
      const chores = (h > 12.6 && h < 13.4) || (h > 19 && h < 20.5); // few steps, but no sitting
      const stress = tense && ((h > 10 && h < 11.4) || (h > 14.5 && h < 16)) ? 17 : 0;
      drift = drift * 0.98 + noise(1);
      const bpm = h > bed && h < wake ? 57 : 69 + 4 * Math.sin((h - 9) / 4) + stress;
      heart.push([start + m * M, bpm + drift + noise(3) + (walking ? 28 : chores ? 12 : 0) + (workout ? 65 : 0)]);
      if (walking) steps.push([start + m * M, 90]);
    }
    const up = [[8, 8.4], [12.2, 13.4], [17, 17.4], [18, days[key].workouts.length ? 18.75 : 18], [19, 20.5], [28, 28]];
    const still = up.map(([to], n) => [n ? up[n - 1][1] : wake, to]).map((x) => x.map((h) => Math.min(start + h * H, now))).filter(([a, b]) => b > a);
    raw[key] = { heart: heartMinutes(heart), steps, still };
    days[key].steps = Math.round(8200 + noise(2500));
    days[key].worn = heart.length;
  }
  for (const key of Object.keys(days)) {
    const next = raw[addDays(key, 1)] ?? { heart: [], steps: [] };
    Object.assign(days[key], readDay(days[key], days[addDays(key, 1)], [...raw[key].heart, ...next.heart], [...raw[key].steps, ...next.steps], 187, raw[key].still));
    days[key].sat = sitting(days[key], days[addDays(key, 1)], raw[key].still, days[key].sport);
  }
  const checkIns = [];
  for (let i = 1; i <= 12; i++) {
    const tense = [5, 6, 12].includes(i);
    const start = dayStart(addDays(today, -i));
    const { hrv } = days[addDays(today, -i)];
    checkIns.unshift({ t: start + 15.2 * H, level: tense ? 5 : hrv < 56 ? 3 : hrv < 60 ? 2 : 1, score: null });
    if (tense) checkIns.unshift({ t: start + 10.9 * H, level: 4, score: null });
  }
  const at = (ago, h, what, amount, n) => ({ id: n + 1, t: dayStart(addDays(today, -ago)) + h * H, what, amount });
  const drinks = [[20, 20, 'alcohol', 2], [18, 21, 'alcohol', 1], [16, 20.5, 'alcohol', 2], [15, 21, 'alcohol', 1], [10, 20, 'alcohol', 3], [13, 16, 'caffeine', 100], [7, 15.5, 'caffeine', 100], [1, 8.5, 'caffeine', 200], [1, 15, 'caffeine', 50]].map((d, n) => at(...d, n));
  // Two cups earlier on, so that there is caffeine in the body to show.
  for (const [ago, mg] of [[6.5, 100], [2.5, 75]]) drinks.push({ id: now - ago * H, t: now - ago * H, what: 'caffeine', amount: mg });
  // Before noon there is little to see for today yet.
  return { clientId: '', birthday: `${today.slice(0, 4) - 38}${today.slice(4, 8)}01`, age: '38', sex: '', adjust: true, days, checkIns: checkIns.sort((a, b) => a.t - b.t), drinks, plans: [{ date: addDays(today, 3), kind: 'match' }], syncedAt: null, show: new Date(now).getHours() < 13 ? addDays(today, -5) : today };
}
