/*
  Max: PLAYFEAST HOST (v14.9, Feature 1). "Max, host Playfeast": I am the announcer of a Playfeast party game on the TV
  (Quiz Night first): I read each question aloud, count "three, two, one" with the TV's reveal drumroll, cheer the right
  answers and announce the winner, in my own voice, with my own pre-written lines (NO Claude call, ever).

  THE LINK (the safest, simplest one): I only LISTEN to the party's own Playfeast room.
  - I join the party's private relay room (wss://playfeast.pages.dev/ws, the same room the guests' phones use) as a
    LISTENER: I subscribe to ONE topic, potluckquiz-l84/v1/pf-<ROOM>/max/<KEY>, and send nothing else but a keep-alive
    "ping". This file has no way to publish: the link object has no send-a-message function at all.
  - The relay enforces it too (Playfeast staging patch): a listener may only subscribe to that topic; anything else
    it sends is dropped. The TV knows I am there because the RELAY counts its listeners (I send nothing for that).
  - The code: the TV shows "BCDF-HKMQ" under its 🤖 Max button = the party code (4 letters) + a 4-letter key. Hers only
    to start (the owner gate's ADMIN class: her face, her voice when I lie flat on the car, or her phrase): she types it
    on my "Link me to the TV" screen (or in Settings), says the 8 letters (I repeat them, she says yes), or scans the
    TV's QR where this browser can read QR codes.
  - Kid-safe: every word from the TV is cleaned (no tags, no links, length caps, types checked) and checked for rude
    words before I say it; a piece that fails is not read ("Read it on the TV!"). Players' names are said only if her
    switch "Say the players' names" is on (OFF by default: Playfeast's own rule, a robot voice never says guests' names).
  - STOP, "Max, be quiet", a tap (anyone): I stop talking at once, stay QUIET and LEAVE the TV's room, so the TV's own host
    voice comes back at once (QA-149 SHOULD FIX 5). "Max, keep hosting" (hers): back in the room, talking again. "Max, stop
    hosting" (anyone) unlinks. Nothing starts again by itself. (On New Year's Eve from 11:58 PM to 12:01 AM a quiet Max
    goes back in, still quiet, only to hear whether the TV counts down, so brain/midnight.js never counts over the TV.)
  - Busy only while a round is being hosted (a game in progress, or a line being said; QA-149 SHOULD FIX 3): between
    games the door greetings by name, the fun-pack callbacks and her daughter's helper visits go on as usual.
  - I never say the Max code out loud and never show its key on my face screen (QA-149 SHOULD FIX 1): the key is what
    keeps guests' phones off my topic. Only Settings (behind the owner lock) show it.
  - Quiet in her daughter's room, while Settings are open, while another skill talks (an errand, a mingle chat, a
    story...), while the TV host is on her mic (the TV's pause), and while my midnight countdown runs.
  - The link drops: one line, I keep trying (0.8 s up to 8 s; at once when my page wakes), one line when I'm back, and I
    catch up without replaying old questions. 10 minutes without hearing the TV, in every case (the room can't be
    reached, a wrong code, "Max hosts" off on the TV, or a TV that went quiet; QA-149 SHOULD FIX 4): I stop hosting and
    tell her once, in plain words.
  - The TV's New Year countdown messages go to brain/midnight.js (Feature 2).
  Lines with ids (line-<id>.mp3 = her own recording): pfhost-*.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.pfhost) return;
  const PH = B.pfhost = {};

  /* ---------- settings and constants ---------- */
  PH.RELAY = 'wss://playfeast.pages.dev/ws';              // Playfeast's own private relay (its door, functions/ws.js)
  PH.PREFIX = 'potluckquiz-l84/v1/pf-';                   // a party room's topics: <PREFIX><ROOM>/...
  PH.LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';                    // Playfeast's party-code letters (consonants: never a word)
  PH.CODE_RE = /^([BCDFGHJKLMNPQRSTVWXZ]{4})([BCDFGHJKLMNPQRSTVWXZ]{4})$/;
  PH.WS = null;                                           // tests put a pretend WebSocket class here
  PH.fast = 1;                                            // tests make the waits shorter (0.05 = 20 times faster)
  PH.LOST_SAY_MS = 2500;                                  // the link must be gone this long before I say so
  PH.GIVE_UP_MS = 10 * 60000;                             // 10 minutes without the TV: I stop trying
  PH.QUIET_TV_MS = 20000;                                 // linked, but no word from the TV this long: I say how to check
  PH.YES_MS = 20000;                                      // (QA-149 SHOULD FIX 2) a code waits this long for her "yes"
  PH.SCREEN_MS = 3 * 60000;                               // the "Link me to the TV" screen closes by itself after this
  PH.MAX_WAIT = 4;                                        // (QA-149 SHOULD FIX 1) at most this many lines wait to be said
  PH.ROUND_IDLE_MS = 3 * 60000;                           // (QA-149 SHOULD FIX 3) a game with no word from the TV this long is over
  const ms = (x) => Math.max(5, Math.round(x * PH.fast));
  const sayL = (id, text, opts) => (B.sayLine ? B.sayLine(id, text, opts) : B.say(text, opts));
  PH.relay = () => {
    const v = String(B.setting('pfRelay', PH.RELAY) || '').trim();
    return PH.relayOk(v) ? v : PH.RELAY;
  };
  // only a secure relay address (or this computer's own, for tests)
  PH.relayOk = (v) => /^wss:\/\/[a-z0-9.-]+(?::\d+)?\/[a-z0-9/_-]*$/i.test(String(v || '')) || /^ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\/[a-z0-9/_-]*$/i.test(String(v || ''));
  PH.namesOn = () => !!B.setting('pfHostNames', false);
  PH.choicesOn = () => !!B.setting('pfHostChoices', true);

  /* ---------- the code: "BCDF-HKMQ", "bcdf hkmq", "PFMAX:BCDF-HKMQ", or spoken letters ---------- */
  PH.parseCode = (text) => {
    const s = String(text || '').toUpperCase().replace(/^\s*PFMAX\s*:\s*/, '').replace(/[\s.\-_:,·]+/g, '');
    const m = PH.CODE_RE.exec(s);
    return m ? { room: m[1], key: m[2], code: m[1] + '-' + m[2] } : null;
  };
  const SPOKEN = {
    bee: 'B', be: 'B', bravo: 'B', see: 'C', sea: 'C', cee: 'C', charlie: 'C', dee: 'D', delta: 'D', ef: 'F', eff: 'F', foxtrot: 'F',
    gee: 'G', ji: 'G', golf: 'G', aitch: 'H', haitch: 'H', hotel: 'H', jay: 'J', juliet: 'J', juliett: 'J', kay: 'K', kilo: 'K',
    el: 'L', ell: 'L', lima: 'L', em: 'M', mike: 'M', en: 'N', november: 'N', pee: 'P', pea: 'P', papa: 'P', queue: 'Q', cue: 'Q',
    quebec: 'Q', are: 'R', ar: 'R', romeo: 'R', ess: 'S', es: 'S', sierra: 'S', tee: 'T', tea: 'T', tango: 'T', vee: 'V',
    victor: 'V', whiskey: 'W', whisky: 'W', ex: 'X', xray: 'X', zee: 'Z', zed: 'Z', zulu: 'Z'
  };
  const FILLER = new Set(['the', 'code', 'is', 'its', 'it', 'max', 'please', 'and', 'dash', 'hyphen', 'then', 'okay', 'ok', 'um', 'uh', 'letters', 'tv', 'on', 'my', 'here', 'number']);
  // spoken letters -> 8 code letters, or null. "B C D F H K M Q", "bcdf hkmq", "bravo charlie delta ...", "double u"
  PH.lettersFrom = (n) => {
    const words = B.norm(n).replace(/\bdouble (?:u|you)\b/g, 'w').replace(/\bx ray\b/g, 'xray').split(' ').filter(Boolean);
    let out = '';
    for (const w of words) {
      if (FILLER.has(w)) continue;
      if (SPOKEN[w]) { out += SPOKEN[w]; continue; }
      const up = w.toUpperCase();
      if (/^[a-z]{1,8}$/.test(w) && up.split('').every((c) => PH.LETTERS.indexOf(c) >= 0)) { out += up; continue; }
      return null;                                         // a word that is not a code letter: not a code
    }
    return out.length === 8 ? PH.parseCode(out) : null;
  };
  PH.spell = (c) => (c ? (c.room + c.key).split('').join(', ').replace(/^((?:\w, ){3}\w), /, '$1. ') : '');   // "B, C, D, F. H, K, M, Q"

  /* ---------- kid-safe words (every word that comes from the TV) ---------- */
  // Two lists: the TV's own questions, answers and facts are family quiz content ("the Dead Sea", "red blood cells" are
  // fine), so they are checked for swearing and insults; the players' NAMES (typed by guests) get the strict list too.
  const RUDE_IN = /fuck|fuk|fck|shit|cunt|nigg|fagg|bitch|whore|slut|pussy|asshole|dickhead|motherf|retard|porn|penis|vagina|hitler|nazi|rapist|wank|twat|bollock/;
  const RUDE_TEXT = new Set(['ass', 'arse', 'dick', 'cock', 'sex', 'sexy', 'rape', 'tits', 'boobs', 'fag', 'bastard', 'damn', 'crap', 'crappy', 'piss', 'pissed', 'sucky', 'stupid', 'idiot', 'idiots', 'loser', 'losers', 'ugly', 'moron', 'shutup']);
  const RUDE_NAME = new Set(['hell', 'butt', 'poop', 'kill', 'die', 'dumb', 'fat', 'drunk', 'booze', 'weed', 'bloody', 'suck', 'sucks', 'sucked', 'fart', 'pee', 'nerd']);
  PH.rude = (s, strict) => {
    const t = String(s || '').toLowerCase().replace(/[0@4]/g, (ch) => (ch === '0' ? 'o' : 'a')).replace(/[1!|]/g, 'i').replace(/3/g, 'e').replace(/[5$]/g, 's').replace(/7/g, 't');
    if (RUDE_IN.test(t.replace(/[^a-z]/g, ''))) return true;
    return t.split(/[^a-z]+/).some((w) => RUDE_TEXT.has(w) || (strict && RUDE_NAME.has(w)));
  };
  // a piece of text from the TV -> plain, short, sayable text ('' = nothing to say)
  PH.clean = (s, max) => {
    let t = String(s == null ? '' : s);
    t = t.replace(/<[^>]*>/g, ' ').replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D\u20E3]/gu, ' ')   // emoji (the TV draws them; a voice reads them oddly)
      .replace(/[▲●■◆★☆♥♦♣♠✓✗✔✘]/g, ' ').replace(/[{}<>\\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (max && t.length > max) return '';                  // too long to read: the TV shows it
    return t;
  };
  PH.sayable = (s, max) => { const t = PH.clean(s, max); return t && !PH.rude(t) ? t : ''; };
  // a player's name: short, plain, kind (or '')
  PH.nameOk = (s) => {
    const t = PH.clean(s, 24).replace(/^(?:team|the)\s+/i, (m) => m);
    if (!t || t.length > 20 || PH.rude(t, true) || !/^[\p{L}\p{M}][\p{L}\p{M}\p{N} '.-]*$/u.test(t) || t.split(' ').length > 3) return '';
    if (/^host$/i.test(t)) return '';
    return t;
  };
  const TEAM_COLORS = /^(?:team )?(orange|blue|pink|green)$/i;   // Playfeast's own team names (never a guest's name)

  /* ---------- the messages from the TV: checked and cleaned (anything else is ignored) ---------- */
  const KINDS = new Set(['hello', 'q', 'ans', 'allin', 'reveal', 'res', 'next', 'win', 'end', 'pause', 'resume', 'count', 'boom']);
  const int = (v, lo, hi) => (typeof v === 'number' && isFinite(v) && Math.round(v) === v && v >= lo && v <= hi ? v : null);
  const str = (v, max) => (typeof v === 'string' && v.length <= max ? v : '');
  const strList = (v, n, max) => (Array.isArray(v) ? v.slice(0, n).filter((x) => typeof x === 'string' && x.length <= max) : []);
  PH.check = (ev) => {
    if (!ev || typeof ev !== 'object' || Array.isArray(ev) || ev.v !== 1 || !KINDS.has(ev.t)) return null;
    const o = { t: ev.t, s: int(ev.s, 0, 1e9), sid: str(ev.sid, 16) };
    if (ev.t === 'hello') { o.g = str(ev.g, 40); o.gn = str(ev.gn, 60); o.phase = str(ev.phase, 20); }
    if (ev.t === 'q') {
      o.kind = ev.kind === 'pick' ? 'pick' : 'quiz'; o.i = int(ev.i, 1, 500); o.of = int(ev.of, 1, 500);
      o.q = str(ev.q, 400); o.a = strList(ev.a, 6, 120); o.pics = !!ev.pics; o.final = !!ev.final; o.phones = !!ev.phones;
      o.banner = !!ev.banner; o.solo = !!ev.solo;
      if (o.i == null) return null;
    }
    if (ev.t === 'ans') { o.n = int(ev.n, 0, 200); o.of = int(ev.of, 0, 200); }
    if (ev.t === 'allin') o.n = int(ev.n, 0, 200);
    if (ev.t === 'reveal') { o.i = int(ev.i, 0, 500); o.kind = ev.kind === 'pick' ? 'pick' : 'quiz'; }
    if (ev.t === 'res') {
      o.kind = ev.kind === 'pick' ? 'pick' : 'quiz'; o.i = int(ev.i, 0, 500); o.li = int(ev.li, -1, 5); o.ans = str(ev.ans, 160);
      o.fact = str(ev.fact, 400); o.nr = int(ev.nr, 0, 200); o.nt = int(ev.nt, 0, 200); o.right = strList(ev.right, 12, 40);
      o.winners = strList(ev.winners, 4, 40); o.tie = !!ev.tie; o.last = !!ev.last; o.solo = !!ev.solo; o.ok = !!ev.ok;
    }
    if (ev.t === 'next') { o.secs = int(ev.secs, 0, 120); o.last = !!ev.last; }
    if (ev.t === 'win') { o.names = strList(ev.names, 4, 40); o.tie = !!ev.tie; o.score = int(ev.score, -1e6, 1e7); }
    if (ev.t === 'count') { o.left = int(ev.left, -60000, 7 * 24 * 3600000); o.year = int(ev.year, 2000, 2200); o.practice = !!ev.practice; if (o.left == null) return null; }
    if (ev.t === 'boom') { o.year = int(ev.year, 2000, 2200); o.practice = !!ev.practice; }
    return o;
  };

  /* ---------- the link: a LISTEN-ONLY WebSocket to the party's room ---------- */
  let link = null;               // {room, key, code, base, topic, ws, state, tries, everOpen, downAt, lostSaid, ended, gotTv, away, startAt, lastAt}
  let quiet = false;             // STOP / "be quiet": linked, but I say nothing (and I am out of the TV's room: link.away)
  PH.linked = () => !!(link && !link.ended);
  PH.listening = () => !!(link && !link.ended && !link.away && link.state === 'open');   // in the TV's room right now
  PH.state = () => (link ? { code: link.code, state: link.state, quiet: quiet, away: !!link.away, tries: link.tries, everOpen: link.everOpen, gotTv: !!link.gotTv, game: game.gn || '', paused: paused, hosting: PH.hosting() } : { state: 'off', quiet: quiet });
  PH.quiet = () => quiet;
  PH.sent = [];                  // everything this phone ever sent to the relay (tests: only "sub" and "ping")
  const WSClass = () => PH.WS || window.WebSocket;
  function openSocket(L) {
    if (L.ended || L.away) return;
    const W = WSClass();
    if (!W) { L.state = 'down'; return; }
    let ws;
    try { ws = new W(PH.relay() + '?base=' + encodeURIComponent(L.base) + '&role=watch'); } catch (e) { L.state = 'down'; later(L); return; }
    L.ws = ws; L.state = 'connecting';
    const raw = (s) => { try { if (ws.readyState === 1) { PH.sent.push(s); if (PH.sent.length > 200) PH.sent.shift(); ws.send(s); } } catch (e) { /* closed */ } };
    ws.onopen = () => {
      if (L.ended || L.ws !== ws) { try { ws.close(); } catch (e) { /* ignore */ } return; }
      L.state = 'open'; L.tries = 0; L.openAt = B.now(); L.everOpen = true;
      raw(JSON.stringify({ a: 'sub', t: L.topic }));      // the ONE thing I ask for (the relay sends the TV's last state)
      clearInterval(L.pingT); L.pingT = setInterval(() => raw('ping'), 25000);   // keeps the phone's connection open cheaply
      const back = L.lostSaid; L.downAt = 0; L.lostSaid = false; clearTimeout(L.lostT);
      if (back) talk(0, 'pfhost-back-1', "I'm back with the TV!");
      clearTimeout(L.tvT); L.tvT = setTimeout(() => {   // linked, but the TV says nothing: tell her how to check (once)
        if (L.ended || L.gotTv || L.tvSaid) return; L.tvSaid = true;
        talk(0, 'pfhost-no-tv-1', "I'm linked, but I don't hear the TV yet. On the TV, tap the robot button and turn on Max hosts, and check the code.");
      }, ms(PH.QUIET_TV_MS));
      badge();
      B.log('pfhost: linked to room ' + L.room + ' (listening only)');
    };
    ws.onmessage = (e) => {
      if (L.ended || L.ws !== ws) return;
      const data = e && e.data;
      if (data === 'pong' || typeof data !== 'string' || data.length > 20000) return;
      let d = null; try { d = JSON.parse(data); } catch (x) { return; }
      if (!d || d.t !== L.topic || typeof d.m !== 'string' || !d.m) return;   // only my topic
      let ev = null; try { ev = JSON.parse(d.m); } catch (x) { return; }
      const c = PH.check(ev);
      if (!c) { B.log('pfhost: a message from the TV was not understood (ignored)'); return; }
      // (QA-149 SHOULD FIX 4) the relay keeps the TV's last hello and gives it to me on every new link: an old copy (the
      // same TV page, no newer number) is not the TV talking now, so it does not keep a dead TV's link going all night
      const old = !!(c.sid && c.sid === L.sid && c.s != null && c.s <= L.maxS);
      if (!old && c.sid) { L.sid = c.sid; L.maxS = c.s != null ? c.s : 0; }
      L.gotTv = true; if (!old) L.lastAt = B.now();
      onEvent(c);
    };
    const down = () => {
      if (L.ws !== ws) return;
      clearInterval(L.pingT); L.ws = null;
      if (L.ended || L.away) return;
      L.state = 'down';
      if (!L.downAt) L.downAt = B.now();
      badge();
      clearTimeout(L.lostT);
      if (L.everOpen && !L.lostSaid) L.lostT = setTimeout(() => {   // still gone after a moment: say it once
        if (L.ended || L.state === 'open' || L.lostSaid) return;
        L.lostSaid = true; gen++;
        talk(0, 'pfhost-lost-1', "I lost the link to the TV. I'll keep trying.");
      }, ms(PH.LOST_SAY_MS));
      if (PH.giveUpCheck()) return;
      later(L);
    };
    ws.onclose = down;
    ws.onerror = () => { /* onclose follows */ };
    clearTimeout(L.openT);
    L.openT = setTimeout(() => { if (L.ws === ws && ws.readyState !== 1) { try { ws.close(); } catch (e) { /* ignore */ } down(); } }, ms(10000));   // stuck connecting: try again
  }
  // a half-dead link (a phone's Wi-Fi blip can leave a socket that looks open): the TV says hello every 10 s, so 40 s of
  // silence after the TV was heard means the link is gone; I close it and the normal retry takes over (no line if it is quick)
  PH.SILENT_MS = 40000;
  PH.watchdog = () => {
    const L = link;
    if (!L || L.ended || L.away || L.state !== 'open' || !L.gotTv || !L.ws || B.now() - Math.max(L.lastAt || 0, L.dogAt || 0) < PH.SILENT_MS) return false;
    B.log('pfhost: no word from the TV for ' + Math.round(PH.SILENT_MS / 1000) + ' s: a fresh link');
    const ws = L.ws; L.dogAt = B.now();
    try { ws.close(); } catch (e) { /* ignore */ }
    if (ws.onclose) ws.onclose({ code: 4000 });
    return true;
  };
  // (QA-149 SHOULD FIX 4) ONE rule for giving up: 10 minutes without hearing the TV (since the link started, or since the
  // TV last spoke), whatever the reason. Never while I am quiet and out of the room on purpose.
  PH.giveUpCheck = () => {
    const L = link;
    if (!L || L.ended || L.away) return false;
    if (B.now() - (L.lastAt || L.startAt || 0) <= ms(PH.GIVE_UP_MS)) return false;
    giveUp(L);
    return true;
  };
  // (QA-149 SHOULD FIX 5 + MUST FIX 1) quiet = out of the TV's room. On New Year's Eve from 11:58 PM to 12:01 AM I go back
  // in, still quiet (no announcer lines), only to hear whether the TV counts down; then out again.
  PH.midnightListen = () => {
    const L = link;
    if (!L || L.ended) return '';
    const d = B.clock();
    const near = (d.getMonth() === 11 && d.getDate() === 31 && d.getHours() === 23 && d.getMinutes() >= 58) || (d.getMonth() === 0 && d.getDate() === 1 && d.getHours() === 0 && d.getMinutes() < 1);
    if (near && quiet && L.away) { L.away = false; L.nyListen = true; L.tries = 0; L.startAt = B.now(); L.lastAt = 0; openSocket(L); badge(); B.log('pfhost: New Year\'s Eve: back in the TV room (still quiet) to hear its countdown'); return 'in'; }
    if (!near && L.nyListen) { L.nyListen = false; if (quiet) { leaveRoom(L, 'after midnight'); return 'out'; } }
    return '';
  };
  setInterval(() => { [PH.giveUpCheck, PH.midnightListen, PH.watchdog].forEach((f) => { try { f(); } catch (e) { /* ignore */ } }); }, 5000);
  function later(L) {
    clearTimeout(L.retryT);
    const wait = Math.min(8000, 800 * Math.pow(1.6, L.tries++));
    L.retryT = setTimeout(() => openSocket(L), ms(wait));
    if (!L.openAt && L.tries === 4 && !L.badSaid) {      // never reached the room: a plain line (once)
      L.badSaid = true;
      talk(0, 'pfhost-cant-1', "I can't reach the TV's room yet. I'll keep trying. Please check the Wi-Fi and the code on the TV.");
    }
  }
  function giveUp(L) {
    const why = L.state !== 'open' ? 'no room' : !L.gotTv ? 'never heard' : 'went quiet';
    endLink('gave up: ' + why);
    if (quiet) return;
    if (why === 'no room') sayL('pfhost-gaveup-1', "I couldn't reach the TV for 10 minutes, so I stopped hosting. Please check the Wi-Fi. To try again, say: Max, host Playfeast.");
    else if (why === 'never heard') sayL('pfhost-gaveup-2', "I didn't hear the TV for 10 minutes, so I stopped hosting. Please check the code, and turn on Max hosts on the TV. To try again, say: Max, host Playfeast.");
    else sayL('pfhost-gaveup-3', "I haven't heard the TV for 10 minutes, so I stopped hosting. To start again, say: Max, host Playfeast.");
  }
  function endLink(why) {
    const L = link; if (!L) return;
    L.ended = true; L.state = 'ended';
    clearTimeout(L.retryT); clearTimeout(L.lostT); clearTimeout(L.tvT); clearTimeout(L.openT); clearInterval(L.pingT);
    try { if (L.ws) L.ws.close(); } catch (e) { /* gone */ }
    L.ws = null; link = null;
    gen++; clearTimeout(nudgeT); timers.forEach(clearTimeout); timers = [];
    B.state.set('pfhost', false);
    if (B.midnight && B.midnight.forgetTv) B.midnight.forgetTv();   // no TV countdown to follow any more
    badge();
    B.log('pfhost: link ended (' + why + ')');
  }
  document.addEventListener('visibilitychange', () => {   // the phone woke up: try again right now
    const L = link;
    if (!L || L.ended || L.away || document.visibilityState !== 'visible' || L.state === 'open' || L.state === 'connecting') return;
    clearTimeout(L.retryT); L.tries = 0; openSocket(L);
  });
  window.addEventListener('online', () => { const L = link; if (L && !L.ended && !L.away && L.state === 'down') { clearTimeout(L.retryT); L.tries = 0; openSocket(L); } });

  // start listening to a room. code: "BCDF-HKMQ" (or {room, key})
  PH.link = (code) => {
    const c = typeof code === 'string' ? PH.parseCode(code) : code && code.room ? PH.parseCode(code.room + code.key) : null;
    if (!c) return { ok: false, why: 'bad code' };
    if (B.state.has('privateRoom')) return { ok: false, why: 'private' };
    if (link) endLink('a new code');
    quiet = false; paused = false; game = {};
    const base = PH.PREFIX + c.room + '/';
    link = { room: c.room, key: c.key, code: c.code, base: base, topic: base + 'max/' + c.key, ws: null, state: 'connecting', tries: 0, everOpen: false, downAt: 0, lostSaid: false, ended: false, gotTv: false, away: false, startAt: B.now(), lastAt: 0, sid: '', maxS: 0 };
    B.store.set('pfhost.last', { code: c.code, at: Date.now() });
    B.state.set('pfhost', true, { room: c.room });
    openSocket(link);
    badge();
    return { ok: true, code: c.code };
  };
  PH.unlink = (why) => { const was = PH.linked(); endLink(why || 'asked'); quiet = false; return was; };
  PH.lastCode = () => { const l = B.store.get('pfhost.last', null); return l && l.code && Date.now() - (l.at || 0) < 12 * 3600000 ? l.code : ''; };

  /* ---------- talking: one line at a time; a new question drops what is still waiting ---------- */
  let gen = 0, chain = Promise.resolve(), talking = false, paused = false, game = {}, timers = [], nudgeT = null;
  PH.said = [];                                            // what the announcer said (tests)
  const KEEP_ON = new Set(['pfhost: announcer', 'pfhost: asking', 'party: game timer', 'state:music', 'party: new year show']);
  PH.otherBusy = () => {
    const others = B.skills().filter((s) => s.busy && !KEEP_ON.has(s.id) && !/^midnight/.test(s.id)).map((s) => s.id);
    return others.length ? others[0] : '';
  };
  PH.canTalk = () => {
    if (!link || quiet || paused) return false;
    if (B.state.has('privateRoom')) return false;          // her daughter's room: nothing said aloud but her helper's lines
    if (B.hostState().settingsOpen) return false;
    if (B.midnight && B.midnight.on && B.midnight.on()) return false;   // the countdown has the floor
    if (PH.otherBusy()) return false;                       // an errand, a mingle chat, a story... is talking
    return true;
  };
  // queue a line for this question (g = the question's number in my count; 0 = any time)
  // (a line that is cut off may never tell me it ended, the page's voice only times out later: a cut ends my wait at once)
  let cutNow = null, queued = [];                         // queued: the question number of each line still waiting
  function talk(g, id, text, opts) {
    if (!text) return Promise.resolve();
    const my = g || gen;
    if (queued.filter((x) => x === my).length >= PH.MAX_WAIT) { B.log('pfhost: ' + PH.MAX_WAIT + ' lines are waiting already, so this one is dropped'); return chain; }   // (QA-149 SHOULD FIX 1; old questions' lines never count)
    queued.push(my);
    chain = chain.then(async () => {
      const k = queued.indexOf(my); if (k >= 0) queued.splice(k, 1);
      if (my !== gen || !PH.canTalk()) return;
      talking = true;
      PH.said.push(text); if (PH.said.length > 80) PH.said.shift();
      const cut = new Promise((r) => { cutNow = r; });
      try { await Promise.race([sayL(id, text, opts), cut]); } finally { talking = false; cutNow = null; }
    }).catch(() => { talking = false; });
    return chain;
  }
  PH.talking = () => talking;
  PH.waiting = () => queued.length;
  // (QA-149 SHOULD FIX 3) hosting a round right now: a game in progress (the TV spoke about it in the last 3 minutes), or a line being said or waiting
  PH.hosting = () => !!(link && !link.ended && !quiet && (talking || queued.length > 0 || (game.inGame && B.now() - (game.at || 0) < PH.ROUND_IDLE_MS)));
  function hushNow() {                                     // my own line stops now (never someone else's answer)
    gen++; clearTimeout(nudgeT); timers.forEach(clearTimeout); timers = [];
    if (talking) { try { if (B.host.stopTalking) B.host.stopTalking(); } catch (e) { /* ignore */ } }
    if (cutNow) cutNow();
  }
  const later2 = (fn, t) => { const id = setTimeout(fn, ms(t)); timers.push(id); return id; };

  /* ---------- my lines (pre-written; a bag per moment, never the same twice in a row) ---------- */
  const V = (name, list) => B.vary('pfhost:' + name, list);
  const LINES = {
    first: ["Welcome to {game}! I'm Bujji, your robot host. Here comes question one!", "Hello, everybody! I'm Bujji, and I'll be your announcer tonight. Question one!", "Lights, camera, quiz! I'm Bujji, your host. Let's start with question one!"],
    next: ['Question {i}!', 'Here comes question {i}!', 'Next up, question {i}!', 'Ready? Question {i}!', 'Question {i} of {of}!', 'Brains on! Question {i}!'],
    last: ['Last question! Make it count!', 'Here comes the final question!', 'This is it, the last question!'],
    pick: ['Time to vote!', 'Here is the next one!', 'Vote time!'],
    pics: ['Look at the pictures on the TV. Which one is it?', 'Eyes on the TV! Pick the right picture.'],
    choose: ['Pick A, B, C or D on your phones!', 'Tap your answer on your phone!', 'Choose wisely!'],
    shout: ['Shout out your answer!', 'What do you think? Shout it out!'],
    vote: ['Vote on your phones!', 'Tap a name on your phone!'],
    noread: ['Read it on the TV!', 'The question is on the TV!'],
    nudge: ['Just {k} more to answer!', 'Waiting for {k} more!', 'Come on, {k} more answers!'],
    nudge1: ['Just one more answer to go!', 'Waiting for one more person!', 'One more answer, please!'],
    allin: ["Everyone's in!", 'All the answers are locked in!', 'Everybody answered. My circuits are tingling!', 'Answers are in. Here we go!'],
    all: ['{L} Everyone got it right! You are all geniuses!', '{L} A clean sweep! Everybody got it!', '{L} Wow, everybody got that one!'],
    none: ['{L} Nobody got that one. Tricky!', '{L} Ooh, that one fooled everybody!', '{L} Nobody! That was a hard one.'],
    one: ['{L} Just one person got it right. Superstar!', '{L} Only one got it. Brilliant!'],
    oneN: ['{L} Just {name} got it! Superstar!', '{L} Only {name} got that one. Brilliant!'],
    some: ['{L} {nr} out of {nt} got it right!', '{L} {nr} of you got it. Nice work!', '{L} {nr} right answers! Woo-hoo!'],
    plain: ['{L}'],
    fact: ['Fun fact: {fact}', 'Did you know? {fact}'],
    pickRes: ["The votes are in! Look at the TV!", 'And the room has spoken! See the TV!'],
    pickTie: ["It's a tie! Look at the TV!"],
    winnerIntro: ['And the winner is...', 'The results are in. And the winner is...', 'Drum roll... the winner is...'],
    winnerName: ['{name}! Give it up for our champion!', '{name}! Congratulations, champion!', '{name}! Wow! What a game!'],
    winnerTv: ['Look at the TV! Let us hear it for our champion!', 'Look at the TV! Big cheers for the winner!'],
    tie: ["It's a tie! What a game!", 'A tie! Everybody is a winner tonight!'],
    thanks: ['Thanks for playing!', 'That was so much fun. Thanks for playing!'],
    newGame: ["I'm linked to the TV! I'll be your announcer for {game}.", "Linked to the TV! Let's play {game}!"],
    linkedOther: ["I'm linked to the TV! I'll cheer for the winners."],
    noGameName: ["I'm linked to the TV! I'll be your announcer."]
  };
  PH.LINES = LINES;
  const fill = (t, o) => String(t).replace(/\{(\w+)\}/g, (m, k) => (o[k] == null ? '' : String(o[k]))).replace(/\s+/g, ' ').trim();
  const line = (name, o) => fill(V(name, LINES[name]), o || {});
  const idOf = (name) => 'pfhost-' + name;
  PH.LETTER = ['A', 'B', 'C', 'D', 'E', 'F'];

  // "Is it A, Paris? B, London? Or C, Rome?" (only short, kind choices; else '')
  PH.choicesLine = (list) => {
    if (!PH.choicesOn() || !list || list.length < 2 || list.length > 4) return '';
    const a = list.map((x) => PH.sayable(x, 40));
    if (a.some((x) => !x || x.length > 32) || a.join('').length > 110) return '';
    return 'Is it ' + a.map((x, i) => (i === a.length - 1 ? 'or ' : '') + PH.LETTER[i] + ', ' + x).join('? ') + '?';
  };
  // "It's B! Paris!" from the TV's answer words ("It's Paris", "The answer is C")
  PH.answerLine = (li, ans) => {
    const L = li != null && li >= 0 ? PH.LETTER[li] : '';
    let core = PH.sayable(String(ans || '').replace(/^\s*(?:it'?s|it is|the answer is|the real one is)\s+/i, '').replace(/[!.]+$/, ''), 80);
    if (core && L && core.toUpperCase() === L) core = '';
    if (L && core) return "It's " + L + '! ' + core + '!';
    if (L) return "It's " + L + '!';
    return core ? "It's " + core + '!' : '';
  };

  /* ---------- the TV's moments ---------- */
  const GAME_KINDS = new Set(['q', 'ans', 'allin', 'reveal', 'res', 'next', 'win']);
  function onEvent(e) {
    if (e.sid && game.sid && e.sid !== game.sid && e.t !== 'hello') game = { sid: e.sid };   // a new TV page
    if (e.sid) game.sid = e.sid;
    if (GAME_KINDS.has(e.t)) game.at = B.now();
    switch (e.t) {
      case 'hello': return onHello(e);
      case 'q': return onQuestion(e);
      case 'ans': game.n = e.n; game.of = e.of; return;
      case 'allin': {
        clearTimeout(nudgeT);
        const k = (game.sid || '') + ':' + (game.i || 0);
        if (game.allinFor === k) return undefined;           // (once per question, however often the TV says it)
        game.allinFor = k;
        return talk(0, idOf('allin'), line('allin'));
      }
      case 'reveal': return onReveal(e);
      case 'res': return onResult(e);
      case 'win': game.inGame = false; return onWinner(e);   // (the lines after it count as hosting while I say them)
      case 'next': return;
      case 'end': game.inGame = false; return;
      case 'pause': paused = true; hushNow(); return;      // the TV host is talking on her mic: I wait quietly
      case 'resume': paused = false; return;
      case 'count': if (B.midnight && B.midnight.fromTv) B.midnight.fromTv(e); return;
      case 'boom': if (B.midnight && B.midnight.boomFromTv) B.midnight.boomFromTv(e); return;
    }
    return undefined;
  }
  PH.inject = (ev) => { const c = PH.check(ev); if (c && link) onEvent(c); return !!c; };   // tests: as if the TV sent it

  function onHello(e) {
    const gn = PH.sayable(e.gn, 50);
    const newG = e.g && e.g !== game.g;
    game.g = e.g; game.gn = gn;
    if (!newG || !link) return;
    if (link.helloSaid === e.g) return;
    link.helloSaid = e.g;
    if (link.firstHello) return talk(0, idOf('newGame'), gn ? 'Next game: ' + gn + "! I'm your announcer." : '');
    link.firstHello = true;
    clearTimeout(link.tvT);
    return talk(0, idOf('newGame'), gn ? line('newGame', { game: gn }) : line('noGameName'));
  }
  function onQuestion(e) {
    hushNow();                                              // the old question's lines are over
    const g = gen;
    game.inGame = true; game.i = e.i; game.of = e.of; game.n = 0; game.kind = e.kind; game.nudged = false;
    const say = (name, text) => talk(g, idOf(name), text);
    const intro = e.kind === 'pick' ? line('pick')
      : e.i === 1 ? line('first', { game: game.gn || 'the quiz' })
        : (e.final || (e.of && e.i === e.of)) ? line('last') : line('next', { i: e.i, of: e.of || '' });
    const go = () => {
      say(e.kind === 'pick' ? 'pick' : e.i === 1 ? 'first' : (e.final || e.i === e.of) ? 'last' : 'next', intro);
      const q = PH.sayable(e.q, 260);
      if (q) say('q', q); else say('noread', line('noread'));
      if (e.kind === 'pick') { if (e.phones) say('vote', line('vote')); return; }
      if (e.pics) { say('pics', line('pics')); return; }
      const ch = q ? PH.choicesLine(e.a) : '';
      if (ch) say('choices', ch);
      else if (e.phones) say('choose', line('choose'));
      else if (!e.solo) say('shout', line('shout'));
    };
    if (e.banner) later2(go, 1700); else go();             // the TV says "Round one!" first: I start after it
    if (e.phones) nudgeT = later2(() => {                   // one nudge, only if some answered and some did not
      if (g !== gen || game.nudged || !game.of || game.n == null || game.n < 1 || game.n >= game.of) return;
      game.nudged = true;
      const k = game.of - game.n;
      say('nudge', k === 1 ? line('nudge1') : line('nudge', { k: k }));
    }, 15000);
  }
  // the TV's reveal: its drumroll shows 3, 2, 1 at 0.7 s apart, then the answer. I count with it, word for word.
  PH.REVEAL_STEP = 700;
  let beatT = null;
  const beatsOff = () => { clearTimeout(beatT); beatT = null; if (B.state.has('beatVoice') && !(B.midnight && B.midnight.on && B.midnight.on())) B.state.set('beatVoice', false); };
  function onReveal() {
    hushNow();                                              // whatever I was still saying about the question stops now
    const g = gen;
    if (!PH.canTalk()) return;
    // (QA-149 SHOULD FIX 7) "her own voice" may start up to 0.9 s late: the phone's voice says the three beats
    if (!B.state.has('beatVoice')) B.state.set('beatVoice', true);
    clearTimeout(beatT); beatT = setTimeout(beatsOff, 2 * PH.REVEAL_STEP + 1500);   // (its own timer: a new question or a STOP never leaves it on)
    ['Three!', 'Two!', 'One!'].forEach((w, k) => {
      const go = () => {
        if (g !== gen || !PH.canTalk()) return;
        PH.said.push(w);
        talking = true;
        B.say(w).then(() => { talking = false; });         // short words: each one starts on its beat
        if (B.eyes && B.eyes.beat) B.eyes.beat(1.2);
      };
      if (k === 0) go(); else timers.push(setTimeout(go, k * PH.REVEAL_STEP));   // (real beats, never sped up)
    });
  }
  function onResult(e) {
    clearTimeout(nudgeT);
    timers.forEach(clearTimeout); timers = [];
    gen++;
    const g = gen, say = (name, text) => talk(g, idOf(name), text);
    if (e.kind === 'pick') { say(e.tie ? 'pickTie' : 'pickRes', line(e.tie ? 'pickTie' : 'pickRes')); return; }
    const L = PH.answerLine(e.li, e.ans);
    const nr = e.nr, nt = e.nt;
    let name = 'plain';
    const right = PH.namesOn() ? e.right.map(PH.nameOk).filter(Boolean) : [];
    if (nt && nt > 0 && !e.solo) {
      if (nr === nt) name = 'all'; else if (nr === 0) name = 'none'; else if (nr === 1) name = right.length === 1 ? 'oneN' : 'one'; else name = 'some';
    }
    const text = line(name, { L: L, nr: nr, nt: nt, name: right[0] || '' });
    if (text && !(name === 'plain' && !L)) say(name, /^[!.?]/.test(text) ? text.replace(/^[!.?\s]+/, '') : text);
    if (B.eyes && B.eyes.mood) B.eyes.mood(name === 'all' ? 'victory' : name === 'none' ? 'surprised' : 'happy', 1800);
    const fact = PH.sayable(e.fact, 140);
    if (fact && !e.last) say('fact', line('fact', { fact: fact }));
  }
  function onWinner(e) {
    hushNow();
    const g = gen, say = (name, text) => talk(g, idOf(name), text);
    if (e.tie) { say('tie', line('tie')); say('thanks', line('thanks')); return; }
    const first = e.names[0] || '';
    const color = TEAM_COLORS.exec(PH.clean(first, 30));
    const nm = color ? 'Team ' + color[1].charAt(0).toUpperCase() + color[1].slice(1).toLowerCase() : PH.namesOn() ? PH.nameOk(first) : '';
    say('winnerIntro', line('winnerIntro'));
    chain = chain.then(() => (g === gen ? B.sleep(ms(1200)) : null));   // a little suspense
    say(nm ? 'winnerName' : 'winnerTv', nm ? line('winnerName', { name: nm }) : line('winnerTv'));
    chain = chain.then(() => { if (g === gen && PH.canTalk() && B.eyes && B.eyes.mood) B.eyes.mood('victory', 4000); });
    say('thanks', line('thanks'));
  }

  /* ---------- a STOP (any person's stop) = quiet at once; "Max, stop hosting" = unlink ---------- */
  // (QA-149 SHOULD FIX 5) quiet = I also leave the TV's room: the relay counts 0 listeners, so the TV's own voice is back
  function leaveRoom(L, why) {
    if (!L || L.ended || L.away) return;
    L.away = true; L.state = 'away';
    clearTimeout(L.retryT); clearTimeout(L.lostT); clearTimeout(L.tvT); clearTimeout(L.openT); clearInterval(L.pingT);
    const ws = L.ws; L.ws = null;
    try { if (ws) ws.close(); } catch (e) { /* gone */ }
    badge();
    B.log('pfhost: quiet (' + (why || 'stop') + '): out of the TV room, so the TV\'s own voice is back');
  }
  function goQuiet(why) { quiet = true; hushNow(); if (link) { link.nyListen = false; leaveRoom(link, why); } badge(); }
  function comeBack() {                                    // "Max, keep hosting": talking again, back in the TV's room
    quiet = false;
    const L = link;
    if (L && !L.ended && L.away) { L.away = false; L.nyListen = false; L.tries = 0; L.startAt = B.now(); L.lastAt = 0; L.lostSaid = false; L.downAt = 0; openSocket(L); }
    badge();
  }
  B.skill({ id: 'pfhost: announcer', busy: () => PH.hosting(), stop: (r) => goQuiet(r) });
  // between games too: her (or anyone's) own STOP word, "be quiet" or a tap (during a round every STOP reaches the skill above)
  B.on('stop-all', (e) => { const r = (e && e.reason) || ''; if (link && !quiet && /^(?:stop word|tap|remote stop)$/.test(r)) goQuiet(r); });
  PH.setQuiet = (on) => { if (on) goQuiet('asked'); else comeBack(); };
  function badge() {
    if (!B.eyes || !B.eyes.badge) return;
    if (!link) { B.eyes.badge('pfhost', null); return; }
    if (link.away) { B.eyes.badge('pfhost', 'TV host (quiet)', '#9fb3c8'); return; }
    if (link.state !== 'open') { B.eyes.badge('pfhost', link.everOpen ? 'TV link lost (trying)' : 'Linking to the TV', '#9fb3c8'); return; }
    B.eyes.badge('pfhost', quiet ? 'TV host (quiet)' : 'TV host', quiet ? '#9fb3c8' : '#ffd36f');
  }

  /* ---------- her words ---------- */
  let asking = null;            // the "Link me to the TV" screen is waiting for a code {until, scr}
  let pendingCode = null;       // a spoken code waiting for her "yes" {c, until}
  PH.asking = () => !!(asking && B.now() < asking.until);
  const START = /^(?:please )?(?:(?:can you |could you |will you |lets |let s )?(?:host|run|announce|be the host (?:of|for)|be the announcer (?:of|for)|be our announcer for)(?: the| a| our| this)? (?:playfeast|play feast|play fest|quiz night|quiz|tv game|tv quiz|game on the tv|party game|tv)(?: game| round| quiz| on the tv| for us| tonight)*|be (?:the |our )?(?:announcer|tv host|quiz host)(?: for (?:the )?(?:quiz|game|tv|playfeast))?|(?:link|connect|join)(?: up)? (?:to |with )?(?:the )?(?:tv|playfeast|play feast|playfeast game|quiz on the tv|tv game))(?: please| now)?$/;
  B.intent({ name: 'pfhost: start', priority: 56, match: (n) => (START.test(n) ? true : null), run: () => PH.startAsk() });
  PH.startAsk = () => {
    if (B.state.has('privateRoom')) return sayL('pfhost-private-1', "I can't host from here. Let's go back to the party first.");
    if (link && quiet) { comeBack(); return sayL('pfhost-talk-1', "I'm linked to the TV already. I'm talking again!"); }
    if (link && link.state === 'open') return sayL('pfhost-already-2', "I'm already hosting! The code is on the TV, under the robot button.");   // (SHOULD FIX 1: never the code aloud)
    openScreen();
    const last = PH.lastCode();
    asking = { until: B.now() + PH.SCREEN_MS, last: last };
    pendingCode = last ? { c: PH.parseCode(last), until: B.now() + PH.SCREEN_MS, last: true } : null;
    return sayL(last ? 'pfhost-ask-last-2' : 'pfhost-ask-1', last
      ? 'On the TV, tap the robot button for the Max code. Type it here, or say its eight letters. To use the same TV as last time, say: same TV.'
      : 'On the TV, tap the robot button for the Max code. Type it here, or say its eight letters.', { listenAfter: true });
  };
  // (QA-149 SHOULD FIX 2) only clear words: "yes" for the letters she just said (20 s), "same TV" for the last code (only
  // while the Link screen is open); a plain "okay" or "sure" never links
  const YES_RE = /^(?:yes|yeah|yep|yup|correct|thats right|that is right|yes please|yes it is|yes thats right|yes that is right|yes link it|link it)$/;
  const LAST_RE = /^(?:yes )?(?:please )?(?:use )?(?:the )?(?:same|last) (?:tv|code|one|tv code)(?: again)?(?: please)?$|^use (?:it|that) again(?: please)?$/;
  const pendingOk = () => !!(pendingCode && B.now() < pendingCode.until && (!pendingCode.last || PH.asking()));
  B.intent({ name: 'pfhost: code', priority: 74, match: (n) => { if (!PH.asking()) return null; const c = PH.lettersFrom(n); return c ? { c: c } : null; },
    run: (a) => { pendingCode = { c: a.c, until: B.now() + PH.YES_MS }; fillBox(a.c.code); return sayL('pfhost-heard-1', 'I put the letters you said in the box on my screen. Are they right?', { listenAfter: true }); } });
  B.intent({ name: 'pfhost: yes', priority: 74, match: (n) => (pendingOk() && (pendingCode.last ? LAST_RE : YES_RE).test(n) ? true : null),
    run: () => { const c = pendingCode.c; pendingCode = null; return linkNow(c.code); } });
  B.intent({ name: 'pfhost: no', priority: 74, match: (n) => (pendingOk() && !pendingCode.last && /^(?:no|nope|wrong|thats wrong|that is wrong|no thats wrong|not right)$/.test(n) ? true : null),
    run: () => { pendingCode = null; return sayL('pfhost-again-1', 'Okay. Say the eight letters again, slowly, or type them here.', { listenAfter: true }); } });
  B.intent({ name: 'pfhost: stop hosting', priority: 57, match: (n) => (link && /^(?:please )?(?:stop hosting|stop announcing|stop being (?:the |our )?(?:host|announcer)|stop the (?:tv )?(?:host|announcer)|unlink(?: from)?(?: the)? (?:tv|playfeast)|disconnect(?: from)?(?: the)? (?:tv|playfeast)|leave the (?:tv|playfeast) (?:game|room))(?: please| now)?$/.test(n) ? true : null),
    run: () => { PH.unlink('asked'); return sayL('pfhost-bye-1', "Okay, I stopped hosting. That was fun!"); } });
  B.intent({ name: 'pfhost: talk again', priority: 57, match: (n) => (link && quiet && /^(?:please )?(?:keep hosting|go on hosting|you can talk again|you can speak again|talk again|start talking again|keep announcing|start announcing again|host again|back to hosting|unmute|you can host again)(?: please| now)?$/.test(n) ? true : null),
    run: () => { comeBack(); return sayL('pfhost-talk-1', "Okay, I'm talking again!"); } });
  B.intent({ name: 'pfhost: status', priority: 30, match: (n) => (/^(?:are you (?:linked|connected|hosting)(?: to (?:the )?(?:tv|playfeast))?|what is the (?:tv|max) code|whats the (?:tv|max) code|are you (?:the )?(?:host|announcer))$/.test(n) ? true : null),
    run: () => B.say(!link ? "I'm not linked to the TV. Say: Max, host Playfeast." : link.away ? "I'm linked to the TV, but I'm being quiet, so the TV talks. Say: Max, keep hosting." : link.state === 'open' ? "Yes, I'm linked to the TV" + (quiet ? ", and I'm being quiet." : '.') : "I'm trying to reach the TV right now.") });
  // hers only (the owner gate: her face, her voice when I lie flat, her phrase). They are not "open ears" commands, so
  // the letters and her "yes" come in the short chat window after my question, where the gate checks every phrase.
  if (B.owner && B.owner.classes && B.owner.classes.ADMIN) ['pfhost: start', 'pfhost: code', 'pfhost: yes', 'pfhost: no', 'pfhost: talk again'].forEach((x) => B.owner.classes.ADMIN.add(x));

  function linkNow(code) {
    const r = PH.link(code);
    asking = null; pendingCode = null;
    if (!r.ok) return sayL('pfhost-badcode-1', r.why === 'private' ? "I can't host from here." : "That code doesn't look right. It has eight letters, like B, C, D, F, H, K, M, Q.");
    setScreenStatus('Linking to the TV (party ' + r.code.slice(0, 4) + ')...');   // (never the key on my face screen)
    setTimeout(() => { if (B.screen && B.screen.current() === 'pflink') B.screen.close('pflink'); }, ms(2500));
    return sayL('pfhost-linking-1', 'Okay! Linking to the TV.');
  }
  PH.linkNow = linkNow;

  /* ---------- the "Link me to the TV" screen (a code box; Scan where this browser reads QR codes) ---------- */
  let box = null, stat = null, screenT = null;
  function openScreen() {
    if (!B.screen) return null;
    const s = B.screen.open('pflink', { title: 'Link me to the TV', onClose: () => { asking = null; pendingCode = null; box = null; stat = null; stopScan(); clearTimeout(screenT); } });
    clearTimeout(screenT); screenT = setTimeout(() => { if (B.screen.current && B.screen.current() === 'pflink') B.screen.close('pflink'); }, PH.SCREEN_MS);
    const p = document.createElement('div'); p.className = 'b-mid';
    p.textContent = 'On the TV, tap the robot button (Max). Type the Max code you see there:';
    box = document.createElement('input');
    box.type = 'text'; box.id = 'pfCode'; box.maxLength = 12; box.autocomplete = 'off'; box.spellcheck = false;
    box.setAttribute('autocapitalize', 'characters'); box.setAttribute('autocorrect', 'off'); box.placeholder = 'BCDF-HKMQ';
    box.style.cssText = 'font:800 clamp(28px,8vmin,54px)/1.2 ui-monospace,Menlo,monospace;letter-spacing:.12em;text-transform:uppercase;width:100%;max-width:520px;box-sizing:border-box;margin:12px 0;padding:10px 14px;border-radius:14px;border:3px solid #6ff3ff;background:#0b1430;color:#fff';
    const go = document.createElement('button'); go.type = 'button'; go.className = 'b-btn'; go.textContent = 'Link to the TV';
    go.addEventListener('click', () => { const c = PH.parseCode(box.value); if (!c) { setScreenStatus('Eight letters, like BCDF-HKMQ (no vowels).'); return; } linkNow(c.code); });
    s.body.appendChild(p); s.body.appendChild(box); s.body.appendChild(go);
    const last = PH.lastCode();
    if (last) {                                            // (the key stays hidden: only the party's 4 letters, which every guest sees)
      const again = document.createElement('button'); again.type = 'button'; again.className = 'b-btn'; again.id = 'pfLast'; again.textContent = 'Same TV as last time (party ' + last.slice(0, 4) + ')';
      again.addEventListener('click', () => { const c = PH.parseCode(PH.lastCode()); if (c) linkNow(c.code); });
      s.body.appendChild(again);
    }
    const flat = !!(B.carcam && B.carcam.flat && B.carcam.flat());
    if (window.BarcodeDetector && !flat && B.host.video) {   // (iPhone Safari has no QR reader for web pages: typing works everywhere)
      const sc = document.createElement('button'); sc.type = 'button'; sc.className = 'b-btn'; sc.textContent = 'Scan the TV\'s code';
      sc.addEventListener('click', () => startScan());
      s.body.appendChild(sc);
    }
    stat = document.createElement('div'); stat.className = 'b-mid'; stat.style.minHeight = '4.2em'; stat.style.marginTop = '10px';
    s.body.appendChild(stat);
    const h = document.createElement('div'); h.className = 'b-mid'; h.style.opacity = '.8';
    h.textContent = flat ? 'Lying flat on the car: type the code, or say its 8 letters, like "B C D F, H K M Q".' : 'Or say its 8 letters, like "B C D F, H K M Q".';
    s.body.appendChild(h);
    return s;
  }
  function setScreenStatus(t) { if (stat) stat.textContent = t; }
  function fillBox(code) { if (box) box.value = code; setScreenStatus('I heard 8 letters (in the box). Right? Say yes, or type them.'); }   // (the box shows what she said; I never say it)
  let scanT = null;
  function stopScan() { clearInterval(scanT); scanT = null; }
  async function startScan() {
    stopScan();
    if (B.state.has('privateRoom') || !window.BarcodeDetector) return;
    let det = null; try { det = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { setScreenStatus("I can't read QR codes here. Please type the code."); return; }
    const until = B.now() + 20000;
    setScreenStatus('Show me the TV\'s Max QR code...');
    scanT = setInterval(async () => {
      if (B.now() > until || !box) { stopScan(); setScreenStatus('No code seen. Please type it.'); return; }
      try {
        const v = B.host.video; if (!v || !(v.videoWidth > 0)) return;
        const found = (await det.detect(v)) || [];
        const raw = found.map((x) => String(x.rawValue || '')).find((s) => /^\s*PFMAX\s*:/i.test(s));   // only the TV's Max code (never a link)
        const hit = raw ? PH.parseCode(raw) : null;
        if (hit) { stopScan(); fillBox(hit.code); linkNow(hit.code); }
      } catch (e) { /* keep looking */ }
    }, 400);
  }
  B.skill({ id: 'pfhost: asking', busy: () => !!scanT, stop: () => { stopScan(); } });

  /* ---------- settings (behind the owner lock) ---------- */
  if (B.settingsSection) B.settingsSection('Playfeast host (I announce the TV game)', (outer) => {
    const ui = B.ui, wrap = ui.el('div'); outer.appendChild(wrap);
    const draw = () => {
      wrap.textContent = '';
      wrap.appendChild(ui.hint('In a Playfeast party game on the TV (Quiz Night first), I read each question aloud, count down the reveal, cheer the right answers and announce the winner. I only listen to the TV: I never change the game. No Claude call. On the TV, tap the robot button, turn on "Max hosts", and type its code here. Anyone can say STOP or "Max, be quiet".'));
      if (B.owner && B.owner.lockedView && B.owner.lockedView(wrap, 'the Playfeast host', draw)) return;
      const inp = ui.el('input', { type: 'text', placeholder: 'BCDF-HKMQ', maxlength: '12', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
      inp.value = link ? link.code : PH.lastCode();
      const st = ui.hint('');
      st.style.minHeight = '4.2em';
      const show = () => { const s = PH.state(); st.textContent = !link ? 'Not linked.' : s.state === 'open' ? 'Linked to the TV (code ' + s.code + ')' + (s.quiet ? ', quiet.' : '.') + (s.gotTv ? ' The TV is talking to me.' : ' Waiting to hear the TV.') : 'Trying to reach the TV (code ' + s.code + ')...'; };
      wrap.appendChild(ui.row([inp]));
      wrap.appendChild(ui.row([ui.button('Link to the TV', () => { const c = PH.parseCode(inp.value); if (!c) { st.textContent = 'Eight letters, like BCDF-HKMQ.'; return; } PH.link(c.code); show(); }, true), ui.button('Stop hosting', () => { PH.unlink('settings'); show(); })]));
      wrap.appendChild(st);
      wrap.appendChild(ui.check("Say the players' names (their names come from their phones; off = \"look at the TV\")", 'pfHostNames', false));
      wrap.appendChild(ui.check('Read the answer choices out loud (short ones)', 'pfHostChoices', true));
      show();
    };
    draw();
  }, 47);

  B.on('state', (e) => { if (e && e.name === 'privateRoom' && e.on && link) { hushNow(); } });   // her daughter's room: quiet at once
})();
