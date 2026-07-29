/**
 * One Euro Filter — Casiez, Roussel & Vogel (CHI 2012).
 *
 * Kenapa bukan EMA biasa: EMA memakai satu konstanta smoothing, jadi kita dipaksa
 * memilih antara "halus tapi molor" atau "responsif tapi bergetar". One Euro Filter
 * mengubah kekuatan smoothing berdasarkan kecepatan sinyal — sangat halus saat tangan
 * hampir diam (menghilangkan jitter landmark), dan hampir tidak menyaring saat tangan
 * bergerak cepat (tebasan tidak terasa tertinggal). Persis tradeoff yang dibutuhkan
 * game ini.
 */

class LowPassFilter {
  constructor() {
    this.hasLast = false;
    this.lastRaw = 0;
    this.lastFiltered = 0;
  }

  filter(value, alpha) {
    const out = this.hasLast ? alpha * value + (1 - alpha) * this.lastFiltered : value;
    this.hasLast = true;
    this.lastRaw = value;
    this.lastFiltered = out;
    return out;
  }

  reset() {
    this.hasLast = false;
  }
}

export class OneEuroFilter {
  /**
   * @param {number} minCutoff Hz — cutoff saat sinyal diam. Kecil = lebih halus.
   * @param {number} beta      Seberapa cepat filter melonggar saat sinyal bergerak.
   * @param {number} dCutoff   Hz — cutoff untuk estimasi turunan (kecepatan).
   */
  constructor(minCutoff = 1.0, beta = 0.0, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.x = new LowPassFilter();
    this.dx = new LowPassFilter();
    this.lastTime = null;
  }

  static alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  /**
   * @param {number} value     nilai mentah
   * @param {number} timestamp ms (performance.now())
   */
  filter(value, timestamp) {
    let dt = 1 / 60;
    if (this.lastTime !== null) {
      const delta = (timestamp - this.lastTime) / 1000;
      // Jaga dt tetap masuk akal: tab yang di-background bisa menghasilkan lompatan besar.
      if (delta > 0 && delta < 0.5) dt = delta;
    }
    this.lastTime = timestamp;

    // Estimasi kecepatan, lalu haluskan kecepatannya sendiri.
    const prev = this.x.hasLast ? this.x.lastFiltered : value;
    const rawDerivative = (value - prev) / dt;
    const edx = this.dx.filter(rawDerivative, OneEuroFilter.alpha(this.dCutoff, dt));

    // Cutoff adaptif: makin cepat sinyal bergerak, makin longgar filternya.
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.x.filter(value, OneEuroFilter.alpha(cutoff, dt));
  }

  reset() {
    this.x.reset();
    this.dx.reset();
    this.lastTime = null;
  }
}

/** Pasangan filter untuk titik 2D. */
export class OneEuroFilter2D {
  constructor(minCutoff, beta, dCutoff) {
    this.fx = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.fy = new OneEuroFilter(minCutoff, beta, dCutoff);
  }

  filter(x, y, timestamp) {
    return {
      x: this.fx.filter(x, timestamp),
      y: this.fy.filter(y, timestamp),
    };
  }

  reset() {
    this.fx.reset();
    this.fy.reset();
  }
}
