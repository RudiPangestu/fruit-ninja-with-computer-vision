/**
 * CONFIG — semua angka tuning game ada di sini.
 * Ubah nilai di file ini untuk mengubah feel game; jangan sebar angka ajaib ke modul lain.
 *
 * Catatan skala: nilai yang bersatuan piksel ditulis relatif terhadap REF_HEIGHT.
 * Gunakan helper `sc()` untuk mengubahnya ke piksel layar sebenarnya, supaya feel game
 * konsisten di layar laptop kecil maupun monitor besar.
 */

export const REF_HEIGHT = 900; // tinggi canvas acuan tempat semua angka px di bawah dikalibrasi

let _scale = 1;

/** Dipanggil ulang setiap kali canvas di-resize (lihat main.js). */
export function setScale(canvasHeight) {
  _scale = canvasHeight / REF_HEIGHT;
}

/** Ubah nilai px acuan menjadi px layar sebenarnya. */
export function sc(v) {
  return v * _scale;
}

/** Faktor skala saat ini (untuk nilai yang perlu dihitung manual). */
export function scale() {
  return _scale;
}

export const CONFIG = {
  // ---------------------------------------------------------------- KAMERA
  camera: {
    // MediaPipe menskalakan input ke ~224x224 secara internal, jadi resolusi tinggi
    // hampir tidak menambah akurasi tapi jelas menambah beban. 640x360 terbukti
    // cukup dan meringankan inference — penting saat dua tangan aktif.
    width: 640, // resolusi request webcam — lebih kecil = inference lebih cepat
    height: 360, // ratio 16:9
    facingMode: 'user', // 'user' = kamera depan (selfie)
  },

  // ------------------------------------------------------- HAND TRACKING
  hand: {
    maxHands: 2, // deteksi sampai 2 tangan; tiap tangan jadi kursor sendiri
    cursorLandmark: 8, // 8 = ujung telunjuk (presisi). Ganti ke 9 = tengah telapak (lebih stabil)
    // Diturunkan dari 0.5: kasus tersulit adalah tangan di depan WAJAH — kulit di
    // atas kulit, kontras rendah, dan deteksi jadi putus-putus. Ambang yang lebih
    // longgar membuat tangan tetap terkunci di situasi itu.
    minHandDetectionConfidence: 0.4, // ambang deteksi tangan baru
    minHandPresenceConfidence: 0.4, // ambang tangan masih ada di frame
    minTrackingConfidence: 0.4, // ambang tracking antar-frame
    lostTimeoutMs: 700, // berapa lama tanpa deteksi sebelum tangan dianggap hilang

    // Kalau tangan hilang lebih lama dari ini lalu muncul kembali, kursor DIPINDAH
    // langsung alih-alih meluncur ke posisi baru. Meluncur akan menghasilkan satu
    // segmen panjang yang terbaca sebagai ayunan palsu — inilah "glitch" yang
    // muncul saat tangan lewat di depan wajah.
    reacquireTeleportMs: 160,
    // Kursor diredupkan setelah tangannya sekian lama tidak terdeteksi, supaya
    // pemain tahu tracking-nya yang putus, bukan game-nya yang membeku.
    staleAfterMs: 110,

    // Identitas tangan dijaga lewat kedekatan posisi antar-frame, bukan label
    // 'Left'/'Right' dari MediaPipe (label itu sering tertukar dan membuat kursor
    // ter-reset di tengah ayunan). Batas jaraknya dihitung dari kecepatan tangan
    // yang masih masuk akal dikali lama slot itu tidak terlihat — bukan angka tetap.
    // Angka tetap yang besar berbahaya: saat dua tangan berdekatan di depan wajah,
    // deteksi yang muncul kembali bisa nyantol ke slot tangan yang salah.
    matchSpeed: 6000, // px acuan/detik — batas atas kecepatan tangan
    matchRadiusMin: 90, // px acuan — toleransi dasar untuk jitter
  },

  // ------------------------------------------------------------ PEMETAAN
  mapping: {
    mirror: true, // WAJIB true untuk kamera depan — tanpa ini kontrol terasa terbalik
    // Hanya bagian tengah frame yang dipakai, lalu diregangkan ke seluruh canvas.
    // 0.70 = pakai area 15%..85% dari frame. Makin kecil = makin sedikit gerakan
    // tangan yang dibutuhkan untuk menjangkau sudut layar (tapi makin sensitif).
    gainActive: 0.62,
  },

  // ------------------------------------------------- ONE EURO FILTER
  // Menghilangkan getaran landmark tanpa membuat tebasan cepat terasa lambat.
  // Naikkan minCutoff kalau kursor terasa "molor"; naikkan beta kalau gerakan
  // cepat terasa tertinggal; turunkan keduanya kalau kursor masih bergetar.
  // Nilai di bawah dipilih dari sweep parameter (lihat README bagian "Tuning").
  // Ukurannya: peredaman jitter saat diam ~67%, lag saat ayunan 2500 px/s ~2 ms,
  // lag di awal ayunan dari keadaan diam ~8 ms.
  filter: {
    // minCutoff hanya menentukan perilaku saat tangan hampir DIAM. Saat menebas,
    // cutoff efektif = minCutoff + beta·kecepatan, jadi pada 2500 px/s nilainya
    // sudah ~76 Hz dan minCutoff praktis tidak berpengaruh. Karena itu nilai kecil
    // di sini menekan jitter tanpa menambah lag pada ayunan.
    minCutoff: 0.6, // Hz — cutoff saat tangan hampir diam (makin kecil = makin halus)
    beta: 0.03, // seberapa agresif filter melonggar saat tangan bergerak cepat
    // dCutoff menyaring estimasi kecepatan internal. Kalau terlalu tinggi, noise
    // landmark ikut terbaca sebagai "gerakan cepat" dan suku beta melonggarkan
    // filter padahal tangan diam — persis penyebab jitter sisa.
    dCutoff: 0.7, // Hz — cutoff untuk estimasi kecepatan internal filter
  },

  // ------------------------------------------------------------- KURSOR
  cursor: {
    // Posisi render dikejar ke posisi target hasil inference supaya trail mulus
    // saat render lebih cepat daripada inference. Kalau render hanya ~30fps,
    // nilai rendah justru menambah lag tanpa manfaat — karena itu dipasang tinggi.
    followPerSecond: 55, // makin besar = makin responsif, makin sedikit smoothing
    radius: 16, // px acuan — radius lingkaran kursor
  },

  // -------------------------------------------------------------- TRAIL
  trail: {
    maxPoints: 14, // panjang ring buffer posisi kursor
    lifetimeMs: 230, // umur titik trail sebelum dibuang (cukup panjang di 30fps)
    width: 24, // px acuan — ketebalan pangkal ribbon
  },

  // --------------------------------------------------- DETEKSI TEBASAN
  slice: {
    // Ambang kecepatan: di bawah ini gerakan TIDAK dihitung sebagai tebasan.
    // Ini yang mencegah tangan diam menempel di buah ikut memotong.
    minSpeed: 430, // px acuan per detik
    // Jendela waktu untuk menghitung kecepatan kursor (terlalu pendek = berisik)
    speedWindowMs: 80,
    // Histeresis: begitu ayunan terdeteksi, status "sedang menebas" dipertahankan
    // selama ini walau kecepatan terukur sesaat turun di bawah ambang. Tanpa ini,
    // pada frame rate rendah (~30fps) satu ayunan hanya menghasilkan 4-6 sampel dan
    // sering ada frame yang nilainya anjlok — akibatnya buah terlewat padahal
    // tangan jelas sedang mengayun.
    activeGraceMs: 140,
    // Jeda setelah combo terputus. Tebasan menerus di bawah jeda ini dihitung satu combo.
    comboGraceMs: 450,
    // Pelonggaran hitbox buah. Ini "ketebalan bilah": tebasan diperlakukan sebagai
    // kapsul, bukan garis setebal nol.
    hitRadiusBonus: 30, // px acuan
    // Bom sengaja TIDAK dilonggarkan — pemaaf pada buah, tetap presisi pada bom,
    // supaya kemurahan hitbox tidak berubah jadi hukuman.
    bombHitRadiusBonus: 0, // px acuan
  },

  // ------------------------------------------------------------ FISIKA
  physics: {
    gravity: 1750, // px acuan/detik² — percepatan ke bawah
    apexMin: 0.55, // puncak lintasan minimum (fraksi tinggi layar)
    apexMax: 0.78, // puncak lintasan maksimum — jangan sampai keluar layar
    driftMax: 260, // px acuan/detik — kecepatan horizontal maksimum saat dilempar
    spinMax: 3.2, // rad/detik — rotasi buah saat melayang
    halfImpulse: 300, // px acuan/detik — dorongan tiap belahan menjauhi garis potong
    halfSpin: 5.0, // rad/detik — spin tambahan pada belahan
  },

  // ------------------------------------------------------------- SPAWN
  spawn: {
    intervalStart: 1400, // ms antar-gelombang di awal permainan
    intervalMin: 520, // ms antar-gelombang tercepat
    intervalDecayPerScore: 3.2, // ms berkurang per poin
    burstMax: 4, // jumlah objek maksimum per gelombang
    burstScorePerExtra: 220, // tiap sekian poin, peluang gelombang besar naik
    bombChanceStart: 0.0, // peluang bom di awal (0 = tidak ada, biar pemain belajar dulu)
    bombChanceMax: 0.22, // peluang bom maksimum
    bombRampScore: 900, // skor saat peluang bom mencapai maksimum
    bombFreeScore: 120, // tidak ada bom sama sekali sebelum skor ini
    fruitRadius: 54, // px acuan — radius buah (hurtbox = ini + slice.hitRadiusBonus)
    bombRadius: 42, // px acuan — radius bom
  },

  // ------------------------------------------------------------ ATURAN
  rules: {
    lives: 3, // nyawa awal
    bombPenalty: 'gameover', // 'gameover' | 'life' — efek menebas bom
    comboMinCount: 2, // minimal buah dalam satu ayunan untuk dihitung combo
    comboBonusPerFruit: 10, // bonus poin per buah dalam combo
  },

  // --------------------------------------------------------- GAME FEEL
  feel: {
    shakeOnBomb: 26, // px acuan — amplitudo screen shake saat bom
    shakeDecayPerSecond: 6, // seberapa cepat guncangan mereda
    slowMoCombo: 4, // combo minimum yang memicu slow-motion
    slowMoDurationMs: 220, // durasi slow-motion
    slowMoScale: 0.32, // pengali waktu saat slow-motion
    particlesPerSlice: 16, // jumlah percikan jus per buah
    particlesOnBomb: 40, // jumlah partikel saat bom meledak
  },

  // ------------------------------------------------------------- AUDIO
  audio: {
    enabled: true,
    masterVolume: 0.35,
  },

  // ------------------------------------------------------------- DEBUG
  debug: {
    startVisible: false, // tekan D untuk toggle
    startInMouseMode: false, // tekan M untuk toggle
  },
};

/** Palet & definisi buah — dipakai entities.js untuk menggambar prosedural. */
export const FRUITS = [
  {
    id: 'watermelon',
    rind: '#1f7a3d',
    rindDark: '#12532a',
    flesh: '#f0435f',
    fleshLight: '#ff7189',
    juice: '#ff4d68',
    seeds: true,
    score: 10,
  },
  {
    id: 'orange',
    rind: '#f08a24',
    rindDark: '#c46a12',
    flesh: '#ffb247',
    fleshLight: '#ffd08a',
    juice: '#ffa32e',
    segments: true,
    score: 10,
  },
  {
    id: 'apple',
    rind: '#d92d3c',
    rindDark: '#9e1b28',
    flesh: '#fbe9c8',
    fleshLight: '#fff6e4',
    juice: '#e8455a',
    stem: true,
    score: 10,
  },
  {
    id: 'lemon',
    rind: '#f5d31f',
    rindDark: '#c9aa0c',
    flesh: '#fff3a8',
    fleshLight: '#fffbd6',
    juice: '#f7dc45',
    segments: true,
    score: 10,
  },
  {
    id: 'kiwi',
    rind: '#8a6237',
    rindDark: '#5f4223',
    flesh: '#9ed14f',
    fleshLight: '#c8e88b',
    juice: '#a5d75a',
    seeds: true,
    score: 15,
  },
  {
    id: 'plum',
    rind: '#7b3fa0',
    rindDark: '#54276f',
    flesh: '#e5b7f0',
    fleshLight: '#f6e0fb',
    juice: '#b56ad0',
    score: 15,
  },
];
