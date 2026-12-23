/*
  Bujji: PARTY PHOTOGRAPHER.
  - CANDID MODE: "Bujji, take pictures" (put me on the counter: I stay still, only small turns in place).
    I watch with the phone's face tool and take a photo by myself at good moments: two or more faces, smiling or
    laughing, eyes open, not blurry. At most one photo every 30 seconds (settings); from each quick burst of 3 I keep the
    best one. Now and then a funny line. "Bujji, stop taking pictures" ends it (it also ends by itself after 20 minutes).
  - GROUP SHOT: "Bujji, group photo!" I count the faces and check that everyone is fully in the picture (no face cut
    off at an edge, nobody hidden behind someone), with eyes open and looking. I give friendly directions, by name for the
    adults she added ("Anna, step a little toward the middle!") or by place ("Someone at the back, I can't see your face!",
    "Everyone squeeze in!"), turn in place to center the group if I'm allowed to move, then "3, 2, 1, cheese!", take a
    burst of 5 and keep the best one (most eyes open, most smiles, sharpest), with a funny line.
  - QUALITY: I ask Safari for the best front-camera picture it allows (often 1920 x 1080 on an iPhone), then go back to
    the small, fast setting. Dim rooms give grainy, blurry photos: I say so and ask for more light.
  - PRIVACY: photos stay on this phone only (Settings, Helpers: "Save to Photos" with a tap, or delete all). Nothing is
    uploaded. Kids are seen as faces but never recognized (only the adults she added have names). Never in a private room.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.photo) return;
  const P = B.photo = {};
  const H = () => B.helpers, V = () => B.vision;

  /* ---------- a picture from the camera, and what is in it ---------- */
  P.grabOverride = null;                         // tests: pretend pictures
  P.grab = (maxSide) => {
    if (P.grabOverride) return P.grabOverride(maxSide);
    const v = B.host.video;
    if (!v || !v.videoWidth) return null;
    const k = maxSide ? Math.min(1, maxSide / Math.max(v.videoWidth, v.videoHeight)) : 1;
    const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    return c;
  };
  P.camReady = () => !!(P.grabOverride || (B.host.video && B.host.video.videoWidth));
  // sharpness (how much neighboring pixels differ; low = blurry) and light (0-255) from a small grey copy
  P.measure = (c) => {
    try {
      const S = 160, k = S / Math.max(c.width, c.height), w = Math.max(8, Math.round(c.width * k)), h = Math.max(8, Math.round(c.height * k));
      const t = document.createElement('canvas'); t.width = w; t.height = h;
      const x = t.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
      let sum = 0;
      for (let i = 0, p = 0; i < g.length; i++, p += 4) { g[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]; sum += g[i]; }
      let n = 0, m = 0, m2 = 0;
      for (let yy = 1; yy < h - 1; yy++) for (let xx = 1; xx < w - 1; xx++) { const i = yy * w + xx, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]; n++; m += l; m2 += l * l; }
      m /= n || 1;
      return { sharp: n ? m2 / n - m * m : 0, light: sum / g.length };
    } catch (e) { return { sharp: 0, light: 0 }; }
  };
  P.analyzeOverride = null;                      // tests: pretend analysis {faces, persons, sharp, light}
  P.analyze = async (c) => {
    if (P.analyzeOverride) return P.analyzeOverride(c);
    const small = (() => { const k = Math.min(1, 640 / Math.max(c.width, c.height)); if (k >= 1) return c; const s = document.createElement('canvas'); s.width = Math.round(c.width * k); s.height = Math.round(c.height * k); s.getContext('2d').drawImage(c, 0, 0, s.width, s.height); return s; })();
    const faces = await V().faceMarks(small);
    let persons = [];
    try { persons = await V().persons(small); } catch (e) { persons = []; }
    return Object.assign({ faces: faces, persons: persons }, P.measure(small));
  };
  const cut = (f) => f.x0 < 0.01 || f.x1 > 0.99 || f.y0 < 0.01 || f.y1 > 0.99;
  P.cut = cut;
  // how good a picture is: open eyes count most, then smiles, looking at me, sharpness; a cut-off face costs a lot
  P.score = (a) => {
    if (!a || !a.faces || !a.faces.length) return 0;
    let s = 0;
    a.faces.forEach((f) => { s += (f.eyesOpen >= 0.55 ? 2 : 0) + 2 * (f.smile || 0) + (f.looking || 0) * 0.5 + (f.laugh || 0) - (cut(f) ? 3 : 0); });
    return s + Math.min(1, (a.sharp || 0) / 60) * 2;
  };
  P.SHARP_MIN = 12;
  P.goodMoment = (a) => {
    const f = (a && a.faces) || [];
    const need = Math.max(1, Number(B.setting('photoMinFaces', 2)) || 2);
    if (f.length < need || (a.sharp || 0) < P.SHARP_MIN) return false;
    if (f.some((x) => cut(x) || x.eyesOpen < 0.55)) return false;
    return f.reduce((m, x) => m + Math.max(x.smile || 0, x.laugh || 0), 0) / f.length >= 0.45;
  };
  // a quick burst: keep the best picture
  P.burst = async (n, gapMs) => {
    const shots = [];
    for (let i = 0; i < n; i++) {
      const c = P.grab();
      if (c) shots.push({ c: c, a: await P.analyze(c) });
      if (i < n - 1) await B.sleep(gapMs == null ? 150 : gapMs);
    }
    shots.forEach((s) => { s.score = P.score(s.a); });
    shots.sort((x, y) => y.score - x.score);
    return shots[0] || null;
  };
  const toBlob = (c) => (c.toBlob ? new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92)) : Promise.resolve(c.blob || new Blob(['x'], { type: 'image/jpeg' })));
  P.save = async (c, kind) => { const blob = await toBlob(c); await H().savePhoto(blob, kind); P.saved++; return true; };
  P.saved = 0;

  /* ---------- the camera: the best Safari allows while shooting, then back to small and fast ---------- */
  P.hiRes = async (on) => {
    if (!B.host.setCamera) return false;
    const vc = on ? { facingMode: 'user', width: { ideal: 3840 }, height: { ideal: 2160 } } : { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } };
    try { await B.host.setCamera(vc); return true; } catch (e) { B.log('camera switch failed: ' + e.message); return false; }
  };

  /* ---------- lines (in BRAIN-PLAN.md for her OK) ---------- */
  P.LINES = {
    candidOn: ["Paparazzi mode ON! I'll catch your best smiles!", "Okay! I'm your party photographer. Just be yourselves!", 'Photographer Bujji is on duty! Smile anytime!'],
    candidOff: ['Photographer off! I took {n} pictures. They are only on my phone.', 'All done! {n} pictures saved on my phone.'],
    candidShot: ['Click! That one is going on the fridge!', 'Got it! Pure magic!', "That's a keeper!", 'Snap! Somebody call a magazine!'],
    laugh: ['Ha! Caught you laughing!', 'Hee hee! Best laugh of the party!'],
    groupOn: ['Group photo! Everybody get together!', 'Squeeze in, everyone! Group photo time!'],
    toMiddle: ['{who}, step a little toward the middle!', '{who}, scoot in a little, I can only see half of you!'],
    hidden: ["Someone at the back, I can't see your face! Move where I can see you!", "I see a hidden friend! Peek out so I can see your face!"],
    squeeze: ['Everyone squeeze in!', 'Closer, closer! Squeeze in like a sandwich!'],
    eyes: ['{who}, eyes open, please!', '{who}, open those eyes!'],
    look: ['{who}, look at me!', '{who}, over here! Look at my eyes!'],
    nobody: ["I don't see anyone yet! Stand in front of me.", 'Hello? Where is everybody? Come in front of my camera!'],
    dark: ["It's a bit dark in here. Can someone turn on a light?"],
    ready: ['Perfect! Everybody looks great!', 'Looking good!'],
    goodEnough: ["Good enough! Let's do it!"],
    cheese: ['Cheese!'],
    groupDone: ['Click! What a beautiful group!', "Got it! This one's a winner!", 'Wow! Frame it, hang it, love it!'],
    privateNo: ['No pictures in here! This room is private.'],
    noCam: ["My camera isn't ready yet."]
  };
  Object.keys(P.LINES).forEach((k) => B.lineSet('photo-' + k, P.LINES[k]));
  // Wave 1 (NB-8): with "Name only the grown-ups I know" on, lines that point at one place ("Someone at the back")
  // are skipped for people I don't know; group words only.
  const KIND_SKIP = { hidden: [0] };
  const line = (k, vars) => {
    const all = P.LINES[k];
    const set = B.setting('kindCallouts', true) && KIND_SKIP[k] ? all.filter((x, i) => KIND_SKIP[k].indexOf(i) < 0) : all;
    const t = B.vary('photo:' + k + (set === all ? '' : ':kind'), set);
    const text = t.replace(/\{(\w+)\}/g, (m, x) => (vars && vars[x] != null ? vars[x] : ''));
    return { id: 'photo-' + k + '-' + (all.indexOf(t) + 1), text: text };
  };
  const say = (k, vars, o) => { const l = line(k, vars); return B.sayLine(l.id, l.text, o); };
  P.line = line;                                    // (tests: which line a direction would use)

  /* ---------- while shooting: stay still (only small turns in place) ---------- */
  let candid = null, groupOn = false;
  P.active = () => !!candid || groupOn;
  B.car.addGuard((cmd) => {
    if (!P.active() || cmd.c === 'stop') return '';
    const small = (cmd.c === 'move' && (cmd.dir === 'l' || cmd.dir === 'r') && (cmd.ms || 0) <= 400) || (cmd.c === 'turn' && Math.abs(cmd.deg || 0) <= 45);
    return small ? '' : 'photographer';
  });

  /* ---------- CANDID MODE ---------- */
  P.LOOK_MS = 1500;
  P.gapMs = () => B.clamp(Number(B.setting('photoGap', 30)) || 30, 5, 600) * 1000;
  P.candidOn = () => !!candid;
  P.candid = async (on) => {
    if (!on) {
      if (!candid) return;
      const n = candid.n; clearInterval(candid.timer); candid = null;
      B.state.set('photoShoot', false); if (B.eyes) B.eyes.badge('photo', null);
      await P.hiRes(false);
      return say('candidOff', { n: n });
    }
    if (B.state.has('privateRoom')) return say('privateNo');
    if (!P.camReady()) return say('noCam');
    if (candid) return 'already';
    candid = { n: 0, last: -1e12, until: B.now() + 20 * 60000, busy: false, timer: null };
    B.state.set('photoShoot', true, { kind: 'candid' });
    if (B.eyes) B.eyes.badge('photo', 'Photographer', '#ffd36f');
    await P.hiRes(true);
    await say('candidOn');
    candid.timer = setInterval(() => { P.candidTick(); }, P.LOOK_MS);
    return 'on';
  };
  P.candidTick = async () => {
    const c0 = candid;
    if (!c0 || c0.busy) return '';
    if (B.now() > c0.until || c0.n >= 60 || B.state.has('privateRoom')) { P.candid(false); return 'ended'; }
    const hs = B.hostState();
    if (hs.speaking || hs.thinking || hs.settingsOpen || B.now() - c0.last < P.gapMs()) return '';
    c0.busy = true;
    try {
      const look = P.grab(640);
      if (!look) return '';
      const a = await P.analyze(look);
      if (candid !== c0 || !P.goodMoment(a)) return 'waiting';
      const best = await P.burst(3, 150);
      if (!best || candid !== c0) return '';
      await P.save(best.c, 'candid');
      c0.n++; c0.last = B.now();
      if (H().flash) H().flash();
      if (B.eyes) B.eyes.mood('happy', 1000);
      const laughing = best.a.faces.some((f) => (f.laugh || 0) > 0.5);
      if (laughing && Math.random() < 0.7) await say('laugh');
      else if (c0.n % 3 === 1) await say('candidShot');
      return 'shot';
    } finally { c0.busy = false; }
  };

  /* ---------- GROUP SHOT ---------- */
  // names only for the adults she added (face list); kids are never in it, so they are never named
  P.namesFor = async (c, faces) => {
    const F = B.faces;
    if (!F || !F.people || !F.people().length || !(F.warm && F.warm()) || !F.identifyAll) return faces.map(() => '');
    let known = [];
    try { known = await F.identifyAll(c); } catch (e) { known = []; }
    const W = c.width, Hh = c.height;
    return faces.map((f) => {
      const hit = known.filter((k) => k.name).find((k) => { const kx = (k.box.x + k.box.width / 2) / W, ky = (k.box.y + k.box.height / 2) / Hh; return Math.abs(kx - f.cx) < Math.max(0.06, f.w / 2) && Math.abs(ky - f.cy) < Math.max(0.08, f.h / 2); });
      return hit ? hit.name : '';
    });
  };
  // What to tell the group, from one look: [] = ready
  P.directions = (a, names) => {
    const out = [], f = a.faces || [];
    if (!f.length) return [{ k: 'nobody' }];
    if ((a.light || 255) < 45) out.push({ k: 'dark' });
    const kind = B.setting('kindCallouts', true);
    // a cut-off face: by name for the grown-ups she added; for anyone else group words ("Everyone squeeze in!"), never a place (NB-8)
    f.forEach((x, i) => { if (cut(x)) out.push(names[i] || !kind ? { k: 'toMiddle', who: names[i] || (x.cx < 0.5 ? 'You on the edge' : 'You on the other edge') } : { k: 'squeeze' }); });
    const hidden = (a.persons || []).filter((p) => !f.some((x) => Math.abs(x.cx - p.cx) < p.w / 2 && x.cy > p.cy - p.h / 2 - 0.05 && x.cy < p.cy + p.h / 2));
    if (hidden.length) out.push({ k: 'hidden' });
    const x0 = Math.min.apply(null, f.map((x) => x.x0)), x1 = Math.max.apply(null, f.map((x) => x.x1));
    if (f.length >= 3 && x1 - x0 > 0.85 && !out.some((d) => d.k === 'toMiddle')) out.push({ k: 'squeeze' });
    f.forEach((x, i) => { if (!cut(x) && x.eyesOpen < 0.4) out.push({ k: 'eyes', who: names[i] || 'Somebody' }); else if (!cut(x) && (x.looking == null ? 1 : x.looking) < 0.4) out.push({ k: 'look', who: names[i] || 'Somebody' }); });
    return out;
  };
  // may I turn the car to center the group? (owner mode rules: Latha asked, or friends may drive, or no owner mode)
  const mayTurn = () => B.car.available() && (!B.owner || !B.owner.active() || B.owner.mode() === 'owner' || B.owner.letDrive() || B.owner.present(false));
  P.ROUNDS = 4;
  P.PAUSE_MS = 2500;
  P.group = async () => {
    if (B.state.has('privateRoom')) return say('privateNo');
    if (!P.camReady()) return say('noCam');
    if (groupOn) return 'busy';
    groupOn = true;
    B.state.set('photoShoot', true, { kind: 'group' });
    if (B.eyes) B.eyes.badge('photo', 'Group photo', '#ffd36f');
    try {
      await P.hiRes(true);
      await say('groupOn');
      let said = 0;
      for (let round = 0; round < P.ROUNDS; round++) {
        await B.sleep(round ? P.PAUSE_MS : 600);
        if (!groupOn) return 'stopped';
        const c = P.grab(640);
        const a = await P.analyze(c);
        const names = await P.namesFor(c, a.faces || []);
        const todo = P.directions(a, names);
        // center the group by turning a little in place
        const f = a.faces || [];
        if (f.length && mayTurn()) {
          const cx = f.reduce((m, x) => m + x.cx, 0) / f.length;
          const cmd = V().steer({ cx: cx, cy: 0.5, w: 0.3, h: 0.5 }, Number(B.store.get('steerSign', 1)) || 1, 'face');
          if (cmd) { await B.car.send(Object.assign({}, cmd, { ms: Math.min(cmd.ms, 300) }), 'brain'); await B.sleep(600); }
        }
        if (!todo.length) { await say('ready'); break; }
        const first = todo.find((d) => d.k !== 'dark') || todo[0];
        if (todo.some((d) => d.k === 'dark') && !said++) await say('dark');
        if (first.k !== 'dark') await say(first.k, { who: first.who });
        if (round === P.ROUNDS - 1) await say('goodEnough');
      }
      if (!groupOn) return 'stopped';
      // 3, 2, 1, cheese! then a burst of 5, keep the best
      if (H().countdownOverlay) await H().countdownOverlay(3);
      await say('cheese');
      const best = await P.burst(5, 180);
      if (!best) { await say('noCam'); return 'no picture'; }
      if (H().flash) H().flash();
      await P.save(best.c, 'group');
      if (B.eyes) B.eyes.mood('victory', 1800);
      await say('groupDone');
      P.lastGroup = { faces: best.a.faces.length, score: best.score };
      return 'saved';
    } finally {
      groupOn = false;
      if (!candid) { B.state.set('photoShoot', false); if (B.eyes) B.eyes.badge('photo', null); await P.hiRes(false); }
    }
  };
  B.on('stop-all', (e) => { if (B.personStop((e && e.reason) || '')) { groupOn = false; if (candid) P.candid(false); } });   // any person's stop (Wave 1)
  B.skill({ id: 'group photo', busy: () => groupOn, stop: () => { groupOn = false; } });
  B.skill({ id: 'photographer', busy: () => !!candid, stop: () => { if (candid) P.candid(false); } });   // "Bujji, stop" ends candid shooting too

  /* ---------- what people say ---------- */
  const W = '^(?:robot |robo )?(?:please |can you |could you |lets |let us )?';
  B.intent({ name: 'photo: candid on', priority: 43, match: (n) => (new RegExp(W + '(?:take (?:some |lots of |a few )?(?:pictures|photos|pics)(?: by yourself| of everyone| of the party)?|start taking (?:pictures|photos)|be (?:the|our) (?:photographer|party photographer|camera person)|photographer mode|candid mode|paparazzi mode)$').test(n) ? true : null), run: () => P.candid(true) });
  B.intent({ name: 'photo: stop', priority: 66, match: (n) => (candid && new RegExp(W + '(?:stop (?:taking )?(?:pictures|photos|pics)|no more (?:pictures|photos)|photographer off|stop photographer mode|stop the photographer)$').test(n) ? true : null), run: () => P.candid(false) });
  B.intent({ name: 'photo: group', priority: 43, match: (n) => (new RegExp(W + '(?:(?:take |click |snap )?(?:a |our |the )?group (?:photo|picture|pic|selfie|shot)|everyone (?:together )?(?:photo|picture)|family (?:photo|picture))$').test(n) ? true : null), run: () => P.group() });

  B.settingsSection('Party photographer', (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint('"Bujji, take pictures" = candid photos by myself at good moments (I stay still: put me on the counter). "Bujji, group photo!" = I help everyone fit in, then 3, 2, 1, cheese! Photos stay on this phone (see Helpers to save or delete them). Kids are never recognized. Dim light makes blurry, grainy photos.'));
    box.appendChild(ui.select('One candid photo at most every', 'photoGap', '30', [['15', '15 seconds'], ['30', '30 seconds'], ['60', '1 minute'], ['120', '2 minutes']]));
    box.appendChild(ui.select('Candid photos need at least', 'photoMinFaces', '2', [['1', '1 face'], ['2', '2 faces'], ['3', '3 faces']]));
  }, 86);
})();
