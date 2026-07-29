/**
 * physics.js — lintasan lempar, gravitasi, dan integrasi gerak.
 *
 * Buah dilempar dari bawah layar sebagai proyektil. Kecepatan awal TIDAK diacak
 * bebas: kita tentukan dulu di ketinggian berapa lintasan harus mencapai puncak,
 * lalu hitung mundur kecepatannya dengan v = sqrt(2·g·h). Kalau diacak bebas,
 * sebagian buah akan terbang keluar layar (tidak bisa ditebas, terasa tidak adil)
 * dan sebagian lagi nyaris tidak naik.
 */

import { CONFIG, sc } from './config.js';

export function gravity() {
  return sc(CONFIG.physics.gravity);
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

/**
 * Hitung titik & kecepatan awal lemparan.
 * @param {number} W lebar canvas
 * @param {number} H tinggi canvas
 * @param {number} radius radius objek (supaya spawn tepat di luar layar)
 */
export function makeThrow(W, H, radius) {
  const g = gravity();

  // Puncak lintasan sebagai fraksi tinggi layar — dijamin masih terlihat.
  const apexFraction = rand(CONFIG.physics.apexMin, CONFIG.physics.apexMax);
  const riseHeight = H * apexFraction + radius;
  const vy = -Math.sqrt(2 * g * riseHeight);

  const x = rand(W * 0.12, W * 0.88);
  const y = H + radius;

  // Arahkan drift horizontal ke tengah layar supaya objek tidak kabur ke samping
  // sebelum sempat ditebas.
  const towardCenter = (W / 2 - x) / (W / 2); // -1..1
  const drift = sc(CONFIG.physics.driftMax);
  const vx = towardCenter * drift * rand(0.25, 0.8) + rand(-drift, drift) * 0.25;

  return {
    x,
    y,
    vx,
    vy,
    rotSpeed: rand(-CONFIG.physics.spinMax, CONFIG.physics.spinMax),
  };
}

/** Integrasi satu langkah waktu untuk objek yang punya x,y,vx,vy,rot,rotSpeed. */
export function integrate(obj, dt) {
  obj.vy += gravity() * dt;
  obj.x += obj.vx * dt;
  obj.y += obj.vy * dt;
  obj.rot += obj.rotSpeed * dt;
}

/**
 * Kecepatan tambahan untuk belahan buah: keduanya terdorong TEGAK LURUS terhadap
 * garis potong, ke arah berlawanan — itulah yang membuat potongan terlihat "terbelah"
 * dan bukan sekadar dua objek yang jatuh berdampingan.
 */
export function halfImpulse(sliceDirX, sliceDirY, side) {
  // Normal garis potong = arah tebasan diputar 90°.
  const nx = -sliceDirY;
  const ny = sliceDirX;
  const sign = side === 0 ? -1 : 1;
  const power = sc(CONFIG.physics.halfImpulse) * rand(0.7, 1.15);
  return { vx: nx * sign * power, vy: ny * sign * power };
}

export { rand };
