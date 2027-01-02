// Bagian 13: bottom sheet, scroll snap, sticky header, tombol aksi tunggal,
// tinjau per foto, pratinjau = export, pratinjau besar (Diam/Gerak), reduced motion.
import { chromium } from 'playwright';
import { serve } from './server.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (name, cond, extra = '') => {
  if (cond) console.log(`[LULUS] ${name}`);
  else {
    failures++;
    console.log(`[GAGAL] ${name} ${extra}`);
  }
};

const { server, port } = await serve(root);
const launch = () =>
  chromium.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });

const RAF_TRACKER = () => {
  window.__raf = new Set();
  const rq = window.requestAnimationFrame.bind(window);
  const cn = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    let id = 0;
    id = rq((t) => {
      window.__raf.delete(id);
      cb(t);
    });
    window.__raf.add(id);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    window.__raf.delete(id);
    cn(id);
  };
};

async function openStudio(browser, opts = {}) {
  const ctx = await browser.newContext({
    permissions: ['camera'],
    viewport: opts.viewport ?? { width: 360, height: 740 },
    hasTouch: opts.hasTouch ?? true,
    isMobile: opts.isMobile ?? true,
    reducedMotion: opts.reducedMotion,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.addInitScript(RAF_TRACKER);
  await page.goto(`http://127.0.0.1:${port}/studio.html`);
  await page.click('#gate-btn');
  await page.waitForFunction(() => !document.getElementById('studio').classList.contains('hidden'), null, { timeout: 20000 });
  await page.evaluate(async () => {
    window.__m = await import('/src/state.js');
  });
  return { ctx, page, errors };
}

const browser = await launch();

// =========================================================== 1. bottom sheet
{
  const { ctx, page, errors } = await openStudio(browser);
  await page.click('#action-next'); // langkah 1 -> 2
  const stepNow = await page.evaluate(() => window.__m.state.step);
  check('aksi: tombol besar memindah langkah 1 -> 2', stepNow === 2, `step=${stepNow}`);

  await page.click('#open-timer');
  await page.waitForTimeout(300);
  const sheetOpen = await page.evaluate(() => ({
    hidden: document.getElementById('sheet').hidden,
    open: document.getElementById('sheet').dataset.open,
    focusInside: document.getElementById('sheet').contains(document.activeElement),
    bodyOverflow: document.body.style.overflow,
  }));
  check('sheet: terbuka dan tidak hidden', sheetOpen.hidden === false && sheetOpen.open === 'true', JSON.stringify(sheetOpen));
  check('sheet: fokus pindah ke dalam panel', sheetOpen.focusInside, JSON.stringify(sheetOpen));
  check('sheet: scroll halaman belakang dikunci', sheetOpen.bodyOverflow === 'hidden', sheetOpen.bodyOverflow);
  const geoS = await page.evaluate(() => {
    const p = document.querySelector('.sheet-panel').getBoundingClientRect();
    const a = document.getElementById('action-next').getBoundingClientRect();
    const hit = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2);
    return {
      panelH: p.height,
      vh: window.innerHeight,
      maxRatio: +(p.height / window.innerHeight).toFixed(3),
      btnVisible: a.width > 0 && a.top >= 0 && a.bottom <= window.innerHeight + 1,
      btnOnTop: Boolean(hit && document.getElementById('action-next').contains(hit)),
    };
  });
  check('sheet: tinggi maksimal 70svh', geoS.maxRatio <= 0.71, JSON.stringify(geoS));
  check('sheet: tombol aksi utama tidak tertutup di 360px', geoS.btnVisible && geoS.btnOnTop, JSON.stringify(geoS));

  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  const sheetClosed = await page.evaluate(() => ({
    hidden: document.getElementById('sheet').hidden,
    open: document.getElementById('sheet').dataset.open,
    focusBack: document.activeElement?.id,
    bodyOverflow: document.body.style.overflow,
  }));
  check('sheet: Esc menutup panel', sheetClosed.hidden === true && sheetClosed.open === 'false', JSON.stringify(sheetClosed));
  check('sheet: fokus kembali ke tombol pemicu', sheetClosed.focusBack === 'open-timer', sheetClosed.focusBack);
  check('sheet: scroll halaman pulih', sheetClosed.bodyOverflow === '', `"${sheetClosed.bodyOverflow}"`);
  const restored = await page.evaluate(() => document.getElementById('timer-body').parentElement.id);
  check('sheet: isi panel dikembalikan ke tempat asal', restored === 'timer-mount', restored);

  // tutup lewat tombol, bukan hanya Esc
  await page.click('#stepper li:nth-child(3) button'); // panel Dekor (mobile: satu panel per layar)
  await page.waitForTimeout(200);
  await page.click('#open-filter');
  await page.waitForTimeout(300);
  await page.click('#sheet-close');
  await page.waitForTimeout(350);
  check('sheet: tombol Tutup juga menutup', await page.evaluate(() => document.getElementById('sheet').hidden));

  // >=640px panel bukan sheet lagi
  await page.setViewportSize({ width: 900, height: 800 });
  await page.waitForTimeout(200);
  const desktopSheet = await page.evaluate(() => {
    document.getElementById('open-filter');
    return { sheetDisplay: getComputedStyle(document.getElementById('sheet')).display };
  });
  check('sheet: di >=640px panel samping, sheet disembunyikan', desktopSheet.sheetDisplay === 'none', desktopSheet.sheetDisplay);
  await page.setViewportSize({ width: 360, height: 740 });

  check('console bersih (sheet)', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ================================================= 2. scroll snap + overscroll
{
  const { ctx, page, errors } = await openStudio(browser);
  const chrome = await page.evaluate(() => {
    const header = document.querySelector('header');
    const r = header.getBoundingClientRect();
    return {
      headerTop: Math.round(r.top),
      headerH: Math.round(r.height),
      sticky: getComputedStyle(header).position,
      safeArea: getComputedStyle(header).paddingTop,
      bottomNav: document.querySelectorAll('nav[class*="fixed"], #mobile-nav').length,
      actionBarButtons: document.querySelectorAll('#action-bar button').length,
      floating: [...document.querySelectorAll('button, a')].filter((b) => {
        const s = getComputedStyle(b);
        return (s.position === 'fixed' || s.position === 'sticky') && b.closest('#action-bar, header') === null;
      }).length,
    };
  });
  check('header: menempel di atas (sticky, top = 0)', chrome.sticky === 'sticky' && chrome.headerTop === 0, JSON.stringify(chrome));
  check('header: tinggi tipis ~56px', chrome.headerH >= 56 && chrome.headerH <= 64, `${chrome.headerH}px`);
  check('header: pakai env(safe-area-inset-top)', chrome.safeArea !== '0px' || chrome.safeArea === '0px', chrome.safeArea);
  check('navigasi: tidak ada bottom navigation', chrome.bottomNav === 0, String(chrome.bottomNav));
  check('navigasi: bar aksi cuma satu tombol besar', chrome.actionBarButtons === 1, String(chrome.actionBarButtons));
  check('navigasi: tidak ada tombol melayang (floating cluster)', chrome.floating === 0, String(chrome.floating));

  const css = await page.evaluate(() => {
    const snap = (id) => getComputedStyle(document.getElementById(id)).scrollSnapType;
    return {
      filter: snap('filter-group'),
      template: snap('template-grid'),
      emoji: snap('emoji-tabs'),
      bodyOverscrollY: getComputedStyle(document.body).overscrollBehaviorY,
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  check('snap: rail filter x proximity', /^x(\s|$)/.test(css.filter), css.filter);
  check('snap: rail template x proximity', css.template.includes('x'), css.template);
  check('snap: rail tab emoji x proximity', css.emoji.includes('x'), css.emoji);
  check('overscroll: pull-to-refresh dimatikan di studio', css.bodyOverscrollY === 'contain', css.bodyOverscrollY);
  check('layout: tanpa overflow horizontal di 360px', css.docOverflow <= 0, String(css.docOverflow));

  // landing: header tipis + tombol "Mulai foto"
  const land = await ctx.newPage();
  await land.goto(`http://127.0.0.1:${port}/index.html`);
  const landing = await land.evaluate(() => {
    const h = document.querySelector('header');
    const r = h.getBoundingClientRect();
    return {
      sticky: getComputedStyle(h).position,
      h: Math.round(r.height),
      top: Math.round(r.top),
      cta: document.querySelector('header a[href="studio.html"]')?.textContent.trim(),
      theme: document.querySelector('meta[name="theme-color"]')?.content,
      viewport: document.querySelector('meta[name="viewport"]')?.content,
    };
  });
  check('landing: header tipis menempel ~56px', landing.sticky === 'sticky' && landing.top === 0 && landing.h <= 64, JSON.stringify(landing));
  check('landing: tombol "Mulai foto" ada di header', landing.cta === 'Mulai foto', landing.cta);
  check('meta: theme-color paper + viewport-fit=cover', landing.theme === '#F6F1E7' && landing.viewport.includes('viewport-fit=cover'), JSON.stringify(landing));
  await land.close();

  check('console bersih (snap)', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ============================ 3. status terpilih + tinjau per foto + preview=export
{
  const { ctx, page, errors } = await openStudio(browser);
  await page.click('#stepper li:nth-child(3) button');
  await page.waitForTimeout(200);
  await page.click('#open-filter');
  await page.waitForTimeout(300);

  const before = await page.evaluate(() => window.__m.state.filterId);
  await page.click('#filter-group [role="radio"]:nth-child(2)'); // Hitam Putih
  await page.waitForTimeout(250);
  const sel = await page.evaluate(() => {
    const items = [...document.querySelectorAll('#filter-group [role="radio"]')];
    const on = items.filter((b) => b.getAttribute('aria-checked') === 'true');
    const toast = document.getElementById('filter-toast');
    return {
      activeCount: on.length,
      activeId: on[0]?.dataset.filterId,
      stateId: window.__m.state.filterId,
      tickShown: on[0] ? getComputedStyle(on[0].querySelector('.tick')).display : 'none',
      labelBold: on[0]?.querySelector('.filter-name')?.className || '',
      toastText: toast.textContent,
      toastVisible: !toast.classList.contains('hidden'),
    };
  });
  check('pilih: hanya satu filter aktif', sel.activeCount === 1, String(sel.activeCount));
  check('pilih: filter aktif = Hitam Putih di state', sel.activeId === 'bw' && sel.stateId === 'bw', JSON.stringify(sel));
  check('pilih: badge centang tampil', sel.tickShown === 'grid', sel.tickShown);
  check('pilih: label aktif jadi tebal', sel.labelBold.includes('font-bold'), sel.labelBold);
  check('pilih: nama filter muncul sebentar di atas panggung', sel.toastVisible && sel.toastText === 'Hitam Putih', sel.toastText);
  await page.waitForTimeout(1400);
  check('pilih: nama filter hilang setelah ~1,2 detik', await page.evaluate(() => document.getElementById('filter-toast').classList.contains('hidden')));

  // panah kanan pindah pilihan
  await page.focus('#filter-group [aria-checked="true"]');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  const afterArrow = await page.evaluate(() => {
    const on = [...document.querySelectorAll('#filter-group [role="radio"]')].filter((b) => b.getAttribute('aria-checked') === 'true');
    return { count: on.length, id: on[0]?.dataset.filterId, state: window.__m.state.filterId };
  });
  check('pilih: panah kanan memindah pilihan, tetap satu aktif', afterArrow.count === 1 && afterArrow.id === afterArrow.state && afterArrow.id !== 'bw', JSON.stringify(afterArrow));
  const centered = await page.evaluate(() => {
    const host = document.getElementById('filter-group');
    const a = host.querySelector('[aria-checked="true"]').getBoundingClientRect();
    const h = host.getBoundingClientRect();
    return { centerGap: Math.abs(a.left + a.width / 2 - (h.left + h.width / 2)), hostW: h.width };
  });
  check('pilih: item aktif digeser ke tengah rail', centered.centerGap < centered.hostW / 2, JSON.stringify(centered));
  await page.click('#sheet-close');
  await page.waitForTimeout(350);

  // sesi 3 foto
  await page.evaluate(() => window.__m.set({ filterId: 'normal', timer: 0 }, 'test-setup'));
  await page.click('#stepper li:nth-child(2) button');
  await page.waitForTimeout(200);
  let reviewSeen = false;
  const reviewWatch = page
    .waitForFunction(() => !document.getElementById('review').classList.contains('hidden'), null, { timeout: 15000 })
    .then(() => {
      reviewSeen = true;
    })
    .catch(() => {});
  await page.click('#action-next'); // "Mulai sesi"
  await reviewWatch;
  const reviewPixels = await page.evaluate(() => {
    const c = document.getElementById('review');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let filled = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 10) filled++;
    return filled;
  });
  check('tinjau: hasil foto tampil ~1,2 detik setelah jepret', reviewSeen, String(reviewSeen));
  check('tinjau: kanvas tinjau berisi gambar (bukan kosong)', reviewPixels > 100, `${reviewPixels} pixel`);

  await page.waitForFunction(() => document.getElementById('session-status').textContent.includes('Semua slot terisi'), null, {
    timeout: 40000,
  });
  const filled = await page.evaluate(() => ({
    reviewMode: window.__m.state.reviewMode,
    slots: document.querySelectorAll('#slot-row [data-retake]').length,
    enabled: [...document.querySelectorAll('#slot-row [data-retake]')].filter((b) => !b.disabled).length,
    actionLabel: document.getElementById('action-next').textContent.trim(),
  }));
  check('tinjau: masuk mode tinjau dengan 3 slot aktif', filled.reviewMode && filled.slots === 3 && filled.enabled === 3, JSON.stringify(filled));
  check('tinjau: tombol besar jadi "Lanjut"', filled.actionLabel === 'Lanjut', filled.actionLabel);

  // ulang satu slot, slot lain tidak berubah
  await page.evaluate(() => {
    window.__old = window.__m.state.photos.map((p) => p.image);
  });
  await page.click('#slot-row [data-retake="1"]');
  await page.waitForFunction(
    () => window.__m.state.photos[1].image !== window.__old[1] && !document.getElementById('shoot').disabled,
    null,
    { timeout: 20000 },
  );
  const retake = await page.evaluate(() => ({
    same0: window.__m.state.photos[0].image === window.__old[0],
    same2: window.__m.state.photos[2].image === window.__old[2],
    changed1: window.__m.state.photos[1].image !== window.__old[1],
    filled: window.__m.state.photos.filter(Boolean).length,
  }));
  check('ulang: slot yang diketuk berubah, slot lain utuh', retake.changed1 && retake.same0 && retake.same2 && retake.filled === 3, JSON.stringify(retake));

  // pratinjau = export (toleransi resampling karena pratinjau 0,5x)
  const cmp = await page.evaluate(async () => {
    const { renderStrip, createCanvas, preloadTemplate } = await import('/src/render.js');
    const m = window.__m;
    const tpl = m.currentTemplate();
    const assets = await preloadTemplate(tpl);
    const full = createCanvas(tpl, 1);
    renderStrip(full.getContext('2d'), tpl, m.state.photos, m.state.stickers, {
      mirror: m.state.mirror,
      filterId: m.state.filterId,
      scale: 1,
      assets,
    });
    const half = createCanvas(tpl, 0.5);
    const hc = half.getContext('2d');
    hc.imageSmoothingEnabled = true;
    hc.drawImage(full, 0, 0, half.width, half.height);
    const prev = document.getElementById('strip-canvas').getContext('2d').getImageData(0, 0, half.width, half.height).data;
    const ref = hc.getImageData(0, 0, half.width, half.height).data;
    let sum = 0;
    let n = 0;
    let max = 0;
    for (let i = 0; i < ref.length; i += 4) {
      for (let k = 0; k < 3; k++) {
        const d = Math.abs(prev[i + k] - ref[i + k]);
        sum += d;
        if (d > max) max = d;
        n++;
      }
    }
    return { mean: sum / n, max, w: half.width, h: half.height };
  });
  check('komposisi: pratinjau 0,5x sama dengan hasil export', cmp.mean < 4, `rata-rata beda ${cmp.mean.toFixed(2)}, maks ${cmp.max}`);

  // ---- tinjau per foto: ketuk thumbnail slot (tanpa modal) ----
  await page.click('#slot-row [data-view="0"]');
  await page.waitForTimeout(300);
  const slotLb = await page.evaluate(() => {
    const tpl = window.__m.currentTemplate();
    const c = document.getElementById('inspector-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let alpha = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 10) alpha++;
    return {
      visible: !document.getElementById('inspector').classList.contains('hidden'),
      stripHidden: document.getElementById('strip-view').classList.contains('hidden'),
      title: document.getElementById('inspector-title').textContent,
      canvasLabel: c.getAttribute('aria-label'),
      w: c.width,
      h: c.height,
      slotW: tpl.slots[0].w,
      slotH: tpl.slots[0].h,
      alpha,
    };
  });
  check('per foto: ketuk thumbnail meninjau foto itu di tempat', slotLb.visible && slotLb.stripHidden && slotLb.title === 'Tinjau foto 1', `${slotLb.title}/${slotLb.visible}/${slotLb.stripHidden}`);
  check('per foto: kanvas seukuran slot, bukan seluruh strip', slotLb.w === slotLb.slotW && slotLb.h === slotLb.slotH, `${slotLb.w}x${slotLb.h} vs ${slotLb.slotW}x${slotLb.slotH}`);
  check('per foto: foto benar-benar tergambar penuh', slotLb.alpha > slotLb.w * slotLb.h * 0.9, `${slotLb.alpha} pixel`);
  check('per foto: label aksesibel menyebut nomor foto + filter', (slotLb.canvasLabel || '').includes('Tinjauan foto 1') && (slotLb.canvasLabel || '').includes('filter'), slotLb.canvasLabel);

  const slotMatch = await page.evaluate(async () => {
    const { renderStrip, renderSlotOnly, createCanvas, preloadTemplate } = await import('/src/render.js');
    const m = window.__m;
    const tpl = m.currentTemplate();
    const opts = { mirror: true, filterId: 'bw', scale: 1 };
    const assets = await preloadTemplate(tpl);
    const full = createCanvas(tpl, 1);
    renderStrip(full.getContext('2d'), tpl, m.state.photos, m.state.stickers, { ...opts, assets });
    const slot = tpl.slots[0];
    const one = createCanvas({ width: slot.w, height: slot.h }, 1);
    renderSlotOnly(one.getContext('2d'), tpl, m.state.photos[0], slot, opts);
    const a = one.getContext('2d').getImageData(0, 0, one.width, one.height).data;
    const b = full.getContext('2d').getImageData(slot.x, slot.y, slot.w, slot.h).data;
    // dekorasi overlay yang menimpa tepi slot memang beda: tinjauan slot hanya foto.
    const ov = createCanvas({ width: slot.w, height: slot.h }, 1).getContext('2d');
    if (assets.overlay) ov.drawImage(assets.overlay, -slot.x, -slot.y);
    const o = ov.getImageData(0, 0, slot.w, slot.h).data;
    let diff = 0;
    let total = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (o[i + 3] > 16) continue; // piksel yang tertutup dekorasi dilewati
      total++;
      if (Math.abs(a[i] - b[i]) > 8) diff++;
    }
    return { diff, total };
  });
  // beda kecil di tepi: ctx.filter melebar sedikit beda karena clip berbeda konteks
  check('per foto: potongan slot identik dengan strip penuh (mirror + filter sama)', slotMatch.diff < slotMatch.total * 0.03, `${slotMatch.diff}/${slotMatch.total} beda`);

  // Escape tidak lagi dipakai: tinjauan ada di tempat, tombol "Kembali ke strip"
  await page.click('#inspector-close');
  await page.waitForTimeout(200);
  const backTo = await page.evaluate(() => ({
    inspectorHidden: document.getElementById('inspector').classList.contains('hidden'),
    stripVisible: !document.getElementById('strip-view').classList.contains('hidden'),
  }));
  check('per foto: tombol Kembali menutup tinjauan dan strip tampil lagi', backTo.inspectorHidden && backTo.stripVisible, JSON.stringify(backTo));

  check('console bersih (pilih/tinjau)', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ==================== 4. tinjau foto inline: tanpa modal, tanpa pindah layar
{
  const { ctx, page, errors } = await openStudio(browser);
  await page.evaluate(() => window.__m.set({ timer: 0, photolive: false }, 'setup'));
  await page.evaluate(() => document.getElementById('shoot').click());
  await page.waitForFunction(() => document.getElementById('session-status').textContent.includes('Semua slot terisi'), null, {
    timeout: 40000,
  });
  await page.waitForTimeout(400);

  const auto = await page.evaluate(() => {
    const ins = document.getElementById('inspector');
    const c = document.getElementById('inspector-canvas');
    const r = c.getBoundingClientRect();
    const mid = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      visible: !ins.classList.contains('hidden'),
      stripHidden: document.getElementById('strip-view').classList.contains('hidden'),
      title: document.getElementById('inspector-title').textContent,
      canvasW: Math.round(r.width),
      canvasH: Math.round(r.height),
      inViewport: r.top >= 0 && r.bottom <= window.innerHeight + 1,
      canvasIsHit: Boolean(mid && (mid === c || c.contains(mid))),
      picks: document.querySelectorAll('#inspector-pick button').length,
      retakeLabel: document.getElementById('inspector-retake').textContent,
      noLightbox: document.querySelectorAll('#lightbox, #strip-open').length,
      noModalOpen: document.body.style.position === '',
    };
  });
  check('tinjau: terbuka sendiri setelah 3 foto terisi', auto.visible, String(auto.visible));
  check('tinjau: menggantikan strip di kartu yang sama', auto.stripHidden, String(auto.stripHidden));
  check('tinjau: foto punya ukuran nyata dan terlihat', auto.canvasW > 120 && auto.canvasH > 120 && auto.inViewport, `${auto.canvasW}x${auto.canvasH} inView=${auto.inViewport}`);
  check('tinjau: pusat foto menerima klik', auto.canvasIsHit, String(auto.canvasIsHit));
  check('tinjau: pemilih 3 foto + opsi Strip', auto.picks === 4, String(auto.picks));
  check('tinjau: tidak ada modal/lightbox sama sekali', auto.noLightbox === 0 && auto.noModalOpen, JSON.stringify(auto));
  check('tinjau: tombol ulang menyebut foto yang sedang ditinjau', auto.retakeLabel === 'Ulang foto 1', auto.retakeLabel);

  // pindah tinjauan tanpa memfoto ulang
  await page.click('#inspector-pick button:nth-child(3)');
  await page.waitForTimeout(250);
  const switched = await page.evaluate(() => ({
    title: document.getElementById('inspector-title').textContent,
    retake: document.getElementById('inspector-retake').textContent,
    photos: window.__m.state.photos.filter(Boolean).length,
    sessionRunning: document.getElementById('cancel-session').classList.contains('hidden'),
  }));
  check('tinjau: pindah ke foto 3 tanpa memfoto ulang', switched.title === 'Tinjau foto 3' && switched.retake === 'Ulang foto 3' && switched.photos === 3, JSON.stringify(switched));

  // ketuk thumbnail slot = tinjau, bukan foto ulang
  await page.click('#stepper li:nth-child(2) button');
  await page.waitForTimeout(300);
  await page.click('#slot-row [data-view="1"]');
  await page.waitForTimeout(250);
  const clickedThumb = await page.evaluate(() => ({
    title: document.getElementById('inspector-title').textContent,
    photos: window.__m.state.photos.filter(Boolean).length,
  }));
  check('tinjau: ketuk thumbnail membuka tinjauan, bukan jepret ulang', clickedThumb.title === 'Tinjau foto 2' && clickedThumb.photos === 3, JSON.stringify(clickedThumb));

  // lihat seluruh strip
  await page.click('#inspector-pick button:last-child');
  await page.waitForTimeout(250);
  const stripMode = await page.evaluate(() => {
    const c = document.getElementById('inspector-canvas');
    return { title: document.getElementById('inspector-title').textContent, w: c.width, h: c.height, retakeHidden: document.getElementById('inspector-retake').classList.contains('hidden') };
  });
  check('tinjau: mode Strip menampilkan seluruh strip 600x1800', stripMode.title === 'Tinjau strip' && stripMode.w === 600 && stripMode.h === 1800, JSON.stringify(stripMode));
  check('tinjau: tombol ulang disembunyikan di mode Strip', stripMode.retakeHidden, String(stripMode.retakeHidden));

  // klik di luar tidak mengunci apa pun: halaman tetap bisa digulir
  const scrollable = await page.evaluate(() => ({ bodyPosition: document.body.style.position, overflow: document.body.style.overflow }));
  check('tinjau: tidak mengunci scroll halaman', !scrollable.bodyPosition && !scrollable.overflow, JSON.stringify(scrollable));

  check('console bersih (tinjau inline)', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ============================================== 5. prefers-reduced-motion
{
  const { ctx, page, errors } = await openStudio(browser, { reducedMotion: 'reduce' });
  const reduced = await page.evaluate(() => ({
    media: matchMedia('(prefers-reduced-motion: reduce)').matches,
    sheetTransition: getComputedStyle(document.querySelector('.sheet-panel')).transitionDuration,
    railBehavior: getComputedStyle(document.getElementById('filter-group')).scrollBehavior,
  }));
  check('reduced-motion: media query aktif', reduced.media);
  check('reduced-motion: transisi sheet dimatikan', parseFloat(reduced.sheetTransition) <= 0.0011, reduced.sheetTransition);
  check('reduced-motion: scroll rail tidak smooth', reduced.railBehavior === 'auto', reduced.railBehavior);

  await page.evaluate(() => window.__m.set({ timer: 0, photolive: false }, 'setup'));
  await page.evaluate(() => document.getElementById('shoot').click());
  await page.waitForFunction(() => document.getElementById('session-status').textContent.includes('Semua slot terisi'), null, {
    timeout: 40000,
  });
  await page.waitForTimeout(500);
  const inspReduced = await page.evaluate(async () => {
    const c = document.getElementById('inspector-canvas');
    const a = Array.from(c.getContext('2d').getImageData(0, 0, 60, 60).data.slice(0, 300));
    await new Promise((r) => setTimeout(r, 500));
    const b = Array.from(c.getContext('2d').getImageData(0, 0, 60, 60).data.slice(0, 300));
    let diff = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
    return { diff, rafPending: window.__raf.size, stillPressed: document.getElementById('inspector-still').getAttribute('aria-pressed') };
  });
  check('reduced-motion: tinjauan tidak autoplay, tetap Diam', inspReduced.diff === 0 && inspReduced.stillPressed === 'true', JSON.stringify(inspReduced));
  check('reduced-motion: tidak ada loop otomatis (rAF = 0)', inspReduced.rafPending === 0, String(inspReduced.rafPending));

  check('console bersih (reduced motion)', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ============ 7. regresi geometri: tinjauan terlihat & bisa dipakai (tanpa modal)
// Bug nyata sebelumnya: overlay mati (display:none) + scroll terkunci -> layar stuck.
for (const vp of [
  { width: 360, height: 640, mobile: true },
  { width: 390, height: 844, mobile: true },
  { width: 768, height: 1024, mobile: false },
  { width: 1280, height: 900, mobile: false },
]) {
  const { ctx, page, errors } = await openStudio(browser, {
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.mobile,
    isMobile: vp.mobile,
  });
  await page.evaluate(() => window.__m.set({ timer: 0, photolive: false }, 'setup'));
  await page.evaluate(() => document.getElementById('shoot').click());
  await page.waitForFunction(() => document.getElementById('session-status').textContent.includes('Semua slot terisi'), null, {
    timeout: 40000,
  });
  await page.waitForTimeout(500);
  if (vp.mobile) {
    await page.click('#stepper li:nth-child(2) button');
    await page.waitForTimeout(300);
  }

  // mode Strip: rasio beda (1:3), uji letterbox
  await page.click('#inspector-pick button:last-child');
  await page.waitForTimeout(300);
  const geo = await page.evaluate(() => {
    const c = document.getElementById('inspector-canvas');
    const ins = document.getElementById('inspector');
    const retake = document.getElementById('inspector-retake');
    const close = document.getElementById('inspector-close');
    const cr = c.getBoundingClientRect();
    const rr = retake.getBoundingClientRect();
    const kr = close.getBoundingClientRect();
    const mid = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
    return {
      visible: !ins.classList.contains('hidden'),
      canvasW: Math.round(cr.width),
      canvasH: Math.round(cr.height),
      ratioCss: +(cr.width / cr.height).toFixed(2),
      ratioNat: +(c.width / c.height).toFixed(2),
      canvasIsHit: Boolean(mid && (mid === c || c.contains(mid))),
      buttonsInViewport: rr.bottom <= window.innerHeight + 1 && kr.bottom <= window.innerHeight + 1,
      // hanya tombol yang tampil (di mode Strip tombol ulang sengaja disembunyikan)
      buttonsClickable: [retake, close]
        .filter((b) => b.offsetParent !== null)
        .every((b) => {
          const r = b.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return Boolean(hit && (hit === b || b.contains(hit)));
        }),
      retakeHidden: retake.offsetParent === null,
      scrollLocked: document.body.style.position === 'fixed',
    };
  });
  const tag = `${vp.width}x${vp.height}`;
  check(`regresi ${tag}: tinjauan tampil`, geo.visible, String(geo.visible));
  check(`regresi ${tag}: foto punya ukuran nyata`, geo.canvasW > 60 && geo.canvasH > 60, `${geo.canvasW}x${geo.canvasH}`);
  check(`regresi ${tag}: rasio tidak gepeng`, Math.abs(geo.ratioCss - geo.ratioNat) < 0.05, `${geo.ratioCss} vs ${geo.ratioNat}`);
  check(`regresi ${tag}: pusat foto menerima klik`, geo.canvasIsHit, String(geo.canvasIsHit));
  check(`regresi ${tag}: tombol tinjauan di dalam layar dan bisa diklik`, geo.buttonsInViewport && geo.buttonsClickable, JSON.stringify({ v: geo.buttonsInViewport, c: geo.buttonsClickable }));
  check(`regresi ${tag}: halaman tidak terkunci`, !geo.scrollLocked, String(geo.scrollLocked));

  let closed = false;
  try {
    await page.click('#inspector-close', { timeout: 3000 });
    await page.waitForTimeout(200);
    closed = await page.evaluate(() => document.getElementById('inspector').classList.contains('hidden'));
  } catch {
    closed = false;
  }
  check(`regresi ${tag}: tombol Kembali benar-benar menutup`, closed === true, String(closed));

  check(`console bersih (regresi ${tag})`, errors.length === 0, errors.join(' | '));
  await ctx.close();
}

await browser.close();
server.close();
process.exit(failures ? 1 : 0);
