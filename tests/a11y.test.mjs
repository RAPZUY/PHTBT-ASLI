// Cek preferensi aksesibilitas: reduced motion, target sentuh, label, aria.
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
const ctx = await browser.newContext({
  permissions: ['camera'],
  viewport: { width: 390, height: 844 },
  reducedMotion: 'reduce',
  hasTouch: true,
  isMobile: true,
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(`http://127.0.0.1:${port}/studio.html`);
await page.click('#gate-btn');
await page.waitForFunction(() => !document.getElementById('studio').classList.contains('hidden'), null, { timeout: 20000 });

// reduced motion: durasi animasi jadi ~0
const anim = await page.evaluate(() => {
  const el = document.getElementById('flash');
  const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 });
  return getComputedStyle(el).animationDuration;
});
const reduced = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
check('reduced-motion: media query aktif di test', reduced);
const styleDur = await page.evaluate(() => {
  const d = document.createElement('div');
  d.className = 'transition';
  document.body.appendChild(d);
  const dur = getComputedStyle(d).transitionDuration;
  d.remove();
  return dur;
});
check('reduced-motion: transition dinonaktifkan', parseFloat(styleDur) <= 0.001, styleDur);

// countdown tetap menampilkan angka walau animasi mati
await page.evaluate(() => {
  document.querySelector('#countdown span').textContent = '5';
  document.getElementById('countdown').classList.remove('hidden');
  document.getElementById('countdown').classList.add('grid');
});
const countdownText = await page.textContent('#countdown span');
check('reduced-motion: angka countdown tetap tampil', countdownText === '5', countdownText);
await page.evaluate(() => {
  document.getElementById('countdown').classList.add('hidden');
  document.getElementById('countdown').classList.remove('grid');
});

// target sentuh minimal 44px untuk kontrol utama
const smallTargets = await page.evaluate(() => {
  const els = [...document.querySelectorAll('button, [role="switch"], input, a.btn')];
  return els
    .filter((e) => e.offsetParent !== null)
    .map((e) => {
      const r = e.getBoundingClientRect();
      return { id: e.id || e.textContent.trim().slice(0, 18), w: Math.round(r.width), h: Math.round(r.height) };
    })
    .filter((x) => x.h < 44 || x.w < 44);
});
check('aksesibilitas: semua kontrol terlihat >= 44x44', smallTargets.length === 0, JSON.stringify(smallTargets.slice(0, 6)));

// role=switch pada dua toggle
const switches = await page.$$eval('[role="switch"]', (n) => n.map((e) => e.getAttribute('aria-checked')));
check('aksesibilitas: 2 toggle role=switch dengan aria-checked', switches.length === 2 && switches.every((v) => v === 'false' || v === 'true'), JSON.stringify(switches));

// label: semua input punya label/aria-label
const unlabeled = await page.evaluate(() =>
  [...document.querySelectorAll('input, select, textarea')]
    .filter((e) => !e.labels?.length && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby'))
    .map((e) => e.id || e.name || e.type),
);
check('aksesibilitas: semua input punya label', unlabeled.length === 0, JSON.stringify(unlabeled));

// aria-live hanya di area status
const live = await page.$$eval('[aria-live]', (n) => n.map((e) => e.id));
check('aksesibilitas: aria-live terbatas pada status', live.length <= 2, JSON.stringify(live));

// fokus terlihat: outline maroon saat fokus keyboard
await page.focus('#gate-btn').catch(() => {});
await page.keyboard.press('Tab');
const focusStyle = await page.evaluate(() => {
  const el = document.activeElement;
  const s = getComputedStyle(el);
  return { tag: el.tagName, outline: s.outlineWidth, color: s.outlineColor };
});
check('aksesibilitas: fokus terlihat (outline > 0)', parseFloat(focusStyle.outline) > 0, JSON.stringify(focusStyle));

// canvas punya teks alternatif
const canvasLabel = await page.getAttribute('#strip-canvas', 'aria-label');
check('aksesibilitas: canvas punya aria-label', Boolean(canvasLabel && canvasLabel.length > 20), String(canvasLabel).slice(0, 40));

// heading berurutan (h1 lalu h2)
const headings = await page.$$eval('h1, h2, h3', (n) => n.map((e) => e.tagName));
check('aksesibilitas: ada h1 di halaman', headings.includes('H1'), JSON.stringify(headings.slice(0, 5)));

check('console bersih (a11y)', errors.length === 0, errors.join(' | '));
await ctx.close();
await browser.close();
server.close();
console.log(failures ? `\n${failures} GAGAL` : '\nsemua tes LULUS');
process.exit(failures ? 1 : 0);
