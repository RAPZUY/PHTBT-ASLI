// Pastikan tautan lama (studio.html / index.html) tetap sampai ke halaman yang benar.
import { chromium } from 'playwright';

const url = process.argv[2];
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
let failures = 0;
const check = (n, c, e = '') => {
  console.log(`${c ? '[LULUS]' : '[GAGAL]'} ${n} ${c ? '' : e}`);
  if (!c) failures++;
};

for (const [path, want] of [
  ['/studio.html', 'studio'],
  ['/index.html', 'landing'],
  ['/studio', 'studio'],
  ['/', 'landing'],
]) {
  const ctx = await browser.newContext({ permissions: ['camera'], viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const r = await page.goto(`${url}${path}`, { waitUntil: 'networkidle' });
  const info = await page.evaluate(() => ({
    title: document.title,
    path: location.pathname,
    hasStudio: Boolean(document.getElementById('studio')),
    hasHero: Boolean(document.querySelector('h1')),
  }));
  const ok = want === 'studio' ? info.hasStudio : info.hasHero;
  check(`${path} => ${info.path} (${r.status()}) tampil ${want}`, r.status() === 200 && ok, JSON.stringify(info));
  await ctx.close();
}

await browser.close();
process.exit(failures ? 1 : 0);
