// A vibration for each tap and for each step of a slide.
//
// iPhones have no vibration command for web pages. What does tick is a real switch, and since
// iOS 26.5 only for a real finger (WebKit bug 309082), so nothing here clicks by itself:
// - Tap: an invisible label over each control belongs to one hidden switch, which the tap flips.
//   A switch over each control would tick as well, but it keeps the finger from scrolling the page.
// - Slide: a switch ticks each time a finger that landed on it crosses its middle
//   (CheckboxSwitch.cpp). So an invisible switch lies over the chart, and at each step it jumps to
//   the other side of the finger.

const HOLD = 250; // WebKit starts to follow a finger 200 ms after it lands
const AWAY = 2000; // px, so that the whole switch is on one side of the finger

const buzz = () => { navigator.vibrate?.(8); }; // for phones with a command
/** A switch nobody sees, or null where switches don't vibrate. */
function hidden() {
  const input = 'switch' in HTMLInputElement.prototype ? document.createElement('input') : null;
  if (!input) return null;
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.setAttribute('aria-hidden', 'true');
  input.tabIndex = -1;
  return input;
}

/** The id of the switch for taps. */
export const TICK = 'tick';
export function tapTicks() {
  const input = hidden();
  if (!input) return { cover() {}, tap: buzz };
  input.id = input.className = TICK;
  document.body.append(input);
  return {
    /** Puts a label over each of these controls. One that is off gives no tick. */
    cover(controls) {
      for (const control of controls) {
        if (control.disabled || control.htmlFor === TICK || control.lastElementChild?.htmlFor === TICK || control.namespaceURI?.endsWith('svg')) continue;
        const label = document.createElement('label');
        label.htmlFor = TICK;
        label.className = 'touch';
        label.setAttribute('aria-hidden', 'true');
        control.append(label);
      }
    },
    tap() {}, // the switch has done it
  };
}

export function haptics(host) {
  const input = hidden();
  if (!input) return { holds: () => false, ready: () => false, down() {}, step: buzz, up() {}, leave() {} };
  input.className = 'ticker';
  host.append(input);

  let landed = 0;
  let held = false; // the finger landed on the switch, not on the chart below it
  let on = false; // the side of the switch that the finger is on
  // Reading the width makes the new place count for the touch that is being handled.
  const place = () => { input.style.transform = `translateX(${on ? -AWAY : AWAY}px)`; void input.offsetWidth; };
  const ready = () => held && performance.now() - landed > HOLD;
  return {
    /** From now on the switch needs the touch moves itself, so they must not be prevented. */
    ready,
    holds: () => held,
    down(target) { held = target === input; if (!held) return; landed = performance.now(); on = input.checked; place(); },
    step() { if (ready()) { on = !on; place(); } },
    up() { input.style.transform = ''; },
    /** The finger scrolls the page: without a box the switch lets go and does not tick. */
    leave() {
      input.style.display = 'none';
      void input.offsetWidth;
      setTimeout(() => { input.style.display = input.style.transform = ''; }, HOLD + 50);
    },
  };
}
