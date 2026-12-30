// Satu mekanisme untuk bottom sheet dan pratinjau besar:
// fokus masuk, focus trap, Esc, scroll body terkunci, swipe-to-dismiss
// HANYA lewat handle (bukan seluruh isi).

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

let lockCount = 0;
let savedOverflow = '';
let savedScrollY = 0;

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function lockScroll(on) {
  if (on) {
    if (lockCount === 0) {
      // simpan posisi scroll: body jadi fixed supaya halaman belakang benar-benar diam,
      // termasuk di iOS Safari yang suka tetap menggulir walau overflow hidden.
      savedOverflow = document.body.style.overflow;
      savedScrollY = window.scrollY || window.pageYOffset || 0;
      document.body.style.overflow = 'hidden';
      document.body.style.position = 'fixed';
      document.body.style.top = `-${savedScrollY}px`;
      document.body.style.insetInline = '0';
    }
    lockCount++;
  } else if (lockCount > 0) {
    lockCount--;
    if (lockCount === 0) {
      document.body.style.overflow = savedOverflow;
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.insetInline = '';
      if (savedScrollY) window.scrollTo(0, savedScrollY);
    }
  }
}

export function makeOverlay({ root, panel, handle, onClose }) {
  let isOpen = false;
  let trigger = null;
  let hideTimer = 0;
  let swipe = null;

  const items = () =>
    [...panel.querySelectorAll(FOCUSABLE)].filter((e) => e.offsetWidth > 0 || e.offsetHeight > 0);

  function onKeydown(ev) {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      close();
      return;
    }
    if (ev.key !== 'Tab') return;
    const list = items();
    if (!list.length) {
      ev.preventDefault();
      panel.focus({ preventScroll: true });
      return;
    }
    const first = list[0];
    const last = list[list.length - 1];
    if (ev.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && document.activeElement === last) {
      ev.preventDefault();
      first.focus();
    }
  }

  // ---- swipe to dismiss lewat handle saja ----
  function onHandleDown(ev) {
    swipe = { y: ev.clientY, id: ev.pointerId };
    try {
      handle.setPointerCapture?.(ev.pointerId);
    } catch {
      /* pointer sintetis tanpa capture aktif */
    }
  }
  function onHandleMove(ev) {
    if (!swipe) return;
    const dy = Math.max(0, ev.clientY - swipe.y);
    panel.style.transform = `translateY(${dy}px)`;
  }
  function onHandleUp(ev) {
    if (!swipe) return;
    const dy = Math.max(0, ev.clientY - swipe.y);
    swipe = null;
    panel.style.transform = '';
    if (dy > 80) close();
  }
  handle?.addEventListener('pointerdown', onHandleDown);
  handle?.addEventListener('pointermove', onHandleMove);
  handle?.addEventListener('pointerup', onHandleUp);
  handle?.addEventListener('pointercancel', onHandleUp);

  function show(triggerEl) {
    if (isOpen) return;
    clearTimeout(hideTimer);
    isOpen = true;
    trigger = triggerEl || document.activeElement;
    root.hidden = false;
    lockScroll(true);
    document.addEventListener('keydown', onKeydown, true);
    requestAnimationFrame(() => {
      if (!isOpen) return;
      root.dataset.open = 'true';
      panel.focus({ preventScroll: true });
      if (document.activeElement !== panel) return;
      items()[0]?.focus({ preventScroll: true });
    });
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    root.dataset.open = 'false';
    lockScroll(false);
    document.removeEventListener('keydown', onKeydown, true);
    panel.style.transform = '';
    const finish = () => {
      if (!isOpen) root.hidden = true;
    };
    if (reduced()) finish();
    else hideTimer = setTimeout(finish, 240);
    onClose?.();
    trigger?.focus?.({ preventScroll: true });
    trigger = null;
  }

  return { open: show, close, isOpen: () => isOpen };
}
