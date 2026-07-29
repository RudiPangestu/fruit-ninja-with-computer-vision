/**
 * sliceDetection.js — inti "rasa" game.
 *
 * Kesalahan paling umum di game seperti ini adalah menganggap tebasan = "kursor berada
 * di dalam lingkaran buah". Itu salah dua kali:
 *
 *   a) TUNNELING. Pada 60fps, tangan yang diayun cepat berpindah 200-400 px antar-frame.
 *      Kalau kita hanya mengecek posisi titik tiap frame, buah yang dilewati di
 *      tengah-tengah lompatan itu tidak akan pernah terdeteksi. Ayunan cepat — justru
 *      yang paling memuaskan — malah paling sering gagal.
 *      Solusi: uji perpotongan SEGMEN GARIS (posisi frame lalu → frame sekarang)
 *      dengan lingkaran buah.
 *
 *   b) SENTUHAN DIAM. Tanpa syarat kecepatan, cukup menaruh tangan diam di jalur buah
 *      untuk memanen poin. Tidak ada skill, tidak seru.
 *      Solusi: gerakan hanya dihitung sebagai tebasan bila kecepatannya melampaui
 *      CONFIG.slice.minSpeed.
 *
 * Deteksi memakai posisi kursor yang SAMA dengan yang digambar di layar (bukan posisi
 * mentah hasil inference), supaya apa yang terlihat pemain persis sama dengan apa yang
 * dihitung game — tebasan jadi terasa adil.
 */

import { CONFIG, sc } from './config.js';

/**
 * Apakah segmen (x1,y1)→(x2,y2) memotong lingkaran (cx,cy,r)?
 * Menyelesaikan |P(t) - C|² = r² untuk P(t) = A + t·(B-A), lalu cek apakah ada
 * akar di dalam [0,1] — atau apakah segmen sepenuhnya berada di dalam lingkaran.
 */
export function segmentCircleIntersect(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const fx = x1 - cx;
  const fy = y1 - cy;

  const a = dx * dx + dy * dy;
  if (a < 1e-9) {
    // Segmen sepanjang nol → jatuh kembali ke uji titik-dalam-lingkaran.
    return fx * fx + fy * fy <= r * r;
  }

  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  let disc = b * b - 4 * a * c;
  if (disc < 0) return false; // garis tidak pernah menyentuh lingkaran

  disc = Math.sqrt(disc);
  const t1 = (-b - disc) / (2 * a);
  const t2 = (-b + disc) / (2 * a);

  if (t1 >= 0 && t1 <= 1) return true; // masuk lingkaran di dalam segmen
  if (t2 >= 0 && t2 <= 1) return true; // keluar lingkaran di dalam segmen
  return t1 < 0 && t2 > 1; // segmen seluruhnya di dalam lingkaran
}

let cursorSeq = 0;

export class Cursor {
  /**
   * @param {string} id     pengenal unik (key tangan, atau 'mouse')
   * @param {string} label  ditampilkan di debug overlay
   * @param {string} color  warna trail
   */
  constructor(id, label, color) {
    this.id = id;
    this.seq = cursorSeq++;
    this.label = label;
    this.color = color;

    this.x = 0;
    this.y = 0;
    this.prevX = 0;
    this.prevY = 0;
    this.initialized = false;

    /** @type {{x:number,y:number,t:number}[]} ring buffer posisi terakhir */
    this.trail = [];

    this.speed = 0;
    this.comboCount = 0;
    this.lastSliceTime = -Infinity;
    this.sliceActiveUntil = -Infinity;
    this.now = -Infinity; // waktu update terakhir, dipakai untuk histeresis
    // True saat tangan pemiliknya sedang tidak terdeteksi. Kursor tetap digambar
    // di posisi terakhir tapi diredupkan, supaya pemain paham tracking-nya yang
    // putus — bukan game-nya yang membeku.
    this.stale = false;
  }

  /** Tempatkan kursor tanpa menghasilkan segmen palsu (saat pertama muncul). */
  teleport(x, y) {
    this.x = this.prevX = x;
    this.y = this.prevY = y;
    this.trail.length = 0;
    this.trail.push({ x, y, t: performance.now() });
    this.initialized = true;
    this.speed = 0;
    this.sliceActiveUntil = -Infinity;
  }

  /**
   * Kejar posisi target hasil inference. Inference berjalan ~30fps sementara render
   * 60fps; pengejaran eksponensial ini yang membuat trail tetap mulus tanpa perlu
   * menambah filter baru.
   */
  update(targetX, targetY, dt, now) {
    if (!this.initialized) {
      this.teleport(targetX, targetY);
      return;
    }

    this.prevX = this.x;
    this.prevY = this.y;

    // Frame-rate independent: alpha = 1 - e^(-k·dt)
    const alpha = 1 - Math.exp(-CONFIG.cursor.followPerSecond * dt);
    this.x += (targetX - this.x) * alpha;
    this.y += (targetY - this.y) * alpha;

    this.trail.push({ x: this.x, y: this.y, t: now });
    while (
      this.trail.length > CONFIG.trail.maxPoints ||
      (this.trail.length > 2 && now - this.trail[0].t > CONFIG.trail.lifetimeMs)
    ) {
      this.trail.shift();
    }

    this.speed = this._computeSpeed(now);

    // Histeresis: satu ayunan pada 30fps hanya menghasilkan 4-6 sampel kecepatan,
    // dan sering ada satu frame yang nilainya anjlok (deteksi meleset, atau titik
    // trail berdempetan). Tanpa penahan ini, buah yang kebetulan dilewati pada
    // frame tersebut tidak terpotong — pemain merasa ayunannya "tidak kena"
    // padahal sudah jelas mengayun.
    if (this.speed >= sc(CONFIG.slice.minSpeed)) {
      this.sliceActiveUntil = now + CONFIG.slice.activeGraceMs;
    }
    this.now = now;
  }

  /**
   * Kecepatan diukur pada jendela waktu, bukan dari satu frame. Satu frame terlalu
   * berisik: jitter kecil pada dt bisa membuat kecepatan melonjak dan memicu tebasan
   * palsu, atau sebaliknya menjatuhkannya di bawah ambang saat ayunan sebenarnya cepat.
   */
  _computeSpeed(now) {
    if (this.trail.length < 2) return 0;
    const cutoff = now - CONFIG.slice.speedWindowMs;
    let start = this.trail[0];
    for (let i = this.trail.length - 1; i >= 0; i--) {
      if (this.trail[i].t <= cutoff) {
        start = this.trail[i];
        break;
      }
      start = this.trail[i];
    }
    const end = this.trail[this.trail.length - 1];
    const dtSec = (end.t - start.t) / 1000;
    if (dtSec <= 0) return 0;
    return Math.hypot(end.x - start.x, end.y - start.y) / dtSec;
  }

  /**
   * Apakah kursor sedang dalam ayunan? True bila kecepatan melampaui ambang,
   * ATAU masih dalam masa histeresis setelah ambang terlampaui.
   */
  get isSlicing() {
    return this.speed >= sc(CONFIG.slice.minSpeed) || this.now <= this.sliceActiveUntil;
  }

  /** Segmen yang dilalui kursor sejak frame lalu. */
  get segment() {
    return { x1: this.prevX, y1: this.prevY, x2: this.x, y2: this.y };
  }

  /** Arah tebasan (unit vector) — dipakai untuk menentukan orientasi belahan buah. */
  get direction() {
    const dx = this.x - this.prevX;
    const dy = this.y - this.prevY;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return { x: 1, y: 0 };
    return { x: dx / len, y: dy / len };
  }

  /**
   * Uji apakah kursor menebas objek pada frame ini.
   * @param {number} hitRadius radius efektif objek — pemanggil yang menentukan
   *   pelonggarannya, supaya buah bisa pemaaf sementara bom tetap presisi.
   * @returns {boolean}
   */
  hits(objX, objY, hitRadius) {
    if (!this.isSlicing) return false;
    const s = this.segment;
    return segmentCircleIntersect(s.x1, s.y1, s.x2, s.y2, objX, objY, hitRadius);
  }

  /**
   * Catat satu tebasan berhasil dan kembalikan hitungan combo saat ini.
   * Tebasan yang berdekatan waktunya dianggap satu ayunan menerus.
   */
  registerSlice(now) {
    if (now - this.lastSliceTime <= CONFIG.slice.comboGraceMs) this.comboCount++;
    else this.comboCount = 1;
    this.lastSliceTime = now;
    return this.comboCount;
  }

  /** Reset combo kalau ayunan sudah berhenti cukup lama. */
  tickCombo(now) {
    if (this.comboCount > 0 && now - this.lastSliceTime > CONFIG.slice.comboGraceMs) {
      const finished = this.comboCount;
      this.comboCount = 0;
      return finished;
    }
    return 0;
  }

  /** Gambar ribbon trail yang meruncing dan memudar. */
  draw(ctx, now) {
    if (this.trail.length < 2) return;

    const pts = this.trail;
    const baseWidth = sc(CONFIG.trail.width);
    const dim = this.stale ? 0.3 : 1; // tracking putus → kursor diredupkan

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Digambar sebagai rangkaian segmen dengan lebar & alpha menurun ke belakang,
    // lebih murah dan lebih mudah dikendalikan daripada satu path dengan gradient.
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const age = (now - b.t) / CONFIG.trail.lifetimeMs;
      const life = Math.max(0, 1 - age);
      const t = i / (pts.length - 1);
      const w = baseWidth * t * life;
      if (w < 0.5) continue;

      ctx.globalAlpha = 0.85 * life * t * dim;
      ctx.strokeStyle = this.color;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // Inti putih supaya terlihat seperti kilatan pedang.
      ctx.globalAlpha = 0.9 * life * t * dim;
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = w * 0.35;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // Titik kursor: berubah saat kecepatan cukup untuk menebas, memberi umpan balik
    // langsung soal "sekarang saya sedang bisa memotong atau tidak".
    const r = sc(CONFIG.cursor.radius);
    const active = this.isSlicing;
    ctx.globalAlpha = dim;
    ctx.beginPath();
    ctx.arc(this.x, this.y, active ? r * 0.55 : r, 0, Math.PI * 2);
    ctx.fillStyle = active ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.25)';
    ctx.fill();
    ctx.lineWidth = sc(3);
    ctx.strokeStyle = this.color;
    ctx.stroke();

    ctx.restore();
  }
}
