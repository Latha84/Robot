/*
  Bujji: PARTY MINGLE (v14.8, R15 + G5). "Bujji, go say hello to everyone" (Latha only; the owner gate decides).
  - I look around by turning in place, find a grown-up I KNOW (only the adults she added to my face list; never a face
    I don't know, never a child, never her), turn to put them in the middle, and drive VERY slowly toward them in short
    moves. I stop about 60 to 80 cm away (my distance sensor; without it, by how big their face looks, and only a few
    short moves). Then I greet them by name in their language (from my face list) and chat for about a minute (Claude Haiku through
    Brain.talk): a few light, friendly questions, different for each guest tonight; the "how was 2026?" question only
    gently and never pushed; if they sound sad, kind words and a happy topic; nothing hurtful or private (no money,
    health or family follow-ups). Then "Enjoy the party!" and on to the next grown-up I haven't met yet. When I am done
    I tell Latha who I met.
  - Kids first (G5): any face I don't know, or a small person (a body that doesn't reach the top part of my picture,
    a face low in the picture), means I slow right down and never drive toward them; if one is in front of me I stop
    and wait. If my distance sensor sees something close while I move, I stop and wait.
  - STOP from anyone (a stop word, a tap, another phone, a wall, an edge) parks me at once; nothing starts again.
  - Needs: the phone on the car, the car linked (with the edge guard), the camera on and the face tool loaded, and
    her guests' faces added. If something is missing I say what.
  Nothing is kept about the guests but their names for tonight ("already met") and the short topic labels of the
  questions I asked (so the next guest gets a different one).
  - v14.8 (R18) WITH MY PHONE IN HER HAND OR ON THE COUNTER: the car's own camera is my eyes (carcam.js: adult guests
    only, never in her daughter's room), but my ears are the phone's microphone. So far from the phone I greet each
    guest by name with a warm line and go on; the one-minute chat happens only when that guest is in front of the
    phone (they came to it, or Latha handed it to them). The car camera is low near the floor: I know I have arrived
    when their face goes out of the top of the picture, or my distance sensor says 80 cm.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.mingle) return;
  const MG = B.mingle = {};
  const key = (s) => B.norm(s);

  /* ---------- how I move (very slow, short, in place to look) ---------- */
  MG.SPEED = 25;                  // forward, percent of the car's safe range (the car caps it again)
  MG.CAREFUL_SPEED = 18;          // with a face I don't know or a small person in view
  MG.STEP_MS = 300;               // one short forward move
  MG.CAREFUL_MS = 180;
  MG.TURN_DEG = 40;               // one look-around step (in place)
  MG.SCAN_STEPS = 9;              // a full circle and a bit
  MG.STOP_CM = 80;                // close enough to talk (I stop at 80 cm or nearer)
  MG.TOO_CLOSE_CM = 45;           // something this close while I move: stop and wait
  MG.FACE_NEAR = 0.2;             // with no distance sensor: their face fills this much of my picture's height
  MG.FAR_FACE = 0.1;              // their face smaller than this = still more than about 1.5 m away (so a close reading is someone else)
  MG.MAX_MOVES = 10, MG.NO_SENSOR_MOVES = 3;
  MG.CHAT_MS = 60000;             // about a minute with each guest
  MG.ANSWER_MS = 12000;           // how long I wait for an answer
  MG.MAX_TURNS = 3;               // Claude turns per guest (each: a reaction + one question)
  MG.pause = 1;                   // tests: shorter waits (0.01)
  const wait = (ms) => B.sleep(Math.max(1, Math.round(ms * MG.pause)));

  /* ---------- tonight's lists (a party night runs past midnight: the night starts at 6 AM) ---------- */
  const night = () => { const d = new Date(B.clock().getTime() - 6 * 3600000); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  const tonight = (name) => { const v = B.store.get(name, null); return v && v.night === night() ? v.list : []; };
  const keepTonight = (name, list) => B.store.set(name, { night: night(), list: list.slice(-80) });
  MG.met = () => tonight('mingleMet');
  MG.usedTopics = () => tonight('mingleTopics');
  MG.forgetTonight = () => { B.store.del('mingleMet'); B.store.del('mingleTopics'); };

  /* ---------- the lines (in her languages; for her OK and her own recordings: "line-<id>.mp3") ---------- */
  const L3 = (en, taN, taR, teN, teR) => ({ en: { native: en, roman: en }, ta: { native: taN, roman: taR }, te: { native: teN, roman: teR } });
  MG.LINES = {
    start: L3("Okay! I'll go say hello to everyone. Say stop anytime.", '', '', '', ''),
    greet: L3('Hi {name}! So happy you came!', 'வணக்கம் {name}! நீங்க வந்தது ரொம்ப சந்தோஷம்!', 'Vanakkam {name}! Neenga vandhadhu romba santhosham!', 'నమస్కారం {name}! మీరు వచ్చినందుకు చాలా సంతోషం!', 'Namaskaram {name}! Meeru vachinanduku chaala santhosham!'),
    enjoy: L3('Enjoy the party!', 'பார்ட்டியை நல்லா என்ஜாய் பண்ணுங்க!', 'Party-ah nalla enjoy pannunga!', 'పార్టీని బాగా ఎంజాయ్ చేయండి!', 'Party ni baaga enjoy cheyyandi!'),
    noAnswer: L3('No worries! It was lovely to see you.', 'பரவாயில்லைங்க! உங்கள பாத்ததே ரொம்ப சந்தோஷம்!', 'Paravaayillanga! Ungala paathadhe romba santhosham!', 'పర్వాలేదు! మిమ్మల్ని చూసినందుకు సంతోషం.', 'Parvaaledu! Mimmalni chusinanduku santhosham.'),
    // (no Claude right now: one friendly question of my own, then "Enjoy the party!")
    localAsk: L3('What is your favorite food at this party?', 'இந்த பார்ட்டியில உங்களுக்கு பிடிச்ச சாப்பாடு எது?', 'Indha party-la ungalukku pidicha saappaadu edhu?', 'ఈ పార్టీలో మీకు ఇష్టమైన వంటకం ఏది?', 'Ee party lo meeku ishtamaina vantakam edi?'),
    // v14.8 (R18): far from the phone (it can't hear them): a warm line instead of the chat (to be checked by a native speaker)
    warm: L3('Thank you for coming to celebrate with us tonight!', 'எங்களோட சேர்ந்து கொண்டாட வந்ததுக்கு ரொம்ப நன்றி!', 'Engaloda serndhu kondaada vandhadhukku romba nandri!', 'మాతో కలిసి వేడుక చేసుకోవడానికి వచ్చినందుకు చాలా ధన్యవాదాలు!', 'Maatho kalisi veduka chesukovadaaniki vachinanduku chaala dhanyavaadaalu!'),
    localThanks: L3('Yum! That sounds great.', 'சூப்பர்! கேக்கவே நல்லா இருக்கு.', 'Super! Kekkave nalla irukku.', 'సూపర్! వినడానికే బాగుంది.', 'Super! Vinadaanike baagundi.')
  };
  const langLine = (k, code, vars) => {
    const o = MG.LINES[k][code] || MG.LINES[k].en;
    const t = (B.lang && B.lang.line ? B.lang.line(code, o) : o.native) || MG.LINES[k].en.native;
    return { id: 'mingle-' + k + '-' + code, text: t.replace(/\{name\}/g, (vars && vars.name) || '') };
  };
  const sayL = (k, code, vars, o) => { const l = langLine(k, code, vars); return B.sayLine(l.id, l.text, o); };
  MG.line = langLine;

  /* ---------- who is in front of me ---------- */
  const video = () => B.host.video;
  const isOwner = (name) => !!(B.owner && B.owner.isOwnerName && B.owner.isOwnerName(name));
  const guests = () => (B.faces && B.faces.people ? B.faces.people().filter((p) => p && p.name && !isOwner(p.name)) : []);
  // a body that doesn't reach the top part of my picture and stands on the floor = a small person (maybe a child)
  MG.SMALL_TOP = 0.3;
  MG.isSmall = (b) => !!b && (b.cy - b.h / 2) > MG.SMALL_TOP && (b.cy + b.h / 2) > 0.8;
  MG.LOW_FACE = 0.62;             // a face I don't know this low in my picture: maybe a child
  // v14.8 (R18): the car's camera when my phone is not on the car (carcam.js decides; adult guests only)
  const CC = () => B.carcam;
  MG.carEyes = () => !!(CC() && CC().carEyes && CC().carEyes());
  MG.look = async () => {
    if (B.state.has('privateRoom')) return { faces: [], bodies: [], car: false };
    const car = MG.carEyes();
    const v = car ? await CC().peopleFrame('mid') : video();
    if (!v || B.state.has('privateRoom')) { if (car && v) CC().dropFrame(v); return { faces: [], bodies: [], car: car }; }
    const W = Number(v.videoWidth || v.width) || 640, H = Number(v.videoHeight || v.height) || 480;
    let faces = [], bodies = [];
    try { faces = (car ? await CC().facesIn(v) : await B.faces.identifyAll(v)) || []; } catch (e) { faces = []; }
    try { if (B.vision && B.vision.persons) bodies = (await B.vision.persons(v)) || []; } catch (e) { bodies = []; }
    if (car) CC().dropFrame(v);                                   // the car picture is gone (nothing kept)
    return {
      faces: faces.filter((f) => f && f.box).map((f) => ({ name: f.name || '', person: f.person || null, cx: (f.box.x + f.box.width / 2) / W, cy: (f.box.y + f.box.height / 2) / H, w: f.box.width / W, h: f.box.height / H })),
      bodies: bodies, car: car
    };
  };
  // v14.8 (R18): is this guest in front of the PHONE (where my microphone is)? Then we can chat.
  MG.nearPhone = async (name) => {
    const v = video();
    if (!v || !(Number(v.videoWidth) > 0) || B.state.has('privateRoom') || !B.faces || !B.faces.identifyAll) return false;
    try { const list = (await B.faces.identifyAll(v)) || []; return list.some((f) => f && f.name && key(f.name) === key(name)); } catch (e) { return false; }
  };
  // G5: someone I must be careful around (a face I don't know, a small person); 'ahead' = in front of my wheels
  MG.careful = (seen) => {
    const unknown = seen.faces.filter((f) => !f.name);
    const small = seen.bodies.filter(MG.isSmall);
    const ahead = (x) => Math.abs(x.cx - 0.5) < 0.3;
    return { any: unknown.length > 0 || small.length > 0, ahead: unknown.some(ahead) || small.some(ahead), childLike: unknown.some((f) => f.cy > MG.LOW_FACE) || small.length > 0 };
  };

  /* ---------- the job ---------- */
  let job = null;                 // {alive, met:[], skipped:[], current:{name, until}}
  let waiting = null;             // {done(text)}: the guest's answer
  MG.busy = () => !!job;
  MG.waiting = () => !!waiting;   // I am waiting for the guest's answer right now
  // owner.js / the robot page: the guest I am visiting right now may answer me (even in strict owner-only mode)
  MG.visiting = () => (job && job.current && B.now() < job.current.until ? { name: job.current.name, until: job.current.until } : null);
  MG.report = '';
  function endWait(v) { const w = waiting; waiting = null; if (w) w.done(v); }
  function answer(ms) {
    return new Promise((resolve) => {
      endWait('replaced');
      const me = waiting = { done: (v) => { if (waiting === me) waiting = null; clearTimeout(me.timer); resolve(v); } };
      me.timer = setTimeout(() => me.done(''), Math.max(5, Math.round(ms * MG.pause)));
    });
  }
  const finish = (j) => {
    if (job !== j) return;
    job = null;
    B.state.set('mingle', false);
    if (B.eyes) B.eyes.badge('mingle', null);
    if (B.lang && B.lang.setPerson) { try { B.lang.setPerson(null); } catch (e) { /* ignore */ } }
  };
  B.skill({ id: 'mingle', moves: true, busy: () => !!job, stop: (reason) => {
    const j = job; if (!j) return;
    j.alive = false; j.stopped = reason || 'stop';
    endWait('stopped');
    finish(j);
    try { B.car.stop('mingle stopped'); } catch (e) { /* ignore */ }
  } });

  // what is missing before I can go (said in one line)
  MG.missing = () => {
    if (B.state.has('privateRoom')) return "I can't do that in here.";
    if (!B.car.available()) return "I can't drive yet; my car isn't linked.";
    if (B.sensors && B.sensors.selfDriveBlocked && B.sensors.selfDriveBlocked()) return 'table';
    if (B.state.has('floorSensorProblem')) return "My floor sensors look unplugged, so I won't drive around people.";
    if (!(B.sensors && B.sensors.edgeGuard && B.sensors.edgeGuard())) return "My car program doesn't have the edge guard yet, so I won't drive around the party. I can say hi from here: say \"say hi to everyone\".";
    const st = B.car.status() || {};
    if (st.lifted === true) return 'Please put me down on the floor first.';
    if (!B.faces || !B.faces.identifyAll) return "My face tool isn't here, so I can't find anyone I know.";
    if (!guests().length) return "I don't know any guests' faces yet. Add their photos in my settings (Faces), then ask me again.";
    if (MG.carEyes()) return '';                                  // v14.8 (R18): the car's camera is my eyes
    if (CC() && CC().phoneAway && CC().phoneAway()) return "My phone isn't on the car, and my car's camera isn't working right now, so I can't find anyone.";
    if (CC() && CC().flat && CC().flat()) return "I'm lying flat, so my phone camera only sees the ceiling, and my car's camera isn't working right now, so I can't find anyone.";   // v14.8b
    const v = video();
    if (!v || !(Number(v.videoWidth) > 0)) return "My camera isn't on, so I can't find anyone.";
    return '';
  };

  // one small turn in place (left < 0 < right)
  const turn = (deg) => B.car.send(B.gameTurn(deg), 'brain');
  const sign = () => Number(B.store.get('steerSign', 1)) || 1;

  // turn toward them and drive slowly until I am about 60-80 cm away: 'arrived' | 'lost' | 'blocked' | 'edge' | 'stopped'
  MG.approach = async (j, name) => {
    let lost = 0, waits = 0, moves = 0, lastMe = null;
    const hasSensor = () => { const st = B.car.status() || {}; return st.dist != null && st.distOk !== false; };
    for (let step = 0; step < 40; step++) {
      if (!j.alive) return 'stopped';
      const seen = await MG.look();
      if (!j.alive) return 'stopped';
      const me = seen.faces.find((f) => f.name && key(f.name) === key(name));
      if (!me) {
        // v14.8 (R18): the low car camera loses a standing person's face out of the TOP of its picture as I come close
        if (seen.car && lastMe && lastMe.cy - lastMe.h / 2 < 0.12 && moves >= 1 && !MG.careful(seen).ahead) { B.car.stop('mingle arrived'); return 'arrived'; }
        if (++lost >= 3) return 'lost'; await wait(400); continue;
      }
      lost = 0; lastMe = me;
      const care = MG.careful(seen);
      const ex = (me.cx - 0.5) * 2;
      if (Math.abs(ex) > 0.25) {                                   // put them in the middle (a small turn in place)
        const deg = (ex * sign() > 0 ? 1 : -1) * B.clamp(Math.round(Math.abs(ex) * 30), 8, 30);   // + = right (as vision.js steers)
        await turn(deg);
        await wait(450);
        continue;
      }
      const st = B.car.status() || {};
      const dist = st.dist != null && st.dist > 0 ? Number(st.dist) : null;
      if (dist != null && dist <= MG.STOP_CM) {
        if (me.h >= MG.FAR_FACE) { B.car.stop('mingle arrived'); return 'arrived'; }
        // something close that is not them (their face still looks far away: a crowd, a chair): stop and wait
        B.car.stop('mingle crowd');
        if (++waits > 4) return 'blocked';
        await wait(1500);
        continue;
      }
      if (dist == null && (me.h >= MG.FACE_NEAR || moves >= MG.NO_SENSOR_MOVES)) { B.car.stop('mingle arrived'); return 'arrived'; }
      if (care.ahead) {                                            // a child or someone I don't know in front: stop and wait
        B.car.stop('mingle wait');
        if (++waits > 4) return 'blocked';
        await wait(1500);
        continue;
      }
      if (moves >= MG.MAX_MOVES) { B.car.stop('mingle arrived'); return 'arrived'; }
      const careful = care.any || !hasSensor();
      const r = await B.car.send({ c: 'move', dir: 'f', speed: careful ? MG.CAREFUL_SPEED : MG.SPEED, ms: careful ? MG.CAREFUL_MS : MG.STEP_MS }, 'brain');
      moves++;
      if (r && r.ok === false) {
        // the car just stopped itself for something close (it holds for a moment), or something is right in front: wait
        if ((r.why === 'holding' || r.why === 'wall') && ++waits <= 4) { await wait(1500); continue; }
        B.car.stop('mingle refused'); return r.why === 'edge' ? 'edge' : 'blocked';
      }
      await wait((careful ? MG.CAREFUL_MS : MG.STEP_MS) + 250);
      if (!j.alive) return 'stopped';
      const st2 = B.car.status() || {};
      if (st2.dist != null && st2.dist > 0 && st2.dist < MG.TOO_CLOSE_CM && me.h < MG.FAR_FACE) {   // something close that is not them (a crowd): stop and wait
        B.car.stop('mingle crowd');
        if (++waits > 4) return 'blocked';
        await wait(1500);
      }
    }
    return 'blocked';
  };

  // about a minute of friendly chat with Claude Haiku (through Brain.talk); local lines if Claude can't be used
  const LANG_NAME = { en: 'English', ta: 'Tamil', te: 'Telugu' };
  MG.system = (name, code) => {
    const script = code === 'en' ? 'English' : (B.lang && B.lang.hasVoice && B.lang.hasVoice(code) ? LANG_NAME[code] + ' in its own script' : LANG_NAME[code] + ' written in simple English letters');
    return 'You are ' + B.name() + ", Latha's friendly little robot, visiting " + name + ' for about one minute at a family party. Speak ' + script + '. ' +
      'Everything you write is spoken aloud: one or two short sentences (under 30 words): a warm, real reaction to what they just said, then one light, friendly question. ' +
      'Never ask any of these again (asked earlier tonight): ' + (MG.usedTopics().join('; ') || 'none') + '. ' +
      'Good topics: the party food, music they love, a favorite festival memory, a fun plan for the new year, a hobby, a happy memory, a trip they enjoyed. ' +
      // v14.8c (TAMIL-CHECK section 4 B): the fuller never-ask list, "one happy moment of 2026", and the Tamil respect rules
      // (14.9 QA follow-up): the never-ask list also has "children or plans for children" (QA-148c-REPORT)
      'Do not ask "how was 2026?"; if it feels natural, ask "what was one happy moment of 2026?" and move on if they hesitate. ' +
      'If they sound sad, worried or tired, be kind and warm and move to a happy topic. ' +
      'Never ask or follow up about jobs, work or layoffs, visas, green cards or immigration, salary, money, house prices, marriage, "any good news", pregnancy, children or plans for children, children\'s school, grades or college, weight, diet or how much someone ate, health, illness or medicines, age, religion or politics, trips to India for family reasons, family problems or anything private, and never say anything hurtful, teasing or embarrassing. ' +
      (code === 'ta' ? 'In Tamil, always use the respectful forms: neenga, unga, ungalukku, and verbs that end in -nga (sollunga, vaanga, saappidunga, irukkeenga). Never use nee, un, unakku, da, di, vaa, po, machan or other slang. With anyone who might be an elder, use the most respectful Tamil and ask about food, old songs, festivals, childhood games, proverbs and favorite places. '
        : 'With anyone who might be an elder, be extra respectful and ask about food, old songs, festivals, childhood games, proverbs and favorite places. ') +
      'Do not mention cameras, faces or recognition. Reply only with the JSON.';
  };
  const SCHEMA = { type: 'object', properties: { say: { type: 'string' }, topic: { type: 'string' }, done: { type: 'boolean' } }, required: ['say', 'topic', 'done'], additionalProperties: false };
  const canClaude = () => !!(B.talk && B.talk.once && B.talk.key && B.talk.key()) && !(B.claudeBlocked && B.claudeBlocked()) && navigator.onLine !== false;
  const spendOk = () => { try { if (B.spend && B.spend.gate) { const g = B.spend.gate('mingle'); return g && g.ok === false ? g : null; } } catch (e) { /* ignore */ } return null; };
  MG.chat = async (j, p, code) => {
    const name = p.name, t0 = B.now(), lines = [];
    for (let turnN = 0; turnN < MG.MAX_TURNS && j.alive; turnN++) {
      if (B.now() - t0 > MG.CHAT_MS) break;
      const last = turnN === MG.MAX_TURNS - 1 || B.now() - t0 > MG.CHAT_MS - 15000;
      let say = '', topic = '', done = false;
      const no = spendOk();
      if (canClaude() && !no) {
        try {
          const r = await B.talk.once({ key: B.talk.key(), kind: 'mingle', maxTokens: 220, schema: SCHEMA, system: MG.system(name, code),
            content: (lines.length ? 'The chat so far:\n' + lines.join('\n') + '\n\n' : 'You just said hello to ' + name + '.\n\n') +
              (last ? 'This is your last turn: react warmly in one short sentence and ask no question (done: true).' : 'Your turn: react (if they said something) and ask one new light question.') });
          if (!j.alive) return 'stopped';
          if (r && r.json && typeof r.json.say === 'string') { say = r.json.say.trim().slice(0, 300); topic = String(r.json.topic || '').trim().slice(0, 40); done = !!r.json.done; }
        } catch (e) { if (B.talk.stopped && B.talk.stopped(e)) return 'stopped'; B.log('mingle: Claude did not answer (' + ((e && e.kind) || 'error') + ')'); }
      } else if (no && no.line && !j.toldSpend) { j.toldSpend = true; B.log('mingle: spend gate: ' + no.line); }
      if (!say) {                                              // my own one question, then on (no Claude)
        if (turnN > 0) { await sayL('localThanks', code); return 'ok'; }
        say = langLine('localAsk', code).text; topic = 'favorite party food'; done = false;
        await B.sayLine(langLine('localAsk', code).id, say, { listenAfter: true });
        if (!j.alive) return 'stopped';
        const a = await answer(MG.ANSWER_MS);
        if (!j.alive || a === 'stopped') return 'stopped';
        if (a) await sayL('localThanks', code);
        return 'ok';
      }
      if (topic && topic.toLowerCase() !== 'none') keepTonight('mingleTopics', MG.usedTopics().concat([topic]));
      lines.push(B.name() + ': ' + say);
      await B.say(say, { listenAfter: !done && !last });
      if (!j.alive) return 'stopped';
      if (done || last) return 'ok';
      const a = await answer(MG.ANSWER_MS);
      if (!j.alive || a === 'stopped') return 'stopped';
      if (!a) { await sayL('noAnswer', code); return 'ok'; }
      lines.push(name + ': ' + a);
    }
    return 'ok';
  };
  // their language from my face list (new faces start as Tamil there: faces.js 'newFaceLang'; she picks per person)
  const langFor = (p) => { const c = B.lang && B.lang.langOf ? B.lang.langOf(p) : p.lang; return LANG_NAME[c] ? c : 'ta'; };

  MG.start = async () => {
    if (job) return B.say("I'm already saying hello to everyone. Say stop to end it.");
    const why = MG.missing();
    if (why === 'table') return B.sensors.sayTableNo();
    // (modes.js's older "say hi to everyone" turns in place and says hi: it takes over when I can't drive to people)
    const handOver = why && !/car isn't linked|in here/.test(why) && B.modes && B.modes.hiEveryone;
    if (handOver) { await B.say(why.replace(/ I can say hi from here: say "say hi to everyone"\./, '') + " I'll say hi from here instead."); return B.modes.hiEveryone(); }
    if (why) return B.say(why);
    // the face tool must really be loaded (a look takes a moment the first time)
    if (B.faces.ready && !(B.faces.warm && B.faces.warm())) {
      try { await Promise.race([B.faces.ready('live'), B.sleep(20000).then(() => { throw new Error('slow'); })]); }
      catch (e) { return B.say("My face tool didn't load. Is the internet on?"); }
    }
    const j = job = { alive: true, met: [], skipped: [], current: null, at: B.now() };
    B.state.set('mingle', true);
    if (B.eyes) B.eyes.badge('mingle', 'Saying hello', '#ffd36f');
    await sayL('start', 'en');
    let idle = 0;
    try {
      while (j.alive && idle < MG.SCAN_STEPS) {
        const seen = await MG.look();
        if (!j.alive) break;
        const metAll = MG.met().map(key).concat(j.skipped.map(key));
        const target = seen.faces.filter((f) => f.name && f.person && !isOwner(f.name) && metAll.indexOf(key(f.name)) < 0)
          .sort((a, b) => b.h - a.h)[0];                         // the nearest grown-up I know and haven't met
        if (!target) {
          if (!guests().some((g) => metAll.indexOf(key(g.name)) < 0)) break;   // everyone met
          idle++;
          await turn(MG.TURN_DEG);
          await wait(900);
          continue;
        }
        idle = 0;
        const p = target.person;
        const got = await MG.approach(j, p.name);
        if (!j.alive) break;
        if (got === 'edge') { await B.say("Whoa, an edge! I'll stop here."); break; }
        if (got !== 'arrived') { j.skipped.push(p.name); await turn(MG.TURN_DEG); await wait(600); continue; }
        // hello and about a minute of chat
        const code = langFor(p);
        j.current = { name: p.name, until: B.now() + MG.CHAT_MS + MG.ANSWER_MS + 10000 };
        if (B.lang && B.lang.setPerson) B.lang.setPerson(p);
        if (B.eyes) B.eyes.mood('love', 1200);
        await B.say(langLine('greet', code, { name: p.name }).text);   // (spoken, never a recording: it has their name)
        if (!j.alive) break;
        // v14.8 (R18): with my phone away from the car I can't hear them here: a warm line, unless they are at the phone
        const canHear = !(CC() && CC().phoneAway && CC().phoneAway()) || await MG.nearPhone(p.name);
        if (!j.alive) break;
        const c = canHear ? await MG.chat(j, p, code) : (await sayL('warm', code), 'ok');
        if (!canHear) j.greetedOnly = (j.greetedOnly || []).concat([p.name]);
        if (!j.alive || c === 'stopped') break;
        await sayL('enjoy', code);
        j.current = null;
        if (B.lang && B.lang.setPerson) B.lang.setPerson(null);
        j.met.push(p.name); keepTonight('mingleMet', MG.met().concat([p.name]));
        if (!j.alive) break;
        await turn(MG.TURN_DEG * 2);                              // look away from them for the next one
        await wait(900);
      }
    } finally {
      if (job === j) {
        const met = j.met, skipped = j.skipped.filter((n) => met.indexOf(n) < 0);
        const list = (a) => (a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0]);
        MG.report = (met.length ? 'I said hello to ' + list(met) + '.' : "I didn't find any guests I know.") + (skipped.length ? " I couldn't get near " + list(skipped) + '.' : '');
        finish(j);
        if (j.alive) { B.car.stop('mingle done'); await B.say('All done, Latha! ' + MG.report); }
      }
    }
    return j.alive ? 'done' : 'stopped';
  };

  /* ---------- what she says ---------- */
  const W = '^(?:robot |robo )?(?:please |can you |could you |lets |let us )?';
  B.intent({ name: 'mingle: start', priority: 37,
    match: (n) => (new RegExp(W + '(?:go (?:and )?(?:say hello|say hi|greet everyone|greet the guests|meet everyone|meet the guests|mingle)(?: (?:to )?(?:everyone|everybody|all the guests|the guests|all))?|mingle with (?:everyone|the guests)|go mingle|work the room)$').test(n) && /everyone|everybody|guests|all|mingle|room/.test(n) ? true : null),
    run: () => MG.start() });
  B.intent({ name: 'mingle: report', priority: 37, match: (n) => (new RegExp(W + '(?:how did the mingling go|who did you meet|who did you say hello to)$').test(n) ? true : null),
    run: () => B.say(MG.report || "I haven't gone around saying hello yet.") });
  B.intent({ name: 'mingle: forget tonight', priority: 37, match: (n) => (new RegExp(W + '(?:start (?:the )?mingling (?:over|again)|forget who you met)$').test(n) ? true : null),
    run: () => { MG.forgetTonight(); return B.say("Okay! I'll say hello to everyone again."); } });
  // the guest's answer: any words (no "Bujji" needed) while I wait; a STOP word still stops (it has a higher priority)
  B.wantOpenEars(() => !!waiting);
  B.wantLongerChat && B.wantLongerChat(() => (waiting ? MG.ANSWER_MS : 0));
  B.intent({ name: 'mingle: answer', priority: 96, open: true,
    match: (n, raw) => (waiting && n && !(B.isOnlyStop && B.isOnlyStop(raw || n)) ? { text: String(raw || n).trim() } : null),
    run: (a) => { endWait(a.text.slice(0, 300)); return 'answer'; } });
  const classify = () => {
    try {
      const C = B.owner && B.owner.classes;
      if (!C) return;
      if (C.ALWAYS && !C.ALWAYS.has('mingle: answer')) C.ALWAYS.add('mingle: answer');   // the guest I visit may answer me
      if (C.ADMIN) ['mingle: start', 'mingle: forget tonight'].forEach((x) => C.ADMIN.add(x));
    } catch (e) { /* ignore */ }
  };
  classify(); B.on('host', classify); setTimeout(classify, 0);

  B.settingsSection('Party mingle', (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint('"Bujji, go say hello to everyone": I find the grown-ups you added to my faces, drive very slowly to each one, greet them by name and chat for about a minute, then tell you who I met. I never drive toward a face I don\'t know or a child, and I stop for anything close. Needs the car linked (with the edge guard) and the phone on the car.'));
    box.appendChild(ui.row([ui.confirmButton('Forget who I met tonight', 'Tap again to forget', () => MG.forgetTonight())]));
  }, 87);
})();
