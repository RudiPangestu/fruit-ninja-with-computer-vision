/**
 * Smoke test jalur render.
 *
 * Semua kode menggambar dijalankan terhadap CanvasRenderingContext2D tiruan.
 * Tidak memeriksa hasil visual — tujuannya menangkap error runtime (variabel tidak
 * terdefinisi, method salah nama, state save/restore tidak seimbang) tanpa perlu
 * membuka browser.
 */

import { CONFIG, setScale, sc, FRUITS } from '../js/config.js';
import { Fruit, Bomb, FruitHalf } from '../js/entities.js';
import { Effects } from '../js/particles.js';
import { Cursor } from '../js/sliceDetection.js';
import * as UI from '../js/ui.js';

setScale(900);

let pass = 0;
let fail = 0;

function check(name, fn) {
  try {
    fn();
    pass++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    fail++;
    console.log(`  FAIL  ${name}\n        ${err.stack.split('\n').slice(0, 3).join('\n        ')}`);
  }
}

/** Context tiruan: mencatat kedalaman save/restore, sisanya no-op. */
function makeCtx() {
  const state = { depth: 0, maxDepth: 0, calls: 0 };
  const explicit = {
    save() {
      state.depth++;
      state.maxDepth = Math.max(state.maxDepth, state.depth);
    },
    restore() {
      state.depth--;
      if (state.depth < 0) throw new Error('restore() lebih banyak daripada save()');
    },
    measureText(t) {
      return { width: String(t).length * 8 };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createPattern() {
      return null;
    },
  };

  const target = { __state: state };
  return new Proxy(target, {
    get(obj, prop) {
      if (prop in explicit) {
        return (...args) => {
          state.calls++;
          return explicit[prop](...args);
        };
      }
      if (prop in obj) return obj[prop];
      // Properti gaya (fillStyle, font, dsb) dibaca-tulis biasa; method jadi no-op.
      return (...args) => {
        state.calls++;
        void args;
      };
    },
    set(obj, prop, value) {
      obj[prop] = value;
      return true;
    },
  });
}

const W = 1600;
const H = 900;

console.log('\n[1] menggambar entitas');
for (const def of FRUITS) {
  check(`buah utuh: ${def.id}`, () => {
    const ctx = makeCtx();
    const f = new Fruit(W, H, def);
    f.draw(ctx);
    if (ctx.__state.depth !== 0) throw new Error(`save/restore tidak seimbang: ${ctx.__state.depth}`);
    if (ctx.__state.calls === 0) throw new Error('tidak ada operasi menggambar');
  });

  check(`belahan buah: ${def.id}`, () => {
    const ctx = makeCtx();
    const f = new Fruit(W, H, def);
    for (const side of [0, 1]) {
      new FruitHalf(f, 0.8, 0.6, side).draw(ctx);
    }
    if (ctx.__state.depth !== 0) throw new Error(`save/restore tidak seimbang: ${ctx.__state.depth}`);
  });
}

check('bom', () => {
  const ctx = makeCtx();
  const b = new Bomb(W, H);
  b.update(1 / 60, H);
  b.draw(ctx);
  if (ctx.__state.depth !== 0) throw new Error(`save/restore tidak seimbang: ${ctx.__state.depth}`);
});

console.log('\n[2] partikel & teks melayang');
check('percikan jus, ledakan, dan teks skor', () => {
  const ctx = makeCtx();
  const fx = new Effects();
  fx.juiceBurst(400, 300, '#ff0000', CONFIG.feel.particlesPerSlice);
  fx.explosion(800, 400, CONFIG.feel.particlesOnBomb);
  fx.text(600, 200, '+30', '#ffd75e', sc(30));
  for (let i = 0; i < 60; i++) fx.update(1 / 60);
  fx.draw(ctx);
  if (ctx.__state.depth !== 0) throw new Error('save/restore tidak seimbang');
});

check('partikel akhirnya habis', () => {
  const fx = new Effects();
  fx.juiceBurst(0, 0, '#fff', 20);
  for (let i = 0; i < 300; i++) fx.update(1 / 60);
  if (fx.count !== 0) throw new Error(`masih tersisa ${fx.count} partikel`);
});

console.log('\n[3] kursor & trail');
check('kursor menggambar trail tanpa error', () => {
  const ctx = makeCtx();
  const c = new Cursor('h', 'Right', '#ff9f4f');
  c.teleport(100, 100);
  let now = 1000;
  for (let i = 0; i < 40; i++) {
    now += 1000 / 60;
    c.update(100 + i * 25, 100 + Math.sin(i / 4) * 60, 1 / 60, now);
  }
  c.draw(ctx, now);
  if (ctx.__state.depth !== 0) throw new Error('save/restore tidak seimbang');
});

check('kursor dengan trail kosong tidak error', () => {
  const ctx = makeCtx();
  const c = new Cursor('h', 'Right', '#fff');
  c.draw(ctx, performance.now());
});

console.log('\n[4] UI');

const fakeGame = {
  score: 1240,
  highScore: 3300,
  lives: 2,
  activeCombo: 3,
  handCount: 2,
  mouseMode: false,
  audioLocked: true,
  lastCause: 'bomb',
};

check('HUD', () => {
  const ctx = makeCtx();
  UI.drawHUD(ctx, W, H, fakeGame);
  if (ctx.__state.depth !== 0) throw new Error('save/restore tidak seimbang');
});

check('layar loading', () => {
  const ctx = makeCtx();
  UI.drawLoading(ctx, W, H, 'Memuat model tangan...');
  if (ctx.__state.depth !== 0) throw new Error('save/restore tidak seimbang');
});

check('layar error (pesan panjang dibungkus)', () => {
  const ctx = makeCtx();
  UI.drawError(
    ctx,
    W,
    H,
    'Izin kamera ditolak. Klik ikon kamera di address bar, izinkan akses, lalu muat ulang halaman.'
  );
  if (ctx.__state.depth !== 0) throw new Error('save/restore tidak seimbang');
});

check('menu (audio terkunci)', () => {
  const ctx = makeCtx();
  UI.drawMenu(ctx, W, H, fakeGame, { x: W / 2, y: H / 2, r: sc(88) }, performance.now());
  if (ctx.__state.depth !== 0) throw new Error('save/restore tidak seimbang');
});

check('menu (audio aktif)', () => {
  const ctx = makeCtx();
  UI.drawMenu(ctx, W, H, { ...fakeGame, audioLocked: false }, { x: W / 2, y: H / 2, r: sc(88) }, 0);
  if (ctx.__state.depth !== 0) throw new Error('save/restore tidak seimbang');
});

check('overlay tangan hilang', () => {
  const ctx = makeCtx();
  UI.drawHandLost(ctx, W, H);
  if (ctx.__state.depth !== 0) throw new Error('save/restore tidak seimbang');
});

check('game over (rekor baru)', () => {
  const ctx = makeCtx();
  UI.drawGameOver(ctx, W, H, { ...fakeGame, score: 5000, highScore: 5000 });
  if (ctx.__state.depth !== 0) throw new Error('save/restore tidak seimbang');
});

check('game over (bukan rekor)', () => {
  const ctx = makeCtx();
  UI.drawGameOver(ctx, W, H, { ...fakeGame, lastCause: 'missed' });
  if (ctx.__state.depth !== 0) throw new Error('save/restore tidak seimbang');
});

check('debug overlay', () => {
  const ctx = makeCtx();
  const f = new Fruit(W, H, FRUITS[0]);
  UI.drawDebug(ctx, W, H, {
    renderFps: 60,
    inferenceFps: 30,
    handCount: 2,
    cursorCount: 2,
    speeds: [1234.5, 88.2],
    objectCount: 7,
    particleCount: 42,
    mouseMode: false,
    hands: [{ landmarks: Array.from({ length: 21 }, (_, i) => ({ x: i * 10, y: i * 5 })) }],
    objects: [f],
  });
  if (ctx.__state.depth !== 0) throw new Error('save/restore tidak seimbang');
});

check('debug overlay tanpa tangan & tanpa objek', () => {
  const ctx = makeCtx();
  UI.drawDebug(ctx, W, H, {
    renderFps: 60,
    inferenceFps: 0,
    handCount: 0,
    cursorCount: 0,
    speeds: [],
    objectCount: 0,
    particleCount: 0,
    mouseMode: true,
    hands: [],
    objects: [],
  });
});

console.log('\n[5] simulasi sesi permainan');
check('300 frame penuh tanpa error', () => {
  const ctx = makeCtx();
  const objects = [];
  const halves = [];
  const fx = new Effects();
  const cursor = new Cursor('sim', 'Right', '#ff9f4f');
  cursor.teleport(W / 2, H / 2);

  let now = 1000;
  const dt = 1 / 60;
  let sliced = 0;

  for (let frame = 0; frame < 300; frame++) {
    now += dt * 1000;

    if (frame % 25 === 0) {
      objects.push(new Fruit(W, H, FRUITS[frame % FRUITS.length]));
      if (frame % 75 === 0) objects.push(new Bomb(W, H));
    }

    // Ayunan bolak-balik cepat melintasi layar.
    const t = frame / 60;
    cursor.update(W / 2 + Math.sin(t * 8) * W * 0.4, H * 0.55, dt, now);

    for (const o of objects) o.update(dt, H);
    for (const h of halves) h.update(dt, H);

    for (const o of objects) {
      if (!o.alive || o.isBomb) continue;
      if (cursor.hits(o.x, o.y, o.hitRadius)) {
        o.alive = false;
        const d = cursor.direction;
        halves.push(new FruitHalf(o, d.x, d.y, 0));
        halves.push(new FruitHalf(o, d.x, d.y, 1));
        fx.juiceBurst(o.x, o.y, o.def.juice, CONFIG.feel.particlesPerSlice);
        fx.text(o.x, o.y, '+10', '#fff', sc(30));
        cursor.registerSlice(now);
        sliced++;
      }
    }
    cursor.tickCombo(now);
    fx.update(dt);

    for (let i = objects.length - 1; i >= 0; i--) if (!objects[i].alive) objects.splice(i, 1);
    for (let i = halves.length - 1; i >= 0; i--) if (!halves[i].alive) halves.splice(i, 1);

    for (const h of halves) h.draw(ctx);
    for (const o of objects) o.draw(ctx);
    fx.draw(ctx);
    cursor.draw(ctx, now);
  }

  if (ctx.__state.depth !== 0) throw new Error(`save/restore bocor: ${ctx.__state.depth}`);
  if (sliced === 0) throw new Error('tidak ada buah yang tertebas selama simulasi');
  console.log(`        (${sliced} buah tertebas, ${ctx.__state.calls} operasi gambar)`);
});

check('tidak ada kebocoran objek setelah simulasi panjang', () => {
  const objects = [];
  const halves = [];
  const H2 = 900;
  for (let i = 0; i < 20; i++) objects.push(new Fruit(1600, H2, FRUITS[0]));
  for (let f = 0; f < 60 * 12; f++) {
    for (const o of objects) o.update(1 / 60, H2);
    for (const h of halves) h.update(1 / 60, H2);
  }
  const aliveCount = objects.filter((o) => o.alive).length;
  if (aliveCount !== 0) throw new Error(`${aliveCount} objek tidak pernah dibersihkan`);
});

console.log(`\n${'='.repeat(52)}`);
console.log(`  ${pass} lolos, ${fail} gagal`);
console.log('='.repeat(52));
process.exit(fail === 0 ? 0 : 1);
