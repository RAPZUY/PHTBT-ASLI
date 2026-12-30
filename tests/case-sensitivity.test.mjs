// Satu cek tambahan: pastikan tes kasus-huruf benar-benar bisa GAGAL.
// Kalau resolver menganggap salah huruf sebagai "ada", tes akan selalu lulus dan tidak berguna.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const root = resolve('.');
async function exactResolve(rel) {
  let cur = root;
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue;
    const entries = await readdir(cur, { withFileTypes: true });
    const hit = entries.find((e) => e.name === seg);
    if (!hit) return null;
    cur = join(cur, hit.name);
  }
  return cur;
}
const server = createServer(async (req, res) => {
  const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
  const p = await exactResolve(rel);
  if (!p) return void res.writeHead(404).end('no');
  try {
    res.writeHead(200).end(await readFile(p));
  } catch {
    res.writeHead(404).end('no');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const benar = await fetch(`${base}/css/app.css`);
const salah = await fetch(`${base}/CSS/App.css`);
const salah2 = await fetch(`${base}/asset/dev-templates/Dev-Film.png`);
console.log(`[${benar.status === 200 ? 'LULUS' : 'GAGAL'}] huruf persis -> 200 (${benar.status})`);
console.log(`[${salah.status === 404 ? 'LULUS' : 'GAGAL'}] beda huruf folder -> 404 (${salah.status})`);
console.log(`[${salah2.status === 404 ? 'LULUS' : 'GAGAL'}] beda huruf file -> 404 (${salah2.status})`);
server.close();
process.exit(benar.status === 200 && salah.status === 404 && salah2.status === 404 ? 0 : 1);
