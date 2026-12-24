/*
  Max: SPEND WATCH (v14.8, R4). Max counts what every Claude call costs and TELLS Latha by voice.
  - The exact cost of each call comes from the response's `usage` (input, cache write, cache read, output, web
    searches) and the price list below (claude-api skill + the models page, checked 12/23/2026). Kept on this phone only.
  - An API key can't see the real balance, so she tells me her credits once (by voice or in Settings): the total, or
    each grant with its end date, plus the monthly grant (200 dollars on the 18th unless she says otherwise). I count
    down from there and say "about". Anything else that uses the same account is NOT counted: I tell her that once.
  - Spoken reports, owner only: the first hello of the day, the end of the day ("good night", or after 9 PM, or the
    next morning as "yesterday"), and on request ("how much have we used today?", "how many credits are left?").
  - Limits she decides: answers per day (the page's own setting), dollars per day, and an hourly "too much" check that
    pauses Claude until she says "yes, keep going". "Keep going for today" lifts the daily limits for today.
  - Warnings: under 25 dollars and under 10 dollars left, and 7 days / 1 day before a grant ends. Spoken once each.
  No pop-ups, alerts, notifications or emails: spoken words and a line in Settings only.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.spend) return;
  const S = B.spend = {};

  /* ---------- prices, dollars per million tokens ---------- */
  // cw5 / cw60 = 5-minute / 1-hour cache writes, cr = cache reads. Haiku 5.5 has a second rate card above 100K prompt tokens.
  S.PRICES = {
    'claude-haiku-5-5': { in: 0.10, out: 0.50, cw5: 0.125, cw60: 0.20, cr: 0.01, long: { in: 0.50, out: 2.50, cw5: 0.625, cw60: 1.00, cr: 0.05 } },
    'claude-opus-5-6': { in: 4, out: 20, cw5: 5, cw60: 8, cr: 0.20 },
    'claude-opus-5-5': { in: 4, out: 20, cw5: 5, cw60: 8, cr: 0.20 },
    'claude-opus-5': { in: 5, out: 25, cw5: 6.25, cw60: 10, cr: 0.50 },
    'claude-opus-4-8': { in: 5, out: 25, cw5: 6.25, cw60: 10, cr: 0.50 }
  };
  S.SEARCH_PRICE = 0.01;                          // web search: $10 per 1,000 searches
  const UNKNOWN = { in: 5, out: 25, cw5: 6.25, cw60: 10, cr: 0.50 };   // a model not in the list: priced high, on purpose
  const priceOf = (model, promptTokens) => {
    const p = S.PRICES[String(model || '').replace(/-\d{8}$/, '')] || UNKNOWN;
    return p.long && promptTokens > 100000 ? p.long : p;
  };
  // one usage object (or one fallback iteration) -> dollars
  S.costOf = (model, u) => {
    u = u || {};
    const inT = Number(u.input_tokens) || 0, out = Number(u.output_tokens) || 0, cr = Number(u.cache_read_input_tokens) || 0;
    let cw = Number(u.cache_creation_input_tokens) || 0, cw60 = 0;
    if (u.cache_creation && typeof u.cache_creation === 'object') { cw60 = Number(u.cache_creation.ephemeral_1h_input_tokens) || 0; cw = Math.max(0, (Number(u.cache_creation.ephemeral_5m_input_tokens) || 0) || (cw - cw60)); }
    const p = priceOf(model, inT + cw + cw60 + cr);
    return (inT * p.in + out * p.out + cw * p.cw5 + cw60 * p.cw60 + cr * p.cr) / 1e6;
  };
  S.callCost = (model, usage) => {
    usage = usage || {};
    const searches = Number(usage.server_tool_use && usage.server_tool_use.web_search_requests) || 0;
    let tokens = 0;
    if (Array.isArray(usage.iterations) && usage.iterations.length) usage.iterations.forEach((it) => { tokens += S.costOf(it.model || model, it); });   // a refusal fallback: each attempt at its own model's price
    else tokens = S.costOf(model, usage);
    return { dollars: tokens + searches * S.SEARCH_PRICE, searches: searches };
  };

  /* ---------- the book (this phone only) ---------- */
  const KEY = 'spend';
  const blank = () => ({ days: {}, recent: [], since: B.clock().getTime() });
  let book = B.store.get(KEY, null);
  if (!book || typeof book !== 'object' || !book.days) book = blank();
  const save = () => B.store.set(KEY, book);
  const dayKey = (d) => { d = d || B.clock(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  S.dayKey = dayKey;
  const day = (k) => book.days[k || dayKey()] || (book.days[k || dayKey()] = { cost: 0, calls: 0, answers: 0, deep: 0, deepCost: 0, searches: 0, tokens: { in: 0, cw: 0, cr: 0, out: 0 } });
  function prune() {
    const keep = new Date(B.clock().getTime() - 400 * 86400000);
    Object.keys(book.days).forEach((k) => { if (k < dayKey(keep)) delete book.days[k]; });
    const hourAgo = B.clock().getTime() - 2 * 3600000;
    book.recent = book.recent.filter((r) => r.t >= hourAgo).slice(-500);
  }
  S.last = null;                                    // the last call (tests and the ears log)
  // record(model, usage, kind): kind = chat | deep | search | skill | warm | ...
  S.record = (model, usage, kind) => {
    if (!usage || typeof usage !== 'object') return 0;
    const c = S.callCost(model, usage);
    const d = day();
    d.cost += c.dollars; d.calls += 1; d.searches += c.searches;
    if (kind === 'deep') { d.deep += 1; d.deepCost += c.dollars; }
    d.tokens.in += Number(usage.input_tokens) || 0; d.tokens.cw += Number(usage.cache_creation_input_tokens) || 0;
    d.tokens.cr += Number(usage.cache_read_input_tokens) || 0; d.tokens.out += Number(usage.output_tokens) || 0;
    book.recent.push({ t: B.clock().getTime(), c: c.dollars });
    S.last = { model: model, kind: kind || '', dollars: c.dollars, searches: c.searches, usage: JSON.parse(JSON.stringify(usage)) };
    prune(); save();
    B.log('spend: ' + (kind || 'call') + ' ' + model + ' $' + c.dollars.toFixed(5) + ' (in ' + (usage.input_tokens || 0) + ', cache write ' + (usage.cache_creation_input_tokens || 0) + ', cache read ' + (usage.cache_read_input_tokens || 0) + ', out ' + (usage.output_tokens || 0) + (c.searches ? ', searches ' + c.searches : '') + ')');
    B.emit('spend', S.last);
    return c.dollars;
  };
  S.answer = () => { day().answers += 1; save(); };   // the page calls this once per answer to a person
  S.reset = () => { book = blank(); save(); B.emit('spend', null); };

  /* ---------- sums ---------- */
  const sumDays = (from, to) => { let c = 0, n = 0, deep = 0, deepC = 0, calls = 0, s = 0; Object.keys(book.days).forEach((k) => { if (k >= from && k <= to) { const d = book.days[k]; c += d.cost; n += d.answers; deep += d.deep; deepC += d.deepCost; calls += d.calls; s += d.searches; } }); return { cost: c, answers: n, deep: deep, deepCost: deepC, calls: calls, searches: s }; };
  S.today = () => sumDays(dayKey(), dayKey());
  S.yesterday = () => { const y = dayKey(new Date(B.clock().getTime() - 86400000)); return sumDays(y, y); };
  S.week = () => sumDays(dayKey(new Date(B.clock().getTime() - 6 * 86400000)), dayKey());
  S.month = () => { const n = B.clock(); return sumDays(dayKey(new Date(n.getFullYear(), n.getMonth(), 1)), dayKey()); };
  S.lastHour = () => { const t = B.clock().getTime() - 3600000; return book.recent.filter((r) => r.t >= t).reduce((m, r) => m + r.c, 0); };
  S.total = () => sumDays('0000', '9999');
  // what was spent since a moment: exact for the last 2 hours (each call is kept that long), else whole days after it
  // plus a fair share of its own day
  S.sinceTime = (ms, inclusive) => {
    if (B.clock().getTime() - ms <= 2 * 3600000) return book.recent.filter((r) => (inclusive ? r.t >= ms : r.t > ms)).reduce((m, r) => m + r.c, 0);
    const k = dayKey(new Date(ms)); let c = 0;
    Object.keys(book.days).forEach((d) => { if (d > k) c += book.days[d].cost; });
    return c + partOfDay(k, ms);
  };
  function partOfDay(k, ms) {
    const d = book.days[k]; if (!d) return 0;
    const start = new Date(ms); const dayStart = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
    const end = Math.min(B.clock().getTime(), dayStart + 86400000);
    return end > ms ? d.cost * (end - ms) / Math.max(1, end - dayStart) : 0;
  }
  // spending pace: dollars per day over the last 7 days (or the days counted so far)
  S.pace = () => {
    const now = B.clock().getTime(), from = Math.max(now - 7 * 86400000, book.since || now);
    const daysN = Math.max(1, (now - from) / 86400000);
    return S.sinceTime(from, true) / daysN;
  };

  /* ---------- her credits (she tells me; I count down) ---------- */
  // credits = { at: ms, grants: [{ left, of, ends: ms }], monthly: { amount, day } }
  const credits = () => B.store.get('credits', null);
  S.credits = credits;
  S.monthlyAmount = () => Number(B.setting('creditMonthly', 200)) || 0;
  S.grantDay = () => B.clamp(Math.round(Number(B.setting('creditDay', 18)) || 18), 1, 28);
  S.setCredits = (grants, opts) => {
    opts = opts || {};
    const list = (grants || []).filter((g) => g && Number(g.left) >= 0).map((g) => ({ left: Math.round(Number(g.left) * 100) / 100, of: Number(g.of) || Number(g.left), ends: g.ends ? Number(g.ends) : 0, expected: !!g.expected }));
    B.store.set('credits', { at: B.clock().getTime(), grants: list });
    const flags = B.store.get('spendSaid', {}) || {};
    ['low25', 'low10'].forEach((k) => { delete flags[k]; });
    if (!opts.keepNotice) delete flags.notice;
    B.store.set('spendSaid', flags);
    B.emit('spend', null);
  };
  // the next monthly grant from now (her plan: the same amount on the same day each month)
  S.nextGrant = (from) => {
    const n = from || B.clock(), d = S.grantDay();
    let g = new Date(n.getFullYear(), n.getMonth(), d, 0, 0, 0);
    if (g <= n) g = new Date(n.getFullYear(), n.getMonth() + 1, d, 0, 0, 0);
    return { at: g.getTime(), amount: S.monthlyAmount() };
  };
  // Every grant, with an ESTIMATE of what is left now. I don't know which grant Anthropic uses first, so for the
  // estimate the spending comes out of the one that ends first (I only say "about", and I ask her to check after an end).
  S.grants = () => {
    const c = credits(); if (!c) return [];
    const now = B.clock().getTime();
    let list = c.grants.map((g) => Object.assign({}, g));
    // monthly grants that came since she told me (likely the same each month): counted as "expected"
    if (S.monthlyAmount() > 0) {
      let g = S.nextGrant(new Date(c.at));
      while (g.at <= now) { list.push({ left: g.amount, of: g.amount, ends: g.at + 30 * 86400000, expected: true, came: g.at }); g = S.nextGrant(new Date(g.at + 1000)); }
    }
    list.sort((a, b) => (a.ends || 9e15) - (b.ends || 9e15));
    // spend since she told me, taken from the grants in end order, skipping those already ended at that time.
    // v14.8b (N1, QA): the time is cut at every grant's end and arrival, and each piece's spending comes only off the
    // grants open during that piece (before, money spent after a grant ended still came off the ended grant)
    const cuts = [c.at, now];
    list.forEach((g) => [g.came, g.ends].forEach((t) => { if (t && t > c.at && t < now) cuts.push(t); }));
    const ts = now > c.at ? Array.from(new Set(cuts)).sort((a, b) => a - b) : [];   // (a clock before she told me: nothing spent yet)
    for (let i = 0; i + 1 < ts.length; i++) {
      const from = ts[i], to = ts[i + 1];
      let spent = Math.max(0, S.sinceTime(from) - (to >= now ? 0 : S.sinceTime(to)));
      for (const g of list) {
        if (spent <= 0) break;
        if ((g.came && g.came > from) || (g.ends && g.ends < to)) continue;   // not open during this piece
        const take = Math.min(g.left, spent); g.left = Math.round((g.left - take) * 100) / 100; spent -= take;
      }
    }
    return list.map((g) => Object.assign(g, { over: !!(g.ends && g.ends <= now) }));
  };
  S.left = () => { const c = credits(); if (!c) return null; return Math.max(0, S.grants().filter((g) => !g.over).reduce((m, g) => m + g.left, 0)); };

  /* ---------- the words ---------- */
  const money = (v) => { v = Math.max(0, Number(v) || 0); if (v < 0.995) { const c = Math.round(v * 100); return c <= 0 ? 'less than a cent' : c === 1 ? '1 cent' : c + ' cents'; } return '$' + (v >= 100 ? Math.round(v) : (Math.round(v * 100) / 100).toFixed(2).replace(/\.00$/, '')); };
  S.money = money;
  const dateWords = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  S.dateWords = dateWords;
  S.leftLine = () => {
    const left = S.left();
    if (left == null) return '';
    const live = S.grants().filter((g) => !g.over && g.left > 0.005);
    let s = 'You have about ' + money(left) + ' of API credits left.';
    if (live.length >= 2) {
      const first = live[0];
      s += ' ' + money(first.left) + ' of it ends on ' + dateWords(first.ends) + (live.length === 2 ? ', and the rest on ' + dateWords(live[1].ends) + '.' : ', and the rest later.');
    } else if (live.length === 1 && live[0].ends) s += ' It ends on ' + dateWords(live[0].ends) + '.';
    if (S.monthlyAmount() > 0) s += ' Your next ' + money(S.monthlyAmount()) + ' comes on ' + dateWords(S.nextGrant().at) + '.';
    return s;
  };
  S.helloLine = () => S.dueLine('hello', true);    // the page's first hello of the day (her face must be there)
  S.nightLine = () => S.dueLine('night');           // "good night, Max" (her words already passed the owner gate)
  S.lastLine = () => {
    const left = S.left(); if (left == null) return '';
    const pace = S.pace(), next = S.nextGrant(), days = Math.max(0, (next.at - B.clock().getTime()) / 86400000);
    const use = pace * days;
    if (pace <= 0.0005) return 'We have hardly used any so far, so you are fine.';
    if (use <= left) return 'At this pace you will use about ' + money(use) + ' before ' + dateWords(next.at) + ', so you are fine.';
    const runOut = B.clock().getTime() + (left / pace) * 86400000;
    return 'At this pace the credits would run out around ' + dateWords(runOut) + ', before your next credits on ' + dateWords(next.at) + '.';
  };
  const usedLine = (label, v) => label + ' we used about ' + money(v.cost) + (v.answers ? ' for ' + v.answers + (v.answers === 1 ? ' answer' : ' answers') : '') + '.';
  S.reportLine = (span, details) => {
    const v = span === 'hour' ? { cost: S.lastHour(), answers: 0 } : span === 'week' ? S.week() : span === 'month' ? S.month() : span === 'total' ? S.total() : span === 'yesterday' ? S.yesterday() : S.today();
    const label = { hour: 'In the last hour', week: 'This week', month: 'This month', total: 'So far', yesterday: 'Yesterday', today: 'Today' }[span] || 'Today';
    let s = usedLine(label, v);
    if (details && v.deep) s += ' That includes ' + v.deep + (v.deep === 1 ? ' hard question' : ' hard questions') + ' (big brain) for about ' + money(v.deepCost) + '.';
    if (details && v.searches) s += ' And ' + v.searches + (v.searches === 1 ? ' web search.' : ' web searches.');
    if (details && v.answers) s += ' That is about ' + money(v.cost / v.answers) + ' per answer.';
    return s;
  };
  S.missingLine = () => "I don't know how much API credit you have yet. Tell me, for example: Max, my credits are 242 dollars and they end on January 17.";
  S.noticeLine = () => 'One thing to know: I only count what I use myself. Anything else that uses the same account is not counted, so please look at the Billing page about once a month and tell me the real number, like: Max, my credits are now 231 dollars.';

  /* ---------- limits ---------- */
  S.dayLimit = () => Math.max(0, Number(B.setting('spendDayLimit', 2)) || 0);        // dollars a day (0 = no limit)
  S.hourLimit = () => Math.max(0, Number(B.setting('spendHourLimit', 0.5)) || 0);    // dollars in 60 minutes (0 = no check)
  const lifted = () => B.store.get('spendLift', '') === dayKey();
  S.liftToday = () => { B.store.set('spendLift', dayKey()); asking = false; };   // the hourly check still asks (her rule)
  S.lifted = lifted;
  let hourOkUntil = 0, asking = false;
  S.hourOk = () => { hourOkUntil = B.now() + 3600000; asking = false; };
  S.asking = () => asking;
  // gate(kind) -> {ok} or {ok:false, why, line}. Every Claude call that answers a person asks first.
  S.gate = (kind) => {
    if (kind === 'warm') return { ok: true };
    const t = S.today();
    if (S.dayLimit() > 0 && t.cost >= S.dayLimit() && !lifted()) return { ok: false, why: 'day', line: "We've reached today's spending limit of " + money(S.dayLimit()) + ". I'll answer again tomorrow. Quick things like the time and STOP still work. Latha can say: Max, keep going for today." };
    if (S.hourLimit() > 0 && B.now() > hourOkUntil && S.lastHour() >= S.hourLimit()) { asking = true; return { ok: false, why: 'hour', line: (S.guestsNear() ? "I've answered a lot in the last hour." : "We've used " + money(S.lastHour()) + ' in the last hour. That is a lot.') + ' Should I keep going? Latha can say: yes, keep going.' }; }   // v14.8b (N2): no amount when guests may hear it
    return { ok: true };
  };
  // the answer-count limit (the page owns that number; this only words it)
  S.countLine = (n) => "We've reached today's limit of " + n + ' answers. I will answer again tomorrow. Quick things like the time and STOP still work. Latha can say: Max, keep going for today.';
  let explainedAt = -1e9;
  S.explain = (g) => { if (!g || g.ok) return; if (B.now() - explainedAt < 20000) return; explainedAt = B.now(); B.say(g.line); };

  /* ---------- owner only: money talk is for Latha ---------- */
  // sure = only when I KNOW it is her (her face just now): for lines I start myself (a hello, a quiet moment)
  S.ownerHere = (sure) => {
    const O = B.owner;
    if (O && O.present && O.present(false)) return true;
    if (sure) return false;
    if (!O || !O.enabled || !O.enabled()) return true;
    return !(O.setUp && O.setUp());                // she asked: the owner gate already let her words in
  };
  const ownerOnly = () => (S.ownerHere() ? null : B.say("That's for " + ((B.owner && B.owner.name && B.owner.name()) || 'Latha') + ' only.'));
  // v14.8b (N2, QA): guests may hear me: someone else in front of me, friends mode, a friend's few minutes or party mode.
  // Then the money lines I start myself wait until she is alone, and the hourly check says no amount.
  S.guestsNear = () => {
    const O = B.owner;
    return !!((O && O.othersHere && O.othersHere()) || (O && O.mode && O.mode() === 'friends') || (O && O.friendWindow && O.friendWindow()) || (B.modes && B.modes.mode && B.modes.mode() === 'party'));
  };

  /* ---------- reports that come by themselves (spoken once each) ---------- */
  const said = () => B.store.get('spendSaid', {}) || {};
  const mark = (k) => { const f = said(); f[k] = dayKey(); B.store.set('spendSaid', f); };
  const saidToday = (k) => said()[k] === dayKey();
  const saidEver = (k) => !!said()[k];
  // The most important owner line that is due now ('' if none). Marks it as said.
  S.reportsOn = () => B.setting('spendReports', true) !== false;   // (the older PC test pages turn these off)
  S.dueLine = (where, sure) => {
    if (!S.ownerHere(sure) || !S.reportsOn()) return '';
    if (sure && S.guestsNear()) return '';           // v14.8b (N2): a line I start myself waits until she is alone (nothing is marked as said)
    const h = B.clock().getHours(), c = credits();
    const parts = [];
    if (!c) { if (where === 'hello' && !saidToday('ask')) { mark('ask'); return S.missingLine(); } return ''; }   // I ask once a day, at her hello
    if (c && !saidEver('notice')) { mark('notice'); parts.push(S.noticeLine()); }
    // grants ending in 7 days / tomorrow
    if (c) {
      const now = B.clock().getTime(), pace = S.pace();
      S.grants().filter((g) => !g.over && g.ends && g.left > 0.5).forEach((g) => {
        const days = (g.ends - now) / 86400000, id = 'end' + g.ends;
        const unused = Math.max(0, g.left - pace * Math.max(0, days));
        if (days <= 1.2 && !saidEver(id + 'd1')) { mark(id + 'd1'); mark(id + 'd7'); parts.push('Heads up: the ' + money(g.of) + ' of credits that ends ' + (days < 0.6 ? 'today' : 'tomorrow') + ' still has about ' + money(g.left) + '. At this pace about ' + money(unused) + ' of it may go unused.'); }
        else if (days <= 7 && !saidEver(id + 'd7')) { mark(id + 'd7'); parts.push('Heads up: the ' + money(g.of) + ' of credits that ends on ' + dateWords(g.ends) + ' still has about ' + money(g.left) + '. At this pace about ' + money(unused) + ' of it may go unused.'); }
      });
      const left = S.left();
      if (left != null && left < 10 && !saidEver('low10')) { mark('low10'); mark('low25'); parts.push('Careful: only about ' + money(left) + ' of API credits are left.'); }
      else if (left != null && left < 25 && !saidEver('low25')) { mark('low25'); parts.push('Just so you know: about ' + money(left) + ' of API credits are left.'); }
    }
    if (where === 'hello' && !saidToday('hello')) {
      mark('hello');
      const y = S.yesterday();
      const pre = y.calls && said().night !== dayKey(new Date(B.clock().getTime() - 86400000)) ? usedLine('Yesterday', y) + ' ' : '';
      if (c) parts.unshift(pre + S.leftLine() + ' ' + S.lastLine());
      else if (pre) parts.unshift(pre.trim());
    }
    if (where === 'night' || (where === 'tick' && h >= 21)) {
      if (!saidToday('night') && S.today().calls) { mark('night'); parts.push(S.reportLine('today') + (c ? ' ' + S.leftLine() : '')); }
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  };
  // a quiet moment with Latha in front of me: say what is due (never while busy, talking or asleep)
  S.tick = () => {
    const st = B.hostState();
    if (!st || st.mode !== 'awake' || st.speaking || st.listening || st.thinking || st.settingsOpen || (B.busy && B.busy())) return '';
    if (B.state.has('privateRoom') || (B.quiet && B.quiet.nightOn && B.quiet.nightOn())) return '';
    const O = B.owner;
    if (!(O && O.present && O.present(false)) || !credits()) return '';   // only when I KNOW it is her (and she told me her credits)
    const line = S.dueLine(saidToday('hello') ? 'tick' : 'hello', true);
    if (line) B.say(line);
    return line;
  };
  setInterval(() => { try { S.tick(); } catch (e) { /* ignore */ } }, 15000);

  /* ---------- what she says ---------- */
  const NUM = (s) => { const q = B.quick && B.quick.wordsToNumbers ? B.quick.wordsToNumbers(s) : s; return q; };
  const parseMoney = (s) => { const m = /\$?\s*(\d+(?:\.\d+)?)\s*(dollars?|bucks|cents?)?/.exec(s); if (!m) return null; let v = Number(m[1]); if (/^cent/.test(m[2] || '')) v = v / 100; return v; };
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  S.parseDate = (s) => {
    const m = new RegExp('(' + MONTHS.join('|') + ')\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,?\\s*(\\d{4}))?(?:\\s+(?:at\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?)?').exec(s);
    if (!m) return 0;
    const now = B.clock();
    let y = m[3] ? Number(m[3]) : now.getFullYear(), hr = m[4] ? Number(m[4]) % 12 + (m[6] === 'pm' ? 12 : 0) : 23, mi = m[5] ? Number(m[5]) : (m[4] ? 0 : 59);
    let d = new Date(y, MONTHS.indexOf(m[1]), Number(m[2]), hr, mi);
    if (!m[3] && d.getTime() < now.getTime() - 86400000) d = new Date(y + 1, MONTHS.indexOf(m[1]), Number(m[2]), hr, mi);
    return d.getTime();
  };
  // "my API credits are 242 dollars and they end on January 17", "100 dollars ends on January 4 and 142 dollars ends on January 17"
  S.parseCredits = (text) => {
    const n = NUM(B.norm(String(text).replace(/\$(\d)/g, '$1 dollars ').replace(/(\d),(\d)/g, '$1$2').replace(/(\d)\.(\d)/g, '$1POINT$2'))).replace(/point/g, '.');
    if (!/\b(?:credit|credits|balance|api)\b/.test(n) || !/\d/.test(n)) return null;
    const out = [];
    const re = /(\d+(?:\.\d+)?)\s*(?:dollars?|bucks)?(?:[^\d]{0,40}?\b(?:end|ends|ending|expire|expires|expiring|until|till|good until|lasts until)\b(?:\s+on)?\s+((?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:\s*\d{4})?(?:\s+(?:at\s+)?\d{1,2}(?:\s*\d{2})?\s*(?:am|pm)?)?))?/g;
    let m;
    while ((m = re.exec(n))) { const v = Number(m[1]); if (!(v > 0) || v > 100000) continue; if (m[2] == null && out.length && /\b(?:and|the rest)\b/.test(n.slice(m.index - 8, m.index))) { /* a second amount */ } out.push({ left: v, ends: m[2] ? S.parseDate(m[2].replace(/(\d{1,2})\s+(\d{2})\s*(am|pm)/, '$1:$2 $3')) : 0 }); if (out.length >= 4) break; }
    if (!out.length) return null;
    // "... and they end on January 17": one end date for a single total
    const tail = /\b(?:end|ends|expire|expires)\b(?:\s+on)?\s+((?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2})/.exec(n);
    if (out.length === 1 && !out[0].ends && tail) out[0].ends = S.parseDate(tail[1]);
    return out;
  };
  const span = (n) => (/\bhour\b/.test(n) ? 'hour' : /\bweek\b/.test(n) ? 'week' : /\bmonth\b/.test(n) ? 'month' : /\byesterday\b/.test(n) ? 'yesterday' : /\b(?:so far|in total|altogether|all together|overall|till now|until now)\b/.test(n) ? 'total' : 'today');
  const MONEYW = /\b(?:spend|spent|spending|cost|costs|costing|credit|credits|money|dollars|bill|budget|api)\b/;
  B.intent({
    name: 'spend: set credits', priority: 46,
    match: (n, raw) => (/^(?:my |our |the )?(?:api )?(?:credits?|balance)\b|\b(?:i have|we have|there is|there are)\b.*\bcredits?\b|\bcredits? (?:are|is) now\b/.test(n) && !/\?|^(?:how|what|when|do|does|is|are)\b/.test(n) ? (S.parseCredits(raw || n) ? { list: S.parseCredits(raw || n) } : null) : null),
    run: (a) => {
      if (ownerOnly()) return undefined;
      const before = credits();
      // one total with no date: keep her grants' end dates, just correct the total (count it out of the first grants)
      let list = a.list;
      if (list.length === 1 && !list[0].ends && before && before.grants.length) {
        const g = S.grants().filter((x) => !x.over && !x.expected);
        let rest = list[0].left; const total = g.reduce((m, x) => m + x.left, 0);
        list = g.slice().reverse().map((x) => { const keep = Math.min(x.left * (rest / Math.max(0.01, total)), rest); return { left: keep, of: x.of, ends: x.ends }; }).reverse();
        if (!list.length) list = a.list;
      }
      S.setCredits(list, { keepNotice: !!before });
      const line = 'Got it. ' + S.leftLine() + (before ? '' : ' ' + S.noticeLine());
      if (!before) mark('notice');
      return B.say(line);
    }
  });
  B.intent({
    name: 'spend: monthly', priority: 46,
    match: (n) => { const m = /\b(?:monthly|every month|each month)\b.*?(\d+(?:\.\d+)?)\s*(?:dollars?)?.*?\b(?:on|comes on)\s+the\s+(\d{1,2})(?:st|nd|rd|th)?\b/.exec(NUM(n)); return m && /\bcredits?\b/.test(n) ? { amount: Number(m[1]), day: Number(m[2]) } : null; },
    run: (a) => { if (ownerOnly()) return undefined; B.setSetting('creditMonthly', a.amount); B.setSetting('creditDay', B.clamp(a.day, 1, 28)); return B.say('Okay. ' + money(a.amount) + ' of new credits on the ' + a.day + 'th of each month. The next one comes on ' + dateWords(S.nextGrant().at) + '.'); }
  });
  B.intent({
    name: 'spend: how much used', priority: 46,
    match: (n) => (/^(?:hey |ok |okay )?(?:how much|what) (?:have|did|do) (?:we|you|i)\b.*\b(?:use|used|spend|spent|cost)\b|^how much (?:money|credit|credits|have we spent|have you spent|did we spend|did you spend|did you use)\b|^(?:give me |tell me )?(?:the |my )?(?:spending|spend|cost|money)(?: report| details)?$|\bhow much (?:is|was) (?:today|this week|this month)\b|\bspending (?:details|report)\b/.test(n) && (MONEYW.test(n) || /\b(?:used|use)\b/.test(n)) && !/\btime\b/.test(n) ? { span: span(n), details: /\bdetails?\b|\bbreak ?down\b|\bbig brain\b|\bhard questions?\b/.test(n) } : null),
    run: (a) => (ownerOnly() || B.say(S.reportLine(a.span, a.details) + (a.span === 'today' || a.span === 'total' ? (S.left() != null ? ' ' + S.leftLine() : ' ' + S.missingLine()) : '')))
  });
  B.intent({
    name: 'spend: left', priority: 46,
    match: (n) => (/\bhow (?:much|many) (?:api )?(?:credits?|money|credit)\b.*\b(?:left|remaining|have|got)\b|\b(?:credits?|balance) (?:left|remaining)\b|^(?:whats|what is) (?:my|our|the) (?:api )?(?:balance|credits?)$/.test(n) ? true : null),
    run: () => (ownerOnly() || B.say(S.left() == null ? S.missingLine() : S.leftLine() + ' ' + S.lastLine()))
  });
  B.intent({
    name: 'spend: last', priority: 46,
    match: (n) => (/\bhow long (?:will|would|do|does|can) (?:the |my |our )?(?:credits?|money|it|they|that) last\b|\bwhen (?:will|do|does) (?:the |my |our )?(?:credits?|money) (?:run out|end|expire)\b|\bwhen do (?:they|the credits) (?:end|expire)\b|\bwhen (?:is|are) (?:my |the )?(?:next )?(?:credits?|grant)\b/.test(n) ? true : null),
    run: () => (ownerOnly() || B.say(S.left() == null ? S.missingLine() : S.leftLine() + ' ' + S.lastLine()))
  });
  B.intent({
    name: 'spend: hard questions', priority: 46,
    match: (n) => (/\bhow many (?:hard|big brain|deep|difficult) questions?\b|\bhow many times (?:did you|have you) (?:use|used) (?:your |the )?big brain\b/.test(n) ? true : null),
    run: () => { if (ownerOnly()) return undefined; const t = S.today(); return B.say(t.deep ? 'Today I used my big brain for ' + t.deep + (t.deep === 1 ? ' hard question' : ' hard questions') + ', for about ' + money(t.deepCost) + '.' : "I haven't needed my big brain today."); }
  });
  // limits by voice (owner only)
  B.intent({
    name: 'spend: set limit', priority: 46,
    match: (n) => {
      const q = NUM(n);
      let m = /\blimit (?:yourself |you )?to (\d+) (?:answers|questions)(?: a| per| each)? day\b/.exec(q); if (m) return { kind: 'answers', v: Number(m[1]) };
      m = /\b(?:set |make )?(?:a |the )?daily (?:spending )?limit (?:of |to |at )?(\d+(?:\.\d+)?) ?(dollars?|cents?)?\b|\b(?:limit|spend) (?:yourself )?(?:to )?(?:no more than )?(\d+(?:\.\d+)?) ?(dollars?|cents?) (?:a|per|each) day\b/.exec(q); if (m) { const v = Number(m[1] || m[3]), u = m[2] || m[4] || 'dollars'; return { kind: 'day', v: /^cent/.test(u) ? v / 100 : v }; }
      m = /\bwarn me if (?:we|you) (?:use|spend) more than (\d+(?:\.\d+)?) ?(dollars?|cents?) (?:in|per|an|a) ?(?:an |one |a )?hour\b/.exec(q); if (m) return { kind: 'hour', v: /^cent/.test(m[2]) ? Number(m[1]) / 100 : Number(m[1]) };
      return null;
    },
    run: (a) => {
      if (ownerOnly()) return undefined;
      if (a.kind === 'answers') { const n = B.clamp(Math.round(a.v), 1, 500); if (B.host.setDaily) B.host.setDaily(n); B.setSetting('spendDayAnswers', n); return B.say('Okay. At most ' + n + ' answers a day.'); }
      if (a.kind === 'day') { B.setSetting('spendDayLimit', Math.max(0, a.v)); return B.say('Okay. A daily limit of ' + money(a.v) + '.'); }
      B.setSetting('spendHourLimit', Math.max(0, a.v)); return B.say('Okay. I will check with you if we use more than ' + money(a.v) + ' in an hour.');
    }
  });
  B.intent({
    name: 'spend: keep going', priority: 47,
    match: (n) => (/^(?:yes |yeah |ok |okay )?(?:please )?(?:keep going|go on|continue|carry on)(?: (?:for )?today| please)*$/.test(n) && (asking || /today/.test(n) || S.gate('chat').ok === false || (B.host.dailyUsedUp && B.host.dailyUsedUp())) ? { today: /today/.test(n) } : null),
    run: (a) => {
      if (ownerOnly()) return undefined;
      if (a.today || !asking) { S.liftToday(); if (B.host.liftDaily) B.host.liftDaily(); return B.say('Okay, no limit for the rest of today.'); }
      S.hourOk(); return B.say('Okay, I will keep going.');
    }
  });

  /* ---------- Settings: "My spending" ---------- */
  if (B.settingsSection) B.settingsSection('My spending', (box) => {
    const ui = B.ui;
    const lock = B.owner && B.owner.settingsLocked && B.owner.settingsLocked();
    if (lock && B.owner.lockedView) { B.owner.lockedView(box, 'My spending', () => B.renderSettings && B.renderSettings(box.parentNode)); return; }
    const t = S.today(), w = S.week(), mo = S.month();
    const fmt = (v) => '$' + v.toFixed(v < 1 ? 3 : 2);
    box.appendChild(ui.hint('Today ' + fmt(t.cost) + ' (' + t.answers + ' answers' + (t.deep ? ', ' + t.deep + ' hard' : '') + ') · this week ' + fmt(w.cost) + ' · this month ' + fmt(mo.cost) + '.'));
    box.appendChild(ui.hint('Average per answer this month: ' + (mo.answers ? '$' + (mo.cost / mo.answers).toFixed(4) : 'none yet') + '. Last hour: ' + fmt(S.lastHour()) + '.'));
    const left = S.left();
    const leftHint = ui.hint(left == null ? 'Tell me your credits below (or say "Max, my credits are 242 dollars").' : 'About $' + left.toFixed(2) + ' left. ' + S.lastLine());
    leftHint.style.minHeight = '4.2em';             // v14.8b: "Saved" is shorter than the first line: the buttons below never move
    box.appendChild(leftHint);
    // her grants: amount left + end date (one row each)
    const c = credits();
    const rows = ui.el('div');
    const addRow = (g) => {
      const amt = ui.el('input', { type: 'number', step: '0.01', min: '0', placeholder: 'Dollars left' }); amt.value = g && g.left != null ? g.left : '';
      const end = ui.el('input', { type: 'datetime-local' });
      if (g && g.ends) { const d = new Date(g.ends - new Date(g.ends).getTimezoneOffset() * 60000); end.value = d.toISOString().slice(0, 16); }
      rows.appendChild(ui.el('div', { cls: 'row spend-grant' }, [amt, ' ends ', end]));
    };
    (c && c.grants.length ? c.grants : [null]).forEach(addRow);
    box.appendChild(ui.el('label', { text: 'My credits now (each grant and when it ends):' }));
    box.appendChild(rows);
    box.appendChild(ui.row([ui.button('Add another grant', () => addRow(null)), ui.button('Save my credits', () => {
      const list = [];
      rows.querySelectorAll('.spend-grant').forEach((r) => { const ins = r.querySelectorAll('input'); const v = Number(ins[0].value); if (ins[0].value !== '' && v >= 0) list.push({ left: v, ends: ins[1].value ? new Date(ins[1].value).getTime() : 0 }); });
      if (!list.length) return;
      S.setCredits(list); leftHint.textContent = 'Saved. About $' + (S.left() || 0).toFixed(2) + ' left.';
    }, true)]));
    const num = (label, name, def, step) => { const i = ui.el('input', { type: 'number', step: step || '1', min: '0' }); i.value = B.setting(name, def); i.addEventListener('change', () => { const v = Number(i.value); if (v >= 0) B.setSetting(name, v); }); return ui.el('div', {}, [ui.el('label', { text: label }), i]); };
    box.appendChild(num('New credits each month (dollars)', 'creditMonthly', 200, '1'));
    box.appendChild(num('They come on this day of the month', 'creditDay', 18, '1'));
    box.appendChild(num('Daily limit in dollars (0 = none)', 'spendDayLimit', 2, '0.25'));
    box.appendChild(num('Check with me if an hour costs more than (dollars, 0 = never)', 'spendHourLimit', 0.5, '0.05'));
    box.appendChild(ui.hint('The answers-per-day limit is "Most answers per day" above. Only what I use is counted: check the Billing page about once a month and tell me the real number.'));
    box.appendChild(ui.confirmButton('Reset the spending counter', 'Tap again to reset the counter', () => { S.reset(); leftHint.textContent = 'Counter reset.'; }));
  }, 31);
})();
