/*
  Latha's Robot: LANGUAGES (feature H): English, Tamil, Telugu.
  - Each person can have their own language (set on the phone with the face pack): guests Tamil, family Telugu, English always works.
  - Speaking: each sentence gets a voice that can read its letters (Tamil letters -> a Tamil voice, Telugu -> Telugu).
    If this phone has no Tamil/Telugu voice for web pages, Claude writes Tamil/Telugu in English letters ("Vanakkam!")
    and an Indian-English voice reads it. Fixed greetings can also be recorded clips loaded on the phone.
  - Listening: Safari must be told the language BEFORE it listens (no auto-detect). I listen in the person's language
    if this iPhone supports it, and fall back to Indian English when it doesn't (or when it hears nothing twice).
  - Spoken switches work in any language: "speak Tamil", "Tamil la pesu", "Telugu lo matladu", "speak English".
  - THE LANGUAGE RULE (12/22): each RECOGNIZED person hears only their own language, from the face pack's languages.txt
    ("Name: Language[, host]"). The owner gets English (settings: "ownerLang"). People I don't know, and kids: English,
    unless they speak Tamil or Telugu first (Tamil/Telugu letters, or a few common Tamil/Telugu words in English letters).
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.lang) return;
  const L = B.lang = {};
  const LANGS = L.LANGS = {
    en: { name: 'English', listen: 'en-US', voice: /^en[-_]us$/i, script: null },
    ta: { name: 'Tamil', listen: 'ta-IN', voice: /^ta([-_]|$)/i, script: /[\u0B80-\u0BFF]/ },
    te: { name: 'Telugu', listen: 'te-IN', voice: /^te([-_]|$)/i, script: /[\u0C00-\u0C7F]/ }
  };

  let session = '';                   // a spoken switch ("speak Tamil") for this chat
  let sessionAt = 0;
  let heardLang = 'en';               // the language of the last thing I heard (by its letters)
  let person = null;                  // {name, lang, role} from the face greeting
  let fallbackUntil = 0, misses = 0;  // native listening gave nothing: use English for a while
  const hear = B.store.get('hearOK', {});   // {ta: 'yes'|'no', te: ...}: can this phone's Safari listen in that language?

  // The language for a known person: the owner's own setting (English), else the face pack's language for them.
  L.langOf = (p) => {
    if (!p) return 'en';
    if (B.owner && B.owner.isOwnerName && B.owner.isOwnerName(p.name)) return B.setting('ownerLang', 'en');
    return LANGS[p.lang] ? p.lang : 'en';
  };
  L.setPerson = (p) => {
    const before = person ? person.name : '';
    person = p ? { name: p.name, lang: L.langOf(p), role: p.role || 'guest' } : null;
    if ((person ? person.name : '') !== before) { session = ''; heardLang = 'en'; }   // a new person: their own language, not the last one's
    misses = 0; fallbackUntil = 0;
  };
  L.person = () => person;
  L.scriptOf = (text) => (LANGS.ta.script.test(text) ? 'ta' : LANGS.te.script.test(text) ? 'te' : 'en');

  /* ---------- voices ---------- */
  let voices = [];
  const loadVoices = () => { try { const v = window.speechSynthesis && speechSynthesis.getVoices(); if (v && v.length) voices = v; } catch (e) { /* ignore */ } return voices; };
  L.setVoices = (v) => { voices = v || []; };
  L.voicesFor = (code) => { const re = code === 'in' ? /^en[-_]in$/i : LANGS[code].voice; return loadVoices().filter((v) => re.test(v.lang)); };
  const best = (list) => list.find((v) => /premium|enhanced/i.test(v.name + ' ' + v.voiceURI)) || list.find((v) => v.localService) || list[0] || null;
  L.hasVoice = (code) => code === 'en' || L.voicesFor(code).length > 0;
  // The voice for one sentence. Returns null when the page's own (English) voice is right.
  L.voiceFor = (text) => {
    const s = L.scriptOf(text);
    if (s !== 'en') return best(L.voicesFor(s));
    // English letters, but we're talking Tamil/Telugu in English letters: an Indian-English voice reads it better
    const r = L.replyLang();
    if (r !== 'en' && B.setting('indianVoiceForRoman', true)) {
      const ind = L.voicesFor('in'), men = ind.filter((v) => /^(?:Rishi|Microsoft Prabhat|Microsoft Ravi)\b/.test(v.name));   // v14.7: a male voice first
      return best(men.length ? men : ind);
    }
    return null;
  };
  L.langTagFor = (text) => { const s = L.scriptOf(text); return s === 'en' ? null : LANGS[s].listen; };

  /* ---------- listening language ---------- */
  L.canHear = (code) => (code === 'en' ? 'yes' : hear[code] || 'unknown');
  L.markHear = (code, ok) => { if (code === 'en') return; hear[code] = ok ? 'yes' : 'no'; B.store.set('hearOK', hear); };
  L.wantLang = () => (session && B.now() - sessionAt < 30 * 60000 ? session : (person && person.lang) || B.setting('defaultLang', 'en'));
  // What the recognizer should listen in, next turn.
  L.listenLang = () => {
    const code = L.wantLang();
    const accent = B.setting('englishAccent', 'en-US');
    if (code === 'en') return accent;
    if (B.now() < fallbackUntil) return 'en-IN';
    if (L.canHear(code) === 'no' || !B.setting('tryNativeListening', true)) return 'en-IN';
    return LANGS[code].listen;
  };
  // The robot page reports what came back from a listening turn in a given language.
  L.noteHeard = (text, listenedIn, error) => {
    const code = Object.keys(LANGS).find((k) => LANGS[k].listen === listenedIn) || 'en';
    if (error === 'language-not-supported') { L.markHear(code, false); B.log('this phone cannot listen in ' + LANGS[code].name); return; }
    let s = text ? L.scriptOf(text) : '';
    if (s === 'en' && text) s = L.guessRoman(text) || 'en';   // Tamil/Telugu said in English letters ("vanakkam", "ela unnaru")
    if (s) heardLang = s;
    if (code === 'en') { misses = 0; return; }
    if (s === code) { L.markHear(code, true); misses = 0; return; }
    // nothing, or English letters while listening in Tamil/Telugu: Safari probably fell back; after 2 misses use English
    misses++;
    if (misses >= 2) { fallbackUntil = B.now() + 10 * 60000; misses = 0; B.log('no ' + LANGS[code].name + ' words heard twice: listening in English for 10 minutes'); }
  };
  L.heardLang = () => heardLang;
  // A few words people only say in Tamil or Telugu (when Safari writes them in English letters). Two hits, or one strong one.
  const ROMAN = {
    ta: { strong: /\b(vanakkam|eppadi|irukkeenga|irukkinga|irukeenga|nandri|romba|enna (?:panreenga|pannreenga|achu)|saapteengala|sapteengala|pesunga|theriyuma|theriyum)\b/, weak: /\b(enna|illa|aamaa|aama|seri|sari|ponga|vaanga|naan|neenga|ungalukku|enakku|thaan|konjam|paravaillai|seekiram)\b/g },
    te: { strong: /\b(namaskaram|ela unnaru|ela unnav|bagunnara|baagunnara|bagunnava|dhanyavadalu|emiti|enti (?:sangathi|sangati)|matladu|maatladu|cheppandi|tinnara|bhojanam)\b/, weak: /\b(enti|ledu|avunu|randi|chala|chaala|nenu|meeru|nuvvu|kaadu|kavali|bagundi|baagundi|inka|ikkada)\b/g }
  };
  L.guessRoman = (text) => {
    const n = B.norm(text);
    for (const code of ['ta', 'te']) {
      const r = ROMAN[code];
      if (r.strong.test(n) || (n.match(r.weak) || []).length >= 2) return code;
    }
    return '';
  };

  /* ---------- which language I answer in ---------- */
  L.replyLang = () => {
    if (session && B.now() - sessionAt < 30 * 60000) return session;   // someone asked: "speak Tamil", "speak English"
    if (person && person.lang) return person.lang;        // a recognized person: only their own language
    if (heardLang !== 'en') return heardLang;            // someone I don't know spoke Tamil/Telugu: answer in it
    return B.setting('defaultLang', 'en');
  };
  B.promptPart(() => {
    const r = L.replyLang();
    const who = person ? 'You are talking with ' + person.name + '.' : '';
    if (r === 'en') return who;
    const n = LANGS[r].name;
    const script = L.hasVoice(r)
      ? 'Write it in ' + n + ' script.'
      : 'Write the ' + n + ' in English letters (for example "' + (r === 'ta' ? 'Vanakkam! Eppadi irukkeenga?' : 'Namaskaram! Ela unnaru?') + '"), because my voice can only read English letters.';
    // v14.8c (TAMIL-CHECK.md section 4 A): Tamil always in the respectful forms, never the "friends at home" ones
    const how = r === 'ta'
      ? ' Speak simple, warm, everyday spoken Tamil, the way a polite young person talks to family friends and elders at a party. Always use the respectful forms: neenga, unga, ungalukku, and verbs that end in -nga (sollunga, vaanga, saappidunga, irukkeenga). Never use nee, un, unakku, da, di, vaa, po, machan or other slang. For grown-ups you may end with -nga (Seri-nga, Romba nandri-nga). Use spoken words (paathadhula, not paarthadhil).' +
        (L.hasVoice(r) ? '' : ' Write Tamil in English letters with long vowels doubled (vaanga, saappaadu) and "l" for the "zh" sound (vaalthukkal).') +
        ' Mix in common English words where people naturally do. '
      : ' Answer in simple, everyday spoken ' + n + ', the way friends talk at home, mixing in common English words where people naturally do. ';
    return who + how + script +
      ' What people say reaches you through a speech recognizer that may only write English letters, so ' + n + ' words may look odd; guess kindly what they meant.' +
      ' If someone asks for English, answer in English.';
  }, 30);

  /* ---------- spoken switches ---------- */
  const SWITCH = [
    [/\b(?:speak|talk|answer|reply)(?: in| to me in| with me in)? tamil\b|\btamil(?: la| le| il)? (?:pesu|pesunga|pesungal|pesa)\b|தமிழ்/, 'ta'],
    [/\b(?:speak|talk|answer|reply)(?: in| to me in| with me in)? telugu\b|\btelugu ?(?:lo|lone)? (?:matladu|maatlaadu|matladandi|maatlaadandi|cheppu)\b|తెలుగు/, 'te'],
    [/\b(?:speak|talk|answer|reply)(?: in| to me in| with me in)? english\b|\benglish(?: la| le| lo)? (?:pesu|pesunga|matladu|maatlaadu|matladandi)\b|ஆங்கில|ఇంగ్లీష్/, 'en']
  ];
  L.switchTo = (code, forPerson) => {
    session = code; sessionAt = B.now(); heardLang = code; fallbackUntil = 0; misses = 0;
    if (forPerson && person && B.faces && B.faces.setLang) B.faces.setLang(person.name, code);
    if (B.host.setListenLang) B.host.setListenLang(L.listenLang());
  };
  const SWITCH_SAY = {
    ta: { native: 'சரி! இனிமே தமிழ்ல பேசுறேன்!', roman: 'Sari! Inime Tamil-la pesuren!' },
    te: { native: 'సరే! ఇప్పటి నుంచి తెలుగులో మాట్లాడతాను!', roman: 'Sare! Ippati nunchi Telugu-lo maatlaadataanu!' },
    en: { native: 'Okay! I will speak English now.', roman: 'Okay! I will speak English now.' }
  };
  L.line = (code, obj) => (code === 'en' || L.hasVoice(code) ? obj.native : obj.roman);
  B.intent({
    name: 'language switch', priority: 60,
    match: (n, raw) => {
      if (n.split(' ').length > 8) return null;
      for (const s of SWITCH) if (s[0].test(n) || s[0].test(raw)) return { code: s[1] };
      return null;
    },
    run: (a) => { L.switchTo(a.code, true); return B.say(L.line(a.code, SWITCH_SAY[a.code])); }
  });

  /* ---------- greetings at the door (the face greeting picks one) ---------- */
  // Lines to check with Latha before any voice clips are recorded (her rule: words first, then voice).
  // v14.6: the party line follows the date ("Happy New Year!" from Dec 31 to Jan 7) unless she typed her own
  const nyWeek = (d) => (d.getMonth() === 11 && d.getDate() >= 31) || (d.getMonth() === 0 && d.getDate() <= 7);
  L.partyLine = () => { const s = B.setting('partyLine', null); if (s != null) return String(s).trim(); return nyWeek(B.clock()) ? 'Happy New Year!' : ''; };
  const PARTY = () => L.partyLine();
  // the host's "Everything is ready!" only on the party day: the 'partyDay' setting (YYYY-MM-DD), else Dec 31 and Jan 1
  L.isPartyDay = () => {
    const d = B.clock(), set = String(B.setting('partyDay', '') || '').trim();
    if (set) return set === d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    return (d.getMonth() === 11 && d.getDate() === 31) || (d.getMonth() === 0 && d.getDate() === 1);
  };
  L.GREET = {
    ta: [
      { native: 'வணக்கம் {name}! வாங்க, வாங்க! {party}', roman: 'Vanakkam {name}! Vaanga, vaanga! {party}' },
      { native: 'வணக்கம் {name}! எப்படி இருக்கீங்க? {party}', roman: 'Vanakkam {name}! Eppadi irukkeenga? {party}' },
      { native: '{name}, வாங்க! சாப்பாடு ரெடி! {party}', roman: '{name}, vaanga! Saapadu ready! {party}' },
      { native: 'ஹாய் {name}! உங்களைப் பார்த்ததில் ரொம்ப சந்தோஷம்! {party}', roman: 'Hi {name}! Ungalai paarthadhil romba santhosham! {party}' },
      { native: 'புத்தாண்டு வாழ்த்துக்கள், {name}! உள்ள வாங்க!', roman: 'Puthaandu vaazhthukkal, {name}! Ulla vaanga!', newYear: true }
    ],
    te: [
      { native: 'నమస్కారం {name}! రండి, రండి! {party}', roman: 'Namaskaram {name}! Randi, randi! {party}' },
      { native: '{name}, ఎలా ఉన్నారు? {party}', roman: '{name}, ela unnaru? {party}' },
      { native: 'స్వాగతం {name}! భోజనం రెడీ! {party}', roman: 'Swagatam {name}! Bhojanam ready! {party}' },
      { native: 'నూతన సంవత్సర శుభాకాంక్షలు, {name}!', roman: 'Nutana samvatsara shubhakankshalu, {name}!', newYear: true }
    ],
    en: [
      { native: 'Hi {name}! {party} So happy you came!', roman: '' },
      { native: 'Welcome, {name}! {party}', roman: '' },
      { native: 'Hey {name}! Great to see you! {party}', roman: '' }
    ],
    host: {
      ta: [{ native: 'ஹாய் {name}! பார்ட்டி ரெடி!', roman: 'Hi {name}! Party ready!' }],
      te: [{ native: 'హాయ్ {name}! పార్టీ రెడీ!', roman: 'Hi {name}! Party ready!' }, { native: '{name}, అంతా బాగుంది!', roman: '{name}, antha baagundi!' }],
      en: [{ native: 'Hi {name}! Everything is ready!', roman: '' }]
    },
    unknown: [
      { ta: { native: 'வணக்கம்! நான் புஜ்ஜி. உங்க பேர் என்னங்க?', roman: 'Vanakkam! Naan Bujji. Unga per ennanga?' }, en: "Hi! {party} I'm Bujji. What's your name?" }   // v14.8c (TAMIL-CHECK fix 4; "Bujji" becomes her robot's name)
    ],
    nice: {
      ta: { native: '{name}, உங்கள சந்திச்சதுல ரொம்ப சந்தோஷம்!', roman: '{name}, ungala sandhichadhula romba santhosham!' },   // v14.8c (TAMIL-CHECK S7)
      te: { native: '{name}! మిమ్మల్ని కలవడం చాలా సంతోషం!', roman: '{name}! Mimmalni kalavadam chaala santhosham!' },
      en: { native: 'Nice to meet you, {name}!', roman: '' }
    }
  };
  const fill = (s, name) => s.replace(/\{name\}/g, name || '').replace(/\{party\}/g, PARTY()).replace(/\s+/g, ' ').replace(/\s+([!?.,])/g, '$1').trim();
  let lastGreetLine = '';
  // A greeting line for a known person, in their language (native letters if this phone can speak them).
  L.greetLine = (p) => {
    const code = p ? L.langOf(p) : 'en';
    const list = (p && p.role === 'host' && L.isPartyDay() ? L.GREET.host[code] : L.GREET[code]) || L.GREET.en;   // v14.6 (polish #6)
    const ny = /new year/i.test(PARTY());
    const ok = list.filter((g) => !g.newYear || ny);
    let g = B.pick(ok);
    for (let i = 0; i < 4 && ok.length > 1 && g.native === lastGreetLine; i++) g = B.pick(ok);
    lastGreetLine = g.native;
    const text = code === 'en' || L.hasVoice(code) ? g.native : (g.roman || g.native);
    return { text: fill(text, p && p.name), code: code, index: list.indexOf(g) };
  };
  // Unknown face (and kids): a Tamil hello + the English one.
  L.unknownLines = () => {
    const u = B.pick(L.GREET.unknown);
    const lines = [];
    if (B.setting('unknownTamil', false) || heardLang === 'ta') lines.push(fill(L.line('ta', u.ta), ''));   // English first now (her rule)
    lines.push(fill(u.en, ''));
    return lines;
  };
  L.niceLine = (name, code) => fill(L.line(code || 'en', L.GREET.nice[code || 'en'] || L.GREET.nice.en), name);

  // "I'm (name)" / "my name is (name)" / "naan (name)" / "naa peru (name)" / just "(name)" -> "(name)"
  L.nameFrom = (text) => {
    const n = B.norm(text);
    if (!n) return '';
    const m = /(?:my name is|my names|i am|im|this is|its|it is|call me|naan|nan|en peyar|en per|naa peru|na peru|nenu)\s+([\p{L}][\p{L}-]*(?:\s[\p{L}][\p{L}-]*)?)/u.exec(n);
    let name = m ? m[1] : (n.split(' ').length <= 2 ? n : '');
    name = name.replace(/\b(robot|robo|here|hi|hello|ok|okay|and|the|a)\b/g, '').trim();
    const NOT = /^(fine|good|great|okay|ok|well|sorry|back|hungry|tired|happy|home|done|ready|not|no|yes|yeah|sure|just|so|very|also|going|coming|from|in|at|thanks|thank)\b/;
    if (NOT.test(name)) return '';
    if (!name || name.length > 24 || /\d/.test(name)) return '';
    return name.split(' ').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  };

  /* ---------- settings ---------- */
  B.settingsSection('Languages', (box) => {
    const voiceInfo = ['ta', 'te', 'in'].map((c) => (c === 'in' ? 'Indian English' : LANGS[c].name) + ': ' + (L.voicesFor(c).map((v) => v.name).join(', ') || 'no voice')).join(' / ');
    box.appendChild(B.ui.hint('Voices on this phone: ' + voiceInfo));
    box.appendChild(B.ui.hint('Listening: Tamil ' + L.canHear('ta') + ', Telugu ' + L.canHear('te') + ' (open brain/phone-check.html to test).'));
    box.appendChild(B.ui.select('When I don\'t know who is talking, I speak', 'defaultLang', 'en', [['en', 'English'], ['ta', 'Tamil'], ['te', 'Telugu']]));
    box.appendChild(B.ui.select('English listening accent', 'englishAccent', 'en-US', [['en-US', 'American English'], ['en-IN', 'Indian English']]));
    box.appendChild(B.ui.check('Try listening in Tamil/Telugu when this phone allows it', 'tryNativeListening', true));
    box.appendChild(B.ui.select('My owner hears me in', 'ownerLang', 'en', [['en', 'English'], ['te', 'Telugu'], ['ta', 'Tamil']]));
    box.appendChild(B.ui.hint('Everyone else I know hears the language in your face list (languages.txt: "Name: Tamil", "Name: Telugu, host"). People I don\'t know and kids: English, unless they speak Tamil or Telugu first.'));
    box.appendChild(B.ui.check('Also say "Vanakkam! Naan ' + B.name() + '. Unga per ennanga?" to people I don\'t know', 'unknownTamil', false));   // v14.8c (TAMIL-CHECK fix 5)
    const party = B.ui.el('input', { type: 'text' }); party.value = L.partyLine();
    party.addEventListener('change', () => B.setSetting('partyLine', party.value.trim()));
    box.appendChild(B.ui.el('label', { text: 'Party words in my greetings (empty = none)' })); box.appendChild(party);
  }, 30);
})();
