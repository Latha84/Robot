/*
  Bujji: ERRANDS (v14.8, R8). "Bujji, go to the kitchen and say lunch is ready."
  - I drive the way I learned to that room (routes.js: only from my home spot), say the message in her words,
    wait about 10 seconds for an answer, drive the same way back, and tell her: "I told them. They said: ..." or
    "I told them, no answer."
  - "Bujji, go to Grandpa and tell him dinner is ready": the room she linked to that person ("Grandpa is usually in
    the office", by voice or in settings). There I look for that grown-up's face (only grown-ups she added to my face
    list; never in a bedroom, a bathroom or her daughter's room). Seen or not, I say the message out loud, come back,
    and tell her whether I saw them. A grown-up with a language in my face list hears it in that language (Claude
    translates it before I leave home; never on the way to her daughter's room).
  - A room I don't know: "I don't know the way to the office yet. Walk me there once and say 'Bujji, learn the way
    to the office'." No car: "I can't drive yet; my car isn't linked."
  - STOP from anyone (a stop word, a tap, another phone, a wall, an edge) ends the errand at once: the car is parked
    and nothing starts again by itself.
  - HER DAUGHTER (the strictest rules of BRAIN-PLAN.md, CHANGELOG-WAVE1.md and kidhelper.js): a message to her or to
    her room is a helper trip. Privacy is on from the moment I leave until I am back on my home spot ("fail private":
    a STOP or a wall on the way leaves it on); the party ears go off first; no face recognition, no camera picture,
    no landmark picture and no Claude call at all; never after her bedtime; in her room I only knock and say mom's
    message ("Mom says: ..."), then listen; her answer is told to mom only after I am out of her room, and it is
    never saved.
  Owner mode decides who may send me (the gate in owner.js sees these as her own commands).
  - v14.8 (R18) WITH MY PHONE IN HER HAND OR ON THE COUNTER: I look for the grown-up through the car's own camera
    (carcam.js; never in her daughter's room), and my voice comes out of the phone or her Bluetooth speaker, wherever
    that is. My ears are the phone's microphone, so I can't hear an answer in the far room: I say so, and come back.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.errands) return;
  const E = B.errands = {};
  const R = () => B.routes;
  const K = () => B.kid;
  const key = (s) => B.norm(s).replace(/^(?:the|my|our) /, '');
  const cap = (s) => String(s || '').replace(/^\w/, (c) => c.toUpperCase());
  const ownerName = () => (B.owner && B.owner.name ? B.owner.name() : 'Latha');

  E.REPLY_MS = 10000;                                // how long I wait for an answer there (tests make it short)
  E.LOOK_TRIES = 2;                                  // face looks at the room (each is two quick looks that must agree)

  /* ---------- who is usually where (on this phone only) ---------- */
  let links = B.store.get('errandLinks', {}) || {};   // {personKey: {name, room}}
  const saveLinks = () => B.store.set('errandLinks', links);
  E.links = () => Object.keys(links).map((k) => Object.assign({}, links[k]));
  E.link = (person, room) => {
    const p = String(person || '').trim().replace(/^(?:the|my|our) /i, ''), r = String(room || '').trim().replace(/^(?:the|my|our) /i, '');
    if (!p || !r) return false;
    links[key(p)] = { name: cap(p), room: r }; saveLinks();
    return true;
  };
  E.unlink = (person) => { const k = key(person); if (!links[k]) return false; delete links[k]; saveLinks(); return true; };
  E.roomOf = (person) => (links[key(person)] ? links[key(person)].room : '');

  /* ---------- her daughter (kidhelper.js): her and her room are always private ---------- */
  const KID_WORDS = /^(?:my |our |the )?(?:daughter|little girl|girl|kid|kiddo|child|baby|little one)$|^(?:her|she)$/;
  const KID_ROOM_WORDS = /\b(?:her|daughters?|kids?|childs?|girls?|babys?)\b.*\broom\b/;
  E.isKid = (target) => {
    const t = key(target);
    if (!t) return false;
    if (KID_WORDS.test(t)) return true;
    const nm = K() && K().name ? key(K().name()) : '';
    return !!(nm && t === nm);
  };
  E.isKidRoom = (room) => {
    const t = key(room);
    if (!t) return false;
    const kr = K() && K().roomRoute ? key(K().roomRoute()) : '';
    return !!(kr && t === kr) || KID_ROOM_WORDS.test(t);
  };
  // the way to her room: the one she set in the helper settings, else a way named like her room
  const kidRoomName = () => {
    const kr = K() && K().roomRoute ? K().roomRoute() : '';
    if (kr) return kr;
    const r = R() && R().list().find((x) => KID_ROOM_WORDS.test(key(x.name)));
    return r ? r.name : 'her room';
  };

  /* ---------- the lines ---------- */
  const TEACH = (room) => "I don't know the way to the " + room + ' yet. Walk me there once and say "' + B.name() + ', learn the way to the ' + room + '."';
  const NO_CAR = "I can't drive yet; my car isn't linked.";
  const MOM_SAYS = { en: { native: 'Mom says:', roman: 'Mom says:' }, ta: { native: 'அம்மா சொன்னாங்க:', roman: 'Amma sonnaanga:' }, te: { native: 'అమ్మ చెప్పింది:', roman: 'Amma cheppindi:' } };
  const MOM_ASKS = { en: { native: 'Mom asks:', roman: 'Mom asks:' }, ta: { native: 'அம்மா கேக்குறாங்க:', roman: 'Amma kekkuraanga:' }, te: { native: 'అమ్మ అడుగుతోంది:', roman: 'Amma adugutondi:' } };
  const SAYS = { en: { native: '{o} says:', roman: '{o} says:' }, ta: { native: '{o} சொன்னாங்க:', roman: '{o} sonnaanga:' }, te: { native: '{o} చెప్పారు:', roman: '{o} cheppaaru:' } };
  const ASKS = { en: { native: '{o} asks:', roman: '{o} asks:' }, ta: { native: '{o} கேக்குறாங்க:', roman: '{o} kekkuraanga:' }, te: { native: '{o} అడుగుతున్నారు:', roman: '{o} adugutunnaaru:' } };
  // "Latha wants to know if lunch is ready" / "Latha says: lunch is ready" (other languages: their own intro)
  const askLine = (code, verb, who, asks, says, text) => {
    if (verb === 'ask' && code === 'en') return who + ' wants to know' + (/^(?:if|whether|what|when|where|who|whose|why|how|which)\b/i.test(text) ? ' ' : ': ') + text;
    return pickLang(code, verb === 'ask' ? asks : says).replace('{o}', who) + ' ' + text;
  };
  const pickLang = (code, obj) => (B.lang && B.lang.line ? B.lang.line(code, obj[code] || obj.en) : (obj[code] || obj.en).native);

  /* ---------- one errand at a time ---------- */
  let active = null;                                 // {job, alive, stage}
  let waiting = null;                                // {done(text)}: listening for the answer there
  let lastReport = '';                               // for "what did they say?"
  let heldReport = '';                               // her daughter's answer waits until I am out of her room
  E.busy = () => !!active;
  E.stage = () => (active ? active.stage : '');
  E.lastReport = () => lastReport;
  const setStage = (me, s) => { if (active === me) { me.stage = s; B.log('errand: ' + s); } };
  const finish = (me) => {
    if (active !== me) return;
    active = null;
    B.state.set('errand', false);
    if (B.eyes) B.eyes.badge('errand', null);
    if (me.personBefore !== undefined && B.lang && B.lang.setPerson) { try { B.lang.setPerson(me.personBefore); } catch (e) { /* ignore */ } }
  };
  function endWait(v) { const w = waiting; waiting = null; if (w) w.done(v); }
  function waitReply(ms) {
    return new Promise((resolve) => {
      endWait('replaced');
      const me = waiting = { done: (v) => { if (waiting === me) waiting = null; clearTimeout(me.timer); resolve(v); } };
      me.timer = setTimeout(() => me.done(''), ms);
    });
  }
  E.waiting = () => !!waiting;
  // STOP (skills contract): ends at once, parks the car, drops the answer I was waiting for; nothing restarts
  B.skill({ id: 'errand', moves: true, busy: () => !!active, stop: (reason) => {
    const me = active; if (!me) return;
    me.alive = false; me.stopped = reason || 'stop';
    endWait('stopped');
    finish(me);
    if (R() && R().replaying()) R().cancel('errand stopped');
  } });

  // A grown-up's face at the room: true (seen), false (not seen), null (I could not look)
  async function lookFor(me, name) {
    const F = B.faces;
    if (!F || !F.whoIsHere || !F.people || B.state.has('privateRoom')) return null;
    const CC = B.carcam;
    if (CC && CC.carEyes && CC.carEyes()) return lookForCar(me, name);   // v14.8 (R18): the car's camera
    if (CC && CC.phoneAway && CC.phoneAway()) return null;             // the phone is with her: its camera can't see the room
    if (CC && CC.flat && CC.flat()) return null;                       // v14.8b: lying flat, the phone camera sees only the ceiling
    const v = B.host.video;
    if (!v) return null;
    const p = F.people().find((x) => key(x.name) === key(name));
    if (!p) return null;
    try {
      for (let i = 0; i < E.LOOK_TRIES; i++) {
        const list = await F.whoIsHere(v);
        if (!me.alive) return null;
        if ((list || []).some((f) => f && f.name && key(f.name) === key(p.name))) return true;
      }
    } catch (e) { B.log('errand: face look failed: ' + (e && e.message)); return null; }
    return false;
  }
  // v14.8 (R18): the same look with car pictures (two pictures must agree; each picture is dropped at once)
  async function lookForCar(me, name) {
    const CC = B.carcam, p = B.faces.people().find((x) => key(x.name) === key(name));
    if (!p) return null;
    let looked = false;
    for (let i = 0; i < E.LOOK_TRIES; i++) {
      const got = [];
      for (let k = 0; k < 2; k++) {
        const pic = await CC.peopleFrame('mid');
        if (!me.alive) { CC.dropFrame(pic); return null; }
        if (!pic) break;
        looked = true;
        const list = await CC.facesIn(pic); CC.dropFrame(pic);
        got.push((list || []).some((f) => f && f.name && key(f.name) === key(p.name)));
      }
      if (got.length === 2 && got[0] && got[1]) return true;
    }
    return looked ? false : null;
  }
  E.lookFor = lookFor;                                                   // tests
  // a grown-up's language from my face list (never for her daughter): Claude translates it at home, before I leave
  async function translate(me, text, code) {
    const L = B.lang;
    if (!code || code === 'en' || !L || !L.hasVoice || !L.hasVoice(code)) return '';
    if (!B.talk || !B.talk.once || !B.talk.key || !B.talk.key() || (B.claudeBlocked && B.claudeBlocked())) return '';
    try {
      const name = (L.LANGS && L.LANGS[code] && L.LANGS[code].name) || code;
      const r = await B.talk.once({ key: B.talk.key(), kind: 'errand', maxTokens: 300, system: 'You translate a short spoken family message into natural, warm, everyday ' + name + ' in its own script. Keep the meaning exactly; add nothing.',
        content: 'Message: "' + String(text).replace(/["\n\r]/g, ' ').slice(0, 200) + '"', schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false } });
      if (!me.alive) return '';
      const t = r && r.json && typeof r.json.text === 'string' ? r.json.text.trim() : '';
      return t && L.scriptOf && L.scriptOf(t) === code ? t.slice(0, 400) : '';
    } catch (e) { B.log('errand: no translation (' + ((e && e.kind) || 'error') + ')'); return ''; }
  }

  // G5 (kids first): in a crowd (party mode, or faces I don't know seen in the last 2 minutes) I drive slower, and
  // something in front of me makes me wait and try again (say "Excuse me!" once) instead of giving up at once
  let strangersAt = -1e12;
  B.on('faces-seen', (e) => { if (e && (e.faces || []).some((f) => f && !f.name)) strangersAt = B.now(); });
  E.crowd = () => (B.modes && B.modes.mode && B.modes.mode() === 'party') || B.now() - strangersAt < 120000;
  E.SPEED = 40; E.CROWD_SPEED = 28; E.WAIT_MS = 2000;
  const drive = (o) => {
    let excused = false;
    return Object.assign({ quiet: true, auto: true, speed: E.crowd() ? E.CROWD_SPEED : E.SPEED, waitClear: E.WAIT_MS, waitTries: 3,
      onWait: () => { if (!excused && !B.state.has('privateRoom')) { excused = true; B.say('Excuse me!'); } } }, o);
  };

  // job = {target (what she said), message, verb ('say' | 'tell' | 'ask')}
  E.start = async (job) => {
    if (active) return B.say("I'm already on an errand. Say stop to end it.");
    const target = String(job.target || '').trim().replace(/^(?:the|my|our) /i, '');
    const message = String(job.message || '').trim().replace(/[.!?]+$/, '');
    if (!target || !message) return B.say('Where should I go, and what should I say? For example: go to the kitchen and say lunch is ready.');
    if (!B.car.available()) return B.say(NO_CAR);
    if (!R()) return B.say(NO_CAR);
    if ((B.movingSkill && B.movingSkill()) || R().replaying() || R().learning()) return B.say("I'm moving right now. Say stop first, then send me.");
    // who or where
    let kid = false, room = '', person = '';
    if (E.isKid(target)) { kid = true; room = kidRoomName(); }
    else if (links[key(target)]) { person = links[key(target)].name; room = links[key(target)].room; }
    else if (E.isKidRoom(target)) { kid = true; room = R().get(target) ? target : kidRoomName(); }
    else if (R().get(target)) room = target;
    else {
      const known = B.faces && B.faces.people && B.faces.people().find((p) => key(p.name) === key(target));
      if (known) return B.say("I don't know where " + known.name + ' usually is. Tell me, for example: ' + known.name + ' is usually in the office.');
      return B.say(TEACH(target));
    }
    if (!kid && room && E.isKidRoom(room)) kid = true;
    const r = R().get(room);
    if (!r) return B.say(TEACH(kid ? 'her room' : room));
    if (kid && K() && K().asleep && K().asleep()) return B.say("It's past her bedtime. I won't go into her room until the morning.");
    if (B.sensors && B.sensors.selfDriveBlocked && B.sensors.selfDriveBlocked()) return B.sensors.sayTableNo();
    if (!R().atHome()) return B.say("I'm not sure I'm on my home spot, so I can't find the way. Put me there, say \"" + B.name() + ", you're on your home spot\", and ask me again.");
    const priv = kid || (R().isPrivate && R().isPrivate(room));
    const me = active = { job: { target: target, message: message, verb: job.verb || 'say', kid: kid, room: r.name, person: person, private: priv }, alive: true, stage: 'start' };
    B.state.set('errand', true, { room: r.name });
    if (B.eyes) B.eyes.badge('errand', 'Errand: ' + r.name.slice(0, 18), '#ffd36f');
    heldReport = '';
    const who = person || '';
    // a grown-up with a language in my face list hears it in that language (never for her daughter: no Claude at all)
    let code = 'en', text = message;
    if (!kid && who && B.faces && B.faces.people) {
      const p = B.faces.people().find((x) => key(x.name) === key(who));
      if (p && B.lang && B.lang.langOf) code = B.lang.langOf(p);
      if (code !== 'en') { const t = await translate(me, message, code); if (!me.alive) return 'stopped'; if (t) text = t; else code = 'en'; }
      if (p && B.faces.prewarm) { try { B.faces.prewarm(); } catch (e) { /* ignore */ } }
    }
    if (kid) code = (K() && K().lang && K().lang()) || 'en';
    await B.say(kid ? "Okay! I'll take your message to her." : 'Okay! Going to the ' + r.name + (who ? ' to tell ' + who + '.' : ' to tell them.'));
    if (B.carcam && B.carcam.phoneAway && B.carcam.phoneAway()) await B.say("My phone is with you, so they hear me only if my speaker rides on the car, and I can't hear their answer.");   // v14.8 (R18)
    if (!me.alive) return 'stopped';
    // her daughter: privacy on from now until I am back on my home spot (party ears off first, with the notice)
    if (kid && K() && K().errandPrivacy) { await K().errandPrivacy(true); if (!me.alive) return 'stopped'; }
    setStage(me, 'driving there');
    const there = await R().go(r.name, drive({ sure: true, noCamera: priv }));   // (I checked my home spot above, before privacy went on)
    if (!me.alive) return 'stopped';
    if (!there.ok) {
      const moved = !/^(?:not at start|table|no car|bedtime|unknown|asked)$/.test(there.why || '');
      if (kid && !moved && K() && K().errandPrivacy) K().errandPrivacy(false);
      finish(me);
      if (there.why === 'stop' || there.why === 'stopped') return 'stopped';
      if (there.why === 'no car') return B.say(NO_CAR);
      if (there.why === 'table') return B.sensors ? B.sensors.sayTableNo() : undefined;
      if (there.why === 'bedtime') return B.say("It's past her bedtime. I won't go into her room until the morning.");
      if (there.why === 'not at start') return B.say("I'm not sure I'm on my home spot, so I can't find the way. Put me there and ask me again.");
      if (kid) return undefined;                     // stopped near her room: privacy stays on, nothing said there
      return B.say(there.why === 'edge' ? "Whoa, an edge! I stopped, so I couldn't take your message. Please help me." : there.why === 'obstacle' ? "Something is in my way, so I couldn't take your message. Please help me." : "I had to stop on the way, so I couldn't take your message. Please help me.");
    }
    // at the room
    setStage(me, 'delivering');
    let seen = null;
    if (!priv && who) seen = await lookFor(me, who);
    if (!me.alive) return 'stopped';
    let line;
    if (kid) {
      if (K() && K().knock) await K().knock();
      if (!me.alive) return 'stopped';
      line = askLine(code, me.job.verb, 'Mom', MOM_ASKS, MOM_SAYS, text);
    } else {
      line = (seen && who ? (code === 'en' ? 'Hi ' + who + '! ' : who + ', ') : (code === 'en' ? 'Hi! ' : '')) + askLine(code, me.job.verb, ownerName(), ASKS, SAYS, text);
    }
    if (who && B.lang && B.lang.setPerson && !kid && seen) { me.personBefore = B.lang.person ? B.lang.person() : null; const p = B.faces.people().find((x) => key(x.name) === key(who)); if (p) B.lang.setPerson(p); }
    // v14.8 (R18): my phone is with her: I can't hear an answer in this room (her microphone is far away)
    const deaf = !!(B.carcam && B.carcam.phoneAway && B.carcam.phoneAway());
    await B.say(line, { listenAfter: !deaf });
    if (!me.alive) return 'stopped';
    let reply = '';
    if (!deaf) {
      setStage(me, 'listening');
      if (B.eyes && B.eyes.state) B.eyes.state('listening');
      reply = await waitReply(E.REPLY_MS);
      if (!me.alive || reply === 'stopped') return 'stopped';
    } else await B.sleep(1500);
    if (reply && !kid) { await B.say(B.vary('errandThanks', ['Thank you! I will tell ' + ownerName() + '.', 'Got it! I will tell ' + ownerName() + '.'])); if (!me.alive) return 'stopped'; }
    // the report (made now; said when I am home, and for her daughter only once I am out of her room)
    const said = reply ? reply.replace(/[.!?]*$/, '') : '';
    let report;
    if (kid) report = said ? 'I told her. She said: ' + said + '.' : 'I told her, no answer.';
    else if (!who) report = said ? 'I told them. They said: ' + said + '.' : 'I told them, no answer.';
    else if (seen === true) report = said ? 'I told ' + who + '. ' + who + ' said: ' + said + '.' : 'I told ' + who + ', no answer.';
    else if (seen === false) report = 'I went to the ' + r.name + ' and said it out loud, but I didn\'t see ' + who + ' there.' + (said ? ' Someone said: ' + said + '.' : ' No answer.');
    else {
      const knownFace = !!(B.faces && B.faces.people && B.faces.people().some((x) => key(x.name) === key(who)));
      report = 'I said it in the ' + r.name + (said ? '. Someone said: ' + said + '.' : ', no answer.') +
        (!knownFace ? " I don't know " + who + "'s face, so I couldn't check who heard it." : priv ? " I don't use my camera in that room, so I couldn't check who heard it." : " I couldn't check who was there.");
    }
    if (deaf) report = report.replace(/[,.] no answer\.$|\. No answer\.$/, '.') + " My phone is with you, so I couldn't hear an answer there.";
    lastReport = report;
    if (kid) heldReport = report;
    // back to where she sent me from (my home spot)
    setStage(me, 'driving back');
    const back = await R().goBack(r.name, drive({}));
    if (!me.alive) return 'stopped';
    finish(me);
    const out = !B.state.has('privateRoom');
    if (back.ok) {
      if (kid && !out) return 'held';                // (never happens: home spot = privacy off) her answer waits
      heldReport = '';
      return B.say(report);
    }
    if (kid) return 'held';                          // stuck at or near her room: privacy stays on; told once I'm out
    return B.say(report + ' But I couldn\'t drive back' + (back.why === 'edge' ? ': there is an edge.' : back.why === 'obstacle' ? ': something is in my way.' : '.') + ' Please come and get me in the ' + r.name + '.');
  };
  // her daughter's answer, said once I am back on my home spot (out of her room)
  B.on('route-home', () => { if (!heldReport) return; setTimeout(() => { if (heldReport && !B.state.has('privateRoom') && !active) { const t = heldReport; heldReport = ''; B.say(t); } }, 0); });

  /* ---------- what she says ---------- */
  const W = '^(?:robot |robo )?(?:please |can you |could you |will you |would you )*';
  const WHO = '(?:them|him|her|everyone|everybody|people|whoever is there|us)';
  const GO = new RegExp(W + '(?:go|drive|run|head|roll)(?: over)? (?:to|into) (?:the |my |our )?([\\p{L}\\p{N}\' ]{2,40}?) (?:and|to) (say|tell|ask)(?: ' + WHO + ')?(?: that)? (.{2,240})$', 'u');
  const GO_TELL = new RegExp(W + 'go (?:and )?(tell|ask) (?:the |my |our )?([\\p{L}\\p{N}\' ]{2,30}?)(?: that)? ((?:if |whether |to )?.{2,240})$', 'u');
  // her words as she said them (the commands are matched on the plain lowercase words; the message keeps her words)
  const RAW_MSG = /\b(?:say|tell|ask)\b(?:[\s,]+(?:them|him|her|everyone|everybody|people|us))?(?:[\s,]+that)?[\s,:;-]+(.+?)[\s.!?]*$/i;
  // who or where she named: a person I can place, her daughter, or a way I know
  const known = (t) => !!(t && (E.isKid(t) || links[key(t)] || E.isKidRoom(t) || (R() && R().get(t)) || (B.faces && B.faces.people && B.faces.people().some((p) => key(p.name) === key(t)))));
  // her words as she said them: the last words of what she said that make the same plain words as the message
  const rawTail = (raw, msg) => {
    const toks = String(raw || '').trim().split(/\s+/), want = msg.split(' ').length;
    for (let i = toks.length - 1; i >= 0; i--) {
      const tail = toks.slice(i).join(' '), nt = B.norm(tail);
      if (nt === msg) return tail.replace(/[\s.!?]+$/, '');
      if (nt.split(' ').length > want) break;
    }
    return '';
  };
  E.parse = (n, raw) => {
    let m = GO.exec(n), target, verb, msg;
    if (m) { target = m[1]; verb = m[2]; msg = m[3]; }
    else if ((m = GO_TELL.exec(n))) {
      verb = m[1]; target = m[2]; msg = m[3];
      // "go tell my aunt dinner is ready": the longest start of the words that names someone or somewhere I know
      const ws = (target + ' ' + msg).split(' ');
      for (let k = Math.min(4, ws.length - 1); k >= 1; k--) { const t = ws.slice(0, k).join(' '); if (known(t)) { target = t; msg = ws.slice(k).join(' ').replace(/^that /, ''); break; } }
    } else return null;
    if (/^(?:sleep|bed|school|work|the bathroom please)$/.test(target) || !msg) return null;
    let message = rawTail(raw, msg) || msg;
    // "tell Grandpa that dinner is ready": the words after "that" (one to three words before it name who hears it)
    const tm = /^((?:[\p{L}']+ ){0,2}[\p{L}']+),? that (.{2,})$/iu.exec(message);
    if (verb !== 'say' && tm) message = tm[2];
    // "tell her to brush her teeth" -> "Please brush your teeth." (said to them, after "Mom says:")
    if (verb !== 'say' && /^to\s/i.test(message)) {
      message = 'Please ' + message.replace(/^to\s+/i, '')
        .replace(/\b(?:her|his|their)\b(?=\s+\w)/gi, 'your').replace(/\b(?:herself|himself|themselves)\b/gi, 'yourself');
      if (verb === 'ask') verb = 'tell';
    }
    return { target: target.trim(), verb: verb, message: message.trim() };
  };
  B.intent({ name: 'errand: go', priority: 48, match: (n, raw) => E.parse(n, raw), run: (a) => E.start(a) });
  // "Grandpa is usually in the office" / "you can find Grandpa in the office"
  const WHERE = new RegExp(W + '(?:([\\p{L}\\p{N}\' ]{2,30}?) (?:is usually|is mostly|usually is|usually stays|stays|sits|works|is often) (?:in|at) (?:the |my |our |his |her )?([\\p{L}\\p{N}\' ]{2,30})|you (?:can|will) (?:usually )?find ([\\p{L}\\p{N}\' ]{2,30}?) (?:in|at) (?:the |my |our |his |her )?([\\p{L}\\p{N}\' ]{2,30}))$', 'u');
  B.intent({ name: 'errand: where is', priority: 47,
    match: (n) => { const m = WHERE.exec(n); if (!m) return null; const p = (m[1] || m[3] || '').trim(), r = (m[2] || m[4] || '').trim(); if (!p || !r || /^(?:it|this|that|he|she|they|i|you|we|there|here|what|who|where|everything|nothing)$/.test(p)) return null; return { person: p, room: r }; },
    run: (a) => {
      if (E.isKid(a.person)) return B.say("I always go to her room from the helper settings, so I don't need that for her.");
      E.link(a.person, a.room);
      const known = R() && R().get(a.room);
      return B.say('Got it! ' + cap(a.person) + ' is usually in the ' + a.room + '.' + (known ? '' : ' ' + TEACH(a.room)));
    } });
  B.intent({ name: 'errand: forget where', priority: 47,
    match: (n) => { const m = new RegExp(W + "forget where ([\\p{L}\\p{N}' ]{2,30}?) (?:is|usually is|stays|sits)(?: usually)?$", 'u').exec(n); return m && links[key(m[1])] ? { person: m[1] } : null; },
    run: (a) => { E.unlink(a.person); return B.say('Okay, I forgot where ' + cap(a.person) + ' usually is.'); } });
  B.intent({ name: 'errand: what did they say', priority: 47,
    match: (n) => (new RegExp(W + '(?:what did (?:they|he|she|grandpa|the \\w+) say|did you tell (?:them|him|her)|what was the answer|any answer|did they answer)$').test(n) ? true : null),
    run: () => (active ? B.say("I'm still on the way. I'll tell you when I'm back.") : B.state.has('privateRoom') ? B.say("I'll tell you when I'm back on my spot.") : B.say(lastReport || "I haven't taken a message yet.")) });
  // the answer there: any words (no "Bujji" needed) while I listen; a STOP word still stops (it has a higher priority)
  B.wantOpenEars(() => !!waiting);
  B.intent({ name: 'errand: reply', priority: 96, open: true,
    match: (n, raw) => (waiting && n && !(B.isOnlyStop && B.isOnlyStop(raw || n)) ? { text: String(raw || n).trim() } : null),
    run: (a) => { endWait(a.text.replace(/^\W+|\W+$/g, '').slice(0, 200)); return 'reply'; } });
  // owner.js: the answer is for anyone (like the helper's "done"); sending me and linking people is hers only
  const classify = () => {
    try {
      const C = B.owner && B.owner.classes;
      if (!C) return;
      if (C.ALWAYS && !C.ALWAYS.has('errand: reply')) C.ALWAYS.add('errand: reply');
      if (C.ADMIN) ['errand: go', 'errand: where is', 'errand: forget where', 'errand: what did they say'].forEach((x) => C.ADMIN.add(x));
    } catch (e) { /* ignore */ }
  };
  classify();
  B.on('host', classify);
  setTimeout(classify, 0);

  /* ---------- settings: who is usually where ---------- */
  B.settingsSection('Errands (take a message)', (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint('Say "Bujji, go to the kitchen and say lunch is ready" or "Bujji, go to Grandpa and tell him dinner is ready". I drive the way I learned (from my home spot), say it, wait about 10 seconds for an answer, drive back and tell you. Tell me where people usually are: "Grandpa is usually in the office". A message to your daughter goes to her room with the helper\'s privacy (no camera, no Claude).'));
    const locked = !!(B.owner && B.owner.settingsLocked && B.owner.settingsLocked());
    const list = ui.el('div');
    const show = () => {
      list.textContent = '';
      E.links().forEach((l) => {
        const kids = [ui.el('b', { text: l.name + ': ' + l.room, style: 'min-width:9em' })];
        if (!locked) kids.push(ui.confirmButton('Forget', 'Tap again to forget', () => { E.unlink(l.name); show(); }));
        list.appendChild(ui.row(kids));
      });
      if (!E.links().length) list.appendChild(ui.hint('Nobody linked to a room yet.'));
    };
    show();
    box.appendChild(list);
    if (locked) { box.appendChild(ui.hint('(Only Latha can change this: unlock "Owner mode" above.)')); return; }
    const who = ui.el('input', { type: 'text', placeholder: 'a name, like Grandpa' });
    const where = ui.el('select');
    const rooms = R() ? R().list().map((r) => r.name) : [];
    (rooms.length ? rooms : ['(teach me a way first)']).forEach((n) => where.appendChild(ui.el('option', { value: rooms.length ? n : '', text: n })));
    box.appendChild(ui.row([ui.el('label', { text: 'Who' }), who, ui.el('label', { text: 'is usually in' }), where,
      ui.button('Save', () => { if (!who.value.trim() || !where.value || E.isKid(who.value)) return; E.link(who.value, where.value); who.value = ''; show(); })]));
  }, 48);
})();
