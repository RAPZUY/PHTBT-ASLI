// Photolive: ring buffer ~1.5 detik @10fps (15 frame) seukuran slot.
// Bukan MediaRecorder. Berakhir tepat saat jepret.

const FPS = 10;
const MAX_FRAMES = 15;

let frames = [];
let timer = null;
let active = false;
let onFrame = null;

export function start(video, slot) {
  stop();
  frames = [];
  active = true;
  const tick = () => {
    if (!active) return;
    if (document.hidden) return; // buffer berhenti saat tab tersembunyi
    try {
      frames.push(grabFrameRef(video, slot));
      if (frames.length > MAX_FRAMES) frames.shift();
    } catch {
      /* video belum siap */
    }
  };
  timer = setInterval(tick, 1000 / FPS);
  tick();
  document.addEventListener('visibilitychange', onVisibility);
}

function onVisibility() {
  // saat tab kembali, mulai kumpulkan lagi (buffer lama tetap)
}

function grabFrameRef(video, slot) {
  const c = document.createElement('canvas');
  c.width = slot.w;
  c.height = slot.h;
  const ctx = c.getContext('2d');
  const vw = video.videoWidth || 1;
  const vh = video.videoHeight || 1;
  const scale = Math.max(slot.w / vw, slot.h / vh);
  const w = vw * scale;
  const h = vh * scale;
  ctx.drawImage(video, (slot.w - w) / 2, (slot.h - h) / 2, w, h);
  return c;
}

/** Hentikan buffer dan kembalikan salinan frame yang ada. */
export function take() {
  const copy = frames.slice();
  stop();
  return copy.length ? copy : null;
}

export function stop() {
  active = false;
  if (timer) clearInterval(timer);
  timer = null;
  frames = [];
  document.removeEventListener('visibilitychange', onVisibility);
}

export function isRunning() {
  return active;
}
