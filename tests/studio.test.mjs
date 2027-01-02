// Smoke test studio: camera fake device, gating, capture flow, mirror, PNG, GIF.
import { chromium } from 'playwright';
import { serve } from './server.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { statSync, writeFileSync, mkdirSync } from 'node:fs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (name, cond, extra = '') => {
  if (cond) console.log(`[LULUS] ${name}`);
  else {
    failures++;
    console.log(`[GAGAL] ${name} ${extra}`);
  }
};

const { server, port } = await serve(root);
const browser = await chromium.launch({
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ],
});

async function newCtx(viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ permissions: ['camera'], viewport });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  return { ctx, page, errors };
}

// bandingkan seluruh kanvas pratinjau (0,5x): mirror membalik semua slot
const sampleSlot = () => {
  const c = document.getElementById('strip-canvas');
  return c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
};

// ---------- 1. gerbang ketat ----------
{
  const { ctx, page, errors } = await newCtx();
  await page.goto(`http://127.0.0.1:${port}/studio.html`);
  await page.waitForTimeout(800);
  const before = await page.evaluate(() => ({
    studioHidden: document.getElementById('studio').classList.contains('hidden'),
    videoHasStream: Boolean(document.getElementById('video').srcObject),
  }));
  check('gerbang: studio tersembunyi sebelum izin', before.studioHidden, JSON.stringify(before));
  check('gerbang: video belum dapat stream sebelum klik', !before.videoHasStream);
  check('gerbang: tombol "Izinkan kamera" tampil', (await page.textContent('#gate-btn')).includes('Izinkan kamera'));

  await page.click('#gate-btn');
  await page.waitForFunction(() => !document.getElementById('studio').classList.contains('hidden'), null, { timeout: 20000 });
  check('gerbang: studio muncul setelah izin diberikan', true);
  check('bukti: templates.json memuat 7 template', (await page.$$('#template-grid button')).length === 7);

  // ---------- 2. sesi 3 foto (timer langsung) ----------
  await page.click('#timer-group button:first-child');
  await page.click('#shoot');
  await page.waitForFunction(() => document.getElementById('session-status').textContent.includes('Semua slot terisi'), null, {
    timeout: 40000,
  });
  const photoState = await page.evaluate(async () => {
    const mod = await import('/src/state.js');
    return mod.state.photos.map((p) => (p ? p.source : null));
  });
  check('sesi: 3 foto terisi', photoState.filter(Boolean).length === 3, JSON.stringify(photoState));
  check('sesi: ketiganya dari kamera', photoState.every((s) => s === 'camera'), JSON.stringify(photoState));
  check('sesi: shutter terbuka lagi', !(await page.isDisabled('#shoot')));

  // ---------- 3. mirror mengubah render (sampel di dalam slot) ----------
  const beforePixels = await page.evaluate(sampleSlot);
  await page.click('#mirror-toggle');
  await page.waitForTimeout(300);
  const afterPixels = await page.evaluate(sampleSlot);
  let diff = 0;
  for (let i = 0; i < beforePixels.length; i++) diff += Math.abs(beforePixels[i] - afterPixels[i]);
  check('mirror: toggle mengubah render di slot', diff > 100000, `total beda: ${diff}`);
  check('mirror: aria-checked=true', (await page.getAttribute('#mirror-toggle', 'aria-checked')) === 'true');

  // ---------- 4. PNG ----------
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('#download-png')]);
  const pngBuf = await (await import('node:fs/promises')).readFile(await dl.path());
  check('PNG terunduh, bukan 0 byte', pngBuf.length > 5000, `${pngBuf.length} bytes`);
  check('PNG signature benar', pngBuf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a');
  mkdirSync(resolve(root, 'tests/artifacts'), { recursive: true });
  writeFileSync(resolve(root, 'tests/artifacts/preview-mirror-on.png'), pngBuf);

  // ---------- 5. Photolive OFF: tombol GIF tidak tampil ----------
  check('photolive OFF: panel GIF tersembunyi', await page.evaluate(() => document.getElementById('gif-controls').classList.contains('hidden')));
  await page.click('#photolive-toggle');
  await page.waitForTimeout(200);
  check('photolive ON: panel GIF tampil', !(await page.evaluate(() => document.getElementById('gif-controls').classList.contains('hidden'))));
  check('photolive ON: aria-checked=true', (await page.getAttribute('#photolive-toggle', 'aria-checked')) === 'true');

  // ---------- 6. GIF dengan klip: jepret ulang 3 foto ----------
  await page.click('#again');
  await page.waitForTimeout(200);
  await page.click('#shoot');
  await page.waitForFunction(() => document.getElementById('session-status').textContent.includes('Semua slot terisi'), null, {
    timeout: 90000,
  });
  const clipLens = await page.evaluate(async () => {
    const mod = await import('/src/state.js');
    return mod.state.photos.map((p) => (p.clip ? p.clip.length : 0));
  });
  check('photolive: tiap foto punya klip', clipLens.filter((n) => n > 1).length >= 1, JSON.stringify(clipLens));

  await page.click('[data-gif-size="small"]');
  const [gifDl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('#download-gif')]);
  const gifBuf = await (await import('node:fs/promises')).readFile(await gifDl.path());
  check('GIF kecil terunduh', gifBuf.length > 1000, `${gifBuf.length} bytes`);
  check('GIF signature benar', gifBuf.subarray(0, 3).toString() === 'GIF');
  const { GIFDims } = await import('./gifinfo.mjs').catch(() => ({}));
  writeFileSync(resolve(root, 'tests/artifacts/photolive-small.gif'), gifBuf);
  console.log(`   GIF kecil: ${(gifBuf.length / 1024).toFixed(0)} KB`);

  await page.click('[data-gif-size="normal"]');
  const [gifDl2] = await Promise.all([page.waitForEvent('download', { timeout: 180000 }), page.click('#download-gif')]);
  const gifBuf2 = await (await import('node:fs/promises')).readFile(await gifDl2.path());
  check('GIF normal terunduh', gifBuf2.length > 1000, `${gifBuf2.length} bytes`);
  writeFileSync(resolve(root, 'tests/artifacts/photolive-normal.gif'), gifBuf2);
  console.log(`   GIF normal: ${(gifBuf2.length / 1024).toFixed(0)} KB`);

  check('console bersih (studio normal)', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- 7. map error kamera (stub getUserMedia) ----------
const errorCases = [
  ['NotAllowedError', 'Kamera diblokir'],
  ['NotFoundError', 'Kamera nggak ketemu'],
  ['NotReadableError', 'Kamera lagi dipakai'],
];
for (const [name, expected] of errorCases) {
  const { ctx, page } = await newCtx();
  await page.addInitScript((errName) => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('x', errName));
  }, name);
  await page.goto(`http://127.0.0.1:${port}/studio.html`);
  await page.click('#gate-btn');
  await page.waitForFunction(() => !document.getElementById('gate-error').classList.contains('hidden'), null, { timeout: 15000 });
  const title = await page.textContent('#gate-error-title');
  check(`error ${name} -> "${expected}"`, title.includes(expected), String(title));
  check(`error ${name}: studio tetap terkunci`, await page.evaluate(() => document.getElementById('studio').classList.contains('hidden')));
  await ctx.close();
}

// ---------- 8. gerbang ketat: bahkan tab galeri tak bisa dipakai tanpa izin ----------
{
  const { ctx, page } = await newCtx();
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('x', 'NotAllowedError'));
  });
  await page.goto(`http://127.0.0.1:${port}/studio.html`);
  await page.waitForTimeout(500);
  const canSeeGallery = await page.isVisible('#tab-gallery');
  check('gerbang: tab galeri tidak terlihat sebelum izin', !canSeeGallery);
  await ctx.close();
}

// ---------- 9. responsif ----------
for (const width of [360, 768, 1280]) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 } });
  const page = await ctx.newPage();
  for (const file of ['index.html', 'studio.html']) {
    await page.goto(`http://127.0.0.1:${port}/${file}`);
    await page.waitForTimeout(300);
    const over = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
    }));
    check(`${file} tanpa overflow horizontal di ${width}px`, over.scrollW <= over.clientW + 1, JSON.stringify(over));
  }
  await ctx.close();
}

await browser.close();
server.close();
console.log(failures ? `\n${failures} GAGAL` : '\nsemua tes LULUS');
process.exit(failures ? 1 : 0);
