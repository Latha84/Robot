/*
  Bujji: FUN PACK.
  1. REMEMBER GUESTS: when an adult she added talks with me, I note ONE light topic from a short safe list (hungry,
     dessert, a song, dancing, a joke, a riddle, a game, chai, cricket, a long trip). Later in the night, when I see
     them again, a friendly callback in their own language: "(name), did you enjoy the food?" (14.9 QA follow-up). Never about bodies, age or looks
     (only the topics on the list can be noted; nothing they said is kept word for word). On this phone only, cleared
     with one tap, and cleared by itself 24 hours after the party starts.
  2. MOODS (eyes and a few idle lines; they never block STOP or a command): I sulk a little if nobody talks to me for a
     while (when people are around), I beam after praise, and I get sleepy late at night.
  (Bujji says = referee.js, the safe dance = music.js, speaking each person's language = lang.js.)
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.fun) return;
  const FN = B.fun = {};
  const T3 = (en, ta, te) => ({ en: en, ta: ta, te: te });   // ta / te: [native letters, English letters]

  /* ---------- 1. remember guests: the safe topics and their callbacks ---------- */
  // v14.8c (TAMIL-CHECK fix 6 and S1): the food callbacks ask whether they liked it, never "still hungry?" or "room for
  // dessert?" (teasing about eating; many elders avoid sugar). The Telugu two still need a Telugu speaker's new words.
  FN.TOPICS = {
    hungry: { re: /\b(hungry|starving|snacks?|biryani|dinner|lunch|food)\b/, line: T3('{name}, did you enjoy the food? Which dish was your favorite?', ['{name}, சாப்பாடு பிடிச்சுதா? எது ரொம்ப நல்லா இருந்துச்சு?', '{name}, saappaadu pidichudhaa? Edhu romba nallaa irundhuchu?'], ['{name}, ఇంకా ఆకలిగా ఉందా?', '{name}, inka aakaliga undaa?']) },
    dessert: { re: /\b(cake|dessert|sweets?|ice cream|laddu|payasam|chocolate|halwa)\b/, line: T3('{name}, did you try the sweets? Which one did you like?', ['{name}, ஸ்வீட் டேஸ்ட் பண்ணீங்களா? எது பிடிச்சுது?', '{name}, sweet taste panneengalaa? Edhu pidichudhu?'], ['{name}, స్వీట్ కి చోటు ఉందా?', '{name}, sweet ki chotu undaa?']) },
    music: { re: /\b(song|songs|music|sing|singing)\b/, intents: /^music: play$/, line: T3('{name}, want another song?', ['{name}, இன்னொரு பாட்டு வேணுமா?', '{name}, innoru paattu venumaa?'], ['{name}, ఇంకో పాట కావాలా?', '{name}, inko paata kaavaalaa?']) },
    dance: { re: /\bdanc(e|ing)\b/, intents: /dance/, line: T3('{name}, ready to dance again?', ['{name}, மறுபடியும் டான்ஸ் ஆடலாமா?', '{name}, marupadiyum dance aadalaamaa?'], ['{name}, మళ్ళీ డాన్స్ చేద్దామా?', '{name}, malli dance cheddaamaa?']) },
    jokes: { intents: /^joke$/, line: T3('{name}, I have a new joke for you! Want it?', ['{name}, உங்களுக்கு ஒரு புது ஜோக் இருக்கு! வேணுமா?', '{name}, ungalukku oru pudhu joke irukku! Venumaa?'], ['{name}, మీకోసం ఒక కొత్త జోక్ ఉంది! కావాలా?', '{name}, meekosam oka kotta joke undi! Kaavaalaa?']) },
    riddle: { intents: /^riddle$/, line: T3('{name}, ready for a harder riddle?', ['{name}, இன்னும் கஷ்டமான புதிர் வேணுமா?', '{name}, innum kashtamaana pudhir venumaa?'], ['{name}, ఇంకా కష్టమైన పొడుపు కథ కావాలా?', '{name}, inka kashtamaina podupu katha kaavaalaa?']) },
    games: { intents: /^(?:game: |referee: (?:start|freeze dance|simon says)|fun: bujji says)/, line: T3('{name}, ready for a rematch?', ['{name}, இன்னொரு ரவுண்டு ஆடலாமா?', '{name}, innoru round aadalaamaa?'], ['{name}, ఇంకో రౌండ్ ఆడదామా?', '{name}, inko round aadadaamaa?']) },
    chai: { re: /\b(chai|coffee|tea|filter coffee)\b/, line: T3('{name}, time for another chai?', ['{name}, இன்னொரு டீ குடிக்கலாமா?', '{name}, innoru tea kudikkalaamaa?'], ['{name}, ఇంకో టీ తాగుదామా?', '{name}, inko tea taagudaamaa?']) },
    cricket: { re: /\b(cricket|football|soccer|basketball|the match)\b/, line: T3('{name}, any news on the match?', ['{name}, மேட்ச் என்ன ஆச்சு?', '{name}, match enna aachu?'], ['{name}, మ్యాచ్ ఏమైంది?', '{name}, match emaindi?']) },
    trip: { re: /\b(traffic|flight|long drive|road trip|trip here|travel(?:l?ed)?)\b/, line: T3('{name}, all rested after the trip?', ['{name}, பயணக் களைப்பு போச்சா?', '{name}, payana kalaippu pochaa?'], ['{name}, ప్రయాణం అలసట తీరిందా?', '{name}, prayaanam alasata teerindaa?']) }
  };
  // a whitelist only: these words are never noted, even if they appear with a topic word
  const NEVER = /\b(fat|thin|skinny|weight|old|age|bald|ugly|pretty|beautiful|handsome|looks?|hair|body|tall|short|sick|ill|pain|doctor|medicine|pregnan\w*|diet)\b/;
  let memo = B.store.get('guestMemo', null);
  const fresh = () => { if (!memo || Date.now() - (memo.start || 0) > 24 * 3600000) { memo = { start: Date.now(), people: {} }; B.store.set('guestMemo', memo); } return memo; };
  const saveMemo = () => B.store.set('guestMemo', memo);
  FN.memo = () => JSON.parse(JSON.stringify(fresh()));
  FN.forget = () => { memo = { start: Date.now(), people: {} }; B.store.set('guestMemo', memo); };
  FN.ageForTest = (ms) => { fresh(); memo.start -= ms; saveMemo(); };   // tests: pretend the party started earlier
  FN.wallNow = () => Date.now();                   // tests: a pretend clock for the 20-minute rule
  const recentMain = { name: '', at: -1e12 };
  B.on('people-seen', (e) => { if (e && e.main) { recentMain.name = e.main; recentMain.at = B.now(); } });
  // who is talking to me right now: a recognized adult whose face I saw in front of me in the last 15 seconds
  FN.speaker = () => {
    const p = B.lang && B.lang.person();
    if (!p || !p.name || !B.faces || !B.faces.people().some((x) => x.name === p.name)) return null;
    if (B.owner && B.owner.isOwnerName && B.owner.isOwnerName(p.name)) return null;   // not the host herself
    if (recentMain.name !== p.name || B.now() - recentMain.at > 15000) return null;
    return p;
  };
  FN.note = (name, topic) => {
    if (!FN.TOPICS[topic]) return false;
    const m = fresh(), rec = m.people[name] || (m.people[name] = { topics: [], lastCallback: 0 });
    const old = rec.topics.find((t) => t.t === topic);
    if (old) { old.at = FN.wallNow(); old.used = false; } else rec.topics.push({ t: topic, at: FN.wallNow(), used: false });
    rec.topics = rec.topics.slice(-4);
    saveMemo();
    return true;
  };
  B.on('heard', (h) => {
    if (!h || h.interim || !B.setting('guestMemo', true) || B.state.has('privateRoom')) return;
    const p = FN.speaker();
    if (!p || NEVER.test(h.norm)) return;
    Object.keys(FN.TOPICS).some((k) => { const t = FN.TOPICS[k]; return t.re && t.re.test(h.norm) ? FN.note(p.name, k) : false; });
  });
  // a little later the intent name is known (handleHeard runs it after the 'heard' event)
  B.on('heard', (h) => { if (!h || h.interim || !B.setting('guestMemo', true)) return; const before = B.lastIntent; setTimeout(() => { const p = FN.speaker(); if (!p || !B.lastIntent || B.lastIntent === before || NEVER.test(h.norm || '')) return; Object.keys(FN.TOPICS).some((k) => { const t = FN.TOPICS[k]; return t.intents && t.intents.test(B.lastIntent.name) ? FN.note(p.name, k) : false; }); }, 0); });
  // the callback, when I see them again (only when I'm idle; never in the middle of something)
  FN.CALLBACK_AFTER = 20 * 60000;
  let lastCallbackAt = -1e12;
  FN.idle = () => { const hs = B.hostState(); return !hs.speaking && !hs.thinking && !hs.listening && !hs.settingsOpen && !B.busy() && !B.state.has('privateRoom') && !B.state.has('photoShoot') && !(B.kid && B.kid.visiting && B.kid.visiting()); };
  FN.callbackFor = (name) => {
    const rec = fresh().people[name];
    if (!rec || FN.wallNow() - (rec.lastCallback || 0) < 30 * 60000) return null;
    return rec.topics.find((t) => !t.used && FN.wallNow() - t.at >= FN.CALLBACK_AFTER) || null;
  };
  FN.tryCallback = (name) => {
    if (!B.setting('guestMemo', true) || !name || B.now() - lastCallbackAt < 3 * 60000 || !FN.idle()) return false;
    const t = FN.callbackFor(name);
    if (!t) return false;
    const p = B.faces && B.faces.people().find((x) => x.name === name);
    const lang = p && B.lang ? B.lang.langOf(p) : 'en';
    const l = FN.TOPICS[t.t].line, raw = lang !== 'en' && l[lang] ? (B.lang ? B.lang.line(lang, { native: l[lang][0], roman: l[lang][1] }) : l[lang][1]) : l.en;
    t.used = true; fresh().people[name].lastCallback = FN.wallNow(); saveMemo();
    lastCallbackAt = B.now();
    if (B.eyes) B.eyes.mood('happy', 1400);
    if (p && B.lang) B.lang.setPerson(p);
    B.sayLine('fun-callback-' + t.t + (lang === 'en' ? '' : '-' + lang), raw.replace(/\{name\}/g, name), { listenAfter: true });
    return true;
  };
  B.on('people-seen', (e) => { if (e && e.main && !(B.owner && B.owner.isOwnerName(e.main))) FN.tryCallback(e.main); });
  B.on('greet-known', (e) => { if (e && e.name) setTimeout(() => FN.tryCallback(e.name), 2500); });

  /* ---------- 2. moods ---------- */
  let mood = 'happy', moodSince = B.now(), lastTalk = B.now(), lastPeople = -1e12, beamUntil = 0, lastSulkLine = -1e12, lastSleepyLine = -1e12, lastFlicker = -1e12;
  FN.mood = () => mood;
  FN.SULK_MS = 15 * 60000;
  FN.LINES = {
    sulk: ['Hmph. Nobody talks to Bujji anymore... I will just sit here. Being cute.', 'Hello? Anybody? Bujji is bored... boop.', 'Sigh. A robot with nobody to talk to. Somebody say Bujji!'],
    sleepy: ["Yawn... it's past my bedtime! But I'm still here for you.", "Yaaawn! It's late! My circuits are getting sleepy."],
    beam: ['Aww! You made my whole day!', 'Best party ever! I am so happy!']
  };
  Object.keys(FN.LINES).forEach((k) => B.lineSet('fun-' + k, FN.LINES[k]));
  const setMood = (m) => { if (mood === m) return; mood = m; moodSince = B.now(); B.emit('mood', m); };
  B.on('heard', (h) => {                            // somebody talks to me: never blocked, just happier eyes
    if (!h || h.interim) return;
    lastTalk = B.now();
    if (mood === 'sulky') { setMood('happy'); if (B.eyes) { B.eyes.mood('surprised', 700); setTimeout(() => B.eyes && B.eyes.mood('wiggle', 1200), 750); } }
    const before = B.lastIntent;
    setTimeout(() => { if (B.lastIntent && B.lastIntent !== before && B.lastIntent.name === 'praise') { beamUntil = B.now() + 3 * 60000; setMood('beaming'); } }, 0);
  });
  B.on('people-seen', (e) => { if (e && e.count) lastPeople = B.now(); });
  FN.late = () => { const d = B.clock(), h = d.getHours() + d.getMinutes() / 60; return h >= Number(B.setting('sleepyFrom', 22.5)) || h < 6; };
  // checked every 20 seconds: moods change the eyes; a mood line only when I'm idle (and rarely)
  FN.moodTick = () => {
    if (!B.setting('moods', true)) return mood;
    const t = B.now();
    if (mood === 'beaming' && t > beamUntil) setMood('happy');
    if (B.lastIntent && B.lastIntent.name === 'praise' && t - B.lastIntent.at < 25000 && mood !== 'beaming') { beamUntil = t + 3 * 60000; setMood('beaming'); }
    const h = B.clock().getHours();
    if (FN.late() && mood !== 'beaming') setMood('sleepy');
    else if (mood === 'sleepy' && !FN.late()) setMood('happy');
    if (mood === 'happy' && t - lastTalk > FN.SULK_MS && t - lastPeople < 2 * 60000 && h >= 9 && h < 22) setMood('sulky');
    if (!FN.idle() || !B.eyes) return mood;
    if (t - lastFlicker > 20000) {
      lastFlicker = t;
      B.eyes.mood(mood === 'sulky' ? 'sad' : mood === 'sleepy' ? 'yawn' : mood === 'beaming' ? 'love' : '', 1400);
    }
    if (mood === 'sulky' && t - lastSulkLine > 20 * 60000) { lastSulkLine = t; const l = B.lineSet('fun-sulk', FN.LINES.sulk).pick(); B.sayLine(l.id, l.text); }
    if (mood === 'sleepy' && t - lastSleepyLine > 60 * 60000 && t - lastPeople < 2 * 60000) { lastSleepyLine = t; const l = B.lineSet('fun-sleepy', FN.LINES.sleepy).pick(); B.sayLine(l.id, l.text); }
    return mood;
  };
  setInterval(() => { try { FN.moodTick(); } catch (e) { /* ignore */ } }, 20000);
  B.promptPart(() => (mood === 'sleepy' ? 'It is late: you are a little sleepy (you may yawn once), but still helpful and kind.' : mood === 'beaming' ? 'Someone just praised you: you are beaming and extra cheerful.' : mood === 'sulky' ? 'Nobody talked to you for a while: be playfully happy that someone is talking to you now.' : ''), 75);

  /* ---------- what she says, and settings ---------- */
  B.intent({ name: 'fun: forget guests', priority: 45, match: (n) => (/^(?:robot |robo )?(?:please )?(?:forget (?:the party|what (?:the )?guests said|the guests|everyone)|clear (?:the )?party memory|party memory off)$/.test(n) ? true : null), run: () => { FN.forget(); return B.say('Done! I forgot all the party chat. Fresh and clean!'); } });
  B.settingsSection('Fun pack', (box) => {
    const ui = B.ui;
    box.appendChild(ui.check('Remember one light topic per guest tonight, for a friendly callback later ("did you enjoy the food?")', 'guestMemo', true));   // (14.9 QA follow-up): the label example follows the new, kinder callback (QA-148c-REPORT 2)
    box.appendChild(ui.hint('Only adults you added, only a safe list of topics (food, dessert, songs, dancing, jokes, riddles, games, chai, cricket, the trip). Never about bodies, age or looks. On this phone only; it forgets everything 24 hours after the party starts.'));
    const info = ui.hint('');
    const show = () => { const m = fresh(); const n = Object.keys(m.people).length; info.textContent = n ? 'Remembering topics for ' + n + (n === 1 ? ' guest' : ' guests') + ' tonight.' : 'Nothing remembered right now.'; };
    show(); box.appendChild(info);
    box.appendChild(ui.row([ui.button('Forget the party now', () => { FN.forget(); show(); })]));
    box.appendChild(ui.check('Moods: I sulk a little when ignored, beam when praised, get sleepy late at night', 'moods', true));
    box.appendChild(ui.hint('"Bujji, let\'s play Bujji says!" = I call Simon Says as Bujji and judge with my camera when I can see everyone (voice only when I can\'t).'));
  }, 88);
})();
