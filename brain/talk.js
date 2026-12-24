/*
  Latha's Robot: TALK (feature B: faster talk + barge-in support).
  - Streams Claude's answer and hands it over sentence by sentence, so I start talking while Claude is still writing.
    The very first piece is cut at a comma when the first sentence is long, so the first words come even sooner.
  - Claude can ask for actions (tools) from the brain modules: play a song, set a timer, remember something, ...
    Those come at the end of the same answer; I run them right away (no second Claude call, so no extra cost).
  - Brain.talk.abort() cuts an answer that is still coming (used when someone says "Robot, stop").
  - Brain.talk.once() is a single short request (vision, quiz questions, song search) with an optional JSON shape.
  Raw fetch, no SDK, so no third-party code sits next to the key on the phone.
  Cost rules: Claude Haiku 5.5, thinking off, effort low, daily caps in the callers.
  v14.8: every request's `usage` goes to Brain.spend (exact cost per call, on the phone only). T.DEEP_MODEL is the ONE
  place that names the hard-question brain (deep.js); T.stream() is the streaming reader it uses.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.talk) return;
  const T = B.talk = {};
  T.MODEL = 'claude-haiku-5-5';                 // Max's main brain (her pick: fast and cheap)
  T.DEEP_MODEL = 'claude-opus-5-6';             // v14.8: hard questions only (docs checked 12/23: same API rules as Opus 5.5)
  T.DEEP_BACKUP = 'claude-opus-5-5';            // used for the day if the account can't use T.DEEP_MODEL (a 400 about it)
  T.URL = 'https://api.anthropic.com/v1/messages';
  T.VERSION = '2026-10-21';

  let ctrl = null;                                  // the answer that is still coming
  T.abort = () => { if (ctrl) { try { ctrl.abort(); } catch (e) { /* ignore */ } ctrl = null; B.log('answer cut off (abort)'); } };
  T.busy = () => !!ctrl;

  // If the API says no to an optional part of my request (a 400), I try once more without it and remember.
  // 0 = tools with eager streaming, 1 = plain tools, 2 = no tools. Kept for the day only, then I try the full way again.
  const savedLevel = B.store.get('talkLevel', null);
  let level = savedLevel && savedLevel.day === B.dayStr(0) ? savedLevel.level : 0;
  T.level = () => level;
  function toolsFor(lv) {
    if (lv >= 2) return null;
    const defs = B.toolDefs();
    if (!defs.length) return null;
    return lv === 0 ? defs.map((d) => Object.assign({ eager_input_streaming: true }, d)) : defs;
  }
  const headers = (key) => ({
    'content-type': 'application/json',
    'x-api-key': key,
    'anthropic-version': T.VERSION,
    'anthropic-dangerous-direct-browser-access': 'true'
  });
  async function readError(res) {
    let data = null;
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    const type = (data && data.error && data.error.type) || '';
    const msg = String((data && data.error && data.error.message) || '');
    return { status: res.status, type: type, msg: msg };
  }
  // Same kinds as the robot page uses, so its "problem lines" still work.
  function kindOf(err) {
    const m = err.msg.toLowerCase();
    if (err.status === 401 || err.type === 'authentication_error') return 'key';
    if (err.status === 402 || err.type === 'billing_error' || /credit|billing|spend/.test(m)) return 'credits';
    if (err.status === 403 || err.status === 404) return 'blocked';
    if (err.status === 429 || err.status === 529 || err.status >= 500) return 'busy';
    return 'other';
  }

  /*
    The main call, a drop-in for the robot page's askClaude():
      T.askClaude(key, messages, onText, {system, maxTokens, onTool})
    Returns {text, stop, content, toolUses} or throws {kind}.
    onTool(toolUse) runs when a whole tool call has arrived (the text before it is already being spoken).
  */
  // Wave 1 (C3): while I am in the daughter's room NOTHING goes to Claude (no picture, no overheard talk, no chat).
  // One central check, so every skill (and every future one) is covered.
  T.blocked = () => (B.state && B.state.has('privateRoom') ? 'private' : '');
  B.claudeBlocked = T.blocked;
  T.askClaude = async (key, messages, onText, opts) => {
    opts = opts || {};
    if (T.blocked()) { B.log('Claude call refused: in her room'); throw { kind: 'private' }; }
    for (let attempt = 0; attempt < 3; attempt++) {
      const tools = opts.noTools ? null : toolsFor(level);
      const body = {
        model: T.MODEL,
        max_tokens: opts.maxTokens || 400,
        stream: true,
        thinking: { type: 'disabled' },        // quick chat: no quiet thinking before the answer
        output_config: { effort: 'low' },
        system: T.kidSafe(opts.system),
        messages: messages
      };
      if (tools) body.tools = tools;
      T.abort();
      const c = ctrl = new AbortController();
      const timer = setTimeout(() => c.abort(), opts.timeoutMs || 20000);
      let res;
      try {
        res = await (T.fetch || window.fetch)(T.URL, { method: 'POST', headers: headers(key), body: JSON.stringify(body), signal: c.signal });
      } catch (e) {
        clearTimeout(timer); if (ctrl === c) ctrl = null;
        throw { kind: c.signal.aborted ? 'aborted' : (navigator.onLine === false ? 'offline' : 'network') };
      }
      if (!res.ok) {
        clearTimeout(timer); if (ctrl === c) ctrl = null;
        const err = await readError(res);
        if (err.status === 400 && tools && level < 2 && /tool|eager|input_schema|strict/i.test(err.msg)) {
          level++; B.store.set('talkLevel', { level: level, day: B.dayStr(0) });
          B.log('the API said no to part of my request (' + err.msg.slice(0, 80) + '); trying the simpler way (level ' + level + ')');
          continue;
        }
        throw { kind: kindOf(err), status: err.status, msg: err.msg };
      }
      try { return await readStream(res, c, onText, opts); }
      finally { clearTimeout(timer); if (ctrl === c) ctrl = null; }
    }
    throw { kind: 'other' };
  };

  // v14.8: the usage numbers of a streamed answer (message_start has the input side, message_delta the output side)
  T.mergeUsage = (into, u) => {
    if (!u || typeof u !== 'object') return into;
    ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens'].forEach((k) => { if (typeof u[k] === 'number') into[k] = u[k]; });
    if (u.cache_creation && typeof u.cache_creation === 'object') into.cache_creation = Object.assign({}, u.cache_creation);
    if (u.server_tool_use && typeof u.server_tool_use === 'object') into.server_tool_use = Object.assign({}, into.server_tool_use || {}, u.server_tool_use);
    if (Array.isArray(u.iterations)) into.iterations = u.iterations.slice();
    return into;
  };
  T.record = (model, usage, kind) => { try { if (B.spend && B.spend.record) B.spend.record(model, usage, kind); } catch (e) { B.log('spend: ' + e.message); } };
  async function readStream(res, c, onText, opts) {
    let text = '', stop = '', failed = '', model = T.MODEL;
    const usage = {};
    const blocks = [];                         // content blocks in order (text / tool_use)
    const toolUses = [];
    const onEvent = (raw) => {
      let data = '';
      raw.split(/\r?\n/).forEach((line) => { if (line.indexOf('data:') === 0) data += line.slice(5).trim(); });
      if (!data) return;
      let ev; try { ev = JSON.parse(data); } catch (e) { return; }
      if (ev.type === 'message_start' && ev.message) { if (ev.message.model) model = ev.message.model; T.mergeUsage(usage, ev.message.usage); }
      else if (ev.type === 'message_delta' && ev.usage) T.mergeUsage(usage, ev.usage);
      if (ev.type === 'content_block_start' && ev.content_block) {
        const cb = ev.content_block;
        blocks[ev.index] = cb.type === 'tool_use' ? { type: 'tool_use', id: cb.id, name: cb.name, json: '' } : { type: cb.type, text: cb.text || '' };
      } else if (ev.type === 'content_block_delta' && ev.delta) {
        const b = blocks[ev.index] || (blocks[ev.index] = { type: 'text', text: '' });
        if (ev.delta.type === 'text_delta' && ev.delta.text) {
          b.text = (b.text || '') + ev.delta.text; text += ev.delta.text;
          if (onText) { try { onText(ev.delta.text); } catch (e) { B.log('speaking problem: ' + e.message); } }
        } else if (ev.delta.type === 'input_json_delta') {
          b.json += ev.delta.partial_json || '';
        }
      } else if (ev.type === 'content_block_stop') {
        const b = blocks[ev.index];
        if (b && b.type === 'tool_use') {
          let input = null;
          try { input = b.json ? JSON.parse(b.json) : {}; } catch (e) { input = null; }   // a cut-off tool call is not run
          b.input = input;
          const tu = { id: b.id, name: b.name, input: input };
          toolUses.push(tu);
          if (input && opts.onTool) { try { opts.onTool(tu); } catch (e) { B.log('tool problem: ' + e.message); } }
        }
      } else if (ev.type === 'message_delta' && ev.delta && ev.delta.stop_reason) {
        stop = ev.delta.stop_reason;
      } else if (ev.type === 'error') {
        const t = (ev.error && ev.error.type) || '';
        failed = /overloaded|rate_limit|api_error|timeout/.test(t) ? 'busy' : 'other';
        B.log('brain stream error: ' + t);
      }
    };
    try {
      if (res.body && res.body.getReader) {
        const reader = res.body.getReader(), dec = new TextDecoder();
        let buf = '', m;
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          buf += dec.decode(part.value, { stream: true });
          while ((m = /\r?\n\r?\n/.exec(buf))) { onEvent(buf.slice(0, m.index)); buf = buf.slice(m.index + m[0].length); }
        }
        buf += dec.decode();
        if (buf.trim()) onEvent(buf);
      } else {
        (await res.text()).split(/\r?\n\r?\n/).forEach(onEvent);
      }
    } catch (e) {
      T.record(model, usage, opts.kind || 'chat');
      if (c.signal.aborted) return { text: text, stop: 'aborted', content: contentOf(blocks), toolUses: [] };
      if (!text) throw { kind: navigator.onLine === false ? 'offline' : 'network' };
      return { text: text, stop: stop || 'cut', content: contentOf(blocks), toolUses: [] };
    }
    T.record(model, usage, opts.kind || 'chat');
    if (!text && !toolUses.length && failed) throw { kind: failed };
    if (!text && !toolUses.length && stop !== 'refusal') throw { kind: 'other' };
    // A tool call cut off by max_tokens is not run (its input would be incomplete).
    const ok = stop === 'max_tokens' ? [] : toolUses.filter((t) => t.input);
    return { text: text, stop: stop, content: contentOf(blocks, ok), toolUses: ok };
  }
  // The assistant turn to keep in the chat history (only complete tool calls).
  function contentOf(blocks, okTools) {
    const keep = okTools ? okTools.map((t) => t.id) : [];
    return blocks.filter(Boolean).map((b) => {
      if (b.type === 'text') return b.text && b.text.trim() ? { type: 'text', text: b.text } : null;
      if (b.type === 'tool_use') return keep.indexOf(b.id) >= 0 ? { type: 'tool_use', id: b.id, name: b.name, input: b.input } : null;
      return null;
    }).filter(Boolean);
  }

  /* ---------- the chat history, with tool calls paired the way the API needs ---------- */
  // Each assistant tool_use must be answered by a tool_result at the start of the next user turn.
  T.history = (maxMessages) => {
    let msgs = [], pending = [];
    const h = {
      messages: () => msgs,
      reset() { msgs = []; pending = []; },
      addUser(text) {
        const content = pending.map((p) => ({ type: 'tool_result', tool_use_id: p.id, content: p.text, is_error: !p.ok || undefined }));
        pending = [];
        if (content.length) { content.push({ type: 'text', text: text }); msgs.push({ role: 'user', content: content }); }
        else msgs.push({ role: 'user', content: text });
        trim();
      },
      addAssistant(result) {
        const content = result.content && result.content.length ? result.content : [{ type: 'text', text: (result.text || '...').trim() || '...' }];
        msgs.push({ role: 'assistant', content: content });
        (result.toolUses || []).forEach((t) => pending.push({ id: t.id, ok: true, text: 'started' }));
      },
      toolResult(id, ok, text) { const p = pending.find((x) => x.id === id); if (p) { p.ok = ok; p.text = String(text || (ok ? 'done' : 'failed')).slice(0, 500); } },
      dropLastUser() { if (msgs.length && msgs[msgs.length - 1].role === 'user') msgs.pop(); }
    };
    // Keep the last N messages, starting with a plain user message (never an orphan tool_result).
    function trim() {
      const max = maxMessages || 12;
      while (msgs.length > max) msgs.shift();
      while (msgs.length && (msgs[0].role !== 'user' || (Array.isArray(msgs[0].content) && msgs[0].content.some((c) => c.type === 'tool_result')))) msgs.shift();
    }
    return h;
  };

  /* ---------- which part of the answer can be spoken now ---------- */
  // first = nothing spoken yet: then a long first sentence is cut at a comma, so I start talking sooner.
  T.splitReady = (buf, first) => {
    const ready = [];
    const re = /[.!?\u0964]+["')\]]*\s+/g;           // \u0964 = the Indian full stop
    let start = 0, m;
    while ((m = re.exec(buf))) {
      const end = m.index + m[0].length;
      if (buf.slice(start, end).trim().length >= 2) { ready.push(buf.slice(start, end)); start = end; }
    }
    if (first && !ready.length) {
      const rest = buf.slice(start);
      const words = rest.trim().split(/\s+/).length;
      const cm = /^(.{12,}?[,;:\u2014])\s+/.exec(rest);
      if (words >= 9 && cm && cm[1].trim().split(/\s+/).length >= 4) { ready.push(cm[0]); start += cm[0].length; }
    }
    return { ready: ready, rest: buf.slice(start) };
  };

  // Wave 1 (rule G5): every Claude request carries the kid-safe line (a few words), whatever skill sends it.
  T.KID_SAFE = 'Kids may be listening or reading: keep everything kid-safe and family-friendly.';
  T.kidSafe = (sys) => { sys = B.named ? B.named(sys || '') : (sys || ''); return /kid-safe|family-friendly/i.test(sys) ? sys : (sys + (sys ? ' ' : '') + T.KID_SAFE); };   // v14.7: Claude hears the name she picked too

  /* ---------- a single short request (vision, quiz, song search, translator) ---------- */
  // v14.7: a person's STOP (a stop word, a tap, a barge-in, another phone) cuts off every request still on its way,
  // so no answer that comes back later starts something again (a recipe, a quiz, a song, a face). Its caller gets
  // { kind: 'stopped' } and stays quiet.
  const onceCtrls = new Set();
  B.on('stop-all', (e) => { if (!B.personStop((e && e.reason) || '')) return; onceCtrls.forEach((c) => { try { c.abort(); } catch (x) { /* ignore */ } }); onceCtrls.clear(); });
  T.stopped = (e) => !!(e && e.kind === 'stopped');
  // ...and while one is on its way I am busy: a tap or a plain "stop" ends it like any other skill
  B.skill({ id: 'claude: a request on its way', busy: () => onceCtrls.size > 0, stop: () => { onceCtrls.forEach((c) => { try { c.abort(); } catch (x) { /* ignore */ } }); onceCtrls.clear(); } });
  // T.once({key, system, content (string or blocks), schema (optional JSON schema), maxTokens, tools}) -> {text, json, stop}
  T.once = async (o) => {
    if (T.blocked()) { B.log('Claude call refused: in her room'); throw { kind: 'private' }; }
    // v14.8: her daily / hourly spending limits (Brain.spend says why, once; the skill then stays quiet)
    if (B.spend && B.spend.gate) { const g = B.spend.gate(o.kind || 'skill'); if (!g.ok) { B.spend.explain(g); throw { kind: 'stopped', why: 'limit' }; } }
    const body = {
      model: T.MODEL, max_tokens: o.maxTokens || 300,
      thinking: { type: 'disabled' }, output_config: { effort: 'low' },
      system: T.kidSafe(o.system),
      messages: [{ role: 'user', content: o.content }]
    };
    if (o.schema) body.output_config.format = { type: 'json_schema', schema: o.schema };
    if (o.tools) body.tools = o.tools;
    const c = new AbortController();
    const timer = setTimeout(() => c.abort(), o.timeoutMs || 25000);
    if (o.signal) o.signal.addEventListener('abort', () => c.abort());
    const mark = B.stopMark ? B.stopMark() : 0;
    onceCtrls.add(c);                                  // v14.7: a person's STOP cuts it off (see below)
    let res;
    try { res = await (T.fetch || window.fetch)(T.URL, { method: 'POST', headers: headers(o.key), body: JSON.stringify(body), signal: c.signal }); }
    catch (e) { clearTimeout(timer); onceCtrls.delete(c); throw { kind: B.stoppedSince && B.stoppedSince(mark) ? 'stopped' : c.signal.aborted ? 'aborted' : (navigator.onLine === false ? 'offline' : 'network') }; }
    clearTimeout(timer); onceCtrls.delete(c);
    if (B.stoppedSince && B.stoppedSince(mark)) throw { kind: 'stopped' };
    if (!res.ok) { const err = await readError(res); throw { kind: kindOf(err), status: err.status, msg: err.msg }; }
    let data; try { data = await res.json(); } catch (e) { throw { kind: 'other' }; }
    T.record(data.model || body.model, data.usage, o.kind || 'skill');   // v14.8: the exact cost of this call
    const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    let json = null;
    if (o.schema) { try { json = JSON.parse(text); } catch (e) { json = null; } }
    return { text: text, json: json, stop: data.stop_reason, content: data.content || [] };
  };

  /* ---------- v14.8: one streamed request with the WHOLE answer kept as it came (deep.js) ---------- */
  // T.stream({ key, body, betas: [...], onText(piece), onBlockStart(block), signal, timeoutMs, idleMs, kind })
  //   -> { text, stop, stopDetails, content, usage, model, fellBack } or throws { kind, status, msg }
  // content = every block exactly as the API sent it (thinking blocks with their signature, text with citations, tool
  // calls, search results, fallback markers), so a caller that keeps history never edits it. Thinking is never spoken.
  // A person's STOP cuts it off at once (like T.once). The first-byte timer and the quiet-gap timer are separate, so a
  // long answer that keeps coming is never cut by a total time limit.
  T.readEvents = async (res, onEvent) => {
    if (res.body && res.body.getReader) {
      const reader = res.body.getReader(), dec = new TextDecoder();
      let buf = '', m;
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        buf += dec.decode(part.value, { stream: true });
        while ((m = /\r?\n\r?\n/.exec(buf))) { onEvent(buf.slice(0, m.index)); buf = buf.slice(m.index + m[0].length); }
      }
      buf += dec.decode();
      if (buf.trim()) onEvent(buf);
    } else {
      (await res.text()).split(/\r?\n\r?\n/).forEach(onEvent);
    }
  };
  // One raw server-sent event into a growing list of blocks (shared by the page's own reader shape).
  T.applyEvent = (st, ev) => {
    if (ev.type === 'message_start' && ev.message) { if (ev.message.model) st.model = ev.message.model; T.mergeUsage(st.usage, ev.message.usage); return 'start'; }
    if (ev.type === 'content_block_start' && ev.content_block) {
      const cb = JSON.parse(JSON.stringify(ev.content_block));
      if (cb.type === 'tool_use' || cb.type === 'server_tool_use') { cb._json = ''; }
      if (cb.type === 'text' && typeof cb.text !== 'string') cb.text = '';
      if (cb.type === 'thinking') { if (typeof cb.thinking !== 'string') cb.thinking = ''; if (typeof cb.signature !== 'string') cb.signature = ''; }
      st.blocks[ev.index] = cb;
      if (cb.type === 'fallback') st.fellBack = (cb.to && cb.to.model) || 'yes';
      return 'block';
    }
    if (ev.type === 'content_block_delta' && ev.delta) {
      const b = st.blocks[ev.index] || (st.blocks[ev.index] = { type: 'text', text: '' });
      const d = ev.delta;
      if (d.type === 'text_delta' && d.text) { b.text = (b.text || '') + d.text; st.text += d.text; return 'text'; }
      if (d.type === 'thinking_delta') { b.thinking = (b.thinking || '') + (d.thinking || ''); return 'thinking'; }
      if (d.type === 'signature_delta') { b.signature = (b.signature || '') + (d.signature || ''); return 'thinking'; }
      if (d.type === 'input_json_delta') { b._json = (b._json || '') + (d.partial_json || ''); return 'json'; }
      if (d.type === 'citations_delta' && d.citation) { (b.citations = b.citations || []).push(d.citation); return 'cite'; }
      return '';
    }
    if (ev.type === 'content_block_stop') {
      const b = st.blocks[ev.index];
      if (b && (b.type === 'tool_use' || b.type === 'server_tool_use')) {
        let input = null;
        if (b._json) { try { input = JSON.parse(b._json); } catch (e) { input = null; } } else input = b.input && typeof b.input === 'object' ? b.input : {};
        b.input = input && typeof input === 'object' && !Array.isArray(input) ? input : null;
        delete b._json;
        return b.type === 'tool_use' ? 'tool' : 'server_tool';
      }
      return 'stop';
    }
    if (ev.type === 'message_delta') { if (ev.delta && ev.delta.stop_reason) st.stop = ev.delta.stop_reason; if (ev.delta && ev.delta.stop_details) st.stopDetails = ev.delta.stop_details; T.mergeUsage(st.usage, ev.usage); return 'delta'; }
    if (ev.type === 'error') { const t = (ev.error && ev.error.type) || ''; st.failed = /overloaded|rate_limit|api_error|timeout/.test(t) ? 'busy' : 'other'; B.log('brain stream error: ' + t); return 'error'; }
    return '';
  };
  T.parseEvent = (raw) => {
    let data = '';
    String(raw).split(/\r?\n/).forEach((line) => { if (line.indexOf('data:') === 0) data += line.slice(5).trim(); });
    if (!data) return null;
    try { return JSON.parse(data); } catch (e) { return null; }
  };
  const streamCtrls = new Set();
  B.on('stop-all', (e) => { if (!B.personStop((e && e.reason) || '')) return; streamCtrls.forEach((c) => { try { c.abort(); } catch (x) { /* ignore */ } }); });
  B.skill({ id: 'claude: a long answer on its way', busy: () => streamCtrls.size > 0, stop: () => { streamCtrls.forEach((c) => { try { c.abort(); } catch (x) { /* ignore */ } }); } });
  T.stream = async (o) => {
    if (T.blocked()) { B.log('Claude call refused: in her room'); throw { kind: 'private' }; }
    const c = new AbortController();
    const mark = B.stopMark ? B.stopMark() : 0;
    if (o.signal) { if (o.signal.aborted) c.abort(); else o.signal.addEventListener('abort', () => c.abort()); }
    streamCtrls.add(c);
    let timer = setTimeout(() => c.abort(), o.timeoutMs || 45000);           // until the first byte
    const kick = () => { clearTimeout(timer); timer = setTimeout(() => c.abort(), o.idleMs || 30000); };   // then: a quiet gap
    const st = { text: '', stop: '', stopDetails: null, blocks: [], usage: {}, model: o.body.model, failed: '', fellBack: '' };
    const h = headers(o.key);
    if (o.betas && o.betas.length) h['anthropic-beta'] = o.betas.join(',');
    const done = () => { clearTimeout(timer); streamCtrls.delete(c); };
    const stopped = () => (B.stoppedSince && B.stoppedSince(mark)) || (o.signal && o.signal.aborted);
    let res;
    try { res = await (T.fetch || window.fetch)(T.URL, { method: 'POST', headers: h, body: JSON.stringify(Object.assign({}, o.body, { stream: true })), signal: c.signal }); }
    catch (e) { done(); throw { kind: stopped() ? 'stopped' : c.signal.aborted ? 'timeout' : (navigator.onLine === false ? 'offline' : 'network'), cors: !c.signal.aborted && navigator.onLine !== false }; }
    if (!res.ok) { done(); const err = await readError(res); throw { kind: stopped() ? 'stopped' : kindOf(err), status: err.status, msg: err.msg }; }
    kick();
    try {
      await T.readEvents(res, (raw) => {
        const ev = T.parseEvent(raw); if (!ev) return;
        kick();
        const what = T.applyEvent(st, ev);
        if (what === 'text' && o.onText) { try { o.onText(ev.delta.text); } catch (e) { B.log('speaking problem: ' + e.message); } }
        if (what === 'block' && o.onBlockStart) { try { o.onBlockStart(st.blocks[ev.index]); } catch (e) { /* ignore */ } }
      });
    } catch (e) {
      done(); T.record(st.model, st.usage, o.kind || 'deep');
      if (stopped()) throw { kind: 'stopped' };
      if (!st.text) throw { kind: c.signal.aborted ? 'timeout' : (navigator.onLine === false ? 'offline' : 'network') };
      return Object.assign(st, { stop: st.stop || 'cut', content: st.blocks.filter(Boolean) });
    }
    done();
    T.record(st.model, st.usage, o.kind || 'deep');
    if (stopped()) throw { kind: 'stopped' };
    if (!st.text && st.failed && st.stop !== 'refusal') throw { kind: st.failed };
    return Object.assign(st, { content: st.blocks.filter(Boolean) });
  };

  // The key, from the robot page's own storage (never shown, never sent anywhere but Claude).
  T.key = () => { try { return localStorage.getItem('lathaRobot.apiKey') || ''; } catch (e) { return ''; } };
})();
