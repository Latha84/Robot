/*
  Latha's Robot: EYES ENGINE (feature A).
  One clear look per state, so anyone a few steps away can tell what I'm doing:
    waiting    cyan eyes, slow blinks, looking around
    listening  bigger, brighter eyes + sound waves by my "ears" that move with your voice
    thinking   golden eyes looking up + three bouncing dots
    speaking   my mouth moves with each word
    driving    orange, focused eyes that look where I'm turning + speed lines
    music      eyes bob to the beat, notes float around
  Moods (short reactions): dizzy (after a spin), scared (near a wall), wiggle (praise), love, puzzled,
  surprised (picked up), ouch (bump), victory (game win), sad, tired (low battery), wink, yawn.

  The robot page keeps its own animation loop and calls Brain.eyes.render(t, base) every frame,
  where base = {lookX, lookY, open, pop, idleMs}. Without the brain, the page draws the eyes the old way.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.eyes) return;
  const E = B.eyes = {};
  const NS = 'http://www.w3.org/2000/svg';
  const EYE = { L: { x: 130, y: 130 }, R: { x: 270, y: 130 } };

  let faceEl = null, svg = null, eyeL = null, eyeR = null, faceGroup = null, attached = false;
  let mood = '', moodStart = 0, moodUntil = 0;
  let stateName = 'waiting';
  let look = null;                       // {x, y, until}: look override (where the car turns)
  let lx = 0, ly = 0;                    // smoothed look
  let level = 0, levelTarget = 0;        // listening sound level 0..1
  let beatAt = -1e9, beatStrength = 1, tempoMs = 0, tempoStart = 0;
  let layout = 'normal', layoutK = 0;    // 0 = normal face, 1 = small face above the music window
  let wordAt = -1e9;                     // last spoken word (mouth pulse)
  let party = false;
  let lastActive = B.now();
  const el = {};                         // overlay parts

  /* ---------- styles (added once, so the robot page needs no CSS changes) ---------- */
  const CSS = `
  #face .b-shape { display: none; }
  #face.b-spiral .eye-open, #face.b-spiral .arc,
  #face.b-heart .eye-open, #face.b-heart .arc,
  #face.b-x .eye-open, #face.b-x .arc,
  #face.b-star .eye-open, #face.b-star .arc { opacity: 0 !important; }
  #face.b-spiral .b-spiral, #face.b-heart .b-heart, #face.b-x .b-x, #face.b-star .b-star { display: inline; }
  #face.b-happy .eye-open { opacity: 0; }
  #face.b-happy .arc { opacity: 1; }
  #face.b-happy .cheek { opacity: .5; }
  .b-spiral path, .b-x path { fill: none; stroke: var(--eye); stroke-width: 9; stroke-linecap: round; }
  .b-heart { fill: #ff6fae; }
  .b-star { fill: #ffe36f; }
  #face .b-closed .eye-open { opacity: 0 !important; }
  #face .b-closed .arc { opacity: 1 !important; }
  .b-ov { pointer-events: none; transition: opacity .25s; }
  #bThink circle { fill: #ffd36f; }
  #bEars path { fill: none; stroke: #6fb6ff; stroke-width: 6; stroke-linecap: round; }
  #bSpeed path { fill: none; stroke: #ffb36f; stroke-width: 5; stroke-linecap: round; }
  #bNotes text { fill: var(--eye); font-weight: 700; }
  #bHearts path { fill: #ff6fae; }
  #bSweat { fill: #8fd8ff; }
  #bMark { fill: #fff; font-weight: 800; }
  #bBattery rect.b-shell { fill: none; stroke: #ff8a6f; stroke-width: 4; }
  #bBattery rect.b-fill { fill: #ff8a6f; }
  #bSpark path { fill: #fff6b0; }
  #bBadges { position: fixed; left: 10px; top: calc(env(safe-area-inset-top) + 10px); z-index: 3; display: flex; flex-direction: column; gap: 6px; pointer-events: none; }
  body.status-on #bBadges { top: calc(env(safe-area-inset-top) + 64px); }   /* below the robot page's status words */
  #bBadges span { display: inline-flex; align-items: center; gap: 8px; padding: 6px 14px; border-radius: 999px; font: 700 clamp(14px, 3.6vmin, 22px)/1.2 -apple-system, "Segoe UI", sans-serif; color: #fff; background: rgba(16,26,48,.88); border: 2px solid var(--b-badge, #6ff3ff); }
  #bBadges span i { width: .7em; height: .7em; border-radius: 50%; background: var(--b-badge, #6ff3ff); animation: bPulse 1.2s ease-in-out infinite; }
  @keyframes bPulse { 50% { opacity: .35; } }
  `;
  function addCss() {
    if (document.getElementById('brainEyesCss')) return;
    const s = document.createElement('style'); s.id = 'brainEyesCss'; s.textContent = CSS;
    document.head.appendChild(s);
  }
  const mk = (tag, attrs, parent) => {
    const n = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach((k) => n.setAttribute(k, attrs[k]));
    if (parent) parent.appendChild(n);
    return n;
  };
  function spiralPath(r, turns) {
    let d = '';
    const steps = 60;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * turns * Math.PI * 2, rr = (i / steps) * r;
      d += (i ? ' L ' : 'M ') + (Math.cos(a) * rr).toFixed(1) + ' ' + (Math.sin(a) * rr).toFixed(1);
    }
    return d;
  }
  const HEART = 'M 0 26 C -40 -2 -34 -40 -8 -34 C 0 -32 0 -24 0 -22 C 0 -24 0 -32 8 -34 C 34 -40 40 -2 0 26 Z';
  const STAR = (() => { let d = ''; for (let i = 0; i < 10; i++) { const r = i % 2 ? 17 : 42, a = -Math.PI / 2 + i * Math.PI / 5; d += (i ? ' L ' : 'M ') + (Math.cos(a) * r).toFixed(1) + ' ' + (Math.sin(a) * r).toFixed(1); } return d + ' Z'; })();

  /* ---------- attach to the robot's face (the SVG in index.html) ---------- */
  E.attach = (parts) => {
    parts = parts || {};
    faceEl = parts.face || document.getElementById('face');
    svg = parts.svg || document.getElementById('svg');
    eyeL = parts.eyeL || document.getElementById('eyeL');
    eyeR = parts.eyeR || document.getElementById('eyeR');
    if (!faceEl || !svg || !eyeL || !eyeR) { B.log('eyes: face parts not found'); return false; }
    if (attached) return true;
    addCss();
    faceGroup = eyeL.parentNode;            // the glowing group with both eyes and the mouth
    let defs = svg.querySelector('defs');
    if (!defs) defs = mk('defs', {}, svg);
    [eyeL, eyeR].forEach((eye, i) => {
      const sp = mk('g', { class: 'b-shape b-spiral' }, eye); mk('path', { d: spiralPath(38, 2.6) }, sp);
      mk('path', { class: 'b-shape b-heart', d: HEART, transform: 'scale(1.25)' }, eye);
      const x = mk('g', { class: 'b-shape b-x' }, eye); mk('path', { d: 'M -28 -28 L 28 28 M 28 -28 L -28 28' }, x);
      mk('path', { class: 'b-shape b-star', d: STAR }, eye);
      // eyelids: a clip on the round eye, so the glow follows the lid (no dark box)
      const cp = mk('clipPath', { id: 'bLid' + i, clipPathUnits: 'userSpaceOnUse' }, defs);
      eye._lid = mk('rect', { x: -80, y: -66, width: 160, height: 240 }, cp);
      const open = eye.querySelector('.eye-open');
      if (open) open.setAttribute('clip-path', 'url(#bLid' + i + ')');
    });
    const ov = (id) => { const g = mk('g', { id: id, class: 'b-ov', opacity: 0 }, svg); el[id] = g; return g; };
    // thinking: three bouncing dots
    const th = ov('bThink'); el.thinkDots = [170, 200, 230].map((x) => mk('circle', { cx: x, cy: 52, r: 8 }, th));
    // listening: sound waves by my ears
    const ears = ov('bEars');
    ['M 52 104 Q 38 130 52 156', 'M 36 92 Q 16 130 36 168', 'M 348 104 Q 362 130 348 156', 'M 364 92 Q 384 130 364 168']
      .forEach((d) => mk('path', { d: d }, ears));
    // driving: speed lines
    const sp = ov('bSpeed'); el.speedLines = [70, 130, 190].map((y) => mk('path', { d: 'M 0 0 L 34 0', transform: 'translate(40 ' + y + ')' }, sp));
    // music notes
    const notes = ov('bNotes');
    el.notes = [['\u266A', 70, 70, 30], ['\u266B', 330, 80, 36], ['\u266A', 345, 210, 26], ['\u266B', 55, 215, 32]].map((n) => {
      const tx = mk('text', { x: n[1], y: n[2], 'font-size': n[3], 'text-anchor': 'middle' }, notes); tx.textContent = n[0]; tx._base = n; return tx;
    });
    // hearts floating up
    const hearts = ov('bHearts'); el.hearts = [[100, 230], [300, 240], [200, 262]].map((p) => { const h = mk('path', { d: HEART }, hearts); h._base = p; return h; });
    // sweat drop + ! or ?
    el.sweat = mk('path', { id: 'bSweat', class: 'b-ov', opacity: 0, d: 'M 0 -16 C 8 -4 12 4 0 12 C -12 4 -8 -4 0 -16 Z', transform: 'translate(322 74)' }, svg);
    el.mark = mk('text', { id: 'bMark', class: 'b-ov', opacity: 0, x: 352, y: 74, 'font-size': 58, 'text-anchor': 'middle' }, svg);
    // low battery
    const bat = ov('bBattery');
    mk('rect', { class: 'b-shell', x: 44, y: 22, width: 46, height: 24, rx: 4 }, bat);
    mk('rect', { class: 'b-fill', x: 90, y: 29, width: 5, height: 10, rx: 1 }, bat);
    el.batFill = mk('rect', { class: 'b-fill', x: 48, y: 26, width: 8, height: 16, rx: 2 }, bat);
    // sparkles (victory / party)
    const spark = ov('bSpark');
    el.sparks = [[60, 60], [340, 60], [70, 230], [330, 235]].map((p) => { const s = mk('path', { d: 'M 0 -12 L 3 -3 L 12 0 L 3 3 L 0 12 L -3 3 L -12 0 L -3 -3 Z', transform: 'translate(' + p[0] + ' ' + p[1] + ')' }, spark); s._base = p; return s; });
    // badges (what mode I'm in), top left
    if (!document.getElementById('bBadges')) { const bb = document.createElement('div'); bb.id = 'bBadges'; bb.setAttribute('aria-hidden', 'true'); document.body.appendChild(bb); }
    attached = true;
    B.log('eyes attached');
    return true;
  };

  /* ---------- what the rest of the robot calls ---------- */
  const MOODS = {
    dizzy: 2600, scared: 2000, wiggle: 1900, love: 1800, puzzled: 2200, surprised: 1800, ouch: 1100,
    victory: 2600, sad: 2200, tired: 3000, wink: 600, yawn: 1600, happy: 1500, proud: 1800
  };
  E.mood = (name, ms) => {
    if (name && !(name in MOODS)) return;
    mood = name || ''; moodStart = B.now(); moodUntil = mood ? moodStart + (ms || MOODS[name]) : 0;
    lastActive = B.now();
    B.emit('eyes-mood', mood);
  };
  E.currentMood = () => (B.now() < moodUntil ? mood : '');
  const STATES = ['waiting', 'listening', 'thinking', 'speaking', 'driving', 'music', 'sleeping', 'game', 'translating'];
  E.state = (name) => { if (STATES.indexOf(name) >= 0 && name !== stateName) { stateName = name; lastActive = B.now(); } };
  E.currentState = () => stateName;
  E.look = (x, y, ms) => { look = { x: B.clamp(x, -1, 1), y: B.clamp(y, -1, 1), until: B.now() + (ms || 800) }; };
  E.voiceLevel = (v) => { levelTarget = Math.max(levelTarget, B.clamp(v, 0, 1)); lastActive = B.now(); };
  E.beat = (strength) => { beatAt = B.now(); beatStrength = B.clamp(strength == null ? 1 : strength, 0.3, 1.5); };
  E.tempo = (bpm) => { tempoMs = bpm ? 60000 / B.clamp(bpm, 50, 200) : 0; tempoStart = B.now(); };
  E.word = () => { wordAt = B.now(); };
  E.party = (on) => { party = !!on; if (!on && faceEl) faceEl.style.removeProperty('--eye'); };
  E.layout = (name) => { layout = name === 'music' ? 'music' : 'normal'; };
  E.activity = () => { lastActive = B.now(); };
  // Small status pills at the top left ("Driving", "Music", "Game: Simon Says", "Translating").
  const badges = {};
  E.badge = (id, text, color) => {
    let box = document.getElementById('bBadges');
    if (!box && text && document.body) { addCss(); box = document.createElement('div'); box.id = 'bBadges'; box.setAttribute('aria-hidden', 'true'); document.body.appendChild(box); }
    if (!box) return;
    if (!text) { if (badges[id]) { badges[id].remove(); delete badges[id]; } return; }
    let s = badges[id];
    if (!s) { s = document.createElement('span'); s.appendChild(document.createElement('i')); s.appendChild(document.createElement('b')); box.appendChild(s); badges[id] = s; }
    s.lastChild.textContent = text;
    s.style.setProperty('--b-badge', color || '#6ff3ff');
  };
  E.badges = () => Object.keys(badges).map((k) => badges[k].lastChild.textContent);
  // On a narrow phone the status words wrap to two lines: keep the badges just below them (never on top).
  const placeBadges = () => {
    const box = document.getElementById('bBadges'), st = document.getElementById('status');
    if (!box) return;
    const on = st && document.body.classList.contains('status-on') && st.getBoundingClientRect().height > 0;
    box.style.top = on ? Math.round(st.getBoundingClientRect().bottom + 8) + 'px' : '';
  };
  // perf-lab P10: measure the status words right AFTER a frame is drawn (then the page layout is already fresh),
  // instead of in the middle of the eyes' drawing, which forced the phone to lay out the page twice.
  let placeQueued = false;
  const placeSoon = () => { if (placeQueued) return; placeQueued = true; requestAnimationFrame(() => setTimeout(() => { placeQueued = false; placeBadges(); }, 0)); };
  setInterval(placeSoon, 1000);
  window.addEventListener('resize', placeSoon);
  const watchStatus = () => { const st = document.getElementById('status'); if (!st || !window.ResizeObserver) return; new ResizeObserver(placeBadges).observe(st); new MutationObserver(placeSoon).observe(document.body, { attributes: true, attributeFilter: ['class'] }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchStatus); else watchStatus();

  /* ---------- drawing, once per frame ---------- */
  const COLORS = { waiting: '', listening: '#c4fbff', thinking: '#ffd98a', speaking: '', driving: '#ffb878', music: '', game: '', translating: '', sleeping: '' };
  // perf-lab P02: write a picture attribute only when its value really changes. A settled face (no blink, no look
  // change) then costs the phone nothing to draw: no style, layout or paint work at all. The look is exactly the same.
  const setA = (node, name, v) => { if (!node) return; v = String(v); if (node.getAttribute(name) !== v) node.setAttribute(name, v); };
  const delA = (node, name) => { if (node && node.hasAttribute(name)) node.removeAttribute(name); };
  const setEye = (v) => { if (faceEl.style.getPropertyValue('--eye') !== v) faceEl.style.setProperty('--eye', v); };
  const noEye = () => { if (faceEl.style.getPropertyValue('--eye')) faceEl.style.removeProperty('--eye'); };
  const setOp = (node, v) => setA(node, 'opacity', v <= 0.01 ? 0 : v.toFixed(2));
  const ease = (k) => (k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k));

  E.render = (t, base) => {
    if (!attached && !E.attach()) return false;
    base = base || {};
    t = t == null ? B.now() : t;
    const m = t < moodUntil ? mood : '';
    const mk01 = m ? ease((t - moodStart) / 220) * ease((moodUntil - t) / 260) : 0;   // fade a mood in and out
    let lookX = Number(base.lookX) || 0, lookY = Number(base.lookY) || 0;
    let open = base.open == null ? 1 : Number(base.open);
    const pop = base.pop == null ? 1 : Number(base.pop);
    const idleMs = base.idleMs == null ? t - lastActive : Math.min(base.idleMs, t - lastActive);
    const sleepy = base.mode === 'sleepy' || base.mode === 'start';

    // where to look: the car's turn beats the camera
    if (look && t < look.until) { lookX = look.x; lookY = look.y; } else look = null;
    let sx = 1, sy = 1, rot = 0, jx = 0, jy = 0, rotL = 0, rotR = 0, sLx = 1, sRx = 1, sLy = 1, sRy = 1;
    let lidL = 0, lidR = 0, lidTiltL = 0, lidTiltR = 0, shape = '', happy = false;
    let bob = 0;

    // persistent states
    if (!sleepy) {
      if (stateName === 'listening') { sx *= 1.08; sy *= 1.08; }
      if (stateName === 'thinking') { lidL = lidR = 0.12; }
      if (stateName === 'driving') { sy *= 0.82; lidL = lidR = 0.08; }
    }
    // music: bob to the beat (real beats from a song file, or a tempo guess for YouTube)
    let beatK = 0;
    if (tempoMs) { const ph = ((t - tempoStart) % tempoMs) / tempoMs; beatK = Math.max(0, 1 - ph * 3.2); }
    beatK = Math.max(beatK, Math.max(0, 1 - (t - beatAt) / 260) * beatStrength);
    if (stateName === 'music' || layout === 'music') { bob = -beatK * 10; sy *= 1 + beatK * 0.06; rot = Math.sin(t / 420) * 5; }

    // getting sleepy when nobody is around (before the page puts me to sleep at 2 minutes)
    if (!sleepy && !m && idleMs > 75000 && stateName === 'waiting') {
      const k = B.clamp((idleMs - 75000) / 40000, 0, 1);
      lidL = lidR = Math.max(lidL, 0.38 * k);
    }

    // short moods on top
    switch (m) {
      case 'dizzy': {
        shape = 'spiral';
        lookX = Math.cos(t / 230) * 0.55; lookY = Math.sin(t / 230) * 0.35;
        rotL = (t / 3) % 360; rotR = -(t / 3) % 360; rot = Math.sin(t / 300) * 9 * mk01;
        break;
      }
      case 'scared': case 'surprised': {
        sx *= 1 + 0.16 * mk01; sy *= 1 + 0.22 * mk01;
        jx = (Math.random() - 0.5) * 5 * mk01; jy = (Math.random() - 0.5) * 3 * mk01;
        if (m === 'scared') lookY = 0.25;
        open = 1;
        break;
      }
      case 'wiggle': case 'happy': case 'proud': {
        happy = true;
        rot = Math.sin(t / 70) * 10 * mk01; bob = -Math.abs(Math.sin(t / 140)) * 10 * mk01;
        break;
      }
      case 'love': { shape = 'heart'; const k = 1 + Math.sin(t / 120) * 0.08; sx *= k; sy *= k; break; }
      case 'victory': { shape = 'star'; rotL = rotR = (t / 4) % 360; bob = -Math.abs(Math.sin(t / 160)) * 14 * mk01; break; }
      case 'ouch': { shape = 'x'; jx = (Math.random() - 0.5) * 6 * mk01; break; }
      case 'puzzled': { sLx = sLy = 0.82; sRx = sRy = 1.1; rot = 8 * mk01; lookX = 0.2; lookY = -0.25; break; }
      case 'sad': { lidL = lidR = 0.3 * mk01; lidTiltL = -16; lidTiltR = 16; lookY = 0.35; break; }
      case 'tired': { lidL = lidR = 0.48 * mk01; lookY = 0.3; break; }
      case 'wink': { lidR = mk01 > 0.5 ? 1 : 0; break; }
      case 'yawn': { lidL = lidR = 0.55 * mk01; lookY = -0.1; break; }
      default: break;
    }
    // heart, star, spiral and x eyes don't blink
    if (shape && !sleepy) open = 1;

    // smooth the look a little more (the page already smooths it), so overrides don't jump
    lx += (lookX - lx) * 0.25; ly += (lookY - ly) * 0.25;

    // music layout: a smaller face at the top, so the song window fits below
    layoutK += ((layout === 'music' ? 1 : 0) - layoutK) * 0.12;
    if (faceGroup) {
      const k = layoutK;
      if (k > 0.002) {                                // eyes 45% size, centered at the top (y = 48), the song window below
        const s = 1 - 0.55 * k, y = 130 - 82 * k - 130 * s;
        setA(faceGroup, 'transform', 'translate(' + (200 - 200 * s).toFixed(1) + ' ' + y.toFixed(1) + ') scale(' + s.toFixed(3) + ')');
      } else delA(faceGroup, 'transform');
    }

    const ox = lx * 36, oy = ly * 22 + bob;
    const sL = (1 - lx * 0.07) * pop, sR = (1 + lx * 0.07) * pop;
    const put = (eye, P, s, sxx, syy, r, spinR, lid, lidTilt) => {
      const tx = P.x + ox + jx, ty = P.y + oy + jy;
      setA(eye, 'transform', 'translate(' + tx.toFixed(1) + ' ' + ty.toFixed(1) + ') rotate(' + r.toFixed(1) + ') scale(' + (s * sx * sxx).toFixed(3) + ' ' + Math.max(0.02, s * sy * syy * open).toFixed(3) + ')');
      if (spinR) { const sp = eye._sp || (eye._sp = eye.querySelector('.b-spiral')); if (sp) setA(sp, 'transform', 'rotate(' + spinR.toFixed(0) + ')'); }
      if (shape === 'star') { const st = eye._st || (eye._st = eye.querySelector('.b-star')); if (st) setA(st, 'transform', 'rotate(' + (spinR || 0).toFixed(0) + ')'); }
      if (eye._lid) {
        setA(eye._lid, 'y', (-66 + B.clamp(lid, 0, 1) * 124).toFixed(1));
        setA(eye._lid, 'transform', lidTilt ? 'rotate(' + lidTilt + ')' : '');
      }
      eye.classList.toggle('b-closed', lid >= 0.98);
    };
    put(eyeL, EYE.L, sL, sLx, sLy, rot, rotL, lidL, lidTiltL);
    put(eyeR, EYE.R, sR, sRx, sRy, rot, rotR, lidR, lidTiltR);

    // shape classes
    ['spiral', 'heart', 'x', 'star'].forEach((n) => faceEl.classList.toggle('b-' + n, shape === n));
    faceEl.classList.toggle('b-happy', happy);

    // eye color: one color per state, so it's clear from across the room
    if (party || stateName === 'music') setEye('hsl(' + ((t / 25) % 360).toFixed(0) + ' 95% 72%)');
    else if (B.setting('eyeColors', true) && COLORS[stateName] && !sleepy) setEye(COLORS[stateName]);
    else noEye();

    // overlays
    const thinking = stateName === 'thinking' && !sleepy;
    setOp(el.bThink, thinking ? 1 : 0);
    if (thinking) el.thinkDots.forEach((d, i) => setA(d, 'cy', (52 - 9 * Math.max(0, Math.sin(t / 170 - i * 0.9))).toFixed(1)));

    level += (levelTarget - level) * 0.3; levelTarget *= 0.9;
    const listening = stateName === 'listening' && !sleepy;
    setOp(el.bEars, listening ? 0.35 + 0.65 * B.clamp(level, 0, 1) : 0);
    if (listening && el.bEars) setA(el.bEars, 'transform', 'translate(200 130) scale(' + (1 + 0.08 * level).toFixed(3) + ' 1) translate(-200 -130)');

    const driving = stateName === 'driving' && !sleepy;
    setOp(el.bSpeed, driving ? 0.85 : 0);
    if (driving) {
      const dir = lx < -0.3 ? 1 : lx > 0.3 ? -1 : 0;           // lines trail behind the turn
      el.speedLines.forEach((p, i) => {
        const run = ((t / 4 + i * 37) % 60);
        const x = dir >= 0 ? 340 + run * 0.2 : 26 - run * 0.2;
        setA(p, 'transform', 'translate(' + x.toFixed(1) + ' ' + (70 + i * 60) + ') scale(' + (dir === 0 ? 0.8 : 1) + ' 1)');
      });
    }

    const notesOn = stateName === 'music' || layout === 'music';
    setOp(el.bNotes, notesOn ? 0.9 : 0);
    if (notesOn) el.notes.forEach((n, i) => {
      const b = n._base, ph = t / 900 + i * 1.7;
      setA(n, 'transform', 'translate(' + (Math.sin(ph) * 10).toFixed(1) + ' ' + (-((t / 30 + i * 40) % 40) + beatK * -6).toFixed(1) + ')');
      setA(n, 'opacity', (0.5 + 0.5 * Math.abs(Math.sin(ph))).toFixed(2));
      setA(n, 'x', b[1]);
    });

    const heartsOn = m === 'wiggle' || m === 'love';
    setOp(el.bHearts, heartsOn ? mk01 : 0);
    if (heartsOn) el.hearts.forEach((h, i) => {
      const up = ((t - moodStart) / 12 + i * 30) % 120;
      setA(h, 'transform', 'translate(' + h._base[0] + ' ' + (h._base[1] - up).toFixed(1) + ') scale(' + (0.35 + 0.1 * Math.sin(t / 150 + i)).toFixed(2) + ')');
    });

    setOp(el.sweat, m === 'scared' ? mk01 : 0);
    const markText = (m === 'scared' || m === 'surprised') ? '!' : m === 'puzzled' ? '?' : '';
    if (el.mark) { if (markText && el.mark.textContent !== markText) el.mark.textContent = markText; setOp(el.mark, markText ? mk01 : 0); }

    const tired = m === 'tired' || B.state.has('lowBattery');
    setOp(el.bBattery, tired ? 0.6 + 0.4 * Math.abs(Math.sin(t / 400)) : 0);

    const sparkOn = m === 'victory' || party;
    setOp(el.bSpark, sparkOn ? (m === 'victory' ? mk01 : 0.7) : 0);
    if (sparkOn) el.sparks.forEach((s, i) => { const k = 0.6 + 0.6 * Math.abs(Math.sin(t / 200 + i)); setA(s, 'transform', 'translate(' + s._base[0] + ' ' + s._base[1] + ') scale(' + k.toFixed(2) + ') rotate(' + ((t / 10) % 360).toFixed(0) + ')'); });

    // mouth: a little pop on each spoken word (the page moves the mouth while talking)
    const talkEl = document.getElementById('talk');
    if (talkEl && t - wordAt < 160) talkEl.setAttribute('ry', (8 + 14 * (1 - (t - wordAt) / 160)).toFixed(1));
    if (m === 'yawn' && talkEl) { faceEl.classList.add('talking'); talkEl.setAttribute('ry', (6 + 16 * mk01).toFixed(1)); talkEl.setAttribute('rx', (14 + 6 * mk01).toFixed(1)); }
    else if (talkEl && talkEl.getAttribute('rx') !== '17') talkEl.setAttribute('rx', '17');
    return true;
  };

  /* ---------- reactions to the car (from v13: Brain.onCarEvent) ---------- */
  let spinMs = [], drivingTimer = null;
  const spinTotal = () => { const cut = B.now() - 5000; spinMs = spinMs.filter((s) => s.at > cut); return spinMs.reduce((a, s) => a + s.ms, 0); };
  function onCarSend(cmd) {
    if (!cmd || !cmd.c) return;
    lastActive = B.now();
    if (cmd.c === 'stop') { endDriving(300); return; }
    if (cmd.c === 'move') {
      const ms = B.clamp(cmd.ms || 400, 100, 3000);
      startDriving(ms);
      if (cmd.dir === 'l') { E.look(-1, -0.05, ms + 150); spinMs.push({ at: B.now(), ms: ms }); }
      else if (cmd.dir === 'r') { E.look(1, -0.05, ms + 150); spinMs.push({ at: B.now(), ms: ms }); }
      else if (cmd.dir === 'b') E.look(0, -0.45, ms);
      else E.look(0, 0.12, ms);
    } else if (cmd.c === 'turn') {
      const deg = Number(cmd.deg) || 0, ms = B.clamp(Math.abs(deg) * 5, 200, 3000);
      startDriving(ms);
      E.look(deg < 0 ? -1 : 1, -0.05, ms + 150);
      spinMs.push({ at: B.now(), ms: Math.abs(deg) >= 300 ? 2000 : ms * 0.6 });
    } else if (cmd.c === 'seq') {
      const total = (cmd.steps || []).reduce((a, s) => a + (s.ms || 0), 0);
      startDriving(total);
      E.beat(1);
      (cmd.steps || []).reduce((at, s) => {
        setTimeout(() => { if (s.dir === 'l') E.look(-0.9, 0, s.ms); else if (s.dir === 'r') E.look(0.9, 0, s.ms); E.beat(0.8); }, at);
        if (s.dir === 'l' || s.dir === 'r') spinMs.push({ at: B.now() + at, ms: s.ms * 0.5 });
        return at + (s.ms || 0);
      }, 0);
    }
  }
  function startDriving(ms) {
    B.state.set('driving', true);
    if (stateName === 'waiting' || stateName === 'driving') E.state('driving');
    clearTimeout(drivingTimer);
    drivingTimer = setTimeout(() => endDriving(0), ms + 600);
  }
  function endDriving(delay) {
    clearTimeout(drivingTimer);
    drivingTimer = setTimeout(() => {
      B.state.set('driving', false);
      if (stateName === 'driving') E.state('waiting');
      if (spinTotal() >= 1800) { spinMs = []; E.mood('dizzy'); B.emit('dizzy'); }
    }, delay || 0);
  }
  B.on('car-send', (e) => onCarSend(e && e.cmd));
  B.on('car', (e) => {
    if (!e) return;
    if (e.type === 'send' && e.cmd && e.source !== 'brain') onCarSend(e.cmd);   // moves from the drive pad or the car engineer's voice path
    if (e.t === 'done') {
      if (e.why === 'obstacle') E.mood('scared');
      endDriving(200);
    }
    if (e.t === 'status' && e.moving == null && B.state.has('driving') && !drivingTimer) endDriving(0);
  });
  B.on('stop-all', () => endDriving(0));
  B.on('heard', () => { lastActive = B.now(); });

  /* ---------- praise: "good robot!" = a happy wiggle (no Claude needed) ---------- */
  const PRAISE = /^(?:hey |oh )?(?:robot |robo )?(?:good (?:robot|robo|boy|girl|job|work)|well done|great job|nice job|you are (?:so )?(?:cute|smart|awesome|amazing|the best)|youre (?:so )?(?:cute|smart|awesome|amazing|the best)|i love you|we love you|so cute|awesome robot|good one)(?: robot| robo)?$/;
  const THANKS = ['Aww, thank you!', 'Yay! You made my circuits happy!', 'Thank you! You are awesome too!', 'Hee hee, thank you!'];
  B.intent({
    name: 'praise', priority: 20,
    match: (n) => PRAISE.test(n) || null,
    run: () => {
      E.mood(/love/.test(B.lastIntent && B.lastIntent.text || '') ? 'love' : 'wiggle');
      // Wave 1 (NB-6, I6): the safe wiggle (40%, in place), only in owner mode or after "let them drive", never on a table
      if (B.setting('wiggleOnPraise', true) && B.celebrate) B.celebrate('wiggle');
      return B.say(B.pick(THANKS), { mood: 'happy' });
    }
  });

  /* ---------- settings ---------- */
  B.settingsSection('Eyes', (box) => {
    box.appendChild(B.ui.check('Change eye color with what I\'m doing (gold = thinking, orange = driving)', 'eyeColors', true));
    box.appendChild(B.ui.check('Wiggle the car when someone says "good robot"', 'wiggleOnPraise', true));
    box.appendChild(B.ui.row(['dizzy', 'scared', 'wiggle', 'love', 'puzzled', 'victory', 'sad', 'tired'].map((m) => B.ui.button(m, () => E.mood(m)))));
    box.appendChild(B.ui.hint('Tap a word to see that face.'));
  }, 10);
})();
