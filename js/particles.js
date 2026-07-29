/**
 * particles.js — percikan jus, serpihan ledakan, dan teks skor melayang.
 * Semuanya berumur pendek dan dikelola dalam satu array supaya update/render murah.
 */

import { sc } from './config.js';
import { gravity, rand } from './physics.js';

class Droplet {
  constructor(x, y, color, speed, sizeScale = 1) {
    const angle = rand(0, Math.PI * 2);
    const s = speed * rand(0.3, 1);
    this.x = x;
    this.y = y;
    this.vx = Math.cos(angle) * s;
    this.vy = Math.sin(angle) * s - speed * 0.25; // sedikit bias ke atas
    this.r = sc(rand(3, 9)) * sizeScale;
    this.color = color;
    this.life = rand(0.5, 1.1);
    this.maxLife = this.life;
    this.alive = true;
  }

  update(dt) {
    this.vy += gravity() * 0.55 * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vx *= 1 - 1.2 * dt; // hambatan udara ringan
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }

  draw(ctx) {
    const t = Math.max(0, this.life / this.maxLife);
    ctx.globalAlpha = t;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.r * (0.4 + 0.6 * t), 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.fill();
  }
}

class FloatingText {
  constructor(x, y, text, color, size) {
    this.x = x;
    this.y = y;
    this.text = text;
    this.color = color;
    this.size = size;
    this.vy = -sc(110);
    this.life = 0.9;
    this.maxLife = this.life;
    this.alive = true;
  }

  update(dt) {
    this.y += this.vy * dt;
    this.vy *= 1 - 1.5 * dt;
    this.life -= dt;
    if (this.life <= 0) this.alive = false;
  }

  draw(ctx) {
    const t = Math.max(0, this.life / this.maxLife);
    const pop = 1 + (1 - t) * 0.25;
    ctx.globalAlpha = Math.min(1, t * 2);
    ctx.font = `700 ${this.size * pop}px "Trebuchet MS", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = sc(5);
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.strokeText(this.text, this.x, this.y);
    ctx.fillStyle = this.color;
    ctx.fillText(this.text, this.x, this.y);
  }
}

export class Effects {
  constructor() {
    this.items = [];
  }

  juiceBurst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      this.items.push(new Droplet(x, y, color, sc(rand(220, 620))));
    }
  }

  explosion(x, y, count) {
    const colors = ['#ffcf4d', '#ff8a00', '#ff4d2e', '#5a5f66'];
    for (let i = 0; i < count; i++) {
      this.items.push(
        new Droplet(x, y, colors[i % colors.length], sc(rand(350, 950)), 1.4)
      );
    }
  }

  text(x, y, text, color, size) {
    this.items.push(new FloatingText(x, y, text, color, size));
  }

  update(dt) {
    for (const it of this.items) it.update(dt);
    if (this.items.some((i) => !i.alive)) {
      this.items = this.items.filter((i) => i.alive);
    }
  }

  draw(ctx) {
    ctx.save();
    for (const it of this.items) it.draw(ctx);
    ctx.restore();
  }

  clear() {
    this.items.length = 0;
  }

  get count() {
    return this.items.length;
  }
}
