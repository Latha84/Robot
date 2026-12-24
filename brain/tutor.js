/*
  Bujji: KIDS' TUTOR (round 2). "Bujji, help me with my math homework." / "science project ideas" / "teach me fractions".
  - Teaches step by step instead of just giving the answer: asks the grade, explains simply, shows the worked steps
    BIG on a whiteboard (my eyes go small in the corner), asks the child to try the next step, praises effort,
    gives hints before answers. It never quietly does graded work for them.
  - Science projects: ideas by grade, a simple materials list, safe steps ("ask an adult" for heat, sharp tools,
    chemicals or electricity), and how to explain it.
  - "Take a photo of my homework": a countdown and a visible flash; ONE picture goes to Claude to read the problem;
    nothing is saved.
  - While tutoring, the no-"Bujji" chat window is 60 seconds (kids think before answering).
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.tutor) return;
  const TU = B.tutor = {};
  let on = false, grade = '', subject = '', askedGrade = 0, until = 0;
  TU.on = () => on && B.now() < until;
  TU.grade = () => grade;
  B.wantLongerChat(() => (TU.on() ? 60000 : 0));
  const touch = () => { until = B.now() + 20 * 60000; };

  B.promptPart(() => !TU.on() ? '' : 'TUTOR MODE: you are a kind, patient tutor for a child' + (grade ? ' in grade ' + grade : '') + (subject ? ', subject: ' + subject : '') + '. ' +
    'Teach step by step. Never just give the final answer to homework: first explain the idea simply, show one step, then ask the child to try the next step, give a hint if they are stuck, and only show the answer after they try or ask again. ' +
    'Praise effort ("great thinking!"). Use words a child of that grade understands. ' +
    'Each turn, ALSO call the whiteboard tool with a short title and the worked steps so far (numbers and math written clearly), and keep your spoken part short. ' +
    'For science projects: suggest safe, simple ideas for the grade with a short materials list and steps; for anything with heat, flames, sharp tools, chemicals or electricity from an outlet, say "ask an adult to help". Explain how to present it. Always kid-safe and encouraging.', 15);

  /* ---------- the whiteboard ---------- */
  let board = null;
  TU.whiteboard = (title, lines) => {
    if (!B.screen) return;
    board = B.screen.open('board', { title: title || 'Whiteboard', white: true, onClose: () => { board = null; } });
    const box = document.createElement('div');
    box.style.cssText = 'font:600 clamp(24px,5.6vmin,46px)/1.45 ui-rounded,"Segoe UI",sans-serif;color:#111a2b;padding:6px 4px';
    (lines || []).slice(0, 14).forEach((l, i) => {
      const d = document.createElement('div');
      d.textContent = l;
      if (i === lines.length - 1) d.style.color = '#1f6feb';
      box.appendChild(d);
    });
    board.body.appendChild(box);
  };
  B.tool({
    name: 'whiteboard',
    description: 'Show worked steps BIG on the robot\'s whiteboard screen while tutoring a child (math steps, a science materials list, a project plan). Lines are short; the newest step is last.',
    input_schema: { type: 'object', properties: { title: { type: 'string', maxLength: 60 }, lines: { type: 'array', maxItems: 14, items: { type: 'string', maxLength: 80 } } }, required: ['title', 'lines'], additionalProperties: false },
    run: (i) => { TU.whiteboard(i.title, i.lines); touch(); return 'shown'; }
  });

  /* ---------- starting, the grade, stopping ---------- */
  TU.start = async (subj, firstAsk) => {
    on = true; subject = subj || subject; touch();
    B.state.set('tutor', true);
    if (B.eyes) B.eyes.badge('tutor', 'Homework helper', '#7dff9a');
    TU.whiteboard(subject ? cap(subject) + ' time!' : 'Homework time!', ['Let\'s learn together!', 'Tell me your grade,', 'then tell me the problem.']);
    if (!grade) { askedGrade = B.now(); return B.say(B.vary('tutorHi', ["Yay, let's learn together! First, what grade are you in?", "I love homework time! What grade are you in?"]), { listenAfter: true }); }
    if (firstAsk && B.host.think) return B.host.think(firstAsk);
    return B.say('Great! Tell me the problem, or say: take a photo of my homework.', { listenAfter: true });
  };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  TU.stop = () => { on = false; subject = ''; B.state.set('tutor', false); if (B.eyes) B.eyes.badge('tutor', null); if (B.screen) B.screen.close('board'); };
  // v14.7: a person's STOP (a stop word, a tap, a barge-in) ends homework time too (no open chat window, no tutor talk)
  B.on('stop-all', (e) => { if ((on || photoBusy) && /stop word|barge|tap/.test((e && e.reason) || '')) { photoBusy = false; TU.stop(); } });
  let photoBusy = false;
  B.skill({ id: 'homework photo', busy: () => photoBusy, stop: () => { photoBusy = false; } });
  const GRADE = /^(?:i am |im |i'm )?(?:in )?(?:grade )?(kindergarten|k|1st|2nd|3rd|[4-9]th|1[0-2]th|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2})(?: grade| standard| class)?$/;
  const GW = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
  TU.parseGrade = (n) => { const m = GRADE.exec(n); if (!m) return ''; const g = m[1]; if (g === 'k' || g === 'kindergarten') return 'K'; if (GW[g]) return String(GW[g]); return String(parseInt(g, 10)); };
  B.intent({ name: 'tutor: grade', priority: 64, match: (n) => (on && B.now() - askedGrade < 60000 && TU.parseGrade(n) ? { g: TU.parseGrade(n) } : null),
    run: (a) => { grade = a.g; askedGrade = 0; touch(); TU.whiteboard('Grade ' + grade + ' ' + (subject || 'homework'), ['Great!', 'Now tell me the problem,', 'or say: take a photo of my homework.']); return B.say('Grade ' + grade + ', awesome! Now tell me the problem, or say: take a photo of my homework.', { listenAfter: true }); } });
  const W = '^(?:hey |ok |okay )?(?:please )?(?:can you |could you |will you )?';
  B.intent({ name: 'tutor: start', priority: 43, match: (n) => {
    const m = new RegExp(W + '(?:help me with|i need help with|teach me|explain|help with) (?:my |a |the |some )?(math|maths|science|homework|fractions|multiplication|division|addition|subtraction|algebra|geometry|times tables?|spelling|reading|a math problem|a science project|science project|my science project|equations?|word problems?|decimals|percentages?)(?: homework| problem| problems| project)?(?: (.{3,80}))?$').exec(n)
      || new RegExp(W + '(science project ideas|ideas for (?:a |my )?science project|i have a science project|homework help|i need homework help|i have math homework|i have homework)$').exec(n);
    return m ? { s: /science/.test(m[1]) ? 'science' : /homework|help/.test(m[1]) ? '' : 'math', ask: m[2] || '' } : null;
  }, run: (a) => TU.start(a.s, a.ask) });
  B.intent({ name: 'tutor: stop', priority: 64, match: (n) => (on && /^(?:stop tutoring|i am done|im done|done with homework|no more homework|thank you thats all|thats all|we are done|finished|end homework)$/.test(n) ? true : null),
    run: () => { TU.stop(); if (B.eyes) B.eyes.mood('victory'); return B.say(B.vary('tutorBye', ['Great job today! You worked so hard!', 'Awesome learning! I am proud of you!', 'You did it! High five!'])); } });

  /* ---------- "take a photo of my homework": read it, nothing saved ---------- */
  const HW = { type: 'object', properties: { problem: { type: 'string' }, spoken: { type: 'string' }, title: { type: 'string' }, lines: { type: 'array', items: { type: 'string' } } }, required: ['problem', 'spoken', 'title', 'lines'], additionalProperties: false };
  const seeCap = B.cap('vision', 60);
  TU.homeworkPhoto = async () => {
    if (B.state.has('privateRoom')) return B.say('No pictures in here! This room is private.');   // Wave 1 (C3): never in her room
    const key = B.talk && B.talk.key();
    if (!key) return B.say('I need my thinking key to read homework.');
    if (!seeCap.ok()) return B.say('My eyes are tired for today. Read the problem to me instead!');
    const v = B.host.video;
    if (!v || !v.videoWidth) return B.say("My camera isn't ready.");
    if (!on) { on = true; touch(); B.state.set('tutor', true); }
    const mark = B.stopMark ? B.stopMark() : 0, stopped = () => !photoBusy || !!(B.stoppedSince && B.stoppedSince(mark));   // v14.7: a STOP ends it: no picture, no Claude
    photoBusy = true;
    await B.say('Hold the homework up to my camera. Three seconds!');
    if (stopped()) { photoBusy = false; return null; }
    if (B.helpers) await B.helpers.countdownOverlay(3); else await B.sleep(3000);
    if (stopped()) { photoBusy = false; return null; }
    const k = Math.min(1, 1024 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    if (B.helpers) B.helpers.flash();
    const b64 = c.toDataURL('image/jpeg', 0.8).split(',')[1];          // used once, never saved
    seeCap.use();
    let j = null;
    try {
      const r = await B.talk.once({ key: key, maxTokens: 500, schema: HW,
        system: 'You are a kind tutor for a child' + (grade ? ' in grade ' + grade : '') + '. Read the homework problem in the photo. Do NOT give the final answer. Give: the problem as you read it; a short spoken first step or hint that asks the child to try; a whiteboard title; and whiteboard lines showing the problem and the first step only. If the photo is unclear, say so kindly in "spoken".',
        content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64 } }, { type: 'text', text: 'Help me with this homework problem.' }] });
      j = r.json;
    } catch (e) { j = null; }
    const was = stopped(); photoBusy = false;
    if (was) return null;
    if (!j) return B.say("I couldn't read that. Try holding it a little closer and steadier!");
    TU.whiteboard(j.title, j.lines);
    if (B.host.think && j.problem) B.lastHomework = j.problem;
    return B.say(j.spoken, { listenAfter: true });
  };
  B.intent({ name: 'tutor: homework photo', priority: 44, match: (n) => (new RegExp(W + '(?:take a (?:photo|picture) of|look at|read|scan|check) (?:my |this |the )?(?:homework|worksheet|problem|math problem|question)$').test(n) ? true : null), run: () => TU.homeworkPhoto() });
  B.promptPart(() => (TU.on() && B.lastHomework ? 'The homework problem being worked on: ' + B.lastHomework : ''), 16);
})();
