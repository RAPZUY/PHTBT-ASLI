// Test ganti template (slot landscape), retake satu slot, tab galeri.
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

// ganti ke polaroid
await page.click('#template-grid [data-tpl-id="dev-polaroid"]');
await page.waitForTimeout(500);
const tplState = await page.evaluate(async () => {
  const m = await import('/src/state.js');
  return { id: m.state.templateId, slots: m.currentTemplate().slots, photos: m.state.photos.length };
});
check('template: polaroid terpilih', tplState.id === 'dev-polaroid', tplState.id);
check('template: slot polaroid landscape 370x238', tplState.slots[0].w === 370 && tplState.slots[0].h === 238, JSON.stringify(tplState.slots[0]));
check('template: photos tetap 3 entri', tplState.photos === 3, String(tplState.photos));

// jepret semua
await page.click('#timer-group button:first-child');
await page.click('#shoot');
await page.waitForFunction(() => document.getElementById('session-status').textContent.includes('Semua slot terisi'), null, { timeout: 40000 });
check('sesi polaroid: 3 foto terisi', true);

// retake slot 2 harus tersedia
const retakeButtons = await page.$$eval('#slot-row [data-retake]', (n) => n.map((b) => b.disabled));
check('retake: tiga tombol slot tersedia (tidak disabled)', retakeButtons.length === 3 && retakeButtons.every((d) => !d), JSON.stringify(retakeButtons));

const before = await page.evaluate(async () => (await import('/src/state.js')).state.photos[1].image);
await page.click('#slot-row [data-retake="1"]');
await page.waitForFunction(() => document.getElementById('session-status').textContent.includes('Semua slot terisi'), null, { timeout: 40000 });
const after = await page.evaluate(async () => {
  const m = await import('/src/state.js');
  return { n: m.state.photos.filter(Boolean).length, source: m.state.photos[1].source };
});
check('retake: slot 2 tetap terisi setelah ulang', after.n === 3 && after.source === 'camera', JSON.stringify(after));

// slot terisi sampai tepi (landscape)
const corners = await page.evaluate(async () => {
  const m = await import('/src/state.js');
  const slot = m.currentTemplate().slots[1];
  const c = document.getElementById('strip-canvas');
  const d = c.getContext('2d');
  const k = c.width / m.currentTemplate().width;
  const p = (x, y) => Array.from(d.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data);
  return [
    p(slot.x + 2, slot.y + 2),
    p(slot.x + slot.w - 4, slot.y + 2),
    p(slot.x + 2, slot.y + slot.h - 4),
    p(slot.x + slot.w - 4, slot.y + slot.h - 4),
  ];
});
check('cover landscape: 4 sudut slot terisi', corners.every((p) => p[3] === 255), JSON.stringify(corners));

// ganti template saat sudah ada foto -> foto MENTAH tetap dipakai, hanya crop menyesuaikan
await page.click('#template-grid [data-tpl-id="dev-film"]');
await page.waitForTimeout(400);
const kept = await page.evaluate(async () => {
  const m = await import('/src/state.js');
  const tpl = m.currentTemplate();
  const c = document.getElementById('strip-canvas');
  const d = c.getContext('2d');
  const k = c.width / tpl.width;
  const slot = tpl.slots[0];
  const p = d.getImageData(Math.round((slot.x + 2) * k), Math.round((slot.y + 2) * k), 1, 1).data;
  return { filled: m.state.photos.filter(Boolean).length, cornerAlpha: p[3], id: m.state.templateId };
});
check('ganti template: foto mentah tetap dipakai', kept.filled === 3, JSON.stringify(kept));
check('ganti template: slot baru terisi ulang (cover)', kept.cornerAlpha === 255, JSON.stringify(kept));

// tombol "Ganti strip" mengosongkan foto
await page.click('#change-strip');
await page.waitForTimeout(300);
const cleared = await page.evaluate(async () => (await import('/src/state.js')).state.photos.filter(Boolean).length);
check('tombol "Ganti strip": foto dikosongkan', cleared === 0, String(cleared));

// batal sesi: timer 5 detik lalu tekan batal
await page.click('#timer-group button:nth-child(3)'); // 5 detik
await page.click('#shoot');
await page.click('#cancel-session');
await page.waitForTimeout(300);
const cancelled = await page.evaluate(async () => {
  const m = await import('/src/state.js');
  return { filled: m.state.photos.filter(Boolean).length, shootDisabled: document.getElementById('shoot').disabled };
});
check('batal: sesi berhenti tanpa foto baru', cancelled.filled === 0, JSON.stringify(cancelled));
check('batal: tombol jepret aktif lagi', !cancelled.shootDisabled);

// countdown benar-benar menunggu (timer 3 detik -> minimal 2.5s)
await page.click('#timer-group button:nth-child(2)'); // 3 detik
const t0 = Date.now();
await page.click('#shoot');
await page.waitForFunction(() => !document.getElementById('countdown').classList.contains('hidden'), null, { timeout: 3000 });
const seen = await page.textContent('#countdown span');
await page.waitForFunction(() => document.getElementById('session-status').textContent.includes('Foto 1 dari 3 tersimpan'), null, { timeout: 20000 });
const elapsed = Date.now() - t0;
check('countdown: angka pertama = 3', seen.trim() === '3', seen);
check('countdown: benar-benar menunggu >= 2,5 detik', elapsed >= 2500, `${elapsed} ms`);

// timer custom di atas 15 dipotong
await page.fill('#timer-custom', '25');
await page.waitForTimeout(150);
const clampedTimer = await page.evaluate(async () => (await import('/src/state.js')).state.timer);
check('timer: nilai > 15 dipotong jadi 15', clampedTimer === 15, String(clampedTimer));
check('timer: peringatan tampil', !(await page.evaluate(() => document.getElementById('timer-warning').classList.contains('hidden'))));

check('console bersih (template/retake)', errors.length === 0, errors.join(' | '));
await ctx.close();
await browser.close();
server.close();
console.log(failures ? `\n${failures} GAGAL` : '\nsemua tes LULUS');
process.exit(failures ? 1 : 0);
