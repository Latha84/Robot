/*
  Bujji EXCELLENCE: SLEEP-PROOF (Brain.resume). GAPS gap 7.
  Safari stops everything when the iPhone locks, another app opens, or the page reloads. Until now a reminder that came
  due while the page slept was either lost in silence (the assistant's appointments, the daughter's helper visits)
  or rang hours late as if it were new ("Time's up!" for a pasta timer from two hours ago).

  WHAT IT DOES
    - A light heartbeat (every 15 s, on this phone only) tells a short reload from a real sleep (more than 2 minutes).
    - On waking it gathers what was missed while asleep: memory.js timers and reminders (taken out of the ringing
      list, so they don't ring late), the assistant's private appointments (claimed in the fired ledger, so they are
      not said twice), the daughter's helper visits that were skipped, and the shared clock's own missed list
      (svc.clock, when loaded: its wakeLine gives this one merged line, so there is ONE "while I was asleep" line).
    - It tells HER, briefly, once: "While I was asleep, I missed 2 things: your 3:30 PM reminder: call the school,
      and the 10 minute timer at 6:40 PM." Only when she is here (her face, or no owner check set up), never to a
      guest, never in her daughter's room, never on top of other talk, as a caption during a call, and dropped after
      12 hours (too old to matter).
    - It asks Safari to keep my storage (navigator.storage.persist, inside the start tap), and tells her ONCE every
      14 days, at a calm moment, if Safari might still clear it (not granted and not a Home Screen app).
    - A gentle "time for a backup" once a month (backup.js keeps the date of the last backup).

  API
    Brain.resume.woke(fromMs, toMs, how)   what to do after a sleep (tests call it; the heartbeat calls it)
    Brain.resume.pending()                 the missed items waiting to be told (memory only)
    Brain.resume.lineFor(items)            the one short line
    Brain.resume.lineNow()                 the merged line now (and clears it): also what svc.clock.wakeLine returns
    Brain.resume.checkStorage(ask)         -> {persisted, standalone, granted, usage, quota}
    Brain.resume.storageLine()             plain words for settings
    Brain.resume.history()                 the last sleeps (memory only): {from, to, how, n}

  Storage: exc.alive (the heartbeat time), exc.warnedAt, exc.nudgedAt. Nothing else. No network, no Claude.
  BRAIN COPY (v14.6, merged from roles-lab/excellence/resume.js): three small changes, marked "v14.6": the storage
  tip and the monthly backup nudge wait for backup.js (not merged yet: "back up Bujji" doesn't exist without it); a
  reminder that rang once to an empty room is told as "While you were away"; the quiet question asks Brain.quiet.
  Load after the labs (it reads memory.js, the assistant's appointments, the helper and svc.clock when they exist).
*/
(function (root) {
  'use strict';
  const B = root.Brain;
  if (!B || B.resume) return;
  const W = B.resume = {};
  W.version = '1.0';
  W.T = { beatMs: 15000, gapMs: 120000, graceMs: 90000, keepMs: 12 * 3600000, tryMs: 3000, warnEveryDays: 14, nudgeEveryDays: 30, idleMs: 60000 };
  const wall = () => Date.now();
  const S = B.store;
  const timeWords = (ms) => { try { return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
  const sayIt = (id, text, o) => (B.sayLine ? B.sayLine(id, text, o) : B.say(text, o));
  const hs = () => { try { return B.hostState ? B.hostState() : {}; } catch (e) { return {}; } };
  const inRoom = () => !!(B.state && B.state.has('privateRoom'));
  W.ownerHere = () => {
    if (B.guard && B.guard.ownerInView && !B.guard.ownerInView()) return false;       // the latest look shows only others
    try { if (B.svc && B.svc.ownerOnly) return B.svc.ownerOnly() === ''; } catch (e) { /* fall back */ }
    if (inRoom()) return false;
    const O = B.owner;
    if (!O || !O.canVerify || !O.canVerify()) return true;              // nothing to check her with: she is the owner (never lock her out)
    return !!(O.present && O.present(false));
  };

  /* ---------- what was missed ---------- */
  let pending = null;                                                     // {from, to, how, items, made}
  const hist = [];
  W.pending = () => (pending ? JSON.parse(JSON.stringify(pending)) : null);
  W.history = () => hist.slice();
  const fromMemoryJs = (from, to) => {
    const ME = B.memory, out = [];
    if (!ME || !ME.timers || !ME.cancel) return out;
    const missed = (x) => x && x.at > from - 60000 && x.at <= to - W.T.graceMs;
    try {
      const r = ME.ringing && ME.ringing();
      if (r && r.item && missed(r.item) && r.times <= 1 && ME.ack) { ME.ack(); out.push({ src: 'timers', kind: r.item.kind || 'timer', label: r.item.label || '', at: r.item.at }); }
    } catch (e) { /* ignore */ }
    // memory.js keeps its list sorted by time: the missed ones are at the front (taken out, so they don't ring late)
    for (let i = 0; i < 50; i++) {
      const first = (ME.timers() || [])[0];
      if (!missed(first)) break;
      ME.cancel(false);
      out.push({ src: 'timers', kind: first.kind || 'timer', label: first.label || '', at: first.at });
    }
    return out;
  };
  const fromAppointments = (from, to) => {
    const AP = B.appts, CA = B.familyCal, RT = B.routines, out = [];
    if (!AP || !AP.points || !CA || !CA.priv || !CA.priv.list || !RT || !RT.fired || !RT.claim) return out;
    try {
      CA.priv.list().forEach((e) => {
        AP.points(e).forEach((p) => {
          if (p.at > from && p.at <= to && to >= p.end && !RT.fired(p.key) && RT.claim(p.key)) {
            out.push({ src: 'appointment', kind: 'appointment', label: AP.spokenTitle ? AP.spokenTitle(e) : (e.title || 'your appointment'), at: p.at, priv: true });
          }
        });
      });
    } catch (e) { /* ignore */ }
    return out;
  };
  const fromHelper = (from, to) => {
    const K = B.kid, out = [];
    if (!K || !K.on || !K.on() || !K.slots || !K.today) return out;
    try {
      const d = new Date(to), day0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), done = (K.today().done || []);
      K.slots(d).forEach((m) => {
        const at = day0 + m * 60000;
        if (at > from && at + 10 * 60000 <= to && done.indexOf('slot' + m) < 0) out.push({ src: 'helper', kind: 'helper', label: 'the helper visit', at: at });
      });
    } catch (e) { /* ignore */ }
    return out;
  };
  const fromSvc = () => {
    const C = B.svc && B.svc.clock, out = [];
    if (!C || !C.missed) return out;
    try {
      const mine = W.ownerHere();
      const l = C.missed({ clear: false }) || [];
      const keep = l.filter((x) => x.priv && !mine), take = l.filter((x) => !(x.priv && !mine));
      if (C.missed) { C.missed({ clear: true }); if (keep.length && B.store) B.store.set('svc.missed', keep); }
      take.forEach((x) => out.push({ src: 'clock', kind: x.kind || 'reminder', label: x.title || '', at: x.at || 0, priv: !!x.priv }));
    } catch (e) { /* ignore */ }
    return out;
  };
  W.woke = (from, to, how) => {
    from = Number(from) || 0; to = Number(to) || wall();
    if (!from || to - from < W.T.gapMs) return null;
    const items = [].concat(fromMemoryJs(from, to), fromAppointments(from, to), fromHelper(from, to)).sort((a, b) => a.at - b.at);
    hist.push({ from: from, to: to, how: how || 'sleep', n: items.length }); if (hist.length > 10) hist.shift();
    if (B.log) B.log('wake: I was asleep ' + Math.round((to - from) / 60000) + ' min (' + (how || 'sleep') + '), missed ' + items.length);
    if (B.emit) B.emit('woke', { from: from, to: to, how: how || 'sleep', missed: items.length });
    if (items.length || (B.svc && B.svc.clock && B.svc.clock.missed && (B.svc.clock.missed() || []).length)) {
      const old = pending ? pending.items : [];
      pending = { from: pending ? pending.from : from, to: to, how: how || 'sleep', items: old.concat(items), made: wall() };
    }
    return W.pending();
  };

  // memory.js (with patches/brain_memory.patch) hands over a reminder the phone slept past, instead of ringing it late
  W.lateItem = (x) => {
    if (!x || !x.at) return false;
    const t = wall();
    if (!pending) pending = { from: x.at, to: t, how: 'late', items: [], made: t };
    pending.items.push(x);
    pending.items.sort((a, b) => a.at - b.at);
    return true;
  };

  /* ---------- the one short line ---------- */
  const describe = (x) => {
    const t = timeWords(x.at);
    const lab = String(x.label || '').replace(/[.!?]+$/, '').trim();
    if (x.kind === 'reminder') return 'your ' + t + ' reminder' + (lab && lab !== 'you asked me to remind you' ? ': ' + lab : '');
    if (x.kind === 'timer') return (lab ? 'the ' + lab + ' timer' : 'a timer') + ' at ' + t;
    if (x.kind === 'appointment') return 'the reminder for ' + (lab || 'your appointment') + ' at ' + t;
    if (x.kind === 'helper') return 'the helper visit at ' + t;
    return (lab || 'a reminder') + ' at ' + t;
  };
  W.lineFor = (items) => {
    if (!items || !items.length) return '';
    const n = items.length, names = items.slice(0, 3).map(describe);
    const list = names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ', and ' + names[names.length - 1];
    const away = items.every((x) => x.rang);          // v14.6: it rang once to an empty room (memory.js), I wasn't asleep
    return (away ? 'While you were away, I missed ' : 'While I was asleep, I missed ') + (n === 1 ? '' : n + ' things: ') + list + (n > 3 ? ', and ' + (n - 3) + ' more on my screen' : '') + '.';
  };
  W.lineNow = () => {
    const items = (pending ? pending.items : []).concat(fromSvc()).sort((a, b) => a.at - b.at);
    pending = null;
    W.lastItems = items;
    return W.lineFor(items);
  };
  // the shared clock's wakeLine (svc-briefing asks it at first sight) gives this ONE merged line
  const wrapSvc = () => {
    const C = B.svc && B.svc.clock;
    if (!C || !C.wakeLine || C.wakeLine.__wake) return;
    C.wakeLine = function () { if (!W.ownerHere()) return ''; return W.lineNow(); };
    C.wakeLine.__wake = true;
  };
  wrapSvc();
  if (B.on) B.on('host', wrapSvc);

  /* ---------- telling her (once, briefly, at a good moment) ---------- */
  let lastSpokeAt = 0;
  if (B.on) B.on('heard', () => { lastSpokeAt = wall(); });
  // wait while something is really going on (talk, settings, a helper visit, wheels, a game, music); a skill that only
  // waits for an answer (the assistant's "want it on your iPhone calendar?") does not hold the line back
  const busy = () => { const h = hs(); try { return !!(h.speaking || h.thinking || h.settingsOpen || (B.kid && B.kid.visiting && B.kid.visiting()) || (B.movingSkill && B.movingSkill()) || (B.state && ['music', 'game', 'refGame', 'translating', 'photoShoot', 'dancing'].some((s) => B.state.has(s)))); } catch (e) { return false; } };
  const quietHow = (kind) => { try { return B.quiet && B.quiet.allows ? B.quiet.allows(kind).how : B.svc && B.svc.quiet && B.svc.quiet.allows ? B.svc.quiet.allows(kind).how : 'speak'; } catch (e) { return 'speak'; } };   // v14.6: Brain.quiet (it asks svc.quiet too)
  let showing = false;
  W.deliver = async () => {
    if (showing) return 'busy';
    if (!pending && !(B.svc && B.svc.clock && B.svc.clock.missed && (B.svc.clock.missed() || []).length)) return 'nothing';
    if (pending && wall() - pending.made > W.T.keepMs) { pending = null; return 'too old'; }
    if (inRoom()) return 'room';
    if (!W.ownerHere()) return 'not here';
    if (busy()) return 'busy';
    const how = quietHow('reminder');
    if (how === 'wait' || how === 'drop') return 'quiet';
    const items = (pending ? pending.items : []).concat([]);
    const line = W.lineNow();
    if (!line) return 'nothing';
    showing = true;
    try {
      if (how === 'caption') { if (B.caption) B.caption(line); }
      else await sayIt('wake-missed', line, how === 'soft' ? { soft: true } : {});
      if (items.length > 3) showList(W.lastItems || items);
      W.lastLine = line;
      if (B.emit) B.emit('wake-told', { n: (W.lastItems || []).length, how: how });
    } finally { showing = false; }
    return how === 'caption' ? 'caption' : 'said';
  };
  function showList(items) {
    if (!B.screen || !B.screen.open || typeof document === 'undefined') return;
    try {
      const scr = B.screen.open('wake', { title: 'While I was asleep', closeText: 'Got it' });
      items.forEach((x) => { const p = document.createElement('div'); p.className = 'b-mid'; p.textContent = timeWords(x.at) + ': ' + describe(x).replace(/ at \d{1,2}:\d{2} [AP]M$/, ''); scr.body.appendChild(p); });
      setTimeout(() => { try { if (B.screen.current() === 'wake') B.screen.close('wake'); } catch (e) { /* ignore */ } }, 90000);
    } catch (e) { /* ignore */ }
  }
  if (B.on) B.on('owner-seen', () => { setTimeout(() => { W.deliver(); }, 1200); });

  /* ---------- the heartbeat: tells a reload from a sleep ---------- */
  let lastTick = wall();
  const beat = () => { const t = wall(); lastTick = t; try { S.set('exc.alive', t); } catch (e) { /* ignore */ } };
  W.tick = () => {
    const t = wall();
    if (t - lastTick > W.T.gapMs) W.woke(lastTick, t, 'sleep');
    beat();
    W.deliver();
    W.tips();
  };
  (function onLoad() {
    const prev = Number(S.get('exc.alive', 0)) || 0;
    const t = wall();
    if (prev && t - prev > W.T.gapMs) W.woke(prev, t, 'reload');           // the page was closed, killed or reloaded after a sleep
    beat();
  })();
  setInterval(() => { try { W.tick(); } catch (e) { /* ignore */ } }, W.T.tryMs);
  setInterval(() => { try { if (wall() - lastTick <= W.T.gapMs) beat(); } catch (e) { /* ignore */ } }, W.T.beatMs);
  try {
    if (root.document && root.document.addEventListener) {
      root.document.addEventListener('visibilitychange', () => {
        if (root.document.hidden) { beat(); return; }
        const t = wall();
        if (t - lastTick > W.T.gapMs) W.woke(lastTick, t, 'sleep');
        beat();
        setTimeout(() => { W.deliver(); }, 1500);
      });
      root.addEventListener && root.addEventListener('pagehide', beat);
    }
  } catch (e) { /* not a page */ }

  /* ---------- Safari's storage: ask to keep it, and say so once if it might be cleared ---------- */
  W.storage = { persisted: null, standalone: null, granted: null, usage: null, quota: null, checkedAt: 0 };
  W.checkStorage = async (ask) => {
    const nav = root.navigator || {}, s = W.storage;
    try { s.standalone = !!(nav.standalone || (root.matchMedia && root.matchMedia('(display-mode: standalone)').matches)); } catch (e) { s.standalone = false; }
    try { if (nav.storage && nav.storage.persisted) s.persisted = !!(await nav.storage.persisted()); } catch (e) { /* ignore */ }
    try { if (ask && !s.persisted && nav.storage && nav.storage.persist) { s.granted = !!(await nav.storage.persist()); if (s.granted) s.persisted = true; } } catch (e) { s.granted = false; }
    try { if (nav.storage && nav.storage.estimate) { const e = await nav.storage.estimate(); s.usage = e.usage || 0; s.quota = e.quota || 0; } } catch (e) { /* ignore */ }
    s.checkedAt = wall();
    return Object.assign({}, s);
  };
  W.atRisk = () => W.storage.persisted === false && W.storage.standalone === false;
  W.storageLine = () => {
    const s = W.storage;
    if (s.persisted == null) return "I haven't checked my storage yet.";
    if (s.persisted) return 'Safari will keep my memory on this phone.';
    if (s.standalone) return 'I run from the Home Screen, so Safari keeps my memory longer. A backup now and then is still wise.';
    return 'Safari might clear my memory if this page sits unused for a while. Add me to the Home Screen, and back me up now and then.';
  };
  if (B.onUnlock) B.onUnlock(() => { W.checkStorage(true); });           // inside her "Wake me up" tap
  setTimeout(() => { W.checkStorage(false); }, 0);
  const days = (n) => n * 86400000;
  W.tips = () => {
    const t = wall();
    if (pending || showing || t - lastSpokeAt < W.T.idleMs || busy() || inRoom() || !W.ownerHere()) return '';
    const hr = new Date(t).getHours();
    if (hr < 9 || hr >= 20 || quietHow('idle') !== 'speak') return '';
    if (B.owner && B.owner.mode && B.owner.mode() === 'friends') return '';            // not in front of guests
    if (!B.backup) return '';                                                          // v14.6: both tips say "back up Bujji" (backup.js)
    if (W.atRisk() && t - (Number(S.get('exc.warnedAt', 0)) || 0) > days(W.T.warnEveryDays)) {
      S.set('exc.warnedAt', t); S.set('exc.nudgedAt', t);
      lastSpokeAt = t;
      sayIt('wake-storage', "A tip: Safari might clear my memory someday. To keep it safe, add me to your Home Screen, and say: back up Bujji.");
      return 'storage';
    }
    const lastBackup = Number(S.get('exc.backupAt', 0)) || 0, nudged = Number(S.get('exc.nudgedAt', 0)) || 0;
    const firstSeen = Number(S.get('exc.firstSeen', 0)) || (S.set('exc.firstSeen', t), t);
    if (t - Math.max(lastBackup, nudged, firstSeen) > days(W.T.nudgeEveryDays)) {
      S.set('exc.nudgedAt', t);
      lastSpokeAt = t;
      sayIt('wake-backup', "It's been a month since my last backup. Say: back up Bujji, when you have a minute.");
      return 'backup';
    }
    return '';
  };
})(typeof window !== 'undefined' ? window : globalThis);
