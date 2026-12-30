# PHTBT

Photobooth strip yang 100% jalan di browser. Tanpa akun, tanpa upload, tanpa backend.
Dibuat untuk uji konsep dengan dua strip template "Percobaan" dan jalur untuk strip Canva asli.

## Jalankan

Butuh Node 18+ dan Python 3 (untuk bikin template).

```bash
npm install                       # tailwind CLI + playwright (dev)
npx playwright install chromium   # sekali, hanya untuk tes otomatis
python -m pip install pillow      # sekali, untuk tools/make_dev_templates.py

npm run css                       # build css/app.css dari css/tailwind.css
npm run dev                       # python -m http.server 8080
```

Lalu buka `http://localhost:8080/index.html`.

- `file://` tidak bisa dipakai (ES modules diblokir, kamera juga diblokir browser).
- Kamera cuma jalan di HTTPS atau localhost.
- Tes semua: `npm test` (Playwright + kamera palsu `--use-fake-device-for-media-stream`).

## Deploy

Situs statis, tanpa server: `css/app.css` hasil build ikut di-commit.

```bash
npm run css                                    # build ulang CSS kalau css/tailwind.css berubah
git add -A && git commit -m "feat: ..."        # Conventional Commits
git push                                       # Vercel auto-deploy dari RAPZUY/PHTBT-ASLI
node tests/verify-live.mjs https://phtbt.vercel.app   # cek hasilnya
```

- Repo: `https://github.com/RAPZUY/PHTBT-ASLI` (branch `main`), terhubung ke project
  Vercel `phtbt`. Push ke `main` = deploy production.
- `css/app.css` di-commit, jadi build server tidak wajib. Kalau suatu saat Vercel
  menjalankan build, pakai `npm run css` manual dulu.
- `vercel.json` mengatur `cleanUrls` (`/studio` membuka `studio.html`) dan header
  `Permissions-Policy: camera=(self)` — tanpa header ini kamera bisa diblokir browser.
  `installCommand` diberi `--ignore-scripts` supaya `playwright` tidak mengunduh
  Chromium di server Vercel.
- `.vercelignore` mengecualikan `tests/`, `tools/`, `legacy/`, `node_modules/`,
  `css/tailwind.css` (sumber saja, bukan hasil build).
- `asset/photo-strip/` sengaja TIDAK di-commit dan TIDAK di-deploy: isinya material pihak
  ketiga (foto kamera Polaroid bermerek + kolase Canva). Aplikasi tidak memakainya.
- **Deployment Protection Vercel harus mati.** Kalau hidup (`ssoProtection`), semua URL
  mengembalikan halaman login Vercel, bukan situs. Matikan dengan
  `vercel project protection disable phtbt --sso`.

## Struktur

```
index.html              landing
studio.html             aplikasi (4 langkah)
css/tailwind.css        sumber token Tailwind v4 (@theme) + komponen
css/app.css             hasil build (jangan edit manual)
css/style.css           pintu: fonts.css + app.css
fonts/                  Bricolage Grotesque + Instrument Sans (woff2, OFL, self-host)
src/state.js            satu state global + mirror boolean
src/camera.js           gerbang kamera + pesan error spesifik
src/capture.js          ambil frame video + baca file galeri (EXIF, HEIC, ukuran)
src/photolive.js        ring buffer 15 frame @10fps (~1,5 detik)
src/filters.js          8 filter = parameter murni + fallback pixel
src/render.js           SATU-SATUNYA renderer strip: base -> foto -> overlay -> stiker
src/stickers.js         emoji picker + posisi/ukuran/rotasi (clamp di dalam strip)
src/export-png.js       toBlob + unduh
src/export-gif.js       wrapper worker (progress, batal)
src/export-gif.worker.js  encoder GIF di Web Worker
src/ui/studio.js        penghubung UI
src/ui/overlay.js       satu mekanisme sheet (fokus, Esc, scroll lock, swipe handle)
templates.json          daftar template (slot, base, overlay)
asset/dev-templates/    hasil script
asset/photo-strip/      strip Canva asli (lokal saja, tidak di-commit/deploy)
tools/make_dev_templates.py
vendor/gifenc.esm.js    gifenc 1.0.3 (MIT), dipin, tanpa CDN
tests/                  Playwright + assert, kamera palsu
legacy/prototype.html   prototipe lama (cadangan)
```

## Mirror (aturan keras)

`state.mirror` default `false`. Foto dan klip disimpan MENTAH. Mirror diterapkan
hanya saat render (preview kamera pakai CSS, strip/PNG/GIF pakai boolean yang sama).
Tidak ada mode selfie. Mirror juga berlaku untuk foto galeri — asumsi: orang yang
pilih foto galeri memang ingin efek cermin yang konsisten.

Uji otomatis: `tests/render.test.mjs` menggambar sumber asimetris (merah kiri, biru
kanan, panah) lalu membandingkan pixel untuk OFF dan ON. Tes manual yang tetap
perlu: pegang kertas bertuliskan kata di depan kamera. Mirror OFF = terbaca normal
di preview, strip, PNG, dan GIF. ON = semuanya terbalik dengan konsisten.

## Tambah strip Canva asli

Tidak perlu mengubah kode. Tambahkan entri di `templates.json`:

```json
{
  "id": "canva-film-1",
  "name": "Film Canva 1",
  "family": "film",
  "width": 600,
  "height": 1800,
  "base": "asset/photo-strip/template 1.jpg",
  "overlay": "asset/photo-strip/template 1 overlay.png",
  "slots": [
    { "x": 125, "y": 368, "w": 357, "h": 355 },
    { "x": 125, "y": 749, "w": 357, "h": 355 },
    { "x": 125, "y": 1131, "w": 357, "h": 355 }
  ]
}
```

Langkah:

1. Ekspor halaman 600×1800 dari Canva sebagai JPG → jadi `base` (dipakai sebagai lapisan paling bawah).
2. Ekspor versi stiker transparan (PNG, slot kosong) → jadi `overlay` (digambar DI ATAS foto).
3. Ukur koordinat slot dari warna placeholder langit/bukit di JPG.
4. Verifikasi dengan overlay visual: foto harus mengisi slot sampai tepi, dekorasi di atas foto.

Perkiraan awal slot (WAJIB diverifikasi, belum diukur sendiri):
film `x125, y368/749/1131, ±357×355` (3 varian film berbagi slot);
polaroid `x115, y527/793/1054, ±342×238`.

Peringatan: `template_2.jpg` memuat foto Polaroid One Step 2 dengan logo bermerek.
Ganti atau potong sebelum website dipublikasikan.

## Fitur

- Gerbang kamera ketat: izin hanya diminta setelah klik "Izinkan kamera", jalur galeri ikut terkunci.
  Pesan error dibedakan: diblokir / kamera tidak ada / dipakai aplikasi lain / koneksi tidak aman.
  Track `ended` diobservasi: kalau kamera mati di tengah sesi, kembali ke gerbang.
- Timer: Langsung / 3 / 5 / 10 / custom 0–15 detik, countdown besar, flash.
- Galeri: crop `cover`, orientasi EXIF lewat `createImageBitmap`, tolak non-gambar, >25 MB, dan HEIC dengan pesan spesifik.
- Filter: 8 filter (parameter CSS `filter` / `ctx.filter`). Safari lama tanpa `ctx.filter` otomatis
  memakai fallback olah pixel dengan parameter yang sama.
- Stiker emoji: 4 tab, maksimal 30, drag Pointer Events, keyboard (Tab pilih, panah geser, +/- ukuran, Delete hapus).
- Photolive: ring buffer ~1,5 detik @10fps seukuran slot, berhenti tepat saat jepret, berhenti saat tab tersembunyi.
  GIF diencode di Web Worker dengan progress, tombol batal, fallback PNG.
- PNG selalu tersedia (`toBlob`), GIF hanya muncul kalau ada klip.

### Perilaku ala aplikasi (layar HP)

- Header tipis ±56 px yang menempel: logo + indikator langkah 1–4 di studio, logo + "Mulai foto" di landing.
  Tidak ada bottom navigation.
- Satu tombol aksi besar per langkah (`#action-next`): "Mulai sesi" → "Lanjut" → "Unduh PNG",
  jadi "Batalkan sesi" saat sesi berjalan. Tombol ini tidak pernah tertutup panel bawah.
- <640 px: satu panel per layar, dipilih lewat indikator langkah. >=640 px: semua panel tampil.
- Filter/timer/emoji di HP dibuka sebagai bottom sheet: pegangan di atas, tinggi maksimal 70svh,
  fokus masuk ke panel, Esc menutup, fokus balik ke tombol pemicu, halaman belakang tidak bisa di-scroll,
  digeser ke bawah lewat pegangan untuk menutup. Di >=640 px kembali jadi panel samping biasa.
- Scroll snap (`scroll-snap-type: x proximity`) hanya di rail filter, rail template, dan tab emoji.
  Tidak ada snap satu halaman penuh.
- Studio pakai `100dvh`/`svh`, `env(safe-area-inset-*)`, `overscroll-behavior-y: contain`
  (pull-to-refresh mati karena foto cuma ada di memori), plus `beforeunload` saat ada foto belum disimpan.
- `touch-action: none` hanya dipasang di area strip ketika ada stiker; tanpa stiker strip tetap bisa di-scroll.
- Pratinjau strip di layar tebal 0,5x dan digambar maksimal satu kali per frame (`requestAnimationFrame`).
  Export tetap resolusi penuh. Komposisinya sama karena keduanya memakai `src/render.js` yang sama.
- Filter aktif: cincin maroon + badge centang + label tebal, satu yang aktif (`role="radiogroup"`/`radio`
  dengan `aria-checked`), panah kiri/kanan berpindah, item aktif digeser ke tengah rail, nama filter
  muncul ~1,2 detik di atas panggung.
- Setelah tiap jepretan, hasil satu foto tampil ~1,2 detik lalu sesi lanjut sendiri. Setelah 3 foto masuk
  mode tinjau: ketuk foto untuk meninjau, atau tombol "Ulang" untuk memfoto ulang satu slot saja.
- Begitu semua slot terisi, panel tinjau terbuka sendiri **di kartu strip** (bukan modal, tanpa pindah
  layar): judul "Tinjau foto N", kanvas seukuran slot dengan mirror + filter aktif, pemilih 1/2/3 plus
  "Strip", tombol "Ulang foto N", dan "Kembali ke strip". Ketuk thumbnail slot di panel Foto juga
  membuka tinjauan yang sama — tidak pernah memicu jepret ulang.
- Kalau foto punya klip Photolive muncul "Diam / Gerak"; "Gerak" memutar klip 10fps lewat rAF memakai
  renderer yang sama (filter + stiker ikut). Di mode Strip perbandingan tetap 600×1800 seperti hasil export.
  Putar berhenti saat tab tersembunyi dan saat tinjauan ditutup. `prefers-reduced-motion`: tidak ada autoplay, tetap Diam.

## Asumsi & keputusan

- GIF diputar 15 frame, semua slot sinkron (frame ke-n dari tiap klip). Slot tanpa klip tampil diam.
- Ukuran GIF "Normal" 600×1800, "Kecil" 300×900.
- Batas berat PNG: maksimal ~1,08 MP (`MAX_PIXELS` di `src/export-png.js`).
- Posisi stiker disimpan sebagai persen (0–100) terhadap strip, ukuran dalam pixel 600-lebar.
- Ganti template tidak menghapus foto (foto mentah, crop menyesuaikan). Tombol "Ganti strip" yang menghapus.
- Mobile <640px: satu panel per langkah; pilihan filter/timer/emoji lewat bottom sheet, bukan chip inline.
- Tinjauan per foto memakai `renderSlotOnly` (`src/render.js`) yang memanggil `drawPhoto` yang sama, jadi
  hasilnya potongan persis dari strip. Beda pixel hanya di tepi slot akibat `ctx.filter` melebar;
  toleransi tes 3% (terukur ~1,3% di tepi slot 350×350).
- Tinjauan foto tampil **di dalam kartu strip** (bukan modal): strip disembunyikan, panel tinjau muncul di
  tempat yang sama. Tidak mengunci scroll, tidak memasang lapisan `fixed`, jadi tidak ada lagi layar
  "stuck" yang hanya menyisakan tombol Kembali.
- Emoji digambar `fillText`, jadi bentuk emoji mengikuti font sistem perangkat.

## Batasan yang diketahui

- GIF normal berisi 15 frame 600×1800: butuh beberapa detik dan memori besar di HP low-end. "Kecil" lebih aman.
- Ukuran GIF bergantung isi foto (angka di Laporan Akhir diukur dari kamera palsu, bukan foto nyata).
- `[LULUS]` Tinjauan foto tampil dan bisa dipakai di 360×640, 390×844, 768×1024, dan 1280×900: kanvas
  punya ukuran nyata, rasio tidak gepeng, pusat kanvas menerima klik, tombol di dalam layar dan bisa
  diklik, halaman tidak terkunci, tombol "Kembali ke strip" benar-benar menutup. Ini regresi bug nyata:
  dulu pratinjau berupa modal `position: fixed` yang ikut `display: none` di >=640px sehingga scroll
  terkunci tanpa dialog yang terlihat.
- `[BELUM DITES]` `ctx.filter` di Safari belum diuji langsung (tidak ada perangkat Safari di lingkungan dev).

- Perilaku HP nyata (address bar menyusut, notch/safe-area, pull-to-refresh, getaran sentuh) hanya
  diverifikasi lewat simulasi viewport Chromium. Cek manual di Android Chrome dan iPhone Safari
  masih perlu (lihat daftar di bawah).

### Checklist manual di HP nyata (belum diotomasi)

Android Chrome dan iPhone Safari, diuji satu per satu:

1. Buka `studio.html`, izinkan kamera. Header menempel di bawah notch, tidak ketutup.
2. Di 360 px: buka panel Timer/Filter/Emoji. Panel bawah tidak menutupi tombol aksi besar.
3. Geser rail filter sampai ujung: berhenti rapi, tidak ada halaman yang geser ke samping.
4. Tarik layar ke bawah di studio: tidak memicu refresh halaman. Ada foto belum disimpan -> tab ditutup/refresh memunculkan konfirmasi.
5. Pilih beberapa filter: hanya satu menyala, nama filter muncul sebentar.
6. Jepret 3 foto: tiap foto tampil ~1,2 detik. Selesai 3 foto, panel tinjau terbuka sendiri — cek fotonya
   jelas, lalu ketuk "Ulang foto 2": slot 1 dan 3 tetap.
7. Bandingkan foto di panel tinjau (dan mode "Strip") dengan PNG hasil unduhan — komposisi harus sama.
8. Photolive nyala lalu jepret: di panel tinjau tombol "Gerak" muncul dan bergerak. Tab lain dibuka -> gerak berhenti.
9. Putar HP ke landscape dan kembali: tata letak tidak rusak, tombol tetap terjangkau.
10. Nyala "reduce motion" di setelan OS: tidak ada animasi, tinjauan tetap Diam.

## Lisensi

- Kode proyek: milik pemilik repo.
- gifenc 1.0.3 — MIT (vendored di `vendor/gifenc.esm.js`).
- Bricolage Grotesque & Instrument Sans — SIL Open Font License 1.1, self-host di `fonts/`.
- Lucide icons (SVG inline di HTML) — ISC.
- Semua template digambar dari bentuk dasar, tanpa aset berhak cipta.
