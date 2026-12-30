// One-off: download self-hosted fonts + gifenc into vendor/
import { mkdir, writeFile } from 'node:fs/promises';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r;
}

await mkdir('fonts', { recursive: true });
await mkdir('vendor', { recursive: true });

const families = [
  'Bricolage+Grotesque:wght@400..800',
  'Instrument+Sans:wght@400..700',
];

const faces = [];
for (const fam of families) {
  const css = await (await get(`https://fonts.googleapis.com/css2?family=${fam}&display=swap`)).text();
  // keep only latin blocks
  const blocks = css.split('@font-face').slice(1);
  for (const b of blocks) {
    if (!/unicode-range:\s*U\+0000/.test(b)) continue;
    const file = (b.match(/url\((https:[^)]+\.woff2)\)/) || [])[1];
    if (!file) continue;
    const name = file.split('/').pop().replace(/[^a-z0-9.]/gi, '_');
    faces.push({ css: b, out: name });
    await writeFile(`fonts/${name}`, Buffer.from(await (await get(file)).arrayBuffer()));
  }
}

const fontCss = faces
  .map(({ css, out }) => `@font-face {${css.replace(/url\(https:[^)]+\)/, `url(../fonts/${out})`)}`)
  .join('\n');
await writeFile('css/fonts.css', fontCss.trim() + '\n');

const gif = await get('https://unpkg.com/gifenc@1.0.3/dist/gifenc.esm.js');
await writeFile('vendor/gifenc.esm.js', Buffer.from(await gif.arrayBuffer()));

console.log('fonts:', faces.length, faces.map((f) => f.out).join(' '));
console.log('gifenc ok');
