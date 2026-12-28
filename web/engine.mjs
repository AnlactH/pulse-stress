// Stress scoring for the web tracker and the widget. It began as a port of
// Core/Metrics/StressEngine.swift, which still has the first version of the formulas.
//
// Each reading becomes a distance from the user's own normal, counted in usual swings (z).
// Distances are added up by weight and only then turned into a score from 0 to 100, where
// 50 is normal. So a score is equally rare for one reading, a night, a day and the total.
// What is within one usual swing is called normal, which are the scores from 26 to 74.
// SelfTest/web/accuracy.mjs measures how well that works on people whose stress is known.

const MIN = 60_000;
export const HOUR = 60 * MIN;
export const WINDOW = 15 * MIN;
export const HIGH = 85;
const RAISED = 75; // one usual swing above the normal
const LOW = 25; // and one below
export const MIN_BASELINE = 5;
const SLOPE = 1.1;
const BASELINE_NIGHTS = 30;
const BASELINE_DAYS = 14;
const OLDER = 60; // how many nights or days before those count as well, see normal()
const TRUST = 6; // at first a typical swing counts as much as this many own nights, see swing()
export const OWN = 30; // nights or days after which only the own ones count
const LINK = 0.3; // how much the readings rise and fall together, see combine()
const MIN_SAMPLES = 4;
const MIN_DAY_WINDOWS = 8;
export const FULL_DAY = 24; // quarter hours at rest from which on the day has its full weight
const DAY_SWING = 2.5; // typical swing of the average pulse at rest from day to day, in bpm
const HELD_SWING = 0.7; // the same for the level held for 45 minutes, in z
const RARE = 1.9; // swings above the mean that only about 5% of days reach, as measured in accuracy.mjs
const SLOT_REACH = 6;
const MIN_SLOT_WINDOWS = 20;
const MOVING_STEPS = 10;
const SETTLE_MOVE = 5;
const SETTLE_SIT = 2 * MIN;
const SETTLE_WORKOUT = 30 * MIN; // at least, but no longer than the exercise itself
const LONGEST_RECOVERY = 5 * HOUR; // after the hardest exercise, see recovery()
const RECOVERED = 4; // bpm above the usual of the day
const SETTLE_SLEEP = 30 * MIN;
const NEW_DAY = 4 * HOUR; // someone still awake before this time is in the day before
const EXERCISE = 0.5; // share of the way from the resting to the highest pulse that only exercise reaches
const EFFORT = 0.4; // the same while moving. Moderate exercise starts here
const SHORTEST_EXERCISE = 10 * MIN;
const BREAK = 10 * MIN; // between two sets or games
const STRAIN_BELIEF = 4; // how much proof strainOf() asks for
const MOST_STRAIN = 1; // swings, so that tense match days can't hide behind it
const HARD = 100; // load of about 80 minutes of tennis, see loadOf()
const RESTING = 62; // bpm, until the own one is known
const SICK = 1; // swings, see looksSick()
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * `typical` is how much a person's nights usually swing, `least` the smallest swing that is believed.
 * Measured: HRV 5.4% of its logarithm, so about 0.2, in a short part of the night (Bellenger 2022).
 * Resting pulse 3 bpm between the highest and lowest day of a week (Quer 2020), and it comes in
 * whole beats, so one more must not count. Breathing 4.7 to 5% (Natarajan 2021). Skin temperature
 * 0.34 °C with a sensor on the skin, which includes differences between people (Zhu 2021). In a
 * Fitbit Air the sensor sits inside the case, so the room moves it more, which is an estimate.
 * Sleep 1.26 h from night to night (Knutson 2007).
 * `sport` marks what exercise the day before can change, `room` what the bedroom changes as well.
 */
export const SIGNALS = {
  hrv: { weight: 0.4, typical: 0.18, least: 0.05, direction: -1, log: true, sport: true },
  rhr: { weight: 0.25, typical: 1.7, least: 1.2, direction: 1, sport: true },
  sleep: { weight: 0.2, typical: 1.2, least: 0.6, direction: -1 },
  resp: { weight: 0.1, typical: 0.7, least: 0.3, direction: 1 },
  temp: { weight: 0.05, typical: 0.4, least: 0.3, direction: 1, sport: true, room: true },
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
/** The day that is still going on at a time. It lasts past midnight, until 4:00 at most. */
export const wakingDay = (t) => dayKey(t - NEW_DAY);
/** The day a moment belongs to. Days go from waking up to falling asleep. */
export function dayOf(t, days) {
  const key = dayKey(t);
  const night = mainSleep(days[key]);
  return !night ? wakingDay(t) : t < night.start ? addDays(key, -1) : key;
}

// MARK: Statistics

export const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
export const sd = (v) => {
  if (v.length < 2) return 0;
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
};
export const percentile = (v, p) => {
  if (!v.length) return null;
  const s = Float64Array.from(v).sort(); // much faster than sorting a list
  const pos = p * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] * (1 - (pos - lo)) + s[hi] * (pos - lo);
};
export const scoreOf = (z) => 100 / (1 + Math.exp(-SLOPE * z));

/** How much the own nights or days say about the usual swing, from 0 to 1. The rest is what is typical for people. */
export const ownShare = (n) => (n < 2 ? 0 : (n - 1) / (n - 1 + TRUST * Math.max(1 - n / OWN, 0)));

/**
 * How far the next value usually is from the mean of `values`. A few nights say little about
 * that, so at first it leans on what is typical for people. That fades out over the first 30.
 */
export function swing(values, typical) {
  const n = values.length;
  const own = ownShare(n);
  return Math.sqrt((own * sd(values) ** 2 + (1 - own) * typical ** 2) * (1 + 1 / n));
}

/**
 * The normal level: the mean of the last `count` values. When there are older ones, up to
 * halfway to the mean of those, so that stress that lasts for weeks doesn't become normal.
 */
export function normal(values, count) {
  const recent = mean(values.slice(-count));
  const older = values.slice(-count - OLDER, -count);
  return recent + 0.5 * Math.min(older.length / (OLDER / 2), 1) * (mean(older) - recent);
}

/**
 * The normal level of what the bedroom changes: the middle value, as Google does it. One cold night
 * hardly moves it, and it follows when the heating comes on, as that is no stress that lasts.
 */
const normalInRoom = (values, count) => percentile(values.slice(-count), 0.5);

/** The usual swing of a weighted sum of distances, each with a usual swing of 1. */
export function swingOfSum(weights) {
  const sum = weights.reduce((a, w) => a + w, 0);
  const squares = weights.reduce((a, w) => a + w * w, 0);
  return Math.sqrt(squares + LINK * (sum * sum - squares));
}
/** Adds up distances: [[z, weight], ...]. The result is a distance as well, with a usual swing of 1. */
export const combine = (parts) => parts.reduce((a, [z, w]) => a + z * w, 0) / swingOfSum(parts.map(([, w]) => w));

/** Goes by the rounded score, so that the level always fits the number on the screen. */
export const levelOf = (score) => {
  const shown = Math.round(score);
  return shown >= HIGH ? 'high' : shown >= RAISED ? 'raised' : shown > LOW ? 'usual' : 'low';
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

/**
 * The night before a day. Google ends a sleep when someone is awake for more than an hour, so the parts
 * around the main one belong to it, if the time awake was at most two hours and shorter than the part.
 */
export const mainSleep = (day) => {
  const all = day?.sleeps ?? [];
  let night = all.find((s) => s.main) ?? [...all].sort((a, b) => b.asleep - a.asleep)[0] ?? null;
  const belongs = (s) => {
    const gap = s.end <= night.start ? night.start - s.end : s.start - night.end;
    return gap >= 0 && gap <= 2 * HOUR && gap < s.end - s.start;
  };
  for (let part = night && all.find(belongs); part; part = all.find(belongs)) {
    const [first, last] = part.start < night.start ? [part, night] : [night, part];
    night = { start: first.start, end: last.end, asleep: first.asleep + last.asleep, main: true, ...(first.zone && last.zone && { zone: [first.zone[0], last.zone[1]] }) };
  }
  return night;
};
/** The sleeps of a day that are not part of the night. */
const naps = (day, night) => (day.sleeps ?? []).filter((s) => s.start < night.start || s.end > night.end);

/** How far the pulse is on its way from resting to the highest, from 0 to 1. */
const effort = (bpm, resting, maxHR) => clamp((bpm - resting) / Math.max(maxHR - resting, 1), 0, 1);
/** How much exercise asks of the body: its minutes, where a high pulse counts far more (Banister's training impulse). */
export const loadOf = (minutes, bpm, resting, maxHR) => { const x = effort(bpm, resting ?? RESTING, maxHR); return Math.round(minutes * x * 0.64 * Math.exp(1.92 * x)); };
/**
 * The longest that a raised pulse still counts as recovery. A walk is over quickly, a long match
 * is not. It is never shorter than the exercise, as a loose band can read too low.
 */
const recovery = (x) => (x.load == null ? 3 * HOUR : Math.min(Math.max(SETTLE_WORKOUT + x.load * 1.5 * MIN, x.end - x.start), LONGEST_RECOVERY));

/**
 * All exercise of a waking day: what Google logged, and what it missed. That is at least ten
 * minutes with a pulse that takes moderate exercise while moving, or hard exercise in any case.
 * Sitting with a high pulse stays what it is, a sign of stress.
 * @returns {{start:number, end:number, name:string|null, load:number|null}[]}
 */
function exercise(day, nextDay, minutes, stepsAt, maxHR, still) {
  const from = mainSleep(day)?.end ?? dayStart(day.date);
  const to = mainSleep(nextDay)?.start ?? dayStart(addDays(day.date, 1));
  const resting = day.rhr ?? RESTING;
  const bpmAt = new Map(minutes.map(([t, bpm]) => [Math.floor(t / MIN), bpm]));
  const known = Math.max(0, ...still.map(([, b]) => b));
  const around = (map, m) => [-2, -1, 0, 1, 2].map((i) => map.get(m + i)).filter((v) => v != null);
  const found = [];
  for (const [t, bpm] of minutes) {
    if (t < from || t >= to || effort(bpm, resting, maxHR) < EFFORT / 2) continue;
    const m = Math.floor(t / MIN);
    const x = effort(mean(around(bpmAt, m)), resting, maxHR);
    if (x < EFFORT) continue;
    const moving = around(stepsAt, m).reduce((a, n) => a + n, 0) >= 2 * MOVING_STEPS || (t < known && !still.some(([a, b]) => t >= a && t < b));
    if (x < EXERCISE && !moving) continue;
    const last = found.at(-1);
    if (last && t - last.end <= BREAK) { last.end = t + MIN; last.minutes++; } else found.push({ start: t, end: t + MIN, minutes: 1, name: null });
  }
  const logged = [...(day.workouts ?? []), ...(nextDay?.workouts ?? [])].filter((w) => w.end > from && w.start < to);
  const all = [...logged, ...found.filter((x) => x.end - x.start >= SHORTEST_EXERCISE && x.minutes * MIN * 2 >= x.end - x.start)].sort((a, b) => a.start - b.start);
  const out = [];
  for (const { start, end, name = null } of all) {
    const last = out.at(-1);
    if (last && start - last.end <= BREAK && !(name && last.name && name !== last.name)) { last.end = Math.max(last.end, end); last.name ??= name; } else out.push({ start, end, name });
  }
  return out.map((x) => {
    const during = minutes.filter(([t]) => t >= x.start && t < x.end).map(([, bpm]) => bpm);
    return { ...x, load: during.length ? loadOf((x.end - x.start) / MIN, mean(during), resting, maxHR) : null };
  });
}

/**
 * A waking day, from waking up to falling asleep: the exercise in it, and the median heart rate
 * of each quarter hour at rest. A `slot` counts the quarter hours since midnight, so after the
 * next one it goes on from 96. `heart` and `steps` have to reach until then.
 * @param still when the user did not move, as [from, to]. It leaves out what takes few steps
 *   but raises the pulse, such as cooking. Without it only steps count.
 * @returns {{rest: {start:number, slot:number, bpm:number}[], sport: {start:number, end:number, until:number, name:string|null, load:number|null}[]}}
 *   `until` is when the pulse had settled.
 */
export function readDay(day, nextDay, heart, steps, maxHR, still = []) {
  const start = dayStart(day.date);
  const main = mainSleep(day);
  const nextMain = mainSleep(nextDay);
  const from = main ? main.end + SETTLE_SLEEP : start + 9 * HOUR;
  const to = nextMain ? nextMain.start : start + 22 * HOUR;
  if (from >= to) return { rest: [], sport: [] };

  const perMinute = new Map();
  for (const [t, n] of steps) {
    const m = Math.floor(t / MIN);
    perMinute.set(m, (perMinute.get(m) ?? 0) + n);
  }
  const sport = exercise(day, nextDay, heart, perMinute, maxHR, still);
  const excluded = [
    ...(main ? naps(day, main) : []).map((s) => [s.start, s.end + SETTLE_SLEEP]),
    ...sport.map((x) => [x.start, x.end + Math.min(SETTLE_WORKOUT, x.end - x.start)]),
  ];
  const moving = new Set();
  for (const [m, n] of perMinute) {
    if (n >= MOVING_STEPS) for (let i = 0; i <= SETTLE_MOVE; i++) moving.add(m + i);
  }
  const quiet = heart.filter(([t, bpm]) => t >= from && t < to && effort(bpm, day.rhr ?? RESTING, maxHR) < EXERCISE && !moving.has(Math.floor(t / MIN))
    && !excluded.some(([a, b]) => t >= a && t < b));
  const quarters = (minutes) => {
    const bins = new Map();
    for (const [t, bpm] of minutes) {
      const bin = Math.floor(t / WINDOW);
      if (!bins.has(bin)) bins.set(bin, []);
      bins.get(bin).push(bpm);
    }
    return [...bins]
      .filter(([, v]) => v.length >= MIN_SAMPLES)
      .sort((a, b) => a[0] - b[0])
      .map(([bin, v]) => ({
        start: bin * WINDOW,
        slot: Math.max(Math.floor((bin * WINDOW - start) / WINDOW), 0),
        bpm: percentile(v, 0.5),
      }));
  };
  const all = quarters(quiet);
  // A time of sitting may only arrive when it is over, so nothing is known after the last one.
  const known = Math.max(0, ...still.map(([, b]) => b));
  const seated = quarters(quiet.filter(([t]) => t >= known || still.some(([a, b]) => t >= a + SETTLE_SIT && t < b)));
  // If they cover very little of the quiet time, something is missing.
  return settled(seated.length * 4 >= all.length ? seated : all, sport);
}

/** Minutes awake without moving, or null if they are not known. `still` as above. */
export function sitting(day, nextDay, still, sport = []) {
  const main = mainSleep(day);
  if (!main || !still.length) return null;
  const to = mainSleep(nextDay)?.start ?? dayStart(addDays(day.date, 1));
  const shared = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
  const other = [...naps(day, main), ...sport]; // resting between two sets is no sitting
  return Math.round(still.reduce((sum, [a, b]) => {
    const [x, y] = [Math.max(a, main.end), Math.min(b, to)];
    return y > x ? sum + y - x - other.reduce((n, s) => n + shared(x, y, s.start, s.end), 0) : sum;
  }, 0) / MIN);
}

/**
 * Leaves out the time after exercise until the pulse is back to the usual of the day for two
 * quarter hours, which takes longer after a hard one. See recovery() for when it counts again.
 */
function settled(windows, sport) {
  const after = (w, x) => w.start >= x.start && w.start < x.end + recovery(x);
  const quiet = windows.filter((w) => !sport.some((x) => after(w, x))).map((w) => w.bpm);
  // Without an hour to compare with, an hour of rest has to do.
  const calm = quiet.length >= 4 ? percentile(quiet, 0.5) + RECOVERED : null;
  const done = sport.map((x) => {
    const rest = windows.filter((w) => after(w, x));
    const back = rest.find((w, i) => (calm == null ? w.start >= x.end + HOUR : Math.max(w.bpm, rest[i + 1]?.bpm ?? 0) <= calm));
    return { ...x, until: back?.start ?? x.end + recovery(x) };
  });
  return { rest: windows.filter((w) => !done.some((x) => w.start >= x.start && w.start < x.until)), sport: done };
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

/** The sleep debt after each night with sleep: day key -> minutes. */
export function sleepDebts(days, age) {
  const result = {};
  for (const key of Object.keys(days).sort()) {
    const nights = debtNights(days, key, age);
    if (nights.at(-1)?.date === key) result[key] = debtOf(nights);
  }
  return result;
}

// MARK: Analysis

/**
 * @param days day key -> {date, hrv, rhr, resp, temp, sleeps, workouts, sport, rest, restStatus}
 * @param age sleep beyond what is recommended at this age adds nothing
 * @param mix optional personal weights from personal.mjs: {day, signals}
 * @param from leaves out the days before this one, which takes less time
 * @returns day key -> {date, night, daytime, share, z, score}. `share` is the weight of the day.
 */
export function analyze(days, age = '', mix = null, from = '') {
  const keys = Object.keys(days).sort();
  const result = {};
  const loads = Object.fromEntries(keys.map((k) => [k, Math.min(loadOn(days[addDays(k, -1)]) / HARD, 1.5)]));
  keys.forEach((key, i) => {
    if (key < from) return;
    const earlier = keys.slice(0, i).map((k) => days[k]);
    const night = nightScore(days[key], earlier, sleepRange(age)[1], mix, loads);
    const daytime = daytimeScore(days[key], earlier.map((d) => d.rest).filter(Boolean));
    // A morning says little about the whole day, so the day's weight grows with the time measured.
    const share = (mix?.day ?? 0.5) * Math.min((days[key].rest?.length ?? 0) / FULL_DAY, 1);
    const z = night.z != null && daytime.z != null ? combine([[daytime.z, share], [night.z, 1 - share]]) : night.z ?? daytime.z;
    result[key] = { date: key, night, daytime, share, z, score: z == null ? null : scoreOf(z), sport: days[key].sport ?? [] };
  });
  return result;
}

/** How much exercise there was on a day. Before the heart rate was looked at, by what Google logged. */
const loadOn = (day) => (day?.sport ?? day?.workouts ?? []).reduce((a, x) => a + (x.load ?? 0), 0);

/**
 * How much a hard day of exercise strains the pulse, HRV or skin temperature of the night after, in usual swings.
 * It only goes by the own nights: [[exercise, distance], ...]. The fewer there are after
 * exercise, the closer it stays to 0 (Bayesian ridge regression). It never counts as calming.
 */
export function strainOf(nights) {
  const [mx, my] = [mean(nights.map(([x]) => x)), mean(nights.map(([, y]) => y))];
  const both = nights.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0);
  const spread = nights.reduce((a, [x]) => a + (x - mx) ** 2, 0);
  return clamp(both / (spread + STRAIN_BELIEF), 0, MOST_STRAIN);
}

function nightScore(today, history, longest, mix, loads) {
  const read = (signal, day) => {
    const v = nightValue(day, signal);
    return signal === 'sleep' && v != null ? Math.min(v, longest) : v;
  };
  const components = [];
  let nights = 0;
  for (const [signal, s] of Object.entries(SIGNALS)) {
    const scale = s.log ? Math.log : (x) => x;
    const nightsKnown = history.filter((d) => read(signal, d) != null);
    let past = nightsKnown.map((d) => scale(read(signal, d)));
    if (signal === 'hrv' || signal === 'rhr') nights = Math.max(nights, Math.min(past.length, BASELINE_NIGHTS));
    const value = read(signal, today);
    if (value == null || past.length < MIN_BASELINE) continue;
    // What exercise does to this person's nights is taken out of each of them, so only the rest counts.
    let strain = 0;
    if (s.sport) {
      const recent = nightsKnown.slice(-BASELINE_NIGHTS - OLDER).map((d, i, list) => [loads[d.date], past[past.length - list.length + i]]);
      const unit = Math.max(swing(past.slice(-BASELINE_NIGHTS), s.typical), s.least) * s.direction;
      strain = strainOf(recent.map(([x, v]) => [x, v / unit])) * unit;
      past = past.map((v, i) => v - strain * loads[nightsKnown[i].date]);
    }
    const taken = strain * loads[today.date];
    const typical = (s.room ? normalInRoom : normal)(past, BASELINE_NIGHTS) + taken;
    const usual = Math.max(swing(past.slice(-BASELINE_NIGHTS), s.typical), s.least);
    const z = (s.direction * (scale(value) - typical)) / usual;
    components.push({ signal, value, typical: s.log ? Math.exp(typical) : typical, z, score: scoreOf(z), sport: Math.abs(taken) > 0.1 * usual });
  }
  // Sleep, breathing and temperature alone say too little about stress.
  if (!components.some((c) => c.signal === 'hrv' || c.signal === 'rhr')) {
    return { z: null, score: null, sick: false, components, nights };
  }
  const z = combine(components.map((c) => [c.z, mix?.signals[c.signal] ?? SIGNALS[c.signal].weight]));
  return { z, score: scoreOf(z), sick: looksSick(components), components, nights };
}

/**
 * Whether skin temperature, breathing and resting pulse were all up by a usual swing, which fits
 * an illness better than stress. On ordinary nights that happens once in 60 at most.
 */
const looksSick = (components) => ['temp', 'resp', 'rhr'].every((signal) => components.find((c) => c.signal === signal)?.z >= SICK);

/** A night signal as people read it. Sleep comes in hours. */
export function nightValue(day, signal) {
  const v = signal === 'sleep' ? (day?.sleeps ?? []).reduce((a, s) => a + s.asleep, 0) / 60 : day?.[signal];
  return v > 0 ? v : null;
}

/** What one signal was in a night, what is usual, and its stress score. */
export function nightReading(days, key, signal, components = []) {
  const part = components.find((c) => c.signal === signal) ?? null;
  return { value: nightValue(days[key], signal), usual: part?.typical ?? null, score: part?.score ?? null, part };
}

function daytimeScore(day, earlier) {
  const empty = (status, extra = {}) => ({ status, z: null, score: null, windows: [], episodes: [], typical: null, ...extra });
  if (!day.rest) return empty(day.restStatus ?? 'noHeartRate');

  const usable = earlier.filter((r) => r.length >= MIN_DAY_WINDOWS);
  const base = usable.slice(-BASELINE_DAYS);
  if (base.length < MIN_BASELINE) return empty('calibrating', { days: base.length });

  const pooled = base.flat();
  const typical = percentile(pooled.map((w) => w.bpm), 0.5);
  const bySlot = [];
  for (const w of pooled) (bySlot[w.slot] ??= []).push(w.bpm);
  const known = [];
  /** The usual pulse at a time of day. Where there is little to go by, it looks further around. */
  const usual = (slot) => (known[slot] ??= around(slot));
  const around = (slot) => {
    for (const reach of [SLOT_REACH, 2 * SLOT_REACH, 4 * SLOT_REACH]) {
      const near = bySlot.slice(Math.max(0, slot - reach), slot + reach + 1).flat();
      if (near.length >= MIN_SLOT_WINDOWS) return percentile(near, 0.5);
    }
    return typical;
  };
  const deviation = (w) => w.bpm - usual(w.slot);
  /** How far whole days were from that on average, up to a time of day. */
  const levels = (until) => usable.slice(-BASELINE_DAYS - OLDER).map((r) => r.filter((w) => w.slot <= until))
    .map((r) => (r.length >= MIN_DAY_WINDOWS ? mean(r.map(deviation)) : null));
  const last = Math.max(0, ...day.rest.map((w) => w.slot));
  const recent = (list) => list.slice(-BASELINE_DAYS).filter((v) => v != null);
  /** The normal level, see normal(). Days that were too short are left out. */
  const normalOf = (list) => { const now = recent(list); return normal([...list.slice(0, -BASELINE_DAYS).filter((v) => v != null), ...now], now.length); };

  const deviations = pooled.map(deviation);
  const spread = Math.max((percentile(deviations, 0.75) - percentile(deviations, 0.25)) / 1.349, 3) * Math.sqrt(1 + 1 / base.length);
  const whole = levels(Infinity);
  const drift = normalOf(whole) - mean(recent(whole)); // how much older days move the normal
  const rate = (w) => { const z = (deviation(w) - drift) / spread; return { ...w, z, score: scoreOf(z) }; };
  const windows = day.rest.map(rate);

  // The whole day is compared with the same hours of earlier days.
  let z = null;
  const same = levels(last);
  if (day.rest.length >= MIN_DAY_WINDOWS && recent(same).length >= MIN_BASELINE) {
    z = (mean(day.rest.map(deviation)) - normalOf(same)) / Math.max(swing(same.filter((v) => v != null).slice(-OWN), DAY_SWING), 2);
  }
  const episodes = episodesIn(windows, rareLevel(usable.slice(-OWN).map((r) => held(r.map(rate)))));
  return { status: z == null ? 'tooLittleRest' : 'ready', z, score: z == null ? null : scoreOf(z), windows, episodes, typical };
}

/** The highest level that lasted for 45 minutes in a row, as z. */
function held(windows) {
  let best = null;
  for (let i = 2; i < windows.length; i++) {
    const three = windows.slice(i - 2, i + 1);
    if (three[2].start - three[0].start === 2 * WINDOW) best = Math.max(best ?? -Infinity, Math.min(...three.map((w) => w.z)));
  }
  return best;
}

/** The level that is held for 45 minutes on only about one day in 20, going by earlier days. */
function rareLevel(days) {
  const known = days.filter((v) => v != null);
  return known.length < MIN_BASELINE ? 2 : Math.min(mean(known) + RARE * swing(known, HELD_SWING), 3);
}

/** Stretches at a high level that got to `level` for at least 45 minutes. */
function episodesIn(windows, level) {
  const out = [];
  let run = [];
  const close = () => {
    if ((held(run) ?? -Infinity) >= level) {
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

/** What was measured around a moment, and the day it belongs to: {date, z, score} or null. */
export function momentAt(t, results) {
  // After midnight it can still be the day before.
  for (const date of [dayKey(t), addDays(dayKey(t), -1)]) {
    // During exercise and until the pulse has settled, nothing measured says how someone feels.
    if (results[date]?.sport?.some((x) => t >= x.start && t < x.until)) return null;
    const near = (results[date]?.daytime.windows ?? []).filter((w) => w.start + WINDOW > t - 45 * MIN && w.start < t + 15 * MIN);
    if (near.length) return { date, z: mean(near.map((w) => w.z)), score: mean(near.map((w) => w.score)) };
  }
  return null;
}
export const measuredAt = (t, results) => momentAt(t, results)?.score ?? null;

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
