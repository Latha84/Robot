/*
  Bujji: ROUTES (teach and repeat). Not a vacuum-style map: this car has no laser scanner and no wheel counters,
  and Safari on the iPhone cannot use its depth sensor. So Bujji learns a WAY, the way a person remembers directions.
  - "Bujji, learn the way to the kitchen": she puts me on my HOME SPOT (always the same place, like by the charger),
    then drives me there (drive pad, or "go forward", "turn left"...). I write down every move: direction, speed, time,
    and how far the phone turned (the phone's own motion sensor, because the car does not report its heading).
    "We're here" saves it. At the end I keep a tiny picture (64 x 48) as a landmark, on this phone only,
    and NEVER for a bedroom, a bathroom or any room set as private (the daughter's room).
  - "Bujji, go to the kitchen": from the home spot I drive the same moves, slowly, fix my turns with the phone's
    motion sensor, and stop for walls (distance sensor) and edges (edge guard). Then I compare my tiny picture:
    "I think I'm in the kitchen!" or "Hmm, I'm a bit lost. Can you help me?"
  - "Bujji, go back home": the same way backwards. "What places do you know?", "forget the kitchen".
  - Honest: without wheel counters every run drifts a little (slippery floors, carpet edges, a weaker battery).
    Short routes with few turns work best.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.routes) return;
  const R = B.routes = {};

  /* ---------- places, on this phone only ---------- */
  let routes = B.store.get('routes', {}) || {};
  const save = () => B.store.set('routes', routes);
  const key = (name) => B.norm(name).replace(/^(?:the|my|our) /, '');
  R.PRIVATE = /\b(bed ?room|bath ?room|toilet|restroom|washroom)\b|\broom\b/;   // no picture in any room people sleep or wash in
  R.isPrivate = (name) => R.PRIVATE.test(key(name)) || (B.kid && B.kid.roomRoute && key(B.kid.roomRoute()) === key(name));
  R.list = () => Object.keys(routes).map((k) => routes[k]);
  R.get = (name) => routes[key(name)] || null;
  R.forget = (name) => { const k = key(name); if (!routes[k]) return false; delete routes[k]; save(); return true; };
  R.forgetAll = () => { routes = {}; save(); };

  /* ---------- heading: the phone's own motion sensor (the car does not report one) ---------- */
  let heading = null, headingAt = 0;
  R.headingOverride = null;                                   // tests: () => degrees
  R.heading = () => {
    if (R.headingOverride) return R.headingOverride();
    return heading != null && B.now() - headingAt < 3000 ? heading : null;
  };
  window.addEventListener('deviceorientation', (e) => { if (e && e.alpha != null) { heading = (360 - e.alpha) % 360; headingAt = B.now(); } });   // clockwise degrees
  B.onUnlock(() => {
    if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission().then((r) => B.log('orientation sensor: ' + r)).catch(() => {});
    }
  });
  const spin90 = () => Number((B.sensors && B.sensors.caps && B.sensors.caps.spin90) || 500) || 500;   // the car's quarter-turn time
  const turned = (a, b) => (a == null || b == null ? null : ((b - a + 540) % 360) - 180);   // -180..180, + = clockwise (right)

  /* ---------- a tiny landmark picture (never in private rooms) ---------- */
  R.frameSig = (src) => {                                     // 16 x 12 grey levels, for comparing places
    const v = src || B.host.video;
    if (!v || !(v.videoWidth || v.width)) return null;
    try {
      const c = document.createElement('canvas'); c.width = 16; c.height = 12;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(v, 0, 0, 16, 12);
      const d = x.getImageData(0, 0, 16, 12).data, out = [];
      for (let i = 0; i < d.length; i += 4) out.push(Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]));
      return out;
    } catch (e) { return null; }
  };
  R.thumb = (src) => {
    const v = src || B.host.video;
    if (!v || !(v.videoWidth || v.width)) return '';
    try { const c = document.createElement('canvas'); c.width = 64; c.height = 48; c.getContext('2d').drawImage(v, 0, 0, 64, 48); return c.toDataURL('image/jpeg', 0.6); } catch (e) { return ''; }
  };
  // How alike two places look: 0..1 (correlation of the grey levels, so a lamp on or off matters less)
  R.alike = (a, b) => {
    if (!a || !b || a.length !== b.length) return 0;
    const n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; }
    return da && db ? Math.max(0, num / Math.sqrt(da * db)) : 0;
  };

  /* ---------- where am I? (Wave 1, I2): never replay a way unless I know I am at its start ---------- */
  // 'home' (my home spot), a place's key (I drove there), or null (unknown: someone drove me, carried me, a way was
  // cut short). Kept on the phone, so a page reload keeps it. A tiny 16 x 12 grey picture of the home spot (never a
  // private room) lets me check by camera too.
  let where = B.store.get('routeWhere', null);
  R.where = () => (where ? where.at : null);
  const setWhere = (at, why) => {
    if ((where && where.at) === at) return;
    where = at ? { at: at, t: Date.now() } : null; B.store.set('routeWhere', where);
    if (at) B.log('route: I am at ' + (at === 'home' ? 'my home spot' : 'the ' + at) + (why ? ' (' + why + ')' : ''));
    if (at === 'home') { B.emit('route-home', { why: why || '' }); saveHomeSig(); }
  };
  R.setWhere = setWhere;
  const saveHomeSig = () => { if (B.state.has('privateRoom')) return; const s = R.frameSig(); if (s) B.store.set('homeSig', s); };
  R.HOME_ALIKE = 0.75;
  // 'where' says home, or the camera sees my home spot -> true
  R.atHome = () => {
    if (R.where() === 'home') return true;
    if (B.state.has('privateRoom')) return false;
    const sig = B.store.get('homeSig', null), now = sig ? R.frameSig() : null;
    return !!(sig && now && R.alike(sig, now) >= R.HOME_ALIKE);
  };
  // any move I did not plan (the drive pad, drive words, a dance, following), or being lifted: I no longer know where I am
  const unplanned = () => { if (!run && !learning && where) setWhere(null, 'moved'); };
  B.on('state', (e) => { if (e && e.name === 'lifted' && e.on) unplanned(); });

  /* ---------- learning: every move she drives, with its real length ---------- */
  let learning = null;                                        // {name, moves:[], cur, lastEnd}
  R.learning = () => (learning ? learning.name : '');
  const closeCur = (why) => {
    if (!learning || !learning.cur) return;
    const c = learning.cur; learning.cur = null;
    const ms = Math.round(Math.min(c.planned, B.now() - c.at));
    const t = turned(c.h0, R.heading());
    const last = learning.moves[learning.moves.length - 1];
    // holding an arrow on the drive pad sends the same move again every 2.5 s: that is one long move
    if (last && last.dir === c.dir && last.speed === c.speed && c.at - learning.lastEnd < 400 && last.ms + ms <= 3000) { last.ms += ms; last.turned = last.turned == null || t == null ? null : last.turned + t; }
    else if (ms >= 80) learning.moves.push({ dir: c.dir, speed: c.speed, ms: ms, turned: t });
    learning.lastEnd = B.now();
    if (why) B.log('route: step ended (' + why + ')');
  };
  function noteSend(cmd) {
    if (!learning || !cmd || R.replaying()) return;
    const steps = cmd.c === 'move' ? [{ dir: cmd.dir, speed: cmd.speed, ms: cmd.ms }] : cmd.c === 'seq' ? cmd.steps || [] : cmd.c === 'turn' ? [{ dir: cmd.deg < 0 ? 'l' : 'r', speed: 50, ms: Math.abs(cmd.deg) / 90 * spin90() }] : [];
    if (!steps.length) return;
    closeCur();
    if (steps.length === 1) learning.cur = { dir: steps[0].dir, speed: steps[0].speed == null ? 40 : steps[0].speed, planned: steps[0].ms || 300, at: B.now(), h0: R.heading() };
    else steps.forEach((st) => learning.moves.push({ dir: st.dir, speed: st.speed == null ? 40 : st.speed, ms: st.ms || 200, turned: null }));   // a dance: kept as is
  }
  const MOVING = /^(?:move|turn|seq|mode)$/;
  B.on('car-send', (e) => { if (e && e.cmd) { noteSend(e.cmd); if (MOVING.test(e.cmd.c)) unplanned(); } });
  B.on('car', (e) => {
    if (!e) return;
    if (e.type === 'send' && e.cmd && e.source !== 'brain') { noteSend(e.cmd); if (MOVING.test(e.cmd.c)) unplanned(); }
    if (e.t === 'stop' || e.t === 'done') closeCur(e.why || e.reason || e.t);
  });
  B.on('stop-all', () => closeCur('stop'));
  R.startLearning = (name) => {
    name = String(name || '').trim().replace(/^(?:the|my|our) /i, '');
    if (!name) return B.say('Which place? Say: learn the way to the kitchen.');
    // never from her room: "learning starts on the home spot" would turn her room's privacy off while I'm still in it
    if (B.state.has('privateRoom')) { const l = B.kid && B.kid.privateTalkLine ? B.kid.privateTalkLine() : null; return l ? B.sayLine(l.id, l.text) : B.say("I can't do that in here."); }
    if (R.replaying()) R.cancel('learn');
    setWhere('home', 'learning starts on the home spot');          // she puts me on my home spot first
    learning = { name: name, moves: [], cur: null, at: B.now(), lastEnd: -1e9 };
    B.state.set('learningRoute', true, { name: name });
    if (B.eyes) B.eyes.badge('route', 'Learning: ' + name.slice(0, 20), '#7dd3ff');
    return B.say('Okay! I am on my home spot, right? Now drive me to the ' + name + ': use my drive pad, or say go forward, turn left. Say "we are here" when we arrive.');
  };
  R.finishLearning = async () => {
    if (!learning) return B.say("I'm not learning a way right now.");
    closeCur('arrived');
    const L = learning; learning = null;
    B.state.set('learningRoute', false); if (B.eyes) B.eyes.badge('route', null);
    if (!L.moves.length) return B.say("We didn't move yet, so there is nothing to remember. Let's try again later!");
    const priv = R.isPrivate(L.name);
    const r = { name: L.name, moves: L.moves.slice(0, 60), at: Date.now(), private: priv, sig: null, thumb: '' };
    if (!priv && B.setting('routePicture', true) && !B.state.has('privateRoom')) { r.sig = R.frameSig(); r.thumb = R.thumb(); }
    const keys = Object.keys(routes);
    if (!routes[key(L.name)] && keys.length >= 12) delete routes[keys[0]];
    routes[key(L.name)] = r; save();
    setWhere(key(L.name), 'learned the way here');
    B.emit('route-arrived', { name: L.name, learned: true });
    if (B.eyes) B.eyes.mood('victory', 1600);
    return B.say('Got it! I learned the way to the ' + L.name + ': ' + r.moves.length + (r.moves.length === 1 ? ' move.' : ' moves.') + ' Say "go to the ' + L.name + '" anytime, starting from my home spot.' + (priv ? ' No picture there: it is a private room.' : ''));
  };
  R.cancelLearning = () => { if (!learning) return; learning = null; B.state.set('learningRoute', false); if (B.eyes) B.eyes.badge('route', null); };

  /* ---------- driving a learned way ---------- */
  let run = null;                                             // {name, alive}
  R.replaying = () => !!run;
  R.cancel = (why) => { if (!run) return; run.alive = false; run = null; B.state.set('route', false); if (B.eyes) B.eyes.badge('route', null); B.car.stop(why || 'route'); };
  B.on('stop-all', (e) => { if (run && !(e && e.reason === 'route')) { run.alive = false; run = null; B.state.set('route', false); if (B.eyes) B.eyes.badge('route', null); } });
  B.skill({ id: 'route', moves: true, busy: () => !!run, stop: () => { if (run) { run.alive = false; run = null; B.state.set('route', false); if (B.eyes) B.eyes.badge('route', null); } } });
  // One move, then wait until the car says THIS move is done (or stopped). Wave 1 (I3): the move's id comes from the
  // page's "send" event (at once) or from the car's ack; until it is known, a "done" for some other move (like the
  // turn fix before it) can never end this wait. The turn fix is awaited the same way (no guessing with a sleep).
  R.pause = 120;
  async function sendAndWait(cmd) {
    const ref = { id: null, sending: true, early: [] };
    let over = false, timer = null, resolveWhy;
    const result = new Promise((r) => { resolveWhy = r; });
    const end = (why) => { if (over) return; over = true; off(); clearTimeout(timer); resolveWhy(why); };
    const off = B.on('car', (e) => {
      if (!e) return;
      if (e.t === 'send' && ref.sending && !ref.id && e.id) { ref.id = e.id; return; }     // the page gave it its id
      if (e.t !== 'done') return;
      if (!ref.id) { ref.early.push(e); return; }
      if (e.id === ref.id) end(e.why || 'done');
    });
    const r = await B.car.send(cmd, 'brain');
    ref.sending = false;
    if (r && r.ok === false) { end('refused'); return { why: r.why || 'refused' }; }
    if (!ref.id && r && r.id) ref.id = r.id;
    if (ref.id) { const hit = ref.early.find((e) => e.id === ref.id); if (hit) end(hit.why || 'done'); }
    else {                                                   // a car that gives no ids (old pretend cars): the next "done"
      off();
      const off2 = B.on('car', (e) => { if (e && e.t === 'done') { off2(); end(e.why || 'done'); } });
      timer = setTimeout(() => { off2(); end('done'); }, cmd.ms + 900);
      return { why: await result };
    }
    timer = setTimeout(() => end('done'), (cmd.ms || 300) + 900);   // the car's "done" got lost: carry on after the planned time
    return { why: await result };
  }
  R.sendAndWait = sendAndWait;
  async function step(mv, speed) {
    const cmd = { c: 'move', dir: mv.dir, speed: speed, ms: B.clamp(Math.round(mv.ms), 100, 3000) };
    const h0 = R.heading();
    const r = await sendAndWait(cmd);
    if (r.why !== 'done') return { why: r.why };
    await B.sleep(R.pause);
    // fix a turn with the phone's motion sensor (one small correction, never more)
    const want = mv.turned, got = turned(h0, R.heading());
    if (want != null && got != null && B.setting('routeFixTurns', true)) {
      const err = want - got;                                // + = still need to turn right
      if (Math.abs(err) >= 12 && Math.abs(err) <= 90) {
        const q = spin90();
        const fix = await sendAndWait({ c: 'move', dir: err > 0 ? 'r' : 'l', speed: Math.min(50, speed), ms: B.clamp(Math.round(Math.abs(err) / 90 * q), 100, 800) });
        if (fix.why !== 'done') return { why: fix.why };
        await B.sleep(R.pause);
      }
    }
    return { why: 'done' };
  }
  // opts: {quiet, noCamera, speed, back, auto (the helper, nobody to ask), sure (she said yes, I'm at the start)}
  let ask = null;                                             // {name, opts, until}: "Am I on my home spot?"
  R.ASK_MS = 20000;
  R.asking = () => (ask && B.now() < ask.until ? ask.name : '');
  // v14.7: the question is a skill: a STOP drops it, so a "yes" after a STOP never drives
  B.skill({ id: 'route: question', busy: () => !!R.asking(), stop: () => { ask = null; } });
  R.go = async (name, opts) => {
    opts = opts || {};
    const r = R.get(name);
    if (!r) { if (!opts.quiet) await B.say("I don't know the way to the " + name + " yet. Teach me: say, learn the way to the " + name + '.'); return { ok: false, why: 'unknown' }; }
    if (!B.car.available()) { if (!opts.quiet) await B.say("My wheels aren't connected, so I can't drive there."); return { ok: false, why: 'no car' }; }
    if (B.sensors && B.sensors.selfDriveBlocked && B.sensors.selfDriveBlocked()) { if (!opts.quiet) await B.sensors.sayTableNo(); return { ok: false, why: 'table' }; }   // Wave 1 (C1)
    // the daughter's room after her bedtime: never (quiet until morning; the way back out is fine)
    if (!opts.back && B.kid && B.kid.on() && B.kid.asleep() && B.kid.roomRoute() && key(B.kid.roomRoute()) === key(name)) { if (!opts.quiet) await B.say("It's past her bedtime. I won't go into her room until the morning."); return { ok: false, why: 'bedtime' }; }
    // Wave 1 (I2): only from the right starting spot (home for a way there, the place itself for the way back)
    const startOk = opts.sure || (opts.back ? R.where() === key(name) : R.atHome());
    if (!startOk) {
      if (opts.auto) { B.log('route: not driving to the ' + r.name + ': I am not sure I am at the start'); return { ok: false, why: 'not at start' }; }
      ask = { name: r.name, opts: opts, until: B.now() + R.ASK_MS };
      if (B.eyes) B.eyes.mood('puzzled', 1500);
      const l = (opts.back ? ASK_BACK : ASK_HOME).pick();
      await B.sayLine(l.id, l.text.replace('{place}', r.name), { listenAfter: true });
      return { ok: false, why: 'asked' };
    }
    if (run) R.cancel('new route');
    const me = run = { name: r.name, alive: true };
    B.state.set('route', true, { name: r.name });
    if (B.eyes) B.eyes.badge('route', 'Going to: ' + r.name.slice(0, 20), '#7dd3ff');
    if (!opts.quiet) await B.say(B.vary('routeGo', ['Off to the ' + r.name + '! I might be a little off: I have no wheel counters.', 'Going to the ' + r.name + '! Slow and careful.', 'Next stop: the ' + r.name + '!']));
    const speed = Math.min(Number(opts.speed) || 40, 55);
    const moves = opts.back ? R.backMoves(r) : r.moves;
    setWhere(null, 'driving a way');
    for (const mv of moves) {
      if (!me.alive || run !== me) return { ok: false, why: 'stopped' };
      let res = await step(mv, Math.min(mv.speed || speed, speed));
      // v14.8 (G5, errands in a crowd): opts.waitClear = ms. Something in front of me: I wait and try that move again
      // (a few times), instead of giving up at once. A person's STOP still ends it at once.
      for (let tries = 0; opts.waitClear && (res.why === 'obstacle' || res.why === 'wall' || res.why === 'holding') && tries < (opts.waitTries || 3); tries++) {
        if (opts.onWait) { try { opts.onWait(tries + 1); } catch (e) { /* ignore */ } }
        await B.sleep(opts.waitClear);
        if (!me.alive || run !== me) return { ok: false, why: 'stopped' };
        res = await step(mv, Math.min(mv.speed || speed, speed));
      }
      if (res.why !== 'done') {
        if (run === me) { run = null; B.state.set('route', false); if (B.eyes) B.eyes.badge('route', null); }
        if (!opts.quiet && res.why !== 'stop') await B.say(res.why === 'edge' ? 'Whoa, an edge! I stopped. Please help me!' : res.why === 'obstacle' ? 'Something is in my way, so I stopped here. Can you help me?' : 'I had to stop. Can you help me?');
        return { ok: false, why: res.why };
      }
    }
    if (run !== me) return { ok: false, why: 'stopped' };
    run = null; B.state.set('route', false); if (B.eyes) B.eyes.badge('route', null);
    setWhere(opts.back ? 'home' : key(r.name), opts.back ? 'drove the way back' : 'drove the way');
    if (!opts.back) B.emit('route-arrived', { name: r.name });
    let sure = null;
    if (!opts.back && r.sig && !opts.noCamera && !B.state.has('privateRoom')) sure = R.alike(r.sig, R.frameSig());
    if (!opts.quiet) {
      if (opts.back) await B.say(B.vary('routeHome', ['Home spot! Back where I started.', 'I am back home!']));
      else if (sure == null) await B.say('Here we are! The ' + r.name + ', I think!');
      else if (sure >= 0.6) { if (B.eyes) B.eyes.mood('victory', 1500); await B.say(B.vary('routeYes', ["I think I'm in the " + r.name + '!', 'Ta-da! The ' + r.name + '!'])); }
      else { if (B.eyes) B.eyes.mood('puzzled', 2000); await B.say(B.vary('routeLost', ["Hmm, I'm a bit lost. This doesn't look like the " + r.name + '. Can you help me?', 'Oops, I think I took a wrong turn. Can you carry me to the ' + r.name + '?'])); }
    }
    return { ok: true, sure: sure };
  };
  // The way back: turn around, then the moves in reverse with left and right swapped, then turn around again.
  R.backMoves = (r) => {
    const around = { dir: 'r', speed: 50, ms: spin90() * 2, turned: 180 };
    const swap = { l: 'r', r: 'l', f: 'f', b: 'b' };
    return [around].concat(r.moves.slice().reverse().map((m) => Object.assign({}, m, { dir: swap[m.dir] || m.dir, turned: m.turned == null ? null : -m.turned })), [around]);
  };
  R.goBack = (name, opts) => R.go(name, Object.assign({}, opts || {}, { back: true }));
  let lastPlace = '';
  B.on('state', (e) => { if (e && e.name === 'route' && e.on && e.info) lastPlace = e.info.name; });

  /* ---------- what she says ---------- */
  const W = '^(?:robot |robo )?(?:please |can you |could you |lets |let us )?';
  const PLACE = '(?:the |my |our )?([\\p{L}\\p{N}\' ]{2,30}?)';
  B.intent({ name: 'route: learn', priority: 63, match: (n) => { const m = new RegExp(W + '(?:learn|remember|memorize|record) (?:the )?(?:way|route|path|road) (?:to|for) ' + PLACE + '$', 'u').exec(n); return m ? { place: m[1] } : null; }, run: (a) => R.startLearning(a.place) });
  B.intent({ name: 'route: arrived', priority: 63, match: (n) => (learning && /^(?:robot |robo )?(?:we are here|were here|we re here|here we are|we made it|we arrived|this is (?:it|the place)|stop learning|save (?:it|the way|the route)|done learning|this is (?:the |my |our )?.{2,30})$/.test(n) ? true : null), run: () => R.finishLearning() });
  B.intent({ name: 'route: cancel learning', priority: 64, match: (n) => (learning && /^(?:robot |robo )?(?:cancel|forget it|never mind|cancel learning|stop learning and forget)$/.test(n) ? true : null), run: () => { R.cancelLearning(); return B.say('Okay, I forgot that way.'); } });
  B.intent({ name: 'route: go', priority: 44, match: (n) => { const m = new RegExp(W + '(?:go|drive|roll|take yourself|find your way) (?:to|into) ' + PLACE + '$', 'u').exec(n); if (!m || /^(?:sleep|bed|school|work)$/.test(m[1])) return null; return R.get(m[1]) ? { place: m[1] } : null; }, run: (a) => R.go(a.place) });
  B.intent({ name: 'route: go home', priority: 44, match: (n) => (new RegExp(W + '(?:go|drive|come) back (?:home|to your (?:home|spot|home spot|charger))|go (?:back )?to your (?:home spot|spot|charger)|go home$').test(n) && (lastPlace || R.list().length) ? true : null),
    run: () => { if (R.where() === 'home') return B.say('I am already on my home spot!'); const at = R.where() && R.get(R.where()) ? R.get(R.where()).name : null; const name = at || lastPlace || (R.list()[0] || {}).name; return name ? R.goBack(name) : B.say("I haven't gone anywhere yet!"); } });
  B.intent({ name: 'route: list', priority: 44, match: (n) => (new RegExp(W + '(?:what|which) (?:places|rooms|ways|routes) do you know|list (?:my|your|the) (?:places|routes|rooms)|where can you go$').test(n) ? true : null), run: () => { const l = R.list().map((r) => r.name); return B.say(l.length ? 'I know the way to: ' + (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l[0]) + '.' : "I don't know any places yet. Teach me: say, learn the way to the kitchen."); } });
  // Wave 1 (I2): "Am I on my home spot?" -> "yes" drives; and she can tell me where I am
  const ASK_HOME = B.lineSet('route-askhome', ["Am I on my home spot? Say yes, and I'll drive to the {place}.", "I'm not sure I'm on my home spot. Put me there and say yes, then I'll go to the {place}."]);   // NEW (Wave 1)
  const ASK_BACK = B.lineSet('route-askback', ["Am I at the {place} right now? Say yes, and I'll drive back home.", "I'm not sure I'm at the {place}. Say yes if I am, and I'll drive home."]);   // NEW (Wave 1)
  const YES = /^(?:robot |robo )?(?:yes|yeah|yep|yup|yes you are|you are|yes go|yes please|go ahead|yes go ahead|ok go|okay go)(?: bujji)?$/;
  B.wantOpenEars(() => !!R.asking());
  B.intent({ name: 'route: home yes', priority: 63, open: true, match: (n) => (R.asking() && YES.test(n) ? true : null),
    run: () => { const a = ask; ask = null; if (!a) return null; if (!a.opts.back) setWhere('home', 'she said yes'); else setWhere(key(a.name), 'she said yes'); return R.go(a.name, Object.assign({}, a.opts, { sure: true })); } });
  B.intent({ name: 'route: at home', priority: 63, match: (n) => (new RegExp(W + '(?:you are|youre|you re|now you are|i put you) (?:back )?(?:on|at) (?:your|the) (?:home spot|spot|charger|home)(?: now)?$|^(?:robot |robo )?(?:you are|youre|you re) (?:back )?home(?: now)?$|^(?:robot |robo )?i carried you (?:home|back|out)$').test(n) ? true : null),
    run: () => { ask = null; setWhere('home', 'she told me'); if (B.eyes) B.eyes.mood('happy', 1000); const l = HOME_OK.pick(); return B.sayLine(l.id, l.text); } });
  const HOME_OK = B.lineSet('route-homeok', ['Home spot! Got it. I start my ways from here.']);   // NEW (Wave 1)
  B.intent({ name: 'route: forget', priority: 44, match: (n) => { const m = new RegExp(W + '(?:forget|delete|remove) (?:the way to |the route to |the path to )?' + PLACE + '$', 'u').exec(n); return m && R.get(m[1]) ? { place: m[1] } : null; }, run: (a) => { R.forget(a.place); return B.say('Okay, I forgot the way to the ' + a.place + '.'); } });

  B.promptPart(() => { const l = R.list(); return l.length ? 'You know the way to these places in the house (from your home spot): ' + l.map((r) => r.name).join(', ') + '. People say "go to the ..." to send you.' : ''; }, 72);

  B.settingsSection('Places (routes)', (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint('Put me on my home spot, then say "Bujji, learn the way to the kitchen" and drive me there. Say "we are here" to save it. Later: "Bujji, go to the kitchen", "go back home", "what places do you know?". No wheel counters, so I drift a little: short ways with few turns work best.'));
    box.appendChild(ui.check('Keep a tiny landmark picture at the end of a way (never in bedrooms, bathrooms or her room)', 'routePicture', true));
    box.appendChild(ui.check('Fix my turns with the phone\'s motion sensor', 'routeFixTurns', true));
    const wh = ui.hint('');
    const showWhere = () => { const w = R.where(); wh.textContent = 'Where I think I am: ' + (w === 'home' ? 'my home spot.' : w ? 'the ' + ((R.get(w) || {}).name || w) + '.' : 'not sure (I was driven or carried). I only drive a way from its start: put me on my home spot and say "Bujji, you\'re on your home spot".'); };
    showWhere(); box.appendChild(wh);
    if (!(B.owner && B.owner.settingsLocked && B.owner.settingsLocked())) box.appendChild(ui.row([ui.button('I put Bujji on the home spot', () => { setWhere('home', 'settings'); showWhere(); })]));
    else box.appendChild(ui.hint('(Only Latha can say where I am: unlock "Owner mode" above.)'));
    const list = ui.el('div');
    const show = () => {
      list.textContent = '';
      R.list().forEach((r) => {
        const pic = r.thumb ? ui.el('img', { src: r.thumb, alt: '', style: 'width:64px;height:48px;border-radius:6px;vertical-align:middle;margin-right:8px' }) : ui.el('span', { text: r.private ? '(private: no picture) ' : '(no picture) ', style: 'opacity:.7' });
        list.appendChild(ui.row([pic, ui.el('b', { text: r.name + ' (' + r.moves.length + ' moves)', style: 'min-width:9em' }), ui.confirmButton('Forget', 'Tap again to forget', () => { R.forget(r.name); show(); })]));
      });
      if (!R.list().length) list.appendChild(ui.hint('No places yet.'));
    };
    show();
    box.appendChild(list);
  }, 47);
})();
