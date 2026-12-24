/*
  Max voice ID, the maths (v14.8, R17: copied unchanged from the her-voice lab, roles-lab/hervoice/voiceid, where its
  fbank and voiceprint were checked against torchaudio and Python onnxruntime). No Brain, no network, no storage.
  Works in a page (window.VoiceIdCore) and in Node.
  "Is this Latha's voice?": a small speaker model (3D-Speaker CAM++, English VoxCeleb, Apache-2.0, 29.6 MB ONNX) turns
  a few seconds of voice into 512 numbers (an "embedding"). Her VOICEPRINT is the average of the embeddings of her
  enrolment takes. A new phrase matches when the cosine of its embedding and the voiceprint is above a threshold.
  ON THE PHONE ONLY: the sound is used in memory and thrown away; only her voiceprint (512 numbers) is kept, on the phone.
  What the model expects (its own metadata: normalize_samples=1, feature_normalize_type=global-mean, 16 kHz):
  samples in [-1, 1] at 16 kHz -> 80 Kaldi log-mel filterbanks (25 ms frames, 10 ms shift, povey window,
  pre-emphasis 0.97, DC removed, no dither, 512-point FFT, 20 Hz to 8 kHz) -> minus the mean over frames -> x [1, T, 80].
  Honest limits: a recording of her can fool it; a cold, a whisper or a noisy room can make it miss her.
*/
(function (root) {
  'use strict';
  const C = {};
  C.VERSION = 1;
  C.SR = 16000;
  C.MODEL = 'campplus-en-voxceleb-16k';
  C.DIM = 512;
  C.THRESHOLD = 0.60;          // default match level: from the flite test set (tests/RESULTS.json: 0.61 lets in at most
                               // 1 in 200 other voices in every everyday condition); re-check on her own takes
  C.MIN_VOICED_S = 0.8;        // shorter than this: "too short to tell"

  /* ---------- 1. any rate -> 16 kHz (windowed-sinc low-pass + interpolation) ---------- */
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const kernels = {};                                 // sr -> { L, M, W, H } polyphase taps, made once per rate
  function kernelFor(sr) {
    if (kernels[sr]) return kernels[sr];
    const g = gcd(C.SR, sr), L = C.SR / g, M = sr / g, r = C.SR / sr;
    const fc = 0.5 * Math.min(1, r) * 0.94;          // cut-off in cycles per input sample (below the new Nyquist)
    const W = Math.ceil(8 / Math.min(1, r));         // half-width in input samples (8 zero crossings at the lower rate)
    const H = new Float32Array(L * 2 * W);
    for (let p = 0; p < L; p++) {
      const frac = p / L; let wsum = 0;
      for (let m = -W + 1; m <= W; m++) {
        const d = frac - m, s = d === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * d) / (Math.PI * d);
        const w = Math.abs(d) >= W ? 0 : 0.42 + 0.5 * Math.cos(Math.PI * d / W) + 0.08 * Math.cos(2 * Math.PI * d / W);   // Blackman
        H[p * 2 * W + (m + W - 1)] = s * w; wsum += s * w;
      }
      for (let m = 0; m < 2 * W; m++) H[p * 2 * W + m] /= wsum || 1;   // unity gain at low frequencies
    }
    return (kernels[sr] = { L, M, W, H });
  }
  C.resample = (x, sr) => {
    if (sr === C.SR) return Float32Array.from(x);
    const { L, M, W, H } = kernelFor(sr), n = Math.floor(x.length * L / M), out = new Float32Array(n), T = 2 * W;
    for (let j = 0; j < n; j++) {
      const pos = j * M, k0 = Math.floor(pos / L), p = pos - k0 * L, o = p * T;
      let acc = 0;
      for (let m = 0; m < T; m++) { const k = k0 + m - W + 1; if (k >= 0 && k < x.length) acc += x[k] * H[o + m]; }
      out[j] = acc;
    }
    return out;
  };

  /* ---------- 2. keep the voiced part (drop silences), and measure the take ---------- */
  // 10 ms frames; noise floor = 10th percentile; voice = frames above max(floor x 4, loudest x 0.03); 150 ms kept around.
  C.voiced = (x) => {
    const F = 160, nf = Math.floor(x.length / F);
    if (nf < 10) return { pcm: new Float32Array(0), voicedSec: 0, snrDb: 0, clipped: 0, totalSec: x.length / C.SR };
    const e = new Float32Array(nf); let clipped = 0;
    for (let f = 0; f < nf; f++) { let s = 0; for (let i = f * F; i < (f + 1) * F; i++) { const v = x[i]; s += v * v; if (v > 0.99 || v < -0.99) clipped++; } e[f] = Math.sqrt(s / F); }
    const sorted = Array.from(e).sort((a, b) => a - b);
    const floor = Math.max(sorted[Math.floor(nf * 0.1)], 1e-5), top = sorted[nf - 1];
    const thr = Math.max(floor * 4, top * 0.03, 0.002);
    const keep = new Uint8Array(nf);
    for (let f = 0; f < nf; f++) if (e[f] > thr) for (let g = Math.max(0, f - 15); g <= Math.min(nf - 1, f + 15); g++) keep[g] = 1;
    let cnt = 0, vs = 0, vc = 0;
    for (let f = 0; f < nf; f++) if (keep[f]) cnt++;
    for (let f = 0; f < nf; f++) if (e[f] > thr) { vs += e[f] * e[f]; vc++; }
    const pcm = new Float32Array(cnt * F); let o = 0;
    for (let f = 0; f < nf; f++) if (keep[f]) { pcm.set(x.subarray(f * F, (f + 1) * F), o); o += F; }
    const voice = Math.sqrt(vs / Math.max(1, vc));
    return { pcm, voicedSec: vc * F / C.SR, keptSec: cnt * F / C.SR, snrDb: Math.round(200 * Math.log10(voice / floor)) / 10, clipped, totalSec: x.length / C.SR };
  };

  /* ---------- 3. Kaldi fbank: 80 log-mel bands, the same recipe as torchaudio.compliance.kaldi.fbank ---------- */
  const NFFT = 512, FL = 400, FS = 160, NMEL = 80, EPS = 1.1920928955078125e-07;
  const povey = new Float32Array(FL);
  for (let i = 0; i < FL; i++) povey[i] = Math.pow(0.5 - 0.5 * Math.cos(2 * Math.PI * i / (FL - 1)), 0.85);
  const melOf = (f) => 1127 * Math.log(1 + f / 700);
  const MELS = (() => {                                // [{start, w: Float32Array}] over the 256 FFT bins
    const lo = melOf(20), hi = melOf(C.SR / 2), d = (hi - lo) / (NMEL + 1), out = [];
    for (let b = 0; b < NMEL; b++) {
      const l = lo + b * d, c = l + d, r = c + d, w = new Float32Array(NFFT / 2);
      let first = -1, last = -1;
      for (let i = 0; i < NFFT / 2; i++) {
        const m = melOf(C.SR / NFFT * i);
        if (m > l && m < r) { w[i] = m <= c ? (m - l) / (c - l) : (r - m) / (r - c); if (first < 0) first = i; last = i; }
      }
      out.push({ start: first, w: w.slice(first, last + 1) });
    }
    return out;
  })();
  // radix-2 FFT tables for 512 points
  const rev = new Uint16Array(NFFT), cosT = new Float64Array(NFFT / 2), sinT = new Float64Array(NFFT / 2);
  for (let i = 0, j = 0; i < NFFT; i++) { rev[i] = j; let bit = NFFT >> 1; while (j & bit) { j ^= bit; bit >>= 1; } j |= bit; }
  for (let i = 0; i < NFFT / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / NFFT); sinT[i] = -Math.sin(2 * Math.PI * i / NFFT); }
  function powerSpectrum(frame, re, im, pw) {
    for (let i = 0; i < NFFT; i++) { re[rev[i]] = i < FL ? frame[i] : 0; im[i] = 0; }
    for (let size = 2; size <= NFFT; size <<= 1) {
      const half = size >> 1, step = NFFT / size;
      for (let s = 0; s < NFFT; s += size) {
        for (let k = 0; k < half; k++) {
          const a = s + k, b = a + half, c = cosT[k * step], sn = sinT[k * step];
          const tr = re[b] * c - im[b] * sn, ti = re[b] * sn + im[b] * c;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
    }
    for (let i = 0; i < NFFT / 2; i++) pw[i] = re[i] * re[i] + im[i] * im[i];
  }
  C.fbank = (x) => {
    const T = x.length < FL ? 0 : 1 + Math.floor((x.length - FL) / FS);
    const out = new Float32Array(T * NMEL), fr = new Float64Array(FL), re = new Float64Array(NFFT), im = new Float64Array(NFFT), pw = new Float64Array(NFFT / 2);
    for (let t = 0; t < T; t++) {
      const o = t * FS; let mean = 0;
      for (let i = 0; i < FL; i++) { fr[i] = x[o + i]; mean += fr[i]; }
      mean /= FL;
      for (let i = 0; i < FL; i++) fr[i] -= mean;                        // DC removed
      for (let i = FL - 1; i > 0; i--) fr[i] -= 0.97 * fr[i - 1];          // pre-emphasis
      fr[0] -= 0.97 * fr[0];
      for (let i = 0; i < FL; i++) fr[i] *= povey[i];                     // povey window
      powerSpectrum(fr, re, im, pw);
      for (let b = 0; b < NMEL; b++) {
        const m = MELS[b]; let s = 0;
        for (let k = 0; k < m.w.length; k++) s += m.w[k] * pw[m.start + k];
        out[t * NMEL + b] = Math.log(Math.max(s, EPS));
      }
    }
    return { data: out, T, D: NMEL };
  };
  C.cmn = (fb) => {                                                     // "global-mean": minus the mean of each band
    const { data, T, D } = fb, mean = new Float64Array(D);
    for (let t = 0; t < T; t++) for (let d = 0; d < D; d++) mean[d] += data[t * D + d];
    for (let d = 0; d < D; d++) mean[d] /= Math.max(1, T);
    for (let t = 0; t < T; t++) for (let d = 0; d < D; d++) data[t * D + d] -= mean[d];
    return fb;
  };

  /* ---------- 4. vectors ---------- */
  C.l2 = (v) => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * v[i]; s = Math.sqrt(s) || 1; const o = new Float32Array(v.length); for (let i = 0; i < v.length; i++) o[i] = v[i] / s; return o; };
  C.cosine = (a, b) => { let s = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return s / (Math.sqrt(na * nb) || 1); };
  C.mean = (list) => { const o = new Float32Array(list[0].length); list.forEach((v) => { for (let i = 0; i < o.length; i++) o[i] += v[i]; }); return C.l2(o); };

  /* ---------- 5. the engine: ORT session in, embeddings out ---------- */
  // ort = the onnxruntime-web (or -node) module; modelBytes = the ONNX file (ArrayBuffer / Uint8Array)
  C.createEngine = async (ort, modelBytes, opts) => {
    opts = opts || {};
    const t0 = Date.now();
    const session = await ort.InferenceSession.create(modelBytes instanceof Uint8Array ? modelBytes : new Uint8Array(modelBytes), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    const loadMs = Date.now() - t0;
    const inName = session.inputNames[0], outName = session.outputNames[0];
    const E = { loadMs, session };
    // pcm (any rate) -> { emb (unit length), voicedSec, snrDb, ms: {resample, fbank, model} } or { error }
    E.embed = async (pcm, sr, o) => {
      o = o || {};
      const ms = {}; let t = Date.now();
      const x16 = sr === C.SR ? pcm : C.resample(pcm, sr); ms.resample = Date.now() - t;
      const v = o.noTrim ? { pcm: x16, voicedSec: x16.length / C.SR, snrDb: 0, clipped: 0 } : C.voiced(x16);
      if (v.voicedSec < (o.minVoiced == null ? C.MIN_VOICED_S : o.minVoiced)) return { error: 'short', voicedSec: v.voicedSec, snrDb: v.snrDb };
      const maxS = o.maxSec || 8;                                     // long takes: the first 8 s of voice is plenty
      const use = v.pcm.length > maxS * C.SR ? v.pcm.subarray(0, maxS * C.SR) : v.pcm;
      t = Date.now(); const fb = C.cmn(C.fbank(use)); ms.fbank = Date.now() - t;
      t = Date.now();
      const out = await session.run({ [inName]: new ort.Tensor('float32', fb.data, [1, fb.T, fb.D]) });
      ms.model = Date.now() - t;
      return { emb: C.l2(out[outName].data), voicedSec: v.voicedSec, snrDb: v.snrDb, clipped: v.clipped, frames: fb.T, ms };
    };
    return E;
  };

  /* ---------- 6. enrolment and scoring ---------- */
  // embs: unit vectors from her takes (at least 5; 10-20 is better, from different lines and both languages)
  C.makeVoiceprint = (embs, meta) => {
    if (!embs || embs.length < 3) return { error: 'few' };
    let cen = C.mean(embs);
    // drop takes that don't look like the rest (a cough, someone else talking in the background), then average again
    const s1 = embs.map((e) => C.cosine(e, cen));
    const med = s1.slice().sort((a, b) => a - b)[Math.floor(s1.length / 2)];
    const keep = embs.filter((e, i) => s1[i] >= med - 0.15);
    cen = C.mean(keep);
    // leave-one-out self scores: how well her own takes match (for the report and a safety check of the threshold)
    const loo = keep.length >= 4 ? keep.map((e, i) => C.cosine(e, C.mean(keep.filter((x, j) => j !== i)))) : keep.map((e) => C.cosine(e, cen));
    const avg = loo.reduce((a, b) => a + b, 0) / loo.length;
    return {
      v: C.VERSION, model: C.MODEL, dim: cen.length,
      centroid: Array.from(cen, (x) => Math.round(x * 1e6) / 1e6),
      n: keep.length, dropped: embs.length - keep.length,
      self: { mean: Math.round(avg * 1000) / 1000, min: Math.round(Math.min.apply(null, loo) * 1000) / 1000 },
      made: (meta && meta.made) || new Date().toISOString(), from: (meta && meta.from) || ''
    };
  };
  C.score = (vp, emb) => C.cosine(Float32Array.from(vp.centroid), emb);
  // the decision, with the reasons a person can understand
  C.decide = (vp, res, threshold) => {
    const thr = threshold == null ? C.THRESHOLD : threshold;
    if (!vp || !vp.centroid) return { ok: false, why: 'no voiceprint' };
    if (res.error === 'short') return { ok: false, why: 'too short', voicedSec: res.voicedSec };
    if (res.error) return { ok: false, why: res.error };
    const s = C.score(vp, res.emb);
    return { ok: s >= thr, score: Math.round(s * 1000) / 1000, threshold: thr, why: s >= thr ? 'match' : 'no match', snrDb: res.snrDb, voicedSec: res.voicedSec };
  };
  // EER and FAR/FRR from lists of genuine and impostor scores (tests and the report)
  C.rates = (gen, imp, thr) => ({ far: imp.filter((s) => s >= thr).length / Math.max(1, imp.length), frr: gen.filter((s) => s < thr).length / Math.max(1, gen.length) });
  C.eer = (gen, imp) => {
    const all = gen.concat(imp).sort((a, b) => a - b); let best = { d: 2 };
    for (const t of all) { const r = C.rates(gen, imp, t), d = Math.abs(r.far - r.frr); if (d < best.d) best = { d, thr: t, eer: (r.far + r.frr) / 2 }; }
    return best;
  };

  if (typeof module === 'object' && module.exports) module.exports = C;
  else root.VoiceIdCore = C;
})(typeof window !== 'undefined' ? window : globalThis);
