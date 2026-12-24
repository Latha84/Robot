/*
  Max: KNOW HER BY HER VOICE (v14.8, R17; from the her-voice lab, roles-lab/hervoice/voiceid). Needs voiceid-core.js
  (loaded first), core.js, libs.js, faces.js and owner.js. Her words: "can robot also recognize me by my voice? For the
  robot to recognize me I should always stand in front of the camera to say instructions."
  - Strict owner mode takes her by her FACE OR her VOICE. Her VOICEPRINT is 512 numbers made from about 45 seconds of
    her reading (Settings, "Know me by my voice", "Teach Max my voice"; only with her own face in front of me). It is
    kept on this phone only. The sound is used in memory and thrown away, never saved, never sent, never to Claude.
    Only ONE voiceprint exists: hers. There is no way to add anyone else, and children are never added or checked.
  - While my ears are open, a quiet copy of the microphone (the "tap") keeps the last 10 seconds in memory. When a
    phrase ends, a small model (3D-Speaker CAM++, on the phone) scores it against her voiceprint:
      * above the high mark (0.65): it is her: the command is done, even when my camera can't see her;
      * clearly someone else (a low score from a clean take): the boss line;
      * in between, too short, or a noisy room: I'm not sure: "I'm not sure it's you. Look at me for a second." Her
        face then decides (or her secret phrase). In a noisy room I never say "you're not my boss" from the voice alone.
  - STOP and the stop words work for everyone, always (they never wait for any check). Settings changes still need her
    FACE (or her secret phrase), never just her voice. In her daughter's room the tap never opens and nothing is scored.
  - If anything can't run (the model, the microphone tap, no voiceprint), her face works as before.
  Honest limits: a recording of her voice can fool it (the lab test let 93% of played-back recordings in); a cold, a
  whisper, shouting or a loud room can make me unsure (then I ask her to look at me). It is a convenience, not a lock.
  Not tested on an iPhone yet: whether Safari's ears keep working while the tap holds the microphone. If the ears report
  a microphone error after the tap opens, the tap switches itself off for the day and I tell her once.
*/
(function () {
  'use strict';
  const B = window.Brain, C = window.VoiceIdCore;
  if (!B || !C || B.voiceid) return;
  const VID = B.voiceid = {};
  const O = () => B.owner;

  /* ---------- pinned files (the same fingerprints as the lab's test bench; see roles-lab/hervoice/MERGE-NOTES.md) ---------- */
  const CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
  VID.PIN = {
    ort: { url: CDN + 'ort.wasm.min.js', sri: 'sha384-6hgW9I+eQKl5CrHLstudPd4L3E2eTYHm+qNKvf4pI+RZnfBJILOHAiaalHV+trgG' },
    mjs: { url: CDN + 'ort-wasm-simd-threaded.mjs', sri: 'sha384-SyfqCcawqO3udRV2twBwYuuR4Wh7Nj/yfAxyfN6UltDOh5VTrJH4aT9HfEvthS02' },
    wasm: { url: CDN + 'ort-wasm-simd-threaded.wasm', sri: 'sha384-t24pimTffN4djMKJaYLDupLzilNBHTgwqbjacQNJObCC4RrMH4UjfZgDkwHEU04k' },
    // 3D-Speaker CAM++ (Apache-2.0), the k2-fsa sherpa-onnx export, 29.6 MB; a Hugging Face mirror (CORS ok)
    model: { url: 'https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/main/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx', sri: 'sha384-hZ33SJ/UljQonZcxv4pZfTFtdjB7lGDovdW+AUQrS2ppUlzNHgA+/tbvi4SpviOk' }
  };

  /* ---------- settings ---------- */
  VID.on = () => !!B.setting('voiceId', true);                 // "Know me by my voice too" (works only once she taught it)
  VID.high = () => B.clamp(Number(B.setting('voiceThreshold', 0.65)) || 0.65, 0.5, 0.9);   // "it is her" at or above this
  VID.LOW = 0.35;                 // below this, from a clean take: clearly someone else (the lab: other voices' middle 0.25)
  VID.CLEAN_SNR = 15;             // dB: under this the room is too noisy to say "not her" from the voice alone
  VID.CLEAN_SEC = 1.0;            // seconds of voice: shorter than this is "not sure", never "not her"
  VID.FRESH_MS = 4000;            // a verdict counts for the phrase that just ended (the final words arrive after it)
  VID.MAX_WAIT_MS = 1200;         // the gate waits at most this long for a verdict still being worked out

  /* ---------- her voiceprint (this phone only) ---------- */
  const KEY = 'voiceprint.v1';
  VID.voiceprint = () => { const v = B.store.get(KEY, null); return v && v.centroid && v.centroid.length === C.DIM && v.model === C.MODEL ? v : null; };
  VID.hasVoiceprint = () => !!VID.voiceprint();
  VID.forget = () => { B.store.del(KEY); verdicts.length = 0; B.log('voice ID: her voiceprint was deleted'); B.emit('voiceprint', { deleted: true }); };
  const saveVoiceprint = (vp) => { B.store.set(KEY, vp); B.emit('voiceprint', { made: vp.made, n: vp.n }); };

  /* ---------- the model (loaded only when it is needed) ---------- */
  let engineP = null, failedAt = -1e12;                                 // B.now() counts from page start
  VID.engineOverride = null;                                             // tests: a pretend engine
  VID.engine = () => {
    if (VID.engineOverride) return Promise.resolve(VID.engineOverride);
    if (engineP) return engineP;
    engineP = (async () => {
      const L = B.libs;
      if (!L || !L.verified) throw new Error('the library loader is missing');
      if (!window.ort) await L.script(VID.PIN.ort.url, VID.PIN.ort.sri);
      const ort = window.ort;
      if (!ort) throw new Error('the voice tool did not start');
      ort.env.wasm.numThreads = 1;                                     // no cross-origin isolation on the robot page
      ort.env.wasm.wasmPaths = { mjs: await L.blobUrl(VID.PIN.mjs.url, VID.PIN.mjs.sri, 'text/javascript'), wasm: await L.blobUrl(VID.PIN.wasm.url, VID.PIN.wasm.sri, 'application/wasm') };
      const model = await L.verified(VID.PIN.model.url, VID.PIN.model.sri);
      const E = await C.createEngine(ort, model);
      B.log('voice ID: model ready in ' + E.loadMs + ' ms');
      return E;
    })();
    engineP.catch((e) => { B.log('voice ID: the model did not load (' + ((e && e.message) || e) + '): her face is used, as before'); engineP = null; failedAt = B.now(); });
    return engineP;
  };

  /* ---------- privacy: never in her daughter's room, never for a child ---------- */
  VID.privacy = () => !!(B.state.has('privateRoom') || (B.kid && B.kid.inRoom && B.kid.inRoom()) || (B.claudeBlocked && B.claudeBlocked()));
  const kidInView = () => {                                             // the newest face look shows her daughter: no scoring
    const k = B.kid && B.kid.name ? String(B.kid.name() || '').toLowerCase() : '';
    return !!(k && lastFaces.some((n) => n === k));
  };
  let lastFaces = [];
  B.on('people-seen', (e) => { lastFaces = ((e && e.names) || []).map((n) => String(n).toLowerCase()); });

  /* ---------- can voice ID help right now? (if not: her face, as before) ---------- */
  VID.ready = () => VID.on() && VID.hasVoiceprint() && !VID.privacy() && (B.now() - failedAt > 60000);
  VID.usable = () => VID.ready() && tap.ok();

  /* ---------- the tap: a quiet copy of the microphone while the ears are open ---------- */
  let speakingNow = false, conflictDay = '';
  const tap = VID.tap = (() => {
    const T = {}; let stream = null, ctx = null, nodes = [], ring = null, rate = 48000, w = 0, filled = 0, opening = null, lastUse = 0, blocked = false;
    const SEG = { on: false, start: 0, quiet: 0, loud: 0, floor: 0.002 };
    T.ok = () => !blocked && !!stream;
    T.blocked = () => blocked;
    T.block = () => { blocked = true; T.close(); };
    T.open = () => {
      if (stream || opening || blocked || speakingNow || !VID.ready() || conflictDay === B.dayStr(0)) return opening || Promise.resolve(!!stream);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { blocked = true; return Promise.resolve(false); }
      opening = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: 1 }, video: false }).then((s) => {
        if (speakingNow || !VID.ready()) { s.getTracks().forEach((t) => t.stop()); return false; }
        stream = s; const AC = window.AudioContext || window.webkitAudioContext; ctx = new AC(); rate = ctx.sampleRate;
        ring = new Float32Array(Math.round(rate * 10)); w = 0; filled = 0;
        const src = ctx.createMediaStreamSource(s), proc = ctx.createScriptProcessor(2048, 1, 1), mute = ctx.createGain(); mute.gain.value = 0;
        proc.onaudioprocess = (ev) => onBlock(ev.inputBuffer.getChannelData(0));
        src.connect(proc); proc.connect(mute); mute.connect(ctx.destination); nodes = [src, proc, mute];
        if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(() => {});
        lastUse = B.now(); B.log('voice ID: the microphone tap is open'); return true;
      }, (e) => { blocked = true; B.log('voice ID: no microphone tap (' + ((e && e.name) || e) + '): her face is used, as before'); return false; }).then((r) => { opening = null; return r; });
      return opening;
    };
    T.close = () => {
      try { nodes.forEach((n) => n.disconnect()); } catch (e) { /* ignore */ }
      try { if (stream && stream.getTracks) stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
      try { if (ctx) ctx.close(); } catch (e) { /* ignore */ }
      stream = null; ctx = null; nodes = []; ring = null; SEG.on = false;
    };
    T.retry = () => { blocked = false; return T.open(); };
    T.idle = () => B.now() - lastUse;
    T.touch = () => { lastUse = B.now(); };
    // 2048-sample blocks: copy into the ring, and find where phrases start and end (a simple loudness rule)
    function onBlock(d) {
      if (!ring) return;
      for (let i = 0; i < d.length; i++) { ring[w] = d[i]; w = (w + 1) % ring.length; }
      filled = Math.min(ring.length, filled + d.length);
      let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * d[i];
      const r = Math.sqrt(s / d.length), blockMs = d.length / rate * 1000, t = B.now();
      if (!SEG.on && r < SEG.floor * 1.5) SEG.floor = Math.max(2e-4, 0.97 * SEG.floor + 0.03 * r);
      const on = Math.max(0.006, SEG.floor * 4), off = Math.max(0.004, SEG.floor * 2.5);
      if (!SEG.on) { if (r > on) { if (++SEG.loud >= 2) { SEG.on = true; SEG.start = t - SEG.loud * blockMs; SEG.quiet = 0; } } else SEG.loud = 0; return; }
      if (r > off) SEG.quiet = 0; else SEG.quiet += blockMs;
      const len = t - SEG.start;
      if (SEG.quiet >= 300 || len >= 8000) {
        if (len >= 8000) SEG.floor = Math.max(SEG.floor, r / 2);         // v14.8: a loud room that never goes quiet becomes the new floor
        SEG.on = false; SEG.loud = 0; lastUse = t; segmentDone(Math.min(len, 9500), SEG.start, t - SEG.quiet);
      }
    }
    T.last = (ms) => {                                                   // the last `ms` of sound from the ring (oldest first)
      if (!ring) return null;
      const n = Math.min(filled, Math.round(rate * ms / 1000)), out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = ring[(w - n + i + ring.length * 2) % ring.length];
      return { pcm: out, rate };
    };
    T.feed = onBlock;                                                    // tests: pretend microphone blocks
    T.setRate = (r) => { rate = r; ring = new Float32Array(Math.round(r * 10)); w = 0; filled = 0; stream = stream || { getTracks: () => [] }; lastUse = B.now(); };   // tests only
    return T;
  })();

  /* ---------- verdicts: one per phrase (memory only, the last 5, numbers only) ---------- */
  const verdicts = [];
  let pendingP = null, pendingStart = 0;
  VID.pending = () => pendingP;
  // the zone of one verdict: 'her', 'other' (clearly someone else, from a clean take) or 'unsure'
  VID.zone = (v) => {
    if (!v) return '';
    if (v.ok) return 'her';
    if (v.score == null || v.snrDb == null || v.snrDb < VID.CLEAN_SNR || !(v.voicedSec >= VID.CLEAN_SEC)) return 'unsure';
    return v.score < VID.LOW ? 'other' : 'unsure';
  };
  function segmentDone(lenMs, start, end) {
    if (!VID.usable() || lenMs < 500 || kidInView()) return null;
    tap.touch();
    const snd = tap.last(lenMs + 250);
    if (!snd) return null;
    const vp = VID.voiceprint();
    pendingStart = start;
    const p = pendingP = (async () => {
      const E = await VID.engine();
      const res = await E.embed(snd.pcm, snd.rate, { minVoiced: 0.5 });
      const d = C.decide(vp, res, VID.high());
      const v = { start, end, at: B.now(), ok: !!d.ok, score: d.score == null ? null : d.score, why: d.why, snrDb: res.snrDb == null ? null : res.snrDb, voicedSec: res.voicedSec || 0 };
      v.zone = VID.zone(v);
      verdicts.push(v); if (verdicts.length > 5) verdicts.shift();
      B.emit('voice-verdict', { zone: v.zone, score: v.score });     // (no sound, no words: a zone and a number)
      return v;
    })().catch((e) => { B.log('voice ID check failed: ' + ((e && e.message) || e)); return null; }).then((v) => { if (pendingP === p) pendingP = null; return v; });
    return p;
  }
  VID.segmentDone = segmentDone;                                        // tests
  VID.verdicts = () => verdicts.map((v) => Object.assign({}, v));
  const newest = () => verdicts[verdicts.length - 1] || null;
  const freshV = () => { const v = newest(); return v && B.now() - v.end <= VID.FRESH_MS ? v : null; };
  // her voice, for the phrase just heard: the newest verdict, fresh, and a match (a newer phrase still being checked,
  // e.g. someone else spoke right after her, decides by itself: so not yet)
  VID.voiceOk = () => { const v = freshV(); return !!(v && v.zone === 'her' && !(pendingP && pendingStart > v.end)); };
  // the owner gate asks this when her face did not let a command through: 'her' / 'other' / 'unsure' / '' (no verdict)
  VID.says = async () => {
    if (!VID.usable()) return '';
    if (pendingP) await Promise.race([pendingP, B.sleep(VID.MAX_WAIT_MS)]);
    const v = freshV();
    if (!v) return '';
    if (pendingP && pendingStart > v.end) return 'unsure';
    return v.zone;
  };

  /* ---------- the owner gate: her face OR her voice ---------- */
  function wrapOwner() {
    const Ow = O();
    if (!Ow || Ow.__voiceWrapped) return !!Ow;
    Ow.__voiceWrapped = true;
    const facePresent = Ow.present, canVerify = Ow.canVerify, look = Ow.look;
    VID.facePresent = facePresent;
    Ow.present = (forDrive) => facePresent(forDrive) || (VID.usable() && VID.voiceOk());
    Ow.presentBy = (forDrive) => (facePresent(forDrive) ? 'face' : VID.usable() && VID.voiceOk() ? 'voice' : '');
    Ow.voiceUsable = () => VID.usable();
    Ow.voiceSays = () => VID.says();
    // with her voiceprint, owner mode can check her even when the camera can't see
    const cv = () => canVerify() || VID.usable();
    Ow.canVerify = cv; Ow.active = cv;
    // settings changes still need her FACE (or her secret phrase): a recording of her voice must never unlock them
    Ow.verifyNow = async () => { if (!canVerify() || facePresent(false)) return true; await look(); return facePresent(false); };
    if (Ow.classes && Ow.classes.ADMIN) { Ow.classes.ADMIN.add('voiceid: forget me'); Ow.classes.ADMIN.add('voiceid: teach'); }
    return true;
  }
  VID.wrapOwner = wrapOwner;
  if (!wrapOwner()) setTimeout(wrapOwner, 0);                           // owner.js may load after this file

  /* ---------- open the tap only while the ears are open (never while I talk: an open mic makes the iPhone quieter) ---------- */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const CONFLICT = /audio-capture|not-allowed|service-not-allowed/;
  function conflict(why) {
    if (conflictDay === B.dayStr(0)) return;
    conflictDay = B.dayStr(0); tap.close();
    B.log('voice ID: my ears reported "' + why + '" with the tap open: the tap is off for today, her face is used');
    if (B.store.get('voiceConflictSaid', '') !== B.dayStr(0) && O() && O().present && VID.facePresent && VID.facePresent(false)) {
      B.store.set('voiceConflictSaid', B.dayStr(0));
      B.say("My ears and my voice check can't share the microphone on this phone, so today I know you by your face.");
    }
  }
  VID.conflict = conflict;                                               // tests
  if (SR && SR.prototype && !SR.prototype.__voiceTap) {
    const start = SR.prototype.start;
    SR.prototype.start = function () {
      try {
        if (VID.ready() && !speakingNow) {
          const me = this;
          tap.open();
          if (!me.__voiceWatch && me.addEventListener) { me.__voiceWatch = true; me.addEventListener('error', (e) => { if (tap.ok() && e && CONFLICT.test(String(e.error || ''))) conflict(e.error); }); }
        }
      } catch (e) { /* never block listening */ }
      return start.apply(this, arguments);
    };
    SR.prototype.__voiceTap = true;
  }
  B.on('speaking', (on) => { speakingNow = !!on; if (on) tap.close(); });   // (loud.js announces it for the page)
  B.on('clip', (on) => { if (on) tap.close(); });
  setInterval(() => { if (tap.ok() && (VID.privacy() || !VID.on() || !VID.hasVoiceprint() || tap.idle() > 60000)) tap.close(); }, 5000);

  /* ---------- teaching it: about 45 seconds of her reading, with HER FACE in front of me ---------- */
  const nm = () => (B.name ? B.name() : 'Max');
  VID.LINES_EN = () => ['Hello ' + nm() + ', this is Latha.', 'Today is a lovely day.', 'Please set a timer for ten minutes.', 'What is the weather like this afternoon?',
    'Read me the shopping list, please.', nm() + ', go to the kitchen and say lunch is ready.', 'Tell me in detail how the moon was made.', 'Thank you, that was really helpful.', 'Good night, sleep well.'];
  VID.LINES_TE = ['నమస్కారం, నేను లత.', 'ఈ రోజు చాలా బాగుంది.', 'దయచేసి పది నిమిషాల టైమర్ పెట్టు.'];   // (to be checked by a native speaker)
  VID.LINES_TA = ['வணக்கம், நான் லதா.', 'இன்னைக்கு ரொம்ப நல்ல நாள்.', 'தயவுசெய்து பத்து நிமிஷம் டைமர் வை.'];   // (to be checked by a native speaker)
  VID.teachLines = () => VID.LINES_EN().concat(B.setting('voiceTeachTe', false) ? VID.LINES_TE : [], B.setting('voiceTeachTa', false) ? VID.LINES_TA : []);
  VID.TAKE_MS = 4500;
  VID.recordTake = async (ms) => {
    const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    const AC = window.AudioContext || window.webkitAudioContext, ctx = new AC(), parts = []; let len = 0;
    const src = ctx.createMediaStreamSource(s), proc = ctx.createScriptProcessor(2048, 1, 1), mute = ctx.createGain(); mute.gain.value = 0;
    proc.onaudioprocess = (ev) => { const d = ev.inputBuffer.getChannelData(0); parts.push(new Float32Array(d)); len += d.length; };
    src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
    if (ctx.state === 'suspended' && ctx.resume) await ctx.resume().catch(() => {});
    await new Promise((r) => setTimeout(r, ms || VID.TAKE_MS));
    try { src.disconnect(); proc.disconnect(); mute.disconnect(); } catch (e) { /* ignore */ }
    s.getTracks().forEach((t) => t.stop());
    const rate = ctx.sampleRate; try { ctx.close(); } catch (e) { /* ignore */ }
    const pcm = new Float32Array(len); let o = 0; parts.forEach((p) => { pcm.set(p, o); o += p.length; });
    return { pcm, rate };
  };
  // her takes -> her voiceprint (at least 5 usable takes; the sound is dropped as soon as its numbers are made)
  VID.enrol = async (list, from) => {
    const E = await VID.engine();
    const embs = [], skipped = [];
    for (let i = 0; i < list.length; i++) { const r = await E.embed(list[i].pcm, list[i].rate); list[i] = null; if (r.error || r.clipped > 200) skipped.push(r.error || 'crackly'); else embs.push(r.emb); }
    if (embs.length < 5) return { ok: false, why: 'few', usable: embs.length, skipped: skipped.length };
    const vp = C.makeVoiceprint(embs, { from: from || 'takes' });
    if (vp.error) return { ok: false, why: vp.error };
    if (vp.self.mean < VID.high() + 0.05) return { ok: false, why: 'unsteady', self: vp.self };   // her own takes must clear the mark comfortably
    saveVoiceprint(vp);
    return { ok: true, n: vp.n, dropped: vp.dropped, skipped: skipped.length, self: vp.self };
  };
  // her face, right now: a FRESH look must show her (never her voice, never the secret phrase: the voiceprint must be
  // HERS). If my camera can't look this moment, her face seen in the last few seconds counts.
  const faceNow = async () => {
    const Ow = O();
    if (!Ow || !Ow.faceKnown || !Ow.faceKnown()) return false;
    const list = Ow.look ? await Ow.look() : null;
    if (list) return list.some((f) => f && Ow.isOwnerName && Ow.isOwnerName(f.name));
    return !!(VID.facePresent && VID.facePresent(false));
  };
  VID.facePresentNow = faceNow;
  let teaching = false;
  VID.teaching = () => teaching;
  // the whole teach: face check, the takes (her face is looked for after each one), then the voiceprint.
  // onLine(i, n, text) shows the line to read. Returns { ok, why, ... }.
  VID.teach = async (onLine) => {
    if (teaching) return { ok: false, why: 'busy' };
    const Ow = O();
    if (VID.privacy()) return { ok: false, why: 'private' };
    if (!Ow || !Ow.faceKnown || !Ow.faceKnown()) return { ok: false, why: 'no face' };
    if (!(await faceNow())) return { ok: false, why: 'not her' };
    teaching = true; B.state.set('voiceTeach', true);
    try {
      const lines = VID.teachLines(), takes = []; let seen = 0;
      for (let i = 0; i < lines.length; i++) {
        if (!teaching) return { ok: false, why: 'stopped' };
        if (onLine) onLine(i, lines.length, lines[i]);
        takes.push(await VID.recordTake(VID.TAKE_MS));
        if (await faceNow()) seen++;
      }
      if (seen < Math.ceil(lines.length * 0.6)) return { ok: false, why: 'face gone', seen: seen, of: lines.length };
      return await VID.enrol(takes, 'live');
    } finally { teaching = false; B.state.set('voiceTeach', false); }
  };
  B.skill({ id: 'voice ID: teaching', busy: () => teaching, stop: () => { teaching = false; } });

  /* ---------- what she says ---------- */
  VID.LINE = {
    forgot: 'Done. I forgot your voice. I will know you by your face again.',
    none: "I don't know your voice yet, so there is nothing to forget.",
    knowYes: 'Yes! I know your voice, {owner}. Your face works too.',
    knowNo: 'Not yet. Open my settings, find "Know me by my voice", and tap "Teach Max my voice". It takes about a minute.',
    knowOff: 'I know your voice, but "Know me by my voice" is switched off in my settings.',
    teach: 'Open my settings, find "Know me by my voice", and tap "Teach Max my voice". Look at me while you read the lines.'
  };
  const sayV = (k) => B.say(String(VID.LINE[k]).replace(/\{owner\}/g, (O() && O().name()) || 'Latha').replace(/Teach Max/g, 'Teach ' + nm()));
  B.intent({
    name: 'voiceid: forget me', priority: 63,
    match: (n) => (/^(?:please )?(?:delete|erase|remove|forget) (?:my|your copy of my) (?:voiceprint|voice print|voice id|voice)(?: please| now)?$|^forget (?:what )?my voice(?: sounds like)?$/.test(n) ? true : null),
    run: () => { if (!VID.voiceprint()) return sayV('none'); VID.forget(); tap.close(); return sayV('forgot'); }
  });
  B.intent({
    name: 'voiceid: do you know me', priority: 40,
    match: (n) => (/^(?:do you|can you) (?:know|recogni[sz]e) (?:me by )?my voice$|^do you know what my voice sounds like$|^(?:do you|can you) (?:know|recogni[sz]e) me by (?:my )?voice$/.test(n) ? true : null),
    run: () => sayV(!VID.hasVoiceprint() ? 'knowNo' : VID.on() ? 'knowYes' : 'knowOff')
  });
  B.intent({
    name: 'voiceid: teach', priority: 40,
    match: (n) => (/^(?:please )?(?:learn|teach (?:you|yourself)|remember) (?:my voice|what my voice sounds like)$|^(?:i want to |let me |can i )?teach you my voice$/.test(n) ? true : null),
    run: () => sayV('teach')
  });

  /* ---------- settings: "Know me by my voice" (inside the owner's settings lock) ---------- */
  B.settingsSection('Know me by my voice', (box) => {
    const ui = B.ui, Ow = O();
    const build = () => {
      box.querySelectorAll(':scope > :not(h3)').forEach((e) => e.remove());
      box.appendChild(ui.hint('With this, ' + nm() + ' knows you by your face OR your voice, so you don\'t have to stand in front of the camera to give orders. Only your voice is learned: children and guests are never added. What is kept is your voiceprint (512 numbers, not a recording), only on this phone. Honest limits: a recording of your voice could fool it, so someone playing a recording of you could give orders. A cold, a whisper or a noisy room can make me unsure; then I ask you to look at me. Your face and your secret phrase always work, and changing my settings still needs your face.'));
      box.appendChild(ui.check('Know me by my voice too', 'voiceId', true, () => build()));
      box.appendChild(ui.check('Also read 3 lines in Telugu', 'voiceTeachTe', false));
      box.appendChild(ui.check('Also read 3 lines in Tamil', 'voiceTeachTa', false));
      box.appendChild(ui.select('How sure before I take your voice', 'voiceThreshold', '0.65', [['0.6', 'Sure (0.60): fewer "look at me", a little easier to fool'], ['0.65', 'Very sure (0.65)'], ['0.7', 'Extra sure (0.70): more "look at me"']]));
      const vp = VID.voiceprint();
      box.appendChild(ui.hint(vp ? 'I know your voice: taught ' + String(vp.made).slice(0, 10) + ' from ' + vp.n + ' lines (your own lines match each other at ' + vp.self.mean + ').' : 'I don\'t know your voice yet.'));
      const status = ui.hint('');
      const teach = ui.button(vp ? 'Teach ' + nm() + ' my voice again (about a minute)' : 'Teach ' + nm() + ' my voice (about a minute)', async () => {
        teach.disabled = true;
        status.textContent = 'Look at me, please...';
        let r;
        try { r = await VID.teach((i, n, text) => { status.textContent = (i + 1) + ' of ' + n + ': read out loud now, looking at me: "' + text + '"'; }); }
        catch (e) { r = { ok: false, why: 'mic', name: (e && e.name) || String(e) }; }
        status.textContent = r.ok ? 'Done! I know your voice now (' + r.n + ' good lines).'
          : r.why === 'no face' ? 'First add your photo under "Faces at the door", then teach me your voice.'
          : r.why === 'not her' ? 'Only Latha can teach me her voice. Please look at me, then tap again.'
          : r.why === 'face gone' ? 'I lost your face while you read. Please try again, looking at me.'
          : r.why === 'private' ? 'Not here: I never listen like this in her room.'
          : r.why === 'few' ? 'I could only use ' + r.usable + ' lines. Try again in a quieter spot?'
          : r.why === 'unsteady' ? 'Your lines did not match each other well. Try again in a quiet room?'
          : r.why === 'mic' ? 'The microphone did not open (' + r.name + ').' : 'That did not work. Please try again.';
        teach.disabled = false; setTimeout(build, 3000);
      }, true);
      box.appendChild(teach);
      if (vp) box.appendChild(ui.confirmButton('Forget my voice', 'Tap again to forget it', () => { VID.forget(); tap.close(); build(); }));
      box.appendChild(status);
    };
    if (Ow && Ow.lockedView && Ow.lockedView(box, 'my voice settings', () => { box.querySelectorAll(':scope > :not(h3)').forEach((e) => e.remove()); build(); })) return;
    build();
  }, 25);
})();
