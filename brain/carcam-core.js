/*
  The car camera (carcam lab): the pure parts, with no page, no voice and no storage, so the PC tests use this very
  file (require) and the page loads it before carcam.js (window.CarcamCore).
  - The picture format and the seal: every car camera picture is sealed by the car (AES-128-GCM; the key is made from
    the car key and the session's 8 random bytes with HKDF-SHA256). The relay only passes sealed bytes on.
  - Where is the phone? (MountJudge): on the car, off the car, or not known yet, from the phone's own motion sensor
    and what the car reports.
  - How old are the pictures? (lagLevel): slow down, then stop, when car pictures come late.
  - Low things ahead (FloorWatch): the floor right in front is learned by its colours; anything in the car's path that
    does not look like that floor is a "low thing" with a rough distance. A HINT ONLY: it can slow or stop a forward
    move, never allow one; the car's own 20 cm stop and floor-edge guard stay exactly as they are.
  Nothing here keeps a picture: each analysis looks at one small frame and returns a few numbers.
*/
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CarcamCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const HDR = 40, TAG = 16, MAGIC = 0x43, VERSION = 1, INFO = 'carcam-v1', NO_ECHO = 0xFFFFFFFF;
  const te = new TextEncoder();
  const hexOf = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
  const canonical = (k) => String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  /* ---------- the picture format (car\carcam-lab\PROTOCOL-CARCAM.md) ---------- */
  function packHeader(f) {
    const h = new Uint8Array(HDR), v = new DataView(h.buffer);
    h[0] = MAGIC; h[1] = MAGIC; h[2] = VERSION; h[3] = f.flags == null ? 1 : f.flags;
    h.set(f.salt.subarray ? f.salt.subarray(0, 8) : f.salt.slice(0, 8), 4);
    v.setUint32(12, (typeof f.tok === 'string' ? parseInt(f.tok, 16) : f.tok) >>> 0, true);
    v.setUint32(16, f.seq >>> 0, true); v.setUint32(20, (f.capMs || 0) >>> 0, true);
    v.setUint16(24, f.w || 0, true); v.setUint16(26, f.h || 0, true);
    h[28] = clamp(f.head || 0, 0, 180); h[29] = f.q == null ? 1 : f.q;
    v.setUint16(30, clamp(f.waitMs || 0, 0, 65535), true);
    // the echo: the phone's clock from its last acknowledgement, and how long the car held it before taking this picture
    v.setUint32(32, (f.echo || 0) >>> 0, true); v.setUint32(36, f.hold == null ? NO_ECHO : f.hold >>> 0, true);
    return h;
  }
  function parseHeader(u8) {
    if (!u8 || u8.length < HDR + TAG + 1 || u8[0] !== MAGIC || u8[1] !== MAGIC || u8[2] !== VERSION) throw new Error('not a car camera picture');
    const v = new DataView(u8.buffer, u8.byteOffset, HDR);
    const salt = u8.slice(4, 12);
    return {
      flags: u8[3], sealed: !!(u8[3] & 1), snap: !!(u8[3] & 2), salt: salt, saltHex: hexOf(salt),
      tok: v.getUint32(12, true).toString(16).padStart(8, '0'), seq: v.getUint32(16, true), capMs: v.getUint32(20, true),
      w: v.getUint16(24, true), h: v.getUint16(26, true), head: u8[28], q: u8[29], waitMs: v.getUint16(30, true),
      echo: v.getUint32(32, true), hold: v.getUint32(36, true)
    };
  }
  // How old a picture is when it arrives, at most: (now - the phone time it echoes) - (how long the car held that time
  // before taking the picture). That still counts the acknowledgement's own trip to the car, so it is an upper bound:
  // a picture is never thought younger than it is. null = no echo yet (the first pictures of a request).
  function frameAge(nowMs, meta) {
    if (!meta || meta.hold === NO_ECHO || meta.hold == null) return null;
    const d = ((nowMs >>> 0) - (meta.echo >>> 0)) >>> 0;     // wraps like the 32-bit clocks
    const age = d - meta.hold;
    return age < 0 || age > 600000 ? null : age;
  }
  const phoneMs = () => Math.floor(typeof performance !== 'undefined' ? performance.now() : Date.now()) >>> 0;
  const nonceOf = (salt, seq) => { const n = new Uint8Array(12); n.set(salt.slice(0, 8), 0); new DataView(n.buffer).setUint32(8, seq >>> 0, true); return n; };

  /* ---------- the seal ---------- */
  async function deriveKey(subtle, carKey, salt, usages) {
    const k = canonical(carKey);
    if (k.length < 16) throw new Error('no car key');
    const base = await subtle.importKey('raw', te.encode(k), 'HKDF', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: salt, info: te.encode(INFO) }, base, { name: 'AES-GCM', length: 128 }, false, usages || ['decrypt']);
  }
  // (for the pretend car and the tests: the car itself seals in carcam_link.cpp)
  async function seal(subtle, key, hdr, jpeg) {
    const meta = parseHeaderLoose(hdr);
    return new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonceOf(meta.salt, meta.seq), additionalData: hdr, tagLength: 128 }, key, jpeg));
  }
  function parseHeaderLoose(hdr) { const v = new DataView(hdr.buffer, hdr.byteOffset, HDR); return { salt: hdr.slice(4, 12), seq: v.getUint32(16, true) }; }
  async function sealFrame(subtle, key, fields, jpeg) {
    const hdr = packHeader(fields);
    const body = await seal(subtle, key, hdr, jpeg);
    const out = new Uint8Array(HDR + body.length); out.set(hdr, 0); out.set(body, HDR);
    return out;
  }
  // The keys of the last few camera sessions, by their salt (each session's key is made once).
  function keyCache(subtle, carKey) {
    const keys = new Map();
    return {
      get(salt) {
        const id = hexOf(salt);
        if (!keys.has(id)) { keys.set(id, deriveKey(subtle, carKey, salt)); while (keys.size > 4) keys.delete(keys.keys().next().value); }
        return keys.get(id);
      },
      size: () => keys.size,
      clear: () => keys.clear()
    };
  }
  // Open one sealed picture. Throws if it is not a car camera picture, not sealed, or the seal does not match.
  async function openFrame(subtle, cache, u8) {
    const meta = parseHeader(u8);
    if (!meta.sealed) throw new Error('not sealed: refused');
    const key = await cache.get(meta.salt);
    let plain;
    try {
      plain = await subtle.decrypt({ name: 'AES-GCM', iv: nonceOf(meta.salt, meta.seq), additionalData: u8.subarray(0, HDR), tagLength: 128 }, key, u8.subarray(HDR));
    } catch (e) { throw new Error('could not open the picture (the seal does not match)'); }
    return { meta: meta, jpeg: new Uint8Array(plain) };
  }
  // Only pictures this phone asked for, and never an old one again (per session: the number must go up).
  function frameGate() {
    const last = new Map();
    return {
      ok(meta, wantedToks) {
        if (!wantedToks.has(meta.tok)) return false;
        const k = meta.saltHex, prev = last.get(k) || 0;
        if (meta.seq <= prev) return false;
        last.set(k, meta.seq); while (last.size > 8) last.delete(last.keys().next().value);
        return true;
      }
    };
  }
  const newTok = (rand) => { const b = new Uint8Array(4); rand(b); let t = hexOf(b); if (t === '00000000') t = '00000001'; return t; };

  /* ---------- where is the phone? on the car, off the car, or not known ---------- */
  // Evidence, newest strong one wins:
  //  - her setting ("on the car" / "not on the car")
  //  - a car spin: if the phone turned with the car (at least 40% of the turn) it is ON the car; if it hardly turned
  //    (under 15%) while lying still, it is OFF the car
  //  - the phone moved by itself while the car stood still and the car's own floor sensors kept seeing the floor
  //    (two car reports in a row): the phone is in a hand, OFF the car. If the car reports "lifted" instead, the whole
  //    robot was picked up: the phone is on it.
  function MountJudge(opt) {
    const o = Object.assign({ onFrac: 0.4, offFrac: 0.15, minSpinDeg: 40, moveRot: 60, moveLin: 1.5, moveMs: 350, stillLin: 0.6, forgetMs: 60 * 60000 }, opt || {});
    let spot = 'auto', ev = null;                     // ev = { where, why, at, strong }
    const samples = [];                               // { t, rot, lin }
    let episode = null;                               // the phone moving by itself: { start, last, okReports, carStillAt }
    let lastCarMove = -1e12;
    const keep = (t) => { while (samples.length && samples[0].t < t - 8000) samples.shift(); };
    const set = (where, why, at, strong) => { ev = { where: where, why: why, at: at, strong: strong !== false }; };
    return {
      setSpot(s) { spot = s === 'car' || s === 'hand' || s === 'flat' ? s : 'auto'; },   // v14.8b: 'flat' = on the car, lying flat (screen up)
      spot: () => spot,
      motion(t, rotDegS, lin) {
        samples.push({ t: t, rot: Math.abs(rotDegS || 0), lin: Math.abs(lin || 0) }); keep(t);
        const moving = (rotDegS || 0) > o.moveRot || (lin || 0) > o.moveLin;
        if (moving && t - lastCarMove > 1500) {
          if (!episode || t - episode.last > 800) episode = { start: t, last: t, okReports: 0, lifted: false };
          else episode.last = t;
        }
      },
      carMoved(t) { lastCarMove = t; episode = null; },
      // a car status report: moving (null when still) and lifted (the car's own floor sensors)
      car(t, st) {
        if (!st) return;
        if (st.moving) { lastCarMove = t; episode = null; return; }
        if (!episode || t < episode.start + o.moveMs || t - episode.last > 4000) return;
        if (st.lifted === true) { episode.lifted = true; set('car', 'the robot was lifted with the phone', t, false); episode = null; return; }
        if (st.lifted === false) { episode.okReports++; if (episode.okReports >= 2) { set('off', 'the phone moved while the car stood on the floor', t, true); episode = null; } }
      },
      // a finished car spin: when it ran (phone clock) and how far the car was asked to turn
      spin(t0, t1, expectedDeg) {
        lastCarMove = t1; episode = null;
        const exp = Math.abs(expectedDeg || 0);
        if (exp < o.minSpinDeg || t1 - t0 < 150) return null;
        const inWin = samples.filter((s) => s.t >= t0 && s.t <= t1 + 200);
        if (inWin.length < 4) return null;            // no motion sensor data (no permission yet): no answer
        let deg = 0;
        for (let i = 1; i < inWin.length; i++) deg += inWin[i].rot * Math.min(0.1, (inWin[i].t - inWin[i - 1].t) / 1000);
        const lin = inWin.reduce((a, s) => a + s.lin, 0) / inWin.length;
        const frac = deg / exp;
        if (frac >= o.onFrac) set('car', 'the phone turned with the car', t1, true);
        else if (frac <= o.offFrac && lin < o.stillLin) set('off', 'the car turned but the phone stayed still', t1, true);
        return { deg: Math.round(deg), frac: Math.round(frac * 100) / 100 };
      },
      // she said where the phone is ("my phone is on the car" / "...not on the car"): strong, until newer evidence
      tell(where, t) { if (where === 'car' || where === 'off') { set(where, 'she told me', t, true); episode = null; } },
      decide(t) {
        if (spot === 'car') return { where: 'car', why: 'her setting', strong: true };
        if (spot === 'flat') return { where: 'car', flat: true, why: 'her setting (lying flat, screen up)', strong: true };   // v14.8b: ON the car (it drives, its motion is the car's), but its camera sees only the ceiling
        if (spot === 'hand') return { where: 'off', why: 'her setting', strong: true };
        if (!ev || t - ev.at > o.forgetMs) return { where: 'unknown', why: 'not known yet', strong: false };
        return { where: ev.where, why: ev.why, strong: ev.strong };
      },
      reset() { ev = null; episode = null; samples.length = 0; }
    };
  }

  /* ---------- how old is what the car camera shows? ---------- */
  // age = time since the newest picture arrived + its trip (the camera link's round trip as a stand-in).
  // ok: drive as usual; slow: forward at most 35% in short steps; stop: no moves until pictures are fresh; lost: the
  // car camera has stopped (the skill ends, the car stops).
  const LAG = { okMs: 450, slowMs: 1000, lostMs: 4000 };
  function lagLevel(now, lastFrameAt, tripMs) {
    if (!lastFrameAt) return { level: 'lost', ageMs: Infinity };
    const age = Math.max(0, now - lastFrameAt) + Math.max(0, tripMs || 0);
    return { level: age <= LAG.okMs ? 'ok' : age <= LAG.slowMs ? 'slow' : age <= LAG.lostMs ? 'stop' : 'lost', ageMs: Math.round(age) };
  }
  // The floor distance (cm) for a point in the picture (y from 0 = top to 1 = bottom), with the camera geometry.
  function yCm(y, g) { return rowCm(y * 100 - 0.5, 100, Object.assign({}, GEOM, g || {})); }
  // One follow step from the car camera. A standing person is cut off at the top of this low camera's picture at any
  // normal distance, so the box's HEIGHT can't say how far they are (the phone camera's rule): their FEET can. feetCm =
  // the floor distance at the bottom of the box. Turning: the same rule as vision.js's steer. null = stay.
  const FOLLOW = { keepCm: 90, comeCm: 55 };
  function followStep(bearing, feetCm, mode) {
    if (Math.abs(bearing) > 0.2) return { c: 'move', dir: bearing > 0 ? 'r' : 'l', speed: 45, ms: Math.round(clamp(140 + 260 * Math.min(1.5, Math.abs(bearing)), 150, 400)) };
    if (mode === 'face') return null;
    const keep = mode === 'come' ? FOLLOW.comeCm : FOLLOW.keepCm;
    if (feetCm == null || !(feetCm > keep + 15)) return null;
    return { c: 'move', dir: 'f', speed: 55, ms: feetCm > keep + 80 ? 400 : 260 };
  }
  // A follow step, made gentler for the picture age and for a low thing ahead. null = no move now.
  function shapeStep(cmd, lag, obst) {
    if (!cmd) return null;
    if (lag === 'stop' || lag === 'lost') return null;
    const c = Object.assign({}, cmd);
    if (c.dir === 'f') {
      if (obst && obst.block) return null;
      if (lag === 'slow') { c.speed = Math.min(c.speed || 35, 35); c.ms = Math.min(c.ms || 220, 220); }
      if (obst && obst.slow) { c.speed = Math.min(c.speed || 30, 30); c.ms = Math.min(c.ms || 200, 200); }
    } else if (lag === 'slow') { c.speed = Math.min(c.speed || 40, 40); c.ms = Math.min(c.ms || 250, 250); }
    return c;
  }
  // The head (and the camera on it) can point away from straight ahead: 90 = ahead, smaller = right (car program's
  // scan: 30 = right, 150 = left). A box in the picture -> where it is for the CAR: -1 far left .. +1 far right.
  function carBearing(box, sign, headDeg, hfovDeg) {
    const ex = (box.cx - 0.5) * 2 * (sign || 1);    // in the picture: -1 left .. +1 right
    const camYaw = headDeg ? 90 - headDeg : 0;      // degrees the camera looks right of the car's nose
    const half = (hfovDeg || 60) / 2;
    return clamp(ex + camYaw / half, -3, 3);
  }

  /* ---------- low things ahead: the floor watch ---------- */
  // Geometry of the car camera (her flash-day numbers replace these): height above the floor, how far it tilts down,
  // its view angles, and half the car's width (the path it needs).
  const GEOM = { heightCm: 12, tiltDeg: 10, hfovDeg: 60, vfovDeg: 46, halfWidthCm: 11, maxCm: 120 };
  // the floor distance (cm, straight ahead of the camera) for a picture row (0 = top), or Infinity above the horizon
  function rowCm(y, H, g) {
    const fy = (H / 2) / Math.tan(g.vfovDeg * Math.PI / 360);
    const a = g.tiltDeg * Math.PI / 180 + Math.atan(((y + 0.5) - H / 2) / fy);
    if (a <= 0.02) return Infinity;
    return g.heightCm / Math.tan(a);
  }
  // half the car's path, in pixels, at a floor distance d (cm)
  function halfPathPx(d, W, g) {
    const fx = (W / 2) / Math.tan(g.hfovDeg * Math.PI / 360), t = g.tiltDeg * Math.PI / 180;
    const depth = d * Math.cos(t) + g.heightCm * Math.sin(t);
    return fx * g.halfWidthCm / Math.max(1, depth);
  }
  const BINS_C = 8, BINS_Y = 8;
  const binOf = (r, gch, b) => {
    const s = r + gch + b + 1, y = (r * 299 + gch * 587 + b * 114) / 1000;
    const cr = Math.min(BINS_C - 1, Math.floor((r / s) * BINS_C * 1.5)), cg = Math.min(BINS_C - 1, Math.floor((gch / s) * BINS_C * 1.5));
    return (cr * BINS_C + cg) * BINS_Y + Math.min(BINS_Y - 1, Math.floor(y / (256 / BINS_Y)));
  };
  function FloorWatch(geom) {
    let g = Object.assign({}, GEOM, geom || {});
    let hist = null, learned = 0, busy = false;
    const N = BINS_C * BINS_C * BINS_Y;
    // a patterned floor (a rug, busy tiles): many colours are "floor", and their blends at a distance are too. Then the
    // finder is more tolerant and wants a wider thing (fewer false alarms; small things on such a floor may be missed).
    // (measured on the learned patch: a wide spread of brightness or of colour = a pattern)
    let spread = null;
    // smoothed look-up: a pixel is "floor" if its bin or a close neighbour was common in the learned floor
    const likeFloor = (bin) => {
      if (!hist) return true;
      const yb = bin % BINS_Y, c = (bin - yb) / BINS_Y, cg = c % BINS_C, cr = (c - cg) / BINS_C;
      let best = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dg = -1; dg <= 1; dg++) for (let dy = -1; dy <= 1; dy++) {
        const r = cr + dr, gg = cg + dg, yy = yb + dy;
        if (r < 0 || gg < 0 || yy < 0 || r >= BINS_C || gg >= BINS_C || yy >= BINS_Y) continue;
        // a neighbouring colour counts a little (light changes a bit across the floor); a neighbouring brightness less
        const w = (dr === 0 && dg === 0 && dy === 0) ? 1 : busy ? 0.5 : dy !== 0 ? 0.04 : 0.1;
        best = Math.max(best, hist[(r * BINS_C + gg) * BINS_Y + yy] * w);
      }
      return best >= 0.01;
    };
    return {
      geom: () => Object.assign({}, g),
      setGeom(x) { g = Object.assign({}, g, x || {}); },
      learned: () => learned,
      forget() { hist = null; learned = 0; busy = false; spread = null; },
      busy: () => busy,
      // img = { data: RGBA bytes, width, height } (a small copy: about 80 x 60). headDeg: the head angle the car
      // reports (0 = not known). clearCm: the distance sensor's reading (null = none). Returns numbers only.
      look(img, headDeg, clearCm) {
        const W = img.width, H = img.height, d = img.data;
        if (headDeg && Math.abs(headDeg - 90) > 12) return { usable: false, why: 'head turned' };
        let sumY = 0;
        for (let i = 0; i < W * H; i += 3) sumY += (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
        const meanY = sumY / Math.ceil(W * H / 3);
        if (meanY < 22) return { usable: false, why: 'too dark' };
        const cx = W / 2;
        // 1. learn the floor from the rows nearest the car (inside the path), when the distance sensor sees no wall close
        let nearRow = H - 1;
        const refRows = Math.max(3, Math.round(H * 0.14));
        const canLearn = clearCm == null || clearCm > 40;
        if (canLearn) {
          const h2 = new Float32Array(N); let n = 0, sy = 0, syy = 0, sc = 0, scc = 0;
          for (let y = H - refRows; y < H; y++) {
            const half = Math.min(W / 2, halfPathPx(rowCm(y, H, g), W, g));
            for (let x = Math.max(0, Math.floor(cx - half)); x < Math.min(W, Math.ceil(cx + half)); x++) {
              const i = (y * W + x) * 4, b = binOf(d[i], d[i + 1], d[i + 2]);
              if (hist && learned >= 3 && !likeFloor(b)) continue;   // once it knows the floor, a new thing is not learned as floor
              h2[b]++; n++;
              const yv = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000, cv = d[i] / (d[i] + d[i + 1] + d[i + 2] + 1);
              sy += yv; syy += yv * yv; sc += cv; scc += cv * cv;
            }
          }
          if (n > 10) {
            for (let k = 0; k < N; k++) h2[k] /= n;
            if (!hist) hist = h2; else for (let k = 0; k < N; k++) hist[k] = hist[k] * 0.85 + h2[k] * 0.15;
            learned++;
            const sdY = Math.sqrt(Math.max(0, syy / n - (sy / n) * (sy / n))), sdC = Math.sqrt(Math.max(0, scc / n - (sc / n) * (sc / n)));
            spread = spread ? { y: spread.y * 0.7 + sdY * 0.3, c: spread.c * 0.7 + sdC * 0.3 } : { y: sdY, c: sdC };
            busy = spread.y > 25 || spread.c > 0.05;
          }
        }
        if (!hist) return { usable: false, why: 'learning the floor' };
        // 2. in the car's path, from the nearest row upward: the first rows that do not look like the floor
        const cols = [];
        let pathCols = 0;
        const yTop = (() => { for (let y = H - 1; y >= 0; y--) if (rowCm(y, H, g) > g.maxCm) return y; return 0; })();
        const halfBottom = Math.min(W / 2, halfPathPx(rowCm(H - 1, H, g), W, g));
        for (let x = Math.max(0, Math.floor(cx - halfBottom)); x < Math.min(W, Math.ceil(cx + halfBottom)); x++) {
          let run = 0, hitY = -1;
          for (let y = H - 1; y > yTop; y--) {
            const dist = rowCm(y, H, g), half = halfPathPx(dist, W, g);
            if (Math.abs(x + 0.5 - cx) > half) break;         // this column leaves the car's path further away
            const i = (y * W + x) * 4;
            if (!likeFloor(binOf(d[i], d[i + 1], d[i + 2]))) { run++; if (run >= 2) { hitY = y + 1; break; } }
            else run = 0;
          }
          pathCols++;
          if (hitY >= 0) cols.push(rowCm(hitY, H, g));
        }
        cols.sort((a, b) => a - b);
        const need = busy ? 6 : 3;                          // at least 3 columns (a chair leg 3 cm wide at 40 cm is about 5)
        if (cols.length < need) return { usable: true, nearCm: null, cols: cols.length, pathCols: pathCols, learned: learned, busy: busy, meanY: Math.round(meanY) };
        const nearCm = Math.round(cols[Math.min(cols.length - 1, need - 1)]);
        return { usable: true, nearCm: nearCm, cols: cols.length, pathCols: pathCols, learned: learned, busy: busy, slow: nearCm < 70, block: nearCm < 25, meanY: Math.round(meanY) };
      }
    };
  }

  return { HDR: HDR, TAG: TAG, INFO: INFO, NO_ECHO: NO_ECHO, packHeader: packHeader, parseHeader: parseHeader, nonceOf: nonceOf, canonical: canonical, hexOf: hexOf, frameAge: frameAge, phoneMs: phoneMs, yCm: yCm, FOLLOW: FOLLOW, followStep: followStep,
    deriveKey: deriveKey, seal: seal, sealFrame: sealFrame, keyCache: keyCache, openFrame: openFrame, frameGate: frameGate, newTok: newTok,
    MountJudge: MountJudge, LAG: LAG, lagLevel: lagLevel, shapeStep: shapeStep, carBearing: carBearing,
    GEOM: GEOM, rowCm: rowCm, halfPathPx: halfPathPx, FloorWatch: FloorWatch };
});
