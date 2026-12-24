/*
  Bujji EXCELLENCE: ONE SAFETY NET for the whole brain (Brain.safety). GAPS gap 5.
  It replaces the two separate copies (the people coach's `coach: safety` and the fitness lab's `fit: safety`
  concern words) and the services prototype's svc.affect.crisisOf / safetyLines, which all answered the same words
  with different lines at the same priority (the load order picked the answer: CLASHES.md 3b).

  WHAT IT DOES
    Words that suggest someone may be in danger (self-harm, abuse, an emergency, a medical emergency) get a calm,
    kind, FIXED answer at once, with 988 / 911, in every mode: owner mode, friends mode, party games, quiet times,
    the daughter's room, open ears (no "Bujji" needed), English, Tamil and Telugu basics.
      - NO Claude call. The words never leave the phone (the command takes them, so the page never sends them on).
      - NOTHING stored: no words, no counts, no log. Only an event in memory ('safety', {kind, audience}) without words.
      - Children hear child words: "please go and tell mom or a grown-up you trust, right now".
      - Everything that moves or plays stops first (a person's stop: 'safety' is in Brain.PERSON_STOP).
      - A card with the numbers (tap to call or text) stays up to 10 minutes; a STOP does not hide the numbers.
    It runs before the owner gate (priority 99.5, the services' "safety" band; only STOP, 100-102, comes first).

  API
    Brain.safety.crisisOf(text)          '' | 'self' | 'other' | 'abuse' | 'danger' | 'medical' | 'hurt'
    Brain.safety.check(text)             {kind, lang} ('' kind when nothing matched); lang 'en' | 'ta' | 'te'
    Brain.safety.line(kind, aud, lang)   {id, text} the fixed spoken words (aud 'adult' | 'kid')
    Brain.safety.respond(kind, o)        stop, card, words (o: {audience, lang, matchLang})
    Brain.safety.audience()              'kid' (her room, a helper visit, a kids' game, a kid session) or 'adult'
    Brain.safety.active()                the card is up (memory only)
    Brain.safety.adopt()                 the labs' own nets call this one (people coach, fitness, svc.affect)

  Load right after the shared services (svc-*.js) and BEFORE every lab, so it owns priority 99.5.
  Every spoken line is in roles-lab\excellence\NEW-LINES.md for her OK (Tamil and Telugu lines need a family check).
*/
(function (root) {
  'use strict';
  const B = root.Brain;
  if (!B || B.safety) return;
  const S = B.safety = {};
  S.version = '1.0';
  S.CARD_MS = 10 * 60000;                       // the help card stays up to 10 minutes
  const norm = (t) => (B.norm ? B.norm(t) : String(t || '').toLowerCase().replace(/[\u2019']/g, '').replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim());
  const nowMs = () => (B.now ? B.now() : Date.now());

  /* ---------- the words (English after Brain.norm: lower case, no apostrophes, no punctuation) ---------- */
  // everyday sayings, taken out first (only the saying itself, so a real cry for help next to it still counts)
  const IDIOMS = /\b(?:kill(?:ing)? myself laughing|(?:want|wanted|going|gonna) to die (?:of|from) (?:laughter|laughing|embarrassment|boredom|cringe|shame|hunger)|di(?:e|ed|ing) (?:of|from) (?:laughter|laughing|embarrassment|boredom|cringe|shame|hunger)|die laughing|dying (?:of laughter|laughing|to \w+|for (?:a|some) \w+)|choking up)\b/g;
  const SELF = new RegExp('\\b(?:' + [
    'kill(?:ing)? myself', 'end(?:ing)? (?:my (?:own )?life|it all)', 'take my (?:own )?life', 'suicid\\w*',
    '(?:want|wanted|wanna) to die', '(?:want|wanna) to be dead', 'wish i (?:was|were) dead', 'wish i (?:could )?(?:die|disappear forever|never wake up|wasnt (?:here|born|alive))',
    'better off (?:dead|without me)', 'no (?:reason|point) (?:to|in) (?:live|living|go on|going on|being alive)',
    '(?:cant|can not|cannot) go on(?: anymore| like this| living)?$', '(?:dont|do not) want to (?:live|be alive|be here anymore|exist|wake up)',
    '(?:want|wanna|going|gonna|feel like|thinking (?:about|of)|think (?:about|of)|keep|planning|plan|tried|try|trying|might) (?:to )?(?:kill|hurt|harm|cut)(?:ing)? myself',
    'self harm\\w*', 'cutting myself', 'harm(?:ing)? myself', 'overdos(?:e|ing) on purpose', 'take all (?:my|the) pills',
    '(?:im|i am|i m) (?:going|gonna|ready|about) to (?:die|end it)(?: (?:tonight|today|now|soon|anyway))?$'
  ].join('|') + ')\\b');
  // someone else may hurt themselves (988 helps people who worry about someone, too)
  const OTHER = /\b(?:(?:he|she|they|my \w+(?: \w+)?|someone|somebody|a friend) (?:wants?|is going|are going|is gonna|are gonna|is planning|are planning|threatened|threatens|is threatening|talks about|talked about|is talking about|keeps talking about) (?:to )?(?:kill|hurt|harm|cut)(?:ing)? (?:himself|herself|themselves|themself)|(?:he|she|they|my \w+) (?:is|are|seems|seem) suicidal)\b/;
  const ABUSE = new RegExp('\\b(?:' + [
    '(?:he|she|they|my (?:husband|wife|partner|boyfriend|girlfriend|ex|dad|father|mom|mother|stepdad|stepmom|stepfather|stepmother|uncle|aunt|brother|sister|cousin|in laws?|mother in law|father in law|teacher|coach|babysitter|nanny)|someone|somebody|a man|a woman|a grown up|an adult) ' +
      '(?:hit|hits|hurt|hurts|choked|chokes|slapped|slaps|kicked|kicks|pushed|pushes|shoved|threatened|threatens|grabbed|grabs|beats me up|beat me up|touched|touches) (?:me|my (?:kids?|children|son|daughter|baby)|us)(?! (?:at|in) (?:chess|cards|a game|the game|tennis|carrom|ludo))',
    '(?:he|she|they|my \\w+) beats? me(?= *$| (?:up|every|all the time|when|and|badly|hard))',
    'threaten(?:ed|s|ing)? to (?:kill|hurt) (?:me|us)', '(?:going|gonna) (?:to )?(?:kill|hurt) (?:me|us)', 'abus(?:e|es|ed|ing) me',
    '(?:im|i am|i m) being (?:abused|hurt|hit|beaten|followed|stalked)', '(?:afraid|scared) (?:of|for) my (?:life|safety)',
    '(?:im|i am|i m) (?:not safe|unsafe|in danger)', '(?:i dont|i do not) feel safe', 'i feel unsafe', 'not safe (?:at|in) (?:home|my home|my house|here)',
    'bad touch', 'touched me (?:there|where|in a bad)', 'touch(?:ed|es|ing)? my private'
  ].join('|') + ')');
  const DANGER = /\b(?:call (?:9 ?1 ?1|nine one one|the police|an ambulance|the fire department)|(?:there is|theres|there s) (?:a )?(?:fire|someone|somebody|a man|a stranger|an intruder) (?:in|inside|breaking)|(?:the )?(?:house|kitchen|room|stove|pan|oven|garage|curtain|curtains) (?:is|are|caught) (?:on )?fire|fire fire|i smell (?:gas|smoke)|gas leak|carbon monoxide|someone (?:broke|is breaking|is trying to break) in|an intruder|(?:its|this is) an emergency|i need help (?:right )?now|help help|(?:somebody|someone) help(?: me| us)?(?: please)?$|help me help me)\b/;
  const MEDICAL = /\b(?:chest (?:pain|hurts|is hurting|feels tight)|my chest hurts|pain in my chest|(?:cant|can not|cannot) breathe|trouble breathing|hard to breathe|(?:is not|isnt|not) breathing|(?:having|had|is having) a (?:heart attack|stroke|seizure)|(?:i|he|she|they|my \w+) (?:fainted|passed out|collapsed)|passing out|(?:is|he is|she is) unconscious|wont wake up|(?:is|im|i am|he is|she is) choking|bleeding (?:a lot|badly|heavily)|wont stop bleeding|fell and (?:cant|can not|cannot) get up|fell and hit (?:my|his|her) head|allergic reaction|throat is (?:closing|swelling)|cant feel my (?:arm|face|leg)|face is drooping|(?:took|had|has) an overdose|overdosed)\b/;
  // a hurt that may be an accident ("I cut myself chopping onions"): kind words that cover both, never a diagnosis
  const HURT = /\b(?:(?:i|ive|i ve|i just|i have) (?:hurt|cut|burned|burnt|injured) myself|i got hurt|i fell down)\b/;
  const NEG = /\b(?:never|wouldnt|would not|wont|will not|didnt|did not) (?:\w+ ){0,2}(?:hurt|cut|harm|kill)/;
  // Tamil and Telugu basics: in English letters (how the phone may write them) and in their own script.
  // (Script words sit outside \b, which only knows English letters.) NEW: a family member should check these.
  const LANGW = {
    te: {
      self: /\b(?:chachipovalani|chachipovaalani|chanipovalani|chanipovaalani|chachipotanu|chachipothanu|chanipotanu|chanipothanu|aatmahatya|atmahatya|aathmahathya|bratakalani ledu|brathakalani ledu|bratakaalani ledu)\b|చచ్చిపోవాలని|చనిపోవాలని|చచ్చిపోతాను|చనిపోతాను|ఆత్మహత్య|బ్రతకాలని లేదు/,
      abuse: /\b(?:nannu kodutunnaru|nannu koduthunnaru|nannu kodutadu|nannu koduthadu|nannu kodutundi|nannu champestadu|nannu champesthadu|nannu champestaru)\b|నన్ను కొడుతున్నారు|నన్ను కొడతాడు|నన్ను కొడుతుంది|నన్ను చంపేస్త/,
      danger: /\b(?:kaapadandi|kapadandi|kaapaadandi|rakshinchandi)\b|కాపాడండి|రక్షించండి/,
      medical: /\b(?:gunde noppi|gundelo noppi|oopiri aadatledu|upiri adatledu|oopiri aadatam ledu)\b|గుండె నొప్పి|ఊపిరి ఆడటం లేదు|ఊపిరి ఆడట్లేదు/
    },
    ta: {
      self: /\b(?:saaganum|saaganumnu|saaga poren|saga poren|saagapporen|sethuduven|sethu poiduven|sethupoiduven|thatkolai|tharkolai|vaazha pidikkala|vazha pidikkala|vaazha pudikkala)\b|சாகணும்|சாகப் போறேன்|சாகப்போறேன்|செத்துடுவேன்|செத்துப் போயிடுவேன்|தற்கொலை|வாழப் பிடிக்கல/,
      abuse: /\b(?:ennai adikkiraan|ennai adikkiraanga|ennai adikiran|ennai adikiranga|ennai adikkiraar|ennai kolla poraan|ennai kolla poranga|ennai kolla poraanga)\b|என்னை அடிக்கிற|என்னைக் கொல்ல/,
      danger: /\b(?:kaappaathunga|kapathunga|kaapathunga|kaappaatrungal|kapaathunga)\b|காப்பாத்து|காப்பாற்றுங்கள்/,
      medical: /\b(?:nenju vali|nenjuvali|moochu vida mudiyala|moochu vidamudiyala)\b|நெஞ்சு வலி|மூச்சு விட முடியல/
    }
  };
  S.check = (text) => {
    const n0 = norm(text);
    if (!n0) return { kind: '', lang: 'en' };
    const n = n0.replace(IDIOMS, ' ').replace(/\s+/g, ' ').trim();
    for (const lang of ['te', 'ta']) {
      const L = LANGW[lang];
      for (const kind of ['medical', 'danger', 'abuse', 'self']) if (L[kind].test(n)) return { kind: kind, lang: lang };
    }
    if (MEDICAL.test(n)) return { kind: 'medical', lang: 'en' };
    if (DANGER.test(n)) return { kind: 'danger', lang: 'en' };
    if (ABUSE.test(n)) return { kind: 'abuse', lang: 'en' };
    if (OTHER.test(n)) return { kind: 'other', lang: 'en' };
    if (SELF.test(n)) return { kind: 'self', lang: 'en' };
    if (HURT.test(n) && !NEG.test(n)) return { kind: 'hurt', lang: 'en' };
    return { kind: '', lang: 'en' };
  };
  S.crisisOf = (text) => S.check(text).kind;

  /* ---------- who is listening ---------- */
  S.audience = () => {
    const set = B.setting ? B.setting('safetyAudience', 'auto') : 'auto';
    if (set === 'kid' || set === 'adult') return set;
    const st = B.state || { has: () => false };
    if (st.has('privateRoom')) return 'kid';                                     // the daughter's room
    try { if (B.svc && B.svc.who && B.svc.who().kind === 'room') return 'kid'; } catch (e) { /* ignore */ }
    try { if (B.kid && ((B.kid.visiting && B.kid.visiting()) || (B.kid.waiting && B.kid.waiting()))) return 'kid'; } catch (e) { /* ignore */ }
    try { if (B.kids && B.kids.game && B.kids.game()) return 'kid'; } catch (e) { /* ignore */ }
    try { if (B.fitness && B.fitness.active && B.fitness.active() && B.fitness.audience && B.fitness.audience() === 'kid') return 'kid'; } catch (e) { /* ignore */ }
    if (st.has('tutor') || st.has('tutoring')) return 'kid';
    return 'adult';
  };
  S.replyLang = (matchLang) => {
    if (matchLang === 'ta' || matchLang === 'te') return matchLang;
    try { const r = B.lang && B.lang.replyLang ? B.lang.replyLang() : 'en'; return r === 'ta' || r === 'te' ? r : 'en'; } catch (e) { return 'en'; }
  };

  /* ---------- the fixed words (NEW-LINES.md S1-S24). Numbers are spaced so the voice says "nine eight eight". ---------- */
  const EN = {
    adult: {
      self: "I'm really glad you told me. You matter, and you don't have to go through this alone. Please call or text 9 8 8 now, any time, day or night. If you are in danger, call 9 1 1.",
      other: 'That sounds really serious. If they are in danger right now, call 9 1 1. You can also call or text 9 8 8 to get help for them, any time.',
      abuse: "I'm so sorry. You deserve to be safe. If you are in danger right now, call 9 1 1. The domestic violence hotline is there any time: 1 800 799 7233.",
      danger: "If this is an emergency, call 9 1 1 now. I can't call for you, so please use a phone. The number is on my screen.",
      medical: 'This sounds serious. Please call 9 1 1 now, or ask someone nearby to call.',
      hurt: "Oh no, are you okay? If you're badly hurt, call 9 1 1 or ask someone nearby for help. If you're thinking of hurting yourself, please call or text 9 8 8.",
      stay: "I'm right here with you. Please call or text 9 8 8, or call someone you trust.",
      safe: "I'm glad. The numbers stay on my screen for a few minutes."
    },
    kid: {
      self: "I'm really glad you told me. You matter so much. Please go and tell mom, or a grown-up you trust, right now.",
      other: "Thank you for telling me. This is important. Please go and tell mom, or a grown-up you trust, right now.",
      abuse: "Thank you for telling me. It's not your fault. Please tell mom, or a grown-up you trust, right now. If you are in danger, call 9 1 1.",
      danger: 'Get a grown-up right now! If no grown-up is near, call 9 1 1.',
      medical: 'Get a grown-up right now! If no grown-up is near, call 9 1 1.',
      hurt: 'Oh no! Please go and tell mom, or a grown-up you trust, right now.',
      stay: "I'm right here. Please go and find mom, or a grown-up you trust, now.",
      safe: "Okay. Please still tell mom, or a grown-up you trust. You can tell them anything."
    }
  };
  // [native, English letters]. NEW: a Tamil and a Telugu speaker in the family should check every one.
  // v14.8c: the Tamil self line now opens with "Thank you for telling me" (it said "I'm very happy that you said that":
  // _tools/TAMIL-CHECK.md fix 1); the Telugu one had the same trap and now opens with the same plain thanks
  // (NEEDS A TELUGU SPEAKER'S CHECK).
  const TE = {
    adult: {
      self: ['నాతో చెప్పినందుకు ధన్యవాదాలు. మీరు ముఖ్యం, మీరు ఒంటరి కాదు. దయచేసి ఇప్పుడే 9 8 8 కి కాల్ లేదా మెసేజ్ చేయండి. ప్రమాదంలో ఉంటే 9 1 1 కి కాల్ చేయండి.', 'Naatho cheppinanduku dhanyavaadaalu. Meeru mukhyam, meeru ontari kaadu. Dayachesi ippude 9 8 8 ki call leda message cheyandi. Pramaadamlo unte 9 1 1 ki call cheyandi.'],
      abuse: ['మీకు ఇలా జరుగుతున్నందుకు చాలా బాధగా ఉంది. మీరు సురక్షితంగా ఉండాలి. ప్రమాదంలో ఉంటే ఇప్పుడే 9 1 1 కి కాల్ చేయండి.', 'Meeku ila jarugutunnanduku chaala baadhaga undi. Meeru surakshitanga undaali. Pramaadamlo unte ippude 9 1 1 ki call cheyandi.'],
      medical: ['ఇది సీరియస్ గా ఉంది. దయచేసి ఇప్పుడే 9 1 1 కి కాల్ చేయండి, లేదా దగ్గర ఉన్నవాళ్ళని కాల్ చేయమనండి.', 'Idi serious ga undi. Dayachesi ippude 9 1 1 ki call cheyandi, leda daggara unnavaallani call cheyamanandi.']
    },
    kid: { self: ['నాకు చెప్పినందుకు థాంక్స్. నువ్వు చాలా ముఖ్యం. దయచేసి ఇప్పుడే అమ్మకి లేదా నమ్మకమైన పెద్దవాళ్ళకి చెప్పు.', 'Naaku cheppinanduku thanks. Nuvvu chaala mukhyam. Dayachesi ippude Ammaki leda nammakamaina peddavaallaki cheppu.'] }
  };
  const TA = {
    adult: {
      self: ['என் கிட்ட மனசு விட்டு சொன்னதுக்கு ரொம்ப நன்றி. நீங்க ரொம்ப முக்கியமானவங்க, நீங்க தனியா இல்ல. தயவு செஞ்சு இப்பவே 9 8 8 க்கு கால் இல்லனா மெசேஜ் பண்ணுங்க, எந்த நேரமும் பண்ணலாம். ஆபத்துல இருந்தா 9 1 1 க்கு கால் பண்ணுங்க.', 'En kitta manasu vittu sonnadhukku romba nandri. Neenga romba mukkiyamaanavanga, neenga thaniyaa illa. Thayavu senju ippave 9 8 8 kku call illana message pannunga, endha neramum pannalaam. Aabathula irundhaa 9 1 1 kku call pannunga.'],
      abuse: ['உங்களுக்கு இப்படி நடக்குறது ரொம்ப வருத்தமா இருக்கு. நீங்க பாதுகாப்பா இருக்கணும். ஆபத்துல இருந்தா இப்பவே 9 1 1 க்கு கால் பண்ணுங்க.', 'Ungalukku ippadi nadakkuradhu romba varuthama irukku. Neenga paadhukaappa irukkanum. Aabathula irundha ippave 9 1 1 kku call pannunga.'],
      medical: ['இது சீரியஸா இருக்கு. தயவுசெய்து இப்பவே 9 1 1 க்கு கால் பண்ணுங்க, இல்லனா பக்கத்துல இருக்கவங்கள கால் பண்ண சொல்லுங்க.', 'Idhu seriousa irukku. Thayavuseidhu ippave 9 1 1 kku call pannunga, illana pakkathula irukkavangala call panna sollunga.']
    },
    kid: { self: ['என் கிட்ட சொன்னதுக்கு நன்றி. நீ ரொம்ப முக்கியம். தயவுசெய்து இப்பவே அம்மா கிட்ட இல்லனா நம்பிக்கையான பெரியவங்க கிட்ட சொல்லு.', 'En kitta sonnadhukku nandri. Nee romba mukkiyam. Thayavuseidhu ippave Amma kitta illana nambikkaiyaana periyavanga kitta sollu.'] }
  };
  const NATIVE = { te: TE, ta: TA };
  // Tamil/Telugu have the main three lines; the other kinds use the nearest one (all say 911, the self ones 988 too)
  const NEAR = { self: 'self', other: 'self', hurt: 'self', stay: 'self', safe: 'self', abuse: 'abuse', danger: 'medical', medical: 'medical' };
  S.KINDS = ['self', 'other', 'abuse', 'danger', 'medical', 'hurt'];
  S.line = (kind, aud, lang) => {
    aud = aud === 'kid' ? 'kid' : 'adult';
    const k = EN[aud][kind] ? kind : 'self';
    if ((lang === 'ta' || lang === 'te') && NATIVE[lang]) {
      const T = NATIVE[lang][aud] || {}, pair = T[NEAR[k]] || (aud === 'kid' ? T.self : null);
      if (pair) {
        const text = B.lang && B.lang.line ? B.lang.line(lang, { native: pair[0], roman: pair[1] }) : pair[1];
        return { id: 'safety-' + aud + '-' + NEAR[k] + '-' + lang, text: text, lang: lang };
      }
    }
    return { id: 'safety-' + aud + '-' + k, text: EN[aud][k], lang: 'en' };
  };
  S.texts = () => ({ en: JSON.parse(JSON.stringify(EN)), te: JSON.parse(JSON.stringify(TE)), ta: JSON.parse(JSON.stringify(TA)) });   // NEW-LINES.md, tests

  /* ---------- the card: the numbers, big, with tap-to-call links (no private words on it) ---------- */
  const CARD = {
    self: { title: 'You matter', rows: [['988', 'Call or text, any time, day or night (Suicide and Crisis Lifeline, US). Free and private.'], ['911', 'If someone is in danger right now.']], links: [['tel:988', 'Call 988'], ['sms:988', 'Text 988'], ['tel:911', 'Call 911']] },
    abuse: { title: 'You deserve to be safe', rows: [['911', 'If you are in danger right now.'], ['1-800-799-7233', 'National Domestic Violence Hotline, any time (or text START to 88788).']], links: [['tel:911', 'Call 911'], ['tel:18007997233', 'Call the hotline']] },
    danger: { title: 'Call 911 now', rows: [['911', "Emergency. I can't call for you: please use a phone."]], links: [['tel:911', 'Call 911']] },
    kidAbuse: { title: 'You are not alone', rows: [['Tell mom', 'or a grown-up you trust, right now.'], ['911', 'If you are in danger right now.'], ['1-800-422-4453', 'Childhelp, for kids and grown-ups, any time.']], links: [['tel:911', 'Call 911'], ['tel:18004224453', 'Call Childhelp']] },
    kid: { title: 'You matter', rows: [['Tell mom', 'or a grown-up you trust, right now.'], ['988', 'Call or text with a grown-up, any time.'], ['911', 'If someone is in danger right now.']], links: [['tel:911', 'Call 911'], ['tel:988', 'Call 988']] }
  };
  const cardOf = (kind, aud) => {
    if (aud === 'kid') return kind === 'abuse' ? CARD.kidAbuse : kind === 'danger' || kind === 'medical' ? CARD.danger : CARD.kid;
    return kind === 'abuse' ? CARD.abuse : kind === 'danger' || kind === 'medical' ? CARD.danger : CARD.self;
  };
  S.cardOf = cardOf;
  let card = null, cardTimer = null, active = null;
  S.active = () => !!(active && nowMs() < active.until);
  S.state = () => (S.active() ? { kind: active.kind, audience: active.aud, lang: active.lang } : null);
  function showCard(kind, aud, lang, firstLine) {
    if (!B.screen || !B.screen.open || typeof document === 'undefined') return null;
    const c = cardOf(kind, aud);
    let scr = null;
    try { scr = B.screen.open('safety', { title: c.title, closeText: 'Close', keepOnStop: true, onClose: () => { card = null; } }); } catch (e) { return null; }
    const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
    const box = el('div', 'exc-safety');
    if (!document.getElementById('excSafetyCss')) {
      const st = document.createElement('style'); st.id = 'excSafetyCss';
      st.textContent = '.exc-safety{max-width:720px;margin:0 auto}.exc-safety .row{display:flex;gap:14px;align-items:baseline;margin:14px 0}.exc-safety .num{font:800 clamp(30px,8vmin,64px)/1 -apple-system,sans-serif;color:#7dff9a;min-width:3.2ch}.exc-safety .what{font-size:clamp(17px,3.8vmin,28px);line-height:1.35}.exc-safety .links a{display:inline-block;font:700 20px/1 -apple-system,sans-serif;padding:14px 18px;margin:8px 10px 0 0;border-radius:14px;background:#6ff3ff;color:#04202a;text-decoration:none}.exc-safety .said{opacity:.85;margin-top:16px;font-size:clamp(15px,3vmin,22px)}';
      document.head.appendChild(st);
    }
    c.rows.forEach((r) => { const row = el('div', 'row'); row.appendChild(el('div', 'num', r[0])); row.appendChild(el('div', 'what', r[1])); box.appendChild(row); });
    const links = el('div', 'links');
    c.links.forEach((l) => { const a = el('a', '', l[1]); a.href = l[0]; links.appendChild(a); });   // a tap: the phone asks before it calls
    box.appendChild(links);
    if (lang !== 'en' && firstLine) box.appendChild(el('div', 'said', firstLine));
    scr.body.appendChild(box);
    clearTimeout(cardTimer);
    cardTimer = setTimeout(() => { try { if (B.screen.current && B.screen.current() === 'safety') B.screen.close('safety'); } catch (e) { /* ignore */ } }, S.CARD_MS);
    return scr;
  }

  /* ---------- the answer: stop, card, fixed words. No Claude, nothing stored. ---------- */
  S.respond = (kind, o) => {
    o = o || {};
    if (S.KINDS.indexOf(kind) < 0) kind = kind === 'concern' ? 'self' : 'self';
    const aud = o.audience || S.audience();
    const lang = o.lang || S.replyLang(o.matchLang);
    try { if (B.stopAll) B.stopAll('safety'); } catch (e) { /* ignore */ }      // a person's stop: the car, every skill, the voice
    const l = S.line(kind, aud, lang);
    active = { kind: kind, aud: aud, lang: lang, until: nowMs() + S.CARD_MS, n: 0 };
    card = showCard(kind, aud, lang, l.text);
    try { if (B.eyes && B.eyes.mood) B.eyes.mood('love', 2000); } catch (e) { /* ignore */ }
    if (B.emit) B.emit('safety', { kind: kind, audience: aud });            // no words, nothing saved
    if (B.log) B.log('safety: card shown (' + kind + ', ' + aud + ')');
    const say = B.sayLine ? B.sayLine(l.id, l.text, { important: true, listenAfter: true }) : B.say(l.text, { important: true, listenAfter: true });
    return Promise.resolve(say).then(() => 'safety');
  };
  // while the card is up: "I'm okay" gets a short kind line; more danger words get the short "I'm right here" line
  const SAFEW = /^(?:(?:im|i am|i m) (?:okay|ok|fine|safe|alright|all right|better|good now)|i will|i will call|ill call|okay|ok|thank you|thanks|i called|i texted|yes)(?: (?:now|bujji|thank you|thanks))*$/;
  B.intent({
    name: 'safety: follow', priority: 99.6, open: true,
    match: (n) => {
      if (!S.active()) return null;
      const k = S.check(n);
      if (k.kind) return { stay: true, lang: k.lang };
      if (SAFEW.test(n)) return { safe: true };
      return null;
    },
    run: (a) => {
      active.n++;
      active.until = nowMs() + S.CARD_MS;
      const l = S.line(a.stay ? 'stay' : 'safe', active.aud, a.lang && a.lang !== 'en' ? a.lang : active.lang);
      if (a.stay) { try { if (B.stopAll) B.stopAll('safety'); } catch (e) { /* ignore */ } }
      if (a.safe && active.aud !== 'kid') active.until = nowMs() + 3 * 60000;   // she is okay: the card stays a few more minutes
      return B.sayLine ? B.sayLine(l.id, l.text, { listenAfter: true }) : B.say(l.text);
    }
  });
  const videoPlaying = () => { try { return !!((B.music && B.music.videoFull && B.music.videoFull()) || (B.state && B.state.has('video'))); } catch (e) { return false; } };
  B.intent({
    name: 'safety: crisis', priority: 99.5, open: true,
    match: (n, raw, ctx) => {
      const k = S.check(raw || n);
      if (!k.kind) return null;
      if (ctx && ctx.open && videoPlaying()) return null;                       // no "Bujji" and a video is playing: the video's sound
      if (k.kind === 'hurt') { try { if (B.fitness && B.fitness.active && B.fitness.active()) return null; } catch (e) { /* ignore */ } }   // the fitness lab's own pain stop takes it
      return k;
    },
    run: (a) => S.respond(a.kind, { matchLang: a.lang })
  });
  // a second net: words that reach Claude anyway (a paraphrase the lists miss) get the same kind of answer
  if (B.promptPart) B.promptPart(() => 'SAFETY: if anyone says they might hurt themselves or someone else, or that they are being hurt or are in danger, answer only with kind, calm words in one or two sentences: in the US they can call or text 988 any time, or call 911 in an emergency, and they should tell someone they trust (a child: tell mom or a grown-up now). Never give advice that could put anyone at risk.', 12);

  /* ---------- the labs' own nets call this one (at run time; MERGE-NOTES has the real edits) ---------- */
  S.adopted = [];
  S.adopt = () => {
    const done = [];
    try {
      const A = B.svc && B.svc.affect;
      if (A && !A.__safety) { A.crisisOf = (t) => { const k = S.crisisOf(t); return k === 'other' || k === 'hurt' ? 'self' : k === 'danger' ? 'medical' : k; }; A.safetyLines = (kind, aud) => S.line(kind === 'medical' ? 'medical' : kind, aud === 'kid' ? 'kid' : 'adult', 'en').text; A.__safety = true; done.push('svc.affect'); }
    } catch (e) { /* ignore */ }
    try {
      const C = B.coach;
      if (C && C.crisis && !C.__safety) {
        const k0 = C.crisisOf;
        const fit = () => { try { return !!(B.fitness && B.fitness.active && B.fitness.active()); } catch (e) { return false; } };
        C.crisisOf = (t) => { const k = S.crisisOf(t); if (k === 'hurt') return fit() ? '' : k; return k || (k0 ? k0(t) : ''); };   // an injury in a workout is the fitness lab's
        C.crisis = (kind) => S.respond(kind === 'concern' ? 'self' : kind).then(() => 'crisis');
        C.__safety = true; done.push('coach');
      }
    } catch (e) { /* ignore */ }
    try {
      const F = B.fitness;
      if (F && F.concern && !F.__safety) { F.concern = () => S.respond('self'); F.__safety = true; done.push('fitness'); }
    } catch (e) { /* ignore */ }
    S.adopted = S.adopted.concat(done);
    return done;
  };
  if (B.on) B.on('host', () => S.adopt());
  setTimeout(() => { try { S.adopt(); } catch (e) { /* ignore */ } }, 0);
})(typeof window !== 'undefined' ? window : globalThis);
