// Export PNG via toBlob. Resolusi dibatasi supaya aman di HP.
import { renderToCanvas } from './render.js';

const MAX_PIXELS = 600 * 1800; // 1.08 MP, batas aman

export async function exportPng(tpl, photos, stickers, opts = {}) {
  const ratio = Math.min(1, Math.sqrt(MAX_PIXELS / (tpl.width * tpl.height)));
  const canvas = await renderToCanvas(tpl, photos, stickers, { ...opts, scale: ratio });
  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG gagal dibuat'))), 'image/png'),
  );
  return { blob, filename: `phtbt-${tpl.id}-${stamp()}.png` };
}

export function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
