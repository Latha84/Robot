/*
  Max: HER OWN VOICE for everything I say (v14.8, R16). OFF until she turns it on (owner only).
  - Her home voice server (the art computer) makes each sentence in her cloned voice. It connects OUT to her relay
    ("mailbox") on a separate VOICE channel; the phone connects OUT too. No open ports anywhere.
  - Every sentence and every piece of audio is SEALED with the voice key (AES-128-GCM, the key from HKDF-SHA256 of the
    voice key, the same pattern as the car camera's pictures). The voice key is typed on this phone once and kept only in
    this phone's storage (never in the code, never shown again in full). Honest limit: the relay checks the key too, so
    the seal protects against mistakes, logs and anyone on the way, not against Cloudflare itself.
  - B.hervoice.speak(text, fallback): the request goes out AT ONCE (sentence 2 is on its way while sentence 1 plays);
    sentences play strictly in order, through Web Audio on Brain.audio() (loud.js's chain makes them as loud as the
    rest), a little louder (x1.3) than the clips. If a sentence's first audio is not here 900 ms after its turn came (or
    it fails), fallback(text) says that one sentence with the phone's voice and the queue goes on.
  - Server down: the phone's voice for everything, silently, and once a day I tell her: "My home voice is off right
    now, so I'm using my phone voice."
  - PRIVACY: in her daughter's room (and on the way there for an errand), with Claude blocked, nothing is sent: the
    phone's voice only. STOP: B.hervoice.cancel() stops the sound NOW and drops every sentence waiting.
  Wire format (binary frames; voice-server/README.md has the same table and a test vector):
    0-1 'H','V' | 2 version 1 | 3 kind: 1 phone->server JSON, 2 server->phone JSON, 3 server->phone audio (PCM16 LE)
    4-11 salt (8 random bytes, new each connection, per sender) | 12-15 counter (uint32 LE, from 1, per sender)
    16-19 sentence id (uint32 LE) | 20-21 chunk number (uint16 LE) | 22-23 zero | 24..end-16 sealed bytes | last 16 GCM tag
    key = HKDF-SHA256(ikm = the voice key (A-Z 0-9), salt = bytes 4-11, info = "hervoice-v1", 16 bytes)
    nonce = salt (8) + counter (4, LE); additional data = bytes 0-23. A counter that is not newer is refused.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.hervoice) return;
  const HV = B.hervoice = {};
  HV.FIRST_AUDIO_MS = 900;                          // her voice must start within this, or the phone's voice says it
  HV.STALL_MS = 4000;                                // audio stopped coming in the middle: the sentence ends there
  HV.GAIN = 1.3;                                     // her voice a little louder than the clips (loud.js does the rest)
  HV.UP_MS = 60000;                                  // "the link is up": open, and the server answered within a minute
  HV.MAX_CHARS = 400;
  const KEY_STORE = 'lathaRobot.voiceKey';           // this phone only (like the car key), never in the brain settings
  const enc = new TextEncoder(), dec = new TextDecoder();

  /* ---------- settings ---------- */
  HV.enabled = () => !!B.setting('herVoice', false);
  HV.relay = () => String(B.setting('herVoiceRelay', '') || '').trim().replace(/\/+$/, '');
  HV.channel = () => String(B.setting('herVoiceChannel', 'home') || 'home').trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32) || 'home';
  HV.canon = (k) => String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  let memKey = '';
  HV.key = () => { try { return HV.canon(localStorage.getItem(KEY_STORE) || memKey); } catch (e) { return HV.canon(memKey); } };
  HV.setKey = (k) => { k = HV.canon(k); memKey = k; try { if (k) localStorage.setItem(KEY_STORE, k); else localStorage.removeItem(KEY_STORE); } catch (e) { /* memory only */ } HV.restart(); return k.length >= 16; };
  HV.newKey = () => {                                // 20 letters/digits, no look-alikes (0 O 1 I L U)
    const A = '23456789ABCDEFGHJKMNPQRSTVWXYZ', buf = new Uint8Array(64); let out = '';
    while (out.length < 20) { crypto.getRandomValues(buf); for (const b of buf) { if (b < 240 && out.length < 20) out += A[b % 30]; } }
    return out;
  };
  HV.group = (k) => HV.canon(k).replace(/(.{4})(?=.)/g, '$1-');

  /* ---------- the seal (WebCrypto) ---------- */
  const keyCache = new Map();                        // salt hex -> CryptoKey (per voice key)
  const hex = (u8) => Array.from(u8).map((x) => x.toString(16).padStart(2, '0')).join('');
  HV.deriveKey = async (voiceKey, salt) => {
    const id = HV.canon(voiceKey) + ':' + hex(salt);
    if (keyCache.has(id)) return keyCache.get(id);
    const base = await crypto.subtle.importKey('raw', enc.encode(HV.canon(voiceKey)), 'HKDF', false, ['deriveKey']);
    const k = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: salt, info: enc.encode('hervoice-v1') }, base, { name: 'AES-GCM', length: 128 }, true, ['encrypt', 'decrypt']);
    if (keyCache.size > 32) keyCache.clear();
    keyCache.set(id, k);
    return k;
  };
  HV.header = (kind, salt, counter, sid, chunk) => {
    const h = new Uint8Array(24), v = new DataView(h.buffer);
    h[0] = 0x48; h[1] = 0x56; h[2] = 1; h[3] = kind; h.set(salt, 4);
    v.setUint32(12, counter >>> 0, true); v.setUint32(16, sid >>> 0, true); v.setUint16(20, chunk & 0xffff, true);
    return h;
  };
  // seal({voiceKey, kind, salt, counter, sid, chunk, body (Uint8Array)}) -> Uint8Array frame
  HV.seal = async (o) => {
    const h = HV.header(o.kind, o.salt, o.counter, o.sid || 0, o.chunk || 0);
    const iv = new Uint8Array(12); iv.set(o.salt, 0); new DataView(iv.buffer).setUint32(8, o.counter >>> 0, true);
    const k = await HV.deriveKey(o.voiceKey, o.salt);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, additionalData: h, tagLength: 128 }, k, o.body));
    const out = new Uint8Array(24 + ct.length); out.set(h, 0); out.set(ct, 24);
    return out;
  };
  // open(voiceKey, frame) -> {kind, salt, saltHex, counter, sid, chunk, body} or null (not ours, changed on the way, too short)
  HV.open = async (voiceKey, frame) => {
    const f = frame instanceof Uint8Array ? frame : new Uint8Array(frame);
    if (f.length < 24 + 16 || f[0] !== 0x48 || f[1] !== 0x56 || f[2] !== 1) return null;
    const v = new DataView(f.buffer, f.byteOffset, f.byteLength), salt = f.slice(4, 12), counter = v.getUint32(12, true);
    const iv = new Uint8Array(12); iv.set(salt, 0); new DataView(iv.buffer).setUint32(8, counter, true);
    try {
      const k = await HV.deriveKey(voiceKey, salt);
      const body = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv, additionalData: f.slice(0, 24), tagLength: 128 }, k, f.slice(24)));
      return { kind: f[3], salt: salt, saltHex: hex(salt), counter: counter, sid: v.getUint32(16, true), chunk: v.getUint16(20, true), body: body };
    } catch (e) { return null; }
  };

  /* ---------- the link (a WebSocket to the relay's voice channel) ---------- */
  let rx = Promise.resolve(), peerSeen = false;
  let ws = null, wsOpen = false, salt = null, counter = 0, lastHeard = -1e12, hostUp = false, info = null, retryMs = 2000, retryT = null, wantLink = false;
  const seen = new Map();                            // server salt -> its last counter (a frame that is not newer is refused)
  HV.info = () => (info ? Object.assign({}, info) : null);
  HV.linkUp = () => wsOpen && hostUp && B.now() - lastHeard < HV.UP_MS;
  HV.status = () => (!HV.enabled() ? 'off' : !HV.relay() || HV.key().length < 16 ? 'not set up' : HV.linkUp() ? 'connected' : wsOpen ? 'waiting for my home voice' : 'not connected');
  HV.url = () => { const r = HV.relay(); return r ? (/^wss?:\/\//.test(r) ? r : 'wss://' + r) + '/voice/' + HV.channel() : ''; };
  let txq = Promise.resolve(true);                   // one seal at a time, so the counters leave in rising order
  function sendJson(obj, sid) {
    if (!ws || !wsOpen || !salt) return Promise.resolve(false);
    const s0 = ws, salt0 = salt;
    const p = txq.then(async () => {
      if (ws !== s0 || !wsOpen) return false;        // the link changed meanwhile (a new salt and counter)
      const k = HV.key(); if (k.length < 16) return false;
      try {
        const frame = await HV.seal({ voiceKey: k, kind: 1, salt: salt0, counter: ++counter, sid: sid || 0, body: enc.encode(JSON.stringify(obj)) });
        if (ws === s0 && wsOpen) { s0.send(frame); return true; }
      } catch (e) { B.log('her voice: could not seal a message (' + ((e && e.message) || e) + ')'); }
      return false;
    });
    txq = p.catch(() => false);
    return p;
  }
  HV.restart = () => { closeLink(); if (HV.enabled()) connectSoon(0); };
  function closeLink() {
    wantLink = false; clearTimeout(retryT); retryT = null;
    const s = ws; ws = null; wsOpen = false; hostUp = false;
    if (s) { try { s.close(1000, 'bye'); } catch (e) { /* closed */ } }
  }
  function connectSoon(ms) { clearTimeout(retryT); retryT = setTimeout(connect, ms == null ? retryMs : ms); }
  function connect() {
    retryT = null;
    if (!HV.enabled() || !HV.url() || HV.key().length < 16 || ws) return;
    wantLink = true;
    let s;
    try { s = new (HV.WS || window.WebSocket)(HV.url(), ['robot1', HV.key()]); } catch (e) { B.log('her voice: the relay address does not look right'); return; }
    ws = s; s.binaryType = 'arraybuffer'; peerSeen = false;
    salt = crypto.getRandomValues(new Uint8Array(8)); counter = 0;
    s.onopen = () => { if (ws !== s) return; wsOpen = true; retryMs = 2000; sendJson({ c: 'hello', v: 1 }); };
    s.onmessage = (e) => { if (ws === s) rx = rx.then(() => onFrame(e.data)).catch(() => {}); };   // one at a time, in order (the counters must rise)
    s.onclose = (e) => {
      if (ws !== s) return;
      ws = null; wsOpen = false; hostUp = false;
      if (e && (e.code === 4401 || e.code === 4503)) { B.log('her voice: the relay said ' + (e.code === 4401 ? 'wrong voice key' : 'it has no voice key yet')); retryMs = 60000; }
      else if (e && (e.code === 4001 || e.code === 4403)) { B.log('her voice: the relay said ' + (e.code === 4001 ? 'too many phones on this voice channel' : 'this page may not use the voice')); retryMs = 60000; }
      failAllWaiting('link closed');
      if (wantLink && HV.enabled()) { connectSoon(retryMs); retryMs = Math.min(30000, retryMs * 2); }
    };
    s.onerror = () => { /* onclose follows */ };
  }
  async function onFrame(data) {
    if (typeof data === 'string') {                  // the relay's own small notes (not sealed): {t:'peer', host: true/false}
      try { const m = JSON.parse(data); if (m && m.t === 'peer') { peerSeen = true; hostUp = !!m.host; if (hostUp) lastHeard = B.now(); else failAllWaiting('server gone'); } } catch (e) { /* ignore */ }
      return;
    }
    const m = await HV.open(HV.key(), data);
    if (!m || (m.kind !== 2 && m.kind !== 3)) return;
    const last = seen.get(m.saltHex) || 0;
    if (m.counter <= last) return;                   // not newer: refused (a replay or a mix-up)
    seen.set(m.saltHex, m.counter); if (seen.size > 16) seen.delete(seen.keys().next().value);
    lastHeard = B.now(); if (!peerSeen) hostUp = true;   // (the relay's peer note, when it sends one, says whether the server is there)
    if (m.kind === 2) {
      let j = null; try { j = JSON.parse(dec.decode(m.body)); } catch (e) { return; }
      if (!j) return;
      if (j.t === 'info') { info = { langs: Array.isArray(j.langs) ? j.langs.map(String) : ['en'], sr: Number(j.sr) || 24000, engine: String(j.engine || '') }; return; }
      const it = items.find((x) => x.sid === (j.id >>> 0));
      if (!it) return;
      if (j.t === 'start') { it.sr = Number(j.sr) || (info && info.sr) || 24000; return; }
      if (j.t === 'end') { it.ended = true; if (Number.isFinite(Number(j.chunks))) it.total = Number(j.chunks); maybeFinish(it); return; }
      if (j.t === 'err') { it.failed = true; if (it.turn && !it.playing) useFallback(it); else maybeFinish(it); }
      return;
    }
    const it = items.find((x) => x.sid === m.sid);
    if (!it || it.done || it.fellBack) return;
    it.chunks.push({ n: m.chunk, pcm: m.body });
    it.received = (it.received || 0) + 1;
    it.lastChunkAt = B.now();
    if (it.turn) playChunks(it);
  }

  /* ---------- the sentence queue ---------- */
  let items = [], sidNext = (Math.random() * 1e6) >>> 0, ctxNodes = [], playingNow = false, clipOn = false;
  HV.speaking = () => playingNow;
  HV.busy = () => items.length > 0;
  HV.queued = () => items.map((x) => ({ sid: x.sid, text: x.text, sent: x.sent, turn: x.turn, playing: x.playing, fellBack: x.fellBack }));
  const setClip = (on) => { if (clipOn === on) return; clipOn = on; B.emit('clip', on); };
  HV.privacy = () => !!(B.state.has('privateRoom') || (B.claudeBlocked && B.claudeBlocked()) || (B.kid && B.kid.inRoom && B.kid.inRoom()));
  HV.langOk = (text) => {
    const s = B.lang && B.lang.scriptOf ? B.lang.scriptOf(text) : 'en';
    if (s === 'en') return true;                     // English letters: always (romanized Tamil and Telugu too)
    return !!(info && info.langs && info.langs.indexOf(s) >= 0);
  };
  // the page asks this before every sentence: her voice now, or the phone's voice?
  HV.active = (text) => {
    if (!HV.enabled()) return false;
    if (B.state && B.state.has && B.state.has('beatVoice')) return false;   // v14.9 (QA-149 SHOULD FIX 7): the midnight numbers and the reveal beats use the phone voice (exact timing)
    if (HV.privacy()) return false;
    if (!HV.linkUp()) { downNotice(); return false; }
    return HV.langOk(String(text || ''));
  };
  HV.speak = (text, fallback) => new Promise((resolve) => {
    text = String(text || '').trim();
    const fb = typeof fallback === 'function' ? fallback : () => Promise.resolve();
    const it = { sid: (sidNext = (sidNext + 1) >>> 0), text: text, fb: fb, resolve: resolve, chunks: [], played: 0, sources: [], sent: false, turn: false, playing: false, ended: false, failed: false, fellBack: false, done: false, sr: (info && info.sr) || 24000, endAt: 0 };
    items.push(it);
    // the request goes out at once (never in her daughter's room, never for a language the server can't say)
    if (text && text.length <= HV.MAX_CHARS && HV.enabled() && !HV.privacy() && HV.linkUp() && HV.langOk(text)) {
      it.sent = true;
      sendJson({ c: 'say', id: it.sid, text: text, lang: B.lang && B.lang.scriptOf ? B.lang.scriptOf(text) : 'en' }, it.sid).then((ok) => { if (!ok) { it.sent = false; it.failed = true; if (it.turn && !it.playing) useFallback(it); } });
    } else if (HV.enabled() && !HV.privacy() && !HV.linkUp()) downNotice();
    next();
  });
  function next() {
    const it = items[0];
    if (!it || it.turn) return;
    it.turn = true; it.turnAt = B.now();
    if (!it.sent || it.failed || !it.text) { useFallback(it); return; }
    if (it.chunks.length) { playChunks(it); return; }
    it.waitT = setTimeout(() => { if (!it.playing && !it.done && !it.fellBack) { B.log('her voice: no audio within ' + HV.FIRST_AUDIO_MS + ' ms, the phone says it'); useFallback(it); } }, HV.FIRST_AUDIO_MS);
  }
  function finish(it) {
    if (it.done) return;
    it.done = true; clearTimeout(it.waitT); clearTimeout(it.stallT);
    items = items.filter((x) => x !== it);
    if (!items.some((x) => x.playing)) { playingNow = false; setClip(false); }
    try { it.resolve(); } catch (e) { /* ignore */ }
    next();
  }
  function useFallback(it) {
    if (it.done || it.fellBack) return;
    it.fellBack = true; clearTimeout(it.waitT);
    if (it.sent) sendJson({ c: 'cancel', id: it.sid }, it.sid);   // the server can skip it
    let p;
    try { p = Promise.resolve(it.fb(it.text)); } catch (e) { p = Promise.resolve(); }
    p.then(() => finish(it), () => finish(it));
  }
  function failAllWaiting(why) { items.forEach((it) => { if (it.sent && !it.playing && !it.done) { it.failed = true; if (it.turn) useFallback(it); } }); }
  const ctx = () => { try { return B.audio ? B.audio() : null; } catch (e) { return null; } };
  let gainNode = null;
  const outNode = (c) => {
    if (!gainNode || gainNode.context !== c) { gainNode = c.createGain(); gainNode.gain.value = HV.GAIN; gainNode.connect(c.destination); }   // loud.js routes destination through its chain
    return gainNode;
  };
  let nextTime = 0;
  function playChunks(it) {
    const c = ctx();
    if (!c) { useFallback(it); return; }
    if (c.state === 'suspended' && c.resume) { try { c.resume(); } catch (e) { /* ignore */ } }
    it.chunks.sort((a, b) => a.n - b.n);
    while (it.chunks.length) {
      const ch = it.chunks.shift();
      const n = Math.floor(ch.pcm.byteLength / 2);
      if (!n) continue;
      const dv = new DataView(ch.pcm.buffer, ch.pcm.byteOffset, n * 2), buf = c.createBuffer(1, n, it.sr), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = dv.getInt16(i * 2, true) / 32768;
      const src = c.createBufferSource(); src.buffer = buf; src.connect(outNode(c));
      const at = Math.max(c.currentTime + 0.02, nextTime);
      src.start(at); nextTime = at + buf.duration; it.endAt = nextTime;
      it.sources.push(src); ctxNodes.push(src);
      src.onended = () => { it.played++; ctxNodes = ctxNodes.filter((x) => x !== src); maybeFinish(it); };
      if (!it.playing) { it.playing = true; clearTimeout(it.waitT); playingNow = true; setClip(true); }
    }
    clearTimeout(it.stallT);
    it.stallT = setTimeout(() => { if (!it.done) { B.log('her voice: the audio stopped coming'); it.ended = true; it.total = it.received || 0; maybeFinish(it); } }, HV.STALL_MS);
  }
  function maybeFinish(it) {
    if (it.done || it.fellBack) return;
    if (it.failed && !it.playing) { if (it.turn) useFallback(it); return; }
    if (it.ended && (it.total == null || (it.received || 0) >= it.total) && it.played >= it.sources.length && !it.chunks.length) finish(it);
  }
  // STOP: the sound stops NOW and nothing waiting is said (every promise ends at once)
  HV.cancel = () => {
    const had = items.length > 0;
    ctxNodes.forEach((s) => { try { s.onended = null; s.stop(); } catch (e) { /* already stopped */ } });
    ctxNodes = []; nextTime = 0;
    const all = items; items = [];
    all.forEach((it) => { it.done = true; clearTimeout(it.waitT); clearTimeout(it.stallT); try { it.resolve(); } catch (e) { /* ignore */ } });
    if (had) sendJson({ c: 'cancel', all: true });
    playingNow = false; setClip(false);
    return had;
  };
  B.on('stop-all', (e) => { if (!B.personStop || B.personStop((e && e.reason) || '')) HV.cancel(); });

  /* ---------- "my home voice is off" (once a day, to her) ---------- */
  let noticeT = null;
  HV.DOWN_LINE = "My home voice is off right now, so I'm using my phone voice.";
  function downNotice() {
    if (!HV.enabled() || !HV.relay() || HV.key().length < 16 || B.store.get('herVoiceDownDay', '') === B.dayStr(0) || noticeT) return;
    noticeT = setTimeout(() => {
      noticeT = null;
      if (HV.linkUp() || HV.privacy() || B.store.get('herVoiceDownDay', '') === B.dayStr(0)) return;
      const O = B.owner, herHere = !(O && O.setUp && O.setUp()) || !!(O.present && O.present(false));
      if (!herHere) return;                          // (only to her; tried again next time)
      const hs = B.hostState();
      if (hs.speaking || hs.thinking) { downNotice(); return; }
      B.store.set('herVoiceDownDay', B.dayStr(0));
      B.say(HV.DOWN_LINE);
    }, 1500);
  }

  /* ---------- start, and her settings (owner only) ---------- */
  B.on('setting', (e) => { if (e && /^herVoice|^\*$/.test(e.name || '')) HV.restart(); });
  setTimeout(() => { if (HV.enabled()) connectSoon(0); }, 0);
  setInterval(() => { if (HV.enabled() && !ws && !retryT && HV.url() && HV.key().length >= 16) connectSoon(0); if (ws && wsOpen) sendJson({ c: 'ping' }); }, 25000);   // keep-alive (the server answers)

  if (B.settingsSection) B.settingsSection('My own voice', (outer) => {
    const ui = B.ui, box = ui.el('div'); outer.appendChild(box);
    const draw = () => {
      box.textContent = '';
      box.appendChild(ui.hint('Max can speak in YOUR voice, made by your home voice server (the art computer). Off until you turn it on. When the server is off or slow, my phone voice speaks instead. In your daughter\'s room nothing is sent anywhere.'));
      if (B.owner && B.owner.lockedView && B.owner.lockedView(box, 'my voice', draw)) return;
      box.appendChild(ui.check('Speak in my voice', 'herVoice', false, draw));
      const relay = ui.el('input', { type: 'text', autocomplete: 'off', placeholder: 'wss://robot-relay.<your-name>.workers.dev' }); relay.value = HV.relay();
      const chan = ui.el('input', { type: 'text', autocomplete: 'off', placeholder: 'home' }); chan.value = HV.channel();
      const key = ui.el('input', { type: 'password', autocomplete: 'off', placeholder: 'the voice key (letters and numbers)' });
      box.appendChild(ui.el('label', { text: 'Voice server address (your relay)' })); box.appendChild(relay);
      box.appendChild(ui.el('label', { text: 'Voice channel' })); box.appendChild(chan);
      box.appendChild(ui.el('label', { text: 'Voice key' })); box.appendChild(key);
      const k = HV.key(), st = ui.hint('');
      const show = () => { st.textContent = 'Voice key: ' + (k.length >= 16 ? 'saved (ends in ' + k.slice(-4) + ')' : 'not set') + '. Now: ' + HV.status() + (info ? ' (' + (info.engine || 'voice') + ', ' + info.langs.join('/') + ')' : '') + '.'; };
      show();
      box.appendChild(ui.row([ui.button('Save', () => {
        B.setSetting('herVoiceRelay', String(relay.value || '').trim()); B.setSetting('herVoiceChannel', String(chan.value || 'home').trim());
        if (key.value.trim()) { const ok = HV.setKey(key.value); key.value = ''; st.textContent = ok ? 'Saved. The key stays only on this phone.' : 'The key needs at least 16 letters and numbers.'; return; }
        HV.restart(); show();
      }), ui.button('Make a new voice key', () => { const nk = HV.newKey(); HV.setKey(nk); const kb = ui.hint('New voice key (shown once, for 90 seconds; no screenshot, no photo): ' + HV.group(nk) + '. Put the same key on your voice server and in the relay.'); box.appendChild(kb); setTimeout(() => kb.remove(), 90000); }),
      ui.button('Test my voice', async () => {
        const line = 'Hello! This is my own voice.';
        if (!HV.active(line)) { st.textContent = 'My home voice is not connected (' + HV.status() + ').'; return; }
        let fell = false;
        await HV.speak(line, () => { fell = true; return Promise.resolve(); });
        st.textContent = fell ? 'My home voice did not answer in time.' : 'That was your voice from the home server.';
      }), ui.confirmButton('Remove voice key', 'Tap again to remove', () => { HV.setKey(''); draw(); })]));
      box.appendChild(st);
    };
    draw();
  }, 24);
})();
