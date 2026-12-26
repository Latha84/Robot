/*
  Latha's Robot: BRAIN CORE (v14).
  Plain script, no build step. Load it before the other brain/*.js files.
  Everything here stays on this phone: settings and memory use this phone's own storage.

  What it gives the other modules:
    Brain.on / off / emit       a tiny event bus
    Brain.host                  what the robot page lends the brain (say, stopTalking, think, camera video, car, ...)
    Brain.store                 this phone's storage (prefix lathaRobot.brain.)
    Brain.setting(name, def)    one setting, saved on the phone
    Brain.intent({...})         a spoken command handled right here, with no Claude call (fast and free)
    Brain.handleHeard(text)     the robot page calls this with every phrase it hears; true = handled
    Brain.tool({...})           an action Claude may ask for (play a song, set a timer, ...)
    Brain.promptPart(fn)        a line added to Claude's instructions (mode, language, memory, who is here)
    Brain.state                 what I'm doing right now (driving, music, game, ...)
    Brain.car                   the car, with brain-side safety checks on every move
                                (car.addGuard / car.addShaper: checks that also cover the page's own drive words, Claude's
                                 drive tool and the drive pad, because the brain wraps the page's car once)
    Brain.cap(name, perDay)     a daily limit (vision calls, song searches, ...)
    Brain.clock()               the date and time now (tests put a pretend clock here)
    Brain.sayLine(id, text)     a signature line: her own recorded clip if one is loaded for that id, else my voice
*/
(function () {
  'use strict';
  const B = window.Brain = window.Brain || {};
  if (B.coreReady) return;
  B.coreReady = true;
  B.version = '14';
  B.build = '14.10';                                 // v14.10: the exact version of these brain files (v14.9 + the party night: brain/partynight.js)

  /* ---------- small helpers ---------- */
  B.now = () => (window.performance && performance.now ? performance.now() : Date.now());
  B.clock = () => new Date();                     // wall-clock time (schedules, bedtime, moods); tests replace it
  B.clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  B.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  B.pick = (list) => list[Math.floor(Math.random() * list.length)];
  // "Robot, PLAY the song!!" -> "robot play the song"
  B.norm = (s) => String(s || '').toLowerCase()
    .replace(/[\u2019']/g, '')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')   // keep Tamil/Telugu vowel signs (\p{M})
    .replace(/\s+/g, ' ').trim();
  B.dayStr = (add) => {
    const d = new Date(); d.setDate(d.getDate() + (add || 0));
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };

  /* ---------- event bus ---------- */
  const subs = {};
  B.on = (type, fn) => { (subs[type] = subs[type] || []).push(fn); return () => B.off(type, fn); };
  B.off = (type, fn) => { const l = subs[type]; if (!l) return; const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); };
  B.emit = (type, data) => {
    [subs[type], subs['*']].forEach((list) => {
      (list || []).slice().forEach((fn) => {
        try { fn(data, type); } catch (e) { B.log('event "' + type + '" handler failed: ' + (e && e.message)); }
      });
    });
  };

  /* ---------- the robot page lends me these (Brain.useHost) ---------- */
  B.host = {
    say: null,            // say(text, {lang, onDone}) -> Promise (resolves when spoken)
    stopTalking: null,    // stop speech now and abort a Claude answer still coming
    think: null,          // think(text): send a question to Claude the normal way
    log: null,            // log(msg): the ears log
    video: null,          // the front camera <video>
    car: null,            // window.RobotCar from v13
    getState: null,       // -> {speaking, listening, thinking, mode, settingsOpen}
    setListenLang: null,  // setListenLang('ta-IN'): the language of the next listening turn
    showCaption: null,    // showCaption(text)
    face: null            // {face, svg, eyeL, eyeR}
  };
  B.useHost = (h) => { Object.assign(B.host, h || {}); wrapCar(B.host.car); B.emit('host', B.host); return B; };
  const LOG = [];
  B.log = (msg) => {
    LOG.push(msg); if (LOG.length > 60) LOG.shift();
    try { if (B.host.log) B.host.log('brain: ' + msg); } catch (e) { /* ignore */ }
  };
  B.logLines = () => LOG.slice();
  B.hostState = () => { try { return (B.host.getState && B.host.getState()) || {}; } catch (e) { return {}; } };

  /* ---------- storage on this phone ---------- */
  const P = 'lathaRobot.brain.';
  const mem = {};                                  // used if the phone blocks storage
  B.store = {
    get(k, def) {
      try { const v = localStorage.getItem(P + k); return v == null ? def : JSON.parse(v); }
      catch (e) { return k in mem ? mem[k] : def; }
    },
    set(k, v) { mem[k] = v; try { localStorage.setItem(P + k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
    del(k) { delete mem[k]; try { localStorage.removeItem(P + k); } catch (e) { /* ignore */ } }
  };

  /* ---------- settings (each module adds its own) ---------- */
  const SET_KEY = 'settings';
  const defaults = {};
  let saved = B.store.get(SET_KEY, {}) || {};
  // v14.8: window.BRAIN_DEFAULTS (set before the brain loads) changes a setting's starting value, never a saved choice.
  // Only the PC test kits use it today (testkit.js / mocks.js: strict owner-only mode off for the older test pages).
  B.setting = (name, def) => {
    if (!(name in defaults)) defaults[name] = (window.BRAIN_DEFAULTS && Object.prototype.hasOwnProperty.call(window.BRAIN_DEFAULTS, name)) ? window.BRAIN_DEFAULTS[name] : def;
    return (name in saved) ? saved[name] : defaults[name];
  };
  B.setSetting = (name, value) => {
    saved[name] = value; B.store.set(SET_KEY, saved);
    B.emit('setting', { name: name, value: value });
  };
  B.resetSettings = () => { saved = {}; B.store.set(SET_KEY, saved); B.emit('setting', { name: '*' }); };

  /* ---------- what I'm doing right now ---------- */
  const flags = {};
  B.state = {
    set(name, on, info) {
      const was = !!flags[name];
      if (on) flags[name] = info || true; else delete flags[name];
      if (was !== !!on) B.emit('state', { name: name, on: !!on, info: info });
    },
    has: (name) => !!flags[name],
    info: (name) => flags[name],
    list: () => Object.keys(flags)
  };

  /* ---------- daily limits (keep use far inside the free monthly credits) ---------- */
  B.cap = (name, perDay) => {
    const key = 'cap.' + name;
    const read = () => { const d = B.store.get(key, null); return d && d.day === B.dayStr(0) ? d.n : 0; };
    return {
      left: () => Math.max(0, perDay - read()),
      ok: () => read() < perDay,
      use: (n) => B.store.set(key, { day: B.dayStr(0), n: read() + (n || 1) })
    };
  };

  /* ---------- talking: always through the robot page's own voice ---------- */
  B.say = (text, opts) => {
    if (!text) return Promise.resolve();
    if (!B.host.say) { B.log('say (no voice yet): ' + text); return Promise.resolve(); }
    try { return Promise.resolve(B.host.say(text, opts || {})); }
    catch (e) { B.log('say failed: ' + e.message); return Promise.resolve(); }
  };
  // Open my ears for a short chat right now (after a greeting clip, a game question, ...).
  B.listenSoon = () => { try { if (B.host.listenSoon) B.host.listenSoon(); } catch (e) { /* ignore */ } };
  B.caption = (text) => { try { if (B.host.showCaption) B.host.showCaption(text); } catch (e) { /* ignore */ } };
  // v14.6: how the phone's VOICE says some words (the iPhone said "Bujji" as "Budgie"). Speech only: the page calls
  // Brain.respell(text) just before speechSynthesis gets it; the captions, the screen, the logs and her recorded clips
  // keep the real spelling. One pair per word, [the spelling, how to say it]: whole words, any case, and "Bujji's"
  // becomes "Boo-jee's". To add a word: one more pair here, or B.addRespell('Worcester', 'Wuss-ter').
  B.RESPELL = [['Bujji', 'Boo-jee']];
  const respellRes = new Map();
  const respellRe = (w) => { if (!respellRes.has(w)) respellRes.set(w, new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi')); return respellRes.get(w); };
  B.addRespell = (word, sayAs) => { word = String(word || '').trim(); sayAs = String(sayAs || '').trim(); if (!word || !sayAs) return false; B.RESPELL = B.RESPELL.filter((p) => p[0].toLowerCase() !== word.toLowerCase()).concat([[word, sayAs]]); return true; };
  B.respell = (text) => {
    let s = String(text == null ? '' : text);
    try { B.RESPELL.forEach((p) => { if (p && p[0] && p[1]) s = s.replace(respellRe(p[0]), p[1]); }); } catch (e) { /* the real text then */ }
    return s;
  };

  /* ---------- spoken commands handled right here (no Claude, instant, free) ---------- */
  const intents = [];
  // def = { name, priority (higher first), match(norm, raw, ctx) -> args or null, run(args, ctx), interim (also on partial words) }
  B.intent = (def) => { intents.push(def); intents.sort((a, b) => (b.priority || 0) - (a.priority || 0)); return def; };
  B.intents = () => intents.map((i) => i.name);
  // The robot page calls this with each phrase it heard. Returns true if a brain module handled it.
  /* ---------- my name (v14.6): one setting, 'robotName', "Max" by default (owner only, in owner.js) ---------- */
  // In the code, "Bujji" in a line means MY NAME: the robot page swaps it for the name just before the phone's voice
  // and the screen get it (B.named), so every line, a lab's too, says the name she picked. Hearing: the name (and the
  // ways the iPhone writes it) is heard as the same name word ("bujji") the commands already know (B.hearName).
  // "Bujji" itself still wakes me for a while (her habit); "Robot" is a quiet backup. ("Budgie" is not a wake word any more.)
  B.NAME_DEFAULT = 'Max';
  B.NAME_VARIANTS = { max: ['maxx', 'macs', 'macks'] };       // how the iPhone may write it (lowercase, no apostrophes)
  B.NAME_NATIVE = { max: { te: '\u0C2E\u0C4D\u0C2F\u0C3E\u0C15\u0C4D\u0C38\u0C4D', ta: '\u0BAE\u0BC7\u0B95\u0BCD\u0BB8\u0BCD' } };   // మ్యాక్స్ மேக்ஸ்
  // never a wake word right before these ("max volume", "max speed", "max it out")
  B.NAME_NOT_BEFORE = 'volume|speed|power|level|brightness|out|it|size|mode|setting|settings|limit|amount|points|score|temperature|temp|heat|loud|loudness|sound|bass|range|players|capacity|length|height|weight|price|load|value|number';
  B.name = () => {
    let v = '';
    try { v = String(B.setting('robotName', '') || ''); } catch (e) { v = ''; }
    v = v.replace(/[^\p{L}\p{M}\p{N} '\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20);
    return v || B.NAME_DEFAULT;
  };
  const esc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  B.nameForms = () => { const k = B.norm(B.name()); if (!k || k === 'bujji') return []; return [k].concat(B.NAME_VARIANTS[k] || []); };
  B.nameIn = (code) => { const k = B.norm(B.name()), n = B.NAME_NATIVE[k]; return (n && n[code]) || B.name(); };
  // a line -> the same line with my name ("Bujji" any case, "Bujji's"; the Tamil and Telugu spellings too)
  B.named = (text) => {
    let s = String(text == null ? '' : text);
    const nm = B.name();
    if (nm === 'Bujji') return s;
    s = s.replace(/\bBujji\b/gi, (m) => (m === m.toUpperCase() && m !== m.toLowerCase() ? nm.toUpperCase() : nm))
      .replace(/\u0C2C\u0C41\u0C1C\u0C4D\u0C1C\u0C3F/g, B.nameIn('te')).replace(/\u0BAA\u0BC1\u0B9C\u0BCD\u0B9C\u0BBF/g, B.nameIn('ta'));
    if (nm !== B.NAME_DEFAULT) s = s.replace(/\bMax\b/g, nm);     // her own lines written with the default name follow a new one
    return s;
  };
  // Show the name on the page: text on the screen that says "Bujji" says the name (the page turns this on; an element
  // with data-keep-name keeps its words, for the one hint that names the old wake word).
  B.nameWatch = (root) => {
    if (!root || B.nameWatch.on) return;
    B.nameWatch.on = true;
    const fix = (node) => {
      if (node.nodeType === 3) { const par = node.parentNode; if (par && par.closest && par.closest('[data-keep-name]')) return; if (/Bujji|\u0C2C\u0C41\u0C1C\u0C4D\u0C1C\u0C3F|\u0BAA\u0BC1\u0B9C\u0BCD\u0B9C\u0BBF/i.test(node.nodeValue)) { const v = B.named(node.nodeValue); if (v !== node.nodeValue) { node.__nameOrig = node.nodeValue; node.nodeValue = v; } } return; }
      if (node.nodeType !== 1 || /^(?:SCRIPT|STYLE|TEXTAREA)$/.test(node.nodeName) || (node.hasAttribute && node.hasAttribute('data-keep-name'))) return;
      ['placeholder', 'title', 'aria-label'].forEach((a) => { const v = node.getAttribute && node.getAttribute(a); if (v && /Bujji/i.test(v)) node.setAttribute(a, B.named(v)); });   // v14.7: any case ("bujji says")
      for (let c = node.firstChild; c; c = c.nextSibling) fix(c);
    };
    fix(root);
    // her new name: the words already on the screen change too
    B.nameWatch.again = () => { const walk = (n) => { if (n.nodeType === 3) { if (n.__nameOrig) { const v = B.named(n.__nameOrig); if (v !== n.nodeValue) n.nodeValue = v; } return; } for (let c = n.firstChild; c; c = c.nextSibling) walk(c); }; walk(root); };
    try { new MutationObserver((list) => list.forEach((m) => { if (m.type === 'characterData') fix(m.target); else m.addedNodes.forEach(fix); })).observe(root, { childList: true, subtree: true, characterData: true }); } catch (e) { /* no observer: the first pass only */ }
  };
  B.NAME_WORDS = 'bujji|buji|bujjy|bujjie|budji|booji|bujee|boogie|bougie|robot|robo';
  const WAKE_N = new RegExp('^(?:(?:hey|hi|hello|ok|okay|oh) )?(?:' + B.NAME_WORDS + '|\u0C2C\u0C41\u0C1C\u0C4D\u0C1C\u0C3F|\u0BAA\u0BC1\u0B9C\u0BCD\u0B9C\u0BBF)(?: |$)');
  // the name as written in raw words: "Max", "Maxx", "Macs", "Mack's"
  const rawForm = (f) => esc(f).replace(/ /g, '\\W+').replace(/([a-z])s$/, "$1['\u2019]?s");
  let wakeCache = { name: null };
  const wakeRes = () => {
    const nm = B.name();
    if (wakeCache.name === nm) return wakeCache;
    const forms = B.nameForms().map(rawForm), NB = "(?![ ]+(?:" + B.NAME_NOT_BEFORE + ")\\b)";
    const F = forms.length ? '(?:' + forms.join('|') + ')' : '';
    const k = B.norm(nm), nat = B.NAME_NATIVE[k] ? '|' + B.NAME_NATIVE[k].te + '|' + B.NAME_NATIVE[k].ta : '';
    // the page's wake rule: Bujji (anywhere, as before), the unsure ones and MY NAME only at the start (or after "hey" /
    // "okay", or alone), never inside a word ("Maxwell", "maximum") or before "volume" and the like
    const wake = '(?:\\b(?:hey |hi |hello |ok |okay )?(?:bujji|buji|bujjy|bujjie|budji|robot|robo)\\b' +
      '|^\\W*(?:(?:hey|hi|hello|ok|okay|oh)\\W+)?(?:booji|bujee|boogie|bougie)\\b' +
      (F ? '|^\\W*(?:(?:hey|hi|hello|ok|okay|oh)\\W+)?' + F + '\\b' + NB + '|\\b(?:hey|ok|okay)\\W+' + F + '\\b' + NB : '') +
      '|\u0C2C\u0C41\u0C1C\u0C4D\u0C1C\u0C3F|\u0BAA\u0BC1\u0B9C\u0BCD\u0B9C\u0BBF|\u0BB0\u0BCB\u0BAA\u0BCB|\u0BB0\u0BCB\u0BAA\u0BBE\u0B9F\u0BCD|\u0C30\u0C4B\u0C2C\u0C4B|\u0C30\u0C4B\u0C2C\u0C4B\u0C1F\u0C4D' + nat + ')[\\s,.!?]*';
    const strip = '^\\W*(?:(?:hey|hi|hello|ok|okay|oh)\\W+)?(?:(?:' + B.NAME_WORDS + ')\\b' + (F ? '|' + F + '\\b' + NB : '') + '|\u0C2C\u0C41\u0C1C\u0C4D\u0C1C\u0C3F|\u0BAA\u0BC1\u0B9C\u0BCD\u0B9C\u0BBF' + nat + ')[\\s,.!?]*';
    // heard words (after B.norm): my name at the start, after "hey"/"ok", before "says", or at the end ("thank you max")
    const nf = B.nameForms().map(esc), N = nf.length ? '(?:' + nf.join('|') + ')' : '';
    wakeCache = { name: nm, wake: new RegExp(wake, 'i'), strip: new RegExp(strip, 'i'), N: N,
      hStart: N ? new RegExp('^((?:(?:hey|hi|hello|ok|okay|oh) )?)' + N + '(?= |$)(?! (?:' + B.NAME_NOT_BEFORE + ')\\b)') : null,
      hHey: N ? new RegExp('\\b(hey|hi|hello|ok|okay) ' + N + '\\b(?! (?:' + B.NAME_NOT_BEFORE + ')\\b)', 'g') : null,
      hSays: N ? new RegExp('\\b' + N + ' says\\b', 'g') : null,
      hEnd: N ? new RegExp('^(.*\\S) ' + N + '$') : null };
    return wakeCache;
  };
  B.wakeRe = () => wakeRes().wake;                       // the robot page's "is this for me?" rule
  const NOT_AFTER_END = /\b(?:the|to|at|on|full|of|a|an|is|my|your|his|her|their|our|with|for|and|or|so|set|up|down|maximum|minimum|than)$/;
  B.hearName = (n) => {
    const w = wakeRes();
    if (!w.N || !n) return n;
    n = n.replace(w.hStart, '$1bujji').replace(w.hHey, '$1 bujji').replace(w.hSays, 'bujji says');
    const m = w.hEnd.exec(n);
    if (m && !NOT_AFTER_END.test(m[1])) n = m[1] + ' bujji';
    return n;
  };
  B.hearNorm = (s) => B.hearName(B.norm(s));
  B.stripName = (raw) => String(raw || '').replace(wakeRes().strip, '').trim();
  // With open ears (cooking, a video, a race) words without "Bujji" may only do these short controls:
  const OPEN_OK = /^(?:music: (?:pause|resume|stop|next|louder|quieter|volume n)|video: (?:bigger|smaller|back to face)|kitchen: (?:next|back|repeat|ingredients|timer|step n|done)|referee: done|stop everything|screen: close)$/;
  B.handleHeard = (text, ctx) => {
    ctx = ctx || {};
    let raw = String(text || '').trim();
    if (!raw) return false;
    let n = B.hearNorm(raw);
    if (WAKE_N.test(n)) { n = n.replace(WAKE_N, '').trim(); raw = B.stripName(raw) || raw; }
    if (!n) return false;
    B.emit('heard', { text: raw, norm: n, interim: !!ctx.interim });
    for (const it of intents) {
      if (ctx.interim && !it.interim) continue;
      if (ctx.open && !(it.open || OPEN_OK.test(it.name))) continue;   // no "Bujji" said: only the short controls
      let args = null;
      try { args = it.match(n, raw, ctx); } catch (e) { args = null; }
      if (args) {
        B.log('command: ' + it.name);
        B.lastIntent = { name: it.name, at: B.now(), text: raw };
        try {
          const r = it.run(args === true ? {} : args, Object.assign({ text: raw, norm: n }, ctx));
          if (r && r.catch) r.catch((e) => B.log(it.name + ' failed: ' + (e && e.message)));
        } catch (e) { B.log(it.name + ' failed: ' + (e && e.message)); }
        return true;
      }
    }
    return false;
  };

  // Which command would take these words (nothing runs). For tests and the ears log.
  B.whichIntent = (text, ctx) => {
    ctx = ctx || {};
    const raw = B.stripName(String(text || '').trim()) || String(text || '').trim();
    let n = B.hearNorm(String(text || ''));
    if (WAKE_N.test(n)) n = n.replace(WAKE_N, '').trim();
    if (!n) return '';
    for (const it of intents) {
      if (ctx.interim && !it.interim) continue;
      if (ctx.open && !(it.open || OPEN_OK.test(it.name))) continue;
      let a = null;
      try { a = it.match(n, raw, ctx); } catch (e) { a = null; }
      if (a) return it.name;
    }
    return '';
  };

  /* ---------- the skills registry (Wave 1, R0): every skill, today's and future ones, stops on STOP ---------- */
  // B.skill({ id, busy() -> bool, stop(reason), moves: true if it drives the car }). A plain "stop" (no "Bujji" needed
  // while a moving skill runs) stops every registered skill; so does any person's stop (a tap, the pad, another phone,
  // the car's edge stop). B.addBusy(fn, stopFn) is the short form.
  // THE CONTRACT (every lab, every new skill; tests/rules.html checks it):
  //  1. Register if the skill lasts longer than one reply: a loop, a timer, a game, a chat waiting for answers,
  //     a screen of its own, a sound, anything that moves the car (then moves: true).
  //  2. stop(reason) ends it AT ONCE (well under 0.5 s): clear its timers, stop its sounds, close its screen,
  //     drop its pending question, and never restart by itself. busy() is false right after.
  //  3. Reasons: B.personStop(reason) = a person's stop (end everything); 'table mode' reaches only moves: true skills.
  //  4. No own intent for plain stop words: "stop everything" (busy) and "stop: idle" (not busy) take them.
  //  5. Claude only through Brain.talk (askClaude / once), or check B.claudeBlocked() first (her room).
  //  6. In her room (B.state 'privateRoom'): no pictures, no faces, no Claude, nothing said aloud but her helper's lines.
  const skills = [];
  B.skill = (def) => { if (!def || typeof def.busy !== 'function') return null; const i = skills.findIndex((s) => s.id === def.id); if (i >= 0) skills.splice(i, 1); skills.push(def); return def; };
  B.addBusy = (fn, stopFn, id, moves) => B.skill({ id: id || 'skill' + (skills.length + 1), busy: fn, stop: stopFn, moves: !!moves });
  B.skills = () => skills.map((s) => ({ id: s.id, moves: !!s.moves, busy: (() => { try { return !!s.busy(); } catch (e) { return false; } })() }));
  const skillBusy = (s) => { try { return !!s.busy(); } catch (e) { return false; } };
  // Is a brain skill busy (music, a game, a dance, following, the translator, a ringing timer, a route, a helper visit)?
  B.busy = () => skills.some(skillBusy);
  B.movingSkill = () => skills.some((s) => s.moves && skillBusy(s));
  ['music', 'game', 'refGame', 'translating', 'gossip'].forEach((f) => B.addBusy(() => B.state.has(f), null, 'state:' + f));
  B.addBusy(() => B.state.has('dancing'), null, 'state:dancing', true);
  B.addBusy(() => !!(B.vision && B.vision.busy && B.vision.busy()), null, 'vision', true);
  B.addBusy(() => !!(B.memory && B.memory.ringing && B.memory.ringing()), null, 'timer ringing');
  // Which stops count as a PERSON's stop (end every skill, nothing starts the wheels again by itself)
  B.PERSON_STOP = /^(?:stop word|barge|barge-in|tap|remote stop|edge|lifted|bump|car stop: .+|safety)$/;
  B.personStop = (reason) => B.PERSON_STOP.test(String(reason || '')) || /stop word|barge|tap/.test(String(reason || ''));
  // v14.7: "did a person stop me since then?" A long job (a Claude answer, a countdown, a search) takes a mark when it
  // starts and checks it before it goes on: a STOP in between ends it quietly (it never starts again by itself).
  let personStops = 0;
  B.stopMark = () => personStops;
  B.stoppedSince = (mark) => personStops !== mark;
  B.on('stop-all', (e) => { if (B.personStop((e && e.reason) || '')) personStops++; });

  /* ---------- STOP words: English, Tamil and Telugu (written in English letters or in their own script) ---------- */
  // (\b only knows English letters, so the Tamil and Telugu script words sit outside it)
  B.STOP_EN = 'stop|stopp|halt|freeze|whoa|woah|enough|stay|quiet|be quiet|shush|stop it|stop everything|stop moving|stop the car|hold on';
  B.STOP_ROMAN = 'aapu|aapandi|aagu|aagandi|aapey|niruthu|nirutthu|niruthunga|nirutthunga|nillu|nillunga|podhum|pothum|chaalu';
  B.STOP_NATIVE = '\u0C06\u0C2A\u0C41|\u0C06\u0C17\u0C41|\u0C06\u0C2A\u0C02\u0C21\u0C3F|\u0C06\u0C17\u0C02\u0C21\u0C3F|\u0C38\u0C4D\u0C1F\u0C3E\u0C2A\u0C4D|\u0C1A\u0C3E\u0C32\u0C41|' +      // ఆపు ఆగు ఆపండి ఆగండి స్టాప్ చాలు
    '\u0BA8\u0BBF\u0BB1\u0BC1\u0BA4\u0BCD\u0BA4\u0BC1|\u0BA8\u0BBF\u0BB2\u0BCD\u0BB2\u0BC1|\u0BB8\u0BCD\u0B9F\u0BBE\u0BAA\u0BCD|\u0BAA\u0BCB\u0BA4\u0BC1\u0BAE\u0BCD';   // நிறுத்து நில்லு ஸ்டாப் போதும்
  B.STOP_ANY = new RegExp('\\b(?:' + B.STOP_EN + '|' + B.STOP_ROMAN + ')\\b|(?:' + B.STOP_NATIVE + ')', 'i');
  // the whole phrase is a stop ("stop", "Bujji, stop now", "aapu", "நிறுத்து", "please stop it")
  const ONLY_STOP = new RegExp('^(?:hey |ok |okay |oh )?(?:robot |robo )?(?:please )?(?:' + B.STOP_EN + '|' + B.STOP_ROMAN + '|' + B.STOP_NATIVE + ')(?: (?:it|now|please|robot|robo|bujji|buji|everything|all|right now|aapu|stop))*$');
  B.isOnlyStop = (n) => ONLY_STOP.test(B.hearNorm(n).replace(WAKE_N, '').trim());   // v14.6: "Max, stop" too
  // "wait" on its own is a pause (the helper's "later", a quiz), not a STOP, when a skill says so (Wave 1, I7).
  // While the car is moving the robot page still treats "wait" as a stop, to be safe.
  const softWaits = [];
  B.wantSoftWait = (fn) => softWaits.push(fn);
  B.softWait = (text) => /^(?:hey |ok |okay )?(?:robot |robo |bujji |buji )?(?:please )?(?:wait|wait a (?:minute|sec|second|bit)|one minute|one sec|hold on|just a minute|wait please)(?: please| bujji)?$/.test(B.hearNorm(text)) && softWaits.some((fn) => { try { return !!fn(); } catch (e) { return false; } });
  // With a moving skill on (following, a route, a dance, a car game), a plain "stop" works without "Bujji" (I1).
  // A plain "stop" / "wait" / "quiet" stops every brain skill (the robot page stops the car itself first).
  B.intent({
    name: 'stop everything', priority: 100,
    match: (n, raw) => {
      if (!B.busy() || (B.referee && B.referee.on() && /\bfreeze\b/.test(n))) return null;   // in games, "freeze" is a game call
      if (/^(?:hey |ok |okay )?(?:robot |robo )?(?:please )?wait(?: (?:please|robot|robo))*$/.test(n)) return B.softWait(raw || n) ? null : true;
      return ONLY_STOP.test(n) ? true : null;
    },
    run: () => { B.stopAll('stop word'); return B.say('Okay!'); }
  });
  // A plain STOP when nothing is busy is still mine (never Claude's): the lowest priority, so a skill's own words win.
  B.intent({
    name: 'stop: idle', priority: 1,
    match: (n) => (ONLY_STOP.test(n) && !(B.referee && B.referee.on() && /\bfreeze\b/.test(n)) ? true : null),
    run: () => { B.stopAll('stop word'); return B.say("Okay, I'm stopped."); }
  });
  // v14.6: "stop the game" when no game is on (the race ended by itself) is mine too, never Claude's. A running game's
  // own "stop the game" has a higher priority and wins.
  B.NO_GAME = /^(?:hey |ok |okay |oh )?(?:robot |robo )?(?:please )?(?:stop|end|quit|finish|cancel) (?:the |this |our |that )?(?:game|games|race|math race|quiz|round|match)(?: (?:please|now|bujji|robot|robo))*$/;
  B.intent({
    name: 'stop: no game', priority: 1,
    match: (n) => (B.NO_GAME.test(n) ? true : null),
    run: () => B.say(B.vary('noGame', ['Okay! No game is on right now.', 'Okay! The game is already over.']))
  });
  B.on('stop-all', (e) => {                        // every registered skill ends on a person's stop
    const reason = (e && e.reason) || '';
    const onlyMoving = reason === 'table mode';      // "you're on the table": only the skills that drive the car end
    if (!onlyMoving && !B.personStop(reason)) return;
    skills.forEach((s) => { if (s.stop && (!onlyMoving || s.moves) && skillBusy(s)) { try { s.stop(reason); } catch (x) { B.log('skill ' + s.id + ' stop failed: ' + (x && x.message)); } } });
  });

  /* ---------- actions Claude may ask for (tool use) ---------- */
  const tools = {};
  // def = { name, description, input_schema, run(input) -> string|Promise<string>, enabled() -> bool, validate(input) -> error text or '' }
  B.tool = (def) => { tools[def.name] = def; return def; };
  B.toolDefs = () => Object.values(tools)
    .filter((t) => { try { return !t.enabled || t.enabled(); } catch (e) { return false; } })
    .map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema }));
  B.hasTool = (name) => !!tools[name];
  B.runTool = async (name, input) => {
    const t = tools[name];
    if (!t) return { ok: false, text: 'unknown tool ' + name };
    if (input == null || typeof input !== 'object') return { ok: false, text: 'invalid input' };
    const err = t.validate ? t.validate(input) : B.checkSchema(t.input_schema, input);
    if (err) { B.log('tool ' + name + ' input rejected: ' + err); return { ok: false, text: 'invalid input: ' + err }; }
    try {
      const out = await t.run(input);
      return { ok: true, text: String(out == null ? 'done' : out).slice(0, 2000) };
    } catch (e) { return { ok: false, text: 'failed: ' + ((e && e.message) || e) }; }
  };
  // A small checker for the simple tool schemas used here (type, required, enum, min/max, maxLength).
  B.checkSchema = (schema, v) => {
    if (!schema) return '';
    const t = schema.type;
    if (t === 'object') {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return 'not an object';
      for (const k of (schema.required || [])) if (!(k in v)) return 'missing ' + k;
      for (const k of Object.keys(v)) {
        const ps = schema.properties && schema.properties[k];
        if (!ps) { if (schema.additionalProperties === false) return 'unexpected ' + k; continue; }
        const e = B.checkSchema(ps, v[k]); if (e) return k + ': ' + e;
      }
      return '';
    }
    if (t === 'string') {
      if (typeof v !== 'string') return 'not text';
      if (schema.enum && schema.enum.indexOf(v) < 0) return 'not one of ' + schema.enum.join('/');
      if (schema.maxLength && v.length > schema.maxLength) return 'too long';
      return '';
    }
    if (t === 'integer' || t === 'number') {
      if (typeof v !== 'number' || !isFinite(v)) return 'not a number';
      if (t === 'integer' && Math.round(v) !== v) return 'not a whole number';
      if (schema.minimum != null && v < schema.minimum) return 'too small';
      if (schema.maximum != null && v > schema.maximum) return 'too big';
      return '';
    }
    if (t === 'boolean') return typeof v === 'boolean' ? '' : 'not true/false';
    if (t === 'array') {
      if (!Array.isArray(v)) return 'not a list';
      if (schema.maxItems != null && v.length > schema.maxItems) return 'too many';
      for (const item of v) { const e = B.checkSchema(schema.items, item); if (e) return e; }
      return '';
    }
    return '';
  };

  /* ---------- lines added to Claude's instructions ---------- */
  const parts = [];
  B.promptPart = (fn, order) => { parts.push({ fn: fn, order: order || 50 }); parts.sort((a, b) => a.order - b.order); };
  B.systemExtra = () => parts.map((p) => { try { return p.fn() || ''; } catch (e) { return ''; } })
    .filter(Boolean).join(' ');

  /* ---------- the car, with brain-side safety on every move ---------- */
  // Format (from the car engineer, car\PROTOCOL.md): {c:'move', dir:'f'|'b'|'l'|'r', speed:0-100, ms:100-3000},
  // {c:'turn', deg}, {c:'seq', steps:[{dir,speed,ms}] (max 8, total <= 6000 ms)}, {c:'stop'}, {c:'head', angle}, {c:'mode', m}.
  const carApi = () => { const c = B.host.car || window.RobotCar || null; wrapCar(c); return c; };
  let lastMoveAt = 0, holdUntil = 0;
  // Guards say no to a move ("owner only", "table", "quiet hours"); shapers make it gentler (table mode).
  // They run for EVERY move: the brain's own, and (through the wrapped car) the page's drive words, Claude's
  // drive tool and the drive pad. A stop is never checked: it always goes through at once.
  const guards = [], shapers = [];
  const MOTION = { move: 1, turn: 1, seq: 1, mode: 1 };
  function vet(cmd, source) {
    if (!cmd || !MOTION[cmd.c]) return { cmd: cmd };
    for (const g of guards) { let why = ''; try { why = g(cmd, source) || ''; } catch (e) { why = ''; } if (why) return { why: why }; }
    let c = cmd;
    for (const f of shapers) { try { c = f(c, source) || c; } catch (e) { /* keep it */ } }
    return { cmd: c };
  }
  function wrapCar(car) {                         // once: the page's own sends pass the same checks
    if (!car || typeof car.send !== 'function' || car.__brainVet) return;
    const orig = car.send;
    car.send = function (cmd, source) {
      const v = vet(cmd, source || 'app');
      if (v.why) { B.log('car move refused: ' + v.why); B.emit('car-refused', { cmd: cmd, source: source || 'app', why: v.why }); return Promise.resolve({ t: 'ack', ok: false, why: v.why }); }
      return orig.call(this, v.cmd, source);
    };
    try { Object.defineProperty(car, '__brainVet', { value: true }); } catch (e) { /* ignore */ }
  }
  B.car = {
    api: carApi,
    available: () => { const c = carApi(); return !!(c && c.connected); },
    status: () => { const c = carApi(); return (c && c.status) || {}; },
    // Every brain module stops through here. The car's own local stop never waits for anything.
    // (Right after the car's own edge stop it backs up a little by itself: a skill ending then must not cancel that
    //  back-up with a stop of its own. A person's stop always goes to the car.)
    stop: (reason) => {
      const c = carApi();
      B.emit('stop-all', { reason: reason || 'stop' });
      if (B.state.has('edgeBackup') && !B.personStop(reason)) { B.log('car stop skipped (the car is backing away from an edge): ' + reason); return; }
      lastLocalStopAt = B.now();
      if (c && c.stop) { try { c.stop(reason || 'brain'); } catch (e) { /* ignore */ } }
    },
    // A short pause on all brain moves (after a stop, a wall or a lift), so nothing starts again by itself.
    hold: (ms) => { holdUntil = Math.max(holdUntil, B.now() + ms); },
    holding: () => B.now() < holdUntil,
    maxSpeed: () => B.clamp(Number(B.setting('carMaxSpeed', 70)) || 70, 20, 100),
    // Checks a brain move before it goes to the car. Returns '' if fine, else the reason.
    check: (cmd) => {
      if (!cmd || typeof cmd.c !== 'string') return 'bad command';
      if (cmd.c === 'stop') return '';
      if (!B.car.available()) return 'no car';
      if (B.state.has('lifted')) return 'lifted';
      if (B.car.holding()) return 'holding';
      if (B.hostState().settingsOpen) return 'settings open';
      const st = B.car.status();
      if ((cmd.c === 'move' && cmd.dir === 'f') || cmd.c === 'seq' && cmd.steps && cmd.steps.some((s) => s.dir === 'f')) {
        if (st.dist != null && st.dist > 0 && st.dist < B.setting('wallCm', 25)) return 'wall';
      }
      return '';
    },
    send: (cmd, source) => {
      const c = carApi();
      let why = B.car.check(cmd);
      if (!why) { const v = vet(cmd, source || 'brain'); why = v.why || ''; if (!why) cmd = v.cmd; }
      if (why) { B.log('car move skipped: ' + why); if (why !== 'no car') B.emit('car-refused', { cmd: cmd, source: source || 'brain', why: why }); return Promise.resolve({ ok: false, why: why }); }
      const safe = Object.assign({}, cmd);
      const cap = B.car.maxSpeed();
      if (safe.c === 'move') { safe.speed = B.clamp(Math.round(safe.speed == null ? 50 : safe.speed), 0, cap); safe.ms = B.clamp(Math.round(safe.ms || 300), 100, 3000); }
      if (safe.c === 'seq') {
        let total = 0;
        safe.steps = (safe.steps || []).slice(0, 8).map((s) => {
          const ms = B.clamp(Math.round(s.ms || 200), 100, 3000);
          total += ms;
          return { dir: s.dir, speed: B.clamp(Math.round(s.speed == null ? 50 : s.speed), 0, cap), ms: ms };
        }).filter((s, i, all) => all.slice(0, i + 1).reduce((a, x) => a + x.ms, 0) <= 6000);
        if (!safe.steps.length) return Promise.resolve({ ok: false, why: 'empty' });
      }
      lastMoveAt = B.now();
      B.emit('car-send', { cmd: safe, source: source || 'brain' });
      try { return Promise.resolve(c.send(safe, 'brain')).catch((e) => ({ ok: false, why: (e && e.message) || 'failed' })); }
      catch (e) { return Promise.resolve({ ok: false, why: e.message }); }
    },
    lastMoveAt: () => lastMoveAt,
    addGuard: (fn) => { guards.push(fn); },
    addShaper: (fn) => { shapers.push(fn); },
    vet: (cmd, source) => vet(cmd, source || 'brain')
  };

  // Wave 1 (NB-6): every celebration (a quiz answer, a winner, the countdown, Simon, "good robot") is the SAFE kind:
  // in place, every step 40% or less and undone by the next one, only in owner mode or after "let them drive"
  // (owner.js), never on a table (sensors.js), never on top of a dance. Otherwise only my eyes celebrate.
  // Returns the car's promise, or null (eyes only).
  B.SAFE_MOVES = {
    wiggle: [{ dir: 'l', speed: 40, ms: 200 }, { dir: 'r', speed: 40, ms: 200 }, { dir: 'l', speed: 40, ms: 200 }, { dir: 'r', speed: 40, ms: 200 }],
    victory: [{ dir: 'r', speed: 40, ms: 400 }, { dir: 'l', speed: 40, ms: 400 }, { dir: 'l', speed: 40, ms: 220 }, { dir: 'r', speed: 40, ms: 220 }],
    spin: [{ dir: 'r', speed: 40, ms: 600 }, { dir: 'l', speed: 40, ms: 600 }],
    forward: [{ dir: 'f', speed: 35, ms: 300 }], back: [{ dir: 'b', speed: 35, ms: 300 }],
    left: [{ dir: 'l', speed: 40, ms: 400 }], right: [{ dir: 'r', speed: 40, ms: 400 }]
  };
  B.celebrateAllowed = () => {
    if (!B.car.available() || !B.setting('carDance', true) || B.state.has('dancing')) return false;
    const O = B.owner;
    // (v14.6, polish #7: in friends mode SHE may still celebrate: her face fresh and in front, as the owner gate's drive rule)
    if (O && O.active && O.active() && !((O.mode() === 'owner' && !(O.partyOpen && O.partyOpen())) || O.letDrive() || (O.present && O.present(true)))) return false;   // v14.10: at the party "owner mode" is not "it is her"
    if (B.sensors && B.sensors.table && B.sensors.table()) return false;
    return true;
  };
  B.celebrate = (kind) => {
    const steps = B.SAFE_MOVES[kind] || B.SAFE_MOVES.wiggle;
    if (!B.celebrateAllowed()) return null;
    const st = B.car.status();
    if (st && st.moving) return null;                 // never on top of another move
    if (steps.some((s) => s.dir === 'f') && st.dist != null && st.dist > 0 && st.dist < 35) return null;
    return steps.length === 1 ? B.car.send({ c: 'move', dir: steps[0].dir, speed: steps[0].speed, ms: steps[0].ms }, 'brain') : B.car.send({ c: 'seq', steps: steps.map((s) => Object.assign({}, s)) }, 'brain');
  };
  // A game's small look-around turn (hide and seek, "say hi to everyone") at 40%, in place, instead of the car's
  // 50% "turn" (timed for 50%, so it runs a little longer; 1.5 s at most).
  B.gameTurn = (deg) => {
    const caps = (B.sensors && B.sensors.caps) || {}, per90 = Number(caps.spin90 || 500) || 500;
    const d = B.clamp(Number(deg) || 0, -360, 360);
    return { c: 'move', dir: d < 0 ? 'l' : 'r', speed: 40, ms: B.clamp(Math.round(Math.abs(d) / 90 * per90 * 50 / 40), 100, 1500) };
  };

  // v13 calls this for every car event: {type:'send', cmd, source}, {type:'done', id, why}, {type:'stop', reason},
  // {type:'status', status:{moving, mode, dist, lifted, uno, ...}}, {type:'link'|'peer'|'ack'|'pong'|'hello'}.
  // I hand every module one shape: the fields of the car's own message (t, why, dist, ...) plus 'type'.
  B.onCarEvent = (evt) => {
    if (!evt) return;
    let e = evt;
    if (evt.type === 'status' && evt.status) e = Object.assign({}, evt.status, { t: 'status', type: 'status' });
    else if (evt.type && !evt.t) e = Object.assign({ t: evt.type }, evt);
    if (e.t === 'stop') { lastLocalStopAt = B.now(); ownStops++; clearTimeout(ownStopsTimer); ownStopsTimer = setTimeout(() => { ownStops = 0; }, 1500); }   // this phone stopped the car (any reason)
    if (e.t === 'status') B.emit('car-status', e);
    B.emit('car', e);
    // A person stopped the car on the page ("stop" heard mid-sentence, the pad, a tap, settings, the page hidden):
    // every brain skill that moves the car (a dance, a route, following, a game) must stop too, not start again.
    if (e.t === 'stop' && /^(?:voice|pad|pad closed|tap|settings|page hidden|claude)$/.test(String(e.reason || ''))) {
      B.car.hold(1500);
      B.emit('stop-all', { reason: e.reason === 'voice' ? 'stop word' : e.reason === 'tap' ? 'tap' : 'car stop: ' + e.reason });
    }
    // Wave 1 (C2): a STOP from ANOTHER phone (dad's drive pad, a tablet). The car tells every phone "done, why: stop"
    // (car program 1.1.1 also when it was standing still between moves). If this phone did not stop it just now,
    // a person did: hold, and end every skill here too, so no dance beat or follow step starts the wheels again.
    // v14.7: the car answers each STOP with one "done, why: stop" (car 1.1.1: also when it stood still). An answer
    // this phone is still waiting for is its own; any other one is another phone's STOP, even right after one of mine
    // (a skill that stops the car between its own steps can no longer hide another phone's STOP).
    const mine = e.t === 'done' && e.why === 'stop' && ownStops > 0;
    if (mine) ownStops--;
    if (e.t === 'done' && e.why === 'stop' && !mine && (B.now() - lastLocalStopAt > 1500 || B.movingSkill())) {
      lastLocalStopAt = B.now();
      B.car.hold(1500);
      B.log('the car was stopped from another phone: every skill stops here too');
      B.emit('stop-all', { reason: 'remote stop' });
    }
  };
  let lastLocalStopAt = -1e9, ownStops = 0, ownStopsTimer = null;

  /* ---------- ONE shared sound engine (perf-lab P01) ---------- */
  // Every beep, sting, drumroll and the music beat-finder use this one AudioContext. Six separate ones made the
  // "Wake me up" tap slow (each one opens the phone's audio hardware) and iPhones allow only a few at a time.
  let audioCtx = null;
  B.audio = () => {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { audioCtx = null; }
    return audioCtx;
  };

  /* ---------- unlock (runs inside the "Wake me up" tap) ---------- */
  // iPhones only allow sound, motion sensors and media in a real tap. Each module adds its own unlock step.
  const unlocks = [];
  B.onUnlock = (fn) => unlocks.push(fn);
  B.unlock = () => { unlocks.forEach((fn) => { try { fn(); } catch (e) { B.log('unlock step failed: ' + e.message); } }); B.emit('unlocked'); };

  /* ---------- quiet: one question before I speak on my own (v14.6) ---------- */
  // The shared quiet service (roles-lab/services svc-quiet: a call, a movie, focus, night, her room) answers when it is
  // loaded. Without it, a small built-in version knows the night hours (the 'heartQuietHours' setting, 22:00-07:00),
  // "good night" (quiet until the morning) and her room. Kinds: 'reminder', 'greeting', 'idle', 'event', 'answer',
  // 'stop' and 'safety' (always speak). -> {how: 'speak' | 'soft' | 'caption' | 'wait' | 'drop', why}
  const QRULES = { night: { reminder: 'soft', event: 'wait', greeting: 'drop', idle: 'drop' }, room: { reminder: 'wait', event: 'wait', greeting: 'drop', idle: 'drop' } };
  const QRANK = { speak: 0, soft: 1, caption: 2, wait: 3, drop: 4 };
  const toMin = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  B.quiet = {
    hours: () => { const m = /^\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s*$/.exec(String(B.setting('heartQuietHours', '22:00-07:00') || '')); return m ? [toMin(m[1]), toMin(m[2])] : null; },
    isNight: (d) => {
      const h = B.quiet.hours(); if (!h || h[0] == null || h[1] == null || h[0] === h[1]) return false;
      d = d || B.clock(); const t = d.getHours() * 60 + d.getMinutes();
      return h[0] < h[1] ? t >= h[0] && t < h[1] : t >= h[0] || t < h[1];
    },
    // "good night": quiet until the end of the night hours (7:00 AM by default), even if it is only 9 PM
    goodNight: () => {
      const h = B.quiet.hours(), d = B.clock(), end = new Date(d.getTime());
      end.setHours(Math.floor(((h && h[1]) || 420) / 60), ((h && h[1]) || 420) % 60, 0, 0);
      if (end.getTime() <= d.getTime()) end.setDate(end.getDate() + 1);
      B.store.set('nightQuietUntil', end.getTime());
      B.emit('quiet', { on: true, reasons: ['night'] });
      return end.getTime();
    },
    nightOn: () => B.quiet.isNight() || B.clock().getTime() < (Number(B.store.get('nightQuietUntil', 0)) || 0),
    // opts.roomOk: something she set up in her room herself (a timer she said there), so her room does not hold it
    allows: (kind, opts) => {
      if (kind === 'stop' || kind === 'safety') return { how: 'speak', why: '' };
      const roomOk = !!(opts && opts.roomOk);
      let best = { how: 'speak', why: '' };
      const take = (r) => { if (r && QRANK[r.how] > QRANK[best.how]) best = { how: r.how, why: r.why || '' }; };
      try {
        if (B.svc && B.svc.quiet && B.svc.quiet.allows) { const r = B.svc.quiet.allows(kind); if (!(roomOk && r && /room/.test(String(r.why || '')))) take(r); }
      } catch (e) { /* the built-in rules below */ }
      if (B.quiet.nightOn()) take({ how: QRULES.night[kind] || 'speak', why: 'night' });
      if (B.state.has('privateRoom') && !roomOk) take({ how: QRULES.room[kind] || 'speak', why: 'room' });
      return best;
    }
  };

  /* ---------- stop everything (a stop word, a tap while busy, a wall, a lift) ---------- */
  B.stopAll = (reason) => {
    B.car.stop(reason);
    B.car.hold(1500);
    try { if (B.host.stopTalking) B.host.stopTalking(); } catch (e) { /* ignore */ }
  };

  /* ---------- varied short replies (never the same line twice in a row) ---------- */
  const bags = {};
  B.vary = (name, lines) => {                      // a shuffled bag per kind: every line once before any repeats
    let b = bags[name];
    if (!b || !b.left.length) {
      const last = b && b.last;
      const left = lines.slice().sort(() => Math.random() - 0.5);
      if (left.length > 1 && left[left.length - 1] === last) left.unshift(left.pop());
      b = bags[name] = { left: left, last: last };
    }
    const line = b.left.pop();
    b.last = line;
    return line;
  };
  // A signature line: if she loaded her own recorded clip for this id ("line-<id>.mp3", added with the faces),
  // play it; otherwise my normal voice says the text. Nothing is ever recorded or copied here.
  B.sayLine = async (id, text, opts) => {
    let clip = null;
    try { clip = id && B.faces && B.faces.clipFor ? B.faces.clipFor('line', String(id).toLowerCase()) : null; } catch (e) { clip = null; }
    // v14.7: never my OLD name out loud. A line that names me was recorded with "Bujji" in it, so its old clip is skipped
    // and my voice says it with my name, unless she recorded it again with my new name: "line-<id>-max.mp3".
    if (/Bujji/i.test(String(text || '')) && B.norm(B.name()) !== 'bujji') {
      let again = null;
      try { again = id && B.faces && B.faces.clipFor ? B.faces.clipFor('line', String(id).toLowerCase() + '-' + B.norm(B.name()).replace(/\s+/g, '-')) : null; } catch (e) { again = null; }
      if (clip && !again) B.log('clip ' + id + ' skipped: it says my old name');
      clip = again;
    }
    if (clip && B.faces.playClip) {
      B.caption(text);
      const ok = await B.faces.playClip(clip);
      if (ok) { if (opts && opts.listenAfter) B.listenSoon(); return; }
    }
    return B.say(text, opts);
  };
  // Lines with ids (for her approval list and for her own recorded clips): B.lineSet('refuse', [...]) -> pick() = {id, text}
  const lineSets = {};
  B.lineSet = (name, lines) => {
    lineSets[name] = lines;
    return { pick: () => { const t = B.vary('line:' + name, lines); return { id: name + '-' + (lines.indexOf(t) + 1), text: t }; } };
  };
  B.lineSets = () => Object.assign({}, lineSets);
  B.ack = () => B.vary('ack', ['Okay!', 'You got it!', 'Sure thing!', 'On it!', 'Done!', 'All set!', 'Okie dokie!', 'Got it!']);

  /* ---------- open ears: in kitchen, video and game time, short commands work without "Robot" ---------- */
  const earsWanted = [];
  B.wantOpenEars = (fn) => earsWanted.push(fn);
  B.wantOpenEars(() => B.movingSkill());              // Wave 1 (I1): while I drive by myself, "stop" works without "Bujji"
  B.openEars = () => earsWanted.some((fn) => { try { return !!fn(); } catch (e) { return false; } });
  const chatAdds = [];
  B.wantLongerChat = (fn) => chatAdds.push(fn);       // extra ms for the no-"Robot" chat window (kids think slowly)
  B.extraChatMs = () => chatAdds.reduce((m, fn) => { try { return Math.max(m, Number(fn()) || 0); } catch (e) { return m; } }, 0);
  // extra wake words (none used now; "Bujji" is the name): fn(heard) -> {index, 0: matchedText} or null
  const wakes = [];
  B.addWake = (fn) => wakes.push(fn);
  B.extraWake = (heard) => { for (const fn of wakes) { try { const m = fn(heard); if (m) return m; } catch (e) { /* ignore */ } } return null; };

  /* ---------- big screens (map, kitchen, whiteboard, lists): one at a time, with a close button ---------- */
  const SCR_CSS = '.b-scr{position:fixed;inset:0;z-index:9;display:flex;flex-direction:column;background:rgba(7,11,24,.97);color:#e8f6ff;font-family:-apple-system,"Segoe UI",sans-serif;padding:calc(env(safe-area-inset-top) + 8px) 12px calc(env(safe-area-inset-bottom) + 8px)}' +
    '.b-scr-head{display:flex;align-items:center;gap:10px;margin-left:66px;min-height:44px}.b-scr-head b{flex:1;font-size:clamp(20px,4.6vmin,34px);line-height:1.15}' +
    '.b-scr-x{flex:none;font:700 18px/1 -apple-system,sans-serif;padding:12px 16px;border-radius:999px;border:2px solid #6ff3ff;background:#101a30;color:#fff}' +
    '.b-scr-body{flex:1;overflow:auto;min-height:0;margin-top:8px;-webkit-overflow-scrolling:touch}' +
    '.b-scr.white{background:#f7f9fc;color:#111a2b}.b-scr.white .b-scr-x{background:#fff;color:#111a2b;border-color:#3d6fa8}' +
    '.b-big{font-size:clamp(22px,5.4vmin,44px);line-height:1.3;font-weight:650}.b-mid{font-size:clamp(17px,3.6vmin,28px);line-height:1.35}' +
    '.b-btn{font:700 17px/1 -apple-system,sans-serif;padding:12px 16px;border-radius:12px;border:0;background:#6ff3ff;color:#04202a;margin:6px 8px 0 0}' +
    '#bMini{position:fixed;left:10px;top:calc(env(safe-area-inset-top) + 8px);z-index:12;width:56px;height:40px;border-radius:12px;background:#070b18;display:none;align-items:center;justify-content:center;gap:8px;box-shadow:0 0 12px rgba(111,243,255,.5)}' +
    '#bMini.show{display:flex}#bMini i{width:14px;height:20px;border-radius:7px;background:#6ff3ff;animation:bMiniBlink 4s infinite}' +
    '#bMini.talk i{animation:bMiniTalk .35s infinite alternate}' +
    '@keyframes bMiniBlink{0%,92%,100%{transform:scaleY(1)}96%{transform:scaleY(.1)}}@keyframes bMiniTalk{to{transform:scaleY(.55)}}';
  let scrCss = false, scr = null;
  B.addScreenCss = () => { if (scrCss) return; scrCss = true; const st = document.createElement('style'); st.textContent = SCR_CSS; document.head.appendChild(st); };
  B.screen = {
    // open(id, {title, white, onClose, closeText}) -> {root, body, setTitle(t), close()}
    open(id, o) {
      B.addScreenCss();
      o = o || {};
      if (scr && scr.id !== id) scr.close(true);
      if (scr && scr.id === id) { scr.setTitle(o.title || ''); scr.body.textContent = ''; return scr; }
      const root = document.createElement('div'); root.className = 'b-scr' + (o.white ? ' white' : ''); root.id = 'bScr-' + id;
      const head = document.createElement('div'); head.className = 'b-scr-head';
      const title = document.createElement('b'); title.textContent = o.title || '';
      const x = document.createElement('button'); x.type = 'button'; x.className = 'b-scr-x'; x.textContent = o.closeText || 'Close';
      head.appendChild(title); head.appendChild(x);
      const body = document.createElement('div'); body.className = 'b-scr-body';
      root.appendChild(head); root.appendChild(body);
      ['pointerdown', 'pointerup', 'click'].forEach((ev) => root.addEventListener(ev, (e) => e.stopPropagation()));
      document.body.appendChild(root);
      const me = scr = {
        id: id, root: root, body: body, head: head, keep: !!o.keepOnStop,
        setTitle: (t) => { title.textContent = t; },
        close: (quiet) => { if (scr === me) scr = null; root.remove(); B.screen.mini(false); if (o.onClose) try { o.onClose(quiet); } catch (e) { /* ignore */ } B.emit('screen', null); }
      };
      x.addEventListener('click', () => me.close());
      B.screen.mini(true);
      B.emit('screen', id);
      return me;
    },
    current: () => (scr ? scr.id : ''),
    close: (id) => { if (scr && (!id || scr.id === id)) scr.close(true); },
    // small eyes in the corner while a big screen or a video covers my face
    mini(on) {
      B.addScreenCss();
      let m = document.getElementById('bMini');
      if (!m) { m = document.createElement('div'); m.id = 'bMini'; m.setAttribute('aria-hidden', 'true'); m.innerHTML = '<i></i><i></i>'; document.body.appendChild(m); }
      m.classList.toggle('show', !!on || !!scr || !!(B.music && B.music.videoFull && B.music.videoFull()));
    }
  };
  // a person's spoken STOP or a tap closes a big screen too (the map, the help, a card, the scoreboard), so STOP ends
  // everything she sees; the recipe stays ("done cooking" ends it), its timers keep their place (Wave 1)
  B.on('stop-all', (e) => { if (scr && !scr.keep && /stop word|barge|tap/.test((e && e.reason) || '')) scr.close(true); });
  setInterval(() => { const m = document.getElementById('bMini'); if (m && m.classList.contains('show')) m.classList.toggle('talk', !!B.hostState().speaking); }, 200);
  B.intent({ name: 'screen: close', priority: 61, match: (n) => (scr && /^(?:robot |robo )?(?:close (?:it|this|that|the screen|the map|the list|the board)|close|go back to your face|back to (?:your )?face|show (?:me )?your face|hide (?:it|this|that))$/.test(n) ? true : null), run: () => { B.screen.close(); return B.say(B.ack()); } });

  /* ---------- settings screen helper: each module adds a small section ---------- */
  const sections = [];
  B.settingsSection = (title, build, order) => { sections.push({ title: title, build: build, order: order || 50 }); sections.sort((a, b) => a.order - b.order); };
  // Fills a container (in the robot's settings) with every module's section. No pop-ups: two-tap buttons confirm.
  B.renderSettings = (container) => {
    if (!container) return;
    container.textContent = '';
    sections.forEach((s) => {
      const box = document.createElement('div');
      box.className = 'brain-section';
      const h = document.createElement('h3'); h.textContent = s.title; box.appendChild(h);
      try { s.build(box); } catch (e) { const p = document.createElement('div'); p.className = 'hint'; p.textContent = 'This part did not load: ' + e.message; box.appendChild(p); }
      container.appendChild(box);
    });
  };
  // UI bits for the sections (plain DOM, same look as the robot's settings)
  B.ui = {
    el(tag, props, kids) {
      const e = document.createElement(tag);
      Object.keys(props || {}).forEach((k) => {
        if (k === 'text') e.textContent = props[k];
        else if (k === 'cls') e.className = props[k];
        else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), props[k]);
        else e.setAttribute(k, props[k]);
      });
      (kids || []).forEach((c) => e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
      return e;
    },
    hint(text) { return B.ui.el('div', { cls: 'hint', text: text }); },
    check(label, name, def, onChange) {
      const input = B.ui.el('input', { type: 'checkbox' });
      input.checked = !!B.setting(name, def);
      input.addEventListener('change', () => { B.setSetting(name, input.checked); if (onChange) onChange(input.checked); });
      return B.ui.el('label', { cls: 'check' }, [input, ' ' + label]);
    },
    select(label, name, def, options, onChange) {
      const sel = B.ui.el('select');
      options.forEach((o) => { const op = B.ui.el('option', { value: o[0], text: o[1] }); sel.appendChild(op); });
      sel.value = B.setting(name, def);
      sel.addEventListener('change', () => { B.setSetting(name, sel.value); if (onChange) onChange(sel.value); });
      return B.ui.el('div', {}, [B.ui.el('label', { text: label }), sel]);
    },
    button(text, onClick, primary) { return B.ui.el('button', { cls: 'btn' + (primary ? ' primary' : ''), type: 'button', text: text, onclick: onClick }); },
    // A button that asks "Tap again to confirm" instead of a pop-up (her rule: no pop-ups).
    confirmButton(text, confirmText, onConfirm) {
      let armed = false, timer = null;
      const b = B.ui.button(text, () => {
        if (!armed) { armed = true; b.textContent = confirmText; clearTimeout(timer); timer = setTimeout(() => { armed = false; b.textContent = text; }, 4000); return; }
        armed = false; clearTimeout(timer); b.textContent = text; onConfirm();
      });
      return b;
    },
    row(kids) { return B.ui.el('div', { cls: 'row' }, kids); }
  };
})();
