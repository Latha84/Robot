/*
  Bujji: THE DAUGHTER'S HELPER (her main reason for Bujji). On a schedule, Bujji goes to her daughter's room and,
  in a fun way (never nagging), reminds her to drink water, take a break from gadgets and move around. At night it
  runs a gentle BEDTIME ROUTINE (30 and 15 minutes before, then "gadgets off, brush teeth, sweet dreams").
  - Schedule (settings, owner only): every N minutes between two times, or fixed times; QUIET times (school, class);
    bedtime for school nights (9:30 PM) and weekends/holidays (10:00 PM); "Bujji, tonight is a holiday" shifts tonight.
  - Getting there: a learned ROUTE ("Bujji, learn the way to her room", see routes.js). No route: I remind from
    where I am (or mom carries me in).
  - At the room: a soft knock, a hello, then one fun nudge in turn: 5 sips of water / a 1-minute stretch-and-dance
    challenge with a beat / an eyes break (look out of the window, count 3 things). "Done" = a streak cheer;
    "later" = I come back in 10 minutes (twice at most), then I kindly say I'll let mom know.
  - PRIVACY (she is a child and is NOT enrolled): during a visit and the whole time I am in her room, no face
    recognition, no photos, no camera pictures to Claude, no landmark picture of her room. The car's distance
    sensor and the edge guard keep me safe. I keep only times, the streak counts and short notes for mom, on this phone.
  - "Tells mom": a short note I say to Latha the next time I see her (or when she asks "how is she doing?"),
    and optionally on her private captions page. No phone notifications, no messages.
  - Needs: the phone stays on the car, charging, with this page open (Safari keeps the screen on while it is open).
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.kid) return;
  const K = B.kid = {};
  const set = (n, d) => B.setting(n, d);

  /* ---------- time helpers (B.clock() is the real clock; tests use a pretend one) ---------- */
  const mins = (hhmm) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  // v14.6 (polish #5): whole minutes (a note made at 9:30 and a few seconds said "9:30.0166 PM")
  const hhmm = (m) => { m = ((Math.floor(m) % 1440) + 1440) % 1440; const h = Math.floor(m / 60), mm = m % 60; return (h % 12 || 12) + ':' + String(mm).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
  const dayOf = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const nowMin = (d) => d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  // "08:00-15:00 Mon-Fri" / "17:00-18:00 Tue Thu" / "13:00-14:00" (every day) -> [{from, to, days:[0..6]}]
  // Wave 1 (M1): "8:00 AM - 3:00 PM" works; "3:30-5:00" (a one-digit hour from 1 to 6, no AM/PM) is the afternoon;
  // "22:00-06:00" goes over midnight (two parts).
  const AP = '(a\\.?m\\.?|p\\.?m\\.?)';
  K.parseQuiet = (text) => [].concat.apply([], String(text || '').split(/[\n;]+/).map((line) => {
    const m = new RegExp('(\\d{1,2}:\\d{2})\\s*' + AP + '?\\s*(?:-|to|\u2013)\\s*(\\d{1,2}:\\d{2})\\s*' + AP + '?\\s*(.*)$', 'i').exec(line.trim());
    if (!m) return [];
    let days = [];
    const words = m[5].toLowerCase().replace(/,/g, ' ');
    const range = /\b(sun|mon|tue|wed|thu|fri|sat)\w*\s*-\s*(sun|mon|tue|wed|thu|fri|sat)\w*/.exec(words);
    if (range) { let a = DAYS.indexOf(range[1]); const b = DAYS.indexOf(range[2]); for (let i = 0; i < 7; i++) { days.push(a); if (a === b) break; a = (a + 1) % 7; } }
    (words.match(/\b(sun|mon|tue|wed|thu|fri|sat)\w*/g) || []).forEach((w) => { const i = DAYS.indexOf(w.slice(0, 3)); if (i >= 0 && days.indexOf(i) < 0) days.push(i); });
    if (/weekdays?/.test(words)) days = days.concat([1, 2, 3, 4, 5]);
    if (/weekends?/.test(words)) days = days.concat([0, 6]);
    const h24 = mins(m[1]) >= 13 * 60 || mins(m[3]) >= 13 * 60 || /^0/.test(m[1]) || /^0/.test(m[3]);
    const conv = (hm, ap) => {
      let v = mins(hm); const h = Math.floor(v / 60);
      if (ap) { const pm = /p/i.test(ap); if (pm && h < 12) v += 720; if (!pm && h === 12) v -= 720; }
      else if (!m[2] && !m[4] && !h24 && h >= 1 && h <= 6) v += 720;     // "3:30-5:00": the afternoon
      return v;
    };
    const from = conv(m[1], m[2]), to = conv(m[3], m[4]), d = days.length ? days : [0, 1, 2, 3, 4, 5, 6];
    if (from == null || to == null || from === to) return [];
    return from < to ? [{ from: from, to: to, days: d }] : [{ from: from, to: 1440, days: d }, { from: 0, to: to, days: d }];
  }));

  /* ---------- settings (owner only to change) ---------- */
  K.on = () => !!set('kidOn', false);
  K.name = () => String(set('kidName', '') || '').trim();
  K.lang = () => set('kidLang', 'en');
  K.roomRoute = () => String(set('kidRoute', '') || '');
  K.schoolNights = () => { const v = set('kidSchoolNights', '0,1,2,3,4'); return String(v).split(',').map(Number).filter((x) => x >= 0 && x <= 6); };   // the nights before a school day
  // Tonight's bedtime in minutes after midnight. Wave 1 (M2): a bedtime before the wake time (like 00:00 or 00:30 on
  // New Year's Eve) means after midnight: 1440 and more.
  K.bedtime = (d) => {
    d = d || B.clock();
    const holiday = set('kidHoliday', '') === dayOf(d);
    const school = !holiday && K.schoolNights().indexOf(d.getDay()) >= 0;
    const bt = mins(school ? set('kidBedSchool', '21:30') : set('kidBedWeekend', '22:00'));
    return bt != null && bt < K.wake() ? bt + 1440 : bt;
  };
  K.wake = () => mins(set('kidWake', '07:00'));
  // "now" on the bedtime clock: after midnight but before the wake time counts as the night before (24:10 = 00:10)
  const nightMin = (d, bt) => { const t = nowMin(d); return bt >= 1440 && t < K.wake() ? t + 1440 : t; };
  K.asleep = (d) => {                               // after bedtime (+ the 10-minute good-night wait) until morning
    d = d || B.clock(); const t = nowMin(d), bt = K.bedtime(d);
    if (bt >= 1440) return t < K.wake() && t + 1440 >= bt + 12;
    return t >= bt + 12 || t < K.wake();
  };
  K.quietNow = (d) => {
    d = d || B.clock();
    const t = nowMin(d);
    if (K.asleep(d)) return true;
    return K.parseQuiet(set('kidQuiet', '08:00-15:00 Mon-Fri')).some((q) => q.days.indexOf(d.getDay()) >= 0 && t >= q.from && t < q.to);
  };
  // today's reminder times (minutes after midnight): fixed times, or every N minutes between two times
  K.slots = (d) => {
    d = d || B.clock();
    const fixed = String(set('kidTimes', '') || '').split(/[,\s]+/).map(mins).filter((x) => x != null);
    let list = fixed;
    if (!fixed.length) {
      const every = B.clamp(Number(set('kidEvery', '45')) || 45, 15, 240), a = mins(set('kidFrom', '15:30')), b = mins(set('kidTo', '20:30'));
      list = [];
      for (let t = a; t != null && b != null && t <= b; t += every) list.push(t);
    }
    const bt = K.bedtime(d);
    return list.filter((t) => t < bt - 40);           // nothing right before the bedtime visits
  };

  /* ---------- lines (all in BRAIN-PLAN.md for her OK; kid-safe, never shaming) ---------- */
  const T = (en, ta, te) => ({ en: en, ta: ta, te: te });
  K.LINES = {
    knock: [T('Knock knock! It is Bujji! Special delivery: a break for {name}!', ['டக் டக்! நான் புஜ்ஜி! {name}, ஒரு சின்ன பிரேக் டைம்!', 'Tak tak! Naan Bujji! {name}, oru chinna break time!'], ['టక్ టక్! నేను బుజ్జిని! {name}, చిన్న బ్రేక్ టైమ్!', 'Tak tak! Nenu Bujji ni! {name}, chinna break time!']),
      T('Knock knock! Bujji here, your favorite robot!', ['டக் டக்! உங்க ஃபேவரிட் ரோபோ புஜ்ஜி வந்தாச்சு!', 'Tak tak! Unga favorite robot Bujji vandhaachu!'], ['టక్ టక్! నీ ఫేవరెట్ రోబో బుజ్జి వచ్చేసింది!', 'Tak tak! Nee favorite robot Bujji vachesindi!']),
      T('Beep beep! Bujji is at your door, {name}!', ['பீப் பீப்! {name}, புஜ்ஜி உங்க கதவுகிட்ட!', 'Beep beep! {name}, Bujji unga kadhavu kitta!'], ['బీప్ బీప్! {name}, బుజ్జి నీ తలుపు దగ్గర!', 'Beep beep! {name}, Bujji nee talupu daggara!'])],
    water: [T("Water break! Let's see you take 5 sips!", ['தண்ணி பிரேக்! அஞ்சு சிப் குடிங்க பார்ப்போம்!', 'Thanni break! Anju sip kudinga paarpom!'], ['నీళ్ళు బ్రేక్! ఐదు సిప్స్ తాగు చూద్దాం!', 'Neellu break! Aidu sips taagu chuddam!']),
      T('Glug glug time! Five sips of water. Ready? Go!', ['குளுக் குளுக் டைம்! அஞ்சு சிப் தண்ணி. ரெடியா? ஸ்டார்ட்!', 'Gluk gluk time! Anju sip thanni. Ready-a? Start!'], ['గ్లగ్ గ్లగ్ టైమ్! ఐదు సిప్స్ నీళ్ళు. రెడీనా? స్టార్ట్!', 'Glug glug time! Aidu sips neellu. Ready-na? Start!']),
      T('Your brain loves water! Five sips, please!', ['உங்க மூளைக்கு தண்ணி ரொம்ப பிடிக்கும்! அஞ்சு சிப் ப்ளீஸ்!', 'Unga moolaikku thanni romba pidikkum! Anju sip please!'], ['నీ మెదడుకి నీళ్ళంటే చాలా ఇష్టం! ఐదు సిప్స్ ప్లీజ్!', 'Nee medaduki neellante chaala ishtam! Aidu sips please!'])],
    count: [T('One... two... three... four... five! Wow!', ['ஒன்னு... ரெண்டு... மூணு... நாலு... அஞ்சு! சூப்பர்!', 'Onnu... rendu... moonu... naalu... anju! Super!'], ['ఒకటి... రెండు... మూడు... నాలుగు... ఐదు! సూపర్!', 'Okati... rendu... moodu... naalugu... aidu! Super!'])],
    move: [T('Wiggle break! One minute of stretching and dancing. Copy me!', ['கொஞ்சம் மூவ் பண்ணலாம்! ஒரு நிமிஷம் ஸ்ட்ரெட்ச், டான்ஸ்!', 'Konjam move pannalaam! Oru nimisham stretch, dance!'], ['కొంచెం కదలదాం! ఒక నిమిషం స్ట్రెచ్, డాన్స్!', 'Konchem kadaladdam! Oka nimisham stretch, dance!']),
      T("Gadget nap time! Let's move for one minute!", ['கேட்ஜெட்டுக்கு ஒரு சின்ன தூக்கம்! ஒரு நிமிஷம் ஆடலாம்!', 'Gadget-ukku oru chinna thookkam! Oru nimisham aadalaam!'], ['గాడ్జెట్ కి చిన్న నిద్ర! ఒక నిమిషం ఆడదాం!', 'Gadget ki chinna nidra! Oka nimisham aadadaam!'])],
    movesay: [T('Reach up high!', ['மேல கை தூக்குங்க!', 'Mela kai thookkunga!'], ['చేతులు పైకి ఎత్తు!', 'Chetulu paiki ettu!']), T('Touch your toes!', ['கால் விரல தொடுங்க!', 'Kaal viral-a thodunga!'], ['కాలి వేళ్ళు తాకు!', 'Kaali vellu taaku!']),
      T('Wiggle wiggle!', ['விக்கிள் விக்கிள்!', 'Wiggle wiggle!'], ['విగిల్ విగిల్!', 'Wiggle wiggle!']), T('Jump like a frog!', ['தவளை மாதிரி குதிங்க!', 'Thavalai maadhiri kudhinga!'], ['కప్పలా ఎగురు!', 'Kappala egiru!']),
      T('Spin around slowly!', ['மெதுவா சுத்துங்க!', 'Medhuvaa suthunga!'], ['మెల్లిగా తిరుగు!', 'Melliga tirugu!']), T('Shake your hands!', ['கைய நல்லா ஆட்டுங்க!', 'Kaiya nallaa aattunga!'], ['చేతులు ఊపు!', 'Chetulu oopu!'])],
    eyes: [T('Eyes break! Look out of the window and count 3 things you can see!', ['கண்ணுக்கு ரெஸ்ட்! ஜன்னல் வழியா பாத்து, மூணு விஷயம் எண்ணுங்க!', 'Kannukku rest! Jannal vazhiyaa paathu, moonu vishayam ennunga!'], ['కళ్ళకి రెస్ట్! కిటికీ లోంచి చూసి, మూడు విషయాలు లెక్క పెట్టు!', 'Kallaki rest! Kitiki lonchi chusi, moodu vishayalu lekka pettu!']),
      T('Rest your eyes! Find 3 things far away. Ready? Look!', ['கண்ணுக்கு ரெஸ்ட்! தூரத்துல மூணு விஷயம் கண்டுபிடிங்க!', 'Kannukku rest! Dhoorathula moonu vishayam kandupidinga!'], ['కళ్ళకి రెస్ట్! దూరంగా మూడు విషయాలు వెతుకు!', 'Kallaki rest! Dooranga moodu vishayalu vetuku!'])],
    ask: [T("Say done when you finish, or later if you need a minute!", ["முடிஞ்சதும் 'done' சொல்லுங்க, இல்லனா 'later'!", "Mudinjathum 'done' sollunga, illana 'later'!"], ["అయిపోయాక 'done' చెప్పు, లేదా 'later'!", "Ayipoyaka 'done' cheppu, leda 'later'!"])],
    done: [T('Yay! {n} {kind} today, champion!', ['சூப்பர்! இன்னைக்கு {n} {kind}, சாம்பியன்!', 'Super! Innaikku {n} {kind}, champion!'], ['సూపర్! ఇవాళ {n} {kind}, ఛాంపియన్!', 'Super! Ivala {n} {kind}, champion!']),
      T("High five! That's {n} {kind} today!", ['ஹை ஃபைவ்! இன்னைக்கு {n} {kind}!', 'High five! Innaikku {n} {kind}!'], ['హై ఫైవ్! ఇవాళ {n} {kind}!', 'High five! Ivala {n} {kind}!']),
      T('You did it! {n} {kind} today. You are a superstar!', ['செஞ்சிட்டீங்க! இன்னைக்கு {n} {kind}. நீங்க சூப்பர் ஸ்டார்!', 'Senjitteenga! Innaikku {n} {kind}. Neenga super star!'], ['చేసేశావ్! ఇవాళ {n} {kind}. నువ్వు సూపర్ స్టార్!', 'Chesesav! Ivala {n} {kind}. Nuvvu super star!'])],
    later: [T("Okay! I'll come back in 10 minutes.", ['சரி! பத்து நிமிஷத்துல திரும்பி வரேன்!', 'Sari! Pathu nimishathula thirumbi varen!'], ['సరే! పది నిమిషాల్లో మళ్ళీ వస్తాను!', 'Sare! Padi nimishallo malli vastaanu!']),
      T('No problem! See you in 10 minutes!', ['பரவாயில்லை! பத்து நிமிஷத்துல பாக்கலாம்!', 'Paravaillai! Pathu nimishathula paakkalaam!'], ['పర్వాలేదు! పది నిమిషాల్లో కలుద్దాం!', 'Parvaledu! Padi nimishallo kaluddam!'])],
    back: [T("I'm back! Ready now?", ['நான் திரும்ப வந்துட்டேன்! இப்போ ரெடியா?', 'Naan thirumba vandhutten! Ippo ready-a?'], ['మళ్ళీ వచ్చాను! ఇప్పుడు రెడీనా?', 'Malli vachanu! Ippudu ready-na?'])],
    mom: [T("Okay, no worries! I'll let mom know. Maybe next time!", ['பரவாயில்லை! அம்மா கிட்ட சொல்லிடுறேன். அடுத்த தடவை!', 'Paravaillai! Amma kitta solliduren. Adutha thadavai!'], ['పర్వాలేదు! అమ్మకి చెప్తాను. నెక్స్ట్ టైమ్!', 'Parvaledu! Amma ki cheptaanu. Next time!'])],
    bed30: [T('30 minutes to bedtime, time to finish up!', ['தூங்க இன்னும் முப்பது நிமிஷம்! முடிக்க ஆரம்பிங்க!', 'Thoonga innum muppadhu nimisham! Mudikka aarambinga!'], ['నిద్రకి ఇంకా ముప్పై నిమిషాలు! ముగించడం మొదలుపెట్టు!', 'Nidraki inka muppai nimishalu! Muginchadam modalupettu!']),
      T('Half an hour till bedtime! Start finishing up, {name}!', ['அரை மணி நேரத்துல தூக்கம்! {name}, முடிக்க ஆரம்பிங்க!', 'Arai mani nerathula thookkam! {name}, mudikka aarambinga!'], ['అరగంటలో నిద్ర! {name}, ముగించడం మొదలుపెట్టు!', 'Aragantalo nidra! {name}, muginchadam modalupettu!'])],
    bed15: [T('15 minutes! Start wrapping up your game!', ['இன்னும் பதினஞ்சு நிமிஷம் தான்! கேம முடிக்க ஆரம்பிங்க!', 'Innum padhinanju nimisham dhaan! Game-a mudikka aarambinga!'], ['పదిహేను నిమిషాలు! గేమ్ ముగించు!', 'Padihenu nimishalu! Game muginchu!']),
      T('Fifteen minutes to bedtime. Save your game!', ['தூங்க பதினஞ்சு நிமிஷம். கேம சேவ் பண்ணுங்க!', 'Thoonga padhinanju nimisham. Game-a save pannunga!'], ['నిద్రకి పదిహేను నిమిషాలు. గేమ్ సేవ్ చెయ్యి!', 'Nidraki padihenu nimishalu. Game save cheyyi!'])],
    bed0: [T('Bedtime! Gadgets off, brush teeth, sweet dreams!', ['தூங்க நேரம்! கேட்ஜெட் ஆஃப், பல் தேச்சு, ஸ்வீட் ட்ரீம்ஸ்!', 'Thoonga neram! Gadget off, pal thecchu, sweet dreams!'], ['నిద్ర సమయం! గాడ్జెట్ ఆఫ్, పళ్ళు తోముకో, స్వీట్ డ్రీమ్స్!', 'Nidra samayam! Gadget off, pallu tomuko, sweet dreams!']),
      T("It's sleepy time! Gadgets off, teeth brushed, into bed!", ['தூக்க நேரம்! கேட்ஜெட் ஆஃப், பல் தேச்சு, படுக்கைக்கு போங்க!', 'Thookka neram! Gadget off, pal thecchu, padukkaikku ponga!'], ['నిద్ర టైమ్! గాడ్జెట్ ఆఫ్, పళ్ళు తోముకుని, మంచం ఎక్కు!', 'Nidra time! Gadget off, pallu tomukuni, mancham ekku!'])],
    askNight: [T("Say good night Bujji when you're in bed!", ["படுத்ததும் 'good night Bujji' சொல்லுங்க!", "Paduthadhum 'good night Bujji' sollunga!"], ["పడుకున్నాక 'good night Bujji' చెప్పు!", "Padukunnaka 'good night Bujji' cheppu!"])],
    night: [T('Good night, {name}! Sweet dreams. See you in the morning!', ['குட் நைட் {name}! நல்லா தூங்குங்க!', 'Good night {name}! Nallaa thoongunga!'], ['గుడ్ నైట్ {name}! హాయిగా నిద్రపో!', 'Good night {name}! Haayiga nidrapo!']),
      T('Sleep tight! Bujji is turning the lights down... beep... boop... good night!', ['நல்லா தூங்குங்க! புஜ்ஜி லைட்ட குறைக்குது... பீப்... பூப்... குட் நைட்!', 'Nallaa thoongunga! Bujji light-a kuraikkudhu... beep... boop... good night!'], ['హాయిగా పడుకో! బుజ్జి లైట్లు తగ్గిస్తోంది... బీప్... బూప్... గుడ్ నైట్!', 'Haayiga paduko! Bujji lights taggistondi... beep... boop... good night!'])],
    five: [T('Five more minutes? Okay, just five! Then lights out.', ['இன்னும் அஞ்சு நிமிஷமா? சரி, அஞ்சு மட்டும் தான்!', 'Innum anju nimishamaa? Sari, anju mattum thaan!'], ['ఇంకో ఐదు నిమిషాలా? సరే, ఐదు మాత్రమే!', 'Inko aidu nimishala? Sare, aidu maatrame!'])],
    ignored: [T("Okay, I'll let mom know. Sweet dreams!", ['சரி, அம்மா கிட்ட சொல்றேன். நல்லா தூங்குங்க!', 'Sari, amma kitta solren. Nallaa thoongunga!'], ['సరే, అమ్మకి చెప్తాను. హాయిగా నిద్రపో!', 'Sare, amma ki cheptaanu. Haayiga nidrapo!'])]
  };
  const KIND = { water: ['water break', 'water breaks'], move: ['move break', 'move breaks'], eyes: ['eye break', 'eye breaks'] };   // said in English in all three languages (people mix it in)
  const kindWord = (kind, n) => (KIND[kind] || KIND.water)[n === 1 ? 0 : 1];
  const PET = { en: 'superstar', ta: 'kanna', te: 'bangaaram' };
  K.line = (group, vars) => {
    const lang = K.lang(), list = K.LINES[group];
    const i = list.indexOf(B.vary('kid:' + group, list)), t = list[i];
    const pickL = (x) => (typeof x === 'string' ? x : (B.lang ? B.lang.line(lang, { native: x[0], roman: x[1] }) : x[1]));
    let text = lang === 'en' || !t[lang] ? t.en : pickL(t[lang]);
    vars = Object.assign({ name: K.name() || PET[lang] || PET.en }, vars || {});
    text = text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : '')).replace(/\s+([!?.,])/g, '$1').replace(/\s{2,}/g, ' ').trim();
    return { id: 'kid-' + group + '-' + (i + 1) + (lang === 'en' ? '' : '-' + lang), text: text };
  };
  const say = (group, vars, opts) => { const l = K.line(group, vars); return B.sayLine(l.id, l.text, opts); };

  /* ---------- sounds: a soft knock, a 1-minute beat, a short lullaby (made by the phone, no files) ---------- */
  let ctx = null;
  B.onUnlock(() => { try { if (!ctx) ctx = (B.audio ? B.audio() : new (window.AudioContext || window.webkitAudioContext)()); if (ctx.state === 'suspended') ctx.resume(); } catch (e) { ctx = null; } });
  K.played = [];
  const tones = [];                              // scheduled sounds (so a STOP can silence them)
  const tone = (f, at, dur, vol, type) => {
    if (!ctx) return;
    try { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at; o.type = type || 'sine'; o.frequency.setValueAtTime(f, t); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur + 0.05);
      tones.push(o); o.onended = () => { const i = tones.indexOf(o); if (i >= 0) tones.splice(i, 1); }; } catch (e) { /* no sound */ }
  };
  K.knock = () => { K.played.push('knock'); [0, 0.22, 0.44].forEach((t) => tone(140, t, 0.12, 0.5, 'triangle')); return B.sleep(K.fast ? 5 : 800); };
  K.beat = (ms) => { K.played.push('beat'); if (!ctx) return; for (let t = 0; t < ms / 1000; t += 0.5) { tone(110, t, 0.12, 0.4, 'square'); if ((t * 2) % 2 === 1) tone(660, t, 0.05, 0.15, 'triangle'); } };
  K.lullaby = () => { K.played.push('lullaby'); const n = [262, 262, 392, 392, 440, 440, 392, 349, 349, 330, 330, 294, 294, 262]; n.forEach((f, i) => tone(f, i * 0.6 + (i === 6 || i === 13 ? 0.3 : 0), 0.55, 0.12)); return B.sleep(K.fast ? 5 : 9500); };
  // Wave 1 (I7): the 1-minute beat and the lullaby are scheduled ahead; a STOP silences them at once
  K.stopSounds = () => { tones.forEach((o) => { try { o.stop(); } catch (e) { /* done already */ } }); tones.length = 0; K.played.push('silenced'); };

  /* ---------- today's record (on this phone only: times, counts, short notes for mom) ---------- */
  let rec = B.store.get('kidDay', null);
  const today = () => {
    const d = dayOf(B.clock());
    if (!rec || rec.day !== d) { rec = { day: d, streak: { water: 0, move: 0, eyes: 0 }, done: [], visits: 0, notes: [], bed: {} }; B.store.set('kidDay', rec); }
    return rec;
  };
  const saveRec = () => B.store.set('kidDay', rec);
  K.today = () => JSON.parse(JSON.stringify(today()));
  K.resetToday = () => { rec = null; today(); };
  const note = (text) => {
    const r = today();
    const n = { at: hhmm(nowMin(B.clock())), text: text, told: false };
    r.notes.push(n); r.notes = r.notes.slice(-10); saveRec();
    B.emit('kid-note', n);
    if (B.setting('kidCaption', false)) { try { const c = B.car.api(); if (c && c.caption) c.caption('Bujji helper note (' + n.at + '): ' + text, 'en'); } catch (e) { /* ignore */ } }
  };
  K.notes = () => today().notes.slice();
  K.report = () => {
    const r = today(), s = r.streak;
    const parts = ['Today: ' + s.water + ' water ' + (s.water === 1 ? 'break' : 'breaks') + ', ' + s.move + ' move ' + (s.move === 1 ? 'break' : 'breaks') + ', ' + s.eyes + ' eye ' + (s.eyes === 1 ? 'break' : 'breaks') + '.'];
    const untold = r.notes.filter((n) => !n.told);
    if (untold.length) { parts.push('Notes: ' + untold.map((n) => 'at ' + n.at + ', ' + n.text).join(' ')); untold.forEach((n) => { n.told = true; }); saveRec(); }
    return parts.join(' ');
  };

  /* ---------- privacy while I am in her room ---------- */
  // Wave 1 (I2): "in her room" is kept on this phone, so a page reload (Safari does that to heavy tabs) keeps
  // privacy on while I am still standing in her room ("fail private"). Also kept: did I drive there, how long I stay,
  // a waiting snooze, and whether a person stopped me (then I wait for them or the next scheduled step).
  let drove = false, stayUntil = 0, parked = false, snooze = null, partial = false, stuck = false;
  const wallOf = (mono) => (mono === Infinity ? 'inf' : mono ? Date.now() + (mono - B.now()) : 0);
  const monoOf = (wall) => (wall === 'inf' ? Infinity : wall ? B.now() + (wall - Date.now()) : 0);
  const saveRoom = () => B.store.set('kidRoom', B.state.has('privateRoom') || snooze ? { inRoom: B.state.has('privateRoom'), drove: drove, stayUntil: wallOf(stayUntil), parked: parked, partial: partial, stuck: stuck,
    snooze: snooze ? { kind: snooze.kind, at: wallOf(snooze.at), snoozes: snooze.snoozes } : null, at: Date.now() } : null);
  const inRoom = (on) => {
    B.state.set('privateRoom', !!on);
    if (B.eyes) B.eyes.badge('kid', on ? 'Helper visit' : null, '#9dffb0');
    if (!on) { drove = false; stayUntil = 0; parked = false; partial = false; stuck = false; }
    saveRoom();
  };
  K.inRoom = () => B.state.has('privateRoom');
  (function restore() {
    const s = B.store.get('kidRoom', null);
    if (!s) return;
    drove = !!s.drove; stayUntil = monoOf(s.stayUntil); parked = !!s.parked; partial = !!s.partial; stuck = !!s.stuck;
    snooze = s.snooze ? { kind: s.snooze.kind, at: monoOf(s.snooze.at), snoozes: s.snooze.snoozes || 0 } : null;
    if (s.inRoom) { B.state.set('privateRoom', true); B.log('helper: I was in her room before the page reloaded: privacy stays on'); setTimeout(() => { if (B.eyes && B.state.has('privateRoom')) B.eyes.badge('kid', 'Helper visit', '#9dffb0'); }, 0); }
  })();
  // she (or settings) told me I am on my home spot: I am out of her room
  B.on('route-home', () => { if (B.state.has('privateRoom') && !visiting) { B.log('helper: home spot again: privacy off'); inRoom(false); } });

  // Wave 1 (C3): in her room only an ALLOW-LIST of my own on-phone commands runs (helper answers, stop, time, jokes,
  // timers, music controls...). Everything else gets a friendly no: anything with the camera, and anything that would
  // need Claude (nothing at all goes to Claude in her room; talk.js and the robot page refuse it too).
  K.PRIVATE_OK = /^(?:stop everything|stop: idle|stop: no game|greet: good morning|greet: good night|owner: (?:gate|who is boss)|kid: (?!private room).+|table: (?:on|off)|charged|battery question|praise|loyal to Latha|screen: close|repeat|time|date|joke|riddle|riddle answer|fun fact|compliment|coin|dice|pick a number|rock paper scissors|rps pick|calculator|convert units|spell|countdown days|help|name|timer(?:: .+)?|music: (?:pause|resume|stop|next|louder|quieter|volume n|what song|stop dancing)|video: (?:bigger|smaller|back to face)|route: (?:at home|go home|home yes)|list: (?:add|read|remove)|game: (?:stop|quiz answer)|referee: (?:done|stop|stop game|times up)|see: stop following|photo: stop|gossip: off|translator: off|tutor: stop|mode|errand: reply)$/;
  const CAMERA_ASK = /\b(photo|photos|picture|pictures|pic|selfie|camera|video of|what do you see|what can you see|who is this|whos this|who am i|who do you see|look at (?:this|me|my)|find (?:my|the)|follow me|homework|scan|freeze|hide and seek)\b/;
  let prScan = false;
  B.intent({ name: 'kid: private room', priority: 97,
    match: (n, raw, ctx) => {
      if (!B.state.has('privateRoom') || prScan || (ctx && ctx.prPass)) return null;
      let target = '';
      prScan = true;
      try { target = B.whichIntent(raw || n, { ownerPass: true, prPass: true }); } finally { prScan = false; }
      if (target && K.PRIVATE_OK.test(target)) return null;
      if (!target && !CAMERA_ASK.test(n)) return null;     // plain talk: it would go to Claude, and that is refused kindly
      return { camera: CAMERA_ASK.test(n) || /^(?:see|photo|take a photo|who is this|who am I|tutor: homework|referee|fun: bujji says|game: hide)/.test(target) };
    },
    run: (a) => { const l = (a.camera ? PRIVATE_CAM : PRIVATE_OTHER).pick(); return B.sayLine(l.id, l.text); } });
  const PRIVATE_CAM = B.lineSet('kid-privateno', ['No pictures in here! This room is private.', 'My camera is resting in this room. Privacy first!']);
  const PRIVATE_OTHER = B.lineSet('kid-privateother', ["I can't do that in here. Right now I'm just your helper!", "Not in here! Ask me again when I'm back on my spot."]);   // NEW (Wave 1)
  K.privateTalkLine = () => PRIVATE_OTHER.pick();

  /* ---------- waiting for her answer ("done", "later", "good night") ---------- */
  let waiting = null;                          // {kinds: 'nudge'|'night', resolve, timer}
  K.ANSWER_MS = 2 * 60000;
  const answer = (kind, ms) => new Promise((resolve) => {
    if (waiting) { clearTimeout(waiting.timer); waiting.resolve('replaced'); }
    const me = waiting = { kind: kind, resolve: (v) => { if (waiting === me) waiting = null; clearTimeout(me.timer); resolve(v); } };
    me.timer = setTimeout(() => me.resolve('none'), ms || K.ANSWER_MS);
  });
  K.waiting = () => (waiting ? waiting.kind : '');
  B.wantOpenEars(() => !!waiting);            // she doesn't need to say "Bujji" to answer
  const DONE = /^(?:(?:ok |okay |yes |yeah )?(?:i am |im |i )?(?:done|did it|finished|all done|done it|i drank|i did|i stretched|i looked|ready|yes)|ok(?:ay)?|yes|yeah|mudinjathu|mudinchu|aipoyindi|ayipoyindi|ayindi)(?: bujji)?$/;
  const LATER = /^(?:(?:not now|later|in a minute|one minute|wait|five more minutes|5 more minutes|after this|after my game|busy|no|not yet|appuram|aprom|tarvata|taruvata)(?: please)?(?: bujji)?)+$/;
  const NIGHT = /^(?:good ?night(?: bujji)?|night night|im in bed|i am in bed|in bed|okay good ?night|done|ok(?:ay)?)$/;
  B.intent({
    name: 'kid: answer', priority: 95, open: true,
    match: (n) => {
      if (!waiting || n.split(' ').length > 7) return null;
      if (waiting.kind === 'night') { if (NIGHT.test(n)) return { a: 'night' }; if (LATER.test(n)) return { a: 'later' }; return null; }
      if (LATER.test(n)) return { a: 'later' };
      if (DONE.test(n)) return { a: 'done' };
      return null;
    },
    run: (a) => { if (waiting) waiting.resolve(a.a); return 'answered'; }
  });

  /* ---------- a visit ---------- */
  let visiting = null;
  K.visiting = () => !!visiting;
  K.parked = () => parked;
  K.CHALLENGE_MS = 60000;
  K.fast = false;                              // tests: shorter pauses
  const canDrive = () => K.roomRoute() && B.routes && B.routes.get(K.roomRoute()) && B.car.available() && !(B.sensors && B.sensors.table && B.sensors.table());
  // Wave 1 (C3): before I go to her room, the party ears go off (the gossip reporter and the translator), with a notice
  async function earsOff() {
    const TR = B.translator;
    if (!TR) return;
    const g = TR.gossipOn && TR.gossipOn(), t = TR.on && TR.on();
    if (!g && !t) return;
    if (g) TR.stopGossip(false);
    if (t) TR.stop(false);
    const l = EARS_OFF.pick(); await B.sayLine(l.id, l.text);
  }
  const EARS_OFF = B.lineSet('kid-earsoff', ["I'm off to say hi to her, so my party ears are off now. Ask me again when I'm back!"]);   // NEW (Wave 1)
  // v14.8 (errands.js, R8): mom's message to her room is a helper trip with the same privacy as a visit. On: the party
  // ears go off (with the notice), privacy is on from the moment I leave until I am back on my home spot ("fail
  // private": a STOP or a wall on the way leaves it on, and a reload keeps it), and I never leave by myself (no leave
  // timer: the errand drives me back, or a person carries me). Off: only when I never left my home spot.
  K.errandPrivacy = async (on) => {
    if (!on) { if (!visiting) inRoom(false); return false; }
    await earsOff();
    inRoom(true);
    drove = false; partial = true; parked = false; stayUntil = Infinity;
    saveRoom();
    return true;
  };
  async function goThere() {
    if (B.state.has('privateRoom') && (drove || parked || partial)) return true;   // already in (or near) her room: between bedtime visits, after "later", after a reload
    await earsOff();
    inRoom(true);
    drove = false; partial = false;
    // Wave 1 (I2): drive only from my home spot (the route checks), and never while another skill drives me
    if (canDrive() && !B.movingSkill()) {
      const r = await B.routes.go(K.roomRoute(), { quiet: true, noCamera: true, speed: 40, auto: true });
      drove = !!r.ok;
      // stopped partway (a STOP, an edge, a wall): I may be at her door or inside, so privacy stays on ("fail private")
      if (!r.ok && !/^(?:not at start|table|no car|bedtime|unknown|asked)$/.test(r.why || '')) partial = true;
      if (!r.ok) B.log('helper: the way to her room stopped (' + r.why + '): reminding from here');
    }
    saveRoom();
    return true;
  }
  // back to my home spot. If the way back can't be driven (stopped partway, not sure where I am), I stay private and
  // wait: a person carries me home ("Bujji, you're on your home spot"), and mom gets a note.
  async function goHome() {
    stayUntil = 0;
    if (drove || partial) {
      const r = drove && B.routes && B.car.available() ? await B.routes.goBack(K.roomRoute(), { quiet: true, auto: true }) : { ok: false, why: drove ? 'no car' : 'partway' };
      if (!r.ok) {
        if (!stuck) note("I couldn't drive back from her room, so I'm waiting there. Please carry me to my home spot and say: Bujji, you're on your home spot.");
        stuck = true; parked = true; drove = false; partial = true; saveRoom();
        return false;
      }
    }
    inRoom(false);
    return true;
  }
  K.stuck = () => stuck;
  K.nextKind = () => {
    const kinds = String(set('kidKinds', 'water,move,eyes')).split(',').filter((k) => K.LINES[k]);
    return kinds.length ? kinds[today().visits % kinds.length] : 'water';
  };
  // (Wave 1, I7: after each line I check that this visit is still on, so a STOP really ends the talking too)
  async function nudge(kind, again, me) {
    const on = () => visiting === me;
    if (again) await say('back');
    else { await K.knock(); if (!on()) return; await say('knock'); }
    if (!on()) return;
    await say(kind);
    if (!on()) return;
    if (kind === 'water') { await B.sleep(K.fast ? 5 : 1500); if (!on()) return; await say('count'); }
    if (kind === 'move') {
      if (B.eyes) B.eyes.tempo(120);
      K.beat(K.CHALLENGE_MS);
      const end = B.now() + K.CHALLENGE_MS;
      while (B.now() < end && on()) { await B.sleep(Math.min(K.fast ? 30 : 10000, end - B.now())); if (B.now() < end && on()) { if (B.eyes) B.eyes.mood('wiggle', 900); await say('movesay'); } }
      if (B.eyes) B.eyes.tempo(0);
    }
    if (kind === 'eyes') await B.sleep(K.fast ? 5 : 15000);
    if (!on()) return;
    await say('ask', null, { listenAfter: true });
  }
  // A person stopped a visit (Wave 1, I7): it counts like a "later" (so the snooze limit and mom's note still hold),
  // I stay where I am (privacy stays on in her room) and do not drive away by myself until the next scheduled step.
  function stoppedVisit(me) {
    const n = (me.snoozes || 0) + 1;
    if (n > 2) { note('the ' + kindWord(me.kind, 1) + ' visit was stopped after two snoozes.'); const r = today(); r.visits++; saveRec(); }
    else { snooze = { kind: me.kind, at: B.now() + K.SNOOZE_MS, snoozes: n }; stayUntil = snooze.at + 60000; }
    if (!drove && !parked && !partial) inRoom(false);   // I reminded from where I was: not in her room
    else { parked = true; saveRoom(); }
    return 'stopped';
  }
  // One reminder visit: kind = 'water' | 'move' | 'eyes'
  K.visit = async (kind, opts) => {
    opts = opts || {};
    if (visiting) return 'busy';
    if (K.asleep()) return 'asleep';            // never into her room after bedtime
    kind = kind || K.nextKind();
    const me = visiting = { kind: kind, snoozes: opts.snoozes || 0 };
    parked = false;                              // a scheduled step: I may drive home afterwards again
    try {
      await goThere();
      if (visiting !== me) return me.stopped ? stoppedVisit(me) : 'stopped';
      await nudge(kind, !!opts.again, me);
      if (visiting !== me) return me.stopped ? stoppedVisit(me) : 'stopped';
      const a = await answer('nudge');
      if (visiting !== me || a === 'stopped') return me.stopped ? stoppedVisit(me) : 'stopped';
      if (a === 'done') {
        const r = today(); r.streak[kind]++; r.visits++; r.done.push(hhmm(nowMin(B.clock()))); saveRec();
        if (B.eyes) B.eyes.mood('victory', 2000);
        await say('done', { n: r.streak[kind], kind: kindWord(kind, r.streak[kind]) });
        await goHome();                            // still "visiting" until I am back on my spot
        return 'done';
      }
      // "later" or no answer: come back in 10 minutes (twice at most), then a kind note for mom
      if (me.snoozes >= 2) {
        const r = today(); r.visits++; saveRec();
        await say('mom');
        note('she skipped the ' + kindWord(kind, 1) + ' after two snoozes' + (a === 'none' ? ' (no answer the third time).' : '.'));
        await goHome();
        return 'told mom';
      }
      if (a === 'later') await say('later');
      snooze = { kind: kind, at: B.now() + K.SNOOZE_MS, snoozes: me.snoozes + 1 };
      stayUntil = snooze.at + 60000;
      if (!drove) inRoom(false);                 // I reminded from where I was: not in her room
      saveRoom();
      visiting = null;
      return 'snoozed';
    } finally { if (visiting === me) visiting = null; }
  };
  K.SNOOZE_MS = 10 * 60000;
  K.snoozed = () => (snooze ? Object.assign({}, snooze) : null);

  /* ---------- bedtime: 30 and 15 minutes before, then good night (and quiet until morning) ---------- */
  K.bedVisit = async (step) => {
    const r = today();
    if (r.bed[step]) return 'already';
    r.bed[step] = true; saveRec();
    if (visiting) return 'busy';
    const me = visiting = { kind: 'bed' + step };
    parked = false;
    const stopped = () => {                     // a person stopped the bedtime visit: stay put, privacy on, a note for mom
      if (step === 0) note('the good-night visit was stopped.');   // v14.6: the note already says when ("at 9:30 PM, ...")
      if (drove || parked || partial) { parked = true; if (step) stayUntil = Infinity; saveRoom(); } else inRoom(false);
      return 'stopped';
    };
    try {
      await goThere();                          // at 30 minutes before, I go to her room and stay until good night
      if (visiting !== me) return me.stopped ? stopped() : 'stopped';
      if (step === 30 || step === 15) {
        await K.knock(); if (visiting !== me) return me.stopped ? stopped() : 'stopped';
        await say(step === 30 ? 'bed30' : 'bed15');
        visiting = null;
        if (drove) { stayUntil = Infinity; saveRoom(); } else inRoom(false);   // in her room: I stay until good night
        return 'said';
      }
      await K.knock();
      if (visiting !== me) return me.stopped ? stopped() : 'stopped';
      await say('bed0');
      if (visiting !== me) return me.stopped ? stopped() : 'stopped';
      await say('askNight', null, { listenAfter: true });
      let a = await answer('night', K.NIGHT_MS);
      if (a === 'later' && !r.bed.five && visiting === me) { r.bed.five = true; saveRec(); await say('five', null, { listenAfter: true }); a = await answer('night', K.NIGHT_MS); }
      if (visiting !== me || a === 'stopped') return me.stopped ? stopped() : 'stopped';
      if (a === 'night') {
        if (B.eyes) B.eyes.mood('love', 2000);
        await say('night');
        if (B.setting('kidLullaby', true)) await K.lullaby();
        r.bed.goodnight = true; saveRec();
        if (visiting !== me) return me.stopped ? stopped() : 'stopped';   // stopped during the lullaby: I stay put
      } else {
        await say('ignored');
        note('no good night by ' + hhmm(K.bedtime() + 10) + ' (bedtime ' + hhmm(K.bedtime()) + ').');
      }
      // staying in her room for the night: privacy stays on all night (Wave 1: never off while I may be in her room)
      if (B.setting('kidGoHomeAtNight', true)) await goHome(); else if (drove || partial || parked) { parked = true; stayUntil = Infinity; saveRoom(); } else inRoom(false);
      return a === 'night' ? 'good night' : 'told mom';
    } finally { if (visiting === me) visiting = null; }
  };
  K.NIGHT_MS = 10 * 60000;

  /* ---------- the schedule: checked every 20 seconds (no driving into her room after bedtime) ---------- */
  K.busyNow = () => B.busy() || !!(B.routes && (B.routes.replaying() || B.routes.learning())) || !!B.hostState().speaking || !!B.hostState().thinking;
  K.tick = () => {
    if (!K.on() || visiting) return '';
    const d = B.clock(), r = today(), bt = K.bedtime(d), t = nightMin(d, bt);
    // bedtime steps (each once a day, if not too late)
    for (const step of [30, 15, 0]) {
      const at = bt - step;
      if (!r.bed[step] && t >= at && t < at + 8 && !(step && t >= bt)) { if (K.busyNow() && step) return ''; K.bedVisit(step); return 'bed' + step; }
    }
    if (K.asleep(d) || t >= bt - 40) {
      if (snooze) { note('she asked for later on a ' + kindWord(snooze.kind, 1) + ', and then it was almost bedtime.'); snooze = null; saveRoom(); }   // M3: mom hears about it
      return '';
    }
    if (snooze && B.now() >= snooze.at) {
      if (K.quietNow(d) || K.busyNow()) return '';
      const s = snooze; snooze = null;
      K.visit(s.kind, { again: true, snoozes: s.snoozes }); return 'again';
    }
    if (snooze || K.quietNow(d)) return '';
    const slot = K.slots(d).filter((x) => x <= t && t < x + 10 && r.done.indexOf('slot' + x) < 0).pop();
    if (slot == null || K.busyNow()) return '';
    r.done.push('slot' + slot); saveRec();
    K.visit(K.nextKind()); return 'visit';
  };
  setInterval(() => { try { K.tick(); } catch (e) { B.log('helper: ' + e.message); } }, 20000);
  // leave her room if a snooze ran long (or the bedtime stay is over). Never right after a person's STOP (parked):
  // then I wait for the next scheduled step or for a person (Wave 1, I7).
  K.leaveCheck = () => { if (!visiting && B.state.has('privateRoom') && !snooze && !parked && stayUntil !== Infinity && B.now() > stayUntil) { goHome(); return true; } return false; };
  setInterval(() => K.leaveCheck(), 30000);
  B.on('stop-all', (e) => {
    const reason = (e && e.reason) || '';
    if (!B.personStop(reason)) return;
    K.stopSounds();
    if (visiting) { visiting.stopped = true; visiting = null; if (waiting) waiting.resolve('stopped'); }
    if (B.state.has('privateRoom') && (drove || partial)) { parked = true; saveRoom(); }
  });
  B.skill({ id: 'helper visit', busy: () => !!visiting, stop: () => { if (visiting) { visiting.stopped = true; visiting = null; if (waiting) waiting.resolve('stopped'); } } });
  // "wait" while she is answering = "later", not a STOP (Wave 1, I7)
  B.wantSoftWait(() => !!waiting && !(B.car.status() && B.car.status().moving));
  if (B.owner && B.owner.classes) ['kid: answer', 'kid: private room'].forEach((n) => B.owner.classes.ALWAYS.add(n));   // her answers always pass the owner gate

  /* ---------- keep the screen on while the helper is on (Safari 16.4+) ---------- */
  let lock = null;
  K.wakeLock = async () => {
    if (!K.on() || lock || !('wakeLock' in navigator) || document.hidden) return !!lock;
    try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch (e) { lock = null; }
    return !!lock;
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) K.wakeLock(); });
  B.on('unlocked', () => K.wakeLock());

  /* ---------- for mom ---------- */
  // When the owner shows up (owner.js sees her face), I tell her any new notes, once.
  B.on('owner-seen', () => {
    const untold = today().notes.filter((n) => !n.told);
    if (!untold.length || K.busyNow() || K.inRoom()) return;
    untold.forEach((n) => { n.told = true; }); saveRec();
    B.say('Quick helper note: ' + untold.map((n) => 'at ' + n.at + ', ' + n.text).join(' '));
  });
  const W = '^(?:robot |robo )?(?:please )?';
  B.intent({ name: 'kid: holiday', priority: 46, match: (n) => (new RegExp(W + '(?:tonight is a holiday|its a holiday tonight|it is a holiday tonight|no school tomorrow|tomorrow is a holiday|holiday tonight)$').test(n) ? true : null),
    run: () => { B.setSetting('kidHoliday', dayOf(B.clock())); return B.say('Yay, a holiday! Tonight\'s bedtime is ' + hhmm(K.bedtime()) + '.'); } });
  B.intent({ name: 'kid: report', priority: 46, match: (n) => { const nm = B.norm(K.name()).replace(/[^\p{L}\p{N} ]/gu, ''); return new RegExp(W + '(?:how is (?:she|my daughter|my girl|the kid' + (nm ? '|' + nm : '') + ') doing|any (?:helper )?(?:news|notes)|helper report|did she drink (?:her )?water|how many water breaks)$', 'u').test(n) ? true : null; },
    run: () => B.say(K.report()) });
  B.intent({ name: 'kid: visit now', priority: 46, match: (n) => (new RegExp(W + '(?:go )?(?:remind (?:her|my daughter)|do a (?:water|helper) (?:break|visit)|water break (?:for her|now)|helper visit)(?: now)?$').test(n) ? true : null),
    run: () => (K.asleep() ? B.say("It's past her bedtime. No visits until the morning!") : (K.visit(), 'visit')) });
  B.intent({ name: 'kid: helper on', priority: 46, match: (n) => (new RegExp(W + '(?:start|turn on) (?:the )?(?:helper|reminders|water reminders)$').test(n) ? true : null), run: () => { B.setSetting('kidOn', true); K.wakeLock(); return B.say('Helper on! I will remind her on her schedule.'); } });
  B.intent({ name: 'kid: helper off', priority: 46, match: (n) => (new RegExp(W + '(?:stop|turn off|pause) (?:the )?(?:helper|reminders|water reminders)(?: for today)?$').test(n) ? true : null), run: () => { B.setSetting('kidOn', false); snooze = null; return B.say('Helper off. No reminders until you turn it on again.'); } });

  /* ---------- settings (owner only: unlock with her face) ---------- */
  K.unlockedUntil = 0;
  B.settingsSection("Daughter's helper", (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint('Reminders in her room: water, a gadget break to move around, an eyes break, and a gentle bedtime routine. She is never recognized by face, and nothing is photographed or recorded in her room. Keep the phone on the car, charging, with this page open.'));
    const body = ui.el('div');
    const build = () => {
      body.textContent = '';
      // Wave 1 (I5): one lock for the owner's settings (owner mode, faces, the helper): unlocked only by her face,
      // her secret phrase, or a 10-second hold (owner.js); with no way to check her at all, nothing is locked.
      const locked = B.owner && B.owner.settingsLocked ? B.owner.settingsLocked() : false;
      if (locked) {
        const msg = ui.hint('Locked: only Latha can change the helper.');
        msg.style.minHeight = '4.2em';              // v14.8b: room for its longest line, so the button below never moves
        body.appendChild(msg);
        body.appendChild(ui.button('Unlock (look at my camera)', async () => { msg.textContent = 'Looking for you...'; const ok = await B.owner.unlockSettings(); if (ok) build(); else msg.textContent = "I couldn't see you. Look straight at my camera and try again, or unlock in \"Owner mode\" above."; }, true));
        body.appendChild(ui.hint(K.on() ? 'Helper is ON. Next bedtime: ' + hhmm(K.bedtime()) + '.' : 'Helper is OFF.'));
        if (K.inRoom()) body.appendChild(ui.hint('Right now I think I am in her room (privacy on).'));
        return;
      }
      const time = (label, name, def) => { const i = ui.el('input', { type: 'time' }); i.value = set(name, def); i.addEventListener('change', () => B.setSetting(name, i.value)); return ui.el('div', {}, [ui.el('label', { text: label }), i]); };
      const text = (label, name, def, ph) => { const i = ui.el('input', { type: 'text', placeholder: ph || '' }); i.value = set(name, def); i.addEventListener('change', () => B.setSetting(name, i.value.trim())); return ui.el('div', {}, [ui.el('label', { text: label }), i]); };
      body.appendChild(ui.check('Helper on', 'kidOn', false, () => K.wakeLock()));
      body.appendChild(text('Her name in my lines (optional, kept on this phone)', 'kidName', '', 'for example: her nickname'));
      body.appendChild(ui.select('My language for her', 'kidLang', 'en', [['en', 'English'], ['ta', 'Tamil'], ['te', 'Telugu']]));
      const routes = (B.routes ? B.routes.list() : []).map((r) => [r.name, r.name]);
      body.appendChild(ui.select('The way to her room (teach it first: "Bujji, learn the way to her room")', 'kidRoute', '', [['', 'No way: remind from where I am']].concat(routes)));
      body.appendChild(ui.select('Remind her every', 'kidEvery', '45', [['30', '30 minutes'], ['45', '45 minutes'], ['60', '1 hour'], ['90', '1.5 hours'], ['120', '2 hours']]));
      body.appendChild(time('From', 'kidFrom', '15:30')); body.appendChild(time('Until', 'kidTo', '20:30'));
      body.appendChild(text('Or exact times instead (like 16:00, 17:30, 19:00)', 'kidTimes', '', '16:00, 17:30'));
      body.appendChild(text('Quiet times (school, online classes), one per line or with ;', 'kidQuiet', '08:00-15:00 Mon-Fri', '08:00-15:00 Mon-Fri; 17:00-18:00 Tue Thu'));
      body.appendChild(time('Bedtime on school nights', 'kidBedSchool', '21:30'));
      body.appendChild(time('Bedtime on weekends and holidays', 'kidBedWeekend', '22:00'));
      body.appendChild(ui.select('School nights', 'kidSchoolNights', '0,1,2,3,4', [['0,1,2,3,4', 'Sunday to Thursday'], ['1,2,3,4', 'Monday to Thursday'], ['0,1,2,3,4,5,6', 'Every night']]));
      body.appendChild(time('Morning (quiet until then)', 'kidWake', '07:00'));
      const hol = ui.el('input', { type: 'checkbox' }); hol.checked = set('kidHoliday', '') === dayOf(B.clock());
      hol.addEventListener('change', () => B.setSetting('kidHoliday', hol.checked ? dayOf(B.clock()) : ''));
      body.appendChild(ui.el('label', { cls: 'check' }, [hol, ' Tonight is a holiday (weekend bedtime tonight only)']));
      body.appendChild(ui.check('Play a short soft lullaby after good night', 'kidLullaby', true));
      body.appendChild(ui.check('Go back to my spot after good night', 'kidGoHomeAtNight', true));
      body.appendChild(ui.check('Also show helper notes on my private captions page', 'kidCaption', false));
      body.appendChild(ui.hint('Today: ' + K.report().replace(/^Today: /, '')));
      if (K.inRoom()) body.appendChild(ui.row([ui.hint('I think I am in her room (privacy on).'), ui.button('I carried Bujji out of her room', () => { if (B.routes && B.routes.setWhere) B.routes.setWhere('home', 'carried out'); inRoom(false); build(); })]));
      body.appendChild(ui.row([ui.button('Try a visit now', () => K.visit()), ui.button('Lock again', () => { if (B.owner && B.owner.lockSettings) B.owner.lockSettings(); build(); })]));
    };
    build();
    box.appendChild(body);
  }, 14);
  B.promptPart(() => (K.inRoom() ? 'You are visiting the daughter of the house in her room as a friendly helper. She is a child: be warm, playful and brief; never mention cameras or photos; never shame her.' : ''), 14);
})();
