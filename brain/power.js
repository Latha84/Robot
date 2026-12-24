/*
  Bujji: POWER (v14.8, G2). The phone and the car both run on batteries, and I can't see either of them:
  - Safari on the iPhone hides the battery from web pages (no Battery Status API), and the car program says
    battery:false (the ELEGOO car has no battery sensor). Chrome on a computer or Android does show it: then I use it.
  - So I count what I CAN know: how long this page has been awake and on screen (since my last charging break), and
    how long the car has driven (the moves it was sent).
  - Every 2 hours of being awake (her setting: 2 or 3 hours, or off), I ask Latha once, out loud: "We've been going
    2 hours. Time for a charging break?" Never right after a STOP, never in quiet hours (night, "good night", her
    daughter's room), never while I am busy (a game, a song, a drive), and only to her (not to guests).
  - "Bujji, take a charging break": everything stops and parks, I go quiet (no greetings, no reminders out loud), my
    face dims, and any word to me, my name or a tap wakes me up. Waking up starts the 2-hour count again.
  - "How is your battery?" / "how long have we been going?": what I know, and what I can't know.
  Nothing leaves this phone: only the counts (minutes) are kept.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.power) return;
  const PW = B.power = {};
  const MIN = 60000;

  /* ---------- counting (kept on this phone, so a reload keeps it) ---------- */
  let st = B.store.get('power', null);
  if (!st || typeof st !== 'object') st = { awakeMs: 0, carMs: 0, lastAskAt: 0, breakOn: false, day: B.dayStr(0), dayAwakeMs: 0, dayCarMs: 0 };
  const save = () => B.store.set('power', st);
  const rollDay = () => { if (st.day !== B.dayStr(0)) { st.day = B.dayStr(0); st.dayAwakeMs = 0; st.dayCarMs = 0; } };
  PW.TICK_MS = 15000;
  PW.awakeMs = () => st.awakeMs;             // since my last charging break
  PW.carMs = () => st.carMs;                 // car driving since my last charging break
  PW.today = () => { rollDay(); return { awakeMs: st.dayAwakeMs, carMs: st.dayCarMs }; };
  PW.onBreak = () => !!st.breakOn;
  let lastTick = B.now();
  PW.tick = (ms) => {                         // ms: tests give the time; the page counts real time while visible
    const now = B.now();
    const d = ms != null ? ms : Math.min(now - lastTick, 2 * PW.TICK_MS);
    lastTick = now;
    if (st.breakOn || document.hidden) { save(); return; }
    rollDay();
    st.awakeMs += d; st.dayAwakeMs += d;
    save();
    PW.maybeRemind();
  };
  setInterval(() => { try { PW.tick(); } catch (e) { B.log('power: ' + e.message); } }, PW.TICK_MS);
  document.addEventListener('visibilitychange', () => { lastTick = B.now(); });
  // car driving time: every move I or the page send (seq = its steps; a turn = its time at half speed)
  const durOf = (cmd) => {
    if (!cmd) return 0;
    if (cmd.c === 'move') return Number(cmd.ms) || 0;
    if (cmd.c === 'seq') return (cmd.steps || []).reduce((m, x) => m + (Number(x.ms) || 0), 0);
    if (cmd.c === 'turn') return Math.abs(Number(cmd.deg) || 0) / 90 * 500;
    return 0;
  };
  const addCar = (cmd) => { const d = durOf(cmd); if (!d) return; rollDay(); st.carMs += d; st.dayCarMs += d; save(); };
  B.on('car-send', (e) => { if (e && e.cmd) addCar(e.cmd); });
  B.on('car', (e) => { if (e && e.type === 'send' && e.cmd && e.source !== 'brain') addCar(e.cmd); });

  /* ---------- the battery, where a browser shows it ---------- */
  let battery = null;
  try { if (navigator.getBattery) navigator.getBattery().then((b) => { battery = b; }).catch(() => {}); } catch (e) { /* Safari: none */ }
  PW.batteryOverride = null;                  // tests: {level, charging}
  PW.battery = () => { const b = PW.batteryOverride || battery; return b ? { level: Number(b.level), charging: !!b.charging } : null; };

  /* ---------- the 2-hour reminder (owner only, never at a bad moment) ---------- */
  PW.everyMs = () => { const h = Number(B.setting('chargeEvery', 2)); return h > 0 ? h * 3600000 : 0; };
  let lastStopAt = -1e12;
  B.on('stop-all', (e) => { if (B.personStop((e && e.reason) || '')) lastStopAt = B.now(); });
  const ownerHere = () => { const O = B.owner; if (!O || !O.setUp || !O.setUp()) return true; return O.present ? O.present(false) : true; };
  const hm = (ms) => { const m = Math.round(ms / MIN), h = Math.floor(m / 60), r = m % 60; return h ? h + (h === 1 ? ' hour' : ' hours') + (r ? ' and ' + r + (r === 1 ? ' minute' : ' minutes') : '') : m + (m === 1 ? ' minute' : ' minutes'); };
  PW.hm = hm;
  PW.reminderText = () => {
    const h = Math.max(1, Math.floor(st.awakeMs / 3600000));
    let t = "We've been going " + h + (h === 1 ? ' hour' : ' hours') + '. Time for a charging break?';
    if (st.carMs >= 20 * MIN) t += ' My car has driven about ' + hm(st.carMs) + ' too.';
    return t;
  };
  PW.maybeRemind = () => {
    const every = PW.everyMs();
    if (!every || st.breakOn || st.awakeMs < every) return '';
    if (B.now() - (st.lastAskAt || 0) < every && st.lastAskAwake != null && st.awakeMs - st.lastAskAwake < every) return '';
    const b = PW.battery(); if (b && b.charging) return 'charging';
    if (B.now() - lastStopAt < 2 * MIN) return 'stop';
    if (B.busy() || B.hostState().speaking || B.hostState().thinking || B.hostState().settingsOpen) return 'busy';
    const q = B.quiet && B.quiet.allows ? B.quiet.allows('reminder') : { how: 'speak' };
    if (q.how !== 'speak') return 'quiet';
    if (!ownerHere()) return 'not her';
    st.lastAskAt = B.now(); st.lastAskAwake = st.awakeMs; save();
    B.say(PW.reminderText());
    return 'asked';
  };

  /* ---------- the charging break ---------- */
  const DIM_CSS = 'body.b-charging #face{filter:brightness(.25) saturate(.5);transition:filter 1.2s}body.b-charging::after{content:"Charging break";position:fixed;left:0;right:0;bottom:calc(env(safe-area-inset-bottom) + 18px);text-align:center;font:600 18px/1.2 -apple-system,sans-serif;color:#6b7a99;pointer-events:none}';
  let css = false;
  const dim = (on) => {
    if (!css) { css = true; const s = document.createElement('style'); s.textContent = DIM_CSS; document.head.appendChild(s); }
    document.body.classList.toggle('b-charging', !!on);
    if (B.eyes) { B.eyes.badge('power', on ? 'Charging break' : null, '#6b7a99'); if (B.eyes.state) B.eyes.state(on ? 'sleeping' : 'waiting'); }
  };
  PW.startBreak = async () => {
    B.stopAll('stop word');                                   // everything ends and the car parks (like a STOP)
    await B.sleep(10);
    st.breakOn = true; save();
    B.state.set('chargingBreak', true);
    await B.say("Okay! Charging break. Plug me in, and say my name when you need me.");
    dim(true);
    return 'break';
  };
  PW.endBreak = (why) => {
    if (!st.breakOn) return false;
    st.breakOn = false; st.awakeMs = 0; st.carMs = 0; st.lastAskAt = B.now(); st.lastAskAwake = 0; save();
    B.state.set('chargingBreak', false);
    dim(false);
    B.log('power: awake again (' + (why || '') + ')');
    return true;
  };
  if (st.breakOn) setTimeout(() => { B.state.set('chargingBreak', true); dim(true); }, 0);   // a reload during the break
  // quiet while I rest: no greetings or idle talk, reminders only softly (the shared quiet service, when loaded, wins)
  B.svc = B.svc || {};
  if (!B.svc.quiet) B.svc.quiet = { allows: (kind) => (st.breakOn ? { how: kind === 'reminder' ? 'soft' : 'drop', why: 'charging break' } : { how: 'speak', why: '' }) };
  // waking up: any words to me, my name on its own (the robot page's 'wake-word' event), or a tap
  B.on('heard', (e) => { if (st.breakOn && e && !e.interim) PW.endBreak('words'); });
  B.on('wake-word', () => { if (PW.endBreak('my name')) B.say("I'm awake! Thanks for the charge."); });
  document.addEventListener('pointerdown', () => { if (PW.endBreak('a tap')) B.say("I'm awake! Thanks for the charge."); }, true);

  /* ---------- what she says ---------- */
  const W = '^(?:robot |robo )?(?:please |can you |could you |lets |let us )?';
  B.intent({ name: 'power: break', priority: 45, match: (n) => (new RegExp(W + '(?:take a (?:charging )?break|charging break|go charge|time to charge|rest and charge|go to sleep and charge|charge (?:yourself|up))$').test(n) ? true : null), run: () => PW.startBreak() });
  B.intent({ name: 'power: status', priority: 45, match: (n) => (new RegExp(W + '(?:hows your battery|how is your battery|how much battery (?:do you have|is left)|are you (?:tired|low on battery)|how long have we been going|how long have you been (?:on|awake|running)|do you need (?:a charge|to charge))$').test(n) ? true : null),
    run: () => {
      const b = PW.battery();
      const see = b ? 'My battery is at ' + Math.round(b.level * 100) + ' percent' + (b.charging ? ' and charging.' : '.') : "I can't see my battery: the iPhone hides it from me, and my car doesn't report one.";
      return B.say(see + ' I have been awake for ' + hm(st.awakeMs) + ' since my last charging break' + (st.carMs >= MIN ? ', and my car has driven about ' + hm(st.carMs) + '.' : '.'));
    } });
  if (B.owner && B.owner.classes && B.owner.classes.ADMIN) B.owner.classes.ADMIN.add('power: break');

  B.settingsSection('Charging reminders', (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint("I can't see the phone's or the car's battery (Safari hides it; the car has no battery sensor), so I count how long I've been awake and how long the car has driven, and remind you out loud. Say \"Bujji, take a charging break\" to rest me: say my name or tap me to wake me."));
    box.appendChild(ui.select('Remind me to charge after', 'chargeEvery', '2', [['2', '2 hours awake'], ['3', '3 hours awake'], ['0', 'never']]));
    const t = PW.today();
    box.appendChild(ui.hint('Today: awake ' + hm(t.awakeMs) + ', car driving ' + hm(t.carMs) + '. Since my last charging break: ' + hm(st.awakeMs) + '.'));
  }, 88);
})();
