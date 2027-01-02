// Draws all screens with invented data and compares what they say with the formulas.
// Run: node SelfTest/web/screens-test.mjs
import './clock.mjs';
import { readFileSync } from 'node:fs';
import { addDays, analyze, dayKey, dayStart, levelOf, measuredAt, sleepDebts, sleepNeed, wakingDay } from '../../web/engine.mjs';
import { fitnessTrend, learnMix } from '../../web/personal.mjs';

let failures = 0;
const check = (ok, name) => { console.log(`${ok ? '✓' : '✗'} ${name}`); if (!ok) failures++; };
const near = (a, b, d) => a != null && Math.abs(a - b) < d;
const H = 3_600_000;
const M = 60_000;

const saved = new Map();
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
globalThis.location = { origin: 'https://example.test', pathname: '/app/', hash: '', search: '' };
const { setSecret } = await import('../../web/health.mjs');

const { demoData } = await import('../../web/demo.mjs');
const { MARKERS, SLIDES, ageNote, caffeineCard, columns, mood, page, pin, welcome } = await import('../../web/screens.mjs');
const { caffeineOf } = await import('../../web/habits.mjs');
const { foods, tick } = await import('../../web/food.mjs');
const { glow } = await import('../../web/draw.mjs');
const TODAY = wakingDay(Date.now());
const VIEW = { tab: 'today', organ: null, part: null, metric: 'stress', range: 14, pick: null, cell: null, weight: 'hrv', how: null, study: null, row: null, more: null, log: 'feel', sheet: false, saved: null };
const scored = new Map(); // scoring takes longer than drawing, so do it once for each data set
function score(data) {
  const standard = analyze(data.days, data.age);
  for (const c of data.checkIns) c.score = measuredAt(c.t, standard) ?? c.score;
  const learned = learnMix(data.checkIns, standard);
  scored.set(data, { standard, learned, tuned: learned.mix ? analyze(data.days, data.age, learned.mix) : standard });
}
function screen(data, view = {}, more = {}) {
  if (!scored.has(data)) score(data);
  const { standard, learned, tuned } = scored.get(data);
  return { data, standard, tuned, learned, results: data.adjust ? tuned : standard, demo: false, busy: null, note: null, now: Date.now(), ...more, ui: { ...VIEW, picked: TODAY, ...view } };
}
let drawnScreens = 0;
const wrong = [];
/** Draws a screen and looks for holes in the text and open tags. */
function shows(data, view, more) {
  const s = screen(data, view, more);
  const html = page(s) + JSON.stringify(pin(s, 30)) + glow(mood(s));
  drawnScreens++;
  const at = html.search(/undefined|NaN|null|Infinity|\[object|°F|[^.]\.\.(?!\.)/);
  const hole = at < 0 ? null : html.slice(Math.max(0, at - 30), at + 20);
  const tags = {};
  for (const [, close, tag] of html.matchAll(/<(\/?)(section|div|button|svg|g|p|span|label|nav)\b/g)) tags[tag] = (tags[tag] ?? 0) + (close ? -1 : 1);
  const open = Object.keys(tags).find((t) => tags[t]);
  if (hole || open) wrong.push(`${JSON.stringify(view)}: ${hole ?? `<${open}>`}`);
  return html;
}
const only = (days, n) => Object.fromEntries(Object.entries(days).sort().slice(-n));
const made = demoData(); // takes a while, so each sample is a copy
const sample = () => ({ ...structuredClone(made), syncedAt: Date.now(), sentAt: Date.now() });
const cases = [sample()];
for (const n of [0, 1, 2, 5, 6, 7, 8, 20]) cases.push({ ...sample(), days: only(sample().days, n), checkIns: n > 6 ? sample().checkIns.slice(-n) : [], age: n % 2 ? '38' : '' });
for (const gone of ['hrv', 'rhr', 'resp', 'temp', 'sleeps', 'rest', 'vo2', 'steps']) {
  const d = sample();
  for (const k of Object.keys(d.days)) delete d.days[k][gone];
  cases.push(d);
}
cases.push({ ...sample(), days: { [TODAY]: { date: TODAY } } }, { ...sample(), age: '16' }, { ...sample(), age: '90', sex: 'male' }, { ...sample(), adjust: false });
for (const d of cases) {
  for (const back of [0, 1, 5, 13, 24]) for (const organ of [null, 'heart', 'sleep', 'resp', 'hrv', 'rhr', 'temp']) shows(d, { picked: addDays(TODAY, -back), organ });
  for (const metric of ['stress', 'hrv', 'rhr', 'sleep']) for (const range of [14, 30]) shows(d, { tab: 'trends', metric, range, pick: addDays(TODAY, -3), cell: [addDays(TODAY, -1), 9] });
  for (const part of [null, 'sleep', 'fitness', 'pulse', 'steps']) shows(d, { tab: 'body', part });
  for (const log of ['feel', 'drink', 'plan']) for (const more of [null, 'sitting', 'nap', 'long']) shows(d, { sheet: true, log, more, tab: more ? 'today' : 'trends' });
  for (const how of ['score', 'reading', 'day', 'night', 'sick', 'long', 'bedtime', 'drinks', 'nap', 'plan', 'tuning', 'age']) for (const row of ['google', 'about', 'widget', 'alerts', 'data']) shows(d, { tab: 'score', how, row, weight: how === 'day' ? 'day' : 'temp' });
}
check(wrong.length === 0, `${drawnScreens} screens drawn without holes${wrong.length ? `: ${wrong.slice(0, 5).join(' // ')}` : ''}`);
const plain = (html) => html.replace(/<svg.*?<\/svg>/gs, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const tuesday = sample();
check(/Stress was .+ normal/.test(plain(shows(tuesday, { picked: addDays(TODAY, -5) }))) && plain(shows(tuesday, { picked: addDays(TODAY, -5) })).includes('°C'), 'A day says how it was, with skin temperature in Celsius');
check(plain(shows({ ...sample(), days: only(sample().days, 4) })).includes('Learning your normal'), 'The first days say that the normal is being learned');
const now = Date.now();
check(plain(shows({ ...sample(), checkIns: [{ t: now, level: 4, score: null }] }, { sheet: true, saved: now })).includes('Saved as tense'), 'A check-in is confirmed');
// What the page says has to be what the formulas do.
check(Array.from({ length: 1001 }, (_, i) => i / 10).every((v) => levelOf(v) === levelOf(Math.round(v))), 'The level always fits the number shown');
const sums = [true, false].map((adjust) => {
  const text = plain(shows({ ...sample(), adjust }, { tab: 'score', how: 'night' }));
  const read = (from, to, count) => [...text.split(from)[1].split(to)[0].matchAll(/(\d+)%/g)].slice(0, count).reduce((a, m) => a + Number(m[1]), 0);
  return [read('What it counts', 'How it works', 6), read('Night score', 'Tuning', 5)];
}).flat();
check(sums.every((v) => v === 100), `The weights shown add up to 100% (${sums.join(', ')})`);
const unfit = sample();
for (const d of Object.values(unfit.days)) delete d.vo2;
const ageText = (d) => plain(shows(d, { tab: 'score', how: 'age' }));
check(ageText(sample()).includes('Pulse and steps count half') && !ageText(unfit).includes('Pulse and steps count half') && ageText(unfit).includes('Steps count half'), 'Fitness age explains how much the pulse counts, with and without cardio fitness');
const nights = (...hours) => Object.fromEntries(hours.map((h, i) => [`2026-01-0${i + 1}`, { sleeps: h ? [{ start: 0, end: 1, asleep: h * 60, main: true }] : [] }]));
check([13, 14, 17, 18, 40, 64, 65, '', undefined, 0].map((age) => sleepNeed(age) / 60).join() === '10,9,9,8,8,8,7.5,8,8,8', 'The sleep need is the middle of the recommended hours for each age');
const debts = (...hours) => Object.values(sleepDebts(nights(...hours), 40)).map((debt) => +(debt / 60).toFixed(2));
check(String(debts(7, 8, 10)) === '1,1,0' && String(debts(4.5, 2, 9)) === '3.5,9.5,8.5' && String(debts(4, 4, 4).at(-1)) === '12' && String(debts(10, 7, 7)) === '0,0,0' && debts(...Array(9).fill(7)).at(-1) === 9 && String(debts(7, 0, 7)) === '1,2' && sleepDebts(nights(7), 65)['2026-01-01'] === 30, 'Sleep debt grows with short nights and is paid back by long ones');
const rested = sample();
Object.values(rested.days).forEach((d, i) => d.sleeps.forEach((n) => { n.asleep = i % 9 < 4 ? 400 : 510; }));
rested.age = '40';
const owed = Object.values(sleepDebts(rested.days, 40)).at(-1);
const cards = (data, view) => Object.fromEntries(shows(data, { tab: 'trends', ...view }).split('<section').map(plain).flatMap((t) => ['Day by day', 'Sleep debt'].filter((n) => t.includes(n)).map((n) => [n, t])));
const [byDay, debtCard] = Object.values(cards(rested, { metric: 'sleep' }));
check(/Average sleep \d\.\d h/.test(byDay) && !byDay.includes('The band is') && !byDay.includes('Sleep debt'), 'The sleep chart gives the average in plain words');
check(debtCard.includes(`${(owed / 60).toFixed(1)} h`) && /Slept \d\.\d h • Needed \d\.\d h/.test(debtCard) && ['stress', 'hrv', 'rhr'].every((metric) => Object.keys(cards(rested, { metric })).join() === 'Day by day,Sleep debt'), 'Sleep debt has its own card below the day by day chart');
// What the card shows has to add up: debt of the day before + needed - slept = debt.
const account = Object.keys(rested.days).slice(-14).map((pick) => cards(rested, { pick })['Sleep debt'].match(/([\d.]+) h\s*Slept ([\d.]+) h • Needed ([\d.]+) h/)).map((m) => ({ debt: +m[1], slept: +m[2], need: +m[3] }));
const listed = (view) => {
  const table = shows(rested, { nights: 'on', ...view }).match(/<table class="nights">.*?<\/table>/s)[0];
  const minutes = (text) => (/^−/.test(text) ? -1 : 1) * ((text.match(/(\d+)h/)?.[1] ?? 0) * 60 + Number(text.match(/(\d+)m/)?.[1] ?? 0));
  const rows = [...table.matchAll(/<th scope="row">([^<]+)<\/th><td>([^<]+)<\/td><td(?: class="\w*")?>([^<]+)<\/td>/g)].map((m) => ({ night: m[1], slept: minutes(m[2]), owed: minutes(m[3]) }));
  return { rows: rows.slice(0, -1), total: rows.at(-1) };
};
const sum = (list) => list.reduce((a, v) => a + v, 0);
const lists = Object.keys(rested.days).slice(-14).map((pick) => listed({ tab: 'trends', pick }));
check(lists.every(({ rows, total }, i) => rows.length === Math.min(12 + i, 14) && total.night === `${rows.length} nights` && account[i].need === 8 && (total.owed / 60).toFixed(1) === account[i].debt.toFixed(1) && (rows[0].slept / 60).toFixed(1) === account[i].slept.toFixed(1)
  && rows.every((n) => n.owed === 480 - n.slept) && sum(rows.map((n) => n.slept)) === total.slept && Math.max(sum(rows.map((n) => n.owed)), 0) === total.owed), `The nights listed add up to the sleep debt shown, to the minute (${account.map((n) => n.debt).join(' ')})`);
check(JSON.stringify(listed({})) === JSON.stringify(lists.at(-1)) && !shows(rested).includes('class="nights"') && !shows(rested, { tab: 'trends' }).includes('class="nights"'), 'The nights open on Today as well, and are closed at first');
const ageless = { ...rested, age: '' };
const how = plain(shows(rested, { tab: 'score', how: 'debt' }));
check(debtCard.includes('At 40, you need 8 h a night') && !plain(shows(rested)).includes('you need 8 h') && cards(ageless)['Sleep debt'].includes('Adults need 8 h a night') && cards(ageless)['Sleep debt'].includes('add your birthday') && how.includes('7 to 9 h at 40') && /14 × 8h − \d+h( \d+m)? = \d+h( \d+m)?/.test(how) && cards({ ...rested, age: '70' })['Sleep debt'].includes('At 70, you need 7.5 h'), 'Sleep debt says what is needed at the age entered');
const tired = sample();
for (const d of Object.values(tired.days)) for (const n of d.sleeps) n.asleep = 300;
const awake = sample();
for (const d of Object.values(awake.days)) d.sleeps = [];
const missed = sample();
missed.days[TODAY].sleeps = [];
check(cards(tired)['Sleep debt'].includes('42.0 h') && !cards(awake)['Sleep debt'] && cards(missed)['Sleep debt'].includes('No sleep reading') && plain(shows(rested)).includes('Sleep debt'), 'Sleep debt shows every hour owed, and says when there is no reading');
const { ageOn } = await import('../../web/personal.mjs');
check([['1986-12-27', 40], ['1986-12-28', 39], ['1986-01-01', 40], ['1988-02-29', 38], ['2026-12-28', null], ['1900-01-01', null], ['', null], [undefined, null], ['27.12.1986', null]].every(([born, age]) => ageOn(born, '2026-12-27') === age)
  && ageOn('1988-02-29', '2027-02-28') === 38 && ageOn('1988-02-29', '2027-03-01') === 39, 'The age follows from the birthday, and changes on the day');
const fields = (birthday, data = {}) => shows({ ...sample(), birthday, ...data }, { tab: 'score', row: 'about' });
const asked = (html) => [...html.matchAll(/<input id="(?:body-)?(?:age|birthday)"/g)].length;
const none = { birthday: '', age: '' };
check(asked(fields('1986-03-04')) === 1 && asked(shows({ ...sample(), ...none }, { tab: 'body' })) === 1 && fields('1986-03-04').includes('value="1986-03-04"') && !fields('').includes('undefined'), 'Only the birthday is asked for, not the age as well');
check(plain(fields(sample().birthday)).includes('You are 38.') && plain(fields('', { age: '24' })).includes('Your age is saved as 24.') && plain(fields('', none)).includes('Your age follows from it.') && ageNote('2999-01-01', '').includes('check the year'), 'Below it is the age that follows, or the one that was saved before');
const inSample = shows(sample(), { tab: 'score', row: 'about' }, { demo: true });
const ownPage = shows(sample(), { tab: 'score' });
check(inSample.includes('id="birthday"') && !/data-row="(google|widget|alerts|data)"|data-do="wipe"/.test(inSample) && ['google', 'about', 'widget', 'data'].every((id) => ownPage.includes(`data-row="${id}"`))
  && [ownPage, inSample].every((html) => html.indexOf('data-row="about"') < html.indexOf('data-how=')), 'Settings are above the explanations, and the sample has only those that leave the real data alone');
const calm = glow(20);
check(String(glow(35)) === String(calm) && calm[0].includes('#93ad62 100%') && glow(85)[0].includes('#b9655c 100%') && glow(100)[0] === glow(85)[0] && String(glow(null)) === String(glow(50)) && glow(50)[0].includes(' 0%'), 'The background goes from green over neutral to a soft red');
const felt = (view) => mood(screen(rested, view));
const day = analyze(rested.days, 40)[TODAY];
const of = (signal) => day.night.components.find((c) => c.signal === signal).score;
check(['hrv', 'rhr', 'sleep'].every((metric) => felt({ tab: 'trends', metric }) === of(metric)) && ['sleep', 'resp', 'hrv', 'temp'].every((organ) => felt({ organ }) === of(organ))
  && felt({ organ: 'heart' }) === Math.max(of('hrv'), of('rhr')) && felt({ tab: 'trends', metric: 'hrv', pick: addDays(TODAY, -1) }) !== of('hrv') && felt({ tab: 'body' }) < 50 && mood(screen({ ...sample(), days: {} }, { organ: 'hrv' })) == null, 'The background follows the reading that is open');
const topics = [...ownPage.matchAll(/data-study="(\w+)"/g)].map(([, study]) => shows(sample(), { tab: 'score', study }));
const papers = topics.map((html) => [...html.matchAll(/<a href="https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)\/" target="_blank" rel="noopener">\p{Lu}[\p{L} -]+ (?:19|20)\d\d[ab]?, /gu)].map((m) => m[1]));
check(papers.every((p) => p.length) && papers.length === 20 && new Set(papers.flat()).size === 73 && plain(topics[0]).indexOf('Research') > plain(topics[0]).indexOf('How it works'), 'The score page lists the 73 studies behind the formulas');
const origins = [...ownPage.matchAll(/data-how="(\w+)"/g)].map(([, how]) => shows(sample(), { tab: 'score', how }).match(/<p class="soft sources">(.*?)<\/p>/)?.[1] ?? '');
const cited = origins.map((html) => [...html.matchAll(/nih\.gov\/(\d+)\//g)].map((m) => m[1]));
check(origins.length === 15 && origins.every((html, i) => (cited[i].length ? html.startsWith('Sources: ') && new Set(cited[i]).size === cited[i].length : html.startsWith('Not from a study'))) && cited.flat().every((number) => papers.flat().includes(number)) && cited.filter((c) => c.length).length === 11, 'Every formula says which studies it rests on, or that there are none');
check(plain(ownPage).indexOf('A guide, not a rule') > plain(ownPage).indexOf('Living with scores'), 'The note that the score is only a guide comes last');
{
  const { reminder } = await import('../../web/screens.mjs');
  const [short, long] = [plain(reminder()), plain(ownPage)];
  check(['A guide, not a rule', 'Let them give you a hint, not decide your day.', 'If something worries you, talk to a doctor.'].every((x) => short.includes(x) && long.includes(x)) && !/If you feel|worked up|medical advice/.test(short) && long.includes('If you feel fine'), 'The note on opening is the short form of the one in the settings');
}
const whose = (nights) => {
  const d = sample();
  const all = Object.keys(d.days).sort();
  // The sample is shorter than 30 nights, so its days are used again for earlier ones.
  for (const k of all) { const date = addDays(k, -all.length); d.days[date] = { ...structuredClone(d.days[k]), date }; }
  d.days = Object.fromEntries(Object.keys(d.days).sort().slice(-nights - 1).map((k) => [k, d.days[k]]));
  return plain(shows(d, { tab: 'score', how: 'yours' }));
};
check(/14 of 30 nights/.test(whose(14)) && /80% your nights \+ 20% typical people/.test(whose(14)) && /Only yours/.test(whose(30)) && /100% your nights/.test(whose(30)) && !/typical people/.test(whose(30)), 'It says how much of the usual swing is your own');
const pages = [{}, { tab: 'body' }, { tab: 'trends' }, { tab: 'score' }].map((view) => plain(shows(sample(), view))).join(' ');
check(!/to see why|give or take|What shapes it|large studies/i.test(pages), 'The pages leave out the hints that were removed');
// The white labels: the text in the middle of the box, the box over its marker or flush with the edge.
const boxes = (html) => [...html.matchAll(/<rect x="([\d.]+)" y="0" width="([\d.]+)" height="36"[^>]*\/><text class="tip" x="([\d.]+)" y="15" text-anchor="middle">([^<]*)<\/text><text class="tip small" x="([\d.]+)" y="29" text-anchor="middle">/g)].map((m) => ({ left: +m[1], right: +m[1] + +m[2], title: +m[3], small: +m[5] }));
const over = (html, marker) => boxes(html).some((b) => Math.abs((b.left + b.right) / 2 - b.title) < 0.11 && b.title === b.small && (Math.abs(b.title - marker) < 0.11 || (b.left === 0 && marker < b.title) || (Math.abs(b.right - 306) < 0.11 && marker > b.title)));
const placed = [14, 30].flatMap((range) => ['stress', 'hrv', 'rhr', 'sleep'].flatMap((metric) => [0, 1, 6, range - 1].map((ago) => over(shows(sample(), { tab: 'trends', range, metric, pick: addDays(TODAY, -ago) }), 306 - ((ago + 0.5) * 306) / range))));
check(placed.every(Boolean) && over(shows(sample(), { tab: 'body' }), 306 - 306 / 24), 'White labels sit over their marker, end flush with the chart, and have their text in the middle');
{
  // The sample plays tennis from 18:00 to 18:45 every third day.
  const s = sample();
  const picked = addDays(TODAY, -4);
  const drawn = shows(s, { picked });
  const told = [48, 50, 51].map((column) => pin(screen(s, { picked }), column).title);
  const row = (data, logged) => plain(shows(data, { picked, logged }).split('data-logged="sport"')[1]?.split('</section>')[0] ?? '');
  const line = row(s, 'sport').match(/entry (.*?Tennis)/)?.[1] ?? '';
  check(/^(6:00|18:00)[^-]* - (6:4\d|18:4\d)[^-]* Tennis$/.test(line) && told[0] === 'Tennis' && told[2] === 'Settling' && drawn.includes('height="87" rx="4"'), `The day chart shows exercise and names it (${line.trim()} ${told.join(', ')})`);
  check(!shows(s, { picked: addDays(TODAY, -5) }).includes('data-logged="sport"'), 'Days without exercise say nothing about it');
  check(row(s, null).includes('Activity 1 entry') && !row(s, null).includes('Tennis') && drawn.includes('data-logged="sport" aria-expanded="false"'), 'Exercise is behind a row that opens');
  const tea = { ...s, drinks: [{ id: 1, t: dayStart(picked) + 9 * 3_600_000, what: 'caffeine', amount: 40 }] };
  const [first, second] = ['sport', 'on'].map((logged) => row(tea, logged));
  check(first.includes('Tennis') && !first.includes('40 mg') && !second.includes('Tennis') && second.includes('40 mg caffeine') && first.indexOf('Activity') < first.indexOf('Logged'), 'Activity and Logged open one at a time');
  const busy = sample();
  busy.days[picked].sport = [8, 10, 12, 14, 16].map((h) => ({ start: dayStart(picked) + h * 3_600_000, end: dayStart(picked) + (h + 0.5) * 3_600_000, until: dayStart(picked) + (h + 0.5) * 3_600_000, name: `Walk ${h}`, load: 20 }));
  check(row(busy, 'sport').includes('Activity 5 entries') && [8, 10, 12, 14, 16].every((h) => row(busy, 'sport').includes(`Walk ${h}`)), 'All of the exercise is listed');
  const odd = sample();
  odd.days[picked].sport = [{ start: dayStart(picked) + 9 * 3_600_000, end: dayStart(picked) + 10 * 3_600_000, until: dayStart(picked) + 11 * 3_600_000, name: '<b>x', load: 50 }];
  check(shows(odd, { picked, logged: 'sport' }).includes("&#60;b") && !shows(odd, { picked, logged: 'sport' }).includes("<b>x"), 'Names from Google can’t add code to the page');
  check(shows(sample(), { tab: 'score', how: 'sport' }).includes('If Google missed it'), '“How it works” explains exercise');
}
{
  // What came in today stands next to the usual of 30 days, with when it is from.
  const s = sample();
  const key = dayKey(Date.now());
  Object.assign(s.days[key] ??= { date: key }, { steps: 4321, rhr: 57, until: Date.now() - 20 * 60_000 });
  s.syncedAt = Date.now() - 60_000;
  const real = (data, ui = {}, busy = null) => shows(data, { tab: 'body', ...ui }, { busy });
  const text = real(s);
  check(text.includes('Today 4,321') && text.includes('Today 57') && text.includes('Updated ') && text.includes('data-do="sync"'), 'The fitness age shows today’s values, when it was updated and a sync button');
  check(!text.includes('Open Google Health'), 'A band that just sent its data needs nothing');
  s.days[key].until = Date.now() - 3 * 3_600_000;
  for (const d of Object.values(s.days)) if (d.date !== key) delete d.until;
  check(real(s).includes('Open Google Health so it sends the rest'), 'When the band is behind, the page says what to do');
  check(/data-do="sync"[^>]*disabled/.test(real(s, {}, 'Loading…')) && real(s, {}, 'Loading…').includes('id="progress"'), 'While it syncs, the page says so');
}
const spots = Array.from({ length: 72 }, (_, i) => pin(screen(sample()), i));
check(spots.every((p, i) => p.label >= 0 && p.label <= 60.2 && (!i || (p.line > spots[i - 1].line && p.label >= spots[i - 1].label))), 'The marker on the day chart moves evenly and its label stays inside');

const css = readFileSync(new URL('../../web/style.css', import.meta.url), 'utf8');
// The vibration, with the rules of WebKit's switch: following starts 200 ms after the finger
// lands, and it ticks each time the finger is on another side of the switch's middle.
{
  const [realClock, realTimer] = [performance.now, globalThis.setTimeout];
  let clock = 1000;
  const later = [];
  const box = { style: {}, checked: false, setAttribute() {}, offsetWidth: 333 };
  globalThis.HTMLInputElement = class {};
  HTMLInputElement.prototype.switch = true;
  globalThis.document = { createElement: () => box };
  performance.now = () => clock;
  globalThis.setTimeout = (run) => later.push(run);
  const { haptics } = await import('../../web/haptic.mjs');
  const right = () => 100 - (parseFloat(/X\((.*)px/.exec(box.style.transform)?.[1]) || 0) > 333 / 2;
  const slide = (checked, ms) => {
    box.checked = checked;
    const feel = haptics({ append() {} });
    feel.down(box);
    const landed = clock;
    let [side, steps, ticks] = [null, 0, 0];
    while (clock < landed + ms) {
      clock += 40;
      if (feel.ready()) steps++;
      feel.step();
      if (clock >= landed + 200) { if (side != null && right() !== side) ticks++; side = right(); }
    }
    return steps > 5 && ticks === steps;
  };
  check(slide(false, 900) && slide(true, 940), 'Each step of a slide gives one vibration on an iPhone');
  const feel = haptics({ append() {} });
  feel.down({}); // a finger that lands while the page moves goes through to the chart
  clock += 400;
  const free = !feel.holds() && !feel.ready();
  feel.down(box);
  check(free && feel.holds() && css.includes('\n[data-rolling] .ticker { pointer-events: none; }'), 'While the page moves, a finger on a chart belongs to the browser');
  feel.leave();
  const gone = box.style.display === 'none';
  later.splice(0).forEach((run) => run());
  check(gone && box.style.display === '' && box.style.transform === '', 'Scrolling the page over the chart gives none');
  // Scrolling from a chart: as far as the finger, never on top of the browser, and with an even speed at the end.
  {
    const { speedOf, swipe } = await import('../../web/swipe.mjs');
    let queue = [];
    Object.assign(globalThis, { scrollY: 500, scrollBy: (_, by) => { globalThis.scrollY += by; }, requestAnimationFrame: (run) => queue.push(run) });
    const drag = (browser, times) => {
      globalThis.scrollY = 500; queue = [];
      const finger = swipe({ clientY: 600, timeStamp: 0 });
      times.forEach((t, i) => { globalThis.scrollY += browser; finger.move({ clientY: 590 - i * 10, timeStamp: t }); });
      const moved = scrollY - 500;
      finger.end({ timeStamp: times.at(-1) + 5 });
      let [now, turns] = [clock, 0];
      while (queue.length && turns++ < 500) queue.shift()(now += turns === 9 ? 900 : 16); // with one long hitch
      return [moved, scrollY - 500 - moved];
    };
    const even = Array.from({ length: 30 }, (_, i) => (i + 1) * 16);
    const bunched = even.map((t, i) => even[Math.floor(i / 3) * 3 + 2] ?? t);
    const [alone, both, jumpy] = [drag(0, even), drag(10, even), drag(0, bunched)];
    check(alone[0] === 300 && both[0] === 300 && both[1] === 0, `A finger moves the page as far as itself, also when the browser scrolls (${alone[0]} and ${both[0]} of 300 px)`);
    check(alone[1] > 120 && alone[1] < 260 && Math.abs(jumpy[1] / alone[1] - 1) < 0.3, `It rolls on alike when moves come in bunches (${Math.round(alone[1])} and ${Math.round(jumpy[1])} px)`);
    check(speedOf([[0, 600], [0, 500]]) === 5 && speedOf([[0, 0], [100, 50]]) === -0.5, 'No swipe is faster than a finger can flick');
    for (const name of ['scrollY', 'scrollBy', 'requestAnimationFrame']) delete globalThis[name];
  }
  // A tap: every control gets a label for the one hidden switch, except those that are off.
  const { TICK, tapTicks } = await import('../../web/haptic.mjs');
  const made = [];
  globalThis.document = { createElement: (tag) => (tag === 'input' ? box : { setAttribute() {} }), body: { append: (x) => made.push(x) } };
  const control = (more) => ({ labels: [], append(x) { this.labels.push(x); }, ...more });
  const controls = [control(), control({ disabled: true }), control({ htmlFor: TICK }), control({ namespaceURI: 'http://www.w3.org/2000/svg' })];
  tapTicks().cover(controls);
  check(made.length === 1 && made[0].id === TICK && controls.map((c) => c.labels.length).join() === '1,0,0,0' && controls[0].labels[0].htmlFor === TICK, 'A tap on each control flips one hidden switch, and controls that are off give no vibration');
  performance.now = realClock;
  globalThis.setTimeout = realTimer;
  delete globalThis.document;
  delete globalThis.HTMLInputElement;
}
{
  // While a finger slides, a chart's card is drawn alone and has to be the one on the page.
  const s = screen(sample());
  const pages = ['today', 'trends', 'body'].map((tab) => page({ ...s, ui: { ...s.ui, tab } })).join('');
  const onPage = [...pages.matchAll(/data-slide="(\w+)"/g)].map((m) => m[1]);
  const still = (html) => html.replace(/--from:-?\d+/g, ''); // where the last animation of a pill began
  const spotsOf = (name) => (pages.match(new RegExp(`<rect class="(hit|cell)" data-${name}=`, 'g')) ?? []).length;
  check(Object.keys(SLIDES).sort().join() === [...onPage].sort().join() && onPage.length === 6 && Object.entries(SLIDES).every(([name, card]) => spotsOf(name) > 1 && card(s).split('class="slider"').length === 2 && still(pages).includes(still(card(s)))), 'Every chart with days, nights, hours or weeks can be slid along, and draws only its own card');
  // The two charts with a marker have the same one, so they move and vibrate alike.
  const marked = pages.split('data-marker="').slice(1).map((part) => [part.slice(0, 3), part.slice(0, part.indexOf('</div>')).split('<svg class="pin"').slice(1).join(), part.split('</div>')[1]]);
  check(marked.map(([name]) => name).sort().join() === Object.keys(MARKERS).sort().join() && marked[0][1].length > 100 && marked[0][1] === marked[1][1] && marked.every(([, , below]) => below.includes('aria-live')), 'Caffeine and the day have the same marker, with its words below');
}
const invisible = /className = '(.+?)'/.exec(readFileSync(new URL('../../web/haptic.mjs', import.meta.url), 'utf8'))[1];
const drawn = readFileSync(new URL('../../web/screens.mjs', import.meta.url), 'utf8');
{
  // What moves all the time has to be a drawing of its own. Inside another one, all of that is painted for each picture.
  const figures = ['today', 'body'].flatMap((tab) => [{}, { organ: 'heart', part: 'fitness' }, { organ: 'sleep' }].map((ui) => shows(sample(), { tab, ...ui }).match(/<div class="figure"[\s\S]*?<\/div>/)[0]));
  const apart = (html) => html.split('<svg ').slice(1).map((svg) => svg.slice(0, svg.indexOf('>'))).filter((tag) => /class="person over (beat|breath)"/.test(tag) && /transform-origin:[\d.]+% [\d.]+%/.test(tag)).length;
  check(figures.every((html) => apart(html) === 2 && !/<g[^>]*(beat|breath)/.test(html)) && /\.beat, \.breath \{ will-change: transform;/.test(css), 'The heart and lungs move as drawings of their own');
  check(figures.every((html) => html.startsWith('<div class="figure" aria-hidden="true"><div><svg class="person"')) && css.includes('\n.figure > div { position: relative; width: max-content; }') && css.includes('\n.figure .over { position: absolute; top: 0; left: 0;'), 'They and the areas to tap lie on the figure, however much room it has');
  check(/\n\.pin \{[^}]*will-change: transform; \}/.test(css), 'The marker is under the finger at once, it does not glide after it');
  check(!/\nbody \{[^}]*(transition|--glow)/.test(css) && css.includes('\n.ground, .veil {') && !css.includes('@property') && /\n\.veil \{[^}]*animation: unveil/.test(css) && /@keyframes unveil \{ from \{ opacity: 0; \} \}/.test(css), 'The background fades by a veil over it, not by painting the page again and again');
  // What is normal is the same dotted line with the same legend on every chart.
  const dotted = (html) => (html.match(/<line x1="0" x2="306"[^>]*>/g) ?? []).map((line) => line.replace(/y[12]="[^"]*"/g, ''));
  const lines = [SLIDES.day(screen(sample())), ...['stress', 'hrv', 'rhr', 'sleep'].map((metric) => SLIDES.pick(screen(sample(), { metric })))].map(dotted);
  check(lines.every((l) => l.length === 1 && l[0] === lines[0][0] && l[0].includes('stroke-dasharray="2 4"')), 'Day by day has the line of the stress score');
  const trends = plain(shows(sample(), { tab: 'trends' }));
  check(!/your normal/i.test(trends) && !trends.includes('The line is') && !trends.includes('Only what chance') && trends.includes('Normal') && !SLIDES.bed(screen(sample())).includes('class="key"'), 'What the line means is a legend, not a sentence, and the calendar needs none');
}
check(css.includes(`\n.${invisible} { position: absolute;`) && !new RegExp(`class="[^"]*\\b${invisible}\\b`).test(drawn), 'The invisible vibration switch shares its style with nothing on the screens');
const rules = [...css.matchAll(/^(\.[a-z][\w-]*) \{/gm)].map((m) => m[1]);
check(new Set(rules).size === rules.length, 'No style is given twice under the same name');
check(css.includes('html { scrollbar-width: none; }'), 'No line shows at the side while the page scrolls');
check(css.includes('#app :focus { outline: none; }') && css.includes('-webkit-tap-highlight-color: transparent'), 'A tapped chart gets no colored frame from the browser');
const worse = [['hrv', 0.8], ['rhr', 1.1], ['resp', 1.1], ['temp', 1.05]].every(([signal, factor]) => {
  const [a, b] = [sample(), sample()];
  b.days[TODAY][signal] *= factor;
  return analyze(b.days)[TODAY].score > analyze(a.days)[TODAY].score;
});
const slept = sample();
slept.days[TODAY].sleeps[0].asleep -= 90;
check(worse && analyze(slept.days)[TODAY].score > analyze(sample().days)[TODAY].score, 'Lower HRV, less sleep, and a higher pulse, breathing rate or temperature each raise the score');
const tag = '<img src=x>';
check(![shows({ ...sample(), clientId: tag, age: tag }, { tab: 'score', row: 'google' }, { note: tag, busy: tag }), welcome(screen({ ...sample(), clientId: tag }, {}, { note: tag }))].join().includes(tag), 'Text from outside is never read as HTML');
{
  const { pack, unpack } = await import('../../web/move.mjs');
  const mine = { ...sample(), clientId: '12-ab.apps.googleusercontent.com', birthday: '1986-03-04', age: '40', sex: 'female', height: '165', weight: '60.5', habit: 'pill', adjust: false, checkIns: [{ t: now - 5e7, level: 2, score: 41.5 }, { t: now, level: 5, score: null }] };
  const text = pack(mine, 'GOCSPX-made_up-1');
  const back = unpack(`  ${text}\n`, TODAY);
  const { clientId, birthday, age, sex, height, weight, habit, adjust } = mine;
  check(JSON.stringify(back) === JSON.stringify({ secret: 'GOCSPX-made_up-1', about: { clientId, birthday, age, sex, height, weight, habit, adjust }, checkIns: mine.checkIns, drinks: mine.drinks, plans: mine.plans }), 'Check-ins, logs and settings arrive unchanged in a new copy of the app');
  const inside = atob(text.split(':')[1]);
  check(!/"(days|refresh|token|hrv|rhr|sleeps)"/.test(inside) && inside.length < 1500, 'The copied text holds no readings and no Google sign-in');
  const odd = (value) => unpack(`stress-data:${btoa(JSON.stringify(value))}`, TODAY);
  const bad = odd({ clientId: '<img src=x>', secret: 'a b', birthday: '2999-01-01', age: '<b>', sex: 'x', height: 500, weight: '<i>', habit: 'constructor', checkIns: [[now, 9, 1], ['x', 1, 1], [now, 3, '<i>'], null, [now, 1, 500]], drinks: [['<i>', now, 'coffee'], [1, now, '<b>'], [1, now, 'constructor'], [2, now, 'alcohol'], [3, now, 'caffeine', '<b>'], 5], plans: [['<i>', 'match'], [TODAY, 'x'], [TODAY, 'exam']] });
  check(JSON.stringify(bad) === JSON.stringify({ secret: '', about: { clientId: '', birthday: '', age: '', sex: '', height: '', weight: '', habit: '', adjust: true }, checkIns: [{ t: now, level: 3, score: null }, { t: now, level: 1, score: null }], drinks: [{ id: 2, t: now, what: 'alcohol', amount: 1 }, { id: 3, t: now, what: 'caffeine', amount: 100 }], plans: [{ date: TODAY, kind: 'exam' }] })
    && ['', 'hello', 'stress-data:%%', 'stress-data:bnVsbA==', btoa('{"checkIns":[]}')].every((x) => unpack(x, TODAY) === null) && odd({}) === null, 'Text from elsewhere cannot bring in anything odd');
  check(shows(sample(), { tab: 'score', row: 'data' }).includes('data-do="copyData"') && !shows({ ...sample(), show: TODAY }, { tab: 'score', row: 'data' }, { demo: true }).includes('copyData'), 'The data can be copied in the settings, but not from the sample');
  check(welcome(screen({ ...sample(), clientId: '' }, {})).includes('id="moved"') && !welcome(screen({ ...sample(), clientId }, {})).includes('id="moved"'), 'A new copy of the app offers to take the data over');
}
const icon = readFileSync(new URL('../../web/icon.png', import.meta.url));
check(icon.readUInt32BE(16) === 512 && icon.readUInt32BE(20) === 512 && icon[25] === 2, 'The icon is 512 px wide and has no see-through parts, which iPhones would fill with black');
setSecret('id', 'hidden-value');
check(!['google', 'widget'].some((row) => shows(sample(), { tab: 'score', row }).includes('hidden-value')), 'The client secret never appears on the page');

// The checklist of food and supplements
{
  const list = (more, ui = {}) => shows({ ...sample(), ...more }, { tab: 'score', goal: 'mood', ...ui }).split('Food and supplements</h2>')[1]?.split('</section>')[0] ?? '';
  const said = (more, ui) => plain(list(more, ui));
  const goals = ['mood', 'recovery', 'upkeep'].map((goal) => said({ weight: '' }, { goal }));
  check(/Omega-3/.test(goals[0]) && /Creatine/.test(goals[1]) && /Vitamin D/.test(goals[2]) && !/Creatine/.test(goals[0]) && goals.every((text) => text.includes('ask a doctor or pharmacist')), 'Food and supplements are sorted by what they are for');
  check(goals[1].includes('6 g per kg of body weight') && said({ weight: '80' }, { goal: 'recovery' }).includes('About 480 g on match') && said({ weight: '80' }, { goal: 'recovery' }).includes('About 130 g a day'), 'The amounts follow the weight, if it is known');
  const had = { day: TODAY, ids: ['omega', 'creatine'] };
  check(list({ had }).includes('data-had="omega" aria-pressed="true"') && list({ had }).includes('data-had="meals" aria-pressed="false"') && (said({ had }).match(/1 today/g) ?? []).length === 2 && !/today/.test(said({ had: { ...had, day: addDays(TODAY, -1) } })) && !/today/.test(said({ had: 'odd' })), 'What was ticked stays for the day and is gone on the next');
  const once = tick(null, TODAY, 'omega');
  check(once.ids.join() === 'omega' && tick(once, TODAY, 'omega').ids.length === 0 && tick(had, addDays(TODAY, 1), 'meals').ids.join() === 'meals' && had.ids.length === 2, 'A second tap takes a tick back, and a new day starts empty');
  check(!list({}, { goal: null }).includes('data-had') && ['mood', 'recovery', 'upkeep'].every((goal) => list({}, { goal: null }).includes(`data-goal="${goal}" aria-expanded="false"`)) && !shows(sample(), { tab: 'score', row: 'food' }).includes('data-row="food"'), 'It has its own section, with a row to open for each topic');
  const all = Object.values(foods('')).flatMap(({ items }) => items.map(([id]) => id));
  check(new Set(all).size === all.length, 'Every item has a tick of its own');
}

// Bedtime is a calendar: each day under its weekday, in the row of its week. The other two have letters or dates below them, and the month.
{
  const s = sample();
  const tilesOf = (name, ui = {}) => {
    const html = SLIDES[name](screen(s, { tab: 'trends', ...ui }));
    const tiles = [...html.matchAll(/<g>([\s\S]*?)<\/g>\s*<rect class="hit" data-\w+="([\d-]+)"[^>]*aria-label="([^"]*)" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map(([, g, key, said, x, y, w, h]) => ({ key, said, x: +x, y: +y, w: +w, h: +h, open: g.includes('stroke="#fff"'), fill: g.match(/fill="([^"]+)"/)[1], words: [...g.matchAll(/<text[^>]*>([^<]*)</g)].map((m) => m[1]) }));
    return { html, tiles, month: html.match(/class="month"[^>]*>([^<]*)</)[1], height: +html.match(/viewBox="0 0 306 ([\d.]+)"/)[1] };
  };
  for (const range of [14, 30]) {
    const { tiles, height, month } = tilesOf('bed', { range });
    check(tiles.length === range && tiles.at(-1).key === TODAY && tiles.every((t, i) => Math.round(t.x / 44.4) === new Date(dayStart(t.key)).getDay() && t.x + t.w <= 306.1 && t.y + t.h <= height + 0.1 && (!i || (t.y > tiles[i - 1].y) === (new Date(dayStart(t.key)).getDay() === 0))), `Over ${range} days, each bedtime is under its weekday and each week has its own row`);
    check(tiles.every((t, i) => t.words[0].endsWith(String(+t.key.slice(8))) && (/[A-Z]/.test(t.words[0]) === (i === 0 || t.key.endsWith('-01')))) && [tiles[0], tiles.at(-1)].every((t) => month.includes(new Date(dayStart(t.key)).toLocaleDateString([], { month: 'long' }))) && /\b20\d\d$/.test(month), 'The month is above them, and every tile has its date');
    check(tiles.filter((t) => t.open).map((t) => t.key).join() === TODAY, 'The open day has an outline');
    // The dates below the graphs, on any day of the month.
    const real = Date.now;
    const found = [];
    for (let ago = 0; ago < 31; ago++) {
      Date.now = () => real() + ago * 864e5;
      const now = dayKey(Date.now());
      const shifted = { ...s, days: Object.fromEntries(Object.values(s.days).map((d) => [addDays(d.date, ago), { ...d, date: addDays(d.date, ago), sleeps: d.sleeps?.map((x) => ({ ...x, start: x.start + ago * 864e5, end: x.end + ago * 864e5 })) }])) };
      for (const name of ['pick', 'debt']) {
        const html = SLIDES[name](screen(shifted, { tab: 'trends', range, picked: now }));
        const all = [...html.matchAll(/<text class="(?:on)?" x="([\d.]+)" y="(\d+)" text-anchor="(\w+)">([^<]+)</g)].map(([, x, y, anchor, text]) => { const w = text.length * 7; const left = anchor === 'start' ? +x : anchor === 'end' ? x - w : x - w / 2; return { left, right: left + w, y: +y, text }; });
        const first = Math.min(...all.map((t) => t.y));
        const [days, months] = [all.filter((t) => t.y === first), all.filter((t) => t.y > first)];
        const apart = (list) => list.every((t, i) => t.left >= -1.1 && t.right <= 307.1 && (!i || t.left - list[i - 1].right > 2));
        const keys = Array.from({ length: range }, (_, i) => addDays(now, i - range + 1)).filter((_, i) => range === 14 || (range - 1 - i) % 5 === 0);
        found.push(days.map((t) => t.text).join() === keys.map((k) => (range === 14 ? new Date(dayStart(k)).toLocaleDateString([], { weekday: 'narrow' }) : String(+k.slice(8)))).join() && apart(days) && apart(months) && months.length >= 1 && months.length <= 2 && months.at(-1).text === new Date(dayStart(now)).toLocaleDateString([], { month: 'short' }));
      }
    }
    Date.now = real;
    check(found.length === 62 && found.every(Boolean), `Below day by day and sleep debt are ${range === 14 ? 'letters' : 'dates'} and the month, and none touch (${range} days)`);
  }
  const bed = tilesOf('bed');
  const late = bed.tiles.filter((t) => t.words[2] !== '✓');
  const [, good, of] = plain(bed.html).match(/(\d+) of (\d+) on time/);
  check(late.length === of - good && late.every((t) => /^[+−](\d+m|\d+h(\d\d)?)$/.test(t.words[2]) && t.fill === 'var(--raised)') && bed.tiles.every((t) => t.said.split(': ')[1].startsWith(t.words[1])) && !/\.\./.test(plain(bed.html)), `Bedtimes say how far off they were, and as many are on time as it says (${good} of ${of})`);
  const gone = structuredClone(s.days);
  delete gone[addDays(TODAY, -2)];
  check(['bed'].every((name) => { const t = SLIDES[name](screen({ ...s, days: gone }, { tab: 'trends' })); return t.includes(`data-${name}="${addDays(TODAY, -2)}"`) && t.includes('no reading'); }), 'A day without readings keeps its place');
}

// Naps, and that the page is not live
{
  const with_ = (asleep, more = {}) => { const s = sample(); const key = TODAY; const start = dayStart(key); s.days[key] = { ...s.days[key], sleeps: [{ start, end: start + 8 * H, asleep, main: true }, ...(more.sleeps ?? [])], until: more.until }; return { ...s, plans: more.plans ?? [], age: '20', ...(more.syncedAt && { syncedAt: more.syncedAt }) }; };
  const row = (s, ui = {}) => plain(shows(s, ui).split('data-more="nap"')[1]?.split('</section>')[0] ?? '');
  const early = Date.now() - 3 * H; // 12:00, as the tests run at 15:00
  const on = (s, now) => plain(page(screen(s, { more: 'nap' }, { now })).split('data-more="nap"')[1].split('</section>')[0]);
  check(/10-20 min/.test(on(with_(330), early)) && /You slept 5h 30m, and at least 7 h/.test(on(with_(330), early)) && /1:00 .*- 4:00/.test(on(with_(330), early)), `After a short night the home page suggests a nap (${on(with_(330), early).slice(24, 70).trim()})`);
  check(row(with_(330)).includes('Now - ') && row(with_(480)).includes('Not needed') && !row(with_(480)).includes('recommended'), 'It says when one can start now, or that none is needed');
  check(/30-60 min/.test(on(with_(480, { plans: [{ date: TODAY, kind: 'match' }] }), early)) && /at least an hour before you play/.test(on(with_(480, { plans: [{ date: TODAY, kind: 'match' }] }), early)), 'Before a match it is longer, with time to wake up');
  check(!shows(with_(330), { picked: addDays(TODAY, -1) }).includes('data-more="nap"') && !shows({ ...sample(), days: {} }).includes('data-more="nap"'), 'Earlier days and days without a night have no nap row');
  const all = (hours, n = 14) => { const s = with_(hours * 60); for (let i = 1; i < n; i++) { const k = addDays(TODAY, -i); s.days[k] = { ...s.days[k], sleeps: [{ start: dayStart(k), end: dayStart(k) + 11 * H, asleep: hours * 60, main: true }] }; } return s; };
  const long = (s) => plain(shows(s, { more: 'long' }).split('data-more="long"')[1]?.split('</section>')[0] ?? '');
  const explained = (s) => shows(s, { tab: 'score', how: 'long' }).split('data-how="long"')[1] ?? '';
  check([with_(540), with_(660), all(9)].every((s) => long(s) === '' && explained(s) === ''), 'Long sleep stays hidden after one long night, and up to 9 hours on average');
  check(/14-night average 9h 30m An illness .* If you are still tired after it, ask a doctor\. $/.test(long(all(9.5))) && /Sources: .*Jike 2018/.test(explained(all(9.5))), 'It shows up when the average is over 9 hours, with its sources');
  const known = with_(480, { until: Date.now() - 20 * M, syncedAt: Date.now() - 5 * M });
  const behind = with_(480, { until: Date.now() - 3 * H, syncedAt: Date.now() - 5 * M });
  check(plain(shows(known)).includes('Not live. Newest reading from your band: ') && !plain(shows(known)).includes('Open Google Health') && plain(shows(behind)).includes('Open Google Health so it sends the rest'), 'The home page says that it is not live, and what to do when the band is behind');
  check(!shows(known, { picked: addDays(TODAY, -1) }).includes('Not live') && !shows(known, {}, { demo: true }).includes('Not live'), 'Other days and the sample do not');
}

// Logs, bedtimes and big days
{
  const at = (back, h) => dayStart(addDays(TODAY, -back)) + h * H;
  const s = { ...sample(), checkIns: [], drinks: [], plans: [] };
  const quiet = plain(shows(s, {}) + shows(s, { tab: 'trends' }));
  check(!/Logged|Drinks and your nights|The 7 nights/.test(quiet) && quiet.includes('Bedtime'), 'Without logs, nothing is said about drinks or big days');
  const two = { ...s, drinks: [{ id: 2, t: at(0, 14), what: 'alcohol', amount: 1 }, { id: 1, t: at(0, 8), what: 'caffeine', amount: 95 }] };
  const [shut, wide] = [null, 'on'].map((logged) => shows(two, { logged }).split('data-logged="on"')[1].split('</section>')[0]);
  check(shut.startsWith(' aria-expanded="false"') && plain(shut).includes('Logged 2 entries') && !shut.includes('95 mg') && wide.startsWith(' aria-expanded="true"') && wide.indexOf('95 mg caffeine') > 0 && wide.indexOf('95 mg caffeine') < wide.indexOf('1 drink'), 'What was logged is behind a row that opens, in the order of the day');
  const ill = Object.keys(s.days).find((k) => analyze(s.days, s.age)[k].night.sick);
  const wine = { ...s, drinks: [{ id: 1, t: dayStart(addDays(ill, -1)) + 20 * H, what: 'alcohol', amount: 2 }] };
  const said = (d) => plain(shows(d, { picked: ill }));
  check(/getting sick/i.test(said(s)) && !/getting sick/i.test(said(wine)) && said(wine).includes('You logged alcohol before it'), 'After logged alcohol, a night like that is not called an illness');
  const party = sample();
  for (const d of party.drinks) if (d.what === 'alcohol' && party.days[addDays(dayKey(d.t), 1)].rhr < 65) party.days[addDays(dayKey(d.t), 1)].rhr += 8;
  const effects = plain(shows(party, { tab: 'trends' }));
  check(/After 2 drinks on average 5 nights, \d+ without .*(ms|bpm)/.test(effects) && effects.includes('Needs 5 nights after it and 10 without.'), 'Drinks show an effect only once there are enough nights');
  const soon = (kind, ago) => plain(shows({ ...s, plans: [{ date: addDays(TODAY, ago), kind }] }, {}));
  check(soon('match', 3).includes('Match in 3 days') && soon('match', 3).includes('/9 h') && soon('interview', 1).includes('Interview tomorrow') && soon('interview', 1).includes('/8 h') && soon('other', 0).includes('Big day today') && !soon('exam', 8).includes('Exam') && !soon('exam', -1).includes('Exam'), 'A big day shows from a week before, with the goal for its kind, and is gone after it');
  const logged = shows({ ...s, drinks: [{ id: 7, t: now - 60_000, what: 'caffeine', amount: 150 }, { id: 8, t: now - 3 * 86_400_000, what: 'alcohol', amount: 20 }] }, { sheet: true, log: 'drink' });
  check(logged.includes('id="drink-7"') && !logged.includes('id="drink-8"') && plain(logged).includes('Coffee / tea, 150 mg') && /another 150 mg by \d|can still shorten/.test(plain(logged)), 'The log shows the drinks of the last day, each with its amount and time, and when caffeine is late');
  check((logged.match(/data-drink=/g) ?? []).length === 2 && logged.includes('aria-label="Add 150 mg, Coffee / tea"') && /data-amount="alcohol,1"[^>]*disabled/.test(logged) && !/data-amount="alcohol,-1"[^>]*disabled/.test(logged), 'Two drinks are offered with the amount of the last time, and it stays within limits');
  check(plain(logged).includes('One drink is about a 12 oz bottle of beer.') && !/pre.workout/i.test(plain(logged)), 'The log says how much a tea, a coffee and one drink are');
  check(!/you need/i.test(plain(shows(s))) && shows(s).includes('data-nights="on"'), 'The sleep debt on the home page comes without the hours needed');
  const open = plain(shows(s, { more: 'sitting', picked: addDays(TODAY, -1) }));
  const notes = plain(shows(s, { tab: 'score', study: 'sitting' }));
  check(/Steps [\d,–]+ [\d,–]+ 7,416/.test(open) && !open.includes('1,700') && notes.includes('1,700 to 5,500 more steps') && notes.includes('no number did'), 'Sitting opens to a comparison only, and what the study found is in the research notes');
}

// The caffeine card from the moment a cup is logged. The levels are worked out here once more, second by second.
{
  const real = Date.now;
  const DAY = '2026-06-10';
  const about = { age: '20', sex: 'male', height: '175', weight: '66', habit: '' };
  const { half, limit } = caffeineOf(about);
  const level = (cups, h) => cups.reduce((sum, [from, mg]) => {
    let [gut, body] = [mg, 0];
    for (let i = 0; i < Math.round((h - from) * 3600); i++) { const into = (gut * 5) / 3600; body += into - (body * Math.LN2) / half / 3600; gut -= into; }
    return sum + body;
  }, 0);
  /** The card at an hour of the day, with cups as [hour, mg] and a usual bedtime in hours from midnight. */
  const card = (h, cups, bed) => {
    const at = dayStart(DAY) + h * H;
    Date.now = () => at;
    const days = Object.fromEntries(Array.from({ length: 10 }, (_, i) => addDays(DAY, i - 9)).map((k) => [k, { date: k, sleeps: [{ start: dayStart(k) + bed * H, end: dayStart(k) + (bed + 8) * H, asleep: 440, main: true }] }]));
    const drinks = cups.map(([from, amount], id) => ({ id, t: dayStart(DAY) + from * H, what: 'caffeine', amount }));
    const s = { data: { ...about, days, drinks }, now: at, ui: { ...VIEW, picked: wakingDay(at) } };
    const html = caffeineCard(s);
    const text = plain(html);
    const [, now, peak, by] = text.match(/ (\d+) mg (?:Rising to (\d+) mg by (\d+:\d+))?/) ?? [];
    return { html, text, marker: html && MARKERS.caf(s), now: Number(now), peak: peak && Number(peak), by, bed: Number(text.match(/(?:bedtime, [\d:]+(?: [ap]\.?m\.?)?|to bed now) (\d+) mg/i)?.[1]) };
  };
  const cup = [[15, 100]];
  const first = card(15, cup, -1);
  const top = Math.max(...Array.from({ length: 90 }, (_, i) => level(cup, 15 + i / 60)));
  check(first.now === 0 && near(first.peak, top, 1) && /^(3|15):4\d$/.test(first.by), `The first cup of a day shows at once, and what it rises to (${first.peak} mg by ${first.by})`);
  const hours = [15.05, 15.25, 15.5, 16, 18, 21];
  check(hours.every((h) => near(card(h, cup, -1).now, level(cup, h), 0.6)) && hours.slice(3).every((h) => card(h, cup, -1).text.includes('Falling')), `Then the amount follows the caffeine (${hours.map((h) => card(h, cup, -1).now).join(', ')} mg)`);
  // Two cups, the second one just now: it must not say that the level is low because the new cup has not arrived yet.
  const two = [[9, 50], [15, 150]];
  const under = card(15, two, -1);
  const from = under.text.match(/under that from (\d+):(\d+)/)?.slice(1).map(Number);
  const low = from && 24 + (from[0] % 12) + from[1] / 60;
  check(near(under.bed, level(two, 23), 0.6) && under.bed > limit && low && level(two, low) <= limit + 0.1 && level(two, low - 0.2) > limit, `With a new cup, it says when the level is low enough for sleep, not when the cup was logged (${from?.join(':')})`);
  const upLate = card(27.2, [[27.1, 50]], 2.5);
  check(upLate.text.includes('If you go to bed now') && near(upLate.bed, top / 2, 1) && upLate.text.includes('shortens sleep. You are under'), 'After the usual bedtime, it goes by the cup that is still on its way');
  // The marker: it starts at the present, says the level of each half hour and whether that is low enough for sleep.
  const { marker, html } = card(15.4, cup, -1);
  const pins = Array.from({ length: marker.count }, (_, i) => marker.pin(i));
  const timeOf = (i) => (i === marker.now ? 15.4 : 6 + i / 2);
  check(marker.start === 18 && marker.now === 18 && pins[18].text === 'Now' && pins.every((p, i) => (level(cup, timeOf(i)) < 5 ? p.title === 'Almost none' : near(parseInt(p.title, 10), level(cup, timeOf(i)), 0.6))), 'The marker starts at the present and gives the level of every half hour');
  check(pins.every((p, i) => p.readout === (level(cup, timeOf(i)) <= limit ? 'Low enough for sleep' : 'Too much for sleep')) && new Set(pins.map((p) => p.readout)).size === 2, 'It says when the level is low enough for sleep');
  check(pins.every((p, i) => p.label >= 0 && p.label <= 60.2 && (!i || (p.line > pins[i - 1].line && p.label >= pins[i - 1].label))), 'It moves evenly and its label stays inside');
  // Fine for sleep: an upright dashed green line at the time from which it is, a faint green area after it, and the hours to come after it are green as well.
  const upright = (page) => { const m = page.match(/<line x1="([\d.]+)" x2="([\d.]+)" y1="38" y2="[\d.]+" stroke="var\(--low\)" stroke-width="1.5" stroke-dasharray="3 3"/); return m && m[1] === m[2] ? 6 + (m[1] / 306) * 24 : null; };
  const since = upright(html);
  const green = new Set([...(html.match(/<path d="([^"]+)" stroke="var\(--low\)"/)?.[1] ?? '').matchAll(/M([\d.]+) /g)].map((m) => Math.floor(m[1] / (306 / 48))));
  check(since && level(cup, since) <= limit + 0.3 && level(cup, since - 0.15) > limit && pins.every((_, i) => green.has(i) === (i > 18 && level(cup, timeOf(i)) >= 5 && level(cup, timeOf(i)) <= limit)) && green.size > 3 && html.includes('Fine for sleep'), 'What is fine for sleep is green: an upright dashed line at the time from which it is, and the hours after it');
  const [cups, small, much] = [card(15.4, [[8, 100], [15, 100]], -1), card(15.4, [[15, 20]], -1), card(15.4, [[15, 600]], -1)].map((c) => c.html);
  check(upright(cups) > 20 && [small, much].every((page) => upright(page) === null && !page.includes('Fine for sleep')), 'With two cups the line comes after the second. Without a moment to show there is none');
  const area = (page) => page.match(/<rect x="([\d.]+)" y="38" width="([\d.]+)" height="[\d.]+" fill="var\(--low\)" fill-opacity=".17"/)?.slice(1).map(Number);
  check(near(area(html)[0], ((since - 6) / 24) * 306, 0.1) && near(area(html)[0] + area(html)[1], 306, 0.1) && html.indexOf('fill-opacity=".17"') < html.indexOf('<path', html.indexOf('id="caffeine"')) && !area(much) && !area(small), 'The faint green area goes from the line to the end, behind the dots');
  check(!/<line[^>]*y1="([\d.]+)" y2="\1"[^>]*var\(--low\)/.test(html) && !/<rect x="0"[^>]*width="306"/.test(html), 'No green line lies across the chart');
  check(html.split('stroke-dasharray="3 3"').length === 3 && html.split('stroke-dasharray').length === 3 && html.includes('>Caffeine</h2>'), 'The green line is dashed like the marker, and no other line is');
  check(card(15, [], -1).text === '' && card(33, [[15, 100]], -1).now >= 5, 'Without caffeine there is no card');
  // Too little for a number: it would creep from 4 to 1 for hours.
  const late = Array.from({ length: 24 }, (_, i) => 27 + i / 2).map((h) => [level(cup, h), card(h, cup, -1)]);
  check(late.every(([mg, c]) => (c.text === '') === mg < 5) && late.some(([mg]) => mg < 5) && late.every(([, c]) => !/\b[0-4] mg (?!an hour)/.test(c.text)), 'Under 5 mg the card is gone, so no number creeps towards zero');
  const sip = card(15.4, [[9, 25]], -1);
  check(sip.now >= 5 && /At your usual bedtime, [\d:]+ [ap]\.?m\.? Almost none/i.test(sip.text) && !/\b[0-4] mg (?!an hour)/.test(sip.text), 'Too little at bedtime is said in words');
  const again = card(36, [[9, 100], [36, 100]], -1);
  check(near(again.peak, top + level([[9, 100]], 36.7), 1.2), 'What is too little to show still counts under a new cup');
  Date.now = real;
}

// A day that went on after midnight, with check-ins from both sides of it.
{
  const late = sample();
  const key = addDays(TODAY, -5);
  const midnight = dayStart(addDays(key, 1));
  late.checkIns = [{ t: midnight - 5 * H, level: 2, score: null }, { t: midnight + 0.4 * H, level: 5, score: null }];
  const html = shows(late, { picked: key });
  const { results } = screen(late);
  check(late.days[key].rest.at(-1).slot >= 96 && columns(results[key]).length === 76 && columns(results[addDays(key, -1)]).length === 72 && html.includes('aria-valuemax="75"'), 'The day chart goes on after midnight when the day did');
  check(late.checkIns.every((c) => c.score != null) && html.match(/r="3.4"/g).length === 2 && !shows(late, { picked: addDays(key, 1) }).includes('r="3.4"'), 'Check-ins after midnight are measured and shown on the day before');
  const pins = Array.from({ length: 76 }, (_, i) => pin(screen(late, { picked: key }), i));
  check(pins.every((p, i) => p.line < 100 && p.label >= 0 && p.label <= 60.2 && (!i || +p.line > +pins[i - 1].line)) && pins[73].text.startsWith('12:15'), 'The marker reaches the time after midnight');
  check(shows(late, { tab: 'trends' }).match(/data-cell=/g).length === 7 * 18, 'The week by hour stays the same size');
}
{
  const s = sample();
  const text = plain(shows(s, { tab: 'score', how: 'score' }));
  // Early in the morning there is only a night to explain, and until noon the day does not have its full weight.
  const full = screen(s).results[TODAY].daytime.score != null;
  if (!full) {
    const shares = text.match(/distance = \((\d+)% × day \+ (\d+)% × night\) ÷ usual swing/)?.slice(1).map(Number);
    check(shares && shares[0] + shares[1] === 100 && shares[0] < 20, `Early in the morning, the night counts almost alone (${shares?.join('% and ')}%)`);
  }
  const [, a, day, b, night, swing, z] = !full ? [0, 50, 1, 50, 1, 1, 1] : text.match(/distance = \((\d+)% × day (−?[\d.]+) \+ (\d+)% × night (−?[\d.]+)\) ÷ ([\d.]+) = (−?[\d.]+)/).map((v) => Number(v.replace('−', '-')));
  check(a + b === 100 && near((a * day + b * night) / 100 / swing, z, 0.03), `The stress score is worked out as explained (${a}% × ${day} + ${b}% × ${night}) ÷ ${swing} = ${z}`);
  const alerts = Object.keys(s.days).filter((k) => plain(shows(s, { picked: k })).includes('Unusually high:'));
  check(alerts.length >= 3 && alerts.length <= 5 && alerts.every((k) => { const day = screen(s).results[k]; return (k === TODAY ? day.daytime.score : day.score) >= 85; }), `In the sample, only stressful days are unusually high for 45 minutes (${alerts.length})`);
  check(screen(s).learned.status === 'personal', 'In the sample, the score is tuned');
}
// The fitness age of someone young.
{
  const s = { ...sample(), birthday: '', age: '20', sex: 'male' };
  for (const d of Object.values(s.days)) Object.assign(d, { rhr: 48, steps: 14000, vo2: 58 });
  const html = shows(s, { tab: 'body', part: 'steps' });
  const [, age, low] = html.match(/aria-label="Fitness age (\d+), likely between (\d+) and/).map(Number);
  check(age === 18 && low === 18 && plain(html).includes('2 years younger') && plain(html).includes('More helps up to 10,000'), 'Someone young and fit is not made younger than 18');
}
// The names of the two ages on the scale never run into each other or off the edge.
{
  const cases = [];
  for (const age of [19, 24, 38, 57, 80]) {
    for (const [rhr, steps, vo2] of [[44, 14000, 62], [52, 11000, 50], [57, 9000, 44], [60, 8000, 40], [62, 7000, 37], [66, 6000, 33], [72, 4000, 28], [85, 2000, 20]]) {
      const s = { ...sample(), birthday: '', age: String(age), sex: 'male' };
      for (const d of Object.values(s.days)) Object.assign(d, { rhr, steps, vo2 });
      const svg = shows(s, { tab: 'body' }).match(/<svg[^>]*aria-label="Fitness age .*?<\/svg>/s)[0];
      const [first, second] = [...svg.matchAll(/<text x="([\d.-]+)" y="12" text-anchor="(\w+)"[^>]*>([^<]+)</g)].map(([, x, anchor, text]) => ({ x: Number(x), anchor, wide: text.length * 6.4, age: Number(text.match(/\d+/)[0]) }));
      cases.push({ gap: second.x - first.x, first, second, svg });
    }
  }
  const apart = cases.map(({ first, second }) => second.age - first.age);
  check(cases.every(({ gap, first, second }) => gap >= 9.9 && first.anchor === 'end' && second.anchor === 'start' && first.x >= first.wide - 0.1 && second.x + second.wide <= 306.1), `The names of the two ages stay apart in ${cases.length} cases`);
  check(apart.every((v) => v >= 0) && apart.includes(0) && apart.includes(1) && Math.max(...apart) >= 10, `They include the same age, one year apart and ${Math.max(...apart)} years apart`);
  globalThis.ageCases = cases.map(({ svg }) => svg);
}
// Averages swing less than single days.
{
  const s = screen(sample(), { tab: 'trends' });
  const told = (score, days) => plain(page({ ...s, results: Object.fromEntries(Array.from({ length: days }, (_, i) => [addDays(TODAY, -i), { ...s.results[TODAY], score }])) })).match(/averaged \d+ over \d+ days?, ([^.]+)/)[1];
  check(told(57, 14) === 'about normal' && told(62, 14) === 'above normal' && told(62, 1) === 'about normal' && told(38, 14) === 'below normal' && told(75, 14) === 'far above normal', 'It takes less for the average of many days to be unusual');
}
// The home page shows the resting pulse of the night, not a second pulse for the day.
{
  const s = sample();
  const pages = [TODAY, addDays(TODAY, -3)].map((picked) => plain(shows(s, { picked })));
  const trend = shows(s, { tab: 'trends', metric: 'rhr' });
  check(pages.every((html) => !html.includes('wake and still') && /Resting pulse/.test(html)) && pages[1].includes('Sitting') && /Resting pulse \d\d bpm/.test(trend) && /Average resting pulse \d\d bpm/.test(trend), 'The home page has one pulse, the resting pulse of the night');
}
// Skin temperature: only what is clearly warmer gets a word, and it says what else can cause it.
{
  const s = sample();
  const nights = Object.keys(s.days).sort();
  const usual = () => screen(s).results[TODAY].night.components.find((c) => c.signal === 'temp').typical;
  s.days[TODAY].temp = usual() + 0.2;
  scored.delete(s);
  const said = (organ = null) => plain(shows(s, { organ }));
  check(/Skin is in your usual range, around 34\.\d °C\./.test(said('temp')) && !/Skin(,| and| was)/.test(said().split('Your usual')[1] ?? ''), 'A slightly warm night counts as usual');
  s.days[TODAY].temp = usual() + 0.9;
  scored.delete(s);
  check(/0\.9 above your usual 34\.\d °C\. Warmer than usual\. A warm room, blankets or an illness/.test(said('temp')) && nights.length > 20, 'A clearly warm one says so, and what can cause it');
}
// Signs of an illness, sitting time and the trend of the fitness age.
{
  const s = sample();
  const ill = addDays(TODAY, -13);
  const text = plain(shows(s, { picked: ill }));
  check(Object.entries(screen(s).results).filter(([, r]) => r.night.sick).map(([k]) => k).join() === ill, 'In the sample, one night looks like an illness');
  check(text.includes('You may have been getting sick') && !/Stress was/.test(text) && text.includes('Alcohol or a hot room') && text.includes('fit an illness better'), 'That day says so instead of naming stress');
  check(plain(shows(s, { tab: 'trends' })).includes('On 1 of them you may have been getting sick') && !plain(shows(s, { picked: addDays(TODAY, -12) })).includes('getting sick'), 'The trends mention it, other days do not');
  const sat = text.match(/Sitting Usually ([\d.]+) h a day ([\d.]+) h/) ?? plain(shows(s, { picked: addDays(TODAY, -3) })).match(/Sitting Usually ([\d.]+) h a day ([\d.]+) h/);
  check(sat && sat.slice(1).every((v) => v > 9 && v < 15) && plain(shows(s)).includes('Sitting So far, usually') === s.days[TODAY].sat > 0, `Sitting time is shown with the usual (${sat?.[2]} h, usually ${sat?.[1]} h)`);
  const old = sample();
  for (const d of Object.values(old.days)) delete d.sat;
  check(!plain(shows(old)).includes('Sitting'), 'Without sitting times from Google, nothing is shown');

  const weeks = fitnessTrend(s.days, s);
  const page1 = shows(s, { tab: 'body' });
  check(weeks.length >= 2 && page1.match(/data-week=/g).length === weeks.length && page1.includes(`>${(38 + weeks.at(-1).delta).toFixed(1)} years<`), `The trend shows ${weeks.length} weeks, the newest one first chosen`);
  const other = shows(s, { tab: 'body', week: weeks[0].date });
  check(other.includes(`>${(38 + weeks[0].delta).toFixed(1)} years<`) && !/body age/i.test(plain(page1 + shows(s, { tab: 'score', how: 'age', study: 'years', row: 'about' }))), 'Another week can be chosen, and nothing is called body age any more');
  const first = { ...sample(), days: only(sample().days, 7) };
  check(shows(first, { tab: 'body' }).includes('From next week on'), 'In the first week, the trend says when it starts');
  check(shows(s, { tab: 'score', row: 'alerts' }) && page({ ...screen(s, { tab: 'score', row: 'alerts' }), demo: false }).includes('scriptable:///run/Stress%20Widget?alerts=1'), 'Settings lead to the alerts of the widget');
}

console.log(failures ? `\n${failures} FAILED` : '\nALL TESTS PASSED');
process.exit(failures ? 1 : 0);
