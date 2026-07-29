/**
 * Verifikasi algoritma inti tanpa browser.
 * Menguji klaim yang paling menentukan feel game: anti-tunneling, gate kecepatan,
 * kualitas One Euro Filter, dan lintasan lempar yang selalu terlihat.
 */

import { CONFIG, setScale, sc } from '../js/config.js';
import { segmentCircleIntersect, Cursor } from '../js/sliceDetection.js';
import { matchDetectionsToSlots } from '../js/handMatching.js';
import { OneEuroFilter } from '../js/oneEuroFilter.js';
import { makeThrow, integrate, gravity } from '../js/physics.js';
import { Fruit, FruitHalf } from '../js/entities.js';
import { FRUITS } from '../js/config.js';

setScale(900); // skala 1:1 dengan nilai acuan di CONFIG

let pass = 0;
let fail = 0;
function check(name, cond, detail = '') {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}${detail ? '  — ' + detail : ''}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}${detail ? '  — ' + detail : ''}`);
  }
}

// --------------------------------------------------------------- geometri
console.log('\n[1] segment-circle intersection');
check('segmen menembus lingkaran', segmentCircleIntersect(0, 0, 100, 0, 50, 0, 20));
check('segmen jauh dari lingkaran', !segmentCircleIntersect(0, 0, 100, 0, 50, 500, 20));
check('segmen berhenti sebelum lingkaran', !segmentCircleIntersect(0, 0, 20, 0, 100, 0, 20));
check('segmen menyerempet tepi', segmentCircleIntersect(0, 19, 100, 19, 50, 0, 20));
check('segmen lewat tepat di luar tepi', !segmentCircleIntersect(0, 21, 100, 21, 50, 0, 20));
check('segmen seluruhnya di dalam lingkaran', segmentCircleIntersect(45, 0, 55, 0, 50, 0, 20));
check('segmen nol di dalam lingkaran', segmentCircleIntersect(50, 0, 50, 0, 50, 0, 20));

// ------------------------------------------------------------ anti-tunneling
console.log('\n[2] anti-tunneling (kriteria terima #4)');
{
  const r = sc(CONFIG.spawn.fruitRadius + CONFIG.slice.hitRadiusBonus); // hurtbox efektif
  const fx = 500;
  const fy = 300;

  // Cari kecepatan ayunan minimum di mana pengecekan berbasis titik mulai gagal:
  // terjadi saat setengah lompatan per frame melebihi radius hurtbox.
  const fps = 30;
  const breakingSpeed = 2 * r * fps;

  const probe = (speed) => {
    const jump = speed / fps;
    const x1 = fx - jump / 2;
    const x2 = fx + jump / 2;
    return {
      point: Math.abs(x1 - fx) <= r || Math.abs(x2 - fx) <= r,
      segment: segmentCircleIntersect(x1, fy, x2, fy, fx, fy, r),
      jump,
    };
  };

  const below = probe(breakingSpeed * 0.8);
  const above = probe(breakingSpeed * 1.3);
  const extreme = probe(breakingSpeed * 3);

  check(
    'cek titik masih cukup untuk ayunan sedang',
    below.point === true,
    `${(breakingSpeed * 0.8).toFixed(0)} px/s, lompatan ${below.jump.toFixed(0)}px`
  );
  check(
    'cek titik GAGAL di atas kecepatan kritis (inilah bug-nya)',
    above.point === false && extreme.point === false,
    `kritis ≈${breakingSpeed.toFixed(0)} px/s pada ${fps}fps (hurtbox ${(2 * r).toFixed(0)}px)`
  );
  check(
    'cek segmen BERHASIL di semua kecepatan',
    below.segment && above.segment && extreme.segment,
    `sampai ${(breakingSpeed * 3).toFixed(0)} px/s`
  );
}

// --------------------------------------------------------- gate kecepatan
console.log('\n[3] gate kecepatan (kriteria terima #3 & #5)');
{
  // Tangan diam bergetar di ATAS buah selama 2 detik — tidak boleh memotong.
  const c = new Cursor('t', 'test', '#fff');
  const fx = 500;
  const fy = 300;
  const r = sc(CONFIG.spawn.fruitRadius + CONFIG.slice.hitRadiusBonus);
  c.teleport(fx, fy);

  let hits = 0;
  let now = 1000;
  const dt = 1 / 60;
  for (let i = 0; i < 120; i++) {
    now += dt * 1000;
    // jitter landmark realistis: ±2 px
    c.update(fx + (Math.random() - 0.5) * 4, fy + (Math.random() - 0.5) * 4, dt, now);
    if (c.hits(fx, fy, r)) hits++;
  }
  check('tangan diam di atas buah TIDAK memotong', hits === 0, `${hits} tebasan palsu dalam 120 frame`);

  // Gerakan lambat menyeret melintasi buah — juga tidak boleh memotong.
  const c2 = new Cursor('t2', 'test', '#fff');
  c2.teleport(fx - 200, fy);
  let slowHits = 0;
  now = 1000;
  for (let i = 0; i < 240; i++) {
    now += dt * 1000;
    const x = fx - 200 + (400 * i) / 240; // 400px dalam 4 detik = 100 px/s
    c2.update(x, fy, dt, now);
    if (c2.hits(fx, fy, r)) slowHits++;
  }
  check('geseran lambat (100 px/s) TIDAK memotong', slowHits === 0, `${slowHits} tebasan`);

  // Ayunan cepat — harus memotong.
  const c3 = new Cursor('t3', 'test', '#fff');
  c3.teleport(fx - 400, fy);
  let fastHits = 0;
  let maxSpeed = 0;
  now = 1000;
  for (let i = 0; i < 60; i++) {
    now += dt * 1000;
    const x = fx - 400 + 2600 * (i * dt); // 2600 px/s
    c3.update(x, fy, dt, now);
    maxSpeed = Math.max(maxSpeed, c3.speed);
    if (c3.hits(fx, fy, r)) fastHits++;
  }
  check(
    'ayunan cepat (2600 px/s) MEMOTONG',
    fastHits > 0,
    `${fastHits} frame kena, kecepatan puncak ${maxSpeed.toFixed(0)} px/s, ambang ${sc(CONFIG.slice.minSpeed)}`
  );
}

// ------------------------------------------- histeresis pada frame rate rendah
console.log('\n[3b] histeresis ayunan pada 30fps');
{
  const fx = 500;
  const fy = 300;
  const r = sc(CONFIG.spawn.fruitRadius + CONFIG.slice.hitRadiusBonus);
  const dt = 1 / 30; // frame rate yang dilaporkan pemain

  /**
   * Simulasikan satu ayunan di mana SATU frame di tengah nyaris tidak bergerak
   * (deteksi meleset sesaat — hal biasa saat dua tangan aktif dan inference
   * melambat). Tanpa histeresis, buah yang kebetulan dilewati saat itu terlewat.
   */
  function swing(withStall) {
    const c = new Cursor('t', 'test', '#fff');
    c.teleport(fx - 500, fy);
    let now = 1000;
    let hit = false;
    let x = fx - 500;
    for (let i = 0; i < 12; i++) {
      now += dt * 1000;
      // Frame ke-5 macet: posisi target tidak berubah.
      const stalled = withStall && i === 5;
      if (!stalled) x += 2000 * dt;
      c.update(x, fy, dt, now);
      if (c.hits(fx, fy, r)) hit = true;
    }
    return hit;
  }

  check('ayunan mulus pada 30fps memotong buah', swing(false) === true);
  check(
    'ayunan dengan satu frame macet TETAP memotong (histeresis)',
    swing(true) === true,
    `masa tenggang ${CONFIG.slice.activeGraceMs}ms`
  );

  // Histeresis tidak boleh membuat tangan diam bisa memotong selamanya.
  const c = new Cursor('t', 'test', '#fff');
  c.teleport(fx - 500, fy);
  let now = 1000;
  for (let i = 0; i < 6; i++) {
    now += dt * 1000;
    c.update(fx - 500 + 2000 * (i * dt), fy, dt, now);
  }
  // Berhenti total, lalu tunggu lebih lama daripada masa tenggang.
  const restX = c.x;
  for (let i = 0; i < 20; i++) {
    now += dt * 1000;
    c.update(restX, fy, dt, now);
  }
  check('setelah berhenti, status menebas padam kembali', c.isSlicing === false);
}

// ------------------------------------- pemulihan setelah tracking putus
console.log('\n[3c] tracking putus lalu pulih (tangan lewat depan wajah)');
{
  const fx = 900;
  const fy = 400;
  const r = sc(CONFIG.spawn.fruitRadius + CONFIG.slice.hitRadiusBonus);
  const dt = 1 / 30;

  /**
   * Skenario: tangan terdeteksi di kiri layar, lalu deteksi putus ~300ms saat
   * melintas di depan wajah, lalu muncul kembali jauh di kanan. Di antaranya ada
   * buah yang TIDAK pernah diayun pemain.
   *
   * Kalau kursor diluncurkan ke posisi baru, satu segmen panjang berkecepatan
   * tinggi terbentuk dan memotong buah itu — ayunan palsu.
   */
  function reacquire(useTeleport) {
    const c = new Cursor('t', 'test', '#fff');
    let now = 1000;
    c.teleport(200, fy);

    // Beberapa frame diam di kiri.
    for (let i = 0; i < 5; i++) {
      now += dt * 1000;
      c.update(200, fy, dt, now);
    }

    // Deteksi putus 300ms — tidak ada update sama sekali.
    now += 300;

    // Muncul lagi jauh di kanan, melewati posisi buah.
    if (useTeleport) c.teleport(1600, fy);

    let hit = false;
    for (let i = 0; i < 3; i++) {
      now += dt * 1000;
      c.update(1600, fy, dt, now);
      if (c.hits(fx, fy, r)) hit = true;
    }
    return hit;
  }

  check(
    'tanpa teleport: kursor memotong buah yang tidak diayun (inilah glitch-nya)',
    reacquire(false) === true
  );
  check(
    'dengan teleport saat pulih: tidak ada ayunan palsu',
    reacquire(true) === false,
    `ambang ${CONFIG.hand.reacquireTeleportMs}ms`
  );
}

// -------------------------------------------------------------- combo
console.log('\n[4] combo');
{
  const c = new Cursor('t', 'test', '#fff');
  let now = 0;
  check('tebasan pertama = combo 1', c.registerSlice((now += 0)) === 1);
  check('tebasan cepat berikutnya = combo 2', c.registerSlice((now += 100)) === 2);
  check('tebasan cepat berikutnya = combo 3', c.registerSlice((now += 100)) === 3);
  const gap = CONFIG.slice.comboGraceMs + 50;
  check('setelah jeda, combo reset ke 1', c.registerSlice((now += gap)) === 1);
  const finished = c.tickCombo(now + gap + 10);
  check('tickCombo mengembalikan combo yang selesai', finished === 1);
}

// -------------------------------------------------------- One Euro Filter
console.log('\n[5] One Euro Filter');
{
  const std = (a) => {
    const m = a.reduce((s, v) => s + v, 0) / a.length;
    return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
  };

  // Sinyal diam + noise: filter harus menekan jitter secara signifikan.
  // Dirata-ratakan atas beberapa percobaan — satu percobaan tunggal adalah
  // estimasi standar deviasi yang terlalu berisik untuk dijadikan ambang.
  const TRIALS = 15;
  const ratios = [];
  for (let k = 0; k < TRIALS; k++) {
    const f = new OneEuroFilter(CONFIG.filter.minCutoff, CONFIG.filter.beta, CONFIG.filter.dCutoff);
    const rawVals = [];
    const outVals = [];
    let t = 0;
    for (let i = 0; i < 300; i++) {
      t += 1000 / 30; // inference 30fps
      const raw = 500 + (Math.random() - 0.5) * 8; // jitter ±4 px
      const out = f.filter(raw, t);
      if (i > 60) {
        rawVals.push(raw);
        outVals.push(out);
      }
    }
    ratios.push(std(outVals) / std(rawVals));
  }
  const meanRatio = ratios.reduce((s, v) => s + v, 0) / ratios.length;
  const worstRatio = Math.max(...ratios);

  check(
    'jitter saat diam ditekan >60% (rata-rata)',
    meanRatio < 0.4,
    `sisa ${(meanRatio * 100).toFixed(1)}% dari amplitudo asli`
  );
  check(
    'tidak ada percobaan yang jauh lebih buruk',
    worstRatio < 0.5,
    `terburuk ${(worstRatio * 100).toFixed(1)}%`
  );

  // Gerakan cepat: lag harus kecil, kalau tidak tebasan terasa meleset.
  const f2 = new OneEuroFilter(CONFIG.filter.minCutoff, CONFIG.filter.beta, CONFIG.filter.dCutoff);
  let t2 = 0;
  let lastOut = 0;
  let lastRaw = 0;
  for (let i = 0; i < 60; i++) {
    t2 += 1000 / 30;
    lastRaw = 2500 * (t2 / 1000); // 2500 px/s
    lastOut = f2.filter(lastRaw, t2);
  }
  const lag = lastRaw - lastOut;
  check(
    'lag saat ayunan cepat di bawah 25px',
    Math.abs(lag) < 25,
    `lag ${lag.toFixed(1)}px pada 2500 px/s (≈${((lag / 2500) * 1000).toFixed(1)}ms)`
  );

  // Perbandingan: EMA statis yang sama halusnya akan jauh lebih lambat.
  let ema = 0;
  const alpha = 0.12;
  let t3 = 0;
  for (let i = 0; i < 60; i++) {
    t3 += 1000 / 30;
    ema = alpha * (2500 * (t3 / 1000)) + (1 - alpha) * ema;
  }
  const emaLag = 2500 * (t3 / 1000) - ema;
  check(
    'One Euro jauh lebih responsif daripada EMA statis',
    Math.abs(lag) < Math.abs(emaLag) / 2,
    `EMA lag ${emaLag.toFixed(1)}px vs One Euro ${lag.toFixed(1)}px`
  );
}

// ------------------------------------------------------------- lintasan
console.log('\n[6] lintasan lempar');
{
  const W = 1600;
  const H = 900;
  let apexOk = 0;
  let visibleTimeOk = 0;
  let horizontalOk = 0;
  const N = 500;

  for (let i = 0; i < N; i++) {
    const r = sc(CONFIG.spawn.fruitRadius);
    const o = { ...makeThrow(W, H, r), rot: 0 };
    let minY = Infinity;
    let visibleFrames = 0;
    let outOfSideWhileVisible = false;
    const dt = 1 / 60;
    for (let s = 0; s < 60 * 8; s++) {
      integrate(o, dt);
      if (o.y < minY) minY = o.y;
      if (o.y < H + r) {
        visibleFrames++;
        if (o.x < -r * 2 || o.x > W + r * 2) outOfSideWhileVisible = true;
      }
      if (o.y - r > H + 50 && o.vy > 0) break;
    }
    if (minY > 0 && minY < H * 0.5) apexOk++; // puncak terlihat, tidak keluar atas layar
    if (visibleFrames / 60 > 1.2) visibleTimeOk++; // cukup lama untuk ditebas
    if (!outOfSideWhileVisible) horizontalOk++;
  }

  check('puncak lintasan selalu terlihat di layar', apexOk === N, `${apexOk}/${N}`);
  check('objek terlihat >1.2 detik (cukup untuk ditebas)', visibleTimeOk === N, `${visibleTimeOk}/${N}`);
  check('objek tidak kabur ke samping saat terlihat', horizontalOk === N, `${horizontalOk}/${N}`);
}

// -------------------------------------------------------------- entitas
console.log('\n[7] entitas & belahan');
{
  const W = 1600;
  const H = 900;
  const fruit = new Fruit(W, H, FRUITS[0]);
  check('buah lahir di bawah layar', fruit.y > H);
  check('buah bergerak ke atas saat lahir', fruit.vy < 0);
  check('buah belum dihitung "masuk layar"', fruit.enteredScreen === false);

  // Simulasikan sampai terlihat, lalu sampai jatuh keluar.
  let steps = 0;
  while (fruit.alive && steps < 60 * 10) {
    fruit.update(1 / 60, H);
    steps++;
  }
  check('buah akhirnya keluar layar dan ditandai missed', fruit.missed === true);

  // Dua belahan harus terdorong ke arah berlawanan.
  const f2 = new Fruit(W, H, FRUITS[0]);
  f2.vx = 0;
  f2.vy = 0;
  const a = new FruitHalf(f2, 1, 0, 0); // tebasan horizontal
  const b = new FruitHalf(f2, 1, 0, 1);
  check(
    'belahan terdorong berlawanan tegak lurus garis potong',
    Math.sign(a.vy) === -Math.sign(b.vy) && Math.abs(a.vy) > 0,
    `vy ${a.vy.toFixed(0)} vs ${b.vy.toFixed(0)}`
  );
  check('belahan berputar berlawanan arah', Math.sign(a.rotSpeed) !== Math.sign(b.rotSpeed));
}

// ------------------------------------------------------------ kesulitan
console.log('\n[8] kurva kesulitan');
{
  const interval = (score) =>
    Math.max(CONFIG.spawn.intervalMin, CONFIG.spawn.intervalStart - score * CONFIG.spawn.intervalDecayPerScore) / 1000;
  const bombChance = (score) => {
    if (score < CONFIG.spawn.bombFreeScore) return 0;
    const t = Math.min(1, (score - CONFIG.spawn.bombFreeScore) / CONFIG.spawn.bombRampScore);
    return CONFIG.spawn.bombChanceStart + (CONFIG.spawn.bombChanceMax - CONFIG.spawn.bombChanceStart) * t;
  };

  check('interval spawn mengecil seiring skor', interval(0) > interval(200) && interval(200) > interval(400));
  check('interval spawn punya batas bawah', interval(100000) === CONFIG.spawn.intervalMin / 1000);
  check('tidak ada bom di awal permainan', bombChance(0) === 0 && bombChance(CONFIG.spawn.bombFreeScore - 1) === 0);
  check('peluang bom naik lalu berhenti di maksimum', bombChance(500) > 0 && bombChance(100000) === CONFIG.spawn.bombChanceMax);
}

// ----------------------------------------------------------------- skala
console.log('\n[9] konsistensi skala layar');
{
  setScale(1800); // layar 2x lebih tinggi
  const bigThreshold = sc(CONFIG.slice.minSpeed);
  const bigRadius = sc(CONFIG.spawn.fruitRadius);
  const bigGravity = gravity();
  setScale(900);
  const refThreshold = sc(CONFIG.slice.minSpeed);
  const refRadius = sc(CONFIG.spawn.fruitRadius);
  const refGravity = gravity();

  check('ambang tebasan ikut skala layar', Math.abs(bigThreshold / refThreshold - 2) < 1e-9);
  check('radius buah ikut skala layar', Math.abs(bigRadius / refRadius - 2) < 1e-9);
  check('gravitasi ikut skala layar', Math.abs(bigGravity / refGravity - 2) < 1e-9);
}

// -------------------------------------------------- identitas tangan
console.log('\n[10] identitas tangan antar-frame');
{
  // Toleransi untuk slot yang terlihat pada frame sebelumnya (jeda ~33ms).
  const maxDist = sc(CONFIG.hand.matchRadiusMin) + sc(CONFIG.hand.matchSpeed) * (1 / 30);

  // Skenario nyata: dua tangan diam di tempat, tapi MediaPipe menukar urutan dan
  // label handedness-nya antar-frame. Slot harus tetap terjaga.
  const slotA = { id: 'A', target: { x: 400, y: 500 } };
  const slotB = { id: 'B', target: { x: 1200, y: 500 } };

  const detNearB = { pos: { x: 1210, y: 505 }, handedness: 'Left' };
  const detNearA = { pos: { x: 395, y: 495 }, handedness: 'Left' };
  const swapped = matchDetectionsToSlots([detNearB, detNearA], [slotA, slotB], maxDist);

  check(
    'label handedness tertukar tidak menukar identitas slot',
    swapped.get(detNearA) === slotA && swapped.get(detNearB) === slotB
  );

  // Kedua deteksi berlabel sama — dulu ini yang membuat kunci bentrok jadi
  // 'Right' dan 'Right#1', lalu kursor ter-reset. Sekarang tidak berpengaruh.
  const both = matchDetectionsToSlots(
    [
      { pos: { x: 410, y: 500 }, handedness: 'Right' },
      { pos: { x: 1190, y: 500 }, handedness: 'Right' },
    ],
    [slotA, slotB],
    maxDist
  );
  check('dua deteksi berlabel sama tetap dapat slot berbeda', new Set(both.values()).size === 2);

  // Satu slot tidak boleh diklaim dua deteksi sekaligus.
  const crowded = matchDetectionsToSlots(
    [{ pos: { x: 400, y: 500 } }, { pos: { x: 420, y: 500 } }],
    [slotA],
    maxDist
  );
  check('satu slot hanya dipakai satu deteksi', crowded.size === 1);
  check('deteksi terdekat yang menang', [...crowded.keys()][0].pos.x === 400);

  // Tangan yang muncul jauh dari slot mana pun harus dianggap tangan baru.
  const faraway = matchDetectionsToSlots([{ pos: { x: 400, y: 500 } }], [{ target: { x: 1500, y: 100 } }], maxDist);
  check('deteksi di luar radius tidak dipasangkan', faraway.size === 0);

  // Tanpa slot sebelumnya (frame pertama) semua deteksi jadi tangan baru.
  check('frame pertama: tidak ada pasangan', matchDetectionsToSlots([{ pos: { x: 0, y: 0 } }], [], maxDist).size === 0);

  // Toleransi per-slot: slot yang sudah lama tidak terlihat boleh mencocokkan
  // deteksi yang lebih jauh, karena tangan sempat bergerak selama tidak terdeteksi.
  const allowedFor = (slot) =>
    sc(CONFIG.hand.matchRadiusMin) + sc(CONFIG.hand.matchSpeed) * ((1000 - slot.lastSeen) / 1000);

  const recent = { target: { x: 400, y: 500 }, lastSeen: 1000 - 33 }; // baru terlihat
  const longGone = { target: { x: 400, y: 500 }, lastSeen: 1000 - 300 }; // hilang 300ms
  const far = [{ pos: { x: 400 + 900, y: 500 } }];

  check(
    'slot yang baru terlihat menolak lompatan jauh',
    matchDetectionsToSlots(far, [recent], allowedFor).size === 0,
    `toleransi ${Math.round(allowedFor(recent))}px`
  );
  check(
    'slot yang lama hilang menerima lompatan yang sama',
    matchDetectionsToSlots(far, [longGone], allowedFor).size === 1,
    `toleransi ${Math.round(allowedFor(longGone))}px`
  );

  // Bahaya yang dicegah: dua tangan berdekatan di depan wajah, salah satu sempat
  // hilang. Toleransi tetap yang terlalu besar membuat deteksi nyantol ke slot
  // yang salah dan kedua kursor bertukar tempat.
  const nearA = { target: { x: 900, y: 400 }, lastSeen: 1000 - 33 };
  const nearB = { target: { x: 1050, y: 400 }, lastSeen: 1000 - 33 };
  const twoDet = [{ pos: { x: 905, y: 402 } }, { pos: { x: 1045, y: 398 } }];
  const nearMatch = matchDetectionsToSlots(twoDet, [nearA, nearB], allowedFor);
  check(
    'dua tangan berdekatan tetap dipasangkan ke slot yang benar',
    nearMatch.get(twoDet[0]) === nearA && nearMatch.get(twoDet[1]) === nearB
  );
}

console.log(`\n${'='.repeat(52)}`);
console.log(`  ${pass} lolos, ${fail} gagal`);
console.log('='.repeat(52));
process.exit(fail === 0 ? 0 : 1);
