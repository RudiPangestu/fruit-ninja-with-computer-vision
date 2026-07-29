/**
 * main.js — state machine, game loop, dan perekat semua modul.
 *
 * Dua loop berjalan terpisah:
 *   - Loop INFERENCE (handTracking.js) dipicu oleh frame video baru, ~30fps.
 *   - Loop RENDER (di sini) berjalan di requestAnimationFrame, ~60fps.
 * Kursor mengejar posisi target hasil inference secara eksponensial, jadi trail
 * tetap mulus 60fps meski deteksi tangan hanya 30fps.
 */

import { CONFIG, setScale, sc } from './config.js';
import { HandTracker } from './handTracking.js';
import { Cursor } from './sliceDetection.js';
import { Fruit, Bomb, FruitHalf, randomFruitDef } from './entities.js';
import { Effects } from './particles.js';
import { AudioEngine } from './audio.js';
import * as UI from './ui.js';

const HAND_COLORS = {
  Left: '#4fc3ff',
  Right: '#ff9f4f',
  mouse: '#b57bff',
};

const HIGHSCORE_KEY = 'fruitninja.cv.highscore';

const State = {
  LOADING: 'loading',
  ERROR: 'error',
  MENU: 'menu',
  PLAYING: 'playing',
  GAME_OVER: 'gameover',
};

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.ctx = this.canvas.getContext('2d');
    this.video = document.getElementById('cam');
    this.stage = document.getElementById('stage');

    this.tracker = new HandTracker();
    this.effects = new Effects();
    this.audio = new AudioEngine();

    this.state = State.LOADING;
    this.loadingMessage = 'Menyiapkan...';
    this.errorMessage = '';

    /** @type {Map<string, Cursor>} */
    this.cursors = new Map();
    this.mouseMode = CONFIG.debug.startInMouseMode;
    this.mousePos = { x: 0, y: 0 };
    this.hasMouseInput = false;
    this.debug = CONFIG.debug.startVisible;

    this.objects = [];
    this.halves = [];

    this.score = 0;
    this.lives = CONFIG.rules.lives;
    this.highScore = Number(localStorage.getItem(HIGHSCORE_KEY) || 0);
    this.activeCombo = 0;
    this.lastCause = null;

    this.spawnTimer = 0;
    this.shake = 0;
    this.timeScale = 1;
    this.slowMoUntil = 0;

    this.renderFps = 0;
    this._frameStamps = [];

    this.W = 0;
    this.H = 0;
    // Dua target terpisah: menu di tengah layar, restart lebih ke bawah supaya
    // tidak tertutup teks skor akhir.
    this.menuTarget = { x: 0, y: 0, r: 0 };
    this.restartTarget = { x: 0, y: 0, r: 0 };

    this._bindEvents();
    this._resize();
  }

  // ------------------------------------------------------------- lifecycle

  async boot() {
    try {
      await this.tracker.loadModel((msg) => {
        this.loadingMessage = msg;
      });
    } catch (err) {
      this.errorMessage = `Gagal memuat model MediaPipe: ${err.message}. Pastikan ada koneksi internet saat pertama kali membuka game.`;
      this.state = State.ERROR;
      return;
    }

    this.loadingMessage = 'Menunggu izin kamera...';
    try {
      await this.tracker.startCamera(this.video);
    } catch (err) {
      this.errorMessage = err.message;
      this.state = State.ERROR;
      return;
    }

    this.tracker.startInferenceLoop(() => ({ width: this.W, height: this.H }));
    this.stage.classList.add('camera-on');
    this.state = State.MENU;
  }

  startGame() {
    this.objects.length = 0;
    this.halves.length = 0;
    this.effects.clear();
    this.score = 0;
    this.lives = CONFIG.rules.lives;
    this.activeCombo = 0;
    this.lastCause = null;
    this.spawnTimer = 0.6;
    this.shake = 0;
    this.timeScale = 1;
    for (const c of this.cursors.values()) c.comboCount = 0;
    this.state = State.PLAYING;
    this.audio.start();
  }

  endGame(cause) {
    this.lastCause = cause;
    this.state = State.GAME_OVER;
    if (this.score > this.highScore) {
      this.highScore = this.score;
      localStorage.setItem(HIGHSCORE_KEY, String(this.highScore));
    }
    this.audio.gameOver();
  }

  // ---------------------------------------------------------------- events

  _bindEvents() {
    window.addEventListener('resize', () => this._resize());

    window.addEventListener('keydown', (e) => {
      this.audio.unlock();
      const k = e.key.toLowerCase();
      if (k === 'm') {
        this.mouseMode = !this.mouseMode;
        this.cursors.clear();
        // Beri posisi awal supaya kursor langsung ada walau mouse belum digerakkan
        // (mis. masuk mode mouse lalu mulai lewat tombol Enter).
        if (this.mouseMode && !this.hasMouseInput) {
          this.mousePos = { x: this.W / 2, y: this.H * 0.75 };
          this.hasMouseInput = true;
        }
        // Mode mouse tetap bisa dipakai walau kamera gagal — penting untuk
        // development dan sebagai jalan keluar kalau webcam bermasalah.
        if (this.state === State.ERROR && this.mouseMode) this.state = State.MENU;
      } else if (k === 'd') {
        this.debug = !this.debug;
      } else if (k === 's') {
        this.audio.toggle();
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (this.state === State.MENU || this.state === State.GAME_OVER) this.startGame();
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mousePos.x = e.clientX - rect.left;
      this.mousePos.y = e.clientY - rect.top;
      this.hasMouseInput = true;
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      const rect = this.canvas.getBoundingClientRect();
      this.mousePos.x = e.clientX - rect.left;
      this.mousePos.y = e.clientY - rect.top;
      this.hasMouseInput = true;
      if (this.state === State.MENU || this.state === State.GAME_OVER) this.startGame();
    });
  }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;

    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.W = w;
    this.H = h;
    // Semua nilai px di CONFIG dikalibrasi pada tinggi acuan; skala ulang di sini
    // supaya feel game sama di layar kecil maupun besar.
    setScale(h);

    this.menuTarget = { x: w / 2, y: h * 0.5, r: sc(88) };
    this.restartTarget = { x: w / 2, y: h * 0.72, r: sc(66) };
  }

  // ---------------------------------------------------------------- kursor

  _syncCursors(dt, now) {
    if (this.mouseMode) {
      if (!this.hasMouseInput) {
        this.cursors.clear();
        return;
      }
      let c = this.cursors.get('mouse');
      if (!c || this.cursors.size > 1) {
        this.cursors.clear();
        c = new Cursor('mouse', 'mouse', HAND_COLORS.mouse);
        this.cursors.set('mouse', c);
      }
      c.update(this.mousePos.x, this.mousePos.y, dt, now);
      return;
    }

    const hands = this.tracker.getActiveHands();
    const seen = new Set();

    for (const hand of hands) {
      seen.add(hand.key);
      let c = this.cursors.get(hand.key);
      if (!c) {
        // Label handedness bisa sama untuk dua slot (MediaPipe kadang melabeli
        // keduanya 'Right'); pastikan warna trail tetap berbeda agar pemain bisa
        // membedakan tangan kiri dan kanannya di layar.
        const used = new Set(Array.from(this.cursors.values()).map((x) => x.color));
        let color = HAND_COLORS[hand.handedness] || HAND_COLORS.Right;
        if (used.has(color)) {
          color = [HAND_COLORS.Left, HAND_COLORS.Right, '#7fffd4'].find((x) => !used.has(x)) || color;
        }
        c = new Cursor(hand.key, hand.handedness, color);
        this.cursors.set(hand.key, c);
      }
      // Diredupkan saat deteksi sedang putus (paling sering: tangan melintas di
      // depan wajah). Tanpa penanda ini kursor yang membeku terlihat seperti game
      // yang hang.
      c.stale = now - hand.lastSeen > CONFIG.hand.staleAfterMs;

      if (hand.fresh) {
        // Tangan baru muncul, atau muncul lagi setelah hilang cukup lama:
        // tempatkan langsung supaya tidak ada segmen palsu dari posisi lama ke
        // posisi baru (yang bisa memotong buah tanpa diayun pemain).
        c.teleport(hand.target.x, hand.target.y);
        hand.fresh = false;
      } else {
        c.update(hand.target.x, hand.target.y, dt, now);
      }
    }

    for (const key of this.cursors.keys()) {
      if (!seen.has(key)) this.cursors.delete(key);
    }
  }

  get handCount() {
    return this.mouseMode ? 0 : this.tracker.hands.size;
  }

  get hasInput() {
    return this.cursors.size > 0;
  }

  /** Audio belum boleh berbunyi sampai ada klik/tombol dari pengguna. */
  get audioLocked() {
    return this.audio.enabled && !this.audio.ctx;
  }

  // ------------------------------------------------------------ game logic

  _spawnInterval() {
    const raw = CONFIG.spawn.intervalStart - this.score * CONFIG.spawn.intervalDecayPerScore;
    return Math.max(CONFIG.spawn.intervalMin, raw) / 1000;
  }

  _bombChance() {
    if (this.score < CONFIG.spawn.bombFreeScore) return 0;
    const t = Math.min(1, (this.score - CONFIG.spawn.bombFreeScore) / CONFIG.spawn.bombRampScore);
    return CONFIG.spawn.bombChanceStart + (CONFIG.spawn.bombChanceMax - CONFIG.spawn.bombChanceStart) * t;
  }

  _spawnWave() {
    const maxCount = Math.min(
      CONFIG.spawn.burstMax,
      1 + Math.floor(this.score / CONFIG.spawn.burstScorePerExtra)
    );
    const count = 1 + Math.floor(Math.random() * maxCount);
    const bombChance = this._bombChance();

    for (let i = 0; i < count; i++) {
      if (Math.random() < bombChance) this.objects.push(new Bomb(this.W, this.H));
      else this.objects.push(new Fruit(this.W, this.H, randomFruitDef()));
    }
  }

  _updatePlaying(dt, now) {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this._spawnWave();
      this.spawnTimer = this._spawnInterval();
    }

    for (const o of this.objects) o.update(dt, this.H);
    for (const h of this.halves) h.update(dt, this.H);

    this._resolveSlices(now);

    // Buah yang lolos ke bawah layar.
    let lostLife = false;
    for (const o of this.objects) {
      if (!o.alive && o.missed) {
        this.lives--;
        lostLife = true;
      }
    }
    if (lostLife) {
      this.audio.lifeLost();
      this.shake = Math.max(this.shake, sc(CONFIG.feel.shakeOnBomb) * 0.35);
      if (this.lives <= 0) {
        this.endGame('missed');
        return;
      }
    }

    this.objects = this.objects.filter((o) => o.alive);
    this.halves = this.halves.filter((h) => h.alive);
  }

  _resolveSlices(now) {
    this.activeCombo = 0;

    for (const cursor of this.cursors.values()) {
      for (const obj of this.objects) {
        if (!obj.alive) continue;
        if (!cursor.hits(obj.x, obj.y, obj.hitRadius)) continue;

        if (obj.isBomb) {
          this._hitBomb(obj);
          if (this.state !== State.PLAYING) return;
        } else {
          this._sliceFruit(obj, cursor, now);
        }
      }

      // Combo yang sudah berakhir → tampilkan ringkasannya.
      const finished = cursor.tickCombo(now);
      if (finished >= CONFIG.rules.comboMinCount) {
        this.effects.text(this.W / 2, this.H * 0.32, `${finished} COMBO!`, '#ffd75e', sc(52));
        this.audio.combo(finished);
      }
      this.activeCombo = Math.max(this.activeCombo, cursor.comboCount);
    }
  }

  _sliceFruit(fruit, cursor, now) {
    fruit.alive = false;
    fruit.enteredScreen = false; // sudah ditebas → jangan dihitung sebagai buah yang lolos

    const dir = cursor.direction;
    this.halves.push(new FruitHalf(fruit, dir.x, dir.y, 0));
    this.halves.push(new FruitHalf(fruit, dir.x, dir.y, 1));

    this.effects.juiceBurst(fruit.x, fruit.y, fruit.def.juice, CONFIG.feel.particlesPerSlice);

    const combo = cursor.registerSlice(now);
    const bonus = combo >= CONFIG.rules.comboMinCount ? combo * CONFIG.rules.comboBonusPerFruit : 0;
    const gained = fruit.def.score + bonus;
    this.score += gained;

    this.effects.text(fruit.x, fruit.y, `+${gained}`, bonus ? '#ffd75e' : '#ffffff', sc(30));
    this.audio.slice(combo);

    if (combo >= CONFIG.feel.slowMoCombo) {
      this.slowMoUntil = now + CONFIG.feel.slowMoDurationMs;
    }
  }

  _hitBomb(bomb) {
    bomb.alive = false;
    this.effects.explosion(bomb.x, bomb.y, CONFIG.feel.particlesOnBomb);
    this.shake = sc(CONFIG.feel.shakeOnBomb);
    this.audio.bomb();

    if (CONFIG.rules.bombPenalty === 'gameover') {
      this.endGame('bomb');
    } else {
      this.lives--;
      if (this.lives <= 0) this.endGame('bomb');
    }
  }

  /** Target harus DITEBAS, bukan disentuh — sekaligus jadi tutorial mekanik utama. */
  _checkStartTarget(target) {
    for (const cursor of this.cursors.values()) {
      if (cursor.hits(target.x, target.y, target.r + sc(CONFIG.slice.hitRadiusBonus))) {
        this.audio.unlock();
        this.effects.juiceBurst(target.x, target.y, '#7fe07f', 22);
        this.startGame();
        return;
      }
    }
  }

  // -------------------------------------------------------------- render

  _drawWorld(now) {
    const ctx = this.ctx;
    ctx.save();
    if (this.shake > 0.5) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }

    for (const h of this.halves) h.draw(ctx);
    for (const o of this.objects) o.draw(ctx);
    this.effects.draw(ctx);

    ctx.restore();
  }

  /** Kursor selalu digambar paling akhir supaya tidak pernah tertutup overlay. */
  _drawCursors(now) {
    for (const c of this.cursors.values()) c.draw(this.ctx, now);
  }

  frame(now, dtReal) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.W, this.H);

    // Slow-motion hanya memperlambat dunia, bukan kursor — kursor tetap memakai
    // waktu nyata supaya kontrol tidak ikut terasa berat.
    this.timeScale = now < this.slowMoUntil ? CONFIG.feel.slowMoScale : 1;
    const dtWorld = dtReal * this.timeScale;

    this.shake = Math.max(0, this.shake - this.shake * CONFIG.feel.shakeDecayPerSecond * dtReal);

    this._syncCursors(dtReal, now);
    this.effects.update(dtWorld);

    switch (this.state) {
      case State.LOADING:
        UI.drawLoading(ctx, this.W, this.H, this.loadingMessage);
        break;

      case State.ERROR:
        UI.drawError(ctx, this.W, this.H, this.errorMessage);
        this._drawCursors(now);
        break;

      case State.MENU:
        this._drawWorld(now);
        UI.drawMenu(ctx, this.W, this.H, this, this.menuTarget, now);
        if (!this.hasInput && !this.mouseMode) UI.drawHandLost(ctx, this.W, this.H);
        this._drawCursors(now);
        this._checkStartTarget(this.menuTarget);
        break;

      case State.PLAYING:
        if (!this.hasInput) {
          // Tangan hilang → jeda otomatis. Dunia tidak di-update supaya buah
          // tidak jatuh dan menghabiskan nyawa saat pemain tidak bisa bermain.
          this._drawWorld(now);
          UI.drawHUD(ctx, this.W, this.H, this);
          UI.drawHandLost(ctx, this.W, this.H);
        } else {
          this._updatePlaying(dtWorld, now);
          this._drawWorld(now);
          UI.drawHUD(ctx, this.W, this.H, this);
          this._drawCursors(now);
        }
        break;

      case State.GAME_OVER:
        // Belahan DAN buah sisa tetap dianimasikan supaya layar tidak membeku
        // mendadak dan tidak ada objek yang menggantung diam di udara.
        for (const h of this.halves) h.update(dtWorld, this.H);
        for (const o of this.objects) o.update(dtWorld, this.H);
        this.halves = this.halves.filter((h) => h.alive);
        this.objects = this.objects.filter((o) => o.alive);
        this._drawWorld(now);
        UI.drawGameOver(ctx, this.W, this.H, this);
        this._drawTarget(now, this.restartTarget, 'TEBAS');
        this._drawCursors(now);
        this._checkStartTarget(this.restartTarget);
        break;
    }

    if (this.debug) {
      UI.drawDebug(ctx, this.W, this.H, {
        renderFps: this.renderFps,
        inferenceFps: this.tracker.inferenceFps,
        handCount: this.handCount,
        cursorCount: this.cursors.size,
        speeds: Array.from(this.cursors.values()).map((c) => c.speed),
        slicing: Array.from(this.cursors.values()).map((c) => c.isSlicing),
        objectCount: this.objects.length + this.halves.length,
        particleCount: this.effects.count,
        mouseMode: this.mouseMode,
        hands: this.mouseMode ? [] : this.tracker.getActiveHands(),
        objects: this.objects,
      });
    }
  }

  _drawTarget(now, t, label) {
    const ctx = this.ctx;
    const pulse = 1 + Math.sin(now / 320) * 0.05;
    const r = t.r * pulse;

    ctx.save();
    ctx.beginPath();
    ctx.arc(t.x, t.y, r, 0, Math.PI * 2);
    const grad = ctx.createRadialGradient(t.x, t.y - r * 0.3, r * 0.1, t.x, t.y, r);
    grad.addColorStop(0, '#7fe07f');
    grad.addColorStop(1, '#1f7a3d');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = sc(4);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();
    ctx.font = `800 ${sc(22)}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = sc(5);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeText(label, t.x, t.y);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, t.x, t.y);
    ctx.restore();
  }

  trackFps(now) {
    this._frameStamps.push(now);
    while (this._frameStamps.length && now - this._frameStamps[0] > 1000) {
      this._frameStamps.shift();
    }
    this.renderFps = this._frameStamps.length;
  }
}

// ------------------------------------------------------------------- start

const game = new Game();
game.boot();

let last = performance.now();
function loop(now) {
  // Batasi dt: pindah tab atau lag panjang tidak boleh membuat objek melompat
  // menembus layar dalam satu frame.
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  game.trackFps(now);
  game.frame(now, dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// Untuk eksperimen cepat dari console browser: window.game.CONFIG, dsb.
window.game = game;
window.CONFIG = CONFIG;
