// Node-side test for mirror + slot coverage. Runs render.js in real Chromium.
import { chromium } from 'playwright';
import { serve } from './server.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;

function check(name, cond, extra = '') {
  if (cond) {
    console.log(`[LULUS] ${name}`);
  } else {
    failures++;
    console.log(`[GAGAL] ${name} ${extra}`);
  }
}

const { server, port } = await serve(root);
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console error]', m.text());
});
page.on('pageerror', (e) => console.log('[pageerror]', e.message));

await page.goto(`http://127.0.0.1:${port}/tests/render-test.html`);
await page.waitForFunction(() => window.ready);

// ---- 1. mirror OFF = identik dengan sumber (warna kiri merah) ----
await page.evaluate(() => window.renderIt({ mirror: false, filterId: 'normal' }));
const offL = await page.evaluate(() => window.pixel(180, 400));
const offR = await page.evaluate(() => window.pixel(420, 400));
check('mirror OFF: kiri slot = merah', offL[0] > 200 && offL[1] < 60, JSON.stringify(offL));
check('mirror OFF: kanan slot = biru', offR[2] > 200 && offR[0] < 60, JSON.stringify(offR));

// ---- 2. mirror ON = terbalik horizontal di dalam slot ----
await page.evaluate(() => window.renderIt({ mirror: true, filterId: 'normal' }));
const onL = await page.evaluate(() => window.pixel(180, 400));
const onR = await page.evaluate(() => window.pixel(420, 400));
check('mirror ON: kiri slot = biru', onL[2] > 200 && onL[0] < 60, JSON.stringify(onL));
check('mirror ON: kanan slot = merah', onR[0] > 200 && onR[1] < 60, JSON.stringify(onR));

// ---- 3. mirror tidak meluber ke luar slot (area antar slot tetap kosong) ----
await page.evaluate(() => window.renderIt({ mirror: true, filterId: 'normal' }));
const gap = await page.evaluate(() => window.pixel(300, 700));
check('mirror ON: celah antar slot tetap transparan', gap[3] === 0, JSON.stringify(gap));

// ---- 4. slot terisi sampai tepi (cover, tanpa celah) ----
const edges = await page.evaluate(() => [
  window.pixel(126, 301),
  window.pixel(474, 301),
  window.pixel(126, 649),
  window.pixel(474, 649),
]);
check(
  'cover: 4 sudut slot terisi penuh',
  edges.every((p) => p[3] === 255),
  JSON.stringify(edges),
);

// ---- 5. filter grayscale via ctx.filter ----
await page.evaluate(() => window.renderIt({ mirror: false, filterId: 'bw' }));
const bw = await page.evaluate(() => window.pixel(180, 400));
check('filter bw: r~g~b', Math.abs(bw[0] - bw[1]) < 12 && Math.abs(bw[1] - bw[2]) < 12, JSON.stringify(bw));

// ---- 6. template asli: dekorasi di atas foto ----
const tplCheck = await page.evaluate(async () => {
  const j = await (await fetch('/templates.json')).json();
  const tpl = j.templates.find((t) => t.id === 'dev-film');
  const [base, overlay] = [null, await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = '/' + tpl.overlay; })];
  // uniform green photo
  const src = document.createElement('canvas');
  src.width = src.height = 400;
  const sx = src.getContext('2d');
  sx.fillStyle = '#00ff00';
  sx.fillRect(0, 0, 400, 400);
  const photos = [{ image: src }, { image: src }, { image: src }];
  const cv = document.createElement('canvas');
  cv.width = tpl.width;
  cv.height = tpl.height;
  const ctx = cv.getContext('2d');
  window.__t.renderStrip(ctx, tpl, photos, [], { scale: 1, assets: { base, overlay } });
  const p = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
  return {
    // banner kraft di y=1452..1520 menimpa slot 3 (1150..1500)
    banner: p(300, 1460),
    // slot tengah tetap hijau
    slot: p(300, 900),
    // pita maroon di 262..292 tidak menimpa slot 1 (mulai 300)
    ribbon: p(300, 275),
    // slot 1 atas harus hijau
    slotTop: p(300, 310),
  };
});
check('dekorasi di atas foto (banner kraft menimpa slot)', tplCheck.banner[0] > 150 && tplCheck.banner[1] < 220 && tplCheck.banner[2] < 200, JSON.stringify(tplCheck.banner));
check('foto tetap terlihat di slot', tplCheck.slot[1] > 200 && tplCheck.slot[0] < 40, JSON.stringify(tplCheck.slot));
check('pita maroon tergambar', tplCheck.ribbon[0] > 100 && tplCheck.ribbon[1] < 60, JSON.stringify(tplCheck.ribbon));
check('slot 1 terisi foto', tplCheck.slotTop[1] > 200 && tplCheck.slotTop[0] < 40, JSON.stringify(tplCheck.slotTop));

// ---- 7. fallback pixel filter setara dengan ctx.filter ----
const fb = await page.evaluate(async () => {
  const { FILTERS } = window.__t;
  const { applyFilterPixels } = await import('/src/filters.js');
  const src = document.createElement('canvas');
  src.width = 40; src.height = 40;
  const sx = src.getContext('2d');
  const grad = sx.createLinearGradient(0, 0, 40, 40);
  grad.addColorStop(0, '#ff3300');
  grad.addColorStop(1, '#0033ff');
  sx.fillStyle = grad;
  sx.fillRect(0, 0, 40, 40);

  const p = FILTERS.find((f) => f.id === 'vintage').p;
  const a = document.createElement('canvas'); a.width = a.height = 40;
  const actx = a.getContext('2d');
  actx.filter = 'sepia(0.55) saturate(0.8) contrast(1.08) brightness(1.04)';
  actx.drawImage(src, 0, 0);
  actx.filter = 'none';

  const b = document.createElement('canvas'); b.width = b.height = 40;
  const bctx = b.getContext('2d');
  bctx.drawImage(src, 0, 0);
  applyFilterPixels(bctx, 40, 40, p);

  const da = actx.getImageData(0, 0, 40, 40).data;
  const db = bctx.getImageData(0, 0, 40, 40).data;
  let diff = 0;
  for (let i = 0; i < da.length; i += 4) diff += Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
  return diff / (40 * 40 * 3);
});
check('fallback pixel filter mirip ctx.filter (selisih < 8/255)', fb < 8, `selisih rata-rata ${fb.toFixed(2)}`);

await browser.close();
server.close();
console.log(failures ? `\n${failures} tes GAGAL` : '\nsemua tes LULUS');
process.exit(failures ? 1 : 0);
