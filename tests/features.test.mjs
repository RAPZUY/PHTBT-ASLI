// Test galeri, filter, stiker, keyboard, batas stiker, kontras.
import { chromium } from 'playwright';
import { serve } from './server.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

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

// ---------- galeri: file gambar valid masuk ke slot ----------
await page.click('[role="tab"][data-tab="gallery"]');
// bikin PNG 400x300 di halaman lalu kirim sebagai file
const pngBase64 = await page.evaluate(() => {
  const c = document.createElement('canvas');
  c.width = 400; c.height = 300;
  const x = c.getContext('2d');
  x.fillStyle = '#00a0ff'; x.fillRect(0, 0, 400, 300);
  x.fillStyle = '#ff0000'; x.fillRect(0, 0, 100, 300);
  return c.toDataURL('image/png').split(',')[1];
});
const fileChooserPromise = page.waitForEvent('filechooser');
await page.click('#gallery-slots button:first-child');
const chooser = await fileChooserPromise;
await chooser.setFiles({
  name: 'tes.png',
  mimeType: 'image/png',
  buffer: Buffer.from(pngBase64, 'base64'),
});
await page.waitForTimeout(500);
const g1 = await page.evaluate(async () => (await import('/src/state.js')).state.photos[0]);
check('galeri: slot 1 terisi gambar', Boolean(g1));
check('galeri: source = gallery', g1?.source === 'gallery', String(g1?.source));
check('galeri: gambar dari galeri tanpa klip', g1?.clip === null || g1?.clip === undefined);

// ---------- galeri: file bukan gambar ditolak dengan pesan ----------
await chooser.setFiles({ name: 'catatan.txt', mimeType: 'text/plain', buffer: Buffer.from('halo') });
await page.waitForTimeout(400);
// filechooser kedua tidak muncul karena click ulang diperlukan; pakai input langsung
const err = await page.evaluate(async () => {
  const { readGalleryImage } = await import('/src/capture.js');
  const f = new File(['halo'], 'catatan.txt', { type: 'text/plain' });
  try {
    await readGalleryImage(f);
    return 'no-error';
  } catch (e) {
    return e.code + '|' + e.message;
  }
});
check('galeri: file non-gambar ditolak', err.startsWith('type'), err);

const errHeic = await page.evaluate(async () => {
  const { readGalleryImage } = await import('/src/capture.js');
  const f = new File([new Uint8Array(10)], 'IMG_1234.HEIC', { type: 'image/heic' });
  try {
    await readGalleryImage(f);
    return 'no-error';
  } catch (e) {
    return e.code + '|' + e.message;
  }
});
check('galeri: HEIC dapat pesan khusus', errHeic.startsWith('heic'), errHeic);

const errSize = await page.evaluate(async () => {
  const { readGalleryImage } = await import('/src/capture.js');
  const f = new File([new Uint8Array(26 * 1024 * 1024)], 'besar.png', { type: 'image/png' });
  try {
    await readGalleryImage(f);
    return 'no-error';
  } catch (e) {
    return e.code;
  }
});
check('galeri: file > 25MB ditolak', errSize === 'size', errSize);

// ---------- filter: 8 filter, klik mengubah render ----------
const filterCount = await page.$$eval('#filter-group button', (n) => n.length);
check('filter: minimal 8 pilihan', filterCount >= 8, String(filterCount));
const filterNames = await page.$$eval('#filter-group button', (n) => n.map((b) => b.textContent.trim()));
check('filter: 8 nama sesuai spesifikasi', ['Normal', 'Hitam Putih', 'Noir', 'Vintage', 'Hangat', 'Dingin', 'Pudar', 'Vivid'].every((n) => filterNames.some((f) => f.includes(n))), JSON.stringify(filterNames));

await page.click('#gate-btn').catch(() => {});
const px = () => page.evaluate(() => {
  const c = document.getElementById('strip-canvas');
  const k = c.width / 600; // kanvas pratinjau = 0,5x
  return Array.from(c.getContext('2d').getImageData(Math.round(150 * k), Math.round(320 * k), Math.round(120 * k), Math.round(120 * k)).data.slice(0, 4000));
});
const before = await px();
await page.click('#filter-group button:nth-child(2)'); // Hitam Putih
await page.waitForTimeout(200);
const after = await px();
let diff = 0;
for (let i = 0; i < before.length; i += 4) if (before[i] !== after[i]) diff++;
check('filter: menerapkan perubahan nyata ke strip', diff > 100, `${diff} pixel beda`);
const grayOk = await page.evaluate(() => {
  const c = document.getElementById('strip-canvas');
  const k = c.width / 600;
  const d = c.getContext('2d').getImageData(Math.round(150 * k), Math.round(320 * k), Math.round(60 * k), Math.round(60 * k)).data;
  let maxSpread = 0;
  for (let i = 0; i < d.length; i += 4) maxSpread = Math.max(maxSpread, Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]));
  return maxSpread;
});
check('filter: Hitam Putih benar-benar abu (spread <= 6)', grayOk <= 6, `spread ${grayOk}`);

// ---------- stiker ----------
await page.click('#emoji-grid button:first-child');
await page.waitForTimeout(150);
let count = await page.evaluate(async () => (await import('/src/state.js')).state.stickers.length);
check('stiker: emoji pertama menambah 1 stiker', count === 1, String(count));
check('stiker: tools muncul', !(await page.evaluate(() => document.getElementById('sticker-tools').classList.contains('hidden'))));

// clamp: coba geser jauh keluar lalu pastikan tetap di dalam
const clamped = await page.evaluate(async () => {
  const m = await import('/src/state.js');
  const s = m.state.stickers[0];
  s.x = -50; s.y = 400;
  m.clampSticker(s, m.currentTemplate());
  return { x: s.x, y: s.y };
});
check('stiker: posisi dijepit ke dalam area strip', clamped.x >= 0 && clamped.x <= 100 && clamped.y <= 100, JSON.stringify(clamped));

// keyboard: fokus canvas, panah kanan menggeser
await page.evaluate(async () => {
  const m = await import('/src/state.js');
  m.state.stickers[0].x = 50;
  m.state.stickers[0].y = 50;
});
await page.focus('#strip-canvas');
const xBefore = await page.evaluate(async () => (await import('/src/state.js')).state.stickers[0].x);
await page.keyboard.press('ArrowRight');
const xAfter = await page.evaluate(async () => (await import('/src/state.js')).state.stickers[0].x);
check('keyboard: panah kanan menggeser stiker', xAfter > xBefore, `${xBefore} -> ${xAfter}`);
const sizeBefore = await page.evaluate(async () => (await import('/src/state.js')).state.stickers[0].size);
await page.keyboard.press('+');
const sizeAfter = await page.evaluate(async () => (await import('/src/state.js')).state.stickers[0].size);
check('keyboard: "+" memperbesar stiker', sizeAfter > sizeBefore, `${sizeBefore} -> ${sizeAfter}`);
await page.keyboard.press('Delete');
count = await page.evaluate(async () => (await import('/src/state.js')).state.stickers.length);
check('keyboard: Delete menghapus stiker', count === 0, String(count));

// batas 30
const limit = await page.evaluate(async () => {
  const m = await import('/src/state.js');
  const { createSticker, canAdd } = await import('/src/stickers.js');
  const tpl = m.currentTemplate();
  m.state.stickers = [];
  for (let i = 0; i < 30; i++) m.state.stickers.push(createSticker('🎉', tpl));
  return { len: m.state.stickers.length, allowed: canAdd(m.state.stickers), max: m.MAX_STICKERS };
});
check('stiker: batas 30 ditegakkan (canAdd false di 30)', limit.len === 30 && !limit.allowed && limit.max === 30, JSON.stringify(limit));

// stiker ikut tergambar di canvas
const stickerPainted = await page.evaluate(async () => {
  const m = await import('/src/state.js');
  m.state.stickers = [];
  const { createSticker } = await import('/src/stickers.js');
  const s = createSticker('🎉', m.currentTemplate());
  s.x = 50; s.y = 50; s.size = 200;
  m.state.stickers.push(s);
  m.emit('test');
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // draw dijadwalkan per frame
  const c = document.getElementById('strip-canvas');
  const k = c.width / 600;
  const d = c.getContext('2d').getImageData(Math.round(280 * k), Math.round(880 * k), Math.round(60 * k), Math.round(60 * k)).data;
  let colored = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 20) colored++;
  return colored;
});
check('stiker: tergambar di canvas hasil (pixel tidak kosong)', stickerPainted > 10, `${stickerPainted} pixel`);

// drag via pointer events
const dragResult = await page.evaluate(async () => {
  const c = document.getElementById('strip-canvas');
  const rect = c.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const send = (type, cx, cy) =>
    c.dispatchEvent(
      new PointerEvent(type, { bubbles: true, pointerId: 7, clientX: cx, clientY: cy, pointerType: 'touch' }),
    );
  const m = await import('/src/state.js');
  const bx = m.state.stickers[0].x;
  const by = m.state.stickers[0].y;
  send('pointerdown', x, y);
  send('pointermove', x + 80, y + 120);
  send('pointerup', x + 80, y + 120);
  return { before: { x: bx, y: by }, after: { x: m.state.stickers[0].x, y: m.state.stickers[0].y } };
});
check('stiker: drag pointer mengubah posisi', dragResult.before.x !== dragResult.after.x || dragResult.before.y !== dragResult.after.y, JSON.stringify(dragResult));
const dragClamped = await page.evaluate(async () => (await import('/src/state.js')).state.stickers[0]);
check('stiker: posisi hasil drag tetap dalam strip', dragClamped.x > 0 && dragClamped.x < 100 && dragClamped.y > 0 && dragClamped.y < 100, JSON.stringify(dragClamped));

// EXIF orientation: JPEG rotasi 90 dari Pillow harus tampil terpotong (ter-orientasi)
await page.evaluate(async () => {
  const m = await import('/src/state.js');
  m.state.photos = [null, null, null];
});
const fileChooserExif = page.waitForEvent('filechooser');
await page.click('#gallery-slots button:first-child');
const chooserExif = await fileChooserExif;
await chooserExif.setFiles(resolve(root, 'tests/artifacts/exif-rot90.jpg'));
await page.waitForTimeout(400);
const exifState = await page.evaluate(async () => {
  const m = await import('/src/state.js');
  const img = m.state.photos[0]?.image;
  return { w: img?.width, h: img?.height, filled: m.state.photos.filter(Boolean).length };
});
check('galeri: EXIF orientation 6 dibaca (bitmap 100x200, bukan 200x100)', exifState.filled === 1 && exifState.w === 100 && exifState.h === 200, JSON.stringify(exifState));

check('console bersih (galeri/filter/stiker)', errors.length === 0, errors.join(' | '));
await ctx.close();
await browser.close();
server.close();
console.log(failures ? `\n${failures} GAGAL` : '\nsemua tes LULUS');
process.exit(failures ? 1 : 0);
