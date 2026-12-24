/*
  Max: LOUD FOR A FULL ROOM (v14.8, R14). Software only; what each part can and cannot do is in the changelog.
  1. Every sound and recorded clip (beeps, timer ends, fanfares, game sounds, her own voice clips) goes through one
     compressor + make-up gain + limiter (Web Audio): louder on average, never clipping. Loud mode adds more gain.
  2. Loud mode ("Max, speak louder" / "loud mode on", or the setting): while I talk and the wheels are PARKED, the
     microphone is let go (iOS then plays at full media volume instead of the quieter play-and-record mode), using
     navigator.audioSession where Safari has it (feature-detected; nothing breaks where it doesn't). The moment I
     finish, the session goes back to 'auto' and my ears come back as usual. A tap on my face always stops me.
     SAFETY: while the wheels move by themselves, the stop-word ears (bargeInStop) work as before: loud mode never
     lets go of the microphone then.
  3. My voice in loud mode: a little slower (clearer in a noisy room), and Claude is told to use short sentences.
     The phone's speech voice itself can't go through Web Audio, so its loudness is the phone's media volume.
  Bluetooth: iOS sends all of this to a paired speaker by itself.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.loud) return;
  const L = B.loud = {};
  L.on = () => !!B.setting('loudMode', false);
  L.set = (on) => { B.setSetting('loudMode', !!on); applyGain(); };
  L.rate = () => (L.on() ? 0.92 : 1);                 // a little slower in a noisy room
  // make-up gain after the compressor (about +4 dB normally, about +8 dB in loud mode); the limiter keeps peaks under 0 dB
  L.GAIN = { normal: 2.0, loud: 3.5 };

  /* ---------- the sound chain on the shared audio engine (Brain.audio) ---------- */
  let chain = null;
  // makeChain(ctx): the nodes, on any context (tests measure it on an offline one); build(ctx): the shared one
  L.makeChain = (ctx) => {
    const input = ctx.createGain(); input.gain.value = 1;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.25;
    const makeup = ctx.createGain(); makeup.gain.value = L.on() ? L.GAIN.loud : L.GAIN.normal;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -1.5; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
    input.connect(comp); comp.connect(makeup); makeup.connect(lim);
    const ch = { ctx: ctx, input: input, comp: comp, makeup: makeup, out: lim };
    origConnect.call(lim, ctx.destination);
    return ch;
  };
  L.build = (ctx) => { if (chain && chain.ctx === ctx) return chain; chain = L.makeChain(ctx); return chain; };
  function applyGain() { if (chain) { try { chain.makeup.gain.setTargetAtTime(L.on() ? L.GAIN.loud : L.GAIN.normal, chain.ctx.currentTime, 0.05); } catch (e) { chain.makeup.gain.value = L.on() ? L.GAIN.loud : L.GAIN.normal; } } }
  L.chain = () => chain;
  // Any sound a module sends straight to the shared engine's speakers goes through the chain instead (one place, so
  // every module's beeps and fanfares get it without each one changing). Other audio contexts are left alone.
  const AN = window.AudioNode && window.AudioNode.prototype;
  const origConnect = AN ? AN.connect : null;
  L.processing = () => B.setting('soundBoost', true) !== false;
  if (AN && origConnect && !AN.connect.__maxLoud) {
    const patched = function (dest) {
      try {
        if (chain && dest === chain.ctx.destination && this.context === chain.ctx && this !== chain.out && L.processing()) {
          const args = Array.prototype.slice.call(arguments); args[0] = chain.input;
          return origConnect.apply(this, args);
        }
      } catch (e) { /* the normal way */ }
      return origConnect.apply(this, arguments);
    };
    patched.__maxLoud = true;
    AN.connect = patched;
  }
  const baseAudio = B.audio;
  B.audio = () => { const c = baseAudio ? baseAudio() : null; if (c && (!chain || chain.ctx !== c)) { try { L.build(c); } catch (e) { B.log('loud: no sound chain (' + e.message + ')'); } } return c; };
  B.loudOut = () => { const c = B.audio(); return chain ? chain.input : (c ? c.destination : null); };
  // her recorded clips (an <audio> player): through the same chain, once per player
  const routed = new WeakSet();
  L.routeElement = (el) => {
    try {
      const c = B.audio(); if (!c || !chain || !el || routed.has(el) || !L.processing()) return false;
      const src = c.createMediaElementSource(el); src.connect(chain.input); routed.add(el); return true;
    } catch (e) { B.log('loud: clip stays direct (' + e.message + ')'); return false; }
  };

  /* ---------- the iPhone's audio session (Safari 17+: navigator.audioSession) ---------- */
  L.session = () => { try { return navigator.audioSession ? String(navigator.audioSession.type || '') : ''; } catch (e) { return ''; } };
  L.setSession = (type) => {
    try { if (navigator.audioSession && navigator.audioSession.type !== type) { navigator.audioSession.type = type; B.log('audio session: ' + type); return true; } } catch (e) { B.log('audio session refused: ' + e.message); }
    return false;
  };
  const wheelsMoving = () => { const s = B.car && B.car.status && B.car.status(); return !!(s && s.moving) || !!(B.movingSkill && B.movingSkill()); };
  L.wheelsMoving = wheelsMoving;
  // true = let go of the mic while I talk (loud mode, wheels parked). Never while the wheels move by themselves.
  L.holdMic = () => L.on() && !wheelsMoving();
  let sessionSet = false;
  L.speaking = (on) => {
    B.emit('speaking', !!on);                         // v14.8: for voiceid.js (its microphone tap closes while I talk)
    if (on && L.holdMic()) { sessionSet = L.setSession('playback') || sessionSet; }
    else if (!on && sessionSet) { L.setSession('auto'); sessionSet = false; }
  };

  /* ---------- what she says ---------- */
  B.intent({ name: 'loud: on', priority: 51, match: (n) => (/^(?:please )?(?:speak|talk) (?:louder|up|loudly)(?: please)?$|^(?:turn on |switch on )?(?:loud mode|loud voice|party loudness|party voice)(?: on)?$|^be loud(?:er)?$/.test(n) ? true : null),
    run: () => { L.set(true); return B.say('Okay! Loud mode is on. I will speak a little slower and as loud as I can.'); } });
  B.intent({ name: 'loud: off', priority: 51, match: (n) => (/^(?:turn off |switch off )?(?:loud mode|loud voice|party loudness|party voice) off$|^(?:turn off |switch off |stop )(?:the )?(?:loud mode|loud voice|party loudness|party voice)$|^(?:speak|talk) (?:normally|normal|softer|quieter)(?: please)?$|^normal voice$/.test(n) ? true : null),
    run: () => { L.set(false); return B.say('Okay, my normal voice again.'); } });

  if (B.settingsSection) B.settingsSection('Loudness', (box) => {
    const ui = B.ui;
    box.appendChild(ui.check('Loud mode for a full room (a little slower; my microphone rests while I talk when my wheels are parked)', 'loudMode', false, () => applyGain()));
    box.appendChild(ui.check('Make my sounds and recorded clips louder (no distortion)', 'soundBoost', true));
    box.appendChild(ui.check('A soft blip when I heard your question', 'heardBeep', true));
    box.appendChild(ui.hint('Turn the phone\'s volume all the way up. A Bluetooth speaker paired with this phone plays me too. While my wheels move by themselves I always keep listening for STOP.' + (L.session() ? '' : ' (This phone does not let me change its audio mode, so loud mode only changes my voice and sounds.)')));
  }, 21);
})();
