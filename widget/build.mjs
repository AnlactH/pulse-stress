// Joins the shared scoring, the Fitbit loading, the dotted body and the widget into the single
// file that Scriptable needs. Run: node widget/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  .replace(/^import .*?;\n/gms, '')
  .replace(/^export /gm, '');

export const widgetSource = () => `// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: heartbeat;

${['web/engine.mjs', 'web/sync.mjs', 'web/figure.mjs', 'widget/widget.mjs'].map(read).join('\n')}`;

if (process.argv[1]?.endsWith('build.mjs')) {
  writeFileSync(new URL('../web/stress-widget.txt', import.meta.url), widgetSource());
}
