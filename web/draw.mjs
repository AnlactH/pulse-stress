// Small drawing helpers for the screens. They only return SVG text.
import { levelOf } from './engine.mjs';
import { PITCH, figureDots } from './figure.mjs';
import { TICK } from './haptic.mjs';

export const f1 = (x) => +x.toFixed(1);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const color = (score) => `var(--${levelOf(score)})`;

// Icons from Tabler (MIT), drawn in place because the page loads nothing from elsewhere.
const ICONS = {
  home: 'M5 12H3l9-9 9 9h-2M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7M9 21v-6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v6',
  bars: 'M3 13a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM15 9a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1zM9 5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  body: 'M11 8a1 1 0 1 0 2 0a1 1 0 0 0-2 0M10 17v-1a2 2 0 1 1 4 0v1M8 10q1 1 2 1h4q1 0 2-1M12 11v3M3 7V5a2 2 0 0 1 2-2h2M3 17v2a2 2 0 0 0 2 2h2M17 3h2a2 2 0 0 1 2 2v2M17 21h2a2 2 0 0 0 2-2v-2',
  sliders: 'M4 10a2 2 0 1 0 4 0a2 2 0 0 0-4 0M6 4v4M6 12v8M10 16a2 2 0 1 0 4 0a2 2 0 0 0-4 0M12 4v10M12 18v2M16 7a2 2 0 1 0 4 0a2 2 0 0 0-4 0M18 4v1M18 9v11',
  close: 'M18 6L6 18M6 6l12 12',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
  sync: 'M20 11A8.1 8.1 0 0 0 4.5 9M4 5v4h4M4 13a8.1 8.1 0 0 0 15.5 2M20 19v-4h-4',
  activity: 'M3 12h4l3 8 4-16 3 8h4',
  clock: 'M3 12a9 9 0 1 0 18 0a9 9 0 0 0-18 0M12 7v5l3 3',
  cup: 'M4 9h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM17 10h1a3 3 0 0 1 0 6h-1.3M8 3v3M13 3v3',
  flag: 'M5 21V4h13l-3 4.5 3 4.5H5',
  moon: 'M12 3h.393a7.5 7.5 0 0 0 7.92 12.446A9 9 0 1 1 12 2.992z',
  book: 'M12 6.5C10 5 7 4.5 3 4.5v14c4 0 7 .5 9 2 2-1.5 5-2 9-2v-14c-4 0-7 .5-9 2zM12 6.5v14',
  bed: 'M5 9a2 2 0 1 0 4 0a2 2 0 1 0-4 0M22 17v-3H2M2 8v9M12 14h10v-2a3 3 0 0 0-3-3h-7z',
  seat: 'M5 11a2 2 0 0 1 2 2v2h10v-2a2 2 0 1 1 4 0v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2zM5 11V6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v5M6 19v2M18 19v2',
  trend: 'M3 17l6-6 4 4 8-8M14 7h7v7',
  dots: 'M3 3v18h18M7 9a2 2 0 1 0 4 0a2 2 0 1 0-4 0M17 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 15a2 2 0 1 0 4 0a2 2 0 1 0-4 0M10.16 10.62l2.34 2.88M15.088 13.328l2.837-4.586',
  calendar: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM16 3v4M8 3v4M4 11h16',
  list: 'M13 5h8M13 9h5M13 15h8M13 19h5M3 5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 15a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  formula: 'M3 19a2 2 0 0 0 2 2c2 0 2-4 3-9s1-9 3-9a2 2 0 0 1 2 2M5 12h6M15 12l6 6M15 18l6-6',
  health: 'M19.5 13.572L12 21l-2.896-2.868M2.987 10.028A5 5 0 0 1 12 7.006a5 5 0 1 1 7.5 6.572M3 13h2l2 3 2-6 1 3h3',
  user: 'M8 7a4 4 0 1 0 8 0a4 4 0 0 0-8 0M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2',
  phone: 'M6 5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2zM11 4h2M12 17v.01',
  lock: 'M5 13a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM11 16a1 1 0 1 0 2 0a1 1 0 0 0-2 0M8 11V7a4 4 0 1 1 8 0v4',
};
export const shape = (name) => `<path d="${ICONS[name]}"/>`;
export const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${shape(name)}</svg>`;

const dot = ([x, y]) => `M${f1(x)} ${f1(y)}h0`;
/** Round dots at [x, y] points, as one path. */
export const dots = (points, fill, size, opacity = 1) => (points.length
  ? `<path d="${typeof points === 'string' ? points : points.map(dot).join('')}" stroke="${fill}" stroke-width="${f1(size)}" stroke-linecap="round" fill="none"${opacity < 1 ? ` stroke-opacity="${opacity}"` : ''}/>` : '');

const GLOW = { calm: ['#93ad62', '#43571f'], even: ['#b89a70', '#6b4720'], tense: ['#b9655c', '#69322d'] };
/**
 * The two colors of the background for a score: green when low, a red just as soft when high.
 * They are full at the scores that count as low and high, and even out at 50.
 */
export function glow(score) {
  const [end, share] = score > 50 ? [GLOW.tense, (score - 50) / 35] : [GLOW.calm, (50 - (score ?? 50)) / 15];
  return GLOW.even.map((even, i) => `color-mix(in oklch, ${end[i]} ${Math.round(clamp(share, 0, 1) * 100)}%, ${even})`);
}

/** Columns of dots, one per score. Empty columns show a small dot on the ground. */
export function matrix(scores, pitch, rows) {
  const ground = (rows - 0.5) * pitch;
  const levels = {};
  const empty = [];
  scores.forEach((score, i) => {
    const x = (i + 0.5) * pitch;
    if (score == null) { empty.push([x, ground]); return; }
    const height = clamp(Math.round((score / 100) * rows), 1, rows);
    for (let r = 0; r < height; r++) (levels[levelOf(score)] ??= []).push([x, ground - r * pitch]);
  });
  return dots(empty, 'var(--dim)', pitch * 0.4, 0.7)
    + Object.entries(levels).map(([level, points]) => dots(points, `var(--${level})`, pitch * 0.62, level === 'usual' ? 0.62 : 1)).join('');
}

/** A white label centered over a line at x. At the edges of the chart it ends flush with them. */
export function tip(x, width, chartWidth, title, text) {
  const left = f1(clamp(x - width / 2, 0, chartWidth - width));
  const middle = f1(left + width / 2);
  return `<rect x="${left}" y="0" width="${width}" height="36" rx="9" fill="var(--paper)"/><text class="tip" x="${middle}" y="15" text-anchor="middle">${title}</text><text class="tip small" x="${middle}" y="29" text-anchor="middle">${text}</text>`;
}
/** A width for that label. Fonts differ from phone to phone, so it leaves some room. */
export const tipWidth = (title, text) => Math.ceil(Math.max(title.length * 6.6, text.length * 5.6, 44) + 20);

// MARK: The body

const OPACITY = [0.13, 0.22, 0.34, 0.48, 0.64, 0.85];
export const FULL = 178;
export const HALF = 110;
const paths = new Map([HALF, FULL].map((height) => [height, Object.entries(figureDots(height))
  .map(([part, levels]) => [part, Object.entries(levels).map(([level, points]) => [Number(level), points.map(dot).join('')])])]));
const ANCHOR = { brain: [4, 8], lungs: [9, 40], heart: [6, 50], skin: [28.5, 72], legs: [11, 120] };
const MOVES = { lungs: 'breath', heart: 'beat' };
/** The middle of each part that moves, in percent of the figure's width and in dots from the top. */
const MIDDLE = Object.fromEntries(Object.keys(MOVES).map((part) => {
  const points = Object.values(figureDots(HALF)[part]).flat();
  const [x, y] = [0, 1].map((i) => { const all = points.map((p) => p[i]); return (Math.min(...all) + Math.max(...all)) / 2; });
  return [part, [((x + 34) / 68) * 100, y]];
}));

/**
 * @param o.colors part -> color. Parts without one stay neutral
 * @param o.lit the part that is picked. The others step back
 * @param o.pointAt [y, gap] in points: a line from the lit part to that row on the right
 * @param o.hits [[value, x, y, rx, ry], ...] areas to tap, passed on as data-<o.name>
 * @param o.rates seconds per heartbeat and breath
 */
export function person({ height, scale, colors, lit, pointAt, name, hits = [], rates = {} }) {
  const cropped = height < FULL;
  const parts = Object.fromEntries(paths.get(height).map(([part, levels]) => {
    const inner = part !== 'body' && part !== 'legs';
    const [tint, on] = [colors[part], part === lit];
    const size = (level) => PITCH * (inner && part !== 'skin' ? (on ? 0.92 : 0.8) : 0.42 + 0.07 * level);
    const opacity = (level) => {
      if (inner) return on ? 1 : tint ? (part === 'skin' ? 0.95 : 1) : 0.5;
      return Math.min(1, OPACITY[level] + (on ? 0.4 : tint ? 0.25 : 0));
    };
    return [part, levels.map(([level, d]) => dots(d, tint ?? (on ? '#fff' : '#e6d9cb'), size(level), opacity(level))).join('')];
  }));
  const [width, tall] = [Math.round(68 * scale), Math.round(height * scale)];
  const drawing = (kind, style, content) => `<svg class="person${kind}" width="${width}" height="${tall}" viewBox="-34 0 68 ${height}"${style && ` style="${style}"`}>${content}</svg>`;
  const look = (part) => (!lit ? '' : part === lit ? `filter:drop-shadow(0 0 2px ${colors[part] ?? '#fff'})` : `opacity:${part === 'body' ? 0.6 : 0.22}`);
  const inner = (part) => (part === lit ? `<g class="lit">${parts[part] ?? ''}</g>` : parts[part] ?? '');
  const group = (part) => `<g${look(part) && ` style="${look(part)}"`}>${inner(part)}</g>`;
  // The heart and the lungs move all the time. As drawings of their own the graphics chip moves them,
  // inside the figure all of its dots would be painted again for every single picture.
  const moving = ([part, move]) => drawing(` over ${move}`, [`transform-origin:${f1(MIDDLE[part][0])}% ${f1((MIDDLE[part][1] / height) * 100)}%`, rates[part] && `animation-duration:${rates[part].toFixed(2)}s`, look(part)].filter(Boolean).join(';'), inner(part));
  const point = (n) => f1(n / scale);
  const line = lit && pointAt
    ? `<path d="M${ANCHOR[lit]}L31 ${point(pointAt[0])}H${f1(34 + pointAt[1] / scale)}" fill="none" stroke="#fff" stroke-width="${(1.2 / scale).toFixed(2)}" stroke-dasharray="${point(3)}"/><circle cx="${ANCHOR[lit][0]}" cy="${ANCHOR[lit][1]}" r="${point(3)}" fill="#fff"/>` : '';
  const share = (n, of) => `${((n / of) * 100).toFixed(1)}%`;
  const fade = cropped ? `<defs><linearGradient id="fade-out" x2="0" y2="1"><stop offset=".72" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient><mask id="fade" maskUnits="userSpaceOnUse" x="-34" y="0" width="68" height="${height}"><rect x="-34" width="68" height="${height}" fill="url(#fade-out)"/></mask></defs>` : '';
  return `<div class="figure" aria-hidden="true"><div>${drawing('', '', `${fade}<g${cropped ? ' mask="url(#fade)"' : ''}>${['body', 'legs', 'skin'].map(group).join('')}</g>${group('brain')}`)}
    ${Object.entries(MOVES).map(moving).join('')}${line && drawing(' over', '', line)}
    ${hits.map(([value, x, y, rx, ry]) => `<label class="touch oval" for="${TICK}" data-${name}="${value}" style="left:${share(x - rx + 34, 68)};top:${share(y - ry, height)};width:${share(2 * rx, 68)};height:${share(2 * ry, height)}"></label>`).join('')}</div></div>`;
}
