/*
  Latha's Robot: MODES, GAMES, "DO THAT AGAIN", TASKS (feature F).
  Modes: normal, funny, calm, storyteller, party host ("Robot, party mode").
  Games: Simon Says (I lead, or "you be Simon": you command me), hide-and-seek, a quiz with victory spins,
         a tape-track race (the car follows black tape; I time it), and a New Year countdown.
  "Do that again" repeats my last moves; "undo" does them backwards.
  Tasks: "go say hi to everyone" (turn around, find people, say hi, use names I know).
  Claude can also run a short plan of steps (move, spin, say, wait, mood) with the run_plan tool.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.modes) return;
  const MO = B.modes = {};
  const W = '^(?:hey |ok |okay )?(?:robot |robo )?(?:please |can you |could you |lets |let us )?';
  const rx = (s) => (n) => new RegExp(W + s + '$').exec(n);

  /* ---------- personality modes ---------- */
  const MODES = {
    normal: { name: 'Normal', prompt: '', rate: 1, pitch: 1, tokens: 400 },
    funny: { name: 'Funny', prompt: 'Right now you are in FUNNY mode: be extra silly and playful, with kid-friendly jokes and puns.', rate: 1.05, pitch: 1.1, tokens: 400 },
    calm: { name: 'Calm', prompt: 'Right now you are in CALM mode: speak gently and slowly, soothing and kind, short sentences.', rate: 0.88, pitch: 0.95, tokens: 400 },
    story: { name: 'Storyteller', prompt: 'Right now you are in STORYTELLER mode: when asked, tell a short, cozy, family-friendly story of up to 150 words with a happy ending. Otherwise answer briefly.', rate: 0.95, pitch: 1, tokens: 700 },
    party: { name: 'Party host', prompt: 'Right now you are the PARTY HOST: high energy, cheerful, welcome everyone, suggest games (Simon Says, a quiz, hide-and-seek, a dance), and keep answers short and fun.', rate: 1.08, pitch: 1.05, tokens: 400 }
  };
  let mode = B.store.get('mode', 'normal');
  if (!MODES[mode]) mode = 'normal';
  MO.mode = () => mode;
  MO.set = (m) => {
    if (!MODES[m]) return;
    mode = m; B.store.set('mode', m);
    if (B.eyes) { B.eyes.party(m === 'party'); B.eyes.badge('mode', m === 'normal' ? null : MODES[m].name + ' mode', m === 'party' ? '#ff9be0' : '#6ff3ff'); }
  };
  MO.voice = () => (B.voiceOverride ? { rate: B.voiceOverride.rate || 1, pitch: B.voiceOverride.pitch || 1 } : { rate: MODES[mode].rate, pitch: MODES[mode].pitch });   // the robot page multiplies its voice by these (a skill may lend a funny voice for one line)
  MO.maxTokens = () => MODES[mode].tokens;
  B.promptPart(() => MODES[mode].prompt, 20);
  const MODE_WORDS = [['funny', '(?:be funny|funny mode|be silly|silly mode)'], ['calm', '(?:be calm|calm mode|quiet mode|relax mode)'], ['story', '(?:story mode|storyteller mode|be a storyteller)'], ['party', '(?:party mode|party host|be the party host|party time)'], ['normal', '(?:normal mode|be normal|regular mode|stop (?:the )?(?:party|funny|calm|story) mode)']];
  B.intent({
    name: 'mode', priority: 35,
    match: (n) => { for (const m of MODE_WORDS) if (rx('(?:go |switch to |turn on )?' + m[1])(n)) return { m: m[0] }; return null; },
    run: (a) => {
      MO.set(a.m);
      const lines = { funny: 'Funny mode on! Why did the robot go on vacation? To recharge his batteries!', calm: 'Calm mode. Nice and easy.', story: 'Storyteller mode! Ask me for a story anytime.', party: "Party mode! Let's have some fun! Want to play Simon Says, a quiz, or hide and seek?", normal: "Okay, I'm back to normal." };
      if (B.eyes) B.eyes.mood(a.m === 'party' ? 'victory' : 'happy');
      return B.say(lines[a.m]);
    }
  });
  B.settingsSection('Personality', (box) => {
    // v14.10 (QA-1410 SHOULD 2): picking a mode is hers (it can end a party night), so the picker sits behind the Settings lock
    const pick = B.ui.el('div'); box.appendChild(pick);
    const drawPick = () => { pick.textContent = ''; if (B.owner && B.owner.lockedView && B.owner.lockedView(pick, 'my mode', drawPick)) return; pick.appendChild(B.ui.select('My mode', 'modeSel', mode, Object.keys(MODES).map((k) => [k, MODES[k].name]), (v) => MO.set(v))); };
    drawPick();
    box.appendChild(B.ui.hint('Say "Robot, party mode", "funny mode", "calm mode", "story mode" or "normal mode".'));
    if (!B.midnight) box.appendChild(B.ui.check('Count down to midnight by myself on New Year\'s Eve (10 seconds before 12)', 'autoCountdown', false));   // v14.9: this switch lives in "New Year countdown" now (brain/midnight.js)
  }, 15);
  B.on('host', () => { if (mode !== 'normal') MO.set(mode); });

  /* ---------- games ---------- */
  let game = null;                                   // {name, stop()}
  MO.game = () => (game ? game.name : '');
  const startGame = (name, stop) => { if (game) { const g = game; game = null; g.stop(); } game = { name: name, stop: stop }; B.state.set('game', true, { name: name }); if (B.eyes) B.eyes.badge('game', 'Game: ' + name, '#7dff9a'); return game; };
  const endGame = () => { game = null; B.state.set('game', false); if (B.eyes) B.eyes.badge('game', null); };
  MO.stopGame = () => { if (game) { const g = game; endGame(); g.stop(); } };
  B.intent({ name: 'game: stop', priority: 58, match: (n) => (game && rx('(?:stop|end|quit|finish) (?:the )?(?:game|playing)|game over|no more games')(n) ? true : null), run: () => { MO.stopGame(); return B.say('Okay, game over! That was fun!'); } });
  // any person's stop (a stop word, a tap, the pad, another phone's STOP, the car's edge stop, table mode) ends the game
  B.on('stop-all', (e) => { if (game && B.personStop((e && e.reason) || '')) MO.stopGame(); });
  // the games that drive the car by themselves (Wave 1 registry: a plain "stop" works without "Bujji")
  const CAR_GAMES = /^(?:Hide and seek|Saying hi|Race|Doing a plan|You are Simon)$/;
  B.skill({ id: 'car games', moves: true, busy: () => !!game && CAR_GAMES.test(game.name), stop: () => MO.stopGame() });
  // a self-driving game on a table: no (Wave 1, C1)
  const tableNo = () => (B.sensors && B.sensors.selfDriveBlocked && B.sensors.selfDriveBlocked() ? B.sensors.sayTableNo() : null);

  // little car moves for games (only if the car is here). Wave 1 (NB-6): all of them are the SAFE kind from music.js:
  // in place, 40% or less, only in owner mode or after "let them drive", never on a table (else only my eyes move).
  const carMove = (kind) => (B.celebrate ? B.celebrate(kind) : null);
  MO.carMove = carMove;

  /* Simon Says, I lead */
  const SIMON = [['touch your nose'], ['clap your hands'], ['jump up and down'], ['spin around', 'spin'], ['wave hello'], ['touch your head'], ['stand on one foot'], ['make a funny face'], ['wiggle your fingers', 'wiggle'], ['touch your toes'], ['pat your tummy'], ['say happy new year']];
  MO.simon = async (rounds) => {
    let alive = true;
    const me = startGame('Simon Says', () => { alive = false; });
    await B.say("Let's play Simon Says! Only do it when I say Simon says. Ready?");
    for (let i = 0; i < (rounds || 10) && alive && game === me; i++) {
      await B.sleep(MO.pause || 1200);
      if (!alive || game !== me) break;                // v14.7: a STOP during the pause: no next command
      const c = B.pick(SIMON), simon = Math.random() < 0.7;
      if (c[1] && simon) carMove(c[1]);
      if (B.eyes) B.eyes.mood(simon ? 'happy' : 'wink', 900);
      await B.say(simon ? 'Simon says, ' + c[0] + '!' : c[0] + '!');
      await B.sleep(MO.pause ? MO.pause : simon ? 2600 : 2200);
      if (!simon && alive && game === me) await B.say(B.pick(["Gotcha! I didn't say Simon says!", "Oops! Simon didn't say that!"]));
    }
    if (alive && game === me) { endGame(); if (B.eyes) B.eyes.mood('victory'); carMove('victory'); await B.say('Great game! Everyone is a winner!'); }
  };
  /* Simon Says, you lead: "Simon says spin!" makes me spin; without "Simon says", I don't move */
  const ACTIONS = [[/spin|turn around/, 'spin'], [/dance|wiggle|shake/, 'wiggle'], [/forward|come here|go ahead/, 'forward'], [/back/, 'back'], [/left/, 'left'], [/right/, 'right'], [/happy|smile|laugh/, 'happy'], [/sleep|close your eyes/, 'yawn'], [/love|heart/, 'love'], [/dizzy/, 'dizzy']];
  let youLeadUntil = 0;
  MO.youLead = () => { startGame('You are Simon', () => { youLeadUntil = 0; }); youLeadUntil = B.now() + 3 * 60000; return B.say("Okay, you are Simon! Tell me what to do. But only if you say Simon says!"); };
  B.intent({
    name: 'game: simon command', priority: 57,
    match: (n) => {
      if (!(game && game.name === 'You are Simon' && B.now() < youLeadUntil)) return null;
      const simon = /^(?:robot |robo )?simon says\b/.test(n);
      const act = ACTIONS.find((a) => a[0].test(n));
      return act ? { simon: simon, act: act[1] } : null;
    },
    run: (a) => {
      if (!a.simon) { if (B.eyes) B.eyes.mood('wink'); return B.say(B.pick(["Ha! You didn't say Simon says!", 'Nope! Simon did not say that!'])); }
      if (['happy', 'yawn', 'love', 'dizzy'].indexOf(a.act) >= 0) { if (B.eyes) B.eyes.mood(a.act); return B.say('Okay!'); }
      if (!carMove(a.act)) { if (B.eyes) B.eyes.mood('wiggle'); return B.say(B.car.available() ? 'Watch my eyes do it instead!' : "I'd do it, but my wheels aren't connected! Pretend I did!"); }
      return B.say('Okay!');
    }
  });

  /* Hide and seek: I count, then look around with my on-phone person finder */
  MO.hideSeek = async () => {
    const wheels = () => B.car.available() && !(B.sensors && B.sensors.table && B.sensors.table());   // on a table: I look without turning
    let alive = true;
    const me = startGame('Hide and seek', () => { alive = false; B.car.stop('game over'); });
    await B.say("Let's play hide and seek! I'll close my eyes and count to ten. Go hide!");
    if (B.eyes) B.eyes.mood('yawn', 9000);
    for (let i = 1; i <= 10 && alive && game === me; i++) { await B.say(String(i)); await B.sleep(MO.pause ? 10 : 500); }
    if (!alive || game !== me) return;
    await B.say('Ready or not, here I come!');
    if (!B.vision) { endGame(); return; }
    let found = 0;
    const steps = wheels() ? 9 : 1;
    for (let s = 0; s < steps && alive && game === me; s++) {
      let boxes = [];
      try { boxes = await B.vision.persons(); } catch (e) { await B.say("My person finder didn't load."); break; }
      if (!alive || game !== me) return;
      if (boxes.length) { found++; if (B.eyes) B.eyes.mood('victory'); carMove('wiggle'); await B.say(B.pick(['I found you!', 'Aha! I see you!', 'Found you!'])); if (!wheels()) break; }
      if (!alive || game !== me) return;
      if (wheels()) { await B.car.send(B.gameTurn(40), 'brain'); await B.sleep(MO.pause ? 10 : 1100); }   // 40%, in place (Wave 1)
    }
    if (alive && game === me) { endGame(); await B.say(found ? 'I found ' + found + (found === 1 ? ' person' : ' people') + '! Great hiding, everyone!' : 'Wow, you are great at hiding! I give up!'); }
  };

  /* Quiz: Claude writes 5 kid-friendly questions with 3 choices; a right answer = a victory spin */
  const QUIZ_SCHEMA = { type: 'object', properties: { questions: { type: 'array', items: { type: 'object', properties: { q: { type: 'string' }, choices: { type: 'array', items: { type: 'string' } }, answer: { type: 'string' } }, required: ['q', 'choices', 'answer'], additionalProperties: false } } }, required: ['questions'], additionalProperties: false };
  let quiz = null;                                   // {qs, i, score, waiting}
  MO.quiz = async (topic) => {
    const key = B.talk && B.talk.key();
    if (!key) return B.say('I need my thinking key for a quiz.');
    const me = startGame('Quiz', () => { quiz = null; });
    await B.say('Quiz time! Let me think of some questions' + (topic ? ' about ' + topic : '') + '...');
    let qs = [];
    try {
      const r = await B.talk.once({ key: key, maxTokens: 900, schema: QUIZ_SCHEMA, system: 'You write fun, easy, family-friendly quiz questions for kids and grown-ups at a party. Each has exactly 3 short choices; "answer" is copied exactly from the choices. Simple words, spoken aloud.' + (B.lang && B.lang.replyLang() !== 'en' ? ' Keep the questions in simple English.' : ''), content: 'Write 5 quiz questions' + (topic ? ' about ' + topic : ' about animals, space, food and New Year traditions') + '.' });
      qs = ((r.json && r.json.questions) || []).filter((q) => q.q && q.choices && q.choices.length >= 2 && q.choices.indexOf(q.answer) >= 0).slice(0, 5);
    } catch (e) { qs = []; }
    if (game !== me) return;
    if (!qs.length) { endGame(); return B.say("Hmm, my quiz brain is resting. Let's play Simon Says instead!"); }
    quiz = { qs: qs, i: 0, score: 0, waiting: false };
    return askNext();
  };
  async function askNext() {
    if (!quiz) return;
    if (quiz.i >= quiz.qs.length) {
      const s = quiz.score, n = quiz.qs.length;
      quiz = null; endGame();
      if (B.eyes) B.eyes.mood('victory');
      carMove('victory');
      return B.say('Quiz over! You got ' + s + ' out of ' + n + '! ' + (s >= n - 1 ? 'Amazing!' : 'Great job!'));
    }
    const q = quiz.qs[quiz.i];
    quiz.waiting = true;                              // answers count even while I'm still asking
    await B.say('Question ' + (quiz.i + 1) + '. ' + q.q + ' Is it ' + q.choices.slice(0, -1).join(', ') + ', or ' + q.choices[q.choices.length - 1] + '?', { listenAfter: true });
  }
  const ORD = { a: 0, one: 0, first: 0, '1': 0, b: 1, two: 1, second: 1, '2': 1, c: 2, three: 2, third: 2, '3': 2 };
  MO.quizAnswer = (q, heard) => {
    const n = B.norm(heard).replace(/^(?:robot |robo )?(?:is it |its |it is |i think |i think its |the answer is |answer )?/, '');
    let pick = -1;
    q.choices.forEach((c, k) => { if (pick < 0 && (n === B.norm(c) || (' ' + n + ' ').indexOf(' ' + B.norm(c) + ' ') >= 0)) pick = k; });
    if (pick < 0) { const w = n.split(' ')[0]; if (w in ORD && n.split(' ').length <= 2) pick = ORD[w]; }
    if (pick < 0) { const words = n.split(' '); q.choices.forEach((c, k) => { if (pick < 0 && B.norm(c).split(' ').some((x) => x.length > 3 && words.indexOf(x) >= 0)) pick = k; }); }
    return pick;
  };
  B.intent({
    name: 'game: quiz answer', priority: 59,
    // a choice, or a short unclear answer (asks again); anything else (like "stop the game") goes on to other commands
    match: (n, raw) => {
      if (!(quiz && quiz.waiting) || n.split(' ').length > 8) return null;
      if (MO.quizAnswer(quiz.qs[quiz.i], raw) >= 0) return { raw: raw };
      return n.split(' ').length <= 3 && !/\b(stop|end|quit|game|robot|music|play|translate)\b/.test(n) ? { raw: raw } : null;
    },
    run: async (a) => {
      const q = quiz.qs[quiz.i];
      const pick = MO.quizAnswer(q, a.raw);
      if (pick < 0) return B.say('Say one of the answers: ' + q.choices.join(', or ') + '.', { listenAfter: true });
      quiz.waiting = false;
      if (q.choices[pick] === q.answer) { quiz.score++; if (B.eyes) B.eyes.mood('victory', 1600); carMove('victory'); await B.say(B.pick(['Correct!', 'Yes! That is right!', 'You got it!'])); }
      else { if (B.eyes) B.eyes.mood('sad', 1200); await B.say('Nice try! The answer is ' + q.answer + '.'); }
      quiz.i++;
      return askNext();
    }
  });

  /* Tape-track race: the car follows black tape (its own line mode, max 60 s); I keep the time */
  let race = null;
  MO.race = async () => {
    if (!B.car.available()) return B.say('I need my wheels for racing!');
    if (tableNo()) return 'table';
    startGame('Race', () => { if (race) { clearTimeout(race.timer); B.car.stop('race over'); } race = null; });
    race = { ready: true };
    return B.say('Race time! Put me on the black tape line, then say: ready, set, go!', { listenAfter: true });
  };
  B.intent({
    name: 'game: race go', priority: 59,
    match: (n) => (race && race.ready && /\bgo\b/.test(n) ? true : null),
    run: async () => {
      race.ready = false;
      await B.say('Three! Two! One! Go!');
      if (!race) return;
      race.start = B.now();
      B.car.send({ c: 'mode', m: 'line' }, 'brain');
      if (B.eyes) B.eyes.state('driving');
      race.timer = setTimeout(() => finishRace('time'), 60000);
    }
  });
  async function finishRace(why) {
    if (!race || !race.start) return;
    const secs = (B.now() - race.start) / 1000;
    clearTimeout(race.timer);
    B.car.stop('race over');
    race = null; endGame();
    if (B.eyes) B.eyes.state('waiting');
    const best = Number(B.store.get('raceBest', 0)) || 0;
    const rec = !best || secs < best;
    if (rec && why !== 'time') B.store.set('raceBest', +secs.toFixed(1));
    if (B.eyes) B.eyes.mood(rec ? 'victory' : 'happy');
    return B.say(why === 'time' ? 'One minute! Race over!' : secs.toFixed(1) + ' seconds!' + (rec ? ' A new record!' : ' The record is ' + best + ' seconds.'));
  }
  MO.finishRace = finishRace;
  B.intent({ name: 'game: race finish', priority: 59, match: (n) => (race && race.start && /\b(finish|finished|stop|done|lap|end)\b/.test(n) ? true : null), run: () => finishRace('finish') });

  /* New Year countdown */
  MO.countdown = async (from) => {
    from = B.clamp(from || 10, 3, 60);
    const me = startGame('Countdown', () => {});
    for (let i = from; i >= 1 && game === me; i--) { if (B.eyes) B.eyes.beat(1.2); const t0 = B.now(); await B.say(String(i)); await B.sleep(Math.max(0, 1000 - (B.now() - t0))); }
    if (game !== me) return;
    endGame();
    if (B.eyes) { B.eyes.mood('victory', 4000); B.eyes.party(true); setTimeout(() => { if (MO.mode() !== 'party' && B.eyes) B.eyes.party(false); }, 15000); }
    carMove('victory');
    return B.say('Happy New Year!');
  };
  setInterval(() => {                                // optional, off by default
    if (!B.setting('autoCountdown', false) || B.midnight) return;   // v14.9: brain/midnight.js counts (never two countdowns)
    const d = B.clock();
    if (d.getHours() === 23 && d.getMinutes() === 59 && d.getSeconds() === 50 && !game) MO.countdown(10);
  }, 1000);

  B.intent({ name: 'game: simon', priority: 36, match: (n) => (rx('(?:play )?simon says|play simon|(?:a )?game of simon says')(n) ? true : null), run: () => MO.simon() });
  B.intent({ name: 'game: you lead', priority: 36, match: (n) => (rx('(?:i want to be simon|i am simon|im simon|you be simon|let me be simon|i lead)')(n) ? true : null), run: () => MO.youLead() });
  B.intent({ name: 'game: hide and seek', priority: 36, match: (n) => (rx('(?:play )?hide and seek|hide and go seek')(n) ? true : null), run: () => MO.hideSeek() });
  B.intent({ name: 'game: quiz', priority: 36, match: (n) => { const m = rx('(?:play )?(?:a )?(?:quiz|trivia)(?: game)?(?: about (.{2,40}))?|quiz me(?: about (.{2,40}))?')(n); return m ? { topic: m[1] || m[2] || '' } : null; }, run: (a) => MO.quiz(a.topic) });
  B.intent({ name: 'game: race', priority: 36, match: (n) => (rx('(?:have a |do a )?race|racing time|race on the (?:tape|track)')(n) ? true : null), run: () => MO.race() });
  B.intent({ name: 'game: countdown', priority: 36, match: (n) => { const m = rx('(?:do the |start the |start a )?count ?down(?: from (\\d+))?')(n); return m ? { from: Number(m[1]) || 10 } : null; }, run: (a) => MO.countdown(a.from) });
  B.intent({ name: 'game: which games', priority: 30, match: (n) => (rx('(?:what games can (?:you|we) play|what games do you know|play a game|can we play a game)')(n) ? true : null), run: () => B.say('I know Simon Says, hide and seek, a quiz, a tape race, and a New Year countdown! Which one?', { listenAfter: true }) });

  /* ---------- "do that again" / "undo" ---------- */
  const actions = [];                                // [{cmds: [cmd], end}]
  let replaying = false;
  const sentByMe = new Set();
  B.on('car-send', (e) => { if (e && e.cmd) { sentByMe.add(JSON.stringify(e.cmd)); setTimeout(() => sentByMe.delete(JSON.stringify(e.cmd)), 1500); record(e.cmd); } });
  B.on('car', (e) => {                               // moves from the drive pad, spoken drive commands or Claude's drive tool (v13)
    if (!e || e.type !== 'send' || !e.cmd || e.source === 'brain') return;
    const c = Object.assign({}, e.cmd); delete c.id;
    if (sentByMe.has(JSON.stringify(c))) return;     // already counted
    record(c);
  });
  function record(cmd) {
    if (!cmd || replaying || ['move', 'turn', 'seq'].indexOf(cmd.c) < 0) return;
    if (B.state.has('dancing') || (B.vision && B.vision.busy()) || game) return;   // follow-me, dances and games are not "that"
    const t = B.now(), last = actions[actions.length - 1];
    if (last && t - last.end < 1500) { last.cmds.push(cmd); last.end = t + dur(cmd); }
    else { actions.push({ cmds: [cmd], end: t + dur(cmd) }); if (actions.length > 10) actions.shift(); }
  }
  const dur = (c) => (c.c === 'move' ? c.ms || 300 : c.c === 'seq' ? (c.steps || []).reduce((a, s) => a + (s.ms || 0), 0) : c.c === 'turn' ? Math.abs(c.deg || 0) * 5 : 300);
  const INV = { f: 'b', b: 'f', l: 'r', r: 'l' };
  MO.inverse = (cmd) => {
    if (cmd.c === 'move') return Object.assign({}, cmd, { dir: INV[cmd.dir] || cmd.dir });
    if (cmd.c === 'turn') return Object.assign({}, cmd, { deg: -(cmd.deg || 0) });
    if (cmd.c === 'seq') return Object.assign({}, cmd, { steps: (cmd.steps || []).slice().reverse().map((s) => Object.assign({}, s, { dir: INV[s.dir] || s.dir })) });
    return null;
  };
  MO.lastAction = () => (actions.length ? actions[actions.length - 1].cmds.slice() : []);
  MO.replay = async (undo) => {
    const a = actions[actions.length - 1];
    if (!a) return B.say(undo ? 'There is nothing to undo.' : "I haven't done anything yet!");
    if (!B.car.available()) return B.say("My wheels aren't connected.");
    let list = a.cmds.slice();
    if (undo) list = list.reverse().map(MO.inverse).filter(Boolean);
    replaying = true;
    try {
      for (const c of list) {
        const r = await B.car.send(c, 'brain');
        if (r && r.ok === false) break;
        await B.sleep(dur(c) + 120);
      }
    } finally { replaying = false; }
    if (undo) actions.pop();
    return 'done';
  };
  B.intent({ name: 'again', priority: 34, match: (n) => (actions.length && rx('(?:do (?:that|it) again|again|one more time|repeat that|do it one more time)')(n) ? true : null), run: () => MO.replay(false) });
  B.intent({ name: 'undo', priority: 34, match: (n) => (rx('(?:undo|undo that|go back|take it back|reverse that)')(n) ? true : null), run: () => MO.replay(true) });

  /* ---------- tasks: "go say hi to everyone" ---------- */
  MO.hiEveryone = async () => {
    if (!B.car.available()) return B.say('I need my wheels to go around. Hi everyone!');
    if (!B.vision) return B.say('Hi everyone!');
    if (tableNo()) return 'table';
    const me = startGame('Saying hi', () => { B.car.stop('task over'); });
    await B.say("Okay! I'll say hi to everyone!");
    let count = 0;
    const named = {};
    for (let s = 0; s < 9 && game === me; s++) {
      let boxes = [];
      try { boxes = await B.vision.persons(); } catch (e) { await B.say("My person finder didn't load."); break; }
      if (game !== me) return;
      if (boxes.length) {
        let who = null;
        if (B.faces && B.faces.people().length) { try { const r = await B.faces.identify(B.host.video); if (r.match && r.match.confident && !named[r.match.name]) who = r.match.person; } catch (e) { /* no name */ } }
        count++;
        if (who) { named[who.name] = 1; if (B.eyes) B.eyes.mood('love', 1000); await B.say(B.lang ? B.lang.greetLine(who).text : 'Hi ' + who.name + '!'); }
        else { if (B.eyes) B.eyes.mood('happy', 900); { const pl = B.lang && B.lang.partyLine ? B.lang.partyLine() : ''; await B.say(B.pick(['Hi there!', 'Hello!', pl ? 'Hi! ' + pl : 'Hi! Nice to see you!'])); } }
      }
      if (game !== me) return;                         // stopped while I was talking: no more turns
      await B.car.send(B.gameTurn(40), 'brain');        // 40%, in place (Wave 1)
      await B.sleep(MO.pause ? 10 : 1100);
    }
    if (game === me) { endGame(); await B.say(count ? 'I said hi to everyone I could see!' : "I didn't see anyone. Where is everybody?"); }
  };
  B.intent({ name: 'task: hi everyone', priority: 36, match: (n) => (rx('(?:go )?(?:say hi|say hello|greet) (?:to )?(?:everyone|everybody|all|the guests)')(n) ? true : null), run: () => MO.hiEveryone() });

  /* ---------- Claude may run a short plan (up to 8 steps) ---------- */
  B.tool({
    name: 'run_plan',
    description: 'Do a short sequence of robot actions in order, for requests with several steps (e.g. "go forward, spin, then say ta-da"). Steps: move (dir f/b/l/r, ms up to 2000), spin, wiggle, say (text), wait (ms), mood (happy/love/dizzy/victory/wink). Max 8 steps. Keep moves short.',
    input_schema: { type: 'object', properties: { steps: { type: 'array', maxItems: 8, items: { type: 'object', properties: { do: { type: 'string', enum: ['move', 'spin', 'wiggle', 'say', 'wait', 'mood'] }, dir: { type: 'string', enum: ['f', 'b', 'l', 'r'] }, ms: { type: 'integer', minimum: 100, maximum: 2000 }, text: { type: 'string', maxLength: 120 }, mood: { type: 'string', enum: ['happy', 'love', 'dizzy', 'victory', 'wink', 'wiggle'] } }, required: ['do'], additionalProperties: false } } }, required: ['steps'], additionalProperties: false },
    run: async (inp) => {
      if (B.owner && B.owner.claudeMayDrive && !B.owner.claudeMayDrive() && inp.steps.some((x) => /^(move|spin|wiggle)$/.test(x.do))) return 'not allowed: only the owner can make me drive right now (friends mode)';
      const me = startGame('Doing a plan', () => {});
      for (const s of inp.steps) {
        if (game !== me) break;
        if (s.do === 'move' && s.dir) { const r = await B.car.send({ c: 'move', dir: s.dir, speed: 55, ms: s.ms || 500 }, 'brain'); if (r && r.ok === false) break; await B.sleep((s.ms || 500) + 120); }
        else if (s.do === 'spin') { carMove('spin'); await B.sleep(1600); }
        else if (s.do === 'wiggle') { carMove('wiggle'); await B.sleep(700); }
        else if (s.do === 'say' && s.text) await B.say(s.text);
        else if (s.do === 'wait') await B.sleep(B.clamp(s.ms || 500, 100, 3000));
        else if (s.do === 'mood' && B.eyes) B.eyes.mood(s.mood || 'happy');
      }
      if (game === me) endGame();
      return 'plan done';
    }
  });
  B.promptPart(() => (game ? 'A game is running: ' + game.name + '.' : ''), 65);
})();
