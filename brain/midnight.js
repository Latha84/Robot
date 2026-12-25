/*
  Max: MY MIDNIGHT COUNTDOWN (v14.9, Feature 2). It takes over party.js's midnight show (G4): the same New Year face,
  "Happy New Year!" in English, Tamil and Telugu, the fanfare and the wish, plus:
  - MY OWN CLOCK, AS IN v14.8c (QA-149 SHOULD FIX 8): every December 31 at 11:59:50 PM (11:59:00 when I count from 60), with
    her master switch "New Year countdown" on (newYearShow, on by default) and "Count down by my own clock" on (nyClock, ON
    by default). My modes (party, funny, calm, normal) never turn it on or off. "Max, count down at midnight" (hers)
    turns both switches on. modes.js no longer counts by itself, so there are never two countdowns of mine.
  - LINKED TO PLAYFEAST ON THE TV (brain/pfhost.js): the TV's countdown messages say how many ms are left; my midnight =
    now + that - the trip (MN.LAT). The TV sends one every 5 s, every second in the last 70 s, so I stay in step; a
    number whose moment has passed is skipped, never rushed or said twice. If the link drops after the TV started
    counting, I go on with the TV's last midnight. If I am linked but the TV is NOT counting (QA-149 MUST FIX 2), my own
    clock counts (it never goes silent after the 11:55 promise).
  - ONE VOICE WITH THE TV (QA-149 MUST FIX 1, her choice on 12/24: "The TV counts; Max cheers after"). Linked to a TV that
    counts down (its real midnight or its practice), the TV's own voice counts and I stay QUIET through its fun lines and
    10 ... 1 (my eyes keep the beat, the New Year face is on); right after the TV's own "Happy New Year!" I shout "Happy New
    Year! Welcome, 2027!" and one short fun line. This is the only way with a counting TV (no switch). Playfeast's
    js/newyear.js is not changed.
  - From 10 (default) or from 60 with fun lines.
  - A LITTLE CAR DANCE after "Happy New Year!" (her switch nyDance, OFF by default): only at the REAL midnight by my own
    clock (11:55 PM to 12:10 AM), or in her own "Max, practice the countdown"; only when the car is linked, its lift
    test passed (the floor sensors are proven to stop it when it is picked up), it is not lifted now, not on the
    table/counter, not in her daughter's room, nothing within 40 cm, nothing else moving, and the usual celebration
    rules (B.celebrateAllowed). In place, 40% speed, about 2.3 s. Never in a TV practice or rehearsal.
  - STOP (any person's stop, "Max, be quiet", a tap) ends it at once (no more numbers, no cheer, the car stops), and the
    countdown does not start again that night by itself.
  - EXACT BEATS (QA-149 SHOULD FIX 7): while I say 10 ... 1, "her own voice" (brain/hervoice.js) steps aside (the state
    flag beatVoice) and the phone's voice says the numbers, because her voice may start up to 0.9 s late.
  - WAKING LATE (QA-149 SHOULD FIX 6): if my page wakes more than a minute after midnight (a sleeping phone), no late loud
    "Happy New Year!": one quiet "Happy New Year, everyone!" in the first ten minutes, after that nothing.
  Lines with ids: party-midnight-1, party-midnight-keepawake-1, party-midnight-2, party-hny-ta-1, party-hny-te-1,
  party-wish-1 (as G4), midnight-fun-60/45/30/20/15, midnight-cheer-1, midnight-late-1, midnight-practice-*,
  midnight-notset-2, midnight-armed-3.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.midnight) return;
  const MN = B.midnight = {};
  MN.LAT = 80;                 // the TV's message takes about this long to reach me (ms)
  MN.LEAD = 120;               // each number starts this much early: the phone's voice takes a moment to start
  MN.LATE_MS = 600;            // a number more than this late (a stalled phone, or the TV moved midnight) is skipped, never rushed
  MN.LATE_END_MS = 60000;      // (QA-149 SHOULD FIX 6) more than a minute after midnight: no late loud cheer
  MN.TV_HAPPY_MS = 2000;       // (QA-149 MUST FIX 1) the TV's own "Happy New Year!" lasts about 1.6 s: I cheer right after it
  MN.TV_STALE_MS = 12000;      // linked and hearing the TV, but no countdown message this long: the TV is not counting any more
  MN.said = [];                // every number and line of the countdown (tests)
  const sayL = (id, text, opts) => { MN.said.push(text); return B.sayLine ? B.sayLine(id, text, opts) : B.say(text, opts); };
  const P = () => B.party || null;

  /* ---------- her switches ---------- */
  MN.master = () => !!B.setting('newYearShow', true);
  MN.from = () => (String(B.setting('nyFrom', '10')) === '60' ? 60 : 10);
  MN.clockOn = () => !!B.setting('nyClock', true);       // (QA-149 SHOULD FIX 8) on by default, like the live v14.8c
  MN.clockArmed = () => MN.master() && MN.clockOn();      // (no party mode needed: a mode never turns it off)
  MN.tvLinked = () => !!(B.pfhost && B.pfhost.linked && B.pfhost.linked());
  MN.tvListening = () => !!(B.pfhost && B.pfhost.listening && B.pfhost.listening());   // linked AND the link is open right now
  MN.armed = () => MN.master() && (MN.tvLinked() || MN.clockArmed());
  const isEve = (d) => d.getMonth() === 11 && d.getDate() === 31;
  // the real New Year's midnight by MY clock (a dance only then, or in her own practice)
  MN.realWindow = (d) => (d.getMonth() === 11 && d.getDate() === 31 && d.getHours() === 23 && d.getMinutes() >= 55) || (d.getMonth() === 0 && d.getDate() === 1 && d.getHours() === 0 && d.getMinutes() < 10);
  // is the TV's midnight the REAL one by my clock (within 5 minutes), or a practice / rehearsal clock?
  const nearRealMidnight = (t) => Math.abs(t - new Date(new Date(t - 12 * 3600000).getFullYear() + 1, 0, 1, 0, 0, 0, 0).getTime()) < 5 * 60000;
  const beatVoice = (on) => { if (!!on !== B.state.has('beatVoice')) B.state.set('beatVoice', !!on); };   // (SHOULD FIX 7) the phone's voice for the beats

  /* ---------- the fun lines (counting from 60) and the end ---------- */
  MN.FUN = [
    { s: 60, id: 'midnight-fun-60', lines: ['One minute to midnight! Get ready to count with me!', 'Sixty seconds to go! Find your family and friends!'] },
    { s: 45, id: 'midnight-fun-45', lines: ['Forty-five seconds! Grab a noisemaker, or just clap your hands!', 'Forty-five seconds! Everybody, find a spot where you can see the TV!'] },
    { s: 30, id: 'midnight-fun-30', lines: ['Thirty seconds! Hold hands with someone near you!', 'Thirty seconds! Big smiles, everybody!'] },
    { s: 20, id: 'midnight-fun-20', lines: ['Twenty seconds! My circuits are so excited!', 'Twenty seconds! Get your loudest voice ready!'] },
    { s: 15, id: 'midnight-fun-15', lines: ['Fifteen seconds! Count the last ten with me, really loud!', 'Fifteen seconds! Here we go, count with me!'] }
  ];
  // (MUST FIX 1, her choice) after the TV's own "Happy New Year!": my big cheer, then ONE of these
  MN.CHEER = ['Woo-hoo! What a countdown! You were all so loud!', 'Hugs and high fives, everybody!', 'My circuits are dancing! The best year starts now!'];
  MN.DANCE = [{ dir: 'l', speed: 40, ms: 300 }, { dir: 'r', speed: 40, ms: 300 }, { dir: 'l', speed: 40, ms: 300 }, { dir: 'r', speed: 40, ms: 300 }, { dir: 'r', speed: 40, ms: 500 }, { dir: 'l', speed: 40, ms: 500 }];   // in place, 2.2 s

  /* ---------- the show ---------- */
  let show = null, faceBack = null, dancing = false, danceT = null, tvPlan = null, lastPractice = 0;
  MN.on = () => !!show;
  MN.info = () => (show ? { src: show.src, from: show.from, practice: show.practice, year: show.year, msLeft: Math.round(show.target - B.clock().getTime()), said: show.said.slice(), tvVoice: !!show.tvVoice } : null);
  MN.dancing = () => dancing;
  MN.lastDance = '';
  MN.lastEnd = '';
  const looksPreview = (id) => { try { if (B.looks && B.looks.apply) { B.looks.apply(id, { preview: true, quiet: true }); return true; } } catch (e) { /* no face library */ } return false; };
  const restoreFace = () => { clearTimeout(faceBack); faceBack = null; const p = P(); if (p && p.restoreFace) p.restoreFace(); };
  const waitUntil = async (at, me) => { while (show === me && B.clock().getTime() < at()) await B.sleep(20); return show === me; };
  function start(o) {
    const me = show = { src: o.src, target: o.target, year: o.year, from: o.from, practice: !!o.practice, dance: !!o.dance, said: [], at: B.clock().getTime() };
    B.state.set('newYearShow', true);
    B.log('midnight: countdown from ' + me.from + ' (' + me.src + (me.practice ? ', practice' : '') + ')');
    run(me).then((r) => { MN.lastEnd = r; if (r !== 'stopped') B.log('midnight: ' + r); }, (e) => { beatVoice(false); B.log('midnight failed: ' + (e && e.message)); if (show === me) MN.stop('error'); });
    return me;
  }
  MN.start = start;
  // (SHOULD FIX 6) my page woke up long after midnight: no late loud cheer
  function endLate(me, late) {
    show = null; B.state.set('newYearShow', false); beatVoice(false);
    if (!me.practice && late < 10 * 60000) sayL('midnight-late-1', 'Happy New Year, everyone!');   // (not loud), once
    clearTimeout(faceBack); faceBack = setTimeout(restoreFace, me.practice ? 0 : Math.max(0, 10 * 60000 - late));
    return 'late by ' + Math.round(late / 1000) + ' s: no loud cheer';
  }
  async function run(me) {
    looksPreview('party-newyear');                         // the New Year face (gold sparkles come with it)
    if (B.eyes && B.eyes.party) B.eyes.party(true);
    if (B.eyes && B.eyes.mood) B.eyes.mood('victory', 12000);
    // (MUST FIX 1, her choice) a counting TV: its own voice counts; I stay quiet through it and cheer right after its "Happy New Year!"
    me.tvVoice = me.src === 'tv';
    if (me.from === 60 && !me.tvVoice) for (const f of MN.FUN) {
      if (me.tvVoice) break;                               // (the TV started counting: its voice has the fun lines)
      if (B.clock().getTime() > me.target - f.s * 1000 + Math.max(1500, MN.LATE_MS * 2.5)) continue;   // that moment has passed (I started late)
      if (!(await waitUntil(() => me.target - f.s * 1000, me))) return 'stopped';
      if (me.tvVoice) break;
      sayL(f.id, B.vary('midnight:' + f.s, f.lines), { loud: true });
    }
    const first = Math.max(1, Math.min(10, Math.ceil((me.target - B.clock().getTime()) / 1000)));
    if (!me.tvVoice) beatVoice(true);                      // (SHOULD FIX 7) the phone's voice says the numbers, on the beat
    for (let i = first; i >= 1; i--) {
      if (!(await waitUntil(() => me.target - i * 1000 - MN.LEAD, me))) { beatVoice(false); return 'stopped'; }
      if (B.clock().getTime() > me.target - i * 1000 + MN.LATE_MS || me.said.indexOf(i) >= 0) continue;   // too late for it (the TV moved midnight), or said
      me.said.push(i);
      if (B.eyes && B.eyes.beat) B.eyes.beat(1.3);        // (with the TV's voice: my eyes keep the beat, silently)
      if (me.tvVoice) continue;
      MN.said.push(String(i));
      B.say(String(i), { loud: true });
    }
    if (!(await waitUntil(() => me.target - MN.LEAD, me))) { beatVoice(false); return 'stopped'; }
    beatVoice(false);
    if (me.tvVoice && !(await waitUntil(() => me.target + MN.TV_HAPPY_MS, me))) return 'stopped';   // the TV says its "Happy New Year!" first
    const late = B.clock().getTime() - me.target - (me.tvVoice ? MN.TV_HAPPY_MS : 0);
    if (late > MN.LATE_END_MS) return endLate(me, late);
    const p = P(); if (p && p.sound && !me.tvVoice) p.sound('fanfare');   // (the TV plays its own fanfare and fireworks)
    const year = me.year;
    if (me.practice) {
      await sayL('midnight-practice-1', 'Happy New Year! Woo-hoo!', { loud: true });
      if (show !== me) return 'stopped';
      if (me.dance) MN.danceNow(me);
      await sayL('midnight-practice-2', me.src === 'practice' ? 'That was our practice. At midnight we do it for real!' : 'That was a practice. See you at midnight!');
      if (show !== me) return 'stopped';
      show = null; B.state.set('newYearShow', false);
      faceBack = setTimeout(restoreFace, 15000);
      return 'practice done';
    }
    await sayL(year === 2027 ? 'party-midnight-2' : '', 'Happy New Year! Welcome, ' + year + '!', { loud: true });
    if (show !== me) return 'stopped';
    if (me.dance) MN.danceNow(me);                         // (it runs while I say the wishes; STOP ends it)
    if (me.tvVoice) {                                      // (MUST FIX 1, her choice) one short fun line, and that's it
      await sayL('midnight-cheer-1', B.vary('midnight:cheer', MN.CHEER), { loud: true });
      if (show !== me) return 'stopped';
    } else {
      const L = B.lang;
      await sayL('party-hny-ta-1', L && L.line ? L.line('ta', { native: 'இனிய புத்தாண்டு நல்வாழ்த்துக்கள்!', roman: 'Iniya puthaandu nalvaazhthukkal!' }) : 'Iniya puthaandu nalvaazhthukkal!', { loud: true });
      if (show !== me) return 'stopped';
      await sayL('party-hny-te-1', L && L.line ? L.line('te', { native: 'నూతన సంవత్సర శుభాకాంక్షలు!', roman: 'Nutana samvatsara shubhakankshalu!' }) : 'Nutana samvatsara shubhakankshalu!', { loud: true });
      if (show !== me) return 'stopped';
      await sayL(year === 2027 ? 'party-wish-1' : '', 'Happy New Year! May ' + year + ' bring you lots of laughs and happy days!');
      if (show !== me) return 'stopped';
    }
    show = null; B.state.set('newYearShow', false);
    faceBack = setTimeout(restoreFace, 10 * 60000);       // the New Year face stays for the first ten minutes of the year
    return 'done';
  }
  MN.stop = (reason) => {
    const was = show;
    show = null; B.state.set('newYearShow', false);
    beatVoice(false);
    stopDance();
    if (was && !was.practice) B.store.set('nyStopped', was.year - 1);   // STOP wins: not again tonight by itself
    restoreFace();
    if (was) B.log('midnight: stopped (' + (reason || 'stop') + ')');
    return !!was;
  };
  B.skill({ id: 'midnight: countdown', busy: () => !!show, stop: (r) => MN.stop(r) });
  B.skill({ id: 'midnight: dance', moves: true, busy: () => dancing, stop: () => stopDance() });
  B.on('stop-all', (e) => { if (faceBack && B.personStop((e && e.reason) || '')) restoreFace(); });   // STOP also takes the party face off

  /* ---------- the little car dance (her switch; every check must pass) ---------- */
  MN.danceWhyNot = (me) => {
    if (!B.setting('nyDance', false)) return 'her switch is off';
    if (me && me.src !== 'practice' && (me.practice || !MN.realWindow(B.clock()))) return 'not the real midnight';
    if (!B.car || !B.car.available()) return 'no car';
    if (!(B.sensors && B.sensors.liftTested && B.sensors.liftTested())) return 'the lift test has not passed';
    const st = B.car.status() || {};
    if (B.state.has('lifted') || st.lifted === true) return 'lifted';
    if (B.sensors && B.sensors.table && B.sensors.table()) return 'on the table';
    if (B.state.has('privateRoom')) return 'her room';
    if (B.car.holding && B.car.holding()) return 'holding after a stop';
    if (st.moving) return 'already moving';
    if (st.dist != null && st.dist > 0 && st.dist < 40) return 'something within 40 cm';
    if (B.celebrateAllowed && !B.celebrateAllowed()) return 'celebrations are not allowed now';
    return '';
  };
  MN.danceNow = (me) => {
    const why = MN.danceWhyNot(me);
    MN.lastDance = why || 'danced';
    if (why) { B.log('midnight dance skipped: ' + why); return null; }
    dancing = true;
    const total = MN.DANCE.reduce((a, s) => a + s.ms, 0);
    clearTimeout(danceT); danceT = setTimeout(() => { dancing = false; }, total + 400);
    return B.car.send({ c: 'seq', steps: MN.DANCE.map((s) => Object.assign({}, s)) }, 'brain').then((r) => { if (r && r.ok === false) { dancing = false; MN.lastDance = 'refused: ' + (r.why || ''); } return r; });
  };
  function stopDance() {
    if (!dancing) return;
    dancing = false; clearTimeout(danceT);
    try { const c = B.car.api(); if (c && c.stop) c.stop('midnight dance'); } catch (e) { /* the car stops by itself */ }
  }

  /* ---------- source 1: the TV (brain/pfhost.js hands me its countdown messages) ---------- */
  MN.fromTv = (ev) => {
    if (!ev || typeof ev.left !== 'number' || !isFinite(ev.left)) return 'bad';
    const target = B.clock().getTime() + ev.left - MN.LAT;
    const practice = !!ev.practice || !nearRealMidnight(target);   // the TV's practice or rehearsal clock
    tvPlan = { target: target, practice: practice, year: ev.year || new Date(target + 1000).getFullYear(), at: B.now() };
    if (show && show.src !== 'practice' && show.practice === practice) {   // already counting: the TV's midnight leads from now on
      if (Math.abs(show.target - target) > 15) show.target = target;
      show.src = 'tv';
      if (!show.tvVoice) { show.tvVoice = true; B.log('midnight: the TV counts now, so I stop counting aloud and cheer after it'); }   // (MUST FIX 1: never two voices)
      return 'sync';
    }
    if (show) return 'busy';
    return maybeStartTv();
  };
  MN.boomFromTv = () => { if (show && show.src === 'tv' && show.target > B.clock().getTime() + MN.LEAD) show.target = B.clock().getTime() + MN.LEAD; return show ? 'boom' : ''; };
  // is the TV's countdown still going? While I hear the TV, it sends one every 5 s (every second at the end): an old one
  // means the TV left its countdown screen. With the link down, I trust its last midnight (the TV counts on by itself).
  const tvFresh = (t) => !!t && B.now() - t.at < (MN.tvListening() ? MN.TV_STALE_MS : 10 * 60000);
  function maybeStartTv() {
    const t = tvPlan;
    if (!t || show) return show ? 'sync' : '';
    if (!MN.master()) return 'off';
    if (B.state.has('privateRoom')) return 'private';
    if (!tvFresh(t)) { tvPlan = null; return ''; }
    const left = t.target - B.clock().getTime(), from = 10;   // (the TV says its own fun lines: my show starts for the last ten)
    if (left > from * 1000 + 1500) return 'wait';          // too early: I start when my own count begins
    if (left < -1500) return 'late';
    const eve = t.year - 1;
    if (!t.practice && (B.store.get('nyShow', 0) === eve || B.store.get('nyStopped', 0) === eve)) return 'done';
    if (t.practice && Math.abs(t.target - lastPractice) < 1500) return 'done';   // (the same practice, told again)
    if (t.practice) lastPractice = t.target; else B.store.set('nyShow', eve);
    start({ src: 'tv', target: t.target, year: t.year, from: from, practice: t.practice, dance: true });   // (danceWhyNot says no to a practice)
    return 'show';
  }
  MN.forgetTv = () => { tvPlan = null; };                  // she stopped hosting (pfhost.js): no TV countdown to follow

  /* ---------- source 2: my own clock (her switch, on by default; party mode not needed) ---------- */
  MN.remind = () => {
    const p = P();
    if (MN.armed()) return p && p.remindKeepAwake ? p.remindKeepAwake() : sayL('party-midnight-1', 'Five minutes to midnight! Phones ready, smiles ready, hugs ready!', { loud: true });
    return sayL('midnight-notset-2', "Five minutes to midnight! My own countdown is turned off tonight. To turn it on, say: Max, count down at midnight.");
  };
  MN.tick = () => {
    if (!MN.master()) return '';
    const fromTv = maybeStartTv();
    if (fromTv === 'show') return 'tv';
    const d = B.clock();
    if (!isEve(d) || B.state.has('privateRoom')) return '';
    const y = d.getFullYear(), h = d.getHours(), m = d.getMinutes(), s = d.getSeconds();
    if (h === 23 && m >= 55 && m < 59 && B.store.get('nyRemind', 0) !== y) { B.store.set('nyRemind', y); MN.remind(); return 'remind'; }
    if (show || h !== 23 || m !== 59) return '';
    const from = MN.from();
    if (s < (from === 60 ? 0 : 50)) return '';
    if (B.store.get('nyShow', 0) === y || B.store.get('nyStopped', 0) === y) return '';
    if (tvPlan && !tvPlan.practice && tvFresh(tvPlan)) return 'tv';   // the TV's countdown leads
    if (!MN.clockArmed() && !MN.tvLinked()) return '';    // (QA-149 MUST FIX 2) linked but the TV is not counting: my clock counts
    if (B.modes && B.modes.game && B.modes.game() === 'Countdown') { B.store.set('nyShow', y); B.log('midnight: "count down" said just now counts alone'); return 'old one'; }   // never two countdowns
    B.store.set('nyShow', y);
    start({ src: 'clock', target: new Date(y + 1, 0, 1, 0, 0, 0, 0).getTime(), year: y + 1, from: from, dance: true });
    return 'show';
  };
  setInterval(() => { try { MN.tick(); } catch (e) { /* ignore */ } }, 250);

  /* ---------- party.js's G4 show: I take it over (its own 250 ms tick calls P.showTick, which is mine now) ---------- */
  const p0 = P();
  if (p0) {
    p0.showTick = () => '';                                 // (my own tick above does it; never two)
    p0.startShow = () => { const d = B.clock(), y = d.getFullYear() + (d.getMonth() === 0 ? -1 : 0); return start({ src: 'clock', target: new Date(y + 1, 0, 1).getTime(), year: y + 1, from: MN.from(), dance: true }); };
    p0.stopShow = () => MN.stop('asked');
    p0.showOn = MN.on;
  }

  /* ---------- her words ---------- */
  B.intent({ name: 'midnight: arm', priority: 37, match: (n) => (/^(?:please )?(?:count ?down (?:at|to|for|with us at) midnight|do the (?:midnight|new years?) count ?down|count ?down to the new year|count ?down to midnight(?: by yourself| on your own)?|count down with us at midnight)(?: tonight| please)?$/.test(n) ? true : null),
    run: () => {
      B.setSetting('nyClock', true); B.setSetting('newYearShow', true);
      return sayL('midnight-armed-3', "Okay! At midnight I'll count down by my clock, from " + MN.from() + ". If I'm linked to the TV and the TV is counting down, the TV counts, and I cheer right after it.");
    } });
  B.intent({ name: 'midnight: practice', priority: 37, match: (n) => (/^(?:please )?(?:lets |let us )?(?:practice|rehearse|try|test) (?:the |a |our |your )?(?:midnight |new years? )?count ?down(?: please| now)?$/.test(n) ? true : null),
    run: async () => {
      if (show) return B.say("I'm already counting!");
      await sayL('midnight-practice-0', 'Okay, a practice countdown! Count with me!');
      if (show) return undefined;
      start({ src: 'practice', target: B.clock().getTime() + 10600, year: B.clock().getFullYear() + 1, from: 10, practice: true, dance: true });
      return undefined;
    } });
  if (B.owner && B.owner.classes && B.owner.classes.ADMIN) ['midnight: arm', 'midnight: practice'].forEach((x) => B.owner.classes.ADMIN.add(x));   // hers only

  /* ---------- settings: added to party.js's "New Year countdown" section ---------- */
  MN.HINT = 'Every December 31 at 11:59:50 PM I count down to midnight by my own clock (it works only while my page is awake on the screen; keep me unlocked and plugged in, Guided Access helps). My modes (party, funny, calm, normal) never turn it off. When I am linked to Playfeast on the TV and the TV counts down, only the TV counts (one voice), and I cheer "Happy New Year!" right after it. Anyone can say STOP.';
  MN.settingsInto = (box) => {
    const ui = B.ui;
    box.appendChild(ui.select('Count from', 'nyFrom', '10', [['10', '10 seconds'], ['60', '60 seconds, with fun lines']]));
    box.appendChild(ui.check('Count down by my own clock (on December 31, when the TV is not counting)', 'nyClock', true));
    box.appendChild(ui.check('A little car dance after "Happy New Year!" (only if my car is linked, on the floor, and passed the lift test)', 'nyDance', false));
    const st = !MN.armed() ? 'My own clock is off, and I am not linked to the TV: no countdown tonight. Say "Max, count down at midnight" to turn it on.'
      : MN.tvLinked() ? 'Tonight: linked to the TV. If the TV counts down, the TV counts and I cheer right after it; if it does not, I count by my own clock.'
        : 'Tonight: by my own clock, at 11:59:50 PM (in any mode).';
    box.appendChild(ui.hint(st));
  };
})();
