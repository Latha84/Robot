/*
  Bujji: PARTY PHOTOGRAPHER.
  - CANDID MODE: "Bujji, take pictures" (put me on the counter: I stay still, only small turns in place).
    I watch with the phone's face tool and take a photo by myself at good moments: two or more faces, smiling or
    laughing, eyes open, not blurry. At most one photo every 30 seconds (settings); from each quick burst of 3 I keep the
    best one. Now and then a funny line. "Bujji, stop taking pictures" ends it (it also ends by itself after 20 minutes).
  - GROUP SHOT: "Bujji, group photo!" I count the faces and check that everyone is fully in the picture (no face cut
    off at an edge, nobody hidden behind someone), with eyes open and looking. I give friendly directions, by name for the
    adults she added ("(name), step a little toward the middle!") or by place ("Someone at the back, I can't see your face!",
    "Everyone squeeze in!"), turn in place to center the group if I'm allowed to move, then "3, 2, 1, cheese!", take a
    burst of 5 and keep the best one (most eyes open, most smiles, sharpest), with a funny line.
  - QUALITY: I ask Safari for the best front-camera picture it allows (often 1920 x 1080 on an iPhone), then go back to
    the small, fast setting. Dim rooms give grainy, blurry photos: I say so and ask for more light.
  - PRIVACY: photos stay on this phone only (Settings, Helpers: "Save to Photos" with a tap, or delete all). Nothing is
    uploaded. Kids are seen as faces but never recognized (only the adults she added have names). Never in a private room.
  - v14.8 (R10) ALL AROUND THE ROOM: "Bujji, take pictures of us all around the room". I turn IN PLACE only (never
    forward or back, so it works on a counter too; table mode, the edge guard and the floor sensors stay on), in 8
    small steps through a full circle, with a 3, 2, 1 and a flash before each photo. Meanwhile: "turn left a bit",
    "turn right a bit", "go back" (turns back one step: I never drive backward), "take another one here", "stop".
  - v14.8 (R10) TO HER COMPUTER: "Bujji, send the pictures to my desktop". The photos go through HER OWN relay (the
    same mailbox the car uses, on a separate link that can't drive) to the "Max Photos" page open on her computer,
    which saves them into the folder she picked once. Each photo is sealed on this phone (AES-GCM) with a key made
    from her desktop key, which only this phone and her computer know: the relay passes locked pieces (32 KB each)
    and never keeps, opens or logs them. Nothing goes to any other cloud, and no account is needed.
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
  let candid = null, groupOn = false, around = null;
  P.active = () => !!candid || groupOn || !!around;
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
  const mayTurn = () => B.car.available() && (!B.owner || !B.owner.active() || (B.owner.mode() === 'owner' && !(B.owner.partyOpen && B.owner.partyOpen())) || B.owner.letDrive() || B.owner.present(false));   // v14.10: at the party "owner mode" is not "it is her"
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
      const off = () => !groupOn;                      // v14.7: a STOP between any two steps ends it (no line, no turn, no picture)
      await P.hiRes(true);
      if (off()) return 'stopped';
      await say('groupOn');
      let said = 0;
      for (let round = 0; round < P.ROUNDS; round++) {
        await B.sleep(round ? P.PAUSE_MS : 600);
        if (!groupOn) return 'stopped';
        const c = P.grab(640);
        const a = await P.analyze(c);
        const names = await P.namesFor(c, a.faces || []);
        if (off()) return 'stopped';
        const todo = P.directions(a, names);
        // center the group by turning a little in place
        const f = a.faces || [];
        if (f.length && mayTurn()) {
          const cx = f.reduce((m, x) => m + x.cx, 0) / f.length;
          const cmd = V().steer({ cx: cx, cy: 0.5, w: 0.3, h: 0.5 }, Number(B.store.get('steerSign', 1)) || 1, 'face');
          if (cmd) { await B.car.send(Object.assign({}, cmd, { ms: Math.min(cmd.ms, 300) }), 'brain'); await B.sleep(600); }
          if (off()) return 'stopped';
        }
        if (!todo.length) { await say('ready'); break; }
        const first = todo.find((d) => d.k !== 'dark') || todo[0];
        if (todo.some((d) => d.k === 'dark') && !said++) await say('dark');
        if (off()) return 'stopped';
        if (first.k !== 'dark') await say(first.k, { who: first.who });
        if (round === P.ROUNDS - 1) await say('goodEnough');
      }
      if (!groupOn) return 'stopped';
      // 3, 2, 1, cheese! then a burst of 5, keep the best
      if (H().countdownOverlay && !(await H().countdownOverlay(3))) return 'stopped';   // v14.7: a STOP in the 3-2-1: no picture
      if (off()) return 'stopped';
      await say('cheese');
      if (off()) return 'stopped';
      const best = await P.burst(5, 180);
      if (off()) return 'stopped';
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
  // any person's stop (Wave 1); v14.7: the group photo's badge and state go at once (not when its last step ends)
  const groupOff = () => { if (!groupOn) return; groupOn = false; if (!candid) { B.state.set('photoShoot', false); if (B.eyes) B.eyes.badge('photo', null); } };
  B.on('stop-all', (e) => { if (B.personStop((e && e.reason) || '')) { groupOff(); if (candid) P.candid(false); } });
  B.skill({ id: 'group photo', busy: () => groupOn, stop: () => groupOff() });
  B.skill({ id: 'photographer', busy: () => !!candid, stop: () => { if (candid) P.candid(false); } });   // "Bujji, stop" ends candid shooting too

  /* ---------- v14.8 (R10): pictures all around the room (turning in place only) ---------- */
  P.AROUND_STEPS = 8;                                // 8 steps of 45 degrees = a full circle
  P.AROUND_DEG = 45;
  P.SMALL_DEG = 15;                                  // "turn left a bit"
  P.AROUND_WAIT_MS = 2500;                           // after each photo: time for "turn left a bit", "another one here"...
  P.AROUND_LINES = {
    aroundOn: ["Pictures all around the room! If you'd rather not be in one, just step aside. Say turn left a bit, turn right a bit, go back, take another one here, or stop."],
    aroundDone: ['All done! I took {n} all around the room.'],         // {n} = "13 pictures" / "1 picture"
    aroundDesk: ['Say "send the pictures to my desktop" to put them on your computer.'],
    noWheels: ['I need my wheels to turn around. I can take one picture from here: say "take a photo".']
  };
  Object.keys(P.AROUND_LINES).forEach((k) => { P.LINES[k] = P.AROUND_LINES[k]; B.lineSet('photo-' + k, P.LINES[k]); });
  P.aroundOn = () => !!around;
  P.aroundState = () => (around ? { n: around.n, step: around.step, turned: around.turned } : null);
  const turnInPlace = async (a, deg) => {
    const cmd = B.gameTurn(deg);                          // a small move left or right at 40%: in place
    const r = await B.car.send(cmd, 'brain');
    if (r && r.ok === false) B.log('photo: the turn was refused (' + r.why + ')');
    else if (a) a.turned += deg;
    await B.sleep((cmd.ms || 300) + 350);                // let the picture settle
    return !(r && r.ok === false);
  };
  // her words between photos: 'left' | 'right' | 'back' | 'again' | '' (none) | 'stopped'
  const nextWord = (a, ms) => new Promise((resolve) => {
    if (a.want) { const w = a.want; a.want = ''; resolve(w); return; }
    a.wake = (w) => { a.wake = null; clearTimeout(a.timer); resolve(w); };
    a.timer = setTimeout(() => { if (a.wake) a.wake(''); }, ms);
  });
  // never a picture near her daughter: a small person in the shot (a body that doesn't reach the top part of the
  // picture and stands on the floor, the same rule as mingle.js) means I skip that picture
  P.childInShot = (a) => ((a && a.persons) || []).some((b) => b && (b.cy - b.h / 2) > 0.3 && (b.cy + b.h / 2) > 0.8);
  P.aroundWord = (w) => { const a = around; if (!a) return false; if (a.wake) a.wake(w); else a.want = w; return true; };
  P.around = async () => {
    if (B.state.has('privateRoom')) return say('privateNo');
    if (!P.camReady()) return say('noCam');
    if (around || groupOn || candid) return 'busy';
    if (B.kid && B.kid.visiting && B.kid.visiting()) return say('privateNo');   // (on my way to or from her room)
    if (!B.car.available()) return say('noWheels');
    const a = around = { alive: true, n: 0, skipped: 0, step: 0, turned: 0, want: '', wake: null, timer: null };
    B.state.set('photoShoot', true, { kind: 'around' });
    if (B.eyes) B.eyes.badge('photo', 'Photos all around', '#ffd36f');
    const on = () => around === a && a.alive;
    try {
      await P.hiRes(true);
      if (!on()) return 'stopped';
      await say('aroundOn');
      while (on() && a.step < P.AROUND_STEPS) {
        if (H().countdownOverlay && !(await H().countdownOverlay(3))) return 'stopped';   // a STOP in the 3-2-1: no picture
        if (!on()) return 'stopped';
        if (H().flash) H().flash();                       // the flash cue
        const best = await P.burst(2, 150);
        if (!on()) return 'stopped';
        if (best && P.childInShot(best.a)) { a.skipped++; B.log('photo: skipped one (a child may be in it)'); }
        else if (best) { await P.save(best.c, 'around'); a.n++; }
        const w = await nextWord(a, P.AROUND_WAIT_MS);
        if (!on() || w === 'stopped') return 'stopped';
        if (w === 'again') continue;                          // another one here
        if (w === 'left' || w === 'right') { await turnInPlace(a, w === 'left' ? -P.SMALL_DEG : P.SMALL_DEG); continue; }
        if (w === 'back') { if (a.step > 0) { await turnInPlace(a, -P.AROUND_DEG); a.step--; } continue; }   // back one step: a turn, never a drive
        a.step++;
        if (a.step < P.AROUND_STEPS) { await turnInPlace(a, P.AROUND_DEG); if (!on()) return 'stopped'; }
      }
      if (!on()) return 'stopped';
      const n = a.n;
      around = null; B.state.set('photoShoot', !!candid); if (B.eyes && !candid) B.eyes.badge('photo', null);
      await P.hiRes(false);
      if (B.eyes) B.eyes.mood('victory', 1500);
      await say('aroundDone', { n: n + (n === 1 ? ' picture' : ' pictures') });
      if (n && P.desk.ready()) await say('aroundDesk');
      return 'done';
    } finally {
      if (around === a) { around = null; clearTimeout(a.timer); if (!candid && !groupOn) { B.state.set('photoShoot', false); if (B.eyes) B.eyes.badge('photo', null); P.hiRes(false); } }
    }
  };
  const aroundOff = () => { const a = around; if (!a) return; a.alive = false; around = null; clearTimeout(a.timer); if (a.wake) a.wake('stopped'); if (!candid && !groupOn) { B.state.set('photoShoot', false); if (B.eyes) B.eyes.badge('photo', null); } };
  B.on('stop-all', (e) => { if (B.personStop((e && e.reason) || '')) aroundOff(); });
  B.skill({ id: 'photos all around', moves: true, busy: () => !!around, stop: () => aroundOff() });

  /* ---------- v14.8 (R10): the photos to her computer, through her own relay, sealed on this phone ---------- */
  const DK = P.desk = {};
  DK.ALPHA = '23456789ABCDEFGHJKMNPQRSTVWXYZ';             // no look-alikes (like the car key)
  DK.canon = (k) => String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  DK.key = () => DK.canon(B.store.get('deskKey', ''));
  DK.group = (k) => DK.canon(k).replace(/(.{4})(?=.)/g, '$1-');
  DK.make = () => { const buf = new Uint8Array(64); crypto.getRandomValues(buf); let out = ''; for (const b of buf) { if (b < 240 && out.length < 16) out += DK.ALPHA[b % 30]; } B.store.set('deskKey', out); return out; };
  DK.setKey = (k) => { const c = DK.canon(k); if (c.length < 16) return false; B.store.set('deskKey', c); return true; };
  const hex = (buf) => Array.from(new Uint8Array(buf)).map((x) => x.toString(16).padStart(2, '0')).join('');
  const sha = async (text) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  // the seal key and the relay code are two different one-way fingerprints of her desktop key: the relay only ever
  // learns the relay code, which can't open the photos
  DK.derive = async (k) => {
    const c = DK.canon(k);
    const seal = await crypto.subtle.importKey('raw', await sha('max-photos-seal-v1|' + c), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const relay = hex(await sha('max-photos-relay-v1|' + c)).slice(0, 40).toUpperCase();
    return { seal: seal, relay: relay };
  };
  DK.relayCode = async () => (DK.key() ? (await DK.derive(DK.key())).relay : '');
  // the relay address the car link uses (robot page settings), as the photo link's address
  DK.relayBase = () => {
    let raw = '';
    try { raw = (JSON.parse(localStorage.getItem('lathaRobot.settings.v1') || '{}') || {}).carRelay || ''; } catch (e) { raw = ''; }
    let u = String(raw || '').trim();
    if (!u) return '';
    if (/^https:\/\//i.test(u)) u = 'wss://' + u.slice(8); else if (/^http:\/\//i.test(u)) u = 'ws://' + u.slice(7); else if (!/^wss?:\/\//i.test(u)) u = 'wss://' + u;
    try { const url = new URL(u); return url.protocol + '//' + url.host + url.pathname.replace(/\/+$/, '').replace(/\/(car|phone|photos|desk)$/, ''); } catch (e) { return ''; }
  };
  DK.carKey = () => { try { return DK.canon(localStorage.getItem('lathaRobot.carKey') || ''); } catch (e) { return ''; } };
  DK.ready = () => !!(DK.key() && DK.relayBase() && DK.carKey().length >= 16);
  DK.WS = null;                                             // tests: a pretend WebSocket
  DK.CHUNK = 32768;                                         // plain bytes in one sealed piece (the relay takes up to 48 KB)
  DK.GAP_MS = 80;                                           // at most about 12 pieces a second (the relay allows 15)
  DK.ACK_MS = 20000;
  const sent = () => B.store.get('deskSent', []) || [];
  DK.unsent = async () => { const s = sent(); return (await H().photos()).filter((p) => p && p.blob && s.indexOf(String(p.id)) < 0).sort((x, y) => x.id - y.id); };
  // one photo -> sealed pieces: 40-byte header (MXP1, photo id 8, piece, pieces, size, iv 12, time 8) + AES-GCM(header as AAD)
  DK.frames = async (seal, bytes, takenAt) => {
    const id = new Uint8Array(8); crypto.getRandomValues(id);
    const n = Math.max(1, Math.ceil(bytes.byteLength / DK.CHUNK)), out = [];
    for (let i = 0; i < n; i++) {
      const head = new ArrayBuffer(40), dv = new DataView(head), hb = new Uint8Array(head);
      hb.set([0x4D, 0x58, 0x50, 0x31], 0); hb.set(id, 4);
      dv.setUint16(12, i, true); dv.setUint16(14, n, true); dv.setUint32(16, bytes.byteLength, true);
      const iv = new Uint8Array(12); crypto.getRandomValues(iv); hb.set(iv, 20);
      dv.setFloat64(32, takenAt || Date.now(), true);
      const plain = bytes.slice(i * DK.CHUNK, Math.min(bytes.byteLength, (i + 1) * DK.CHUNK));
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: hb }, seal, plain);
      const f = new Uint8Array(40 + ct.byteLength); f.set(hb, 0); f.set(new Uint8Array(ct), 40);
      out.push(f.buffer);
    }
    return { id: hex(id), frames: out };
  };
  let deskJob = null;                                        // {ws, alive}
  DK.busy = () => !!deskJob;
  DK.send = async () => {
    if (deskJob) return B.say("I'm already sending pictures.");
    if (!DK.relayBase() || DK.carKey().length < 16) return B.say('My photos travel on the same relay as my car. Set up the car link in my settings first.');
    if (!DK.key()) return B.say('Make a desktop key first: in my settings, Party photographer, Desktop photos. Then type it on your computer.');
    const list = await DK.unsent();
    if (!list.length) return B.say((await H().photos()).length ? 'All my pictures are already on your desktop.' : "I don't have any pictures yet.");
    const keys = await DK.derive(DK.key());
    const W = DK.WS || window.WebSocket;
    let ws;
    try { ws = new W(DK.relayBase() + '/photos', ['robot1', DK.carKey()]); } catch (e) { return B.say("I couldn't reach my relay."); }
    const j = deskJob = { ws: ws, alive: true, desk: null, acks: {} };
    ws.binaryType = 'arraybuffer';
    ws.onmessage = (e) => { let m = null; try { m = JSON.parse(e.data); } catch (x) { return; } if (!m) return; if (m.t === 'desk') j.desk = Number(m.n) || 0; if (m.t === 'got' && m.id) { const a = j.acks[m.id]; if (a) a(m); } };
    const dropAcks = () => { Object.keys(j.acks).forEach((k) => { try { j.acks[k](null); } catch (e) { /* ignore */ } }); };
    j.dropAcks = dropAcks;
    const closed = new Promise((r) => { ws.onclose = () => { j.alive = false; dropAcks(); r(); }; ws.onerror = () => {}; });
    const end = () => { if (deskJob === j) deskJob = null; j.alive = false; try { ws.close(); } catch (e) { /* ignore */ } };
    try {
      const t0 = B.now();
      while (j.alive && j.desk == null && B.now() - t0 < 6000) await B.sleep(50);
      if (j.stopped) return 'stopped';
      if (!j.alive && j.desk == null) return B.say("I couldn't reach my relay. Is the internet on?");
      if (!j.desk) return B.say("Your desktop isn't listening. Open Max Photos on your computer, then ask me again.");
      await B.say('Sending ' + list.length + (list.length === 1 ? ' picture' : ' pictures') + ' to your desktop.');
      let done = 0;
      for (const p of list) {
        if (!j.alive) break;
        const bytes = await new Response(p.blob).arrayBuffer();
        const taken = Date.parse(p.at || '') || Math.round(p.id) || Date.now();
        const f = await DK.frames(keys.seal, bytes, taken);
        const got = new Promise((r) => { j.acks[f.id] = r; setTimeout(() => r(null), DK.ACK_MS); });
        for (const fr of f.frames) {
          if (!j.alive) break;
          while (j.alive && ws.bufferedAmount > 256 * 1024) await B.sleep(40);
          try { ws.send(fr); } catch (e) { j.alive = false; break; }
          await B.sleep(DK.GAP_MS);
        }
        const ack = await got;
        delete j.acks[f.id];
        if (ack && ack.ok === false) { j.writeFail = true; break; }
        if (!ack) break;
        B.store.set('deskSent', sent().concat([String(p.id)]).slice(-2000));
        done++;
      }
      if (j.stopped) return 'stopped';                        // a STOP: quiet (the rest go next time)
      if (done === list.length) return B.say('Done! ' + (done === 1 ? 'The picture is' : 'All ' + done + ' pictures are') + ' on your desktop.');
      return B.say('I sent ' + done + ' of ' + list.length + ' pictures. ' + (j.writeFail ? "Your computer couldn't save one: check the Max Photos page." : 'The link dropped; ask me again later and I will send the rest.'));
    } finally { end(); await Promise.race([closed, B.sleep(200)]); }
  };
  DK.stop = () => { const j = deskJob; if (!j) return; j.stopped = true; j.alive = false; deskJob = null; if (j.dropAcks) j.dropAcks(); try { j.ws.close(); } catch (e) { /* ignore */ } };
  B.skill({ id: 'photos to the desktop', busy: () => !!deskJob, stop: () => DK.stop() });

  /* ---------- what people say ---------- */
  const W = '^(?:robot |robo )?(?:please |can you |could you |lets |let us )?';
  B.intent({ name: 'photo: candid on', priority: 43, match: (n) => (new RegExp(W + '(?:take (?:some |lots of |a few )?(?:pictures|photos|pics)(?: by yourself| of everyone| of the party)?|start taking (?:pictures|photos)|be (?:the|our) (?:photographer|party photographer|camera person)|photographer mode|candid mode|paparazzi mode)$').test(n) ? true : null), run: () => P.candid(true) });
  B.intent({ name: 'photo: stop', priority: 66, match: (n) => (candid && new RegExp(W + '(?:stop (?:taking )?(?:pictures|photos|pics)|no more (?:pictures|photos)|photographer off|stop photographer mode|stop the photographer)$').test(n) ? true : null), run: () => P.candid(false) });
  B.intent({ name: 'photo: around', priority: 44, match: (n) => (new RegExp(W + '(?:take (?:some |lots of )?(?:pictures|photos|pics) (?:of (?:us|everyone|everybody) )?(?:all )?around the room|(?:a )?(?:360|three sixty)(?: degree)? (?:photos|pictures|pics|photo)|take (?:pictures|photos) all around)$').test(n) ? true : null), run: () => P.around() });
  // while I turn around the room (no "Bujji" needed): small corrections and "another one here"
  B.wantOpenEars(() => !!around);
  B.intent({ name: 'photo: around left', priority: 67, open: true, match: (n) => (around && /^(?:robot |robo )?(?:please )?(?:turn |go |move )?(?:a (?:little|bit) )?left(?: a (?:little|bit)| a little bit| more)?$/.test(n) ? true : null), run: () => P.aroundWord('left') });
  B.intent({ name: 'photo: around right', priority: 67, open: true, match: (n) => (around && /^(?:robot |robo )?(?:please )?(?:turn |go |move )?(?:a (?:little|bit) )?right(?: a (?:little|bit)| a little bit| more)?$/.test(n) ? true : null), run: () => P.aroundWord('right') });
  B.intent({ name: 'photo: around back', priority: 67, open: true, match: (n) => (around && /^(?:robot |robo )?(?:please )?(?:go back|back one|turn back|back|previous one|the last one again|go back one)$/.test(n) ? true : null), run: () => P.aroundWord('back') });
  B.intent({ name: 'photo: around again', priority: 67, open: true, match: (n) => (around && /^(?:robot |robo )?(?:please )?(?:take )?(?:another one|one more|another)(?: here| please)?$|^(?:take it again|again|retake|one more time)$/.test(n) ? true : null), run: () => P.aroundWord('again') });
  B.intent({ name: 'photo: send desk', priority: 44, match: (n) => (new RegExp(W + '(?:send|put|copy|move) (?:the |my |all the |our )?(?:pictures|photos|pics) (?:to|on|onto) (?:my |the )?(?:desktop|computer|pc|laptop)$').test(n) ? true : null), run: () => DK.send() });
  // owner.js: the pictures leave the phone only for her; turning the car is a move; "another one here" is for anyone
  try {
    const C = B.owner && B.owner.classes;
    if (C) { C.ADMIN.add('photo: send desk'); ['photo: around', 'photo: around left', 'photo: around right', 'photo: around back'].forEach((x) => C.DRIVE.add(x)); C.ALWAYS.add('photo: around again'); }
  } catch (e) { /* ignore */ }
  B.intent({ name: 'photo: group', priority: 43, match: (n) => (new RegExp(W + '(?:(?:take |click |snap )?(?:a |our |the )?group (?:photo|picture|pic|selfie|shot)|everyone (?:together )?(?:photo|picture)|family (?:photo|picture))$').test(n) ? true : null), run: () => P.group() });

  B.settingsSection('Party photographer', (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint('"Bujji, take pictures" = candid photos by myself at good moments (I stay still: put me on the counter). "Bujji, group photo!" = I help everyone fit in, then 3, 2, 1, cheese! Photos stay on this phone (see Helpers to save or delete them). Kids are never recognized. Dim light makes blurry, grainy photos.'));
    box.appendChild(ui.select('One candid photo at most every', 'photoGap', '30', [['15', '15 seconds'], ['30', '30 seconds'], ['60', '1 minute'], ['120', '2 minutes']]));
    box.appendChild(ui.select('Candid photos need at least', 'photoMinFaces', '2', [['1', '1 face'], ['2', '2 faces'], ['3', '3 faces']]));
    // v14.8: desktop photos (her own relay, sealed on this phone)
    box.appendChild(ui.el('h4', { text: 'Desktop photos' }));
    box.appendChild(ui.hint('"Bujji, send the pictures to my desktop" sends my photos to the Max Photos page on your computer, through your own relay, sealed on this phone. One-time setup: make a desktop key here, put its relay code into your relay (DESK_TOKEN), and type the desktop key into Max Photos on your computer.'));
    const info = ui.hint('');
    const show = async () => { const k = DK.key(); info.textContent = k ? 'Desktop key: ' + DK.group(k) + '   Relay code (for DESK_TOKEN): ' + (await DK.relayCode()) : 'No desktop key yet.'; };
    show(); box.appendChild(info);
    const locked = !!(B.owner && B.owner.settingsLocked && B.owner.settingsLocked());
    if (!locked) box.appendChild(ui.row([ui.confirmButton(DK.key() ? 'Make a new desktop key' : 'Make a desktop key', 'Tap again to make it', () => { DK.make(); show(); })]));
    else box.appendChild(ui.hint('(Only Latha can change the desktop key: unlock "Owner mode" above.)'));
  }, 86);
})();
