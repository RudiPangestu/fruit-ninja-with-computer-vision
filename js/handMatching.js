/**
 * handMatching.js — menjaga identitas tangan antar-frame.
 *
 * MASALAH YANG DISELESAIKAN
 *
 * Cara paling menggoda untuk mengenali tangan adalah memakai label handedness
 * ('Left' / 'Right') dari MediaPipe sebagai kunci. Itu tidak bisa diandalkan:
 * saat telapak miring, sebagian keluar frame, atau kedua tangan berdekatan,
 * MediaPipe cukup sering menukar labelnya untuk satu-dua frame.
 *
 * Kalau identitas kursor terikat ke label, satu kali tukar label berarti kursor
 * lama dihapus dan kursor baru dibuat. Kursor baru punya trail kosong, jadi
 * kecepatannya nol — dan karena tebasan mensyaratkan kecepatan di atas ambang,
 * tangan itu TIDAK BISA MEMOTONG selama beberapa frame. Gejalanya persis seperti
 * yang dilaporkan pemain: "kursornya jelas menyentuh buah tapi tidak terpotong",
 * dan biasanya lebih sering terjadi di satu tangan.
 *
 * SOLUSI
 *
 * Posisi tangan antar-frame selalu kontinu — tangan tidak berpindah 500 px dalam
 * 33 ms. Jadi identitas dijaga secara spasial: setiap deteksi dipasangkan ke slot
 * tangan terdekat dari frame sebelumnya, selama jaraknya masih masuk akal.
 * Label handedness tetap dipakai, tapi hanya sekali saat slot dibuat, untuk
 * menentukan warna trail.
 */

/**
 * Pasangkan deteksi frame ini ke slot tangan yang sudah ada.
 *
 * Memakai pencocokan greedy: semua pasangan yang mungkin diurutkan berdasarkan
 * jarak, lalu diambil dari yang terdekat. Untuk maksimal dua tangan ini identik
 * hasilnya dengan penugasan optimal (Hungarian), dengan kode yang jauh lebih
 * sederhana.
 *
 * @param {{pos:{x:number,y:number}}[]} detections deteksi frame ini
 * @param {{target:{x:number,y:number}}[]} slots slot tangan dari frame sebelumnya
 * @param {number|((slot:object)=>number)} maxDist jarak maksimum yang masih dianggap
 *   tangan yang sama. Boleh berupa fungsi per-slot: slot yang sudah lama tidak
 *   terlihat pantas diberi toleransi lebih besar karena tangan sempat bergerak jauh
 *   selama tidak terdeteksi.
 * @returns {Map<object, object>} deteksi → slot. Deteksi tanpa pasangan tidak masuk map.
 */
export function matchDetectionsToSlots(detections, slots, maxDist) {
  const limitFor = typeof maxDist === 'function' ? maxDist : () => maxDist;

  const pairs = [];
  for (const d of detections) {
    for (const s of slots) {
      const dist = Math.hypot(d.pos.x - s.target.x, d.pos.y - s.target.y);
      if (dist <= limitFor(s)) pairs.push({ d, s, dist });
    }
  }
  pairs.sort((a, b) => a.dist - b.dist);

  const takenDetection = new Set();
  const takenSlot = new Set();
  const matched = new Map();

  for (const p of pairs) {
    if (takenDetection.has(p.d) || takenSlot.has(p.s)) continue;
    takenDetection.add(p.d);
    takenSlot.add(p.s);
    matched.set(p.d, p.s);
  }

  return matched;
}
