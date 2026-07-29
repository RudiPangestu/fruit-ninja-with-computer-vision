# Fruit Ninja — Hand Tracking Edition

Fruit Ninja yang dikontrol gerakan tangan lewat webcam. Satu atau dua tangan terdeteksi
sekaligus, masing-masing jadi kursor yang bisa menebas buah.

Berjalan sepenuhnya di browser: tidak ada backend, tidak ada video yang dikirim keluar,
tidak ada file gambar/audio (buah digambar prosedural, suara digenerate Web Audio API).

## Menjalankan

Harus lewat HTTP server — membuka `index.html` langsung dari `file://` tidak akan bekerja
karena ES modules dan akses webcam butuh origin yang sah.

```bash
python3 -m http.server 8000
# lalu buka http://localhost:8000
```

Koneksi internet dibutuhkan saat **pertama kali** membuka, untuk mengunduh runtime dan
model MediaPipe dari CDN (browser akan menyimpannya di cache setelah itu).

Butuh browser berbasis Chromium/Firefox modern dengan WebGL. Untuk publish, `localhost`
atau HTTPS wajib — browser memblokir akses kamera di HTTP non-localhost.

## Kontrol

| Aksi | Cara |
|---|---|
| Memotong buah | Ayunkan tangan melewati buah (harus berupa ayunan, bukan sentuhan) |
| Mulai / main lagi | Tebas lingkaran hijau, atau klik, atau tekan Enter |
| Mode mouse | `M` — main tanpa kamera, berguna untuk development |
| Debug overlay | `D` — FPS, jumlah tangan, kecepatan kursor, landmark, hitbox |
| Suara on/off | `S` |

## Struktur

```
index.html
style.css
js/
  config.js          semua angka tuning ada di sini
  main.js            state machine, game loop, perekat modul
  handTracking.js    MediaPipe, mirror, pemetaan koordinat, gain
  handMatching.js    menjaga identitas tangan antar-frame secara spasial
  oneEuroFilter.js   filter adaptif untuk meredam jitter landmark
  sliceDetection.js  ring buffer trail, segment-circle intersection, combo
  entities.js        buah, bom, belahan (digambar prosedural)
  physics.js         lintasan lempar, gravitasi, impuls belahan
  particles.js       percikan jus, ledakan, teks skor
  audio.js           suara prosedural Web Audio API
  ui.js              HUD, menu, overlay, debug panel
tests/
  core.test.js       verifikasi algoritma inti tanpa browser
  render.test.js     smoke test jalur menggambar dengan canvas tiruan
  filter-sweep.js    sweep parameter One Euro Filter
```

## Algoritma tebasan

Ini bagian yang menentukan apakah game terasa enak atau rusak, jadi ditulis eksplisit.

**Deteksi tebasan bukan "kursor menyentuh buah".** Pendekatan itu gagal dua kali:

1. **Tunneling.** Pada 60fps, tangan yang diayun 4000 px/s berpindah ~133 px antar-frame,
   sementara diameter buah hanya ~92 px. Buah yang dilewati di tengah lompatan tidak akan
   pernah terdeteksi — justru ayunan cepat, yang paling memuaskan, yang paling sering gagal.

   Solusinya: uji perpotongan **segmen garis** (posisi frame lalu → frame sekarang) dengan
   lingkaran buah, bukan posisi titik. Lihat `segmentCircleIntersect()` di
   `js/sliceDetection.js`.

2. **Sentuhan diam.** Tanpa syarat kecepatan, cukup menaruh tangan diam di jalur buah untuk
   memanen poin.

   Solusinya: gerakan hanya dihitung sebagai tebasan bila kecepatannya melampaui
   `CONFIG.slice.minSpeed`. Kecepatan diukur pada jendela waktu ~70 ms, bukan dari satu
   frame, supaya jitter tidak memicu tebasan palsu.

Deteksi memakai posisi kursor yang **sama** dengan yang digambar di layar, bukan posisi
mentah hasil inference — jadi apa yang dilihat pemain persis sama dengan apa yang dihitung
game.

**Histeresis.** Satu ayunan pada 30 fps hanya menghasilkan 4-6 sampel kecepatan, dan sering
ada satu frame yang nilainya anjlok (deteksi meleset sesaat, atau titik trail berdempetan).
Karena itu status "sedang menebas" dipertahankan selama `CONFIG.slice.activeGraceMs` setelah
ambang terlampaui. Tanpa ini, buah yang kebetulan dilewati pada frame tersebut terlewat dan
pemain merasa ayunannya tidak terbaca.

**Hurtbox buah dilonggarkan, bom tidak.** Hitbox buah = radius gambar +
`slice.hitRadiusBonus`, sementara bom memakai radius aslinya. Kemurahan hitbox tidak boleh
berubah jadi hukuman.

## Identitas tangan

Cara paling menggoda untuk mengenali tangan adalah memakai label handedness
(`Left`/`Right`) dari MediaPipe sebagai kunci. Itu **tidak bisa diandalkan** — saat telapak
miring, sebagian keluar frame, atau kedua tangan berdekatan, MediaPipe cukup sering menukar
labelnya untuk satu-dua frame.

Kalau identitas kursor terikat ke label, satu kali tukar label berarti kursor lama dihapus
dan kursor baru dibuat. Kursor baru punya trail kosong, jadi kecepatannya nol — dan karena
tebasan mensyaratkan kecepatan di atas ambang, tangan itu **tidak bisa memotong** selama
beberapa frame. Gejalanya: kursor jelas menyentuh buah tapi tidak memotong, biasanya lebih
sering di satu tangan.

Solusinya di `js/handMatching.js`: identitas dijaga secara spasial — setiap deteksi
dipasangkan ke slot tangan terdekat dari frame sebelumnya. Label handedness tetap dipakai,
tapi hanya sekali saat slot dibuat, untuk menentukan warna trail.

Batas jaraknya **tidak tetap**, melainkan `matchRadiusMin + matchSpeed × lama slot tidak
terlihat` — tangan tidak bisa berpindah lebih jauh daripada kecepatan wajarnya dikali waktu
yang berlalu. Batas tetap yang besar berbahaya: saat dua tangan berdekatan di depan wajah
dan salah satunya sempat hilang, deteksi yang muncul kembali bisa nyantol ke slot yang salah
dan kedua kursor bertukar tempat.

## Tangan melintas di depan wajah

Kasus tersulit untuk MediaPipe: kulit di atas kulit, kontras rendah, deteksi jadi
putus-putus. Tiga hal menanganinya:

1. **Ambang deteksi diturunkan ke 0.4** supaya tracking lebih sulit lepas.
2. **Teleport saat pulih.** Kalau tangan hilang lebih lama dari
   `hand.reacquireTeleportMs` lalu muncul di tempat berbeda, kursor dipindah langsung, bukan
   diluncurkan. Meluncur akan membentuk satu segmen panjang berkecepatan tinggi yang terbaca
   sebagai **ayunan palsu** — dan bisa memotong buah yang tidak pernah diayun pemain.
3. **Kursor diredupkan** saat tangannya tidak terdeteksi (`hand.staleAfterMs`), supaya jelas
   bahwa tracking-nya yang putus, bukan game-nya yang membeku.

## Tiga hal lain yang mudah salah

**Mirror.** `getUserMedia` memberi frame apa adanya. Tanpa dicerminkan, menggerakkan tangan
ke kanan akan menggerakkan kursor ke kiri dan game langsung tidak bisa dimainkan. Video
dicerminkan lewat CSS, koordinat landmark dicerminkan terpisah di `handTracking.js`
(`x = 1 - x_norm`) — CSS tidak mempengaruhi piksel yang dikirim ke MediaPipe.

**Aspect ratio.** Landmark bersatuan normalized terhadap frame video, sementara canvas
mengikuti ukuran window. Kalau langsung dikalikan lebar/tinggi canvas, gerakan diagonal
tangan tidak terasa diagonal di layar. `coverHalfExtents()` menghitung dulu bagian frame
yang terlihat dengan aturan `object-fit: cover`.

**Dua loop terpisah.** Inference berjalan ~30fps (dipicu `requestVideoFrameCallback`, jadi
tidak ada frame yang diproses dua kali), render 60fps (`requestAnimationFrame`). Kursor
mengejar posisi target secara eksponensial supaya trail tetap mulus di 60fps.

## Tuning

Semua angka ada di `js/config.js`, masing-masing dengan komentar. Yang paling sering perlu
disesuaikan:

| Gejala | Yang diubah |
|---|---|
| Buah sulit kena / sering meleset | naikkan `slice.hitRadiusBonus` |
| Buah terasa terlalu mudah kena | turunkan `slice.hitRadiusBonus` |
| Buah sulit dipotong walau sudah diayun | turunkan `slice.minSpeed` |
| Ayunan cepat kadang tidak terbaca di frame rate rendah | naikkan `slice.activeGraceMs` |
| Tangan diam ikut memotong | naikkan `slice.minSpeed`, turunkan `slice.activeGraceMs` |
| Buah terlihat terlalu kecil | naikkan `spawn.fruitRadius` |
| Kursor bergetar saat tangan diam | turunkan `filter.minCutoff` dan `filter.dCutoff` |
| Kursor terasa molor saat menebas | naikkan `filter.beta` |
| Harus menjangkau terlalu jauh untuk mencapai sudut layar | turunkan `mapping.gainActive` |
| Kursor terlalu sensitif / mudah keluar layar | naikkan `mapping.gainActive` |
| Kursor sering putus saat tangan di depan wajah | turunkan `hand.minTrackingConfidence` |
| Setelah tracking putus, kursor "melompat" dan memotong sendiri | turunkan `hand.reacquireTeleportMs` |
| Kursor terasa kurang stabil saat jari tertekuk | ganti `hand.cursorLandmark` dari 8 ke 9 (tengah telapak) |
| Game terlalu cepat sulit | naikkan `spawn.intervalMin`, turunkan `spawn.bombChanceMax` |

Nilai px di `config.js` dikalibrasi pada tinggi layar acuan 900 px dan diskalakan otomatis
lewat `sc()`, jadi feel game konsisten di layar kecil maupun besar.

Untuk mencari parameter filter sendiri:

```bash
node tests/filter-sweep.js
```

Menampilkan tabel peredaman jitter vs lag untuk berbagai kombinasi `minCutoff`, `beta`, dan
`dCutoff`. Nilai default sekarang (`0.6 / 0.03 / 0.7`) meredam jitter ~67% dengan lag ~2 ms
pada ayunan 2500 px/s dan ~8 ms di awal ayunan dari keadaan diam.

## Tes

```bash
npm test        # atau: node tests/core.test.js && node tests/render.test.js
```

`core.test.js` (52 pemeriksaan) menguji geometri perpotongan, anti-tunneling, gate
kecepatan, histeresis pada 30 fps, pemulihan setelah tracking putus, combo, kualitas filter,
lintasan lempar, entitas, kurva kesulitan, konsistensi skala layar, dan penjagaan identitas
tangan antar-frame.

`render.test.js` (29 pemeriksaan) menjalankan seluruh kode menggambar terhadap
CanvasRenderingContext2D tiruan untuk menangkap error runtime dan `save()`/`restore()`
yang tidak seimbang, termasuk simulasi 300 frame permainan.

Tes ini **tidak** menggantikan pengujian dengan tangan asli di depan webcam — ia hanya
memastikan algoritma di baliknya benar. Verifikasi berikut tetap harus dilakukan manual:

1. Tangan ke kanan → kursor ke kanan (mirror benar)
2. Dua tangan terdeteksi bersamaan, masing-masing memotong independen
3. Kursor tidak bergetar saat tangan ditahan diam
4. Render tetap ~60fps dengan banyak objek (cek lewat debug overlay, tekan `D`)
5. Tolak izin kamera → muncul pesan jelas, bukan layar kosong

## Catatan

- Suara baru bisa berbunyi setelah ada klik atau tombol ditekan — kebijakan autoplay
  browser. Kalau bermain hanya dengan tangan, klik sekali di layar dulu.
- Kalau webcam bermasalah, tekan `M` untuk bermain dengan mouse.
- High score disimpan di `localStorage`.
