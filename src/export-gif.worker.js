// GIF encoder worker. gifenc (MIT) di vendor/.
// Semua slot diputar bersamaan, stiker ikut tergambar tiap frame.
import { renderStrip } from './render.js';

let cancelled = false;

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === 'cancel') {
    cancelled = true;
    return;
  }
  if (msg.type !== 'start') return;
  cancelled = false;

  const { tpl, photos: rawPhotos, stickers, mirror, filterId, size, assetsUrls, frameCount } = msg;

  try {
    const { GIFEncoder, quantize, applyPalette } = await import('../vendor/gifenc.esm.js');

    const loadImg = async (src) => {
      const abs = new URL(src, self.location.href).href;
      const res = await fetch(abs);
      if (!res.ok) throw new Error(`asset gagal dimuat: ${abs} (${res.status})`);
      return createImageBitmap(await res.blob());
    };

    const assets = {
      base: assetsUrls.base ? await loadImg(assetsUrls.base) : null,
      overlay: assetsUrls.overlay ? await loadImg(assetsUrls.overlay) : null,
    };

    // frame klip dikirim sebagai ImageBitmap (transferable)
    const photos = rawPhotos.map((p) =>
      p
        ? {
            image: p.image,
            clip: p.clip || null,
          }
        : null,
    );

    const scale = size === 'small' ? 0.5 : 1;
    const w = Math.round(tpl.width * scale);
    const h = Math.round(tpl.height * scale);

    const frameCanvas = new OffscreenCanvas(w, h);
    const fctx = frameCanvas.getContext('2d');

    const gif = GIFEncoder();
    const delay = 100; // 10 fps

    for (let f = 0; f < frameCount; f++) {
      if (cancelled) throw new Error('dibatalkan');
      renderStrip(fctx, tpl, photos, stickers, {
        mirror,
        filterId,
        scale,
        assets,
        clipFrame: f,
      });
      const { data } = fctx.getImageData(0, 0, w, h);
      const palette = quantize(data, 128, { format: 'rgb565' });
      const index = applyPalette(data, palette, 'rgb565');
      gif.writeFrame(index, w, h, { palette, delay, transparent: false });
      self.postMessage({ type: 'progress', value: (f + 1) / frameCount });
      // beri napas ke event loop
      await new Promise((r) => setTimeout(r, 0));
    }

    gif.finish();
    const bytes = gif.bytes();
    self.postMessage({ type: 'done', buffer: bytes.buffer }, [bytes.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', message: err?.message || 'GIF gagal dibuat' });
  }
};
