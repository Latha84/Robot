/*
  Max's CAR CAMERA (merged in v14.8 from roles-lab/carcam; R18, her words: "phone in my hand and yet operate the car,
  using the car's camera to see people and everything"): seeing through the car's own camera when the phone is NOT on
  the car (in her hand or on the kitchen counter).
  - v14.8 (R18): her setting "My phone is: in my hand or on the counter / on the car / find out by itself", and her
    words "Max, I'm holding you" / "Max, you're on the car". With the phone NOT on the car, car pictures also go to the
    face tool, for the ADULT guests she added only (CC.peopleFrame: the mingle visits and the errands looking for a
    person). Never in her daughter's room (no picture at all), never a child (her daughter's name and faces I don't know
    are never named), and NEVER the owner check: who gives me orders is decided only by the phone's own camera (where
    my microphone is) or her voice (R17). A car picture is one canvas, overwritten; nothing is kept.
  - Picks the camera by itself: the phone camera when the phone rides on the car (or for "what am I holding?"), the
    car's camera otherwise. If neither can help, it says so plainly.
  - v14.8b (her setup: the phone lies FLAT on top of the car, screen up, so its camera sees only the ceiling): a fourth
    choice "On the car, lying flat (screen up)", and her words "Max, you're lying flat on the car" (hers only). Then the
    car's camera does everything it does with the phone off the car (what do you see, find, follow me, low things, her
    adult guests' faces for mingle and errands), I drive as on the car, and my ears ride with the car. The owner check
    is her voice (owner.js), never a car picture; her daughter's room and name rules stay exactly the same.
  - Feeds the seeing skills that already exist (vision.js), with the same on-phone person finder:
      "what do you see" -> ONE car picture to Claude, only when asked (the same rule, cap and flash as today);
      "find the ..."     -> one car picture per look, turning between looks (as today);
      "follow me / come here / look at me" -> the person finder on car pictures; slower, then stopped, when pictures
                            come late; the car stops if the car camera stops;
      low things ahead  -> a HINT that slows or stops forward moves (never allows one): socks, cables, chair legs
                            that the narrow distance sensor can miss. The car's own 20 cm stop and floor-edge guard
                            stay exactly as they are.
  - Privacy: the car camera is off unless one of those skills needs it; always off in her room (and near a private
    zone on the house map); no picture is ever saved; no face recognition on car pictures (they never reach the face
    tools, except v14.8's adult-guest faces above); pictures to Claude only when asked, one at a time. Pictures cross the relay sealed by the car; the relay
    never keeps them.
  Loads after vision.js and owner.js (the page: right after the last brain script), with carcam-core.js before it.
*/
(function () {
  'use strict';
  const B = window.Brain, K = window.CarcamCore;
  if (!B || B.carcam || !K || !B.vision) return;
  const V = B.vision;
  const CC = B.carcam = {};
  const subtle = (window.crypto && window.crypto.subtle) || null;
  const seeCap = B.cap('vision', 60);                      // the SAME daily picture cap as vision.js (one shared count)
  const now = () => B.now();
  const log = (m) => B.log('car camera: ' + m);

  /* ---------- lines (ids for her approval list and her own recorded clips: NEW-LINES.md) ---------- */
  const L = {
    none: B.lineSet('carcam-none', ["My phone isn't on the car, and my car's camera isn't working right now, so I can't see from here."]),
    nopic: B.lineSet('carcam-nopic', ["My car's camera didn't send me a picture. Let's try again in a moment!"]),
    follow: B.lineSet('carcam-follow', ["Okay, I'll follow you! I'm watching through my car's camera. Say stop when you want me to stop."]),
    come: B.lineSet('carcam-come', ['Coming! I am looking through my car\'s camera.']),
    face: B.lineSet('carcam-face', ['Where are you? I am looking through my car\'s camera.']),
    lagSlow: B.lineSet('carcam-lag-slow', ["My car's camera is a bit slow, so I'm going slowly."]),
    lagStop: B.lineSet('carcam-lag-stop', ["I can't see well right now, so I stopped."]),
    lost: B.lineSet('carcam-lost', ["My car's camera stopped, so I stopped too."]),
    low: B.lineSet('carcam-low', ['Something low is in my way.', 'Careful, there is something on the floor in front of me.']),
    dark: B.lineSet('carcam-dark', ["It's too dark for my car's camera to see the floor. My distance sensor still watches."]),
    usingCar: B.lineSet('carcam-which-car', ["I'm using my car's camera, because my phone isn't on the car."]),
    usingCarFlat: B.lineSet('carcam-which-car-flat', ["I'm using my car's camera, because my phone is lying flat on the car."]),   // v14.8b
    flatNone: B.lineSet('carcam-flat-none', ["I'm lying flat, so my phone camera only sees the ceiling, and my car's camera isn't working right now."]),   // v14.8b
    spotFlat: B.lineSet('carcam-spot-flat', ["Okay, I'm lying flat on the car. I'll see through the car's camera, and I know you by your voice."]),      // v14.8b
    spotFlatNoVoice: B.lineSet('carcam-spot-flat-novoice', ["Okay, I'm lying flat on the car. I can't see your face from here, so please teach me your voice in my settings."]),   // v14.8b
    usingPhone: B.lineSet('carcam-which-phone', ["I'm using my phone's camera, because my phone is on the car."]),
    spotCar: B.lineSet('carcam-spot-car', ["Okay, my phone is on the car. I'll use the phone's camera."]),
    spotHand: B.lineSet('carcam-spot-hand', ["Okay, my phone is not on the car. I'll see through the car's camera, and I hear you through the phone."]),
    lock: B.lineSet('carcam-seal', ["My car's camera and I don't have the same car key. Please check the car key in my settings."])
  };
  const PRIVATE_NO = ['No pictures in here! This room is private.', 'My camera is resting in this room. Privacy first!'];   // vision.js's own lines
  const say = (set, o) => { const l = set.pick(); return B.sayLine(l.id, l.text, o); };
  const saidAt = {};
  const sayOnce = (name, ms, o) => { const t = now(); if (t - (saidAt[name] || -1e12) < ms) return Promise.resolve(); saidAt[name] = t; return say(L[name], o); };

  /* ---------- settings (hers only: the settings section is locked like owner mode) ---------- */
  const use = () => !!B.setting('carCamUse', true);
  const watchOn = () => !!B.setting('carCamWatch', true);
  const geomNow = () => ({ heightCm: Number(B.setting('carCamHeight', K.GEOM.heightCm)) || K.GEOM.heightCm, tiltDeg: Number(B.setting('carCamTilt', K.GEOM.tiltDeg)), hfovDeg: K.GEOM.hfovDeg, vfovDeg: K.GEOM.vfovDeg, halfWidthCm: K.GEOM.halfWidthCm, maxCm: K.GEOM.maxCm });

  /* ---------- privacy: her room, a helper visit, or near a private zone on the house map (wave 1) ---------- */
  const nearPrivateZone = () => {
    try {
      const HM = B.housemap, PO = B.pose, W = B.w1 || window.W1core;
      if (!HM || !PO || !W || !W.privateNear || !PO.frame || !PO.frame()) return false;
      const p = PO.get();
      return !!W.privateNear(HM.map(), p.x, p.y, (Number(PO.fuzz()) || 0) + 50);
    } catch (e) { return false; }
  };
  const privateNow = CC.privateNow = () => B.state.has('privateRoom') || !!(B.kid && B.kid.visiting && B.kid.visiting()) || nearPrivateZone();

  /* ---------- v14.8 (R18): faces on car pictures, for her ADULT guests only ---------- */
  // the phone is not (known to be) on the car: the car's camera is my eyes for people (and my ears stay with the phone)
  CC.phoneAway = () => CC.mount().where === 'off';
  // v14.8b: the phone lies flat on the car (screen up): it is ON the car (my ears and voice ride with it), but its camera
  // sees only the ceiling, so the car's camera is my eyes, exactly as with the phone off the car
  CC.flat = () => !!CC.mount().flat;
  CC.carEyes = () => { const m = CC.mount(); return use() && !privateNow() && (m.where !== 'car' || !!m.flat) && CC.possible().ok; };
  // one fresh car picture for the face tool (a copy; drop it with CC.dropFrame when done). null = no car eyes now.
  CC.peopleFrame = async (q) => {
    if (!CC.carEyes()) return null;
    try { const pic = await CC.snap(q || 'mid', 6000); return privateNow() ? (CC.dropFrame(pic), null) : pic; } catch (e) { return null; }
  };
  CC.dropFrame = (pic) => { try { if (pic) { pic.width = 1; pic.height = 1; } } catch (e) { /* ignore */ } };
  // the faces in a car picture: only the adults she added (her daughter's name is never given; unknown faces stay unnamed)
  CC.facesIn = async (pic) => {
    if (!pic || privateNow() || !B.faces || !B.faces.identifyAll) return [];
    let list = [];
    try { list = (await B.faces.identifyAll(pic)) || []; } catch (e) { list = []; }
    const kid = B.kid && B.kid.name ? B.norm(B.kid.name() || '') : '';
    return list.map((f) => (f && f.name && kid && B.norm(f.name) === kid ? Object.assign({}, f, { name: '', person: null }) : f));
  };

  /* ---------- the car's camera link (wss://<relay>/phonecam) ---------- */
  let caps = {}, carLocked = false;
  const link = { ws: null, state: 'off', why: '', trip: 150, pingAt: 0, idleTimer: null, peer: { car: false, carcam: false }, sealFails: 0 };
  const wantToks = new Set();
  const gate = K.frameGate();
  let keys = null, keysFor = '';
  const camAddress = (raw) => {
    let u = String(raw || '').trim();
    if (!u) return '';
    if (/^https:\/\//i.test(u)) u = 'wss://' + u.slice(8); else if (/^http:\/\//i.test(u)) u = 'ws://' + u.slice(7); else if (!/^wss?:\/\//i.test(u)) u = 'wss://' + u;
    try { const url = new URL(u); return url.protocol + '//' + url.host + url.pathname.replace(/\/+$/, '').replace(/\/(car|phone|phonecam|carcam)$/, '') + '/phonecam'; } catch (e) { return ''; }
  };
  // where the relay is and the car key: from the page if it offers it (merge note P-1), else the page's own saved settings
  CC.linkInfo = () => {
    const car = B.host.car || window.RobotCar;
    if (car && typeof car.camLink === 'function') { try { const x = car.camLink(); if (x && x.url) return { url: camAddress(x.url), key: K.canonical(x.key) }; } catch (e) { /* fall back */ } }
    let relay = '', key = '';
    try { relay = (JSON.parse(localStorage.getItem('lathaRobot.settings.v1') || '{}') || {}).carRelay || ''; } catch (e) { relay = ''; }
    try { key = localStorage.getItem('lathaRobot.carKey') || ''; } catch (e) { key = ''; }
    return { url: camAddress(relay), key: K.canonical(key) };
  };
  CC.possible = () => {                                  // could the car camera work right now?
    if (!subtle) return { ok: false, why: 'this browser has no sealing tools' };
    if (!B.car.available()) return { ok: false, why: 'no car' };
    if (!caps.carcam) return { ok: false, why: 'car program without the camera link' };
    if (carLocked) return { ok: false, why: 'privacy lock' };
    const li = CC.linkInfo();
    if (!CC.linkOverride && (!li.url || li.key.length < 16)) return { ok: false, why: 'no relay address or car key' };
    if (/^ws:\/\//.test(li.url) && location.protocol === 'https:') return { ok: false, why: 'the relay address must start with wss://' };
    if (link.state === 'sealbad') return { ok: false, why: 'the car key does not match' };
    return { ok: true, why: '' };
  };
  CC.linkOverride = null;                                  // tests only: { open() -> Promise<bool>, send(obj) }
  function openLink() {
    if (CC.linkOverride) return Promise.resolve(CC.linkOverride.open());
    if (link.ws && link.ws.readyState === 1) return Promise.resolve(true);
    if (link.opening) return link.opening;
    const li = CC.linkInfo();
    if (!li.url || li.key.length < 16) return Promise.resolve(false);
    if (keysFor !== li.key) { keys = K.keyCache(subtle, li.key); keysFor = li.key; }
    link.opening = new Promise((resolve) => {
      let ws;
      try { ws = new WebSocket(li.url, ['robot1', li.key]); } catch (e) { link.opening = null; resolve(false); return; }
      ws.binaryType = 'arraybuffer';
      link.ws = ws; link.state = 'connecting';
      const giveUp = setTimeout(() => { if (ws.readyState !== 1) { try { ws.close(); } catch (e) { /* ignore */ } link.opening = null; resolve(false); } }, 7000);
      ws.onopen = () => { clearTimeout(giveUp); link.state = 'open'; link.opening = null; link.sealFails = 0; ping(); resolve(true); };
      ws.onmessage = (e) => { if (link.ws !== ws) return; if (typeof e.data === 'string') onText(e.data); else onFrame(e.data); };
      ws.onclose = (e) => {
        clearTimeout(giveUp);
        if (link.ws !== ws) return;
        link.ws = null; link.state = e.code === 4401 ? 'badkey' : 'off'; link.opening = null;
        wantToks.clear();
        if (job && job.usesCar) job.linkLost = true;
        resolve(false);
      };
      ws.onerror = () => { /* the close event follows */ };
    });
    return link.opening;
  }
  function send(obj) { if (CC.linkOverride) return CC.linkOverride.send(obj) !== false; if (link.ws && link.ws.readyState === 1) { try { link.ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; } } return false; }
  function ping() { if (link.ws && link.ws.readyState === 1) { link.pingAt = now(); try { link.ws.send('ping'); } catch (e) { /* ignore */ } } }
  setInterval(() => {
    if (!link.ws) return;
    if (link.ws.readyState === 1) ping();
    // nothing wanted for 20 s: close the link (the car closes its own side after 30 s, and its camera after 8 s)
    if (!job && !watch.until && !snapWait.size && now() - lastNeedAt > 20000) { try { link.ws.close(1000, 'idle'); } catch (e) { /* ignore */ } }
  }, 5000);
  let lastNeedAt = 0;
  const need = () => { lastNeedAt = now(); };
  function onText(data) {
    if (data === 'pong') { if (link.pingAt) link.trip = Math.max(20, Math.min(2000, link.trip * 0.6 + (now() - link.pingAt) * 2 * 0.4)); return; }
    let m; try { m = JSON.parse(data); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'peer') link.peer = { car: !!m.car, carcam: !!m.carcam };
    if (m.t === 'error') { link.lastError = m.why; log('the relay says: ' + m.why); }
    if (m.t === 'camst') {
      if (typeof m.lock === 'boolean') carLocked = m.lock;
      last.st = m;
      if (m.st === 'refused' || m.st === 'error') { log('the car says ' + m.st + (m.why ? ': ' + m.why : '')); if (m.tok && snapWait.has(m.tok)) { snapWait.get(m.tok).fail(m.why || m.st); } if (job && job.tok === m.tok && m.st === 'refused') job.refused = m.why || 'refused'; }
    }
  }

  /* ---------- pictures: open the seal, check it is ours and new, draw it (nothing is kept) ---------- */
  const canvas = document.createElement('canvas');        // the newest car picture: one canvas, overwritten each time
  canvas.width = 320; canvas.height = 240;
  const small = document.createElement('canvas'); small.width = 80; small.height = 60;
  const last = { at: 0, seq: 0, meta: null, obst: null, obstAt: 0, obstPrev: null, frames: 0, st: null, ageAtArrival: 0 };
  const floor = K.FloorWatch(geomNow());
  B.on('setting', (e) => { if (e && /^carCam(Tilt|Height)$/.test(e.name)) floor.setGeom(geomNow()); });
  const snapWait = new Map();                              // tok -> { resolve, fail }
  let busyDecoding = false, pending = null;
  async function onFrame(buf) {
    if (privateNow()) return;                              // her room: dropped unopened
    if (busyDecoding) { pending = buf; return; }           // only the newest waiting picture is kept in hand
    busyDecoding = true;
    try {
      let u8 = new Uint8Array(buf), meta;
      try { meta = K.parseHeader(u8); } catch (e) { return; }
      if (!wantToks.has(meta.tok)) return;
      let opened;
      try { opened = await K.openFrame(subtle, keys, u8); }
      catch (e) { if (++link.sealFails >= 3) { link.state = 'sealbad'; log('pictures do not open: the car key does not match'); if (job) job.sealBad = true; } return; }
      link.sealFails = 0;
      if (!gate.ok(opened.meta, wantToks) || privateNow()) return;
      const jpeg = opened.jpeg;
      opened = null; u8 = null;
      await accept(meta, () => draw(jpeg, meta));          // the picture bytes are dropped after this
    } finally {
      busyDecoding = false;
      if (pending) { const p = pending; pending = null; onFrame(p); }
    }
  }
  // a picture that passed the seal and the gate: draw it, note it, acknowledge it, hand it to whoever waits for it
  async function accept(meta, drawIt) {
    if (!wantToks.has(meta.tok) || privateNow()) return;
    await drawIt();
    const age = K.frameAge(K.phoneMs(), meta);               // how old it was on arrival, at most (null: no echo yet)
    last.at = now(); last.seq++; last.meta = meta; last.frames++; last.ageAtArrival = age == null ? link.trip : age;
    if (stream.tok === meta.tok) send({ c: 'camack', tok: meta.tok, n: meta.seq, pt: K.phoneMs() });   // one more may come (and the request goes on)
    if (snapWait.has(meta.tok)) { const w = snapWait.get(meta.tok); snapWait.delete(meta.tok); wantToks.delete(meta.tok); w.resolve(copyOf(canvas)); }
    if (job || watch.until) lookAtFloor(meta);
  }
  // tests only: a picture (a canvas or an image) as if it had just come from the car and opened (the same path after)
  let testSeq = 0;
  CC.deliver = (src, meta) => {
    meta = Object.assign({ saltHex: 'test', seq: ++testSeq, head: 90, w: src.width, h: src.height }, meta || {});
    if (!gate.ok(meta, wantToks)) return Promise.resolve(false);
    return accept(meta, () => drawSource(src, src.width, src.height)).then(() => true);
  };
  CC.wanted = () => Array.from(wantToks);                  // tests: the tokens this phone waits for
  async function draw(jpeg, meta) {
    const blob = new Blob([jpeg], { type: 'image/jpeg' });
    let src = null, url = null;
    try { if (window.createImageBitmap) src = await createImageBitmap(blob); } catch (e) { src = null; }
    if (!src) {                                            // older Safari: an <img> from a blob address, freed at once
      url = URL.createObjectURL(blob);
      src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('picture')); im.src = url; });
    }
    try { drawSource(src, src.width || meta.w, src.height || meta.h); }
    finally { if (src && src.close) src.close(); if (url) URL.revokeObjectURL(url); }
  }
  function drawSource(src, w, h) {
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const x = canvas.getContext('2d'), f = String(B.setting('carCamFlip', 'none'));
    x.save();
    if (f === 'flip' || f === 'both') { x.translate(0, h); x.scale(1, -1); }     // the camera is mounted upside down
    if (f === 'mirror' || f === 'both') { x.translate(w, 0); x.scale(-1, 1); }   // ...or mirrored
    x.drawImage(src, 0, 0, w, h);
    x.restore();
  }
  const copyOf = (c) => { const d = document.createElement('canvas'); d.width = c.width; d.height = c.height; d.getContext('2d').drawImage(c, 0, 0); return d; };
  const blank = () => { try { canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height); } catch (e) { /* ignore */ } last.at = 0; last.obst = null; };
  CC.frame = () => (last.at ? canvas : null);              // tests and the owner's "show me" button only

  // the floor right in front: a small copy, a few numbers out, nothing kept
  function lookAtFloor(meta) {
    try {
      const x = small.getContext('2d', { willReadFrequently: true });
      x.drawImage(canvas, 0, 0, 80, 60);
      const st = B.car.status() || {};
      const r = floor.look(x.getImageData(0, 0, 80, 60), meta.head || 0, st.dist != null && st.dist > 0 ? st.dist : null);
      last.obstPrev = last.obst; last.obst = r; last.obstAt = now();
      if (r.usable === false && r.why === 'too dark' && (job || watch.until)) sayOnce('dark', 5 * 60000);
    } catch (e) { last.obst = null; }
  }
  // the hint to use now: fresh (0.6 s), the head looking ahead, and a stop only if two pictures in a row agree
  CC.obstacle = () => {
    const o = last.obst;
    if (!o || !o.usable || now() - last.obstAt > 600) return null;
    const p = last.obstPrev;
    return { nearCm: o.nearCm, slow: !!o.slow, block: !!(o.block && p && p.usable && p.block) };
  };

  /* ---------- asking the car for pictures ---------- */
  const stream = { tok: null, fps: 0, q: '' };
  const rand = (b) => crypto.getRandomValues(b);
  CC.stream = async (fps, q) => {
    need();
    if (privateNow()) return null;
    if (!(await openLink())) return null;
    if (!stream.tok) { stream.tok = K.newTok(rand); wantToks.add(stream.tok); }
    if (stream.fps !== fps || stream.q !== q || !stream.sentAt || now() - stream.sentAt > 2000) {
      stream.fps = fps; stream.q = q; stream.sentAt = now();
      send({ c: 'cam', on: true, tok: stream.tok, fps: fps, q: q, ms: 3000, pt: K.phoneMs() });
    }
    return stream.tok;
  };
  CC.streamStop = () => {
    if (!stream.tok) return;
    const tok = stream.tok;
    send({ c: 'cam', on: false, tok: tok });
    stream.tok = null; stream.fps = 0; stream.q = ''; stream.sentAt = 0;
    setTimeout(() => wantToks.delete(tok), 800);
  };
  // one picture (a copy of it: the caller drops it when done)
  CC.snap = (q, waitMs) => new Promise(async (resolve, reject) => {
    need();
    if (privateNow()) { reject(new Error('private')); return; }
    if (!(await openLink())) { reject(new Error('no link')); return; }
    const tok = K.newTok(rand);
    wantToks.add(tok);
    const timer = setTimeout(() => { if (snapWait.has(tok)) { snapWait.delete(tok); wantToks.delete(tok); reject(new Error('no picture')); } }, waitMs || 9000);
    snapWait.set(tok, { resolve: (c) => { clearTimeout(timer); resolve(c); }, fail: (why) => { clearTimeout(timer); snapWait.delete(tok); wantToks.delete(tok); reject(new Error(why)); } });
    if (!send({ c: 'snap', tok: tok, q: q || 'hi' })) { snapWait.get(tok).fail('no link'); }
  });
  // the privacy lock on the car (kept in the car's memory): on in her room, off again after
  function sendLock(on) {
    need();
    openLink().then((ok) => { if (ok) send({ c: 'cam', priv: !!on }); });
  }

  /* ---------- where is the phone? ---------- */
  const judge = K.MountJudge();
  const applySpot = () => judge.setSpot(String(B.setting('phoneSpot', 'auto')));
  applySpot();
  B.on('setting', (e) => { if (e && (e.name === 'phoneSpot' || e.name === '*')) applySpot(); });
  let lastMount = 'unknown';
  CC.mount = () => {
    const d = judge.decide(now());
    const mk = d.where + (d.flat ? '-flat' : '');           // v14.8b: "on the car" and "lying flat on the car" are two states
    if (mk !== lastMount) { lastMount = mk; log('the phone is ' + (d.where === 'car' ? (d.flat ? 'ON the car, lying flat (screen up)' : 'ON the car') : d.where === 'off' ? 'OFF the car' : 'somewhere not known') + ' (' + d.why + ')'); B.emit('carcam-mount', d); }
    return d;
  };
  // the sensors.js patch (P3) asks this: true only when it is SURE the phone is off the car (then the phone's own
  // motion says nothing about the car, so "Put me down!" and the lift stop are left to the car's floor sensors)
  CC.offCarSure = () => { const d = CC.mount(); return d.where === 'off' && d.strong; };
  CC.judge = judge;                                        // tests
  CC.motion = (rotDegS, lin, t) => judge.motion(t == null ? now() : t, rotDegS, lin);
  window.addEventListener('devicemotion', (e) => {
    const r = e.rotationRate, a = e.acceleration;
    const rot = r ? Math.hypot(r.alpha || 0, r.beta || 0, r.gamma || 0) : 0;
    const lin = a && a.x != null ? Math.hypot(a.x || 0, a.y || 0, a.z || 0) : 0;
    judge.motion(now(), rot, lin);
  });
  // spins: a turn or a spin move the car runs (from any source) -> did the phone turn with it?
  const spinDeg = (c) => {
    const per90 = Number((caps && caps.spin90) || (B.sensors && B.sensors.caps && B.sensors.caps.spin90) || 500) || 500;
    if (c.c === 'turn') return Math.abs(Number(c.deg) || 0);
    if (c.c === 'move' && (c.dir === 'l' || c.dir === 'r')) return Math.round((Number(c.ms) || 0) / per90 * 90 * Math.min(1.5, (Number(c.speed) || 50) / 50));
    return 0;
  };
  let spinRun = null;
  const onSend = (c) => {
    if (!c || typeof c.c !== 'string') return;
    if (c.c === 'stop') { if (spinRun) endSpin(); return; }
    const deg = spinDeg(c);
    if (spinRun) endSpin();
    if (c.c === 'move' || c.c === 'seq' || c.c === 'turn' || c.c === 'mode') judge.carMoved(now());
    if (deg >= 40) {
      const ms = c.c === 'turn' ? deg / 90 * (Number((caps && caps.spin90) || 500) || 500) : Number(c.ms) || 300;
      spinRun = { t0: now(), deg: deg, timer: setTimeout(endSpin, ms + 250) };
    }
    if (c.c === 'move' && c.dir === 'f') watchKick();
    if (c.c === 'seq' && (c.steps || []).some((s) => s.dir === 'f')) watchKick();
  };
  function endSpin() { if (!spinRun) return; const s = spinRun; spinRun = null; clearTimeout(s.timer); const r = judge.spin(s.t0, now(), s.deg); if (r) log('spin check: the phone turned ' + r.deg + ' of ' + s.deg + ' degrees'); CC.mount(); }
  B.on('car-send', (e) => onSend(e && e.cmd));
  B.on('car', (e) => {
    if (!e) return;
    if (e.t === 'send' && e.source !== 'brain') onSend(e.cmd);
    if (e.t === 'hello') { caps = e.caps || {}; if (privateNow()) sendLock(true); }
    if (e.t === 'status') { judge.car(now(), { moving: e.moving || null, lifted: e.lifted }); if (typeof e.camLock === 'boolean') carLocked = e.camLock; else if (e.camLock === undefined && caps.carcam) carLocked = false; }
    if (e.t === 'done' && spinRun) endSpin();
  });

  /* ---------- which camera for which skill ---------- */
  const SHOW = /\b(?:what am i holding|what is this|whats this|look at this)\b/;
  // kind: 'look' (what do you see), 'show' (what am I holding: shown to my face), 'drive' (follow, come, face, find)
  CC.source = (kind) => {
    if (privateNow()) return { use: 'none', why: 'private' };
    if (!use() || kind === 'show') return { use: 'phone', why: kind === 'show' ? 'shown to my face' : 'her setting' };
    const m = CC.mount();
    if (m.flat) { const pf = CC.possible(); return pf.ok ? { use: 'car', why: 'the phone lies flat on the car' } : { use: 'none', why: 'flat: ' + pf.why }; }   // v14.8b: the phone camera only sees the ceiling
    if (m.where === 'car') return { use: 'phone', why: 'the phone is on the car' };
    const p = CC.possible();
    if (p.ok) return { use: 'car', why: m.where === 'off' ? 'the phone is not on the car' : 'the car camera always looks where the car goes' };
    if (m.where === 'off') return { use: 'none', why: p.why };
    return { use: 'phone', why: 'the car camera is not available (' + p.why + ')' };
  };
  const sayNone = (s) => (s.why === 'private' ? B.say(B.vary('privateNo', PRIVATE_NO)) : /^flat: /.test(s.why) ? say(L.flatNone) : say(L.none));   // v14.8b: the flat words

  /* ---------- "what do you see?" with the car camera: ONE picture, only when asked ---------- */
  // (vision.js's own words for Claude, plus one sentence saying where the camera is)
  const EYES_SYS = 'You are the eyes of a friendly family robot. You get one photo from the robot\'s camera. ' +
    'Answer in one or two short, simple spoken sentences, with no lists or symbols. Keep it kind and family-friendly. ' +
    'Never identify a person or guess anyone\'s name, age or anything personal: just say "a person" or "someone" and what they are doing or wearing.';
  CC.EYES_SYS = EYES_SYS + ' This photo comes from the small camera on the robot car, low down near the floor, looking where the car is pointing.';
  const img = (shot) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: shot.b64 } });
  const langHint = () => { try { const r = B.lang.replyLang(); return r === 'en' ? '' : 'Answer in ' + B.lang.LANGS[r].name + (B.lang.hasVoice(r) ? ' script.' : ' written in English letters.'); } catch (e) { return ''; } };
  CC.describe = async (question) => {
    if (privateNow()) return B.say(B.vary('privateNo', PRIVATE_NO));
    const key = B.talk && B.talk.key();
    if (!key) return B.say('I need my thinking key to see. Please add it in my settings.');
    if (!seeCap.ok()) return B.say('My eyes are tired for today. Ask me again tomorrow!');
    if (B.eyes) B.eyes.state('thinking');
    let pic = null;
    try {
      try { pic = await CC.snap('hi'); } catch (e) { log('no picture: ' + e.message); if (privateNow()) return B.say(B.vary('privateNo', PRIVATE_NO)); return say(L.nopic); }
      if (privateNow()) return B.say(B.vary('privateNo', PRIVATE_NO));
      let shot;
      try { shot = V.snapshot(pic, 512); } catch (e) { return say(L.nopic); }   // the same 512 px picture and the same flash
      seeCap.use();
      const r = await B.talk.once({ key: key, system: CC.EYES_SYS + ' ' + langHint(), maxTokens: 160, content: [img(shot), { type: 'text', text: question || 'What do you see?' }] });
      if (r.stop === 'refusal') return B.say("Hmm, let's look at something else!");
      return B.say(r.text.replace(/[*_#`]/g, '').trim() || "I'm not sure what that is!");
    } catch (e) { return B.say(e && e.kind === 'credits' ? 'My thinking brain is resting right now.' : e && e.kind === 'private' ? B.vary('privateNo', PRIVATE_NO) : "I couldn't see clearly. Try again!"); }
    finally { pic = null; if (B.eyes) B.eyes.state('waiting'); }
  };

  /* ---------- the head: the camera turns with it ---------- */
  async function centerHead() {
    const st = B.car.status() || {};
    if (st.moving || st.head == null || Math.abs(Number(st.head) - 90) <= 10) return;
    try { await B.car.send({ c: 'head', angle: 90 }, 'brain'); } catch (e) { /* the car may refuse while moving */ }
    await B.sleep(700);
  }

  /* ---------- "find the ..." with the car camera ---------- */
  const FIND_SCHEMA = { type: 'object', properties: { found: { type: 'boolean' }, where: { type: 'string', enum: ['left', 'center', 'right', 'none'] } }, required: ['found', 'where'], additionalProperties: false };
  let job = null;
  const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  CC.find = async (thing) => {
    thing = String(thing || '').trim().slice(0, 60);
    if (!thing) return B.say('What should I look for?');
    if (privateNow()) return B.say(B.vary('privateNo', PRIVATE_NO));
    if (!B.talk || !B.talk.key()) return B.say('I need my thinking key to look for things.');
    if (V.busy()) V.stop('new job');
    const j = job = { kind: 'find', usesCar: true, ctrl: new AbortController() };
    const onTableNow = !!(B.sensors && B.sensors.table && B.sensors.table());
    const steps = onTableNow ? 1 : Math.min(12, Number(B.setting('findSteps', 10)) || 10);
    if (B.eyes) B.eyes.badge('job', 'Looking for ' + thing, '#ffd36f');
    B.say(onTableNow ? 'Let me look for ' + thing + '.' : 'Okay! Let me look around for ' + thing + '.');
    const sign = 1;
    try {
      await centerHead();
      for (let i = 0; i < steps && job === j; i++) {
        if (seeCap.left() <= 0) { await B.say('My eyes are tired for today.'); break; }
        if (privateNow()) { await B.say(B.vary('privateNo', PRIVATE_NO)); break; }
        if (B.eyes) B.eyes.state('thinking');
        let pic;
        try { pic = await CC.snap('hi'); } catch (e) { if (job === j) await say(L.nopic); break; }
        if (job !== j) return 'stopped';
        const shot = V.snapshot(pic, 512); pic = null;
        seeCap.use();
        const r = await B.talk.once({ key: B.talk.key(), signal: j.ctrl.signal, maxTokens: 60, schema: FIND_SCHEMA,
          system: 'You help a small robot find things with its camera. The photo comes from the robot car\'s small camera, low near the floor. Say if the thing is in the photo, and where: left, center or right of the photo. Be strict: only found if you can really see it.',
          content: [img(shot), { type: 'text', text: 'Is there ' + thing + ' in this photo?' }] });
        if (job !== j) return 'stopped';
        const ans = r.json || { found: false, where: 'none' };
        if (ans.found) {
          if (!onTableNow && ans.where !== 'center') { await B.car.send({ c: 'turn', deg: (ans.where === 'left' ? -18 : 18) * sign }, 'brain'); await B.sleep(900); }
          if (B.eyes) B.eyes.mood('victory');
          await B.say('Found it! ' + cap1(thing) + ' is right there, in front of me!');
          return 'found';
        }
        if (onTableNow) break;
        let why = B.car.check({ c: 'turn' });
        for (let k = 0; why === 'holding' && k < 4; k++) { await B.sleep(500); why = B.car.check({ c: 'turn' }); }
        if (why) { await B.say(why === 'lifted' ? 'Put me down so I can look around!' : 'I have to stop looking.'); break; }
        await B.car.send({ c: 'turn', deg: 35 }, 'brain');
        await B.sleep(1000);
      }
      if (job === j) { if (B.eyes) B.eyes.mood('sad'); await B.say("I looked all around, but I couldn't find " + thing + '.'); }
      return 'not found';
    } catch (e) {
      if (job === j) B.say("I couldn't look right now.");
      return 'failed';
    } finally { if (job === j) endJob(); }
  };

  /* ---------- "follow me", "come here", "look at me" with the car camera ---------- */
  const HFOV = K.GEOM.hfovDeg;
  CC.track = async (mode) => {
    if (!B.car.available()) return B.say(mode === 'follow' ? 'My wheels are not connected, so I can only watch you!' : "My wheels aren't connected right now.");
    if (B.sensors && B.sensors.table && B.sensors.table()) return B.sensors.sayTableNo();
    if (privateNow()) return B.say(B.vary('privateNo', PRIVATE_NO));
    if (V.busy()) V.stop('new job');
    const j = job = { kind: mode, usesCar: true, until: now() + (mode === 'follow' ? (Number(B.setting('followMin', 2)) || 2) * 60000 : 30000) };
    if (B.eyes) B.eyes.badge('job', mode === 'follow' ? 'Following you' : mode === 'come' ? 'Coming to you' : 'Looking for you', '#7dff9a');
    const spoken = say(mode === 'follow' ? L.follow : mode === 'come' ? L.come : L.face);
    await centerHead();
    if (job !== j) return 'stopped';
    j.tok = await CC.stream(6, 'mid');
    if (!j.tok) { endJob(); return say(L.none); }
    const t0 = now();
    while (job === j && last.at < t0 && now() - t0 < 7000 && !j.refused && !j.linkLost) { await B.sleep(60); if (job === j) await CC.stream(6, 'mid'); }
    if (job !== j) return 'stopped';
    if (last.at < t0) { endJob(); return j.refused === 'private' ? B.say(B.vary('privateNo', PRIVATE_NO)) : say(L.nopic); }
    // the person finder (MediaPipe, on the phone) starts after the first sentence, like vision.js
    if (!V.detectOverride) { V.prefetch(); await Promise.race([spoken, B.sleep(6000)]); if (job !== j) return 'stopped'; }
    try { await V.persons(canvas); } catch (e) { endJob(); return B.say("My person finder didn't load. Is the internet on?"); }
    let sign = Number(B.store.get('carSteerSign', 1)) || 1;
    let prev = null, lostAt = 0, scanned = 0, lastSend = 0, seen = 0, wrongWay = 0, lastTurn = null, stopped = false;
    try {
      while (job === j) {
        if (now() > j.until) { await B.say(mode === 'follow' ? "I'm taking a little break from following." : "I couldn't find you."); break; }
        // (the skill ends FIRST, then says why: STOP-like endings never wait for a sentence)
        if (privateNow()) { B.car.stop('carcam: private'); endJob(); await B.say(B.vary('privateNo', PRIVATE_NO)); return 'done'; }
        if (j.sealBad) { B.car.stop('carcam: camera'); endJob(); await say(L.lock); return 'done'; }
        await CC.stream(6, 'mid');                         // keeps the request fresh (cheap: only every 2 s)
        const lag = K.lagLevel(now(), last.at, last.ageAtArrival);
        if (lag.level === 'lost' || j.linkLost || j.refused) { B.car.stop('carcam: camera'); endJob(); await say(L.lost); return 'done'; }
        if (lag.level === 'stop') { if (!stopped) { stopped = true; B.car.stop('carcam: late pictures'); sayOnce('lagStop', 15000); } await B.sleep(120); continue; }
        stopped = false;
        if (last.seq === seen) { await B.sleep(30); continue; }   // only a NEW picture moves the car (never an old one twice)
        seen = last.seq;
        const why = B.car.check({ c: 'move', dir: 'f' });
        if (why === 'lifted') { await B.sleep(300); continue; }
        let boxes = [];
        try { boxes = await V.persons(canvas); } catch (e) { boxes = []; }
        if (job !== j) break;
        const box = V.pickTarget(boxes, prev);
        if (!box) {
          if (!lostAt) { lostAt = now(); B.car.stop('carcam: lost'); }
          if (mode !== 'follow' && now() - lostAt > 500 && scanned < 9 && now() - lastSend > 900) { scanned++; lastSend = now(); await B.car.send({ c: 'turn', deg: 40 }, 'brain'); }
          if (mode === 'follow' && now() - lostAt > 8000) { await B.say('Where did you go?'); break; }
          if (mode !== 'follow' && scanned >= 9) { await B.say("I can't find anyone."); break; }
          continue;
        }
        lostAt = 0;
        const head = (last.meta && last.meta.head) || ((B.car.status() || {}).head) || 90;
        const bearing = K.carBearing(box, sign, head, HFOV);
        if (lastTurn && now() - lastTurn.at < 900) {        // learn the camera's left/right (as vision.js does)
          if (Math.abs(bearing) > Math.abs(lastTurn.b) + 0.08) { if (++wrongWay >= 2) { sign = -sign; B.store.set('carSteerSign', sign); wrongWay = 0; log('steering: flipped left/right'); } }
          else wrongWay = 0;
          lastTurn = null;
        }
        prev = box;
        // the floor distance at the person's feet (a standing person is cut off at the top of this low camera's picture)
        const feetY = box.cy + box.h / 2;
        const feetCm = feetY >= 0.985 ? K.yCm(0.995, geomNow()) : K.yCm(feetY, geomNow());
        const cmd = K.followStep(bearing, feetCm, mode);
        const st = B.car.status() || {};
        const wall = st.dist != null && st.dist > 0 && st.dist < (mode === 'come' ? 45 : 35);
        const obst = CC.obstacle();
        if (obst && obst.block && cmd && cmd.dir === 'f') sayOnce('low', 10000);
        if (!cmd || (cmd.dir === 'f' && (wall || (obst && obst.block)))) {
          if ((mode === 'face' || mode === 'come') && (!cmd || wall)) { B.car.stop('carcam: arrived'); if (B.eyes) B.eyes.mood('happy'); await B.say(mode === 'come' ? 'Here I am!' : 'There you are!'); break; }
          continue;
        }
        const step = K.shapeStep(cmd, lag.level, obst);
        if (lag.level === 'slow') sayOnce('lagSlow', 20000);
        if (step && now() - lastSend >= 250) {
          lastSend = now();
          if (step.dir === 'l' || step.dir === 'r') lastTurn = { at: now(), b: bearing };
          const r = await B.car.send(step, 'brain');
          if (r && r.ok === false && r.why === 'wall' && mode === 'follow') await B.sleep(300);
        }
      }
    } finally { if (job === j) endJob(); }
    return 'done';
  };

  function endJob() {
    job = null;
    CC.streamStop();
    if (B.eyes) { B.eyes.badge('job', null); B.eyes.state('waiting'); }
  }
  CC.stopJob = (reason) => {
    if (!job) return false;
    const j = job; job = null;
    if (j.ctrl) try { j.ctrl.abort(); } catch (e) { /* ignore */ }
    CC.streamStop();
    if (B.eyes) { B.eyes.badge('job', null); B.eyes.state('waiting'); }
    log('stopped: ' + (reason || ''));
    return true;
  };
  CC.busy = () => !!job;
  // (my own wheel stops while a skill goes on - a lost person, late pictures - carry 'carcam:' and don't end the skill)
  B.on('stop-all', (e) => { if (job && !/^carcam: /.test(String((e && e.reason) || ''))) CC.stopJob((e && e.reason) || 'stop'); });
  B.skill({ id: 'carcam', busy: () => !!job, stop: (r) => { CC.stopJob(r); B.car.stop(r || 'carcam'); }, moves: true });

  /* ---------- low things while I drive (her drive words, the pad, Claude's drive tool) ---------- */
  const watch = { until: 0, timer: null };
  function watchKick() {
    if (!watchOn() || job || privateNow()) return;
    const s = CC.source('drive');
    if (s.use !== 'car') return;
    watch.until = now() + 15000;
    CC.stream(4, 'lo');
    clearTimeout(watch.timer);
    const tick = () => {
      if (!watch.until) return;
      if (now() > watch.until || privateNow() || job) { watch.until = 0; if (!job) CC.streamStop(); return; }
      CC.stream(4, 'lo');
      watch.timer = setTimeout(tick, 1000);
    };
    watch.timer = setTimeout(tick, 1000);
  }
  const fresh = () => !!(last.at && now() - last.at < 700 && (job || watch.until));
  // a guard: no forward move into a low thing the camera sees (2 pictures in a row agree); never touches a stop or a back move
  B.car.addGuard((cmd) => {
    if (!fresh()) return '';
    const fwd = (cmd.c === 'move' && cmd.dir === 'f') || (cmd.c === 'seq' && (cmd.steps || []).length && cmd.steps[0].dir === 'f');
    const o = CC.obstacle();
    return fwd && o && o.block ? 'camera: low thing' : '';
  });
  // a shaper: slower, shorter forward moves when something low is within 70 cm (only ever smaller)
  B.car.addShaper((cmd) => {
    if (!fresh()) return cmd;
    const o = CC.obstacle();
    if (!o || !o.slow) return cmd;
    const c = Object.assign({}, cmd);
    if (c.c === 'move' && c.dir === 'f') { c.speed = Math.min(c.speed == null ? 30 : c.speed, 30); c.ms = Math.min(c.ms || 250, 250); }
    if (c.c === 'seq') c.steps = (c.steps || []).map((s) => (s.dir === 'f' ? Object.assign({}, s, { speed: Math.min(s.speed == null ? 30 : s.speed, 30), ms: Math.min(s.ms || 250, 250) }) : s));
    return c;
  });
  B.on('car-refused', (e) => { if (e && e.why === 'camera: low thing') sayOnce('low', 8000); });

  /* ---------- the seeing skills: the same commands, the right camera ---------- */
  const orig = { describe: V.describe, find: V.find, track: V.track, stop: V.stop, busy: V.busy };
  V.describe = (question) => {
    const s = CC.source(SHOW.test(B.norm(question || '')) ? 'show' : 'look');
    if (s.use === 'car') return CC.describe(question);
    if (s.use === 'none') return sayNone(s);
    return orig.describe(question);
  };
  V.find = (thing) => { const s = CC.source('drive'); return s.use === 'car' ? CC.find(thing) : s.use === 'none' ? sayNone(s) : orig.find(thing); };
  V.track = (mode) => { const s = CC.source('drive'); return s.use === 'car' ? CC.track(mode) : s.use === 'none' ? sayNone(s) : orig.track(mode); };
  V.stop = (reason) => { CC.stopJob(reason); return orig.stop(reason); };
  V.busy = () => !!job || orig.busy();
  B.intent({ name: 'carcam: stop following', priority: 56, match: (n) => (job && /^(?:hey |ok |okay )?(?:robot |robo )?(?:please )?(?:stop following|stop following me|stop looking|never mind|forget it)$/.test(n) ? true : null), run: () => { V.stop('asked'); B.car.stop('asked'); return B.say('Okay!'); } });

  /* ---------- her room: the car camera is off there, and the car's own privacy lock goes on ---------- */
  B.on('state', (e) => {
    if (!e || e.name !== 'privateRoom') return;
    if (e.on) { CC.stopJob('private'); watch.until = 0; CC.streamStop(); snapWait.forEach((w) => w.fail('private')); blank(); wantToks.clear(); sendLock(true); log('her room: the car camera is off and locked'); }
    else sendLock(false);
  });
  if (privateNow()) setTimeout(() => sendLock(true), 0);

  /* ---------- voice: where the phone is, which camera ---------- */
  const W = '^(?:hey |ok |okay )?(?:robot |robo )?(?:please )?';
  // v14.8 (R18): her words also set her setting, so it stays after a reload
  B.intent({ name: 'carcam: phone on car', priority: 45, match: (n) => (new RegExp(W + '(?:(?:my |the |your )?phone is (?:back )?on the car|i put (?:you|the phone) (?:back )?on the car|youre (?:back )?on the car|you are (?:back )?on the car)$').test(n) ? true : null),
    run: () => { B.setSetting('phoneSpot', 'car'); judge.tell('car', now()); CC.mount(); return say(L.spotCar); } });
  B.intent({ name: 'carcam: phone off car', priority: 45, match: (n) => (new RegExp(W + '(?:(?:my |the |your )?phone is (?:not on the car|off the car|in my hand|on the (?:kitchen )?counter)|i (?:took|take) (?:you|the phone) off the car|i put the phone on the (?:kitchen )?counter|youre (?:not on the car|in my hand)|you are (?:not on the car|in my hand)|im holding you|i am holding you|im holding the phone|i am holding the phone)$').test(n) ? true : null),
    // ("you're on the counter" stays the TABLE rule of sensors.js: the whole robot is up high, so my wheels stay still)
    run: () => { B.setSetting('phoneSpot', 'hand'); judge.tell('off', now()); CC.mount(); return say(L.spotHand); } });
  // v14.8b: "Max, you're lying flat on the car" (hers only: an ADMIN command, like the two above)
  B.intent({ name: 'carcam: phone flat', priority: 46, match: (n) => (new RegExp(W + '(?:(?:my |the |your )?phone is (?:lying |laying )?flat on (?:top of )?the car|youre (?:lying |laying )?flat on (?:top of )?the car|you are (?:lying |laying )?flat on (?:top of )?the car|i put (?:you|the phone) (?:down )?flat on (?:top of )?the car|youre lying on (?:top of )?the car|you are lying on (?:top of )?the car)$').test(n) ? true : null),
    run: () => { B.setSetting('phoneSpot', 'flat'); judge.tell('car', now()); CC.mount(); return say(B.owner && B.owner.voiceUsable && B.owner.voiceUsable() ? L.spotFlat : L.spotFlatNoVoice); } });
  B.intent({ name: 'carcam: which camera', priority: 45, match: (n) => (new RegExp(W + '(?:which camera are you using|are you using (?:the |your )?car(?:s)? camera|which camera)$').test(n) ? true : null),
    run: () => { const s = CC.source('look'); return s.use === 'car' ? say(CC.flat() ? L.usingCarFlat : L.usingCar) : s.use === 'phone' ? say(L.usingPhone) : sayNone(s); } });
  const O = B.owner;
  if (O && O.classes && O.classes.ADMIN) ['carcam: phone on car', 'carcam: phone off car', 'carcam: phone flat'].forEach((n) => O.classes.ADMIN.add(n));

  /* ---------- her settings ---------- */
  B.settingsSection('Car camera', (outer) => {
    const ui = B.ui, box = ui.el('div'); outer.appendChild(box);   // v14.10: redrawn on its own, so the section's title stays
    const draw = () => {
      box.textContent = '';
      box.appendChild(ui.hint('When my phone is not on the car, I can see through the car\'s own camera for "follow me", "what do you see", "find the ...", to spot low things on the floor, and to find the grown-up guests you added (to say hello, or for an errand; never children, never in her room, and never to decide who may give me orders). ' +
        'The car camera is off unless one of those needs it, always off in her room, and no picture is ever saved. Pictures go from the car to this phone through your relay on Cloudflare, sealed with a lock made from the car key; the relay passes them on and keeps nothing. A picture goes to Claude only when someone asks "what do you see" or "find the ...", one at a time, like the phone camera.'));
      if (O && O.lockedView && O.lockedView(box, 'the car camera', draw)) return;
      // v14.8 (R18): her clear switch first (she can also say "Max, I'm holding you" / "Max, you're on the car")
      box.appendChild(ui.select('My phone is', 'phoneSpot', 'auto', [['hand', 'In my hand or on the counter'], ['car', 'On the car'], ['flat', 'On the car, lying flat (screen up)'], ['auto', 'Find out by itself']], () => draw()));   // v14.8b (N5): short enough for an iPhone (the hint below explains)
      box.appendChild(ui.hint('With my phone in your hand or on the counter: my ears are the phone\'s microphone, so I hear people near the phone, not people near the car. I can drive over and greet a guest by name, and I chat with them when they come to the phone (or you hand it to them). Say "Max, I\'m holding you" or "my phone is on the counter" (not "you\'re on the counter": that means the whole robot is on a table, and my wheels stay still).'));
      box.appendChild(ui.hint('Lying flat on the car (screen up; v14.8b): my phone camera sees only the ceiling, so the car\'s camera is my eyes for everything above, I drive as on the car, and my ears ride with the car. Only your voice tells me it is you (never a car picture): teach it under "Know me by my voice". Say "Max, you\'re lying flat on the car".'));
      box.appendChild(ui.check('Use the car\'s camera when my phone is not on the car', 'carCamUse', true));
      box.appendChild(ui.check('Watch for low things with the car camera while I drive (it only slows down or stops a forward move)', 'carCamWatch', true));
      box.appendChild(ui.select('The car camera picture is', 'carCamFlip', 'none', [['none', 'the right way up'], ['flip', 'upside down'], ['mirror', 'mirrored'], ['both', 'upside down and mirrored']]));
      const p = CC.possible(), m = CC.mount();
      box.appendChild(ui.hint('Now: ' + (p.ok ? 'the car camera can work.' : 'the car camera can\'t work (' + p.why + ').') +  ' My phone is ' + (m.where === 'car' ? (m.flat ? 'lying flat on the car' : 'on the car') : m.where === 'off' ? 'not on the car' : 'somewhere I don\'t know yet') + '. Pictures today: ' + seeCap.left() + ' of 60 left.' +
        ' Camera tilt ' + geomNow().tiltDeg + ' degrees, height ' + geomNow().heightCm + ' cm (the floor-check steps below set the tilt).'));
      const msg = ui.hint('');
      box.appendChild(ui.row([ui.button('Show me one car-camera picture (not saved)', () => CC.showOne(msg))]));
      box.appendChild(ui.row([ui.button('Floor check 1: the floor in front of the car is clear', () => CC.calibrate(1, msg)), ui.button('Floor check 2: a box is 30 to 60 cm in front', () => CC.calibrate(2, msg))]));
      box.appendChild(msg);
    };
    draw();
  }, 72);
  // the owner's test picture: shown for 5 seconds on this screen, then gone (never saved, never sent anywhere)
  CC.showOne = async (msg) => {
    if (privateNow()) { if (msg) msg.textContent = 'Not in her room.'; return false; }
    if (msg) msg.textContent = 'Asking the car for a picture...';
    let pic;
    try { pic = await CC.snap('mid'); } catch (e) { if (msg) msg.textContent = 'No picture: ' + e.message + '.'; return false; }
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:40;background:#000c;display:flex;align-items:center;justify-content:center';
    pic.style.cssText = 'max-width:96vw;max-height:80vh;border:3px solid #7dff9a;border-radius:8px';
    el.appendChild(pic); document.body.appendChild(el);
    if (msg) msg.textContent = 'Shown for 5 seconds. Not saved.';
    const gone = () => { if (shown === gone) shown = null; el.remove(); if (pic) { pic.width = 1; pic = null; } };
    shown = gone;
    setTimeout(gone, 5000);
    el.addEventListener('click', gone);
    return true;
  };
  let shown = null;                                        // the test picture on screen now (her room takes it away at once)
  B.on('state', (e) => { if (e && e.name === 'privateRoom' && e.on && shown) shown(); });
  // the floor check: 1) learn the clear floor; 2) a box straight ahead: the distance sensor says how far it is, the
  // camera says which picture row its bottom is in, and the camera's tilt follows from that
  CC.calibrate = async (step, msg) => {
    const tell = (t) => { if (msg) msg.textContent = t; return t; };
    if (privateNow()) return tell('Not in her room.');
    if (!CC.possible().ok) return tell('The car camera can\'t work now (' + CC.possible().why + ').');
    await centerHead();
    if (step === 1) {
      floor.forget();
      for (let i = 0; i < 4; i++) { let p; try { p = await CC.snap('lo'); } catch (e) { return tell('No picture from the car.'); } lookAtFloorFrom(p, 150); }
      return tell(floor.learned() ? 'Floor learned. Now put a box 30 to 60 cm in front of the car and press "Floor check 2".' : 'I could not learn the floor (too dark?).');
    }
    const st = B.car.status() || {};
    const cm = Number(st.dist);
    if (!(cm >= 25 && cm <= 70)) return tell('The distance sensor says ' + (st.dist == null ? 'nothing' : cm + ' cm') + '. Put the box 30 to 60 cm straight ahead.');
    let p; try { p = await CC.snap('lo'); } catch (e) { return tell('No picture from the car.'); }
    let best = null;
    for (let t = 0; t <= 30; t += 0.5) {
      floor.setGeom(Object.assign(geomNow(), { tiltDeg: t }));
      const r = lookAtFloorFrom(p, 150);
      if (r && r.usable && r.nearCm != null) { const err = Math.abs(r.nearCm - cm); if (!best || err < best.err) best = { t: t, err: err }; }
    }
    floor.setGeom(geomNow());
    if (!best || best.err > 8) return tell('I could not see the box\'s bottom clearly. Try a box of a different colour from the floor.');
    B.setSetting('carCamTilt', best.t);
    return tell('Done: my camera tilts down about ' + best.t + ' degrees.');
  };
  function lookAtFloorFrom(pic, clear) {
    const x = small.getContext('2d', { willReadFrequently: true });
    x.drawImage(pic, 0, 0, 80, 60);
    return floor.look(x.getImageData(0, 0, 80, 60), 90, clear);
  }

  CC.status = () => ({ link: link.state, relayError: link.lastError || null, trip: Math.round(link.trip), frames: last.frames, lastAgeMs: last.at ? Math.round(now() - last.at) : null, stream: stream.tok ? { fps: stream.fps, q: stream.q } : null, watch: !!watch.until, job: job ? job.kind : null, mount: CC.mount(), possible: CC.possible(), locked: carLocked, obstacle: CC.obstacle() });
  log('ready');
})();
