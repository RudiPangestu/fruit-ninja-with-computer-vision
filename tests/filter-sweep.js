/** Sweep parameter One Euro: cari kombinasi terbaik antara peredaman jitter dan lag. */
import { OneEuroFilter } from '../js/oneEuroFilter.js';

const std = (a) => {
  const m = a.reduce((s, v) => s + v, 0) / a.length;
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};

function evaluate(minCutoff, beta, dCutoff, trials = 40) {
  let ratios = [];
  for (let k = 0; k < trials; k++) {
    const f = new OneEuroFilter(minCutoff, beta, dCutoff);
    const raw = [];
    const out = [];
    let t = 0;
    for (let i = 0; i < 400; i++) {
      t += 1000 / 30;
      const r = 500 + (Math.random() - 0.5) * 8;
      const o = f.filter(r, t);
      if (i > 80) {
        raw.push(r);
        out.push(o);
      }
    }
    ratios.push(std(out) / std(raw));
  }
  const jitterRatio = ratios.reduce((s, v) => s + v, 0) / ratios.length;
  const worstRatio = Math.max(...ratios);

  // Lag pada ayunan cepat 2500 px/s
  const f2 = new OneEuroFilter(minCutoff, beta, dCutoff);
  let t2 = 0;
  let lastRaw = 0;
  let lastOut = 0;
  for (let i = 0; i < 60; i++) {
    t2 += 1000 / 30;
    lastRaw = 2500 * (t2 / 1000);
    lastOut = f2.filter(lastRaw, t2);
  }
  const lag = lastRaw - lastOut;

  // Lag pada awal ayunan (60ms pertama) — ini yang menentukan apakah tebasan
  // cepat dari keadaan diam terasa tertinggal.
  const f3 = new OneEuroFilter(minCutoff, beta, dCutoff);
  let t3 = 0;
  for (let i = 0; i < 30; i++) {
    t3 += 1000 / 30;
    f3.filter(500, t3); // diam dulu
  }
  let onsetLag = 0;
  for (let i = 0; i < 2; i++) {
    t3 += 1000 / 30;
    const r = 500 + 2500 * ((i + 1) / 30);
    onsetLag = r - f3.filter(r, t3);
  }

  return { jitterRatio, worstRatio, lag, onsetLag };
}

console.log('minCut  beta   dCut  | jitter(rata2)  jitter(terburuk)  lag@2500  lag-awal');
console.log('-'.repeat(80));
for (const minCutoff of [0.6, 1.0, 1.4]) {
  for (const beta of [0.01, 0.03, 0.06]) {
    for (const dCutoff of [0.4, 0.7, 1.0]) {
      const r = evaluate(minCutoff, beta, dCutoff);
      console.log(
        `${minCutoff.toFixed(2)}    ${beta.toFixed(3)}  ${dCutoff.toFixed(1)}   | ` +
          `${(r.jitterRatio * 100).toFixed(1)}%          ` +
          `${(r.worstRatio * 100).toFixed(1)}%             ` +
          `${r.lag.toFixed(1)}px     ${r.onsetLag.toFixed(1)}px`
      );
    }
  }
}
