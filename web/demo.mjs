// Invented data for looking around. It runs through the same scoring.
import { addDays, dayKey, dayStart, heartMinutes, restWindows } from './engine.mjs';

const M = 60_000;
const H = 60 * M;

export function demoData() {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const noise = (size) => (random() + random() + random() - 1.5) * size;
  const now = Date.now();
  const today = dayKey(now);
  const days = {};
  const raw = {};
  for (let i = 24; i >= 0; i--) {
    const key = addDays(today, -i);
    const start = dayStart(key);
    const tense = [0, 5, 6, 12].includes(i); // stressful days
    const wake = 7 + noise(0.4);
    const bed = -1.8 + noise(0.8);
    days[key] = {
      date: key,
      hrv: (tense ? 45 : 58) + noise(7),
      rhr: (tense ? 60 : 56) + noise(2),
      resp: 14.4 + noise(0.5),
      temp: 34.2 + noise(0.4),
      vo2: 44 + noise(0.6),
      sleeps: [{ start: start + bed * H, end: start + wake * H, asleep: (wake - bed) * 60 * (tense ? 0.72 : 0.93), main: true }],
      workouts: i % 3 === 1 ? [{ start: start + 18 * H, end: start + 18.75 * H }] : [],
    };
    const heart = [];
    const steps = [];
    let drift = 0;
    for (let m = 0; m < 1440 && start + m * M < now; m++) {
      const h = m / 60;
      const walking = (h > 8 && h < 8.4) || (h > 12.2 && h < 12.6) || (h > 17 && h < 17.4);
      const workout = days[key].workouts.length && h >= 18 && h < 18.75;
      const stress = tense && ((h > 10 && h < 11.4) || (h > 14.5 && h < 16)) ? 17 : 0;
      drift = drift * 0.98 + noise(1);
      const bpm = h < wake ? 57 : 69 + 4 * Math.sin((h - 9) / 4) + stress;
      heart.push([start + m * M, bpm + drift + noise(3) + (walking ? 28 : 0) + (workout ? 65 : 0)]);
      if (walking) steps.push([start + m * M, 90]);
    }
    raw[key] = { heart: heartMinutes(heart), steps };
    days[key].steps = Math.round(8200 + noise(2500));
    days[key].worn = heart.length;
  }
  for (const key of Object.keys(days)) {
    days[key].rest = restWindows(days[key], days[addDays(key, 1)], raw[key].heart, raw[key].steps, 187);
  }
  const checkIns = [];
  for (let i = 1; i <= 12; i++) {
    const tense = [5, 6, 12].includes(i);
    const start = dayStart(addDays(today, -i));
    checkIns.unshift({ t: start + 15.2 * H, level: tense ? 5 : 1 + (i % 2), score: null });
    if (tense) checkIns.unshift({ t: start + 10.9 * H, level: 4, score: null });
  }
  // Before noon there is little to see for today yet.
  return { clientId: '', age: '38', sex: '', adjust: true, days, checkIns: checkIns.sort((a, b) => a.t - b.t), syncedAt: null, show: new Date(now).getHours() < 13 ? addDays(today, -5) : today };
}
