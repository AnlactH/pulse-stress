// Stress scoring. A direct port of Core/Metrics/StressEngine.swift and
// Core/Models/StressCheckIn.swift: keep the constants the same in both.
// Every score is 0-100, where 50 is the user's own normal.

const MIN = 60_000;
export const WINDOW = 15 * MIN;
export const HIGH = 85;
export const MIN_BASELINE = 5;
const SLOPE = 1.1;
const BASELINE_NIGHTS = 30;
const BASELINE_DAYS = 14;
const MIN_SAMPLES = 4;
const MIN_EPISODE_WINDOWS = 3;
const MIN_DAY_WINDOWS = 8;
const SLOTS = 96;
const SLOT_REACH = 6;
const MIN_SLOT_WINDOWS = 20;
const MOVING_STEPS = 10;
const SETTLE_MOVE = 5;
const SETTLE_WORKOUT = 60 * MIN;
const SETTLE_SLEEP = 30 * MIN;
const EXERCISE_FRACTION = 0.5;

export const SIGNALS = {
  hrv: { weight: 0.4, minSD: 0.05, direction: -1, log: true },
  rhr: { weight: 0.25, minSD: 1, direction: 1 },
  sleep: { weight: 0.2, minSD: 5, direction: -1 },
  resp: { weight: 0.1, minSD: 0.3, direction: 1 },
  temp: { weight: 0.05, minSD: 0.2, direction: 1 },
};

// MARK: Dates (local time)

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const dayStart = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};
export const addDays = (key, n) => {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n));
};

// MARK: Statistics

export const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
export const sd = (v) => {
  if (v.length < 2) return 0;
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
};
export const percentile = (v, p) => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const pos = p * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] * (1 - (pos - lo)) + s[hi] * (pos - lo);
};
export const scoreOf = (z) => 100 / (1 + Math.exp(-SLOPE * z));
/** Goes by the rounded score, so that the level always fits the number on the screen. */
export const levelOf = (score) => {
  const shown = Math.round(score);
  return shown >= HIGH ? 'high' : shown >= 65 ? 'raised' : shown >= 35 ? 'usual' : 'low';
};

// MARK: Raw samples, all as [milliseconds, value]

export function minuteMeans(samples) {
  const buckets = new Map();
  for (const [t, v] of samples) {
    const m = Math.floor(t / MIN);
    const b = buckets.get(m) ?? [0, 0];
    buckets.set(m, [b[0] + v, b[1] + 1]);
  }
  return [...buckets].map(([m, [sum, n]]) => [m * MIN, sum / n]).sort((a, b) => a[0] - b[0]);
}

/** Smooths single impossible one-minute jumps. */
export function smoothed(minutes) {
  const out = [...minutes];
  for (let i = 1; i < out.length - 1; i++) {
    const before = out[i][1] - out[i - 1][1];
    const after = out[i][1] - out[i + 1][1];
    if (Math.abs(before) > 40 && Math.abs(after) > 40 && before * after > 0) {
      out[i] = [out[i][0], (out[i - 1][1] + out[i + 1][1]) / 2];
    }
  }
  return out;
}

export const heartMinutes = (samples) => smoothed(minuteMeans(samples));

export const mainSleep = (day) => {
  const all = day?.sleeps ?? [];
  return all.find((s) => s.main) ?? [...all].sort((a, b) => b.asleep - a.asleep)[0] ?? null;
};

/**
 * Median heart rate for each quarter hour the user was awake and at rest.
 * @returns {{start:number, slot:number, bpm:number}[]}
 */
export function restWindows(day, nextDay, heart, steps, maxHR) {
  const start = dayStart(day.date);
  const end = dayStart(addDays(day.date, 1));
  const main = mainSleep(day);
  const nextMain = mainSleep(nextDay);
  const from = main ? main.end + SETTLE_SLEEP : start + 9 * 60 * MIN;
  const to = nextMain ? Math.min(nextMain.start, end) : start + 22 * 60 * MIN;
  if (from >= to) return [];

  const excluded = [
    ...(day.sleeps ?? []).filter((s) => s !== main).map((s) => [s.start, s.end + SETTLE_SLEEP]),
    ...(day.workouts ?? []).map((w) => [w.start, w.end + SETTLE_WORKOUT]),
  ];
  const perMinute = new Map();
  for (const [t, n] of steps) {
    const m = Math.floor(t / MIN);
    perMinute.set(m, (perMinute.get(m) ?? 0) + n);
  }
  const moving = new Set();
  for (const [m, n] of perMinute) {
    if (n >= MOVING_STEPS) for (let i = 0; i <= SETTLE_MOVE; i++) moving.add(m + i);
  }
  const resting = day.rhr ?? 62;
  const exerciseHR = resting + EXERCISE_FRACTION * Math.max(0, maxHR - resting);

  const bins = new Map();
  for (const [t, bpm] of heart) {
    if (t < from || t >= to || bpm >= exerciseHR || moving.has(Math.floor(t / MIN))) continue;
    if (excluded.some(([a, b]) => t >= a && t < b)) continue;
    const bin = Math.floor(t / WINDOW);
    if (!bins.has(bin)) bins.set(bin, []);
    bins.get(bin).push(bpm);
  }
  return [...bins]
    .filter(([, v]) => v.length >= MIN_SAMPLES)
    .sort((a, b) => a[0] - b[0])
    .map(([bin, v]) => ({
      start: bin * WINDOW,
      slot: Math.min(Math.max(Math.floor((bin * WINDOW - start) / WINDOW), 0), SLOTS - 1),
      bpm: percentile(v, 0.5),
    }));
}

/**
 * Hours of sleep the National Sleep Foundation recommends at an age, from and to
 * (Hirshkowitz 2015). Without an age, those for adults. The Swift app uses 7.6 h for everyone.
 */
export function sleepRange(age) {
  const years = age >= 1 && age <= 110 ? Number(age) : 30;
  return years < 14 ? [9, 11] : years < 18 ? [8, 10] : years < 65 ? [7, 9] : [7, 8];
}
/** The middle of that range, in minutes. */
export const sleepNeed = (age) => mean(sleepRange(age)) * 60;

const asleep = (day) => (day?.sleeps ?? []).reduce((a, s) => a + s.asleep, 0);
const DEBT_NIGHTS = 14;

/** The nights with a reading among the last 14, as {date, slept, missing} in minutes. Extra sleep is a negative `missing`. */
export function debtNights(days, key, age) {
  const need = sleepNeed(age);
  return Array.from({ length: DEBT_NIGHTS }, (_, i) => addDays(key, i - DEBT_NIGHTS + 1))
    .map((date) => ({ date, slept: Math.round(asleep(days[date])) }))
    .filter((n) => n.slept > 0)
    .map((n) => ({ ...n, missing: need - n.slept }));
}
/** What these nights add up to. More sleep than needed is no debt. */
export const debtOf = (nights) => Math.max(nights.reduce((a, n) => a + n.missing, 0), 0);

/**
 * Sleep need and sleep debt, in minutes, for each night with sleep.
 * @returns day key -> {base, extra, share, debt}. `base` is the need at this age and `extra`
 *   30% of the debt from before, of which 5 h count. `share` is the sleep as a percentage of both.
 */
export function sleepBalance(days, age) {
  const base = sleepNeed(age);
  const result = {};
  for (const key of Object.keys(days).sort()) {
    const nights = debtNights(days, key, age);
    if (nights.at(-1)?.date !== key) continue;
    const extra = Math.min(debtOf(nights.slice(0, -1)), 300) * 0.3;
    result[key] = { base, extra, share: Math.min(100, (nights.at(-1).slept / (base + extra)) * 100), debt: debtOf(nights) };
  }
  return result;
}
/** Sleep as a percentage of need. */
export const sleepPerformance = (days, age) => Object.fromEntries(Object.entries(sleepBalance(days, age)).map(([key, s]) => [key, s.share]));

// MARK: Analysis

/**
 * @param days day key -> {date, hrv, rhr, resp, temp, sleeps, workouts, rest, restStatus}
 * @param mix optional personal weights from personal.mjs: {day, signals}. Without it
 *   the scores are those of the Swift app, apart from the sleep need.
 */
export function analyze(days, performance = sleepPerformance(days), mix = null) {
  const keys = Object.keys(days).sort();
  const result = {};
  keys.forEach((key, i) => {
    const earlier = keys.slice(0, i);
    const night = nightScore(days[key], earlier.map((k) => days[k]), performance, mix);
    const daytime = daytimeScore(days[key], earlier.map((k) => days[k].rest).filter(Boolean));
    const share = mix?.day ?? 0.5;
    const score = night.score != null && daytime.score != null
      ? share * daytime.score + (1 - share) * night.score
      : night.score ?? daytime.score;
    result[key] = { date: key, night, daytime, score };
  });
  return result;
}

function nightScore(today, history, performance, mix) {
  const weight = (signal) => mix?.signals[signal] ?? SIGNALS[signal].weight;
  const read = (signal, day) => {
    const v = signal === 'sleep' ? performance[day.date] : day[signal];
    return v == null || (signal === 'hrv' && v <= 0) ? null : v;
  };
  const components = [];
  let nights = 0;
  for (const [signal, s] of Object.entries(SIGNALS)) {
    const scale = s.log ? Math.log : (x) => x;
    const past = history.map((d) => read(signal, d)).filter((v) => v != null).slice(-BASELINE_NIGHTS).map(scale);
    if (signal === 'hrv' || signal === 'rhr') nights = Math.max(nights, past.length);
    const value = read(signal, today);
    if (value == null || past.length < MIN_BASELINE) continue;
    const m = mean(past);
    const z = (scale(value) - m) / Math.max(sd(past), s.minSD);
    components.push({ signal, value, typical: s.log ? Math.exp(m) : m, score: scoreOf(z * s.direction) });
  }
  // Sleep, breathing and temperature alone say too little about stress.
  if (!components.some((c) => c.signal === 'hrv' || c.signal === 'rhr')) {
    return { score: null, components, nights };
  }
  const total = components.reduce((a, c) => a + weight(c.signal), 0);
  const sum = components.reduce((a, c) => a + c.score * weight(c.signal), 0);
  return { score: sum / total, components, nights };
}

/** A night signal as people read it. Sleep comes in hours. */
export function nightValue(day, signal) {
  const v = signal === 'sleep' ? (day?.sleeps ?? []).reduce((a, s) => a + s.asleep, 0) / 60 : day?.[signal];
  return v > 0 ? v : null;
}

/** What one signal was in a night, what is usual, and its stress score. */
export function nightReading(days, key, signal, components = []) {
  const part = components.find((c) => c.signal === signal) ?? null;
  let usual = part?.typical ?? null;
  // Sleep is scored as a share of what was needed, but hours say more.
  if (part && signal === 'sleep') {
    usual = mean(Object.keys(days).filter((k) => k < key).sort().map((k) => nightValue(days[k], signal)).filter((v) => v != null).slice(-BASELINE_NIGHTS));
  }
  return { value: nightValue(days[key], signal), usual, score: part?.score ?? null, part };
}

function daytimeScore(day, earlier) {
  const empty = (status, extra = {}) => ({ status, score: null, windows: [], episodes: [], typical: null, ...extra });
  if (!day.rest) return empty(day.restStatus ?? 'noHeartRate');

  const base = earlier.filter((r) => r.length >= MIN_DAY_WINDOWS).slice(-BASELINE_DAYS);
  if (base.length < MIN_BASELINE) return empty('calibrating', { days: base.length });

  const pooled = base.flat();
  const typical = percentile(pooled.map((w) => w.bpm), 0.5);
  const bySlot = Array.from({ length: SLOTS }, (_, slot) => {
    const near = pooled.filter((w) => Math.abs(w.slot - slot) <= SLOT_REACH).map((w) => w.bpm);
    return near.length >= MIN_SLOT_WINDOWS ? percentile(near, 0.5) : typical;
  });
  const deviation = (w) => w.bpm - bySlot[w.slot];
  const deviations = pooled.map(deviation);
  const spread = Math.max((percentile(deviations, 0.75) - percentile(deviations, 0.25)) / 1.349, 3);
  const windows = day.rest.map((w) => ({ ...w, score: scoreOf(deviation(w) / spread) }));

  // The whole day is compared with the same hours of earlier days.
  let score = null;
  if (day.rest.length >= MIN_DAY_WINDOWS) {
    const lastSlot = Math.max(...day.rest.map((w) => w.slot));
    const means = base
      .map((r) => r.filter((w) => w.slot <= lastSlot))
      .filter((r) => r.length >= MIN_DAY_WINDOWS)
      .map((r) => mean(r.map(deviation)));
    if (means.length >= MIN_BASELINE) {
      score = scoreOf((mean(day.rest.map(deviation)) - mean(means)) / Math.max(sd(means), 2));
    }
  }
  return { status: score == null ? 'tooLittleRest' : 'ready', score, windows, episodes: episodesIn(windows), typical };
}

/** Runs of at least 45 minutes at a high level. */
function episodesIn(windows) {
  const out = [];
  let run = [];
  const close = () => {
    if (run.length >= MIN_EPISODE_WINDOWS) {
      out.push({ start: run[0].start, end: run.at(-1).start + WINDOW, bpm: mean(run.map((w) => w.bpm)) });
    }
    run = [];
  };
  for (const w of windows) {
    if (w.score < HIGH) { close(); continue; }
    if (run.length && w.start > run.at(-1).start + WINDOW) close();
    run.push(w);
  }
  close();
  return out;
}

// MARK: Check-ins, {t, level 1-5, score}

export function measuredAt(t, results) {
  const windows = results[dayKey(t)]?.daytime.windows ?? [];
  const near = windows.filter((w) => w.start + WINDOW > t - 45 * MIN && w.start < t + 15 * MIN);
  return near.length ? mean(near.map((w) => w.score)) : null;
}

export function agreement(checkIns) {
  const pick = (test) => checkIns.filter((c) => test(c.level) && c.score != null).map((c) => c.score);
  const stressed = pick((l) => l >= 4);
  const calm = pick((l) => l <= 2);
  if (stressed.length < 5 || calm.length < 5) return null;
  const error = Math.sqrt(sd(stressed) ** 2 / stressed.length + sd(calm) ** 2 / calm.length);
  return {
    stressed: mean(stressed),
    calm: mean(calm),
    matches: mean(stressed) - mean(calm) > 2 * Math.max(error, 0.001),
  };
}
