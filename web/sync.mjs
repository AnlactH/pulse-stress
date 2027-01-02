// Loads Fitbit data from the Google Health API. Shared by the web page and the
// Scriptable widget, so it only uses what `api` provides.

import { HOUR, addDays, dayKey, dayStart, loadOf, mainSleep, mean, minuteMeans, readDay, sitting, smoothed } from './engine.mjs';

const API = 'https://health.googleapis.com/v4/users/me/dataTypes/';
export const NIGHT_DAYS = 35;
export const HEART_DAYS = 20;
const FIRST_NIGHTS = 92; // as long as there is nothing older, as the score also looks at older nights
const KEPT_DAYS = 120;
const STEP_DAYS = 90; // the most that Google adds up in one request
const WAITING = 8; // days. A band keeps its readings for about a week, so until then they can still arrive
export const RULES = 4; // goes up when quarter hours are worked out differently, so they are loaded again

// MARK: Requests

let nextSlot = 0;

export class HealthError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function get(api, url, send) {
  for (let attempt = 0; ; attempt++) {
    // Google allows unverified apps 2.5 requests per second.
    const slot = Math.max(nextSlot, Date.now());
    nextSlot = slot + 400;
    await api.wait(slot - Date.now());
    const value = await api.token();
    if (!value) throw new HealthError(401, 'Signed out');
    const headers = { Authorization: `Bearer ${value}` };
    const response = await api.fetch(url, send ? { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(send) } : { headers });
    if (response.ok) return response.json();
    if ((response.status === 429 || response.status >= 500) && attempt < 4) {
      await api.wait(Math.min(Number(response.headers.get('Retry-After')) * 1000 || 2000 * 2 ** attempt, 30_000));
      continue;
    }
    const body = await response.json().catch(() => null);
    throw new HealthError(response.status, body?.error?.message ?? `HTTP ${response.status}`);
  }
}

const snake = (s) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const iso = (t) => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z');

const query = (values) => Object.entries(values).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

/**
 * All data points of one type. `payload` is its camelCase name, e.g. heartRate.
 * `convert` runs on each page, so raw data never piles up in memory.
 */
async function points(api, payload, field, from, to, convert = (p) => p) {
  const type = snake(payload).replaceAll('_', '-');
  const path = `${snake(payload)}.${field}`;
  const filter = `${path} >= "${from}" AND ${path} < "${to}"`;
  const size = payload === 'sleep' || payload === 'exercise' ? 25 : api.pageSize ?? 10_000;
  const load = async (method) => {
    const out = [];
    let page = '';
    do {
      const json = await get(api, `${API}${type}/dataPoints${method}?${query({ filter, pageSize: size, ...(page && { pageToken: page }) })}`);
      for (const p of json.dataPoints ?? []) out.push(convert(p[payload] ?? p));
      page = json.nextPageToken ?? '';
    } while (page);
    return out;
  };
  try {
    return await load(':reconcile');
  } catch (e) {
    if (![400, 404, 501].includes(e.status)) throw e;
    return load('');
  }
}

export const number = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const dateKey = (d) => (d?.year ? `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}` : null);

async function samples(api, payload, value, from, to) {
  const all = await points(api, payload, 'sample_time.physical_time', iso(from), iso(to), (p) => [Date.parse(p.sampleTime?.physicalTime), number(p[value])]);
  return all.filter(([t, v]) => t && v != null);
}

/** The average heart rate of each minute, worked out by Google. A small part of the data that every single reading needs. */
async function heartByMinute(api, from, to) {
  const out = [];
  let page = '';
  do {
    const json = await get(api, `${API}heart-rate/dataPoints:rollUp`, {
      range: { startTime: iso(from), endTime: iso(to) }, windowSize: '60s', pageSize: api.pageSize ?? 10_000, ...(page && { pageToken: page }),
    });
    for (const p of json.rollupDataPoints ?? []) out.push([Date.parse(p.startTime), number(p.heartRate?.beatsPerMinuteAvg)]);
    page = json.nextPageToken ?? '';
  } while (page);
  return out.filter(([t, v]) => t && v).sort((a, b) => a[0] - b[0]);
}
let byMinute = true; // until Google refuses
async function heartRate(api, from, to) {
  if (!(to > from)) return [];
  if (byMinute) {
    try {
      const minutes = await heartByMinute(api, from, to);
      if (minutes.length) return minutes; // otherwise make sure that there really is nothing
    } catch (e) {
      if (![400, 404, 405, 501].includes(e.status)) throw e;
      byMinute = false;
    }
  }
  return minuteMeans(await samples(api, 'heartRate', 'beatsPerMinute', from, to));
}
/**
 * Google's own step total of each day, from all devices and without double counting, as [day, steps].
 * It changes when a device sends its steps late, so all of them are asked for every time.
 */
async function stepTotals(api, today) {
  const date = (key) => { const [year, month, day] = key.split('-').map(Number); return { date: { year, month, day } }; };
  const json = await get(api, `${API}steps/dataPoints:dailyRollUp`, { range: { start: date(addDays(today, -(STEP_DAYS - 1))), end: date(addDays(today, 1)) }, windowSizeDays: 1, pageSize: STEP_DAYS });
  return (json.rollupDataPoints ?? []).map((p) => [dateKey(p.civilStartTime?.date), number(p.steps?.countSum)]).filter(([k, v]) => k && v != null);
}
/** One value a day, as [day, value]. What `fits` refuses becomes null, which also removes an earlier value. */
async function daily(api, payload, value, from, to, fits = () => true) {
  const all = await points(api, payload, 'date', from, to);
  return all.map((p) => [dateKey(p.date), fits(p) ? number(p[value]) : null, !fits(p)]).filter(([k, v, refused]) => k && (v != null || refused));
}
/** Without sleep, Google goes by the hours awake. That is some beats higher, so it can't be compared with other nights. */
const withSleep = (p) => p.dailyRestingHeartRateMetadata?.calculationMethod !== 'ONLY_WITH_AWAKE_DATA';

export function parseSleep(p) {
  const start = Date.parse(p.interval?.startTime);
  const end = Date.parse(p.interval?.endTime);
  if (!(end > start)) return null;
  const staged = (p.stages ?? [])
    .filter((s) => ['LIGHT', 'DEEP', 'REM', 'ASLEEP'].includes(s.type))
    .reduce((a, s) => a + (Date.parse(s.endTime) - Date.parse(s.startTime)) / 60_000, 0);
  const asleep = number(p.summary?.minutesAsleep) ?? (staged || ((end - start) / 60_000) * 0.92);
  // Minutes ahead of UTC where the user was, so that a bedtime stays the same after a flight.
  const zone = [p.interval.startUtcOffset, p.interval.endUtcOffset].map((v) => parseFloat(v) / 60);
  return { start, end, asleep, main: p.metadata?.mainSleep === true, ...(zone.every(Number.isFinite) && { zone }) };
}

/** "Tennis", or null when Google doesn't say what it was. */
function nameOf(p) {
  const name = String(p.displayName || p.exerciseType || '').replaceAll('_', ' ').trim().slice(0, 40).toLowerCase();
  return !name || ['other', 'workout', 'activity', 'exercise type unspecified'].includes(name) ? null : name[0].toUpperCase() + name.slice(1);
}

// MARK: Sync

/**
 * Updates `days` in place. Finished days are loaded once, today and yesterday
 * every time. Heart rate is reduced to quarter hours and not kept.
 *
 * @param api {token, fetch, wait, pageSize?}
 * @param options.fitness also load what only the fitness age needs: cardio fitness and step totals
 * @param options.cache minute values per day, {key: {heart, steps}}. With it only
 *   what is new since the last time is loaded.
 * @returns names of the signals that could not be loaded
 */
export async function sync(days, maxHR, progress, api, { nightDays = NIGHT_DAYS, heartDays = HEART_DAYS, nights = true, fitness = true, cache = {} } = {}) {
  const today = dayKey(Date.now());
  const tomorrow = addDays(today, 1);
  const known = nightDays < NIGHT_DAYS || Object.keys(days).some((k) => k < addDays(today, -NIGHT_DAYS));
  const first = addDays(today, -((known ? nightDays : FIRST_NIGHTS) - 1));
  const nightFrom = dayStart(first) - 12 * HOUR;
  const problems = [];
  const day = (key) => (key >= first && key <= today ? (days[key] ??= { date: key }) : null);
  const step = async (name, work) => {
    try {
      await work();
    } catch (e) {
      // Signed out, not allowed or offline: the rest would fail as well.
      if (e.status === 401 || e.status === 403 || !e.status) throw e;
      problems.push(name);
    }
  };
  const store = (field, rows) => rows.forEach(([key, v]) => { const d = day(key); if (d) d[field] = v; });
  // A sleep or resting pulse that Google changes later also changes the quarter hours of a finished day:
  // when it began and ended, and what counts as exercise. So that day is worked out again.
  const again = (key) => { if (days[key]) delete days[key].final; };

  if (nights) {
    progress('Loading your nights…', 0);
    await step('sleep', async () => {
      const all = (await points(api, 'sleep', 'interval.end_time', iso(nightFrom), iso(Date.now()))).map(parseSleep).filter(Boolean);
      const byDay = Object.groupBy ? Object.groupBy(all, (s) => dayKey(s.end)) : all.reduce((o, s) => ((o[dayKey(s.end)] ??= []).push(s), o), {});
      for (const [key, list] of Object.entries(byDay)) {
        const d = day(key);
        if (!d) continue;
        list.sort((a, b) => a.start - b.start);
        const times = (sleeps = []) => String(sleeps.map((s) => [s.start, s.end, s.main]));
        if (times(d.sleeps) !== times(list)) { again(key); again(addDays(key, -1)); } // the day before ended with it
        d.sleeps = list;
      }
    });
    await step('heart rate variability', async () => {
      const nights = {};
      for (const [t, v] of await samples(api, 'heartRateVariability', 'rootMeanSquareOfSuccessiveDifferencesMilliseconds', nightFrom, Date.now())) {
        // Samples after 18:00 belong to the next morning. Naps don't count, as they often follow exercise.
        const key = dayKey(t + 6 * HOUR);
        const main = mainSleep(days[key]);
        if (!main || (t >= main.start && t < main.end)) (nights[key] ??= []).push(v);
      }
      let rows = Object.entries(nights).map(([k, v]) => [k, mean(v)]);
      if (!rows.length) rows = await daily(api, 'dailyHeartRateVariability', 'averageHeartRateVariabilityMilliseconds', first, tomorrow);
      store('hrv', rows);
    });
    await step('resting heart rate', async () => {
      const rows = await daily(api, 'dailyRestingHeartRate', 'beatsPerMinute', first, tomorrow, withSleep);
      for (const [key, v] of rows) if ((days[key]?.rhr ?? null) !== v) again(key);
      store('rhr', rows);
    });
    await step('breathing rate', async () => store('resp', await daily(api, 'dailyRespiratoryRate', 'breathsPerMinute', first, tomorrow)));
    await step('skin temperature', async () => store('temp', await daily(api, 'dailySleepTemperatureDerivations', 'nightlyTemperatureCelsius', first, tomorrow)));
    if (fitness) {
      await step('cardio fitness', async () => {
        try {
          store('vo2', await daily(api, 'dailyVo2Max', 'vo2Max', first, tomorrow));
        } catch (e) {
          // Only the fitness age uses it, so a refusal must not stop everything else.
          throw e.status === 403 ? new HealthError(400, e.message) : e;
        }
      });
    }
  }
  // These are asked for every time, as an alert must not take a match for stress.
  await step('workouts', async () => {
    const from = nights ? first : addDays(today, -1);
    const byDay = {};
    for (const p of await points(api, 'exercise', 'interval.civil_start_time', `${from}T00:00:00`, `${tomorrow}T00:00:00`)) {
      const start = Date.parse(p.interval?.startTime);
      const end = Date.parse(p.interval?.endTime);
      const bpm = number(p.metricsSummary?.averageHeartRateBeatsPerMinute);
      const key = dayKey(start);
      if (end > start) (byDay[key] ??= []).push({ start, end, name: nameOf(p), load: bpm ? loadOf((end - start) / 60_000, bpm, days[key]?.rhr, maxHR) : null });
    }
    for (let key = from; key <= today; key = addDays(key, 1)) {
      const list = (byDay[key] ?? []).sort((a, b) => a.start - b.start);
      const d = list.length ? day(key) : days[key];
      if (!d) continue;
      // Exercise that was added, changed or removed later: work that day out again.
      if (String((d.workouts ?? []).map((w) => [w.start, w.end])) !== String(list.map((w) => [w.start, w.end]))) delete d.final;
      d.workouts = list;
    }
  });

  let totals = {};
  if (fitness) {
    try {
      totals = Object.fromEntries(await stepTotals(api, today));
      for (const [key, n] of Object.entries(totals)) { const d = days[key] ?? day(key); if (d) d.steps = n; }
    } catch (e) {
      // Without them, the minutes are added up below.
      if (e.status === 401 || e.status === 403 || !e.status) throw e;
    }
  }

  const open = Array.from({ length: heartDays }, (_, i) => addDays(today, -i)).filter((k) => days[k]?.final !== RULES || (fitness && days[k].steps === undefined));
  /** Heart rate and steps, added to what is known already. */
  const load = async (from, to, known = { heart: [], steps: [] }) => {
    // The last known minute may have been incomplete, so it is loaded again.
    const since = (list) => list.at(-1)?.[0] ?? from;
    const join = (list, fresh) => (fresh.length ? [...list.filter(([t]) => t < fresh[0][0]), ...fresh] : list);
    const heart = join(known.heart, await heartRate(api, since(known.heart), to));
    const fresh = await points(api, 'steps', 'interval.start_time', iso(since(known.steps)), iso(to),
      // A missing count means the band was worn without any steps.
      (p) => [Date.parse(p.interval?.startTime), number(p.count) ?? 0]);
    return { heart, steps: join(known.steps, fresh.filter(([t]) => t).sort((x, y) => x[0] - y[0])) };
  };
  // When the user did not move. The score works without it, so a refusal changes nothing else.
  let still = [];
  let sure = true;
  if (open.length) {
    try {
      still = (await points(api, 'sedentaryPeriod', 'interval.start_time', iso(dayStart(open.at(-1))), iso(Date.now()),
        (p) => [Date.parse(p.interval?.startTime), Date.parse(p.interval?.endTime)])).filter(([a, b]) => b > a);
    } catch (e) {
      if (e.status === 401 || !e.status) throw e;
      sure = e.status < 500 && e.status !== 429; // otherwise try again next time
    }
  }
  /** Whether there is anything from a later day. Before that, the rest of a day may still be in the band. */
  const arrived = (key) => Object.keys(days).some((k) => k > key && days[k].worn > 0);
  let failed = false;
  for (const [i, key] of open.entries()) { // the newest first
    if (key < addDays(today, -1) && days[key]?.worn === 0 && !arrived(key)) continue; // still nothing new
    progress(`Loading heart rate, day ${i + 1} of ${open.length}…`, (i + 1) / (open.length + 1));
    try {
      const next = addDays(key, 1);
      const midnight = dayStart(next);
      const { heart, steps } = cache[key] = await load(dayStart(key), Math.min(midnight, Date.now()), cache[key]);
      // A day lasts until falling asleep, which can be after midnight.
      const bed = mainSleep(days[next])?.start ?? 0;
      const late = bed > midnight ? cache[next] ?? await load(midnight, bed) : { heart: [], steps: [] };
      const d = day(key);
      d.steps = totals[key] ?? steps.reduce((a, [, n]) => a + n, 0);
      d.worn = heart.length; // minutes
      d.until = heart.at(-1)?.[0] ?? null; // the newest reading
      delete d.rest;
      delete d.sport;
      const sat = still.filter(([a, b]) => b > dayStart(key) && a < Math.max(bed, midnight));
      if (!heart.length) d.restStatus = 'noHeartRate';
      else if (!steps.length) d.restStatus = 'noMovementData';
      else {
        delete d.restStatus;
        Object.assign(d, readDay(d, days[next], smoothed([...heart, ...late.heart]), [...steps, ...late.steps], maxHR, sat));
      }
      d.sat = sitting(d, days[next], sat, d.sport ?? d.workouts);
      // The next night decides when this day ended, so it stays open until then.
      d.final = key < addDays(today, -1) && sure && (arrived(key) || key < addDays(today, -WAITING)) && RULES;
    } catch (e) {
      if (e.status === 401 || e.status === 403 || !e.status) throw e;
      failed = true;
    }
  }
  if (failed) problems.push('heart rate on some days');
  for (const key of Object.keys(days)) if (key < addDays(today, -KEPT_DAYS)) delete days[key];
  for (const key of Object.keys(cache)) if (key < addDays(today, -1)) delete cache[key];
  return problems;
}
