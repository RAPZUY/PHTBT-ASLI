// Kamera: gerbang ketat + pesan error spesifik + deteksi track berhenti.

let currentStream = null;
let onEndedHandler = null;

export const ERRORS = {
  insecure: {
    title: 'Koneksi nggak aman',
    body: 'Kamera cuma jalan di HTTPS atau localhost. Buka halaman ini lewat https:// atau jalankan server lokal di localhost.',
  },
  blocked: {
    title: 'Kamera diblokir',
    body: 'Tanpa kamera, photobooth nggak bisa jalan. Klik ikon gembok di kiri alamat website, ubah Kamera jadi "Izinkan", lalu tekan Coba lagi.',
  },
  notfound: {
    title: 'Kamera nggak ketemu',
    body: 'Perangkat ini nggak punya kamera yang bisa dipakai browser. Colok atau aktifkan kamera dulu, lalu tekan Coba lagi.',
  },
  busy: {
    title: 'Kamera lagi dipakai',
    body: 'Aplikasi lain sedang memakai kamera. Tutup aplikasi itu (video call, Zoom, kamera bawaan), lalu tekan Coba lagi.',
  },
  generic: {
    title: 'Kamera gagal dinyalakan',
    body: 'Ada masalah yang nggak kami kenali. Coba lagi, atau muat ulang halaman.',
  },
};

export function mapError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'blocked';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return 'notfound';
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy';
  return 'generic';
}

export function isSecure() {
  return (
    window.isSecureContext ||
    location.protocol === 'https:' ||
    ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  );
}

export function supported() {
  return Boolean(navigator.mediaDevices?.getUserMedia);
}

export function stopCamera() {
  if (onEndedHandler && currentStream) {
    for (const t of currentStream.getTracks()) t.removeEventListener('ended', onEndedHandler);
  }
  currentStream?.getTracks().forEach((t) => t.stop());
  currentStream = null;
}

/**
 * Mulai kamera. Mengembalikan { stream } atau melempar { code } dari ERRORS.
 */
export async function startCamera(videoEl, { onEnded } = {}) {
  if (!isSecure()) throw { code: 'insecure' };
  if (!supported()) throw { code: 'notfound' };

  stopCamera();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
      audio: false,
    });
  } catch (e) {
    throw { code: mapError(e), raw: e };
  }

  currentStream = stream;
  videoEl.srcObject = stream;
  videoEl.setAttribute('playsinline', '');
  videoEl.muted = true;
  try {
    await videoEl.play();
  } catch {
    /* autoplay bisa ditolak, video tetap tampil setelah play manual */
  }
  await waitForDimensions(videoEl);

  if (onEnded) {
    onEndedHandler = onEnded;
    for (const track of stream.getVideoTracks()) track.addEventListener('ended', onEndedHandler);
  }
  return { stream };
}

function waitForDimensions(videoEl) {
  if (videoEl.videoWidth) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      videoEl.removeEventListener('loadedmetadata', done);
      resolve();
    };
    videoEl.addEventListener('loadedmetadata', done);
    setTimeout(done, 2000);
  });
}
