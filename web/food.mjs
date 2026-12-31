// The checklist of food and supplements, on the page of the score. It changes no score.
// What it rests on is under Research, "Food and supplements", in screens.mjs.

const grams = (weight, perKg) => `About ${Math.round((weight * perKg) / 5) * 5} g`;

/** What each is for: {title, items: [[id, name, how much and when], ...], skip}. `weight` in kg makes the amounts personal. */
export const foods = (weight) => {
  const kg = weight >= 25 && weight <= 300 ? Number(weight) : null;
  return {
    mood: {
      title: 'Stress, mood',
      items: [
        ['meals', 'Mediterranean-style meals', 'Vegetables, beans, fish, olive oil, nuts'],
        ['omega', 'Omega-3', '800-1,000 mg of EPA plus DHA with a meal, not on fish days'],
        ['theanine', 'L-theanine, optional', '200 mg before an exam or on a tense day'],
      ],
      skip: 'Ashwagandha, because of liver injuries, and saffron, because the results are mixed.',
    },
    recovery: {
      title: 'Recovery',
      items: [
        ['carbs', 'Enough carbs', `${kg ? grams(kg, 6) : '6 g per kg of body weight'} on match and long training days`],
        ['protein', 'Protein', `${kg ? grams(kg, 1.6) : '1.6 g per kg of body weight'} a day, some of it in the evening`],
        ['creatine', 'Creatine', '5 g of monohydrate a day'],
        ['cherry', 'Tart cherry juice, optional', 'When matches are close together'],
      ],
      skip: 'Pre-workouts and “muscle builders”. They are among those most often found with banned substances.',
    },
    upkeep: {
      title: 'Maintenance',
      items: [
        ['ferment', 'Yogurt, kefir or kimchi', '1-2 servings a day'],
        ['magnesium', 'Magnesium, optional', '100-200 mg in the evening if you sleep badly'],
        ['sun', 'Vitamin D, optional', 'Only if a blood test shows that you are low'],
      ],
    },
  };
};

/** What was ticked off on a day. It starts empty every day. */
export const hadOn = (had, day) => (had?.day === day && Array.isArray(had.ids) ? had.ids : []);
/** The same after a tap on one of them. */
export function tick(had, day, id) {
  const ids = hadOn(had, day);
  return { day, ids: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] };
}
