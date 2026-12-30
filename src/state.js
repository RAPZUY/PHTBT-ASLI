// Single source of truth. Semua modul baca/tulis lewat sini.
// Foto selalu disimpan MENTAH (tanpa mirror, tanpa filter).

const listeners = new Set();

export const MAX_STICKERS = 30;
export const MAX_TIMER = 15;

export const state = {
  templates: [],
  templateId: null,
  mirror: false, // default OFF (aturan keras)
  filterId: 'normal',
  timer: 3,
  photolive: false,
  photos: [null, null, null], // { image: ImageBitmap|HTMLCanvasElement, source: 'camera'|'gallery', clip: ImageBitmap[]|null }
  stickers: [],
  step: 1,
  reviewMode: false, // semua slot terisi, sesi selesai, menunggu "Lanjut"
  sessionActive: false,
  saved: false,
  cameraReady: false,
};

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emit(reason = '') {
  for (const fn of listeners) fn(reason, state);
}

export function set(patch, reason) {
  Object.assign(state, patch);
  emit(reason);
}

export function currentTemplate() {
  return state.templates.find((t) => t.id === state.templateId) || state.templates[0] || null;
}

export function photoCount() {
  return state.photos.filter(Boolean).length;
}

export function hasResult() {
  return photoCount() > 0;
}

export function slotHeightFor(slot) {
  return slot.h;
}

export function stickerHalf(sticker) {
  return sticker.size / 2;
}

export function clampSticker(sticker, tpl) {
  const half = sticker.size / 2;
  const minX = (half / tpl.width) * 100;
  const maxX = 100 - minX;
  const minY = (half / tpl.height) * 100;
  const maxY = 100 - minY;
  sticker.x = Math.min(maxX, Math.max(minX, sticker.x));
  sticker.y = Math.min(maxY, Math.max(minY, sticker.y));
  return sticker;
}
