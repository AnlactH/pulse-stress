// Moving to another copy of the app, for example to get a new icon. Each copy on the Home
// Screen has a storage of its own, so the user carries over what Google does not have.
//
// The readings are left out, because they load again from Google. So is the Google sign-in:
// with it, the copied text alone would open the health data.

import { HABITS, PLANS, asDrink } from './habits.mjs';
import { ageOn } from './personal.mjs';

const MARK = 'stress-data:';
const time = (t) => Number.isFinite(t) && t > 0;

const rows = (list) => (Array.isArray(list) ? list.filter(Array.isArray) : []);

/** The text to copy. */
export function pack(data, secret) {
  const { clientId, birthday, age, sex, height, weight, habit, adjust, checkIns, drinks, plans } = data;
  return MARK + btoa(JSON.stringify({ clientId, secret: secret ?? '', birthday, age, sex, height, weight, habit, adjust, checkIns: checkIns.map((c) => [c.t, c.level, c.score]), drinks: drinks.map((d) => [d.id, d.t, d.what, d.amount]), plans: plans.map((p) => [p.date, p.kind]) }));
}

/** What the text holds, or null if it is not one of ours. Anything odd in it is left out. */
export function unpack(text, day) {
  let given;
  try { given = JSON.parse(atob(text.trim().replace(MARK, ''))); } catch { return null; }
  if (!text.trim().startsWith(MARK) || !Array.isArray(given?.checkIns)) return null;
  const matching = (value, form) => (form.test(value ?? '') ? String(value) : '');
  const size = (value, least, most) => (value >= least && value <= most ? String(Math.round(Number(value) * 10) / 10) : '');
  return {
    secret: matching(given.secret, /^\S{1,200}$/),
    about: {
      clientId: matching(given.clientId, /^[\w-]+\.apps\.googleusercontent\.com$/),
      birthday: ageOn(given.birthday, day) == null ? '' : given.birthday,
      age: given.age >= 1 && given.age <= 110 ? String(Math.round(given.age)) : '',
      sex: ['male', 'female'].includes(given.sex) ? given.sex : '',
      height: size(given.height, 120, 230),
      weight: size(given.weight, 25, 300),
      habit: Object.hasOwn(HABITS, given.habit) ? given.habit : '',
      adjust: given.adjust !== false,
    },
    checkIns: given.checkIns
      .filter((c) => Array.isArray(c) && time(c[0]) && [1, 2, 3, 4, 5].includes(c[1]))
      .map(([t, level, score]) => ({ t, level, score: score >= 0 && score <= 100 && score !== null ? Number(score) : null })),
    // Texts from before there were logs have none.
    drinks: rows(given.drinks).filter(([id, t]) => time(id) && time(t)).map(([id, t, what, amount]) => asDrink({ id, t, what, amount })).filter(Boolean),
    plans: rows(given.plans).filter(([date, kind]) => /^\d{4}-\d\d-\d\d$/.test(date) && Object.hasOwn(PLANS, kind)).map(([date, kind]) => ({ date, kind })),
  };
}
