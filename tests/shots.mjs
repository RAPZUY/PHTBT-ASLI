import { chromium } from 'playwright';
import { serve } from './server.mjs';
import { mkdirSync } from 'node:fs';

mkdirSync('tests/artifacts', { recursive: true });
const { server, port } = await serve('.');
const browser = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});

const shots = [
  ['landing-desktop', 'index.html', 1280, 900, false],
  ['landing-mobile', 'index.html', 390, 844, true],
  ['studio-desktop', 'studio.html', 1280, 900, false],
  ['studio-mobile', 'studio.html', 390, 844, true],
];

for (const [name, file, w, h, mobile] of shots) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    permissions: ['camera'],
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${port}/${file}`);
  if (file === 'studio.html') {
    await page.click('#gate-btn');
    await page.waitForFunction(() => !document.getElementById('studio').classList.contains('hidden'), null, { timeout: 20000 });
    await page.waitForTimeout(700);
  } else {
    await page.waitForTimeout(600);
  }
  await page.screenshot({ path: `tests/artifacts/${name}.png`, fullPage: file === 'index.html' });
  console.log('shot', name);
  await ctx.close();
}
await browser.close();
server.close();
