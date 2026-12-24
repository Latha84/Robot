/*
  Bujji: GAME HOST + REFEREE, the "Sanchalak" (round 2). For New Year's Day room games; the phone can stand on the counter.
  Start: "Bujji, are you ready for the Sanchalak job?" -> drumroll, fanfare, flashing eyes, a big funny host answer.
  - Setup check: "Bujji, can you see everyone?" counts people, shows the camera view with a box on each person,
    and gives placement advice. Re-checked at each new round. Option: the iPhone's ultra-wide back camera.
  - Host: rules (Claude), countdowns, sound effects, rounds, scores, and two games Bujji runs by itself:
    FREEZE DANCE (music, then "FREEZE!", then who moved) and SIMON SAYS (who moved without "Simon says").
  - Judges (modular, one per kind of call; her own game list can add more with B.referee.addJudge):
      first-hand  first hand raised (on-phone body poses)
      freeze      who moved after "freeze!" (on-phone motion inside each person's box)
      race        first to shout "Done!" (the time, then "raise your hand" to see who)
      compare     a snapshot to Claude: tallest stack, most items, counting (about 2-3 s)
    Names only for the adults Latha added (by face, on the phone). Everyone else, and all kids, by TEAM COLOR.
  - Scores by voice ("point to red", "two points for blue", "minus one for red"), a big scoreboard, a fanfare winner.
  - Fair play: "check again" looks at the same picture again more carefully, "undo" reverses the last call,
    and the judged picture is shown on the screen (never saved).
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.referee) return;
  const RF = B.referee = {};
  let on = false, round = 0, expected = 0, teams = [], scores = {}, history = [], lastJudge = null, game = null, runId = 0;
  RF.on = () => on;
  RF.scores = () => Object.assign({}, scores);
  RF.teams = () => teams.slice();
  RF.game = () => game;
  RF.history = () => history.slice();
  const cap = (s) => String(s).replace(/\b\w/g, (c) => c.toUpperCase());

  /* ---------- sound effects (made right here, no files) ---------- */
  let ctx = null;
  const ac = () => { try { if (!ctx) ctx = (B.audio ? B.audio() : new (window.AudioContext || window.webkitAudioContext)()); if (ctx.state === 'suspended') ctx.resume(); } catch (e) { ctx = null; } return ctx; };
  B.onUnlock(ac);
  const tone = (f, t0, dur, type, vol) => { const c = ac(); if (!c) return; const o = c.createOscillator(), g = c.createGain(); o.type = type || 'square'; o.frequency.value = f; const t = c.currentTime + t0; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.05); };
  RF.played = [];                                   // the last sounds (for tests)
  const sfx = (name, fn) => (secs) => { RF.played.push(name); if (RF.played.length > 20) RF.played.shift(); try { fn(secs); } catch (e) { /* no sound */ } };
  RF.sfx = {
    drumroll: sfx('drumroll', (secs) => { const c = ac(); if (!c) return; const n = Math.round((secs || 1.6) * 18); for (let i = 0; i < n; i++) { const b = c.createBuffer(1, 1200, c.sampleRate), d = b.getChannelData(0); for (let k = 0; k < d.length; k++) d[k] = (Math.random() * 2 - 1) * (1 - k / d.length); const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; g.gain.value = 0.12 + 0.25 * (i / n); s.connect(g); g.connect(c.destination); s.start(c.currentTime + i / 18); } }),
    fanfare: sfx('fanfare', () => { [[523, 0, 0.18], [659, 0.18, 0.18], [784, 0.36, 0.18], [1047, 0.56, 0.55], [784, 0.86, 0.12], [1047, 1.0, 0.7]].forEach((x) => tone(x[0], x[1], x[2], 'sawtooth', 0.16)); }),
    ding: sfx('ding', () => { tone(1318, 0, 0.35, 'sine', 0.3); tone(1760, 0.08, 0.4, 'sine', 0.2); }),
    buzzer: sfx('buzzer', () => { tone(120, 0, 0.6, 'sawtooth', 0.25); tone(126, 0, 0.6, 'square', 0.15); }),
    whistle: sfx('whistle', () => { tone(2200, 0, 0.12, 'sine', 0.25); tone(2400, 0.14, 0.35, 'sine', 0.25); }),
    tick: sfx('tick', () => tone(880, 0, 0.06, 'square', 0.12))
  };
  const flashEyes = (ms) => {
    if (!B.eyes) return;
    B.eyes.mood('victory', ms || 2500); B.eyes.party(true);
    setTimeout(() => { if (!(B.modes && B.modes.mode && B.modes.mode() === 'party')) B.eyes.party(false); }, ms || 2500);
  };

  /* ---------- lines (all listed in BRAIN-PLAN.md for Latha to approve; kid-safe) ---------- */
  RF.READY = ["Sanchalak is READY! Phones down, eyes up, no cheating... I am watching EVERYONE! Let the games BEGIN!",
    "Ready? I was BORN ready! Well... assembled ready. Let's play!",
    'Ready-aa? Aarambikkalaama! Let the games begin!',
    'Sanchalak reporting for duty! My eyes are open, my scoreboard is clean, and my judging is FAIR!',
    'Ladies and gentlemen, boys and girls... your referee has arrived! Let us GO!',
    'Ready! Rule number one: have fun. Rule number two: Bujji is always watching!',
    'Ready, steady, Sanchalak! Who wants to win today?',
    "Readyyy! Antha ready! Let's start the fun!",
    'Yes! The Sanchalak job is mine! Nobody cheats on my watch!',
    'I am ready! My circuits are warm and my whistle is shiny! Let us play!'];
  RF.WINNING = ['Drumroll please... right now, the leader is {lead}, with {pts} points!', 'Ooh, it is close! {lead} is ahead with {pts}!', 'The scoreboard says... {lead} is winning! But the game is not over yet!', '{lead} is on top with {pts} points. Everyone else: time to wake up!'];
  RF.TIMES_UP = ["Time's up! Hands off, everyone freeze!", 'TIME! The clock has spoken!', "Bzzzt! Time's up! Let's see what you've got!", "Time's up! No more moving, no more touching, no more sneaky business!"];
  RF.CHEAT = ['Cheating? Let me check my records... beep boop... investigation complete. Everybody is innocent! For now...',
    'Hmm! My sensors detected... a lot of smiles and zero cheaters. Case closed!',
    'Investigation mode ON. I am looking at everyone very carefully... very, very carefully... Okay, you are all honest. Probably!',
    'Breaking news: no cheating found! But I am watching you. Yes, you!',
    'Let me zoom in... enhance... enhance... nope, just happy faces. No cheating!',
    'Ayyo, cheating? Not on my watch! Everyone keep playing fair!'];
  RF.WINNER = ['{win}, with {pts} points! Congratulations!', 'The champion is... {win}! {pts} points! Take a bow!', '{win} wins with {pts} points! Vetri! Victory!'];
  const fill = (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => (o[k] != null ? o[k] : ''));
  // Wave 1 (NB-8) group words, for everyone I may not name (kids included). NEW lines, in BRAIN-PLAN.md for her OK.
  const KIND_LINES = {
    wiggled: B.lineSet('referee-wiggled', ['Someone wiggled! Shake it off, everyone!', 'I saw a wiggle! Everyone stays in the game. Freeze better next time!']),
    fast: B.lineSet('referee-fast', ['A hand went up super fast! The host decides who gets the point.', 'Wow, so fast! Host, you pick the winner this time!'])
  };

  /* ---------- start and stop ---------- */
  RF.start = async () => {
    on = true; if (!round) round = 1;
    B.state.set('referee', true);
    if (B.eyes) B.eyes.badge('referee', 'Sanchalak: game host', '#ffd36f');
    const cam = B.setting('refCam', 'front');
    if (cam !== 'front') RF.useCamera(cam);
    RF.sfx.drumroll(1.6);
    await B.sleep(1600);
    RF.sfx.fanfare(); flashEyes(3000);
    return B.say(B.vary('ready', RF.READY));
  };
  RF.stop = () => {
    RF.halt();
    on = false; B.state.set('referee', false);
    if (B.eyes) B.eyes.badge('referee', null);
    if (B.screen && /^(judge|score|count)$/.test(B.screen.current() || '')) B.screen.close();
    if (B.setting('refCam', 'front') !== 'front') RF.useCamera('front');
  };
  // stop whatever game loop is running (freeze dance, Simon Says, countdown, race)
  let countTimer = null, race = null;
  RF.halt = () => { runId++; game = null; clearInterval(countTimer); countTimer = null; race = null; B.state.set('refGame', false); };
  B.on('stop-all', () => { if (game || countTimer || race) RF.halt(); });

  /* ---------- cameras: front (my screen faces the players) or the iPhone's ultra-wide back camera (sees more) ---------- */
  RF.cameraLabel = 'front camera';
  RF.useCamera = async (which) => {
    if (!B.host.setCamera || !navigator.mediaDevices) return false;
    let video = { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } };
    RF.cameraLabel = 'front camera';
    if (which !== 'front') {
      video = { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };
      RF.cameraLabel = 'back camera';
      try {
        const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        const wide = devs.find((d) => /ultra ?wide/i.test(d.label) && /back/i.test(d.label)) || devs.find((d) => /ultra ?wide/i.test(d.label));
        if (which === 'back-wide' && wide) { video = { deviceId: { exact: wide.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }; RF.cameraLabel = wide.label; }
      } catch (e) { /* the plain back camera */ }
    }
    try { await B.host.setCamera(video); return true; } catch (e) { B.log('camera switch failed: ' + e.message); return false; }
  };

  /* ---------- the picture I judged from (shown big; never saved) ---------- */
  RF.frame = () => { if (B.state.has('privateRoom')) return null; const v = B.host.video; if (!v || !v.videoWidth) return null; const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); return c; };   // never in her room (Wave 1, C3)
  const small = (c) => { if (!c) return null; const k = Math.min(1, 320 / c.width); const s = document.createElement('canvas'); s.width = Math.round(c.width * k); s.height = Math.round(c.height * k); s.getContext('2d').drawImage(c, 0, 0, s.width, s.height); return s; };
  RF.showFrame = (canvas, title, boxes, caption) => {
    if (!B.screen || !canvas) return;
    const s = B.screen.open('judge', { title: title });
    const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height;
    const x = c.getContext('2d'); x.drawImage(canvas, 0, 0);
    (boxes || []).forEach((b) => {
      x.lineWidth = Math.max(4, c.width / 160); x.strokeStyle = b.color || '#7dff9a';
      x.strokeRect((b.cx - b.w / 2) * c.width, (b.cy - b.h / 2) * c.height, b.w * c.width, b.h * c.height);
      if (b.label) { const fs = Math.round(c.width / 26); x.font = '700 ' + fs + 'px sans-serif'; const tx = Math.max(4, (b.cx - b.w / 2) * c.width + 6), ty = Math.max(fs + 4, (b.cy - b.h / 2) * c.height + fs + 4); x.fillStyle = 'rgba(0,0,0,.6)'; x.fillRect(tx - 4, ty - fs, x.measureText(b.label).width + 8, fs + 8); x.fillStyle = b.color || '#7dff9a'; x.fillText(b.label, tx, ty); }
    });
    c.style.cssText = 'max-width:100%;max-height:calc(100% - 64px);border-radius:12px;display:block;margin:0 auto';
    s.body.appendChild(c);
    if (caption) { const d = document.createElement('div'); d.className = 'b-mid'; d.style.cssText = 'text-align:center;margin-top:8px'; d.textContent = caption; s.body.appendChild(d); }
  };

  /* ---------- setup check: can I see everyone? ---------- */
  const isCut = (b) => b.cx - b.w / 2 < 0.02 || b.cx + b.w / 2 > 0.98;
  RF.placement = (boxes) => {
    const cutL = boxes.filter((b) => b.cx - b.w / 2 < 0.02).length, cutR = boxes.filter((b) => b.cx + b.w / 2 > 0.98).length;
    const tiny = boxes.filter((b) => b.h < 0.22).length;
    const tips = [];
    if (cutL) tips.push((cutL === 1 ? 'Someone is' : cutL + ' people are') + ' cut off on the left side of my picture. Turn me that way a little, or move me back.');
    if (cutR) tips.push((cutR === 1 ? 'Someone is' : cutR + ' people are') + ' cut off on the right side of my picture. Turn me that way a little, or move me back.');
    if (boxes.length && tiny === boxes.length) tips.push('Everyone looks small. Move me a little closer.');
    if (boxes.length >= 8) tips.push('That is a lot of people! For hand-raise games, I can watch up to 8 at once.');
    return tips;
  };
  RF.checkView = async (quiet) => {
    if (!B.vision) return B.say("My person finder isn't here.");
    let boxes = [];
    try { boxes = await B.vision.persons(); } catch (e) { return B.say("My person finder didn't load. Is the internet on?"); }
    const tips = RF.placement(boxes), n = boxes.length;
    const marked = boxes.map((b, i) => Object.assign({}, b, { color: isCut(b) ? '#ff5d6c' : '#7dff9a', label: String(i + 1) }));
    if (quiet) {
      if (expected && n < expected) { RF.showFrame(RF.frame(), 'I see ' + n + ' of ' + expected, marked, tips.join(' ')); return B.say('Heads up! I only see ' + n + ' of ' + expected + ' players. Someone is out of my view!'); }
      return null;
    }
    RF.showFrame(RF.frame(), 'I can see ' + n + (n === 1 ? ' person' : ' people'), marked, tips.join(' ') || (n ? 'Everyone fits!' : ''));
    expected = n;
    return B.say(n ? 'I see ' + n + (n === 1 ? ' person' : ' people') + '. ' + (tips.join(' ') || 'Everyone fits. Perfect!') : "I can't see anyone. Point my camera at the players!");
  };
  RF.expected = () => expected;

  /* ---------- team colors (shirts or stickers) ---------- */
  RF.colorName = (r, g, b) => {
    const R = r / 255, G = g / 255, Bb = b / 255, mx = Math.max(R, G, Bb), mn = Math.min(R, G, Bb), d = mx - mn, s = mx ? d / mx : 0;
    if (mx < 0.2) return 'black';
    if (s < 0.25) return mx > 0.72 ? 'white' : mx < 0.3 ? 'black' : 'gray';
    let h = mx === R ? 60 * (((G - Bb) / d) % 6) : mx === G ? 60 * ((Bb - R) / d + 2) : 60 * ((R - G) / d + 4);
    if (h < 0) h += 360;
    return h < 15 || h >= 340 ? 'red' : h < 40 ? 'orange' : h < 70 ? 'yellow' : h < 165 ? 'green' : h < 255 ? 'blue' : h < 290 ? 'purple' : 'pink';
  };
  // the main color in the middle of a person's body (their shirt)
  RF.shirtColor = (canvas, b) => {
    const x = canvas.getContext('2d', { willReadFrequently: true }), w = canvas.width, h = canvas.height;
    const x0 = B.clamp(Math.round((b.cx - b.w * 0.2) * w), 0, w - 2), y0 = B.clamp(Math.round((b.cy - b.h * 0.18) * h), 0, h - 2);
    const ww = B.clamp(Math.round(b.w * 0.4 * w), 2, w - x0), hh = B.clamp(Math.round(b.h * 0.26 * h), 2, h - y0);
    const d = x.getImageData(x0, y0, ww, hh).data, votes = {};
    let n = 0;
    for (let i = 0; i < d.length; i += 16) { const c = RF.colorName(d[i], d[i + 1], d[i + 2]); votes[c] = (votes[c] || 0) + 1; n++; }
    const order = Object.keys(votes).sort((a, c) => votes[c] - votes[a]);
    if (teams.length) { const t = order.find((c) => teams.indexOf(c) >= 0 && votes[c] > 0.15 * n); if (t) return t; }   // a team sticker counts even if small
    return order[0] || 'gray';
  };
  // A name for one person: an added adult's name (by face, on the phone), else their team.
  // Wave 1 (NB-8, "Name only the grown-ups I know", on by default): everyone else, kids included, is never singled
  // out by shirt color or place: calls use group words ("Someone wiggled!", "A point for Blue!").
  RF.kind = () => !!B.setting('kindCallouts', true);
  RF.whoIs = async (canvas, b) => {
    const color = RF.shirtColor(canvas, b);
    let name = '';
    if (B.faces && B.faces.people && B.faces.people().length) {
      try {
        const list = await B.faces.identifyAll(canvas), W = canvas.width, H = canvas.height;
        const f = list.find((p) => { const fx = (p.box.x + p.box.width / 2) / W, fy = (p.box.y + p.box.height / 2) / H; return p.name && Math.abs(fx - b.cx) < b.w / 2 && Math.abs(fy - b.cy) < b.h / 2; });
        if (f) name = f.name;
      } catch (e) { /* by color only */ }
    }
    const team = teams.indexOf(color) >= 0 ? color : '';
    const label = name ? name + (team ? ' from team ' + cap(team) : '') : team ? (RF.kind() ? 'team ' + cap(team) : 'the ' + cap(team) + ' team player') : RF.kind() ? '' : 'the player in ' + color;
    return { name: name, color: color, team: team, label: label, anon: !name };
  };
  // group words for the people I may not name (NB-8): "Someone wiggled!", "Someone from team Blue wiggled!"
  RF.groupWho = (whos) => {
    const named = whos.filter((w) => w.name).map((w) => w.label);
    const anon = whos.filter((w) => !w.name);
    const anonTeams = Array.from(new Set(anon.map((w) => w.team).filter(Boolean)));
    const parts = named.slice();
    if (anon.length) parts.push(anonTeams.length === 1 && anon.every((w) => w.team) ? 'someone from team ' + cap(anonTeams[0]) : anon.length === 1 ? 'someone' : 'a few friends');
    return parts;
  };
  const joinAnd = (list) => (list.length <= 1 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]);

  /* ---------- the judges ---------- */
  const judges = {};
  RF.addJudge = (name, j) => { judges[name] = j; };
  RF.judges = () => Object.keys(judges);
  const sameCall = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // a hand up: a wrist clearly above the nose
  RF.handUp = (pose) => { const lm = pose.lm; if (!lm || lm.length < 17) return false; return Math.min(lm[15].y, lm[16].y) < lm[0].y - 0.03; };
  const handHeight = (p) => p.lm[0].y - Math.min(p.lm[15].y, p.lm[16].y);
  const boxOf = (p) => ({ cx: p.cx, cy: p.cy, w: p.w, h: p.h });
  RF.addJudge('first-hand', {
    say: 'First hand up wins! Ready... set... GO!',
    run: async (opt) => {
      const my = runId, t0 = B.now(), limit = ((opt && opt.secs) || 8) * 1000;
      if (!opt || !opt.quiet) RF.sfx.whistle();
      while (B.now() - t0 < limit && my === runId) {
        let poses = [];
        try { poses = await B.vision.poses(); } catch (e) { return { error: 'poses' }; }
        const up = poses.filter(RF.handUp);
        if (up.length) {
          const canvas = RF.frame();
          up.sort((a, b) => handHeight(b) - handHeight(a));
          const who = canvas ? await RF.whoIs(canvas, boxOf(up[0])) : { label: 'someone' };
          return { winner: who, box: boxOf(up[0]), canvas: canvas, others: up.slice(1).map(boxOf), ms: Math.round(B.now() - t0) };
        }
        await B.sleep(60);
      }
      return { none: true };
    },
    // look at the same picture again: how many hands were up in it?
    recheck: async (res) => {
      if (!res || !res.canvas) return res;
      let poses = [];
      try { poses = await B.vision.poses(res.canvas); } catch (e) { return res; }
      const up = poses.filter(RF.handUp).sort((a, b) => handHeight(b) - handHeight(a));
      if (!up.length) return res;
      const whos = [];
      for (const p of up.slice(0, 3)) whos.push(await RF.whoIs(res.canvas, boxOf(p)));
      return Object.assign({}, res, { winner: whos[0], box: boxOf(up[0]), others: up.slice(1).map(boxOf), tied: up.length > 1 ? whos.map((w) => w.label) : null, tiedWho: up.length > 1 ? whos : null });
    }
  });
  // motion inside one person's box between two pictures (0..1 of the box changed)
  RF.motionIn = (a, b, box) => {
    const w = a.width, h = a.height;
    const x0 = B.clamp(Math.round((box.cx - box.w / 2) * w), 0, w - 1), y0 = B.clamp(Math.round((box.cy - box.h / 2) * h), 0, h - 1);
    const ww = Math.min(w - x0, Math.round(box.w * w)), hh = Math.min(h - y0, Math.round(box.h * h));
    if (ww < 4 || hh < 4) return 0;
    const da = a.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, ww, hh).data, db = b.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, ww, hh).data;
    let changed = 0, n = 0;
    for (let i = 0; i < da.length; i += 32) { n++; if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 70) changed++; }
    return n ? changed / n : 0;
  };
  const thr = () => Number(B.setting('refMoveThreshold', '0.12')) || 0.12;
  // who moved: one look at everyone, then watch for `secs`. `during` runs right after the first picture (to say a command).
  RF.watchMovers = async (secs, during) => {
    const my = runId;
    let boxes = [];
    try { boxes = await B.vision.persons(); } catch (e) { return { error: 'persons' }; }
    if (!boxes.length) { if (during) await during(); return { none: true }; }
    await B.sleep(300);
    const base = small(RF.frame());
    if (!base) return { error: 'camera' };
    const said = during ? during() : null;
    const frames = [], t0 = B.now();
    while (B.now() - t0 < secs * 1000 && my === runId) { await B.sleep(250); const f = small(RF.frame()); if (f) frames.push(f); }
    if (said) await said;
    return RF.moversFrom({ base: base, frames: frames, boxes: boxes, canvas: RF.frame() || base, careful: false });
  };
  // careful = a move must show in two pictures (fewer mistakes from one flicker)
  RF.moversFrom = async (res) => {
    const t = thr(), out = [];
    for (const b of res.boxes) {
      const m = res.frames.map((f) => RF.motionIn(res.base, f, b));
      const hits = m.filter((x) => x > t).length;
      if (res.careful ? hits >= 2 : hits >= 1) out.push({ box: b, score: Math.max.apply(null, m), who: await RF.whoIs(res.canvas, b) });
    }
    return Object.assign({}, res, { movers: out });
  };
  const moverNames = (res) => (res && res.movers ? res.movers.map((m) => m.who.label) : []);
  RF.addJudge('freeze', {
    say: 'FREEZE!',
    run: () => RF.watchMovers(3),
    recheck: (res) => (res && res.base ? RF.moversFrom(Object.assign({}, res, { careful: true })) : res)
  });
  // compare / count from one picture (Claude vision, about 2-3 s; it never names people)
  const CMP = { type: 'object', properties: { answer: { type: 'string' }, winner: { type: 'string', enum: ['left', 'middle', 'right', 'tie', 'unclear'] } }, required: ['answer', 'winner'], additionalProperties: false };
  const seeCap = B.cap('vision', 60);                // shared with "what do you see" and homework photos
  const askPicture = async (c, question) => {
    const key = B.talk && B.talk.key();
    if (!key) return { error: 'key' };
    if (!seeCap.ok()) return { error: 'limit' };
    seeCap.use();
    const k = Math.min(1, 768 / Math.max(c.width, c.height)), s = document.createElement('canvas');
    s.width = Math.round(c.width * k); s.height = Math.round(c.height * k); s.getContext('2d').drawImage(c, 0, 0, s.width, s.height);
    try {
      const r = await B.talk.once({ key: key, maxTokens: 160, schema: CMP, system: 'You are a fair, fun referee for a family party game. Look at the photo and answer the question about the game (counting, which is tallest or biggest, which side wins). Never identify or describe people. Answer in one short, cheerful sentence. Say "unclear" if you cannot tell for sure.', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: s.toDataURL('image/jpeg', 0.75).split(',')[1] } }, { type: 'text', text: question || 'Which one wins?' }] });
      return r.json ? { answer: r.json.answer, side: r.json.winner } : { answer: String(r.text || '').slice(0, 200), side: 'unclear' };
    } catch (e) { return { error: e.kind || 'failed' }; }
  };
  RF.addJudge('compare', {
    say: 'Let me look closely...',
    run: async (opt) => { const c = RF.frame(); if (!c) return { error: 'camera' }; const q = (opt && opt.question) || 'Which one wins?'; return Object.assign({ canvas: c, question: q }, await askPicture(c, q)); },
    recheck: async (res) => (res && res.canvas ? Object.assign({}, res, await askPicture(res.canvas, res.question + ' Look extra carefully.')) : res)
  });

  RF.judge = async (name, opt) => {
    const j = judges[name];
    if (!j) return B.say("I don't know that game yet.");
    if (B.state.has('privateRoom')) return B.say('No pictures in here! This room is private.');   // Wave 1 (C3)
    if (name === 'freeze' && B.music && B.music.playing()) B.music.pause();   // musical statues: the music stops at "freeze"
    if (j.say && !(opt && opt.quiet)) await B.say(j.say);
    const res = await j.run(opt || {});
    if (res && res.error === 'stopped') return null;   // v14.7: a STOP while I looked: nothing announced
    lastJudge = { name: name, opt: opt, res: res };
    return RF.announce(name, res);
  };
  RF.lastCall = () => lastJudge;
  RF.announce = async (name, res, again) => {
    if (!res || res.error) return B.say(res && res.error === 'limit' ? "I've judged lots of pictures today! The host decides this one." : "Hmm, I couldn't judge that one. The host decides!");
    if (name === 'first-hand') {
      if (res.none) return B.say("Nobody raised a hand! Let's try again.");
      RF.sfx.ding(); flashEyes(1500);
      const anonWin = RF.kind() && res.winner.anon && !res.winner.team;
      const boxes = [Object.assign({ color: '#ffd36f', label: res.winner.label || 'first' }, res.box)].concat((res.others || []).map((b) => Object.assign({ color: '#9fb3c8' }, b)));
      RF.showFrame(res.canvas, again ? 'Checked again' : 'First hand up!', boxes, res.tied ? 'Very close!' : (res.others || []).length ? 'Others were close behind. Say "check again" to look again.' : '');
      history.push({ kind: 'judge', name: name, who: res.winner.label });
      if (res.tied) return B.say('Super close! In my picture, ' + (RF.kind() && res.tiedWho ? joinAnd(RF.groupWho(res.tiedWho)) : res.tied.join(' and ')) + ' all had hands up. The host decides!');
      if (anonWin) { const l = KIND_LINES.fast.pick(); return B.sayLine(l.id, (again ? 'I looked again. ' : '') + l.text); }   // NB-8: nobody singled out
      return B.say((again ? 'I looked again. ' : '') + B.vary('firstHand', ['First hand up: ', 'And the fastest is: ', 'Winner of this round: ']) + res.winner.label + '!');
    }
    if (name === 'freeze') {
      if (res.none) return B.say("I can't see the players. Say: can you see everyone?");
      const mover = (b) => res.movers.find((m) => m.box === b);
      // NB-8: in kind mode a mover I may not name gets no "moved" label on my screen either
      RF.showFrame(res.canvas, res.movers.length ? 'Who moved' : 'Nobody moved!', res.boxes.map((b) => { const m = mover(b); const hide = m && RF.kind() && m.who.anon; return Object.assign({}, b, { color: m && !hide ? '#ff5d6c' : '#7dff9a', label: m && !hide ? (m.who.name || 'moved') : hide ? '' : 'still' }); }), again ? 'Checked again, extra carefully.' : 'Say "check again" if you disagree.');
      history.push({ kind: 'judge', name: name, movers: moverNames(res) });
      if (!res.movers.length) { RF.sfx.ding(); return B.say((again ? 'I looked again: ' : '') + B.vary('statue', ['Wow! Perfect statues! Nobody moved!', 'Frozen solid! Great job, everyone!', 'Not even a wiggle! Amazing!'])); }
      RF.sfx.buzzer();
      if (RF.kind()) {
        const named = res.movers.filter((m) => !m.who.anon).map((m) => m.who.label), anon = res.movers.filter((m) => m.who.anon);
        const parts = [];
        if (named.length) parts.push(joinAnd(named) + ' moved! ' + B.vary('outLine', ['Sorry, you are out!', 'Out you go... with a smile!', 'Better luck next round!']));
        if (anon.length) { const l = KIND_LINES.wiggled.pick(); parts.push(l.text); }
        return B.say((again ? 'I looked again: ' : '') + parts.join(' '));
      }
      const names = moverNames(res);
      return B.say((again ? 'I looked again: ' : '') + (names.length === 1 ? names[0] + ' moved!' : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] + ' moved!') + ' ' + B.vary('outLine', ['Sorry, you are out!', 'Out you go... with a smile!', 'Better luck next round!']));
    }
    if (name === 'compare') {
      RF.showFrame(res.canvas, 'My call', [], res.answer);
      history.push({ kind: 'judge', name: name, answer: res.answer });
      if (res.side !== 'unclear') { RF.sfx.ding(); flashEyes(1500); }
      return B.say((again ? 'I looked again. ' : '') + res.answer);
    }
    return B.say('Done!');
  };
  // "check again": the same picture, judged more carefully. If the call stays the same, say so.
  RF.checkAgain = async () => {
    if (!lastJudge) return B.say('There is nothing to check yet.');
    const j = judges[lastJudge.name];
    if (!j || !j.recheck) return B.say("I can only check that one with a new try. Let's play it again!");
    await B.say(B.vary('recheck', ['Let me check again, very carefully...', 'Replay! Looking again...', 'Hmm, let me zoom in on my picture...']));
    const prev = lastJudge.res, res = await j.recheck(prev);
    lastJudge.res = res;
    const key = (r) => (r && r.winner ? [r.winner.label, r.tied || null] : r && r.movers ? moverNames(r) : r && r.answer);
    if (sameCall(key(prev), key(res))) { RF.sfx.ding(); return B.say(B.vary('stands', ['I checked again. My call stands!', 'Replay confirms it! The call stands!'])); }
    if (history.length && history[history.length - 1].kind === 'judge') history.pop();
    await B.say('Correction!');
    return RF.announce(lastJudge.name, res, true);
  };

  /* ---------- scores ---------- */
  const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10 };
  const COLORS = { red: '#ff5d6c', blue: '#4ea1ff', green: '#4fd67a', yellow: '#ffd84d', orange: '#ff9f43', purple: '#b07cff', pink: '#ff8fd0', white: '#f2f2f2', black: '#777', gray: '#999' };
  RF.setTeams = (list) => { teams = list.filter(Boolean); teams.forEach((t) => { if (!(t in scores)) scores[t] = 0; }); RF.showScores(); };
  // "reds" (from "Red's team") -> "red" when that name is on the board or the words had 's
  RF.resolveWho = (w, raw) => {
    w = String(w || '').replace(/^(?:team|the) /, '').replace(/ team$/, '').trim();
    const known = Object.keys(scores).concat(teams);
    if (known.indexOf(w) >= 0) return w;
    if (/s$/.test(w) && (known.indexOf(w.slice(0, -1)) >= 0 || new RegExp(w.slice(0, -1) + '[\u2019\']s', 'i').test(raw || ''))) return w.slice(0, -1);
    return w;
  };
  RF.addPoints = (who, pts) => {
    if (!who) return;
    if (!(who in scores)) scores[who] = 0;
    scores[who] += pts;
    history.push({ kind: 'score', who: who, pts: pts });
    if (pts > 0) RF.sfx.ding(); else RF.sfx.buzzer();
    RF.showScores();
  };
  RF.undo = () => {
    const h = history.pop();
    if (!h) return B.say('Nothing to undo.');
    if (h.kind === 'score') { scores[h.who] -= h.pts; RF.showScores(); return B.say('Undone! ' + cap(h.who) + ' is back to ' + scores[h.who] + '.'); }
    return B.say('Okay, that call is canceled. The host decides!');
  };
  RF.leader = () => { const ks = Object.keys(scores); if (!ks.length) return null; ks.sort((a, b) => scores[b] - scores[a]); return { name: cap(ks[0]), pts: scores[ks[0]], tie: ks.length > 1 && scores[ks[1]] === scores[ks[0]], second: ks[1] ? cap(ks[1]) : '' }; };
  RF.showScores = () => {
    if (!B.screen || !Object.keys(scores).length) return;
    const s = B.screen.open('score', { title: 'Scoreboard' + (round ? ' \u00b7 Round ' + round : '') });
    const ks = Object.keys(scores).sort((a, b) => scores[b] - scores[a]);
    const top = scores[ks[0]];
    ks.forEach((k) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:14px;margin:8px 0;padding:10px 16px;border-radius:16px;background:#101a30;border:4px solid ' + (COLORS[k] || '#6ff3ff');
      row.innerHTML = '<b style="flex:1;font-size:clamp(26px,6.5vmin,56px)"></b><b style="font-size:clamp(32px,8vmin,72px);font-variant-numeric:tabular-nums"></b>';
      row.children[0].textContent = (scores[k] === top && top > 0 ? '\u2605 ' : '') + cap(k);
      row.children[1].textContent = String(scores[k]);
      s.body.appendChild(row);
    });
  };
  RF.final = async () => {
    const l = RF.leader();
    if (!l || (l.pts <= 0 && !l.tie)) return B.say("No points yet! Let's play first.");
    RF.sfx.drumroll(2); await B.say('And the winner is...'); await B.sleep(900);
    RF.sfx.fanfare(); flashEyes(4000);
    RF.showScores();
    if (B.modes && B.modes.carMove && B.car.available()) B.modes.carMove('victory');
    return B.say(l.tie ? "It's a TIE between " + l.name + ' and ' + l.second + '! Everybody wins!' : fill(B.vary('winner', RF.WINNER), { win: l.name.toUpperCase(), pts: l.pts }));
  };

  /* ---------- a big countdown ("give them 30 seconds") ---------- */
  RF.countdown = (secs, label) => {
    clearInterval(countTimer);
    secs = B.clamp(Math.round(secs), 3, 600);
    const s = B.screen ? B.screen.open('count', { title: label || 'Countdown' }) : null;
    const big = document.createElement('div');
    big.className = 'b-count';
    big.style.cssText = 'font:800 clamp(90px,34vmin,300px)/1 -apple-system,sans-serif;text-align:center;margin-top:4vh;font-variant-numeric:tabular-nums;color:#6ff3ff';
    if (s) s.body.appendChild(big);
    const end = B.now() + secs * 1000;
    let last = -1;
    const draw = () => {
      const left = Math.max(0, Math.ceil((end - B.now()) / 1000));
      if (left === last) return;
      last = left;
      big.textContent = left >= 60 ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : String(left);
      big.style.color = left <= 5 ? '#ff5d6c' : '#6ff3ff';
      if (left <= 5 && left > 0) RF.sfx.tick();
      if (left === 10 && secs > 15) B.say('Ten seconds left!');
      if (left === 0) { clearInterval(countTimer); countTimer = null; RF.sfx.whistle(); flashEyes(1500); B.say(B.vary('timesup', RF.TIMES_UP)); }
    };
    draw();
    countTimer = setInterval(draw, 200);
    return 'countdown ' + secs + ' s';
  };

  /* ---------- race: first to shout "Done!" ---------- */
  RF.raceOn = () => !!race;
  RF.startRace = async () => {
    await B.say('When you finish, shout DONE! Ready... set...');
    RF.sfx.whistle(); await B.say('GO!');
    race = { t0: B.now() };
    B.state.set('refGame', true, { name: 'race' });
    return 'race started';
  };
  RF.done = async () => {
    if (!race) return null;
    const secs = Math.round((B.now() - race.t0) / 1000);
    race = null; B.state.set('refGame', false);
    RF.sfx.ding(); flashEyes(1500);
    await B.say('DONE in ' + secs + ' seconds! Whoever said done, raise your hand!');
    const res = await judges['first-hand'].run({ secs: 4, quiet: true });
    lastJudge = { name: 'first-hand', res: res };
    if (res.none || res.error) return B.say('Okay, the host will check who it was!');
    return RF.announce('first-hand', res);
  };
  B.wantOpenEars(() => !!race);                     // players shout "Done!" without "Bujji"

  /* ---------- FREEZE DANCE: music, then "FREEZE!", then who moved ---------- */
  RF.freezeDance = async (rounds) => {
    RF.halt();
    const my = runId;
    game = 'freeze dance'; B.state.set('refGame', true, { name: game });
    rounds = rounds || Number(B.setting('refFreezeRounds', '5')) || 5;
    await B.say('Freeze dance! Dance while the music plays. When it stops, FREEZE like a statue!');
    if (B.music) { if (B.music.playing()) B.music.resume(); else await B.music.play(''); }
    for (let i = 1; i <= rounds && my === runId; i++) {
      await B.sleep(RF.danceMs ? RF.danceMs() : 8000 + Math.random() * 12000);
      if (my !== runId) break;
      if (B.music) B.music.pause();
      RF.sfx.whistle();
      const res = await RF.watchMovers(3, () => B.say('FREEZE!'));
      if (my !== runId) break;
      lastJudge = { name: 'freeze', res: res };
      await RF.announce('freeze', res);
      if (i < rounds) {
        await B.sleep(2500); if (my !== runId) break;
        if (B.screen && B.screen.current() === 'judge') B.screen.close();
        await B.say(B.vary('danceAgain', ['Music back on! Dance!', 'Keep dancing!', 'And... dance!']));
        if (B.music) B.music.resume();
      }
    }
    if (my === runId) { game = null; B.state.set('refGame', false); await B.say('Freeze dance is over! Great dancing, everyone!'); }
  };

  /* ---------- SIMON SAYS: Bujji gives the commands and watches ---------- */
  RF.SIMON = ['touch your nose', 'put your hands up', 'clap your hands', 'touch your head', 'wave hello', 'jump', 'turn around', 'touch your toes', 'hop on one foot', 'flap your arms like a bird', 'make a funny face', 'pat your tummy'];
  RF.simonChance = () => Math.random();
  // opts.caller = 'Bujji' for "Bujji says" (the fun pack): the camera judges if it can see the players, else voice only, kindly.
  RF.simonPause = { gap: 1200, after: 3500, between: 1500 };
  RF.simon = async (rounds, opts) => {
    opts = opts || {};
    RF.halt();
    const my = runId;
    const bujji = opts.caller === 'Bujji', says = (bujji ? 'Bujji' : 'Simon') + ' says';
    game = bujji ? 'bujji says' : 'simon says'; B.state.set('refGame', true, { name: game });
    rounds = rounds || 8;
    let voiceOnly = !!opts.voiceOnly;
    await B.say(bujji ? "Let's play Bujji says! Only move when I say Bujji says. If I don't say it, freeze like a statue!" : "Simon Says! Only move when I say Simon says. If I don't say it, stay still!");
    let inRow = 0;
    for (let i = 0; i < rounds && my === runId; i++) {
      const cmd = RF.SIMON[Math.floor(Math.random() * RF.SIMON.length)];
      const simonSays = i === 0 ? true : inRow >= 2 ? false : RF.simonChance() < 0.6;
      await B.sleep(RF.simonPause.gap);
      if (my !== runId) break;
      if (simonSays) { inRow++; await B.say(says + '... ' + cmd + '!'); await B.sleep(RF.simonPause.after); continue; }
      inRow = 0;
      if (voiceOnly) {                                // I can't see: a trick command, then a kind laugh
        await B.say(cap(cmd) + '!'); await B.sleep(RF.simonPause.after * 0.7);
        if (my !== runId) break;
        await B.say(B.vary('bujjiVoice', ["Ha! I didn't say Bujji says! If you moved, do a silly bow!", "Gotcha! No Bujji says! Wiggle your nose if you moved!", 'Hee hee! That was a trick! Everyone who froze, you are amazing!']));
        continue;
      }
      const res = await RF.watchMovers(2.5, () => B.say(cap(cmd) + '!'));
      if (my !== runId) break;
      lastJudge = { name: 'freeze', res: res };
      if (res.none || res.error) {
        if (!bujji) { await B.say("I can't see the players. Say: can you see everyone?"); break; }
        voiceOnly = true;                             // Bujji says keeps going with voice only
        await B.say("I can't see everyone, so this game is on your honor! Ha! I didn't say Bujji says! If you moved, do a silly bow!");
        continue;
      }
      if (!res.movers.length) { RF.sfx.ding(); await B.say(B.vary('simonGood', ['Ha! I did not say ' + says + '! And nobody moved. You are good!', 'Nobody fell for it! Smart players!'])); }
      else if (bujji) {                               // kind: name them (adults she added) or by shirt color, and keep everyone playing
        RF.sfx.ding();
        // NB-8: by name only for the grown-ups she added; everyone else is "someone" (never a shirt color or a place)
        const names = RF.kind() ? RF.groupWho(res.movers.map((m) => m.who)) : moverNames(res);
        const shown = (b) => { const m = res.movers.find((x) => x.box === b); return m && !(RF.kind() && m.who.anon) ? m : null; };
        RF.showFrame(res.canvas, 'Who moved', res.boxes.map((b) => Object.assign({}, b, { color: shown(b) ? '#ffb36f' : '#7dff9a', label: shown(b) ? 'wiggled' : '' })), 'Just for fun: everyone keeps playing!');
        const who = joinAnd(names);
        await B.say(B.vary('bujjiMoved', ['Oopsie! ', 'Hee hee! ', 'Gotcha! ']) + who.charAt(0).toUpperCase() + who.slice(1) + ' moved! I didn\'t say Bujji says! ' + B.vary('bujjiKind', ['Shake it off, and stay in the game!', 'Next time, freeze like a statue!', 'Silly wiggles count as practice!']));
      }
      else await RF.announce('freeze', res);
      await B.sleep(RF.simonPause.between);
      if (my === runId && B.screen && B.screen.current() === 'judge') B.screen.close();
    }
    if (my === runId) { game = null; B.state.set('refGame', false); await B.say(bujji ? 'Bujji says is over! Great listening, everyone! Give yourselves a big clap!' : 'Simon Says is over! Great listening, everyone!'); }
  };

  /* ---------- what people say (after "Bujji") ---------- */
  const W = '^(?:hey |ok |okay )?(?:please )?';
  const r = (s) => { const x = new RegExp(W + '(?:' + s + ')(?: please)?$'); return (n) => x.exec(n); };   // r('...')(n) -> the match or null
  const SANCH = 's[aou]n ?(?:ch|sh|j)[aeiou]?l[aeiou]?[ck]+|s[aou]n ?ch[ae]ck|sun ?jack';
  RF.isStartPhrase = (n) => new RegExp('\\bready for (?:the |your |a |our |this )?(?:' + SANCH + '|game host|referee)(?: job| jobs| work| duty| role)?\\b').test(n) ||
    new RegExp('^(?:(?:are you )?ready )?(?:for )?(?:the )?(?:' + SANCH + ') job$').test(n) || /\bgame host job\b/.test(n);
  B.intent({ name: 'referee: start', priority: 70, match: (n) => (RF.isStartPhrase(n) || r('(?:start )?(?:referee|game host|sanchalak) mode|be (?:the|our) (?:referee|game host|sanchalak)')(n) ? true : null), run: () => RF.start() });
  B.intent({ name: 'referee: stop', priority: 70, match: (n) => (on && r('(?:the )?games? (?:is |are )?over|stop (?:the )?(?:referee|game host|sanchalak) mode|end (?:the )?games?|no more games|thank you sanchalak|good job sanchalak')(n) ? true : null), run: async () => { await RF.final(); RF.stop(); } });
  B.intent({ name: 'referee: see everyone', priority: 69, match: (n) => (r('can you see (?:everyone|everybody|all (?:the )?players|all of us|us all)|do you see (?:everyone|everybody|all of us)|count the players|how many people (?:do you see|can you see)|check the camera')(n) ? true : null), run: () => RF.checkView(false) });
  B.intent({ name: 'referee: camera', priority: 69, match: (n) => { const m = r('use (?:the |your )?(front|back|wide|ultra wide|selfie) camera')(n); return m ? { c: /wide/.test(m[1]) ? 'back-wide' : m[1] === 'back' ? 'back' : 'front' } : null; }, run: async (a) => { B.setSetting('refCam', a.c); const ok = await RF.useCamera(a.c); return B.say(ok ? 'Camera switched! Now say: can you see everyone?' : "I couldn't switch the camera here."); } });
  B.intent({ name: 'referee: teams', priority: 69, match: (n) => { const m = r('(?:the )?teams are (.{3,60})|(?:make|set|start) teams (.{3,60})|(.{3,40}) teams')(n); if (!m) return null; const cs = (m[1] || m[2] || m[3]).split(/,| and | versus | vs | /).map((x) => x.trim()).filter((x) => COLORS[x]); return cs.length >= 2 ? { t: cs } : null; }, run: (a) => { RF.setTeams(a.t); return B.say('Teams ready: ' + a.t.map(cap).join(' and ') + '! Wear your colors where I can see them!'); } });
  B.intent({ name: 'referee: points', priority: 69, match: (n, raw) => {
    if (!on) return null;
    const minus = /^(?:minus|take away|remove|take off|subtract) (a|an|one|two|three|four|five|\d+)(?: points?)? (?:from|for) (?:the )?(.{2,30})$/.exec(n);
    if (minus) return { who: RF.resolveWho(minus[2], raw), pts: -(NUMW[minus[1]] || Number(minus[1]) || 1) };
    const m = /^(?:give )?(?:a |an |one |two |three |four |five |ten |\d+ )?points? (?:to|for) (?:the )?(.{2,30})$/.exec(n) || /^(?:give )?(?:the )?(.{2,30}?) (?:a |an |one |two |three |four |five |ten |\d+ )?points?$/.exec(n);
    if (!m) return null;
    const pw = (/\b(a|an|one|two|three|four|five|ten|\d+) points?\b/.exec(n) || [])[1];
    const who = RF.resolveWho(m[1], raw);
    if (!who || /^(?:me|us|you|it|that|this|them)$/.test(who)) return null;
    return { who: who, pts: NUMW[pw] || Number(pw) || 1 };
  }, run: (a) => { RF.addPoints(a.who, a.pts); const p = Math.abs(a.pts); return B.say((a.pts > 0 ? (p === 1 ? 'One point' : p + ' points') + ' for ' : 'Minus ' + p + ' for ') + cap(a.who) + '! ' + cap(a.who) + ' has ' + scores[a.who] + '.'); } });
  B.intent({ name: 'referee: winning', priority: 69, match: (n) => (on && r('whos winning|who is winning|what is the score|whats the score|score please|the score|show (?:me |us )?the (?:score|scores|scoreboard)')(n) ? true : null), run: async () => { const l = RF.leader(); RF.showScores(); if (!l) return B.say('No points yet! Everybody is tied at zero!'); RF.sfx.drumroll(1.2); await B.sleep(1200); return B.say(l.tie ? "It's a tie between " + l.name + ' and ' + l.second + '!' : fill(B.vary('winning', RF.WINNING), { lead: l.name, pts: l.pts })); } });
  B.intent({ name: 'referee: times up', priority: 69, match: (n) => (on && r('times up|time is up|time up|stop the clock')(n) ? true : null), run: () => { clearInterval(countTimer); countTimer = null; RF.sfx.whistle(); flashEyes(1200); return B.say(B.vary('timesup', RF.TIMES_UP)); } });
  B.intent({ name: 'referee: cheating', priority: 69, match: (n) => (r('any cheating|is (?:anyone|anybody|somebody|someone) cheating|who is cheating|whos cheating|did (?:anyone|anybody|someone) cheat|any cheaters')(n) ? true : null), run: async () => { RF.sfx.drumroll(1.4); if (B.eyes) B.eyes.mood('puzzled', 2500); await B.sleep(1400); return B.say(B.vary('cheat', RF.CHEAT)); } });
  B.intent({ name: 'referee: declare', priority: 69, match: (n) => (on && r('declare the winner|who won|final score|announce the winner|and the winner is|who is the winner')(n) ? true : null), run: () => RF.final() });
  B.intent({ name: 'referee: next round', priority: 69, match: (n) => { const m = on ? r('next round|new round|start round (\\d+)|round (\\d+)')(n) : null; return m ? { k: Number(m[1] || m[2]) || 0 } : null; }, run: async (a) => { round = a.k || round + 1; RF.sfx.whistle(); await B.say('Round ' + round + '! Get ready!'); return RF.checkView(true); } });
  B.intent({ name: 'referee: undo', priority: 69, match: (n) => (on && r('undo|undo that|cancel that|take that back|wrong call|that was wrong')(n) ? true : null), run: () => RF.undo() });
  B.intent({ name: 'referee: check again', priority: 69, match: (n) => (on && r('check again|look again|are you sure|replay|check that again|check it again')(n) ? true : null), run: () => RF.checkAgain() });
  B.intent({ name: 'referee: countdown', priority: 66, match: (n) => {
    // (a plain "countdown from 10" stays the New Year countdown in modes.js)
    const m = r('(?:start )?(?:a )?count ?down (?:for |of )?(\\d+) (seconds?|minutes?)|give (?:us|them|everyone|me) (\\d+) (seconds?|minutes?)|start the clock(?: for)? (\\d+) (seconds?|minutes?)|(\\d+) (seconds?|minutes?) on the clock')(n);
    if (!m) return null;
    const num = Number(m[1] || m[3] || m[5] || m[7]), unit = m[2] || m[4] || m[6] || m[8] || 'seconds';
    return num ? { s: /min/.test(unit) ? num * 60 : num } : null;
  }, run: (a) => RF.countdown(a.s) });
  const carGame = () => !!(B.modes && B.modes.game && B.modes.game());   // the car's own games (tape race, Simon with wheels) keep their words
  B.intent({ name: 'referee: race', priority: 69, match: (n) => (on && !carGame() && r('start the race|ready set go|first to finish|race start|first one done wins')(n) ? true : null), run: () => RF.startRace() });
  B.intent({ name: 'referee: done', priority: 75, match: (n) => (race && /^(?:done|im done|i am done|we are done|were done|finished|i finished|we finished|done done)$/.test(n) ? true : null), run: () => RF.done() });
  B.intent({ name: 'referee: freeze dance', priority: 69, match: (n) => (r('(?:lets )?(?:play |start )?(?:a |the )?(?:freeze dance|musical statues|statue dance|dance freeze)(?: game)?')(n) ? true : null), run: async () => { if (!on) await RF.start(); RF.freezeDance(); return 'freeze dance'; } });
  // "Bujji says" (anytime): I call and judge with my camera if I can see the players, else voice only
  B.intent({ name: 'fun: bujji says', priority: 71, match: (n) => (/^(?:lets |let us )?(?:play |start )?(?:a )?(?:game of )?(?:bujji|buji|budji|bujjy) says(?: game)?(?: please)?$/.test(n) ? true : null), run: () => { RF.simon(8, { caller: 'Bujji' }); return 'bujji says'; } });
  // In game-host mode, Simon Says is judged by my camera (outside it, modes.js has the car's own Simon Says)
  B.intent({ name: 'referee: simon says', priority: 69, match: (n) => (on && !carGame() && r('(?:lets )?(?:play |start )?(?:a )?(?:game of )?simon says(?: game)?')(n) ? true : null), run: () => { RF.simon(); return 'simon says'; } });
  B.intent({ name: 'referee: stop game', priority: 69, match: (n) => (game && r('stop (?:the )?(?:game|dance|simon says|freeze dance)|enough|that is enough')(n) ? true : null), run: () => { RF.halt(); if (B.music && B.music.playing()) B.music.stop(); return B.say('Game stopped!'); } });
  B.intent({ name: 'referee: judge', priority: 69, match: (n) => {
    if (!on) return null;
    if (r('first hand(?: up)?|first to raise (?:a |their |your )?hands?|who raised (?:their |a )?hand first|hands up game|start the hand race|whoever raises (?:their |a )?hand first')(n)) return { j: 'first-hand' };
    if (r('freeze|everybody freeze|everyone freeze|who moved|freeze check|did anyone move|did anybody move')(n)) return { j: 'freeze' };
    const c = r('(?:which|whose|who has|count the|how many) (.{3,70})')(n);
    if (c && /\b(tallest|biggest|longest|most|highest|stack|tower|count|how many|winning side|more)\b/.test(n)) return { j: 'compare', q: n + '?' };
    return null;
  }, run: (a) => RF.judge(a.j, { question: a.q }) });
  B.intent({ name: 'referee: explain rules', priority: 68, match: (n) => { const m = on ? r('(?:explain|tell us|what are) the rules(?: of| for)? (.{2,40})')(n) : null; return m ? { g: m[1] } : null; }, run: (a) => (B.host.think ? B.host.think('Explain the rules of the party game "' + a.g + '" for kids and adults, in three short, fun sentences.') : null) });

  B.promptPart(() => (on ? 'Right now you are also the SANCHALAK (game host and referee): fun, fair, energetic, kid-safe. Round ' + round + '. Scores: ' + (Object.keys(scores).map((k) => k + ' ' + scores[k]).join(', ') || 'none yet') + '. You can explain game rules, cheer, and keep the energy high.' : ''), 12);

  B.settingsSection('Game host (Sanchalak)', (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint('Start: "Bujji, are you ready for the Sanchalak job?" Then: "can you see everyone?", "the teams are red and blue", "point to red", "two points for blue", "minus one for red", "who\'s winning?", "freeze dance", "Simon says", "first hand up", "freeze", "start the race", "which stack is tallest?", "give them 30 seconds", "check again", "undo", "time\'s up", "any cheating?", "next round", "declare the winner", "games are over".'));
    box.appendChild(ui.select('Camera for games', 'refCam', 'front', [['front', 'Front camera (screen to players)'], ['back-wide', 'Ultra-wide back camera (sees most)'], ['back', 'Back camera']]));   // v14.8b (N5): short enough for an iPhone
    box.appendChild(ui.select('How much moving counts as "moved"', 'refMoveThreshold', '0.12', [['0.08', 'A tiny wiggle'], ['0.12', 'A small move'], ['0.2', 'A big move']]));
    box.appendChild(ui.select('Freeze dance rounds', 'refFreezeRounds', '5', [['3', '3'], ['5', '5'], ['8', '8']]));
    box.appendChild(ui.check('Name only the grown-ups I know (everyone else, kids too, hears group words like "Someone wiggled!" or "A point for Blue!", never a shirt color or a place)', 'kindCallouts', true));
    box.appendChild(ui.hint('Honest limits: I judge from what my camera sees. People hidden behind others, very fast moves, dim light and tiny details may need the host\'s call. Each call takes about 2 to 3 seconds. I name only the adults Latha added; everyone else, and all kids, by team (or just "someone"). The pictures I judge from are shown on my screen and never saved.'));
    box.appendChild(ui.row([ui.confirmButton('Reset scores', 'Tap again to reset', () => { scores = {}; history = []; round = 0; teams.forEach((t) => { scores[t] = 0; }); })]));
  }, 46);
})();
