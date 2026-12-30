// Capture dari video + baca file galeri. Output selalu MENTAH.

const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** Ambil frame penuh dari video, tanpa mirror, tanpa filter. */
export function grabFrame(video) {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) throw new Error('Video belum siap');
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').drawImage(video, 0, 0, w, h);
  return c;
}

/** Klip photolive: frame cover-crop seukuran slot. */
export function grabSlotFrame(video, slot) {
  const c = document.createElement('canvas');
  c.width = slot.w;
  c.height = slot.h;
  const ctx = c.getContext('2d');
  const scale = Math.max(slot.w / video.videoWidth, slot.h / video.videoHeight);
  const w = video.videoWidth * scale;
  const h = video.videoHeight * scale;
  ctx.drawImage(video, (slot.w - w) / 2, (slot.h - h) / 2, w, h);
  return c;
}

/**
 * Baca file gambar dari galeri, hormati orientasi EXIF.
 * Melempar { code } dengan pesan siap tampil.
 */
export async function readGalleryImage(file) {
  const name = file.name || '';
  const isHeic =
    /\.hei[cf]$/i.test(name) ||
    /heic|heif/i.test(file.type) ||
    (name.startsWith('IMG_') && !/\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(name));

  if (isHeic) {
    throw {
      code: 'heic',
      message:
        'File HEIC belum bisa dibaca browser ini. Di iPhone: Settings → Camera → Formats → pilih "Most Compatible", atau kirim fotonya ke diri sendiri dulu supaya jadi JPG.',
    };
  }
  if (!file.type.startsWith('image/')) {
    throw {
      code: 'type',
      message: 'Itu bukan file gambar. Pilih JPG, PNG, atau WebP.',
    };
  }
  if (file.size > MAX_FILE_BYTES) {
    throw {
      code: 'size',
      message: `File terlalu besar (${(file.size / 1024 / 1024).toFixed(1)} MB). Batasnya 25 MB.`,
    };
  }

  let bitmap;
  try {
    // imageOrientation: 'from-image' bikin pixel ikut orientasi EXIF
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw {
      code: 'decode',
      message: 'Gambarnya gagal dibuka. Coba simpan ulang sebagai JPG lalu pilih lagi.',
    };
  }
  return bitmap;
}
