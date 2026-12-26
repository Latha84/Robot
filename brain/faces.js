/*
  Latha's Robot: FACE GREETING AT THE DOOR (feature I). Guests agreed to this. Adults only.
  - All on this phone. Photos are picked from the phone, looked at once, and NEVER saved: only a "face fingerprint"
    (128 numbers per photo) + the name + their language are kept, in this phone's own database.
  - Nothing is uploaded. Claude never sees a face for identification (only the name, as text, when we chat).
  - "Delete all faces" removes everything at once. Faces are also forgotten by themselves after a set number of days.
  - Picking photos: pick many at once. The name comes from the file name (Friend.jpg, Friend-2.jpg -> Friend).
    Each photo uses only the BIGGEST, most central face. Small, blurry or turned-away faces are skipped.
    A preview grid shows the face it found in each photo, so she can check before saving.
  - Optional files in the same pick: "<Name>-greet.mp3" (a recorded greeting for that person), "unknown.mp3"
    (for people I don't know), "line-<id>.mp3" (her own voice for one of my signature lines, like line-refuse-1.mp3),
    and a text file (languages.txt) with lines like "Friend: Tamil" or "Guest: Telugu, host". Picking only the text file
    later updates the languages of people already saved.
  - At the door: known face -> "Vanakkam (name)! Vaanga, vaanga! Happy New Year!" (their language).
    Unknown face (kids too) -> "Vanakkam! Naan Bujji. Unga per ennanga? Hi! I'm Bujji. What's your name?" (v14.8c) and I
    remember only the NAME for tonight.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.faces) return;
  const F = B.faces = {};

  /* ---------- this phone's face database (IndexedDB) ---------- */
  const DBN = 'lathaRobotFaces';
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DBN, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains('people')) d.createObjectStore('people', { keyPath: 'name' });
      if (!d.objectStoreNames.contains('clips')) d.createObjectStore('clips', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbp = null; reject(req.error); };
  }));
  const run = (store, mode, fn) => db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((r) => { out = r; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
  }));
  const all = (store) => run(store, 'readonly', (s) => new Promise((res) => { const r = s.getAll(); r.onsuccess = () => res(r.result || []); }));
  // Wave 1: her recorded voice clips live in their OWN database, so "Delete all faces" keeps them
  // ("Delete all voice clips" removes them). Clips saved before Wave 1 (in the faces database) move over once.
  const CDB = 'lathaRobotClips';
  let cdbp = null;
  const cdb = () => cdbp || (cdbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(CDB, 1);
    req.onupgradeneeded = () => { const d = req.result; if (!d.objectStoreNames.contains('clips')) d.createObjectStore('clips', { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { cdbp = null; reject(req.error); };
  }));
  const crun = (mode, fn) => cdb().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction('clips', mode), s = t.objectStore('clips');
    let out;
    Promise.resolve(fn(s)).then((r) => { out = r; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
  }));
  const clipRows = () => crun('readonly', (s) => new Promise((res) => { const r = s.getAll(); r.onsuccess = () => res(r.result || []); }));
  const within = (p, ms, dflt) => Promise.race([p, new Promise((r) => setTimeout(() => r(dflt), ms))]);   // a stuck database never blocks the faces

  let people = [];            // [{name, lang, role, descs: [Float32Array], addedAt, expiresAt}]
  let clips = {};             // id -> Blob
  // v14.8: the OWNER's face (owner mode's "The owner", Latha by default) is never forgotten by the day timer: with strict
  // owner-only mode, forgetting it would make me stop answering her. Guests keep their timer.
  F.isOwnerFace = (name) => !!name && (B.owner && B.owner.isOwnerName ? B.owner.isOwnerName(name)
    : String(name).toLowerCase() === String(B.setting('ownerName', 'Latha') || 'Latha').trim().toLowerCase());
  F.people = () => people.map((p) => ({ name: p.name, lang: p.lang, role: p.role, photos: p.descs.length, expiresAt: p.expiresAt }));
  F.load = async () => {
    try {
      const rows = await all('people');
      const now = Date.now();
      const keep = rows.filter((r) => r.expiresAt && F.isOwnerFace(r.name));   // v14.8: her face keeps no forget date
      if (keep.length) { await run('people', 'readwrite', (s) => keep.forEach((r) => { r.expiresAt = null; s.put(r); })); B.log('owner face: kept with no forget date'); }
      const expired = rows.filter((r) => r.expiresAt && r.expiresAt < now && !F.isOwnerFace(r.name));
      if (expired.length) { await run('people', 'readwrite', (s) => expired.forEach((r) => s.delete(r.name))); B.log('forgot ' + expired.length + ' faces (their days were up)'); }
      people = rows.filter((r) => !r.expiresAt || r.expiresAt >= now || F.isOwnerFace(r.name)).map((r) => ({ name: r.name, lang: r.lang || 'en', role: r.role || 'guest', descs: (r.descs || []).map((d) => new Float32Array(d)), addedAt: r.addedAt, expiresAt: F.isOwnerFace(r.name) ? null : r.expiresAt }));
      const old = await all('clips');                        // clips saved before Wave 1: move them to their own database
      if (old.length) { await crun('readwrite', (s) => old.forEach((c) => s.put(c))); await run('clips', 'readwrite', (s) => s.clear()); B.log('moved ' + old.length + ' voice clips to their own place'); }
    } catch (e) { B.log('face database not available: ' + e.message); people = []; }
    try { const list = await within(clipRows(), 3000, null); if (list) { clips = {}; list.forEach((c) => { clips[c.id] = c.blob; }); } } catch (e) { B.log('voice clips not available: ' + e.message); }
    B.emit('faces-changed', F.people());
    return F.people();
  };
  F.savePeople = async (list) => {
    await run('people', 'readwrite', (s) => list.forEach((p) => s.put({ name: p.name, lang: p.lang, role: p.role || 'guest', descs: p.descs.map((d) => Array.from(d)), addedAt: p.addedAt || Date.now(), expiresAt: F.isOwnerFace(p.name) ? null : p.expiresAt })));   // v14.8: never a forget date for her
    return F.load();
  };
  F.saveClips = async (list) => { if (list.length) await crun('readwrite', (s) => list.forEach((c) => s.put(c))); return F.load(); };
  F.clipCount = () => Object.keys(clips).length;
  F.forget = async (name) => {
    await run('people', 'readwrite', (s) => s.delete(name));
    const ids = Object.keys(clips).filter((id) => { const s = id.split('|'); return s[0] === 'greet' && s[1] === name; });   // only that person's greeting clips
    if (ids.length) await crun('readwrite', (s) => ids.forEach((id) => s.delete(id)));
    return F.load();
  };
  F.deleteAll = async () => {                          // all faces (her voice clips stay)
    people = []; tonight = { day: '', names: [] }; B.store.del('tonight');
    try { const d = await db(); d.close(); } catch (e) { /* ignore */ }
    dbp = null;
    await new Promise((resolve) => { const r = indexedDB.deleteDatabase(DBN); r.onsuccess = r.onerror = r.onblocked = () => resolve(); });
    B.log('all faces deleted (voice clips kept)');
    B.emit('faces-changed', []);
  };
  F.deleteClips = async () => {                        // all her voice clips (the faces stay)
    clips = {};
    try { const d = await cdb(); d.close(); } catch (e) { /* ignore */ }
    cdbp = null;
    await new Promise((resolve) => { const r = indexedDB.deleteDatabase(CDB); r.onsuccess = r.onerror = r.onblocked = () => resolve(); });
    B.log('all voice clips deleted');
  };
  F.setLang = async (name, code) => {
    const p = people.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
    if (!p || p.lang === code) return;
    p.lang = code;
    await F.savePeople([p]);
  };

  // languages.txt for people already saved: {Name: {lang, role}} -> how many changed
  F.applySettings = async (extra) => {
    const changed = [];
    people.forEach((p) => {
      const ex = extra[p.name] || extra[Object.keys(extra).find((k) => k.toLowerCase() === p.name.toLowerCase())];
      if (!ex) return;
      if ((ex.lang && ex.lang !== p.lang) || (ex.role && ex.role !== p.role)) { if (ex.lang) p.lang = ex.lang; if (ex.role) p.role = ex.role; changed.push(p); }
    });
    if (changed.length) await F.savePeople(changed);
    return changed.length;
  };
  // A sound file from the pick -> a clip row: "unknown*.mp3", "line-<id>.mp3" (her voice for a signature line), else a greeting
  const clipRow = (a) => {
    if (/^unknown/i.test(a.name)) return { id: 'unknown||' + a.name, blob: a };
    const ln = /^line[-_ ](.+?)\.[a-z0-9]+$/i.exec(a.name);
    if (ln) return { id: 'line|' + ln[1].toLowerCase().replace(/[\s_]+/g, '-') + '|' + a.name, blob: a };
    return { id: 'greet|' + F.nameFromFile(a.name) + '|' + a.name, blob: a };
  };
  F.clipRow = clipRow;
  F.lineClips = () => Object.keys(clips).filter((id) => id.split('|')[0] === 'line').map((id) => id.split('|')[1]);

  /* ---------- the face tool (face-api, pinned + fingerprint-checked) ---------- */
  let api = null, warmLive = false;
  const nets = {};
  F.warm = () => warmLive;                     // the live face tool is loaded (a look takes a fraction of a second)
  F.ready = async (kind) => {
    api = await B.libs.faceapi();
    const base = B.libs.FACEAPI.models;
    const need = kind === 'enroll' ? ['ssdMobilenetv1', 'faceLandmark68Net', 'faceRecognitionNet'] : ['tinyFaceDetector', 'faceLandmark68Net', 'faceRecognitionNet'];
    for (const n of need) {
      if (!nets[n]) nets[n] = api.nets[n].loadFromUri(base).catch((e) => { delete nets[n]; throw e; });
      await nets[n];
    }
    if (kind !== 'enroll') { warmLive = true; F.prewarmSoon(); }
    return api;
  };
  // perf-lab P05: the first time the face tool reads a face it must first build its GPU programs (seconds on a phone),
  // so the first guest waited for that. Now I build them once, right after the tool loads, at a quiet moment
  // (not while I talk, hear words or think), one step at a time with a drawn frame in between.
  let prewarmed = null, prewarmTimer = null;
  const quietNow = () => { const R = window.RobotApp; if (R && R.isBusy) return !R.isBusy(); const s = B.hostState(); return !s.speaking && !s.thinking; };   // busy = talking, thinking or hearing words
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  F.prewarm = () => prewarmed || (prewarmed = (async () => {
    if (!api || B.state.has('privateRoom')) { prewarmed = null; return false; }
    const c = document.createElement('canvas'); c.width = c.height = 150;
    const x = c.getContext('2d'); x.fillStyle = '#808080'; x.fillRect(0, 0, 150, 150);
    const t0 = B.now();
    await nextFrame(); await api.nets.faceLandmark68Net.detectLandmarks(c);        // the 68 face points
    await nextFrame(); await api.nets.faceRecognitionNet.computeFaceDescriptor(c);  // the face fingerprint
    B.log('face tool warmed up in ' + Math.round(B.now() - t0) + ' ms');
    return true;
  })().catch((e) => { prewarmed = null; B.log('face tool warm-up skipped: ' + (e && e.message)); return false; }));
  F.prewarmSoon = () => {
    if (prewarmed || prewarmTimer) return;
    const t0 = B.now();
    const tryIt = () => { prewarmTimer = null; if (prewarmed) return; if (quietNow() || B.now() - t0 > 20000) F.prewarm(); else prewarmTimer = setTimeout(tryIt, 1000); };
    prewarmTimer = setTimeout(tryIt, 1500);
  };

  /* ---------- names from file names ---------- */
  // "Friend.jpg", "Friend-2.jpg", "friend_2.JPG", "Friend (2).jpg", "Friend 2.jpeg" -> "Friend";  "Guest-greet-1.mp3" -> Guest
  F.nameFromFile = (file) => {
    let n = String(file || '').replace(/\.[a-z0-9]+$/i, '');
    n = n.replace(/[-_ ]*(greet|hello|clip)[-_ ]*\d*$/i, '').replace(/\s*\(\d+\)$/, '').replace(/[-_ ]+\d+$/, '');
    n = n.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    return n.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  };
  // "Friend: Tamil" / "Guest - Telugu, host" / "Pal = telugu" / "Two-Part: Tamil" (a file saved by Notepad may start with a BOM)
  F.parseSettings = (text) => {
    const out = {};
    String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).forEach((line) => {
      if (/^\s*(#|\/\/)/.test(line)) return;                          // a comment line
      const m = /^\s*([^:=]+?)\s*[:=]\s*(.+)$/.exec(line) || /^\s*(.+?)\s+-\s+(.+)$/.exec(line) || /^\s*([^:=\-]+?)\s*-\s*(.+)$/.exec(line);
      if (!m) return;
      const v = m[2].toLowerCase();
      const lang = /tamil|\bta\b/.test(v) ? 'ta' : /telugu|\bte\b/.test(v) ? 'te' : /english|\ben\b/.test(v) ? 'en' : '';
      out[F.nameFromFile(m[1])] = { lang: lang, role: /host/.test(v) ? 'host' : 'guest' };
    });
    return out;
  };

  /* ---------- photo checks ---------- */
  // Which face is "the" face: the biggest, weighted toward the middle of the photo.
  F.pickMain = (boxes, w, h) => {
    let best = -1, bestScore = -1;
    boxes.forEach((b, i) => {
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const dist = Math.hypot((cx - w / 2) / w, (cy - h / 2) / h) / 0.7071;
      const score = b.width * b.height * (0.6 + 0.4 * (1 - Math.min(1, dist)));
      if (score > bestScore) { bestScore = score; best = i; }
    });
    return best;
  };
  // Sharpness: how much the face crop changes from pixel to pixel (low = blurry).
  F.sharpness = (canvas, box) => {
    const S = 112, c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(canvas, box.x + box.width * 0.15, box.y + box.height * 0.15, box.width * 0.7, box.height * 0.7, 0, 0, S, S);
    const px = x.getImageData(0, 0, S, S).data, g = new Float32Array(S * S);
    let sum = 0;
    for (let i = 0, p = 0; i < g.length; i++, p += 4) { g[i] = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2]; sum += g[i]; }
    let n = 0, m = 0, m2 = 0;
    for (let y = 1; y < S - 1; y++) for (let xx = 1; xx < S - 1; xx++) {
      const i = y * S + xx, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - S] - g[i + S];
      n++; m += l; m2 += l * l;
    }
    m /= n;
    return { sharp: m2 / n - m * m, light: sum / g.length };
  };
  // Turned away: the nose is far from the middle between the jaw sides.
  F.yaw = (pts) => {
    if (!pts || pts.length < 31) return 0;
    const l = pts[0], r = pts[16], nose = pts[30];
    const width = Math.abs(r.x - l.x) || 1;
    return (Math.abs(nose.x - l.x) - Math.abs(r.x - nose.x)) / width;
  };
  const LIMITS = { minFace: 80, minScore: 0.6, minSharp: 12, maxYaw: 0.32, dark: 35, bright: 235 };
  F.LIMITS = LIMITS;

  // Look at one photo: returns {name, ok, reason, warn, desc, crop (a small canvas for the preview only)}
  F.analyze = async (source, fileName) => {
    const out = { file: fileName, name: F.nameFromFile(fileName), ok: false, reason: '', warn: '', desc: null, crop: null, q: {} };
    await F.ready('enroll');
    // draw the photo at most 1024 px on its long side
    const sw = source.naturalWidth || source.videoWidth || source.width, sh = source.naturalHeight || source.videoHeight || source.height;
    const k = Math.min(1, 1024 / Math.max(sw, sh));
    // Try the photo as it is, then with a border around it (a face that fills the whole photo, like a
    // profile picture, is hard to find without some room around it). Keep whichever finds the clearest face.
    const draw = (padK) => {
      const w = Math.round(sw * k), h = Math.round(sh * k), pw = Math.round(w * padK), ph = Math.round(h * padK);
      const c = document.createElement('canvas'); c.width = pw; c.height = ph;
      const x = c.getContext('2d'); x.fillStyle = '#808080'; x.fillRect(0, 0, pw, ph);
      x.drawImage(source, Math.round((pw - w) / 2), Math.round((ph - h) / 2), w, h);
      return c;
    };
    let cv = null, dets = [];
    for (const padK of [1, 1.8]) {
      const c = draw(padK);
      const d = await api.detectAllFaces(c, new api.SsdMobilenetv1Options({ minConfidence: 0.4 })).withFaceLandmarks().withFaceDescriptors();
      const top = (list) => list.reduce((m, x) => Math.max(m, x.detection.score), 0);
      if (d.length && (!dets.length || top(d) > top(dets) + 0.05)) { dets = d; cv = c; }
      if (dets.length && top(dets) >= 0.8) break;
    }
    if (!dets.length) { out.reason = 'no face found'; return out; }
    const boxes = dets.map((d) => d.detection.box);
    const i = F.pickMain(boxes, cv.width, cv.height);
    const d = dets[i], box = d.detection.box;
    const others = boxes.filter((b, j) => j !== i && b.width * b.height > 0.45 * box.width * box.height).length;
    const q = out.q = { size: Math.round(Math.min(box.width, box.height)), score: +d.detection.score.toFixed(2), yaw: +F.yaw(d.landmarks.positions).toFixed(2), faces: dets.length };
    Object.assign(q, F.sharpness(cv, box));
    q.sharp = Math.round(q.sharp); q.light = Math.round(q.light);
    // the preview crop (shown in the grid only, never saved)
    const crop = document.createElement('canvas'); crop.width = crop.height = 120;
    const pad = box.width * 0.25;
    crop.getContext('2d').drawImage(cv, box.x - pad, box.y - pad, box.width + 2 * pad, box.height + 2 * pad, 0, 0, 120, 120);
    out.crop = crop;
    out.desc = d.descriptor;
    if (q.size < LIMITS.minFace) out.reason = 'face too small';
    else if (q.score < LIMITS.minScore) out.reason = 'face not clear';
    else if (Math.abs(q.yaw) > LIMITS.maxYaw) out.reason = 'face turned away';
    else if (q.sharp < LIMITS.minSharp) out.reason = 'too blurry';
    else if (q.light < LIMITS.dark) out.reason = 'too dark';
    else if (q.light > LIMITS.bright) out.reason = 'too bright';
    if (others) out.warn = 'another face is close by: check it is the right person';
    out.ok = !out.reason;
    return out;
  };

  /* ---------- matching ---------- */
  // How sure, from the distance between two fingerprints. Tested on sample faces: the same person was 0.43-0.53 apart,
  // strangers 0.71-0.79. So: 0.45 = 94%, 0.5 = 82%, 0.53 = 68%, 0.56 = 50%, 0.6 = 27%, 0.7 = 3%.
  F.sure = (dist) => Math.round(100 / (1 + Math.exp((dist - 0.56) / 0.04)));
  const dist = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const x = a[i] - b[i]; s += x * x; } return Math.sqrt(s); };
  F.match = (desc) => {
    if (!desc || !people.length) return null;
    const scores = people.map((p) => ({ p: p, d: Math.min.apply(null, p.descs.map((x) => dist(desc, x))) })).sort((a, b) => a.d - b.d);
    const top = scores[0], second = scores[1];
    const sure = F.sure(top.d);
    const margin = second ? second.d - top.d : 1;
    const need = B.clamp(Number(B.setting('faceSure', 75)) || 75, 50, 95);
    // confident = sure enough and clearly closer than anyone else, or a clear winner by a wide gap
    const confident = (sure >= need && margin >= 0.04) || (top.d <= 0.56 && margin >= 0.1 && need < 85);
    return { name: top.p.name, person: top.p, dist: +top.d.toFixed(3), sure: sure, margin: +margin.toFixed(3), confident: confident };
  };

  /* ---------- live: who is in front of the camera ---------- */
  F.identify = async (video) => {
    if (B.state.has('privateRoom')) return { faces: 0, private: true };      // her room: no face recognition at all
    if (!video || (video.readyState != null && video.readyState < 2)) return { faces: 0 };
    await F.ready('live');
    const w = video.videoWidth || video.width, h = video.videoHeight || video.height;
    const dets = await api.detectAllFaces(video, new api.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.45 })).withFaceLandmarks().withFaceDescriptors();
    if (!dets.length) { seen([], w, h, 'identify'); return { faces: 0 }; }
    const i = F.pickMain(dets.map((d) => d.detection.box), w, h);
    const d = dets[i], box = d.detection.box;
    if (Math.min(box.width, box.height) < 48) return { faces: dets.length, small: true, box: box };
    const m = F.match(d.descriptor);
    seen([{ name: m && m.confident ? m.name : '', person: m && m.confident ? m.person : null, sure: m ? m.sure : 0, box: box, main: true }], w, h, 'identify');
    return { faces: dets.length, box: box, match: m, yaw: F.yaw(d.landmarks.positions) };
  };
  // Every look tells the rest of the brain who was in front of me (names only for the adults she added; nothing is kept here).
  function seen(list, w, h, source) { try { B.emit('faces-seen', { faces: list, w: w || 0, h: h || 0, source: source, at: B.now() }); } catch (e) { /* ignore */ } }
  F.seen = seen;
  // Everyone in view, left to right as I see them: [{name or '', sure, box}] (for "Bujji, who is this?")
  F.identifyAll = async (video) => {
    if (B.state.has('privateRoom')) return [];
    if (!video || (video.readyState != null && video.readyState < 2)) return [];
    await F.ready('live');
    const dets = await api.detectAllFaces(video, new api.TinyFaceDetectorOptions({ inputSize: 512, scoreThreshold: 0.45 })).withFaceLandmarks().withFaceDescriptors();
    const list = dets.filter((d) => Math.min(d.detection.box.width, d.detection.box.height) >= 40)
      .map((d) => { const m = F.match(d.descriptor); return { name: m && m.confident ? m.name : '', person: m && m.confident ? m.person : null, sure: m ? m.sure : 0, box: d.detection.box }; })
      .sort((a, b) => a.box.x - b.box.x);
    if (video === B.host.video) seen(list, video.videoWidth || video.width, video.videoHeight || video.height, 'identifyAll');
    return list;
  };
  // Two looks: a name counts only if both looks agree (fewer mistakes)
  F.whoIsHere = async (video) => {
    const a = await F.identifyAll(video);
    await B.sleep(250);
    const b = await F.identifyAll(video);
    const namesA = a.map((x) => x.name).filter(Boolean), namesB = b.map((x) => x.name).filter(Boolean);
    return (a.length >= b.length ? a : b).map((x) => (x.name && !(namesA.indexOf(x.name) >= 0 && namesB.indexOf(x.name) >= 0) ? Object.assign({}, x, { name: '', person: null }) : x));
  };
  // Look for up to `ms`: 'known' (2 looks agree), 'unknown' (a face, but no confident match twice), or 'none'.
  F.seeWho = async (video, ms) => {
    const end = B.now() + (ms || 1500);
    const votes = {}; let faceLooks = 0, unknownLooks = 0, lastMatch = null;
    while (B.now() < end) {
      let r;
      try { r = await F.identify(video); } catch (e) { B.log('face check failed: ' + e.message); break; }
      if (r.faces && !r.small) {
        faceLooks++;
        if (r.match && r.match.confident) {
          votes[r.match.name] = (votes[r.match.name] || 0) + 1; lastMatch = r.match;
          if (votes[r.match.name] >= 2) return { kind: 'known', person: r.match.person, sure: r.match.sure, box: r.box };
        } else unknownLooks++;
        if (unknownLooks >= 3 || (unknownLooks >= 2 && !Object.keys(votes).length)) return { kind: 'unknown', best: r.match };
      }
      await B.sleep(120);
    }
    if (faceLooks && !lastMatch) return { kind: 'unknown' };
    return { kind: faceLooks ? 'unknown' : 'none' };
  };

  /* ---------- recorded clips (played with one shared audio player) ---------- */
  let player = null;
  const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
  B.onUnlock(() => { if (!player) { player = new Audio(); player.setAttribute('playsinline', ''); } player.src = SILENT; const p = player.play(); if (p && p.catch) p.catch(() => {}); });
  F.clipFor = (kind, name) => {          // kind 'greet' (+ name), 'unknown', or 'line' (+ line id)
    const ids = Object.keys(clips).filter((id) => { const s = id.split('|'); return s[0] === kind && (kind === 'unknown' || s[1] === name); });
    return ids.length ? clips[B.pick(ids)] : null;
  };
  let clipEnd = null;                     // v14.8: STOP stops her clip at once too (STOP always wins)
  F.stopClip = () => { const e = clipEnd; clipEnd = null; if (player) { try { player.pause(); } catch (x) { /* ignore */ } } if (e) e(true); };
  B.on('stop-all', (e) => { if (B.personStop((e && e.reason) || '')) F.stopClip(); });
  F.playClip = (blob) => new Promise((resolve) => {
    if (!blob) return resolve(false);
    if (!player) { player = new Audio(); player.setAttribute('playsinline', ''); }
    const url = URL.createObjectURL(blob);
    let done = false;
    const end = (ok) => { if (done) return; done = true; if (clipEnd === end) clipEnd = null; URL.revokeObjectURL(url); B.emit('clip', false); resolve(ok); };
    clipEnd = end;
    player.onended = () => end(true); player.onerror = () => end(false);
    if (B.loud && B.loud.routeElement) B.loud.routeElement(player);   // v14.8 (R14): her clips get the loudness boost too
    player.src = url;
    B.emit('clip', true);
    const p = player.play();
    if (p && p.catch) p.catch(() => end(false));
    setTimeout(() => end(true), 15000);
  });

  /* ---------- tonight's names (people I don't know who told me their name; no face kept) ---------- */
  let tonight = B.store.get('tonight', { day: '', names: [] });
  const tonightNames = () => (tonight.day === B.dayStr(0) ? tonight.names : []);
  F.addTonight = (name) => { const list = tonightNames().filter((n) => n !== name); list.push(name); tonight = { day: B.dayStr(0), names: list.slice(-40) }; B.store.set('tonight', tonight); };
  F.tonight = tonightNames;
  B.promptPart(() => { const n = tonightNames(); return n.length ? 'People who told you their names tonight: ' + n.join(', ') + '.' : ''; }, 35);

  /* ---------- the greeting at the door ---------- */
  const greetedAt = {};             // name -> time (memory only)
  let askedUnknownAt = -1e9, expectNameUntil = 0;
  F.enabled = () => !!B.setting('faceGreet', true) && people.length > 0;     // only after she added faces
  // The robot page calls this when it notices someone (before its normal greeting). true = I greeted them.
  F.onSomeone = async (video) => {
    if (!F.enabled() || B.state.has('privateRoom')) return false;
    const v = video || B.host.video;
    if (!v) return false;
    let who;
    try { who = await F.seeWho(v, Number(B.setting('faceLookMs', 1500)) || 1500); }
    catch (e) { B.log('face greeting skipped: ' + e.message); return false; }
    if (who.kind === 'known') {
      const p = who.person;
      const every = (Number(B.setting('greetEveryMin', 15)) || 15) * 60000;
      if (B.now() - (greetedAt[p.name] || -1e12) < every) { if (B.eyes) B.eyes.mood('happy', 900); return true; }   // seen them recently: just a smile
      greetedAt[p.name] = B.now();
      if (B.lang) B.lang.setPerson(p);
      if (B.eyes) B.eyes.mood('love', 1300);
      B.emit('greet-known', { name: p.name, sure: who.sure });
      const clip = F.clipFor('greet', p.name);
      if (clip && await F.playClip(clip)) { B.emit('greeted', p.name); B.listenSoon(); return true; }
      const line = B.lang ? B.lang.greetLine(p).text : 'Hi ' + p.name + '!';
      await B.say(line, { mood: 'happy', listenAfter: true });
      B.emit('greeted', p.name);
      return true;
    }
    if (who.kind === 'unknown' && B.setting('askUnknown', true)) {
      if (B.now() - askedUnknownAt < (Number(B.setting('askUnknownMin', 2)) || 2) * 60000) return false;   // asked recently: the normal greeting
      askedUnknownAt = B.now();
      if (B.lang) B.lang.setPerson(null);
      if (B.eyes) B.eyes.mood('puzzled', 1400);
      const clip = F.clipFor('unknown');
      const lines = B.lang ? B.lang.unknownLines() : ["Hi! I'm Bujji. What's your name?"];   // v14.8c (TAMIL-CHECK fix 5)
      expectNameUntil = B.now() + 20000;
      B.emit('greet-unknown');
      if (clip && await F.playClip(clip)) B.listenSoon();
      else for (let i = 0; i < lines.length; i++) await B.say(lines[i], { listenAfter: i === lines.length - 1 });
      return true;
    }
    return false;
  };
  // Right after "What's your name?", the next short answer is their name. Only the name is kept, for tonight.
  B.intent({
    name: 'name for tonight', priority: 70,
    match: (n, raw) => (B.now() < expectNameUntil && n.split(' ').length <= 6 && B.lang ? (B.lang.nameFrom(raw) ? { name: B.lang.nameFrom(raw) } : null) : null),
    run: (a) => {
      expectNameUntil = 0;
      F.addTonight(a.name);
      if (B.lang) B.lang.setPerson({ name: a.name, lang: B.lang.heardLang() !== 'en' ? B.lang.heardLang() : B.setting('defaultLang', 'en') });
      if (B.eyes) B.eyes.mood('wiggle', 1200);
      return B.say(B.lang ? (B.lang.niceLine(a.name, B.lang.replyLang()) + ' ' + (B.lang.partyLine ? B.lang.partyLine() : '')).trim() : 'Nice to meet you, ' + a.name + '!', { listenAfter: true });
    }
  });
  // "Robot, who am I?" / "do you know me?"
  B.intent({
    name: 'who am I', priority: 40,
    match: (n) => /^(?:robot |robo )?(?:who am i|do you know me|do you remember me|whats my name|what is my name|do you know who i am)$/.test(n) || null,
    run: async () => {
      if (!people.length) return B.say("I don't know anyone's face yet.");
      const who = await F.seeWho(B.host.video, 1800);
      if (who.kind === 'known') { if (B.lang) B.lang.setPerson(who.person); if (B.eyes) B.eyes.mood('love', 1200); return B.say("You're " + who.person.name + "! I'm " + who.sure + ' percent sure.'); }
      if (who.kind === 'unknown') { if (B.eyes) B.eyes.mood('puzzled'); expectNameUntil = B.now() + 15000; return B.say("Hmm, I don't know you yet. What's your name?", { listenAfter: true }); }
      return B.say("I can't see a face. Please look at me!");
    }
  });

  /* ---------- settings: add faces from photos, test them, delete them ---------- */
  const LANG_OPTS = [['ta', 'Tamil'], ['te', 'Telugu'], ['en', 'English']];
  F.renderManager = (box) => {
    const ui = B.ui;
    const status = ui.hint('');
    status.style.minHeight = '4.2em';               // v14.8b: it fills a moment after the section opens: room kept, so nothing below jumps
    const showStatus = () => {
      const list = F.people();
      const guests = list.filter((p) => !F.isOwnerFace(p.name)), owner = list.find((p) => F.isOwnerFace(p.name));
      const exp = guests.length ? new Date(Math.min.apply(null, guests.map((p) => p.expiresAt || Infinity))) : null;
      status.textContent = list.length
        ? 'Faces saved on this phone: ' + list.length + (list.length === 1 ? ' person.' : ' people.') + (exp && isFinite(exp) ? ' I forget them by myself on ' + exp.toDateString() + '.' : '') +
          (owner ? ' ' + owner.name + ' (the owner) stays remembered.' : '')   // v14.8; v14.8b: no name list here (each person has a row below), so the line keeps one size and the rows' "Forget" buttons never move
        : 'No faces saved. Pick photos below (adults only, one face per photo).';
    };
    box.appendChild(ui.hint('Only on this phone. Photos are never saved: I keep a face fingerprint, the name and the language. Nothing is uploaded.'));
    box.appendChild(status);
    // Wave 1 (I5): adding or deleting faces changes who the owner is, so it is hers only (the same lock as owner mode)
    if (B.owner && B.owner.lockedView && B.owner.lockedView(box, 'the faces', () => { box.textContent = ''; F.renderManager(box); })) { F.load().then(showStatus); return; }
    box.appendChild(ui.check('Greet the people I know by name at the door', 'faceGreet', true));
    box.appendChild(ui.check('Ask "What\'s your name?" when I don\'t know someone (I keep only the name, for tonight)', 'askUnknown', true));   // v14.8c
    box.appendChild(ui.select('How sure before I say a name', 'faceSure', '75', [['65', 'A little sure (65%): more names, more mistakes'], ['75', 'Sure (75%)'], ['85', 'Very sure (85%): fewer mistakes']]));
    box.appendChild(ui.select('Forget guests\' faces by myself after (never the owner\'s)', 'faceDays', '14', [['3', '3 days'], ['7', '1 week'], ['14', '2 weeks'], ['30', '1 month']]));
    box.appendChild(ui.select('New people speak', 'newFaceLang', 'ta', LANG_OPTS));

    const pick = ui.el('input', { type: 'file', multiple: 'multiple', accept: 'image/*,audio/*,.txt,.json,text/plain', style: 'display:none' });
    const grid = ui.el('div', { cls: 'b-face-grid', style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-top:12px' });
    const actions = ui.el('div', { cls: 'row' });
    const progress = ui.hint('');
    box.appendChild(ui.row([ui.button('Add faces from photos', () => pick.click(), true), ui.button('Test faces', () => openTest(box))]));
    box.appendChild(progress); box.appendChild(grid); box.appendChild(actions);

    pick.addEventListener('change', async () => {
      const files = Array.from(pick.files || []);
      pick.value = '';
      if (!files.length) return;
      grid.textContent = ''; actions.textContent = '';
      const texts = files.filter((f) => /\.(txt|json)$/i.test(f.name) || f.type === 'text/plain');
      const audios = files.filter((f) => /^audio\//.test(f.type) || /\.(mp3|m4a|wav|aac|ogg)$/i.test(f.name));
      const images = files.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|webp)$/i.test(f.name));
      let extra = {};
      for (const t of texts) { try { extra = Object.assign(extra, F.parseSettings(await t.text())); } catch (e) { /* ignore */ } }
      const updated = await F.applySettings(extra);                 // people already saved get their language now
      if (!images.length) {
        if (audios.length) await F.saveClips(audios.map(clipRow));
        progress.textContent = (updated ? 'Updated the language of ' + updated + ' people. ' : 'No saved people matched the names in that file. ') + (audios.length ? 'Saved ' + audios.length + ' sound clips.' : '');
        showStatus(); listPeople();
        return;
      }
      progress.textContent = 'Getting my face tool ready (first time only, about 12 MB)...';
      try { await F.ready('enroll'); } catch (e) { progress.textContent = 'The face tool did not load: ' + e.message; return; }
      const cards = [];
      for (let i = 0; i < images.length; i++) {
        progress.textContent = 'Looking at photo ' + (i + 1) + ' of ' + images.length + '...';
        const f = images[i];
        let res;
        const url = URL.createObjectURL(f);
        try {
          const img = await new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = () => reject(new Error('cannot open this photo')); im.src = url; });
          res = await F.analyze(img, f.name);
        } catch (e) { res = { file: f.name, name: F.nameFromFile(f.name), ok: false, reason: e.message }; }
        URL.revokeObjectURL(url);
        const ex = extra[res.name] || {};
        res.lang = ex.lang || B.setting('newFaceLang', 'ta'); res.role = ex.role || 'guest';
        cards.push(res); grid.appendChild(card(res));
        await B.sleep(10);
      }
      const good = cards.filter((c) => c.ok).length;
      progress.textContent = good + ' of ' + images.length + ' photos are good. Check each face and name, then tap Save.' + (audios.length ? ' Also ' + audios.length + ' sound clips.' : '');
      actions.appendChild(ui.button('Save these faces', async () => {
        // privacy: the daughter is never in the face list (her helper name can't be saved as a face)
        const kidName = B.kid && B.kid.name ? B.kid.name().toLowerCase() : '';
        const skippedKid = kidName ? cards.filter((c) => c.use && c.name && c.name.toLowerCase() === kidName).length : 0;
        const use = cards.filter((c) => c.use && c.desc && c.name && !(kidName && c.name.toLowerCase() === kidName));
        if (skippedKid) progress.textContent = 'Skipped ' + skippedKid + ' photo(s) named like your daughter: she is never in my face list.';
        const byName = {};
        const days = Number(B.setting('faceDays', '14')) || 14;
        use.forEach((c) => {
          const p = byName[c.name] || (byName[c.name] = { name: c.name, lang: c.lang, role: c.role, descs: [], expiresAt: Date.now() + days * 86400000 });
          p.descs.push(c.desc);
        });
        // keep fingerprints already saved for the same person
        Object.values(byName).forEach((p) => { const old = people.find((x) => x.name === p.name); if (old) p.descs = old.descs.concat(p.descs).slice(-4); });
        await F.savePeople(Object.values(byName));
        await F.saveClips(audios.map(clipRow));
        grid.textContent = ''; actions.textContent = '';
        cards.length = 0;                                   // the photos and crops are gone now
        progress.textContent = (skippedKid ? 'Skipped ' + skippedKid + ' photo(s) named like your daughter. ' : '') + 'Saved ' + Object.keys(byName).length + ' people. You can delete the photos from this phone now. Tap "Test faces" to check each person.';
        showStatus(); listPeople();
      }, true));
      actions.appendChild(ui.button('Cancel', () => { grid.textContent = ''; actions.textContent = ''; cards.length = 0; progress.textContent = 'Nothing saved.'; }));
    });
    function card(c) {
      c.use = !!c.ok;
      const el = ui.el('div', { style: 'background:#0a1224;border:1px solid #26355a;border-radius:12px;padding:8px;text-align:center' });
      if (c.crop) { c.crop.style.cssText = 'width:120px;height:120px;border-radius:10px;display:block;margin:0 auto 6px'; el.appendChild(c.crop); }
      else el.appendChild(ui.el('div', { style: 'height:120px;line-height:120px;color:#9db3c8', text: 'no face' }));
      const name = ui.el('input', { type: 'text', style: 'width:100%;font-size:16px' }); name.value = c.name;
      name.addEventListener('change', () => { c.name = F.nameFromFile(name.value + '.x'); name.value = c.name; });
      const lang = ui.el('select', { style: 'width:100%;margin-top:4px' }); LANG_OPTS.forEach((o) => lang.appendChild(ui.el('option', { value: o[0], text: o[1] }))); lang.value = c.lang;
      lang.addEventListener('change', () => { c.lang = lang.value; });
      const st = ui.el('div', { cls: 'hint', text: c.ok ? 'Good face' + (c.warn ? ' (' + c.warn + ')' : '') : 'Skipped: ' + c.reason });
      const use = ui.el('input', { type: 'checkbox' }); use.checked = c.use; if (!c.desc) use.disabled = true;
      use.addEventListener('change', () => { c.use = use.checked; });
      el.appendChild(name); el.appendChild(lang); el.appendChild(st);
      el.appendChild(ui.el('label', { cls: 'check', style: 'justify-content:center' }, [use, ' use this one']));
      return el;
    }
    const plist = ui.el('div');
    function listPeople() {
      plist.textContent = '';
      people.forEach((p) => {
        const lang = ui.el('select'); LANG_OPTS.forEach((o) => lang.appendChild(ui.el('option', { value: o[0], text: o[1] }))); lang.value = p.lang;
        lang.addEventListener('change', () => F.setLang(p.name, lang.value).then(showStatus));
        plist.appendChild(ui.row([ui.el('b', { text: p.name + ' (' + p.descs.length + ' photo' + (p.descs.length > 1 ? 's' : '') + ')', style: 'min-width:9em' }), lang,
          ui.confirmButton('Forget', 'Tap again to forget ' + p.name, () => F.forget(p.name).then(() => { showStatus(); listPeople(); }))]));
      });
    }
    box.appendChild(plist);
    box.appendChild(ui.row([ui.confirmButton('Delete all faces', 'Tap again: delete ALL faces', () => F.deleteAll().then(() => { showStatus(); listPeople(); progress.textContent = 'All faces are deleted from this phone. (Your voice clips are kept: delete them below.)'; })),
      ui.confirmButton('Delete all voice clips', 'Tap again: delete ALL voice clips', () => F.deleteClips().then(() => { progress.textContent = 'All voice clips are deleted from this phone. My own voice says every line now.'; }))]));
    box.appendChild(ui.hint('Voice clips saved on this phone: ' + F.clipCount() + '. They stay when faces are deleted.'));
    F.load().then(() => { showStatus(); listPeople(); });
  };

  // Per-person test: "Look at the camera... I think you're (name), 82% sure"
  let testing = null;
  function openTest(box) {
    if (testing) { testing.stop(); return; }
    const ui = B.ui;
    const panel = ui.el('div', { style: 'margin-top:12px;padding:10px;border:1px solid #6ff3ff;border-radius:12px' });
    const out = ui.el('div', { style: 'font-size:22px;font-weight:700;margin:6px 0', text: 'Look at the camera...' });
    const detail = ui.hint('');
    const speak = ui.el('input', { type: 'checkbox' }); speak.checked = true;
    panel.appendChild(out); panel.appendChild(detail);
    panel.appendChild(ui.el('label', { cls: 'check' }, [speak, ' Say it out loud']));
    let alive = true, lastName = '';
    const stop = () => { alive = false; panel.remove(); testing = null; };
    panel.appendChild(ui.button('Stop testing', stop));
    box.appendChild(panel);
    testing = { stop: stop };
    (async () => {
      try { await F.ready('live'); } catch (e) { out.textContent = 'The face tool did not load: ' + e.message; return; }
      while (alive) {
        let r = null;
        try { r = await F.identify(B.host.video); } catch (e) { out.textContent = 'Camera not ready.'; }
        if (r) {
          if (!r.faces) { out.textContent = 'Look at the camera...'; detail.textContent = ''; }
          else if (r.small) { out.textContent = 'Come a little closer...'; }
          else if (r.match) {
            const m = r.match;
            out.textContent = m.confident ? "I think you're " + m.name + ', ' + m.sure + '% sure' : "I don't know you yet (closest: " + m.name + ', ' + m.sure + '%)';
            detail.textContent = 'distance ' + m.dist + ', gap to the next person ' + m.margin + (Math.abs(r.yaw) > 0.3 ? ' (turn to face me)' : '');
            const said = m.confident ? m.name : '?';
            if (speak.checked && said !== lastName) { lastName = said; B.say(m.confident ? "I think you're " + m.name + ', ' + m.sure + ' percent sure.' : "I don't know you yet."); }
          } else out.textContent = 'No faces saved yet.';
        }
        await B.sleep(700);
      }
    })();
  }
  B.settingsSection('Faces at the door', (outer) => { const box = B.ui.el('div'); outer.appendChild(box); F.renderManager(box); }, 40);   // v14.10: unlocking redraws only this box, so the title stays
  F.load();
})();
