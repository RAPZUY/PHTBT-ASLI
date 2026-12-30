// Bukti case-sensitivity: Windows tidak peka huruf besar-kecil, Linux/Vercel peka.
// Jadi server tes ini menolak (404) kalau nama file di disk beda huruf dengan yang diminta.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// cocokkan tiap segmen path dengan entri direktori yang PERSIS sama hurufnya
async function exactResolve(rel) {
  let cur = root;
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue;
    const entries = await readdir(cur, { withFileTypes: true });
    const hit = entries.find((e) => e.name === seg);
    if (!hit) {
      const near = entries.find((e) => e.name.toLowerCase() === seg.toLowerCase());
      return { path: null, near: near ? `${cur}${sep}${near.name}` : null };
    }
    cur = join(cur, hit.name);
  }
  return { path: cur, near: null };
}

const problems = [];
const server = createServer(async (req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  const rel = (url === '/' ? '/index.html' : url).replace(/^\/+/, '');
  // Windows: readFile peka? TIDAK. Jadi cocokkan nama per segmen dengan daftar folder
  // (persis seperti Linux/Vercel) supaya beda huruf ketahuan sebagai 404.
  const { path, near } = await exactResolve(rel);
  if (!path) {
    if (near) problems.push(`BEDA HURUF: diminta "/${rel}", di disk "${near.slice(root.length + 1)}"`);
    res.writeHead(404).end('not found');
    return;
  }
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });

let failures = 0;
const check = (name, cond, extra = '') => {
  if (cond) console.log(`[LULUS] ${name}`);
  else {
    failures++;
    console.log(`[GAGAL] ${name} ${extra}`);
  }
};

for (const page of ['/index.html', '/studio.html', '/legacy/prototype.html']) {
  const ctx = await browser.newContext({ permissions: ['camera'], viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const bad = [];
  p.on('response', (r) => {
    if (r.status() >= 400) bad.push(`${r.status()} ${r.url().replace(`http://127.0.0.1:${port}`, '')}`);
  });
  p.on('requestfailed', (r) => bad.push(`FAILED ${r.url()}`));
  await p.goto(`http://127.0.0.1:${port}${page}`, { waitUntil: 'networkidle' });
  if (page === '/studio.html') {
    await p.click('#gate-btn').catch(() => {});
    await p.waitForTimeout(2000);
    for (let i = 1; i <= 4; i++) {
      await p.click(`#stepper li:nth-child(${i}) button`).catch(() => {});
      await p.waitForTimeout(500);
    }
  }
  // abaikan favicon (browser minta otomatis, bukan bagian app)
  const real = [...new Set(bad)].filter((b) => !b.includes('/favicon.ico'));
  check(`${page}: semua aset cocok huruf besar-kecil (200)`, real.length === 0, real.join(' | '));
  await ctx.close();
}

for (const tpl of JSON.parse(readFileSync(resolve(root, 'templates.json'), 'utf8')).templates) {
  const r = await fetch(`http://127.0.0.1:${port}/${tpl.overlay}`);
  check(`templates.json/${tpl.id}: "${tpl.overlay}" bisa dimuat`, r.ok, String(r.status));
}

const fonts = existsSync(resolve(root, 'css/fonts.css')) ? readFileSync(resolve(root, 'css/fonts.css'), 'utf8') : '';
const fontUrls = [...fonts.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((m) => m[1]).filter((u) => !u.startsWith('data:'));
for (const u of fontUrls) {
  const r = await fetch(`http://127.0.0.1:${port}/${u.replace(/^\.?\//, '')}`);
  check(`font "${u}" bisa dimuat`, r.ok, String(r.status));
}

await browser.close();
server.close();

const bedaHuruf = problems.filter((p) => p.startsWith('BEDA HURUF'));
check('tidak ada permintaan aset yang beda huruf dengan disk', bedaHuruf.length === 0, bedaHuruf.join(' | '));
process.exit(failures ? 1 : 0);
