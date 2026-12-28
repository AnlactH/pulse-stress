// What the tracker learns about one person: how to mix the body signals into the
// stress score, and an estimated fitness age. Runs on the phone, like everything else.

import { SIGNALS, addDays, analyze, combine, dayKey, mean, momentAt, nightValue, percentile, sleepRange, swingOfSum } from './engine.mjs';

/**
 * analyze(), but it remembers the last scores. A day is only compared with days before it, so what comes
 * before the first change stays as it was. After a sync that is all but the last days.
 */
export function scorer() {
  let last = { days: {}, how: null, results: {} };
  return (days, age, mix = null) => {
    const how = JSON.stringify([age, mix]);
    const now = Object.fromEntries(Object.entries(days).map(([key, day]) => [key, JSON.stringify(day)]));
    const changed = how !== last.how ? '' : [...new Set([...Object.keys(now), ...Object.keys(last.days)])].sort().find((key) => now[key] !== last.days[key]);
    if (changed === undefined) return last.results;
    const same = Object.entries(last.results).filter(([key]) => key < changed);
    last = { days: now, how, results: { ...Object.fromEntries(same), ...analyze(days, age, mix, changed) } };
    return last.results;
  };
}

// MARK: Personal mix
//
// The standard score counts day and night half each, and the night signals with fixed
// weights. Check-ins show which of them follow this person's feelings. The weights are
// fitted with the standard weights as a starting belief (Bayesian ridge regression), so
// a few check-ins move them a little and many move them further. The result is only
// used when it predicts check-ins on days it has not seen better than the standard.

export const NEED = { checkIns: 12, days: 6, calm: 3, tense: 3 };
const NAMES = ['day', ...Object.keys(SIGNALS)];
const STANDARD = [0.5, ...Object.values(SIGNALS).map((s) => s.weight / 2)];
const BELIEF = 0.6; // how far a weight may plausibly be from the standard, as a share of it
const MARGIN = 0.02;
const UNIT = 25; // points of the 0-100 scale for one usual swing, near the middle
const NIGHT_SWING = swingOfSum(STANDARD.slice(1)) / 0.5;

/** One row per check-in that has both a daytime and a night measurement. `z` is null for a missing signal. */
function rowsOf(checkIns, results) {
  const rows = [];
  for (const c of [...checkIns].sort((a, b) => a.t - b.t)) {
    const moment = momentAt(c.t, results);
    const night = results[moment?.date]?.night;
    if (night?.score == null || night.sick) continue; // an illness doesn't show how stress feels
    const z = [moment.z, ...Object.keys(SIGNALS).map((signal) => night.components.find((x) => x.signal === signal)?.z ?? null)];
    const x = z.map((v, k) => ((v ?? 0) * UNIT) / (k ? NIGHT_SWING : 1));
    const row = { t: c.t, date: moment.date, level: c.level, y: (c.level - 3) * 20, z, x };
    // Two taps within a quarter of an hour are a correction.
    if (rows.length && c.t - rows.at(-1).t < 15 * 60_000) rows[rows.length - 1] = row;
    else rows.push(row);
  }
  return rows;
}

/** The distance that the score would have at a check-in, with weights in the order of NAMES. */
function mixed(row, w) {
  const known = row.z.map((z, k) => [z, w[k]]).slice(1).filter(([z]) => z != null);
  return combine([[row.z[0], w[0]], [combine(known), 1 - w[0]]]);
}

const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);

/** Solves A x = b for a small, positive definite A. */
function solve(A, b) {
  const M = A.map((row, i) => [...row, b[i]]);
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = M[r][i] / M[i][i];
      for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Weights that sum to 1, in the order of NAMES. */
function fit(rows) {
  const my = mean(rows.map((r) => r.y));
  const mx = NAMES.map((_, k) => mean(rows.map((r) => r.x[k])));
  const X = rows.map((r) => r.x.map((v, k) => v - mx[k]));
  const y = rows.map((r) => r.y - my);
  let w = [...STANDARD];
  for (let round = 0; round < 12; round++) {
    // How strongly feelings follow the current mix. If they don't, there is nothing to learn.
    const s = X.map((x) => dot(x, w));
    const gain = dot(s, y) / Math.max(dot(s, s), 1);
    if (gain <= 0.02) return [...STANDARD];
    const noise = Math.max(mean(y.map((v, i) => (v - gain * s[i]) ** 2)), 15 ** 2);
    const A = NAMES.map((_, a) => NAMES.map((__, b) => (gain * gain * X.reduce((sum, x) => sum + x[a] * x[b], 0)) / noise + (a === b ? 1 / (BELIEF * STANDARD[a]) ** 2 : 0)));
    const b = NAMES.map((_, a) => (gain * X.reduce((sum, x, i) => sum + x[a] * y[i], 0)) / noise + STANDARD[a] / (BELIEF * STANDARD[a]) ** 2);
    const next = solve(A, b).map((v, k) => Math.min(Math.max(v, 0.3 * STANDARD[k]), 2.5 * STANDARD[k]));
    const total = next.reduce((a, v) => a + v, 0);
    w = next.map((v) => v / total);
  }
  return w;
}

/** How often the more stressed of two check-ins also has the higher score. 0.5 is chance. */
function ranking(rows, scores) {
  let right = 0;
  let pairs = 0;
  for (let i = 0; i < rows.length; i++) {
    for (let j = 0; j < i; j++) {
      const felt = Math.sign(rows[i].level - rows[j].level);
      if (!felt) continue;
      const measured = Math.sign(scores[i] - scores[j]);
      right += measured === felt ? 1 : measured === 0 ? 0.5 : 0;
      pairs++;
    }
  }
  return pairs ? right / pairs : 0.5;
}

/**
 * @param results from analyze() with the standard weights
 * @returns {{status: 'learning'|'standard'|'personal', have, before?, after?, mix?}}
 *   mix is what analyze() takes.
 */
export function learnMix(checkIns, results) {
  const rows = rowsOf(checkIns, results);
  const dates = [...new Set(rows.map((r) => r.date))];
  const have = {
    checkIns: rows.length,
    days: dates.length,
    calm: rows.filter((r) => r.level <= 2).length,
    tense: rows.filter((r) => r.level >= 4).length,
  };
  if (Object.keys(NEED).some((k) => have[k] < NEED[k])) return { status: 'learning', have };

  // Each day is scored with weights learned from the other days only.
  const unseen = new Map(dates.map((date) => [date, fit(rows.filter((r) => r.date !== date))]));
  const before = ranking(rows, rows.map((r) => mixed(r, STANDARD)));
  const after = ranking(rows, rows.map((r) => mixed(r, unseen.get(r.date))));
  if (after < before + MARGIN) return { status: 'standard', have, before, after };

  const w = fit(rows);
  const night = 1 - w[0];
  const signals = Object.fromEntries(NAMES.slice(1).map((name, i) => [name, w[i + 1] / night]));
  return { status: 'personal', have, before, after, mix: { day: w[0], signals } };
}

/** Age in whole years on a day, or null if that can't be someone's birthday. */
export function ageOn(birthday, day) {
  if (!/^\d{4}-\d\d-\d\d$/.test(birthday ?? '')) return null;
  const years = day.slice(0, 4) - birthday.slice(0, 4) - (day.slice(5) < birthday.slice(5) ? 1 : 0);
  return years >= 1 && years <= 110 ? years : null;
}

// MARK: Fitness age
//
// Your real age, plus or minus the years that your habits and fitness are worth. In large
// studies the risk of dying doubles about every 8 years of age. So a habit that raises
// the risk by 9% counts as much as ln(1.09) / (ln(2) / 8) = 1 year. Zero means average for
// your age and sex. Sources, also listed on the score page (RESEARCH in screens.mjs):
//   Doubling        About 8 years in most sources, 7 in Spiegelhalter 2016, who describes
//                   how to turn a risk into years.
//   Cardio fitness  11% lower risk per 3.5 ml/kg/min (Lang 2024, 20.9 million observations).
//                   Typical values: FRIEND registry, treadmill (Kaminsky 2015).
//   Resting pulse   9% higher risk per 10 bpm (Zhang 2016, 1.2 million people).
//                   Typical value: 65.5 in 92,457 Fitbit users (Quer 2020). The paper only
//                   prints ranges per sex, 2.5 bpm apart, so the split below is worked out.
//   Steps           Risk by steps per day (Paluch 2022, 15 studies). It levels off at 8,000 to
//                   10,000, from age 60 at 6,000 to 8,000. Typical value: halfway between the
//                   two middle quarters of the people studied.
//   Sleep           6% higher risk per hour under 7, 13% per hour over (Yin 2017). Naps count.
//                   What experts recommend at an age never counts as too long (Hirshkowitz 2015).
// Judgement calls: overlapping signals count half (see below), each part is limited to 6
// years, and measured sleep has some slack because the studies asked people instead, who say
// about 0.8 h more (Lauderdale 2008). The risk only doubles like that from about 30 on, so before
// that it is a comparison with others of the same age. It never goes below 18, as nothing in the
// studies says what that would mean.
// Heart rate variability is left out: there is no reliable table of what is typical by
// age on a Fitbit.

const PER_YEAR = Math.log(2) / 8;
const years = (risk) => Math.log(risk) / PER_YEAR;
const DECADES = [25, 35, 45, 55, 65, 75];
const FITNESS = { male: [48.0, 42.4, 37.8, 32.6, 28.2, 24.4], female: [37.6, 30.2, 26.7, 23.4, 20.0, 18.3] };
const PULSE = { male: 64, female: 66.4 };
const STEPS = [[3553, 1], [5801, 0.6], [7842, 0.55], [10901, 0.47]];
const AVERAGE_STEPS = 6800;
export const enoughSteps = (age) => (age < 60 ? 10_000 : 8000);
export const YOUNGEST = 18;
const AGE_WINDOW = 30;
export const AGE_DAYS = 7; // first estimate
export const AGE_SETTLED = 21;
export const AGE_WEEKS = 12; // shown in the trend

const between = (x, points) => {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return points.at(-1)[1];
};
const forSex = (table, sex, read) => (sex === 'male' || sex === 'female' ? read(table[sex]) : (read(table.male) + read(table.female)) / 2);
export const typicalFitness = (age, sex) => forSex(FITNESS, sex, (list) => between(age, DECADES.map((d, i) => [d, list[i]])));

/**
 * @param profile {age, sex: 'female' | 'male' | ''}
 * @returns {{status: 'profile'|'young'|'learning'|'ready', days, age?, delta?, range?, early?, parts?}}
 */
export function fitnessAge(days, profile, today = dayKey(Date.now())) {
  const age = Number(profile.age);
  if (!(age >= 1 && age <= 110)) return { status: 'profile' };
  if (age < YOUNGEST) return { status: 'young' };

  // Today is unfinished, so its steps don't count yet.
  const from = addDays(today, -(AGE_WINDOW - 1));
  const list = Object.values(days).filter((d) => d.date >= from && d.date <= today);
  const collect = (read) => list.map(read).filter((v) => v != null && Number.isFinite(v));
  const pulse = collect((d) => d.rhr);
  const fitness = collect((d) => d.vo2);
  // Days without the band say little. Where the wearing time was never loaded, a resting pulse shows it was worn.
  const steps = collect((d) => (d.date < today && (d.worn == null ? d.rhr != null : d.worn >= 600) ? d.steps : null));
  const sleep = collect((d) => nightValue(d, 'sleep'));
  if (pulse.length < AGE_DAYS) return { status: 'learning', days: pulse.length };

  const parts = [];
  const add = (key, value, typical, delta) => parts.push({ key, value, typical, years: Math.min(Math.max(delta, -6), 6) });
  if (fitness.length) {
    const value = percentile(fitness, 0.5);
    const typical = typicalFitness(age, profile.sex);
    add('fitness', value, typical, ((typical - value) / 3.5) * years(1 / 0.89));
  }
  {
    // Fitbit works out cardio fitness partly from the resting pulse.
    const value = percentile(pulse, 0.5);
    const typical = forSex(PULSE, profile.sex, (v) => v);
    add('pulse', value, typical, ((value - typical) / 10) * years(1.09) * (fitness.length ? 0.5 : 1));
  }
  if (steps.length >= 5) {
    // Active people are fitter as well, so steps count half.
    const value = mean(steps);
    add('steps', value, AVERAGE_STEPS, years(between(Math.min(value, enoughSteps(age)), STEPS) / between(AVERAGE_STEPS, STEPS)) * 0.5);
  }
  if (sleep.length >= 5) {
    const value = mean(sleep);
    const longest = sleepRange(age)[1];
    add('sleep', value, 7, value < 6.5 ? (6.5 - value) * years(1.06) : value > longest ? Math.min((value - longest) * years(1.13), 1.5) : 0);
  }
  const delta = Math.max(parts.reduce((a, p) => a + p.years, 0), YOUNGEST - age);
  const early = pulse.length < AGE_SETTLED;
  // A rough margin: the studies' own uncertainty for each part, and more in the first weeks.
  const range = Math.sqrt(1.5 ** 2 + parts.reduce((a, p) => a + (0.4 * p.years) ** 2, 0)) * (early ? 1.5 : 1);
  return { status: 'ready', days: pulse.length, age: age + delta, delta, range, early, parts };
}

/**
 * The fitness age week by week, the oldest first: [{date, delta}]. Each one uses the 30 days before
 * it. Weeks that lack a part that counts today are left out, as they can't be compared.
 */
export function fitnessTrend(days, profile, today = dayKey(Date.now())) {
  const about = (date) => ({ date, ...fitnessAge(days, profile, date) });
  const same = (r) => r.parts?.map((p) => p.key).join();
  const now = about(today);
  if (now.status !== 'ready') return [];
  const before = Array.from({ length: AGE_WEEKS - 1 }, (_, i) => about(addDays(today, -7 * (AGE_WEEKS - 1 - i))));
  return [...before.filter((r) => same(r) === same(now)), now].map(({ date, delta }) => ({ date, delta }));
}
