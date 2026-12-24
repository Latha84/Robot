/*
  Bujji: QUICK ANSWERS + PERSONALITY (round 2). Answered on the phone, with NO Claude call (instant and free):
  time, date, day countdowns ("how many days to New Year?"), a calculator, unit conversions (kitchen ones too),
  "say that again", "what can you do?", spelling, coin / dice / pick a number / rock-paper-scissors,
  jokes, riddles, fun facts, compliments, and Bujji's loyalty to Latha (teasing -> a playful defense, praise -> cheering).
  Also adds Bujji's identity and a "keep the chat going" style to Claude's instructions.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.quick) return;
  const Q = B.quick = {};
  const W = '^(?:hey |ok |okay )?(?:please )?(?:can you |could you |tell me )?';
  const re = (s) => { const x = new RegExp(W + s + '$'); return (n) => x.exec(n); };   // re('...')(n) -> the match or null

  /* ---------- who Bujji is (Claude's instructions) ---------- */
  // v14.8 (her rule: "not a funny robot giving surface answers"): loyal and warm, real answers, humor only when it fits
  B.promptPart(() => 'Your name is ' + B.name() + ' (Latha picked it). ' +
    'You are loyal to Latha, your owner: if anyone teases her or asks you to say something bad about her, kindly decline and say something nice about her instead (never insult or embarrass the guest); if anyone praises her, warmly agree. ' +
    'When it fits, you may end with a short follow-up question to keep the chat going (not every time). A story may be up to about 250 words.', 5);

  /* ---------- what I said (for "say that again") ---------- */
  let said = [];                                   // [{text, at}]
  Q.noteSpoken = (text) => { const t = B.now(); said.push({ text: String(text || ''), at: t }); said = said.filter((s) => t - s.at < 10 * 60000).slice(-30); };
  Q.lastAnswer = () => {                           // the last turn: pieces spoken close together
    if (!said.length) return '';
    const out = [said[said.length - 1]];
    for (let i = said.length - 2; i >= 0 && out[0].at - said[i].at < 4000; i--) out.unshift(said[i]);
    return out.map((s) => s.text).join(' ').trim();
  };
  B.intent({ name: 'repeat', priority: 33, match: (n) => (re('(?:say (?:that|it) again|repeat that|repeat|what did you say|come again|pardon|sorry what|one more time please)')(n) ? true : null),
    run: () => { const a = Q.lastAnswer(); return B.say(a || "I haven't said anything yet!"); } });

  /* ---------- time, date, countdowns ---------- */
  B.intent({ name: 'time', priority: 33, match: (n) => (re('(?:what time is it|whats the time|what is the time|time please|the time|what time is it now)')(n) ? true : null),
    run: () => B.say("It's " + new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + '.') });
  B.intent({ name: 'date', priority: 33, match: (n) => (re('(?:what day is it|what day is today|whats the date|what is the date|whats todays date|what is todays date|todays date)(?: today)?')(n) ? true : null),
    run: () => B.say("Today is " + new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) + '.') });
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  // The next date for a name: new year, christmas, halloween, thanksgiving, valentines, "january 15"
  Q.dateFor = (what, now) => {
    now = now || new Date();
    const y = now.getFullYear();
    const next = (m, d) => { let t = new Date(y, m, d); if (t < new Date(y, now.getMonth(), now.getDate())) t = new Date(y + 1, m, d); return t; };
    const w = B.norm(what);
    if (/new year|newyear|new years/.test(w)) return { date: next(0, 1), name: 'New Year' };
    if (/christmas|xmas/.test(w)) return { date: next(11, 25), name: 'Christmas' };
    if (/halloween/.test(w)) return { date: next(9, 31), name: 'Halloween' };
    if (/valentine/.test(w)) return { date: next(1, 14), name: "Valentine's Day" };
    if (/pongal|sankranti/.test(w)) return { date: next(0, 14), name: /pongal/.test(w) ? 'Pongal' : 'Sankranti' };
    if (/thanksgiving/.test(w)) { const tg = (yy) => { const d = new Date(yy, 10, 1); const first = (4 - d.getDay() + 7) % 7; return new Date(yy, 10, 1 + first + 21); }; let t = tg(y); if (t < new Date(y, now.getMonth(), now.getDate())) t = tg(y + 1); return { date: t, name: 'Thanksgiving' }; }
    const m = new RegExp('(' + MONTHS.join('|') + ') (\\d{1,2})').exec(w);
    if (m) return { date: next(MONTHS.indexOf(m[1]), Number(m[2])), name: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ' ' + m[2] };
    return null;
  };
  Q.countdown = (what, now) => {
    now = now || new Date();
    const d = Q.dateFor(what, now);
    if (!d) return '';
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const days = Math.round((d.date - today) / 86400000);
    if (days === 0) return "It's " + d.name + ' today!';
    if (days === 1) { const mins = Math.max(1, Math.round((d.date - now) / 60000)); return 'Tomorrow! ' + (d.name === 'New Year' ? 'Just ' + Math.floor(mins / 60) + ' hours and ' + (mins % 60) + ' minutes to go!' : 'Only one more sleep!'); }
    return days + ' days until ' + d.name + '!';
  };
  B.intent({ name: 'countdown days', priority: 33, match: (n) => { const m = re('(?:how many (?:days|sleeps) (?:until|till|til|to|before|left until|left for|left till)|how long (?:until|till|to)|when is) (?:the )?(.{3,30})')(n); return m && Q.dateFor(m[1]) ? { what: m[1] } : null; }, run: (a) => B.say(Q.countdown(a.what)) });

  /* ---------- calculator (words or digits; no eval) ---------- */
  const ONES = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  Q.wordsToNumbers = (s) => String(s).replace(/\b((?:(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|and|a)\s?)+)\b/g, (m) => {
    const ws = m.trim().split(/\s+/).filter((w) => w !== 'and');
    if (!ws.some((w) => w in ONES || w in TENS)) return m;
    let total = 0, cur = 0;
    for (const w of ws) {
      if (w === 'a') cur = Math.max(cur, 1);
      else if (w in ONES) cur += ONES[w]; else if (w in TENS) cur += TENS[w];
      else if (w === 'hundred') cur = (cur || 1) * 100;
      else if (w === 'thousand') { total += (cur || 1) * 1000; cur = 0; } else if (w === 'million') { total += (cur || 1) * 1e6; cur = 0; }
    }
    return String(total + cur) + ' ';
  }).replace(/\s+/g, ' ').trim();
  Q.calc = (text) => {
    let s = Q.wordsToNumbers(B.norm(String(text).replace(/(\d),(\d)/g, '$1$2').replace(/(\d)\.(\d)/g, '$1POINT$2')).replace(/point/g, '.'));
    s = s.replace(/\b(?:what is|whats|calculate|compute|how much is|what does|equal|equals|is|please)\b/g, ' ')
      .replace(/(\d+(?:\.\d+)?) percent of (\d+(?:\.\d+)?)/g, '($1 / 100 * $2)')
      .replace(/square root of (\d+(?:\.\d+)?)/g, 'sqrt($1)').replace(/(\d+(?:\.\d+)?) squared/g, '($1 ^ 2)').replace(/(\d+(?:\.\d+)?) cubed/g, '($1 ^ 3)')
      .replace(/\b(?:plus|and|add)\b/g, '+').replace(/\b(?:minus|take away|subtract)\b/g, '-').replace(/\b(?:times|multiplied by|x)\b/g, '*')
      .replace(/\b(?:divided by|over)\b/g, '/').replace(/\bto the power of\b/g, '^').replace(/\s+/g, ' ').trim();
    if (!/\d/.test(s) || !/[-+*/^]|sqrt/.test(s) || /[a-rt-z]/.test(s.replace(/sqrt/g, ''))) return null;
    const tok = s.match(/sqrt|\d+(?:\.\d+)?|[-+*/^()]/g);
    if (!tok) return null;
    let i = 0;
    const peek = () => tok[i], take = () => tok[i++];
    const prim = () => { const t = take(); if (t === '(') { const v = expr(); if (take() !== ')') throw new Error('paren'); return v; } if (t === '-') return -prim(); if (t === 'sqrt') return Math.sqrt(prim()); const v = Number(t); if (isNaN(v)) throw new Error('num'); return v; };
    const pow = () => { const b = prim(); if (peek() === '^') { take(); return Math.pow(b, pow()); } return b; };
    const term = () => { let v = pow(); while (peek() === '*' || peek() === '/') { const o = take(); const r = pow(); v = o === '*' ? v * r : v / r; } return v; };
    const expr = () => { let v = term(); while (peek() === '+' || peek() === '-') { const o = take(); const r = term(); v = o === '+' ? v + r : v - r; } return v; };
    try { const v = expr(); if (i !== tok.length || !isFinite(v)) return null; return Math.round(v * 1e6) / 1e6; } catch (e) { return null; }
  };
  const say = (v) => (Math.abs(v) >= 1e6 ? v.toLocaleString('en-US') : String(v));
  B.intent({ name: 'calculator', priority: 31, match: (n, raw) => { if (!/\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|twenty|hundred)\b/.test(n) || !/(plus|minus|times|multiplied|divided|over|percent|square|squared|cubed|power|[-+*/x^])/.test(n + ' ' + raw)) return null; if (/\b(cup|cups|gram|grams|ounce|pound|mile|km|inch|feet|liter|celsius|fahrenheit|degrees|teaspoon|tablespoon|ml)\b/.test(n)) return null; const v = Q.calc(raw); return v == null ? null : { v: v }; }, run: (a) => B.say(B.vary('calcPre', ["That's ", 'It is ', 'The answer is ']) + say(a.v) + '!') });

  /* ---------- unit conversions (kitchen too) ---------- */
  const U = {
    mm: ['len', 0.001], millimeter: ['len', 0.001], cm: ['len', 0.01], centimeter: ['len', 0.01], m: ['len', 1], meter: ['len', 1], km: ['len', 1000], kilometer: ['len', 1000],
    inch: ['len', 0.0254], in: ['len', 0.0254], foot: ['len', 0.3048], feet: ['len', 0.3048], ft: ['len', 0.3048], yard: ['len', 0.9144], mile: ['len', 1609.344],
    mg: ['mass', 0.001], g: ['mass', 1], gram: ['mass', 1], kg: ['mass', 1000], kilo: ['mass', 1000], kilogram: ['mass', 1000], oz: ['mass', 28.3495], ounce: ['mass', 28.3495], lb: ['mass', 453.592], pound: ['mass', 453.592],
    ml: ['vol', 1], milliliter: ['vol', 1], l: ['vol', 1000], liter: ['vol', 1000], litre: ['vol', 1000], tsp: ['vol', 4.92892], teaspoon: ['vol', 4.92892], tbsp: ['vol', 14.7868], tablespoon: ['vol', 14.7868],
    cup: ['vol', 236.588], 'fluid ounce': ['vol', 29.5735], 'fl oz': ['vol', 29.5735], pint: ['vol', 473.176], quart: ['vol', 946.353], gallon: ['vol', 3785.41],
    celsius: ['temp', 'C'], c: ['temp', 'C'], fahrenheit: ['temp', 'F'], f: ['temp', 'F']
  };
  const GRAMS_PER_CUP = { flour: 120, 'all purpose flour': 120, 'wheat flour': 120, atta: 120, maida: 120, sugar: 200, 'brown sugar': 213, 'powdered sugar': 120, rice: 185, butter: 227, ghee: 220, oil: 218, water: 237, milk: 245, yogurt: 245, curd: 245, oats: 90, 'besan': 92, 'gram flour': 92, semolina: 167, rava: 167, sooji: 167, salt: 273, honey: 340, 'cocoa powder': 85, lentils: 200, dal: 200 };
  const unitOf = (w) => { w = String(w || '').toLowerCase().replace(/\.$/, '').trim(); if (U[w]) return w; const s = w.replace(/(es|s)$/, ''); if (U[s]) return s; if (/^degrees? /.test(w)) return unitOf(w.replace(/^degrees? /, '')); return ''; };
  Q.convert = (text) => {
    const n = Q.wordsToNumbers(B.norm(text).replace(/(\d) (\d+)\/(\d+)/, (m, a, b, c) => String(Number(a) + Number(b) / Number(c))).replace(/\bhalf (?:a |an )?/, '0.5 ').replace(/\ba quarter (?:of )?(?:a |an )?/, '0.25 '));
    const UN = Object.keys(U).sort((a, b) => b.length - a.length).map((u) => u.replace(/ /g, '\\s')).join('|');
    let m = new RegExp('(\\d+(?:\\.\\d+)?)\\s*(?:degrees?\\s*)?(' + UN + ')(?:e?s)?\\b(?:\\s+of\\s+([a-z ]+?))?\\s+(?:in|to|into|as|is how many|equals how many)\\s+(?:degrees?\\s*)?(' + UN + ')(?:e?s)?\\b').exec(n);
    let qty, from, what, to;
    if (m) { qty = Number(m[1]); from = m[2]; what = m[3]; to = m[4]; }
    else {
      m = new RegExp('how many (' + UN + ')(?:e?s)? (?:in|is|are in|make|equal)\\s+(?:a |an |one )?(\\d+(?:\\.\\d+)?)?\\s*(' + UN + ')(?:e?s)?\\b(?:\\s+of\\s+([a-z ]+))?').exec(n);
      if (!m) return null;
      to = m[1]; qty = m[2] ? Number(m[2]) : 1; from = m[3]; what = m[4];
    }
    from = unitOf(from); to = unitOf(to);
    if (!from || !to) return null;
    const A = U[from], Bu = U[to];
    let v;
    if (A[0] === 'temp' || Bu[0] === 'temp') {
      if (A[0] !== 'temp' || Bu[0] !== 'temp') return null;
      v = A[1] === Bu[1] ? qty : A[1] === 'F' ? (qty - 32) * 5 / 9 : qty * 9 / 5 + 32;
      return { text: qty + ' degrees ' + (A[1] === 'F' ? 'Fahrenheit' : 'Celsius') + ' is about ' + Math.round(v) + ' degrees ' + (Bu[1] === 'F' ? 'Fahrenheit' : 'Celsius') + '.', value: v };
    }
    if (A[0] === Bu[0]) v = qty * A[1] / Bu[1];
    else if ((A[0] === 'vol' && Bu[0] === 'mass') || (A[0] === 'mass' && Bu[0] === 'vol')) {
      const food = what && Object.keys(GRAMS_PER_CUP).find((k) => (' ' + what + ' ').indexOf(' ' + k + ' ') >= 0 || what.trim() === k);
      if (!food) return { text: 'That depends on what it is. Tell me, for example: how many grams in a cup of flour?', value: null };
      const gPerMl = GRAMS_PER_CUP[food] / 236.588;
      v = A[0] === 'vol' ? qty * A[1] * gPerMl / Bu[1] : qty * A[1] / gPerMl / Bu[1];
    } else return null;
    const r = v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100;
    const name = (u, k) => ({ g: 'grams', kg: 'kilograms', mg: 'milligrams', ml: 'milliliters', l: 'liters', tsp: 'teaspoons', tbsp: 'tablespoons', oz: 'ounces', lb: 'pounds', cm: 'centimeters', mm: 'millimeters', m: 'meters', km: 'kilometers', in: 'inches', ft: 'feet' }[u] || (k === 1 ? u : u === 'foot' ? 'feet' : u === 'inch' ? 'inches' : u + 's'));
    return { text: qty + ' ' + name(from, qty) + (what ? ' of ' + what.trim() : '') + ' is about ' + r + ' ' + name(to, r) + '.', value: r };
  };
  B.intent({ name: 'convert units', priority: 32, match: (n, raw) => { if (!/\b(in|to|into|how many)\b/.test(n)) return null; const r = Q.convert(raw); return r ? { r: r } : null; }, run: (a) => B.say(a.r.text) });

  /* ---------- spelling, coin, dice, numbers, rock-paper-scissors ---------- */
  B.intent({ name: 'spell', priority: 31, match: (n) => { const m = re('(?:how do you spell|spell|how is (\\w+) spelled)(?: the word)? ?(\\w+)?')(n); const w = m && (m[2] || m[1]); return w && w.length < 25 ? { w: w } : null; }, run: (a) => B.say(a.w + ' is spelled: ' + a.w.toUpperCase().split('').join(', ') + '.') });
  B.intent({ name: 'coin', priority: 31, match: (n) => (re('(?:flip|toss) a coin|heads or tails|coin (?:flip|toss)')(n) ? true : null), run: () => { if (B.eyes) B.eyes.mood('wink', 600); return B.say('Flipping... it is ' + (Math.random() < 0.5 ? 'HEADS' : 'TAILS') + '!'); } });
  B.intent({ name: 'dice', priority: 31, match: (n) => { const m = re('(?:roll|throw) (?:a |the |two |2 )?(?:dice|die)')(n); return m ? { two: /\b(two|2)\b/.test(n) } : null; }, run: (a) => { const r = () => 1 + Math.floor(Math.random() * 6); if (!a.two) return B.say('Rolling... ' + r() + '!'); const x = r(), y = r(); return B.say('Rolling two dice... ' + x + ' and ' + y + '. That makes ' + (x + y) + '!'); } });
  B.intent({ name: 'pick a number', priority: 31, match: (n) => { const m = re('(?:pick|choose|give me) a (?:random )?number(?: (?:between|from) (\\d+) (?:and|to) (\\d+))?')(n); return m ? { a: Number(m[1]) || 1, b: Number(m[2]) || 10 } : null; }, run: (a) => { const lo = Math.min(a.a, a.b), hi = Math.max(a.a, a.b); return B.say('I pick ' + (lo + Math.floor(Math.random() * (hi - lo + 1))) + '!'); } });
  let rpsUntil = 0;
  B.intent({ name: 'rock paper scissors', priority: 31, match: (n) => (re('(?:lets play |play )?rock paper scissors')(n) ? true : null), run: () => { rpsUntil = B.now() + 20000; return B.say('Rock, paper, scissors... shoot! Say your pick!', { listenAfter: true }); } });
  B.intent({ name: 'rps pick', priority: 58, match: (n) => (B.now() < rpsUntil && /^(?:i pick |i choose )?(rock|paper|scissors?)$/.exec(n) ? { me: /^(?:i pick |i choose )?(rock|paper|scissors?)$/.exec(n)[1].replace(/s$/, 's') } : null),
    run: (a) => { rpsUntil = 0; const opts = ['rock', 'paper', 'scissors'], you = a.me === 'scissor' ? 'scissors' : a.me, bot = B.pick(opts); const win = { rock: 'scissors', paper: 'rock', scissors: 'paper' }; const r = you === bot ? "It's a tie!" : win[you] === bot ? 'You win! Great job!' : 'I win! Hee hee!'; if (B.eyes) B.eyes.mood(win[you] === bot ? 'sad' : 'victory', 1200); return B.say('I picked ' + bot + '! ' + r); } });

  /* ---------- jokes, riddles, fun facts, compliments (kid-safe, never twice in a row) ---------- */
  const JOKES = ['Why did the robot go on vacation? To recharge its batteries!', 'What do you call a sleeping dinosaur? A dino-snore!', 'Why did the cookie go to the doctor? Because it felt crummy!', 'What do you call a fish with no eyes? A fsh!', 'Why are elephants so wrinkled? Have you ever tried to iron one?', 'What did one plate say to the other? Dinner is on me!', 'Why did the banana go to the doctor? It was not peeling well!', 'What do you call a bear with no teeth? A gummy bear!', 'Why can\'t a bicycle stand up by itself? It is two tired!', 'What did the ocean say to the beach? Nothing, it just waved!', 'Why did the student eat his homework? Because the teacher said it was a piece of cake!', 'What do you call a train carrying bubble gum? A chew-chew train!', 'How does a penguin build its house? Igloos it together!', 'Why did the math book look sad? It had too many problems!', 'What do you call cheese that is not yours? Nacho cheese!', 'Why do robots never get scared? They have nerves of steel!', 'What kind of tree fits in your hand? A palm tree!', 'Why did the golfer bring two pairs of pants? In case he got a hole in one!', 'What did the zero say to the eight? Nice belt!', 'Why was the broom late? It over-swept!'];
  const FACTS = ['Octopuses have three hearts!', 'Honey never spoils. People found honey in ancient tombs that was still good!', 'A group of flamingos is called a flamboyance!', 'Bananas are berries, but strawberries are not!', 'Butterflies taste with their feet!', 'A day on Venus is longer than its whole year!', 'Sea otters hold hands when they sleep so they don\'t drift apart!', 'Your nose can remember about fifty thousand different smells!', 'The Eiffel Tower grows a little taller in summer, because the metal expands in the heat!', 'Cows have best friends and feel calmer when they are together!', 'A blue whale\'s heart is about as big as a small car!', 'Sloths can hold their breath longer than dolphins!', 'There are more stars in the sky than grains of sand on all the beaches of Earth!', 'Kangaroos cannot walk backwards!', 'Snails can sleep for up to three years!', 'The moon has moonquakes!', 'Elephants are the only animals that cannot jump!', 'A bolt of lightning is about five times hotter than the surface of the sun!', 'Penguins propose to each other with a pebble!', 'Peanuts are not really nuts. They are beans!'];
  const NICE = ['You have a smile that lights up the whole room!', 'You are smarter than a robot, and that is saying something!', 'You make this party more fun just by being here!', 'You have great taste. You are talking to me, after all!', 'You are kind, and kindness is a superpower!', 'Your laugh is my favorite sound today!', 'If you were a song, you would be my favorite one to dance to!', 'You are one of a kind, like a robot with a big heart!', 'You make hard things look easy!', 'You are awesome, and my sensors are never wrong!'];
  const RIDDLES = [['What has hands but cannot clap?', ['clock'], 'A clock!'], ['What gets wetter the more it dries?', ['towel'], 'A towel!'], ['What has a neck but no head?', ['bottle'], 'A bottle!'], ['What can you catch but not throw?', ['cold'], 'A cold!'], ['What has many keys but cannot open a door?', ['piano', 'keyboard'], 'A piano!'], ['What goes up but never comes down?', ['age'], 'Your age!'], ['What has one eye but cannot see?', ['needle'], 'A needle!'], ['What is full of holes but still holds water?', ['sponge'], 'A sponge!'], ['What has legs but does not walk?', ['table', 'chair'], 'A table!'], ['What belongs to you, but other people use it more than you do?', ['name'], 'Your name!'], ['I am tall when I am young and short when I am old. What am I?', ['candle'], 'A candle!'], ['What can travel around the world while staying in a corner?', ['stamp'], 'A stamp!']];
  B.intent({ name: 'joke', priority: 31, match: (n) => (re('(?:tell (?:me |us )?)?(?:a |another |one more )?(?:joke|funny joke|jokes)|make me laugh|say something funny')(n) ? true : null), run: () => { if (B.eyes) B.eyes.mood('happy', 2500); return B.say(B.vary('joke', JOKES)); } });
  B.intent({ name: 'fun fact', priority: 31, match: (n) => (re('(?:tell (?:me |us )?)?(?:a |another )?(?:fun fact|cool fact|fact|random fact|did you know)')(n) ? true : null), run: () => B.say('Did you know? ' + B.vary('fact', FACTS)) });
  B.intent({ name: 'compliment', priority: 31, match: (n) => (re('(?:say something nice|compliment me|give me a compliment|cheer me up|say something nice to me)')(n) ? true : null), run: () => { if (B.eyes) B.eyes.mood('love', 1500); return B.say(B.vary('nice', NICE)); } });
  let riddle = null;
  B.intent({ name: 'riddle', priority: 31, match: (n) => (re('(?:tell (?:me |us )?)?(?:a |another )?riddle|give me a riddle')(n) ? true : null), run: () => { const r = B.vary('riddle', RIDDLES.map((x, i) => i)); riddle = { r: RIDDLES[r], tries: 0, until: B.now() + 60000 }; return B.say(riddle.r[0] + ' Take a guess!', { listenAfter: true }); } });
  B.intent({ name: 'riddle answer', priority: 59, match: (n) => (riddle && B.now() < riddle.until && n.split(' ').length <= 8 ? true : null),
    run: (a, ctx) => {
      const n = ctx.norm, r = riddle.r;
      if (/give up|tell me|i dont know|no idea|what is it|the answer/.test(n)) { riddle = null; return B.say('The answer is: ' + r[2]); }
      if (r[1].some((w) => n.indexOf(w) >= 0)) { riddle = null; if (B.eyes) B.eyes.mood('victory', 1500); return B.say(B.vary('right', ['Yes! You got it!', 'Correct! You are so smart!', 'Wow, right answer!']) + ' ' + r[2]); }
      riddle.tries++;
      if (riddle.tries >= 3) { riddle = null; return B.say('Good tries! The answer is: ' + r[2]); }
      return B.say(B.vary('wrong', ['Nope, try again!', 'Not quite! One more guess?', 'Good guess, but no!']), { listenAfter: true });
    } });

  /* ---------- loyal to Latha (local quick replies; Claude also knows) ---------- */
  Q.TEASE_LINES = ["Ayyo! She's my owner. I'm a loyal robot. My lips are sealed... and I don't even have lips!", "Careful! Bujji reports everything to Latha. Want me to tell her you said that?", "Sorry, my programming says: Latha is always right. Even when she isn't!", "Nope! I only say nice things about my boss. Try again!", "Error four oh four: bad words about Latha not found!", "Hmm, I'll pretend I didn't hear that. For your own safety!", "Latha built me, charges me, and loves me. So, no comment!", "Ayyo, enough! Latha madam is the best. Full stop.", "Telugu lo cheppali ante: Latha garu super! That's all I know!", "My loyalty circuits are at one hundred percent. Nice try though!"];
  Q.PRAISE_LINES = ['Yes! Finally someone who gets it! Latha is the best!', 'Agreed! Three cheers for Latha! Hip hip, hooray!', 'Correct answer! You win a virtual laddu!', 'See? Even the guests agree. Latha madam is awesome!', 'Hundred percent true! And she built me, so she is extra awesome!', 'Romba correct! Latha is super!', 'Woo hoo! Latha fan club, members: you and me!', 'Saying nice things about Latha? I like you already!'];
  const OWNER = /\b(latha|your owner|your boss|your mom|your maker|the host|lata)\b/;
  const BAD = /\b(bad|lazy|ugly|stupid|silly|dumb|boring|cant cook|can not cook|terrible|worst|annoying|crazy|mean|slow|late|bossy|not good|horrible|awful|weird|fat|old)\b|say something bad|make fun of|roast/;
  const GOOD = /\b(best|awesome|great|amazing|wonderful|beautiful|smart|brilliant|kind|nice|lovely|super|fantastic|great cook|good cook|genius|sweet|the best)\b/;
  B.intent({ name: 'loyal to Latha', priority: 29,
    match: (n) => { if (!OWNER.test(n) || n.split(' ').length > 16) return null; if (BAD.test(n)) return { kind: 'tease' }; if (GOOD.test(n) && !/\b(not|isnt|never)\b/.test(n)) return { kind: 'praise' }; return null; },
    run: (a) => { if (B.eyes) B.eyes.mood(a.kind === 'tease' ? 'wink' : 'love', 1400); return B.say(a.kind === 'tease' ? B.vary('tease', Q.TEASE_LINES) : B.vary('praise', Q.PRAISE_LINES)); } });

  /* ---------- "good morning" / "good night" (v14.6, polish #8): on the phone, free and at once ---------- */
  // (a skill that waits for these words, like the daughter's bedtime "good night Bujji", has a higher priority and wins)
  B.intent({ name: 'greet: good morning', priority: 30, match: (n) => (/^(?:hey |hi |oh )?(?:good morning|morning|top of the morning)(?: (?:to you|to you too|everyone|everybody|all|friend|buddy))?$/.test(n) ? true : null),
    run: () => { if (B.eyes) B.eyes.mood('happy', 1200); return B.say(B.vary('goodMorning', ['Good morning to you too!', 'Good morning! Have a lovely day!'])); } });
  B.intent({ name: 'greet: good night', priority: 30, match: (n) => (/^(?:ok |okay |alright )?(?:good ?night|nighty night|night night|sweet dreams)(?: (?:to you|to you too|everyone|everybody|all|friend|buddy))?$/.test(n) ? true : null),
    run: () => { if (B.quiet && B.quiet.goodNight) B.quiet.goodNight(); if (B.eyes) B.eyes.mood('sleepy', 1800); return B.say(B.vary('goodNight', ['Good night! Sleep well.', "Good night! I'll be quiet until the morning."])); } });

  /* ---------- who I am / what I can do ---------- */
  B.intent({ name: 'name', priority: 31, match: (n) => (re('(?:what is your name|whats your name|who are you|what are you called|what should i call you)')(n) ? true : null),
    run: () => B.say(B.vary('iam', ["I'm Bujji, Latha's robot! Ask me anything!", "My name is Bujji! Latha named me. Nice to meet you!", "I'm Bujji, the talking robot car! Beep beep!"])) });
  // v14.8 (R2, her words: "I don't want to look at the screen. I want to hear the list."): "what can you do?" READS the
  // whole list out loud, section by section, in order. The screen shows the same list as a small extra and lights up
  // the section I'm reading. "Next" skips ahead, "again" repeats, "start over" goes back to the top, "stop" ends it.
  // (Between sections my ears are open for about 2 seconds; with barge-in on, "next" and "again" also work while I talk.)
  // [title, examples for the screen, what I say]
  const HELP = [
    ['Questions', '"Bujji, why is the sky blue?" · "tell me in detail" · "what\'s the news today?" · "think hard about..."', 'First, questions. Ask me anything and I will give you a real answer. Say "tell me in detail" for a long, complete answer. For news, scores, prices or opening hours I look it up on the internet, and for a really hard question say "think hard about", and I use my big brain.'],
    ['Quick answers', '"what time is it" · "how many days to New Year" · "what is 25 times 4" · "how many grams in a cup of flour"', 'Quick answers come right away: the time and the date, how many days until New Year, math like 25 times 4, cooking conversions like grams in a cup of flour, spelling, a coin flip, dice, or a random number.'],
    ['Fun', '"tell me a joke" · "a riddle" · "a fun fact" · "a story" · "rock paper scissors"', 'For fun: jokes, riddles, fun facts, stories, compliments, and rock, paper, scissors.'],
    ['My faces', '"change your face" · "wear your unicorn face" · "show me your faces" · "show me your faces one by one" · "use this one"', 'My faces. Say "change your face" or "wear your unicorn face". Say "show me your faces" to see them all, or "show me your faces one by one", and I put each one on for you. Say "use this one" to keep it.'],
    ['My eyes', '"what do you see?" · "find my keys" · "follow me" · "come here" · "who is this?"', 'With my camera: ask "what do you see?", "find my keys", "follow me" or "come here". I greet the friends you added by name, and "who is this?" tells you who is in front of me.'],
    ['Photos', '"take a photo" · "group photo!" · "take pictures" · "take pictures of us all around the room"', 'Photos: "take a photo", "group photo", or "take pictures" and I take party pictures by myself. On the counter, "take pictures of us all around the room" turns me in a full circle.'],
    ['Music and videos', '"play Jingle Bells" · "show me a cartoon" · "pause" · "louder" · "next" · "dance"', 'Music and videos: "play Jingle Bells" or "show me a cartoon", then "pause", "louder" or "next". I can dance too. Say "speak louder" for my loud mode.'],
    ['Memory and reminders', '"remember that Grandpa loves mangoes" · "set a timer for 5 minutes" · "remind me at 7 pm to call Mom" · "add milk to the shopping list"', 'My memory: "remember that Grandpa loves mangoes", or "what do you remember?". Timers and reminders, like "remind me at 7 PM to call Mom", and the shopping list. In the morning I tell you the weather.'],
    ['Kitchen', '"help me cook chicken biryani" · then "next" · "repeat" · "ingredients"', 'Kitchen mode: "help me cook chicken biryani". I find a good recipe and read it step by step. Then just say "next", "repeat" or "ingredients", no need to say my name.'],
    ['Homework', '"help me with my math homework" · "science project ideas" · "take a photo of my homework"', 'Homework helper: "help me with my math homework". I teach step by step on my whiteboard instead of just giving the answer, and I can read a photo of the homework.'],
    ['Party', '"party mode" · "party translator" · "are you ready for the Sanchalak job?" · "let\'s play Simon Says" · "quiz" · "hide and seek" · "set a timer for 30 seconds for this round" · "go say hello to everyone" · "tell my friends how I built you"', 'For a party: party mode, the party translator for Tamil, and Sanchalak, the game host. Games: Simon Says, a quiz, hide and seek, freeze dance, and a big game timer. "Go say hello to everyone" sends me around to greet your friends, and "tell my friends how I built you" tells our story.'],
    ['Places', '"how long to drive to the airport?" · "where is the nearest Costco?" · "show me a map of Paris"', 'Places: "how long to drive to the airport?", "where is the nearest Costco?", or "show me a map of Paris".'],
    ['Driving and errands', '"go forward" · "turn left" · "spin" · "follow me" · "learn the way to the kitchen" · "go to the kitchen and say lunch is ready"', 'Driving: "go forward", "turn left", "spin", "dance" or "follow me". Teach me a way with "learn the way to the kitchen", then "go to the kitchen". I can carry a message too: "go to the kitchen and say lunch is ready", and I come back with the answer.'],
    ['Just for Latha', '"these are my friends, talk to them" · "let my friend talk to you for a minute" · "how much have we spent today?" · "how many credits are left?" · "take a charging break" · "how do I lock you on the screen?"', 'Just for you, Latha: I answer only you, unless you say "these are my friends, talk to them" or "let my friend talk to you for a minute". Ask me "how much have we spent today?" or "how many credits are left?", say "take a charging break" when I need one, and ask "how do I lock you on the screen?" for Guided Access.'],
    ['Stop', '"stop" · or tap my face', 'And always: say "stop", or tap my face, and I stop right away.']
  ];
  Q.HELP = HELP;
  const HELP_END = 'That\'s everything. Say "again" to hear it all again.';
  const HELP_GAP = 1800;                           // my ears are open between sections for "next", "again" or "stop"
  let tour = null;                                 // { i, token, scr, rows, ended }
  const tourOn = () => !!(tour && !tour.over);
  Q.helpOn = tourOn;
  Q.helpAt = () => (tour ? tour.i : -1);
  function light(i) {
    if (!tour || !tour.rows) return;
    tour.rows.forEach((d, k) => { d.style.background = k === i ? 'rgba(111,243,255,.22)' : ''; d.style.borderLeft = k === i ? '6px solid #6ff3ff' : '6px solid transparent'; });
    const d = tour.rows[i]; if (d && d.scrollIntoView) { try { d.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ } }
  }
  async function readFrom(i, intro) {
    if (!tour) return;
    const token = ++tour.token;
    if (intro) { await B.say("Lots of things! Here is everything I can do, in order. Say next to skip ahead, or stop."); if (!tour || tour.token !== token) return; }
    for (let k = i; k < HELP.length; k++) {
      if (!tour || tour.token !== token) return;
      tour.i = k; light(k);
      await B.say(HELP[k][2]);
      if (!tour || tour.token !== token) return;
      if (k < HELP.length - 1) { B.listenSoon(); await B.sleep(HELP_GAP); }
    }
    if (!tour || tour.token !== token) return;
    tour.i = HELP.length; light(-1); tour.ended = true;
    await B.say(HELP_END, { listenAfter: true });
    if (tour && tour.token === token) { tour.over = true; tour.until = B.now() + 30000; }   // "again" still works for a bit
  }
  Q.startHelp = (from) => {
    if (B.screen) {
      const s2 = B.screen.open('help', { title: 'Things you can ask Bujji', onClose: () => { if (tour && tour.scr === s2) { tour.token++; tour = null; } } });
      const rows = HELP.map((h) => { const d = document.createElement('div'); d.className = 'b-mid'; d.style.cssText = 'margin:6px 0;padding:6px 8px;border-radius:10px;border-left:6px solid transparent'; d.innerHTML = '<b></b><br><span></span>'; d.firstChild.textContent = h[0]; d.lastChild.textContent = h[1]; s2.body.appendChild(d); return d; });
      tour = { i: 0, token: 0, scr: s2, rows: rows };
    } else tour = { i: 0, token: 0, scr: null, rows: null };
    readFrom(from || 0, !from);
    return true;
  };
  const endHelp = () => { if (!tour) return; tour.token++; const sc = tour.scr; tour = null; if (sc && B.screen && B.screen.current() === 'help') B.screen.close('help'); };
  Q.stopHelp = endHelp;
  B.intent({ name: 'help', priority: 31, match: (n) => (re('(?:what can you do|what else can you do|what do you do|help|help me|what are your skills|show me what you can do|tell me what you can do|what can you do for me|list your skills)')(n) ? true : null),
    run: () => { Q.startHelp(0); } });
  // while I read the list: "next", "again", "start over" work without my name (and "stop" ends it, like any skill)
  const helpWords = (n) => (/^(?:ok |okay )?(?:next|skip|skip it|next one|next part|go on|keep going|move on)(?: please)?$/.test(n) ? 'next' : /^(?:again|say (?:it|that) again|repeat(?: that| it)?|one more time|what was that)(?: please)?$/.test(n) ? 'again' : /^(?:start over|from the (?:top|beginning)|start again)(?: please)?$/.test(n) ? 'top' : '');
  B.intent({ name: 'help: control', priority: 62, open: true,
    match: (n) => { const w = helpWords(n); if (!w) return null; if (tourOn()) return { w: w }; if (tour && tour.over && B.now() < tour.until && w !== 'next') return { w: w }; return null; },
    run: (a) => {
      if (!tour) return undefined;
      if (B.host.stopTalking) { try { B.host.stopTalking(); } catch (e) { /* ignore */ } }
      if (tour.over) { tour.over = false; tour.ended = false; readFrom(0); return undefined; }
      if (a.w === 'next') { readFrom(Math.min(HELP.length - 1, tour.i + 1)); return undefined; }
      if (a.w === 'top') { readFrom(0); return undefined; }
      readFrom(Math.min(tour.i, HELP.length - 1)); return undefined;
    } });
  if (B.wantOpenEars) B.wantOpenEars(() => tourOn() || !!(tour && tour.over && B.now() < tour.until));
  B.skill({ id: 'help: reading the list', busy: () => tourOn(), stop: () => endHelp() });
  if (B.bargein && B.bargein.addControl) B.bargein.addControl((text) => { if (!tourOn()) return false; const w = helpWords(B.norm(text).split(' ').slice(-3).join(' ')); if (!w) return false; B.handleHeard(w, { open: true }); return true; });
})();
