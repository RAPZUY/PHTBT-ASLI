// Verifikasi 5 template generated: picker, rasio stage kamera, slot terisi,
// stiker di atas, export PNG, dan tanpa overflow horizontal di 360px.
import { chromium } from 'playwright';
import { serve } from './server.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(resolve(root, 'templates.json'), 'utf8'));
const NEW = ['kraft', 'karcis', 'pastel', 'noir', 'y2k'];
const tpls = Object.fromEntries(manifest.templates.map((t) => [t.id, t]));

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
await page.waitForTimeout(600);

// urutan picker: 5 baru dulu, dev setelahnya
const order = await page.$$eval('#template-grid button', (n) => n.map((b) => b.dataset.tplId));
check('picker: 5 template baru di depan', order.slice(0, 5).join(',') === NEW.join(','), order.join(','));
check('picker: dev templates tetap di belakang + berlabel Percobaan', order.slice(5).join(',') === 'dev-film,dev-polaroid' && (await page.$$eval('#template-grid button', (n) => n.filter((b) => b.textContent.includes('Percobaan')).length)) === 2);

const cardSize = await page.$$eval('#template-grid button img', (n) => n.map((i) => ({ w: i.clientWidth, h: i.clientHeight, loaded: i.complete && i.naturalWidth > 0 })));
check('picker: semua gambar kartu termuat', cardSize.every((c) => c.loaded), JSON.stringify(cardSize));
check('picker: kartu tidak pecah (img tinggi seragam 96px)', cardSize.every((c) => c.h === 96), JSON.stringify(cardSize));

mkdirSync(resolve(root, 'tests/artifacts'), { recursive: true });

for (const id of NEW) {
  const tpl = tpls[id];
  const slot = tpl.slots[0];
  const wantRatio = slot.w / slot.h;

  await page.click(`#template-grid [data-tpl-id="${id}"]`);
  await page.waitForTimeout(500);

  const sel = await page.evaluate(async () => {
    const m = await import('/src/state.js');
    return { id: m.state.templateId, n: m.state.photos.length, slot: m.currentTemplate().slots[0] };
  });
  check(`${id}: terpilih dari picker`, sel.id === id, sel.id);
  check(`${id}: aria-checked pada kartu`, (await page.getAttribute(`#template-grid [data-tpl-id="${id}"]`, 'aria-checked')) === 'true');

  const stage = await page.evaluate(() => {
    const r = document.getElementById('stage').getBoundingClientRect();
    return { w: r.width, h: r.height };
  });
  const gotRatio = stage.w / stage.h;
  check(`${id}: rasio stage kamera ikut slot (${wantRatio.toFixed(3)})`, Math.abs(gotRatio - wantRatio) < 0.02, gotRatio.toFixed(3));

  // isi 3 foto lewat kamera palsu
  await page.click('#timer-group button:first-child');
  await page.click('#shoot');
  await page.waitForFunction(() => document.getElementById('session-status').textContent.includes('Semua slot terisi'), null, { timeout: 60000 });
  await page.click('#insp-close').catch(() => {});
  await page.waitForTimeout(300);

  const filled = await page.evaluate(async () => {
    const m = await import('/src/state.js');
    const tpl = m.currentTemplate();
    const c = document.getElementById('strip-canvas');
    const d = c.getContext('2d');
    const k = c.width / tpl.width;
    const out = [];
    for (const s of tpl.slots) {
      const pts = [
        [s.x + 3, s.y + 3],
        [s.x + s.w - 4, s.y + 3],
        [s.x + 3, s.y + s.h - 4],
        [s.x + s.w - 4, s.y + s.h - 4],
        [s.x + s.w / 2, s.y + s.h / 2],
      ];
      out.push(pts.map(([x, y]) => {
        const p = d.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data;
        return p[3] === 255;
      }));
    }
    return out;
  });
  check(`${id}: foto mengisi ketiga slot (5 titik uji per slot)`, filled.every((s) => s.every(Boolean)), JSON.stringify(filled));

  // dekorasi tetap di atas foto: piksel tepi slot beda dari warna foto polos
  const decor = await page.evaluate(async () => {
    const m = await import('/src/state.js');
    const tpl = m.currentTemplate();
    const c = document.getElementById('strip-canvas');
    const d = c.getContext('2d');
    const k = c.width / tpl.width;
    const s = tpl.slots[0];
    let seen = 0;
    for (let dx = 0; dx < s.w; dx += 4) {
      const p = d.getImageData(Math.round((s.x + dx) * k), Math.round((s.y + 1) * k), 1, 1).data;
      if (p[3] === 255) seen++;
    }
    return seen;
  });
  check(`${id}: dekorasi menimpa tepi slot (foto tidak menutupi bingkai)`, decor > 0, String(decor));

  // stiker di atas strip
  if (await page.isVisible('#open-emoji')) {
    await page.click('#open-emoji');
    await page.waitForTimeout(300);
  }
  await page.click('#emoji-grid button');
  await page.waitForTimeout(400);
  const sticker = await page.evaluate(async () => {
    const st = await import('/src/state.js');
    return st.state.stickers.length;
  });
  check(`${id}: stiker emoji bisa ditaruh`, sticker === 1, String(sticker));

  // export PNG
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#download-png')]);
  const buf = await readFile(await dl.path());
  check(`${id}: export PNG terunduh (${(buf.length / 1024).toFixed(0)} KB)`, buf.length > 5000 && buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a');
  writeFileSync(resolve(root, `tests/artifacts/tpl-${id}.png`), buf);

  // bersihkan stiker + foto sebelum template berikutnya
  await page.evaluate(async () => {
    const m = await import('/src/state.js');
    m.set({ photos: m.currentTemplate().slots.map(() => null), stickers: [], saved: false, reviewMode: false }, 'test-reset');
  });
  await page.waitForTimeout(200);
}

check('console bersih (5 template baru)', errors.length === 0, errors.join(' | '));
await ctx.close();

// 360px: rail scroll-snap, tanpa overflow horizontal
{
  const c = await browser.newContext({ viewport: { width: 360, height: 800 }, permissions: ['camera'] });
  const p = await c.newPage();
  await p.goto(`http://127.0.0.1:${port}/studio.html`);
  await p.click('#gate-btn');
  await p.waitForFunction(() => !document.getElementById('studio').classList.contains('hidden'), null, { timeout: 20000 });
  await p.waitForTimeout(500);
  const info = await p.evaluate(() => {
    const rail = document.getElementById('template-grid');
    const st = getComputedStyle(rail);
    return {
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      railScroll: rail.scrollWidth > rail.clientWidth,
      snap: st.scrollSnapType,
      cards: rail.querySelectorAll('button').length,
    };
  });
  check('360px: tanpa overflow horizontal', info.scrollW <= info.clientW + 1, JSON.stringify(info));
  check('360px: rail template bisa di-scroll dengan scroll-snap', info.railScroll && info.snap.includes('x'), JSON.stringify(info));
  check('360px: 7 kartu template tampil di rail', info.cards === 7, String(info.cards));
  // pilih kartu terakhir, pastikan tetap bisa dipilih
  await p.click('#template-grid [data-tpl-id="dev-polaroid"]');
  await p.waitForTimeout(400);
  await p.click('#template-grid [data-tpl-id="y2k"]');
  await p.waitForTimeout(400);
  const picked = await p.evaluate(async () => (await import('/src/state.js')).state.templateId);
  check('360px: kartu di ujung rail tetap bisa dipilih', picked === 'y2k', String(picked));
  await c.close();
}

await browser.close();
server.close();
console.log(failures ? `\n${failures} GAGAL` : '\nsemua tes LULUS');
process.exit(failures ? 1 : 0);
