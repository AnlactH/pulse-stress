// Moving to another copy of the app, for example to get a new icon. Each copy on the Home
// Screen has a storage of its own, so the user carries over what Google does not have.
//
// The readings are left out, because they load again from Google. So is the Google sign-in:
// with it, the copied text alone would open the health data.

import { ageOn } from './personal.mjs';

const MARK = 'stress-data:';
const time = (t) => Number.isFinite(t) && t > 0;

/** The text to copy. */
export function pack(data, secret) {
  const { clientId, birthday, age, sex, adjust, checkIns } = data;
  return MARK + btoa(JSON.stringify({ clientId, secret: secret ?? '', birthday, age, sex, adjust, checkIns: checkIns.map((c) => [c.t, c.level, c.score]) }));
}

/** What the text holds, or null if it is not one of ours. Anything odd in it is left out. */
export function unpack(text, day) {
  let given;
  try { given = JSON.parse(atob(text.trim().replace(MARK, ''))); } catch { return null; }
  if (!text.trim().startsWith(MARK) || !Array.isArray(given?.checkIns)) return null;
  const matching = (value, form) => (form.test(value ?? '') ? String(value) : '');
  return {
    secret: matching(given.secret, /^\S{1,200}$/),
    about: {
      clientId: matching(given.clientId, /^[\w-]+\.apps\.googleusercontent\.com$/),
      birthday: ageOn(given.birthday, day) == null ? '' : given.birthday,
      age: given.age >= 1 && given.age <= 110 ? String(Math.round(given.age)) : '',
      sex: ['male', 'female'].includes(given.sex) ? given.sex : '',
      adjust: given.adjust !== false,
    },
    checkIns: given.checkIns
      .filter((c) => Array.isArray(c) && time(c[0]) && [1, 2, 3, 4, 5].includes(c[1]))
      .map(([t, level, score]) => ({ t, level, score: score >= 0 && score <= 100 && score !== null ? Number(score) : null })),
  };
}
