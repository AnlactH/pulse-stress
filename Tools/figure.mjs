// Works out the dotted body once and writes it to web/figure.mjs, so that neither the
// web tracker nor the widget has to. Run: node Tools/figure.mjs
import { writeFileSync } from 'node:fs';

const PITCH = 1.3;
const HEIGHT = 178;
const WIDTH = 34; // half of it

// The body is a set of soft shapes that melt into each other. Only the right half is listed.
// Ellipsoids: centre x, y, z, radii x, y, z.
const BLOBS = [
  [0, 10.5, 0, 7.3, 9.6, 9], [0, 16.5, 2, 5.3, 6.6, 6.4], // head, jaw
  [0, 47, 0, 14.2, 17, 9.6], [6.6, 42.5, 6, 7.6, 5.6, 4.4], [17.6, 40.5, 0, 5.7, 7, 5.8], // chest, shoulder
  [11.2, 50, -2, 5.4, 13, 6.5], [0, 66, 0, 12.8, 15, 8.2], [0, 80, 0, 13.6, 11, 9], // back, waist, hips
  [25.6, 68, 0, 3.7, 8, 3.6], [22.6, 53, 1, 4.3, 8, 4.4], [4, 58, 6.2, 4, 14, 3.2], // forearm, upper arm, belly
  [10, 137, -2, 5, 11, 5.4], [8, 103, 2, 7.4, 17, 7.4], [10.8, 173, 5, 3.9, 2.6, 8], // calf, thigh, foot
];
// Limbs: from x, y, z, radius to x, y, z, radius.
const LIMBS = [
  [0, 20, -1, 5, 0, 31, -1, 5.4], [1.5, 27, -1.5, 3.6, 14, 37, -1, 4], // neck
  [19.2, 42, 0, 4.4, 24.4, 62, -1, 3.5], [24.4, 62, -1, 3.8, 29, 86, 2, 2.3], // arm
  [29.4, 88, 2, 2.5, 31, 96, 3, 2], [28.6, 88, 3, 1.2, 27.4, 94, 5, 1], // hand
  [8, 86, 0, 8.4, 9, 126, 0, 4.9], [9, 126, 0, 4.7, 9.8, 168, 0, 2.7], // leg
];

const melt = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - (h * h * k) / 4; };
const clamp = (v) => Math.min(1, Math.max(0, v));

/** Distance from a point to the skin, negative inside. */
function distance(x, y, z) {
  x = Math.abs(x);
  let d = 99;
  for (const [cx, cy, cz, rx, ry, rz] of BLOBS) {
    const [a, b, c] = [(x - cx) / rx, (y - cy) / ry, (z - cz) / rz];
    const k = Math.hypot(a, b, c);
    d = melt(d, (k * (k - 1)) / (Math.hypot(a / rx, b / ry, c / rz) || 1), 3);
  }
  for (const [x0, y0, z0, r0, x1, y1, z1, r1] of LIMBS) {
    const [dx, dy, dz] = [x1 - x0, y1 - y0, z1 - z0];
    const t = clamp(((x - x0) * dx + (y - y0) * dy + (z - z0) * dz) / (dx * dx + dy * dy + dz * dz));
    d = melt(d, Math.hypot(x - x0 - t * dx, y - y0 - t * dy, z - z0 - t * dz) - r0 - t * (r1 - r0), 2.4);
  }
  return d;
}

const toLine = (x, y, x0, y0, x1, y1) => {
  const [dx, dy] = [x1 - x0, y1 - y0];
  const t = clamp(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy));
  return Math.hypot(x - x0 - t * dx, y - y0 - t * dy);
};

/** B brain, L lungs, H heart, - the gap around the heart. */
function organ(x, y) {
  const a = Math.abs(x);
  const heart = Math.hypot(((x - 2.4) * 0.86 - (y - 49.5) * 0.5) / 4.2, ((x - 2.4) * 0.5 + (y - 49.5) * 0.86) / 5.8);
  if (heart < 1) return 'H';
  if (heart < 1.32) return '-';
  if (Math.hypot(a / 5.9, (y - 7.6) / 6.2) < 1) return 'B';
  const lung = ((a - 7.4) / 4.9) ** 2 + ((y - 46) / 11) ** 2 < 1;
  return lung && a > 2.6 && y < 54.5 + a * 0.35 && !(x > 0 && a < 4 + (y - 40) * 0.25 && y > 42) ? 'L' : '';
}

/** How much brighter a dot is because there is bone below it. */
function bone(x, y) {
  const a = Math.abs(x);
  if (a < 1.5 && y > 25 && y < 84) return y % 3.2 < 2.2 ? 0.55 : 0; // spine
  if (toLine(a, y, 2, 34.5, 15.5, 34.5) < 0.8) return 0.4; // collarbone
  if (y > 36 && y < 66 && a > 1.5) {
    for (let i = 0; i < 8; i++) {
      if (a < 8.5 + 5 * Math.sin(((i + 1) / 8) * 2.2) && Math.abs(y - (36 + i * 3.5 + a * a * 0.035)) < 0.62) return 0.3; // ribs
    }
  }
  if (Math.abs(Math.hypot((a - 6.6) / 6.6, (y - 79) / 6) - 1) < 0.16) return 0.35; // hips
  return [2, 3, 6, 7].some((i) => toLine(a, y, LIMBS[i][0], LIMBS[i][1], LIMBS[i][4], LIMBS[i][5]) < 0.95) ? 0.32 : 0;
}

const rows = [];
for (let r = 0; 0.5 + r * PITCH * 0.87 < HEIGHT; r++) {
  const y = 0.5 + r * PITCH * 0.87;
  let row = '';
  for (let x = -WIDTH + (r % 2 ? PITCH / 2 : 0); x < WIDTH; x += PITCH) {
    let z = 16;
    let d = 9;
    for (let i = 0; i < 26 && z > -14; i++) { d = distance(x, y, z); if (d < 0.06) break; z -= d * 0.92; }
    if (d > 0.25) { row += '.'; continue; }
    const e = 0.25;
    const n = [distance(x + e, y, z) - distance(x - e, y, z), distance(x, y + e, z) - distance(x, y - e, z), distance(x, y, z + e) - distance(x, y, z - e)];
    const size = Math.hypot(...n) || 1;
    const rim = 1 - n[2] / size; // 0 facing us, 1 at the edge
    const lit = Math.max(0, (-n[0] * 0.55 - n[1] * 0.6 + n[2] * 0.45) / size);
    const level = Math.min(5, Math.max(0, Math.round((0.08 + 0.8 * rim ** 0.95 + 0.34 * lit ** 3 + bone(x, y)) * 5.5)));
    const inside = organ(x, y);
    if (inside) row += inside === '-' ? '.' : inside;
    else if (y > 90 && Math.abs(x) < 22) row += 'abcdef'[rim > 0.66 ? 5 : level];
    else row += rim > 0.66 ? 'S' : level;
  }
  rows.push(row.replace(/\.+$/, '') || '.');
}

writeFileSync(new URL('../web/figure.mjs', import.meta.url), `// The dotted body. Made by Tools/figure.mjs, so change it there.
// B brain, L lungs, H heart, S skin (the outline), a-f legs and 0-5 the rest, dark to bright.
export const PITCH = ${PITCH}; // between two dots, in a body ${HEIGHT} high and ${2 * WIDTH} wide
const ROWS = \`
${rows.join('\n')}
\`.trim().split('\\n');
const PARTS = { B: ['brain', 4], L: ['lungs', 4], H: ['heart', 4], S: ['skin', 4] };

/** The dots down to a height, as {part: {level: [[x, y], ...]}}. x is 0 in the middle. */
export function figureDots(height = ${HEIGHT}) {
  const out = {};
  ROWS.forEach((row, r) => {
    const y = 0.5 + r * PITCH * 0.87;
    if (y >= height) return;
    [...row].forEach((c, i) => {
      if (c === '.') return;
      const [part, level] = PARTS[c] ?? (c >= 'a' ? ['legs', c.charCodeAt(0) - 97] : ['body', Number(c)]);
      ((out[part] ??= {})[level] ??= []).push([-${WIDTH} + (r % 2 ? PITCH / 2 : 0) + i * PITCH, y]);
    });
  });
  return out;
}
`);
