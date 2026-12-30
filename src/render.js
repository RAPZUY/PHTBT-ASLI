// Satu-satunya renderer strip. Urutan layer:
//   base (opsional) -> foto di slot (cover, mirror, filter) -> overlay -> stiker user
// Dipakai preview, PNG, dan GIF, supaya ketiganya identik.

import { applyFilterPixels, canvasFilterSupported, cssFilter, filterById } from './filters.js';

const cache = new Map();

function loadImage(src) {
  if (cache.has(src)) return cache.get(src);
  const p = new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Gagal memuat ${src}`));
    img.src = src;
  });
  cache.set(src, p);
  return p;
}

export async function preloadTemplate(tpl) {
  const [base, overlay] = await Promise.all([
    tpl.base ? loadImage(tpl.base) : null,
    tpl.overlay ? loadImage(tpl.overlay) : null,
  ]);
  return { base, overlay };
}

/** Cover-crop: isi slot sampai tepi, tanpa celah, tanpa distorsi. */
export function coverRect(imgW, imgH, slot) {
  const scale = Math.max(slot.w / imgW, slot.h / imgH);
  const w = imgW * scale;
  const h = imgH * scale;
  return { x: slot.x + (slot.w - w) / 2, y: slot.y + (slot.h - h) / 2, w, h };
}

function drawPhoto(ctx, source, slot, { mirror, filterId }) {
  const img = source.image || source; // {image} atau ImageBitmap langsung
  const iw = img.width || img.displayWidth;
  const ih = img.height || img.displayHeight;
  const r = coverRect(iw, ih, slot);
  const f = filterById(filterId).p;
  const filterStr = cssFilter(f);

  ctx.save();
  // clip ke slot supaya tidak meluber
  ctx.beginPath();
  ctx.rect(slot.x, slot.y, slot.w, slot.h);
  ctx.clip();

  if (mirror) {
    // cermin terhadap sumbu vertikal slot, bukan seluruh kanvas
    ctx.translate(slot.x * 2 + slot.w, 0);
    ctx.scale(-1, 1);
  }

  if (canvasFilterSupported()) {
    ctx.filter = filterStr;
    ctx.drawImage(img, r.x, r.y, r.w, r.h);
    ctx.filter = 'none';
  } else {
    // fallback: gambar ke offscreen seukuran slot lalu olah pixel
    const off =
      typeof document !== 'undefined'
        ? Object.assign(document.createElement('canvas'), { width: Math.round(slot.w), height: Math.round(slot.h) })
        : new OffscreenCanvas(Math.round(slot.w), Math.round(slot.h));
    const octx = off.getContext('2d');
    octx.drawImage(img, r.x - slot.x, r.y - slot.y, r.w, r.h);
    if (filterId !== 'normal') applyFilterPixels(octx, off.width, off.height, f);
    ctx.drawImage(off, slot.x, slot.y);
  }
  ctx.restore();
}

function drawStickers(ctx, stickers, tpl) {
  if (!stickers.length) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const s of stickers) {
    const cx = (s.x / 100) * tpl.width;
    const cy = (s.y / 100) * tpl.height;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(((s.rot || 0) * Math.PI) / 180);
    ctx.font = `${s.size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.fillText(s.emoji, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

export function createCanvas(tpl, scale = 1) {
  const w = Math.round(tpl.width * scale);
  const h = Math.round(tpl.height * scale);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

/**
 * Render satu frame strip.
 * opts: { mirror, filterId, scale, assets, clipFrame? }
 */
export function renderStrip(ctx, tpl, photos, stickers, opts) {
  const { mirror = false, filterId = 'normal', scale = 1, assets = {}, clipFrame = null } = opts;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.scale(scale, scale);

  if (assets.base) ctx.drawImage(assets.base, 0, 0, tpl.width, tpl.height);

  tpl.slots.forEach((slot, i) => {
    const photo = photos[i];
    if (!photo) return;
    let source = photo;
    if (clipFrame != null && photo.clip && photo.clip[clipFrame]) {
      source = photo.clip[clipFrame];
    }
    drawPhoto(ctx, source, slot, { mirror, filterId });
  });

  if (assets.overlay) ctx.drawImage(assets.overlay, 0, 0, tpl.width, tpl.height);

  drawStickers(ctx, stickers, tpl);
}

/** Render satu slot saja (pratinjau per foto). Aturan mirror/filter sama dengan strip. */
export function renderSlotOnly(ctx, tpl, photo, slot, opts = {}) {
  const { mirror = false, filterId = 'normal', scale = 1, clipFrame = null } = opts;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (!photo) return;
  let source = photo;
  if (clipFrame != null && photo.clip && photo.clip[clipFrame]) source = photo.clip[clipFrame];
  ctx.setTransform(scale, 0, 0, scale, -slot.x * scale, -slot.y * scale);
  drawPhoto(ctx, source, slot, { mirror, filterId });
}

/** Render ke canvas baru (untuk export). */
export async function renderToCanvas(tpl, photos, stickers, opts = {}) {
  const scale = opts.scale ?? 1;
  const assets = await preloadTemplate(tpl);
  const canvas = createCanvas(tpl, scale);
  const ctx = canvas.getContext('2d');
  renderStrip(ctx, tpl, photos, stickers, { ...opts, scale, assets });
  return canvas;
}
