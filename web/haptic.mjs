// A vibration for each step of a slide.
//
// iPhones have no vibration command for web pages. What does tick is a real switch, each time a
// finger that landed on it crosses its middle (CheckboxSwitch.cpp in WebKit). So an invisible
// switch lies over the chart, and at each step it jumps to the other side of the finger.

const HOLD = 250; // WebKit starts to follow a finger 200 ms after it lands
const AWAY = 2000; // px, so that the whole switch is on one side of the finger

export function haptics(host) {
  const input = 'switch' in HTMLInputElement.prototype ? document.createElement('input') : null;
  if (!input) return { ready: () => false, down() {}, step() { navigator.vibrate?.(8); }, up() {}, leave() {} };
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.setAttribute('aria-hidden', 'true');
  input.tabIndex = -1;
  input.className = 'ticker';
  host.append(input);

  let landed = 0;
  let on = false; // the side of the switch that the finger is on
  // Reading the width makes the new place count for the touch that is being handled.
  const place = () => { input.style.transform = `translateX(${on ? -AWAY : AWAY}px)`; void input.offsetWidth; };
  const ready = () => performance.now() - landed > HOLD;
  return {
    /** From now on the switch needs the touch moves itself, so they must not be prevented. */
    ready,
    down() { landed = performance.now(); on = input.checked; place(); },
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
