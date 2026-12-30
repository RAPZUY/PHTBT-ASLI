// Filter = parameter murni. Preview pakai CSS filter, render pakai ctx.filter.
// Kalau ctx.filter tidak didukung (Safari lama), dipakai fallback olah pixel
// dengan parameter yang sama (lihat applyFilterPixels).

export const FILTERS = [
  { id: 'normal', name: 'Normal', p: {} },
  { id: 'bw', name: 'Hitam Putih', p: { grayscale: 1 } },
  { id: 'noir', name: 'Noir', p: { grayscale: 1, contrast: 1.35, brightness: 0.92 } },
  { id: 'vintage', name: 'Vintage', p: { sepia: 0.55, saturate: 0.8, contrast: 1.08, brightness: 1.04 } },
  { id: 'warm', name: 'Hangat', p: { sepia: 0.28, saturate: 1.15, hue: -8, brightness: 1.03 } },
  { id: 'cool', name: 'Dingin', p: { hue: 12, saturate: 1.05, contrast: 1.03, brightness: 1.02 } },
  { id: 'faded', name: 'Pudar', p: { saturate: 0.55, contrast: 0.86, brightness: 1.12, sepia: 0.18 } },
  { id: 'vivid', name: 'Vivid', p: { saturate: 1.55, contrast: 1.12, brightness: 1.02 } },
];

export function filterById(id) {
  return FILTERS.find((f) => f.id === id) || FILTERS[0];
}

export function cssFilter(p = {}) {
  const parts = [];
  if (p.brightness != null) parts.push(`brightness(${p.brightness})`);
  if (p.contrast != null) parts.push(`contrast(${p.contrast})`);
  if (p.saturate != null) parts.push(`saturate(${p.saturate})`);
  if (p.sepia != null) parts.push(`sepia(${p.sepia})`);
  if (p.grayscale != null) parts.push(`grayscale(${p.grayscale})`);
  if (p.hue != null) parts.push(`hue-rotate(${p.hue}deg)`);
  return parts.length ? parts.join(' ') : 'none';
}

export function cssFilterById(id) {
  return cssFilter(filterById(id).p);
}

let supported = null;

function makeCanvas(w, h) {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

export function canvasFilterSupported() {
  if (supported !== null) return supported;
  try {
    const ctx = makeCanvas(1, 1).getContext('2d');
    ctx.filter = 'grayscale(1)';
    supported = ctx.filter === 'grayscale(1)';
  } catch {
    supported = false;
  }
  return supported;
}

// ---------- fallback: olah pixel dengan parameter yang sama ----------
// Urutan operasi mengikuti string cssFilter(): brightness, contrast,
// saturate, sepia, grayscale, hue-rotate. Satu pass per pixel.

const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

function hueRotate(deg) {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
  ];
}

export function applyFilterPixels(ctx, w, h, p = {}) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const brightness = p.brightness ?? 1;
  const contrast = p.contrast ?? 1;
  const sat = p.saturate ?? 1;
  const sepia = p.sepia ?? 0;
  const gray = p.grayscale ?? 0;
  const hue = p.hue != null ? hueRotate(p.hue) : null;

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], b = d[i + 2];

    if (brightness !== 1) { r *= brightness; g *= brightness; b *= brightness; }
    if (contrast !== 1) {
      r = (r - 127.5) * contrast + 127.5;
      g = (g - 127.5) * contrast + 127.5;
      b = (b - 127.5) * contrast + 127.5;
    }
    if (sat !== 1) {
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = l + (r - l) * sat;
      g = l + (g - l) * sat;
      b = l + (b - l) * sat;
    }
    if (sepia) {
      const nr = (0.393 + 0.607 * (1 - sepia)) * r + (0.769 - 0.769 * (1 - sepia)) * g + (0.189 - 0.189 * (1 - sepia)) * b;
      const ng = (0.349 - 0.349 * (1 - sepia)) * r + (0.686 + 0.314 * (1 - sepia)) * g + (0.168 - 0.168 * (1 - sepia)) * b;
      const nb = (0.272 - 0.272 * (1 - sepia)) * r + (0.534 - 0.534 * (1 - sepia)) * g + (0.131 + 0.869 * (1 - sepia)) * b;
      r = nr; g = ng; b = nb;
    }
    if (gray) {
      const gl = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = r + (gl - r) * gray;
      g = g + (gl - g) * gray;
      b = b + (gl - b) * gray;
    }
    if (hue) {
      const nr = hue[0] * r + hue[1] * g + hue[2] * b;
      const ng = hue[3] * r + hue[4] * g + hue[5] * b;
      const nb = hue[6] * r + hue[7] * g + hue[8] * b;
      r = nr; g = ng; b = nb;
    }

    d[i] = clamp255(r);
    d[i + 1] = clamp255(g);
    d[i + 2] = clamp255(b);
  }
  ctx.putImageData(img, 0, 0);
}
