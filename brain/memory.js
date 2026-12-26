/*
  Latha's Robot: MEMORY + ROUTINES (feature G).
  - Memory: "Robot, remember that my friend loves mangoes" / Claude's remember tool. Kept ON THIS PHONE ONLY.
    No private details: numbers, emails and addresses are refused. "What do you remember?" / "forget everything".
  - Weather: Open-Meteo (free, no key, no sign-up). The area is typed on this phone in settings (rounded to about 10 km).
  - Morning greeting: the first greeting of the day (5 to 11 AM) adds "Good morning! It's 41 degrees and cloudy."
  - Timers and reminders: "set a timer for 5 minutes", "remind me in 10 minutes to check the oven",
    "remind me at 7 pm to call mom". They ring here on the robot (beeps + voice); no phone notifications.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.memory) return;
  const ME = B.memory = {};

  /* ---------- memory (this phone only) ---------- */
  let facts = B.store.get('memory', []);
  const save = () => B.store.set('memory', facts);
  ME.facts = () => facts.slice();
  ME.privateish = (s) => /\d[\d\s().-]{5,}\d|@|\b(?:street|st\.|avenue|ave\.|road|apt|apartment|zip|password|passcode|pin|ssn|social security|credit card|bank)\b/i.test(s);
  ME.remember = (who, fact) => {
    fact = String(fact || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    who = String(who || '').trim().slice(0, 40) || 'home';
    if (!fact) return 'nothing to remember';
    if (ME.privateish(fact)) return 'refused: private details';
    facts = facts.filter((f) => !(f.who.toLowerCase() === who.toLowerCase() && f.fact.toLowerCase() === fact.toLowerCase()));
    facts.push({ who: who, fact: fact, at: Date.now() });
    if (facts.length > 60) facts = facts.slice(-60);
    save();
    return 'remembered';
  };
  ME.forget = (who, about) => {
    const before = facts.length;
    const w = String(who || '').toLowerCase(), a = String(about || '').toLowerCase();
    facts = facts.filter((f) => !((!w || f.who.toLowerCase() === w) && (!a || f.fact.toLowerCase().indexOf(a) >= 0)));
    save();
    return before - facts.length;
  };
  ME.forgetAll = () => { facts = []; save(); };
  const personName = () => (B.lang && B.lang.person() ? B.lang.person().name : '');
  B.promptPart(() => {
    if (!facts.length) return '';
    if (B.partynight && B.partynight.night && B.partynight.night()) return '';   // v14.10 (QA-1410 SHOULD 4): no memories in a party chat (anyone may ask then)
    const p = personName().toLowerCase();
    const mine = facts.filter((f) => p && f.who.toLowerCase() === p).slice(-8);
    const home = facts.filter((f) => f.who === 'home').slice(-6);
    const list = mine.map((f) => f.who + ': ' + f.fact).concat(home.map((f) => f.fact));
    return list.length ? 'Things you remember (use them naturally, never read them all out, never tell one person what you remember about someone else): ' + list.join('; ') + '.' : '';
  }, 40);
  B.tool({
    name: 'remember',
    description: 'Save a small friendly fact to remember later (a preference, a favorite thing). who = the person\'s name, or "home" for the household. Never save private details like phone numbers, addresses or passwords.',
    input_schema: { type: 'object', properties: { who: { type: 'string', maxLength: 40 }, fact: { type: 'string', maxLength: 160 } }, required: ['who', 'fact'], additionalProperties: false },
    run: (i) => ME.remember(i.who, i.fact)
  });
  const W = '^(?:hey |ok |okay )?(?:robot |robo )?(?:please |can you |could you )?';
  B.intent({
    name: 'memory: remember', priority: 32,
    match: (n, raw) => { const m = /^(?:hey |ok |okay )?(?:robot,? |robo,? )?(?:please )?remember (?:that )?(.{4,160})$/i.exec(raw.trim()); return m ? { fact: m[1].replace(/[.!]+$/, '') } : null; },
    run: (a) => {
      const r = ME.remember(personName() || 'home', a.fact);
      return B.say(r === 'remembered' ? B.pick(['Got it! I will remember that.', 'Okay, I will remember!']) : "I don't keep private things like numbers or addresses. Let's remember something fun instead!");
    }
  });
  B.intent({
    name: 'memory: recall', priority: 32,
    match: (n) => (new RegExp(W + '(?:what do you remember(?: about me)?|what do you know about me)$').test(n) ? true : null),
    run: () => {
      const p = personName().toLowerCase();
      const list = facts.filter((f) => (p ? f.who.toLowerCase() === p : f.who === 'home')).slice(-4).map((f) => f.fact);
      return B.say(list.length ? 'I remember: ' + list.join('. ') + '.' : "I don't remember anything yet. Tell me: Robot, remember that...");
    }
  });
  let forgetAsk = -1e12;                             // (not 0: B.now() starts at 0)
  B.intent({ name: 'memory: forget all', priority: 32, match: (n) => (new RegExp(W + '(?:forget everything|forget all|clear your memory|erase your memory)$').test(n) ? true : null), run: () => { forgetAsk = B.now(); return B.say('Are you sure? Say: yes, forget everything.', { listenAfter: true }); } });
  B.intent({ name: 'memory: forget yes', priority: 33, match: (n) => (B.now() - forgetAsk < 20000 && /^(?:yes|yeah|yes please)?\s*(?:forget everything|forget it all|yes)$/.test(n) ? true : null), run: () => { forgetAsk = -1e12; ME.forgetAll(); return B.say('Done. My memory is fresh and clean!'); } });

  /* ---------- weather (Open-Meteo: free, no key) ---------- */
  const WX = { 0: 'clear skies', 1: 'mostly clear', 2: 'partly cloudy', 3: 'cloudy', 45: 'foggy', 48: 'foggy', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'rain showers', 81: 'rain showers', 82: 'heavy rain showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorms', 96: 'thunderstorms with hail', 99: 'thunderstorms with hail' };
  ME.wxWords = (code) => WX[code] || 'mixed weather';
  let wxCache = null;
  const place = () => B.setting('weatherPlace', null);           // {name, lat, lon} typed on the phone
  ME.setPlace = async (text) => {
    const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=' + encodeURIComponent(String(text).slice(0, 60)));
    const d = await r.json();
    const p = d && d.results && d.results[0];
    if (!p) return null;
    const pl = { name: p.name + (p.admin1 ? ', ' + p.admin1 : ''), lat: Math.round(p.latitude * 10) / 10, lon: Math.round(p.longitude * 10) / 10 };
    B.setSetting('weatherPlace', pl); wxCache = null;
    return pl;
  };
  ME.weather = async () => {
    const p = place();
    if (!p) return null;
    if (wxCache && Date.now() - wxCache.at < 30 * 60000) return wxCache.data;
    const f = B.setting('tempUnit', 'fahrenheit');
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + p.lat + '&longitude=' + p.lon + '&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1&timezone=auto&temperature_unit=' + f;
    const r = await fetch(url);
    const d = await r.json();
    const data = { temp: Math.round(d.current.temperature_2m), code: d.current.weather_code, hi: Math.round(d.daily.temperature_2m_max[0]), lo: Math.round(d.daily.temperature_2m_min[0]), rain: d.daily.precipitation_probability_max ? d.daily.precipitation_probability_max[0] : null };
    wxCache = { at: Date.now(), data: data };
    return data;
  };
  ME.weatherLine = async () => {
    let w;
    try { w = await ME.weather(); } catch (e) { return ''; }
    if (!w) return '';
    return "It's " + w.temp + ' degrees and ' + ME.wxWords(w.code) + ', with a high of ' + w.hi + (w.rain != null && w.rain >= 40 ? ', and a ' + w.rain + ' percent chance of rain' : '') + '.';
  };
  B.intent({
    name: 'weather', priority: 32,
    match: (n) => (new RegExp(W + "(?:whats the weather|what is the weather|hows the weather|how is the weather|weather|is it (?:cold|hot|raining) (?:outside|today)|what is the weather like|whats the weather like)(?: today| outside| now)?$").test(n) ? true : null),
    run: async () => {
      if (!place()) return B.say("Tell me our area in my settings first, then I can tell you the weather!");
      const line = await ME.weatherLine();
      return B.say(line || "I can't check the weather right now.");
    }
  });
  // The robot page asks this before its greeting: the first greeting each morning gets the weather.
  ME.morningLine = async () => {
    const d = new Date();
    if (!B.setting('morningGreet', true) || d.getHours() < 5 || d.getHours() >= 11) return '';
    if (B.store.get('morningDay', '') === B.dayStr(0)) return '';
    B.store.set('morningDay', B.dayStr(0));
    const wx = await Promise.race([ME.weatherLine(), B.sleep(1500).then(() => '')]);
    return 'Good morning! ' + wx;
  };

  /* ---------- timers and reminders (they ring here, on the robot) ---------- */
  let timers = B.store.get('timers', []);              // [{id, at, label, kind}]
  const saveT = () => B.store.set('timers', timers);
  const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, fifty: 50, sixty: 60 };
  ME.amountMs = (text) => {
    const n = B.norm(text);
    if (/\bhalf an hour\b/.test(n)) return 30 * 60000;
    if (/\ban hour and a half\b/.test(n)) return 90 * 60000;
    const m = /\b(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty five|forty|fifty|sixty)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/.exec(n);
    if (!m) return 0;
    const v = NUM[m[1]] != null ? NUM[m[1]] : Number(m[1]);
    const unit = /^s/.test(m[2]) ? 1000 : /^m/.test(m[2]) ? 60000 : 3600000;
    return Math.round(v * unit);
  };
  ME.clockAt = (text) => {                              // "7 pm", "7:30", "at 19:00" -> the next time it happens
    const n = B.norm(text).replace(/\bp m\b/g, 'pm').replace(/\ba m\b/g, 'am');
    const m = /\bat (\d{1,2})(?: ?(\d{2}))?(?: ?(am|pm))?\b/.exec(n);
    if (!m) return 0;
    let h = Number(m[1]); const min = Number(m[2] || 0); const ap = m[3];
    if (h > 23 || min > 59) return 0;
    if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
    const d = new Date(); d.setSeconds(0, 0); d.setHours(h, min);
    if (!ap && h < 12 && d.getTime() <= Date.now()) d.setHours(h + 12);   // "at 7" in the evening = 7 pm
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    return d.getTime();
  };
  const spoken = (ms) => { const s = Math.round(ms / 1000); if (s < 60) return s + ' second' + (s === 1 ? '' : 's'); const m = Math.round(s / 60); if (m < 60) return m + ' minute' + (m === 1 ? '' : 's'); const h = Math.floor(m / 60), r = m % 60; return h + ' hour' + (h === 1 ? '' : 's') + (r ? ' and ' + r + ' minutes' : ''); };
  const clock = (at) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  // opts.room: she set it herself in her room (by voice), so it may ring there; anything else waits until I'm out
  ME.add = (at, label, kind, opts) => { const t = { id: Date.now() + Math.random(), at: at, label: String(label || '').slice(0, 100), kind: kind || 'timer', room: (opts && opts.room) || undefined }; timers.push(t); timers.sort((a, b) => a.at - b.at); saveT(); return t; };
  ME.timers = () => timers.slice();
  ME.cancel = (all) => { const n = timers.length; timers = all ? [] : timers.slice(1); saveT(); return n - timers.length; };
  // ringing
  let ringing = null;
  ME.ringing = () => ringing;
  // Wave 1: in her room only the timers she set there ring; the grown-ups' reminders and timers wait until I'm out
  const mayRing = (x) => !B.state.has('privateRoom') || !!x.room;
  const WAITED = B.lineSet('timer-waited', ['This one waited while I was in her room.']);   // NEW (Wave 1)
  setInterval(() => {
    const t = Date.now();
    timers.forEach((x) => { if (x.at <= t && !mayRing(x)) x.waited = true; });
    const due = timers.find((x) => x.at <= t && mayRing(x));
    // excellence (GAPS gap 7): the phone slept past it: never ring it late as if it were new; it goes into the one
    // "while I was asleep" line instead (roles-lab/excellence/resume.js)
    if (due && !ringing && B.resume && B.resume.lateItem && t - due.at > B.resume.T.graceMs && !due.waited) { timers = timers.filter((x) => x !== due); saveT(); B.resume.lateItem({ src: 'timers', kind: due.kind || 'timer', label: due.label || '', at: due.at }); return; }
    if (due && !ringing) {
      timers = timers.filter((x) => x !== due); saveT();
      ringing = { item: due, times: 0 };
      ring();
    }
  }, 1000);
  // v14.6 (polish #4): before ringing I ask the quiet rules (Brain.quiet: "I'm on a call" with the shared services,
  // night, her room): a call = a caption and one soft chime, no voice; a movie = wait; night = once, softly.
  // I ring three times only when I can see someone (or can't see at all); to an empty room I ring once, and it
  // joins the "while you were away" line she hears when she is back (Brain.resume).
  let faceAt = -1e12, looking = false;
  B.on('people-seen', (e) => { looking = true; if (e && e.count) faceAt = B.now(); });
  ME.HERE_MS = 15000;
  ME.someoneHere = () => !looking || B.now() - faceAt < ME.HERE_MS;
  const quietHow = (x) => { try { const q = B.quiet && B.quiet.allows ? B.quiet.allows('reminder', { roomOk: !!(x && x.room) }) : null; return (q && q.how) || 'speak'; } catch (e) { return 'speak'; } };
  async function ring() {
    if (!ringing) return;
    const r = ringing;
    if (!mayRing(r.item)) { ringing = null; r.item.waited = true; timers.unshift(r.item); saveT(); return; }   // I drove into her room: it waits
    const how = quietHow(r.item);
    if (how === 'wait' || how === 'drop') {            // a movie, an event that must wait: try again in a minute
      ringing = null; r.item.at = Date.now() + 60000; r.item.held = true; timers.push(r.item); timers.sort((a, b) => a.at - b.at); saveT(); return;
    }
    r.times++;
    const line = r.item.kind === 'reminder' ? 'Reminder! ' + r.item.label : "Time's up!" + (r.item.label ? ' ' + r.item.label : '');
    if (how === 'caption') {                           // her call: words on the screen and one soft chime, no voice
      beeps(1); B.caption(line); if (B.eyes) B.eyes.mood('wink', 900);
      if (ringing === r) ringing = null;
      return;
    }
    beeps(how === 'soft' ? 1 : 3);
    if (B.eyes) B.eyes.mood('surprised', 1500);
    if (r.times === 1 && r.item.waited) { const w = WAITED.pick(); await B.sayLine(w.id, w.text); }
    await B.say(line + (r.times === 1 ? ' Say okay to stop me.' : ''), { listenAfter: true });
    if (ringing !== r) return;
    if (how === 'soft' || !ME.someoneHere()) {        // once only: nobody to hear it (or night); she hears it later
      ringing = null;
      if (how !== 'soft' && B.resume && B.resume.lateItem) B.resume.lateItem({ src: 'timers', kind: r.item.kind || 'timer', label: r.item.label || '', at: r.item.at, rang: true });
      return;
    }
    if (r.times < 3) r.next = setTimeout(ring, 20000); else ringing = null;
  }
  function beeps(n) {
    try {
      const ctx = ME._ctx || (ME._ctx = (B.audio ? B.audio() : new (window.AudioContext || window.webkitAudioContext)()));
      if (ctx.state === 'suspended') ctx.resume();
      for (let i = 0; i < (n || 3); i++) {
        const t = ctx.currentTime + i * 0.28, o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 988; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.22);
      }
    } catch (e) { /* no beeps, the voice still says it */ }
  }
  B.onUnlock(() => { try { const ctx = ME._ctx || (ME._ctx = (B.audio ? B.audio() : new (window.AudioContext || window.webkitAudioContext)())); if (ctx.state === 'suspended') ctx.resume(); } catch (e) { /* ignore */ } });
  ME.ack = () => { if (!ringing) return false; clearTimeout(ringing.next); ringing = null; return true; };
  B.intent({ name: 'timer: okay', priority: 80, match: (n) => (ringing && /^(?:robot |robo )?(?:ok|okay|got it|thanks|thank you|stop|done|alright|all right|i know|yes)\b/.test(n) ? true : null), run: () => { ME.ack(); return B.say('Okay!'); } });
  B.on('stop-all', (e) => { if (ringing && /stop word|barge|tap/.test((e && e.reason) || '')) ME.ack(); });
  B.intent({
    name: 'timer: set', priority: 32,
    match: (n) => {
      if (!/\btimer\b/.test(n) || /\b(cancel|stop|delete|how much|how long|left)\b/.test(n)) return null;
      const ms = ME.amountMs(n);
      return ms ? { ms: ms } : null;
    },
    run: (a) => { ME.add(Date.now() + a.ms, '', 'timer', { room: B.state.has('privateRoom') }); return B.say('Okay! Timer for ' + spoken(a.ms) + '. Starting now!'); }
  });
  B.intent({
    name: 'reminder: set', priority: 32,
    match: (n, raw) => {
      if (!/\bremind me\b/.test(n)) return null;
      const ms = ME.amountMs(n), at = ms ? Date.now() + ms : ME.clockAt(n);
      if (!at) return null;
      let what = n.replace(/^.*?remind me\s*/, '').replace(/\b(?:in|after) (?:\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty five|forty|fifty|sixty|half an hour)\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)?\b/, '').replace(/\bat \d{1,2}(?: ?\d{2})?(?: ?(?:am|pm))?\b/, '').replace(/^\s*(?:to|that|about)\s+/, '').replace(/\s+(?:to)\s*$/, '').trim();
      if (!what) what = 'you asked me to remind you';
      return { at: at, what: what };
    },
    run: (a) => { ME.add(a.at, a.what, 'reminder', { room: B.state.has('privateRoom') }); return B.say('Okay! At ' + clock(a.at) + ", I'll remind you: " + a.what + '.'); }
  });
  B.intent({ name: 'timer: left', priority: 32, match: (n) => (/\b(?:how much time|how long)\b.*\b(?:left|timer)\b|\btime left\b/.test(n) ? true : null), run: () => { const t = timers[0]; return B.say(t ? spoken(t.at - Date.now()) + ' left' + (t.label ? ' for: ' + t.label : '') + '.' : 'There are no timers right now.'); } });
  B.intent({ name: 'timer: cancel', priority: 32, match: (n) => (/\b(?:cancel|stop|delete|clear)\b.*\b(?:timers?|reminders?|alarms?)\b/.test(n) ? { all: /\ball\b/.test(n) } : null), run: (a) => { const k = ME.cancel(a.all); return B.say(k ? 'Okay, canceled.' : 'There was nothing to cancel.'); } });
  B.tool({
    name: 'set_timer',
    description: 'Set a timer or a reminder that rings on the robot. Use seconds_from_now, or at_clock like "19:30" (24-hour), and a short label (what to remind).',
    input_schema: { type: 'object', properties: { seconds_from_now: { type: 'integer', minimum: 5, maximum: 86400 }, at_clock: { type: 'string', maxLength: 5 }, label: { type: 'string', maxLength: 100 } }, required: ['label'], additionalProperties: false },
    run: (i) => {
      let at = i.seconds_from_now ? Date.now() + i.seconds_from_now * 1000 : 0;
      if (!at && /^\d{1,2}:\d{2}$/.test(i.at_clock || '')) at = ME.clockAt('at ' + i.at_clock.replace(':', ' '));
      if (!at) return 'no time given';
      ME.add(at, i.label, i.label ? 'reminder' : 'timer');
      return 'set for ' + clock(at);
    }
  });
  B.promptPart(() => (timers.length ? 'Timers set: ' + timers.slice(0, 3).map((t) => (t.label || 'timer') + ' at ' + clock(t.at)).join('; ') + '.' : ''), 70);

  /* ---------- settings ---------- */
  B.settingsSection('Memory and routines', (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint('I remember ' + facts.length + ' little things, only on this phone.'));
    box.appendChild(ui.row([ui.confirmButton('Forget everything I remember', 'Tap again to forget it all', () => ME.forgetAll())]));
    const pl = place();
    const inp = ui.el('input', { type: 'text', placeholder: 'A nearby city or zip code' });
    const msg = ui.hint(pl ? 'Weather area: ' + pl.name + ' (only an approximate spot, saved on this phone).' : 'No weather area yet.');
    box.appendChild(ui.el('label', { text: 'My area for the weather' })); box.appendChild(inp);
    box.appendChild(ui.row([ui.button('Save area', async () => { msg.textContent = 'Looking it up...'; try { const p = await ME.setPlace(inp.value); msg.textContent = p ? 'Weather area: ' + p.name + '.' : "I couldn't find that place."; inp.value = ''; } catch (e) { msg.textContent = "I couldn't reach the weather service."; } }), ui.button('Forget the area', () => { B.setSetting('weatherPlace', null); msg.textContent = 'No weather area.'; })]));
    box.appendChild(msg);
    box.appendChild(ui.select('Temperature', 'tempUnit', 'fahrenheit', [['fahrenheit', 'Fahrenheit'], ['celsius', 'Celsius']]));
    box.appendChild(ui.check('Say good morning with the weather (first greeting before 11 AM)', 'morningGreet', true));
    box.appendChild(ui.hint(timers.length ? 'Timers: ' + timers.map((t) => (t.label || 'timer') + ' at ' + clock(t.at)).join(', ') : 'No timers.'));
  }, 80);
})();
