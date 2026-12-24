/*
  Bujji: KITCHEN MODE (round 2). "Bujji, help me cook chicken biryani."
  - Finds a recipe (one Claude web search, about 1 to 2 cents; max 10 a day; if search fails, Claude's own knowledge).
  - Big text, one step at a time, hands-free: "next", "back", "repeat", "ingredients", "start the timer", "done".
    In kitchen mode these work WITHOUT saying "Bujji" (other kitchen talk is ignored, never sent anywhere).
  - Steps with a time ("simmer for 20 minutes") offer a timer that rings on the robot.
  - "How many grams in a cup of flour?" works any time (quick.js).
  - The screen stays on (the robot page keeps it awake).
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.kitchen) return;
  const K = B.kitchen = {};
  const cap = B.cap('recipes', 10);
  let r = null, step = 0, onList = false;         // recipe {title, servings, ingredients[], steps[]}; onList = the ingredients are showing
  K.recipe = () => r;
  K.on = () => !!r;
  B.wantOpenEars(() => !!r);
  B.wantLongerChat(() => (r ? 60000 : 0));

  // Read the recipe text Claude writes: TITLE:, SERVES:, INGREDIENTS: (- lines), STEPS: (1. lines)
  K.parse = (text) => {
    const t = String(text || '').replace(/\r/g, '').replace(/\*\*/g, '');
    const title = ((/TITLE:\s*(.+)/i.exec(t) || [])[1] || '').trim();
    const serves = ((/SERVES:\s*(.+)/i.exec(t) || [])[1] || '').trim();
    const sec = (name, next) => { const m = new RegExp(name + ':\\s*\\n([\\s\\S]*?)(?:\\n\\s*(?:' + next + '):|$)', 'i').exec(t); return m ? m[1] : ''; };
    const ingredients = sec('INGREDIENTS', 'STEPS|INSTRUCTIONS|METHOD').split('\n').map((l) => l.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, '').trim()).filter((l) => l && l.length < 140);
    const steps = sec('(?:STEPS|INSTRUCTIONS|METHOD)', 'NOTES|TIPS|SOURCE').split('\n').map((l) => l.replace(/^\s*(?:step\s*)?\d+[.):]\s*/i, '').replace(/^\s*[-*\u2022]\s*/, '').trim()).filter((l) => l && l.length > 3).slice(0, 25);
    return title && steps.length ? { title: title, servings: serves, ingredients: ingredients.slice(0, 30), steps: steps } : null;
  };
  // "simmer for 20 minutes", "bake 25-30 minutes", "for 1 hour" -> seconds (the longer end of a range)
  K.stepTimer = (s) => {
    const m = /(\d+)(?:\s*(?:-|to|or)\s*(\d+))?\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/i.exec(String(s));
    if (!m) return 0;
    const v = Number(m[2] || m[1]), u = /^s/i.test(m[3]) ? 1 : /^m/i.test(m[3]) ? 60 : 3600;
    return v * u;
  };
  K.find = async (dish) => {
    const key = B.talk && B.talk.key();
    if (!key) { B.say('I need my thinking key to find recipes.'); return null; }
    if (!cap.ok()) { B.say("I've found lots of recipes today! Ask me again tomorrow."); return null; }
    cap.use();
    const sys = 'You help a home cook in the kitchen. Give ONE reliable, home-style recipe for the dish, in EXACTLY this plain format (no other text):\nTITLE: <name>\nSERVES: <number>\nINGREDIENTS:\n- <amount and item>\nSTEPS:\n1. <one short, clear step>\nUse US cups/spoons (and grams in brackets where helpful). Keep each step one or two sentences, and include times in minutes where they matter.';
    const ask = (tools) => B.talk.once({ key: key, maxTokens: 1400, system: sys + (tools ? ' Use web search once to check a well-reviewed recipe.' : ''), content: 'Recipe for: ' + dish.slice(0, 80), tools: tools });
    let res = null;
    const mark = B.stopMark ? B.stopMark() : 0, stopped = () => !!(B.stoppedSince && B.stoppedSince(mark));   // v14.7: a STOP ends the search
    try { res = await ask([{ type: 'web_search_20260318', name: 'web_search', max_uses: 1 }]); }
    catch (e) { if (stopped()) return null; try { res = await ask(null); } catch (e2) { res = null; } }
    if (stopped()) return null;
    const parsed = res && K.parse(res.text);
    if (!parsed && res) { try { const again = await ask(null); return stopped() ? null : K.parse(again.text); } catch (e) { return null; } }
    return parsed;
  };

  /* ---------- the kitchen screen ---------- */
  let scr = null;
  function draw() {
    onList = false;
    if (!r || !B.screen) return;
    scr = B.screen.open('kitchen', { title: r.title, closeText: 'Done cooking', keepOnStop: true, onClose: (quiet) => { if (!quiet && r) K.stop(true); } });
    const s = r.steps[step];
    const t = K.stepTimer(s);
    scr.body.innerHTML = '<div class="b-mid" style="color:#ffd36f"></div><div class="b-big" style="font-size:clamp(26px,6.4vmin,52px);margin:10px 0 14px"></div><div class="b-mid" style="color:#9db3c8"></div><div class="kb"></div>';
    scr.body.children[0].textContent = 'Step ' + (step + 1) + ' of ' + r.steps.length + (r.servings ? '  ·  serves ' + r.servings : '');
    scr.body.children[1].textContent = s;
    scr.body.children[2].textContent = 'Say: "next" · "back" · "repeat" · "ingredients"' + (t ? ' · "start the timer"' : '') + ' · "done"';
    const kb = scr.body.children[3];
    const btn = (label, fn) => { const b = document.createElement('button'); b.className = 'b-btn'; b.type = 'button'; b.textContent = label; b.addEventListener('click', fn); kb.appendChild(b); };
    btn('Back', () => K.go(-1)); btn('Next', () => K.go(1)); btn('Ingredients', () => K.ingredients());
    if (t) btn('Timer ' + Math.round(t / 60) + ' min', () => K.timer());
  }
  K.readStep = () => { if (!r) return; const s = r.steps[step]; const t = K.stepTimer(s); return B.say('Step ' + (step + 1) + '. ' + s + (t && step === 0 ? '' : '') + (t ? ' Say "start the timer" for ' + Math.round(t / 60) + ' minutes.' : '')); };
  K.go = (d) => {
    if (!r) return;
    if (onList && d > 0) { draw(); return K.readStep(); }   // "next" after the ingredients = the step I'm on (step 1 at the start)
    const n = step + d;
    if (n >= r.steps.length) { draw(); return B.say('That was the last step! Enjoy your ' + r.title + '! Say done when you finish.'); }
    if (n < 0) { step = 0; draw(); return B.say("That's the first step."); }
    step = n; draw(); return K.readStep();
  };
  K.ingredients = () => {
    if (!r || !B.screen) return;
    onList = true;
    const s = B.screen.open('kitchen', { title: r.title + ': ingredients', closeText: 'Done cooking', keepOnStop: true, onClose: (quiet) => { if (!quiet && r) K.stop(true); } });
    const ul = document.createElement('ul'); ul.className = 'b-mid'; ul.style.paddingLeft = '1.2em';
    r.ingredients.forEach((x) => { const li = document.createElement('li'); li.textContent = x; ul.appendChild(li); });
    s.body.appendChild(ul);
    const b = document.createElement('button'); b.className = 'b-btn'; b.textContent = 'Back to the steps'; b.addEventListener('click', () => draw()); s.body.appendChild(b);
    return B.say('You need: ' + r.ingredients.slice(0, 12).join('; ') + (r.ingredients.length > 12 ? '; and a few more on my screen.' : '.') + ' Say "next" for the steps.');
  };
  K.timer = () => {
    if (!r) return;
    const t = K.stepTimer(r.steps[step]);
    if (!t) return B.say("This step has no time in it. Say, for example: set a timer for 10 minutes.");
    if (B.memory) B.memory.add(Date.now() + t * 1000, r.title + ', step ' + (step + 1), 'timer');
    return B.say('Timer set for ' + Math.round(t / 60) + ' minutes. I will tell you when it rings!');
  };
  K.start = async (dish) => {
    const mark = B.stopMark ? B.stopMark() : 0;
    paused = null;
    B.say(B.vary('cookStart', ['Yum! Let me find a good recipe for ', 'Ooh, ', 'Great choice! Finding ']) + dish + '...');
    if (B.eyes) B.eyes.state('thinking');
    const found = await K.find(dish);
    if (B.eyes) B.eyes.state('waiting');
    if (B.stoppedSince && B.stoppedSince(mark)) return null;   // v14.7: a STOP while I was looking: nothing starts by itself
    if (!found) return B.say("Sorry, I couldn't get a recipe right now.");
    r = found; step = 0;
    B.state.set('kitchen', true, { title: r.title });
    if (B.eyes) B.eyes.badge('kitchen', 'Cooking: ' + r.title.slice(0, 24), '#ffd36f');
    draw();
    await B.say(r.title + '! ' + r.steps.length + ' steps. First, the ingredients.');
    return K.ingredients();
  };
  // v14.7: a person's STOP (a stop word, a tap, a barge-in) PAUSES cooking: my ears close and the screen goes, the
  // recipe and the step are kept for 2 hours. "Continue cooking" (or "back to the recipe") brings it back, no new search.
  let paused = null;
  K.paused = () => !!(paused && B.now() < paused.until);
  K.pause = () => {
    if (!r) return false;
    paused = { r: r, step: step, until: B.now() + 2 * 3600000 };
    r = null; step = 0;
    B.state.set('kitchen', false);
    if (B.eyes) B.eyes.badge('kitchen', null);
    if (B.screen) B.screen.close('kitchen');
    return true;
  };
  K.resume = () => {
    if (!K.paused()) return false;
    r = paused.r; step = paused.step; paused = null;
    B.state.set('kitchen', true, { title: r.title });
    if (B.eyes) B.eyes.badge('kitchen', 'Cooking: ' + r.title.slice(0, 24), '#ffd36f');
    draw();
    return K.readStep();
  };
  K.forget = () => { paused = null; };
  B.on('stop-all', (e) => { if (r && /stop word|barge|tap/.test((e && e.reason) || '')) K.pause(); });
  K.stop = (quiet) => {
    r = null; step = 0; paused = null;
    B.state.set('kitchen', false);
    if (B.eyes) B.eyes.badge('kitchen', null);
    if (B.screen) B.screen.close('kitchen');
    if (!quiet) B.say(B.vary('cookEnd', ['Happy eating!', 'Enjoy your food!', 'Yum! Great cooking!']));
  };

  const W = '^(?:hey |ok |okay )?(?:please )?';
  B.intent({ name: 'kitchen: start', priority: 44, match: (n) => { const m = new RegExp(W + "(?:help me (?:cook|make|bake)|how do (?:i|you) (?:cook|make|bake)|lets (?:cook|make|bake)|i want to (?:cook|make|bake)|recipe for|give me a recipe for|find (?:me )?a recipe for|teach me to (?:cook|make)) (?:a |an |some |the )?(.{2,60})$").exec(n); return m ? { d: m[1] } : null; }, run: (a) => K.start(a.d) });
  B.intent({ name: 'kitchen: next', priority: 63, match: (n) => (r && /^(?:next|next step|go on|okay next|ok next|done next|what next|whats next|continue|and then)$/.test(n) ? true : null), run: () => K.go(1) });
  B.intent({ name: 'kitchen: back', priority: 63, match: (n) => (r && /^(?:back|go back|previous|previous step|last step|before that)$/.test(n) ? true : null), run: () => K.go(-1) });
  B.intent({ name: 'kitchen: repeat', priority: 63, match: (n) => (r && /^(?:repeat|repeat that|again|say that again|what was that|read it again)$/.test(n) ? true : null), run: () => K.readStep() });
  B.intent({ name: 'kitchen: ingredients', priority: 63, match: (n) => (r && /^(?:ingredients|what are the ingredients|what do i need|ingredient list)$/.test(n) ? true : null), run: () => K.ingredients() });
  B.intent({ name: 'kitchen: timer', priority: 63, match: (n) => (r && /^(?:start the timer|start timer|set the timer|timer|set a timer for this step)$/.test(n) ? true : null), run: () => K.timer() });
  B.intent({ name: 'kitchen: step n', priority: 63, match: (n) => { const m = r && /^(?:go to |read )?step (\d+)$/.exec(n); return m ? { k: Number(m[1]) } : null; }, run: (a) => { step = B.clamp(a.k - 1, 0, r.steps.length - 1); draw(); return K.readStep(); } });
  B.intent({ name: 'kitchen: resume', priority: 63, match: (n) => (!r && K.paused() && /^(?:continue|resume|keep|go on) (?:cooking|with the recipe|the recipe)$|^(?:back to|go back to) (?:the )?(?:recipe|cooking|kitchen)$|^where was i$/.test(n) ? true : null), run: () => K.resume() });   // v14.7
  B.intent({ name: 'kitchen: done', priority: 63, match: (n) => (r && /^(?:done|done cooking|im done|i am done|finished|stop cooking|close the recipe|exit kitchen mode)$/.test(n) ? true : null), run: () => K.stop() });
  B.promptPart(() => (r ? 'Latha is cooking ' + r.title + ' (step ' + (step + 1) + ' of ' + r.steps.length + '). Kitchen questions get short, practical answers.' : ''), 66);
})();
