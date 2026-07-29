/**
 * handTracking.js — webcam + MediaPipe HandLandmarker → posisi kursor di canvas.
 *
 * Tiga hal yang gampang salah dan ditangani di sini:
 *
 * 1. MIRROR. getUserMedia memberi frame apa adanya (tidak dicerminkan). Kalau dipakai
 *    langsung, menggerakkan tangan ke kanan akan menggerakkan kursor ke kiri. Kita
 *    cerminkan sumbu X: x = 1 - x_norm.
 *
 * 2. ASPECT RATIO. Landmark bersatuan normalized [0,1] terhadap frame video, sementara
 *    canvas mengikuti ukuran window. Kalau langsung dikalikan lebar/tinggi canvas,
 *    gerakan diagonal tangan tidak akan terasa diagonal di layar. Kita hitung dulu
 *    bagian frame yang "terlihat" dengan aturan object-fit: cover, baru dipetakan.
 *
 * 3. GAIN. Tanpa amplifikasi, pemain harus menjangkau tepi frame kamera untuk mencapai
 *    sudut layar — melelahkan dan sering keluar frame. Kita pakai hanya area tengah
 *    frame (CONFIG.mapping.gainActive) dan meregangkannya ke seluruh canvas.
 */

import {
  HandLandmarker,
  FilesetResolver,
} from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';

import { CONFIG, sc } from './config.js';
import { OneEuroFilter2D } from './oneEuroFilter.js';
import { matchDetectionsToSlots } from './handMatching.js';

const WASM_PATH = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/**
 * Hitung bagian frame video yang benar-benar terlihat di canvas, mengikuti
 * perilaku object-fit: cover (frame di-crop, bukan di-stretch).
 * Mengembalikan setengah-lebar/setengah-tinggi dalam ruang normalized video.
 */
function coverHalfExtents(videoW, videoH, canvasW, canvasH) {
  const videoAspect = videoW / videoH;
  const canvasAspect = canvasW / canvasH;
  if (videoAspect > canvasAspect) {
    // Video lebih lebar dari canvas → sisi kiri-kanan dipotong.
    return { hx: (canvasAspect / videoAspect) / 2, hy: 0.5 };
  }
  // Video lebih tinggi/sempit → sisi atas-bawah dipotong.
  return { hx: 0.5, hy: (videoAspect / canvasAspect) / 2 };
}

export class HandTracker {
  constructor() {
    this.landmarker = null;
    this.video = null;
    this.stream = null;

    /** @type {Map<string, object>} slot per tangan; identitas dijaga secara spasial */
    this.hands = new Map();
    this._nextHandId = 0;

    this.ready = false;
    this.running = false;
    this.lastVideoTime = -1;
    this.inferenceFps = 0;
    this._inferenceSamples = [];
    this.error = null;
  }

  /** Muat model. Dipisah dari kamera supaya pesan error bisa spesifik. */
  async loadModel(onProgress) {
    onProgress?.('Memuat runtime MediaPipe...');
    const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
    onProgress?.('Memuat model tangan...');
    this.landmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: MODEL_URL,
        delegate: 'GPU',
      },
      runningMode: 'VIDEO',
      numHands: CONFIG.hand.maxHands,
      minHandDetectionConfidence: CONFIG.hand.minHandDetectionConfidence,
      minHandPresenceConfidence: CONFIG.hand.minHandPresenceConfidence,
      minTrackingConfidence: CONFIG.hand.minTrackingConfidence,
    });
  }

  /** Minta izin & nyalakan webcam. Melempar error dengan pesan yang bisa ditampilkan. */
  async startCamera(videoEl) {
    this.video = videoEl;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Browser ini tidak mendukung akses kamera (getUserMedia).');
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: CONFIG.camera.width },
          height: { ideal: CONFIG.camera.height },
          facingMode: CONFIG.camera.facingMode,
        },
        audio: false,
      });
    } catch (err) {
      if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
        throw new Error(
          'Izin kamera ditolak. Klik ikon kamera di address bar, izinkan akses, lalu muat ulang halaman.'
        );
      }
      if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        throw new Error('Tidak ada webcam yang terdeteksi di perangkat ini.');
      }
      if (err.name === 'NotReadableError') {
        throw new Error('Webcam sedang dipakai aplikasi lain. Tutup aplikasi itu lalu coba lagi.');
      }
      throw new Error(`Gagal mengakses kamera: ${err.message}`);
    }

    videoEl.srcObject = this.stream;
    await videoEl.play();
    await new Promise((resolve) => {
      if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) return resolve();
      videoEl.onloadeddata = () => resolve();
    });
    this.ready = true;
  }

  /** Mulai loop inference, terpisah dari loop render. */
  startInferenceLoop(getCanvasSize) {
    if (this.running) return;
    this.running = true;

    const useVfc = typeof this.video.requestVideoFrameCallback === 'function';

    const tick = () => {
      if (!this.running) return;
      this._detect(getCanvasSize());
      if (useVfc) this.video.requestVideoFrameCallback(tick);
      else requestAnimationFrame(tick);
    };

    // requestVideoFrameCallback hanya dipanggil saat ada frame video BARU, jadi kita
    // tidak membuang inference untuk frame yang sama dua kali. Fallback ke rAF untuk
    // browser yang belum mendukungnya (di sana kita cek video.currentTime manual).
    if (useVfc) this.video.requestVideoFrameCallback(tick);
    else requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
  }

  _detect(canvasSize) {
    if (!this.landmarker || !this.video || this.video.videoWidth === 0) return;
    // Lewati kalau frame video belum berganti (penting untuk jalur fallback rAF).
    if (this.video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.video.currentTime;

    const now = performance.now();
    let result;
    try {
      result = this.landmarker.detectForVideo(this.video, now);
    } catch {
      return; // frame sesekali gagal saat resize/ganti tab — abaikan
    }

    this._trackFps(now);

    const { width: cw, height: ch } = canvasSize;
    const { hx, hy } = coverHalfExtents(this.video.videoWidth, this.video.videoHeight, cw, ch);

    // Persempit lagi ke area aktif (gain), lalu regangkan ke seluruh canvas.
    const g = CONFIG.mapping.gainActive;
    const ax = hx * g;
    const ay = hy * g;
    const xMin = 0.5 - ax;
    const yMin = 0.5 - ay;

    const toCanvas = (nx, ny) => {
      const mx = CONFIG.mapping.mirror ? 1 - nx : nx;
      return {
        x: ((mx - xMin) / (2 * ax)) * cw,
        y: ((ny - yMin) / (2 * ay)) * ch,
      };
    };

    const landmarksList = result.landmarks || [];
    const handedness = result.handedness || result.handednesses || [];

    const detections = [];
    for (let i = 0; i < landmarksList.length; i++) {
      const lm = landmarksList[i];
      if (!lm || lm.length === 0) continue;
      const tip = lm[CONFIG.hand.cursorLandmark];
      detections.push({
        pos: toCanvas(tip.x, tip.y),
        landmarks: lm,
        handedness: handedness[i]?.[0]?.categoryName || 'Right',
      });
    }

    this._assignDetections(detections, now, toCanvas);

    // Buang tangan yang sudah lama tidak terlihat.
    for (const [key, hand] of this.hands) {
      if (now - hand.lastSeen > CONFIG.hand.lostTimeoutMs) this.hands.delete(key);
    }
  }

  /**
   * Cocokkan deteksi frame ini ke slot tangan yang sudah ada berdasarkan kedekatan
   * posisi, bukan label handedness. Alasan lengkapnya ada di js/handMatching.js.
   */
  _assignDetections(detections, now, toCanvas) {
    const slots = Array.from(this.hands.values());

    // Toleransi jarak dihitung dari lama slot tidak terlihat: tangan tidak bisa
    // berpindah lebih jauh daripada kecepatan wajarnya dikali waktu yang berlalu.
    const allowedDistance = (slot) =>
      sc(CONFIG.hand.matchRadiusMin) +
      sc(CONFIG.hand.matchSpeed) * Math.max(0, (now - slot.lastSeen) / 1000);

    const matched = matchDetectionsToSlots(detections, slots, allowedDistance);

    for (const d of detections) {
      let hand = matched.get(d);

      if (!hand) {
        hand = {
          key: `hand${this._nextHandId++}`,
          handedness: d.handedness,
          filter: new OneEuroFilter2D(
            CONFIG.filter.minCutoff,
            CONFIG.filter.beta,
            CONFIG.filter.dCutoff
          ),
          target: { x: d.pos.x, y: d.pos.y },
          landmarks: [],
          lastSeen: now,
          fresh: true,
        };
        this.hands.set(hand.key, hand);
      }

      // Tangan yang sempat hilang cukup lama (paling sering: melintas di depan
      // wajah, kulit di atas kulit) lalu muncul lagi di tempat berbeda. Kursornya
      // harus DIPINDAH, bukan diluncurkan — luncuran dari posisi lama ke posisi
      // baru menghasilkan satu segmen panjang berkecepatan tinggi yang terbaca
      // sebagai ayunan palsu, dan bisa memotong buah yang tidak diayun pemain.
      if (now - hand.lastSeen > CONFIG.hand.reacquireTeleportMs) {
        hand.filter.reset();
        hand.fresh = true;
      }

      const smoothed = hand.filter.filter(d.pos.x, d.pos.y, now);
      hand.target.x = smoothed.x;
      hand.target.y = smoothed.y;
      hand.lastSeen = now;
      hand.landmarks = d.landmarks.map((p) => toCanvas(p.x, p.y)); // untuk debug overlay
    }
  }

  _trackFps(now) {
    this._inferenceSamples.push(now);
    while (this._inferenceSamples.length && now - this._inferenceSamples[0] > 1000) {
      this._inferenceSamples.shift();
    }
    this.inferenceFps = this._inferenceSamples.length;
  }

  /** Tangan yang aktif saat ini. */
  getActiveHands() {
    return Array.from(this.hands.values());
  }

  hasHands() {
    return this.hands.size > 0;
  }
}
