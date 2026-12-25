// Google sign-in and Google Health API. Requests go straight from this device
// to Google. There is no other server.

import { addDays, dayKey, dayStart, heartMinutes, mean, restWindows } from './engine.mjs';

const API = 'https://health.googleapis.com/v4/users/me/dataTypes/';
const SCOPE = 'https://www.googleapis.com/auth/googlehealth.';
const SCOPES = ['health_metrics_and_measurements', 'sleep', 'activity_and_fitness'].map((s) => `${SCOPE}${s}.readonly`);
const TOKEN = 'pulse-stress.token';
const PENDING = 'pulse-stress.signin';
const HOUR = 3_600_000;
export const NIGHT_DAYS = 35;
export const HEART_DAYS = 20;

export const redirectURI = () => location.origin + location.pathname.replace(/index\.html$/, '');

// MARK: Sign-in

export function token() {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN));
    return t && t.expires > Date.now() + 60_000 ? t.value : null;
  } catch {
    return null;
  }
}
export const forgetToken = () => localStorage.removeItem(TOKEN);

/** @param quiet asks Google to skip its screens, for everyone who signed in before */
export function signIn(clientId, quiet) {
  const state = crypto.randomUUID();
  localStorage.setItem(PENDING, JSON.stringify({ state, quiet }));
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectURI(),
    response_type: 'token',
    scope: SCOPES.join(' '),
    state,
  });
  if (quiet) query.set('prompt', 'none');
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${query}`);
}

/** Reads Google's answer from the address. @returns null | 'ok' | 'retry' | {error} */
export function finishSignIn() {
  const answer = new URLSearchParams(location.hash.slice(1));
  if (!answer.has('state')) return null;
  history.replaceState(null, '', location.pathname);
  let pending = null;
  try { pending = JSON.parse(localStorage.getItem(PENDING)); } catch { /* handled below */ }
  localStorage.removeItem(PENDING);
  if (!pending || pending.state !== answer.get('state')) return { error: 'Sign-in could not be verified. Please try again.' };
  if (answer.has('error')) {
    if (pending.quiet) return 'retry';
    return { error: answer.get('error') === 'access_denied' ? 'Google sign-in was cancelled.' : `Google sign-in failed (${answer.get('error')}).` };
  }
  const granted = (answer.get('scope') ?? '').split(' ');
  if (SCOPES.some((s) => !granted.includes(s))) return { error: 'Please tick all three boxes on Google’s screen, so stress can be measured.' };
  localStorage.setItem(TOKEN, JSON.stringify({
    value: answer.get('access_token'),
    expires: Date.now() + Number(answer.get('expires_in') ?? 3600) * 1000,
  }));
  return 'ok';
}

// MARK: Requests

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let nextSlot = 0;

export class HealthError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function get(url) {
  for (let attempt = 0; ; attempt++) {
    // Google allows unverified apps 2.5 requests per second.
    const slot = Math.max(nextSlot, Date.now());
    nextSlot = slot + 400;
    await wait(slot - Date.now());
    const value = token();
    if (!value) throw new HealthError(401, 'Signed out');
    const response = await fetch(url, { headers: { Authorization: `Bearer ${value}` } });
    if (response.ok) return response.json();
    if ((response.status === 429 || response.status >= 500) && attempt < 4) {
      await wait(Math.min(Number(response.headers.get('Retry-After')) * 1000 || 2000 * 2 ** attempt, 30_000));
      continue;
    }
    const body = await response.json().catch(() => null);
    throw new HealthError(response.status, body?.error?.message ?? `HTTP ${response.status}`);
  }
}

const snake = (s) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const iso = (t) => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z');

/** All data points of one type. `payload` is its camelCase name, e.g. heartRate. */
async function points(payload, field, from, to) {
  const type = snake(payload).replaceAll('_', '-');
  const path = `${snake(payload)}.${field}`;
  const filter = `${path} >= "${from}" AND ${path} < "${to}"`;
  const size = payload === 'sleep' || payload === 'exercise' ? 25 : 10_000;
  const load = async (method) => {
    const out = [];
    let page = '';
    do {
      const query = new URLSearchParams({ filter, pageSize: size });
      if (page) query.set('pageToken', page);
      const json = await get(`${API}${type}/dataPoints${method}?${query}`);
      out.push(...(json.dataPoints ?? []));
      page = json.nextPageToken ?? '';
    } while (page);
    return out.map((p) => p[payload] ?? p);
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

async function samples(payload, value, from, to) {
  const all = await points(payload, 'sample_time.physical_time', iso(from), iso(to));
  return all.map((p) => [Date.parse(p.sampleTime?.physicalTime), number(p[value])]).filter(([t, v]) => t && v != null);
}
async function daily(payload, value, from, to) {
  const all = await points(payload, 'date', from, to);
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
 * @returns names of the signals that could not be loaded
 */
export async function sync(days, maxHR, progress) {
  const today = dayKey(Date.now());
  const tomorrow = addDays(today, 1);
  const first = addDays(today, -(NIGHT_DAYS - 1));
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

  progress('Loading your nights…', 0);
  await step('sleep', async () => {
    const all = (await points('sleep', 'interval.end_time', iso(nightFrom), iso(Date.now()))).map(parseSleep).filter(Boolean);
    const byDay = Object.groupBy ? Object.groupBy(all, (s) => dayKey(s.end)) : all.reduce((o, s) => ((o[dayKey(s.end)] ??= []).push(s), o), {});
    for (const [key, list] of Object.entries(byDay)) { const d = day(key); if (d) d.sleeps = list.sort((a, b) => a.start - b.start); }
  });
  await step('heart rate variability', async () => {
    const nights = {};
    for (const [t, v] of await samples('heartRateVariability', 'rootMeanSquareOfSuccessiveDifferencesMilliseconds', nightFrom, Date.now())) {
      // Samples after 18:00 belong to the next morning.
      (nights[dayKey(t + 6 * HOUR)] ??= []).push(v);
    }
    let rows = Object.entries(nights).map(([k, v]) => [k, mean(v)]);
    if (!rows.length) rows = await daily('dailyHeartRateVariability', 'averageHeartRateVariabilityMilliseconds', first, tomorrow);
    store('hrv', rows);
  });
  await step('resting heart rate', async () => store('rhr', await daily('dailyRestingHeartRate', 'beatsPerMinute', first, tomorrow)));
  await step('breathing rate', async () => store('resp', await daily('dailyRespiratoryRate', 'breathsPerMinute', first, tomorrow)));
  await step('skin temperature', async () => store('temp', await daily('dailySleepTemperatureDerivations', 'nightlyTemperatureCelsius', first, tomorrow)));
  await step('workouts', async () => {
    const all = await points('exercise', 'interval.civil_start_time', `${first}T00:00:00`, `${tomorrow}T00:00:00`);
    const byDay = {};
    for (const p of all) {
      const start = Date.parse(p.interval?.startTime);
      const end = Date.parse(p.interval?.endTime);
      if (end > start) (byDay[dayKey(start)] ??= []).push({ start, end });
    }
    for (const [key, list] of Object.entries(byDay)) { const d = day(key); if (d) d.workouts = list; }
  });

  const open = Array.from({ length: HEART_DAYS }, (_, i) => addDays(today, -i)).filter((k) => !days[k]?.final);
  let failed = false;
  for (const [i, key] of open.entries()) {
    progress(`Loading heart rate, day ${i + 1} of ${open.length}…`, (i + 1) / (open.length + 1));
    try {
      const from = dayStart(key);
      const to = Math.min(dayStart(addDays(key, 1)), Date.now());
      const heart = await samples('heartRate', 'beatsPerMinute', from, to);
      const steps = (await points('steps', 'interval.start_time', iso(from), iso(to)))
        // A missing count means the band was worn without any steps.
        .map((p) => [Date.parse(p.interval?.startTime), number(p.count) ?? 0]).filter(([t]) => t);
      const d = day(key);
      delete d.rest;
      if (!heart.length) d.restStatus = 'noHeartRate';
      else if (!steps.length) d.restStatus = 'noMovementData';
      else {
        delete d.restStatus;
        d.rest = restWindows(d, days[addDays(key, 1)], heartMinutes(heart), steps, maxHR);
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
  return problems;
}
