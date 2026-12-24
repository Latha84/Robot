/*
  Latha's Robot: SEEING (feature C).
  - "Robot, what do you see?": ONE small snapshot (512 px, about 250 tokens, a tiny fraction of a cent) goes to Claude,
    only when asked. The screen flashes so everyone knows a picture was taken. Nothing is saved.
    Claude is told never to identify people or guess names (faces are recognized only on the phone, by the face module).
  - "Robot, find the ball": look, turn a bit, look again, up to one full circle, then stop and say where it is.
  - "Robot, follow me" / "look at me" / "come here": a person finder that runs ON THE PHONE (MediaPipe, no pictures leave
    the phone) steers the car with small moves, at most 4 a second.
  - Safety: any stop word, a tap, a wall, being lifted, losing the person, or 2 minutes = stop. Slow speeds only.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.vision) return;
  const V = B.vision = {};
  const seeCap = B.cap('vision', 60);
  let job = null;                                   // the running look/find/follow job
  const busy = () => !!job;
  const video = () => B.host.video || document.getElementById('cam');
  const onTable = () => !!(B.sensors && B.sensors.table && B.sensors.table());

  /* ---------- a snapshot (only when asked) ---------- */
  V.snapshot = (v, max) => {
    if (B.state.has('privateRoom')) throw new Error('private room: no pictures');   // the daughter's room (kidhelper.js)
    v = v || video();
    const w = v.videoWidth || v.naturalWidth || v.width, h = v.videoHeight || v.naturalHeight || v.height;
    if (!w || !h) throw new Error('camera not ready');
    const k = Math.min(1, (max || 512) / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', 0.7);
    flash();
    return { b64: url.slice(url.indexOf(',') + 1), w: c.width, h: c.height };
  };
  function flash() {
    const f = document.createElement('div');
    f.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:.55;z-index:30;pointer-events:none;transition:opacity .35s';
    document.body.appendChild(f);
    requestAnimationFrame(() => { f.style.opacity = '0'; });
    setTimeout(() => f.remove(), 450);
  }
  const img = (shot) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: shot.b64 } });
  const EYES_SYS = 'You are the eyes of a friendly family robot. You get one photo from the robot\'s camera. ' +
    'Answer in one or two short, simple spoken sentences, with no lists or symbols. Keep it kind and family-friendly. ' +
    'Never identify a person or guess anyone\'s name, age or anything personal: just say "a person" or "someone" and what they are doing or wearing.';

  const PRIVATE_NO = ['No pictures in here! This room is private.', 'My camera is resting in this room. Privacy first!'];
  V.describe = async (question) => {
    if (B.state.has('privateRoom')) return B.say(B.vary('privateNo', PRIVATE_NO));
    const key = B.talk && B.talk.key();
    if (!key) return B.say('I need my thinking key to see. Please add it in my settings.');
    if (!seeCap.ok()) return B.say('My eyes are tired for today. Ask me again tomorrow!');
    let shot;
    try { shot = V.snapshot(); } catch (e) { return B.say("My camera isn't ready yet."); }
    seeCap.use();
    if (B.eyes) B.eyes.state('thinking');
    const mark = B.stopMark ? B.stopMark() : 0, stopped = () => !!(B.stoppedSince && B.stoppedSince(mark));   // v14.7: a STOP: nothing said later
    looking++;
    try {
      const r = await B.talk.once({ key: key, system: EYES_SYS + ' ' + (B.lang ? langHint() : ''), maxTokens: 160, content: [img(shot), { type: 'text', text: question || 'What do you see?' }] });
      if (stopped()) return null;
      if (r.stop === 'refusal') return B.say("Hmm, let's look at something else!");
      return B.say(r.text.replace(/[*_#`]/g, '').trim() || "I'm not sure what that is!");
    } catch (e) { if (stopped() || (B.talk.stopped && B.talk.stopped(e))) return null; return B.say(e.kind === 'credits' ? 'My thinking brain is resting right now.' : "I couldn't see clearly. Try again!"); }
    finally { looking = Math.max(0, looking - 1); if (B.eyes) B.eyes.state('waiting'); }
  };
  // v14.7: while Claude looks at the picture I am busy: a tap or "stop" ends it (and its answer is never said)
  let looking = 0;
  B.skill({ id: 'vision: looking', busy: () => looking > 0, stop: () => { looking = 0; } });
  const langHint = () => { const r = B.lang.replyLang(); return r === 'en' ? '' : 'Answer in ' + B.lang.LANGS[r].name + (B.lang.hasVoice(r) ? ' script.' : ' written in English letters.'); };

  /* ---------- find something: look, turn, look again ---------- */
  const FIND_SCHEMA = { type: 'object', properties: { found: { type: 'boolean' }, where: { type: 'string', enum: ['left', 'center', 'right', 'none'] } }, required: ['found', 'where'], additionalProperties: false };
  V.lookFor = async (thing, signal) => {
    const key = B.talk.key();
    const shot = V.snapshot();
    seeCap.use();
    const r = await B.talk.once({ key: key, signal: signal, maxTokens: 60, schema: FIND_SCHEMA,
      system: 'You help a small robot find things with its camera. Say if the thing is in the photo, and where: left, center or right of the photo. Be strict: only found if you can really see it.',
      content: [img(shot), { type: 'text', text: 'Is there ' + thing + ' in this photo?' }] });
    return r.json || { found: false, where: 'none' };
  };
  V.find = async (thing) => {
    thing = String(thing || '').trim().slice(0, 60);
    if (!thing) return B.say('What should I look for?');
    if (B.state.has('privateRoom')) return B.say(B.vary('privateNo', PRIVATE_NO));
    if (!B.talk || !B.talk.key()) return B.say('I need my thinking key to look for things.');
    if (busy()) V.stop('new job');
    const j = job = { kind: 'find', ctrl: new AbortController(), until: B.now() + 90000 };
    const car = B.car.available() && !onTable();          // on a table I look once, without turning (Wave 1, C1)
    const steps = car ? Math.min(12, Number(B.setting('findSteps', 10)) || 10) : 1;
    if (B.eyes) B.eyes.badge('job', 'Looking for ' + thing, '#ffd36f');
    B.say(car ? 'Okay! Let me look around for ' + thing + '.' : 'Let me look for ' + thing + '.');
    let sign = Number(B.store.get('steerSign', 1)) || 1;
    try {
      for (let i = 0; i < steps && job === j; i++) {
        if (seeCap.left() <= 0) { await B.say('My eyes are tired for today.'); break; }
        if (B.eyes) B.eyes.state('thinking');
        const r = await V.lookFor(thing, j.ctrl.signal);
        if (job !== j) return;
        if (r.found) {
          // turn toward it once if it's at the side
          if (car && r.where !== 'center') { await B.car.send({ c: 'turn', deg: (r.where === 'left' ? -18 : 18) * sign }, 'brain'); await B.sleep(900); }
          if (B.eyes) B.eyes.mood('victory');
          await B.say('Found it! ' + cap(thing) + ' is right ' + (r.where === 'center' || car ? 'there, in front of me!' : 'there, on the ' + r.where + '!'));
          return 'found';
        }
        if (!car) break;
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
    } finally { if (job === j) end(); }
  };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  /* ---------- the person finder, on the phone (MediaPipe, pinned + checked) ---------- */
  let detector = null, detLoading = null;
  // perf-lab P06: model files come from this phone's kept copy (B.libs.data) after the first time; if that fails,
  // the model is read from its address exactly as before.
  const model = async (url) => { try { const b = new Uint8Array(await B.libs.data(url)); return { get modelAssetBuffer() { return b.slice(); } }; } catch (e) { return { modelAssetPath: url }; } };
  V.detectOverride = null;                          // tests put a pretend finder here
  let mpLoading = null;
  V.mediapipe = () => mpLoading || (mpLoading = (async () => {
    const L = B.libs.MEDIAPIPE;
    const [bundle, loader, wasm] = await Promise.all([B.libs.blobUrl(L.bundle, L.bundleSri, 'text/javascript'), B.libs.blobUrl(L.loader, L.loaderSri, 'text/javascript'), B.libs.blobUrl(L.wasm, L.wasmSri, 'application/wasm')]);
    return { mp: await import(bundle), fileset: { wasmLoaderPath: loader, wasmBinaryPath: wasm } };
  })().catch((e) => { mpLoading = null; throw e; }));
  // Body poses (for "first hand up" in games): up to 8 people, 33 points each (0..1 picture units)
  let poser = null, poseLoading = null, poseTs = 0;
  V.posesOverride = null;
  V.poses = async (v) => {
    if (B.state.has('privateRoom')) return [];          // no camera work at all in her room (Wave 1)
    v = v || video();
    if (V.posesOverride) return V.posesOverride(v);
    if (!poser) poser = await (poseLoading || (poseLoading = (async () => {
      const { mp, fileset } = await V.mediapipe();
      const m = await model(B.libs.MEDIAPIPE.pose);
      const o = (d) => ({ baseOptions: Object.assign({ delegate: d }, m), runningMode: 'VIDEO', numPoses: 8, minPoseDetectionConfidence: 0.4 });
      try { return await mp.PoseLandmarker.createFromOptions(fileset, o('GPU')); } catch (e) { return mp.PoseLandmarker.createFromOptions(fileset, o('CPU')); }
    })().catch((e) => { poseLoading = null; throw e; })));
    let ts = performance.now(); if (ts <= poseTs) ts = poseTs + 1; poseTs = ts;
    const r = poser.detectForVideo(v, ts);
    return (r.landmarks || []).map((lm) => { const xs = lm.map((p) => p.x), ys = lm.map((p) => p.y); const x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys); return { lm: lm, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, x0: x0, y0: y0 }; });
  };
  // Faces with expressions (the party photographer): smile, eyes open, looking at me. Up to 12 faces, 0..1 picture units
  // (a face cut off at the picture's edge reaches past 0 or 1). Runs on the phone; nothing leaves it.
  let marker = null, markLoading = null;
  V.faceMarksOverride = null;                       // tests: pretend faces
  V.faceMarks = async (img) => {
    if (V.faceMarksOverride) return V.faceMarksOverride(img);
    if (B.state.has('privateRoom')) return [];
    if (!marker) marker = await (markLoading || (markLoading = (async () => {
      const { mp, fileset } = await V.mediapipe();
      const m = await model(B.libs.MEDIAPIPE.face);
      const o = (d) => ({ baseOptions: Object.assign({ delegate: d }, m), runningMode: 'IMAGE', numFaces: 12, outputFaceBlendshapes: true, minFaceDetectionConfidence: 0.4 });
      try { return await mp.FaceLandmarker.createFromOptions(fileset, o('GPU')); } catch (e) { return mp.FaceLandmarker.createFromOptions(fileset, o('CPU')); }
    })().catch((e) => { markLoading = null; throw e; })));
    const r = marker.detect(img);
    return (r.faceLandmarks || []).map((lm, i) => {
      const xs = lm.map((p) => p.x), ys = lm.map((p) => p.y), bs = {};
      ((r.faceBlendshapes && r.faceBlendshapes[i] && r.faceBlendshapes[i].categories) || []).forEach((c) => { bs[c.categoryName] = c.score; });
      const g = (k) => bs[k] || 0, x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
      const smile = (g('mouthSmileLeft') + g('mouthSmileRight')) / 2;
      return { x0: x0, y0: y0, x1: x1, y1: y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, smile: smile,
        eyesOpen: 1 - Math.max(g('eyeBlinkLeft'), g('eyeBlinkRight')),
        looking: 1 - Math.max(g('eyeLookOutLeft'), g('eyeLookOutRight'), g('eyeLookInLeft'), g('eyeLookInRight'), g('eyeLookUpLeft'), g('eyeLookDownLeft')),
        laugh: g('jawOpen') * (smile > 0.3 ? 1 : 0.3) };
    });
  };
  // perf-lab P08: download what the person finder needs (no start yet: that is the part that holds the phone)
  V.prefetch = () => Promise.all([V.mediapipe(), B.libs.data ? B.libs.data(B.libs.MEDIAPIPE.person) : null]).catch(() => null);
  V.loadDetector = () => detLoading || (detLoading = (async () => {
    const L = B.libs.MEDIAPIPE;
    const { mp, fileset } = await V.mediapipe();
    const m = await model(L.person);
    const opts = (delegate) => ({ baseOptions: Object.assign({ delegate: delegate }, m), scoreThreshold: 0.4, categoryAllowlist: ['person'], runningMode: 'VIDEO', maxResults: 10 });
    try { detector = await mp.ObjectDetector.createFromOptions(fileset, opts('GPU')); }
    catch (e) { B.log('person finder: no GPU, using the CPU'); detector = await mp.ObjectDetector.createFromOptions(fileset, opts('CPU')); }
    return detector;
  })().catch((e) => { detLoading = null; throw e; }));
  let lastTs = 0;
  // People in view, as boxes from 0 to 1: [{cx, cy, w, h, score}], biggest first.
  V.persons = async (v) => {
    if (B.state.has('privateRoom')) return [];          // no camera work at all in her room (Wave 1)
    v = v || video();
    if (V.detectOverride) return V.detectOverride(v);
    const d = await V.loadDetector();
    const w = v.videoWidth || v.naturalWidth || v.width, h = v.videoHeight || v.naturalHeight || v.height;
    let ts = performance.now(); if (ts <= lastTs) ts = lastTs + 1; lastTs = ts;
    const res = d.detectForVideo(v, ts);
    return (res.detections || []).map((x) => ({ cx: (x.boundingBox.originX + x.boundingBox.width / 2) / w, cy: (x.boundingBox.originY + x.boundingBox.height / 2) / h, w: x.boundingBox.width / w, h: x.boundingBox.height / h, score: x.categories && x.categories[0] ? x.categories[0].score : 0 }))
      .sort((a, b) => b.w * b.h - a.w * a.h);
  };

  /* ---------- steering: one small move toward the person ---------- */
  // ex < 0: the person is on the picture's left. sign flips if the camera sees things mirrored (it learns this by itself).
  V.steer = (box, sign, mode) => {
    if (!box) return null;
    const ex = (box.cx - 0.5) * 2;
    const near = Number(B.setting('followNear', 0.62)) || 0.62;
    if (Math.abs(ex) > 0.2) return { c: 'move', dir: ex * sign > 0 ? 'r' : 'l', speed: 45, ms: Math.round(B.clamp(140 + 260 * Math.abs(ex), 150, 400)) };
    if (mode === 'face') return null;
    if (box.h < near - 0.1) return { c: 'move', dir: 'f', speed: 55, ms: box.h < near - 0.3 ? 400 : 260 };
    return null;                                     // close enough and centered: wait
  };
  // Pick the same person as last time (closest to where they were), else the biggest.
  V.pickTarget = (boxes, prev) => {
    if (!boxes.length) return null;
    if (!prev) return boxes[0];
    return boxes.slice().sort((a, b) => Math.hypot(a.cx - prev.cx, a.cy - prev.cy) - Math.hypot(b.cx - prev.cx, b.cy - prev.cy))[0];
  };

  // mode: 'follow' (keep up with the person), 'face' (turn to face someone, then stop), 'come' (come to them, then stop)
  V.track = async (mode) => {
    if (!B.car.available()) return B.say(mode === 'follow' ? 'My wheels are not connected, so I can only watch you!' : "My wheels aren't connected right now.");
    if (onTable()) return B.sensors.sayTableNo();          // never on a table (Wave 1, C1)
    if (busy()) V.stop('new job');
    const j = job = { kind: mode, until: B.now() + (mode === 'follow' ? (Number(B.setting('followMin', 2)) || 2) * 60000 : 30000) };
    if (B.eyes) B.eyes.badge('job', mode === 'follow' ? 'Following you' : mode === 'come' ? 'Coming to you' : 'Looking for you', '#7dff9a');
    const spoken = B.say(mode === 'follow' ? "Okay, I'll follow you! Say stop when you want me to stop." : mode === 'come' ? 'Coming!' : 'Where are you?');
    // perf-lab P08: the first time, starting the person finder holds the phone for a moment. The files download
    // while I talk, and the heavy start waits until I finish the sentence, so my mouth never freezes mid-word.
    if (!detector && !V.detectOverride) { V.prefetch(); await Promise.race([spoken, B.sleep(6000)]); if (job !== j) return 'stopped'; }
    try { await V.persons(); } catch (e) { end(); return B.say("My person finder didn't load. Is the internet on?"); }
    let sign = Number(B.store.get('steerSign', 1)) || 1;
    let prev = null, lostAt = 0, scanned = 0, lastSend = 0, wrongWay = 0, lastTurn = null;
    while (job === j) {
      if (B.now() > j.until) { await B.say(mode === 'follow' ? "I'm taking a little break from following." : "I couldn't find you."); break; }
      const why = B.car.check({ c: 'move', dir: 'f' });
      if (why === 'lifted') { await B.sleep(300); continue; }
      let boxes = [];
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));   // perf-lab P08: a drawn frame between looks
      if (job !== j) break;
      try { boxes = await V.persons(); } catch (e) { boxes = []; }
      if (job !== j) break;
      const box = V.pickTarget(boxes, prev);
      if (!box) {
        if (!lostAt) { lostAt = B.now(); B.car.stop('lost'); }
        if (mode !== 'follow' && B.now() - lostAt > 500 && scanned < 9 && B.now() - lastSend > 900) {   // turn a bit and look again
          scanned++; lastSend = B.now();
          await B.car.send({ c: 'turn', deg: 40 }, 'brain');
        }
        if (mode === 'follow' && B.now() - lostAt > 8000) { await B.say('Where did you go?'); break; }
        if (mode !== 'follow' && scanned >= 9) { await B.say("I can't find anyone."); break; }
        await B.sleep(200);
        continue;
      }
      lostAt = 0;
      // learn the camera's left/right: if a turn made the person move the wrong way twice, flip
      if (lastTurn && B.now() - lastTurn.at < 900) {
        const before = Math.abs(lastTurn.ex), after = Math.abs((box.cx - 0.5) * 2);
        if (after > before + 0.08) { if (++wrongWay >= 2) { sign = -sign; B.store.set('steerSign', sign); wrongWay = 0; B.log('steering: flipped left/right'); } }
        else wrongWay = 0;
        lastTurn = null;
      }
      prev = box;
      const cmd = V.steer(box, sign, mode === 'face' ? 'face' : 'follow');
      const st = B.car.status();
      const wall = st.dist != null && st.dist > 0 && st.dist < (mode === 'come' ? 45 : 35);
      if (!cmd || (cmd.dir === 'f' && wall)) {
        if (mode === 'face' || mode === 'come') { B.car.stop('arrived'); if (B.eyes) B.eyes.mood('happy'); await B.say(mode === 'come' ? 'Here I am!' : 'There you are!'); break; }
        await B.sleep(150);
        continue;
      }
      if (B.now() - lastSend >= 250) {
        lastSend = B.now();
        if (cmd.dir === 'l' || cmd.dir === 'r') lastTurn = { at: B.now(), ex: (box.cx - 0.5) * 2 };
        const r = await B.car.send(cmd, 'brain');
        if (r && r.ok === false && r.why === 'wall' && mode === 'follow') await B.sleep(300);
      }
      await B.sleep(120);
    }
    if (job === j) end();
    return 'done';
  };
  V.stop = (reason) => {
    if (!job) return;
    const j = job; job = null;
    if (j.ctrl) try { j.ctrl.abort(); } catch (e) { /* ignore */ }
    B.car.stop(reason || 'vision stop');
    end();
  };
  function end() { job = null; if (B.eyes) { B.eyes.badge('job', null); B.eyes.state('waiting'); } }
  V.busy = busy;
  B.on('stop-all', (e) => { if (job) { const j = job; job = null; if (j.ctrl) try { j.ctrl.abort(); } catch (x) { /* ignore */ } end(); B.log('vision job stopped: ' + ((e && e.reason) || '')); } });

  /* ---------- spoken commands ---------- */
  const W = '^(?:hey |ok |okay )?(?:robot |robo )?(?:please |can you |could you )?';
  B.intent({ name: 'see: describe', priority: 40, match: (n) => (new RegExp(W + '(?:what do you see|what can you see|what are you seeing|what is this|whats this|what am i holding|what is in front of you|describe what you see|look at this)$').test(n) ? true : null), run: (a, ctx) => V.describe(ctx.text) });
  B.intent({ name: 'see: find', priority: 40, match: (n) => { const m = new RegExp(W + '(?:find|look for|search for|where is|wheres|go find) (?:my |the |a |an )?(.{2,40})$').exec(n); return m && !/^(me|someone|everyone|everybody|people)$/.test(m[1]) ? { thing: 'the ' + m[1] } : null; }, run: (a) => V.find(a.thing) });
  B.intent({ name: 'see: follow', priority: 40, match: (n) => (new RegExp(W + '(?:follow me|come with me|follow)$').test(n) ? true : null), run: () => V.track('follow') });
  B.intent({ name: 'see: face me', priority: 40, match: (n) => (new RegExp(W + '(?:look at me|turn to me|face me|turn around and look at me|where am i|find me)$').test(n) ? true : null), run: () => V.track('face') });
  B.intent({ name: 'see: come here', priority: 40, match: (n) => (new RegExp(W + '(?:come here|come to me|come over here)$').test(n) ? true : null), run: () => V.track('come') });
  B.intent({ name: 'see: stop following', priority: 55, match: (n) => (busy() && new RegExp(W + '(?:stop following|stop following me|stop looking|never mind|forget it)$').test(n) ? true : null), run: () => { V.stop('asked'); return B.say('Okay!'); } });

  B.tool({
    name: 'look',
    description: 'Use the robot\'s camera: describe what it sees, find an object (it turns around to look), follow the person, or turn to face the person talking. Only when someone asks.',
    input_schema: { type: 'object', properties: { action: { type: 'string', enum: ['describe', 'find', 'follow', 'face_me', 'come_here'] }, thing: { type: 'string', description: 'For find: the object, e.g. "the red ball"', maxLength: 60 } }, required: ['action'], additionalProperties: false },
    run: (i) => {
      // Wave 1 (I6, C16 a): for a guest in friends mode, no picture to Claude (unless she allows guests' picture
      // questions) and no car moves (unless she said "let them drive"); in her room, never a picture
      const O = B.owner;
      if (B.state.has('privateRoom')) return 'not allowed: no pictures in this room';
      if ((i.action === 'describe' || i.action === 'find') && O && O.guestPictureBlocked && O.guestPictureBlocked()) return 'not allowed: only the owner can ask picture questions right now (friends mode)';
      if (i.action !== 'describe' && O && O.claudeMayDrive && !O.claudeMayDrive()) return 'not allowed: only the owner can make me move right now (friends mode)';
      if (i.action === 'describe') { V.describe(); return 'looking'; }
      if (i.action === 'find') { V.find(i.thing || 'it'); return 'searching'; }
      V.track(i.action === 'follow' ? 'follow' : i.action === 'come_here' ? 'come' : 'face');
      return 'started';
    }
  });

  B.settingsSection('Seeing', (box) => {
    box.appendChild(B.ui.hint('My camera sends a picture to Claude ONLY when you ask "what do you see" or "find the ...". The screen flashes when it does. Following people runs on this phone only.'));
    box.appendChild(B.ui.select('Follow me for at most', 'followMin', '2', [['1', '1 minute'], ['2', '2 minutes'], ['5', '5 minutes']]));
    box.appendChild(B.ui.hint('Pictures left today: ' + seeCap.left() + ' of 60.'));
    box.appendChild(B.ui.row([B.ui.button('Re-learn left and right', () => { B.store.set('steerSign', 1); })]));
  }, 70);
})();
