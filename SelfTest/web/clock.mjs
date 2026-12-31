// Import this first. It lets the tests run at 15:00 of the current day, whatever the time is,
// as early in the morning a day has no readings yet. HOUR=9 node SelfTest/web/test.mjs tries another time.

const Real = Date;
const hour = Number(process.env.HOUR ?? 15);
const shift = new Real().setHours(hour, 0, 0, 0) - Real.now();

globalThis.Date = class extends Real {
  constructor(...args) { args.length ? super(...args) : super(Real.now() + shift); }
  static now() { return Real.now() + shift; }
};
