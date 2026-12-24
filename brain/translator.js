/*
  Latha's Robot: PARTY TRANSLATOR (this week, after driving and the door greeting).
  Switch it on ONCE ("Robot, translate" / "party translator", or the button). Then I listen in Tamil all the time,
  and whenever the talk is Tamil I show a short English (or Telugu) caption. English talk and noise are skipped.
  - Captions: big on my own screen (DEMO view, to show friends), or sent privately to Latha's own phone
    (brain/captions.html, through the car relay with its own viewer key).
  - A "Translating" badge shows the whole time, and a big OFF button. "Robot, stop translating" works too.
  - "Robot, what did they say?" sums up the last 2 minutes in her language.
  - Privacy: what I hear stays only in this phone's memory for 2 minutes, is never saved, and goes to Claude only
    while the translator is on. Off by default.
  - Cost: about every 6 seconds of talk = one small Claude Haiku call; at most 300 a day.
  Honest limits: Safari must support Tamil listening on this iPhone (check with brain/phone-check.html); one language at
  a time (while it listens in Tamil, my normal English ears pause); party noise and people talking over each other
  lower the accuracy; names and slang may come out wrong; captions arrive 2 to 4 seconds after the words.

  GOSSIP REPORTER (round 2, a party trick): "Bujji, start listening to everyone" -> a funny announcement, and a
  "Listening" sign with a big OFF button stays on screen. I keep only short TOPIC notes ("someone is planning a trip"),
  never word-for-word, never who said it, and only for 5 minutes (nothing saved). Private or touchy things (health,
  money, relationships, anything hurtful) are left out. "Bujji, what's the gossip?" -> a kind, funny news-anchor report
  in English or Telugu, in a funny voice with a "breaking news" sting. Ears: Tamil through the translator path if this
  phone can listen in Tamil, else English (my normal ears).
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.translator) return;
  const TR = B.translator = {};
  const cap = B.cap('translator', 300);
  let on = false, rec = null, restartTimer = null, flushTimer = null, errors = 0;
  let batch = [];                                  // [{text, at}] waiting to be translated
  let memory = [];                                 // [{text, caption, at}] rolling 2 minutes, never saved
  const MEM_MS = 2 * 60000;
  const purge = () => { const cut = Date.now() - MEM_MS; memory = memory.filter((m) => m.at >= cut); };
  setInterval(purge, 10000);
  TR.on = () => on;
  let gossip = false, gEars = 'en', gBatch = [], gNotes = [], gTimer = null;
  const tamilEars = () => on || (gossip && gEars === 'ta');
  TR.memory = () => { purge(); return memory.slice(); };
  const target = () => B.setting('trTarget', 'en');
  const sink = () => B.setting('trSink', 'screen');

  /* ---------- screen parts: badge, OFF button, demo captions ---------- */
  let panel = null, offBtn = null, gsBtn = null;
  function ensureUi() {
    if (panel) return;
    const st = document.createElement('style');
    st.textContent = '#bTrPanel{position:fixed;left:3vw;right:3vw;bottom:calc(env(safe-area-inset-bottom) + 70px);z-index:7;display:none;flex-direction:column;gap:8px;pointer-events:none}' +
      '#bTrPanel.show{display:flex}#bTrPanel div{background:rgba(10,18,36,.9);border:2px solid #7dff9a;border-radius:16px;padding:10px 16px;color:#fff;font:700 clamp(20px,5.2vmin,40px)/1.25 -apple-system,"Segoe UI",sans-serif;transition:opacity .6s}' +
      '#bTrPanel div.old{opacity:.55;font-size:clamp(16px,3.8vmin,28px)}' +
      '#bTrOff{position:fixed;right:12px;top:calc(env(safe-area-inset-top) + 10px);z-index:21;display:none;font:800 20px/1 -apple-system,"Segoe UI",sans-serif;padding:14px 20px;border-radius:999px;border:0;background:#ff5d6c;color:#fff;box-shadow:0 0 18px rgba(255,93,108,.6)}' +
      '#bTrOff.show{display:block}' +
      '#bGsOff{position:fixed;right:12px;top:calc(env(safe-area-inset-top) + 74px);z-index:21;display:none;font:800 20px/1 -apple-system,"Segoe UI",sans-serif;padding:14px 20px;border-radius:999px;border:0;background:#ff9f43;color:#1a0e00;box-shadow:0 0 18px rgba(255,159,67,.6)}' +
      '#bGsOff.show{display:block}';
    document.head.appendChild(st);
    panel = document.createElement('div'); panel.id = 'bTrPanel'; document.body.appendChild(panel);
    offBtn = document.createElement('button'); offBtn.id = 'bTrOff'; offBtn.type = 'button'; offBtn.textContent = 'Translator OFF';
    offBtn.addEventListener('click', (e) => { e.stopPropagation(); TR.stop(true); });
    document.body.appendChild(offBtn);
    gsBtn = document.createElement('button'); gsBtn.id = 'bGsOff'; gsBtn.type = 'button'; gsBtn.textContent = 'Listening OFF';
    gsBtn.addEventListener('click', (e) => { e.stopPropagation(); TR.stopGossip(true); });
    document.body.appendChild(gsBtn);
  }
  function showCaption(text) {
    ensureUi();
    const d = document.createElement('div'); d.textContent = text;
    panel.appendChild(d);
    const all = panel.querySelectorAll('div');
    all.forEach((x, i) => x.classList.toggle('old', i < all.length - 1));
    if (all.length > 3) all[0].remove();
    panel.classList.add('show');
    clearTimeout(showCaption.t);
    showCaption.t = setTimeout(() => { panel.classList.remove('show'); panel.textContent = ''; }, 20000);
  }
  TR.deliver = (text) => {
    const car = B.car.api();
    if (sink() === 'phone' && car && typeof car.caption === 'function' && car.connected) {
      try { if (car.caption(text, target())) return 'phone'; } catch (e) { /* fall back to the screen */ }
    }
    showCaption(text);
    return 'screen';
  };

  /* ---------- turning it on and off ---------- */
  TR.start = async () => {
    if (on) return true;
    const key = B.talk && B.talk.key();
    if (!key) { B.say('I need my thinking key to translate.'); return false; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { B.say("This browser can't listen."); return false; }
    if (B.lang && B.lang.canHear('ta') === 'no' && !B.setting('trForce', false)) {
      B.say("Sorry, this phone can't listen in Tamil, so I can't translate here.");
      return false;
    }
    on = true; errors = 0; batch = [];
    B.state.set('translating', true);
    ensureUi();
    offBtn.classList.add('show');
    if (B.eyes) { B.eyes.badge('translator', 'Translating', '#7dff9a'); }
    await B.say(target() === 'te' ? 'Party translator on! I will show Tamil talk in Telugu.' : 'Party translator on! I will show Tamil talk in English.');
    if (!rec) listen();
    clearInterval(flushTimer);
    flushTimer = setInterval(maybeFlush, 700);
    return true;
  };
  TR.stop = (say) => {
    if (!on) return;
    on = false;
    clearInterval(flushTimer);
    if (!tamilEars()) { clearTimeout(restartTimer); const r = rec; rec = null; if (r) { try { r.abort(); } catch (e) { /* ignore */ } } }
    batch = [];
    B.state.set('translating', false);
    if (offBtn) offBtn.classList.remove('show');
    if (B.eyes) B.eyes.badge('translator', null);
    if (say) B.say('Translator off.');
    B.listenSoon();
  };
  function listen() {
    if (!tamilEars()) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    let r;
    try { r = new SR(); r.lang = 'ta-IN'; r.continuous = true; r.interimResults = false; r.maxAlternatives = 1; } catch (e) { return; }
    rec = r;
    r.onresult = (ev) => {
      if (rec !== r) return;
      for (let i = ev.resultIndex || 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res.isFinal === false) continue;
        TR.heard(res[0].transcript);
      }
    };
    r.onerror = (ev) => {
      const code = (ev && ev.error) || '';
      if (code === 'language-not-supported') { if (B.lang) B.lang.markHear('ta', false); if (gossip && gEars === 'ta') { gEars = 'en'; B.state.set('tamilEars', false); } if (on) { TR.stop(false); B.say("Sorry, this phone can't listen in Tamil."); } return; }
      if (code !== 'no-speech' && code !== 'aborted') errors++;
    };
    r.onend = () => { if (rec === r && tamilEars()) restartTimer = setTimeout(listen, errors > 3 ? 3000 : 250); else if (rec === r) rec = null; };
    try { r.start(); } catch (e) { restartTimer = setTimeout(listen, 1500); }
  }
  // One finished phrase from the Tamil ears (tests call this directly).
  const NAME_TA = /(bujji|buji|budji|robot|robo|ரோபோ|புஜ்ஜி|புஜி|బుజ్జి)/;
  const nameHit = (n, raw) => NAME_TA.test(n) || !!(B.wakeRe && B.wakeRe().test(raw)) || !!(B.hearName && /\bbujji\b/.test(B.hearName(n)));   // v14.7: Max too
  TR.heard = (text) => {
    text = String(text || '').trim();
    if (!text || !tamilEars()) return;
    if (B.lang && B.lang.scriptOf(text) === 'ta') B.lang.markHear('ta', true);
    const n = B.norm(text);
    // Wave 1 (I1): these ears hold the microphone, so a stop word (Tamil, Telugu or English) heard here stops the car
    // and every moving skill too, before anything else
    const st = B.car.status();
    if (B.STOP_ANY && B.STOP_ANY.test(text) && (B.movingSkill() || (st && st.moving))) B.stopAll('stop word');
    // v14.7: a whole-phrase STOP ("stop", "aapu", "\u0BA8\u0BBF\u0BB1\u0BC1\u0BA4\u0BCD\u0BA4\u0BC1", "Max, stop") ends everything, these ears too; my name she picked counts like Bujji
    if (B.isOnlyStop && B.isOnlyStop(text)) { B.stopAll('stop word'); return; }
    if (nameHit(n, text) && /(stop|ஸ்டாப்|நிறுத்து|போதும்|off)/.test(n)) { if (on) TR.stop(true); else TR.stopGossip(true); return; }
    if (B.state.has('privateRoom')) return;
    if (nameHit(n, text) && /(what did they say|என்ன சொன்னாங்க)/.test(n)) { TR.summary(); return; }
    if (nameHit(n, text) && /(gossip|காசிப்|கோசிப்|கொசிப்|whats going on|what is going on|news)/.test(n)) { TR.gossipReport(); return; }
    if (on) batch.push({ text: text, at: Date.now() });
    if (gossip) gBatch.push({ text: text, at: Date.now() });
  };
  function maybeFlush() {
    if (!batch.length) return;
    const t = Date.now(), first = batch[0].at, last = batch[batch.length - 1].at;
    const chars = batch.reduce((a, b) => a + b.text.length, 0);
    if (t - first >= 6000 || t - last >= 1500 || chars > 300) TR.flush();
  }
  const SCHEMA = { type: 'object', properties: { skip: { type: 'boolean' }, caption: { type: 'string' } }, required: ['skip', 'caption'], additionalProperties: false };
  TR.flush = async () => {
    const items = batch; batch = [];
    if (!items.length) return null;
    const text = items.map((b) => b.text).join(' ').slice(0, 600);
    if (!cap.ok()) { B.log('translator: daily limit reached'); return null; }
    cap.use();
    const lang = target() === 'te' ? 'Telugu (in Telugu script)' : 'English';
    let r;
    try {
      r = await B.talk.once({
        key: B.talk.key(), maxTokens: 200, schema: SCHEMA,
        system: 'You are a live party translator for the host, who does not speak Tamil. You get speech-recognizer text of people talking near her; it may be wrong, partial, English, or noise. ' +
          'If it is mainly Tamil (Tamil script, or Tamil words in English letters), set skip false and write a short, natural ' + lang + ' caption of what was said (one or two lines, no extra comments). ' +
          'If it is English, noise, too broken to understand, or only a few filler words, set skip true and caption "". Never invent details.',
        content: 'Overheard: "' + text + '"'
      });
    } catch (e) { B.log('translator: ' + (e.kind || e.msg)); return null; }
    const j = r.json;
    if (!j || j.skip || !j.caption || !j.caption.trim()) return null;
    const caption = j.caption.trim().slice(0, 300);
    memory.push({ text: text, caption: caption, at: Date.now() });
    const where = TR.deliver(caption);
    if (B.setting('trSpeak', false)) B.say(caption, { quiet: true, lang: target() === 'te' ? 'te-IN' : null });
    return { caption: caption, where: where };
  };
  // "Robot, what did they say?": a short summary of the last 2 minutes in her language
  TR.summary = async () => {
    purge();
    if (!memory.length) return B.say(target() === 'te' ? 'Ippudu emi translate cheyyaledu.' : "I didn't hear any Tamil in the last two minutes.");
    try {
      const r = await B.talk.once({ key: B.talk.key(), maxTokens: 200,
        system: 'Sum up, for the host, what people said in Tamil at her party, in 2 or 3 short spoken sentences in ' + (target() === 'te' ? 'Telugu' + (B.lang && B.lang.hasVoice('te') ? ' script' : ' written in English letters') : 'simple English') + '. Only use what is in the captions; no guessing.',
        content: 'Captions from the last 2 minutes:\n' + memory.map((m) => '- ' + m.caption).join('\n') });
      return B.say(r.text.trim());
    } catch (e) { if (B.talk.stopped && B.talk.stopped(e)) return null; return B.say("I couldn't sum it up right now."); }   // v14.7: a STOP: quiet
  };

  /* ---------- GOSSIP REPORTER ---------- */
  const G_MS = 5 * 60000;
  const gPurge = () => { const cut = Date.now() - G_MS; gNotes = gNotes.filter((x) => x.at >= cut); };
  setInterval(gPurge, 15000);
  TR.gossipOn = () => gossip;
  TR.gossipEars = () => gEars;
  TR.gossipPending = () => gBatch.length;
  TR.gossipNotes = () => { gPurge(); return gNotes.map((x) => x.note); };
  TR.GOSSIP_START = ['Attention everyone! Bujji is listening... and I report EVERYTHING to Latha madam!',
    "Bujji's big ears are ON! Say nice things, because Latha gets the news!",
    'Breaking news: Bujji is now listening to everyone! Keep it fun, keep it kind!',
    'Gossip mode on! Do not worry, I only keep the happy news, and I forget it in five minutes!',
    'Ellaarum kavaninga! Attention! Bujji is listening now. Latha madam will hear all the fun news!',   // v14.8c (TAMIL-CHECK S8)
    'Shhh... just kidding, keep talking! Bujji is listening, and Latha gets the highlights!'];
  TR.GOSSIP_STOP = ['Ears off! Bujji heard nothing. Well... almost nothing!', 'Listening off! And I already forgot everything. Poof!', 'Okay! Bujji News is now off the air!'];
  TR.GOSSIP_EMPTY = ['Breaking news: there is no news! Everyone is being suspiciously nice!', 'Bujji News: nothing to report yet. Talk a little louder, people!', 'My notebook is empty! Either everyone is quiet, or you are all very good at whispering!'];
  // da-da-DAAA (the breaking-news sting), made right here
  let sctx = null;
  TR.sting = () => {
    TR.stingPlayed = (TR.stingPlayed || 0) + 1;
    try {
      if (!sctx) sctx = (B.audio ? B.audio() : new (window.AudioContext || window.webkitAudioContext)());
      if (sctx.state === 'suspended') sctx.resume();
      [[392, 0, 0.14], [523, 0.16, 0.14], [784, 0.32, 0.55], [659, 0.32, 0.55]].forEach((x) => {
        const o = sctx.createOscillator(), g = sctx.createGain(), t = sctx.currentTime + x[1];
        o.type = 'sawtooth'; o.frequency.value = x[0];
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.14, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + x[2]);
        o.connect(g); g.connect(sctx.destination); o.start(t); o.stop(t + x[2] + 0.05);
      });
    } catch (e) { /* no sound */ }
  };
  B.onUnlock(() => { try { if (!sctx) sctx = (B.audio ? B.audio() : new (window.AudioContext || window.webkitAudioContext)()); if (sctx.state === 'suspended') sctx.resume(); } catch (e) { /* ignore */ } });
  TR.startGossip = async () => {
    if (gossip) return B.say('My ears are already on!');
    const key = B.talk && B.talk.key();
    if (!key) return B.say('I need my thinking key for that.');
    gossip = true; gBatch = []; gNotes = [];
    const want = B.setting('gossipEars', 'auto');
    gEars = want !== 'en' && B.lang && (B.lang.canHear('ta') === 'yes' || (want === 'ta' && B.lang.canHear('ta') !== 'no')) ? 'ta' : 'en';
    B.state.set('gossip', true);
    if (gEars === 'ta') B.state.set('tamilEars', true);
    ensureUi(); gsBtn.classList.add('show');
    if (B.eyes) B.eyes.badge('gossip', 'Listening: Bujji reports to Latha', '#ff9f43');
    TR.sting();
    await B.say(B.vary('gossipStart', TR.GOSSIP_START));
    if (gEars === 'ta' && !rec) listen();
    clearInterval(gTimer);
    gTimer = setInterval(gMaybeFlush, 1000);
    return true;
  };
  TR.stopGossip = (say) => {
    if (!gossip) return;
    gossip = false; gBatch = []; gNotes = [];      // forget everything
    clearInterval(gTimer);
    B.state.set('gossip', false); B.state.set('tamilEars', false);
    if (!tamilEars()) { clearTimeout(restartTimer); const r = rec; rec = null; if (r) { try { r.abort(); } catch (e) { /* ignore */ } } }
    if (gsBtn) gsBtn.classList.remove('show');
    if (B.eyes) B.eyes.badge('gossip', null);
    if (say) B.say(B.vary('gossipStop', TR.GOSSIP_STOP));   // (my ears come back by themselves after I talk; no chat window, so the room's talk stays private)
  };
  // English ears: the robot page passes on talk that wasn't for me
  B.on('overheard', (text) => { if (gossip && gEars === 'en' && !B.state.has('privateRoom') && String(text || '').trim() && !(B.safety && B.safety.crisisOf(text))) gBatch.push({ text: String(text).trim().slice(0, 400), at: Date.now() }); });
  // Wave 1 (C3): in the daughter's room nothing is collected: the gossip reporter and the translator turn off at once
  // (the helper says so before it goes), and anything not yet sent is dropped.
  B.on('state', (e) => { if (e && e.name === 'privateRoom' && e.on) { gBatch = []; if (gossip) TR.stopGossip(false); if (on) TR.stop(false); } });
  function gMaybeFlush() {
    if (!gBatch.length) return;
    const t = Date.now(), chars = gBatch.reduce((a, b) => a + b.text.length, 0);
    if (t - gBatch[0].at >= 20000 || chars > 700) TR.gossipFlush();
  }
  const NOTES = { type: 'object', properties: { skip: { type: 'boolean' }, topics: { type: 'array', items: { type: 'string' } } }, required: ['skip', 'topics'], additionalProperties: false };
  TR.GOSSIP_RULES = 'Never quote anyone, never use names, never say who said what. Leave out anything private or touchy: health, illness, weight, money, salaries, prices of homes, jobs lost, relationships, dating, marriage, family fights, religion, politics, complaints or jokes about a person, anything embarrassing, rude or hurtful. ' +
    'Also leave out (Wave 1, NB-9): anyone\'s age, looks, body or clothes, alcohol or drinking, and anything at all about a child. Kid-safe.';
  TR.gossipFlush = async () => {
    const items = gBatch; gBatch = [];
    if (!items.length || !gossip || B.state.has('privateRoom')) return null;
    if (!cap.ok()) { B.log('gossip: daily limit reached'); return null; }
    cap.use();
    const text = items.map((b) => b.text).join(' ').slice(0, 900);
    let r;
    try {
      r = await B.talk.once({ key: B.talk.key(), maxTokens: 160, schema: NOTES,
        system: 'You help a funny party robot keep light, kind TOPIC notes about what guests are chatting about. You get speech-recognizer text overheard at a family party, in any language (Tamil, Telugu or English); it may be wrong, partial or noise. ' +
          'Write at most 2 short, neutral English topic notes, like "someone is planning a trip to the mountains" or "people are debating the best biryani". ' + TR.GOSSIP_RULES + ' If there is nothing light and fun, or it is noise, set skip true with no topics.',
        content: 'Overheard: "' + text + '"' });
    } catch (e) { B.log('gossip: ' + (e.kind || e.msg)); return null; }
    const j = r.json;
    if (!j || j.skip || !Array.isArray(j.topics)) return null;
    const got = j.topics.map((x) => String(x || '').trim().slice(0, 160)).filter(Boolean).slice(0, 2);
    got.forEach((note) => gNotes.push({ note: note, at: Date.now() }));
    return got;
  };
  // "Bujji, what's the gossip?": a kind, funny news report, in a funny voice
  TR.gossipReport = async () => {
    if (gBatch.length) await TR.gossipFlush();
    gPurge();
    const lang = B.setting('gossipLang', 'en');
    const finish = (text) => {
      TR.sting();
      if (B.eyes) B.eyes.mood('wiggle', 2000);
      B.voiceOverride = { pitch: 1.3, rate: 1.08 };
      return B.sleep(900).then(() => B.say(text)).then((v) => { B.voiceOverride = null; return v; }, (e) => { B.voiceOverride = null; throw e; });
    };
    if (!gNotes.length) return finish(B.vary('gossipEmpty', TR.GOSSIP_EMPTY));
    if (!cap.ok()) return B.say("Bujji News is out of ink for today! Try again tomorrow.");
    cap.use();
    const langWords = lang === 'te' ? 'Telugu' + (B.lang && B.lang.hasVoice('te') ? ' (Telugu script)' : ' written in English letters') : 'simple English';
    try {
      const r = await B.talk.once({ key: B.talk.key(), maxTokens: 260,
        system: 'You are Bujji, a funny, warm party robot, reporting to Latha (your owner) like a TV news anchor. Turn the topic notes into a short "Bujji News" report in ' + langWords + ': 3 or 4 short spoken sentences, under 70 words, starting with "Breaking news!". Be kind, playful and light. ' + TR.GOSSIP_RULES + ' If a note seems touchy, leave it out. Do not make anything up beyond the notes. No emojis or symbols.',
        content: 'Topic notes from the last few minutes:\n' + gNotes.map((x) => '- ' + x.note).join('\n') });
      const text = String(r.text || '').trim();
      return finish(text || B.vary('gossipEmpty', TR.GOSSIP_EMPTY));
    } catch (e) { if (B.talk.stopped && B.talk.stopped(e)) return null; return B.say("Bujji News has a technical problem! Please stand by."); }   // v14.7: a STOP: quiet
  };

  /* ---------- voice + settings ---------- */
  const W = '^(?:hey |ok |okay )?(?:robot |robo )?(?:please )?';
  B.intent({ name: 'translator: on', priority: 45, match: (n) => (!on && new RegExp(W + '(?:translate|translator on|party translator|start translating|turn on (?:the )?translator|translate tamil|translate for me)$').test(n) ? true : null), run: () => TR.start() });
  B.intent({ name: 'translator: off', priority: 62, match: (n) => (on && new RegExp(W + '(?:stop translating|translator off|turn off (?:the )?translator|stop the translator)$').test(n) ? true : null), run: () => TR.stop(true) });
  B.intent({ name: 'translator: summary', priority: 45, match: (n) => (new RegExp(W + '(?:what did they say|what were they saying|what are they saying)$').test(n) ? true : null), run: () => TR.summary() });
  B.intent({ name: 'gossip: on', priority: 47, match: (n) => (new RegExp(W + '(?:(?:start )?(?:listening to|listen to) (?:everyone|everybody|all of us|the party|the room)|gossip mode(?: on)?|start (?:the )?gossip(?: mode| reporter)?|be (?:the|a|my) gossip reporter|turn on (?:the )?gossip(?: mode| reporter)?)$').test(n) ? true : null), run: () => TR.startGossip() });
  B.intent({ name: 'gossip: off', priority: 62, match: (n) => (gossip && new RegExp(W + '(?:stop listening(?: to everyone| to everybody)?|gossip (?:mode )?off|stop (?:the )?gossip(?: mode| reporter)?|turn off (?:the )?gossip(?: mode| reporter)?|ears off)$').test(n) ? true : null), run: () => TR.stopGossip(true) });
  B.intent({ name: 'gossip: report', priority: 46, match: (n) => (new RegExp(W + '(?:(?:whats|what is|any|tell me the|give me the) (?:the )?(?:latest )?(?:gossip|party news|news from the party)|bujji news|what did i miss)$').test(n) || (gossip && new RegExp(W + '(?:whats going on|what is going on|what are people talking about|what are they talking about)$').test(n)) ? true : null), run: () => TR.gossipReport() });
  // a tap, or a person's spoken STOP ("Bujji, stop", "aapu"), ends the translator and the gossip reporter too (Wave 1, rule G5:
  // a guest who says stop expects my ears to stop as well); the car's own stops (an edge, another phone) do not
  B.on('stop-all', (e) => { const r = (e && e.reason) || '', tap = /tap/.test(r), word = /stop word|barge/.test(r); if (on && (tap || word)) TR.stop(tap); if (gossip && (tap || word)) TR.stopGossip(tap); });
  B.settingsSection('Party translator', (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint('Off by default. When on, I listen in Tamil and show short captions. Nothing is saved; I keep only the last 2 minutes in memory. A "Translating" sign shows the whole time.'));
    box.appendChild(ui.select('Show the captions in', 'trTarget', 'en', [['en', 'English'], ['te', 'Telugu']]));
    box.appendChild(ui.select('Where the captions go', 'trSink', 'screen', [['screen', 'Big on my screen (demo for friends)'], ['phone', 'Privately to my own phone (captions page)']]));
    box.appendChild(ui.check('Also read each caption out loud, softly', 'trSpeak', false));
    box.appendChild(ui.row([ui.button(on ? 'Turn the translator off' : 'Turn the translator on', () => (on ? TR.stop(true) : TR.start()), true)]));
    box.appendChild(ui.hint('Translations left today: ' + cap.left() + ' of 300 (the gossip reporter uses the same count). Tamil listening on this phone: ' + (B.lang ? B.lang.canHear('ta') : 'unknown') + '.'));
  }, 45);
  B.settingsSection('Gossip reporter (party trick)', (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint('"Bujji, start listening to everyone" turns it on (with an announcement and a Listening sign). "Bujji, what\'s the gossip?" gives a funny, kind news report. "Bujji, stop listening" or the orange button turns it off. I keep only short topic notes for 5 minutes, never word-for-word and never who said it; private or touchy things are left out; nothing is saved.'));
    box.appendChild(ui.select('Report in', 'gossipLang', 'en', [['en', 'English'], ['te', 'Telugu']]));
    box.appendChild(ui.select('Ears', 'gossipEars', 'auto', [['auto', 'Tamil if this phone can, else English'], ['ta', 'Tamil (through the translator)'], ['en', 'English (my normal ears)']]));
    box.appendChild(ui.row([ui.button(gossip ? 'Turn the gossip reporter off' : 'Turn the gossip reporter on', () => (gossip ? TR.stopGossip(true) : TR.startGossip()), true)]));
  }, 45);
})();
