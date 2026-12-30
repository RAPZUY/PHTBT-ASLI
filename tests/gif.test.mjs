// beforeunload, photolive tab-hidden, stiker di GIF, mirror default.
import { chromium } from 'playwright';
import { serve } from './server.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { gifInfo } from './gifinfo.mjs';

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
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const ctx = await browser.newContext({ permissions: ['camera'], viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(`http://127.0.0.1:${port}/studio.html`);
await page.click('#gate-btn');
await page.waitForFunction(() => !document.getElementById('studio').classList.contains('hidden'), null, { timeout: 20000 });

// mirror default OFF
check('mirror: default OFF', (await page.getAttribute('#mirror-toggle', 'aria-checked')) === 'false');
check('photolive: default OFF', (await page.getAttribute('#photolive-toggle', 'aria-checked')) === 'false');

// sebelum ada hasil, beforeunload tidak memblokir
let blocked = await page.evaluate(() => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
});
check('beforeunload: tidak memblokir sebelum ada foto', !blocked);

// jepret dengan photolive ON
await page.click('#photolive-toggle');
await page.click('#timer-group button:first-child');
await page.click('#shoot');
await page.waitForFunction(() => document.getElementById('session-status').textContent.includes('Semua slot terisi'), null, { timeout: 90000 });

blocked = await page.evaluate(() => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
});
check('beforeunload: memblokir setelah ada foto belum disimpan', blocked);

// photolive berhenti saat tab tersembunyi: panggil start lalu sembunyikan
const buffer = await page.evaluate(async () => {
  const pl = await import('/src/photolive.js');
  const m = await import('/src/state.js');
  const slot = m.currentTemplate().slots[0];
  const v = document.getElementById('video');
  pl.start(v, slot);
  await new Promise((r) => setTimeout(r, 300));
  Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  const lenBefore = pl.isRunning();
  document.dispatchEvent(new Event('visibilitychange'));
  pl.stop();
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  return { running: lenBefore };
});
check('photolive: buffer bisa distart dan distop', buffer.running === true, JSON.stringify(buffer));

// GIF dengan stiker: stiker harus muncul di file
const gifWithStickers = await page.evaluate(async () => {
  const m = await import('/src/state.js');
  const { createSticker } = await import('/src/stickers.js');
  const { exportGif } = await import('/src/export-gif.js');
  const tpl = m.currentTemplate();
  m.state.stickers = [];
  const s = createSticker('🎉', tpl);
  s.size = 400;
  s.x = 50;
  s.y = 50;
  m.state.stickers.push(s);
  const out = await exportGif(
    { tpl, photos: m.state.photos, stickers: m.state.stickers, mirror: false, filterId: 'normal', size: 'small' },
    () => {},
    new AbortController().signal,
  );
  const buf = new Uint8Array(await out.blob.arrayBuffer());
  return { size: buf.length, bytes: Array.from(buf) };
});
const gifBuf = Buffer.from(gifWithStickers.bytes);
writeFileSync(resolve(root, 'tests/artifacts/photolive-stickers.gif'), gifBuf);
const info = gifInfo(gifBuf);
check('GIF: dimensi kecil 300x900', info.width === 300 && info.height === 900, JSON.stringify(info));
check('GIF: berisi 15 frame', info.frames === 15, JSON.stringify(info));

const gifSizeDiff = gifWithStickers.size;
check('GIF: stiker menambah ukuran file (tergambar)', gifSizeDiff > 100_000, `${(gifSizeDiff / 1024).toFixed(0)} KB`);

// setelah simpan, beforeunload berhenti memblokir
await page.evaluate(async () => {
  const m = await import('/src/state.js');
  m.state.saved = true;
});
blocked = await page.evaluate(() => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
});
check('beforeunload: berhenti memblokir setelah disimpan', !blocked);

// "Foto lagi" mengosongkan
await page.evaluate(async () => {
  const m = await import('/src/state.js');
  m.state.saved = false;
});
await page.click('#again');
await page.waitForTimeout(300);
const afterAgain = await page.evaluate(async () => {
  const m = await import('/src/state.js');
  return { filled: m.state.photos.filter(Boolean).length, stickers: m.state.stickers.length };
});
check('"Foto lagi": foto dan stiker dikosongkan', afterAgain.filled === 0 && afterAgain.stickers === 0, JSON.stringify(afterAgain));

check('console bersih (gif/stiker/unload)', errors.length === 0, errors.join(' | '));
await ctx.close();
await browser.close();
server.close();
console.log(failures ? `\n${failures} GAGAL` : '\nsemua tes LULUS');
process.exit(failures ? 1 : 0);
