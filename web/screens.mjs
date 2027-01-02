// The four screens and what surrounds them. Everything here only turns the state into
// HTML, so it can be tested without a browser. Taps are handled in app.mjs.
import { FULL_DAY, HOUR, SIGNALS, addDays, agreement, dayKey, dayOf, dayStart, debtNights, debtOf, levelOf, mainSleep, mean, measuredAt, nightReading, nightValue, OWN, ownShare, sd, sleepDebts, sleepNeed, sleepRange, swingOfSum, wakingDay } from './engine.mjs';
import { awaitingCode, redirectURI, secret, staysSignedIn } from './health.mjs';
import { AGE_DAYS, AGE_SETTLED, AGE_WEEKS, NEED, YOUNGEST, ageOn, enoughSteps, fitnessAge, fitnessTrend } from './personal.mjs';
import { DRINKS, FEWEST, HABITS, LONG_NIGHTS, NAP, ON_TIME, PLANS, TRACE, TYPICAL, WEEK, WITH, WITHOUT, amountFor, amountOf, bodyWater, caffeineOf, drankBefore, effectOf, highest, hoursBefore, leftAt, napPlan, nextPlan, rhythm, weekBefore, longSleep } from './habits.mjs';
import { foods, hadOn } from './food.mjs';
import { FULL, HALF, clamp, color, dots, f1, icon, matrix, person, shape, tip, tipWidth } from './draw.mjs';

export const FIRST = 6; // the day is shown from this hour to midnight, or later on a late night
const COLUMNS = (24 - FIRST) * 4;
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const FEEL = ['Calm', 'Okay', 'So-so', 'Tense', 'Stressed'];
const FEEL_COLOR = ['low', 'low', 'usual', 'raised', 'high'];
const VERDICT = { low: 'below normal', usual: 'about normal', raised: 'above normal', high: 'far above normal' };

// MARK: Words

const today = () => wakingDay(Date.now());
const formats = {}; // making one takes long, so each is made once
const format = (d, style) => (formats[JSON.stringify(style)] ??= new Intl.DateTimeFormat([], style)).format(d);
const time = (d, style) => esc(format(d, style).replace(/\s/g, '\u00a0')); // no line break before AM and PM
export const clock = (t) => time(new Date(t), { hour: 'numeric', minute: '2-digit' });
/** Hours from midnight as a time on the clock: -0.5 is 11:30 PM. */
const onClock = (h) => time(new Date(2026, 0, 1, 0, Math.round(h * 60)), { hour: 'numeric', minute: '2-digit' });
/** The same to 5 minutes, for times that are only an estimate. */
const about = (h) => onClock(Math.round(h * 12) / 12);
const hour = (h) => time(new Date(2026, 0, 1, h), { hour: 'numeric' });
const date = (key, style) => esc(format(new Date(dayStart(key)), style));
const LONG = { weekday: 'long', month: 'short', day: 'numeric' };
const dayName = (key, style = LONG) => (key === today() ? 'Today' : date(key, style));
export const daysAgo = (key) => Math.round((dayStart(today()) - dayStart(key)) / 86_400_000);
const list = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] ?? '');
/** Ends a sentence. Some regions write 3 p.m., which brings the full stop along. */
const stop = (s) => (s.endsWith('.') ? s : `${s}.`);
const soft = (s) => `<span class="soft-ink">${s}</span>`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isUsual = (score) => levelOf(score) === 'usual';
const isGood = (score) => levelOf(score) === 'low';
const isBad = (score) => !isUsual(score) && !isGood(score);

// MARK: Building blocks

const card = (name, title, right, body) => `<section><div class="line"><h2><span class="badge">${icon(name)}</span>${title}</h2>${right ? `<span class="soft">${right}</span>` : ''}</div>${body}</section>`;
const heading = (title, text, small = '') => `<div class="heading"><h1>${title}</h1><p>${text}</p>${small && `<p class="soft">${small}</p>`}</div>`;

const before = {}; // what was chosen when the page was last drawn, for the animations
/** A pill with one choice. items: [[value, label, chosen, title?], ...] */
function pill(name, label, items, extra = '') {
  const now = items.findIndex((x) => x[2]);
  const from = before[name] ?? now;
  before[name] = now;
  return `<div class="pill ${extra}" role="group" aria-label="${label}" style="--n:${items.length};--i:${now};--from:${from}">${items
    .map(([value, text, chosen, title]) => (value === 'check-in' ? text : `<button data-${name}="${value}" aria-pressed="${chosen}"${title ? ` aria-label="${title}"` : ''}>${text}</button>`)).join('')}</div>`;
}

/** Rows that open on tap, one at a time. rows: [[id, title, right, content], ...] */
function folds(name, open, rows) {
  const fresh = before[name] !== open; // fade in once, not each time the page is drawn
  before[name] = open;
  return `<div class="folds">${rows.map(([id, title, right, content]) => `<div><button data-${name}="${id}" aria-expanded="${open === id}"><span>${title}</span><span class="soft">${right}</span>${icon('down')}</button>${open === id ? `<div class="answer${fresh ? ' fresh' : ''}">${content}</div>` : ''}</div>`).join('')}</div>`;
}

/** The dotted line across a chart at what is normal, and its legend. The same on every chart. */
const level = (y) => `<line x1="0" x2="306" y1="${y}" y2="${y}" stroke="#fff" stroke-opacity=".4" stroke-dasharray="2 4"/>`;
const legend = (text) => `<span class="key"><svg width="18" height="2" viewBox="0 0 18 2" aria-hidden="true"><line x2="18" y1="1" y2="1" stroke="#fff" stroke-opacity=".7" stroke-dasharray="2 4"/></svg>${text}</span>`;

// MARK: Reading the data

/** The night signals in the order of the body, from head to skin. `high` explains a high stress score, `low` a low one. */
export const NIGHT = [
  { key: 'sleep', name: 'Sleep', organ: 'brain', unit: ' h', digits: 1, bad: 'short sleep', high: 'Less time to recover.', low: 'More time to recover.' },
  { key: 'resp', name: 'Breathing', organ: 'lungs', unit: ' a min', digits: 1, bad: 'fast breathing', high: 'Faster than usual can mean strain or a cold coming on.', low: 'Slow and steady.' },
  { key: 'hrv', name: 'HRV', organ: 'heart', unit: ' ms', digits: 0, bad: 'low HRV', high: 'Heart rate variability is the change between beats. Lower than usual points to strain or short recovery.', low: 'Heart rate variability is the change between beats. Higher than usual points to good recovery.' },
  { key: 'rhr', name: 'Resting pulse', organ: 'heart', unit: ' bpm', digits: 0, bad: 'a high resting pulse', high: 'At rest, your heart beat faster than usual. Stress, short recovery or an illness can do this.', low: 'At rest, your heart was calmer than usual.' },
  { key: 'temp', name: 'Skin', organ: 'skin', unit: ' °C', digits: 1, bad: 'warm skin', high: 'Warmer than usual. A warm room, blankets or an illness can do this.', low: 'Cooler than usual, often just from a cooler room.' },
];
const reading = (s, key, signal) => nightReading(s.data.days, key, signal.key, s.results[key]?.night.components);

/** Scores in quarter hours from 6:00 to midnight, or to the full hour after falling asleep, with gaps. */
export function columns(day) {
  const windows = day?.daytime.windows ?? [];
  const last = Math.max(COLUMNS, ...windows.map((w) => w.slot + 1 - FIRST * 4));
  const out = Array(Math.ceil(last / 4) * 4).fill(null);
  for (const w of windows) if (w.slot >= FIRST * 4) out[w.slot - FIRST * 4] = w;
  return out;
}
const byHour = (day) => {
  const all = columns(day);
  return Array.from({ length: all.length / 4 }, (_, h) => { const v = all.slice(h * 4, h * 4 + 4).filter(Boolean); return v.length ? mean(v.map((w) => w.score)) : null; });
};

// MARK: Today

function reason(day) {
  if (!day) return 'No data for this day. Wear your Fitbit, open the Google Health app so it syncs, then sync here.';
  const { status, days } = day.daytime;
  if (status === 'calibrating') {
    if (day.date !== today()) return 'There were too few earlier days for a score on this day.';
    const left = 5 - days;
    return `Your Fitbit is connected. The first score needs 5 earlier days and should come ${left === 1 ? 'tomorrow' : `in about ${left} days`}, if you keep wearing the band.`;
  }
  return {
    tooLittleRest: 'The day score needs about two hours of sitting still.',
    noHeartRate: 'No heart rate arrived for this day yet.',
    noMovementData: 'There is no step data for this day, so walking can’t be told apart from stress.',
  }[status] ?? '';
}

/** Signs of an illness. Alcohol raises the same readings, so after a logged drink they say nothing. */
const sickOn = (s, key) => Boolean(s.results[key]?.night.sick) && !drankBefore(s.data.days, s.data.drinks, key, s.data).alcohol.length;

/** What was logged the day before and can explain the readings that were worse. */
function because(s, key, signals) {
  const { alcohol, caffeine } = drankBefore(s.data.days, s.data.drinks, key, s.data);
  if (alcohol.length) return 'You logged alcohol before it, which can do this.';
  const cup = caffeine.at(-1);
  return cup && signals.includes('sleep') ? `You logged caffeine ${((mainSleep(s.data.days[key]).start - cup.t) / HOUR).toFixed(1)} h before bed, which can shorten sleep.` : '';
}

function summary(s, key) {
  const day = s.results[key];
  if (day?.score == null) return reason(day);
  const out = [];
  const night = key === today() ? 'last night' : 'the night before';
  const sick = sickOn(s, key);
  if (sick) out.push(`Skin temperature, breathing and pulse were all up ${night}. Alcohol or a hot room can do this too.`);
  if (day.daytime.windows.length) {
    const hours = byHour(day);
    const peaks = hours.map((v, h) => [h, v]).filter(([h, v]) => isBad(v ?? 0) && !(hours[h - 1] >= v) && !(hours[h + 1] > v))
      .sort((a, b) => b[1] - a[1]).slice(0, 2).sort((a, b) => a[0] - b[0]).map(([h]) => hour(h + FIRST));
    out.push(peaks.length ? day.daytime.episodes.length ? `${sick ? 'Stress' : 'It'} peaked around ${stop(list(peaks))}` : `The highest ${peaks.length > 1 ? 'hours were' : 'hour was'} around ${list(peaks)}, nothing unusual.` : `No high stretches${key === today() ? ' so far' : ''}.`);
  }
  if (day.night.score != null && !sick) {
    const worse = day.night.components.filter((c) => isBad(c.score)).sort((a, b) => b.score * SIGNALS[b.signal].weight - a.score * SIGNALS[a.signal].weight);
    const bad = worse.slice(0, 2).map((c) => NIGHT.find((n) => n.key === c.signal).bad);
    const Night = night[0].toUpperCase() + night.slice(1);
    out.push(bad.length ? `${Night} brought ${list(bad)}.` : isGood(day.night.score) ? `You recovered well ${night}.` : `${Night} was about your usual.`);
    const why = bad.length && because(s, key, worse.map((c) => c.signal));
    if (why) out.push(why);
  }
  if (day.daytime.score == null) out.push(reason(day));
  return out.join(' ');
}

function week(s) {
  const last = Math.floor(daysAgo(s.ui.picked) / 7) * 7 + 6;
  const width = 306 / 7;
  const y = (score) => f1(79 - score * 0.7);
  const cells = Array.from({ length: 7 }, (_, i) => {
    const key = addDays(today(), i - last);
    const score = s.results[key]?.score;
    const on = key === s.ui.picked;
    const x = f1((i + 0.5) * width);
    return `${on ? `<rect x="${f1(i * width)}" y="0" width="${f1(width)}" height="126" rx="16" fill="#fff" fill-opacity=".12"/>` : ''}
      <line x1="${x}" x2="${x}" y1="8" y2="82" stroke="#fff" stroke-opacity="${on ? 0.9 : 0.22}" stroke-dasharray="3 3"/>
      ${score == null ? '' : `<circle cx="${x}" cy="${y(score)}" r="${on ? 6.5 : 5}" fill="${on ? 'var(--pick)' : isUsual(score) ? 'var(--even)' : color(score)}"/>`}
      <text class="${on ? 'on' : ''}" x="${x}" y="101" text-anchor="middle">${dayName(key, { weekday: 'short' })}</text><text class="${on ? 'on' : ''}" x="${x}" y="117" text-anchor="middle">${date(key, { day: 'numeric' })}</text>
      <rect class="hit" data-day="${key}" tabindex="0" role="button" aria-label="${dayName(key)}: ${score == null ? 'no score' : Math.round(score)}" x="${f1(i * width)}" y="0" width="${f1(width)}" height="126" rx="16"/>`;
  }).join('');
  return `<div class="slider" data-slide="day"><svg viewBox="0 0 306 126" role="group" aria-label="Score by day">${level(y(50))}${cells}</svg></div>`;
}

function scoreCard(s) {
  const key = s.ui.picked;
  const day = s.results[key];
  const when = `<span class="when">${key === today() ? `Today, ${date(key, { month: 'short', day: 'numeric' })}` : date(key, LONG)}</span>`;
  if (day?.score == null) {
    const had = day?.daytime.status === 'calibrating' ? day.daytime.days : null;
    return card('activity', 'Stress score', when, `${had == null ? '' : `<div class="line"><span class="mid">${had}${soft(' of 5 days')}</span></div><div class="steps" aria-hidden="true">${[0, 1, 2, 3, 4].map((i) => `<i class="${i < had ? 'done' : ''}"></i>`).join('')}</div>`}${week(s)}`);
  }
  const [night, daytime] = [day.night.score, day.daytime.score];
  const parts = [night != null && `Night ${Math.round(night)}`, daytime != null && `Day ${Math.round(daytime)}`].filter(Boolean).join(' • ');
  return card('activity', 'Stress score', when, `<div class="amount"><span><span class="big">${Math.round(day.score)}</span><span class="of"> /100</span></span><p class="soft">${parts} • Normal is 50</p></div>${week(s)}`);
}

// The marker that follows a finger: a line and a label, each moved by its own place in percent of the chart.
const TIP = 122;
const MARKER = `<svg class="pin" viewBox="0 0 306 148" aria-hidden="true"><line x1="0" x2="0" y1="38" y2="125" stroke="#fff" stroke-dasharray="3 3"/></svg>
      <svg class="pin" viewBox="0 0 306 148" aria-hidden="true">${tip(TIP / 2, TIP, 306, '', '')}</svg>`;
const along = (x) => ({ line: f1((x / 306) * 100), label: f1((clamp(x - TIP / 2, 0, 306 - TIP) / 306) * 100) });

const dayChart = (s) => {
  const key = s.ui.picked;
  const day = s.results[key];
  if (!day?.daytime.windows.length) return '';
  const all = columns(day);
  const pitch = 306 / all.length;
  const x = (h) => f1((h - FIRST) * 4 * pitch);
  const checks = s.data.checkIns.filter((c) => dayOf(c.t, s.data.days) === key).map((c) => ((c.t - dayStart(key)) / HOUR - FIRST) * 4 * pitch).filter((at) => at >= 0 && at <= 306);
  const labels = [[x(FIRST), FIRST, 'start'], [x(12), 12, 'middle'], [x(18), 18, 'middle'], [x(24), 24, all.length > COLUMNS + 4 ? 'middle' : 'end']].map(([x, h, anchor]) => `<text x="${x}" y="147" text-anchor="${anchor}">${hour(h)}</text>`).join('');
  const spot = (t) => clamp(((t - dayStart(key)) / HOUR - FIRST) * 4 * pitch, 0, 306);
  const sport = day.sport.filter((e) => spot(e.end) > 0);
  const bands = sport.map((e) => `<rect x="${f1(spot(e.start))}" y="38" width="${f1(Math.max(spot(e.end) - spot(e.start), 2))}" height="87" rx="4" fill="#fff" fill-opacity=".1"/>`).join('');
  const entry = (time, what) => `<div class="line"><span class="soft">${time}</span><span>${what}</span></div>`;
  const entries = (list) => plural(list.length, 'entry', 'entries');
  const done = sport.map((e) => entry(`${clock(e.start)} - ${clock(e.end)}`, esc(e.name ?? 'Exercise')));
  const drank = s.data.drinks.filter((d) => dayOf(d.t, s.data.days) === key).sort((a, b) => a.t - b.t).map((d) => entry(clock(d.t), `${amountOf(d.what, d.amount)}${d.what === 'caffeine' ? ' caffeine' : ''}`));
  const rows = [done.length && ['sport', 'Activity', entries(done), done.join('')], drank.length && ['on', 'Logged', entries(drank), drank.join('')]].filter(Boolean);
  const long = day.daytime.episodes.map((e) => `${clock(e.start)} - ${clock(e.end)}`);
  return card('clock', 'Through the day', legend('Normal'),
    `<div class="slider" data-marker="day"><svg id="day" viewBox="0 0 306 148" tabindex="0" role="slider" aria-label="Time of day" aria-valuemin="0" aria-valuemax="${all.length - 1}" aria-valuenow="0">
      ${bands}<g transform="translate(0 40)">${matrix(all.map((w) => w?.score ?? null), pitch, Math.round(85 / pitch))}</g>
      ${level(82.5)}
      ${checks.map((at) => `<circle cx="${f1(at)}" cy="131" r="3.4" fill="var(--pick)"/>`).join('')}${labels}</svg>
      ${MARKER}</div>
    <div class="line soft"><span aria-live="polite">Slide across to see any time</span>${checks.length ? '<span class="key"><i class="spot"></i>Check-in</span>' : ''}</div>
    ${long.length ? `<p>${soft('Unusually high:')} ${stop(list(long))}</p>` : ''}${rows.length ? folds('logged', s.ui.logged, rows) : ''}`);
};

/** The line and label at one quarter hour of the day chart. `line` and `label` are places in percent of its width. */
export function pin(s, column) {
  const key = s.ui.picked;
  const all = columns(s.results[key]);
  const w = all[column];
  const x = ((column + 0.5) * 306) / all.length;
  const time = dayStart(key) + (FIRST + column / 4) * HOUR;
  const during = !w && s.results[key]?.sport.find((e) => time + 7.5 * 60_000 >= e.start && time + 7.5 * 60_000 < e.until);
  const over = during && time + 7.5 * 60_000 >= during.end;
  const [title, text] = w ? [`Stress ${Math.round(w.score)}`, `${clock(time)}, ${Math.round(w.bpm)} bpm`] : [during ? (over ? 'Settling' : during.name ?? 'Exercise') : 'No reading', clock(time)];
  return {
    ...along(x),
    title,
    text,
    readout: w ? 'Each column is 15 minutes' : during ? (over ? 'Your pulse was still coming down' : 'Exercise is no stress, so it is left out') : time > Date.now() ? 'Still to come' : 'Moving, asleep or not worn',
    spoken: `${title}, ${text}`,
  };
}

/** A row that opens on tap, one at a time. */
const more = (s, id, name, title, small, value, body) => {
  const open = s.ui.more === id;
  return `<section class="debt"><button data-more="${id}" aria-expanded="${open}"><h2><span class="badge">${icon(name)}</span><span>${title}<br><small class="soft">${small}</small></span></h2><span class="mid">${value}</span>${icon('down')}</button>${open ? body : ''}</section>`;
};

/** Time without moving while awake. It is also what the day score looks at. */
function seated(s) {
  const key = s.ui.picked;
  const { sat, steps } = s.data.days[key] ?? {};
  if (sat == null) return '';
  // Days on which the band was hardly worn say little.
  const before = Object.keys(s.data.days).filter((k) => k < key).sort().slice(-14).map((k) => s.data.days[k]).filter((d) => (d.worn ?? 600) >= 600);
  const average = (field) => { const known = before.map((d) => d[field]).filter((v) => v != null); return known.length >= 5 ? mean(known) : null; };
  const [usual, walked] = [average('sat'), average('steps')];
  const often = usual != null && `usually ${inHours(usual)} a day`;
  const small = key === today() ? `So far${often ? `, ${often}` : ''}` : often ? often[0].toUpperCase() + often.slice(1) : 'Awake without moving';
  const count = (n) => (n == null ? '–' : Math.round(n).toLocaleString());
  // The two numbers of the study are the middle of 15,327 people (Zheng 2026).
  return more(s, 'sitting', 'seat', 'Sitting', small, `${(sat / 60).toFixed(1)}<small class="soft"> h</small>`, `<table class="nights wide"><thead><tr><th scope="col"></th><th scope="col">${key === today() ? 'Today' : 'This day'}</th><th scope="col">Usual</th><th scope="col">Others</th></tr></thead>
    <tbody><tr><th scope="row">Sitting</th><td>${inHours(sat)}</td><td>${usual == null ? '–' : inHours(usual)}</td><td>11.6 h</td></tr><tr><th scope="row">Steps</th><td>${count(steps)}</td><td>${count(walked)}</td><td>${count(7416)}</td></tr></tbody></table>`);
}

const inHours = (minutes) => `${(minutes / 60).toFixed(1)} h`;

const hasAge = (s) => s.data.age >= 1 && s.data.age <= 110;
/** 480 -> "8 h", 450 -> "7.5 h" */
const neat = (minutes) => `${+(minutes / 60).toFixed(1)} h`;
/** 384 -> "6h 24m" */
const exact = (minutes) => [Math.floor(minutes / 60) && `${Math.floor(minutes / 60)}h`, (minutes % 60 || minutes < 60) && `${minutes % 60}m`].filter(Boolean).join(' ');
const needs = (s) => `${hasAge(s) ? `At ${esc(s.data.age)}, you` : 'Adults'} need ${neat(sleepNeed(s.data.age))} a night`;

/** What each night added to the debt of a day, the newest first. */
function nightByNight(s, key) {
  const nights = debtNights(s.data.days, key, s.data.age);
  const rows = nights.map(({ date: k, slept, missing }) => `<tr><th scope="row">${dayName(k, { weekday: 'short', month: 'short', day: 'numeric' })}</th><td>${exact(slept)}</td><td class="${missing > 0 ? 'more' : missing < 0 ? 'less' : ''}">${missing > 0 ? '+' : missing < 0 ? '−' : ''}${exact(Math.abs(missing))}</td></tr>`).reverse();
  return `<table class="nights"><thead><tr><th scope="col">Night</th><th scope="col">Slept</th><th scope="col">Owed</th></tr></thead><tbody>${rows.join('')}</tbody>
    <tfoot><tr><th scope="row">${plural(nights.length, 'night')}</th><td>${exact(nights.reduce((a, n) => a + n.slept, 0))}</td><td>${exact(debtOf(nights))}</td></tr></tfoot></table>
    <p class="soft">Your last 14 nights count, and older ones drop out. Longer nights pay the debt back. Only the time asleep counts, which is less than the time in bed.</p>`;
}

function sleepDebt(s) {
  const debt = sleepDebts(s.data.days, s.data.age)[s.ui.picked];
  if (debt == null) return '';
  const open = s.ui.nights === 'on';
  return `<section class="debt"><button data-nights="on" aria-expanded="${open}"><h2><span class="badge">${icon('bed')}</span><span>Sleep debt</span></h2><span class="mid">${debt < 3 ? 'None' : `${(debt / 60).toFixed(1)}<small class="soft"> h</small>`}</span>${icon('down')}</button>${open ? nightByNight(s, s.ui.picked) : ''}</section>`;
}

/** Only after more sleep than is recommended. Long sleep goes with illness, but may not be the cause of it. */
function tooLong(s) {
  const long = longSleep(s.data.days, s.ui.picked, s.data.age);
  if (!long) return '';
  const { slept, longest, average, often, nights } = long;
  return more(s, 'long', 'moon', 'Long sleep', nights > 1 ? `${nights}-night average ${exact(average)}` : `More than ${neat(longest)}`, exact(slept), `<p class="soft">An illness or low mood can make you sleep more.${often ? ' If you are still tired after it, ask a doctor.' : ''}</p>`);
}

/** When the night began, next to the usual time. */
function bedtime(s) {
  const usual = rhythm(s.data.days, s.ui.picked);
  const night = usual?.nights.at(-1);
  if (night?.date !== s.ui.picked) return '';
  return `<section class="slim"><h2><span class="badge">${icon('clock')}</span><span>Bedtime<br><small class="soft">${late(night.off)} your usual ${onClock(usual.bed)}</small></span></h2><span class="mid">${onClock(night.bed)}</span></section>`;
}
/** "1h 8m later than", or "Within 30 min of" */
const late = (off) => (Math.abs(off) <= ON_TIME ? `Within ${ON_TIME} min of` : `${exact(Math.abs(off))} ${off > 0 ? 'later' : 'earlier'} than`);

/** Whether a nap would help today, how long and when. */
function nap(s) {
  const plan = s.ui.picked === today() && napPlan(s.data.days, s.data.plans, s.now, s.data.age);
  if (!plan) return '';
  const { status, slept, short, match, minutes, start, from, to } = plan;
  const least = sleepRange(s.data.age)[0];
  const [small, value] = {
    taken: () => [`At ${clock(start)}`, `${minutes}<small class="soft"> min</small>`],
    none: () => [`You slept ${exact(slept)}`, 'Not needed'],
    late: () => [`Best before ${clock(to)}`, 'Too late'],
    open: () => [`${from > s.now ? clock(from) : 'Now'} - ${clock(to)}`, `${minutes.join('-')}<small class="soft"> min</small>`],
  }[status]();
  const why = short ? `You slept ${exact(slept)}, and at least ${least} h are recommended.` : match ? 'You have a match today.' : `A nap is suggested after less than ${least} h of sleep, or on the day of a match.`;
  const how = status !== 'open' ? '' : match ? `Naps of ${NAP.match.join(' to ')} minutes helped athletes most. Be up at least an hour before you play, as you are slower right after.`
    : 'After a short night, 10 minutes of sleep helped right away and 20 a little later. After 30, people were groggy at first, so set an alarm.';
  return more(s, 'nap', 'moon', 'Nap', small, value, `<p>${why}${how && ` ${how}`}</p>${status === 'open' ? '<p class="soft">If you fall asleep later at night because of it, skip it.</p>' : ''}`);
}

/** The next big day and the nights before it. */
function ahead(s) {
  const key = s.ui.picked;
  const plan = nextPlan(s.data.plans, key);
  const left = plan ? Math.round((dayStart(plan.date) - dayStart(key)) / 86_400_000) : 0;
  if (!plan || (key !== today() && left)) return '';
  const { goal, nights, average, bed, rise } = weekBefore(s.data.days, plan, key, s.data.age);
  const when = key !== today() ? 'on this day' : ['today', 'tomorrow'][left] ?? `in ${left} days`;
  const short = nights.length && nights.at(-1) < goal - 60;
  const text = left ? bed != null && `${neat(goal)} tonight would mean going to bed around ${about(bed)}, if you get up at your usual ${stop(about(rise))}`
    : plan.kind !== 'match' && short && 'In a study of students, one short night right before a test made no difference. The week before did.';
  return card('flag', `${PLANS[plan.kind]} ${when}`, date(plan.date, { weekday: 'short', month: 'short', day: 'numeric' }), `
    <div class="amount"><span><span class="big">${average == null ? '–' : (average / 60).toFixed(1)}</span><span class="of"> /${neat(goal)}</span></span><p class="soft">${nights.length ? `Slept on average, ${nights.length} of ${WEEK} nights` : `The ${WEEK} nights before count, starting tonight`}</p></div>
    <div class="steps" aria-hidden="true">${Array.from({ length: WEEK }, (_, i) => `<i class="${i < nights.length ? 'done' : ''}"></i>`).join('')}</div>${text ? `<p>${text}</p>` : ''}`);
}

const ROW = 52;
/** What to tap on the body: value, x, y, radius x, radius y. */
const NIGHT_HITS = [['temp', 0, 64, 17, 42], ['temp', -27, 64, 8, 32], ['temp', 27, 64, 8, 32], ['sleep', 0, 9, 10, 13], ['resp', 0, 45, 14.5, 13], ['heart', 2.4, 50, 7.5, 9]];

function lastNight(s) {
  const key = s.ui.picked;
  const all = Object.fromEntries(NIGHT.map((n) => [n.key, reading(s, key, n)]));
  if (NIGHT.every((n) => all[n.key].value == null)) return '';
  const chosen = s.ui.organ === 'heart' ? ['hrv', 'rhr'] : s.ui.organ ? [s.ui.organ] : [];
  const heart = (chosen.length === 1 && ['hrv', 'rhr'].includes(chosen[0]) ? chosen : ['hrv', 'rhr']).map((k) => all[k].score).filter((v) => v != null);
  const tint = (score) => (score == null ? undefined : color(score));
  const skin = all.temp.score;
  const row = (n) => NIGHT.findIndex((x) => x.key === n);
  const picture = person({
    height: HALF, scale: 2.35, name: 'organ', hits: NIGHT_HITS,
    colors: { brain: tint(all.sleep.score), lungs: tint(all.resp.score), heart: tint(heart.length ? Math.max(...heart) : null), skin: skin == null || isUsual(skin) ? undefined : color(skin) },
    lit: chosen.length ? NIGHT[row(chosen[0])].organ : null,
    pointAt: chosen.length ? [((row(chosen[0]) + row(chosen.at(-1))) / 2 + 0.5) * ROW, 4] : null,
    rates: { heart: 60 / (all.rhr.value ?? 60), lungs: 60 / (all.resp.value ?? 14) },
  });
  const rows = NIGHT.map((n) => {
    const { value, usual, score } = all[n.key];
    const joined = s.ui.organ === 'heart' ? { hrv: ' upper', rhr: ' lower' }[n.key] ?? '' : '';
    return `<button class="reading${joined}" data-organ="${n.key}" aria-pressed="${chosen.includes(n.key)}"><span class="line soft"><span>${n.name}</span><span>${usual == null ? '' : usual.toFixed(n.digits)}</span></span>
      <span class="value"${score == null || isUsual(score) ? '' : ` style="color:${color(score)}"`}>${value == null ? '–' : value.toFixed(n.digits)}<small>${value == null ? '' : n.unit}</small></span></button>`;
  }).join('');
  return card('moon', key === today() ? 'Last night' : 'The night before', NIGHT.some((n) => all[n.key].usual != null) ? '<span class="usual">Your usual</span>' : '', `<div class="split tight">${picture}<div>${rows}</div></div><p class="tell" aria-live="polite">${tellNight(s, all)}</p>`);
}

/** "15 below your usual 55 ms", or null when it is within the usual range. */
const away = (n, { value, usual, score }) => (isUsual(score) ? null : `${Math.abs(value - usual).toFixed(n.digits)} ${value > usual ? 'above' : 'below'} your usual`);

const TAKEN_OUT = soft(' What your exercise the day before usually does is already taken out.');

function tellNight(s, all) {
  const pick = s.ui.organ;
  const scored = NIGHT.filter((n) => all[n.key].score != null);
  if (!pick) {
    if (!scored.length) return soft('After 5 nights, these are compared with your usual.');
    const bad = scored.filter((n) => isBad(all[n.key].score)).map((n) => n.name).map((name, i) => (i && name !== 'HRV' ? name.toLowerCase() : name));
    return `${bad.join() === 'Skin' ? 'Skin was warmer than your usual.' : bad.length ? `${list(bad)} ${bad.length > 1 ? 'were' : 'was'} worse than your usual.` : 'Nothing was clearly worse than your usual.'}${sickOn(s, s.ui.picked) ? ` ${soft('Together, these fit an illness better than stress.')}` : ''}`;
  }
  if (pick === 'heart') {
    const [hrv, rhr] = [NIGHT[2], NIGHT[3]].map((n) => [n, all[n.key]]);
    if (hrv[1].score != null && rhr[1].score != null) {
      const say = ([n, r]) => away(n, r) ?? 'about your usual';
      const bad = [hrv, rhr].filter(([, r]) => isBad(r.score)).length;
      const good = [hrv, rhr].some(([, r]) => isGood(r.score));
      return `HRV was ${say(hrv)}, resting pulse ${say(rhr)}. ${soft(bad > 1 ? 'Both point to strain or short recovery.' : bad ? 'One of the two points to strain.' : good ? 'Your heart recovered well.' : 'A normal night for your heart.')}${hrv[1].part?.sport || rhr[1].part?.sport ? TAKEN_OUT : ''}`;
    }
  }
  const n = NIGHT.find((x) => x.key === (pick === 'heart' ? 'hrv' : pick));
  const r = all[n.key];
  if (r.value == null) return soft(`No ${n.name === 'HRV' ? 'HRV' : n.name.toLowerCase()} reading for this night.`);
  if (r.score == null) return soft('After 5 nights, this is compared with your usual.');
  const tinted = (text) => `<span${isUsual(r.score) ? '' : ` style="color:${color(r.score)}"`}>${text}</span>`;
  const off = away(n, r);
  return `${off ? `${tinted(`${off} ${r.usual.toFixed(n.digits)}${n.unit}.`)} ${soft(isBad(r.score) ? n.high : n.low)}` : `${n.name} is in your usual range, around ${r.usual.toFixed(n.digits)}${n.unit}.`}${r.part?.sport ? TAKEN_OUT : ''}`;
}

const round = (attributes, name, label, off) => `<button class="round" ${attributes} aria-label="${label}"${off ? ' disabled' : ''}>${icon(name)}</button>`;
const syncButton = (s) => (s.demo ? '' : round('data-do="sync"', 'sync', 'Sync', s.busy));
const progress = (s) => `<span id="progress" aria-live="polite">${esc(s.busy)}</span>`;
/** "4:12 PM", or the date when it was not today. */
const moment = (t) => (wakingDay(t) === today() ? clock(t) : date(dayKey(t), { month: 'short', day: 'numeric' }));

function todayScreen(s) {
  const key = s.ui.picked;
  const day = s.results[key];
  const oldest = Object.keys(s.data.days).sort()[0] ?? key;
  const synced = s.data.syncedAt ? `, updated ${moment(s.data.syncedAt)}` : '';
  const status = s.busy ? progress(s) : `<span>${key === today() ? `Today${synced}` : date(key, LONG)}</span>`;
  const loading = s.busy && !s.data.syncedAt;
  const title = loading ? 'Loading your Fitbit data' : sickOn(s, key) ? `You may ${key === today() ? 'be' : 'have been'} getting sick` : day?.score != null ? `Stress ${key === today() ? 'is' : 'was'} ${VERDICT[levelOf(day.score)]}` : day?.daytime.status === 'calibrating' && key === today() ? 'Learning your normal' : 'No score yet';
  return `<div class="top">${status}<span class="buttons">${syncButton(s)}${round('data-go="-1"', 'left', 'Previous day', key <= oldest)}${round('data-go="1"', 'right', 'Next day', key >= today())}</span></div>
    ${heading(title, loading ? 'The first time takes about a minute. Please keep this page open.' : summary(s, key), key === today() ? freshness(s) : '')}${s.demo ? '' : finish()}${loading ? '' : scoreCard(s)}${dayChart(s)}${caffeineCard(s)}${seated(s)}${lastNight(s)}${sleepDebt(s)}${tooLong(s)}${nap(s)}${bedtime(s)}${ahead(s)}`;
}

// MARK: Trends

const METRICS = [['stress', 'Stress'], ['hrv', 'HRV'], ['rhr', 'Pulse'], ['sleep', 'Sleep']];

/** The days of a chart with a white column behind the chosen one. All charts on the page show the same day. */
function across(s) {
  const count = s.ui.range;
  const keys = Array.from({ length: count }, (_, i) => addDays(today(), i - count + 1));
  const at = keys.includes(s.ui.pick) ? s.ui.pick : keys.at(-1);
  const width = 306 / count;
  const middle = (keys.indexOf(at) + 0.5) * width;
  const wide = Math.max(width, 16);
  // Every day has its letter, with 30 days every fifth its date. The month is below the first of them, and below the first of a new month.
  const dated = keys.filter((k) => count === 14 || daysAgo(k) % 5 === 0);
  const center = (k) => clamp((keys.indexOf(k) + 0.5) * width, 8, 298);
  const starts = dated.filter((k, i) => k.slice(0, 7) !== dated[i - 1]?.slice(0, 7));
  const named = starts.filter((k, i) => !starts[i + 1] || center(starts[i + 1]) - center(k) > 32); // otherwise the two would touch
  return {
    count, keys, at, width, middle,
    highlight: (y, height) => `<rect x="${f1(clamp(middle - wide / 2, 0, 306 - wide))}" y="${y}" width="${f1(wide)}" height="${height}" rx="8" fill="#fff" fill-opacity=".12"/>`,
    label: (k, y) => {
      const text = (words, down, x, anchor) => `<text class="${k === at ? 'on' : ''}" x="${f1(x)}" y="${y + down}" text-anchor="${anchor}">${words}</text>`;
      const edge = center(k) < 14 ? [0, 'start'] : center(k) > 292 ? [306, 'end'] : [center(k), 'middle'];
      return !dated.includes(k) ? '' : text(date(k, count === 14 ? { weekday: 'narrow' } : { day: 'numeric' }), 0, center(k), 'middle') + (named.includes(k) ? text(date(k, { month: 'short' }), 15, ...edge) : '');
    },
  };
}

function dayByDay(s) {
  const { count, keys, at, width, middle, highlight, label } = across(s);
  const signal = NIGHT.find((n) => n.key === s.ui.metric);
  const values = keys.map((k) => (signal ? nightValue(s.data.days[k], signal.key) : s.results[k]?.score ?? null));
  const known = values.filter((v) => v != null);
  const usual = mean(known);
  const swing = Math.max(sd(known), signal?.digits ? 0.2 : 1);
  const reach = Math.max(...known.map((v) => Math.abs(v - usual)), 1.6 * swing);
  const y = (v) => f1(signal ? 87 - ((v - usual) / reach) * 40 : 131 - v * 0.86);
  const marks = keys.map((k, i) => {
    const v = values[i];
    const on = k === at;
    const x = f1((i + 0.5) * width);
    const score = signal ? s.results[k]?.night.components.find((c) => c.signal === signal.key)?.score ?? 50 : v;
    return `<line x1="${x}" x2="${x}" y1="42" y2="132" stroke="#fff" stroke-opacity="${on ? 1 : 0.2}" stroke-width="${on ? 1.4 : 1}" stroke-dasharray="3 3"/>
      ${v == null ? '' : `<circle cx="${x}" cy="${y(v)}" r="${on ? 6 : count > 14 ? 3.8 : 5}" fill="${on ? 'var(--pick)' : isUsual(score) ? 'var(--even)' : color(score)}"/>`}
      ${label(k, 151)}
      <rect class="hit" data-pick="${k}" tabindex="0" role="button" aria-label="${dayName(k)}: ${v == null ? 'no reading' : signal ? v.toFixed(signal.digits) + signal.unit : Math.round(v)}" x="${f1(i * width)}" y="40" width="${f1(width)}" height="114"/>`;
  }).join('');
  const shown = values[keys.indexOf(at)];
  const name = s.ui.metric === 'rhr' ? 'Resting pulse' : METRICS.find(([k]) => k === s.ui.metric)[1];
  const title = shown == null ? 'No reading' : signal ? `${name} ${shown.toFixed(signal.digits)}${signal.unit}` : `Stress ${Math.round(shown)}`;
  const when = dayName(at, { weekday: 'short', month: 'short', day: 'numeric' });
  const average = known.length ? `Average ${name === 'HRV' ? name : name.toLowerCase()} ${usual.toFixed(signal?.digits ?? 0)}${signal?.unit ?? ''}` : 'No readings yet';
  return card('dots', 'Day by day', '', `${pill('metric', 'What to show', METRICS.map(([k, label]) => [k, label, s.ui.metric === k]))}
    <div class="slider" data-slide="pick"><svg viewBox="0 0 306 168" role="group" aria-label="${name} by day">${highlight(40, 114)}${signal && !known.length ? '' : level(y(signal ? usual : 50))}${marks}${tip(middle, tipWidth(title, when), 306, title, when)}</svg></div>
    <div class="line"><span class="soft">${!signal ? legend('Normal') : known.length ? legend(average) : average}</span><button class="small" data-do="openDay">Open day ${icon('right')}</button></div>`);
}

/** Sleep debt after each night as columns of dots. A row is 20 minutes, or more if the largest debt needs over 15 rows. */
function debtByDay(s) {
  const debts = sleepDebts(s.data.days, s.data.age);
  if (!Object.keys(debts).length) return '';
  const { count, keys, at, width, highlight, label } = across(s);
  const wide = count === 14 ? 4 : 2;
  const [ground, left, chosen] = [[], [], []];
  const most = Math.max(...keys.map((k) => debts[k] ?? 0));
  const step = [20, 30, 40, 60, 90, 120, 240].find((v) => most / v <= 15) ?? 480;
  keys.forEach((k, i) => {
    if (debts[k] == null) return;
    const rows = Math.round(debts[k] / step);
    const into = !rows ? ground : k === at ? chosen : left;
    for (let c = 0; c < wide; c++) for (let r = 0; r < Math.max(rows, 1); r++) into.push([(i + 0.5) * width + (c - (wide - 1) / 2) * 4.25, 70 - r * 4.25]);
  });
  const debt = debts[at];
  const known = debt != null;
  const hit = (k, i) => `<rect class="hit" data-debt="${k}" tabindex="0" role="button" aria-label="${dayName(k)}: ${debts[k] == null ? 'no reading' : `sleep debt ${inHours(debts[k])}`}" x="${f1(i * width)}" y="0" width="${f1(width)}" height="95"/>`;
  return card('bed', 'Sleep debt', `<span class="when">${dayName(at, { weekday: 'short', month: 'short', day: 'numeric' })}</span>`, `
    <div class="amount"><span><span class="big">${known ? (debt / 60).toFixed(1) : '–'}</span><span class="of"> h</span></span><p class="soft">${known ? `Slept ${nightValue(s.data.days[at], 'sleep').toFixed(1)} h • Needed ${inHours(sleepNeed(s.data.age))}` : 'No sleep reading'}</p></div>
    <div class="slider" data-slide="debt"><svg viewBox="0 0 306 107" role="group" aria-label="Sleep debt by day">${highlight(0, 95)}${dots(ground, 'var(--dim)', 1.7, 0.7)}${dots(left, 'var(--raised)', 3)}${dots(chosen, 'var(--pick)', 3)}${keys.map((k, i) => label(k, 89) + hit(k, i)).join('')}</svg></div>
    <div class="line"><span class="soft">${needs(s)}.${hasAge(s) ? '' : ' To fit it to you, add your birthday in Settings.'}</span>${known ? `<button class="small" data-nights="on" aria-expanded="${s.ui.nights === 'on'}">Each night ${icon('down')}</button>` : ''}</div>${known && s.ui.nights === 'on' ? nightByNight(s, at) : ''}`);
}

const TILE = { wide: 39.6, gap: 4.8 }; // seven of them are as wide as the card
/**
 * The days of the range as on a calendar, a row for each week from Sunday on. The one that is open has an outline.
 * @param name what sliding picks, see SLIDES
 * @param tile for a day {value, note, color, strong, said}, or null without a reading. `strong` is how full the color is,
 *   `note` a line below the value, which only has room with 14 days.
 */
function calendar(s, name, title, tile) {
  const { count, keys, at } = across(s);
  const noted = count === 14 && keys.some((k) => tile(k)?.note);
  const tall = noted ? 60 : 44;
  const column = (k) => new Date(dayStart(k)).getDay();
  const top = 42;
  const months = [...new Map(keys.map((k) => [k.slice(0, 7), k])).values()];
  const sameYear = new Set(months.map((k) => k.slice(0, 4))).size === 1;
  const month = months.map((k, i) => date(k, { month: 'long', ...((i === months.length - 1 || !sameYear) && { year: 'numeric' }) })).join(' - ');
  const x = (i) => i * (TILE.wide + TILE.gap);
  const week = Array.from({ length: 7 }, (_, i) => `<text x="${f1(x(i) + TILE.wide / 2)}" y="34" text-anchor="middle">${format(new Date(2026, 1, 1 + i), { weekday: 'narrow' })}</text>`).join(''); // February 1, 2026 was a Sunday
  const tiles = keys.map((k, i) => {
    const t = tile(k);
    const [left, y] = [x(column(k)), top + Math.floor((column(keys[0]) + i) / 7) * (tall + TILE.gap)];
    const text = (words, down, style) => `<text x="${f1(left + TILE.wide / 2)}" y="${f1(y + down)}" text-anchor="middle" ${style}>${words}</text>`;
    const day = date(k, i === 0 || k.endsWith('-01') ? { month: 'short', day: 'numeric' } : { day: 'numeric' });
    return `<g><rect x="${f1(left)}" y="${f1(y)}" width="${TILE.wide}" height="${tall}" rx="10" fill="${t?.color ?? '#fff'}" fill-opacity="${t ? t.strong : 0.03}"/>${k === at ? `<rect x="${f1(left + 0.75)}" y="${f1(y + 0.75)}" width="${f1(TILE.wide - 1.5)}" height="${tall - 1.5}" rx="9.3" fill="none" stroke="#fff" stroke-width="1.5"/>` : ''}
      ${text(day, 15, 'class="day"')}${text(t?.value ?? '–', 33, t ? 'class="worth"' : '')}${noted && t ? text(t.note, 51, `style="fill:${t.color}"`) : ''}</g>
      <rect class="hit" data-${name}="${k}" tabindex="0" role="button" aria-label="${dayName(k)}: ${t?.said ?? 'no reading'}" x="${f1(left)}" y="${f1(y)}" width="${TILE.wide}" height="${tall}"/>`;
  }).join('');
  const rows = Math.ceil((column(keys[0]) + count) / 7);
  return `<div class="slider" data-slide="${name}"><svg viewBox="0 0 306 ${f1(top + rows * (tall + TILE.gap) - TILE.gap)}" role="group" aria-label="${title}"><text class="month" x="0" y="12">${month}</text>${week}${tiles}</svg></div>`;
}
/** When the user went to bed each night, and how far that was from their usual time. */
function bedtimes(s) {
  const usual = rhythm(s.data.days, today(), s.ui.range);
  if (!usual?.nights.length) return '';
  const { at } = across(s);
  const of = new Map(usual.nights.map((n) => [n.date, n]));
  const night = of.get(at);
  return card('clock', 'Bedtime', `<span class="when">${dayName(at, { weekday: 'short', month: 'short', day: 'numeric' })}</span>`, `
    <div class="amount"><span><span class="big">${usual.onTime}</span><span class="of"> of ${usual.nights.length} on time</span></span><p class="soft">Within ${ON_TIME} min of your usual bedtime, ${onClock(usual.bed)}</p></div>
    ${calendar(s, 'bed', 'Bedtime by day', (k) => {
    const n = of.get(k);
    if (!n) return null;
    const fine = Math.abs(n.off) <= ON_TIME;
    return { value: onClock(n.bed).match(/\d+\D\d+/)[0], note: fine ? '✓' : `${n.off > 0 ? '+' : '−'}${brief(Math.abs(n.off))}`, said: `${onClock(n.bed)} to ${onClock(n.rise)}`, ...(fine ? { color: 'var(--low)', strong: 0.18 } : { color: 'var(--raised)', strong: 0.28 }) };
  })}
    <p class="soft">${night ? `${onClock(night.bed)} to ${stop(onClock(night.rise))} ${late(night.off)} your usual.` : 'No reading for this night.'}</p>`);
}
/** "45m", "1h35" */
const brief = (minutes) => (minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${minutes % 60 ? String(minutes % 60).padStart(2, '0') : ''}`);

const EFFECTS = { hrv: ['HRV', 0, ' ms', -1], rhr: ['Resting pulse', 0, ' bpm', 1], sleep: ['Sleep', 1, ' h', -1] };
/** What alcohol and late caffeine do to the user's own nights. */
function drinks(s) {
  const found = ['alcohol', 'caffeine'].map((kind) => effectOf(kind, s.data.days, s.results, s.data.drinks, s.data)).filter(Boolean)
    .map((e) => [e.kind === 'caffeine' ? 'After late caffeine' : e.after ? `After ${amountOf('alcohol', Math.max(Math.round(e.amount), 1))}${e.after > 1 ? ' on average' : ''}` : 'After alcohol', e]);
  if (!found.length) return '';
  const rows = found.map(([name, { after, other, parts }]) => `<div class="effect"><div class="line"><span>${name}</span><span class="soft">${plural(after, 'night')}, ${other} without</span></div>${parts.length ? `<div class="effects">${parts.map(({ signal, by, clear }) => {
    const [label, digits, unit, bad] = EFFECTS[signal];
    return `<div>${clear ? `<span class="value" style="color:var(--${by * bad > 0 ? 'raised' : 'low'})">${by < 0 ? '−' : '+'}${Math.abs(by).toFixed(digits)}<small>${unit}</small></span>` : '<span class="value soft-ink">Unclear</span>'}<br><span class="soft">${label}</span></div>`;
  }).join('')}</div>` : `<p class="soft">Needs ${WITH} nights after it and ${WITHOUT} without.</p>`}</div>`).join('');
  return card('cup', 'Drinks and your nights', '', `${rows}<p class="soft">Late nights, weekdays, stressful weeks and exercise are taken into account.</p>`);
}

/**
 * The hours that were clearly higher or lower than the rest of their days, going by how much hours differ anyway.
 * Without that, some hour is always the highest, just by chance.
 * @param grid for each day its scores by hour
 * @returns {{high: number|null, low: number|null} | null} hours counted from FIRST, or null with too few days
 */
export function standOut(grid) {
  const rows = grid.map((row) => { const known = row.filter((v) => v != null); return known.length < 4 ? [] : row.map((v) => (v == null ? null : v - mean(known))); });
  const columns = Array.from({ length: COLUMNS / 4 }, (_, h) => rows.map((row) => row[h]).filter((v) => v != null)).map((v) => (v.length >= 4 ? v : null));
  const known = columns.filter(Boolean);
  if (known.length < 4) return null;
  const free = known.reduce((a, v) => a + v.length - 1, 0);
  const spread = Math.sqrt(known.reduce((a, v) => a + (v.length - 1) * sd(v) ** 2, 0) / free);
  const far = columns.map((v) => (v ? (mean(v) * Math.sqrt(v.length)) / spread : 0));
  const [most, least] = [Math.max(...far), Math.min(...far)];
  return { high: most > CLEAR ? far.indexOf(most) : null, low: least < -CLEAR ? far.indexOf(least) : null };
}
const CLEAR = 3; // about 1 week in 20 gets past this by chance, see accuracy.mjs

function hours(s) {
  const keys = Array.from({ length: 7 }, (_, i) => addDays(today(), i - 6));
  const grid = keys.map((k) => byHour(s.results[k]).slice(0, COLUMNS / 4));
  if (!grid.flat().some((v) => v != null)) return '';
  const size = 15.1;
  const [pickedDay, pickedHour] = s.ui.cell ?? [];
  const cells = grid.map((row, r) => `<text x="0" y="${f1(r * size + 11)}">${dayName(keys[r], { weekday: 'short' })}</text>${row.map((v, h) => {
    const on = keys[r] === pickedDay && h === pickedHour;
    const fill = v == null ? 'none' : v >= 50 ? `color-mix(in srgb,var(--high) ${Math.round(clamp((v - 60) / 28, 0, 1) * 100)}%,var(--raised))` : 'var(--low)';
    return `<rect class="cell" data-cell="${keys[r]},${h}" x="${f1(36 + h * size)}" y="${f1(r * size)}" width="12.8" height="12.8" rx="3.5" style="fill:${fill}" fill-opacity="${v == null ? 1 : f1(clamp(Math.abs(v - 50) / 32, 0.12, 1))}" stroke="${on ? 'var(--pick)' : v == null ? 'rgba(255,255,255,.13)' : 'none'}" stroke-width="${on ? 2 : 1}"/>`;
  }).join('')}`).join('');
  const clear = standOut(grid);
  const said = clear && [clear.high != null && `highest near ${hour(clear.high + FIRST)}`, clear.low != null && `calmest near ${hour(clear.low + FIRST)}`].filter(Boolean).join(', ');
  const value = pickedDay && keys.includes(pickedDay) ? grid[keys.indexOf(pickedDay)][pickedHour] : undefined;
  const right = value === undefined ? 'Last 7 days' : `${dayName(pickedDay, { weekday: 'short' })} ${hour(pickedHour + FIRST)}: ${value == null ? 'no reading' : Math.round(value)}`;
  return card('calendar', 'When it rises', `<span aria-live="polite">${right}</span>`, `<div class="slider" data-slide="cell"><svg viewBox="0 0 306 124" role="img" aria-label="Stress by hour for the last seven days">${cells}${[0, 6, 12].map((h) => `<text x="${f1(36 + h * size)}" y="122">${hour(h + FIRST)}</text>`).join('')}</svg></div>
    <p>${!clear ? soft('After four days with readings, this shows which hours stand out.') : said ? `${said[0].toUpperCase()}${said.slice(1)}, compared with your usual at that time.` : 'No hour stands out this week.'}</p>`);
}

/** An average swings far less than a single day, about 6 points over 14 days, so it takes less to be unusual. */
const levelOfAverage = (score, days) => levelOf(50 + (score - 50) * Math.cbrt(days));

function trendsScreen(s) {
  const scores = Array.from({ length: s.ui.range }, (_, i) => s.results[addDays(today(), -i)]?.score).filter((v) => v != null);
  const average = mean(scores);
  const n = (test) => scores.filter((v) => test(levelOf(v))).length;
  const sick = Array.from({ length: s.ui.range }, (_, i) => addDays(today(), -i)).filter((k) => sickOn(s, k)).length;
  const text = scores.length ? `Your stress averaged ${Math.round(average)} over ${plural(scores.length, 'day')}, ${VERDICT[levelOfAverage(average, scores.length)]}.${sick ? ` On ${sick} of them you may have been getting sick.` : ''}` : 'Your first score comes after 5 days. Readings show right away.';
  return `${heading('Trends', text)}${pill('range', 'Time range', [14, 30].map((d) => [d, `${d} days`, s.ui.range === d]))}
    ${scores.length ? `<section class="three">${[['Calm days', n((l) => l === 'low'), 'low'], ['Normal days', n((l) => l === 'usual'), 'ink'], ['Stressed days', n((l) => l === 'raised' || l === 'high'), 'raised']].map(([label, value, tint]) => `<div><span class="mid" style="color:var(--${tint})">${value}</span><br><span class="soft">${label}</span></div>`).join('')}</section>` : ''}
    ${dayByDay(s)}${debtByDay(s)}${bedtimes(s)}${hours(s)}${drinks(s)}`;
}

// MARK: Caffeine in the body

const FIVE = 5 * 60_000;
const CAF = { from: 6, step: 0.5, columns: 48, rows: 13 }; // half hours, from 6 AM to 6 AM
/** When the user next goes to bed, going by their usual time. Someone still up after it could go any moment, so that is `from`. */
export const nextBed = (usual, from) => { const at = dayStart(today()) + usual.bed * HOUR; return at > from ? at : Math.max(at + 24 * HOUR, from); };
/** When little enough is left for sleep. `from` has to be after the last peak, or the time before a new cup works would count. */
function lowEnough(cups, self, from) {
  let t = from;
  while (leftAt(cups, t, self) > self.limit) t += FIVE;
  return t;
}

/** From when on the level stays low enough for sleep, on a chart that begins at `from`. Null if it is so all along, or not until its end. */
function fineFrom(cups, self, from) {
  let t = from + 24 * HOUR;
  if (leftAt(cups, t, self) > self.limit) return null;
  while (t > from && leftAt(cups, t - FIVE, self) <= self.limit) t -= FIVE;
  return t > from ? t : null;
}

/** The numbers behind the caffeine chart. Null when there is nothing to show. */
function caffeineDay(s) {
  const now = s.now ?? Date.now();
  if (s.ui.picked !== today()) return null;
  const self = caffeineOf(s.data);
  const cups = s.data.drinks.filter((d) => d.what === 'caffeine' && d.t > now - 48 * HOUR);
  const peak = highest(cups, now, self); // right after a cup nothing of it has arrived yet
  if (peak.mg < TRACE) return null;
  // From 6 AM to 6 AM. Between 4 and 6 in the morning the new day has begun, so the window is still the old one.
  const morning = dayStart(today()) + CAF.from * HOUR;
  const begins = now < morning ? morning - 24 * HOUR : morning;
  const here = Math.floor((now - begins) / HOUR / CAF.step); // this column shows the level right now
  const at = (i) => (i === here ? now : begins + i * CAF.step * HOUR);
  return { now, self, cups, peak, begins, here, at, line: Array.from({ length: CAF.columns }, (_, i) => leftAt(cups, at(i), self)) };
}

/** "48 mg", or words when it is too little for a number. */
const left = (mg, unit = ' mg') => (mg < TRACE ? 'Almost none' : `${Math.round(mg)}${unit}`);

/** How much caffeine is still in the body now, how fast it falls, and what is left at bedtime. */
export function caffeineCard(s) {
  const day = caffeineDay(s);
  if (!day) return '';
  const { now, self, cups, peak, begins, here, at, line } = day;
  const mg = line[here];
  const top = Math.max(60, ...line);
  const pitch = 306 / CAF.columns;
  const ground = 40 + CAF.rows * pitch; // the label of the marker is above the chart
  const [past, soon, fine, empty] = [[], [], [], []];
  line.forEach((v, i) => {
    const x = (i + 0.5) * pitch;
    const high = v < TRACE ? 0 : clamp(Math.round((v / top) * CAF.rows), 1, CAF.rows);
    if (!high) { empty.push([x, ground - pitch / 2]); return; }
    for (let r = 0; r < high; r++) (i <= here ? past : v <= self.limit ? fine : soon).push([x, ground - (r + 0.5) * pitch]);
  });
  const x = (t) => f1(clamp(((t - begins) / HOUR / CAF.step) * pitch, 0, 306));
  const sleepy = fineFrom(cups, self, begins);
  const usual = rhythm(s.data.days, today());
  const bed = usual && nextBed(usual, now);
  const night = bed && highest(cups, bed, self);
  const marks = [[6, 'start'], [12, 'middle'], [18, 'middle'], [24, 'middle'], [30, 'end']]
    .map(([h, anchor]) => `<text x="${x(begins + (h - CAF.from) * HOUR)}" y="147" text-anchor="${anchor}">${hour(h % 24)}</text>`).join('');
  const drop = mg - leftAt(cups, now + HOUR, self);
  const rate = Math.round(peak.mg) > Math.round(mg) ? `Rising to ${Math.round(peak.mg)} mg by ${clock(Math.ceil(peak.t / FIVE) * FIVE)}` : drop < 0.5 ? 'Falling slowly' : `Falling ${Math.round(drop)} mg an hour`;
  const over = bed && night.mg > self.limit;
  const low = over && lowEnough(cups, self, night.t);
  return card('cup', 'Caffeine', `<span class="soft">Half gone every ${self.half.toFixed(1)} h</span>`,
    `<div class="line"><span class="mid">${Math.round(mg)}<small class="soft-ink"> mg</small></span><span class="soft">${rate}</span></div>
    <div class="slider" data-marker="caf"><svg id="caffeine" viewBox="0 0 306 148" tabindex="0" role="slider" aria-label="Caffeine by time" aria-valuemin="0" aria-valuemax="${CAF.columns - 1}" aria-valuenow="${here}">
      ${sleepy ? `<rect x="${x(sleepy)}" y="38" width="${f1(306 - x(sleepy))}" height="${f1(ground - 38)}" fill="var(--low)" fill-opacity=".17"/><line x1="${x(sleepy)}" x2="${x(sleepy)}" y1="38" y2="${f1(ground)}" stroke="var(--low)" stroke-width="1.5" stroke-dasharray="3 3"/>` : ''}
      ${dots(empty, 'var(--dim)', pitch * 0.4, 0.7)}${dots(soon, 'var(--usual)', pitch * 0.62, 0.45)}${dots(fine, 'var(--low)', pitch * 0.62)}${dots(past, 'var(--pick)', pitch * 0.62)}
            ${bed && bed < begins + 24 * HOUR ? `<g class="bed" transform="translate(${f1(clamp(x(bed) - 6, 0, 294))} 125) scale(.5)">${shape('moon')}</g>` : ''}
      ${cups.filter((d) => d.t >= begins).map((d) => `<circle cx="${x(d.t)}" cy="131" r="3.4" fill="var(--pick)"/>`).join('')}
      ${marks}</svg>${MARKER}</div>
    <div class="line soft"><span aria-live="polite">Slide across to see any time</span>${sleepy ? '<span class="key"><i class="fine"></i>Fine for sleep</span>' : ''}</div>
    ${!bed ? `<p class="soft">Over about ${Math.round(self.limit)} mg at bedtime shortens sleep. After ${FEWEST} nights this also says how much will be left at yours.</p>`
      : `<div class="line"><span class="key">${icon('moon')}${bed > now ? `At your usual bedtime, ${about(usual.bed)}` : 'If you go to bed now'}</span><span class="value" style="color: var(--${over ? 'raised' : 'low'})">${left(night.mg, '<small class="soft-ink"> mg</small>')}</span></div>
      <p class="soft">${over ? `Over about ${Math.round(self.limit)} mg shortens sleep. You are under that from ${low > now + 24 * HOUR ? `${date(dayKey(low), { weekday: 'long' })}, ` : ''}${stop(clock(low))}` : `That is under the ${Math.round(self.limit)} mg that shortens sleep.`}</p>`}`);
}

/**
 * The charts with a marker that follows the finger. Only the marker moves, the chart stays as it is.
 * of: the day it is on. start: the column it is at until it is moved. now: the column that moves with the clock.
 */
export const MARKERS = {
  day(s) {
    const all = columns(s.results[s.ui.picked]);
    return { of: s.ui.picked, count: all.length, start: all.reduce((best, w, i) => (w && w.score > (all[best]?.score ?? -1) ? i : best), 0), pin: (i) => pin(s, i) };
  },
  caf(s) {
    const { self, begins, here, at, line } = caffeineDay(s);
    return {
      of: begins, count: CAF.columns, start: here, now: here,
      pin(i) {
        const [title, text] = [i === here ? `${Math.round(line[i])} mg` : left(line[i]), i === here ? 'Now' : clock(at(i))];
        return { ...along(((i + 0.5) * 306) / CAF.columns), title, text, readout: line[i] <= self.limit ? 'Low enough for sleep' : 'Too much for sleep', spoken: `${text}: ${title}` };
      },
    };
  },
};

// MARK: Fitness age

const AGE_ROW = 77;
const AGE_PARTS = [
  { key: 'sleep', name: 'Sleep', organ: 'brain', show: (v) => `${v.toFixed(1)} h`, tell: (p, age) => `Anything from 6.5 to ${sleepRange(age)[1]} hours is neutral. Naps count.` },
  { key: 'fitness', name: 'Cardio fitness', organ: 'lungs', show: (v) => v.toFixed(1), tell: (p) => `Typical for your age is ${Math.round(p.typical)}. Higher is better.`, none: 'Your Fitbit has not worked it out yet. It would make this more exact.' },
  { key: 'pulse', name: 'Resting pulse', organ: 'heart', show: (v) => `${Math.round(v)} bpm`, tell: (p) => `Typical is ${Math.round(p.typical)}. Lower is better.` },
  { key: 'steps', name: 'Steps a day', organ: 'legs', show: (v) => Math.round(v).toLocaleString(), tell: (p, age) => `Half of the people studied walked less than about ${p.typical.toLocaleString()}. More helps up to ${enoughSteps(age).toLocaleString()}. Today counts once it is over.` },
];
const AGE_HITS = [['fitness', 0, 60, 17, 28], ['fitness', -27, 64, 8, 32], ['fitness', 27, 64, 8, 32], ['steps', 0, 130, 18, 48], ['sleep', 0, 9, 10, 13], ['fitness', 0, 45, 14.5, 13], ['pulse', 2.4, 50, 7.5, 9]];
const none = (v) => Math.abs(v) < 0.05;
const yearsColor = (v) => (none(v) ? 'var(--usual)' : v < 0 ? 'var(--low)' : 'var(--raised)');
const yearsText = (v) => (none(v) ? 'No change' : `${Math.abs(v).toFixed(1)} years ${v < 0 ? 'younger' : 'older'}`);

const sizeField = (s, form, name, title, least, most) => `<label>${title}<input id="${form}${name}" type="number" inputmode="decimal" min="${least}" max="${most}" step="0.1" placeholder="Optional" value="${esc(s.data[name] ?? '')}"></label>`;
const habitField = (s, id) => `<label>Anything that slows caffeine down<select id="${id}">${Object.entries(HABITS)
  .map(([v, [name]]) => `<option value="${v}"${v === (s.data.habit || 'none') ? ' selected' : ''}>${name}</option>`).join('')}</select></label>`;
const sexField = (s, id) => `<label>Sex (typical values differ)<select id="${id}">${[['', 'Rather not say'], ['female', 'Female'], ['male', 'Male']]
  .map(([v, name]) => `<option value="${v}"${v === s.data.sex ? ' selected' : ''}>${name}</option>`).join('')}</select></label>`;

/** What the birthday makes of the age. `saved` is an age from before there was a birthday to enter. */
export function ageNote(birthday, saved) {
  const age = ageOn(birthday, today());
  if (birthday) return age == null ? 'That can’t be right. Please check the year.' : `You are ${age}. This goes up by itself on your birthday.`;
  return saved ? `Your age is saved as ${esc(saved)}. With your birthday it stays right by itself.` : 'Your age follows from it.';
}
const birthdayField = (s, form) => `<label>Your birthday<input id="${form}birthday" type="date" max="${today()}" value="${esc(s.data.birthday ?? '')}" aria-describedby="${form}age"></label>
  <p class="soft" id="${form}age" aria-live="polite">${ageNote(s.data.birthday, s.data.age)}</p>`;
/** The whole years that are shown, so every screen says the same. */
const shownAge = (s, r) => { const off = Math.round(Math.abs(r.delta)); return { off, age: Number(s.data.age) + Math.sign(r.delta) * off }; };

/** One dot a week. The line is the real age. */
const REAL_CHANGE = 0.8; // years. Unchanged people wander by less than that in four weeks
function ageTrend(s, real) {
  const weeks = fitnessTrend(s.data.days, s.data);
  const keys = Array.from({ length: AGE_WEEKS }, (_, i) => addDays(dayKey(Date.now()), 7 * (i + 1 - AGE_WEEKS)));
  const at = keys.indexOf(weeks.some((w) => w.date === s.ui.week) ? s.ui.week : keys.at(-1));
  const width = 306 / AGE_WEEKS;
  const x = (i) => f1((i + 0.5) * width);
  const all = weeks.map((w) => w.delta);
  const [low, high] = [Math.min(0, ...all), Math.max(0, ...all)];
  const reach = Math.max(high - low, 4);
  const y = (delta) => f1(87 - ((delta - (low + high) / 2) / reach) * 72);
  const cells = keys.map((k, i) => {
    const w = weeks.find((q) => q.date === k);
    const on = i === at;
    const label = i % 3 === 2 ? `<text class="${on ? 'on' : ''}" x="${i === keys.length - 1 ? 306 : x(i)}" y="151" text-anchor="${i === keys.length - 1 ? 'end' : 'middle'}">${date(k, { month: 'short', day: 'numeric' })}</text>` : '';
    return `<line x1="${x(i)}" x2="${x(i)}" y1="42" y2="132" stroke="#fff" stroke-opacity="${on ? 1 : 0.2}" stroke-width="${on ? 1.4 : 1}" stroke-dasharray="3 3"/>${label}${w ? `<circle cx="${x(i)}" cy="${y(w.delta)}" r="${on ? 6 : 5}" fill="${on ? 'var(--pick)' : yearsColor(w.delta)}"/>
      <rect class="hit" data-week="${k}" tabindex="0" role="button" aria-label="${date(k, { month: 'short', day: 'numeric' })}: ${(real + w.delta).toFixed(1)} years" x="${f1(i * width)}" y="40" width="${f1(width)}" height="114"/>` : ''}`;
  }).join('');
  const shown = weeks.find((w) => w.date === keys[at]);
  // Four weeks back shares hardly any days with today, so the difference is real.
  const then = weeks.find((w) => w.date >= keys.at(-5));
  const gap = Math.round((dayStart(keys.at(-1)) - dayStart(then.date)) / (7 * 24 * HOUR));
  const change = shown && all.at(-1) - then.delta;
  const text = !gap ? 'From next week on, this shows how it changes.' : `${Math.abs(change) < REAL_CHANGE ? 'About the same as' : `${yearsText(change)} than`} ${plural(gap, 'week')} ago.`;
  const [title, days] = [`${(real + shown.delta).toFixed(1)} years`, `30 days to ${date(shown.date, { month: 'short', day: 'numeric' })}`];
  return card('trend', 'Trend', legend('Your age'),
    `<div class="slider" data-slide="week"><svg viewBox="0 0 306 154" role="group" aria-label="Fitness age by week"><rect x="${f1(at * width)}" y="40" width="${f1(width)}" height="114" rx="8" fill="#fff" fill-opacity=".12"/>
      ${level(y(0))}${cells}${tip((at + 0.5) * width, tipWidth(title, days), 306, title, days)}</svg></div>
    <p>${text}</p>`);
}

/** What came in last for a part of the fitness age, next to what is usual. */
function newest(s, key) {
  const day = s.data.days[dayKey(Date.now())] ?? {};
  if (key === 'steps') return day.steps == null ? '' : `Today ${day.steps.toLocaleString()}`;
  if (key === 'sleep') { const v = nightValue(day, 'sleep'); return v ? `Last night ${v.toFixed(1)}` : ''; }
  const v = day[key === 'pulse' ? 'rhr' : 'vo2'];
  return v == null ? '' : `Today ${v.toFixed(key === 'pulse' ? 0 : 1)}`;
}
/** That the page is not live, and whether the band has sent its latest readings. */
function freshness(s) {
  if (s.demo || !s.data.syncedAt) return '';
  const until = Math.max(0, ...Object.values(s.data.days).map((d) => d.until ?? 0));
  const late = until && s.data.syncedAt - until > HOUR;
  return until ? `Not live. Newest reading from your band: ${stop(moment(until))}${late ? ' Open Google Health so it sends the rest, then sync again.' : ''}` : '';
}

/**
 * Where the names of the two ages go, the lower age first, each given as [place of its dot, width of its name].
 * The first name ends and the second begins near its dot, but never in each other or beyond the edge.
 */
export function ageLabels([a, wide], [b, wideB]) {
  const middle = (a + b) / 2;
  const end = Math.max(Math.min(a + 7, middle - 5), wide);
  return [end, Math.max(Math.min(Math.max(b - 7, middle + 5), 306 - wideB), end + 10)];
}

function bodyScreen(s) {
  const r = fitnessAge(s.data.days, s.data);
  if (r.status === 'profile') {
    return `${heading('How fit are you for your age?', 'It compares your cardio fitness, pulse, steps and sleep with what is typical for your age.')}
      <section>${birthdayField(s, 'body-')}${sexField(s, 'body-sex')}
      <button class="main" data-do="profile">Work out my fitness age</button><p class="soft">All of it stays on this phone.</p></section>`;
  }
  if (r.status === 'young') return heading('Fitness age', 'The studies behind this only looked at adults, so there is no fitness age under 18.');
  if (r.status === 'learning') {
    return `${heading('Getting to know your body', `Your fitness age needs ${AGE_DAYS} days with a resting pulse. You have ${r.days} so far.`)}
      <section><div class="steps" aria-hidden="true">${Array.from({ length: AGE_DAYS }, (_, i) => `<i class="${i < r.days ? 'done' : ''}"></i>`).join('')}</div></section>`;
  }
  const { off, age } = shownAge(s, r);
  const real = Number(s.data.age);
  const range = Math.ceil(r.range);
  const low = Math.max(age - range, YOUNGEST);
  const [from, to] = [Math.min(real, low) - 4, Math.max(real, age + range) + 4];
  const x = (v) => f1(((v - from) / (to - from)) * 306);
  const names = [[age, `Fitness ${age}`, 'var(--pick)'], [real, `You ${real}`, '#fff']];
  const ages = ageLabels(...(age > real ? names.reverse() : names).map(([v, text]) => [Number(x(v)), text.length * 6.4]))
    .map((at, i) => `<text x="${f1(at)}" y="12" text-anchor="${i ? 'start' : 'end'}" style="fill:${names[i][2]}">${names[i][1]}</text>`).join('');
  const scale = `<section><svg viewBox="0 0 306 50" role="img" aria-label="Fitness age ${age}, likely between ${low} and ${age + range}. Real age ${real}">
    <line x1="0" x2="306" y1="28" y2="28" stroke="#fff" stroke-opacity=".25" stroke-dasharray="2 4"/><line x1="${x(low)}" x2="${x(age + range)}" y1="28" y2="28" stroke="var(--pick)" stroke-opacity=".32" stroke-width="12" stroke-linecap="round"/>
    <circle cx="${x(age)}" cy="28" r="7" fill="var(--pick)"/><circle cx="${x(real)}" cy="28" r="4.5" fill="#fff"/>
    ${ages}
    <text x="${x(low)}" y="50" text-anchor="middle">${low}</text><text x="${x(age + range)}" y="50" text-anchor="middle">${age + range}</text></svg></section>`;
  const rows = AGE_PARTS.map((p) => ({ ...p, part: r.parts.find((q) => q.key === p.key) }));
  const at = rows.findIndex((p) => p.key === s.ui.part);
  const chosen = rows[at];
  const picture = person({
    height: FULL, scale: 1.74, name: 'part', hits: AGE_HITS, lit: chosen?.organ, pointAt: chosen ? [(at + 0.5) * AGE_ROW, 16] : null,
    colors: Object.fromEntries(rows.filter((p) => p.part).map((p) => [p.organ, yearsColor(p.part.years)])),
    rates: { heart: 60 / (rows[2].part?.value ?? 60) },
  });
  const tell = !chosen ? 'Green makes you younger, orange older.'
    : chosen.part ? `<span style="color:${yearsColor(chosen.part.years)}">${chosen.name}: ${yearsText(chosen.part.years).toLowerCase()}.</span> ${soft(chosen.tell(chosen.part, real))}` : soft(chosen.none ?? 'There are too few days with this reading yet.');
  const top = s.demo ? '' : `<div class="top">${s.busy ? progress(s) : `<span>${s.data.syncedAt ? `Updated ${moment(s.data.syncedAt)}` : ''}</span>`}<span class="buttons">${syncButton(s)}</span></div>`;
  return `${top}${heading(`Your fitness age is about ${age}`, `${off ? `${plural(off, 'year')} ${r.delta < 0 ? 'younger' : 'older'} than you are` : 'The same as your real age'}.`)}${scale}${ageTrend(s, real)}
    ${card('body', 'Data', '', `<div class="split">${picture}<div>${rows.map((p) => `<button class="reading tall" data-part="${p.key}" aria-pressed="${p === chosen}"><span class="soft">${p.name}</span><span class="line"><span class="value">${p.part ? p.show(p.part.value) : '–'}</span><span class="soft">${newest(s, p.key)}</span></span><span class="years"${p.part ? ` style="color:${yearsColor(p.part.years)}"` : ''}>${p.part ? yearsText(p.part.years) : 'No value yet'}</span></button>`).join('')}</div></div><p class="tell" aria-live="polite">${tell}</p>`)}
    <p class="soft foot">${r.early ? `An early estimate from ${r.days} days. It settles after ${AGE_SETTLED}. ` : ''}The large numbers are your usual over the last 30 days, and only they count. So one day changes them just a little. ${freshness(s)}</p>`;
}

// MARK: Your score

const NAMES = { day: 'Heart rate while still', hrv: 'HRV', rhr: 'Resting pulse', sleep: 'Sleep', resp: 'Breathing', temp: 'Skin temperature' };
const MEANING = {
  day: 'Your pulse while sitting still, compared with your usual at that time of day.',
  hrv: 'Heart rate variability, the change between beats. Low points to strain.',
  rhr: 'High points to strain, illness or short recovery.',
  sleep: 'Hours asleep, naps included. Short nights point to strain.',
  resp: 'Breaths a minute while asleep. Fast points to strain or illness.',
  temp: 'While asleep. The sensor sits inside the band, so a warm room counts too. Clearly warmer can point to illness.',
};
const percent = (v) => `${Math.round(v * 100)}%`;
/** Shares as whole percentages that add up to 100. */
function percents(shares) {
  const exact = Object.entries(shares).map(([k, v]) => [k, +(v * 100).toFixed(6)]);
  const out = Object.fromEntries(exact.map(([k, v]) => [k, Math.floor(v)]));
  const left = 100 - Object.values(out).reduce((a, v) => a + v, 0);
  exact.sort((a, b) => (b[1] % 1) - (a[1] % 1)).slice(0, left).forEach(([k]) => { out[k]++; });
  return out;
}
const STANDARD = { day: 0.5, signals: Object.fromEntries(Object.entries(SIGNALS).map(([k, v]) => [k, v.weight])) };
const shares = (mix) => ({ day: mix.day, ...Object.fromEntries(Object.entries(mix.signals).map(([k, v]) => [k, v * (1 - mix.day)])) });

/** Today if it has a score, otherwise the last day that has one. */
const latest = (s) => Object.keys(s.results).sort().reverse().find((k) => s.results[k].score != null);

function which(s) {
  const { status, have } = s.learned;
  if (status === 'learning') {
    const left = Object.fromEntries(Object.entries(NEED).map(([k, n]) => [k, Math.max(0, n - have[k])]));
    const more = Math.max(left.checkIns, left.days, left.calm + left.tense);
    const both = [left.calm && `${left.calm} calm or okay`, left.tense && `${left.tense} tense or stressed`].filter(Boolean).join(' and ');
    return card('sliders', 'Tuning to you', `${have.checkIns} of ${NEED.checkIns} check-ins`, `<div class="steps" aria-hidden="true">${Array.from({ length: NEED.checkIns }, (_, i) => `<i class="${i < have.checkIns ? 'done' : ''}"></i>`).join('')}</div>
      <p>Still needed: ${plural(more, 'more check-in', 'more check-ins')}${left.days ? ` on ${plural(left.days, 'more day', 'more days')}` : ''}${both ? `, with at least ${both}` : ''}.</p>
      <p class="soft">One counts after the next update, if there is a night score and you were sitting still around that time.</p>`);
  }
  if (status === 'standard') return card('sliders', 'Tuning to you', plural(have.checkIns, 'check-in'), '<p>The standard formula already fits you best, so nothing was changed. It is tested again after every check-in.</p>');
  const key = latest(s);
  const on = s.data.adjust;
  const [now, other] = [on ? s.tuned : s.standard, on ? s.standard : s.tuned].map((r) => Math.round(r[key]?.score ?? 50));
  const when = key === today() ? 'today' : `on ${date(key, LONG)}`;
  return card('sliders', 'Which score to use', '', `${pill('adjust', 'Which score to use', [['tuned', 'Tuned to you', on], ['standard', 'Standard', !on]])}
    ${key ? `<div class="number" aria-live="polite"><span class="big">${now}</span><p class="soft">Your stress score ${when}, using the ${on ? 'tuned' : 'standard'} formula. ${on ? `With the standard one it would be ${other}.` : `Tuned to you it would be ${other}.`}</p></div>` : ''}`);

}

function weights(s) {
  const own = s.learned.mix && percents(shares(s.learned.mix));
  const base = percents(shares(STANDARD));
  const used = own && s.data.adjust ? own : base;
  const rows = Object.keys(NAMES).map((k) => {
    const value = used[k];
    const line = Array.from({ length: 100 }, (_, i) => [i * 3 + 1.5, 3]);
    return `<button class="weight" data-weight="${k}" aria-pressed="${s.ui.weight === k}"><span class="line"><span>${NAMES[k]}</span><span>${value}%</span></span><svg viewBox="0 0 300 6" aria-hidden="true">${dots(line.slice(0, value), s.ui.weight === k ? 'var(--pick)' : 'var(--usual)', 2.2)}${dots(line.slice(value), '#fff', 2.2, 0.16)}</svg></button>`;
  }).join('');
  const k = s.ui.weight;
  const change = own ? own[k] - base[k] : 0;
  const tell = !own ? MEANING[k] : `${base[k]}% in the standard formula, ${own[k]}% tuned to you. ${change > 0 ? 'It follows how you say you feel, so it counts for more.' : change < 0 ? 'It says less about how you feel, so it counts for less.' : 'Your check-ins have not changed it.'}`;
  return card('list', 'What it counts', used === own ? 'Tuned to you' : 'Standard', `<div class="weights">${rows}</div><p class="soft tell" aria-live="polite">${NAMES[k]}: ${own ? tell : tell[0].toLowerCase() + tell.slice(1)}</p>`);
}

function how(s) {
  const key = latest(s);
  const day = s.results[key];
  const tuned = Boolean(s.learned.mix && s.data.adjust);
  const mix = tuned ? s.learned.mix : STANDARD;
  const [score, night, daytime] = [day?.score, day?.night.score, day?.daytime.score].map((v) => (v == null ? null : Math.round(v)));
  const total = Math.round((day?.share ?? mix.day) * 100);
  const both = night != null && daytime != null;
  const far = (z) => z.toFixed(2).replace('-', '−');
  const right = (v) => v ?? '–';
  const nightNames = { hrv: 'HRV', rhr: 'resting pulse', sleep: 'sleep', resp: 'breathing', temp: 'skin' };
  const self = caffeineOf(s.data);
  const { status, have, before: was, after } = s.learned;
  const r = fitnessAge(s.data.days, s.data);
  const lastNight = Object.keys(sleepDebts(s.data.days, s.data.age)).at(-1);
  const counted = lastNight ? debtNights(s.data.days, lastNight, s.data.age) : [];
  const debt = lastNight ? debtOf(counted) : null;
  const [low, high] = sleepRange(s.data.age);
  const nights = day?.night.nights ?? 0;
  const mine = Math.round(ownShare(nights) * 100);
  const signed = (v) => `${v < 0 ? '−' : '+'} ${Math.abs(v).toFixed(1)}`;
  const beds = rhythm(s.data.days, today());
  const next = nextPlan(s.data.plans, today());
  const naps = napPlan(s.data.days, s.data.plans, s.now, s.data.age);
  const long = longSleep(s.data.days, key ?? today(), s.data.age);
  const age = r.status === 'ready' ? shownAge(s, r).age : null;
  const rows = [
    ['score', 'Stress score', right(score), both ? `distance = (${total}% × day ${far(day.daytime.z)} + ${100 - total}% × night ${far(day.night.z)}) ÷ ${swingOfSum([day.share, 1 - day.share]).toFixed(2)} = ${far(day.z)}` : `distance = (${total}% × day + ${100 - total}% × night) ÷ usual swing`,
      `Adds up how far day and night are from your normal, then scores it like each reading below. The day has its full weight after ${FULL_DAY / 4} hours at rest. 26 to 74 is normal, 75 to 84 raised, 85 and up high. Even an ordinary day is raised or high about 1 time in 6. Measured twice, the same day could differ by about 8 points, so a small difference means little.${score != null && !both ? ' While one of the two is missing, the other counts alone.' : ''}`],
    ['reading', 'Each reading', '0 to 100', 'distance = (today − usual) ÷ usual swing<br>score = 100 ÷ (1 + e<sup>−1.1 × distance</sup>)', 'Your usual scores 50. One swing worse scores 75 and counts as raised, two score 90. Less than one swing is normal. For HRV and sleep, lower is worse. Nights compare with your last 30, days with your last 14. The 60 before count too, so lasting stress does not become normal. Skin follows the room, so it goes by the middle of the last 30, <a href="https://developers.google.com/health/reference/rest/v4/users.dataTypes.dataPoints" target="_blank" rel="noopener">as Google does it</a>. At first, the swing leans on what is typical for people, see “Whose data”.'],
    ['yours', 'Whose data', nights >= OWN ? 'Only yours' : `${nights} of ${OWN} nights`, `usual swing = ${mine}% your nights${mine < 100 ? ` + ${100 - mine}% typical people` : ''}`,
      `Every reading and your normal come only from your band. Just how much a reading usually swings starts with what is typical for people. That fades out over your first ${OWN} nights, because a few nights say little about it. How much each reading counts is a standard formula, until your check-ins tune it.`],
    ['day', 'Day score', right(daytime), 'pulse − your usual at that time', 'Measured every 15 minutes while you are awake and sitting still, until you fall asleep. Walking, chores, naps and exercise are left out. “Unusually high” is what you reach for 45 minutes on only about 1 day in 20.'],
    ['sport', 'Exercise', 'Left out', 'highest pulse = 208 − 0.7 × age<br>effort = (pulse − resting) ÷ (highest − resting)<br>load = minutes × effort × 0.64 × e<sup>1.92 × effort</sup>',
      'Comes from Google. If Google missed it, 10 minutes of moving at 40% effort or more are enough. It is left out until your pulse has settled, up to 5 hours after a long match. Hard exercise can also raise your pulse and skin temperature and lower your HRV the night after. The app learns how much from your own nights and takes it out. Check-ins during exercise don’t tune anything.'],
    ['night', 'Night score', right(night), Object.entries(percents(mix.signals)).map(([k, v]) => `${v}% ${nightNames[k]}`).join(' + '), 'Added up as distances from your usual. Low HRV, short sleep, a high pulse, fast breathing and warm skin raise it. Sleep counts in hours, naps included, up to the most that is recommended at your age. The studies show which way each one goes under stress or strain. How much each one counts is a choice of this app.'],
    ['sick', 'Illness sign', key && day.night.sick ? 'Yes' : 'None', 'skin, breathing and resting pulse:<br>each at least 1 usual swing up', 'Illness tends to raise all three, stress mostly the pulse. On ordinary nights this happens once in 60 at most. Alcohol or a hot room can do it too, and a mild cold may not show. It is no diagnosis.'],
    ['debt', 'Sleep debt', debt == null ? '–' : inHours(debt), `debt = nights × ${neat(sleepNeed(s.data.age))} − sleep${debt > 0 ? `<br>${counted.length} × ${exact(sleepNeed(s.data.age))} − ${exact(counted.reduce((a, n) => a + n.slept, 0))} = ${exact(debt)}` : ''}`, `Experts recommend ${low} to ${high} h ${hasAge(s) ? `at ${esc(s.data.age)}` : 'for adults'}. The middle counts as what you need. Your last 14 nights count, and the debt never goes below 0. It does not change your stress score. Your band counts only the time asleep, which people overestimate by about 0.8 h, so a few hours of debt are common. The band’s own errors can move it by about 3 h.`],
    ['long', 'Long sleep', long ? (long.often ? 'Often' : exact(long.slept)) : 'None', `long = more than ${high} h asleep in a day, naps included<br>often = your average of the last 14 nights is that long`, `It only shows on the home page when it happens. An average needs ${LONG_NIGHTS} nights. In studies, people who sleep long get ill and die earlier more often, but genetic studies found no sign that long sleep causes coronary heart disease, strokes or depression. It does not change your stress score. Fitness age adds a little for it.`],
    ['bedtime', 'Bedtime', beds ? `${beds.onTime} of ${beds.nights.length}` : '–', `usual = middle of your last 30 bedtimes<br>on time = within ${ON_TIME} min of it`, `It needs ${FEWEST} nights. In students with a Fitbit, the pulse was slightly higher in nights that began at least half an hour late, and into the next day. It does not change your stress score.`],
    ['drinks', 'Drinks', plural(s.data.drinks.length, 'log'), 'effect = nights after it − your other nights', `Nights are compared within the same week, with weekday, bedtime and exercise held the same. For sleep, going to bed later counts as part of the effect. Caffeine counts as late if more than ${Math.round(self.limit)} mg of it is left at bedtime, see Caffeine below. A number needs ${WITH} nights after a drink, ${WITHOUT} without, and a difference that chance alone rarely makes. Of invented people whose drinks did nothing, about 1 in 25 saw one at some point in 11 weeks. It counts from your first log, so a drink you don’t log makes the effect look smaller. It does not change your stress score. After logged alcohol, there is no illness sign.`],
    ['caffeine', 'Caffeine', `Half gone in ${self.half.toFixed(1)} h`,
      `your body water = ${self.water.toFixed(1)} L, from height, weight, age and sex<br>half gone every = 4.3 h × (your water ÷ ${bodyWater(TYPICAL).toFixed(1)} L) ÷ (how fast you break it down ÷ typical)`,
      `Caffeine spreads through the water in your body, so a bigger body holds the same cup more thinly. The liver breaks it down at a rate that follows weight, build and sex, measured in 786 adults. The 4.3 h for a typical adult is what the two sleep limits of the review above agree on, and ${Math.round(self.limit)} mg is what both leave at bedtime${self.own ? ', here scaled to your own body water' : ''}. A coffee peaks after about 45 min.
      ${self.own ? 'Your height and weight are in this.' : 'Add your height and weight in Settings to fit this to you.'} Body size alone only moves it between about 3.5 and 5 h. Smoking makes it about a third faster and hormonal contraception about 40% slower. Even so, of two people of the same size one may clear it in 2 h and the other in 9, and no wristband can tell which you are. Treat the numbers as a rough guide.`],
    ['nap', 'Nap', naps ? { taken: 'Taken', none: 'Not needed', late: 'Too late', open: 'Suggested' }[naps.status] : 'No data', `${clock(dayStart(today()) + NAP.from * HOUR)} - ${clock(dayStart(today()) + NAP.to * HOUR)}, ${NAP.awake} h after getting up`, `Suggested after less than ${low} h of sleep, or on the day of a match. The length is time asleep: ${NAP.short.join(' to ')} minutes after a short night, ${NAP.match.join(' to ')} before a match. The hours come from a review of athletes. The ${NAP.awake} hours are our own guess for late risers. A nap counts toward your sleep debt, and the time of it is left out of your stress score.`],
    ['plan', 'Big day', next ? PLANS[next.kind] : 'None', 'bedtime = getting up − goal ÷ share of the time in bed asleep', `The goal is ${neat(sleepNeed(s.data.age))} a night, and for a match ${high} h, the most that is recommended ${hasAge(s) ? 'at your age' : 'for adults'}. The ${WEEK} nights before count, naps included. How much this helps is uncertain: the tennis study had 12 players and no comparison group, and there is none on interviews.`],
    ['tuning', 'Tuning', status === 'learning' ? `${have.checkIns} of ${NEED.checkIns}` : tuned ? 'On' : 'Off', 'new weight = standard + what check-ins show',
      `Readings that follow how you feel count more (Bayesian ridge regression). It needs ${NEED.checkIns} check-ins over ${NEED.days} days, and is only used if it beats the standard on days it has not seen.${status === 'personal' ? ` Of two moments, it picked the more stressful one ${percent(after)} of the time, the standard ${percent(was)}.` : ''}`],
    ['age', 'Fitness age', age == null ? '–' : `About ${age}`, `years = 8 × log₂(risk)${age == null ? '' : `<br>${s.data.age} ${r.parts.filter((p) => !none(p.years)).map((p) => `${signed(p.years)} ${p.key}`).join(' ')}`}`, `The risk of dying doubles about every 8 years of age, so large studies let habits be turned into years. ${r.parts?.some((p) => p.key === 'fitness') === false ? 'Steps count half, because active people also have a lower pulse.' : 'Pulse and steps count half, because they overlap with fitness.'} The risk grows like that only from about 30 on. Before that, take it as a comparison with others your age. It never goes below ${YOUNGEST}.`],
  ].map(([id, title, value, formula, text]) => [id, title, value, `<p class="formula">${formula}</p><p class="soft">${text}</p><p class="soft sources">${sources(id)}</p>`]);
  return card('formula', 'How it works', '', folds('how', s.ui.how, rows));
}

/** The topics in RESEARCH that a formula rests on. The others are a choice of this app. */
const BASED_ON = { yours: ['swing'], sport: ['sport'], night: ['stress', 'sick'], sick: ['sick'], debt: ['debt'], long: ['long', 'debt'], bedtime: ['bedtime'], drinks: ['drinks'], caffeine: ['caffeine'], nap: ['nap'], plan: ['plan', 'debt'], age: ['years', 'fitness', 'pulse', 'steps', 'sleep'] };
const studyLink = (name, number) => `<a href="https://pubmed.ncbi.nlm.nih.gov/${number}/" target="_blank" rel="noopener">${name}</a>`;
function sources(id) {
  const names = new Map((BASED_ON[id] ?? []).flatMap((topic) => RESEARCH.find(([key]) => key === topic)[2]).map(([name, number]) => [number, name.split(',')[0]]));
  return names.size ? `Sources: ${[...names].map(([number, name]) => studyLink(name, number)).join(', ')}` : 'Not from a study. This is how this app works it out.';
}

/** What the formulas rest on: topic, then for each study its name, its number at PubMed, what it found and which company had a part in it. */
const RESEARCH = [
  ['stress', 'Stress and HRV', [['Kim 2018, Psychiatry Investigation', 29486547, 'A review of studies on stress. In most of them HRV changed under stress, usually because the calming part of the nervous system was less active.'],
    ['Bloomfield 2024, PLOS Digital Health', 38602898, '525 first-year students with a wearable. Stress was less likely with each hour more of sleep, and more likely with a higher resting pulse, faster breathing or lower HRV at night.']]],
  ['swing', 'Usual swings', [
    ['Bellenger 2022, Sensors', 36146073, 'In 11 athletes, HRV changed by 5.4% (of its logarithm) from night to night. It is why one low night means little.', 'the lab gets support from WHOOP, which makes the band'],
    ['Quer 2020, PLOS One', 32023264, 'For most people, the highest and lowest resting pulse of a week are only 3 bpm apart.'],
    ['Natarajan 2021, npj Digital Medicine', 34526602, 'Fitbit data: for most people of 20 to 24, breathing during sleep varied by 2.3 to 9.5% over two weeks.', 'the authors work for Fitbit'],
    ['Zhu 2021, Journal of Medical Internet Research', 34100763, 'Wrist temperature during sleep in 57 women. It had a spread of 0.34&nbsp;°C, which includes differences between the women, and rose by 0.3&nbsp;°C after ovulation.', 'some authors worked for Ava, which makes the tracker'],
    ['Knutson 2007, Sleep', 17580601, 'Measured at the wrist, how long someone slept changed by 1.26 hours from night to night. So half an hour less says little.']]],
  ['sick', 'Signs of illness', [
    ['Natarajan 2020, npj Digital Medicine', 33299095, 'Fitbit data of 2,745 people with COVID-19. During the illness, breathing and heart rate were usually up and HRV was down.', 'the authors were paid by Fitbit'],
    ['Smarr 2020, Scientific Reports', 33318528, 'In the first 50 people with COVID-19 in the study, a wearable picked up a rise in skin temperature that went along with fever.', 'paid for by Oura, which makes the ring'],
    ['Altini 2021, Sensors', 34883936, '28,175 people over five years. Being sick raised the resting pulse by 6% and lowered HRV by 10%. A lot of alcohol did about the same, so the two are hard to tell apart.', 'the author makes an HRV app'],
    ['Natarajan 2021, npj Digital Medicine', 34526602, 'With COVID-19 symptoms, 36% had a reading of at least 3 more breaths a minute within the week around it. For the others, breathing rose less or not at all.', 'the authors work for Fitbit']]],
  ['sport', 'Exercise', [
    ['Leota 2025, Nature Communications', 40234380, '14,689 people and 4 million nights. The harder and later the exercise, the higher the pulse and the lower the HRV that night, most of all when it ended less than 4 hours before sleep.', 'two authors are from WHOOP, which makes the band'],
    ['Hynynen 2010, International Journal of Sports Medicine', 20419617, 'Ten active men. In the night after an endurance session, the pulse was 9% higher and HRV 13% lower than after a day of rest.'],
    ['Okamoto 2026, Physiological Reports', 42374861, 'A pilot with 14 runners. During 8 days of harder training, the skin on their chest got warmer at night than during normal training. The wrist was not measured.'],
    ['Tanaka 2001, Journal of the American College of Cardiology', 11153730, 'The highest pulse is about 208 − 0.7 × age, from 351 studies with 18,712 people and a test of 514 more. That is an average, so yours can differ.'],
    ['Morton 1990, Journal of Applied Physiology', 2246166, 'Turns training into one number that counts a high pulse far more, known as Banister’s training impulse. The app uses its numbers for men. Those for women differ, which matters little here, as you are only compared with yourself.'],
    ['Fahey 2022, Archives of Physical Medicine and Rehabilitation', 33383032, 'Its table of exercise guidelines calls 40 to 59% of the way from the resting to the highest pulse moderate exercise.']]],
  ['debt', 'Sleep debt', [
    ['Hirshkowitz 2015, Sleep Health', 29073398, 'An expert panel recommends 8 to 10 hours for teenagers, 7 to 9 for adults and 7 to 8 from age 65. Sleep debt counts with the middle.'],
    ['Lauderdale 2008, Epidemiology', 18854708, 'In 669 people, trackers measured 6 hours of sleep while they themselves said 6.8. Large studies of sleep and health ask people, so a measured debt looks larger than it is.'],
    ['Van Dongen 2003, Sleep', 12683469, 'Short nights add up. Attention slipped with every hour awake beyond 15.8 a day, which leaves 8.2 for sleep. After two weeks with 6 hours or less it was as poor as after up to two nights without sleep.']]],
  ['long', 'Long sleep', [
    ['Jike 2018, Sleep Medicine Reviews', 28890167, '137 studies with 5.1 million people. Those who slept long had a 39% higher risk of dying than those with normal sleep, 26% for diabetes and 46% for a stroke. It says that it is open whether the long sleep causes this.'],
    ['Zhai 2015, Depression and Anxiety', 26047492, '7 studies that followed adults. Depression was 42% more likely in those who slept long, and 31% in those who slept short.'],
    ['Wang 2022, Frontiers in Cardiovascular Medicine', 36035915, 'A review that includes 11 studies of genes. They point to short sleep as a cause of coronary heart disease. They found no sign of that for long sleep, and none for strokes.'],
    ['Ryu 2026, Sleep', 43147709, 'A study of genes. Long sleep did not raise the risk of depression, but depression seemed to make sleep longer.'],
    ['Watson 2015, Sleep', 26039963, 'Two medical societies recommend at least 7 hours and set no upper limit. Regularly more than 9 may suit young adults, people catching up on sleep and people who are ill. Whether it is a risk for others is uncertain.']]],
  ['bedtime', 'Regular bedtimes', [
    ['Faust 2020, npj Digital Medicine', 32219180, '557 students with a Fitbit. Going to bed 30 minutes later than normal went with a resting pulse 0.2 bpm higher, into the next day. That is small, and longer delays were counted separately.'],
    ['Windred 2024, Sleep', 37738616, '60,977 adults with a wrist tracker. Those with more regular sleep had a 20 to 48% lower risk of dying than the least regular fifth. Regularity said more than length. It does not prove a cause.', 'two authors run a company for circadian health']]],
  ['drinks', 'Caffeine and alcohol', [
    ['Gardiner 2023, Sleep Medicine Reviews', 36870101, '24 studies. Caffeine shortened sleep by 45 minutes on average. To avoid that, a coffee (107 mg) should be at least 8.8 hours before bed and a pre-workout (217.5 mg) at least 13.2.'],
    ['Gardiner 2025a, Sleep', 39377163, '23 young men in a trial. 400 mg of caffeine disturbed sleep even 12 hours before bed. 100 mg did not, not even 4 hours before. So for a single coffee, the limit in this app is on the careful side.'],
    ['Drake 2013, Journal of Clinical Sleep Medicine', 24235903, '400 mg of caffeine, about four coffees, still disturbed sleep when taken 6 hours before bed.', 'paid for by Zeo, which made a sleep tracker'],
    ['Gardiner 2025b, Sleep Medicine Reviews', 39631226, '27 studies. About two drinks already disturbed dream sleep, and more did so more. What alcohol does to the hours of sleep stayed unclear.'],
    ['Pietilä 2018, JMIR Mental Health', 29549064, '4,098 employees. Recovery in the first 3 hours of sleep, worked out from HRV, was 9 points lower after a little alcohol, 24 after a moderate amount and 39 after a lot. It was stronger in young people.', 'authors work for Firstbeat and Nokia'],
    ['Altini 2021, Sensors', 34883936, 'A lot of alcohol raised the resting pulse and lowered HRV about as much as being sick.', 'the author makes an HRV app']]],
  ['caffeine', 'How fast caffeine leaves you', [
    ['Watson 1980, The American Journal of Clinical Nutrition', 6986753, '723 adults. How much water a body holds, from height, weight, age and sex, fitted to measurements. Caffeine spreads through that water.'],
    ['Tantcheva-Poór 1999, Pharmacogenetics', 10376760, 'Caffeine measured in the saliva of 786 healthy adults. How fast it is broken down follows body weight and build, is 10% lower in women, 28% lower on hormonal contraception and up to 72% higher in smokers. All of that together explained 37% of the differences between people: one person’s own speed is still 0.46 to 2.2 times the estimate.'],
    ['Liguori 1997, Pharmacology, Biochemistry and Behavior', 9329065, '13 people. Caffeine from coffee peaked after 42 minutes, as it did from cola, and sooner than from a capsule.'],
    ['Seng 2009, Journal of Clinical Pharmacy and Therapeutics', 19125908, '24 healthy men. Half the caffeine was gone after 4.3 hours in non-smokers and 3.0 hours in smokers.'],
    ['Blanchard 1983, Journal of Pharmacokinetics and Biopharmaceutics', 6886969, 'Young and elderly men broke caffeine down at the same rate, so age itself changes little. Between people the half-life ran from 2.3 to 9.9 hours.']]],
  ['nap', 'Naps', [
    ['Brooks 2006, Sleep', 16796222, '24 young adults after a night of about 5 hours. A nap of 10 minutes helped right away and for up to 155 minutes. One of 20 helped after about half an hour. After 30 minutes, people were less alert at first.'],
    ['Mesas 2023, British Journal of Sports Medicine', 36690376, '22 trials with 291 active men aged 18 to 35. Naps improved physical and mental performance, most of all those of 30 to 60 minutes, more than an hour before the test. Women were not studied.'],
    ['Lastella 2021, Nature and Science of Sleep', 34194254, '37 studies of athletes. It recommends naps between 1 and 4 p.m. and at least 30 minutes to wake up before playing. Most of the studies gave few details.'],
    ['Romyn 2022, International Journal of Sports Physiology and Performance', 35606094, '12 trained men. After naps of 1 or 2 hours they felt less ready to play, so the authors advise about an hour in between.'],
    ['Mantua 2017, Sleep Medicine', 28899546, 'A review. Naps have clear benefits, but people who nap often also have more illnesses. Which causes which is not known.']]],
  ['plan', 'Sleep before a big day', [
    ['Schwartz 2015, Physiology and Behavior', 26325012, '12 college tennis players aimed for 9 hours a night for a week, naps included. They slept 8.9 instead of 7.1 hours, and 42% instead of 36% of their serves were in. Few players and no comparison group, so practice could be part of it.'],
    ['Okano 2019, npj Science of Learning', 31583118, '88 students with a wearable. Longer, better and more regular sleep in the weeks before a test went with better grades. The single night before made no difference.'],
    ['Rupp 2009, Sleep', 19294951, '24 adults. Those who spent 10 hours in bed for a week stayed more alert when their nights were cut short afterwards.']]],
  ['sitting', 'Sitting', [['Zheng 2026, Nature Communications', 41946734, '15,327 Fitbit users. The middle one sat 11.6 h and took 7,416 steps a day, which is what the Sitting row shows as “Others”. Those who sat 14 h a day instead of 8 got several illnesses more often. For six of them, such as high blood pressure and diabetes, 1,700 to 5,500 more steps a day made up for it. For heart disease, no number did. It shows who got ill, not what caused it.', 'one author gets research money from Google, which owns Fitbit']]],
  ['food', 'Food and supplements', [
    ['Bayes 2022, The American Journal of Clinical Nutrition', 35441666, 'Young men with depression. After 12 weeks of Mediterranean food their symptoms had fallen far more than with friendly company alone. They knew what they were getting, which can make the difference look larger.'],
    ['Firth 2019, Psychosomatic Medicine', 30720698, 'All trials of better diets together. The effect on low mood was small, and there was none on anxiety.'],
    ['Bafkar 2024, BMC Psychiatry', 38890670, '23 trials of omega-3 for anxiety. About 2 g a day did most and less did little, but the certainty is very low. This app stays at 1 g because of the next study.'],
    ['Gencer 2021, Circulation', 34612056, '7 trials with 81,210 patients, 65 years old on average. An irregular heartbeat was more common with omega-3: 12% at up to 1 g a day and 49% above that.'],
    ['Gerolymos 2026, Molecular Psychiatry', 42410082, '31 trials of L-theanine. One dose of 200 mg helped attention. Less stress was modest and mostly came from weaker trials.', 'one author founded a supplement company'],
    ['Alsanie 2026, Complementary Therapies in Medicine', 41644067, '22 trials of ashwagandha. Less stress and anxiety, but the trials differ a lot.'],
    ['Björnsson 2020, Liver International', 31991029, 'Five people with liver injury and jaundice after ashwagandha. None had liver failure.'],
    ['Mahmoudi 2026, Nutritional Neuroscience', 41693488, '34 trials of saffron. People rated their own mood better, but clinicians saw no clear change.'],
    ['Ranchordas 2013, Journal of Sports Science and Medicine', 24149799, 'Advice for tennis: 6 to 10 g of carbs and about 1.6 g of protein per kg a day. This app uses the lower end for carbs.'],
    ['Morton 2018, British Journal of Sports Medicine', 28698222, '49 studies. Protein beyond about 1.6 g per kg a day added no more muscle.', 'an author was paid by the US National Dairy Council'],
    ['Res 2012, Medicine and Science in Sports and Exercise', 22330017, 'Protein right before sleep was used well overnight, and muscles built up more.'],
    ['Kreider 2017, Journal of the International Society of Sports Nutrition', 28615996, 'A review. Creatine helps training and was safe in healthy people.'],
    ['Eckert 2025, British Journal of Nutrition', 41189312, '11 trials of creatine for low mood. The benefit was too small to matter on average and may be none, so it is listed for recovery only.'],
    ['Daab 2026, Sports Medicine - Open', 41945263, 'Tart cherry juice. Strength came back faster after hard exercise, soreness did not clearly improve. The certainty is low to moderate.'],
    ['Wastyk 2021, Cell', 34256014, '36 adults ate more fiber or more fermented food. Fermented food lowered signs of inflammation.', 'some authors founded gut health companies'],
    ['Schuster 2025, Nature and Science of Sleep', 40918053, 'Poor sleepers took magnesium for 4 weeks. The benefit was small, and larger in those who eat little of it.', 'an author is funded by supplement makers'],
    ['Farrokhyar 2015, Sports Medicine', 25277808, 'Many athletes have too little vitamin D, above all in winter and spring.'],
    ['Al-Saad 2026, Frontiers in Sports and Active Living', 41908212, '44 studies. About 9 to 15% of the supplements tested held banned or unapproved substances, most often pre-workouts, weight-loss and muscle products.']]],
  ['fitness', 'Cardio fitness', [
    ['Lang 2024, British Journal of Sports Medicine', 38599681, 'Each step in fitness (3.5 ml/kg/min) went with an 11 to 17% lower risk of dying. Fitness age uses 11%.'],
    ['Kaminsky 2015, Mayo Clinic Proceedings', 26455884, 'Typical fitness by age and sex, measured on treadmills.']]],
  ['pulse', 'Resting pulse', [
    ['Zhang 2016, CMAJ', 26598376, '46 studies with 1.2 million people. Every 10 bpm more went with a 9% higher risk of dying.'],
    ['Quer 2020, PLOS One', 32023264, 'The average resting pulse of 92,457 people with a wrist tracker was 65 bpm.']]],
  ['steps', 'Steps', [['Paluch 2022, The Lancet Public Health', 35247352, '15 studies with 47,471 adults. Compared with 3,600 steps a day, the risk of dying was 40% lower at 5,800, 45% at 7,800 and 53% at 10,900. It levelled off at 8,000 to 10,000, from age 60 at 6,000 to 8,000.']]],
  ['sleep', 'Sleep length', [['Yin 2017, Journal of the American Heart Association', 28889101, 'The risk of dying was lowest at about 7 hours. It was 6% higher for each hour less and 13% for each hour more. Long sleep can also be a sign of an illness, so fitness age counts only what is beyond the recommended hours.']]],
  ['years', 'Risk in years', [
    ['Spiegelhalter 2016, BMC Medical Informatics and Decision Making', 27496144, 'How a higher or lower risk becomes years of age. It says the risk of dying doubles about every 7 years, from age 30 on.'],
    ['Fedichev 2018, Frontiers in Genetics', 30405692, 'Says about every 8 years, which fitness age uses.']]],
  ['exact', 'How exact a band is', [['Nelson 2019, JMIR mHealth and uHealth', 30855232, 'One person wore an older Fitbit and a medical ECG for 24 hours. The Fitbit read 3.5 bpm too low on average. Your score compares you with yourself, so a steady error like that mostly cancels out.']]],
  ['trust', 'Living with scores', [
    ['Gavriloff 2018, Journal of Sleep Research', 29989248, '63 people with insomnia got made-up sleep scores. Those told they slept badly felt more tired and less alert by the evening than those told they slept well. A number can change how you feel, even when it is wrong.'],
    ['Baron 2017, Journal of Clinical Sleep Medicine', 27855740, 'Describes people who chased perfect tracker numbers, which can become a worry of its own.']]],
];

const research = (s) => card('book', 'Research', '', `${folds('study', s.ui.study, RESEARCH.map(([id, title, studies]) => [id, title, studies.length > 1 ? `${studies.length} studies` : '1 study',
  studies.map(([name, number, found, company]) => `<p>${studyLink(name, number)}<br>${soft(`${found}${company ? ` Company link: ${company}.` : ''}`)}</p>`).join('')]))}
  <p class="soft">All of these appeared in peer-reviewed journals, where experts check a study before it is published. That makes it more reliable, not certain. Small studies say less, and where a company had a part in one, it says so.</p>
  <p class="soft">Not from studies: how much each reading counts, the scale from 0 to 100, and where raised and high begin. The weights are a starting point that your check-ins adjust.</p>`);

const secretField = () => `<label>Client secret<input id="secret" type="password"${secret() ? ' placeholder="Saved on this phone"' : ''} autocomplete="off" autocapitalize="off" spellcheck="false"></label>`;
const secretHelp = 'Find it in your <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noopener">Google project</a>: open Stress tracker, tap Add secret and copy the new one. Treat it like a password. It is stored only on this phone and sent only to Google.';
const clientField = (s, hint = '') => `<label>Google client ID<input id="client" autocomplete="off" autocapitalize="off" spellcheck="false"${hint} value="${esc(s.data.clientId)}"></label>`;

/** What to eat and take for what, to tick off each day. */
function checklist(s) {
  const had = hadOn(s.data.had, today());
  const rows = Object.entries(foods(s.data.weight)).map(([id, { title, items, skip }]) => {
    const done = items.filter(([item]) => had.includes(item)).length;
    return [id, title, done ? `${done} today` : '', `<div class="eat">${items.map(([item, name, amount]) => `<button data-had="${item}" aria-pressed="${had.includes(item)}"><i></i><span>${name}<br><small class="soft">${amount}</small></span></button>`).join('')}</div>${skip ? `<p class="soft">Better not: ${skip}</p>` : ''}`];
  });
  return card('cup', 'Food and supplements', '', `${folds('goal', s.ui.goal, rows)}
    <p class="soft">Ticks reset each day. If you compete, only buy “NSF Certified for Sport”. With medication or a condition, ask a doctor or pharmacist first.</p>`);
}

function settings(s) {
  const stays = staysSignedIn();
  const mix = s.learned.mix && s.data.adjust ? JSON.stringify(s.learned.mix) : 'standard';
  return card('phone', 'Settings', '', folds('row', s.ui.row, [
    ['google', 'Google Health', stays ? 'Connected' : 'Sign in every hour', `${stays ? '<p class="soft">Signed in. This page renews it by itself.</p>'
      : `<p>Google asks you to sign in again every hour. Add your client secret once and this page renews the sign-in by itself.</p>${secretField()}<button class="main" data-do="stay">Stay signed in</button><p class="soft">${secretHelp}</p>`}
      ${clientField(s)}<button data-do="saveClient">Save client ID</button>`],
    ['about', 'About you', s.data.age ? esc(s.data.age) : 'Not set', `${birthdayField(s, '')}${sexField(s, 'sex')}${sizeField(s, '', 'height', 'Height in cm', 120, 230)}${sizeField(s, '', 'weight', 'Weight in kg', 25, 300)}${habitField(s, 'habit')}<button class="main" data-do="saveAbout">Save</button>
      <p class="soft">Age and sex tell exercise from stress and give your sleep debt and fitness age. Height and weight are only used for caffeine and the amounts of food, and are not needed. ${s.demo ? 'Here it only changes the sample.' : 'It stays on this phone.'}</p>`],
    ['widget', 'Widget', s.data.sentAt ? `Sent ${date(dayKey(s.data.sentAt), { month: 'short', day: 'numeric' })}` : '', `${s.learned.mix || s.data.sentAt ? `<p class="soft">The widget keeps the formula you last sent.</p><a class="button main" data-sent href="scriptable:///run/Stress%20Widget?mix=${encodeURIComponent(mix)}">Send my formula to the widget</a>` : ''}
      <a class="button" href="widget.html">Set up the Home Screen widget</a>${stays ? '<button data-do="copySecret">Copy client secret for the widget</button>' : ''}`],
    ['alerts', 'Alerts and reminders', 'In the widget', `<p class="soft">The widget checks your stress by itself, without any open app. It can alert you when stress stays unusually high or you may be getting sick, and show your score at set times.</p><a class="button main" href="scriptable:///run/Stress%20Widget?alerts=1">Set up in Scriptable</a>`],
    ['data', 'Your data', 'On this phone', `<p class="soft">Your readings go straight from Google to this phone and stay here.</p><button data-do="copyData">Copy my data for a new icon</button>
      <p class="soft">Copies your check-ins, what you entered about yourself, your Google client ID and secret. Paste it only into the new Stress app.</p><button data-do="wipe">Delete everything on this phone</button>`],
  ].filter(([id]) => !s.demo || id === 'about'))); // the other rows are about the real data
}

function scoreScreen(s) {
  const text = {
    personal: `It starts from a standard formula. Your ${s.learned.have.checkIns} check-ins have tuned it to how stress feels for you.`,
    standard: 'It uses a standard formula, which fits your check-ins best.',
    learning: 'It uses a standard formula for now. Your check-ins will tune it to how stress feels for you.',
  }[s.learned.status];
  return `${heading('Your score', text)}${which(s)}${weights(s)}${checklist(s)}${settings(s)}${how(s)}${research(s)}
    ${card('health', GUIDE, '', `<p>${HINT}</p>
      <p>If you feel fine and the score is high, trust how you feel. If you feel unwell and it is low, trust that too. You don’t have to chase a perfect number, and one bad day means little.</p>
      <p class="soft">The score shows how worked up your body is, not why. Coffee, illness, heat and excitement raise it too. It is not medical advice. ${DOCTOR}</p>`)}`;
}
const [GUIDE, HINT, DOCTOR] = ['A guide, not a rule', 'These numbers are estimates from a wristband. Let them give you a hint, not decide your day.', 'If something worries you, talk to a doctor.'];
/** The short form of that note, which comes up each time the app opens. */
export const reminder = () => `<section role="dialog" aria-modal="true" aria-labelledby="guide"><h2 id="guide"><span class="badge">${icon('health')}</span>${GUIDE}</h2>
  <p>${HINT}</p><p class="soft">${DOCTOR}</p><button class="main">Got it</button></section>`;

// MARK: Around the screens

function checkIn(s) {
  const now = s.data.checkIns.filter((c) => dayOf(c.t, s.data.days) === today());
  const saved = now.find((c) => c.t === s.ui.saved);
  const match = agreement(s.data.checkIns);
  let text;
  if (saved) {
    const measured = measuredAt(saved.t, s.results);
    const fits = saved.level === 3 || (saved.level > 3) === (measured >= 50);
    text = `Saved as ${FEEL[saved.level - 1].toLowerCase()}. ${measured == null ? 'It counts after the next update.' : fits ? `Your pulse agrees, with stress at ${Math.round(measured)}.` : `Your pulse says ${Math.round(measured)}, which helps the score adjust.`}`;
  } else if (now.length) text = `Today: ${stop(list(now.slice(-3).map((c) => `${FEEL[c.level - 1].toLowerCase()} at ${clock(c.t)}`)))}`;
  else if (match) text = `The score ${match.matches ? 'fits how you feel' : 'does not clearly follow how you feel yet'}: ${Math.round(match.stressed)} on average when stressed, ${Math.round(match.calm)} when calm.`;
  else text = 'This teaches the score what stress feels like for you. Calm moments count as well.';
  const column = (from, n) => Array.from({ length: n }, (_, i) => [4, from - i * 6]);
  return `<div class="line"><h2>How do you feel?</h2><span class="soft">Now, ${clock(Date.now())}</span></div>
    <div class="feel">${FEEL.map((name, i) => `<button data-feel="${i + 1}" aria-pressed="${saved?.level === i + 1}"><svg viewBox="0 0 8 30" aria-hidden="true">${dots(column(27, i + 1), `var(--${FEEL_COLOR[i]})`, 4.4)}${dots(column(27 - (i + 1) * 6, 4 - i), '#fff', 4.4, 0.16)}</svg><span>${name}</span></button>`).join('')}</div>
    <div class="line said"><p class="soft" aria-live="polite">${text}</p>${now.length ? `<button class="small" data-do="undo">Undo${saved ? '' : ' last'}</button>` : ''}</div>`;
}

const remove = (name, value, what) => `<button class="round quiet" data-${name}="${value}" aria-label="Remove ${what}">${icon('close')}</button>`;
/** A log of one day, newest first. The time can be changed, see app.mjs. */
function drinkLog(s) {
  const recent = s.data.drinks.filter((d) => d.t > Date.now() - 24 * HOUR).sort((a, b) => b.t - a.t);
  const usual = rhythm(s.data.days, today());
  const cards = Object.entries(DRINKS).map(([what, d]) => {
    const amount = amountFor(what, s.data.drinks, s.ui.amounts);
    const turn = (way, sign, word, off) => `<button class="round" data-amount="${what},${way}" aria-label="${word}, ${d.name}"${off ? ' disabled' : ''}>${icon(sign)}</button>`;
    return `<div class="pour"><span>${d.name}</span><div class="line">${turn(-1, 'minus', 'Less', amount <= d.least)}<span class="much" aria-live="polite">${amountOf(what, amount)}</span>${turn(1, 'plus', 'More', amount >= d.most)}</div><button data-drink="${what}" aria-label="Add ${amountOf(what, amount)}, ${d.name}">Add</button></div>`;
  });
  const self = caffeineOf(s.data);
  const cup = amountFor('caffeine', s.data.drinks, s.ui.amounts);
  const bed = usual && nextBed(usual, Date.now());
  const before = usual && hoursBefore(cup, highest(recent, bed, self).mg, self);
  const guide = 'Tea has about 50 mg and a coffee 100. One drink is about a 12 oz bottle of beer.';
  const advice = !usual ? guide
    : `${guide} ${before === Infinity ? `What you logged can still shorten your sleep at your usual bedtime, ${stop(about(usual.bed))}` : `For your usual bedtime, ${about(usual.bed)}, studies suggest ${recent.some((d) => d.what === 'caffeine') ? 'another ' : ''}${cup} mg by ${stop(about(usual.bed - before))}`}`;
  return `<div class="line"><h2>What did you drink?</h2></div>
    <div class="picks two">${cards.join('')}</div>
    ${recent.length ? `<div class="logged">${recent.map((d) => `<div class="line"><label for="drink-${d.id}">${DRINKS[d.what].name}, ${amountOf(d.what, d.amount)}<br><small class="soft" id="on-${d.id}">${whichDay(d.t)}</small></label><input type="time" id="drink-${d.id}" value="${format24(d.t)}">${remove('undrink', d.id, DRINKS[d.what].name.toLowerCase())}</div>`).join('')}</div>` : ''}
    <p class="soft">${advice}</p>`;
}
export const whichDay = (t) => (dayKey(t) === dayKey(Date.now()) ? 'Today' : 'Yesterday');
const format24 = (t) => { const d = new Date(t); return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':'); };

function planLog(s) {
  const coming = s.data.plans.filter((p) => p.date >= today()).sort((a, b) => (a.date < b.date ? -1 : 1));
  return `<div class="line"><h2>A big day coming up?</h2></div>
    <label>Date<input type="date" id="plan-date" min="${today()}" value="${addDays(today(), 1)}"></label>
    <div class="picks four">${Object.entries(PLANS).map(([kind, name]) => `<button data-plan="${kind}"><span>${kind === 'other' ? 'Other' : name}</span></button>`).join('')}</div>
    ${coming.length ? `<div class="logged">${coming.map((p) => `<div class="line"><span>${PLANS[p.kind]}<br><small class="soft">${date(p.date, LONG)}</small></span>${remove('unplan', p.date, `${PLANS[p.kind].toLowerCase()} on ${date(p.date, LONG)}`)}</div>`).join('')}</div>` : ''}
    <p class="soft">Your sleep in the ${WEEK} nights before then shows on the home page.</p>`;
}

const LOGS = { feel: ['Feeling', checkIn], drink: ['Drink', drinkLog], plan: ['Big day', planLog] };
const sheet = (s) => `<div class="sheet" role="dialog" aria-label="Log something">${pill('log', 'What to log', Object.entries(LOGS).map(([id, [name]]) => [id, name, s.ui.log === id]))}${LOGS[s.ui.log][1](s)}</div>`;

/** The charts to slide along, each with the card it is on. A finger that slides only draws that card again. */
export const SLIDES = { day: scoreCard, pick: dayByDay, debt: debtByDay, bed: bedtimes, cell: hours, week: (s) => ageTrend(s, Number(s.data.age)) };
const SCREENS = { today: todayScreen, trends: trendsScreen, body: bodyScreen, score: scoreScreen };

export function dock(s) {
  const tab = (id, name, title) => [id, icon(name), s.ui.tab === id, title];
  const add = `<button class="add" data-do="sheet" aria-expanded="${s.ui.sheet}" aria-label="${s.ui.sheet ? 'Close check-in' : 'Check in'}">${icon(s.ui.sheet ? 'close' : 'plus')}</button>`;
  return `${s.ui.sheet ? '<div class="scrim" data-do="sheet"></div>' : ''}<nav class="dock">${s.ui.sheet ? sheet(s) : ''}${pill('tab', 'Screens', [tab('today', 'home', 'Today'), tab('trends', 'bars', 'Trends'), ['check-in', add], tab('body', 'body', 'Fitness age'), tab('score', 'sliders', 'Your score and settings')], 'tabs')}</nav>`;
}

const noteCard = (s) => (s.note ? `<section class="note" role="status"><p>${esc(s.note)}</p></section>` : '');
const finish = () => (awaitingCode() ? `<section><h2>Finish signing in</h2>
  <p>If Google left you with a code, paste it here.</p>
  <label>Code<input id="code" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
  <button class="main" data-do="paste">Finish</button></section>` : '');

/** The score that colors the background: of the reading that is open, otherwise of the day. 0 to 100, high is bad. */
export function mood(s) {
  const { tab, picked, organ, part, metric } = s.ui;
  if (tab === 'body') {
    const { status, delta, parts } = fitnessAge(s.data.days, s.data);
    // Three years younger is as green, seven years older as red as it gets.
    return status === 'ready' ? clamp(50 + 5 * (parts.find((p) => p.key === part)?.years ?? delta), 0, 100) : null;
  }
  const key = tab === 'today' ? picked : tab === 'trends' ? across(s).at : latest(s);
  const signal = tab === 'today' ? organ : tab === 'trends' && metric !== 'stress' ? metric : null;
  if (!signal) return s.results[key]?.score ?? null;
  const scores = (signal === 'heart' ? ['hrv', 'rhr'] : [signal]).map((k) => s.results[key]?.night.components.find((c) => c.signal === k)?.score ?? null);
  return scores.some((v) => v != null) ? Math.max(...scores.filter((v) => v != null)) : null;
}

/** @param s {data, results, tuned, standard, learned, demo, busy, note, ui} */
export const page = (s) => content(s) + dock(s);
/** All but the bar at the bottom, which stays when the rest is drawn again. */
export function content(s) {
  return `${s.demo ? '<div class="line sample"><span>Sample data</span><button class="small" data-do="leave">Close sample</button></div>' : ''}${noteCard(s)}${SCREENS[s.ui.tab](s)}`;
}

export const welcome = (s) => `${heading('Stress', 'See how stressed your body is, using your Fitbit. You get one score a day. 50 is your own normal, higher means more stress.')}
  ${noteCard(s)}${finish()}
  <button data-do="demo">Look around with sample data</button>
  <section><h2>Connect your Fitbit</h2>
  ${clientField(s, ' placeholder="…apps.googleusercontent.com"')}${secretField()}
  <button class="main" data-do="connect">Connect Google Health</button>
  <p class="soft">The secret keeps you signed in. Without it, Google asks again every hour. ${secretHelp}</p>
  <p class="soft">You make the ID once, in your own Google account. Address to enter there: <br><b>${esc(redirectURI())}</b></p></section>
  ${s.data.clientId ? '' : `<section><h2>Moving from your old icon?</h2>
  <p class="soft">In the old app, go to Settings, then Your data, and tap “Copy my data for a new icon”.</p>
  <label>Copied text<input id="moved" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
  <button data-do="takeData">Bring my data over</button></section>`}`;
