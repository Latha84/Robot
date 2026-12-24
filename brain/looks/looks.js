/*
  Bujji's FACES: many faces to choose from (load after eyes.js, looks-list.js and looks-match.js).
  It never changes the eyes engine. It adds small parts to the same face (round eyes, cheeks, mouths, lashes,
  a visor, a bow, a horn...) and moves them with the eyes once per frame, right after Brain.eyes.render().
  Every face keeps the engine's colours, so cyan still means waiting, gold thinking, orange driving.

    Brain.looks.apply(id, {save})   wear a face (save = remember it on this phone)
    Brain.looks.next() / prev() / surprise()
    Brain.looks.openGallery(family) / closeGallery(keep)   the picker sheet (live preview, "yes" keeps, "go back" restores)
    Brain.looks.current()           the face now, from looks-list.js
  Voice: "Bujji, change your face", "Bujji, wear your robot face", "Bujji, show me your faces" (looks-match.js decides).
  Settings: a "Bujji's face" card with big pictures, grouped by family.
  Saved on this phone only: look, lookDaily, lookAccessories, lookFestivals, lookBedtime.
*/
(function () {
  'use strict';
  const B = window.Brain, CAT = window.BujjiLooks, M = window.LooksMatch;
  if (!B || !B.eyes || !CAT || B.looks) return;
  const E = B.eyes, LK = B.looks = {};
  const NS = 'http://www.w3.org/2000/svg';
  const HERE = (() => { const s = document.currentScript && document.currentScript.src; return s ? s.slice(0, s.lastIndexOf('/') + 1) : 'looks/'; })();
  const VER = '1';
  const LIST = CAT.LIST, FAMILIES = CAT.FAMILIES, BY = {};
  LIST.forEach((f) => { BY[f.id] = f; });
  LK.list = LIST; LK.families = FAMILIES; LK.byId = (id) => BY[id] || null;
  const RM = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  /* ---------- styles: one shared file + one file per style (all small; switching is instant) ---------- */
  function addCss() {
    if (document.getElementById('lkCssBase')) return;
    const add = (id, href) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.id = id; l.href = href + '?v=' + VER; l.addEventListener('load', () => { if (cur) paintDefs(); }); document.head.appendChild(l); };
    add('lkCssBase', HERE + 'looks-base.css');
    LIST.map((f) => f.style).filter((s, i, a) => a.indexOf(s) === i).forEach((s) => add('lkCss-' + s, HERE + 'styles/' + s + '.css'));
    const st = document.createElement('style'); st.id = 'lkVars';   // each face's own colours (from looks-list.js)
    st.textContent = LIST.filter((f) => f.vars).map((f) => 'body.lkf-' + f.id + '{' + Object.keys(f.vars).map((k) => k + ':' + f.vars[k]).join(';') + '}').join('\n');
    document.head.appendChild(st);
  }

  /* ---------- tiny drawing helpers ---------- */
  const mk = (tag, attrs, parent) => {
    const n = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach((k) => n.setAttribute(k, attrs[k]));
    if (parent) parent.appendChild(n);
    return n;
  };
  const setA = (el, name, v) => { const c = el.__lk || (el.__lk = {}); if (c[name] !== v) { c[name] = v; el.setAttribute(name, v); } };
  // a picture made of square or round "pixels" from rows of text ("X" = on)
  const cells = (rows, cell, round, gap) => {
    const w = rows[0].length * cell, h = rows.length * cell, g = gap == null ? cell * 0.18 : gap, s = cell - g;
    let d = '';
    rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] === 'X') {
      const px = x * cell - w / 2 + g / 2, py = y * cell - h / 2 + g / 2;
      if (round) { const r = s / 2; d += 'M' + (px).toFixed(1) + ' ' + (py + r).toFixed(1) + 'a' + r + ' ' + r + ' 0 1 0 ' + s + ' 0a' + r + ' ' + r + ' 0 1 0 ' + (-s) + ' 0z'; }
      else d += 'M' + px.toFixed(1) + ' ' + py.toFixed(1) + 'h' + s + 'v' + s + 'h' + (-s) + 'z';
    } });
    return d;
  };
  const SPARK = 'M0 -7 L1.8 -1.8 L7 0 L1.8 1.8 L0 7 L-1.8 1.8 L-7 0 L-1.8 -1.8Z';
  const star5 = (ro, ri) => { let d = ''; for (let i = 0; i < 10; i++) { const r = i % 2 ? ri : ro, a = -Math.PI / 2 + i * Math.PI / 5; d += (i ? 'L' : 'M') + (Math.cos(a) * r).toFixed(1) + ' ' + (Math.sin(a) * r).toFixed(1); } return d + 'Z'; };
  const PX = {
    led: ['.XXXXXXXXX.', 'XXXXXXXXXXX', 'XXXXXXXXXXX', 'XXXXXXXXXXX', 'XXXXXXXXXXX', 'XXXXXXXXXXX', 'XXXXXXXXXXX', 'XXXXXXXXXXX', '.XXXXXXXXX.'],
    eye: ['.XXXXX.', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX', 'XXXXXXX', '.XXXXX.'],
    heart: ['.XX...XX.', 'XXXX.XXXX', 'XXXXXXXXX', 'XXXXXXXXX', '.XXXXXXX.', '..XXXXX..', '...XXX...', '....X....'],
    arc: ['...XXXX...', '..XXXXXX..', '.XXX..XXX.', 'XXX....XXX', 'XX......XX'],
    star: ['....X....', '...XXX...', 'XXXXXXXXX', '.XXXXXXX.', '..XXXXX..', '.XXX.XXX.', '.XX...XX.'],
    x: ['XX....XX', 'XXX..XXX', '.XXXXXX.', '..XXXX..', '.XXXXXX.', 'XXX..XXX', 'XX....XX'],
    sleep: ['X........X', '.XX....XX.', '...XXXX...'],
    mSmile: ['X......X', '.XX..XX.', '...XX...'], mGrin: ['XXXXXXXXXX', 'XXXXXXXXXX', '.XXXXXXXX.', '..XXXXXX..'],
    mTalk: ['.XXXX.', 'XXXXXX', 'XXXXXX', 'XXXXXX', '.XXXX.'], mO: ['.XX.', 'X..X', 'X..X', '.XX.'],
    mWave: ['.X...X...X.', 'X.X.X.X.X.X', '...X...X...'], mPout: ['...XX...', '.XX..XX.', 'X......X'], mFlat: ['XXXXXX'],
    mYawn: ['.XXX.', 'XXXXX', 'XXXXX', 'XXXXX', 'XXXXX', '.XXX.'], mTiny: ['XX', 'XX']
  };

  /* ---------- the face on the page ---------- */
  let face = null, svg = null, eyeL = null, eyeR = null, faceGroup = null, tilt = null, eyesWrap = null, under = null, over = null, kitDefs = null, fxEl = null, festEl = null;
  let cur = null, parts = null, prevId = '', bobAmp = 0, lastExpr = '', lastMouth = '', lastState = '', mini = false;
  function attach() {
    if (svg) return true;
    if (!E.attach || !E.attach()) return false;
    face = document.getElementById('face'); svg = document.getElementById('svg');
    eyeL = document.getElementById('eyeL'); eyeR = document.getElementById('eyeR');
    if (!face || !svg || !eyeL || !eyeR) { svg = null; return false; }
    addCss();
    faceGroup = eyeL.parentNode;                                    // the engine's group (it scales it for the music window)
    tilt = mk('g', { class: 'lk-tilt' }); faceGroup.parentNode.insertBefore(tilt, faceGroup); tilt.appendChild(faceGroup);   // a gentle head tilt, around it
    eyesWrap = mk('g', { class: 'lk-eyes' }); faceGroup.insertBefore(eyesWrap, eyeL); eyesWrap.appendChild(eyeL); eyesWrap.appendChild(eyeR);
    under = mk('g', { class: 'lk-under' }); faceGroup.insertBefore(under, eyesWrap);
    over = mk('g', { class: 'lk-over' }); faceGroup.appendChild(over);
    let defs = svg.querySelector('defs'); if (!defs) defs = mk('defs', {}, svg);
    kitDefs = mk('g', { id: 'lkDefs' }, defs);
    const layer = (cls) => { const d = document.createElement('div'); d.className = cls; d.setAttribute('aria-hidden', 'true'); face.insertBefore(d, svg); return d; };
    fxEl = layer('lk-fx'); festEl = layer('lk-fx lk-fest');
    face.setAttribute('data-expr', 'waiting'); face.setAttribute('data-mouth', 'smile'); face.setAttribute('data-state', 'waiting');
    document.body.classList.toggle('lk-rm', !!RM.matches);
    if (RM.addEventListener) RM.addEventListener('change', () => document.body.classList.toggle('lk-rm', !!RM.matches));
    return true;
  }

  /* ---------- building one face's parts ---------- */
  const EYE_SIZE = { classic: [40, 52], round: [46, 46], oval: [40, 54], big: [50, 62], led: [44, 36], pixel: [42, 48], toon: [44, 54] };
  function clearParts() {
    [eyeL, eyeR].forEach((eye) => eye.querySelectorAll('.lk-p').forEach((n) => n.remove()));
    under.textContent = ''; over.textContent = ''; kitDefs.textContent = '';
    eyesWrap.removeAttribute('clip-path');
    parts = null;
  }
  const follower = (side, parent, extraCls) => { const g = mk('g', { class: 'lk-f' + (extraCls ? ' ' + extraCls : '') }, parent || over); parts.follow.push({ el: g, side: side }); return g; };
  const at = (x, y, parent, cls) => mk('g', { transform: 'translate(' + x + ' ' + y + ')', class: cls || '' }, parent);

  function build(f) {
    clearParts();
    parts = { follow: [], lash: [], sleep: [], iris: [], eq: null, eqH: [], eqY: [], talk: [], size: EYE_SIZE.classic };
    const P = f.parts || {}, X = new Set(P.extras || []), kind = P.eyes || 'classic';
    if (kind === 'classic' && (P.mouth || 'classic') === 'classic' && !X.size) return;   // the old face: nothing to add
    const sz = parts.size = EYE_SIZE[kind] || EYE_SIZE.classic, rx = sz[0], ry = sz[1];
    // things behind the eyes that never move (visor, TV, frames, earmuffs)
    if (X.has('visor')) buildVisor();
    if (X.has('tv')) buildTv();
    if (X.has('neon')) buildNeon();
    if (X.has('earmuffs')) buildEarmuffs();
    [eyeL, eyeR].forEach((eye, i) => buildEye(eye, i ? 'R' : 'L', kind, X, rx, ry));
    if (X.has('visor') || X.has('tv')) eyesWrap.setAttribute('clip-path', 'url(#lkGlass)');
    // things that follow each eye
    ['L', 'R'].forEach((side) => {
      const sg = side === 'L' ? -1 : 1;
      if (X.has('cheeks')) {
        const c = at(sg * (rx * 0.86), ry + 20, follower(side, null, 'lk-cheeks'), 'lk-cheek');
        mk('ellipse', { class: 'blush', rx: 20, ry: 11 }, c);
        const ln = mk('g', { class: 'lines' }, c); [-8, 0, 8].forEach((x) => mk('path', { d: 'M' + (x - 3) + ' 5 L' + (x + 3) + ' -5' }, ln));
        const rb = mk('g', { class: 'rainbow' }, c); [[12, 'r1'], [8.5, 'r2'], [5, 'r3']].forEach((r) => mk('path', { class: r[1], d: 'M' + (-r[0]) + ' 4 A' + r[0] + ' ' + r[0] + ' 0 0 1 ' + r[0] + ' 4' }, rb));
        const pxc = mk('path', { class: 'px', d: cells(['XXX', 'XXX'], 7) }, c); pxc.setAttribute('transform', 'translate(0 2)');
        if (X.has('stickers')) { const s = mk('g', { class: 'sticker' }, c); mk('circle', { r: 12 }, s); mk('path', { class: 'st', d: star5(7, 3), transform: 'translate(' + (sg * 20) + ' -14) rotate(' + (sg * 12) + ')' }, s); }
        if (X.has('freckles')) { const fr = mk('g', { class: 'freckles' }, c); [[-10, -2, 2.6], [-1, 4, 2.4], [9, -3, 2.8], [3, -9, 2]].forEach((p) => mk('circle', { cx: p[0], cy: p[1], r: p[2] }, fr)); }
      }
      if (X.has('brows')) { const b = at(0, -(ry + (kind === 'toon' ? 20 : 18)), follower(side, null, 'lk-brow lk-brow-' + side)); mk('path', { class: 'b', d: 'M -18 3 Q 0 -5 18 3' }, b); }
      if (X.has('shadow')) {   // dress-up eyeshadow: a sparkly band over the eye (a cartoon, not real makeup)
        const g = follower(side, null, 'lk-shadow'); const r1 = rx + 6, r2 = ry + 6, R1 = rx + 17, R2 = ry + 16;
        const p = (a, r, q) => (Math.cos(a) * r).toFixed(1) + ' ' + (Math.sin(a) * q).toFixed(1);
        const a0 = -Math.PI * 0.94, a1 = -Math.PI * 0.06;
        ['s1', 's2', 's3'].forEach((cls, k) => {
          const t0 = a0 + (a1 - a0) * k / 3, t1 = a0 + (a1 - a0) * (k + 1) / 3;
          mk('path', { class: cls, d: 'M' + p(t0, r1, r2) + ' A' + r1 + ' ' + r2 + ' 0 0 1 ' + p(t1, r1, r2) + ' L' + p(t1, R1, R2) + ' A' + R1 + ' ' + R2 + ' 0 0 0 ' + p(t0, R1, R2) + 'Z' }, g);
        });
        const tw = mk('g', { class: 'twinkles' }, g);
        [[-0.75, 1.9], [-0.5, 2.6], [-0.26, 1.7]].forEach((q, k) => { const a = Math.PI * (sg > 0 ? -1 - q[0] : q[0]) ; const ss = at(+(Math.cos(a) * (rx + 11.5)).toFixed(1), +(Math.sin(a) * (ry + 11)).toFixed(1), tw, 'tw tw' + k); mk('path', { d: SPARK, transform: 'scale(' + (q[1] / 2.6).toFixed(2) + ')' }, ss); });
      }
      if (X.has('glasses')) { const g = follower(side, null, 'lk-glasses'); mk('circle', { class: 'lens', r: Math.max(rx, ry) + 11 }, g); mk('path', { class: 'glint', d: 'M ' + (-rx * 0.7) + ' ' + (-ry * 0.62) + ' Q ' + (-rx * 0.2) + ' ' + (-ry - 4) + ' ' + (rx * 0.25) + ' ' + (-ry * 0.86) }, g); mk('path', { class: 'arm', d: 'M ' + (sg * (Math.max(rx, ry) + 11)) + ' -8 L ' + (sg * (Math.max(rx, ry) + 20)) + ' -14' }, g); }
      if (side === 'L') {   // hair clips and the party hat sit on my upper left (the right side is for zzz, ! and sweat)
        const clip = (cls, turn) => { const g = at(-(rx * 0.92), -(ry * 1.16), follower('L', null, 'lk-acc lk-clip ' + cls)); return mk('g', { class: 'sw' }, mk('g', { class: 'in', transform: 'rotate(' + (turn || 0) + ')' }, g)); };
        if (X.has('bow')) { const g = clip('lk-bow', -22); mk('path', { class: 'tail', d: 'M -2 2 L -9 19 L -3 16 L 0 21 L 3 4 Z M 2 2 L 10 18 L 4 16 L 2 20 Z' }, g); mk('path', { class: 'loop', d: 'M 0 0 C -6 -16 -27 -17 -27 -1 C -27 14 -7 13 0 0 Z M 0 0 C 6 -16 27 -17 27 -1 C 27 14 7 13 0 0 Z' }, g); mk('path', { class: 'shine', d: 'M -20 -6 Q -16 -11 -10 -9 M 10 -9 Q 16 -11 20 -6' }, g); mk('circle', { class: 'knot', r: 5.5 }, g); }
        if (X.has('flower')) { const g = clip('lk-flower'); for (let k = 0; k < 5; k++) mk('ellipse', { class: 'petal', cx: 0, cy: -10, rx: 7, ry: 10, transform: 'rotate(' + (k * 72) + ')' }, g); mk('circle', { class: 'mid', r: 6 }, g); }
        if (X.has('starclip')) { const g = clip('lk-starclip', -14); mk('path', { class: 'star', d: star5(15, 6.5) }, g); mk('circle', { class: 'bead', cx: -4, cy: -4, r: 2.6 }, g); }
        if (X.has('moonclip')) { const g = clip('lk-moonclip', -20); mk('path', { class: 'moon', d: 'M 4 -16 A 16 16 0 1 0 4 16 A 9 16 0 0 1 4 -16 Z' }, g); mk('path', { class: 'tiny', d: SPARK, transform: 'translate(15 -12) scale(.75)' }, g); }
        if (X.has('hat')) { const g = mk('g', { class: 'sw' }, mk('g', { class: 'in', transform: 'rotate(-16)' }, at(-rx * 0.28, -(ry + 12), follower('L', null, 'lk-acc lk-hat')))); mk('path', { class: 'cone', d: 'M -19 0 L 0 -36 L 19 0 Q 0 6 -19 0 Z' }, g); mk('path', { class: 'stripe', d: 'M -13.5 -9 L -9 -18 Q 1 -14 11 -19 L 14.5 -10 Q 0 -4 -13.5 -9 Z M -5 -27 L -2.5 -31 Q 1.5 -30 4 -32 L 6 -26 Q 0 -24 -5 -27 Z' }, g); mk('circle', { class: 'pom', cy: -37, r: 6 }, g); mk('path', { class: 'brim', d: 'M -19 0 Q 0 6 19 0' }, g); }
      }
      if (X.has('lashes') || X.has('longlashes')) { /* lashes live in the eye (they blink with it): see buildEye */ }
    });
    // things that follow the middle of the face
    if (X.has('gem')) { const g = at(0, -ry * 0.62, follower('mid', null, 'lk-acc lk-gem')); mk('path', { class: 'g1', d: 'M 0 -8 L 6 0 L 0 8 L -6 0 Z' }, g); mk('path', { class: 'g2', d: 'M 0 -8 L 2.5 -1 L 0 0 L -6 0 Z' }, g); }
    if (X.has('horn')) {
      const g = at(0, -(ry + 7), follower('mid', null, 'lk-horn'));
      mk('circle', { class: 'glow', cy: -16, r: 21 }, g);
      mk('path', { class: 'h1', d: 'M -11 0 L -7.4 -11 L 7.4 -11 L 11 0 Q 0 5 -11 0 Z' }, g);
      mk('path', { class: 'h2', d: 'M -7.4 -11 L -4 -21.5 L 4 -21.5 L 7.4 -11 Z' }, g);
      mk('path', { class: 'h3', d: 'M -4 -21.5 L 0 -33 L 4 -21.5 Z' }, g);
      mk('path', { class: 'tw', d: SPARK, transform: 'translate(10 -32) scale(.8)' }, g);
    }
    if (X.has('glasses')) { const g = follower('mid', null, 'lk-glasses'); const R = Math.max(rx, ry) + 11, half = 70 - R; mk('path', { class: 'bridge', d: 'M ' + (-half) + ' -6 Q 0 -16 ' + half + ' -6' }, g); }
    // the mouth (and the bow tie under it)
    buildMouth(P.mouth || 'classic', X);
    if (X.has('headset')) buildHeadset();
    if (X.has('antenna')) { const g = mk('g', { class: 'lk-antenna' }, under); mk('path', { class: 'rod', d: 'M 200 58 L 200 38' }, g); mk('circle', { class: 'ring', cx: 200, cy: 30, r: 9 }, g); }
    if (X.has('visor') || X.has('tv')) { const sl = mk('rect', { class: 'lk-scan-lines', x: 30, y: 40, width: 340, height: 230, 'clip-path': 'url(#lkGlass)' }, over); sl.setAttribute('fill', 'url(#lkLines)'); }
    paintDefs();
  }

  function buildEye(eye, side, kind, X, rx, ry) {
    const open = eye.querySelector('.eye-open'), shine = open && open.querySelector('.shine');
    if (!open) return;
    if (X.has('halo')) { const h = mk('g', { class: 'lk-p lk-halo' }); [rx + 25, rx + 16, rx + 7].forEach((r, k) => mk('ellipse', { class: 'h' + k, rx: r, ry: r * (ry / rx) * 0.96 + 4 }, h)); eye.insertBefore(h, eye.firstChild); }
    const lens = mk('g', { class: 'lk-p lk-lens lk-lens-' + kind });
    open.insertBefore(lens, shine || null);
    const hi = (cx, cy, r, cls) => mk('circle', { class: cls, cx: cx, cy: cy, r: r }, lens);
    if (kind === 'round') { mk('circle', { class: 'lk-body', r: rx }, lens); hi(-15, -16, 13, 'hi1'); hi(16, 16, 6, 'hi2'); mk('path', { class: 'sp', d: SPARK, transform: 'translate(19 -22)' }, lens); }
    else if (kind === 'oval') { mk('ellipse', { class: 'lk-body', rx: rx, ry: ry }, lens); mk('ellipse', { class: 'hi1', cx: -13, cy: -21, rx: 11, ry: 14 }, lens); hi(14, 21, 6, 'hi2'); mk('path', { class: 'sp', d: SPARK, transform: 'translate(15 -26) scale(1.2)' }, lens); }
    else if (kind === 'big') { mk('rect', { class: 'lk-body', x: -rx, y: -ry, width: rx * 2, height: ry * 2, rx: 44 }, lens); hi(-19, -30, 14, 'hi1'); hi(20, 26, 7, 'hi2'); mk('rect', { class: 'lk-ring', x: -rx, y: -ry, width: rx * 2, height: ry * 2, rx: 44 }, lens); }
    else if (kind === 'led') { mk('path', { class: 'lk-body', d: cells(PX.led, 8, true, 1.6) }, lens); mk('path', { class: 'hi1', d: cells(['XX', 'X.'], 8, true, 1.6), transform: 'translate(-24 -20)' }, lens); }
    else if (kind === 'pixel') { mk('path', { class: 'lk-body', d: cells(PX.eye, 12, false, 1.3) }, lens); mk('path', { class: 'hi1', d: cells(['XX', 'XX'], 9, false, 0.8), transform: 'translate(-15 -22)' }, lens); mk('path', { class: 'hi2', d: cells(['X'], 9, false, 0.8), transform: 'translate(16.5 22.5)' }, lens); }
    else if (kind === 'toon') {
      mk('ellipse', { class: 'lk-sclera', rx: rx, ry: ry }, lens);
      const ir = mk('g', { class: 'lk-iris' }, lens); parts.iris.push({ el: ir, eye: side });
      mk('circle', { class: 'lk-body', r: 27 }, ir); mk('circle', { class: 'pupil', r: 13 }, ir); mk('circle', { class: 'hi1', cx: -8, cy: -9, r: 7 }, ir); mk('circle', { class: 'hi2', cx: 9, cy: 8, r: 3.4 }, ir);
      mk('ellipse', { class: 'lk-outline', rx: rx, ry: ry }, lens);
    }
    // pixel / LED copies of the heart, star, x and happy-arc shapes (the pixel and robot styles show these instead)
    if (kind === 'pixel' || kind === 'led') {
      const round = kind === 'led', c = round ? 7 : 9;
      [['heart', 'b-heart'], ['arc', 'arc'], ['star', 'b-star'], ['x', 'b-x']].forEach((s) => {
        const p = mk('path', { class: 'lk-p lk-px lk-px-' + s[0], d: cells(PX[s[0]], c, round, round ? 1.4 : null) }, eye);
        if (s[0] === 'arc') p.setAttribute('transform', 'translate(0 -6)');
      });
      // sleeping: a little curve of pixels (kept round while the engine squashes my eyes)
      const zs = mk('g', { class: 'lk-p lk-sleep' }, eye); mk('path', { class: 'pxs', d: cells(PX.sleep, c, round, round ? 1.4 : null) }, zs);
      parts.sleep.push({ el: zs, eye: eye });
    }
    // a white shine on heart eyes
    const hh = mk('g', { class: 'lk-p lk-heart-hi' }, eye); mk('ellipse', { cx: -21, cy: -15, rx: 6.5, ry: 8.5, transform: 'rotate(-28 -21 -15)' }, hh); mk('circle', { cx: -9, cy: -26, r: 2.8 }, hh);
    // eyelashes: little ticks on the outer top; they slide down with my eyelid
    if (X.has('lashes') || X.has('longlashes')) {
      const long = X.has('longlashes'), g = mk('g', { class: 'lk-p lk-lash' + (long ? ' long' : '') }, eye);
      const angs = long ? [-166, -146, -126, -106] : [-158, -136, -114];
      angs.forEach((deg) => {
        const a = (side === 'L' ? deg : -180 - deg) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
        const x0 = ca * rx * 0.97, y0 = sa * ry * 0.97, len = long ? 19 : 12;
        const x1 = x0 + ca * len * 0.9, y1 = y0 + sa * len - (long ? 6 : 3), cx = x0 + ca * len * 0.2, cy = y0 + sa * len * 0.9;
        mk('path', { d: 'M ' + x0.toFixed(1) + ' ' + y0.toFixed(1) + ' Q ' + cx.toFixed(1) + ' ' + cy.toFixed(1) + ' ' + (x1 + (side === 'L' ? -2 : 2)).toFixed(1) + ' ' + y1.toFixed(1) }, g);
      });
      parts.lash.push({ el: g, eye: eye, top: ry });
    }
    // closed sleeping eyes (a soft curve, kept round while the engine squashes my eyes for sleep)
    if (kind !== 'pixel' && kind !== 'led' && kind !== 'classic') {
      const g = mk('g', { class: 'lk-p lk-sleep' }, eye); const w = rx * 0.72;
      mk('path', { class: 'c', d: 'M ' + (-w) + ' -4 Q 0 ' + (ry * 0.42) + ' ' + w + ' -4' }, g);
      if (X.has('lashes') || X.has('longlashes')) { const o = side === 'L' ? -1 : 1; mk('path', { class: 'sl', d: 'M ' + (o * w * 0.86) + ' 2 L ' + (o * (w + 9)) + ' 11 M ' + (o * w * 0.5) + ' 8 L ' + (o * (w * 0.62)) + ' 19' }, g); }
      parts.sleep.push({ el: g, eye: eye });
    }
  }

  function buildMouth(set, X) {
    if (set === 'classic') return;
    const pos = follower('mouth', null, 'lk-mouth lk-mouth-' + set);
    const m = mk('g', { class: 'lk-m' }, pos);
    const k = (name) => mk('g', { class: 'k k-' + name }, m);
    const line = (g, d) => mk('path', { class: 'ln', d: d }, g);
    const hole = (g, d, tongue) => { mk('path', { class: 'in', d: d }, g); if (tongue) mk('path', { class: 'tg', d: tongue }, g); mk('path', { class: 'rim', d: d }, g); };
    if (set === 'led') {
      const g = k('led'); parts.eq = [];
      for (let i = 0; i < 7; i++) { const r = mk('rect', { class: 'bar', x: (i - 3) * 11 - 3.5, y: -3.5, width: 7, height: 7, rx: 3.5 }, g); parts.eq.push(r); parts.eqH.push(7); parts.eqY.push(0); }
      const o = k('o'); mk('circle', { class: 'dots', r: 9 }, o);
      const yw = k('yawn'); mk('ellipse', { class: 'dots', rx: 12, ry: 17 }, yw);
      return;
    }
    if (set === 'pixel') {
      const px = (name, rows, cell, cls) => { const g = k(name); mk('path', { class: cls || 'pf', d: cells(rows, cell || 6) }, g); return g; };
      px('smile', PX.mSmile); const gr = px('grin', PX.mGrin); mk('path', { class: 'tgp', d: cells(['XX', 'XX'], 6), transform: 'translate(0 7)' }, gr);
      const t = px('talk', PX.mTalk); parts.talk.push(t.firstChild);
      px('o', PX.mO, 5); px('wave', PX.mWave, 5); px('pout', PX.mPout, 5); px('flat', PX.mFlat, 5).firstChild.setAttribute('transform', 'translate(6 0)');
      px('yawn', PX.mYawn); px('tiny', PX.mTiny, 5);
      return;
    }
    // soft / cat / toon: the same kinds, drawn smoothly
    const big = set === 'toon';
    line(k('smile'), set === 'cat' ? 'M -18 -3 Q -9 9 0 -1 Q 9 9 18 -3' : big ? 'M -24 -6 Q 0 16 24 -6' : 'M -16 -3 Q 0 11 16 -3');
    if (big) { const g = m.lastChild; line(g, 'M -28 -9 Q -25 -5 -22 -8'); line(g, 'M 22 -8 Q 25 -5 28 -9'); }
    const gr = k('grin');
    if (set === 'cat') { line(gr, 'M -18 -5 Q -9 7 0 -3 Q 9 7 18 -5'); hole(gr, 'M -8 1 Q 0 -1 8 1 Q 7 13 0 14 Q -7 13 -8 1 Z', 'M -5 9 Q 0 5 5 9 Q 3 13 0 13 Q -3 13 -5 9 Z'); }
    else if (big) hole(gr, 'M -28 -8 Q 0 -11 28 -8 Q 25 26 0 27 Q -25 26 -28 -8 Z', 'M -13 17 Q 0 6 13 17 Q 8 25 0 25 Q -8 25 -13 17 Z');
    else hole(gr, 'M -21 -6 Q 0 -8 21 -6 Q 19 19 0 20 Q -19 19 -21 -6 Z', 'M -10 12 Q 0 4 10 12 Q 6 18 0 18 Q -6 18 -10 12 Z');
    const tk = k('talk'); const tin = mk('g', { class: 'tk' }, tk); parts.talk.push(tin);
    const tw = big ? 21 : 15, th = big ? 17 : 13;
    hole(tin, 'M ' + (-tw) + ' 0 A ' + tw + ' ' + th + ' 0 1 0 ' + tw + ' 0 A ' + tw + ' ' + th + ' 0 1 0 ' + (-tw) + ' 0 Z', 'M ' + (-tw * 0.55) + ' ' + (th * 0.45) + ' Q 0 ' + (th * 0.05) + ' ' + (tw * 0.55) + ' ' + (th * 0.45) + ' Q ' + (tw * 0.3) + ' ' + (th * 0.95) + ' 0 ' + (th * 0.95) + ' Q ' + (-tw * 0.3) + ' ' + (th * 0.95) + ' ' + (-tw * 0.55) + ' ' + (th * 0.45) + ' Z');
    if (set === 'cat') line(tk, 'M -18 -12 Q -9 -2 0 -10 Q 9 -2 18 -12');
    hole(k('o'), 'M -8 0 A 8 9 0 1 0 8 0 A 8 9 0 1 0 -8 0 Z');
    line(k('wave'), 'M -21 1 q 5.25 -8 10.5 0 t 10.5 0 t 10.5 0 t 10.5 0');
    line(k('pout'), 'M -11 5 Q 0 -5 11 5');
    line(k('flat'), 'M -4 1 Q 5 3 15 -2');
    hole(k('yawn'), 'M -13 0 A 13 18 0 1 0 13 0 A 13 18 0 1 0 -13 0 Z', 'M -8 9 Q 0 4 8 9 Q 5 15 0 15 Q -5 15 -8 9 Z');
    hole(k('tiny'), 'M -5 0 A 5 4.5 0 1 0 5 0 A 5 4.5 0 1 0 -5 0 Z');
    m.setAttribute('transform', 'scale(' + (big ? 1.32 : 1.22) + ')');
    if (X.has('bowtie')) { const g = at(0, 40, pos, 'lk-acc lk-bowtie'); mk('path', { class: 'w', d: 'M 0 0 L -21 -11 Q -25 0 -21 11 Z M 0 0 L 21 -11 Q 25 0 21 11 Z' }, g); mk('rect', { class: 'kn', x: -5, y: -6, width: 10, height: 12, rx: 3 }, g); }
  }

  function buildVisor() {
    const g = mk('g', { class: 'lk-visor' }, under);
    mk('rect', { class: 'pod', x: 33, y: 100, width: 20, height: 60, rx: 9 }, g);
    mk('rect', { class: 'pod', x: 347, y: 100, width: 20, height: 60, rx: 9 }, g);
    mk('rect', { class: 'shell', x: 44, y: 58, width: 312, height: 148, rx: 52, fill: 'url(#lkMetal)' }, g);
    mk('rect', { class: 'glass', x: 58, y: 70, width: 284, height: 124, rx: 40 }, g);
    mk('path', { class: 'glare', d: 'M 84 86 Q 118 76 168 76' }, g);
    [[58, 64 + 14], [342, 78], [58, 186], [342, 186]].forEach((p) => { mk('circle', { class: 'bolt', cx: p[0] === 58 ? 51 : 349, cy: p[1] === 78 ? 82 : 182, r: 3.6 }, g); });
    const sc = mk('g', { class: 'scan-clip', 'clip-path': 'url(#lkGlass)' }, g); mk('rect', { class: 'lk-scan', x: 30, y: 70, width: 16, height: 124 }, sc);
    glassClip(58, 70, 284, 124, 40);
  }
  function buildTv() {
    const g = mk('g', { class: 'lk-tv' }, under);
    mk('path', { class: 'ears', d: 'M 192 54 L 150 34 M 208 54 L 250 34' }, g);
    mk('circle', { class: 'ball', cx: 150, cy: 34, r: 5 }, g); mk('circle', { class: 'ball', cx: 250, cy: 34, r: 5 }, g);
    mk('path', { class: 'dome', d: 'M 182 56 Q 200 40 218 56 Z' }, g);
    mk('rect', { class: 'body', x: 40, y: 54, width: 320, height: 228, rx: 30 }, g);
    mk('rect', { class: 'glass', x: 56, y: 66, width: 288, height: 190, rx: 30 }, g);
    mk('path', { class: 'grill', d: 'M 70 266 H 120 M 70 272 H 120' }, g);
    mk('circle', { class: 'knob', cx: 312, cy: 269, r: 6 }, g); mk('circle', { class: 'knob', cx: 334, cy: 269, r: 6 }, g);
    mk('path', { class: 'glare', d: 'M 78 84 Q 110 74 156 74' }, g);
    glassClip(56, 66, 288, 190, 30);
  }
  function buildNeon() {
    const g = mk('g', { class: 'lk-neon' }, under);
    ['n1', 'n2', 'n3'].forEach((c) => mk('rect', { class: c, x: 42, y: 50, width: 316, height: 222, rx: 30 }, g));
    [[42, 50], [358, 50], [42, 272], [358, 272]].forEach((p) => mk('path', { class: 'pst', d: cells(['.X.', 'XXX', '.X.'], 5), transform: 'translate(' + p[0] + ' ' + p[1] + ')' }, g));
  }
  function buildEarmuffs() {
    const g = mk('g', { class: 'lk-acc lk-earmuffs' }, under);
    mk('path', { class: 'band', d: 'M 52 118 C 58 30 342 30 348 118' }, g);
    const fg = mk('g', { class: 'lk-acc lk-earmuffs' }, over);
    [52, 348].forEach((x) => { mk('circle', { class: 'pad', cx: x, cy: 130, r: 19 }, fg); mk('circle', { class: 'fluff', cx: x - 5, cy: 124, r: 6 }, fg); });
  }
  function buildHeadset() {
    const g = mk('g', { class: 'lk-headset' }, over);
    mk('path', { class: 'band', d: 'M 44 112 Q 52 66 92 52' }, g);
    mk('rect', { class: 'cup', x: 32, y: 108, width: 24, height: 44, rx: 11 }, g);
    mk('path', { class: 'boom', d: 'M 48 150 Q 58 226 136 236' }, g);
    mk('rect', { class: 'mic', x: 132, y: 229, width: 16, height: 13, rx: 6.5 }, g);
  }
  function glassClip(x, y, w, h, r) {
    const cp = mk('clipPath', { id: 'lkGlass', clipPathUnits: 'userSpaceOnUse' }, kitDefs); mk('rect', { x: x, y: y, width: w, height: h, rx: r }, cp);
    const pat = mk('pattern', { id: 'lkLines', width: 6, height: 6, patternUnits: 'userSpaceOnUse' }, kitDefs); mk('rect', { x: 0, y: 0, width: 6, height: 2, fill: '#000', 'fill-opacity': '.38' }, pat);
  }
  // metal colours are written as plain colours (some phones do not repaint gradients when a CSS colour changes)
  function paintDefs() {
    if (!kitDefs || !cur || !(cur.parts && (cur.parts.extras || []).indexOf('visor') >= 0)) return;
    let g = document.getElementById('lkMetal');
    if (!g) { g = mk('linearGradient', { id: 'lkMetal', x1: 0, y1: 0, x2: 0, y2: 1 }, kitDefs); [0, 0.45, 1].forEach((o) => mk('stop', { offset: o }, g)); }
    const cs = getComputedStyle(document.body), v = (n, d) => (cs.getPropertyValue(n) || '').trim() || d;
    const c = [v('--lk-metal1', '#e8eef6'), v('--lk-metal2', '#8d9aab'), v('--lk-metal3', '#39424f')];
    Array.prototype.forEach.call(g.children, (s, i) => s.setAttribute('stop-color', c[i]));
  }

  /* ---------- once per frame, right after the engine draws the eyes ---------- */
  const TR = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)\)\s*(?:rotate\(([-\d.]+)\))?\s*scale\(([-\d.]+)(?:[ ,]+([-\d.]+))?\)/;
  const eyeInfo = (eye, x, y) => { const m = TR.exec(eye.getAttribute('transform') || ''); return m ? { x: +m[1], y: +m[2], r: +(m[3] || 0), sx: +m[4], sy: +(m[5] || m[4]) } : { x: x, y: y, r: 0, sx: 1, sy: 1 }; };
  const MOOD_EXPR = { dizzy: 'dizzy', scared: 'scared', surprised: 'surprised', wiggle: 'happy', happy: 'happy', proud: 'happy', love: 'love', victory: 'victory', ouch: 'ouch', puzzled: 'puzzled', sad: 'sulky', tired: 'tired', wink: 'wink', yawn: 'yawn' };
  const MOUTH = { happy: 'grin', victory: 'grin', love: 'grin', wink: 'grin', surprised: 'o', scared: 'wave', ouch: 'wave', dizzy: 'wave', sulky: 'pout', tired: 'flat', puzzled: 'flat', thinking: 'flat', sleepy: 'tiny', yawn: 'yawn' };
  const BOB = { waiting: 1, listening: 0.7, talking: 0.8, happy: 1, love: 0.8, music: 0 };
  const f2 = (v) => v.toFixed(2), f1 = (v) => v.toFixed(1);
  // the sound-bar mouth (robot): where each of the 7 bars goes for each mouth kind
  function eqTarget(kind, i, t, k) {
    const c = i - 3, ac = Math.abs(c);
    switch (kind) {
      case 'talk': { const h = 7 + k * 24 * (0.35 + 0.65 * Math.abs(Math.sin(t / 95 + i * 1.7) * Math.cos(t / 160 + i))); return [h, 0]; }
      case 'grin': return [9 + (3 - ac) * 4.5, 4 - 0.7 * c * c + (3 - ac) * 2];
      case 'pout': return [7, -5 + 0.9 * c * c];
      case 'wave': return [7, i % 2 ? -5 : 5];
      case 'flat': return ac === 3 ? [0, 0] : [7, 0.6 * c];
      case 'tiny': return ac ? [0, 0] : [7, 0];
      case 'o': case 'yawn': return [0, 0];
      default: return [7, 4 - 0.9 * c * c];          // a smile of dots
    }
  }
  function after(t, base) {
    if (!cur) return;
    const st = E.currentState ? E.currentState() : 'waiting', md = E.currentMood ? E.currentMood() : '';
    const sleepy = face.classList.contains('sleepy') || base.mode === 'sleepy';
    const expr = sleepy ? 'sleepy' : md ? (MOOD_EXPR[md] || md) : face.classList.contains('happy') ? 'happy' : st === 'speaking' ? 'talking' : st;
    const talking = st === 'speaking' && !sleepy;
    const mouth = expr === 'yawn' ? 'yawn' : talking ? 'talk' : (MOUTH[expr] || 'smile');
    if (expr !== lastExpr) { lastExpr = expr; face.setAttribute('data-expr', expr); }
    if (mouth !== lastMouth) { lastMouth = mouth; face.setAttribute('data-mouth', mouth); }
    if (st !== lastState) { lastState = st; face.setAttribute('data-state', st); }
    const isMini = faceGroup.hasAttribute('transform');
    if (isMini !== mini) { mini = isMini; face.classList.toggle('lk-mini', mini); }
    if (!parts || !parts.follow.length && !parts.lash.length && !parts.sleep.length) return;
    const a = eyeInfo(eyeL, 130, 130), b = eyeInfo(eyeR, 270, 130);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, rot = (a.r + b.r) / 2, s = (a.sx + b.sx) / 2;
    for (const f of parts.follow) {
      let tr;
      if (f.side === 'L' || f.side === 'R') { const e = f.side === 'L' ? a : b; tr = 'translate(' + f1(e.x) + ' ' + f1(e.y) + ') rotate(' + f1(e.r) + ') scale(' + f2(e.sx) + ')'; }
      else if (f.side === 'mid') tr = 'translate(' + f1(mx) + ' ' + f1(my) + ') rotate(' + f1(rot) + ') scale(' + f2(s) + ')';
      else tr = 'translate(' + f1(200 + (mx - 200) * 0.7) + ' ' + f1(238 + (my - 130) * 0.55) + ') rotate(' + f1(rot * 0.8) + ')';
      setA(f.el, 'transform', tr);
    }
    // eyelashes slide down with the eyelid (and tilt with it when I sulk)
    for (const l of parts.lash) {
      const lid = l.eye._lid; let d = 0, tilt = '';
      if (lid) { d = Math.max(0, Number(lid.getAttribute('y')) + 66 - (66 - l.top)); const tt = lid.getAttribute('transform'); tilt = tt ? tt + ' ' : ''; }
      setA(l.el, 'transform', tilt + 'translate(0 ' + f1(d) + ')');
    }
    if (sleepy) for (const z of parts.sleep) { const e = z.eye === eyeL ? a : b; setA(z.el, 'transform', 'scale(1 ' + (e.sx / Math.max(0.02, e.sy)).toFixed(3) + ')'); }
    // cartoon eyes: the coloured centre looks a little further than the eye itself
    for (const ir of parts.iris) { const e = ir.eye === 'L' ? a : b, lx = Math.max(-1, Math.min(1, (e.x - (ir.eye === 'L' ? 130 : 270)) / 36)), ly = Math.max(-1, Math.min(1, (e.y - 130) / 22)); setA(ir.el, 'transform', 'translate(' + f1(lx * 9) + ' ' + f1(ly * 9) + ')'); }
    // the talking mouth opens with each word (the page sets the #talk ellipse height while I speak)
    let k = 0;
    if (talking) { const te = document.getElementById('talk'); const ry = te ? Number(te.getAttribute('ry')) || 6 : 6; k = Math.max(0, Math.min(1.2, (ry - 4) / 16)); }
    if (parts.talk.length) { const tr = 'scale(' + f2(1.06 - 0.12 * k) + ' ' + f2(0.32 + 0.78 * k) + ')'; for (const el of parts.talk) setA(el, 'transform', tr); }
    if (parts.eq) {
      for (let i = 0; i < 7; i++) {
        const tg = eqTarget(mouth, i, t, k), sp = mouth === 'talk' ? 0.55 : 0.22;
        parts.eqH[i] += (tg[0] - parts.eqH[i]) * sp; parts.eqY[i] += (tg[1] - parts.eqY[i]) * sp;
        const h = parts.eqH[i], el = parts.eq[i];
        setA(el, 'height', f1(Math.max(0, h))); setA(el, 'y', f1(parts.eqY[i] - h / 2)); setA(el, 'opacity', h < 1 ? '0' : '1');
      }
    }
    // a gentle head tilt while I wait, listen or talk (never while driving; off with "reduce motion")
    const want = cur.bob === false || document.body.classList.contains('lk-rm') || sleepy ? 0 : (BOB[expr] || 0);
    bobAmp += (want - bobAmp) * 0.04;
    if (bobAmp > 0.003) setA(tilt, 'transform', 'translate(0 ' + f2(Math.sin(t / 1450) * 2.4 * bobAmp) + ') rotate(' + f2(Math.sin(t / 2300) * 2.2 * bobAmp) + ' 200 150)');
    else setA(tilt, 'transform', '');
  }
  const origRender = E.render;
  E.render = function (t, base) {
    const r = origRender.apply(this, arguments);
    if (r) { try { if (!svg) attach(); after(t == null ? B.now() : t, base || {}); } catch (e) { B.log('looks: ' + e.message); } }
    return r;
  };

  /* ---------- moving backgrounds (stars, confetti, snow, kites, lamps) ---------- */
  const FX_N = { sparkle: 7, stars: 6, aurora: 3, confetti: 16, goldrain: 14, balloons: 5, snow: 3, kites: 2, lamps: 6 };
  function fill(el, fx) {
    el.className = el === festEl ? 'lk-fx lk-fest' : 'lk-fx';
    el.textContent = '';
    if (!fx) return;
    el.classList.add('lk-fx-' + fx);
    for (let i = 0; i < (FX_N[fx] || 0); i++) { const d = document.createElement('i'); d.className = 'p p' + i; if (fx === 'lamps' || fx === 'kites' || fx === 'balloons') d.appendChild(document.createElement('b')); el.appendChild(d); }
  }

  /* ---------- festival extras (on top of any face, on the day) ---------- */
  // dates are month-day ranges, or exact days for festivals that move (please check the Diwali date each year)
  const FESTIVALS = [
    { id: 'newyear', fx: 'goldrain', name: 'New Year sparkle', from: '12-31', to: '01-02' },
    { id: 'christmas', fx: 'snow', name: 'Christmas snow', from: '12-24', to: '12-26' },
    { id: 'sankranti', fx: 'kites', name: 'Sankranti and Pongal kites', from: '01-13', to: '01-16' },
    { id: 'diwali', fx: 'lamps', name: 'Diwali lights', days: ['2027-10-28', '2027-10-29', '2027-10-30'] }
  ];
  LK.festivals = FESTIVALS;
  let testDate = null;
  LK.setTestDate = (d) => { testDate = d ? new Date(d) : null; refresh(true); };
  const today = () => testDate || (B.clock ? B.clock() : new Date());
  const md = (d) => String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + md(d);
  LK.festivalNow = () => {
    const d = today(), k = md(d), y = ymd(d);
    return FESTIVALS.find((f) => (f.days ? f.days.indexOf(y) >= 0 : (f.from <= f.to ? k >= f.from && k <= f.to : k >= f.from || k <= f.to))) || null;
  };
  function updateFestival() {
    const f = B.setting('lookFestivals', false) ? LK.festivalNow() : null;   // brain v14.5: off until she turns it on (nothing changes by itself)
    const fx = f && cur && cur.fx !== f.fx ? f.fx : '';
    if ((festEl.getAttribute('data-fx') || '') !== fx) { festEl.setAttribute('data-fx', fx); fill(festEl, fx); }
  }

  /* ---------- wearing a face ---------- */
  let preview = '';            // a face shown for a moment from the gallery (not saved)
  const night = () => { const h = today().getHours(); return h >= 20 || h < 6; };
  const dayHash = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
  LK.dailyPick = () => { const pool = LIST.filter((f) => f.id !== 'classic' && f.family !== 'Festival'); return pool[dayHash(ymd(today())) % pool.length].id; };
  LK.wanted = () => {
    if (preview) return preview;
    if (B.setting('lookBedtime', false) && night()) return 'night';
    if (B.setting('lookDaily', false)) { const pin = B.setting('lookPin', null); if (!(pin && pin.day === ymd(today()))) return LK.dailyPick(); }
    const id = B.setting('look', CAT.DEFAULT);
    return BY[id] ? id : CAT.DEFAULT;
  };
  LK.current = () => cur;
  let putting = null;           // the face being put on (during the short fade)
  function wear(f, instant) {
    putting = f;
    const swap = () => {
      putting = null;
      const bc = document.body.classList;
      Array.prototype.slice.call(bc).forEach((c) => { if (/^(?:look-|lkf-)/.test(c)) bc.remove(c); });
      bc.add('look-' + f.style); bc.add('lkf-' + f.id); bc.toggle('lk-on', f.style !== 'classic');
      bc.toggle('lk-acc-off', !B.setting('lookAccessories', true));
      const ex = (f.parts && f.parts.extras) || [];
      bc.toggle('lk-trail', ['horn', 'antenna', 'tv'].some((x) => ex.indexOf(x) >= 0));
      cur = f; lastExpr = lastMouth = lastState = '';
      build(f);
      fxEl.setAttribute('data-fx', f.fx || ''); fill(fxEl, f.fx || '');
      updateFestival();
      if (window.performance) after(B.now(), {});
    };
    if (instant || !cur) { swap(); return; }
    face.classList.add('lk-switching');
    setTimeout(() => { swap(); setTimeout(() => face.classList.remove('lk-switching'), 30); }, 170);
  }
  // apply(id, {save, preview, instant, quiet}) -> the face
  LK.apply = (id, o) => {
    o = o || {};
    const f = BY[id] || BY[CAT.DEFAULT];
    if (!attach()) { setTimeout(() => LK.apply(id, o), 200); return f; }
    if (o.preview) preview = f.id; else if (o.save) { preview = ''; prevId = cur ? cur.id : prevId; B.setSetting('look', f.id); if (B.setting('lookDaily', false)) B.setSetting('lookPin', { day: ymd(today()), id: f.id }); }
    if (!(putting || cur) || (putting || cur).id !== f.id) wear(f, o.instant);
    if (!o.quiet && !o.instant && E.mood) setTimeout(() => E.mood('happy', 900), 260);
    B.emit('look', f.id);
    return f;
  };
  // v14.8: end a live preview (party.js's midnight face, the face tour): back to the face she keeps
  LK.endPreview = () => { if (!preview) return false; preview = ''; refresh(true); return true; };
  function refresh(force) { if (!attach()) return; const id = LK.wanted(), have = putting || cur; if (force || !have || have.id !== id) wear(BY[id], !cur); else updateFestival(); }
  LK.refresh = refresh;
  setInterval(() => { try { refresh(false); } catch (e) { /* ignore */ } }, 60000);   // a new day, bedtime, a festival
  B.on('setting', (e) => { if (e && /^look|^\*$/.test(e.name)) { if (e.name === 'lookAccessories') document.body.classList.toggle('lk-acc-off', !e.value); refresh(e.name === 'lookFestivals'); } });

  const order = (dir) => { const i = Math.max(0, LIST.indexOf(cur)); return LIST[(i + dir + LIST.length) % LIST.length]; };
  LK.next = () => LK.apply(order(1).id, { save: true });
  LK.prev = () => LK.apply(order(-1).id, { save: true });
  LK.surprise = () => { const pool = LIST.filter((f) => f !== cur && f.id !== 'classic'); return LK.apply(pool[Math.floor(Math.random() * pool.length)].id, { save: true }); };

  /* ---------- the gallery: big pictures grouped by family; a tap or a name previews it live on my face ---------- */
  let gal = null, galFamily = '', galBefore = '', asked = null, askedAt = 0, recentAt = -1e9;
  const thumb = (f) => HERE + 'thumbs/' + f.id + '.png?v=' + VER;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function card(f, onPick, big) {
    const b = el('button', 'lk-card' + (big ? ' big' : '')); b.type = 'button'; b.setAttribute('data-id', f.id);
    const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.src = thumb(f); img.onerror = () => { img.replaceWith(el('i', 'lk-noimg')); };
    b.appendChild(img); b.appendChild(el('span', '', f.name));
    b.addEventListener('click', (e) => { e.stopPropagation(); onPick(f); });
    return b;
  }
  function sheet() {
    if (gal) return gal;
    const root = el('div', 'lk-sheet'); root.id = 'lkGallery'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', "Bujji's faces");
    const head = el('div', 'lk-sheet-head'); const title = el('b', '', "Bujji's faces");
    const keep = el('button', 'lk-btn primary', 'Keep this face'); keep.type = 'button';
    const back = el('button', 'lk-btn', 'Go back'); back.type = 'button';
    head.appendChild(title); head.appendChild(keep); head.appendChild(back);
    const chips = el('div', 'lk-chips'); const grid = el('div', 'lk-grid');
    root.appendChild(head); root.appendChild(chips); root.appendChild(grid);
    ['pointerdown', 'pointerup', 'click'].forEach((ev) => root.addEventListener(ev, (e) => e.stopPropagation()));
    keep.addEventListener('click', () => { LK.closeGallery(true); B.say('Okay! I will keep ' + cur.name + '.'); });
    back.addEventListener('click', () => { if (asked && !galBefore) { closeAsk(); return; } LK.closeGallery(false); });
    document.body.appendChild(root);
    gal = { root: root, title: title, chips: chips, grid: grid, keep: keep, back: back };
    return gal;
  }
  function mark() { if (gal) gal.grid.querySelectorAll('.lk-card').forEach((c) => c.classList.toggle('on', !!cur && c.getAttribute('data-id') === cur.id)); }
  function fillGallery(family) {
    const g = sheet(); galFamily = family || '';
    g.title.textContent = galFamily ? "Bujji's " + galFamily + ' faces' : "Bujji's faces";
    g.chips.textContent = ''; g.grid.textContent = '';
    [{ id: '', say: 'All' }].concat(FAMILIES).forEach((fm) => { const c = el('button', 'lk-chip' + (fm.id === galFamily ? ' on' : ''), fm.say); c.type = 'button'; c.addEventListener('click', (e) => { e.stopPropagation(); fillGallery(fm.id); }); g.chips.appendChild(c); });
    (galFamily ? FAMILIES.filter((fm) => fm.id === galFamily) : FAMILIES).forEach((fm) => {
      if (!galFamily) g.grid.appendChild(el('h4', 'lk-fam', fm.say));
      LIST.filter((f) => f.family === fm.id).forEach((f) => g.grid.appendChild(card(f, (ff) => { LK.apply(ff.id, { preview: true, quiet: true }); mark(); recentAt = B.now(); })));
    });
    g.keep.style.display = ''; g.back.textContent = 'Go back';
    mark();
  }
  LK.galleryOpen = () => !!(gal && document.body.classList.contains('lk-gal'));
  LK.openGallery = (family) => {
    if (!attach()) return;
    if (!LK.galleryOpen()) galBefore = cur ? cur.id : LK.wanted();
    asked = null; fillGallery(family || '');
    document.body.classList.add('lk-gal'); recentAt = B.now();
  };
  LK.closeGallery = (keepIt) => {
    if (!gal) return;
    document.body.classList.remove('lk-gal');
    const before = galBefore; galBefore = ''; asked = null;
    if (keepIt && preview) { const id = preview; preview = ''; LK.apply(id, { save: true, quiet: true }); }
    else { preview = ''; if (before && cur && cur.id !== before) LK.apply(before, { instant: false, quiet: true }); else refresh(false); }
    recentAt = B.now();
  };
  // "Did you mean A or B?": only those two pictures; a tap or her answer picks one
  LK.ask = (ids) => {
    const g = sheet(); asked = ids.slice(0, 2); askedAt = B.now(); galBefore = galBefore || '';
    g.title.textContent = 'Did you mean...?'; g.chips.textContent = ''; g.grid.textContent = '';
    asked.forEach((id) => g.grid.appendChild(card(BY[id], (f) => { closeAsk(); pickFace(f.id); }, true)));
    g.keep.style.display = 'none'; g.back.textContent = 'Neither';
    document.body.classList.add('lk-gal');
  };
  function closeAsk() { asked = null; if (!galBefore) document.body.classList.remove('lk-gal'); else fillGallery(galFamily); }
  const askActive = () => (asked && B.now() - askedAt < 25000 ? asked : null);
  LK.asked = askActive;

  /* ---------- v14.8 (R1): the face tour, "Bujji, show me your faces one by one" ---------- */
  // I wear each face for about 3 seconds and say its name ("This is Unicorn Max"), then the next one. "Use this one",
  // "this one", "keep this" or "yes" keeps the face on my screen; "next" goes on at once; "stop" (or "go back") ends the
  // tour and puts back the face from before. Nothing is saved until she keeps one.
  LK.TOUR_MS = 3000;
  let tour = null;                                  // { ids, i, token, timer }
  LK.tourOn = () => !!tour;
  LK.tourFace = () => (tour && tour.ids[tour.i]) || '';
  const TOUR_RE = /\b(?:one by one|one at a time|one after (?:the )?other|each one|every one|each face|every face|all of them|a tour|tour)\b/;
  LK.isTourAsk = (text) => TOUR_RE.test(B.norm(text));
  function tourStep() {
    const t = tour; if (!t) return;
    const token = ++t.token;
    clearTimeout(t.timer);
    t.i++;
    if (t.i >= t.ids.length) { endTour(false); return B.say("That was all of them! Say a face's name any time, and I'll wear it.", { listenAfter: true }); }
    const f = BY[t.ids[t.i]];
    LK.apply(f.id, { preview: true, quiet: true }); recentAt = B.now();
    return B.say('This is ' + f.name + '.').then(() => {
      if (!tour || tour.token !== token) return;
      B.listenSoon(); recentAt = B.now();
      t.timer = setTimeout(() => { if (tour && tour.token === token) tourStep(); }, LK.TOUR_MS);
    });
  }
  LK.startTour = (family) => {
    if (!attach()) return Promise.resolve();
    if (LK.galleryOpen()) { document.body.classList.remove('lk-gal'); galBefore = ''; asked = null; }
    const ids = LIST.filter((f) => !family || f.family === family).map((f) => f.id);
    tour = { ids: ids, i: -1, token: 0, timer: null };
    const token = ++tour.token;
    return B.say('Here are my ' + (family ? family + ' ' : '') + 'faces, one by one. Say "use this one" when you like one, or "stop".').then(() => { if (tour && tour.token === token) return tourStep(); });
  };
  function endTour(keepIt) {
    const t = tour; if (!t) return '';
    tour = null; clearTimeout(t.timer);
    const id = t.ids[t.i];
    if (keepIt && id && BY[id]) { preview = ''; LK.apply(id, { save: true, quiet: true }); return id; }
    preview = ''; refresh(true);                    // the face from before (she kept nothing)
    return '';
  }
  LK.keepTour = () => { const id = endTour(true); return id ? B.say('Yay! I will keep ' + BY[id].name + '.', { mood: 'happy' }) : Promise.resolve(); };
  LK.stopTour = () => { endTour(false); };
  // when the gallery opens: the families out loud, and how to pick (her words: "it should say them")
  LK.galleryIntro = () => {
    const fam = FAMILIES.map((f) => String(f.say || f.id).toLowerCase() + ' faces');
    return 'Here are all my faces. I have ' + (fam.length > 1 ? fam.slice(0, -1).join(', ') + ' and ' + fam[fam.length - 1] : fam[0]) + '. Say a face\'s name, or tap one, to try it on. Say "use this one" to keep it, or "show me your faces one by one" for a tour.';
  };

  /* ---------- what she says ---------- */
  const TADA = ['Ta-da! {n}!', 'Here I am: {n}!', 'Look at me! {n}!', 'How do I look? {n}!'];
  const capClaude = B.cap ? B.cap('lookMatch', 20) : { ok: () => true, use() {} };
  const canClaude = () => !!(B.talk && B.talk.once && B.talk.key && B.talk.key()) && navigator.onLine !== false && capClaude.ok();
  function pickFace(id) {
    const f = BY[id]; if (!f) return Promise.resolve();
    recentAt = B.now();
    if (LK.galleryOpen() && !askActive() && galBefore) { LK.apply(id, { preview: true, quiet: true }); mark(); return B.say('This is ' + f.name + '. Say yes to keep it, or pick another one.', { listenAfter: true }); }
    if (cur && cur.id === id && !preview) return B.say("I'm already wearing " + f.name + '!');
    LK.apply(id, { save: true });
    return B.say(B.pick(TADA).replace('{n}', f.name), { mood: 'happy' });
  }
  const shortList = (ids) => { const n = ids.map((id) => BY[id].name); return n.length === 2 ? n[0] + ' or ' + n[1] : n.slice(0, -1).join(', ') + ' or ' + n[n.length - 1]; };
  async function act(r) {
    recentAt = B.now();
    if (tour) {                                     // v14.8: during the tour
      if (r.act === 'keep') return LK.keepTour();
      if (r.act === 'next') { tourStep(); return undefined; }
      if (r.act === 'prev') { tour.i = Math.max(-1, tour.i - 2); tourStep(); return undefined; }
      if (r.act === 'cancel') { endTour(false); return B.say('Okay, back to ' + BY[LK.wanted()].name + '.'); }
      if (r.act === 'pick') { endTour(false); return pickFace(r.id); }
      if (r.act === 'tour') { endTour(false); }
      else if (r.act === 'gallery') { endTour(false); }
      else return undefined;
    }
    switch (r.act) {
      case 'tour': return LK.startTour(r.family || '');
      case 'pick': if (askActive()) closeAsk(); return pickFace(r.id);
      case 'ask': LK.ask(r.ids); return B.say('Did you mean ' + shortList(r.ids) + '?', { listenAfter: true });
      case 'next': { const f = LK.next(); return B.say(B.pick(TADA).replace('{n}', f.name), { mood: 'happy' }); }
      case 'prev': { const f = LK.prev(); return B.say('Back to ' + f.name + '!'); }
      case 'surprise': { const f = LK.surprise(); return B.say('Surprise! ' + f.name + '!', { mood: 'happy' }); }
      case 'gallery': {
        LK.openGallery(r.family || '');
        if (!r.family) return B.say(LK.galleryIntro(), { listenAfter: true });   // v14.8 (R1 b): the families out loud
        const ids = LIST.filter((f) => f.family === r.family).map((f) => f.id);
        return B.say(ids.length <= 4 ? 'Here are my ' + r.family + ' faces: ' + shortList(ids) + '. Which one?' : 'Here are my ' + ids.length + ' ' + r.family + ' faces. Which one?', { listenAfter: true });
      }
      case 'keep':
        if (LK.galleryOpen() && askActive()) { const id = asked[0]; closeAsk(); return pickFace(id); }
        if (LK.galleryOpen()) { LK.closeGallery(true); return B.say('Yay! I will keep ' + cur.name + '.'); }
        if (E.mood) E.mood('happy', 900); return undefined;
      case 'cancel':
        if (askActive()) { closeAsk(); return B.say('Okay, no change.'); }
        if (LK.galleryOpen()) { LK.closeGallery(false); return B.say('Okay, back to ' + BY[LK.wanted()].name + '.'); }
        if (prevId && BY[prevId]) { const f = LK.apply(prevId, { save: true }); return B.say('Okay, back to ' + f.name + '.'); }
        return undefined;
      case 'claude': {
        if (canClaude()) {
          capClaude.use();
          const was = E.currentState ? E.currentState() : 'waiting';
          try {
            if (E.state) E.state('thinking');
            const req = M.claudeRequest(r.phrase, LIST);
            const res = await B.talk.once(Object.assign({ key: B.talk.key(), maxTokens: 30 }, req));
            const id = res && res.json && res.json.face;
            if (BY[id]) return pickFace(id);
          } catch (e) { B.log('looks: Claude did not answer (' + (e && e.kind) + ')'); if (B.talk.stopped && B.talk.stopped(e)) return undefined; }   // v14.7: a STOP: no gallery pops up later
          finally { if (E.state && E.currentState() === 'thinking') E.state(was === 'thinking' ? 'waiting' : was); }
        }
      }
      // falls through: nothing matched
      case 'unknown': LK.openGallery(''); return B.say("I don't have that face yet. " + M.familyNames(FAMILIES), { listenAfter: true });
      default: return undefined;
    }
  }
  LK.understand = (text, extra) => {
    if (!M) return null;
    const r = M.understand(text, Object.assign({ list: LIST, families: FAMILIES, current: cur && cur.id, gallery: LK.galleryOpen() || !!tour, family: galFamily, asked: askActive(), recent: B.now() - recentAt < 30000 || !!tour, noClaude: !canClaude() }, extra || {}));
    if (r && r.act === 'gallery' && LK.isTourAsk(text)) return { act: 'tour', family: r.family || '' };   // v14.8: "one by one"
    if (!r && tour && /^(?:ok |okay )?(?:next|skip|next one|another)(?: one| please)?$/.test(B.norm(text))) return { act: 'next' };
    return r;
  };
  LK.act = act;
  if (M) B.intent({
    name: 'look', priority: 33, open: true,
    // with open ears (no "Bujji" said) only while the gallery, the face tour or my "A or B?" question is up
    match: (n, raw, ctx) => ((ctx && ctx.open && !(LK.galleryOpen() || askActive() || tour)) ? null : LK.understand(raw || n)),
    run: (r) => act(r)
  });
  if (B.wantOpenEars) B.wantOpenEars(() => LK.galleryOpen() || !!askActive() || !!tour);

  /* ---------- the settings card: big pictures, grouped by family ---------- */
  if (B.settingsSection) B.settingsSection("Bujji's face", (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint('Tap a face to wear it. You can also say "Bujji, change your face", "Bujji, wear your robot face" or "Bujji, show me your faces".'));
    const all = el('div', 'lk-set');
    FAMILIES.forEach((fm) => {
      all.appendChild(el('h4', 'lk-fam', fm.say));
      const g = el('div', 'lk-grid');
      LIST.filter((f) => f.family === fm.id).forEach((f) => g.appendChild(card(f, (ff) => { LK.apply(ff.id, { save: true }); all.querySelectorAll('.lk-card').forEach((c) => c.classList.toggle('on', c.getAttribute('data-id') === ff.id)); })));
      all.appendChild(g);
    });
    box.appendChild(all);
    all.querySelectorAll('.lk-card').forEach((c) => c.classList.toggle('on', !!cur && c.getAttribute('data-id') === cur.id));
    box.appendChild(ui.check('Surprise me: a different face each day', 'lookDaily', false));
    box.appendChild(ui.check('Show the little extras (bows, clips, hats, earmuffs)', 'lookAccessories', true));
    box.appendChild(ui.check('Festival extras on the day (Christmas snow, New Year sparkle, Sankranti kites, Diwali lights)', 'lookFestivals', false));
    box.appendChild(ui.check('Starry Night face at bedtime (8 PM to 6 AM)', 'lookBedtime', false));
  }, 9);

  /* ---------- STOP (brain v14.4 skills contract): a STOP closes the gallery or the "A or B?" question ---------- */
  // (back to the face she wears; it also keeps me awake while she browses, as Brain.busy() now knows the gallery)
  if (typeof B.skill === 'function') {
    B.skill({ id: 'looks: gallery', busy: () => LK.galleryOpen() || !!askActive(),
      stop: () => { if (LK.galleryOpen()) LK.closeGallery(false); asked = null; document.body.classList.remove('lk-gal'); } });
    B.skill({ id: 'looks: face tour', busy: () => !!tour, stop: () => endTour(false) });   // v14.8: STOP = the face from before
  }

  /* ---------- start ---------- */
  function start() { if (!attach()) { setTimeout(start, 150); return; } wear(BY[LK.wanted()], true); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
