/*
  Max: THE BIG BRAIN for hard questions (v14.8). Haiku 5.5 answers everything; a hard question goes to Claude Opus.
  How a question counts as hard:
    (a) Haiku decides: the main request offers the small tool ask_deeper_brain (D.TOOL). When Haiku calls it, the page
        sends the same question here instead of answering it with Haiku.
    (b) She forces it: "Max, think hard about ...", "use your big brain (for / to answer) ...".
  The request follows the claude-api skill's Opus migration rules and the Opus 5.6 migration guide (checked 12/23/2026):
    - the model name lives in ONE place (Brain.talk.DEEP_MODEL); no `thinking` field (thinking is always on and
      `disabled` returns a 400); speed and depth come from output_config.effort: `low` when Haiku sent it, `medium` when
      she asked me to think hard; max_tokens leaves room for the thinking as well as the answer;
    - no tools at all here (so no forced tool_choice);
    - a FRESH short request every time: the stable instructions plus the last few turns as plain text plus the question.
      No history of thinking blocks is ever sent back, so nothing can fail the "keep earlier turns unchanged" check, and
      Haiku's own history stays Haiku's;
    - thinking blocks in the stream are never spoken; stop_reason "refusal" is handled; refusals get the server-side
      fallback (beta header server-side-fallback-2026-07-01, fallbacks: "default"). If this phone's browser or the
      account refuses that beta (a CORS error or a 400 about it), I ask again without it and remember that for the day
      (v14.8b: after a CORS-type error only when the second try without it works, so a plain network drop is not it).
  STOP cancels the request at once (Brain.talk.stream). The cost is counted with Opus prices (spend.js).
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.deep) return;
  const D = B.deep = {};
  D.enabled = () => !!B.setting('deepBrain', true) && !!(B.talk && B.talk.stream);
  D.model = () => (B.store.get('deepModelDay', '') === B.dayStr(0) ? B.talk.DEEP_BACKUP : B.talk.DEEP_MODEL);
  const noBeta = () => B.store.get('deepNoBeta', '') === B.dayStr(0);

  // The tool Haiku may call. strict = schema-valid input; the page adds eager_input_streaming like its other tools.
  D.TOOL = {
    name: 'ask_deeper_brain',
    description: 'Hand a HARD question to your deeper, slower brain. Use it only for questions that need deep reasoning: multi-step math or logic, planning something with several parts, careful comparisons of options, technical, medical, legal or money explanations, or a long analysis. Never use it for chat, jokes, stories, simple facts, simple how-tos, anything a web search answers, or anything you can answer well yourself. Write nothing before the call: a short "let me think" line is said for you.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { question: { type: 'string', description: 'The person\'s question, rewritten to stand on its own (add what it refers to from the chat). Their own words where possible.' } },
      required: ['question'],
      additionalProperties: false
    }
  };

  // "think hard about X" / "use your big brain to answer X" -> { question } ('' = the last question again)
  const FORCE = /^(?:(?:please |can you |could you )?(?:think (?:really |very )?(?:hard|carefully|deeply) (?:about|on)|use (?:your|the) (?:big|bigger|deep|deeper|smart|smarter) brain(?: (?:for|on|to answer|to think about|and tell me|and answer))?|ask (?:your|the) (?:big|bigger|deeper|smarter) brain(?: (?:about|for|to answer))?)\s*)(.*)$/i;
  D.forced = (text) => {
    const t = String(text || '').trim().replace(/^[,.\s]+/, '');
    const m = FORCE.exec(t);
    if (!m) return null;
    return { question: m[1].replace(/^(?:this|that)[:,]?\s*$/i, '').trim() };
  };
  D.line = () => B.vary('deepLine', ['Good question, let me think about that.', 'Let me think about that carefully.', 'Good question. Give me a moment to think it through.']);
  D.stillLine = () => B.vary('deepStill', ['Still thinking. Almost there.', 'This one needs a little more thought.', 'Nearly there.']);

  D.SYSTEM = [
    "You are the careful, deep-thinking side of Bujji, Latha's home robot. A hard question from a spoken conversation has been handed to you.",
    'Your answer is read aloud by a phone voice to the person who asked, so write it the way a thoughtful expert would explain it out loud to a friend: plain spoken sentences, no lists, bullet points, headings, tables, markdown, emojis or symbols, and numbers written the way people say them.',
    'Think it through carefully, then give an answer that is correct, complete and clear. Lead with the answer or the recommendation, then explain the reasoning in a few clear steps, using words like "first", "next" and "so" to guide the listener.',
    'Length: about 120 to 300 words unless the question truly needs more. When the person asked for detail, you may use up to about 600 words.',
    'If something is uncertain or depends on facts you do not have, say so plainly and say what would settle it. Never invent facts, numbers, names or sources.',
    'For medical, legal, money or safety questions, give genuinely useful general information, and say when a doctor, lawyer, accountant or other professional should check the details.',
    'Kids may be listening or reading: keep everything kid-safe and family-friendly.',
    'Do not mention brains, tools, models or this hand-off. Just answer the question warmly and directly.'
  ].join(' ');

  // recent = [{ who: 'person' | 'robot', text }] (plain text, last few turns), long = she asked for detail
  D.request = async (o) => {
    const key = o.key || (B.talk.key && B.talk.key());
    const ctx = (o.recent || []).slice(-6).map((r) => (r.who === 'robot' ? 'Robot: ' : 'Person: ') + String(r.text || '').replace(/\s+/g, ' ').slice(0, 600)).join('\n');
    const now = B.clock().toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    const content = (ctx ? 'The conversation so far:\n' + ctx + '\n\n' : '') + 'Today is ' + now + '.' + (o.long ? ' The person asked for a detailed, complete answer.' : '') + '\n\nThe question: ' + String(o.question || '').slice(0, 1500);
    const build = (model, withBeta) => {
      const body = {
        model: model,
        max_tokens: o.long ? 8000 : 5000,                 // thinking counts toward it, so leave room
        output_config: { effort: o.careful ? 'medium' : 'low' },
        system: [{ type: 'text', text: B.named ? B.named(D.SYSTEM) : D.SYSTEM, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: content }]
      };
      if (withBeta) body.fallbacks = 'default';
      return body;
    };
    let model = D.model(), withBeta = !noBeta(), betaMaybe = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await B.talk.stream({ key: key, body: build(model, withBeta), betas: withBeta ? ['server-side-fallback-2026-07-01'] : [], onText: o.onText, signal: o.signal, kind: 'deep', timeoutMs: 60000, idleMs: 45000 });
        if (betaMaybe) { B.store.set('deepNoBeta', B.dayStr(0)); B.log('big brain: no fallback beta today (it worked without it)'); }   // v14.8b (N8)
        r.refused = r.stop === 'refusal';
        r.spoken = (r.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
        return r;
      } catch (e) {
        if (e && e.kind === 'stopped') throw e;
        const msg = String((e && e.msg) || '');
        if (withBeta && ((e && e.kind === 'network' && e.cors) || (e && e.status === 400 && /fallback|anthropic-beta|beta/i.test(msg)))) {
          // v14.8b (N8): a 400 about the beta = no beta today; a CORS-type error may be just the network, so that is
          // remembered only if asking again without the beta works (above)
          withBeta = false;
          if (e.status === 400) B.store.set('deepNoBeta', B.dayStr(0)); else betaMaybe = true;
          B.log('big brain: asking again without the fallback beta (' + ((e && e.kind) || '') + ')'); continue;
        }
        if (model !== B.talk.DEEP_BACKUP && e && (e.status === 400 || e.status === 404) && /retention|model|not available|not supported|not found/i.test(msg)) {
          model = B.talk.DEEP_BACKUP; B.store.set('deepModelDay', B.dayStr(0)); B.log('big brain: ' + B.talk.DEEP_MODEL + ' refused (' + msg.slice(0, 60) + '), using ' + model + ' today'); continue;
        }
        throw e;
      }
    }
    throw { kind: 'other' };
  };
  D.today = () => (B.spend ? B.spend.today().deep : 0);

  if (B.settingsSection) B.settingsSection('Big brain for hard questions', (box) => {
    const lock = B.owner && B.owner.settingsLocked && B.owner.settingsLocked();
    if (lock && B.owner.lockedView) { B.owner.lockedView(box, 'Big brain', () => B.renderSettings && B.renderSettings(box.parentNode)); return; }
    box.appendChild(B.ui.check('Use the big brain (Claude Opus) for hard questions', 'deepBrain', true));
    box.appendChild(B.ui.hint('My quick brain (Claude Haiku 5.5) answers everything. When a question needs deep thinking, or you say "Max, think hard about...", I ask Claude Opus instead. It is slower and costs more (about 1 to 4 cents a question), and it is counted in My spending. Hard questions today: ' + D.today() + '.'));
  }, 32);
})();
