/*
  Bujji: OWNER MODE + FRIENDS MODE (a party game, not security).
  - OWNER MODE (the normal mode): Bujji obeys only Latha. It knows it is her by her FACE (the on-phone face list,
    the person set as owner in settings). A command counts only with a FRESH face match (she is in front of the camera
    now, within a few seconds). If Bujji hears a command but can't see her: "I heard you, but I can't see you. Please
    come in front of my camera so I know it's you!" and it does it as soon as it sees her face (within 15 seconds).
    Someone else's face: a funny, loyal no ("Sorry, I only listen to Latha. She's my boss!"), in that person's language.
  - FRIENDS MODE: "Bujji, these are my friends, talk to them" -> Bujji chats with everyone.
    "Bujji, that's enough" -> back to owner mode. Driving stays Latha-only in friends mode until she says
    "let them drive" ("only I drive" takes it back).
  - Always, for anyone: STOP (and the other stop words), answers to something already running (a quiz answer, "next
    step" while cooking, "pause" for a video, "done" in a race), the daughter's "done" / "later", praise.
  - Fallback when the camera can't see well: a short SECRET PHRASE she sets in settings ("Bujji, <phrase>"). Only a
    scrambled copy (salted SHA-256) is kept on this phone; the phrase itself is never saved or written in the code.
  - Bujji can't tell voices apart: while Latha's face is in view, it trusts the voice it hears.
  - v14.8 STRICT (her rule, "Max should only answer my questions and not anybody else"; 'ownerStrict', ON by default):
    every answer and every command needs a FRESH face match of her. When no face check is possible (the camera is off,
    the face tool can't run, her face is not added), Max answers NOBODY and says why in one short line (owner mode no
    longer pauses). STOP and the small always-allowed things above still work for anyone. Friends mode (hers to start)
    lets everyone chat and ends by itself at 3 AM or after 6 hours. B.owner.claudeGate(text, kind) is the second check
    right before every Claude call that answers a person (the page's think(), the big brain). Her own face is never
    forgotten by the face list's day timer (faces.js); if her face is gone, Max tells her once.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.owner) return;
  const O = B.owner = {};

  /* ---------- settings ---------- */
  O.enabled = () => !!B.setting('ownerOnly', true);
  O.name = () => String(B.setting('ownerName', 'Latha') || 'Latha').trim();
  O.seenMs = () => B.clamp(Number(B.setting('ownerSeenSecs', 8)) || 8, 3, 30) * 1000;   // "fresh" = seen this recently
  O.PHRASE_MS = 2 * 60000;                       // the secret phrase trusts the voice for 2 minutes after the last command
  O.PENDING_MS = 15000;                           // "come in front of my camera": I wait this long for her face
  const isOwner = (name) => !!name && String(name).toLowerCase() === O.name().toLowerCase();
  O.isOwnerName = isOwner;
  O.strict = () => O.enabled() && !!B.setting('ownerStrict', true);   // v14.8: "Only answer me (strict)", on by default
  O.faceKnown = () => !!(B.faces && B.faces.people && B.faces.people().some((p) => isOwner(p.name)));
  O.phraseSet = () => { const p = B.store.get('ownerPhrase', null); return !!(p && p.hash); };
  // Wave 1 (I4): can a face check run right now? The camera has a live picture, and the face tool is loaded (or still
  // loading, for at most 20 seconds). If not, owner mode PAUSES (she is never locked out), unless her phrase is set.
  let warmStartedAt = 0, warmFailedAt = 0;
  O.WARM_MS = 20000;
  O.cameraLive = () => { const v = B.host.video; return !!(v && (Number(v.videoWidth) || 0) > 0 && (v.readyState == null || v.readyState >= 2)); };   // a real camera picture
  O.faceCheckPossible = () => {
    if (!O.cameraLive()) return false;
    const F = B.faces;
    if (F && F.warm && F.warm()) return true;
    if (warmFailedAt) return false;
    return !warmStartedAt || B.now() - warmStartedAt < O.WARM_MS;
  };
  O.setUp = () => O.enabled() && (O.faceKnown() || O.phraseSet());          // she set owner mode up (face or phrase)
  O.canVerify = () => O.enabled() && (O.phraseSet() || (O.faceKnown() && O.faceCheckPossible()));   // not strict: nothing to check her with = no gate (never lock her out)
  O.active = O.canVerify;
  // v14.8: is the gate on? Strict: always (with owner mode on). Not strict: only while I can check her (the old rule).
  O.gateOn = () => O.enabled() && (O.strict() || O.canVerify() || O.flatOnCar());   // v14.8b (N13, QA): lying flat, the gate stays on even with strict off (her voice decides)
  // v14.8 (strict): why a face check can't run right now: 'noFace' (her face is not added), 'camera' (no live picture),
  // 'tool' (the face tool can't run), or '' (a check can run, or is about to)
  // v14.8b: the phone lies flat on the car (screen up, carcam.js): its camera sees only the ceiling, so her VOICE is the
  // check (and her secret phrase); a car picture never is. Without her voice taught: no answer, and one short line why.
  O.flatOnCar = () => !!(B.carcam && B.carcam.flat && B.carcam.flat());
  O.checkGap = () => {
    if (!O.enabled()) return '';
    if (O.flatOnCar()) return 'flat';
    if (!O.faceKnown()) return 'noFace';
    if (!O.cameraLive()) return 'camera';
    if (!O.faceCheckPossible()) return 'tool';
    return '';
  };
  O.paused = () => O.enabled() && !O.strict() && O.faceKnown() && !O.phraseSet() && !O.faceCheckPossible() && !B.state.has('privateRoom');
  const PAUSED = B.lineSet('owner-paused', ["My camera can't check faces right now, so owner mode is paused. I'll listen to everyone for now."]);   // NEW (Wave 1)
  let pausedSaid = false, wasPaused = false, badgeKey = '';
  setInterval(() => {                               // say it once when owner mode pauses (and show it on the badge)
    const p = O.paused();
    if (p !== wasPaused || badgeKeyNow() !== badgeKey) O.badge();   // (the badge remembers what it shows: wasPaused, badgeKey)
    if (!p) pausedSaid = false;
    if (p && !pausedSaid && B.faces && B.faces.people && B.faces.people().length) { pausedSaid = true; const l = PAUSED.pick(); B.sayLine(l.id, l.text); }
  }, 2000);

  /* ---------- the mode (friends mode ends by itself at 3 AM or after 6 hours; "let them drive" after 2 hours) ---------- */
  O.MODE_MS = 6 * 3600000;                          // v14.8: 6 hours (was 8)
  O.FRIENDS_END_HOUR = 3;                           // v14.8: ...or at 3 AM, whichever comes first
  O.DRIVE_MS = 2 * 3600000;                         // Wave 1 (I6): "let them drive" ends by itself
  // why friends mode that started at `at` is over by `now` ('' = not over)
  O.friendsOver = (at, now) => {
    if (now - at > O.MODE_MS) return '6 hours';
    const end = new Date(at); end.setHours(O.FRIENDS_END_HOUR, 0, 0, 0);
    if (end.getTime() <= at) end.setDate(end.getDate() + 1);
    return now >= end.getTime() ? '3 AM' : '';
  };
  let st = B.store.get('ownerMode', null);
  if (!st || Date.now() - (st.at || 0) > O.MODE_MS || (st.mode === 'friends' && O.friendsOver(st.at || 0, Date.now()))) st = { mode: 'owner', letDrive: false, at: Date.now() };
  // checked every time (the page may stay open for days with the helper on)
  const fresh = () => {
    const why = st.mode === 'friends' ? O.friendsOver(st.at || 0, Date.now()) : '';
    if (why) { setMode('owner', false); B.log('owner: friends mode ended by itself (' + why + ')'); }
    else if (st.letDrive && Date.now() - (st.driveAt || st.at || 0) > O.DRIVE_MS) { st = { mode: st.mode, letDrive: false, at: st.at }; B.store.set('ownerMode', st); O.badge(); B.emit('owner-mode', { mode: st.mode, letDrive: false }); B.log('owner: "let them drive" ended by itself (2 hours)'); }
    return st;
  };
  O.mode = () => fresh().mode;
  // v14.10: the party night (brain/partynight.js, behind party mode): anyone may ask, like friends mode (driving, her
  // settings, money and the countdown's switches stay hers; STOP for anyone)
  O.partyOpen = () => !!(B.partynight && B.partynight.open && B.partynight.open());
  O.letDrive = () => { fresh(); return st.mode === 'friends' && !!st.letDrive; };
  const setMode = (mode, letDrive) => {
    st = { mode: mode, letDrive: mode === 'friends' && !!letDrive, at: mode === 'friends' && st && st.mode === 'friends' ? st.at : Date.now() };
    if (st.letDrive) st.driveAt = Date.now();
    B.store.set('ownerMode', st);
    O.badge();
    B.emit('owner-mode', { mode: st.mode, letDrive: st.letDrive });
  };
  O.setMode = setMode;
  const badgeKeyNow = () => [O.paused(), O.gateOn(), O.strict() ? O.checkGap() : '', st.mode, st.letDrive].join('|');
  O.badge = () => {
    if (!B.eyes) return;
    wasPaused = O.paused(); badgeKey = badgeKeyNow();
    if (wasPaused) { B.eyes.badge('owner', 'Owner mode paused', '#9fb3c8'); return; }
    if (!O.gateOn()) { B.eyes.badge('owner', null); return; }
    if (st.mode !== 'friends' && O.friendWindow && O.friendWindow()) { B.eyes.badge('owner', 'A friend may talk', '#7dff9a'); return; }   // v14.8 (R12)
    if (st.mode !== 'friends' && O.partyOpen()) { B.eyes.badge('owner', null); return; }   // v14.10: the party night shows its own line
    if (O.strict() && st.mode !== 'friends' && O.checkGap() && !(O.voiceUsable && O.voiceUsable())) { B.eyes.badge('owner', "Owner only (can't check)", '#9fb3c8'); return; }   // v14.8 (R17: her voice can check her too)
    B.eyes.badge('owner', st.mode === 'friends' ? (st.letDrive ? 'Friends mode: all can drive' : 'Friends mode') : 'Owner mode', st.mode === 'friends' ? '#7dff9a' : '#ffd36f');
  };

  /* ---------- lines (in BRAIN-PLAN.md for her OK); {owner} = her name, {name} = the guest's name if I know it ---------- */
  const L3 = (en, ta, te) => ({ en: en, ta: ta || [], te: te || [] });
  O.LINES = {
    refuse: L3(["Sorry, I only listen to {owner}. She's my boss!", 'Nice try! But my boss is {owner}. Ask her!', 'Beep boop! Owner not found. I only take orders from {owner}!', "Ooh, I'd love to, but {owner} is the boss of me!",
      "Sorry, friend! {owner}'s robot, {owner}'s rules!", 'My ears work for {owner} only. Ask her to say the magic words!', "Hmm, you're not {owner}! I'm a one-boss robot!", 'Ayyo, sorry! Only {owner} can tell me what to do.',
      'Loyalty mode is ON! {owner} is my boss, and only {owner}.', "I'd say yes, but {owner} would ground me! Ask her first!"],
    [['சாரி {name}! நான் {owner} சொன்னா மட்டும் தான் கேப்பேன். அவங்க தான் என் பாஸ்!', 'Sorry {name}! Naan {owner} sonna mattum thaan keppen. Avanga thaan en boss!'], ['அய்யோ {name}, மன்னிக்கணும்! என் பாஸ் {owner} தான். அவங்க கிட்ட கேளுங்க!', 'Ayyo {name}, mannikkanum! En boss {owner} thaan. Avanga kitta kelunga!'], ['அய்யோ {name}, நான் {owner}-வோட ரோபோ! அவங்க சொன்னா தான் செய்வேன். ஆனா உங்க கூட ஜாலியா பேசுவேன்!', 'Ayyo {name}, naan {owner}-voda robot! Avanga sonna dhaan seiven. Aana unga kooda jolly-aa pesuven!']],
    [['సారీ {name}! నేను {owner} మాట మాత్రమే వింటాను. ఆమె నా బాస్!', 'Sorry {name}! Nenu {owner} maata maatrame vintaanu. Aame naa boss!'], ['అయ్యో {name}, క్షమించండి! నా బాస్ {owner} గారు. ఆమెని అడగండి!', 'Ayyo {name}, kshaminchandi! Naa boss {owner} garu. Aameni adagandi!'], ['మంచి ట్రై {name}! కానీ నేను {owner} రోబోని. {owner} చెప్తేనే చేస్తాను!', 'Manchi try {name}! Kaani nenu {owner} robot ni. {owner} cheptene chestaanu!']]),
    cantSee: L3(["I heard you, but I can't see you. Please come in front of my camera so I know it's you!", "Hmm, who said that? Come in front of my camera so I can see it's you!", "I can't see you! Step in front of my camera, please."],
      [['கேட்டுச்சு, ஆனா உங்கள பாக்க முடியல. என் கேமரா முன்னாடி வாங்க!', 'Kettuchu, aana ungala paakka mudiyala. En camera munnaadi vaanga!']],
      [['వినిపించింది, కానీ మీరు కనిపించట్లేదు. నా కెమెరా ముందుకు రండి!', 'Vinipinchindi, kaani meeru kanipinchatledu. Naa camera munduku randi!']]),
    seeYou: L3(['There you are, boss! Okay!', 'Oh, it IS you! On it!', 'Hi {owner}! Got it!']),
    noDrive: L3(['Ooh, driving is for {owner} only! But I can chat with you!', 'My wheels listen to {owner} only. My ears listen to everyone!', "No driving, sorry! {owner} has the keys. Want a joke instead?",
      'Vroom vroom... nope! Only {owner} drives me. Ask her to say: let them drive!', 'Beep! Driving license check... only {owner} has one!'],
    [['{name}, என்னை ஓட்டுறது {owner} மட்டும் தான்! ஆனா உங்க கூட நிறைய பேசலாம்!', '{name}, ennai otturadhu {owner} mattum dhaan! Aana unga kooda niraiya pesalaam!']], [['{name}, నన్ను నడిపేది {owner} మాత్రమే! కానీ మీతో మాట్లాడతాను!', '{name}, nannu nadipedi {owner} maatrame! Kaani meetho maatlaadataanu!']]),
    notBoss: L3(['Ha! Only {owner} can change my mode!', 'Nice try! Only my boss can say that.']),
    friendsOn: L3(["Yay! Hello, {owner}'s friends! I'm Bujji. Ask me anything!", 'Friends mode on! Any friend of {owner} is a friend of mine!', 'Okay boss! Hello everyone! Let us talk!', 'Friends mode! Now I listen to everyone. Who wants a joke?']),
    driveStill: L3(['Driving is still only for you, {owner}.']),
    ownerOn: L3(['Okay boss! Back to owner mode. I listen only to you now.', 'Owner mode on! Bye bye friends, it was fun!', "Got it! Only {owner}'s words from now on.", 'Okay! Loyalty mode back on. {owner} is the boss!']),
    alreadyOwner: L3(["I'm already listening only to you, boss!"]),
    letDrive: L3(['Okay! Everyone can drive me now. Gently, please!', 'Driving is open! Say go forward, turn left, or dance. And anyone can say stop!', "Let's go! Friends can drive me now. Slow and safe!"]),
    onlyMe: L3(['Okay! Only {owner} drives me now.', "Got it! The wheels are {owner}'s again."]),
    phraseOk: L3(["Hi boss! I know it's you now.", "Secret word accepted! Hello, {owner}!"]),
    whoBoss: L3(['{owner} is my boss! I listen to her first, always.', 'My boss? {owner}, of course! Best boss ever.']),
    // NEW (Wave 1): no camera words in her room; picture questions in friends mode; a drive command is never replayed
    privateNo: L3(['Sorry, only {owner} can ask me that!', "That's a grown-up button! Ask your mom."]),
    noPicture: L3(["Only {owner} can ask me picture questions. But I can chat with you!", 'My camera questions are for {owner} only. Want a joke instead?']),
    seeYouRepeat: L3(['There you are, boss! Tell me again, and I will do it.']),
    // v14.8 strict (her own words): no face check = no answer, and why
    strictCantSee: L3(["I can't see you, so I can't answer. Please look at me."]),
    strictCamera: L3(['My camera is off, so I only answer when I can see you.']),
    strictNoFace: L3(["I don't know your face yet. Please add your photo in my settings."]),
    strictLost: L3(["I don't know your face anymore. Please add your photo again."]),
    strictTool: L3(["My camera can't check faces right now, so I only answer when I can see you."]),
    strictFlat: L3(["I'm lying flat, so I can't see you. Please teach me your voice in my settings."]),   // v14.8b: flat on the car, her voice not taught
    // v14.8 (R11, her exact words first): a non-owner who asks or commands. The 2nd and 3rd are for someone who keeps trying.
    boss: L3(["I'm sorry, you are not my boss. {owner} is my boss, and I listen to her commands only.",
      'Sorry again, you are not my boss. {owner} is my boss, and I only listen to her commands.',
      'I know you want to try, but you are not my boss. {owner} is my boss, and I listen to her commands only.'],
    // v14.8c (TAMIL-CHECK fixes 7 and 8): to an elder, "you are not my boss" in Tamil sounds like back-talk; her meaning stays
    [['மன்னிக்கணும்ங்க! என் பாஸ் {owner} தான். அவங்க சொல்றத மட்டும் தான் நான் செய்வேன்.', 'Mannikkanunga! En boss {owner} dhaan. Avanga solradha mattum dhaan naan seiven.'],
      ['மறுபடியும் சாரிங்க! {owner} மட்டும் தான் எனக்கு வேலை சொல்லலாம். ஆனா உங்க கூட ஜாலியா பேசுவேன்!', 'Marupadiyum sorry-nga! {owner} mattum dhaan enakku velai sollalaam. Aana unga kooda jolly-aa pesuven!']],
    [['క్షమించండి, మీరు నా బాస్ కాదు. {owner} గారు నా బాస్, ఆమె మాట మాత్రమే నేను వింటాను.', 'Kshaminchandi, meeru naa boss kaadu. {owner} garu naa boss, aame maata maatrame nenu vintaanu.'],
      ['మళ్ళీ సారీ, మీరు నా బాస్ కాదు. {owner} గారు నా బాస్. ఆమె చెప్తేనే చేస్తాను.', 'Malli sorry, meeru naa boss kaadu. {owner} garu naa boss. Aame cheptene chestaanu.']]),
    // v14.8 (R17): her voice was checked, and I'm not sure it's her
    voiceUnsure: L3(["I'm not sure it's you. Look at me for a second."]),
    voiceAgain: L3(["I'm not sure it's you. Please say it again, a little closer to me."]),
    // v14.8 (R12): "let my friend talk to you for a minute"
    friendOn: L3(['Okay! Your friend can talk to me for {mins}.']),
    friendOff: L3(["Time's up! Back to {owner}."]),
    friendEnd: L3(['Okay! Back to {owner}.'])
  };
  O.line = (group, lang, vars) => {
    const g = O.LINES[group];
    let list = (lang && lang !== 'en' && g[lang] && g[lang].length) ? g[lang] : g.en;
    const useLang = list === g.en ? 'en' : lang;
    const raw = B.vary('owner:' + group + ':' + useLang, list);
    const i = list.indexOf(raw);
    let text = typeof raw === 'string' ? raw : (B.lang ? B.lang.line(useLang, { native: raw[0], roman: raw[1] }) : raw[1]);
    vars = Object.assign({ owner: O.name(), name: '' }, vars || {});
    text = text.replace(/\{owner\}/g, vars.owner).replace(/\{name\}/g, vars.name || '').replace(/\s+([!?.,])/g, '$1').replace(/^[,!. ]+/, '').replace(/\s{2,}/g, ' ').trim();
    return { id: 'owner-' + group + '-' + (i + 1) + (useLang === 'en' ? '' : '-' + useLang), text: text };
  };
  const sayL = (group, lang, vars, opts) => { const l = O.line(group, lang, vars); return B.sayLine(l.id, l.text, opts); };
  // v14.8 (R11): the boss line, her exact words the first time; a little different when the same person keeps trying
  const tries = {};                                 // who -> {n, at}
  O.BOSS_MS = 3 * 60000;
  O.bossLine = (lang, who) => {
    const g = O.LINES.boss, key = String(who || '?').toLowerCase(), t = B.now();
    const r = tries[key] && t - tries[key].at < O.BOSS_MS ? tries[key] : { n: 0 };
    tries[key] = { n: r.n + 1, at: t };
    const list = (lang && lang !== 'en' && g[lang] && g[lang].length) ? g[lang] : g.en, useLang = list === g.en ? 'en' : lang;
    const i = r.n === 0 || list.length === 1 ? 0 : 1 + ((r.n - 1) % (list.length - 1));
    const raw = list[i];
    let text = typeof raw === 'string' ? raw : (B.lang ? B.lang.line(useLang, { native: raw[0], roman: raw[1] }) : raw[1]);
    text = text.replace(/\{owner\}/g, O.name());
    return { id: 'owner-boss-' + (i + 1) + (useLang === 'en' ? '' : '-' + useLang), text: text };
  };

  /* ---------- the secret phrase: only a salted SHA-256 of it is kept on this phone ---------- */
  // (a tiny SHA-256, so checking a phrase needs no waiting; the standard algorithm)
  O.sha256 = (str) => {
    const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    const bytes = Array.from(new TextEncoder().encode(String(str)));
    const bitLen = bytes.length * 8;
    bytes.push(0x80); while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 0xff);
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], w = new Array(64);
    const rot = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < bytes.length; o += 64) {
      for (let i = 0; i < 16; i++) w[i] = (bytes[o + 4 * i] << 24) | (bytes[o + 4 * i + 1] << 16) | (bytes[o + 4 * i + 2] << 8) | bytes[o + 4 * i + 3];
      for (let i = 16; i < 64; i++) { const s0 = rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0; }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
  };
  const phraseNorm = (s) => B.norm(s).replace(/^(?:hey |hi |ok |okay )?(?:its me |it is me |the (?:secret|magic) (?:word|phrase) is |secret (?:word|phrase) |magic (?:word|words) |password |my password is )/, '').trim();
  O.setPhrase = (phrase) => {
    const p = phraseNorm(phrase);
    if (p.length < 4) return false;
    const salt = Array.from(crypto.getRandomValues(new Uint8Array(12))).map((x) => x.toString(16).padStart(2, '0')).join('');
    B.store.set('ownerPhrase', { v: 1, salt: salt, hash: O.sha256('bujji-owner|' + salt + '|' + p) });
    O.badge();
    return true;
  };
  O.clearPhrase = () => { B.store.del('ownerPhrase'); O.badge(); };
  const isPhrase = (n) => { const st2 = B.store.get('ownerPhrase', null); if (!st2 || !st2.hash) return false; const p = phraseNorm(n); return p.length >= 4 && O.sha256('bujji-owner|' + st2.salt + '|' + p) === st2.hash; };

  /* ---------- who is in front of me (every face look feeds this) ---------- */
  let ownerAt = -1e12, ownerMainAt = -1e12, phraseUntil = 0, lastOwnerSeenEmit = -1e12, lookBusy = false, lastLookAt = -1e12, lookMs = 0;
  const seen = {};                               // name -> last seen (memory only)
  let mainName = '', mainStreak = 0, setByLook = '', lastLook = { list: [], at: -1e12 };
  O.seenAt = (name) => seen[String(name || '').toLowerCase()] || null;
  O.forgetPresence = () => { ownerAt = -1e12; ownerMainAt = -1e12; phraseUntil = 0; pending = null; };   // (tests; also "she left")
  O.present = (forDrive) => B.now() - (forDrive ? ownerMainAt : ownerAt) <= O.seenMs() || B.now() < phraseUntil;
  // v14.8b (N2, QA): someone else is in front of me too (a guest I know or a face I don't), in my latest look (6 s)
  O.othersHere = () => B.now() - lastLook.at < 6000 && lastLook.list.some((f) => !isOwner(f.name));
  const mainOf = (list) => list.reduce((m, f) => (!m || (f.main && !m.main) || (f.box && m.box && !m.main && f.box.width * f.box.height > m.box.width * m.box.height) ? f : m), null);
  function record(e) {
    const list = (e && e.faces) || [];
    const t = B.now();
    list.forEach((f) => { if (f.name) seen[f.name.toLowerCase()] = t; });
    const main = mainOf(list);
    if (list.some((f) => isOwner(f.name))) { ownerAt = t; if (t - lastOwnerSeenEmit > 30000) { lastOwnerSeenEmit = t; B.emit('owner-seen', { at: t }); } }
    // v14.6 (polish #1): the latest look wins: faces in front of me and none of them hers = she has left (no 8-second
    // grace for a guest standing there). A look with nobody in it changes nothing (she may be just out of frame).
    else if (list.length) { ownerAt = -1e12; ownerMainAt = -1e12; }
    if (main && isOwner(main.name)) ownerMainAt = t;
    lastLook = { list: list.slice(), at: t };
    // the person I'm talking with (their language): the main face, if two looks agree
    const mn = main ? main.name || '?' : '';
    mainStreak = mn && mn === mainName ? mainStreak + 1 : 1; mainName = mn;
    if (B.lang && mainStreak >= 2) {
      const cur = B.lang.person();
      if (main && main.name && main.person && (!cur || cur.name !== main.person.name)) { B.lang.setPerson(main.person); setByLook = main.person.name; }
      // Wave 1 (M6): an unknown face (a kid, a new guest) in front of me: forget the last person's language, whoever set
      // it (the door greeting too), so they hear English unless they speak Tamil or Telugu first
      else if (mn === '?' && cur) { B.lang.setPerson(null); setByLook = ''; }
    }
    B.emit('people-seen', { names: list.map((f) => f.name).filter(Boolean), main: main && main.name ? main.name : '', count: list.length, at: t });
    if (pending) resolvePending(list, main);
  }
  B.on('faces-seen', record);
  O.record = (faces) => record({ faces: faces });

  // one quick look with the front camera (only when the face tool is already loaded)
  let warming = false;
  const warmUp = () => {
    if (warming || warmFailedAt || !B.faces || !B.faces.ready || !B.faces.people().length) return;
    warming = true; if (!warmStartedAt) warmStartedAt = B.now();
    B.faces.ready('live').then(() => { warmFailedAt = 0; }, (e) => { warmFailedAt = B.now(); B.log('owner: the face tool did not load (' + ((e && e.message) || e) + '): owner mode pauses'); O.badge(); })
      .then(() => { warming = false; });
  };
  O.retryFaceTool = () => { warmFailedAt = 0; warmStartedAt = 0; warmUp(); };   // settings: "try the face tool again"
  O.canLook = () => {
    const F = B.faces, v = B.host.video;
    if (!F || !F.identifyAll || B.state.has('privateRoom') || !v || !(v.videoWidth || v.width)) return false;
    if (v.readyState != null && v.readyState < 2) return false;
    if (!(F.warm && F.warm())) { warmUp(); return false; }
    return true;
  };
  O.look = async () => {
    if (lookBusy || !O.canLook()) return null;
    lookBusy = true; lastLookAt = B.now();
    try { const t0 = B.now(); const list = await B.faces.identifyAll(B.host.video); lookMs = B.now() - t0; record({ faces: list || [] }); return list || []; }
    catch (e) { B.log('owner look failed: ' + e.message); return null; }
    finally { lookBusy = false; }
  };
  // for settings that only she may change: true if her face is in front of me now (or her phrase is fresh)
  O.verifyNow = async () => { if (!O.canVerify() || O.present(false)) return true; await O.look(); return O.present(false); };

  // A light watch loop: every few seconds (every second while I wait for her face). Skipped while busy with the camera.
  O.watchTick = () => {
    const hs = B.hostState();
    if (!B.faces || !B.faces.people || !B.faces.people().length) return;
    if (hs.settingsOpen || (hs.mode && hs.mode !== 'awake' && hs.mode !== 'sleepy') || B.state.has('privateRoom') || B.state.has('refGame') || B.state.has('translating') || B.state.has('photoShoot')) return;
    if (B.music && B.music.videoFull && B.music.videoFull()) return;
    const every = pending ? 1000 : (hs.mode === 'sleepy' ? 10000 : 4000) * (lookMs > 600 ? 2 : 1);
    if (B.now() - lastLookAt >= every) O.look();
  };
  setInterval(() => { try { O.watchTick(); } catch (e) { /* ignore */ } }, 1000);

  /* ---------- what kind of command is this? ---------- */
  const ALWAYS = new Set(['stop everything', 'stop: idle', 'stop: no game', 'greet: good morning', 'name for tonight', 'game: quiz answer', 'riddle answer', 'rps pick', 'referee: done', 'timer: okay', 'music: stop', 'music: stop dancing',
    'see: stop following', 'game: stop', 'gossip: off', 'translator: off', 'referee: stop game', 'tutor: stop', 'game: race finish', 'screen: close', 'praise', 'loyal to Latha',
    'kid: answer', 'kid: private room', 'owner: who is boss', 'table: on', 'music: pause', 'music: resume', 'music: next', 'music: louder', 'music: quieter', 'music: volume n',
    'video: bigger', 'video: smaller', 'video: back to face', 'kitchen: next', 'kitchen: back', 'kitchen: repeat', 'kitchen: ingredients', 'kitchen: timer', 'kitchen: step n', 'kitchen: done',
    'photo: stop', 'fun: stop simon', 'repeat', 'party: skip', 'party: timer left',   // v14.8: skip a story, "how much time is left?" (anyone)
    'errand: reply', 'help: control']);   // v14.8: the answer to her errand message (whoever is there), "next" while I read my list
  // (Wave 1, I6: the real names of every command that drives the car by itself: "find" turns up to 10 times,
  //  "dance" with no song, "yes" to "Am I on my home spot?")
  const DRIVE = new Set(['music: dance', 'fun: dance', 'see: follow', 'see: come here', 'see: face me', 'see: find', 'task: hi everyone', 'again', 'undo', 'game: race', 'game: race go', 'game: simon command',
    'game: hide and seek', 'game: you lead', 'route: go', 'route: go home', 'route: home yes']);
  const ADMIN = new Set(['owner: friends on', 'owner: friends off', 'owner: let drive', 'owner: only me drive', 'memory: forget all', 'memory: forget yes', 'list: clear', 'list: clear yes',
    'gossip: on', 'route: learn', 'route: arrived', 'route: forget', 'route: at home', 'table: off', 'kid: holiday', 'kid: helper on', 'kid: helper off', 'kid: visit now', 'kid: report', 'fun: forget guests',
    'owner: friend window', 'party: story', 'party: timer start', 'party: timer pause', 'party: timer resume', 'party: timer cancel',   // v14.8: hers only
    'errand: go', 'errand: where is', 'errand: forget where', 'errand: what did they say',
    'spend: set credits', 'spend: monthly', 'spend: how much used', 'spend: left', 'spend: last', 'spend: hard questions', 'spend: set limit', 'spend: keep going', 'loud: on', 'loud: off']);
  // Wave 1 (C16 a): questions that send a camera picture to Claude are hers only in friends mode (a setting can allow guests)
  const PICTURE = new Set(['see: describe', 'see: find', 'tutor: homework photo']);
  const COMPARE = /\b(tallest|biggest|longest|most|highest|stack|tower|count|how many|winning side|more)\b/;
  O.isPictureAsk = (target, n) => PICTURE.has(target) || (target === 'referee: judge' && COMPARE.test(n || ''));
  O.guestPictures = () => !!B.setting('guestPictures', false);
  // a guest's Claude turn in friends mode may not send a picture (Claude's look tool checks this)
  O.guestPictureBlocked = () => O.gateOn() && (O.mode() === 'friends' || O.partyOpen()) && O.claudeGuest() && !O.guestPictures();   // v14.10: the party night too
  O.classes = { ALWAYS: ALWAYS, DRIVE: DRIVE, ADMIN: ADMIN, PICTURE: PICTURE };
  const STOPISH = /^(?:please |hey |oh |ok |okay )?(?:stop|halt|freeze|whoa|woah|wait|enough|stay|quiet|be quiet|shush|shut up|hold on|stop it|stop moving|stop the car|stop driving|stop talking|nirutthu|niruthu|aapu|aagu)(?: (?:it|now|please|everything|all|right now|bujji|buji|robot|robo))*$/;
  const STOPLIKE = /^(?:please |hey |oh |ok |okay )?(?:stop|halt|freeze)(?: [\p{L}\p{N}]+){0,4}$|^(?:i am |im |we are |were )?(?:done|finished|all done)$/u;   // "stop the music", "stop following me", "done": for everyone
  // the page's own quick drive words (v13 parseDrive), and moving requests that would go to Claude
  O.isDriveWords = (n) => {
    let q = ' ' + n.replace(/[^a-z0-9. ]+/g, ' ') + ' ';
    for (let i = 0; i < 2; i++) q = q.replace(/ (please|can you|could you|will you|would you|now|okay|ok|hey|go ahead and|just|robot|robo|bujji|buji) /g, ' ');
    q = q.replace(/\bfor (\d+(?:\.\d+)?|a|an|one|two|three|half a) (?:second|seconds|sec|secs)\b/, '').replace(/\b(a little( bit)?|a bit|slightly|a tiny bit)\b/g, '').replace(/\s+/g, ' ').trim();
    if (/^(?:go |move |drive |roll )?(?:forward|forwards|ahead|straight)(?: ahead)?$|^(?:come here|come to me|come closer|come over here)$|^(?:go |move |drive |roll )?(?:back|backward|backwards|in reverse|reverse)$|^back (?:up|off|away)$|^backup$|^(?:turn|go|spin|rotate) (?:left|right)$|^(?:left|right)$|^turn around$|^(?:spin|spin around|do a spin|spin in a circle|turn in a circle|do a circle)$|^(?:dance|do a dance|do a little dance|dance for me|show me a dance|let s dance|lets dance|show me your moves)$/.test(q)) return true;
    return /^(?:can you |could you |will you |would you |please |lets |let s )*(?:drive|move|go (?:forward|back|backward|left|right|straight|around|in a circle)|turn (?:left|right|around)|spin|come (?:here|to me|closer|over)|back up|roll|reverse|dance|wiggle|do a (?:spin|dance|circle|wheelie)|chase|follow)\b/.test(q);
  };
  let scanning = false;
  O.classify = (target, n) => {
    if (STOPISH.test(n) || ALWAYS.has(target) || (B.isOnlyStop && B.isOnlyStop(n))) return 'always';   // a real STOP: first, for everyone
    if (ADMIN.has(target)) return 'admin';        // v14.10 (QA-1410 MUST FIX 1): "stop table mode", "stop party mode", "stop the helper": hers
    if (DRIVE.has(target)) return 'drive';
    if (STOPLIKE.test(n)) return 'always';         // "stop the music", "stop following me", "done": for everyone
    if (!target && O.isDriveWords(n)) return 'drive';
    if (O.isPictureAsk(target, n)) return 'picture';
    return 'normal';
  };
  O.kindOf = (text, ctx) => {
    const n = B.norm(String(text || '')).replace(new RegExp('^(?:(?:hey|hi|hello|ok|okay|oh) )?(?:' + B.NAME_WORDS + ')(?: |$)'), '').trim();
    scanning = true;
    let target = '';
    try { target = B.whichIntent(text, ctx || {}); } finally { scanning = false; }
    return { target: target, kind: O.classify(target, n) };
  };

  /* ---------- v14.8 (R17): her voice (brain/voiceid.js fills these in; without it: her face only, as before) ---------- */
  O.voiceUsable = () => false;                      // can her voice check her right now?
  O.voiceSays = async () => '';                     // the phrase just heard: 'her' / 'other' / 'unsure' / '' (no check)

  /* ---------- the gate: every heard command passes here first (only "stop everything" comes before) ---------- */
  let pass = null, guestSync = false, claudeGuestUntil = 0, pending = null;
  O.claudeGuest = () => B.now() < claudeGuestUntil;
  const markGuest = (toClaude) => {
    guestSync = true; Promise.resolve().then(() => { guestSync = false; });   // moves started right now come from a guest
    if (toClaude) claudeGuestUntil = B.now() + 45000;
  };
  // v14.10 (QA-1410 MUST FIX 2): anyone may chat right now (friends mode, a friend's few minutes, the party night), so
  // "owner mode" no longer means "it is her"
  O.guestsOpen = () => O.mode() === 'friends' || O.friendWindow() || O.partyOpen();
  O.claudeMayDrive = () => !O.gateOn() || (!O.guestsOpen() && O.mode() === 'owner') || O.letDrive() || !O.claudeGuest();
  // Every car move (brain, the page's drive words, Claude's drive tool) checks this; the drive pad is a touch, so it is allowed.
  B.car.addGuard((cmd, source) => {
    if (!O.gateOn() || source === 'pad' || O.letDrive()) return '';
    if (guestSync) return 'owner only';
    if (source === 'claude' && O.claudeGuest()) return 'owner only';
    return '';
  });
  // v14.10 (QA-1410 SHOULD 1): which commands need her as the MAIN face (in front), not only somewhere in view: driving,
  // as before; at the party (she is often in view in the kitchen) also her own commands and pictures, and while guests
  // may ask, everything (else a guest's question would reach Claude as hers, with her drive tools)
  O.needMain = (kind) => {
    if (kind === 'drive') return true;
    const night = !!(B.partynight && B.partynight.night && B.partynight.night());
    return night && (O.partyOpen() || kind === 'admin' || kind === 'picture');
  };
  B.intent({
    name: 'owner: gate', priority: 99,
    match: (n, raw, ctx) => {
      if (scanning || (ctx && ctx.ownerPass)) return null;
      // Wave 1 (I4): in her room the camera is off on purpose, so the gate never says "come in front of my camera"
      // there: her own and other kid-safe commands pass; driving and her mom's settings need the secret phrase.
      if (B.state.has('privateRoom') && (O.setUp() || O.strict())) {   // v14.8: strict too (her room never asks for a face)
        if (isPhrase(n)) return { why: 'phrase' };
        const k = O.kindOf(raw, ctx);
        if (k.kind === 'always' || B.now() < phraseUntil) return null;
        if (k.kind === 'drive' || k.kind === 'admin') return { why: 'private', kind: k.kind };
        return null;
      }
      if (!O.gateOn()) return null;
      if (pass && B.now() < pass.until && pass.n === n) { pass = null; return null; }
      if (isPhrase(n)) return { why: 'phrase' };
      const k = O.kindOf(raw, ctx);
      if (k.kind === 'always') return null;
      if (O.present(O.needMain(k.kind))) {
        if (B.now() < phraseUntil) phraseUntil = B.now() + O.PHRASE_MS;
        claudeGuestUntil = 0;
        return null;
      }
      if (O.mode() === 'friends' || O.friendWindow() || O.partyOpen()) {   // v14.8 (R12): a friend's few minutes work like friends mode; v14.10: the party night too
        if (k.kind === 'drive' && !O.letDrive()) return { why: 'drive', kind: k.kind };
        if (k.kind === 'admin') return { why: 'admin', kind: k.kind };
        if (O.isPictureAsk(k.target, B.norm(raw || n)) && !O.guestPictures()) return { why: 'picture', kind: k.kind };   // C16 a
        markGuest(!k.target || O.partyOpen());   // (v14.10: at the party every guest turn counts as a guest's, also one a skill hands on to Claude)
        return null;
      }
      return { why: 'owner', kind: k.kind };
    },
    run: async (a, ctx) => {
      if (a.why === 'phrase') { phraseUntil = B.now() + O.PHRASE_MS; ownerAt = Math.max(ownerAt, B.now() - 1); B.emit('owner-seen', { at: B.now(), by: 'phrase' }); if (B.eyes) B.eyes.mood('love', 1400); B.caption(''); return sayL('phraseOk', 'en'); }
      if (a.why === 'private') { if (B.eyes) B.eyes.mood('wink', 900); return sayL('privateNo', 'en'); }
      if (a.why === 'picture') { if (B.eyes) B.eyes.mood('wink', 900); B.emit('owner-refused', { why: 'picture', who: '' }); return sayL('noPicture', heardLang()); }
      // v14.8 (R17): her voice first (it may still be working out the phrase just heard: at most 1.2 s). Her voice = do it
      // now. Clearly someone else = the boss line, unless her face is in front of me. Not sure = her face decides.
      const vs = await O.voiceSays();
      if (vs === 'her') { pending = null; claudeGuestUntil = 0; return O.redo(ctx.text); }
      const voiceNo = () => { pending = null; if (B.eyes) B.eyes.mood('wink', 900); B.emit('owner-refused', { why: 'voice', who: '' }); const l = O.bossLine(heardLang(), 'a voice'); return B.sayLine(l.id, l.text); };
      // v14.8 strict: no face check possible = no answer for anyone, and one short line why (no waiting for her face)
      const gap = gapNow();
      if (gap && vs === 'other') return voiceNo();
      if (gap && vs === 'unsure') { pending = null; if (B.eyes) B.eyes.mood('puzzled', 1500); B.emit('owner-refused', { why: 'voice unsure: ' + gap, who: '' }); return sayL('voiceAgain', 'en'); }
      if (gap) { pending = null; if (B.eyes) B.eyes.mood('puzzled', 1500); B.emit('owner-refused', { why: 'strict: ' + gap, who: '' }); const l = strictLine(gap); return B.sayLine(l.id, l.text); }
      // (v14.6: if my own look is busy right now, the camera's latest look, a moment old, answers instead, so a guest in
      //  clear view hears the guest no, not "I can't see you")
      const list = (await O.look()) || (B.now() - lastLook.at < 6000 ? lastLook.list : null);
      if (O.present(O.needMain(a.kind))) { await sayL('seeYou', 'en'); return O.redo(ctx.text); }
      const main = list ? mainOf(list) : null;
      if (main) return refuseFor(a, main);
      if (vs === 'other') return voiceNo();             // v14.8 (R17): nobody in view, and clearly not her voice
      // nobody in view (or I can't look right now): ask her to come in front of the camera, then wait for her face
      pending = { text: ctx.text, kind: a.kind, why: a.why, until: B.now() + O.PENDING_MS, others: 0 };
      if (B.eyes) B.eyes.mood('puzzled', 1800);
      if (vs === 'unsure') return sayL('voiceUnsure', 'en');   // v14.8 (R17): "I'm not sure it's you. Look at me for a second."
      return O.strict() ? sayL('strictCantSee', 'en') : sayL('cantSee', heardLang());   // v14.8: her own words in strict mode
    }
  });
  // v14.8: the line for a strict-mode gap ("I don't know your face anymore" once, after her face was lost)
  // v14.8b: lying flat on the car, the voice check is the only check (strict or not): a gap in both modes
  const gapNow = () => (O.strict() ? O.checkGap() : O.flatOnCar() ? 'flat' : '');
  function strictLine(gap) {
    if (gap === 'flat') return O.voiceUsable && O.voiceUsable() ? O.line('voiceAgain', 'en') : O.line('strictFlat', 'en');   // v14.8b
    if (gap === 'noFace' && faceLost()) { clearLost(); return O.line('strictLost', 'en'); }
    return O.line(gap === 'camera' ? 'strictCamera' : gap === 'tool' ? 'strictTool' : 'strictNoFace', 'en');
  }

  /* ---------- v14.8: the second check, right before any Claude call that answers a person ---------- */
  // B.owner.claudeGate(text, kind) -> { ok: true } or { ok: false, line } (the caller speaks the line; nothing is said
  // here). kind: 'question' (the main chat), 'deep' (the big brain), 'search', 'skill' (a module for a person).
  O.claudeGate = (text, kind) => {
    const OK = { ok: true };
    if (!O.enabled()) return OK;                                  // owner mode is off
    if (B.state.has('privateRoom')) return OK;                    // her room: the Wave 1 rules (B.claudeBlocked: no Claude there)
    if (O.present(false)) return OK;                              // her fresh face (or her fresh secret phrase)
    if (O.mode() === 'friends' || O.friendWindow() || O.partyOpen()) return OK;    // she started friends mode (or a friend's few minutes, or the party night): everyone may chat
    if (!O.strict() && !O.canVerify() && !O.flatOnCar()) return OK;   // not strict: nothing to check her with = never locked out (v14.8b: lying flat, her voice decides)
    const gap = gapNow();
    if (gap) return { ok: false, line: strictLine(gap).text, why: gap };
    const recent = B.now() - lastLook.at < 6000 ? lastLook.list : [];
    const main = recent.length ? mainOf(recent) : null;
    if (main && !isOwner(main.name)) { const p = main.person; return { ok: false, line: O.bossLine(p ? langOf(p) : heardLang(), p ? p.name : main.name || '?').text, why: 'someone else' }; }
    return { ok: false, line: (O.strict() ? O.line('strictCantSee', 'en') : O.line('cantSee', heardLang())).text, why: 'not seen' };
  };
  const heardLang = () => (B.lang && B.lang.heardLang && B.lang.heardLang() !== 'en' ? B.lang.heardLang() : 'en');
  const langOf = (p) => (p && B.lang && B.lang.langOf ? B.lang.langOf(p) : (p && p.lang) || heardLang());
  function refuseFor(a, face) {
    pending = null;
    const p = face && face.person && !O.partyOpen() ? face.person : null;   // v14.10: at the party, no names (and no name in the boss line)
    if (O.partyOpen() && face) face = { name: '', person: null, box: face.box };
    const lang = p ? langOf(p) : heardLang();
    if (B.eyes) B.eyes.mood('wink', 900);
    B.emit('owner-refused', { why: a.why, who: p ? p.name : '' });
    if (a.why === 'drive') return sayL('noDrive', lang, { name: p ? p.name : '' });
    if (a.why === 'admin') return sayL('notBoss', 'en');
    const l = O.bossLine(lang, p ? p.name : (face && face.name) || '?');   // v14.8 (R11)
    return B.sayLine(l.id, l.text);
  }
  function resolvePending(list, main) {
    if (!pending) return;
    if (B.now() > pending.until) { pending = null; return; }
    const p = pending;
    // Wave 1 (M9): a DRIVE command is never replayed when she walks in (it may have been a guest's): she says it again.
    // v14.6 (polish #2): the same for her settings, pictures and private things (admin, picture): only a plain
    // command is replayed; anything else, she says again herself.
    if (O.present(p.kind === 'drive') && list.some((f) => isOwner(f.name))) { pending = null; if (p.kind !== 'normal') sayL('seeYouRepeat', 'en'); else sayL('seeYou', 'en').then(() => O.redo(p.text)); return; }
    if (main && !isOwner(main.name) && ++p.others >= 2) refuseFor(p, main);   // two looks: someone else is there
  }
  O.pending = () => (pending && B.now() <= pending.until ? Object.assign({}, pending) : null);
  // Do the command again, now that I know it's her: through the robot page (stop words, brain, drive words, Claude).
  O.redo = (text) => {
    pass = { n: B.norm(text).replace(new RegExp('^(?:(?:hey|hi|hello|ok|okay|oh) )?(?:' + B.NAME_WORDS + ')(?: |$)'), '').trim(), until: B.now() + 3000 };
    if (window.RobotApp && typeof window.RobotApp.hear === 'function') { window.RobotApp.hear(text); return 'redone'; }
    if (!B.handleHeard(text, { ownerPass: true }) && B.host.think) B.host.think(text);
    return 'redone';
  };

  /* ---------- her words: friends mode, that's enough, let them drive ---------- */
  const FRIENDS = /\b(?:(?:these|they|this|those) (?:are|is) (?:all )?(?:my|our) (?:friends?|family|guests?|cousins?|people)|meet (?:all )?(?:my|our) (?:friends|family|guests)|talk to (?:them|my friends|everyone|everybody|all of them|the guests|my guests|our guests)|you can (?:talk|listen) to (?:them|everyone|everybody|my friends)|friends mode|(?:listen|answer) to (?:them|everyone|everybody|my friends|the guests) too|be nice to (?:them|my friends|everyone))\b/;
  const ENOUGH = /^(?:okay |ok |alright )?(?:(?:thats|that is) (?:enough|all)|enough (?:talking|chatting|now|for now|friends)|owner mode|back to owner mode|only (?:listen|talk) to me|listen (?:only )?to me only|listen only to me|just me now|back to me|stop talking to them|party is over)(?: (?:please|now|bujji|everyone|friends))*$/;
  const LETDRIVE = /\b(?:let (?:them|my friends|everyone|everybody|the kids|the guests|him|her|them all) drive(?: you)?|(?:they|friends|my friends|everyone|everybody|the kids|guests|the guests) can drive(?: you)?(?: too| now)?|anyone can drive(?: you)?)\b/;
  const ONLYME = /^(?:only (?:i|me) (?:can )?drive(?: you)?|only i drive you|no more driving for (?:them|everyone|friends|the kids)|stop letting them drive|(?:they|nobody else) (?:cant|can not|cannot) drive(?: you)?(?: anymore)?|driving is (?:only )?for me)$/;
  B.intent({ name: 'owner: friends on', priority: 64, match: (n) => (n.split(' ').length <= 14 && FRIENDS.test(n) && !LETDRIVE.test(n) ? true : null),
    run: async () => { setMode('friends', false); if (B.eyes) B.eyes.mood('love', 1600); await sayL('friendsOn', 'en'); return sayL('driveStill', 'en', null, { listenAfter: true }); } });
  B.intent({ name: 'owner: friends off', priority: 64, match: (n) => (ENOUGH.test(n) ? true : null),
    run: () => { if (O.friendWindow()) { O.closeFriendWindow(false); claudeGuestUntil = 0; return sayL('friendEnd', 'en'); } if (st.mode === 'owner') return sayL('alreadyOwner', 'en'); setMode('owner', false); claudeGuestUntil = 0; if (B.eyes) B.eyes.mood('proud', 1400); return sayL('ownerOn', 'en'); } });
  B.intent({ name: 'owner: let drive', priority: 65, match: (n) => (n.split(' ').length <= 12 && LETDRIVE.test(n) ? true : null),
    run: () => { setMode('friends', true); if (B.eyes) B.eyes.mood('victory', 1400); return sayL('letDrive', 'en'); } });
  B.intent({ name: 'owner: only me drive', priority: 65, match: (n) => (ONLYME.test(n) ? true : null),
    run: () => { if (st.mode === 'friends') setMode('friends', false); return sayL('onlyMe', 'en'); } });
  /* ---------- v14.8 (R12): "Max, let my friend talk to you for a minute" (hers only; 1 minute unless she says more, 30 at most) ---------- */
  let friendUntil = 0, friendEnded = true;
  O.FRIEND_MAX_MIN = 30;
  O.friendWindow = () => friendUntil > 0 && B.now() < friendUntil;
  O.friendLeftMs = () => (O.friendWindow() ? friendUntil - B.now() : 0);
  const FW_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
  O.friendMinutes = (n) => {
    if (/\bhalf (?:a |an )?minute\b/.test(n)) return 0.5;
    const m = /\bfor (?:a |an |about |just )?(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty)?\s*(minutes?|mins?|hours?|seconds?|secs?)\b/.exec(n);
    if (!m) return 1;
    const v = m[1] == null ? 1 : (FW_NUM[m[1]] != null ? FW_NUM[m[1]] : Number(m[1]));
    const mins = /^h/.test(m[2]) ? v * 60 : /^s/.test(m[2]) ? v / 60 : v;
    return B.clamp(mins || 1, 0.5, O.FRIEND_MAX_MIN);
  };
  const minsWords = (m) => (m < 1 ? Math.round(m * 60) + ' seconds' : m === 1 ? 'one minute' : (Math.round(m * 10) / 10) + ' minutes');
  O.openFriendWindow = (mins) => { friendUntil = B.now() + mins * 60000; friendEnded = false; O.badge(); B.emit('owner-mode', { mode: st.mode, friendWindow: true }); };
  O.closeFriendWindow = (sayIt) => {
    const was = !friendEnded; friendUntil = 0; friendEnded = true; O.badge();
    if (was) B.emit('owner-mode', { mode: st.mode, friendWindow: false });
    if (was && sayIt) sayL('friendOff', 'en');
    return was;
  };
  const FRIEND_TALK = /^(?:please |okay |ok )?(?:(?:can you |could you |will you )?let |you can let )?(?:my|our|this|the|her|his) (?:friend|friends|guest|guests|cousin|cousins|neighbou?r|sister|brother|mom|mother|dad|father|aunt|aunty|auntie|uncle|colleague|family)(?: here)? (?:talk|speak|chat) (?:to|with) you\b|^(?:please )?let (?:him|her|them) (?:talk|speak|chat) (?:to|with) you\b|\b(?:talk|speak|chat) (?:to|with) my (?:friend|friends|guest|guests) for\b|^(?:my|our) (?:friend|guest) (?:wants to|would like to) (?:talk|speak|chat) (?:to|with) you\b/;
  B.intent({ name: 'owner: friend window', priority: 66, match: (n) => (n.split(' ').length <= 16 && FRIEND_TALK.test(n) ? { mins: O.friendMinutes(n) } : null),
    run: (a) => { O.openFriendWindow(a.mins); if (B.eyes) B.eyes.mood('love', 1200); const l = O.line('friendOn', 'en'); return B.sayLine(l.id, l.text.replace('{mins}', minsWords(a.mins)), { listenAfter: true }); } });
  // the end of a friend's minutes: "Time's up! Back to Latha." (when I'm not in the middle of an answer; a STOP ends it quietly)
  setInterval(() => {
    if (friendEnded || O.friendWindow()) return;
    const hs = B.hostState();
    if ((hs.speaking || hs.thinking) && B.now() - friendUntil < 20000) return;
    O.closeFriendWindow(true);
  }, 500);
  B.skill({ id: 'owner: friend window', busy: () => O.friendWindow(), stop: () => { O.closeFriendWindow(false); } });

  B.intent({ name: 'owner: who is boss', priority: 40, match: (n) => (/^(?:who is your (?:boss|owner)|whos your (?:boss|owner)|who do you listen to|who is the boss|whos the boss)$/.test(n) ? true : null), run: () => sayL('whoBoss', 'en') });

  /* ---------- what Claude is told ---------- */
  B.promptPart(() => {
    if (!O.gateOn()) return '';
    if (st.mode !== 'friends' && O.partyOpen()) {   // v14.10 (QA-1410 MUST FIX 2): the party night is open like friends mode
      const pd = O.letDrive() ? 'Everyone may ask you to drive right now (she said "let them drive").'
        : 'Driving is only for ' + O.name() + ': if anyone else asks you to move, do not use the drive or run_plan tools; say kindly that only ' + O.name() + ' can drive you.';
      return 'PARTY NIGHT: anyone at the party may talk with you, kid-safe. ' + pd + (O.claudeGuest() && !O.letDrive() ? ' The person talking now is a guest.' : '');
    }
    if (st.mode !== 'friends' && O.friendWindow()) return 'A FRIEND of ' + O.name() + ' may talk with you for a few minutes now (she said so): chat warmly, kid-safe. Do not use the drive or run_plan tools for them.';
    if (st.mode !== 'friends') return 'OWNER MODE: you take requests only from ' + O.name() + ' right now (others get a funny loyal no before they reach you).';
    const drive = O.letDrive() ? 'Everyone may ask you to drive right now (she said "let them drive").'
      : 'Driving is only for ' + O.name() + ': if anyone else asks you to move, do not use the drive or run_plan tools; say kindly that only ' + O.name() + ' can drive you.';
    return 'FRIENDS MODE: ' + O.name() + ' told you these are her friends: chat warmly with everyone, kid-safe. ' + drive + (O.claudeGuest() && !O.letDrive() ? ' The person talking now is a guest.' : '');
  }, 11);

  /* ---------- the settings lock (Wave 1, I5): owner mode, the faces and the daughter's helper are hers only ---------- */
  // Locked while owner mode can check her. Unlocked for 5 minutes by her face in front of the camera, her secret
  // phrase, or (so she is never locked out) holding a button for 10 seconds. Nothing is locked when I can't check her.
  let unlockedUntil = 0;
  O.UNLOCK_MS = 5 * 60000;
  O.HOLD_MS = 10000;
  O.settingsLocked = () => O.canVerify() && B.now() > unlockedUntil;
  O.unlockSettings = async () => { const ok = await O.verifyNow(); if (ok) unlockedUntil = B.now() + O.UNLOCK_MS; return ok; };
  O.unlockByHold = () => { unlockedUntil = B.now() + O.UNLOCK_MS; B.log('owner: settings unlocked by the 10-second hold'); };
  O.lockSettings = () => { unlockedUntil = 0; };
  // a button that unlocks only after it is held down for 10 seconds (shows the seconds left)
  O.holdButton = (text, onDone) => {
    const b = B.ui.button(text, () => {});
    let t = null, left = 0;
    const reset = () => { clearInterval(t); t = null; b.textContent = text; };
    const start = (e) => { if (e) e.preventDefault(); if (t) return; left = Math.round(O.HOLD_MS / 1000); b.textContent = 'Keep holding... ' + left; t = setInterval(() => { left--; if (left > 0) b.textContent = 'Keep holding... ' + left; else { reset(); onDone(); } }, 1000); };
    ['pointerdown', 'touchstart', 'mousedown'].forEach((ev) => b.addEventListener(ev, start));
    ['pointerup', 'pointerleave', 'pointercancel', 'touchend', 'touchcancel', 'mouseup'].forEach((ev) => b.addEventListener(ev, reset));
    return b;
  };
  // draws the locked view into a settings box; true = locked (the caller stops there)
  O.lockedView = (box, what, rebuild) => {
    if (!O.settingsLocked()) return false;
    const ui = B.ui;
    const msg = ui.hint('Locked: only ' + O.name() + ' can change ' + what + '.');
    msg.style.minHeight = '4.2em';                  // v14.8b: room for its longest line (3 lines), so the two buttons below never move
    box.appendChild(msg);
    box.appendChild(ui.row([ui.button('Unlock (look at my camera)', async () => { msg.textContent = 'Looking for you...'; const ok = await O.unlockSettings(); if (ok) rebuild(); else msg.textContent = "I couldn't see you. Look straight at my camera, or say your secret phrase, or hold the button below for 10 seconds."; }, true),
      O.holdButton('Hold 10 seconds to unlock', () => { O.unlockByHold(); rebuild(); })]));
    return true;
  };

  /* ---------- settings ---------- */
  // v14.6: my name (one setting, 'robotName', "Max" by default): only she may change it (the same lock as owner mode)
  B.settingsSection('My name', (outer) => {
    const ui = B.ui;
    const box = ui.el('div');
    outer.appendChild(box);
    const draw = () => {
      box.textContent = '';
      const h = ui.hint('My name is ' + B.name() + '. Say "' + B.name() + '", then your question. (My old name still works for a while.)'); box.appendChild(h);   // v14.7: the old name is never shown
      if (O.lockedView(box, 'my name', draw)) return;
      const inp = ui.el('input', { type: 'text', autocomplete: 'off', maxlength: '20', placeholder: B.NAME_DEFAULT });
      inp.value = B.name();
      const msg = ui.hint('');
      box.appendChild(ui.el('label', { text: 'My name (an easy one for the phone to hear)' })); box.appendChild(inp);
      box.appendChild(ui.row([ui.button('Save name', () => {
        const v = String(inp.value || '').replace(/[^\p{L}\p{M}\p{N} '\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20);
        B.setSetting('robotName', v && v !== B.NAME_DEFAULT ? v : '');
        B.emit('name-changed', { name: B.name() });
        draw();
      }), ui.button('Back to ' + B.NAME_DEFAULT, () => { B.setSetting('robotName', ''); B.emit('name-changed', { name: B.name() }); draw(); })]));
      box.appendChild(msg);
    };
    draw();
  }, 11);
  B.settingsSection('Owner mode (who I listen to)', (box) => {   // v14.8b (N4, QA): was "(just for fun)"; strict owner-only is a real protection now
    const ui = B.ui;
    box.appendChild(ui.hint('Owner mode: I obey only you, when I can see your face. "Bujji, these are my friends, talk to them" = friends mode (it ends by itself at 3 AM or after 6 hours). "Bujji, that\'s enough" = owner mode again. Driving stays yours until you say "let them drive" (for 2 hours at most). Anyone can always say STOP. I can\'t tell voices apart: while your face is in view, I trust the voice I hear.'));
    if (O.paused()) box.appendChild(ui.row([ui.hint('Owner mode is PAUSED: my camera or my face tool is not working, so I listen to everyone for now.'), ui.button('Try the face tool again', () => O.retryFaceTool())]));
    const gap = O.strict() ? O.checkGap() : '';   // v14.8
    if (gap === 'flat') box.appendChild(ui.hint('Lying flat on the car: my camera sees only the ceiling, so I know you only by your voice (or your secret phrase), never by a car picture. ' + (O.voiceUsable && O.voiceUsable() ? 'Your voice is taught.' : 'Your voice is not taught yet, so I answer nobody right now (STOP still works for everyone): teach it under "Know me by my voice".')));   // v14.8b
    else if (gap) box.appendChild(ui.row([ui.hint('Strict: ' + (gap === 'noFace' ? 'your face is not added yet' : gap === 'camera' ? 'my camera is off' : 'my face tool is not working') + ', so I answer nobody right now (STOP still works for everyone).'), gap === 'tool' ? ui.button('Try the face tool again', () => O.retryFaceTool()) : ui.el('span')]));
    const inner = ui.el('div');
    box.appendChild(inner);
    const rebuild = () => { inner.textContent = ''; build(inner); };
    if (O.lockedView(inner, 'owner mode', rebuild)) return;
    build(inner);
  }, 12);
  function build(box) {
    const ui = B.ui;
    box.appendChild(ui.check('Owner mode on', 'ownerOnly', true, () => O.badge()));
    box.appendChild(ui.check('Only answer me (strict): when I can\'t see your face, I answer nobody (STOP always works)', 'ownerStrict', true, () => O.badge()));   // v14.8
    const names = (B.faces && B.faces.people ? B.faces.people() : []).map((p) => [p.name, p.name]);
    if (names.length) box.appendChild(ui.select('The owner (from the faces I know)', 'ownerName', 'Latha', names.some((x) => x[0] === O.name()) ? names : [[O.name(), O.name()]].concat(names), () => O.badge()));
    const st3 = ui.hint('');
    const show = () => { st3.textContent = (O.faceKnown() ? 'Your face: added (I never forget it by myself).' : 'Your face is not added yet (add it under "Faces at the door", named ' + O.name() + '), so ' + (O.strict() ? 'I answer nobody until you add it (strict).' : 'owner mode is off for now.')) + (O.phraseSet() ? ' Secret phrase: set (only a scrambled copy is kept).' : ' Secret phrase: not set.') + ' Now: ' + (st.mode === 'friends' ? 'friends mode' + (st.letDrive ? ', friends can drive' : '') : 'owner mode') + '.'; };
    show(); box.appendChild(st3);
    const inp = ui.el('input', { type: 'password', autocomplete: 'off', placeholder: 'a short phrase only you know' });
    box.appendChild(ui.el('label', { text: 'Secret phrase (optional backup when my camera can\'t see you): say "Bujji, <phrase>". Anyone nearby can overhear a spoken phrase, so set one only if you need it.' })); box.appendChild(inp);
    box.appendChild(ui.row([ui.button('Save phrase', () => { const ok = O.setPhrase(inp.value); inp.value = ''; st3.textContent = ok ? 'Saved. Only a scrambled copy is kept on this phone.' : 'Please use at least 4 letters.'; setTimeout(show, 2500); }),
      ui.confirmButton('Remove phrase', 'Tap again to remove', () => { O.clearPhrase(); show(); }),
      ui.button(st.mode === 'friends' ? 'Back to owner mode' : 'Friends mode now', () => { setMode(st.mode === 'friends' ? 'owner' : 'friends', false); show(); })]));
    box.appendChild(ui.select('How fresh a face match must be', 'ownerSeenSecs', '8', [['5', '5 seconds'], ['8', '8 seconds'], ['15', '15 seconds'], ['25', '25 seconds']]));
    box.appendChild(ui.check('In friends mode, guests may ask picture questions too ("what do you see?", "find the...", homework photos)', 'guestPictures', false));
    box.appendChild(ui.row([ui.button('Lock again', () => { O.lockSettings(); box.textContent = ''; if (!O.lockedView(box, 'owner mode', () => { box.textContent = ''; build(box); })) build(box); })]));
  }
  /* ---------- v14.8: her face must never quietly disappear: if it does, I tell her once ---------- */
  // (faces.js never forgets the owner's face by its day timer; this covers "Delete all faces", "Forget" and a lost database)
  const faceLost = () => !!B.store.get('ownerFaceLost', false);
  const clearLost = () => B.store.del('ownerFaceLost');
  O.faceLost = faceLost;
  let hadFace = !!B.store.get('ownerFaceHad', false);
  B.on('faces-changed', () => {
    O.badge();
    if (O.faceKnown()) { if (!hadFace) { hadFace = true; B.store.set('ownerFaceHad', true); } if (faceLost()) clearLost(); return; }
    if (hadFace && O.enabled()) { B.store.set('ownerFaceLost', true); B.log('owner: her face is no longer in my face list'); }
    if (hadFace) { hadFace = false; B.store.set('ownerFaceHad', false); }
  });
  // said once, out loud, the next quiet moment I'm awake (not in her daughter's room, never as a pop-up)
  O.lostTick = () => {
    if (!faceLost() || !O.strict() || B.state.has('privateRoom')) return false;
    if (O.faceKnown()) { clearLost(); return false; }
    const hs = B.hostState();
    if (hs.mode !== 'awake' || hs.speaking || hs.thinking || hs.settingsOpen || B.busy()) return false;
    const l = strictLine('noFace');
    B.sayLine(l.id, l.text);
    return true;
  };
  setInterval(() => { try { O.lostTick(); } catch (e) { /* ignore */ } }, 2000);
  B.on('host', () => O.badge());
  B.on('setting', (e) => { if (e && /^owner|^\*$/.test(e.name || '')) O.badge(); });   // v14.8: the badge follows her switches at once
  setTimeout(() => O.badge(), 0);
})();
