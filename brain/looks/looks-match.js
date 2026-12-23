/*
  LooksMatch: "which face did she mean?"  Bujji's on-phone face matcher.
  Plain JavaScript: no page, no network, no sound. Browser: window.LooksMatch. Node: require('./looks-match.js').
  It reads the face library (looks-list.js): each face's name, words and desc, and the family words.

  LooksMatch.understand(text, ctx) -> null (not about faces) or one of:
    { act:'pick', id, score, sure:true }  { act:'ask', ids:[a,b] }  { act:'claude', phrase }  { act:'unknown', phrase }
    { act:'next' }  { act:'prev' }  { act:'surprise' }  { act:'gallery', family }  { act:'keep' }  { act:'cancel' }
    ctx = { list, families, current, gallery, family, asked:[a,b] or null, recent, noClaude }
  LooksMatch.score(phrase, list[, families]) -> [{ id, score, why }] best first
  LooksMatch.claudeRequest(phrase, list) -> { system, content, schema } for Brain.talk.once
  LooksMatch.familyNames(families) -> "I have Everyday, Cute, ... faces. Which one?"
*/
(function (root) {
  'use strict';
  const VERSION = '1.0.0';

  /* ---------- how sure is sure (tuned with tools/match-test.mjs) ---------- */
  const PICK_MIN = 1.2;   // the best face needs this score to be picked
  const ASK_MIN = 1.0;    // ... or this, with a close second, to ask "A or B?"
  const CLOSE = 0.75;     // the second face is "close" when it has 75% of the best score: then ask
  // weights: where a word was found (name, words, desc), family bonus, name fully said, variant faces, bridges, misheard words
  const W = { name: 3, words: 2, desc: 1, fam: 0.6, cover: 1.5, shared: 0.6, inherit: 0.5, means: 0.8, fuzzy: 0.5, unknown: 0.5, galleryFam: 0.5 };

  /* ---------- word lists ---------- */
  const S = (s) => new Set(s.split(/\s+/).filter(Boolean));
  // The name and how ears mishear it ("robot" is also a face word, so it is handled on its own).
  const NAME_RE = /^(?:b[ouh]{1,3}(?:jj?|dj|dg|g)(?:i|ie|y|ee|ey|e)|robo|బుజ్జి|புஜ்ஜி)$/;
  const GREET = S('hey hi hello ok okay oh');
  const POLITE = S('please pls plz can could would will you just kindly hey hi hello ok okay oh now um uh so');
  // "face", "look", "style" (and "mode" when it is not someone else's mode) mean the same. "phase" = how ears hear "face".
  const FACEW = S('face faces look looks style styles phase phases fase theme themes skin skins costume costumes outfit outfits avatar avatars mukham mukhalu moham mugam mugangal moonji mukam mogam ముఖం మొహం முகம் மூஞ்சி');
  const PLURAL = S('faces looks styles phases themes skins costumes outfits avatars mukhalu mugangal');
  const PRON = S('it that this he she everything which thats its');
  const CHANGE_TT = S('maarchu marchu maarchandi maarchuko maathu maattu maaru maari maathi maatru మార్చు மாற்று');   // change (Te/Ta)
  const PUT_TT = S('pettu pettuko petti veyyi vesuko podu pottuko pottukko potu choopinchu chupinchu chupi choopi kaattu kaatu kattu పెట్టు చూపించు போடு காட்டு');
  const WEAKV = S('go be use try put');
  const NEXTW = S('another different new next other else more after inko inkoka inkokati vere veru vera veroka maroka marokati innoru innonu kotha kottha pudhu puthu pudhiya puthiya');
  const PREVW = S('previous prev before prior last earlier munde mundhu munnadi mundhaina munthaiya munnala');
  const SURPRISEW = S('surprise random randomly shuffle any anything whatever lucky choice choose pick decide edho edhaina edhavadhu edhaavadhu ishtam');
  const QW = S('what which how many list show tell options choices menu all have got emi enti yemi yenti enna ennenna evi evvi edi ethu edhu unnayi unnai unnaayi unnay irukku irukka irukkudhu irukkuthu unda choopinchu chupinchu chupi kaattu kaatu');
  const FIRSTW = S('first 1st firstu modhati modati modhatidi modatidi modhatidhi mudhal mudhaladhu mudhalavadhu mudhalathu');
  const SECONDW = S('second 2nd secondu rendo rendodi rendavadi rendavadhi irandu irandavadhu irandaavathu randaavathu other latter last');
  const YESW = S('yes yeah yep yup ya yah sure ok okay okey avunu aunu haan ha aamaa aama sari seri sare correct right exactly');
  const NOPE = S('no nope nah not dont never neither none vaddu vadhu ledu kaadu venda vendam illa illai nahi');
  const POS = new Set([...YESW, ...S('keep like love perfect good great nice awesome super lovely pretty beautiful wonderful cool wow done this that it select wear use take save best better fine bagundi bagunnadi baagundi bagundhi nalla idhi idi ithu idhu idhe ide ithe adhe ade adhu athu chala romba azhaga azhagaa andanga')]);
  const CANCELW = S('never nevermind mind cancel forget leave undo back old older paatha pazhaya pazhayadhu paatadi');
  const KC_EXTRA = S('thanks thank is looks so much lot will ill i me the a really very one');
  // Bare descriptions ("the robot one") only in face talk, and only with these small words around them.
  const BARE_OK = S('the a an one ones with for something some thing that this those kind of like little bit please maybe and or in on from i can you see me my your more really very just ok okay hmm um uh all which so now how about what face look style phase faces looks styles show give want wear try use put pick choose take go switch change make be');
  const PRAISE_ADJ = S('cute pretty nice lovely beautiful good great awesome cool amazing gorgeous adorable sweet funny wonderful super perfect fantastic best better fine okay ok smart');
  const EMOTION = S('happy sad angry mad upset surprised shocked scared afraid crying cry laughing laugh wink winking smile smiling smiley grumpy confused thinking bored excited kiss kissy');
  const PERSONAL = S('calm funny silly normal quiet serious good nice careful happy sad angry polite brave kind gentle still ready regular relaxed loud quick fast slow friend friends');
  // "<word> mode" that belongs to other skills (personality, owner, table, ...): never ours.
  const MODE_OWNED = S('party normal regular calm quiet relax relaxed relaxing funny silly story storyteller teller owner friend friends table guest kid kids child children drive driving car follow guard game games quiz music dance dancing translator translate translation cooking kitchen chef video movie listen listening sleep sleeping study homework teacher learning privacy private secret safe safety battery power eco sport sports turbo fast slow manual auto automatic demo test debug developer dev chat talk talking silent mute dark light dim');
  // Words that carry no meaning about which face (English, plus Telugu/Tamil in English letters).
  const FILL = S([
    'please pls plz can could would will shall should may might you your yours ur u the a an my me mine some for now little bit kind',
    'of sort like with one ones it its to into in as at on up from and or so just very really too also again that this these those there',
    'then about i im id ill we us lets let s do does did is are am be been being get got have has had want wanna need gonna something thing',
    'things kinda sorta type yourself urself self make made put wear show give use try go going switch change swap turn become',
    'transform morph back hey hi hello oh ok okay um uh hmm well maybe instead what whats which how many list tell all kindly',
    'ki ku ga ni lo la le aa ah ra raa da di nee nii ninnu nidi naa naaku naku un unga ungal unnoda en enaku enakku oka okka oru',
    'konchem koncham konjam dayachesi thayavu seithu', [...NEXTW, ...PUT_TT, ...CHANGE_TT].join(' '),
    'emi enti yemi yenti enna ennenna evi evvi edi ethu edhu unnayi unnai unnaayi unnay irukku irukka irukkudhu irukkuthu unda'
  ].join(' '));

  // A small meaning table: everyday words -> words the face list uses ("keys: targets").
  const MEANS = [
    'machinery mech mechanised mechanized automaton automatic bionic terminator transformer tinman titanium aluminium aluminum electric electrical electronics gadget gizmo wire wiring battery beep boop laser bolt nut cybernetic astronaut spaceman ironman rusty steampunk hitech hightech: robot metal machine',
    'sparkling glittery shimmer shimmery twinkle twinkly glitz: sparkly glitter sparkle',
    'tired nap snooze drowsy yawn yawning pyjamas pajamas bed nightnight sleepytime: sleepy bedtime night',
    'rose magenta fuchsia hotpink: pink', 'navy azure turquoise aqua: blue', 'violet lilac lavender plum mauve: purple lilac', 'purple: lilac violet lavender',
    'golden yellow: gold golden', 'gold: golden', 'mint emerald lime: green', 'green: mint', 'dark: black midnight', 'black: dark midnight',
    'grey gray silver chrome: silver grey steel', 'far distance distant faraway: far away visible',
    'cosmetics lipstick mascara blush glam glamour glamorous diva beautician makeover: makeup',
    'corporate job workplace laptop typing suit nerdy: office work professional', 'ordinary casual standard plain usual: normal everyday',
    'disco dj jolly hooray yay celebrating: party celebration', 'santa frozen freezing: snow winter', 'bhogi uttarayan lohri: kite sankranti',
    'crackers firecrackers lantern: diwali lamp', 'moon lunar: moonlight crescent moon', 'manga: anime kawaii',
    'minecraft mario nintendo atari pacman: pixel arcade videogame', 'television crt: tv', 'teddy bunny puppy: cute',
    'lotus jasmine malle: flower', 'goggles eyeglasses: glasses', 'batman: black stealth ninja', 'old older original: classic'
  ];

  /* ---------- small helpers ---------- */
  // Same as Brain.norm: lowercase, drop apostrophes, every non-letter/number becomes a space (keeps Telugu/Tamil letters).
  const norm = (s) => String(s || '').toLowerCase().replace(/[\u2019']/g, '').replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const words = (s) => s.split(' ').filter(Boolean);
  // Plurals and -ed/-ing: faces -> face, ponies -> pony, glasses -> glass, sleeping -> sleep, dressed -> dress.
  function stem(w) {
    if (w.length <= 3 || !/^[a-z]+$/.test(w)) return w;
    if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
    if (/(?:ss|us|is|ous)$/.test(w)) return w;
    if (/(?:s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
    if (w.endsWith('s')) return w.slice(0, -1);
    let b = '';
    if (w.length >= 6 && w.endsWith('ing')) b = w.slice(0, -3);
    else if (w.length >= 5 && w.endsWith('ed') && !w.endsWith('eed')) b = w.slice(0, -2);
    if (!b) return w;
    return /([^aeiouylsz])\1$/.test(b) ? b.slice(0, -1) : b;   // running -> run
  }
  // A sound key: ph=f, c/q=k, x=ks, z=s, dg/j and soft g = j, no h, no doubles, no vowels after the first letter.
  function key(w) {
    const s = w.replace(/ph/g, 'f').replace(/[cq]/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's').replace(/dg/g, 'j')
      .replace(/g(?=[eiy])/g, 'j').replace(/h/g, '').replace(/(.)\1+/g, '$1');
    return s[0] + s.slice(1).replace(/[aeiouy]/g, '');
  }
  // Edit distance, giving up early once it is more than max.
  function edit(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  // One field of a face -> single words and two-word phrases ("real robot" -> "realrobot").
  function split(text, allPairs) {
    const t = words(norm(text)).filter((x) => !NAME_RE.test(x)), st = t.map(stem), uni = [], joins = [];
    t.forEach((x, i) => { if (!FILL.has(x) && !FACEW.has(x)) uni.push(st[i]); });
    const meaningful = (x) => !FILL.has(x) && !FACEW.has(x);
    for (let i = 0; i + 1 < t.length; i++) if (allPairs || (meaningful(t[i]) && meaningful(t[i + 1]))) joins.push(st[i] + st[i + 1]);
    return { uni, joins };
  }

  /* ---------- the index: built once per face list ---------- */
  let DEF = null;
  function defaults() {
    if (DEF) return DEF;
    if (root.BujjiLooks) return (DEF = root.BujjiLooks);
    try { if (typeof require === 'function') DEF = require('./looks-list.js'); } catch (e) { /* no list here */ }
    return DEF || { LIST: [], FAMILIES: [] };
  }
  const cache = new WeakMap();
  function getIndex(list, families) {
    const old = cache.get(list);
    if (old && old.families === families && old.n === list.length) return old;
    const idx = build(list, families || []);
    cache.set(list, idx);
    return idx;
  }
  function build(list, families) {
    const uni = new Set(), vocab = new Set(), df = new Map(), fam = new Map(), fdf = new Map(), means = new Map();
    const faces = list.map((f) => {
      const F = { id: f.id, family: f.family, style: f.style, own: new Map(), name: [] };
      const put = (arr, w) => arr.forEach((t) => { F.own.set(t, Math.max(F.own.get(t) || 0, w)); vocab.add(t); });
      const nm = split(f.name || '', true), wd = split(f.words || '', false), ds = split(f.desc || '', false);
      F.name = nm.uni;
      put(nm.uni, W.name); put(nm.joins, W.name); put(wd.uni, W.words); put(wd.joins, W.words); put(ds.uni, W.desc); put(ds.joins, W.desc);
      nm.uni.concat(wd.uni, ds.uni).forEach((t) => uni.add(t));
      return F;
    });
    faces.forEach((F) => F.own.forEach((w, t) => df.set(t, (df.get(t) || 0) + 1)));
    // Variant faces (same style as a base face, e.g. Golden Robot of Robot): words they share with the base count less,
    // and they borrow the base's words at half weight, so "mechanical" picks Robot but "gold robot" picks Golden Robot.
    faces.forEach((F) => {
      const B = faces.find((x) => x !== F && x.id === F.style);
      F.w = new Map();
      F.own.forEach((w, t) => { const wb = B && B.own.get(t); F.w.set(t, wb && wb >= w ? w * W.shared : w); });
      if (B) B.own.forEach((wb, t) => { if (!F.own.has(t)) F.w.set(t, wb * W.inherit); });
    });
    families.forEach((g) => {
      const s = new Set(), p = split([g.id, g.say, g.words].join(' '), false);
      p.uni.concat(p.joins).forEach((t) => { s.add(t); vocab.add(t); uni.add(t); });
      fam.set(g.id, s);
      s.forEach((t) => fdf.set(t, (fdf.get(t) || 0) + 1));
    });
    MEANS.forEach((line) => {
      const [k, v] = line.split(':'), to = words(norm(v)).map(stem);
      words(norm(k)).map(stem).forEach((x) => { means.set(x, (means.get(x) || []).concat(to)); uni.add(x); vocab.add(x); });
    });
    uni.forEach((t) => vocab.add(t));
    return { n: list.length, families, faces, uni, vocab, df, fam, fdf, means, nf: families.length, cc: new Map() };
  }
  const idf = (idx, t) => { const d = idx.df.get(t); return d ? Math.log((idx.n + 1) / d) / Math.log(idx.n + 1) : 0; };
  const famIdf = (idx, t) => { const d = idx.fdf.get(t); return d ? Math.log((idx.nf + 1) / d) / Math.log(idx.nf + 1) : 0; };

  // Words the list could mean for one of her words: itself, bridge words, misheard look-alikes. [term, weight, how]
  function cands(t, idx) {
    if (idx.cc.has(t)) return idx.cc.get(t);
    const out = [];
    const addMeans = (x, wt, h) => (idx.means.get(x) || []).forEach((m) => out.push([m, wt * W.means, h]));
    const x = idx.vocab.has(t) ? t : idx.vocab.has(t + 'e') ? t + 'e' : '';
    if (x) { out.push([x, 1, '']); addMeans(x, 1, '>'); }
    else if (t.length >= 4 && /^[a-z]+$/.test(t)) {
      const lim = t.length >= 7 ? 2 : 1, kt = key(t);
      idx.uni.forEach((v) => {
        if (v.length < 4 || Math.abs(v.length - t.length) > 2) return;
        const kv = key(v);
        if (edit(t, v, lim) <= lim || (kt === kv && (kt.length >= 4 || t.slice(0, 2) === v.slice(0, 2))) ||
          (kt.length >= 3 && t.slice(0, 3) === v.slice(0, 3) && edit(kt, kv, 1) <= 1)) {
          out.push([v, W.fuzzy, '~']); addMeans(v, W.fuzzy, '~');
        }
      });
    }
    idx.cc.set(t, out);
    return out;
  }

  /* ---------- scoring ---------- */
  function rank(terms, idx, ctx) {
    ctx = ctx || {};
    const toks = terms.map((t) => ({ t, c: cands(t, idx), imp: 0 })), unknown = [];
    let total = 0;
    toks.forEach((k) => {
      k.c.forEach(([x, wt]) => { k.imp = Math.max(k.imp, Math.max(idf(idx, x), 0.5 * famIdf(idx, x)) * wt); });
      if (!k.imp) { k.imp = W.unknown; unknown.push(k.t); }
      total += k.imp;
    });
    const out = idx.faces.map((F) => {
      let raw = 0, fam = 0, hit = 0, cov = 0;
      const why = [], fset = idx.fam.get(F.family);
      toks.forEach((k) => {
        let best = 0, fb = 0, how = '';
        k.c.forEach(([x, wt, h]) => {
          const v = (F.w.get(x) || 0) * idf(idx, x) * wt;
          if (v > best) { best = v; how = h ? k.t + h + x : x; }
          if (fset && fset.has(x)) fb = Math.max(fb, W.fam * famIdf(idx, x) * wt);
        });
        raw += best; fam += fb;
        if (best > 0) { hit += k.imp; why.push(how); } else if (fb > 0) hit += k.imp * 0.5;
      });
      // Did she say the face's whole name? ("robot" covers "Robot Bujji" fully, "Golden Robot" only half)
      F.name.forEach((n) => { let m = 0; toks.forEach((k) => k.c.forEach(([x, wt]) => { if (x === n && wt > m) m = wt; })); cov += m; });
      cov = F.name.length ? cov / F.name.length : 0;
      let score = raw > 0 ? (raw + fam + W.cover * cov * cov) * (0.5 + 0.5 * hit / total) : 0;
      if (score && ctx.gallery && ctx.family && ctx.family === F.family) score += W.galleryFam;
      return { id: F.id, family: F.family, score: Math.round(score * 100) / 100, why: why.join(' ') + (cov ? ' +name' : '') };
    }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score);
    out.unknown = unknown;
    return out;
  }
  function decide(r) {
    const a = r[0], b = r[1];
    if (!a || a.score < ASK_MIN) return null;
    const close = b && b.score >= CLOSE * a.score;
    if (close) return { act: 'ask', ids: [a.id, b.id] };
    return a.score >= PICK_MIN ? { act: 'pick', id: a.id, score: a.score, sure: true } : null;
  }

  /* ---------- reading her words ---------- */
  function parse(text, idx) {
    const raw = String(text || '');
    let t = words(norm(raw));
    // The wake word at the start: "hey bujji", "ok robot, ..." ("robot face please" keeps its robot).
    if (t.length > 1 && GREET.has(t[0]) && (NAME_RE.test(t[1]) || t[1] === 'robot')) t.shift();
    if (t.length > 1 && t[0] === 'robot' && (/^\W*(?:(?:hey|hi|hello|ok|okay|oh)\W+)?robot\s*[,.!?;:]/i.test(raw) ||
      /^(?:please|can|could|would|will|switch|change|wear|put|show|make|go|be|become|turn|give|try|use|i|lets)$/.test(t[1]))) t.shift();
    const w = [];
    let tail = false;
    const known = (x) => idx.vocab.has(stem(x)) || FACEW.has(x) || FILL.has(x);
    t.forEach((x) => {
      if (NAME_RE.test(x)) { if (w.some((y) => !FILL.has(y))) tail = true; return; }   // "Cute Boogie": a face name
      if (!known(x)) {   // glued Telugu/Tamil endings: robotki, cutega, unicornku, faceu
        for (const sfx of ['ki', 'ku', 'ga', 'ni', 'lo', 'aa', 'u']) {
          const b = x.slice(0, -sfx.length);
          if (x.length > sfx.length + 2 && x.endsWith(sfx) && known(b)) { x = b; break; }
        }
      }
      w.push(x);
    });
    const st = w.map(stem), s = w.join(' '), has = new Set(w), nx = (i) => w[i + 1] || '';
    let lead = 0;
    while (lead < w.length && POLITE.has(w[lead])) lead++;
    let faceNoun = false, owned = false, appear = false, weak = false;
    w.forEach((x, i) => {
      if (FACEW.has(x) && !((x === 'look' || x === 'looks') && (i === lead || nx(i) === 'like' || PRON.has(w[i - 1])))) faceNoun = true;
      if (x === 'mode' || x === 'modes') { const p = w[i - 1]; if (!p || MODE_OWNED.has(p) || FILL.has(p) || PERSONAL.has(p)) owned = true; else faceNoun = true; }
      if (CHANGE_TT.has(x) || /^(?:become|wear|transform|morph)$/.test(x)) appear = true;
      else if (/^(?:switch|change|swap)$/.test(x) && /^(?:to|into|in|your|yourself|ur|it|back|over)$/.test(nx(i))) appear = true;
      else if (x === 'turn' && /^(?:into|to|in)$/.test(nx(i))) appear = true;
      else if (x === 'make' && /^(?:it|yourself|your|you|ur|urself|ya)$/.test(nx(i))) appear = true;
      else if ((x === 'look' || x === 'looks') && (nx(i) === 'like' || i === lead)) appear = true;
      else if (x === 'back' && nx(i) === 'to') appear = true;
      else if (WEAKV.has(x) || PUT_TT.has(x)) weak = true;
    });
    const content = [], cw = [], joins = [], used = new Set();
    w.forEach((x, i) => { if (!FILL.has(x) && !FACEW.has(x) && !YESW.has(x) && !NOPE.has(x) && x !== 'mode' && x !== 'modes') { content.push(st[i]); cw.push(x); } });
    // Two words the list knows as one ("make up" -> makeup, "rain bow" -> rainbow) or as a phrase ("real robot").
    for (let i = 0; i + 1 < w.length; i++) {
      const j = st[i] + st[i + 1], u = w[i] + w[i + 1];
      if (idx.uni.has(u) || idx.uni.has(j)) {
        joins.push(idx.uni.has(u) ? stem(u) : j); used.add(w[i]); used.add(w[i + 1]);
        [st[i], st[i + 1]].forEach((p) => { const k = content.indexOf(p); if (k >= 0) { content.splice(k, 1); cw.splice(k, 1); } });
      } else if (!FILL.has(w[i]) && !FILL.has(w[i + 1]) && idx.vocab.has(j)) joins.push(j);
    }
    cw.forEach((x) => used.add(x));
    const level = faceNoun || tail ? 'face' : appear ? 'verb' : weak ? 'weak' : 'bare';
    return { w, s, has, content, cw, joins, used, level, owned, appear, weak, faceNoun, clean: s };
  }

  /* ---------- never ours: other commands and chat ---------- */
  const NEVER = [
    /\blook(?:s|ing)? (?:at|left|right|up|down|around|round|here|there|for|over|behind|back|away|into|out|outside|inside|under|straight|ahead|toward|towards|forward|this way|that way|me|carefully|closely)\b/,
    /^(?:please )?face (?:me|us|him|her|them|the|this|that|left|right|forward|towards?|away|back|front|here|there|north|south|east|west)\b|\bface (?:me|us)\b|\bturn (?:to|and) face\b/,
    /\b(?:my|our|his|her|their|mommys?|mummys?|daddys?|naa|na|en|nanna|amma|appa) (?:face|mukham|moham|mugam|moonji)\b/,
    /\b(?:learn|remember|recogni[sz]e|know|scan|forget|register|enroll|memori[sz]e|teach|detect|identify)(?:s|es|ed|ing)? (?:\w+ ){0,3}faces?\b/,
    /\bwho am i\b|\bwhose\b|\bwho (?:is|s) (?:this|that|it|me)\b|\bwhos (?:this|that)\b/,
    /\bowner|\bfriends? mode\b|\bdriv(?:e|er|ers|ing)\b|\bwho can\b/,
    /\b(?:go|going|time|went|goes) (?:to )?(?:sleep|bed)\b|\bsleep now\b|^(?:good ?(?:night|morning|evening|afternoon)|night night|nighty night)(?: (?:to you|everyone|all|dear|friend|my friend|da|di|ra|amma|kanna|ma))?$/,
    /\bparty (?:time|host|starts?|is over|over|music|songs?|games?)\b|\blets party\b|\b(?:start|stop|end) the party\b/,
    /^(?:stop|halt|freeze|wait|close|shut|shush|enough|quiet|be quiet|silence)\b/,
    /\b(?:photos?|pictures?|pics?|selfies?|songs?|music|louder|quieter|softer|volume|weather|maps?|timer|alarm|jokes?|movies?|news)\b/,
    /^(?:go|come|move|turn|drive|walk|run|spin|roll)(?: (?:to the|to|a little|little|a bit|bit|slowly|fast|over))? (?:left|right|forwards?|backwards?|straight|ahead|around|round|home|away|outside|inside|upstairs|downstairs|here|there|this way|that way)\b|\b(?:come|go) (?:here|home|away)\b/,
    /\b(?:turn|switch|put) (?:on|off) (?:the )?(?:lights?|lamp|fan|tv|screen|wifi|camera|torch|flash)\b|\b(?:turn|switch) (?:it )?(?:on|off)$/,
    /^(?:please )?(?:be|act|stay|keep|become) (?:a little |a bit |more |less |very |so |really )?(?:calm|funny|silly|normal|quiet|serious|good|nice|careful|happy|sad|angry|polite|brave|kind|gentle|still|ready|regular|relaxed|loud|my friend|friends?)\b/,
    /^(?:i am|im|i feel|i felt|i was|we are)\b/
  ];
  const QUESTION = /^(?:why|how(?! about| many)|when|where|who|whose|is|are|was|were|did|does|do(?! you have)|what(?! about)|whats(?! next)|which(?! one))\b/;
  const PRAISE_A = /^(?:you (?:look|are|re|seem)|youre|ur (?:so|very|face)|your face (?:is|looks))\b/;
  const PRAISE_B = /^(?:so|wow|aww+|very|such|what a|how(?! about| many)|good(?! night)|nice|great|awesome|well done|thank|thanks|cool|amazing|beautiful|lovely|gorgeous|super)\b/;
  const PRAISE_C = /^(?:it|its|that|thats|this)(?: is| s| looks| look)?\b/;

  /* ---------- understand: the main entry ---------- */
  function understand(text, ctx) {
    ctx = ctx || {};
    const list = ctx.list || defaults().LIST, families = ctx.families || defaults().FAMILIES || [];
    if (!list || !list.length) return null;
    const idx = getIndex(list, families), P = parse(text, idx);
    if (!P.w.length) return null;
    const { s, has, content, cw, level } = P;
    const inCtx = !!(ctx.gallery || ctx.recent || ctx.asked), any = (set) => P.w.some((x) => set.has(x));
    const terms = Array.from(new Set(content.concat(P.joins)));
    if (P.owned || NEVER.some((re) => re.test(s))) return null;

    // She is answering "Did you mean A or B?"
    if (ctx.asked && ctx.asked.length === 2) {
      const [a, b] = ctx.asked, rest = content.filter((t) => !FIRSTW.has(t) && !SECONDW.has(t));
      if (any(FIRSTW) && !rest.length) return pick(a);
      if (any(SECONDW) && !rest.length) return pick(b);
      if (any(YESW) && !any(NOPE) && !content.length) return pick(a);
      if (terms.length) {
        const r = rank(terms, idx, ctx).filter((x) => x.id === a || x.id === b);
        if (r[0] && (!r[1] || r[0].score >= 1.25 * r[1].score)) return pick(r[0].id, r[0].score);
      }
    }

    // "What faces do you have?", "show me the robot ones", "robot faces", "enna faces irukku"
    const plural = P.w.some((x, i) => (PLURAL.has(x) && !(x === 'looks' && PRON.has(P.w[i - 1]))) || (x === 'ones' && any(QW)));
    const famOf = () => {
      const hits = families.map((g) => ({ id: g.id, n: content.filter((t) => cands(t, idx).some(([x]) => idx.fam.get(g.id).has(x))).length }))
        .sort((x, y) => y.n - x.n);
      if (hits[0] && hits[0].n && !(hits[1] && hits[1].n === hits[0].n)) return hits[0].id;
      const r = rank(terms, idx, ctx), d = r.length && decide(r);
      return d && (d.act === 'pick' || r[0].family === r[1].family) ? r[0].family : '';
    };
    if ((plural && (any(QW) || !P.appear)) || /^(?:which|what) (?:face|look|style|phase)(?: (?:should|can|do|shall|would|will) (?:i|we|you))?(?: (?:wear|choose|pick|use|try|have))?$/.test(s) ||
      /\bface list\b|\blist (?:of )?(?:your )?faces\b|^what (?:else )?can you look like$/.test(s) || (inCtx && /\b(?:options|choices)\b/.test(s))) {
      return { act: 'gallery', family: content.length ? famOf() : '' };
    }

    if (/\b(?:dont|do not|no need to) (?:change|switch)\b/.test(s)) return inCtx ? { act: 'keep' } : null;
    if (QUESTION.test(s)) return null;
    if (PRAISE_A.test(s) || (PRAISE_B.test(s) && !P.appear && !P.weak) || (PRAISE_C.test(s) && cw.every((x) => PRAISE_ADJ.has(x)))) return inCtx ? { act: 'keep' } : null;
    if (cw.length && cw.every((x) => EMOTION.has(x))) return null;   // "happy face", "sad face": expressions, not looks

    // previous / next / surprise: only command words, no description
    const faceOk = level === 'face' || inCtx;
    if (any(PREVW) && !terms.some((t) => !PREVW.has(t)) && faceOk) return { act: 'prev' };
    if (inCtx && /\bback one\b/.test(s)) return { act: 'prev' };
    if (inCtx && /\b(?:change|switch|put|turn) (?:it |that |me )?back$/.test(s)) return { act: 'cancel' };
    if (any(SURPRISEW) && !terms.some((t) => !SURPRISEW.has(t)) && faceOk) return { act: 'surprise' };
    if ((any(NEXTW) || /\b(?:switch|change|swap)\b/.test(s) || any(CHANGE_TT)) && !terms.length && faceOk) return { act: 'next' };

    // keep / cancel: "yes that one", "I like it", "never mind", "keep the old one"
    if (inCtx && P.w.every((x) => POS.has(x) || NOPE.has(x) || CANCELW.has(x) || KC_EXTRA.has(x) || FILL.has(x) || FACEW.has(x))) {
      if ((has.has('back') || has.has('undo')) && !(ctx.gallery || ctx.asked) && !/\b(?:change|put|switch)\b/.test(s)) return null;   // "go back" = undo the car's move
      if (any(CANCELW)) return { act: 'cancel' };
      if (any(NOPE)) return ctx.gallery && /\b(?:like|this|that|one|it)\b/.test(s) ? { act: 'next' } : { act: 'cancel' };
      if (any(POS)) return { act: 'keep' };
      return null;
    }

    // Which face?
    if (!terms.length || /\b(?:not|dont|never|neither|nahi|vaddu|venda|vendam)\b/.test(s)) return null;   // "not the robot one": a no
    if (level === 'bare' && (!inCtx || P.w.some((x) => !BARE_OK.has(x) && !P.used.has(x) && !YESW.has(x) && !NOPE.has(x)))) return null;
    if (has.has('be') && cw.some((x) => PERSONAL.has(x))) return null;   // "be a good robot": behaviour, not a look
    const r = rank(terms, idx, ctx), d = decide(r);
    if (level === 'bare' && r.unknown.length) return null;
    if (level === 'face') {
      if (d && d.act === 'pick') return d;
      if (d && !r.unknown.length) return d;
      return ctx.noClaude ? { act: 'unknown', phrase: P.clean } : { act: 'claude', phrase: P.clean };
    }
    if (level === 'weak') return d && d.act === 'pick' ? d : null;
    return d;
  }
  const pick = (id, score) => ({ act: 'pick', id, score: score || 0, sure: true });

  /* ---------- public helpers ---------- */
  function score(phrase, list, families) {
    list = list || defaults().LIST;
    const idx = getIndex(list, families || defaults().FAMILIES || []), P = parse(phrase, idx);
    return rank(Array.from(new Set(P.content.concat(P.joins))), idx, {}).map((x) => ({ id: x.id, score: x.score, why: x.why }));
  }
  // For Brain.talk.once({ key, maxTokens: 30, system, content, schema }): only the face list and her words are sent.
  function claudeRequest(phrase, list) {
    list = list || defaults().LIST || [];
    const short = (d) => { d = String(d || ''); return d.length <= 90 ? d : d.slice(0, d.lastIndexOf(' ', 90)).replace(/[\s,:]+(?:(?:and|a|an|the|with|of|in)[\s,]*)*$/, ''); };
    const lines = list.map((f) => f.id + ': ' + String(f.name || '').replace(/\s*Bujji$/i, '') + ' - ' + short(f.desc));
    const said = String(phrase || '').replace(/["\n\r]/g, ' ').slice(0, 160).trim();
    return {
      system: 'You help a friendly robot for a family with kids choose one of its screen faces. ' +
        'Read what she said and answer with the id of the one face that fits it best. ' +
        'If no face fits, or you are not sure, answer "none". Only answer with the JSON.',
      content: 'Faces (id: name - looks):\n' + lines.join('\n') + '\n\nShe said: "' + said + '"\nWhich face id?',
      schema: { type: 'object', properties: { face: { type: 'string', enum: list.map((f) => f.id).concat('none') } }, required: ['face'], additionalProperties: false }
    };
  }
  function familyNames(families) {
    const n = (families || defaults().FAMILIES || []).map((f) => f.say || f.id);
    if (!n.length) return 'I have lots of faces. Which one?';
    return 'I have ' + (n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0]) + ' faces. Which one?';
  }

  const api = { VERSION, understand, score, claudeRequest, familyNames, norm, PICK_MIN, ASK_MIN, CLOSE };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LooksMatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
