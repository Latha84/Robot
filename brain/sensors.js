/*
  Latha's Robot: SENSING (feature D).
  - The car's distance sensor: "Whoa! There's a wall!" (the car also stops by itself under 20 cm).
  - Battery: this car sends no battery reading, and iPhone Safari hides the phone battery from web pages.
    So I keep a driving-time meter (reset it with "Robot, I charged you" or the button) and say
    "I'm getting tired, please charge me" when it runs low. Phones that DO share the battery (Android, computers) use the real number.
  - The phone's motion sensor: "Whoa! Put me down, please!" when someone lifts me (the car stops and stays stopped),
    "Ouch!" on a hard bump while driving, "I'm upside down!".
  - EDGE GUARD (car program 1.1.0): the car itself stops and backs up a little when its 3 line sensors (under the
    front) see no floor (a table edge, or lifted). I react: "Whoa! No floor ahead!" and wait a moment.
  - TABLE MODE: "Bujji, you're on the table" -> slow speed and short moves only, no self-driving modes, so the car can
    stop in time. "Bujji, you're on the floor" -> normal. (Only the front has floor sensors; backing up stays very short.)
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.sensors) return;
  const S = B.sensors = {};
  const said = {};
  const once = (key, ms) => { const t = B.now(); if (t - (said[key] || -1e12) < ms) return false; said[key] = t; return true; };

  /* ---------- the car: walls and odd states ---------- */
  B.on('car', (e) => {
    if (!e) return;
    if (e.t === 'hello') S.caps = e.caps || {};
    if (e.t === 'done' && e.why === 'edge') {
      B.car.hold(2500);
      B.state.set('edge', true); setTimeout(() => B.state.set('edge', false), 3000);
      // Wave 1 (C1): the car stopped at an edge and backs up by itself: EVERY brain skill ends now (the dance, following,
      // "come here", find, games, a route), so nothing drives toward the edge again when the hold is over.
      // (No stop goes to the car for a moment, so its own little back-up is not cancelled.)
      B.state.set('edgeBackup', true); setTimeout(() => B.state.set('edgeBackup', false), 700);
      B.emit('stop-all', { reason: 'edge' });
      B.emit('edge', { kind: 'stop' });
      if (B.eyes) B.eyes.mood('scared', 2200);
      if (once('edge', 5000)) { const l = EDGE_LINES.pick(); B.sayLine(l.id, l.text, { mood: 'scared' }); }
    }
    if (e.t === 'ack' && e.ok === false && (e.why === 'edge' || e.why === 'floor sensor')) {
      B.car.hold(1500);
      B.emit('stop-all', { reason: 'edge' });        // a skill that keeps trying to go over the edge ends too
      B.emit('edge', { kind: 'refused' });
      if (B.eyes) B.eyes.mood('scared', 1500);
      if (e.why === 'floor sensor') { if (once('floorBad', 60000)) { const l = FLOOR_BAD.pick(); B.sayLine(l.id, l.text); } }
      else if (once('edgeNo', 5000)) B.say(B.vary('edgeNo', ["I can't go that way. There's no floor in front of me!", 'Nope! No floor ahead. I stay right here.']));
    }
    if (e.t === 'status') {
      if (e.lifted === true) liftSeen();
      // Wave 1 (I9): car program 1.1.1 checks its floor sensors and its distance sensor, and says so in every status
      if (e.floorOk === false && once('floorBad', 60000)) { const l = FLOOR_BAD.pick(); B.sayLine(l.id, l.text); }
      B.state.set('floorSensorProblem', e.floorOk === false);
      if (e.distOk === false && once('distBad', 5 * 60000)) { const l = DIST_BAD.pick(); B.sayLine(l.id, l.text); }
      B.state.set('distSensorProblem', e.distOk === false);
      if (typeof e.edgeGuard === 'boolean') S.statusEdge = e.edgeGuard;
    }
    if (e.t === 'done' && e.why === 'sensor') {       // car 1.1.1: its distance sensor got stuck, so it stopped (fail safe)
      B.car.hold(1500);
      B.emit('stop-all', { reason: 'safety' });
      if (once('distBad', 5 * 60000)) { const l = DIST_BAD.pick(); B.sayLine(l.id, l.text); }
    }
    if (e.t === 'done' && e.why === 'obstacle') {
      B.car.hold(1200);
      if (once('wall', 8000)) B.say(B.pick(['Whoa! There\'s a wall!', 'Oops, a wall! I stopped.', 'Whoa, something is in my way!']), { mood: 'scared' });
    }
    if (e.t === 'status') {
      if (e.uno === false && once('uno', 5 * 60000)) B.say('My wheels are not answering. Is the little switch on the car set right?');
      if (e.moving === 'f' && e.dist != null && e.dist > 0 && e.dist < B.setting('wallCm', 25)) { B.car.stop('wall'); }
      // a second, slower net: the car reports "no floor" while moving forward or spinning (the car stops by itself first)
      // (with the car's own edge guard it stops and backs up by itself: a stop from me right then would cancel its
      // back-up, so I only step in if, half a second later, it is STILL going forward with no floor)
      if (e.lifted === true && e.moving && e.moving !== 'b' && !lift.on) {
        if (!S.edgeGuard()) { B.car.stop('edge'); B.car.hold(1500); }
        else setTimeout(() => { const s = B.car.status() || {}; if (s.lifted === true && s.moving && s.moving !== 'b' && !B.state.has('edge') && !B.state.has('edgeBackup')) { B.car.stop('edge'); B.car.hold(1500); } }, 500);
      }
    }
  });
  B.on('car-status', (st) => {
    if (!st) return;
    if (st.lifted === true) lift.carHint = B.now();
  });

  /* ---------- edge guard + table mode ---------- */
  const EDGE_LINES = B.lineSet('edge', ['Whoa! No floor ahead! I backed up.', 'Yikes, an edge! I stopped and stepped back.', 'Careful! The table ends here. I backed up a little.']);
  const FLOOR_BAD = B.lineSet('floor-bad', ['My floor sensors look unplugged. Please check the cable under my front! I will not drive forward until they look right.']);   // NEW (Wave 1)
  const DIST_BAD = B.lineSet('dist-bad', ["My distance sensor isn't answering, so I can't see walls. Please check its cable!"]);   // NEW (Wave 1)
  const TABLE_NO = B.lineSet('table-no', ["I'm on the table, so I stay put! Put me on the floor for that.", 'Not on the table! I could fall off. Put me on the floor and ask me again.']);   // NEW (Wave 1)
  S.caps = null;
  S.statusEdge = null;                                               // the car's own word in its last status (Wave 1, I9)
  S.edgeGuard = () => (typeof S.statusEdge === 'boolean' ? S.statusEdge : !!(S.caps && S.caps.edge === true));   // car program 1.1.0+
  // the lift test (I9): once the car has reported "no floor" when lifted, I know its floor sensors answer
  let liftTest = B.store.get('edgeLiftTest', null);
  function liftSeen() { if (!liftTest) { liftTest = { at: Date.now() }; B.store.set('edgeLiftTest', liftTest); B.log('edge guard: the floor sensors answered the lift test'); } }
  S.liftTested = () => !!liftTest;
  S.table = () => !!B.setting('tableMode', false);
  // v14.10 (her party plan): "Max, you're on the counter" LOCKS my wheels for the whole night: no car command at all (her
  // drive pad too) until she says "Max, you're on the floor" (hers only: the owner gate's ADMIN class). It is a saved
  // setting, so it survives a reload. A stop always goes through (the car's guards never check a stop).
  S.locked = () => !!B.setting('tableLock', false) && S.table();
  S.TABLE = { speed: 30, fwdMs: 700, backMs: 400, stepFwdMs: 500, stepBackMs: 300, seqMs: 1500, turnStepMs: 600 };
  const showTable = () => { if (B.eyes) B.eyes.badge('table', S.locked() ? 'On the counter: wheels locked' : S.table() ? 'Table mode' : null, '#ffb36f'); };
  S.setTable = (on, lock) => {
    B.setSetting('tableMode', !!on); B.setSetting('tableLock', !!(on && lock)); showTable(); B.emit('table', !!on);
    if (on && lock) { try { B.car.stop('table mode'); } catch (e) { /* no car */ } }   // v14.10 (QA-1410 SHOULD 8): a move already running stops too
    if (on) B.emit('stop-all', { reason: 'table mode' });          // self-driving skills end at once (Wave 1, C1)
  };
  // Wave 1 (C1): on a table, my own self-driving skills (dance, follow, come here, find, hide and seek, "say hi to
  // everyone", routes, car games) do not start. Each skill asks this first; '' = allowed, else the line to say.
  S.selfDriveBlocked = () => (S.table() ? TABLE_NO.pick() : null);
  S.sayTableNo = () => { const l = TABLE_NO.pick(); return B.sayLine(l.id, l.text); };
  // Table mode makes every move slow and short (and no self-driving modes): the car stops in time at an edge.
  B.car.addGuard((cmd) => (S.table() && cmd.c === 'mode' ? 'table' : ''));
  B.car.addGuard(() => (S.locked() ? 'wheels locked (on the counter)' : ''));   // v14.10: every move, every source
  // a broken floor sensor (the car says so): no forward moves or spins from the brain either (backing up is fine)
  B.car.addGuard((cmd) => (B.state.has('floorSensorProblem') && S.edgeGuard() && !(cmd.c === 'move' && cmd.dir === 'b') ? 'floor sensor' : ''));
  B.car.addShaper((cmd) => {
    if (!S.table()) return cmd;
    const T = S.TABLE, c = Object.assign({}, cmd);
    if (c.c === 'move') { c.speed = Math.min(c.speed == null ? T.speed : c.speed, T.speed); c.ms = Math.min(c.ms || 300, c.dir === 'b' ? T.backMs : c.dir === 'f' ? T.fwdMs : 1000); }
    if (c.c === 'turn') {
      // the car runs a "turn" at 50% for up to 2 s: on a table it becomes short spin steps at table speed
      // (the turn is timed for 50%, so at 30% it takes longer; capped at the table's total time, so big turns come out smaller)
      const deg = B.clamp(Number(c.deg) || 0, -720, 720), per90 = Number((S.caps && S.caps.spin90) || 500) || 500;
      let ms = Math.min(T.seqMs, Math.round(Math.abs(deg) / 90 * per90 * 50 / T.speed));
      const steps = [];
      while (ms >= 100 && steps.length < 8) { const part = Math.min(ms, T.turnStepMs); steps.push({ dir: deg < 0 ? 'l' : 'r', speed: T.speed, ms: part }); ms -= part; }
      return { c: 'seq', steps: steps.length ? steps : [{ dir: deg < 0 ? 'l' : 'r', speed: T.speed, ms: 100 }] };
    }
    if (c.c === 'seq') {
      let total = 0;
      c.steps = (c.steps || []).map((st) => Object.assign({}, st, { speed: Math.min(st.speed == null ? T.speed : st.speed, T.speed), ms: Math.min(st.ms || 200, st.dir === 'b' ? T.stepBackMs : st.dir === 'f' ? T.stepFwdMs : 600) }))
        .filter((st) => (total += st.ms) <= T.seqMs);
      if (!c.steps.length) c.steps = [{ dir: (cmd.steps && cmd.steps[0] && cmd.steps[0].dir) || 'l', speed: T.speed, ms: 200 }];
    }
    return c;
  });
  const TABLE_WORDS = '(?:table|counter|countertop|kitchen counter|kitchen countertop|counter top|desk|bench|dining table|kitchen table|kitchen island|island)';   // v14.10: the kitchen island too
  B.intent({
    name: 'table: on', priority: 62,
    match: (n) => (new RegExp('^(?:robot |robo )?(?:you are|youre|you re|now you are|we are|were|i put you) (?:on|at|up on) (?:the |a |my |our )?' + TABLE_WORDS + '(?: now)?$|^(?:turn on |start )?(?:table|countertop|counter) mode(?: on)?$').test(n) ? true : null),
    run: (a, ctx) => {
      S.setTable(true, true);                                      // v14.10: the wheels lock until she says "you're on the floor"
      if (B.eyes) B.eyes.mood('puzzled', 1200);
      const warn = B.car.available() && !S.edgeGuard() ? " My car program doesn't have the edge guard yet, so please stay close!" : '';
      // Wave 1 (I9): "I watch for the edge" only after the floor sensors passed the lift test once
      if (B.car.available() && S.edgeGuard() && !S.liftTested() && !S.locked()) { const l = LIFT_ASK.pick(); return B.sayLine(l.id, l.text); }   // (v14.10: locked wheels need no lift test)
      const n = String((ctx && ctx.norm) || ''), spot = /island/.test(n) ? 'island' : /counter/.test(n) ? 'counter' : 'table';   // v14.10: her own word
      return B.say(B.vary('tableOn', ['Okay! I\'m on the table, so my wheels are locked. I won\'t move until Latha says I\'m on the floor.', 'Got it, I am on the table! My wheels are locked, so I can\'t fall off.']).replace('the table', 'the ' + spot) + warn);
    }
  });
  const LIFT_ASK = B.lineSet('table-lift', ['Table mode: tiny, slow steps. Please lift me up once and put me back, so I can check my floor sensors!']);   // NEW (Wave 1)
  B.intent({
    name: 'table: off', priority: 62,
    match: (n) => (/^(?:robot |robo )?(?:you are|youre|you re|now you are|we are|were|i put you) (?:back )?(?:on|down on) (?:the )?(?:floor|ground|carpet|rug)(?: now)?$|^(?:turn off |stop )?(?:table|countertop|counter) mode(?: off)?$|^floor mode$/.test(n) && !/^(?:turn on |start )?(?:table|countertop|counter) mode(?: on)?$/.test(n) ? true : null),
    run: () => { S.setTable(false); if (B.eyes) B.eyes.mood('happy'); return B.say(B.vary('tableOff', ['Floor mode! My wheels are unlocked. Back to normal driving.', 'Yay, the floor! My wheels are free again.'])); }
  });
  B.promptPart(() => (S.locked() ? 'You are up on a table or counter right now and your wheels are locked: you cannot drive at all; if asked to move, say your wheels are locked because you are up high.' : S.table() ? 'You are standing on a table or counter right now (table mode): only tiny, slow moves; never suggest racing or dancing around.' : ''), 70);
  B.on('host', showTable);
  setTimeout(showTable, 0);

  /* ---------- battery ---------- */
  // Driving-time meter for the car (a guess; the car can't measure its battery).
  let meter = B.store.get('carMeter', { motorMs: 0, onMs: 0, since: Date.now() });
  const saveMeter = () => B.store.set('carMeter', meter);
  B.on('car-send', (e) => { if (e && e.cmd) { const c = e.cmd; meter.motorMs += c.c === 'move' ? c.ms || 0 : c.c === 'seq' ? (c.steps || []).reduce((a, s) => a + (s.ms || 0), 0) : c.c === 'turn' ? Math.abs(c.deg || 0) * 5 : 0; saveMeter(); } });
  setInterval(() => { if (B.car.available()) { meter.onMs += 60000; saveMeter(); } check(); }, 60000);
  S.carUsed = () => {                                 // 0..1 of a full charge (motor time counts most)
    const runMin = Number(B.setting('carRunMin', 60)) || 60;
    return (meter.motorMs / 60000 + meter.onMs / 60000 / 8) / runMin;
  };
  S.charged = () => { meter = { motorMs: 0, onMs: 0, since: Date.now() }; saveMeter(); B.state.set('lowBattery', false); };
  let phone = null;                                   // {level, charging} where the browser shares it
  if (navigator.getBattery) navigator.getBattery().then((b) => { const up = () => { phone = { level: b.level, charging: b.charging }; check(); }; up(); b.addEventListener('levelchange', up); b.addEventListener('chargingchange', up); }).catch(() => {});
  S.phoneBattery = () => phone;
  function check() {
    const used = S.carUsed();
    const low = (used >= 0.85 && B.car.available()) || (phone && !phone.charging && phone.level <= 0.2);
    B.state.set('lowBattery', !!low);
    if (!low) return;
    const urgent = used >= 1 || (phone && !phone.charging && phone.level <= 0.1);
    if (once(urgent ? 'batt2' : 'batt1', urgent ? 10 * 60000 : 20 * 60000)) {
      if (B.eyes) B.eyes.mood('tired');
      B.say(urgent ? 'I\'m really tired. Please charge me soon!' : 'I\'m getting tired. Please charge me when you can!', { mood: 'tired' });
    }
  }
  S.check = check;
  B.intent({
    name: 'charged', priority: 30,
    match: (n) => /^(?:robot |robo )?(?:i (?:just )?charged you|you are charged|youre charged|i charged the car|battery is full|you are full|youre full)$/.test(n) || null,
    run: () => { S.charged(); if (B.eyes) B.eyes.mood('happy'); return B.say('Yay! I feel full of energy!'); }
  });
  B.intent({
    name: 'battery question', priority: 30,
    match: (n) => /^(?:robot |robo )?(?:how is your battery|hows your battery|are you tired|do you need charging|battery)$/.test(n) || null,
    run: () => {
      const left = Math.max(0, Math.round((1 - S.carUsed()) * 100));
      const ph = phone ? ' My phone has ' + Math.round(phone.level * 100) + ' percent.' : '';
      return B.say((B.car.available() ? 'My guess is my wheels have about ' + left + ' percent left.' : 'My wheels are not connected right now.') + ph);
    }
  });

  /* ---------- the phone's motion sensor ---------- */
  const lift = S.lift = { g0: null, g: null, lin: 0, since: 0, stillSince: 0, on: false, carHint: -1e9, shakes: [] };
  let motionOK = false;
  B.onUnlock(() => {
    // iPhones ask once for permission to use motion, and only inside a tap.
    if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === 'function') {
      DeviceMotionEvent.requestPermission().then((r) => { motionOK = r === 'granted'; B.log('motion sensor: ' + r); }).catch(() => {});
    } else motionOK = !!window.DeviceMotionEvent;
  });
  const angle = (a, b) => {
    const la = Math.hypot(a.x, a.y, a.z), lb = Math.hypot(b.x, b.y, b.z);
    if (!la || !lb) return 0;
    return Math.acos(B.clamp((a.x * b.x + a.y * b.y + a.z * b.z) / (la * lb), -1, 1)) * 180 / Math.PI;
  };
  // One motion sample: g = acceleration with gravity, a = without gravity (m/s^2). Tests call this directly.
  S.feed = (g, a, t) => {
    if (!B.setting('liftSense', true) || !g) return;
    // carcam lab (P-3): when the phone is SURELY not on the car (her setting or her words, or the phone did not turn
    // when the car turned, or it moved while the car stood on the floor), its own motion says nothing about the car:
    // no "Put me down!", no lift stop and no bump from it. The car's own floor sensors still stop the car if it is lifted.
    if (B.carcam && B.carcam.offCarSure && B.carcam.offCarSure()) { if (lift.on) { lift.on = false; lift.since = 0; B.state.set('lifted', false); } return; }
    t = t == null ? B.now() : t;
    lift.g = lift.g ? { x: lift.g.x * 0.8 + g.x * 0.2, y: lift.g.y * 0.8 + g.y * 0.2, z: lift.g.z * 0.8 + g.z * 0.2 } : { x: g.x, y: g.y, z: g.z };
    const lin = a ? Math.hypot(a.x || 0, a.y || 0, a.z || 0) : 0;
    lift.lin = lift.lin * 0.6 + lin * 0.4;
    const driving = B.state.has('driving') || t - B.car.lastMoveAt() < 1500 || B.state.has('music');
    // bump while driving
    if (driving && lin > 9 && once('bump', 4000)) {
      B.car.stop('bump'); B.car.hold(1500);
      if (B.eyes) B.eyes.mood('ouch');
      B.say(B.pick(['Ouch!', 'Oof! I bumped into something.']));
    }
    // learn how I normally sit (after 2 s of being still)
    if (lift.lin < 0.35) { if (!lift.stillSince) lift.stillSince = t; } else lift.stillSince = 0;
    const still = lift.stillSince && t - lift.stillSince > 2000;
    if (!lift.g0 && still) lift.g0 = Object.assign({}, lift.g);
    if (!lift.g0) return;
    const tilt = angle(lift.g, lift.g0);
    if (lin > 6) { lift.shakes.push(t); lift.shakes = lift.shakes.filter((x) => t - x < 1200); }
    if (!lift.on) {
      const moving = !driving && (lift.lin > 1.6 || tilt > 30 || (t - lift.carHint < 1500 && lift.lin > 0.8));
      if (moving) { if (!lift.since) lift.since = t; } else lift.since = 0;
      if (lift.since && t - lift.since > (tilt > 30 ? 400 : 250)) {
        lift.on = true; lift.since = 0;
        B.state.set('lifted', true);
        B.car.stop('lifted');
        if (B.eyes) B.eyes.mood('surprised', 2200);
        if (once('lift', 10000)) B.say(tilt > 120 ? 'Whoa! I\'m upside down!' : B.pick(['Whoa! Put me down, please!', 'Hey! Put me down!', 'Wheee! Please put me down!']), { mood: 'surprised' });
      }
    } else {
      if (lift.shakes.length >= 4 && once('shake', 6000)) { if (B.eyes) B.eyes.mood('dizzy'); B.say('Stop shaking me! I\'m dizzy!'); lift.shakes = []; }
      if (still && t - lift.stillSince > 1500) {
        lift.on = false;
        if (tilt > 15) lift.g0 = Object.assign({}, lift.g);    // put down a new way: that's my new normal
        B.state.set('lifted', false);
        B.car.hold(1000);
        if (once('down', 8000)) B.say(B.pick(['Thank you!', 'Ahh, much better.']));
      }
    }
  };
  window.addEventListener('devicemotion', (e) => {
    if (!motionOK) motionOK = true;
    const g = e.accelerationIncludingGravity, a = e.acceleration;
    if (g && g.x != null) S.feed({ x: g.x, y: g.y, z: g.z }, a && a.x != null ? { x: a.x, y: a.y, z: a.z } : null);
  });

  B.settingsSection('Sensing', (box) => {
    box.appendChild(B.ui.check('Say "Put me down!" when someone picks me up (uses the motion sensor)', 'liftSense', true));
    // v14.10 (QA-1410 SHOULD 2): the two table switches are hers (behind the Settings lock), and they redraw together
    const tb = B.ui.el('div'); box.appendChild(tb);
    const drawTable = () => {
      tb.textContent = '';
      if (B.owner && B.owner.lockedView && B.owner.lockedView(tb, 'table mode and the wheels lock', drawTable)) return;
      tb.appendChild(B.ui.check('Table mode: slow, short moves only (saying "Max, you\'re on the table" also locks my wheels, below; "you\'re on the floor" ends both)', 'tableMode', false, (on) => { if (!on) B.setSetting('tableLock', false); showTable(); drawTable(); }));
      tb.appendChild(B.ui.check('On the counter: my wheels are locked (no moves at all) until you say "you\'re on the floor"', 'tableLock', false, (on) => { if (on) { B.setSetting('tableMode', true); try { B.car.stop('table mode'); } catch (e) { /* no car */ } } showTable(); drawTable(); }));
    };
    drawTable();
    box.appendChild(B.ui.hint('Edge guard: ' + (S.caps || S.statusEdge != null ? (S.edgeGuard() ? 'on (the car stops and backs up when there is no floor under its front).' : 'NOT in this car program yet (needs car program 1.1.0, or it is turned off on the car).') : 'unknown until the car connects.') + ' The floor sensors sit only a few centimeters ahead of the front wheels, and there is nothing at the back.' +
      ' Lift test: ' + (S.liftTested() ? 'passed (the floor sensors answered when I was lifted).' : 'not yet: lift me up once while the car is on.') +
      (B.state.has('floorSensorProblem') ? ' My floor sensors look unplugged right now!' : '') + (B.state.has('distSensorProblem') ? ' My distance sensor is not answering right now!' : '') +
      ' On the table I do not dance, follow, come to you, look around, play car games or drive my routes.'));
    box.appendChild(B.ui.select('My car runs about this long on a full charge (driving time)', 'carRunMin', '60', [['30', '30 minutes'], ['45', '45 minutes'], ['60', '1 hour'], ['90', '1.5 hours']]));
    const info = B.ui.hint('');
    const show = () => { info.textContent = 'Car battery guess: about ' + Math.max(0, Math.round((1 - S.carUsed()) * 100)) + '% left (the car cannot measure it, so this counts driving time).' + (phone ? ' Phone: ' + Math.round(phone.level * 100) + '%.' : ' This phone does not share its battery with web pages.'); };
    show();
    box.appendChild(info);
    box.appendChild(B.ui.row([B.ui.button('I just charged the car', () => { S.charged(); show(); })]));
  }, 50);
})();
