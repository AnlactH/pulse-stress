import { addDays, dayKey, dayStart, wakingDay } from '../../web/engine.mjs';

const H = 3_600_000;
const M = 60_000;
const dateOf = (key) => { const [year, month, day] = key.split('-').map(Number); return { year, month, day }; };
const isoOf = (t) => new Date(t).toISOString();

/** What a test can change: hours from midnight to falling asleep, whether averages by minute
 * are offered (or 'empty'), the answer to when the user sat still, and
 * how many days ago the band last sent its data. `match` is one of tennis: {ago, from, to, logged},
 * and `nap` a long one in the afternoon, so many days ago. `totals` is what Google counts as steps by day, or null if it refuses. `awake` are the
 * days, counted back from today, whose resting pulse was worked out without sleep. */
export const fake = { bed: -1, byMinute: true, still: 200, away: 0, match: null, nap: null, totals: 100, awake: [] };

/** Answers like the Google Health API, with invented data. `sent` is the body of a POST request. */
export function fakeHealth(url, tempStatus = 200, fitnessStatus = 200, sent = null) {
  const u = new URL(url);
  const today = dayKey(Date.now());
  const type = u.pathname.split('/')[5];
  const filter = u.searchParams.get('filter');
  const reply = (dataPoints, nextPageToken = '') => ({ status: 200, body: { dataPoints, nextPageToken } });
  const asked = sent && JSON.parse(sent);
  const [from, to] = asked ? [asked.range.startTime, asked.range.endTime] : [...filter.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const keys = Array.from({ length: 35 }, (_, i) => addDays(today, -i));
  const daily = (name, field, value) => reply(keys.map((k, i) => ({ [name]: { date: dateOf(k), [field]: value(i) } })));
  const napDay = fake.nap == null ? null : dayStart(addDays(today, -fake.nap));
  const nap = napDay == null ? [] : [{ sleep: { interval: { startTime: isoOf(napDay + 13 * H), endTime: isoOf(napDay + 16 * H) }, summary: { minutesAsleep: '170' }, metadata: { mainSleep: false } } }];
  const { ago, from: first, to: last, logged } = fake.match ?? {};
  const match = fake.match && [dayStart(addDays(today, -ago)) + first * H, dayStart(addDays(today, -ago)) + last * H];
  if (type === 'sleep') return reply([...nap, ...keys.map((k) => ({ sleep: { interval: { startTime: isoOf(dayStart(k) + fake.bed * H), endTime: isoOf(dayStart(k) + 7 * H) }, summary: { minutesAsleep: '450' }, metadata: { mainSleep: true } } }))]);
  if (type === 'heart-rate-variability') return reply([...nap.map(() => ({ heartRateVariability: { sampleTime: { physicalTime: isoOf(napDay + 14 * H) }, rootMeanSquareOfSuccessiveDifferencesMilliseconds: 12 } })), ...keys.map((k, i) => ({ heartRateVariability: { sampleTime: { physicalTime: isoOf(dayStart(k) + 3 * H) }, rootMeanSquareOfSuccessiveDifferencesMilliseconds: i ? 58 + (i % 3) * 2 : 40 } }))]);
  if (type === 'daily-resting-heart-rate') {
    return reply(keys.map((k, i) => ({ dailyRestingHeartRate: { date: dateOf(k), beatsPerMinute: String(fake.awake.includes(i) ? 71 : i && k !== wakingDay(Date.now()) ? 54 + (i % 3) : 62), dailyRestingHeartRateMetadata: { calculationMethod: fake.awake.includes(i) ? 'ONLY_WITH_AWAKE_DATA' : 'WITH_SLEEP' } } })));
  }
  if (type === 'daily-respiratory-rate') return daily('dailyRespiratoryRate', 'breathsPerMinute', () => 14.5);
  if (type === 'daily-sleep-temperature-derivations') return tempStatus === 200 ? daily('dailySleepTemperatureDerivations', 'nightlyTemperatureCelsius', () => 34.1) : { status: tempStatus, body: { error: { message: 'no' } } };
  if (type === 'daily-vo2-max') return fitnessStatus === 200 ? daily('dailyVo2Max', 'vo2Max', () => 41.5) : { status: fitnessStatus, body: { error: { message: 'no' } } };
  if (type === 'exercise') {
    return reply(match && logged && match[1] <= Date.now() && match[0] >= new Date(from).getTime() ? [{ exercise: {
      interval: { startTime: isoOf(match[0]), endTime: isoOf(match[1]) }, exerciseType: 'TENNIS', displayName: 'Tennis', metricsSummary: { averageHeartRateBeatsPerMinute: '142', activeZoneMinutes: '120' },
    } }] : []);
  }
  // Sitting all day, but on the feet from 15:00 to 16:00.
  if (type === 'sedentary-period') {
    return fake.still !== 200 ? { status: fake.still, body: { error: { message: 'no' } } } : reply(keys.flatMap((k) => [[7, 15], [16, 24 + fake.bed]].map(([a, b]) => [dayStart(k) + a * H, Math.min(dayStart(k) + b * H, Date.now())])).filter(([a, b]) => b > a && a >= Date.parse(from) && a < Date.parse(to))
      .map(([a, b]) => ({ sedentaryPeriod: { interval: { startTime: isoOf(a), endTime: isoOf(b) } } })));
  }
  // The minutes add up to 80, so 100 shows that the total by day is used.
  if (type === 'steps' && u.pathname.endsWith(':dailyRollUp')) {
    if (fake.totals == null) return { status: 404, body: { error: { message: 'no' } } };
    const keyOf = ({ date: d }) => [d.year, d.month, d.day].map((n) => String(n).padStart(2, '0')).join('-');
    const [a, b] = [keyOf(asked.range.start), keyOf(asked.range.end)];
    const played = (k) => (match && dayKey(match[0]) === k ? 70 * Math.round((Math.min(match[1], Date.now()) - match[0]) / M) : 0);
    return { status: 200, body: { rollupDataPoints: keys.filter((k) => k >= a && k < b).map((k) => ({ civilStartTime: { date: dateOf(k) }, civilEndTime: { date: dateOf(addDays(k, 1)) }, steps: { countSum: String(fake.totals + played(k)) } })) } };
  }
  const start = Date.parse(from);
  const arrived = fake.away ? dayStart(addDays(today, 1 - fake.away)) : Infinity;
  const minutes = Math.max(0, Math.floor((Math.min(Date.parse(to), arrived) - start) / M));
  const ofDay = (m) => new Date(start + m * M).getHours() * 60 + new Date(start + m * M).getMinutes();
  if (type === 'heart-rate') {
    const sport = (t) => (!match || t < match[0] ? 0 : t < match[1] ? 70 : 26 * Math.exp((match[1] - t) / (50 * M)));
    const bpm = (m) => 70 + (Math.floor(ofDay(m) / 60) % 3) * 2 + Math.round(sport(start + m * M));
    if (asked) {
      if (!fake.byMinute || !u.pathname.endsWith(':rollUp') || asked.windowSize !== '60s') return { status: 404, body: { error: { message: 'no' } } };
      if (fake.byMinute === 'empty') return { status: 200, body: {} };
      const rolled = Array.from({ length: minutes }, (_, m) => ({ startTime: isoOf(start + m * M), endTime: isoOf(start + (m + 1) * M), heartRate: { beatsPerMinuteAvg: bpm(m), beatsPerMinuteMin: 1, beatsPerMinuteMax: 300 } }));
      return { status: 200, body: asked.pageToken ? { rollupDataPoints: rolled.slice(700) } : { rollupDataPoints: rolled.slice(0, 700), nextPageToken: rolled.length > 700 ? 'p2' : '' } };
    }
    const all = Array.from({ length: minutes }, (_, m) => ({ heartRate: { sampleTime: { physicalTime: isoOf(start + m * M) }, beatsPerMinute: String(bpm(m)) } }));
    // Two pages, as with a real day.
    return u.searchParams.get('pageToken') ? reply(all.slice(700)) : reply(all.slice(0, 700), all.length > 700 ? 'p2' : '');
  }
  return reply(Array.from({ length: minutes }, (_, m) => ({ steps: { interval: { startTime: isoOf(start + m * M) }, ...(ofDay(m) === 720 ? { count: '80' } : match && start + m * M >= match[0] && start + m * M < match[1] ? { count: '70' } : {}) } })));
}
