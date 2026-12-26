import { addDays, dayKey, dayStart } from '../../web/engine.mjs';

const H = 3_600_000;
const M = 60_000;
const dateOf = (key) => { const [year, month, day] = key.split('-').map(Number); return { year, month, day }; };
const isoOf = (t) => new Date(t).toISOString();

/** Answers like the Google Health API, with invented data. */
export function fakeHealth(url, tempStatus = 200, fitnessStatus = 200) {
  const u = new URL(url);
  const today = dayKey(Date.now());
  const type = u.pathname.split('/')[5];
  const filter = u.searchParams.get('filter');
  const reply = (dataPoints, nextPageToken = '') => ({ status: 200, body: { dataPoints, nextPageToken } });
  const [from, to] = [...filter.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const keys = Array.from({ length: 35 }, (_, i) => addDays(today, -i));
  const daily = (name, field, value) => reply(keys.map((k, i) => ({ [name]: { date: dateOf(k), [field]: value(i) } })));
  if (type === 'sleep') return reply(keys.map((k) => ({ sleep: { interval: { startTime: isoOf(dayStart(k) - H), endTime: isoOf(dayStart(k) + 7 * H) }, summary: { minutesAsleep: '450' }, metadata: { mainSleep: true } } })));
  if (type === 'heart-rate-variability') return reply(keys.map((k, i) => ({ heartRateVariability: { sampleTime: { physicalTime: isoOf(dayStart(k) + 3 * H) }, rootMeanSquareOfSuccessiveDifferencesMilliseconds: i ? 58 + (i % 3) * 2 : 40 } })));
  if (type === 'daily-resting-heart-rate') return daily('dailyRestingHeartRate', 'beatsPerMinute', (i) => String(i ? 54 + (i % 3) : 62));
  if (type === 'daily-respiratory-rate') return daily('dailyRespiratoryRate', 'breathsPerMinute', () => 14.5);
  if (type === 'daily-sleep-temperature-derivations') return tempStatus === 200 ? daily('dailySleepTemperatureDerivations', 'nightlyTemperatureCelsius', () => 34.1) : { status: tempStatus, body: { error: { message: 'no' } } };
  if (type === 'daily-vo2-max') return fitnessStatus === 200 ? daily('dailyVo2Max', 'vo2Max', () => 41.5) : { status: fitnessStatus, body: { error: { message: 'no' } } };
  if (type === 'exercise') return reply([]);
  const start = Date.parse(from);
  const minutes = Math.floor((Date.parse(to) - start) / M);
  const ofDay = (m) => new Date(start + m * M).getHours() * 60 + new Date(start + m * M).getMinutes();
  if (type === 'heart-rate') {
    const all = Array.from({ length: minutes }, (_, m) => ({ heartRate: { sampleTime: { physicalTime: isoOf(start + m * M) }, beatsPerMinute: String(70 + (Math.floor(ofDay(m) / 60) % 3) * 2) } }));
    // Two pages, as with a real day.
    return u.searchParams.get('pageToken') ? reply(all.slice(700)) : reply(all.slice(0, 700), all.length > 700 ? 'p2' : '');
  }
  return reply(Array.from({ length: minutes }, (_, m) => ({ steps: { interval: { startTime: isoOf(start + m * M) }, ...(ofDay(m) === 720 ? { count: '80' } : {}) } })));
}
