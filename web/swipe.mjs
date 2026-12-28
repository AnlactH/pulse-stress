// Scrolling with a finger that landed on a chart.
//
// The switch over a chart (haptic.mjs) keeps the browser from scrolling with a finger that lands on it:
// WebKit counts the touch as handled (CheckboxSwitch.cpp). So the page is scrolled from here, like the browser would.

const RECENT = 100; // ms at the end of a swipe that say how fast it was
const FASTEST = 5; // px per ms, about the fastest flick

/**
 * Follows the finger. If the browser scrolls after all, as when the page was still moving, it has the finger alone.
 * Both together would move the page twice as far.
 */
export function swipe({ clientY, timeStamp }) {
  let trail = [[timeStamp, clientY]];
  let top = scrollY;
  let ours = true;
  return {
    move(event) {
      if (Math.abs(scrollY - top) > 1) ours = false;
      if (!ours) return;
      scrollBy(0, trail.at(-1)[1] - event.clientY);
      top = scrollY;
      trail = [...trail, [event.timeStamp, event.clientY]].filter(([t]) => event.timeStamp - t <= RECENT);
    },
    end(event) { if (ours && event.timeStamp - trail.at(-1)[0] < 50) glide(speedOf(trail)); },
  };
}

/**
 * Speed in px per ms over the end of a swipe, [[time, y], ...]. Moves can come in
 * bunches with the same time, so two of them alone could look endlessly fast.
 */
export function speedOf(trail) {
  const [from, high] = trail.findLast(([t]) => t === trail[0][0] && t < trail.at(-1)[0]) ?? trail[0];
  const [to, low] = trail.at(-1);
  const speed = (high - low) / Math.max(to - from, 16);
  return Math.min(Math.max(speed, -FASTEST), FASTEST);
}

let gliding = 0;
/** The page rolls on after a swipe. */
function glide(speed) {
  let before = performance.now();
  const roll = (now) => {
    const passed = Math.min(Math.max(now - before, 0), 34); // after a hitch it goes on from where it is, without a leap
    scrollBy(0, speed * passed);
    speed *= 0.997 ** passed;
    before = now;
    gliding = Math.abs(speed) > 0.03 ? requestAnimationFrame(roll) : 0;
  };
  gliding = requestAnimationFrame(roll);
}
export const stopGliding = () => cancelAnimationFrame(gliding);
