// Studio controller: gerbang kamera, sesi foto + tinjau, galeri, filter, stiker,
// bottom sheet, preview besar, export.
import { state, set, subscribe, currentTemplate, hasResult, MAX_STICKERS, clampSticker } from '../state.js';
import { ERRORS, startCamera, stopCamera, isSecure, supported } from '../camera.js';
import { grabFrame, readGalleryImage } from '../capture.js';
import * as pl from '../photolive.js';
import { preloadTemplate, renderStrip, renderSlotOnly, createCanvas } from '../render.js';
import { FILTERS, cssFilterById, filterById } from '../filters.js';
import { EMOJI_TABS, createSticker, canAdd, resize, move, rotate } from '../stickers.js';
import { exportPng, download } from '../export-png.js';
import { exportGif, hasClips } from '../export-gif.js';
import { makeOverlay } from './overlay.js';

const $ = (id) => document.getElementById(id);
const el = {
  gate: $('gate'),
  gateBtn: $('gate-btn'),
  gateError: $('gate-error'),
  gateErrTitle: $('gate-error-title'),
  gateErrBody: $('gate-error-body'),
  studio: $('studio'),
  stepper: $('stepper'),
  canvas: $('strip-canvas'),
  filterToast: $('filter-toast'),
  previewNote: $('preview-note'),
  inspector: $('inspector'),
  stripView: $('strip-view'),
  inspTitle: $('inspector-title'),
  inspCount: $('inspector-count'),
  inspCanvas: $('inspector-canvas'),
  inspPick: $('inspector-pick'),
  inspModes: $('inspector-modes'),
  inspStill: $('inspector-still'),
  inspMotion: $('inspector-motion'),
  inspRetake: $('inspector-retake'),
  inspClose: $('inspector-close'),
  inspNote: $('inspector-note'),
  renderError: $('render-error'),
  renderRetry: $('render-retry'),
  tplGrid: $('template-grid'),
  video: $('video'),
  stage: $('stage'),
  flash: $('flash'),
  countdown: $('countdown'),
  review: $('review'),
  stageHint: $('stage-hint'),
  timerGroup: $('timer-group'),
  timerBody: $('timer-body'),
  timerCustom: $('timer-custom'),
  timerWarning: $('timer-warning'),
  openTimer: $('open-timer'),
  openTimerLabel: $('open-timer-label'),
  shoot: $('shoot'),
  cancelSession: $('cancel-session'),
  slotRow: $('slot-row'),
  mirrorToggle: $('mirror-toggle'),
  galleryInput: $('gallery-input'),
  gallerySlots: $('gallery-slots'),
  galleryError: $('gallery-error'),
  sessionStatus: $('session-status'),
  filterGroup: $('filter-group'),
  openFilter: $('open-filter'),
  openFilterLabel: $('open-filter-label'),
  openEmoji: $('open-emoji'),
  emojiBody: $('emoji-body'),
  emojiTabs: $('emoji-tabs'),
  emojiGrid: $('emoji-grid'),
  stickerInfo: $('sticker-info'),
  stickerTools: $('sticker-tools'),
  downloadPng: $('download-png'),
  photoliveToggle: $('photolive-toggle'),
  gifControls: $('gif-controls'),
  gifHint: $('gif-hint'),
  gifProgressBox: $('gif-progress-box'),
  gifProgressBar: $('gif-progress-bar'),
  gifProgressText: $('gif-progress-text'),
  gifCancel: $('gif-cancel'),
  downloadGif: $('download-gif'),
  gifError: $('gif-error'),
  photoliveNote: $('photolive-note'),
  again: $('again'),
  changeStrip: $('change-strip'),
  saveStatus: $('save-status'),
  actionBar: $('action-bar'),
  actionNext: $('action-next'),
  sheet: $('sheet'),
  sheetPanel: $('sheet').querySelector('.sheet-panel'),
  sheetHandle: $('sheet-handle'),
  sheetTitle: $('sheet-title'),
  sheetBody: $('sheet-body'),
};

const ctx = el.canvas.getContext('2d');
const PREVIEW_SCALE = 0.5; // preview lebih kecil dari export, sekali render per frame
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let assets = {};
let selectedStickerId = null;
let gifSize = 'normal';
let gifAbort = null;
let sessionRunning = false;
let sessionAbort = false;
let announced = false;

// ---------------------------------------------------------------- render

function fitStage() {
  const tpl = currentTemplate();
  if (!tpl) return;
  const slot = tpl.slots[0];
  const ratio = slot.w / slot.h;
  const maxH = Math.min(window.innerHeight * 0.4, 400);
  const maxW = el.stage.parentElement.clientWidth - 34;
  if (maxW <= 0) return; // studio masih tersembunyi
  let w = maxW;
  let h = w / ratio;
  if (h > maxH) {
    h = maxH;
    w = h * ratio;
  }
  el.stage.style.width = `${Math.round(w)}px`;
  el.stage.style.height = `${Math.round(h)}px`;
  el.stage.style.marginInline = 'auto';
}

function renderError(show) {
  el.renderError.classList.toggle('hidden', !show);
}

function draw() {
  const tpl = currentTemplate();
  if (!tpl) return;
  try {
    const w = Math.round(tpl.width * PREVIEW_SCALE);
    const h = Math.round(tpl.height * PREVIEW_SCALE);
    if (el.canvas.width !== w || el.canvas.height !== h) {
      el.canvas.width = w;
      el.canvas.height = h;
    }
    renderStrip(ctx, tpl, state.photos, state.stickers, {
      mirror: state.mirror,
      filterId: state.filterId,
      scale: PREVIEW_SCALE,
      assets,
    });
    drawStickerHandles(tpl);
    updatePreviewNote();
    renderError(false);
  } catch (e) {
    renderError(true);
    el.previewNote.textContent = `Render gagal: ${e.message}`;
  }
}

// maksimal satu render per frame
let rafPending = false;
function scheduleDraw() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    draw();
  });
}

function drawStickerHandles(tpl) {
  const s = state.stickers.find((x) => x.id === selectedStickerId);
  if (!s) return;
  const cx = (s.x / 100) * tpl.width;
  const cy = (s.y / 100) * tpl.height;
  ctx.save();
  ctx.strokeStyle = '#8B1426';
  ctx.lineWidth = 3 / PREVIEW_SCALE;
  ctx.setLineDash([8 / PREVIEW_SCALE, 6 / PREVIEW_SCALE]);
  ctx.strokeRect(cx - s.size / 2, cy - s.size / 2, s.size, s.size);
  ctx.restore();
}

function updatePreviewNote() {
  const filled = state.photos.filter(Boolean).length;
  const tpl = currentTemplate();
  const bits = [];
  if (filled < tpl.slots.length) bits.push(`Slot terisi ${filled} dari ${tpl.slots.length}`);
  bits.push(state.mirror ? 'mirror nyala' : 'mirror mati');
  bits.push(filterById(state.filterId).name);
  el.previewNote.textContent = bits.join(' · ');
  const lb = el.inspCanvas;
  if (lb) lb.setAttribute('aria-label', `Pratinjau strip foto, ${filled} dari ${tpl.slots.length} foto terisi`);
}

// ---------------------------------------------------------------- gate

async function openCamera() {
  el.gateError.classList.add('hidden');
  el.gateBtn.disabled = true;
  el.gateBtn.textContent = 'Membuka kamera…';
  try {
    await startCamera(el.video, { onEnded: onCameraEnded });
    set({ cameraReady: true });
    el.gate.classList.add('hidden');
    el.studio.classList.remove('hidden');
    fitStage();
    fitStage();
    syncActionBar();
  } catch (e) {
    showGateError(e.code || 'generic');
  } finally {
    el.gateBtn.disabled = false;
    el.gateBtn.innerHTML =
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg> Izinkan kamera';
  }
}

function showGateError(code) {
  const info = ERRORS[code] || ERRORS.generic;
  el.gateErrTitle.textContent = info.title;
  el.gateErrBody.textContent = info.body;
  el.gateError.classList.remove('hidden');
  el.gateBtn.textContent = 'Coba lagi';
}

function onCameraEnded() {
  stopCamera();
  set({ cameraReady: false });
  endSession(true);
  el.studio.classList.add('hidden');
  el.gate.classList.remove('hidden');
  el.actionBar.classList.add('hidden');
  showGateError('busy');
  el.gateErrTitle.textContent = 'Kamera berhenti';
  el.gateErrBody.textContent =
    'Kamera mati di tengah jalan (dipakai aplikasi lain atau dicolok ulang). Sambungkan lagi lalu tekan Coba lagi.';
}

el.gateBtn.addEventListener('click', () => {
  if (el.gateBtn.textContent.trim() === 'Coba lagi' || !state.cameraReady) openCamera();
});

// ---------------------------------------------------------------- templates

function pickBadge() {
  return '<span class="tick"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></span>';
}

function buildTemplateGrid() {
  el.tplGrid.innerHTML = '';
  el.tplGrid.setAttribute('role', 'radiogroup');
  el.tplGrid.setAttribute('aria-label', 'Pilih template strip');
  for (const tpl of state.templates) {
    const btn = document.createElement('button');
    const active = tpl.id === state.templateId;
    btn.type = 'button';
    btn.className = `pick w-28 ${active ? 'border-maroon font-bold' : ''}`;
    btn.dataset.tplId = tpl.id;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(active));
    btn.tabIndex = active ? 0 : -1;
    btn.innerHTML = `
      ${pickBadge()}
      <img src="${tpl.overlay}" alt="" class="h-24 w-auto rounded" />
      <span class="block max-w-full truncate text-xs font-semibold">${tpl.name}</span>
      ${tpl.devOnly ? '<span class="rounded-full bg-kraft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">Percobaan</span>' : ''}
    `;
    btn.addEventListener('click', () => selectTemplate(tpl.id));
    el.tplGrid.appendChild(btn);
  }
  wireRadioKeys(el.tplGrid);
  scrollActiveIntoView(el.tplGrid);
}

async function selectTemplate(id) {
  if (id === state.templateId) return;
  const tpl = state.templates.find((t) => t.id === id);
  if (!tpl) return;
  // Foto disimpan mentah, jadi tetap dipakai: crop cover menyesuaikan slot baru.
  set({ templateId: id }, 'template');
  state.stickers.forEach((s) => clampSticker(s, tpl));
  assets = await preloadTemplate(tpl);
  buildTemplateGrid();
  buildGallerySlots();
  fitStage();
  scheduleDraw();
}

// ---------------------------------------------------------------- selected state

function scrollActiveIntoView(host) {
  const active = host.querySelector('[aria-checked="true"],[aria-selected="true"],[aria-pressed="true"]');
  if (!active) return;
  active.scrollIntoView({
    inline: 'center',
    block: 'nearest',
    behavior: reducedMotion() ? 'auto' : 'smooth',
  });
}

/** Panah kiri/kanan pindah pilihan di radiogroup. */
function wireRadioKeys(host) {
  host.addEventListener('keydown', (ev) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(ev.key)) return;
    const items = [...host.querySelectorAll('[role="radio"]')];
    const i = items.indexOf(document.activeElement);
    if (i === -1) return;
    ev.preventDefault();
    const next = items[(i + (ev.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length];
    next.focus();
    next.click();
  });
}

// ---------------------------------------------------------------- stepper

const STEPS = [
  { n: 1, label: 'Strip', panel: 'panel-strip', done: () => Boolean(state.templateId) },
  { n: 2, label: 'Foto', panel: 'panel-photo', done: () => state.photos.every(Boolean) },
  { n: 3, label: 'Dekor', panel: 'panel-decor', done: () => state.filterId !== 'normal' || state.stickers.length > 0 },
  { n: 4, label: 'Simpan', panel: 'panel-save', done: () => state.saved },
];

function renderStepper() {
  el.stepper.innerHTML = '';
  for (const s of STEPS) {
    const li = document.createElement('li');
    const active = state.step === s.n;
    const done = s.done();
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full border-2 px-2 text-xs font-bold ${
      active ? 'border-ink bg-ink text-paper' : 'border-ink/20 bg-white text-ink/70'
    }`;
    btn.innerHTML = `<span aria-hidden="true">${done ? '✓' : s.n}</span><span class="hidden sm:inline">${s.label}</span>`;
    btn.setAttribute('aria-current', active ? 'step' : 'false');
    btn.setAttribute('aria-label', `Langkah ${s.n}: ${s.label}${done ? ' (selesai)' : ''}`);
    btn.addEventListener('click', () => {
      set({ step: s.n }, 'step');
      document.getElementById(s.panel).scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
    });
    li.appendChild(btn);
    el.stepper.appendChild(li);
  }
  // <640px hanya panel aktif yang tampil (satu layar); >=640px semua tampil.
  for (const s of STEPS) {
    document.getElementById(s.panel)?.setAttribute('data-active', String(state.step === s.n));
  }
  syncActionBar();
}

// ---------------------------------------------------------------- action bar

function syncActionBar() {
  if (!state.cameraReady) {
    el.actionBar.classList.add('hidden');
    return;
  }
  el.actionBar.classList.remove('hidden');
  let label = 'Lanjut';
  if (sessionRunning) label = 'Batalkan sesi';
  else if (state.step === 2) {
    const filled = state.photos.filter(Boolean).length;
    label = filled && filled === state.photos.length ? 'Lanjut' : 'Mulai sesi';
  } else if (state.step === 4) label = 'Unduh PNG';
  el.actionNext.textContent = label;
  const needsPhotos = state.step >= 3 && !hasResult();
  el.actionNext.disabled = needsPhotos;
  el.actionNext.setAttribute('aria-disabled', String(needsPhotos));
}

el.actionNext.addEventListener('click', () => {
  if (sessionRunning) {
    sessionAbort = true;
    endSession(true);
    announce('Sesi dibatalkan. Kamu bisa mulai lagi kapan saja.');
    return;
  }
  if (state.step === 2) {
    const filled = state.photos.filter(Boolean).length;
    if (filled === state.photos.length) set({ step: 3 }, 'step');
    else el.shoot.click();
    return;
  }
  if (state.step === 4) {
    el.downloadPng.click();
    return;
  }
  set({ step: Math.min(4, state.step + 1) }, 'step');
});

// ---------------------------------------------------------------- bottom sheet

const mounts = {
  timer: { node: el.timerBody, home: el.timerBody.parentElement, title: 'Timer' },
  filter: { node: el.filterGroup, home: el.filterGroup.parentElement, title: 'Filter' },
  emoji: { node: el.emojiBody, home: el.emojiBody.parentElement, title: 'Emoji' },
};

function restoreMounts() {
  for (const m of Object.values(mounts)) {
    if (m.node.parentElement !== m.home) m.home.appendChild(m.node);
  }
}

const sheet = makeOverlay({
  root: el.sheet,
  panel: el.sheetPanel,
  handle: el.sheetHandle,
  onClose: restoreMounts,
});

function openSheet(kind, trigger) {
  const m = mounts[kind];
  if (!m) return;
  restoreMounts();
  el.sheetTitle.textContent = m.title;
  el.sheetBody.replaceChildren(m.node);
  sheet.open(trigger);
  requestAnimationFrame(() => {
    const active = m.node.querySelector('[aria-checked="true"],[aria-selected="true"],[aria-pressed="true"]');
    active?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'auto' });
  });
}

el.openTimer.addEventListener('click', () => openSheet('timer', el.openTimer));
el.openFilter.addEventListener('click', () => openSheet('filter', el.openFilter));
el.openEmoji.addEventListener('click', () => openSheet('emoji', el.openEmoji));
$('sheet-close').addEventListener('click', () => sheet.close());
el.sheet.querySelector('[data-sheet-close]').addEventListener('click', () => sheet.close());
window.addEventListener('resize', () => {
  if (sheet.isOpen() && window.matchMedia('(min-width: 640px)').matches) sheet.close();
});

// ---------------------------------------------------------------- tabs

for (const btn of document.querySelectorAll('[role="tab"][data-tab]')) {
  btn.addEventListener('click', () => {
    for (const b of document.querySelectorAll('[role="tab"][data-tab]')) b.setAttribute('aria-selected', String(b === btn));
    const cam = btn.dataset.tab === 'camera';
    $('tab-camera').classList.toggle('hidden', !cam);
    $('tab-gallery').classList.toggle('hidden', cam);
  });
}

// ---------------------------------------------------------------- timer

const TIMER_PRESETS = [0, 3, 5, 10];

function renderTimers() {
  el.timerGroup.innerHTML = '';
  el.timerGroup.setAttribute('role', 'radiogroup');
  for (const t of TIMER_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = t === 0 ? 'Langsung' : `${t} detik`;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(state.timer === t));
    b.tabIndex = state.timer === t ? 0 : -1;
    b.addEventListener('click', () => {
      set({ timer: t }, 'timer');
      el.timerCustom.value = '';
      el.timerWarning.classList.add('hidden');
    });
    el.timerGroup.appendChild(b);
  }
  wireRadioKeys(el.timerGroup);
}

el.timerCustom.addEventListener('input', () => {
  const raw = Number(el.timerCustom.value);
  if (Number.isNaN(raw)) return;
  const clamped = Math.min(15, Math.max(0, Math.round(raw)));
  if (raw > 15) {
    el.timerCustom.value = '15';
    el.timerWarning.classList.remove('hidden');
  } else {
    el.timerWarning.classList.add('hidden');
  }
  set({ timer: clamped }, 'timer');
});

// ---------------------------------------------------------------- mirror

el.mirrorToggle.addEventListener('click', () => {
  set({ mirror: !state.mirror }, 'mirror');
});

// ---------------------------------------------------------------- session

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function showCountdown(n) {
  const span = el.countdown.querySelector('span');
  el.countdown.classList.remove('hidden');
  el.countdown.classList.add('grid');
  span.textContent = String(n);
  if (reducedMotion()) return;
  span.animate(
    [
      { transform: 'scale(1.5)', opacity: 0 },
      { transform: 'scale(1)', opacity: 1, offset: 0.45 },
      { transform: 'scale(1)', opacity: 1 },
    ],
    { duration: 200, easing: 'ease-out' },
  );
}

function hideCountdown() {
  el.countdown.classList.add('hidden');
  el.countdown.classList.remove('grid');
}

function doFlash() {
  if (reducedMotion()) return;
  el.flash.animate([{ opacity: 0.9 }, { opacity: 0 }], { duration: 120, easing: 'ease-out' });
}

function setShootEnabled(on) {
  el.shoot.disabled = !on;
  el.cancelSession.classList.toggle('hidden', on);
  el.timerCustom.disabled = !on;
  for (const b of el.timerGroup.querySelectorAll('button')) b.disabled = !on;
}

function announce(text) {
  el.sessionStatus.textContent = text;
}

function resetSessionButton() {
  setShootEnabled(!sessionRunning);
  if (sessionRunning) {
    buildSlotRow();
    return;
  }
  const next = state.photos.findIndex((p) => !p);
  el.shoot.textContent = next === -1 ? 'Foto ulang semua' : `Mulai jepret ${state.photos.length - next} foto`;
  buildSlotRow();
  syncActionBar();
}

function buildSlotRow() {
  el.slotRow.innerHTML = '';
  state.photos.forEach((photo, i) => {
    const cell = document.createElement('div');
    cell.className = 'rounded-lg border-2 border-ink/20 bg-paper p-1';

    // ketuk foto = tinjau di tempat (bukan foto ulang)
    const view = document.createElement('button');
    view.type = 'button';
    view.dataset.view = String(i);
    view.className = 'relative block w-full overflow-hidden rounded disabled:opacity-40';
    view.disabled = !photo;
    view.setAttribute('aria-label', `Tinjau foto ${i + 1}`);
    view.setAttribute('aria-controls', 'inspector');
    if (photo) {
      const c = document.createElement('canvas');
      c.width = c.height = 160;
      const cc = c.getContext('2d');
      // thumbnail mentah (mirror + filter ikut diterapkan saat tinjauan)
      cc.drawImage(photo.image, 0, 0, 160, 160);
      c.className = 'aspect-square w-full rounded object-cover';
      view.appendChild(c);
      const zoom = document.createElement('span');
      zoom.className = 'absolute inset-x-1 bottom-1 rounded-full bg-ink/70 px-2 py-0.5 text-[10px] font-bold text-paper';
      zoom.textContent = 'Tinjau';
      view.appendChild(zoom);
    } else {
      const empty = document.createElement('div');
      empty.className = 'flex aspect-square w-full items-center justify-center rounded bg-ink/10 text-2xl text-ink/30';
      empty.textContent = '–';
      empty.setAttribute('aria-hidden', 'true');
      view.appendChild(empty);
    }
    view.addEventListener('click', () => selectInspector(i));

    const retake = document.createElement('button');
    retake.type = 'button';
    retake.dataset.retake = String(i);
    retake.className = 'mt-1 block min-h-11 w-full text-xs font-semibold disabled:opacity-40';
    retake.disabled = !photo || sessionRunning;
    retake.setAttribute('aria-label', `Ulang foto slot ${i + 1}`);
    retake.textContent = `Ulang #${i + 1}`;
    retake.addEventListener('click', () => {
      if (sessionRunning) return;
      runSession([i]);
    });

    cell.append(view, retake);
    el.slotRow.appendChild(cell);
  });
}

el.shoot.addEventListener('click', () => {
  if (sessionRunning) return;
  runSession();
});

el.cancelSession.addEventListener('click', () => {
  sessionAbort = true;
  endSession(true);
  announce('Sesi dibatalkan. Kamu bisa mulai lagi kapan saja.');
});

/** Tampilkan hasil satu foto diam ~1,2 detik, memakai render.js yang sama. */
async function showReviewShot(index, ms = 1200) {
  const tpl = currentTemplate();
  if (!tpl) return;
  const slot = tpl.slots[index];
  try {
    const scratch = createCanvas(tpl, PREVIEW_SCALE);
    renderStrip(scratch.getContext('2d'), tpl, state.photos, [], {
      mirror: state.mirror,
      filterId: state.filterId,
      scale: PREVIEW_SCALE,
      assets,
    });
    el.review.width = Math.max(1, Math.round(slot.w * PREVIEW_SCALE));
    el.review.height = Math.max(1, Math.round(slot.h * PREVIEW_SCALE));
    const rc = el.review.getContext('2d');
    rc.clearRect(0, 0, el.review.width, el.review.height);
    rc.drawImage(
      scratch,
      Math.round(slot.x * PREVIEW_SCALE),
      Math.round(slot.y * PREVIEW_SCALE),
      el.review.width,
      el.review.height,
      0,
      0,
      el.review.width,
      el.review.height,
    );
    el.review.classList.remove('hidden');
  } catch {
    /* kalau render gagal, cukup lewati tinjauan */
    return;
  }
  await sleep(ms);
  el.review.classList.add('hidden');
}

async function runSession(only = null) {
  const tpl = currentTemplate();
  if (!tpl) return;
  let target = only
    ? only.slice()
    : state.photos.map((p, i) => (p ? -1 : i)).filter((i) => i >= 0);
  if (!target.length) {
    set({ photos: tpl.slots.map(() => null), stickers: [], saved: false }, 'reset-photos');
    target = tpl.slots.map((_, i) => i);
  }

  sessionRunning = true;
  sessionAbort = false;
  announced = false;
  set({ reviewMode: false }, 'session-start');
  setShootEnabled(false);
  buildSlotRow();
  syncActionBar();

  const timer = state.timer;
  for (const index of target) {
    if (sessionAbort) break;
    el.stageHint.textContent = `Foto ${target.indexOf(index) + 1} dari ${target.length}`;
    if (timer > 0) {
      if (!announced) {
        announce(`Foto ${target.indexOf(index) + 1} dari ${target.length} dalam ${timer} detik.`);
        announced = true;
      }
      for (let n = timer; n >= 1; n--) {
        if (sessionAbort) break;
        showCountdown(n);
        await sleep(1000);
      }
      hideCountdown();
    }
    if (sessionAbort) break;

    // klip photolive harus berakhir tepat saat jepret
    let clip = null;
    const slot = tpl.slots[index];
    const wantsClip = state.photolive && state.cameraReady;
    if (wantsClip) {
      pl.start(el.video, slot);
      await sleep(1500);
      if (sessionAbort) {
        pl.stop();
        break;
      }
      clip = pl.take();
    }

    doFlash();
    let frame;
    try {
      frame = grabFrame(el.video);
    } catch {
      announce('Kamera belum siap. Tunggu sebentar lalu coba lagi.');
      break;
    }
    const photos = state.photos.slice();
    photos[index] = { image: frame, source: 'camera', clip };
    set({ photos }, 'photo');
    announce(`Foto ${target.indexOf(index) + 1} dari ${target.length} tersimpan.`);
    await showReviewShot(index);
  }

  endSession(sessionAbort);
}

function endSession(aborted) {
  sessionRunning = false;
  sessionAbort = false;
  hideCountdown();
  pl.stop();
  el.review.classList.add('hidden');
  const filled = state.photos.filter(Boolean).length;
  const complete = filled === state.photos.length && filled > 0;
  set({ reviewMode: complete }, 'session-end');
  resetSessionButton();
  el.stageHint.textContent = 'Posisi kamera';
  if (!aborted) {
    if (complete) {
      announce('Semua slot terisi. Ketuk foto buat meninjau, atau Ulang di slot yang mau diulang.');
    } else announce(`Slot terisi ${filled} dari ${state.photos.length}.`);
  }
  // buka tinjauan otomatis begitu semua slot terisi
  if (complete) selectInspector(state.photos.findIndex(Boolean));
  syncActionBar();
}

// ---------------------------------------------------------------- gallery

function buildGallerySlots() {
  const tpl = currentTemplate();
  el.gallerySlots.innerHTML = '';
  tpl.slots.forEach((slot, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'relative overflow-hidden rounded-lg border-2 border-ink/20 bg-paper p-1 text-xs font-semibold';
    const has = state.photos[i];
    b.innerHTML = `<div class="aspect-square w-full rounded bg-ink/10"></div><span class="mt-1 block">${has ? 'Ganti' : 'Pilih'} #${i + 1}</span>`;
    b.setAttribute('aria-label', `Pilih foto galeri untuk slot ${i + 1}`);
    if (has) {
      const c = document.createElement('canvas');
      c.width = 80;
      c.height = 80;
      const cc = c.getContext('2d');
      cc.drawImage(has.image, 0, 0, 80, 80);
      b.querySelector('div').replaceWith(c);
      c.className = 'aspect-square w-full rounded object-cover';
    }
    b.addEventListener('click', () => {
      el.galleryInput.dataset.slot = String(i);
      el.galleryInput.value = '';
      el.galleryInput.click();
    });
    el.gallerySlots.appendChild(b);
  });
}

el.galleryInput.addEventListener('change', async () => {
  const file = el.galleryInput.files?.[0];
  if (!file) return;
  const index = Number(el.galleryInput.dataset.slot || 0);
  el.galleryError.classList.add('hidden');
  try {
    const bitmap = await readGalleryImage(file);
    const photos = state.photos.slice();
    photos[index] = { image: bitmap, source: 'gallery', clip: null };
    set({ photos }, 'gallery');
    scheduleDraw();
    buildGallerySlots();
    announce(`Slot ${index + 1} diisi dari galeri. Foto galeri tidak punya klip Photolive.`);
  } catch (e) {
    el.galleryError.textContent = e.message || 'File gagal dibaca.';
    el.galleryError.classList.remove('hidden');
  }
});

// ---------------------------------------------------------------- filters

function toastFilterName(name) {
  el.filterToast.textContent = name;
  el.filterToast.classList.remove('hidden');
  clearTimeout(toastFilterName.timer);
  toastFilterName.timer = setTimeout(() => el.filterToast.classList.add('hidden'), 1200);
}

function renderFilters() {
  el.filterGroup.innerHTML = '';
  for (const f of FILTERS) {
    const active = f.id === state.filterId;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pick';
    b.dataset.filterId = f.id;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(active));
    b.setAttribute('aria-label', `Filter ${f.name}`);
    b.tabIndex = active ? 0 : -1;
    b.innerHTML = `${pickBadge()}
      <span class="block h-12 w-12 rounded-md border border-ink/30 bg-gradient-to-br from-[#e9c46a] to-[#8B1426]" style="filter:${cssFilterById(f.id)}" aria-hidden="true"></span>
      <span class="filter-name text-xs ${active ? 'font-bold' : 'font-semibold'}">${f.name}</span>`;
    b.addEventListener('click', () => {
      set({ filterId: f.id }, 'filter');
      applyPreviewFilter();
      toastFilterName(f.name);
    });
    el.filterGroup.appendChild(b);
  }
  wireRadioKeys(el.filterGroup);
  scrollActiveIntoView(el.filterGroup);
}

function applyPreviewFilter() {
  el.video.style.filter = cssFilterById(state.filterId);
  // mirror di preview kamera pakai CSS, hasil capture tetap mentah.
  // Render strip memakai boolean mirror yang sama, jadi preview = strip.
  el.video.style.transform = state.mirror ? 'scaleX(-1)' : 'none';
}

// ---------------------------------------------------------------- emoji

let activeEmojiTab = EMOJI_TABS[0].id;

function renderEmojiTabs() {
  el.emojiTabs.innerHTML = '';
  for (const t of EMOJI_TABS) {
    const active = t.id === activeEmojiTab;
    const b = document.createElement('button');
    b.type = 'button';
    b.role = 'tab';
    b.className = 'chip shrink-0';
    b.setAttribute('aria-selected', String(active));
    b.tabIndex = active ? 0 : -1;
    b.textContent = t.name;
    b.addEventListener('click', () => {
      activeEmojiTab = t.id;
      renderEmojiTabs();
      renderEmojiGrid();
    });
    b.addEventListener('keydown', (ev) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(ev.key)) return;
      ev.preventDefault();
      const tabs = [...el.emojiTabs.querySelectorAll('[role="tab"]')];
      const i = tabs.indexOf(b);
      tabs[(i + (ev.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length].focus();
      tabs[(i + (ev.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length].click();
    });
    el.emojiTabs.appendChild(b);
  }
  scrollActiveIntoView(el.emojiTabs);
}

function renderEmojiGrid() {
  const tab = EMOJI_TABS.find((t) => t.id === activeEmojiTab);
  el.emojiGrid.innerHTML = '';
  for (const emoji of tab.items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'flex h-11 w-full items-center justify-center rounded-lg border-2 border-transparent text-2xl hover:border-ink/20';
    b.textContent = emoji;
    b.setAttribute('aria-label', `Tambah stiker ${emoji}`);
    b.addEventListener('click', () => addSticker(emoji));
    el.emojiGrid.appendChild(b);
  }
}

function addSticker(emoji) {
  if (!canAdd(state.stickers)) {
    el.stickerInfo.textContent = `Sudah ${MAX_STICKERS} stiker, batas maksimal. Hapus dulu salah satu.`;
    return;
  }
  const tpl = currentTemplate();
  const s = createSticker(emoji, tpl);
  const stickers = [...state.stickers, s];
  selectedStickerId = s.id;
  set({ stickers }, 'sticker-add');
  renderStickerTools();
  scheduleDraw();
  if (sheet.isOpen()) sheet.close();
}

function renderStickerTools() {
  const s = state.stickers.find((x) => x.id === selectedStickerId);
  el.stickerTools.classList.toggle('hidden', !s);
  if (!s) return;
  el.stickerTools.innerHTML = '';
  const mk = (label, fn, aria) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = label;
    b.setAttribute('aria-label', aria);
    b.addEventListener('click', fn);
    el.stickerTools.appendChild(b);
  };
  mk('−', () => resizeSticker(-16), 'Perkecil stiker terpilih');
  mk('+', () => resizeSticker(16), 'Perbesar stiker terpilih');
  mk('Putar', () => {
    rotate(s, 15);
    scheduleDraw();
  }, 'Putar stiker 15 derajat');
  mk('Hapus', () => removeSticker(s.id), 'Hapus stiker terpilih');
  el.stickerTools.classList.remove('hidden');
  el.stickerTools.classList.add('flex');
}

function resizeSticker(delta) {
  const s = state.stickers.find((x) => x.id === selectedStickerId);
  if (!s) return;
  resize(s, delta, currentTemplate());
  scheduleDraw();
}

function removeSticker(id) {
  set({ stickers: state.stickers.filter((s) => s.id !== id) }, 'sticker-remove');
  if (selectedStickerId === id) selectedStickerId = null;
  renderStickerTools();
  scheduleDraw();
}

// drag via Pointer Events pada canvas
let drag = null;

function canvasPoint(ev) {
  const tpl = currentTemplate();
  const rect = el.canvas.getBoundingClientRect();
  // koordinat canvas internal = tpl * PREVIEW_SCALE, jadi kembalikan ke ruang tpl.
  return {
    px: ((ev.clientX - rect.left) / rect.width) * tpl.width,
    py: ((ev.clientY - rect.top) / rect.height) * tpl.height,
  };
}

function hitTest(px, py) {
  const tpl = currentTemplate();
  for (let i = state.stickers.length - 1; i >= 0; i--) {
    const s = state.stickers[i];
    const cx = (s.x / 100) * tpl.width;
    const cy = (s.y / 100) * tpl.height;
    if (Math.abs(px - cx) <= s.size / 2 && Math.abs(py - cy) <= s.size / 2) return s;
  }
  return null;
}

el.canvas.addEventListener('pointerdown', (ev) => {
  if (!state.stickers.length) return; // tanpa stiker, canvas boleh di-scroll
  const { px, py } = canvasPoint(ev);
  const s = hitTest(px, py);
  selectedStickerId = s?.id || null;
  renderStickerTools();
  scheduleDraw();
  if (!s) return;
  try {
    el.canvas.setPointerCapture(ev.pointerId);
  } catch {
    /* pointer sintetis tanpa capture aktif */
  }
  drag = { id: s.id, px, py };
});

el.canvas.addEventListener('pointermove', (ev) => {
  if (!drag) return;
  const s = state.stickers.find((x) => x.id === drag.id);
  if (!s) return;
  const tpl = currentTemplate();
  const { px, py } = canvasPoint(ev);
  move(s, ((px - drag.px) / tpl.width) * 100, ((py - drag.py) / tpl.height) * 100, tpl);
  drag.px = px;
  drag.py = py;
  scheduleDraw();
});

el.canvas.addEventListener('pointerup', () => {
  drag = null;
});

el.canvas.addEventListener('focus', () => {
  if (!selectedStickerId && state.stickers.length) {
    selectedStickerId = state.stickers[0].id;
    renderStickerTools();
    scheduleDraw();
  }
});

el.canvas.addEventListener('keydown', (ev) => {
  const s = state.stickers.find((x) => x.id === selectedStickerId);
  if (!s) return;
  const tpl = currentTemplate();
  const stepPx = ev.shiftKey ? 10 : 2;
  const handled = ['Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', '_', 'Delete', 'Backspace'];
  if (!handled.includes(ev.key)) return;
  if (ev.key === 'Tab') {
    // Tab di dalam canvas memutar pilihan stiker, bukan pindah fokus.
    const list = state.stickers;
    const idx = list.findIndex((x) => x.id === selectedStickerId);
    selectedStickerId = list[(idx + (ev.shiftKey ? -1 : 1) + list.length) % list.length].id;
    renderStickerTools();
    scheduleDraw();
    ev.preventDefault();
    return;
  }
  ev.preventDefault();
  if (ev.key === 'ArrowLeft') move(s, (-stepPx / tpl.width) * 100, 0, tpl);
  if (ev.key === 'ArrowRight') move(s, (stepPx / tpl.width) * 100, 0, tpl);
  if (ev.key === 'ArrowUp') move(s, 0, (-stepPx / tpl.height) * 100, tpl);
  if (ev.key === 'ArrowDown') move(s, 0, (stepPx / tpl.height) * 100, tpl);
  if (ev.key === '+' || ev.key === '=') resize(s, 8, tpl);
  if (ev.key === '-' || ev.key === '_') resize(s, -8, tpl);
  if (ev.key === 'Delete' || ev.key === 'Backspace') {
    removeSticker(s.id);
    return;
  }
  scheduleDraw();
});

// ---------------------------------------------------------------- tinjau foto (inline)
// Tanpa modal: tinjauan tampil di kartu yang sama, tepat di bawah strip.
// Jadi user tidak pindah layar dan tidak salah ketuk jadi foto ulang.

let inspRaf = null;
let inspFrame = 0;
let inspPlaying = false;
let inspLast = 0;
let inspIndex = -1;
let inspTarget = 'slot'; // 'slot' | 'strip'

function clipLengthAt(index) {
  const p = state.photos[index];
  return p?.clip ? p.clip.length : 0;
}

function inscpectOpen() {
  return !el.inspector.classList.contains('hidden');
}

function updateInspectorChrome() {
  const tpl = currentTemplate();
  const filled = state.photos.filter(Boolean).length;
  const total = tpl.slots.length;
  const clips = inspTarget === 'slot' ? clipLengthAt(inspIndex) > 1 : hasClips(state.photos);
  const hasTarget = inspTarget === 'slot' ? Boolean(state.photos[inspIndex]) : filled > 0;

  el.inspTitle.textContent = inspTarget === 'slot' ? `Tinjau foto ${inspIndex + 1}` : 'Tinjau strip';
  el.inspCount.textContent = `${filled} dari ${total} foto terisi`;
  el.inspModes.classList.toggle('hidden', !clips);
  el.inspMotion.classList.toggle('hidden', !clips);
  el.inspStill.classList.toggle('hidden', !clips);
  el.inspRetake.classList.toggle('hidden', inspTarget !== 'slot' || !hasTarget || sessionRunning);
  el.inspRetake.textContent = `Ulang foto ${inspIndex + 1}`;
  el.inspNote.textContent = !hasTarget
    ? 'Slot ini masih kosong. Jepret dulu, atau pilih dari galeri.'
    : clips
      ? 'Ada klip Photolive. Pilih Gerak buat lihat versi bergerak.'
      : 'Foto tampil diam. Mirror dan filter yang aktif sudah ikut di sini.';
  el.inspCanvas.setAttribute(
    'aria-label',
    inspTarget === 'slot'
      ? `Tinjauan foto ${inspIndex + 1}, mirror ${state.mirror ? 'nyala' : 'mati'}, filter ${filterById(state.filterId).name}`
      : `Tinjauan strip, ${filled} dari ${total} foto terisi`,
  );

  // pemilih foto: satu tombol per slot, plus opsi lihat seluruh strip
  el.inspPick.replaceChildren();
  tpl.slots.forEach((_, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.inspPick = String(i);
    b.className = 'chip min-w-11 flex-1 justify-center px-0 text-xs';
    b.disabled = !state.photos[i];
    b.textContent = String(i + 1);
    b.setAttribute('aria-label', `Tinjau foto ${i + 1}`);
    b.setAttribute('aria-pressed', String(inspTarget === 'slot' && inspIndex === i));
    b.addEventListener('click', () => selectInspector(i));
    el.inspPick.appendChild(b);
  });
  const stripBtn = document.createElement('button');
  stripBtn.type = 'button';
  stripBtn.dataset.inspPick = 'strip';
  stripBtn.className = 'chip min-w-11 flex-1 justify-center px-2 text-xs';
  stripBtn.disabled = filled === 0;
  stripBtn.textContent = 'Strip';
  stripBtn.setAttribute('aria-label', 'Tinjau seluruh strip');
  stripBtn.setAttribute('aria-pressed', String(inspTarget === 'strip'));
  stripBtn.addEventListener('click', () => selectInspector('strip'));
  el.inspPick.appendChild(stripBtn);
}

function renderInspector(frame = null) {
  const tpl = currentTemplate();
  if (!tpl || !inscpectOpen()) return;
  const c = el.inspCanvas;
  try {
    if (inspTarget === 'strip') {
      if (c.width !== tpl.width || c.height !== tpl.height) {
        c.width = tpl.width;
        c.height = tpl.height;
      }
      renderStrip(c.getContext('2d'), tpl, state.photos, state.stickers, {
        mirror: state.mirror,
        filterId: state.filterId,
        scale: 1,
        assets,
        clipFrame: frame,
      });
    } else {
      const slot = tpl.slots[inspIndex];
      const photo = state.photos[inspIndex];
      if (!slot) return;
      if (c.width !== slot.w || c.height !== slot.h) {
        c.width = slot.w;
        c.height = slot.h;
      }
      renderSlotOnly(c.getContext('2d'), tpl, photo, slot, {
        mirror: state.mirror,
        filterId: state.filterId,
        scale: 1,
        clipFrame: frame,
      });
    }
    renderError(false);
  } catch (e) {
    renderError(true);
    el.inspNote.textContent = `Render gagal: ${e.message}`;
  }
}

function stopInspectMotion(keepIndex = true) {
  inspPlaying = false;
  if (inspRaf) cancelAnimationFrame(inspRaf);
  inspRaf = null;
  inspFrame = 0;
  el.inspStill.setAttribute('aria-pressed', 'true');
  el.inspMotion.setAttribute('aria-pressed', 'false');
  renderInspector(null);
  if (!keepIndex) inspIndex = -1;
}

function tickInspectMotion(now) {
  if (!inspPlaying) return;
  if (document.hidden) {
    inspRaf = requestAnimationFrame(tickInspectMotion);
    return;
  }
  if (now - inspLast >= 100) {
    inspLast = now;
    const len = Math.max(inspTarget === 'slot' ? clipLengthAt(inspIndex) : clipFrameCountAll(), 1);
    inspFrame = (inspFrame + 1) % len;
    renderInspector(inspFrame);
  }
  inspRaf = requestAnimationFrame(tickInspectMotion);
}

function clipFrameCountAll() {
  return Math.max(...state.photos.map((p) => (p?.clip ? p.clip.length : 0)), 1);
}

function selectInspector(target) {
  if (typeof target === 'number') {
    if (!state.photos[target]) return;
    inspTarget = 'slot';
    inspIndex = target;
  } else {
    inspTarget = 'strip';
  }
  if (inspPlaying) {
    inspPlaying = false;
    if (inspRaf) cancelAnimationFrame(inspRaf);
    inspRaf = null;
    el.inspStill.setAttribute('aria-pressed', 'true');
    el.inspMotion.setAttribute('aria-pressed', 'false');
  }
  inspFrame = 0;
  el.inspector.classList.remove('hidden');
  el.stripView.classList.add('hidden');
  updateInspectorChrome();
  renderInspector(null);
  // di HP kartu menyusut; geser sedikit supaya seluruh tinjauan + tombolnya kelihatan
  el.inspector.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  el.inspClose.focus({ preventScroll: true });
}

function closeInspector() {
  stopInspectMotion(false);
  el.inspector.classList.add('hidden');
  el.stripView.classList.remove('hidden');
}

el.inspClose.addEventListener('click', closeInspector);
el.inspStill.addEventListener('click', () => stopInspectMotion(true));
el.inspMotion.addEventListener('click', () => {
  if (inspPlaying) {
    stopInspectMotion(true);
    return;
  }
  const clips = inspTarget === 'slot' ? clipLengthAt(inspIndex) > 1 : hasClips(state.photos);
  if (!clips) return;
  inspPlaying = true;
  inspLast = 0;
  el.inspMotion.setAttribute('aria-pressed', 'true');
  el.inspStill.setAttribute('aria-pressed', 'false');
  inspRaf = requestAnimationFrame(tickInspectMotion);
});
el.inspRetake.addEventListener('click', () => {
  if (sessionRunning || inspTarget !== 'slot' || !state.photos[inspIndex]) return;
  closeInspector();
  runSession([inspIndex]);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (inspRaf) cancelAnimationFrame(inspRaf);
    inspRaf = null;
  } else if (inspPlaying && inscpectOpen()) {
    inspLast = 0;
    inspRaf = requestAnimationFrame(tickInspectMotion);
  }
});

// ---------------------------------------------------------------- save

el.downloadPng.addEventListener('click', async () => {
  const tpl = currentTemplate();
  if (!hasResult()) {
    el.saveStatus.textContent = 'Belum ada foto. Jepret atau pilih dari galeri dulu.';
    return;
  }
  el.downloadPng.disabled = true;
  el.saveStatus.textContent = 'Menyiapkan PNG…';
  try {
    const { blob, filename } = await exportPng(tpl, state.photos, state.stickers, {
      mirror: state.mirror,
      filterId: state.filterId,
    });
    download(blob, filename);
    set({ saved: true });
    el.saveStatus.textContent = `PNG tersimpan (${(blob.size / 1024).toFixed(0)} KB).`;
  } catch (e) {
    el.saveStatus.textContent = `Gagal bikin PNG: ${e.message}`;
  } finally {
    el.downloadPng.disabled = false;
  }
});

el.photoliveToggle.addEventListener('click', () => {
  set({ photolive: !state.photolive }, 'photolive');
});

for (const b of document.querySelectorAll('[data-gif-size]')) {
  b.addEventListener('click', () => {
    gifSize = b.dataset.gifSize;
    for (const o of document.querySelectorAll('[data-gif-size]')) o.setAttribute('aria-pressed', String(o === b));
  });
}

el.downloadGif.addEventListener('click', async () => {
  const tpl = currentTemplate();
  if (!hasClips(state.photos)) {
    el.gifError.textContent = 'Belum ada klip Photolive. Nyalakan Photolive lalu jepret ulang 3 fotonya.';
    el.gifError.classList.remove('hidden');
    return;
  }
  el.gifError.classList.add('hidden');
  el.gifProgressBox.classList.remove('hidden');
  el.downloadGif.disabled = true;
  gifAbort = new AbortController();
  try {
    const { blob, filename } = await exportGif(
      {
        tpl,
        photos: state.photos,
        stickers: state.stickers,
        mirror: state.mirror,
        filterId: state.filterId,
        size: gifSize,
      },
      (v) => {
        el.gifProgressBar.style.width = `${Math.round(v * 100)}%`;
        el.gifProgressText.textContent = `${Math.round(v * 100)}%`;
      },
      gifAbort.signal,
    );
    download(blob, filename);
    set({ saved: true });
    el.gifProgressText.textContent = `GIF siap (${(blob.size / 1024).toFixed(0)} KB).`;
    el.saveStatus.textContent = `Photolive ${gifSize === 'small' ? 'kecil' : 'normal'} tersimpan.`;
  } catch (e) {
    if (e.name === 'AbortError') {
      el.gifProgressText.textContent = 'Dibatalkan.';
    } else {
      el.gifError.textContent = `GIF gagal: ${e.message}. Coba unduh PNG saja.`;
      el.gifError.classList.remove('hidden');
    }
  } finally {
    el.downloadGif.disabled = false;
    el.gifProgressBox.classList.add('hidden');
    el.gifProgressBar.style.width = '0%';
    gifAbort = null;
  }
});

el.gifCancel.addEventListener('click', () => gifAbort?.abort());

el.again.addEventListener('click', () => {
  set({ photos: currentTemplate().slots.map(() => null), stickers: [], saved: false, reviewMode: false }, 'again');
  selectedStickerId = null;
  scheduleDraw();
  buildGallerySlots();
  renderStickerTools();
  resetSessionButton();
  announce('Siap foto lagi.');
  set({ step: 2 });
});

el.changeStrip.addEventListener('click', () => {
  set(
    { photos: currentTemplate().slots.map(() => null), stickers: [], saved: false, reviewMode: false, templateId: null },
    'change-strip',
  );
  el.tplGrid.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
  set({ step: 1 });
});

window.addEventListener('beforeunload', (e) => {
  if (hasResult() && !state.saved) {
    e.preventDefault();
    e.returnValue = '';
  }
});

// ---------------------------------------------------------------- sync UI

function syncUI() {
  el.mirrorToggle.setAttribute('aria-checked', String(state.mirror));
  const knob = el.mirrorToggle.querySelector('[data-knob]');
  knob.classList.toggle('bg-maroon', state.mirror);
  knob.classList.toggle('bg-ink/20', !state.mirror);
  knob.querySelector('span').style.transform = state.mirror ? 'translateX(20px)' : 'translateX(0)';

  el.photoliveToggle.setAttribute('aria-checked', String(state.photolive));
  const pknob = el.photoliveToggle.querySelector('[data-knob]');
  pknob.classList.toggle('bg-maroon', state.photolive);
  pknob.classList.toggle('bg-ink/20', !state.photolive);
  pknob.querySelector('span').style.transform = state.photolive ? 'translateX(20px)' : 'translateX(0)';

  for (const b of el.timerGroup.querySelectorAll('button')) {
    const label = b.textContent;
    const value = label === 'Langsung' ? 0 : Number.parseInt(label, 10);
    const on = state.timer === value;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  el.openTimerLabel.textContent = `Timer: ${state.timer === 0 ? 'langsung' : `${state.timer} detik`}`;
  el.openFilterLabel.textContent = `Filter: ${filterById(state.filterId).name}`;

  for (const b of el.filterGroup.querySelectorAll('[role="radio"]')) {
    const on = b.dataset.filterId === state.filterId;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
    const nameEl = b.querySelector('.filter-name');
    if (nameEl) nameEl.className = `filter-name text-xs ${on ? 'font-bold' : 'font-semibold'}`;
  }
  for (const b of document.querySelectorAll('[data-gif-size]')) b.setAttribute('aria-pressed', String(b.dataset.gifSize === gifSize));

  const showGif = state.photolive;
  el.gifControls.classList.toggle('hidden', !showGif);
  el.gifHint.textContent = !showGif
    ? 'Photolive mati. Nyalakan di langkah 2 sebelum jepret kalau mau GIF.'
    : hasClips(state.photos)
      ? 'Klip siap. Pilih ukuran lalu unduh.'
      : 'Belum ada klip. Jepret ulang di langkah 2 dengan Photolive nyala.';
  el.photoliveNote.textContent = state.photolive
    ? 'Photolive nyala. Foto baru akan punya klip ~1,5 detik. Foto dari galeri dan foto lama tetap diam.'
    : 'Photolive mati. Foto tanpa klip akan tampil diam di GIF.';
  renderStepper();
  resetSessionButton();
  applyPreviewFilter();
  // geser hanya area strip yang ada stikernya
  el.canvas.style.touchAction = state.stickers.length ? 'none' : 'pan-y';
  // tinjauan ikut berubah saat mirror/filter/stiker/foto berubah
  if (inscpectOpen()) {
    updateInspectorChrome();
    if (inspPlaying) renderInspector(inspFrame);
    else renderInspector(null);
  }
}

subscribe(() => {
  syncUI();
  if (drag === null) scheduleDraw();
});

// ---------------------------------------------------------------- init

async function init() {
  const res = await fetch('templates.json');
  const data = await res.json();
  const templates = data.templates;
  set({ templates, templateId: templates[0]?.id ?? null });
  assets = await preloadTemplate(templates[0]);

  buildTemplateGrid();
  renderTimers();
  renderFilters();
  renderEmojiTabs();
  renderEmojiGrid();
  buildGallerySlots();
  syncUI();
  draw();

  el.renderRetry.addEventListener('click', () => draw());
  el.actionBar.classList.add('hidden');

  // gerbang ketat: tanpa kamera, jalur galeri juga tertutup
  if (!supported()) {
    showGateError('notfound');
    set({ cameraReady: false });
  } else if (!isSecure()) {
    showGateError('insecure');
    set({ cameraReady: false });
  }
  // izin TIDAK diminta otomatis. User harus klik "Izinkan kamera".
  el.gateBtn.textContent = 'Izinkan kamera';

  window.addEventListener('resize', fitStage);
  window.addEventListener('orientationchange', () => setTimeout(fitStage, 120));

  if (el.timerCustom.value === '') el.timerCustom.placeholder = 'misal 7';
}

init();
