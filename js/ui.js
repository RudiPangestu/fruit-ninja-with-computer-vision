/**
 * ui.js — HUD, overlay, menu, dan debug overlay.
 * Semua digambar di canvas yang sama supaya tidak ada masalah sinkronisasi
 * antara elemen DOM dan objek game (mis. saat screen shake atau slow-motion).
 */

import { CONFIG, sc } from './config.js';

const FAMILY = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';

function font(ctx, size, weight = 700) {
  ctx.font = `${weight} ${size}px ${FAMILY}`;
}

function textWithOutline(ctx, text, x, y, fill, outlineWidth) {
  ctx.lineWidth = outlineWidth;
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineJoin = 'round';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function dimBackground(ctx, W, H, alpha = 0.6) {
  ctx.fillStyle = `rgba(6,10,18,${alpha})`;
  ctx.fillRect(0, 0, W, H);
}

/** Ikon hati sederhana untuk indikator nyawa. */
function drawHeart(ctx, x, y, size, filled) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 32, size / 32);
  ctx.beginPath();
  ctx.moveTo(0, 10);
  ctx.bezierCurveTo(-16, -4, -10, -18, 0, -8);
  ctx.bezierCurveTo(10, -18, 16, -4, 0, 10);
  ctx.closePath();
  ctx.fillStyle = filled ? '#ff4d6d' : 'rgba(255,255,255,0.18)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = filled ? 'rgba(0,0,0,0.4)' : 'rgba(255,255,255,0.3)';
  ctx.stroke();
  ctx.restore();
}

export function drawHUD(ctx, W, H, game) {
  ctx.save();
  ctx.textBaseline = 'top';

  // Skor
  ctx.textAlign = 'left';
  font(ctx, sc(46), 800);
  textWithOutline(ctx, `${game.score}`, sc(28), sc(20), '#ffffff', sc(6));

  font(ctx, sc(18), 600);
  textWithOutline(ctx, `TERBAIK ${game.highScore}`, sc(30), sc(72), 'rgba(255,255,255,0.7)', sc(4));

  // Nyawa
  const hs = sc(30);
  for (let i = 0; i < CONFIG.rules.lives; i++) {
    drawHeart(ctx, W - sc(36) - i * sc(44), sc(40), hs, i < game.lives);
  }

  // Combo aktif
  if (game.activeCombo >= CONFIG.rules.comboMinCount) {
    ctx.textAlign = 'center';
    font(ctx, sc(30), 800);
    textWithOutline(ctx, `${game.activeCombo}x COMBO`, W / 2, sc(24), '#ffd75e', sc(6));
  }

  // Indikator mode input
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  font(ctx, sc(15), 600);
  const mode = game.mouseMode ? 'MODE MOUSE (M)' : `TANGAN: ${game.handCount}`;
  textWithOutline(ctx, mode, W - sc(24), H - sc(18), 'rgba(255,255,255,0.55)', sc(3));

  ctx.restore();
}

export function drawCenterPanel(ctx, W, H, lines, opts = {}) {
  const { dim = 0.68 } = opts;
  ctx.save();
  dimBackground(ctx, W, H, dim);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let totalH = 0;
  for (const l of lines) totalH += sc(l.size) * 1.45;
  let y = H / 2 - totalH / 2;

  for (const l of lines) {
    const size = sc(l.size);
    font(ctx, size, l.weight || 700);
    y += size * 0.72;
    textWithOutline(ctx, l.text, W / 2, y, l.color || '#ffffff', sc(6));
    y += size * 0.73;
  }
  ctx.restore();
}

export function drawLoading(ctx, W, H, message) {
  drawCenterPanel(ctx, W, H, [
    { text: 'FRUIT NINJA', size: 64, color: '#ffd75e', weight: 800 },
    { text: 'Hand Tracking Edition', size: 24, color: 'rgba(255,255,255,0.7)' },
    { text: message, size: 20, color: 'rgba(255,255,255,0.85)' },
  ], { dim: 0.85 });
}

export function drawError(ctx, W, H, message) {
  ctx.save();
  dimBackground(ctx, W, H, 0.9);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  font(ctx, sc(40), 800);
  textWithOutline(ctx, 'Kamera tidak bisa dipakai', W / 2, H / 2 - sc(90), '#ff6b6b', sc(6));

  // Bungkus pesan panjang jadi beberapa baris.
  font(ctx, sc(20), 600);
  const words = message.split(' ');
  const maxWidth = Math.min(W * 0.8, sc(760));
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);

  let y = H / 2 - sc(20);
  for (const l of lines) {
    textWithOutline(ctx, l, W / 2, y, 'rgba(255,255,255,0.9)', sc(4));
    y += sc(30);
  }

  font(ctx, sc(20), 700);
  textWithOutline(
    ctx,
    'Tekan M untuk main pakai mouse tanpa kamera',
    W / 2,
    y + sc(40),
    '#ffd75e',
    sc(4)
  );
  ctx.restore();
}

/**
 * Menu: target berbentuk lingkaran yang harus DITEBAS untuk mulai.
 * Ini sekaligus jadi tutorial — pemain langsung belajar bahwa yang dihitung
 * adalah ayunan, bukan sekadar menaruh tangan di atas objek.
 */
export function drawMenu(ctx, W, H, game, target, now) {
  ctx.save();
  dimBackground(ctx, W, H, 0.62);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  font(ctx, sc(72), 800);
  textWithOutline(ctx, 'FRUIT NINJA', W / 2, H * 0.2, '#ffd75e', sc(8));
  font(ctx, sc(24), 600);
  textWithOutline(ctx, 'Hand Tracking Edition', W / 2, H * 0.2 + sc(58), 'rgba(255,255,255,0.75)', sc(4));

  // Target mulai
  const pulse = 1 + Math.sin(now / 320) * 0.05;
  const r = target.r * pulse;
  ctx.beginPath();
  ctx.arc(target.x, target.y, r, 0, Math.PI * 2);
  const grad = ctx.createRadialGradient(target.x, target.y - r * 0.3, r * 0.1, target.x, target.y, r);
  grad.addColorStop(0, '#7fe07f');
  grad.addColorStop(1, '#1f7a3d');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = sc(5);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.stroke();

  font(ctx, sc(30), 800);
  textWithOutline(ctx, 'TEBAS', target.x, target.y, '#ffffff', sc(5));

  const tips = [
    'Ayunkan tangan melewati buah untuk memotongnya — menaruh tangan diam tidak akan memotong.',
    'Bisa pakai satu atau dua tangan sekaligus.',
    'Hindari bom. Buah yang jatuh keluar layar mengurangi nyawa.',
  ];
  // Browser melarang audio berbunyi sebelum ada interaksi langsung dari pengguna.
  // Kalau pemain hanya memakai tangan, gesture itu tidak pernah terjadi — jadi
  // beri tahu sekali di menu.
  if (game.audioLocked) tips.push('Klik sekali di layar untuk mengaktifkan suara.');
  font(ctx, sc(19), 600);
  let ty = H * 0.78;
  for (const t of tips) {
    textWithOutline(ctx, t, W / 2, ty, 'rgba(255,255,255,0.8)', sc(4));
    ty += sc(30);
  }

  font(ctx, sc(15), 600);
  textWithOutline(
    ctx,
    'M = mode mouse  ·  D = debug  ·  S = suara  ·  Enter = mulai',
    W / 2,
    H - sc(28),
    'rgba(255,255,255,0.45)',
    sc(3)
  );

  ctx.restore();
}

export function drawHandLost(ctx, W, H) {
  ctx.save();
  dimBackground(ctx, W, H, 0.55);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Ikon tangan sederhana
  ctx.save();
  ctx.translate(W / 2, H / 2 - sc(70));
  ctx.globalAlpha = 0.55 + 0.35 * Math.sin(performance.now() / 400);
  ctx.fillStyle = '#ffd75e';
  const u = sc(11);
  roundRect(ctx, -u * 0.5, -u * 3.4, u, u * 3.6, u * 0.5);
  ctx.fill();
  for (let i = -1; i <= 1; i++) {
    if (i === 0) continue;
    roundRect(ctx, i * u * 1.25 - u * 0.45, -u * 2.9, u * 0.9, u * 3.1, u * 0.45);
    ctx.fill();
  }
  roundRect(ctx, -u * 2, -u * 0.6, u * 4, u * 2.6, u * 0.9);
  ctx.fill();
  ctx.restore();

  font(ctx, sc(38), 800);
  textWithOutline(ctx, 'Tunjukkan tangan ke kamera', W / 2, H / 2 + sc(30), '#ffffff', sc(6));
  font(ctx, sc(19), 600);
  textWithOutline(
    ctx,
    'Game dijeda otomatis. Pastikan tangan terlihat jelas dan ruangan cukup terang.',
    W / 2,
    H / 2 + sc(78),
    'rgba(255,255,255,0.75)',
    sc(4)
  );
  ctx.restore();
}

export function drawGameOver(ctx, W, H, game) {
  const isBest = game.score >= game.highScore && game.score > 0;
  drawCenterPanel(
    ctx,
    W,
    H,
    [
      { text: game.lastCause === 'bomb' ? 'KENA BOM!' : 'GAME OVER', size: 62, color: '#ff6b6b', weight: 800 },
      { text: `Skor: ${game.score}`, size: 40, color: '#ffffff' },
      {
        text: isBest ? 'REKOR BARU!' : `Terbaik: ${game.highScore}`,
        size: 24,
        color: isBest ? '#ffd75e' : 'rgba(255,255,255,0.7)',
      },
      { text: 'Tebas lingkaran hijau untuk main lagi', size: 20, color: 'rgba(255,255,255,0.85)' },
    ],
    { dim: 0.72 }
  );
}

export function drawDebug(ctx, W, H, info) {
  ctx.save();

  // Landmark tangan
  if (info.hands) {
    for (const hand of info.hands) {
      if (!hand.landmarks?.length) continue;
      ctx.fillStyle = 'rgba(80,220,255,0.9)';
      for (const p of hand.landmarks) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, sc(4), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Hitbox objek
  if (info.objects) {
    ctx.strokeStyle = 'rgba(255,80,120,0.8)';
    ctx.lineWidth = sc(2);
    for (const o of info.objects) {
      ctx.beginPath();
      ctx.arc(o.x, o.y, o.hitRadius, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Panel angka
  const lines = [
    `render fps      ${info.renderFps}`,
    `inference fps   ${info.inferenceFps}`,
    `tangan          ${info.handCount}`,
    `kursor          ${info.cursorCount}`,
    `kecepatan px/s  ${
      info.speeds.map((s, i) => `${Math.round(s)}${info.slicing?.[i] ? '*' : ''}`).join(' | ') || '-'
    }`,
    `ambang tebas    ${Math.round(sc(CONFIG.slice.minSpeed))}  (* = sedang menebas)`,
    `hurtbox buah    ${Math.round(sc(CONFIG.spawn.fruitRadius + CONFIG.slice.hitRadiusBonus))}px`,
    `objek           ${info.objectCount}`,
    `partikel        ${info.particleCount}`,
    `mode            ${info.mouseMode ? 'mouse' : 'tangan'}`,
  ];

  const pad = sc(12);
  const lh = sc(19);
  font(ctx, sc(14), 600);
  let maxW = 0;
  for (const l of lines) maxW = Math.max(maxW, ctx.measureText(l).width);

  ctx.fillStyle = 'rgba(0,0,0,0.62)';
  roundRect(ctx, sc(20), H - lines.length * lh - pad * 2 - sc(20), maxW + pad * 2, lines.length * lh + pad * 2, sc(8));
  ctx.fill();

  ctx.fillStyle = '#9ef5c0';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  let y = H - lines.length * lh - pad - sc(20);
  for (const l of lines) {
    ctx.fillText(l, sc(20) + pad, y);
    y += lh;
  }
  ctx.restore();
}
