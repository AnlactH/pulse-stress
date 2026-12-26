// Loads Fitbit data from the Google Health API. Shared by the web page and the
// Scriptable widget, so it only uses what `api` provides.

import { addDays, dayKey, dayStart, mean, minuteMeans, restWindows, smoothed } from './engine.mjs';

const API = 'https://health.googleapis.com/v4/users/me/dataTypes/';
const HOUR = 3_600_000;
export const NIGHT_DAYS = 35;
export const HEART_DAYS = 20;

// MARK: Requests

let nextSlot = 0;

export class HealthError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function get(api, url) {
  for (let attempt = 0; ; attempt++) {
    // Google allows unverified apps 2.5 requests per second.
    const slot = Math.max(nextSlot, Date.now());
    nextSlot = slot + 400;
    await api.wait(slot - Date.now());
    const value = await api.token();
    if (!value) throw new HealthError(401, 'Signed out');
    const response = await api.fetch(url, { headers: { Authorization: `Bearer ${value}` } });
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
async function daily(api, payload, value, from, to) {
  const all = await points(api, payload, 'date', from, to);
  return all.map((p) => [dateKey(p.date), number(p[value])]).filter(([k, v]) => k && v != null);
}

export function parseSleep(p) {
  const start = Date.parse(p.interval?.startTime);
  const end = Date.parse(p.interval?.endTime);
  if (!(end > start)) return null;
  const staged = (p.stages ?? [])
    .filter((s) => ['LIGHT', 'DEEP', 'REM', 'ASLEEP'].includes(s.type))
    .reduce((a, s) => a + (Date.parse(s.endTime) - Date.parse(s.startTime)) / 60_000, 0);
  const asleep = number(p.summary?.minutesAsleep) ?? (staged || ((end - start) / 60_000) * 0.92);
  return { start, end, asleep, main: p.metadata?.mainSleep === true };
}

// MARK: Sync

/**
 * Updates `days` in place. Finished days are loaded once, today and yesterday
 * every time. Raw heart rate is reduced to quarter hours and not kept.
 *
 * @param api {token, fetch, wait, pageSize?}
 * @param options.fitness also load what only the body age needs: cardio fitness, and
 *   step totals of days that were finished before step totals were kept
 * @param options.cache minute values per day, {key: {heart, steps}}. With it only
 *   what is new since the last time is loaded.
 * @returns names of the signals that could not be loaded
 */
export async function sync(days, maxHR, progress, api, { nightDays = NIGHT_DAYS, heartDays = HEART_DAYS, nights = true, fitness = true, cache = {} } = {}) {
  const today = dayKey(Date.now());
  const tomorrow = addDays(today, 1);
  const first = addDays(today, -(nightDays - 1));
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

  if (nights) {
    progress('Loading your nights…', 0);
    await step('sleep', async () => {
      const all = (await points(api, 'sleep', 'interval.end_time', iso(nightFrom), iso(Date.now()))).map(parseSleep).filter(Boolean);
      const byDay = Object.groupBy ? Object.groupBy(all, (s) => dayKey(s.end)) : all.reduce((o, s) => ((o[dayKey(s.end)] ??= []).push(s), o), {});
      for (const [key, list] of Object.entries(byDay)) { const d = day(key); if (d) d.sleeps = list.sort((a, b) => a.start - b.start); }
    });
    await step('heart rate variability', async () => {
      const nights = {};
      for (const [t, v] of await samples(api, 'heartRateVariability', 'rootMeanSquareOfSuccessiveDifferencesMilliseconds', nightFrom, Date.now())) {
        // Samples after 18:00 belong to the next morning.
        (nights[dayKey(t + 6 * HOUR)] ??= []).push(v);
      }
      let rows = Object.entries(nights).map(([k, v]) => [k, mean(v)]);
      if (!rows.length) rows = await daily(api, 'dailyHeartRateVariability', 'averageHeartRateVariabilityMilliseconds', first, tomorrow);
      store('hrv', rows);
    });
    await step('resting heart rate', async () => store('rhr', await daily(api, 'dailyRestingHeartRate', 'beatsPerMinute', first, tomorrow)));
    await step('breathing rate', async () => store('resp', await daily(api, 'dailyRespiratoryRate', 'breathsPerMinute', first, tomorrow)));
    await step('skin temperature', async () => store('temp', await daily(api, 'dailySleepTemperatureDerivations', 'nightlyTemperatureCelsius', first, tomorrow)));
    if (fitness) {
      await step('cardio fitness', async () => {
        try {
          store('vo2', await daily(api, 'dailyVo2Max', 'vo2Max', first, tomorrow));
        } catch (e) {
          // Only the body age uses it, so a refusal must not stop everything else.
          throw e.status === 403 ? new HealthError(400, e.message) : e;
        }
      });
    }
    await step('workouts', async () => {
      const all = await points(api, 'exercise', 'interval.civil_start_time', `${first}T00:00:00`, `${tomorrow}T00:00:00`);
      const byDay = {};
      for (const p of all) {
        const start = Date.parse(p.interval?.startTime);
        const end = Date.parse(p.interval?.endTime);
        if (end > start) (byDay[dayKey(start)] ??= []).push({ start, end });
      }
      for (const [key, list] of Object.entries(byDay)) { const d = day(key); if (d) d.workouts = list; }
    });
  }

  const open = Array.from({ length: heartDays }, (_, i) => addDays(today, -i)).filter((k) => !days[k]?.final || (fitness && days[k].steps === undefined));
  let failed = false;
  for (const [i, key] of open.entries()) {
    progress(`Loading heart rate, day ${i + 1} of ${open.length}…`, (i + 1) / (open.length + 1));
    try {
      const from = dayStart(key);
      const to = Math.min(dayStart(addDays(key, 1)), Date.now());
      const known = cache[key] ?? { heart: [], steps: [] };
      // The last known minute may have been incomplete, so it is loaded again.
      const since = (list) => list.at(-1)?.[0] ?? from;
      const join = (list, fresh) => (fresh.length ? [...list.filter(([t]) => t < fresh[0][0]), ...fresh] : list);
      const heart = join(known.heart, minuteMeans(await samples(api, 'heartRate', 'beatsPerMinute', since(known.heart), to)));
      const fresh = await points(api, 'steps', 'interval.start_time', iso(since(known.steps)), iso(to),
        // A missing count means the band was worn without any steps.
        (p) => [Date.parse(p.interval?.startTime), number(p.count) ?? 0]);
      const steps = join(known.steps, fresh.filter(([t]) => t).sort((x, y) => x[0] - y[0]));
      cache[key] = { heart, steps };
      const d = day(key);
      d.steps = steps.reduce((a, [, n]) => a + n, 0);
      d.worn = heart.length; // minutes
      delete d.rest;
      if (!heart.length) d.restStatus = 'noHeartRate';
      else if (!steps.length) d.restStatus = 'noMovementData';
      else {
        delete d.restStatus;
        d.rest = restWindows(d, days[addDays(key, 1)], smoothed(heart), steps, maxHR);
      }
      // The next night decides when this day ended, so it stays open until then.
      d.final = key < addDays(today, -1);
    } catch (e) {
      if (e.status === 401 || e.status === 403 || !e.status) throw e;
      failed = true;
    }
  }
  if (failed) problems.push('heart rate on some days');
  for (const key of Object.keys(days)) if (key < addDays(today, -60)) delete days[key];
  for (const key of Object.keys(cache)) if (key < addDays(today, -1)) delete cache[key];
  return problems;
}
