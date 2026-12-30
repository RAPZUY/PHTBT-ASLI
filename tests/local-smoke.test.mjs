// Tes lokal cepat: halaman + studio terbuka, tidak ada error console / aset hilang.
import { chromium } from 'playwright';
import { serve } from './server.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { server, port } = await serve(root);
const browser = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});

let failures = 0;
const check = (name, cond, extra = '') => {
  if (cond) console.log(`[LULUS] ${name}`);
  else {
    failures++;
    console.log(`[GAGAL] ${name} ${extra}`);
  }
};

for (const page of ['/index.html', '/studio.html']) {
  const ctx = await browser.newContext({ permissions: ['camera'], viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const errors = [];
  const bad = [];
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  p.on('response', (r) => r.status() >= 400 && !r.url().includes('favicon') && bad.push(`${r.status()} ${r.url()}`));
  await p.goto(`http://127.0.0.1:${port}${page}`, { waitUntil: 'networkidle' });
  check(`${page}: terbuka tanpa aset hilang`, bad.length === 0, bad.join(' | '));
  check(`${page}: console bersih`, errors.length === 0, errors.join(' | '));
  if (page === '/studio.html') {
    await p.click('#gate-btn');
    await p.waitForFunction(() => !document.getElementById('studio').classList.contains('hidden'), null, { timeout: 15000 });
    const running = await p.evaluate(async () => {
      const s = await import('/src/state.js');
      return typeof s.set === 'function';
    });
    check('/studio.html: aplikasi jalan (state module siap)', running);
  }
  await ctx.close();
}

await browser.close();
server.close();
process.exit(failures ? 1 : 0);
