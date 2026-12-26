/*
  Max: PARTY NIGHT (v14.10). Everything here is behind her "party mode" (modes.js). Her words: "no need to say that this
  is Latha's robot. It can just say Latha built me and I can do so and so stuff, and greet people, hi to everybody. No
  need to recognize by their names... keep it the way it answers questions, like whoever asks questions... for the
  party night, the worst case could be 1,000 questions."
  - THE PARTY NIGHT starts when party mode goes on (saying "Max, party mode" again starts a new one) and ends when party
    mode goes off, or after 12 hours, or at 6 AM, whichever comes first (then only she can ask again).
  - ANYONE MAY ASK (her switch partyAnyone, on): the owner gate lets everyone's questions through (owner.js partyOpen,
    like friends mode). Moving the car, her settings and modes, money and the midnight countdown's switches stay hers
    (the gate's DRIVE and ADMIN classes; "mode" joins ADMIN here). STOP from anyone always works. "Max, stop answering
    guests" (hers) and only she can ask again; "answer the guests again" opens it again.
  - GREETINGS WITHOUT NAMES (her switch partyGreet, on): no face recognition greetings and no "What's your name?" while
    the party night is on (the page's own greetings and faces.js step aside). I look for faces with face DETECTION only
    (no recognition, no names, nothing kept) about every 2.5 s, and greet a NEW arrival (more faces than in the last
    3 minutes, or faces after looks that saw nobody for 3 minutes) with a warm group hello, at most once in 45 s. Tamil and Telugu hellos too,
    all respectful. Lying flat (the camera sees the ceiling) I can't see people: nothing to greet.
  - WHO I AM: "Who are you?" / "Who made you?" at the party: "I'm Max! Latha built me! I can answer your questions, tell
    jokes, play games, and count down to midnight." Never "Latha's robot" in what I start myself (greetings, taps, the
    instructions for Claude).
  - "HOW LATHA BUILT IT" (any time, not only at the party): a curated, TRUE knowledge pack (PN.KNOW) with 3 levels: a
    short friendly answer first, "tell me more" for techies, "simpler" for kids. Always crediting Latha. No Claude call.
    At the party the same facts go to Claude (with strict privacy rules), so follow-up questions stay true.
  - THE PARTY BUDGET (her pick, partyBudget, default $6: about 1,000+ questions with room for 40 hard questions and 100
    web searches; the estimate is in the v14.10 changelog): I count what the party night spends (spend.js events). At
    about 80% and at 100%: a short line on my face, and ONE quiet spoken line only when SHE talks to me (her fresh face).
    No pop-ups, no phone notifications. Over 100%: I keep answering everyone, with short answers (no big brain, no web
    search) until she says "Max, stop answering guests". During the party night her daily dollar limit, the hourly
    "too much" pause and the page's answers-per-day count do not block anyone: the party budget is the limit. Hard
    questions (the big brain) stop at 40 or at 100% and get a normal short answer instead; web searches stop at 100 or at
    100%. A safety ceiling at 3 times the budget (thousands of questions: a stuck loop, not a party) pauses guests'
    questions WITH a spoken line, until she says "Max, keep going".
  - AWAKE ALL NIGHT (her switch partyAwake, on): I don't fall asleep during the party night (the page asks
    Brain.awakeHold), and I ask Safari to keep the screen on (Screen Wake Lock, where it works). Settings reminds her:
    iPhone Auto-Lock: Never, plugged in, standing up facing the room.
  Lines with ids: party-greet-*, party-who-1, party-tap-*, party-budget-80/100, party-ceiling-1, party-know-*.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.partynight) return;
  const PN = B.partynight = {};
  const sayL = (id, text, opts) => (B.sayLine ? B.sayLine(id, text, opts) : B.say(text, opts));
  const me = () => (B.name ? B.name() : 'Max');
  const fill = (t) => String(t).replace(/\{me\}/g, me());

  /* ---------- the party night ---------- */
  PN.OPEN_HOURS = 12;
  PN.END_HOUR = 6;
  const KEY = 'partyNight';
  let pn = B.store.get(KEY, null);
  if (pn && typeof pn !== 'object') pn = null;
  const save = () => B.store.set(KEY, pn);
  const nowMs = () => B.clock().getTime();
  const partyMode = () => !!(B.modes && B.modes.mode && B.modes.mode() === 'party');
  // why a party night that began at `start` is over by `now` ('' = not over)
  PN.over = (start, now) => {
    if (now - start > PN.OPEN_HOURS * 3600000) return '12 hours';
    const end = new Date(start); end.setHours(PN.END_HOUR, 0, 0, 0);
    if (end.getTime() <= start) end.setDate(end.getDate() + 1);
    return now >= end.getTime() ? '6 AM' : '';
  };
  const fresh = (start) => ({ start: start, cost: 0, calls: 0, answers: 0, deep: 0, searches: 0, n80: false, n100: false, said80: false, said100: false, stopped: false, ceilLift: 0, ended: '', noHello: false });
  PN.night = () => partyMode() && !!pn && !pn.ended && !PN.over(pn.start, nowMs());
  PN.open = () => PN.night() && B.setting('partyAnyone', true) !== false && !pn.stopped;
  PN.info = () => (pn ? Object.assign({ on: PN.night(), open: PN.open(), budget: PN.budget(), pct: Math.round(PN.pct() * 100) }, pn) : { on: false });
  PN.begin = () => {
    pn = fresh(nowMs()); save();
    B.log('party night: begins (anyone may ask: ' + (B.setting('partyAnyone', true) !== false) + ', budget $' + PN.budget() + ')');
    show(); B.emit('party-night', { on: true });
    if (B.owner && B.owner.badge) B.owner.badge();
  };
  PN.finish = (why) => {
    if (!pn || pn.ended) return;
    pn.ended = why || 'over'; save();
    B.log('party night: over (' + pn.ended + '), $' + pn.cost.toFixed(3) + ' for ' + pn.answers + ' answers');
    releaseLock(); show(); B.emit('party-night', { on: false });
    if (B.owner && B.owner.badge) B.owner.badge();
  };
  // party mode on (again) = a new party night; off = over
  if (B.modes && B.modes.set) {
    const set0 = B.modes.set;
    B.modes.set = (m) => {
      const was = B.modes.mode();
      set0(m);
      // v14.10 (QA-1410 MUST FIX 3): the page re-applies the saved mode on every load, so a party night that is over
      // starts again only when party mode really changes, or when she SAYS "party mode" again (her words, just now)
      const said = !!(B.lastIntent && B.lastIntent.name === 'mode' && B.now() - B.lastIntent.at < 3000);
      if (m === 'party' && (was !== 'party' || (said && !PN.night()))) PN.begin();
      else if (m !== 'party' && was === 'party') PN.finish('party mode off');
    };
  }
  if (partyMode() && !pn) pn = fresh(nowMs());              // (party mode was already on when this version loaded)
  // checked every few seconds: the window ends by itself
  const watch = () => { if (pn && !pn.ended && pn.start && PN.over(pn.start, nowMs()) && partyMode()) PN.finish(PN.over(pn.start, nowMs())); };

  /* ---------- the party budget ---------- */
  PN.DEFAULT_BUDGET = 6;          // dollars per party night (about 1,000+ questions with room for hard questions and searches)
  PN.DEEP_CAP = 40;               // big-brain (Opus) answers per party night
  PN.SEARCH_CAP = 100;            // web searches per party night
  PN.CEILING_X = 3;               // the safety ceiling: 3 times the budget
  PN.SHORT_TOKENS = 350;          // over budget: short answers
  PN.budget = () => Math.max(1, Number(B.setting('partyBudget', PN.DEFAULT_BUDGET)) || PN.DEFAULT_BUDGET);
  PN.used = () => (pn ? pn.cost : 0);
  PN.pct = () => PN.used() / PN.budget();
  PN.overBudget = () => PN.night() && PN.pct() >= 1;
  PN.deepOk = () => !PN.night() || (pn.deep < PN.DEEP_CAP && !PN.overBudget());
  PN.noSearch = () => PN.night() && (pn.searches >= PN.SEARCH_CAP || PN.overBudget());
  PN.tokenCap = () => (PN.overBudget() ? PN.SHORT_TOKENS : 0);
  PN.atCeiling = () => PN.night() && PN.used() >= PN.budget() * (PN.CEILING_X + (pn.ceilLift || 0));
  B.on('spend', (r) => {
    if (!r || !PN.night()) return;
    pn.cost += Number(r.dollars) || 0; pn.calls += 1; pn.searches += Number(r.searches) || 0;
    if (r.kind === 'deep') pn.deep += 1;
    save(); checkBudget();
  });
  if (B.spend && B.spend.answer) { const a0 = B.spend.answer; B.spend.answer = () => { a0(); if (PN.night()) { pn.answers += 1; save(); } }; }
  const money = (v) => (B.spend && B.spend.money ? B.spend.money(v) : '$' + Number(v).toFixed(2));
  // '80' | '100': the quiet spoken line waits for HER (after a reload too: it comes from the saved night)
  let spokenDue = pn && !pn.ended ? (pn.n100 ? (pn.said100 ? '' : '100') : (pn.n80 && !pn.said80 ? '80' : '')) : '';
  function checkBudget() {
    if (!PN.night()) return;
    const p = PN.pct();
    if (p >= 1 && !pn.n100) { pn.n100 = true; pn.n80 = true; spokenDue = '100'; save(); B.log('party night: 100% of the party budget'); }
    else if (p >= 0.8 && !pn.n80) { pn.n80 = true; spokenDue = '80'; save(); B.log('party night: 80% of the party budget'); }
    show();
  }
  PN.LINES = {
    b80: "Just so you know, the party has used about 80 percent of tonight's question budget. Everything still works.",
    b100: "The party has used all of tonight's question budget. I'll keep answering everyone with short answers. To stop guest questions, say: Max, stop answering guests.",
    ceiling: "I've answered a giant number of questions tonight, so my thinking brain is taking a rest. Ask Latha! She can say: Max, keep going."
  };
  // the spend watch: during the party night the party budget is the limit (her daily limit and the hourly pause wait)
  if (B.spend && B.spend.gate) {
    const g0 = B.spend.gate;
    B.spend.gate = (kind) => {
      if (!PN.night()) return g0(kind);
      if (kind === 'warm') return { ok: true };
      if (PN.atCeiling() && !herNow()) { show(); return { ok: false, why: 'party ceiling', line: PN.LINES.ceiling }; }   // (her own questions still go)
      if (kind === 'deep' && !PN.deepOk()) return { ok: false, why: 'party deep', line: "That one needs my big brain, and it's resting for the party. Ask me in a simpler way, and I'll give you a short answer!" };
      return { ok: true };
    };
  }
  // the big brain: over its party cap (or the budget), hard questions get a normal short answer instead
  if (B.deep && B.deep.enabled) {
    const e0 = B.deep.enabled;
    B.deep.enabled = () => e0() && PN.deepOk();
  }
  // her words in the party night are heard: the quiet budget line waits for HER (her fresh face), at a quiet moment
  let herTalkAt = -1e12;
  const herNow = () => !!(B.owner && B.owner.present && B.owner.present(true));   // (her face in front, not only somewhere in view: QA-1410 SHOULD 1)
  B.on('heard', (h) => { if (h && !h.interim && herNow()) herTalkAt = B.now(); });
  PN.spokenDue = () => spokenDue;
  PN.budgetTick = () => {
    if (!spokenDue || !PN.night()) return '';
    if (B.now() - herTalkAt > 120000 || !herNow()) return '';
    const st = B.hostState();
    if (!st || st.mode !== 'awake' || st.speaking || st.thinking || st.settingsOpen || (B.busy && B.busy())) return '';
    const which = spokenDue; spokenDue = '';
    if (which === '100') pn.said100 = true; else pn.said80 = true;
    save();
    sayL(which === '100' ? 'party-budget-100' : 'party-budget-80', which === '100' ? PN.LINES.b100 : PN.LINES.b80);   // (normal voice, never loud)
    return which;
  };

  /* ---------- a short line on my face (no pop-ups) ---------- */
  function show() {
    if (!B.eyes || !B.eyes.badge) return;
    if (!PN.night()) { B.eyes.badge('partynight', null); return; }
    if (PN.atCeiling()) { B.eyes.badge('partynight', 'Party questions resting (ask Latha)', '#ff9b9b'); return; }
    if (pn.n100) { B.eyes.badge('partynight', 'Party budget used up: short answers', '#ffb36f'); return; }
    if (pn.n80) { B.eyes.badge('partynight', 'Party budget: 80% used', '#ffd36f'); return; }
    B.eyes.badge('partynight', PN.open() ? 'Party: anyone may ask' : 'Party: only Latha asks', '#ff9be0');
  }
  PN.show = show;

  /* ---------- greetings without names ---------- */
  PN.GREET_GAP_MS = 45000;        // at most one greeting in 45 s
  PN.LOOK_MS = 2500;              // a look for faces (detection only)
  PN.RECENT_MS = 180000;         // a new arrival = more faces than any look in the last 3 minutes (QA-1410 SHOULD 5)
  PN.ABSENT_MS = 180000;          // looks that saw nobody for 3 minutes, then a face: a new arrival (QA-1410 re-check: 20 s re-greeted people who only looked away)
  PN.greetOn = () => PN.night() && B.setting('partyGreet', true) !== false && !pn.noHello;
  // face DETECTION only: how many faces, nothing else (no landmarks, no descriptors, no names, nothing kept)
  let fapi = null;
  PN.countFaces = async (video) => {
    if (!fapi) fapi = B.faces && B.faces.ready ? await B.faces.ready('live') : await B.libs.faceapi();   // (one shared loader with faces.js: her own face check loads the same tool)
    if (!fapi.nets.tinyFaceDetector.isLoaded) await fapi.nets.tinyFaceDetector.loadFromUri(B.libs.FACEAPI.models);
    const dets = await fapi.detectAllFaces(video, new fapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }));
    return dets.filter((d) => Math.min(d.box.width, d.box.height) >= 36).length;
  };
  let hist = [], lastGreet = -1e12, arrivalAt = 0, emptyFrom = 0, emptyTo = 0, looking = false, lookAt = 0, greetN = 0, toolFailAt = -1e12;
  // one look: is this a new arrival? (more faces than in the last minute, or faces after a while with nobody)
  PN.arrival = (count, t) => {
    const last = hist[hist.length - 1];
    hist = hist.filter((h) => t - h.t <= PN.RECENT_MS);
    if (!hist.length && last) hist.push(last);               // (no look for a minute, say a long chat: the last look still counts)
    const recentMax = hist.reduce((m, h) => Math.max(m, h.n), 0);
    const back = emptyTo - emptyFrom >= PN.ABSENT_MS;         // only looks that SAW nobody count (not a pause in looking)
    const isNew = count > 0 && (count > recentMax || back);
    hist.push({ t: t, n: count });
    if (count > 0) { emptyFrom = 0; emptyTo = 0; } else { if (!emptyFrom) emptyFrom = t; emptyTo = t; }
    if (isNew) arrivalAt = t;
    return isNew;
  };
  const nyTime = () => { const d = B.clock(); return (d.getMonth() === 11 && d.getDate() >= 26) || (d.getMonth() === 0 && d.getDate() <= 6); };
  PN.GREET = [
    'Hi everybody! {ny}Welcome to the party! I\'m {me}. Say {me}, then ask me anything!',
    'Hello, hello! So happy you\'re here! I\'m {me}, the party robot. Ask me a question!',
    'Hi there, friends! {ny}I\'m {me}. Want a joke? Just say: {me}, tell me a joke!',
    'Welcome, everyone! I\'m {me}. I can answer questions, tell jokes and play games. Just say {me}!'
  ];
  PN.GREET_TA = { native: 'வணக்கம்! வாங்க, வாங்க!', roman: 'Vanakkam! Vaanga, vaanga!', ny: { native: 'புத்தாண்டு வாழ்த்துக்கள்!', roman: 'Puthaandu vaazhthukkal!' } };
  PN.GREET_TE = { native: 'నమస్కారం! రండి, రండి!', roman: 'Namaskaram! Randi, randi!', ny: { native: 'నూతన సంవత్సర శుభాకాంక్షలు!', roman: 'Nutana samvatsara shubhakankshalu!' } };
  PN.greetLine = () => {
    greetN += 1;
    const L = B.lang, ny = nyTime();
    if (greetN % 3 === 0) {                                  // every third hello in Tamil or Telugu (respectful words), then English
      const lang = greetN % 6 === 0 ? 'te' : 'ta', o = lang === 'te' ? PN.GREET_TE : PN.GREET_TA;
      const say = (x) => (L && L.line ? L.line(lang, x) : x.roman);
      return { id: 'party-greet-' + lang, text: say(o) + (ny ? ' ' + say(o.ny) : '') + ' ' + fill("I'm {me}! Ask me anything!") };
    }
    const t = B.vary('party-greet', PN.GREET).replace('{ny}', ny ? 'Happy New Year! ' : '');
    return { id: '', text: fill(t) };
  };
  PN.greet = () => {
    const l = PN.greetLine();
    lastGreet = B.now(); arrivalAt = 0;
    if (B.eyes && B.eyes.mood) B.eyes.mood('love', 1300);
    B.emit('party-greeted', {});
    sayL(l.id, l.text);   // (v14.10 QA-1410 MUST FIX 4: no open ears after a hello: people still say "Max" first)
    return l.text;
  };
  PN.greetTick = async () => {
    if (!PN.greetOn() || (looking && B.now() - lookAt < 15000)) return '';   // (one look at a time; a look stuck over 15 s is given up)
    if (B.now() - toolFailAt < 60000) return '';             // (the face tool didn't load: try again in a minute, not every 2.5 s)
    if (B.state.has('privateRoom') || (B.carcam && B.carcam.flat && B.carcam.flat())) return '';   // (flat: the camera sees the ceiling)
    const st = B.hostState();
    if (!st || st.mode === 'start' || st.speaking || st.thinking || st.settingsOpen) return '';
    const v = B.host.video;
    if (!v || !(Number(v.videoWidth) > 0)) return '';
    looking = true; lookAt = B.now();
    let n = 0;
    try { n = await PN.countFaces(v); } catch (e) { looking = false; toolFailAt = B.now(); B.log('party greeting: no face look (' + (e && e.message) + ')'); return 'no tool'; }
    looking = false;
    const t = B.now();
    PN.arrival(n, t);
    if (!n || !arrivalAt || t - arrivalAt > 60000) { if (arrivalAt && t - arrivalAt > 60000) arrivalAt = 0; return ''; }
    if (t - lastGreet < PN.GREET_GAP_MS) return 'wait';      // (the new arrival waits for the next greeting, up to a minute)
    const st2 = B.hostState();
    if (st2.speaking || st2.thinking || st2.chat || (B.busy && B.busy())) return 'busy';
    const q = B.quiet.allows('greeting', { party: true });
    if (q.how === 'drop' || q.how === 'wait') return 'quiet';
    PN.greet();
    return 'greeted';
  };
  // the page's own greetings (and faces.js's greetings by name, "What's your name?") step aside in the party night
  if (B.quiet && B.quiet.allows) {
    const q0 = B.quiet.allows;
    B.quiet.allows = (kind, opts) => {
      if (kind === 'greeting' && PN.night()) {
        if (!(opts && opts.party)) return { how: 'drop', why: 'party greeter' };
        const r = q0(kind, opts);
        return r.why === 'night' ? { how: 'speak', why: '' } : r;   // a party goes past 10 PM: the night hours don't stop the hello
      }
      return q0(kind, opts);
    };
  }
  if (B.faces && B.faces.onSomeone) { const o0 = B.faces.onSomeone; B.faces.onSomeone = (v) => (PN.night() ? Promise.resolve(true) : o0(v)); }
  if (B.fun && B.fun.tryCallback) { const c0 = B.fun.tryCallback; B.fun.tryCallback = (name) => (PN.night() ? false : c0(name)); }   // (no "{name}, did you enjoy the food?" at the party)
  if (B.mingle && B.mingle.start) {
    const m0 = B.mingle.start;
    B.mingle.start = (...a) => (PN.night() ? sayL('party-nomingle-1', "At the party I say hi to everybody together, without names. Put me where I can see the room!") : m0(...a));
  }
  // a tap on my face (the page asks this first; '' = its own tap lines)
  PN.TAPS = ['Hee hee, that tickles! I\'m {me}. Ask me anything!', 'Hi! I\'m {me}, the party robot!', 'Boop! Say {me}, then ask me a question!', 'Hello! Want a joke? Just ask!'];
  PN.tapLine = () => (PN.night() ? fill(B.vary('party-tap', PN.TAPS)) : '');

  /* ---------- who I am (party night) ---------- */
  PN.WHO = "I'm {me}! Latha built me! I can answer your questions, tell jokes, play games, and count down to midnight. Just say {me}, then ask!";
  B.intent({ name: 'party: who are you', priority: 34,
    match: (n) => (PN.night() && /^(?:hey |hi |hello )?(?:who are you|what is your name|whats your name|what are you|what are you called|tell (?:me|us) about yourself|introduce yourself|who made you|who built you|who created you|who programmed you|who invented you|whose robot are you|who do you belong to|what can you do|what do you do)(?: robot| please)?$/.test(n) ? true : null),
    run: () => { if (B.eyes && B.eyes.mood) B.eyes.mood('proud', 1400); return sayL('party-who-1', fill(PN.WHO)); } });

  /* ---------- "how Latha built it": the curated knowledge pack (TRUE facts only; always crediting Latha) ---------- */
  // Privacy (strict): never keys, passwords, codes, web or relay addresses, IP addresses, account names, family or guest
  // names other than Latha, her workplace, or how any lock, password or security check works. Kid-friendly words.
  PN.KNOW = {
    playfeast: {
      kid: 'Playfeast is Latha\'s party game app! The TV is the game board, and everyone plays on their phones.',
      short: 'Latha built Playfeast, her party games app. The TV shows the game, and guests join on their phones with a code. HTML builds each screen, CSS makes it shiny and colorful, and JavaScript runs the game.',
      more: 'Here is the techie version. Playfeast is a web app: HTML is the structure of each screen, CSS is the look, like the colors, the glossy buttons and the layout, and JavaScript is the game logic and the moves. It is hosted on Cloudflare Pages. The TV is the game board, and phones join with a code. A small relay server, a Cloudflare Worker, passes messages between the TV and the phones in real time, over WebSockets. Latha can tell you more!'
    },
    web: {
      kid: 'HTML is the bones of a web page, CSS is its clothes, and JavaScript makes it move! Latha used all three.',
      short: 'HTML builds the structure of each screen, like the bones. CSS is the look: the colors, the glossy buttons and the layout. JavaScript is the brains: it runs the game logic and the moves. Latha used all three for Playfeast, and for me too!',
      more: 'In Playfeast, HTML lays out each screen, CSS styles it, and JavaScript runs the game: the rules, the scores and the moves, and the messages between the TV and the phones. I am built the same way: I am a web app on an iPhone, made with HTML, CSS and JavaScript. Latha can tell you more!'
    },
    ssh: {
      kid: 'SSH is like a secret, safe tunnel for talking to another computer far away! Latha uses it.',
      short: 'SSH means Secure Shell. It lets you control another computer over the internet by typing commands, and everything is encrypted, so nobody can snoop. Latha uses it to control a powerful computer that makes pictures and videos.',
      more: 'A bit more: with SSH you type commands on your own computer, and they run on the other computer, like a keyboard that reaches far away. The whole conversation is scrambled with encryption, so nobody in between can read it or change it. That is why Latha uses it to run the big picture and video jobs on a powerful computer. Latha can tell you more!'
    },
    car: {
      kid: 'My car is a little robot car kit, and its brain is a tiny computer board! Latha can tell you more!',
      short: 'My car is an ELEGOO smart robot car kit. Its brain is an Arduino UNO board, programmed in C plus plus. A small ESP32-S3 camera board, also programmed in C plus plus, joins the Wi-Fi so my car and I can talk. Latha can tell you more!',
      more: 'The techie version: the Arduino UNO runs a C plus plus program, the Arduino kind, that drives the motors and reads the sensors. The ESP32-S3 camera board, also programmed in C plus plus, joins the Wi-Fi and talks to me through a relay, a Cloudflare Worker, so my phone and my car can send messages to each other. Latha can tell you more!'
    },
    agents: {
      kid: 'Latha had a whole team of AI helpers, and she was the boss of all of them!',
      short: 'Latha directs Claude, Anthropic\'s AI, through Claude Code, like her own team: builders, game experts, testers, security checkers, even a movie director and a sound designer. More than 350 AI helper agents have worked across her projects: Playfeast, me, and her movie!',
      more: 'Here is how it works: Latha plans the work and gives each AI helper a job, like building a game, testing it, or checking that it is safe. Every change is checked by an independent tester before it goes live. More than 350 AI helper agents have worked on Playfeast, on me and on her movie, and Latha directed all of them. Latha can tell you more!'
    },
    max: {
      kid: 'Latha built me! My brain is an AI called Claude, and my face is an iPhone!',
      short: 'Latha built me! I am a web app on an iPhone, made with HTML, CSS and JavaScript. My brain is Claude: a fast model called Haiku for everyday answers, a bigger one called Opus for hard questions, and web search for fresh facts.',
      more: 'The techie version: I listen with the phone\'s speech recognition, I talk with the phone\'s voice, and I see with its camera. Each question goes to Claude, Anthropic\'s AI: Haiku answers most of them fast, and Opus takes the really hard ones. For fresh facts, like today\'s news, I can search the web. My car is an ELEGOO robot car with an Arduino board, programmed in C plus plus. Latha can tell you more!'
    },
    all: {
      kid: 'Latha built all of it, with a team of AI helpers!',
      short: 'Latha built Playfeast, me, and even a movie! She plans everything and directs Claude, Anthropic\'s AI, as her team of helpers: builders, testers and more. Ask me about HTML, JavaScript, SSH, my car or my brain!',
      more: 'Latha is the director. More than 350 AI helper agents have worked on her projects, and every change is checked by an independent tester before it goes live. Playfeast is made with HTML, CSS and JavaScript on Cloudflare Pages; I am a web app on an iPhone with Claude as my brain; my car runs C plus plus on an Arduino board. Latha can tell you more!'
    }
  };
  const ASK = '(?:what|whats|why|how|explain|tell|describe|mean|means|meaning|for|who|which|is|are|does|do|did)';
  PN.topicOf = (n) => {
    const has = (re) => re.test(n);
    const asks = new RegExp('\\b' + ASK + '\\b').test(n);
    if (/^(?:how did (?:latha|she|you) (?:build|make|create|do) (?:all )?(?:this|these|everything|it|all these things|all of this|all of these))\b/.test(n)) return 'all';
    if (has(/\b(?:ssh|s s h|secure shell)\b/) && asks) return 'ssh';
    // (v14.10 QA-1410 SHOULD 7: only with "AI" or Claude, so "how many helpers does Santa have" is not mine)
    if (has(/\b(?:how many|how much)\b.*\b(?:ai|claude) (?:agents?|helpers?|assistants?)\b/) || has(/\b(?:ai agents?|ai helpers?|claude code)\b/) && asks || has(/\b(?:did|does) (?:ai|an ai|claude) (?:build|make|write|help)\b/)) return 'agents';
    if (has(/\b(?:arduino|esp32|esp 32|esp32 s3)\b/) && asks) return 'car';
    // (only MY car: "your car", "the robot car"; "the car" only with programming words; "how does a car work" is not mine)
    if (has(/\b(?:your|max s|maxs|robot|robots|the robot s) (?:car|wheels)\b.*\b(?:programmed|program|code|coded|written|language|made of|built|work|works)\b/) && asks) return 'car';
    if (has(/\bthe car\b.*\b(?:programmed|program|coded|written in|code in|language)\b/) && asks) return 'car';
    if (has(/\bhow (?:are|were) you (?:built|made|programmed|created|designed|coded)\b|\bhow (?:is|was) (?:max|bujji) (?:built|made|programmed)\b|\b(?:what|who) (?:powers|runs) (?:you|your brain|max)\b|\bhow does your brain work\b|\bwhat (?:is|s) your brain\b|\bwhat ai (?:are you|do you use|is your brain)\b|\bare you (?:chat ?gpt|claude|an ai)\b|\bhow (?:is|does) (?:max|maxs|max s) brain\b|\bwhat language are you (?:written|programmed|made) in\b|\bhow (?:is|was) your brain (?:powered|made|built)\b/)) return 'max';
    if (has(/\b(?:html|css|javascript|java script)\b/) && asks) return 'web';
    if (has(/\b(?:play ?feast|play fest)\b/) && asks || has(/\bhow do (?:the )?phones (?:talk to|connect to|work with) (?:the )?tv\b/) || has(/\bwhat (?:is|s) (?:a )?(?:websocket|web socket|relay server|cloudflare(?: worker| pages)?)\b/)) return 'playfeast';
    return '';
  };
  let lastTopic = null;          // {k, at}: "tell me more" / "simpler" right after
  PN.explain = (k, level) => {
    const t = PN.KNOW[k]; if (!t) return '';
    lastTopic = { k: k, at: B.now(), level: level };
    if (B.eyes && B.eyes.mood) B.eyes.mood('proud', 1200);
    return fill(t[level] || t.short);
  };
  B.intent({ name: 'explain: topic', priority: 33,
    match: (n) => { const k = PN.topicOf(n); return k ? { k: k } : null; },
    run: (a) => sayL('party-know-' + a.k, PN.explain(a.k, 'short')) });
  B.intent({ name: 'explain: more', priority: 75,
    match: (n) => (lastTopic && B.now() - lastTopic.at < 90000 && /^(?:please )?(?:tell (?:me|us|them|my friends) more|more|explain more|go on|more details?|more please|go deeper|the techie version|for techies|in (?:more )?detail|explain (?:it )?in detail|whats the techie version)(?: please)?$/.test(n) ? true : null),
    run: () => sayL('party-know-' + lastTopic.k + '-more', PN.explain(lastTopic.k, 'more')) });
  B.intent({ name: 'explain: simpler', priority: 75,
    match: (n) => (lastTopic && B.now() - lastTopic.at < 90000 && /^(?:please )?(?:simpler|explain (?:it |that )?simpler|say (?:it|that) simpler|in simple words|like i(?: m| am|m) five|for kids|for a kid|explain (?:it |that )?(?:to|for) (?:a kid|kids|the kids)|make it simple|simple version)(?: please)?$/.test(n) ? true : null),
    run: () => sayL('party-know-' + lastTopic.k + '-kid', PN.explain(lastTopic.k, 'kid')) });

  /* ---------- her words (hers only: the owner gate's ADMIN class) ---------- */
  B.intent({ name: 'party: guests off', priority: 66,
    match: (n) => (PN.night() && /^(?:okay |ok |alright )?(?:stop answering (?:the )?guests|no more guest questions|stop guest questions|guests off|only (?:answer|listen to|talk to) me(?: now| please)?|(?:thats|that is) enough(?: now| for now)?|back to (?:owner mode|me)|party is over)$/.test(n) ? true : null),
    run: async () => {
      // (the gate already keeps this hers: QA-1410 MUST FIX 1; this check stays as a second lock)
      if (B.owner && B.owner.verifyNow && !(await B.owner.verifyNow())) return sayL('party-guests-off-no', 'Only Latha can say that. Everyone can keep asking!');
      pn.stopped = true; save(); show(); if (B.owner && B.owner.badge) B.owner.badge();
      return sayL('party-guests-off', 'Okay. From now on I only answer you. Say: answer the guests again, when you want.');
    } });
  B.intent({ name: 'party: guests on', priority: 66,
    match: (n) => (PN.night() && /^(?:please )?(?:answer (?:the )?guests(?: again)?|guests can ask(?: again)?|let (?:the )?guests ask(?: again)?|everyone can ask(?: again)?|talk to everyone(?: again)?|anyone can ask(?: again)?)$/.test(n) ? true : null),
    run: () => { pn.stopped = false; save(); show(); if (B.owner && B.owner.badge) B.owner.badge(); return sayL('party-guests-on', 'Okay! Everyone can ask me questions again.'); } });
  B.intent({ name: 'party: keep going', priority: 70,
    match: (n) => (PN.atCeiling() && /^(?:yes |yeah |ok |okay )?(?:please )?(?:keep going|go on|continue|carry on)(?: please| for tonight)?$/.test(n) ? true : null),
    run: () => { pn.ceilLift = (pn.ceilLift || 0) + 1; save(); show(); return sayL('party-keepgoing-1', "Okay! I'll keep answering everyone tonight."); } });
  B.intent({ name: 'party: budget', priority: 45,
    match: (n) => (PN.night() && /^(?:how much (?:has|did) (?:the )?party (?:used|spent|cost)(?: so far)?|(?:whats|what is) (?:the )?party budget|party budget|how is the party budget|how much is left (?:for|of) (?:the )?party(?: budget)?)$/.test(n) ? true : null),
    run: () => B.say('Tonight so far: about ' + money(PN.used()) + ' of ' + money(PN.budget()) + ', ' + pn.answers + (pn.answers === 1 ? ' answer' : ' answers') + ', ' + pn.deep + ' hard ' + (pn.deep === 1 ? 'question' : 'questions') + ' and ' + pn.searches + ' web ' + (pn.searches === 1 ? 'search' : 'searches') + '.') });
  // "Max, stop saying hello" (anyone: it only makes me quieter; QA-1410 SHOULD 5); "say hello again" turns it back on
  B.intent({ name: 'party: hello off', priority: 66,
    match: (n) => (PN.night() && /^(?:please )?(?:stop (?:saying hello|saying hi|greeting(?: people| everyone| everybody)?)|no more hellos|(?:dont|do not) say hello(?: anymore)?|enough hellos)(?: please| now)?$/.test(n) ? true : null),
    run: () => { pn.noHello = true; save(); return sayL('party-hello-off', 'Okay! No more hellos tonight. I\'m still here for questions.'); } });
  B.intent({ name: 'party: hello on', priority: 66,
    match: (n) => (PN.night() && /^(?:please )?(?:say hello again|say hi again|greet (?:people|everyone|everybody) again|you can say hello(?: again)?)(?: please)?$/.test(n) ? true : null),
    run: () => { pn.noHello = false; save(); return sayL('party-hello-on', 'Okay! I\'ll say hi to people again.'); } });
  if (B.owner && B.owner.classes && B.owner.classes.ADMIN) ['mode', 'party: guests off', 'party: guests on', 'party: keep going', 'party: budget'].forEach((x) => B.owner.classes.ADMIN.add(x));
  if (B.owner && B.owner.classes && B.owner.classes.ALWAYS) ['party: hello off', 'party: hello on'].forEach((x) => B.owner.classes.ALWAYS.add(x));

  /* ---------- what Claude knows at the party ---------- */
  PN.FACTS = 'Facts you may use about how Latha built things (use only these; if you are not sure, say "Latha can tell you more"): ' +
    'Playfeast is her party-games web app. HTML is the structure of each screen, CSS is the look (colors, glossy buttons, layout), JavaScript is the game logic and moves. It is hosted on Cloudflare Pages. The TV is the game board, and guests\' phones join with a code. A small relay server (a Cloudflare Worker) passes messages between the TV and the phones in real time over WebSockets. ' +
    'Latha directs Claude (Anthropic\'s AI, through Claude Code) as her team: builders, game experts, testers, security checkers, a movie director and a sound designer. More than 350 AI helper agents have worked across her projects (Playfeast, you, and her movie). Every change is checked by an independent tester before it goes live. ' +
    'SSH means Secure Shell: a way to control another computer over the internet by typing commands, with everything encrypted so nobody can snoop. She uses remote control of a powerful computer to make pictures and videos (explain SSH in general terms only). ' +
    'You (Max) are a web app on an iPhone (HTML, CSS, JavaScript). Your brain is Claude: a fast model (Haiku) for everyday answers and a bigger one (Opus) for hard questions, plus web search for fresh facts. You listen with the phone\'s speech recognition, talk with the phone\'s voice, and see with the camera. ' +
    'Your car is an ELEGOO smart robot car kit with an Arduino UNO board, programmed in C++ (Arduino). A small ESP32-S3 camera board, also programmed in C++, joins Wi-Fi and talks to you through a relay (a Cloudflare Worker). ' +
    'Privacy, always: never say keys, passwords, codes, web addresses or relay addresses, IP addresses, account names, names of family members or guests (Latha is the only name you may say), anything about any child (Latha\'s daughter included: no name, age, school, room or schedule), where Latha lives, what Latha\'s notes or your memories say about her family or friends, file names or computer paths, her workplace, or anything about how locks, passwords or security checks work. Kid-friendly words.';
  B.promptPart(() => (PN.night()
    ? 'It is a party tonight: anyone may talk with you, kids and grown-ups, and you answer everyone warmly (kid-safe, as always). Never introduce yourself as Latha\'s robot; if someone asks who you are or who made you, say Latha built you, and that you can answer questions, tell jokes, play games and count down to midnight. Do not call anyone by name, except Latha. ' + PN.FACTS
    : ''), 25);
  B.promptPart(() => (PN.overBudget() ? 'Tonight\'s question budget is used up: keep every answer very short, one or two sentences.' : ''), 26);

  /* ---------- awake all night ---------- */
  PN.awake = () => PN.night() && B.setting('partyAwake', true) !== false;
  B.awakeHold = () => PN.awake();                           // the page asks this before it falls asleep
  let lock = null;
  let asking = false;              // (one ask at a time: two at once would leave a lock behind: QA-1410 SHOULD 6)
  async function keepScreen() {
    if (!PN.awake()) { if (lock) releaseLock(); return false; }   // (her switch off, or the party night over: let the screen sleep)
    if (lock || asking || !('wakeLock' in navigator) || document.hidden) return !!lock;
    asking = true;
    try {
      const l = await navigator.wakeLock.request('screen');
      if (!PN.awake()) { try { l.release(); } catch (e) { /* gone */ } }
      else { lock = l; l.addEventListener('release', () => { if (lock === l) lock = null; }); }
    } catch (e) { lock = null; } finally { asking = false; }
    return !!lock;
  }
  function releaseLock() { const l = lock; lock = null; if (l) { try { l.release(); } catch (e) { /* gone */ } } }
  PN.wakeLockHeld = () => !!lock;
  PN.keepScreen = keepScreen;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) keepScreen(); });
  document.addEventListener('pointerdown', () => { if (!lock && PN.awake()) keepScreen(); }, { passive: true, capture: true });   // (some Safari versions only allow it in a tap)

  /* ---------- the ticks ---------- */
  setInterval(() => { try { watch(); PN.budgetTick(); } catch (e) { /* ignore */ } }, 1000);
  PN.AUTO = true;                                          // (tests turn the timer off and call PN.greetTick themselves)
  setInterval(() => { try { if (PN.AUTO) PN.greetTick(); } catch (e) { /* ignore */ } }, PN.LOOK_MS);
  setInterval(() => { try { keepScreen(); show(); } catch (e) { /* ignore */ } }, 20000);
  B.on('host', () => { show(); keepScreen(); });
  setTimeout(show, 0);

  /* ---------- settings (behind the owner lock) ---------- */
  if (B.settingsSection) B.settingsSection('Party night', (outer) => {
    const ui = B.ui, box = ui.el('div'); outer.appendChild(box);
    const draw = () => {
      box.textContent = '';
      box.appendChild(ui.hint('In party mode: anyone may ask me questions (moving, your settings and money stay yours, and anyone can say STOP), I say hi to people I see without names, and I stay awake all party. Say "Max, party mode" to start a party night.'));
      if (B.owner && B.owner.lockedView && B.owner.lockedView(box, 'the party night', draw)) return;
      box.appendChild(ui.check('Anyone at the party may ask me questions', 'partyAnyone', true, show));
      box.appendChild(ui.check('Say hi to people I see (no names). The phone must stand up, facing the room.', 'partyGreet', true));
      box.appendChild(ui.check('Stay awake all party (the screen stays on)', 'partyAwake', true));
      box.appendChild(ui.hint('For the party: on the iPhone, Settings > Display & Brightness > Auto-Lock > Never, and keep me plugged in. Safari keeps the screen on by itself only sometimes. Lying flat I can\'t see people, so stand me up facing the room.'));
      box.appendChild(ui.select('Party budget for one night', 'partyBudget', String(PN.DEFAULT_BUDGET), [['3', '$3'], ['6', '$6 (about 1,000+ questions)'], ['10', '$10'], ['15', '$15']], show));
      const s = PN.info();
      box.appendChild(ui.hint(!s.on ? 'Party night: off.' : 'Party night: on. Used about ' + money(s.cost) + ' of ' + money(s.budget) + ' (' + s.pct + '%): ' + s.answers + ' answers, ' + s.deep + ' of ' + PN.DEEP_CAP + ' hard questions, ' + s.searches + ' of ' + PN.SEARCH_CAP + ' web searches.' + (s.stopped ? ' Guests can\'t ask right now.' : '')));
    };
    draw();
  }, 45);
})();
