// Bedtime, drinks and the nights before a big day. None of it changes the stress score.
// It only compares the user with their own nights, and says what studies found.

import { HOUR, addDays, dayOf, dayStart, debtNights, mainSleep, mean, nightValue, percentile, sleepNeed, sleepRange, wakingDay } from './engine.mjs';

const MIN = 60_000;
const middle = (values) => percentile(values, 0.5);

// MARK: Bedtime

export const ON_TIME = 30; // minutes around the usual bedtime that count as on time (Faust 2020)
export const FEWEST = 5; // nights until there is a usual
const USUAL = 30; // days that the usual bedtime looks back, so that it follows a new timetable
const SHORTEST_NIGHT = 3 * HOUR; // a nap on a day without a night is no bedtime

/** Hours on the clock where the user was. `zone` is minutes ahead of UTC, without it the phone's own. */
function clockAt(t, zone) {
  const d = new Date(t);
  return zone == null ? d.getHours() + d.getMinutes() / 60 : ((((t / MIN + zone) % 1440) + 1440) % 1440) / 60;
}

/** When the night before a day began and ended, in hours from midnight: 23:30 is -0.5. */
export function bedAndRise(day) {
  const night = mainSleep(day);
  if (!night || night.end - night.start < SHORTEST_NIGHT) return null;
  const rise = clockAt(night.end, night.zone?.[1]);
  const bed = clockAt(night.start, night.zone?.[0]);
  return { bed: bed + 24 * Math.round((rise - (night.end - night.start) / HOUR - bed) / 24), rise, still: night.asleep / ((night.end - night.start) / MIN) };
}

/**
 * How regular the bedtimes were. The usual one is the middle of the last 30 days up to `key`.
 * @returns {{bed, rise, still, nights: {date, bed, rise, off}[], onTime: number} | null} the usual clock times, the share of
 *   the time in bed asleep, and the nights of the last `count` days. `off` is in minutes, later is positive.
 */
export function rhythm(days, key, count = 14) {
  const known = Array.from({ length: USUAL }, (_, i) => addDays(key, i - USUAL + 1)).map((date) => ({ date, ...bedAndRise(days[date]) })).filter((n) => n.bed != null);
  if (known.length < FEWEST) return null;
  const [bed, rise, still] = ['bed', 'rise', 'still'].map((what) => middle(known.map((n) => n[what])));
  const nights = known.filter((n) => n.date > addDays(key, -count)).map((n) => ({ date: n.date, bed: n.bed, rise: n.rise, off: Math.round((n.bed - bed) * 60) }));
  return { bed, rise, still, nights, onTime: nights.filter((n) => Math.abs(n.off) <= ON_TIME).length };
}

// MARK: Drinks, {id, t, what, amount}

/** Amounts in mg of caffeine and in drinks. `usual` is offered first, one tap changes it by `step`. */
export const DRINKS = {
  caffeine: { name: 'Coffee / tea', usual: 100, step: 25, least: 25, most: 600 },
  alcohol: { name: 'Alcohol', usual: 1, step: 1, least: 1, most: 20 },
};
/** "150 mg", "2 drinks" */
export const amountOf = (what, amount) => (what === 'caffeine' ? `${amount} mg` : `${amount} ${amount === 1 ? 'drink' : 'drinks'}`);
/** A stored drink, or null if it is none. The first version only knew a coffee, a pre-workout and one drink. */
export function asDrink({ id, t, what, amount }) {
  const [kind, old] = what === 'coffee' ? ['caffeine', 100] : what === 'strong' ? ['caffeine', 200] : [what];
  if (!Object.hasOwn(DRINKS, kind)) return null;
  const { least, most, usual } = DRINKS[kind];
  return { id, t, what: kind, amount: amount == null ? (kind === what ? usual : old) : amount >= least && amount <= most ? Number(amount) : usual };
}
/** The amount offered: the one just chosen, or that of the last time. */
export const amountFor = (what, drinks, chosen) => chosen?.[what] ?? drinks.filter((d) => d.what === what).sort((a, b) => b.t - a.t)[0]?.amount ?? DRINKS[what].usual;

// MARK: How fast caffeine leaves one body

/** The adult the studies describe. The app falls back to it for anything the user has not entered. */
export const TYPICAL = { age: 30, sex: 'male', height: 175, weight: 70 };
/** What else slows caffeine down, each as its share of the usual speed (Tantcheva-Poór 1999). */
export const HABITS = { none: ['Nothing of these', 1], smoke: ['I smoke', 1.47], pill: ['Hormonal contraception', 0.72] };
const LIMITS = { age: [12, 110], height: [120, 230], weight: [25, 300] };
// Caffeine from coffee peaked after 42 min (Liguori 1997). This is the rate that peaks there.
const KA = 5; // per hour
// When does caffeine no longer shorten sleep? 107 mg from 8.8 hours before bed on, and 217.5 mg from 13.2
// (Gardiner 2023). Both leave the same amount at bedtime if half of it goes every 4.3 hours, which is what
// studies measure. So this one limit serves for any amount, and for several cups together.
const REF_HALF = (13.2 - 8.8) / Math.log2(217.5 / 107); // 4.3 hours
/** The share of an amount that is still in the body after some hours: it is taken up, then broken down. */
const share = (hours, half) => { const out = Math.LN2 / half; return hours <= 0 ? 0 : (KA / (KA - out)) * (Math.exp(-out * hours) - Math.exp(-KA * hours)); };
const REF_LEFT = 107 * share(8.8, REF_HALF); // mg, what both limits leave in the typical body

/** Litres of water in the body, which is where caffeine goes (Watson 1980). Without a sex, the middle of both. */
export function bodyWater({ age, sex, height, weight }) {
  const male = 2.447 - 0.09156 * age + 0.1074 * height + 0.3362 * weight;
  const female = 0.1069 * height + 0.2466 * weight - 2.097;
  return sex === 'male' ? male : sex === 'female' ? female : (male + female) / 2;
}
/** How fast a body breaks caffeine down, next to the typical adult's 1. */
function clearance({ sex, height, weight, habit }) {
  const bmi = (weight / (height / 100) ** 2) - TYPICAL.weight / (TYPICAL.height / 100) ** 2;
  return (weight / TYPICAL.weight) * 0.99 ** bmi * (sex === 'female' ? 0.9 : 1) * (HABITS[habit]?.[1] ?? 1);
}
const REF_WATER = bodyWater(TYPICAL);
const number = (v, [least, most]) => (v !== '' && v != null && Number(v) >= least && Number(v) <= most ? Number(v) : null);

/**
 * How one body handles caffeine. Only what the user entered is used; the rest is the typical adult.
 * @returns {{half, limit, water, own}} hours until half of it is gone, mg at bedtime that still shortens
 *   sleep, litres of body water, and whether a height and weight of their own went into it.
 */
export function caffeineOf(about = {}) {
  const own = Object.keys(LIMITS).every((k) => number(about[k], LIMITS[k]) != null);
  const body = { ...TYPICAL, ...Object.fromEntries(Object.entries(LIMITS).map(([k, range]) => [k, number(about[k], range) ?? TYPICAL[k]])) };
  if (about.sex) body.sex = about.sex;
  body.habit = about.habit;
  const water = bodyWater(body);
  return { half: Math.min(Math.max((REF_HALF * water) / REF_WATER / clearance(body), 2), 12), limit: (REF_LEFT * water) / REF_WATER, water, own };
}

/** What is left of some drinks at a later time, in mg. */
export const leftAt = (drinks, t, self) => drinks.filter((d) => d.what === 'caffeine' && d.t <= t).reduce((a, d) => a + d.amount * share((t - d.t) / HOUR, self.half), 0);
/** Less than in a cup of decaf or so. It is still counted, but a number for it would only creep towards zero for hours. */
export const TRACE = 5; // mg
/** The highest level from a time on, as {t, mg}. A cup that was just logged is still on its way into the body. */
export function highest(drinks, from, self) {
  let best = { t: from, mg: leftAt(drinks, from, self) };
  for (let t = from + MIN; t <= from + 1.5 * HOUR; t += MIN) { const mg = leftAt(drinks, t, self); if (mg > best.mg) best = { t, mg }; }
  return best;
}
/** How many hours before bed an amount has to be drunk, with `there` mg left of others by then. Infinity if those are too much already. */
export function hoursBefore(amount, there, self) {
  if (there >= self.limit) return Infinity;
  const over = (h) => amount * share(h, self.half) > self.limit - there;
  if (!over(peakAt(self.half))) return 0;
  let [low, high] = [peakAt(self.half), 48];
  for (let i = 0; i < 40; i++) { const mid = (low + high) / 2; if (over(mid)) low = mid; else high = mid; }
  return high;
}
const peakAt = (half) => Math.log(KA / (Math.LN2 / half)) / (KA - Math.LN2 / half);

export const WITH = 5; // nights after a drink
export const WITHOUT = 10; // and others that a comparison needs

/** What was logged on the day before a night: all alcohol, and caffeine that was too close to bed. */
export function drankBefore(days, drinks, key, about) {
  const self = caffeineOf(about);
  const bed = mainSleep(days[key])?.start;
  const noon = dayStart(key) - 12 * HOUR; // a waking day never starts or ends further away than this
  const all = drinks.filter((d) => Math.abs(d.t - noon) < 24 * HOUR && dayOf(d.t, days) === addDays(key, -1) && !(d.t >= bed));
  return {
    alcohol: all.filter((d) => d.what === 'alcohol'),
    caffeine: leftAt(all, bed, self) > self.limit ? all.filter((d) => d.what === 'caffeine') : [],
  };
}

/**
 * How much of `y` goes with the first column of `x`, with the other columns held the same, and whether that is
 * more than chance allows (least squares, each column first cleared of what the ones after it explain).
 * @param rows [{x: number[], y: number}]
 */
function shareOf(rows, limit) {
  const list = (k) => rows.map((r) => r.x[k]);
  const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  const clean = (v, others) => others.reduce((left, o) => { const by = dot(left, o) / dot(o, o); return left.map((a, i) => a - by * o[i]); }, v);
  const others = [rows.map(() => 1)];
  for (let k = rows[0].x.length - 1; k > 0; k--) {
    const raw = list(k);
    const own = clean(raw, others);
    if (dot(own, own) > 1e-6 * Math.max(dot(raw, raw), 1)) others.push(own); // otherwise the rest says it already
  }
  const x = clean(list(0), others);
  const y = clean(rows.map((r) => r.y), others);
  const spread = dot(x, x);
  const free = rows.length - others.length - 1;
  if (spread < 1 || free < FREE) return null; // drinks only came together with something else
  const by = dot(x, y) / spread;
  const error = Math.sqrt(y.reduce((a, v, i) => a + (v - by * x[i]) ** 2, 0) / free / spread);
  return { by, clear: Math.abs(by) > limit * (1 + (limit ** 2 + 1) / (4 * free) + (5 * limit ** 4 + 16 * limit ** 2 + 3) / (96 * free ** 2)) * error }; // Student's t
}
const FREE = 8; // nights beyond what the comparison itself uses up
const SURE = 2.81; // a difference that chance alone makes once in 200 comparisons

/**
 * What alcohol or late caffeine does to the user's nights. Nights count from the first one logged, as
 * nobody knows what was drunk before. They are compared within the same week, so that stressful
 * weeks don't get mixed in, and with the weekday, the bedtime and the exercise held the same.
 * @returns {{kind, after, other, amount, parts: {signal, by, clear}[]} | null} `by` in ms, bpm and hours, `amount` on average
 */
export function effectOf(kind, days, results, drinks, about) {
  const first = drinks.filter((d) => d.what === kind).map((d) => dayOf(d.t, days)).sort()[0];
  if (!first) return null;
  const nights = Object.keys(results).filter((k) => k > first && results[k].night.components.length).map((k) => ({ k, bed: bedAndRise(days[k])?.bed })).filter((n) => n.bed != null).map(({ k, bed }) => {
    const count = Math.round((dayStart(k) - dayStart(first)) / (24 * HOUR));
    const load = (days[addDays(k, -1)]?.sport ?? []).reduce((a, x) => a + (x.load ?? 0), 0) / 100;
    const amount = drankBefore(days, drinks, k, about)[kind].reduce((a, d) => a + d.amount, 0);
    return { parts: results[k].night.components, after: amount > 0, amount, bed, load, week: Math.floor((count - 1) / 7), weekday: new Date(dayStart(k)).getDay() };
  });
  const after = nights.filter((n) => n.after).length;
  const found = { kind, after, other: nights.length - after, amount: after ? nights.reduce((a, n) => a + n.amount, 0) / after : 0, parts: [] };
  if (after < WITH || found.other < WITHOUT) return found;
  const weeks = [...new Set(nights.map((n) => n.week))].slice(1);
  for (const signal of ['hrv', 'rhr', 'sleep']) {
    const read = nights.map((n) => ({ ...n, ...n.parts.find((c) => c.signal === signal) })).filter((n) => n.value != null);
    const drank = read.filter((n) => n.after).length;
    if (drank < WITH || read.length - drank < WITHOUT) continue;
    const told = shareOf(read.map((n) => ({
      // Going to bed later is part of what a drink does to the hours of sleep, but not of what it does to the pulse.
      x: [Number(n.after), signal === 'sleep' ? 0 : n.bed, n.load, ...[1, 2, 3, 4, 5, 6].map((d) => Number(n.weekday === d)), ...weeks.map((w) => Number(n.week === w))],
      y: signal === 'hrv' ? Math.log(n.value) : n.value,
    })), SURE);
    found.parts.push({ signal, clear: Boolean(told?.clear), by: !told ? 0 : signal === 'hrv' ? middle(read.map((n) => n.value)) * (Math.exp(told.by) - 1) : told.by });
  }
  return found;
}

// MARK: Big days, {date, kind}

export const PLANS = { match: 'Match', exam: 'Exam', interview: 'Interview', other: 'Big day' };
export const WEEK = 7; // nights before that count

/** The next big day within a week, seen from a day. */
export const nextPlan = (plans, key) => plans.filter((p) => p.date >= key && p.date <= addDays(key, WEEK)).sort((a, b) => (a.date < b.date ? -1 : 1))[0] ?? null;

/**
 * The seven nights before a big day, as far as they are over on the day `key`.
 * @returns {{goal, nights: number[], average, bed}} in minutes, naps included. The goal for a match is the
 *   most that is recommended at the age, which is what players aimed for (Schwartz 2015), otherwise the
 *   middle. `bed` is the bedtime for it when getting up as usual, in hours from midnight.
 */
export function weekBefore(days, plan, key, age) {
  const goal = plan.kind === 'match' ? sleepRange(age)[1] * 60 : sleepNeed(age);
  const nights = Array.from({ length: WEEK }, (_, i) => addDays(plan.date, i - WEEK + 1)).filter((k) => k <= key).map((k) => nightValue(days[k], 'sleep')).filter((v) => v != null).map((h) => h * 60);
  const usual = rhythm(days, key);
  return { goal, nights, average: nights.length ? mean(nights) : null, bed: usual && usual.rise - goal / 60 / usual.still, rise: usual?.rise ?? null };
}

// MARK: Long sleep

export const LONG_NIGHTS = 7; // nights until an average says something about a habit

/**
 * Whether the sleep of a day, naps included, was longer than the most that is recommended at this age, or is on average.
 * @returns {{slept, longest, average: number, often: boolean, nights: number} | null} null if neither. In minutes. `average` is
 *   over the last 14 nights, of which `nights` are known.
 */
export function longSleep(days, key, age) {
  const nights = debtNights(days, key, age);
  const last = nights.at(-1);
  if (last?.date !== key) return null;
  const longest = sleepRange(age)[1] * 60;
  const average = Math.round(mean(nights.map((n) => n.slept)));
  const often = nights.length >= LONG_NIGHTS && average > longest;
  if (last.slept <= longest && !often) return null;
  return { slept: last.slept, longest, average, often, nights: nights.length };
}

// MARK: Naps

/**
 * Minutes asleep that helped: a short nap after a short night (Brooks 2006), a longer one before sport (Mesas 2023).
 * Between 13:00 and 16:00 is what a review of athletes recommends (Lastella 2021). Those studies were on people who got
 * up in the morning. `awake`, the hours after getting up before anyone is sleepy again, is our own guess for late risers.
 */
export const NAP = { short: [10, 20], match: [30, 60], from: 13, to: 16, awake: 4 };

/**
 * Whether a nap would help on the day that is going on at `now`.
 * @returns {{status: 'taken'|'none'|'open'|'late', slept, short, match, minutes, start, from, to} | null} null without a night.
 *   `slept` is the night in minutes. `open` can start now or later, between the times `from` and `to`, when it should be
 *   over. `late` cannot. `taken` has the `start` and `minutes` of the nap.
 */
export function napPlan(days, plans, now, age) {
  const key = wakingDay(now);
  const night = mainSleep(days[key]);
  if (!night) return null;
  const slept = Math.round(night.asleep);
  const short = slept < sleepRange(age)[0] * 60;
  const match = plans.some((p) => p.date === key && p.kind === 'match');
  const about = { slept, short, match };
  const nap = days[key].sleeps.filter((x) => x.start >= night.end && x.end <= now).sort((a, b) => b.asleep - a.asleep)[0];
  if (nap) return { ...about, status: 'taken', start: nap.start, minutes: Math.round(nap.asleep) };
  if (!short && !match) return { ...about, status: 'none' };
  const minutes = NAP[match ? 'match' : 'short'];
  const from = Math.max(dayStart(key) + NAP.from * HOUR, night.end + NAP.awake * HOUR, now);
  const to = dayStart(key) + NAP.to * HOUR;
  return { ...about, status: from + minutes[0] * MIN <= to ? 'open' : 'late', minutes, from, to };
}
