// Verifikasi URL Vercel yang benar-benar live (bukan server lokal).
// Cek: HTTP 200, header, kamera (fake device), mirror, filter, console bersih.
import { chromium } from 'playwright';

const url = process.argv[2];
if (!url) {
  console.error('pakai: node tests/verify-live.mjs <url>');
  process.exit(2);
}

let failures = 0;
const check = (name, cond, extra = '') => {
  if (cond) console.log(`[LULUS] ${name}`);
  else {
    failures++;
    console.log(`[GAGAL] ${name} ${extra}`);
  }
};

const browser = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});

// ---- 1. HTTP dasar & header
{
  const r = await fetch(`${url}/studio`);
  check('/studio mengembalikan 200', r.status === 200, String(r.status));
  const ct = r.headers.get('content-type') || '';
  check('/studio disajikan sebagai HTML', ct.includes('text/html'), ct);
  const body = await r.text();
  check('/studio berisi HTML kita (bukan halaman login)', body.includes('PHTBT') && body.includes('id="studio"'), `len=${body.length}`);
  check('/studio tidak memuat halaman login Vercel', !body.includes('Login - Vercel') && !body.includes('Protected Deployment'));

  const pp = r.headers.get('permissions-policy') || '';
  check('header Permissions-Policy mengizinkan kamera untuk diri sendiri', /camera=\(self\)/.test(pp), pp);
  check('header X-Content-Type-Options: nosniff', (r.headers.get('x-content-type-options') || '') === 'nosniff');
  check('header Referrer-Policy ketat', (r.headers.get('referrer-policy') || '') === 'strict-origin-when-cross-origin');

  const home = await fetch(`${url}/`);
  check('/ mengembalikan 200', home.status === 200, String(home.status));
  check('/ adalah halaman PHTBT', (await home.text()).includes('PHTBT'));
  check('akses lewat HTTPS', new URL(url).protocol === 'https:');
}

// ---- 2. aset yang dipakai aplikasi
for (const p of ['/css/app.css', '/css/fonts.css', '/src/ui/studio.js', '/src/render.js', '/src/state.js', '/templates.json', '/asset/dev-templates/dev-film.png', '/asset/dev-templates/dev-polaroid.png']) {
  const r = await fetch(`${url}${p}`);
  check(`aset ${p} => 200`, r.status === 200, String(r.status));
}
{
  const r = await fetch(`${url}/asset/photo-strip/template%202.jpg`);
  check('aset berisiko photo-strip TIDAK ikut ter-deploy', r.status === 404, String(r.status));
}

// ---- 3. aplikasi jalan di browser nyata
{
  const ctx = await browser.newContext({ permissions: ['camera'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errors = [];
  const bad = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().includes('/favicon')) bad.push(`${r.status()} ${r.url()}`);
  });

  await page.goto(`${url}/studio`, { waitUntil: 'networkidle' });
  check('studio: tidak ada aset 404 setelah halaman dimuat', bad.length === 0, bad.join(' | '));

  await page.click('#gate-btn');
  const opened = await page
    .waitForFunction(() => !document.getElementById('studio').classList.contains('hidden'), null, { timeout: 20000 })
    .then(() => true)
    .catch(() => false);
  check('studio: kamera terbuka setelah izin diberikan', opened);

  const video = await page.evaluate(() => {
    const v = document.getElementById('video');
    return { w: v.videoWidth, h: v.videoHeight, playing: !v.paused };
  });
  check('studio: video kamera benar-benar mengalir', video.w > 0 && video.h > 0, JSON.stringify(video));

  // mirror + filter lewat state (bukan fitur baru, cuma pastikan jalan di produksi)
  const applied = await page.evaluate(async () => {
    const s = await import('/src/state.js');
    s.set({ mirror: true, filterId: 'bw' }, 'verify-live');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { mirror: s.state.mirror, filterId: s.state.filterId };
  });
  check('studio: mirror + filter bisa diubah', applied.mirror === true && applied.filterId === 'bw', JSON.stringify(applied));

  const canvasDrawn = await page.evaluate(() => {
    const c = document.getElementById('strip-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let alpha = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 10) alpha++;
    return { w: c.width, h: c.height, alpha };
  });
  check('studio: pratinjau strip tergambar', canvasDrawn.alpha > 1000, JSON.stringify(canvasDrawn));

  check('studio: console bersih', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
console.log(failures ? `\n${failures} GAGAL` : '\nSEMUA CEK LIVE LULUS');
process.exit(failures ? 1 : 0);
