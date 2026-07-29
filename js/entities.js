/**
 * entities.js — buah, bom, dan potongan buah.
 *
 * Semua digambar prosedural dengan Canvas 2D: tidak ada file gambar sama sekali,
 * jadi project tetap satu folder dan bisa langsung dipublish tanpa mengurus aset.
 */

import { CONFIG, FRUITS, sc } from './config.js';
import { integrate, makeThrow, halfImpulse, rand } from './physics.js';

// ---------------------------------------------------------------- menggambar

/** Kulit buah utuh: gradient bola + kilau. */
function drawRind(ctx, def, r) {
  const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
  grad.addColorStop(0, def.rind);
  grad.addColorStop(1, def.rindDark);

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Kilau spekular kecil di kiri atas.
  ctx.beginPath();
  ctx.ellipse(-r * 0.34, -r * 0.4, r * 0.26, r * 0.16, -0.6, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fill();

  if (def.id === 'watermelon') {
    // Garis-garis semangka.
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = def.rindDark;
    ctx.lineWidth = r * 0.13;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.ellipse(i * r * 0.42, 0, r * 0.1, r, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (def.stem) {
    ctx.beginPath();
    ctx.lineWidth = r * 0.12;
    ctx.strokeStyle = '#6b4a2a';
    ctx.lineCap = 'round';
    ctx.moveTo(0, -r * 0.9);
    ctx.lineTo(r * 0.1, -r * 1.2);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(r * 0.35, -r * 1.12, r * 0.28, r * 0.14, -0.5, 0, Math.PI * 2);
    ctx.fillStyle = '#4f9c3a';
    ctx.fill();
  }
}

/** Permukaan potongan: daging buah + cincin kulit di tepi lengkung. */
function drawFlesh(ctx, def, r) {
  const grad = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
  grad.addColorStop(0, def.fleshLight);
  grad.addColorStop(1, def.flesh);

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Cincin kulit. Karena potongan sudah di-clip, cincin hanya muncul di sisi lengkung.
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.94, 0, Math.PI * 2);
  ctx.lineWidth = r * 0.12;
  ctx.strokeStyle = def.rind;
  ctx.stroke();

  if (def.segments) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = r * 0.05;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r * 0.86, Math.sin(a) * r * 0.86);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (def.seeds) {
    ctx.fillStyle = def.id === 'kiwi' ? '#2c2c2c' : '#22201f';
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.4;
      const d = r * (def.id === 'kiwi' ? 0.5 : 0.45);
      ctx.save();
      ctx.translate(Math.cos(a) * d, Math.sin(a) * d);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.09, r * 0.05, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

// ---------------------------------------------------------------- buah utuh

export class Fruit {
  constructor(W, H, def) {
    this.def = def;
    this.radius = sc(CONFIG.spawn.fruitRadius) * rand(0.88, 1.12);
    const t = makeThrow(W, H, this.radius);
    this.x = t.x;
    this.y = t.y;
    this.vx = t.vx;
    this.vy = t.vy;
    this.rot = rand(0, Math.PI * 2);
    this.rotSpeed = t.rotSpeed;
    this.alive = true;
    this.enteredScreen = false; // supaya buah yang belum sempat terlihat tidak menghukum pemain
  }

  update(dt, H) {
    integrate(this, dt);
    if (this.y < H - this.radius) this.enteredScreen = true;
    if (this.y - this.radius > H + sc(40)) this.alive = false;
  }

  /** Buah yang jatuh keluar layar setelah sempat terlihat = pemain kehilangan nyawa. */
  get missed() {
    return !this.alive && this.enteredScreen;
  }

  /** Hurtbox: lebih besar dari radius gambar supaya tebasan terasa pemaaf. */
  get hitRadius() {
    return this.radius + sc(CONFIG.slice.hitRadiusBonus);
  }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);

    // Bayangan tipis supaya buah tidak terasa menempel di background.
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.beginPath();
    ctx.arc(sc(4), sc(6), this.radius, 0, Math.PI * 2);
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.restore();

    ctx.rotate(this.rot);
    drawRind(ctx, this.def, this.radius);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------- bom

export class Bomb {
  constructor(W, H) {
    this.radius = sc(CONFIG.spawn.bombRadius);
    const t = makeThrow(W, H, this.radius);
    this.x = t.x;
    this.y = t.y;
    this.vx = t.vx;
    this.vy = t.vy;
    this.rot = 0;
    this.rotSpeed = t.rotSpeed * 0.4;
    this.alive = true;
    this.enteredScreen = false;
    this.isBomb = true;
    this.fuse = rand(0, Math.PI * 2);
  }

  update(dt, H) {
    integrate(this, dt);
    this.fuse += dt * 14;
    if (this.y < H - this.radius) this.enteredScreen = true;
    if (this.y - this.radius > H + sc(40)) this.alive = false;
  }

  get missed() {
    return false; // bom yang lolos justru bagus — tidak ada hukuman
  }

  /** Bom TIDAK dilonggarkan: kemurahan hitbox tidak boleh berubah jadi hukuman. */
  get hitRadius() {
    return this.radius + sc(CONFIG.slice.bombHitRadiusBonus);
  }

  draw(ctx) {
    const r = this.radius;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rot);

    const grad = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
    grad.addColorStop(0, '#5a5f66');
    grad.addColorStop(1, '#15181c');
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(-r * 0.32, -r * 0.38, r * 0.22, r * 0.13, -0.6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fill();

    // Sumbu + percikan api yang berkedip.
    ctx.beginPath();
    ctx.lineWidth = r * 0.14;
    ctx.strokeStyle = '#8a6a3d';
    ctx.lineCap = 'round';
    ctx.moveTo(0, -r * 0.92);
    ctx.quadraticCurveTo(r * 0.25, -r * 1.28, r * 0.5, -r * 1.15);
    ctx.stroke();

    const spark = 0.55 + 0.45 * Math.sin(this.fuse);
    ctx.beginPath();
    ctx.arc(r * 0.5, -r * 1.15, r * 0.2 * spark, 0, Math.PI * 2);
    ctx.fillStyle = '#ffcf4d';
    ctx.shadowColor = '#ff8a00';
    ctx.shadowBlur = r * 0.8;
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.restore();
  }
}

// ------------------------------------------------------------ belahan buah

export class FruitHalf {
  /**
   * @param {Fruit} fruit buah asal
   * @param {number} dirX arah tebasan (unit)
   * @param {number} dirY
   * @param {0|1} side sisi mana dari garis potong
   */
  constructor(fruit, dirX, dirY, side) {
    this.def = fruit.def;
    this.radius = fruit.radius;
    this.side = side;
    this.x = fruit.x;
    this.y = fruit.y;

    const imp = halfImpulse(dirX, dirY, side);
    this.vx = fruit.vx * 0.65 + imp.vx;
    this.vy = fruit.vy * 0.65 + imp.vy;

    // Rotasi awal = sudut garis potong, supaya bidang potong sejajar sumbu X lokal.
    this.rot = Math.atan2(dirY, dirX);
    this.rotSpeed =
      (side === 0 ? -1 : 1) * CONFIG.physics.halfSpin * rand(0.5, 1) + fruit.rotSpeed * 0.3;

    this.alive = true;
    this.alpha = 1;
  }

  update(dt, H) {
    integrate(this, dt);
    if (this.y - this.radius > H + sc(60)) this.alive = false;
  }

  draw(ctx) {
    ctx.save();
    ctx.globalAlpha = this.alpha;
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rot);

    const r = this.radius;
    // Clip ke separuh bidang. Karena sudah berada di frame garis potong, batasnya
    // adalah sumbu X lokal — inilah yang membuat sisi potong lurus dan rapi.
    ctx.beginPath();
    if (this.side === 0) ctx.rect(-r * 1.3, -r * 1.3, r * 2.6, r * 1.3);
    else ctx.rect(-r * 1.3, 0, r * 2.6, r * 1.3);
    ctx.clip();

    drawFlesh(ctx, this.def, r);

    // Garis terang tepat di bidang potong — kesan permukaan basah yang baru terbelah.
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.lineTo(r, 0);
    ctx.lineWidth = r * 0.09;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.stroke();

    ctx.restore();
  }
}

/** Pilih jenis buah acak. */
export function randomFruitDef() {
  return FRUITS[Math.floor(Math.random() * FRUITS.length)];
}
