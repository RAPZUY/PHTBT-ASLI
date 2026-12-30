// Wrapper worker GIF: progress, batal, fallback PNG.
import { stamp } from './export-png.js';

export function hasClips(photos) {
  return photos.some((p) => p && p.clip && p.clip.length > 1);
}

/**
 * Buat GIF. onProgress(0..1). Mengembalikan { blob, filename }.
 * Melempar Error('dibatalkan') kalau user menekan batal.
 */
export function exportGif({ tpl, photos, stickers, mirror, filterId, size }, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./export-gif.worker.js', import.meta.url), { type: 'module' });

    const frameCount = Math.max(...photos.map((p) => (p?.clip ? p.clip.length : 0)), 1);

    const cleanup = () => {
      worker.terminate();
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      worker.postMessage({ type: 'cancel' });
      cleanup();
      const err = new Error('dibatalkan');
      err.name = 'AbortError';
      reject(err);
    };
    signal?.addEventListener('abort', onAbort);

    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') {
        onProgress?.(m.value);
      } else if (m.type === 'done') {
        cleanup();
        const blob = new Blob([m.buffer], { type: 'image/gif' });
        resolve({ blob, filename: `phtbt-${tpl.id}-${stamp()}.gif` });
      } else if (m.type === 'error') {
        cleanup();
        reject(new Error(m.message));
      }
    };
    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || 'Worker GIF gagal'));
    };

    // ImageBitmap bisa dipindah; canvas biasa dikloning lewat ImageBitmap.create
    Promise.all(
      photos.map(async (p) => {
        if (!p) return null;
        const image = p.image instanceof ImageBitmap ? p.image : await createImageBitmap(p.image);
        const clip = p.clip
          ? await Promise.all(
              p.clip.map((c) => (c instanceof ImageBitmap ? c : createImageBitmap(c))),
            )
          : null;
        return { image, clip };
      }),
    )
      .then((prepared) => {
        const transfers = [];
        for (const p of prepared) {
          if (!p) continue;
          if (p.image instanceof ImageBitmap) transfers.push(p.image);
          for (const c of p.clip || []) if (c instanceof ImageBitmap) transfers.push(c);
        }
        worker.postMessage(
          {
            type: 'start',
            tpl,
            photos: prepared,
            stickers,
            mirror,
            filterId,
            size,
            frameCount,
            assetsUrls: {
              base: tpl.base ? new URL(tpl.base, document.baseURI).href : null,
              overlay: tpl.overlay ? new URL(tpl.overlay, document.baseURI).href : null,
            },
          },
          transfers,
        );
      })
      .catch((err) => {
        cleanup();
        reject(err);
      });
  });
}
