/*
  Max: PARTY HELPERS (v14.8). Everything here runs on the phone, with NO Claude call:
  - R9 STORIES: "Max, tell my friends how I built you" / "tell them about Playfeast" (and "... the short version").
    The words are hers, in brain/stories.json (maxStory, maxStoryShort, playfeastStory, playfeastStoryShort). While a
    text still starts with "PLACEHOLDER", I say "That story isn't ready yet." I tell it sentence by sentence, so a STOP
    (any stop word, a tap) ends it at once and "skip" ends the story. Hers only (owner mode: an admin command).
  - R13 GAME TIMER: "set a timer for 5 minutes" (while party mode or a game is on), "30 seconds for this round",
    "a 2 minute game timer" (words like round / game / turn / team always mean this timer). A BIG countdown on the
    screen; I say the time left at half time and at one minute, count the last 10 seconds out loud, then a clear end
    sound and "Time's up!". "How much time is left?" works for anyone; "pause / resume / cancel the timer" are hers.
    The rule for "set a timer for ...": only while party mode, a game or the referee is on, or with a round / game word;
    otherwise it stays the kitchen timer of memory.js (it rings like before).
  - G1 GUIDED ACCESS: "Max, how do I lock you on the screen?" -> the iPhone steps, out loud. On December 31, at the
    first hello after 5 PM when she is here, I remind her once to turn it on.
  - G4 THE MIDNIGHT SHOW (her switch "New Year countdown", on, only on December 31): at 11:55 PM I remind her to keep me
    awake and unlocked; at 11:59:50 PM the New Year face with gold sparkles, a LOUD 10-second countdown, "Happy New
    Year!" in English, Tamil and Telugu, a fanfare and a warm wish. It works only while my page is awake on the screen.
    STOP ends it. B.clock() is the clock (tests pretend the time).
  Lines with ids (line-<id>.mp3 = her own recording): party-story-notready-1, party-timer-*, party-ga-*,
  party-midnight-1 (from party-script/party-lines.json), party-midnight-keepawake-1, party-midnight-2,
  party-hny-ta-1, party-hny-te-1, party-wish-1.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.party) return;
  const P = B.party = {};
  const HERE = (document.currentScript && document.currentScript.src) || '';
  const ownerHere = () => { const O = B.owner; return !(O && O.gateOn && O.gateOn()) || !!(O.present && O.present(false)); };
  P.played = [];                                   // the sounds I made (for tests)

  /* ---------- sound: Web Audio, LOUD through B.loudOut() when the page has it ---------- */
  const ctxOf = () => { try { return B.audio ? B.audio() : null; } catch (e) { return null; } };
  const outOf = (c) => {
    try { if (typeof B.loudOut === 'function') { const n = B.loudOut(c); if (n && typeof n.connect === 'function') return n; } } catch (e) { /* plain out */ }
    return c.destination;
  };
  const tone = (c, out, f, t0, dur, type, vol) => {
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + t0;
    o.type = type || 'square'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
  };
  P.sound = (name) => {
    P.played.push(name); if (P.played.length > 30) P.played.shift();
    const c = ctxOf(); if (!c) return;
    try {
      if (c.state === 'suspended' && c.resume) c.resume();
      const out = outOf(c);
      if (name === 'end') [[880, 0, 0.22], [880, 0.3, 0.22], [1320, 0.6, 0.9]].forEach((x) => tone(c, out, x[0], x[1], x[2], 'square', 0.35));   // ding, ding, DING
      else if (name === 'fanfare') [[523, 0, 0.18], [659, 0.18, 0.18], [784, 0.36, 0.18], [1047, 0.56, 0.55], [784, 0.86, 0.12], [1047, 1.0, 0.9]].forEach((x) => tone(c, out, x[0], x[1], x[2], 'sawtooth', 0.3));
      else if (name === 'tick') tone(c, out, 1200, 0, 0.06, 'square', 0.2);
    } catch (e) { /* no sound, no problem */ }
  };
  const sayL = (id, text, opts) => (B.sayLine ? B.sayLine(id, text, opts) : B.say(text, opts));

  /* ======================= R9: her stories (brain/stories.json, her own words) ======================= */
  let stories = null, storiesAt = 0, story = null, lastStory = null;
  P.loadStories = async (force) => {
    if (stories && !force && Date.now() - storiesAt < 10 * 60000) return stories;
    try {
      const url = new URL('stories.json', HERE || location.href).href + '?v=' + encodeURIComponent(B.build || '14.8') + '.' + Math.floor(Date.now() / 600000);
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      stories = j && typeof j === 'object' ? j : {}; storiesAt = Date.now();
    } catch (e) { B.log('stories: could not load stories.json (' + ((e && e.message) || e) + ')'); stories = stories || null; }
    return stories;
  };
  P.ready = (text) => !!(text && String(text).trim() && !/^\s*PLACEHOLDER/i.test(String(text)));
  P.sentences = (text) => String(text || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=\S)/).map((s) => s.trim()).filter(Boolean);
  P.storyOn = () => !!story;
  P.tell = async (key, short) => {
    const all = await P.loadStories();
    const text = all ? all[key + (short ? 'Short' : '')] : '';
    lastStory = { key: key, at: B.now() };
    if (!P.ready(text)) return sayL('party-story-notready-1', "That story isn't ready yet.");
    const me = story = { key: key, short: !!short };
    const mark = B.stopMark ? B.stopMark() : 0;
    for (const s of P.sentences(B.named ? B.named(text) : text)) {
      if (story !== me || (B.stoppedSince && B.stoppedSince(mark))) return undefined;
      await B.say(s);
      if (story !== me || (B.stoppedSince && B.stoppedSince(mark))) return undefined;
      await B.sleep(250);                          // a breath between sentences
    }
    if (story === me) story = null;
    return undefined;
  };
  P.skipStory = () => { if (!story) return false; story = null; try { if (B.host.stopTalking) B.host.stopTalking(); } catch (e) { /* ignore */ } return true; };
  const PLAYFEAST = /\bplay ?feast|\bplay ?fest\b|\bplayfeast\b/;
  const SHORT = /\b(?:short|shorter|quick|quicker|small) (?:version|one|story)\b|\bin short\b|\bbriefly\b|\bthe short version\b/;
  P.storyAsk = (n) => {
    if (!/\b(?:tell|share|say)\b/.test(n)) return null;
    if (PLAYFEAST.test(n) && /\babout\b|\bstory\b/.test(n)) return { key: 'playfeastStory', short: SHORT.test(n) };
    if (/\bhow (?:i|we|latha|she|my mom|mom|mommy|amma) (?:built|made|build|make|created)(?: you)?\b|\bhow you were (?:built|made)\b|\byour (?:own )?story\b|\bthe story of (?:how you|you)\b/.test(n)) return { key: 'maxStory', short: SHORT.test(n) };
    return null;
  };
  B.intent({ name: 'party: story', priority: 62, match: (n) => {
    const a = P.storyAsk(n);
    if (a) return a;
    if (lastStory && B.now() - lastStory.at < 5 * 60000 && /^(?:(?:tell (?:them|us|me|my friends) )?(?:the )?(?:short|shorter|quick) (?:version|one))(?: please)?$/.test(n)) return { key: lastStory.key, short: true };
    return null;
  }, run: (a) => { P.skipStory(); return P.tell(a.key, a.short); } });
  B.intent({ name: 'party: skip', priority: 76, open: true, match: (n) => (story && /^(?:please )?(?:skip|skip it|skip that|skip this|skip the story|skip story|skip this story|next please)$/.test(n) ? true : null),
    run: () => { P.skipStory(); return sayL('party-story-skip-1', 'Okay, I will skip the story.'); } });
  if (B.wantOpenEars) B.wantOpenEars(() => !!story);
  B.skill({ id: 'party: story', busy: () => !!story, stop: () => { story = null; } });

  /* ======================= R13: the game timer ======================= */
  let gt = null, gtTimer = null;                  // {total, end, left (while paused), paused, half, min, said: {}}
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, fifty: 50, sixty: 60, ninety: 90 };
  P.amountMs = (text) => {
    if (B.memory && B.memory.amountMs) return B.memory.amountMs(text);
    const m = /\b(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty five|forty|fifty|sixty|ninety)\s*(seconds?|secs?|minutes?|mins?)\b/.exec(B.norm(text));
    if (!m) return 0;
    return Math.round((NUM[m[1]] != null ? NUM[m[1]] : Number(m[1])) * (/^s/.test(m[2]) ? 1000 : 60000));
  };
  const spoken = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000)), m = Math.floor(s / 60), r = s % 60;
    const part = (v, w) => v + ' ' + w + (v === 1 ? '' : 's');
    return m && r ? part(m, 'minute') + ' and ' + part(r, 'second') : m ? part(m, 'minute') : part(r, 'second');
  };
  const gameOn = () => !!((B.modes && B.modes.mode && B.modes.mode() === 'party') || (B.modes && B.modes.game && B.modes.game()) || (B.referee && B.referee.on && B.referee.on()) || B.state.has('game') || B.state.has('refGame'));
  P.timerContext = gameOn;
  // words that always mean the game timer ("30 seconds for this round", "a 2 minute game timer", "per team")
  P.ROUNDY = /\b(?:this|the|each|every|per|next|a|one|our) (?:round|turn)\b|\bround timer\b|\bgame timer\b|\bparty timer\b|\btimer for (?:the |this |our )?(?:game|round|team|teams)\b|\bfor (?:this|the|each|every|our) (?:game|team)\b|\bper team\b/;
  P.timerLeft = () => (gt ? (gt.paused ? gt.left : Math.max(0, gt.end - B.now())) : 0);
  P.timerOn = () => !!gt;
  let screen = null, big = null, note = null;
  function draw() {
    if (!gt) return;
    if (!screen || (B.screen && B.screen.current() !== 'gametimer')) {
      screen = B.screen ? B.screen.open('gametimer', { title: 'Game timer', onClose: (quiet) => { if (!quiet && gt) P.cancelTimer(true); screen = null; } }) : null;
      if (screen) {
        big = document.createElement('div'); big.className = 'b-count';
        big.style.cssText = 'font:800 clamp(90px,34vmin,300px)/1 -apple-system,sans-serif;text-align:center;margin-top:4vh;font-variant-numeric:tabular-nums;color:#6ff3ff';
        note = document.createElement('div'); note.className = 'b-mid'; note.style.textAlign = 'center';
        screen.body.appendChild(big); screen.body.appendChild(note);
      }
    }
    if (!big) return;
    const left = Math.ceil(P.timerLeft() / 1000);
    big.textContent = left >= 60 ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : String(left);
    big.style.color = left <= 10 ? '#ff5d6c' : '#6ff3ff';
    note.textContent = gt.paused ? 'Paused. Say "resume the timer".' : '';
  }
  function tick() {
    if (!gt) return;
    draw();
    if (gt.paused) return;
    const ms = gt.end - B.now(), s = Math.ceil(ms / 1000);
    if (gt.half && !gt.said.half && ms <= gt.total / 2 && ms > 11000) { gt.said.half = true; sayL('party-timer-half-1', 'Half time! ' + spoken(ms) + ' left.'); }
    if (gt.min && !gt.said.min && ms <= 60000 && ms > 11000) { gt.said.min = true; sayL('party-timer-minute-1', 'One minute left!'); }
    if (s <= 10 && s >= 1 && !gt.said['n' + s] && ms > 0) { gt.said['n' + s] = true; P.sound('tick'); B.say(String(s), { loud: true }); }
    if (ms <= 0) {
      clearInterval(gtTimer); gtTimer = null; gt = null;
      if (B.eyes && B.eyes.mood) B.eyes.mood('victory', 2500);
      P.sound('end');
      sayL('party-timer-end-1', "Time's up!", { loud: true });
      setTimeout(() => { if (!gt && B.screen && B.screen.current() === 'gametimer') B.screen.close('gametimer'); }, 4000);
    }
  }
  P.startTimer = (ms) => {
    ms = B.clamp(Math.round(ms), 5000, 3600000);
    clearInterval(gtTimer);
    gt = { total: ms, end: B.now() + ms, paused: false, left: 0, half: ms >= 20000, min: ms > 90000 && Math.abs(ms / 2 - 60000) > 5000, said: {} };
    if (ms <= 10000) for (let k = Math.ceil(ms / 1000) + 1; k <= 10; k++) gt.said['n' + k] = true;   // (a short timer counts from its own start)
    draw();
    gtTimer = setInterval(tick, 100);
    return sayL('', 'Game timer: ' + spoken(ms) + '. Go!');
  };
  P.pauseTimer = () => { if (!gt || gt.paused) return false; gt.left = Math.max(0, gt.end - B.now()); gt.paused = true; draw(); return true; };
  P.resumeTimer = () => { if (!gt || !gt.paused) return false; gt.end = B.now() + gt.left; gt.paused = false; draw(); return true; };
  P.cancelTimer = (quiet) => { if (!gt) return false; gt = null; clearInterval(gtTimer); gtTimer = null; if (B.screen && B.screen.current() === 'gametimer') B.screen.close('gametimer'); screen = null; big = null; return true; };
  B.intent({ name: 'party: timer start', priority: 34, match: (n) => {
    if (/\b(?:cancel|stop|delete|pause|resume|how much|how long|left|remind me)\b/.test(n)) return null;
    const roundy = P.ROUNDY.test(n);
    if (!roundy && !(/\btimer\b/.test(n) && gameOn())) return null;
    const ms = P.amountMs(n);
    return ms ? { ms: ms } : null;
  }, run: (a) => P.startTimer(a.ms) });
  B.intent({ name: 'party: timer left', priority: 35, match: (n) => (gt && (/\b(?:how much time|how long)\b.*\b(?:left|remaining|have|got)\b|\btime left\b|\bhow much time\b/.test(n)) ? true : null),
    run: () => { const l = P.timerLeft(); return B.say(gt && gt.paused ? 'The timer is paused, with ' + spoken(l) + ' left.' : spoken(l) + ' left!'); } });
  B.intent({ name: 'party: timer pause', priority: 35, match: (n) => (gt && /\b(?:pause|hold)\b.*\b(?:timer|clock)\b|^(?:pause|hold on) (?:it|the game)$/.test(n) ? true : null),
    run: () => (P.pauseTimer() ? sayL('party-timer-paused-1', 'Timer paused. Say "resume the timer" when you are ready.') : B.say('The timer is already paused.')) });
  B.intent({ name: 'party: timer resume', priority: 35, match: (n) => (gt && gt.paused && /\b(?:resume|continue|unpause|restart|start)\b.*\b(?:timer|clock)\b|^(?:resume|continue|go on)$/.test(n) ? true : null),
    run: () => { P.resumeTimer(); return B.say('Timer running again! ' + spoken(P.timerLeft()) + ' left.'); } });
  B.intent({ name: 'party: timer cancel', priority: 35, match: (n) => (gt && /\b(?:cancel|stop|end|clear|delete|turn off)\b.*\b(?:timer|clock)\b/.test(n) ? true : null),
    run: () => { P.cancelTimer(); return sayL('party-timer-canceled-1', 'Okay, the game timer is canceled.'); } });
  B.skill({ id: 'party: game timer', busy: () => !!gt, stop: () => { P.cancelTimer(true); } });

  /* ======================= G1: Guided Access (lock me on the screen) ======================= */
  P.GA_STEPS = [
    "Here's how to lock me on the screen, so nobody can leave my page.",
    "First, open the iPhone's Settings app. Go to Accessibility, then Guided Access.",
    'Turn Guided Access on.',
    'Tap Passcode Settings, then Set Guided Access Passcode, and pick a passcode.',
    'Now come back to me, and triple-click the side button.',
    'Tap Start at the top right. Now I stay on the screen.',
    'To end it, triple-click the side button again and type your passcode.'
  ];
  let ga = null;
  P.guidedHelp = async () => {
    const me = ga = {};
    const mark = B.stopMark ? B.stopMark() : 0;
    if (B.screen) {
      const s = B.screen.open('guided', { title: 'Lock me on the screen (Guided Access)' });
      P.GA_STEPS.slice(1).forEach((t, i) => { const d = document.createElement('div'); d.className = 'b-mid'; d.style.margin = '10px 0'; d.textContent = (i + 1) + '. ' + t; s.body.appendChild(d); });
    }
    for (let i = 0; i < P.GA_STEPS.length; i++) {
      if (ga !== me || (B.stoppedSince && B.stoppedSince(mark))) return undefined;
      await sayL('party-ga-' + (i + 1), P.GA_STEPS[i]);
      await B.sleep(300);
    }
    if (ga === me) ga = null;
    return undefined;
  };
  B.intent({ name: 'party: guided access', priority: 40, match: (n) => (/\bguided access\b|\bhow (?:do|can|could) (?:i|we|you) (?:lock|keep|pin|hold|stick) you (?:on|to) (?:the |my )?screen\b|\bhow (?:do|can) (?:i|we) lock you\b|\block you on the screen\b|\bhow do i stop (?:people|them|kids|anyone) (?:from )?(?:leaving|closing) (?:you|your page|the app)\b/.test(n) ? true : null), run: () => P.guidedHelp() });
  B.skill({ id: 'party: guided access help', busy: () => !!ga, stop: () => { ga = null; if (B.screen && B.screen.current() === 'guided') B.screen.close('guided'); } });
  // December 31, the first hello after 5 PM with her here: one reminder (the page's greeting asks memory.morningLine)
  const GA_REMIND = "Tonight is the party! Please turn on Guided Access so nobody can leave my screen. Say: Max, how do I lock you on the screen? and I'll tell you how.";
  P.gaReminderDue = () => { const d = B.clock(); return d.getMonth() === 11 && d.getDate() === 31 && d.getHours() >= 17 && B.store.get('gaReminded', 0) !== d.getFullYear() && !B.state.has('privateRoom') && ownerHere(); };
  P.gaReminderLine = () => { if (!P.gaReminderDue()) return ''; B.store.set('gaReminded', B.clock().getFullYear()); return B.named ? B.named(GA_REMIND) : GA_REMIND; };
  if (B.memory && typeof B.memory.morningLine === 'function' && !B.memory.morningLine.party) {
    const orig = B.memory.morningLine;
    const wrapped = async function () {
      let a = '';
      try { a = await orig.apply(this, arguments); } catch (e) { a = ''; }
      const r = P.gaReminderLine();
      return [a, r].filter(Boolean).join(' ');
    };
    wrapped.party = true;
    B.memory.morningLine = wrapped;
  }
  // ...and when her face is seen (a greeting by name does not ask morningLine): said when I'm free
  B.on('owner-seen', () => {
    if (!P.gaReminderDue()) return;
    const hs = B.hostState();
    if (hs.speaking || hs.thinking || hs.settingsOpen) return;
    const l = P.gaReminderLine();
    if (l) sayL('party-ga-remind-1', l);
  });

  /* ======================= G4: the midnight show (her switch, only on December 31) ======================= */
  let show = null, faceBack = null;
  P.showOn = () => !!show;
  const isEve = (d) => d.getMonth() === 11 && d.getDate() === 31;
  const looksPreview = (id) => { try { if (B.looks && B.looks.apply) { B.looks.apply(id, { preview: true, quiet: true }); return true; } } catch (e) { /* no face library */ } return false; };
  P.restoreFace = () => {
    clearTimeout(faceBack); faceBack = null;
    const LK = B.looks;
    try {
      if (!LK) return;
      if (LK.endPreview) LK.endPreview();
      else if (LK.openGallery && LK.closeGallery) { LK.openGallery(''); LK.closeGallery(false); }   // (ends a preview with the public calls)
    } catch (e) { /* ignore */ }
    if (B.eyes && B.eyes.party && !(B.modes && B.modes.mode && B.modes.mode() === 'party')) B.eyes.party(false);
  };
  const waitUntil = async (t, me) => { while (show === me && B.clock().getTime() < t) await B.sleep(40); return show === me; };
  P.remindKeepAwake = async () => {
    await sayL('party-midnight-1', 'Five minutes to midnight! Phones ready, smiles ready, hugs ready!', { loud: true });
    return sayL('party-midnight-keepawake-1', 'Please keep me awake and unlocked, so I can count down with everyone at midnight.');
  };
  P.startShow = async () => {
    if (show) return 'already on';
    const now = B.clock(), y = now.getFullYear() + (now.getMonth() === 0 ? -1 : 0);
    const midnight = new Date(y + 1, 0, 1, 0, 0, 0, 0).getTime();
    const me = show = { at: now.getTime() };
    B.state.set('newYearShow', true);
    looksPreview('party-newyear');                  // the New Year face (gold sparkles come with it)
    if (B.eyes && B.eyes.party) B.eyes.party(true);
    if (B.eyes && B.eyes.mood) B.eyes.mood('victory', 12000);
    const from = Math.max(1, Math.min(10, Math.ceil((midnight - B.clock().getTime()) / 1000)));
    for (let i = from; i >= 1; i--) {
      if (!(await waitUntil(midnight - i * 1000, me))) return 'stopped';
      if (B.clock().getTime() > midnight - i * 1000 + 5000) continue;   // v14.9 (QA-149 SHOULD FIX 6): my page slept: no burst of old numbers
      if (B.eyes && B.eyes.beat) B.eyes.beat(1.3);
      B.say(String(i), { loud: true });
    }
    if (!(await waitUntil(midnight, me))) return 'stopped';
    if (B.clock().getTime() - midnight > 60000) {      // v14.9 (QA-149 SHOULD FIX 6): woke more than a minute late: no late loud cheer
      show = null; B.state.set('newYearShow', false); P.restoreFace();
      B.log('midnight show: my page woke up after midnight, so no late cheer');
      return 'late';
    }
    P.sound('fanfare');
    const year = y + 1;
    await sayL(year === 2027 ? 'party-midnight-2' : '', 'Happy New Year! Welcome, ' + year + '!', { loud: true });
    if (show !== me) return 'stopped';
    const L = B.lang;
    await sayL('party-hny-ta-1', L && L.line ? L.line('ta', { native: 'இனிய புத்தாண்டு நல்வாழ்த்துக்கள்!', roman: 'Iniya puthaandu nalvaazhthukkal!' }) : 'Iniya puthaandu nalvaazhthukkal!', { loud: true });
    if (show !== me) return 'stopped';
    await sayL('party-hny-te-1', L && L.line ? L.line('te', { native: 'నూతన సంవత్సర శుభాకాంక్షలు!', roman: 'Nutana samvatsara shubhakankshalu!' }) : 'Nutana samvatsara shubhakankshalu!', { loud: true });
    if (show !== me) return 'stopped';
    await sayL(year === 2027 ? 'party-wish-1' : '', 'Happy New Year! May ' + year + ' bring you lots of laughs and happy days!');
    if (show !== me) return 'stopped';
    show = null; B.state.set('newYearShow', false);
    faceBack = setTimeout(P.restoreFace, 10 * 60000);   // the New Year face stays for the first ten minutes of the year
    return 'done';
  };
  P.stopShow = () => { const was = !!show; show = null; B.state.set('newYearShow', false); P.restoreFace(); return was; };
  B.skill({ id: 'party: new year show', busy: () => !!show, stop: () => P.stopShow() });
  B.on('stop-all', (e) => { if (faceBack && B.personStop && B.personStop((e && e.reason) || '')) P.restoreFace(); });   // STOP also takes the party face off
  P.showTick = () => {
    if (!B.setting('newYearShow', true)) return '';
    const d = B.clock();
    if (!isEve(d) || B.state.has('privateRoom')) return '';
    const y = d.getFullYear(), h = d.getHours(), m = d.getMinutes(), s = d.getSeconds();
    if (h === 23 && m >= 55 && m < 59 && B.store.get('nyRemind', 0) !== y) { B.store.set('nyRemind', y); P.remindKeepAwake(); return 'remind'; }
    if (h === 23 && m === 59 && s >= 50 && !show && B.store.get('nyShow', 0) !== y) {
      // never two countdowns: modes.js's own New Year countdown (her older switch, or "count down from 10" said just now) counts alone
      if (B.setting('autoCountdown', false) || (B.modes && B.modes.game && B.modes.game() === 'Countdown')) { B.store.set('nyShow', y); B.log('midnight show: the countdown game of modes.js is counting, so that one counts'); return 'old one'; }
      B.store.set('nyShow', y); P.startShow(); return 'show';
    }
    return '';
  };
  setInterval(() => { try { P.showTick(); } catch (e) { /* ignore */ } }, 250);

  /* ---------- settings (her switch, behind the owner lock) ---------- */
  if (B.settingsSection) B.settingsSection('New Year countdown', (outer) => {
    const ui = B.ui, box = ui.el('div'); outer.appendChild(box);
    const draw2 = () => {
      box.textContent = '';
      box.appendChild(ui.hint(B.midnight && B.midnight.HINT ? B.midnight.HINT : 'On December 31 only: at 11:55 PM I remind you to keep me awake; at 11:59:50 PM the New Year face, a loud countdown, "Happy New Year!" in English, Tamil and Telugu, and a fanfare. It works only while my page is awake on the screen (keep me unlocked and plugged in; Guided Access helps). Anyone can say STOP.'));   // v14.9: brain/midnight.js has its own words
      if (B.owner && B.owner.lockedView && B.owner.lockedView(box, 'the New Year countdown', draw2)) return;
      box.appendChild(ui.check('New Year countdown (midnight show)', 'newYearShow', true));
      if (B.midnight && B.midnight.settingsInto) B.midnight.settingsInto(box);   // v14.9: count from 10 or 60, my own clock (party mode), the car dance
    };
    draw2();
  }, 46);

  // warm the stories file a little after start (never in the way; fails softly)
  setTimeout(() => { P.loadStories(); }, 4000);
})();
