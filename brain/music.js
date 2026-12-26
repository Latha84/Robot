/*
  Latha's Robot: MUSIC + DANCING (feature E).
  "Robot, play Jingle Bells" ->
    1. her own list (Settings: "Name | YouTube link | beats per minute"), 2. songs saved on this phone,
    3. songs found before, 4. a Claude web search for the YouTube video (about 1 cent each, max 15 a day).
  YouTube plays in a small VISIBLE window on my face (YouTube needs a visible player; no audio-only tricks), my face
  gets smaller above it and my eyes bob to the beat. Songs saved on the phone play sound-only with dancing eyes,
  and I hear their real beats (so the car dances on the beat). For YouTube I can't hear the sound inside the window,
  so the dance uses a tempo guess.
  Voice: pause, play / continue, next, stop the music, louder, quieter, volume 5, what song is this, dance, stop dancing.
  iPhone note: Safari may need ONE tap on the video to start the sound; after that, voice control should work.
  The YouTube window is the privacy-enhanced youtube-nocookie.com player, controlled by messages (no Google script on this page).
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.music) return;
  const M = B.music = {};
  let now = null;                   // {kind: 'youtube'|'file', title, id, bpm, video}
  let full = false;                 // video mode: the player fills the screen (small eyes in the corner)
  let volume = 80, paused = false;
  let queue = [];                   // what "next" plays

  /* ---------- the YouTube window ---------- */
  let box = null, frame = null, titleEl = null, ytState = -1, ytReady = false, ytListenTimer = null, startTimer = null;
  // The window sits under my (smaller) eyes and never covers them: its width also follows the screen height.
  const CSS = '#bMusic{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 34px);transform:translateX(-50%);width:min(72vw,620px,calc(62vh * 1.7778));z-index:6;display:none}' +
    '#bMusic.show{display:block}#bMusic .b-frame{position:relative;width:100%;aspect-ratio:16/9;border-radius:16px;overflow:hidden;border:3px solid #ff9be0;box-shadow:0 0 30px rgba(255,155,224,.55);background:#000}' +
    '#bMusic iframe{position:absolute;inset:0;width:100%;height:100%;border:0}#bMusic .b-title{margin-top:6px;text-align:center;font:700 clamp(14px,3.4vmin,22px)/1.2 -apple-system,"Segoe UI",sans-serif;color:#ffd9f3}' +
    'body.b-music #status{left:auto;right:10px;transform:none;font-size:15px;padding:5px 12px}' +
    '#bMusic.b-full{left:0;right:0;top:0;bottom:0;transform:none;width:auto;padding:calc(env(safe-area-inset-top) + 4px) 8px calc(env(safe-area-inset-bottom) + 4px);background:#000;z-index:8}' +
    '#bMusic.b-full .b-frame{height:calc(100% - 34px);aspect-ratio:auto;border-width:2px}#bMusic.b-full .b-x{right:12px;top:calc(env(safe-area-inset-top) + 10px)}' +
    '#bMusic .b-x{position:absolute;right:-12px;top:-12px;width:40px;height:40px;border-radius:50%;border:2px solid #ff9be0;background:#1a0f22;color:#fff;font:700 22px/1 sans-serif;z-index:2}';
  function ensureBox() {
    if (box) return box;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    box = document.createElement('div'); box.id = 'bMusic';
    box.innerHTML = '<div class="b-frame"></div><button class="b-x" type="button" aria-label="Stop the music">x</button><div class="b-title"></div>';
    document.body.appendChild(box);
    titleEl = box.querySelector('.b-title');
    box.querySelector('.b-x').addEventListener('click', (e) => { e.stopPropagation(); M.stop(); });
    return box;
  }
  // (tests swap these for a pretend player)
  M.config = { origin: 'https://www.youtube-nocookie.com', embed: 'https://www.youtube-nocookie.com/embed/', allowed: /^https:\/\/www\.youtube(-nocookie)?\.com$/ };
  const post = (func, args) => { if (frame && frame.contentWindow) frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: func, args: args || [] }), M.config.origin); };
  M._post = post;
  window.addEventListener('message', (e) => {
    if (!M.config.allowed.test(e.origin) || !frame || e.source !== frame.contentWindow) return;
    let d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (x) { return; }
    if (!d || !d.event) return;
    if (/^(onReady|initialDelivery|infoDelivery|onStateChange)$/.test(d.event)) { ytReady = true; clearInterval(ytListenTimer); }
    if (d.event === 'initialDelivery' && d.info && d.info.playerState != null) ytState = d.info.playerState;
    if (d.event === 'onStateChange') ytState = d.info;
    if (d.event === 'infoDelivery' && d.info) {
      if (d.info.playerState != null) ytState = d.info.playerState;
      if (d.info.videoData && d.info.videoData.title && now && now.kind === 'youtube') { now.title = d.info.videoData.title; if (titleEl) titleEl.textContent = now.title; }
    }
    if (d.event === 'onError') { B.log('YouTube could not play this one (' + d.info + ')'); tryNextCandidate(); }
    if (ytState === 1) { clearTimeout(startTimer); paused = false; }
    if (ytState === 0) { if (now && now.video && !queue.length) { M.stop(true); B.say(B.vary('videoEnd', ["That's the end!", 'All done! Want another one?', 'The end! That was fun.'])); } else M.next(true); }   // ended: never something unrelated
  });
  let candidates = [];
  function tryNextCandidate() {
    const id = candidates.shift();
    if (id) { loadYouTube({ id: id, title: now && now.title, bpm: now && now.bpm }); return; }
    B.say("Sorry, that song won't play here. Try another one!");
    M.stop(true);
  }
  function loadYouTube(song) {
    ensureBox();
    stopFile();
    now = { kind: 'youtube', id: song.id, title: song.title || 'YouTube', bpm: song.bpm || 110, video: !!song.video };
    titleEl.textContent = now.title;
    const src = M.config.embed + encodeURIComponent(song.id) + '?enablejsapi=1&playsinline=1&autoplay=1&rel=0&modestbranding=1&iv_load_policy=3&origin=' + encodeURIComponent(location.origin);
    if (frame && ytReady) { post('loadVideoById', [song.id]); post('setVolume', [volume]); }
    else {
      const holder = box.querySelector('.b-frame'); holder.textContent = '';
      frame = document.createElement('iframe');
      frame.allow = 'autoplay; encrypted-media; picture-in-picture';
      frame.setAttribute('allowfullscreen', '');
      frame.title = 'Music';
      frame.src = src;
      ytReady = false; ytState = -1;
      frame.addEventListener('load', () => {
        clearInterval(ytListenTimer);
        let n = 0;
        const hello = () => { if (frame && frame.contentWindow) frame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), M.config.origin); };
        hello();
        ytListenTimer = setInterval(() => { if (!frame || ytReady || ++n > 20) return clearInterval(ytListenTimer); hello(); }, 250);
        post('setVolume', [volume]);
      });
      holder.appendChild(frame);
    }
    box.classList.add('show');
    M.setFull(!!song.video);
    showPlaying(true);
    // Safari may block the sound until someone taps the video once
    clearTimeout(startTimer);
    startTimer = setTimeout(() => {
      if (now && now.kind === 'youtube' && ytState !== 1) {
        B.caption('Tap the video once to start the music!');
        if (B.eyes) B.eyes.look(0, 0.8, 3000);
        B.say('Tap the video to start the music!');
      }
    }, 3500);
  }

  /* ---------- songs saved on this phone (sound only) ---------- */
  let audio = null, actx = null, analyser = null, srcNode = null, beatTimer = null;
  const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
  function ensureAudio() {
    if (!audio) { audio = new Audio(); audio.setAttribute('playsinline', ''); audio.preload = 'auto'; audio.addEventListener('ended', () => M.next(true)); }
    return audio;
  }
  B.onUnlock(() => {
    const a = ensureAudio(); a.src = SILENT; const p = a.play(); if (p && p.catch) p.catch(() => {});
    try { if (!actx) actx = (B.audio ? B.audio() : new (window.AudioContext || window.webkitAudioContext)()); if (actx.state === 'suspended') actx.resume(); } catch (e) { actx = null; }
  });
  function wireAnalyser() {
    try {
      if (!actx) actx = (B.audio ? B.audio() : new (window.AudioContext || window.webkitAudioContext)());
      if (actx.state === 'suspended') actx.resume();
      if (!srcNode) { srcNode = actx.createMediaElementSource(ensureAudio()); analyser = actx.createAnalyser(); analyser.fftSize = 1024; analyser.smoothingTimeConstant = 0.2; srcNode.connect(analyser); analyser.connect(actx.destination); }
    } catch (e) { B.log('beat listening not available: ' + e.message); analyser = null; }
  }
  // Beat finder: a jump in the low (drum) sounds compared to the last second.
  const beats = M.beats = { hist: [], times: [], last: -1e9, bpm: 0 };
  M.beatStep = (energy, t) => {
    beats.hist.push(energy); if (beats.hist.length > 43) beats.hist.shift();
    const avg = beats.hist.reduce((a, x) => a + x, 0) / beats.hist.length;
    if (energy > avg * 1.3 && energy > 40 && t - beats.last > 280) {
      if (beats.last > 0 && t - beats.last < 2000) { beats.times.push(t - beats.last); if (beats.times.length > 12) beats.times.shift(); }
      beats.last = t;
      if (beats.times.length >= 4) {
        const s = beats.times.slice().sort((a, b) => a - b), med = s[Math.floor(s.length / 2)];
        let bpm = 60000 / med; while (bpm < 70) bpm *= 2; while (bpm > 170) bpm /= 2;
        beats.bpm = Math.round(bpm);
      }
      onBeat(Math.min(1.4, energy / Math.max(1, avg)));
      return true;
    }
    return false;
  };
  function listenForBeats() {
    clearInterval(beatTimer);
    if (!analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    const hz = (actx.sampleRate || 44100) / analyser.fftSize;
    const lo = Math.max(1, Math.floor(45 / hz)), hi = Math.max(lo + 1, Math.ceil(180 / hz));
    beatTimer = setInterval(() => {
      if (!now || now.kind !== 'file' || paused) return;
      analyser.getByteFrequencyData(data);
      let e = 0; for (let i = lo; i <= hi; i++) e += data[i];
      M.beatStep(e / (hi - lo + 1), B.now());
    }, 25);
  }
  function stopFile() { if (audio && !audio.paused) { try { audio.pause(); } catch (e) { /* ignore */ } } clearInterval(beatTimer); if (audio && audio._url) { URL.revokeObjectURL(audio._url); audio._url = null; } }
  async function playFile(song) {
    hideBox();
    const a = ensureAudio();
    wireAnalyser();
    stopFile();
    now = { kind: 'file', id: song.id, title: song.name, bpm: 0 };
    beats.hist = []; beats.times = []; beats.bpm = 0;
    const url = URL.createObjectURL(song.blob);
    a._url = url; a.src = url; a.volume = volume / 100;
    try { await a.play(); } catch (e) { B.log('song did not start: ' + e.message); B.say('Tap my face, then ask me again!'); return; }
    paused = false;
    showPlaying(false);
    listenForBeats();
  }
  // the phone's song database
  const DBN = 'lathaRobotMusic';
  const db = () => new Promise((resolve, reject) => { const r = indexedDB.open(DBN, 1); r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' }); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  M.songs = async () => { try { const d = await db(); return await new Promise((res) => { const q = d.transaction('songs').objectStore('songs').getAll(); q.onsuccess = () => res(q.result || []); q.onerror = () => res([]); }); } catch (e) { return []; } };
  M.addSongs = async (files) => {
    const d = await db();
    await new Promise((res, rej) => { const t = d.transaction('songs', 'readwrite'); files.forEach((f) => t.objectStore('songs').put({ id: f.name + '|' + f.size, name: f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim(), blob: f, addedAt: Date.now() })); t.oncomplete = res; t.onerror = () => rej(t.error); });
  };
  M.removeAllSongs = () => new Promise((res) => { const r = indexedDB.deleteDatabase(DBN); r.onsuccess = r.onerror = r.onblocked = () => res(); });

  /* ---------- the eyes and the car on the beat ---------- */
  let dancing = false, danceUntil = 0, danceStep = 0, beatCount = 0, tempoTimer = null, lastDanceMove = 0, danceNet = 0, danceTurn = 0;
  // A small, slow, SAFE dance (12/22): a wiggle, a little turn and back, a little step forward and back.
  // Every step is undone by the next one, so I stay in about the same spot (well inside half a meter).
  M.PATTERN = ['l', 'r', 'l', 'r', 'R', 'L', 'f', 'b'];      // R/L = the little turn (longer), f/b = one short step
  M.DANCE = { wiggleMs: 220, turnMs: 400, stepMs: 300, spinSpeed: 40, stepSpeed: 35 };
  M.danceNet = () => ({ steps: danceNet, turn: danceTurn });
  function onBeat(strength) {
    if (B.eyes) B.eyes.beat(strength);
    beatCount++;
    if (!dancing) return;
    if (B.now() > danceUntil) { M.dance(false); B.say('Phew! That was fun!'); return; }
    if (beatCount % 2) return;
    const t = B.now();
    if (t - lastDanceMove < 260) return;
    if (!M.danceAllowed()) { M.dance(false); return; }
    let k = M.PATTERN[danceStep % M.PATTERN.length];
    const st = B.car.status();
    const near = st.dist != null && st.dist > 0 && st.dist < 35;
    if ((k === 'f' && (near || danceNet > 0)) || (k === 'b' && danceNet <= 0)) { danceStep++; k = M.PATTERN[danceStep % M.PATTERN.length]; if (k === 'f' || k === 'b') { danceStep++; return; } }
    danceStep++;
    const D = M.DANCE, dir = k.toLowerCase();
    const ms = k === 'f' || k === 'b' ? D.stepMs : k === 'R' || k === 'L' ? D.turnMs : D.wiggleMs;
    if (k === 'f') danceNet++; else if (k === 'b') danceNet--;
    else danceTurn += (dir === 'r' ? 1 : -1) * ms;
    lastDanceMove = t;
    B.car.send({ c: 'move', dir: dir, speed: k === 'f' || k === 'b' ? D.stepSpeed : D.spinSpeed, ms: ms }, 'brain');
  }
  M._beat = (s) => onBeat(s == null ? 1 : s);         // tests: one beat
  // Dancing moves the car: only in owner mode, or when she said "let them drive" (owner.js). Never on a table (Wave 1).
  // (v14.6, polish #7: in friends mode SHE may: her face fresh and in front, as the owner gate's drive rule; a dance she
  //  started goes on to its end even if she steps out of view)
  const herHere = () => !!(B.owner && B.owner.present && B.owner.present(true));
  let herDance = false;
  M.danceAllowed = () => !B.owner || !B.owner.active() || (B.owner.mode() === 'owner' && !(B.owner.partyOpen && B.owner.partyOpen())) || B.owner.letDrive() || herHere() || (dancing && herDance);   // v14.10: at the party "owner mode" is not "it is her"
  M.onTable = () => !!(B.sensors && B.sensors.table && B.sensors.table());
  let freeTimer = null;
  M.dance = (on, ms) => {
    if (on && !dancing) herDance = herHere();
    dancing = !!on && B.car.available() && B.setting('carDance', true) && M.danceAllowed() && !M.onTable();
    if (!dancing) herDance = false;
    danceUntil = B.now() + (ms || 2 * 60000);
    if (dancing) { danceNet = 0; danceTurn = 0; danceStep = 0; }
    B.state.set('dancing', dancing);
    if (B.eyes) B.eyes.badge('dance', dancing ? 'Dancing' : null, '#ff9be0');
    if (!dancing) { clearInterval(freeTimer); freeTimer = null; if (!now && B.eyes) B.eyes.tempo(0); }
    if (!on) B.car.stop('dance over');
    return dancing;
  };
  B.skill({ id: 'dance', moves: true, busy: () => dancing, stop: () => M.dance(false) });
  // Wave 1 (NB-6): "Bujji, dance" with no song playing: the same safe dance to a fixed 110 beat for 30 seconds
  M.FREE_BPM = 110; M.FREE_MS = 30000;
  M.freeDance = (ms) => {
    if (!M.dance(true, ms || M.FREE_MS)) return false;
    if (B.eyes) B.eyes.tempo(M.FREE_BPM);
    clearInterval(freeTimer);
    freeTimer = setInterval(() => { if (!dancing) { clearInterval(freeTimer); freeTimer = null; return; } onBeat(0.9); }, 60000 / M.FREE_BPM);
    return true;
  };
  // Wave 1 (NB-6): every celebration is the SAFE kind (B.celebrate in core.js: in place, 40% or less, owner rule, never on a table)
  M.celebrate = (kind) => B.celebrate(kind);
  function showPlaying(isVideo) {
    B.state.set('music', true, { title: now && now.title });
    ensureBox();                                     // (adds the styles)
    document.body.classList.toggle('b-music', !!isVideo);   // the status words move to the corner, out of my eyes' way
    if (B.eyes) { B.eyes.state('music'); B.eyes.layout(isVideo ? 'music' : 'normal'); B.eyes.badge('music', 'Music: ' + ((now && now.title) || '').slice(0, 28), '#ff9be0'); }
    // "Dance by myself when a song starts" (off by default: only on the floor, never on a table)
    if (!dancing && !(now && now.video) && B.setting('autoDance', false) && !(B.sensors && B.sensors.table && B.sensors.table())) setTimeout(() => { if (now && !dancing && M.dance(true) && B.eyes) B.eyes.mood('wiggle'); }, 1500);
    clearInterval(tempoTimer);
    if (isVideo) {                                   // no sound access inside the video: dance to a tempo guess
      const bpm = (now && now.bpm) || 110;
      if (B.eyes) B.eyes.tempo(bpm);
      tempoTimer = setInterval(() => { if (now && now.kind === 'youtube' && ytState === 1 && !paused) onBeat(0.9); }, 60000 / bpm);
    } else if (B.eyes) B.eyes.tempo(0);
  }
  function hideBox() { if (box) box.classList.remove('show'); document.body.classList.remove('b-music'); if (B.eyes) B.eyes.layout('normal'); }

  /* ---------- finding a song ---------- */
  const words = (s) => B.norm(s).replace(/\b(the|a|an|song|music|by|please|video)\b/g, ' ').split(' ').filter(Boolean);
  const like = (a, b) => { const A = words(a), Bw = words(b); if (!A.length || !Bw.length) return 0; const hit = A.filter((w) => Bw.indexOf(w) >= 0).length; return hit / Math.max(A.length, 1); };
  M.ytId = (s) => { const m = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(String(s || '')); return m ? m[1] : ''; };
  M.myList = () => String(B.setting('songList', '') || '').split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((p) => p[0] && M.ytId(p[1])).map((p) => ({ name: p[0], id: M.ytId(p[1]), bpm: Number(p[2]) || 0 }));
  M.find = async (q) => {
    const list = M.myList();
    let best = null, score = 0;
    list.forEach((s) => { const k = like(q, s.name); if (k > score) { score = k; best = { kind: 'youtube', id: s.id, title: s.name, bpm: s.bpm }; } });
    const files = await M.songs();
    files.forEach((s) => { const k = like(q, s.name); if (k > score) { score = k; best = { kind: 'file', song: s, title: s.name }; } });
    if (best && score >= 0.6) return best;
    const cache = B.store.get('songCache', {});
    const ck = words(q).join(' ');
    if (cache[ck]) return { kind: 'youtube', id: cache[ck].id, title: cache[ck].title, bpm: cache[ck].bpm, more: cache[ck].more || [] };
    return M.search(q);
  };
  const searchCap = B.cap('songSearch', 15);
  M.search = async (q, video) => {
    const key = B.talk && B.talk.key();
    if (!key) return null;
    if (!searchCap.ok()) { B.log('song search: daily limit reached'); return { kind: 'limit' }; }
    searchCap.use();
    const kid = B.setting('kidSafeSongs', true);
    const ask = (type) => B.talk.once({
      key: key, maxTokens: 400,
      system: (video ? 'You find videos on YouTube for a family robot (kids may be watching). Use web search once. Reply with ONLY: up to 3 YouTube video links, one per line, best first.'
        : 'You find songs on YouTube for a family robot. Use web search once. Reply with ONLY: up to 3 YouTube video links, one per line, best first, then a last line "BPM: <the song\'s approximate tempo>".') +
        (kid ? ' Pick official or family-friendly videos. If it is not suitable for children, reply only "NONE".' : ''),
      content: (video ? 'Find a YouTube video for: "' : 'Find the YouTube video for this song: "') + q.slice(0, 120) + '"',
      tools: [{ type: type, name: 'web_search', max_uses: 1, allowed_domains: ['youtube.com'] }]
    });
    let r;
    try { r = await ask('web_search_20260318'); }
    catch (e) { if (e && e.status === 400) { try { r = await ask('web_search_20250305'); } catch (e2) { B.log('song search failed: ' + (e2.kind || e2.msg)); return null; } } else { B.log('song search failed: ' + (e.kind || e.msg)); return null; } }
    if (/^\s*NONE\s*$/i.test(r.text)) return { kind: 'none' };
    const ids = [];
    (r.text.match(/https?:\/\/\S+/g) || []).forEach((u) => { const id = M.ytId(u); if (id && ids.indexOf(id) < 0) ids.push(id); });
    // backup: the search results themselves
    (r.content || []).forEach((b) => { if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) b.content.forEach((x) => { const id = M.ytId(x.url); if (id && ids.indexOf(id) < 0) ids.push(id); }); });
    if (!ids.length) return null;
    const bpm = Number((/BPM:\s*(\d{2,3})/i.exec(r.text) || [])[1]) || 110;
    const cache = B.store.get('songCache', {});
    cache[(video ? 'video: ' : '') + words(q).join(' ')] = { id: ids[0], title: q, bpm: bpm, more: ids.slice(1) };
    const keys = Object.keys(cache); if (keys.length > 60) delete cache[keys[0]];
    B.store.set('songCache', cache);
    return { kind: 'youtube', id: ids[0], title: q, bpm: bpm, more: ids.slice(1) };
  };

  /* ---------- videos: "show me ...", "play a cartoon" (full screen, small eyes in the corner) ---------- */
  M.myVideos = () => String(B.setting('videoList', '') || '').split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((p) => p[0] && M.ytId(p[1])).map((p) => ({ name: p[0], id: M.ytId(p[1]) }));
  M.playVideo = async (q) => {
    q = String(q || '').trim();
    let pickV = null;
    if (!q || /^(a |some |any )?(cartoons?|kids? (?:show|video)s?|video|videos)$/.test(B.norm(q))) {
      const vids = M.myVideos();
      if (vids.length) { queue = vids.sort(() => Math.random() - 0.5).map((v) => ({ kind: 'youtube', id: v.id, title: v.name, video: true })); pickV = queue.shift(); }
      else q = 'a popular, gentle cartoon episode for young children';
    }
    if (!pickV) {
      let best = null, score = 0;
      M.myVideos().concat(M.myList()).forEach((v) => { const k = like(q, v.name); if (k > score) { score = k; best = v; } });
      if (best && score >= 0.6) pickV = { kind: 'youtube', id: best.id, title: best.name, video: true };
    }
    if (!pickV) {
      const cache = B.store.get('songCache', {}), ck = 'video: ' + words(q).join(' ');
      if (cache[ck]) pickV = { kind: 'youtube', id: cache[ck].id, title: cache[ck].title, more: cache[ck].more || [], video: true };
    }
    if (!pickV) {
      B.caption('Looking for ' + q + '...');
      const mark = B.stopMark ? B.stopMark() : 0;
      const f = await M.search(q, true);
      if (B.stoppedSince && B.stoppedSince(mark)) return 'stopped';   // v14.7
      if (!f) { B.say("I couldn't find that video. Try saying it another way!"); return 'not found'; }
      if (f.kind === 'limit') { B.say("I've looked up lots of things today! Let's watch one from my list."); return 'limit'; }
      if (f.kind === 'none') { B.say("Let's pick a different video!"); return 'not kid friendly'; }
      pickV = Object.assign(f, { video: true });
    }
    paused = false;
    candidates = (pickV.more || []).slice();
    loadYouTube(pickV);
    return 'playing ' + pickV.title;
  };
  M.setFull = (on) => {
    full = !!on && !!now;
    if (box) box.classList.toggle('b-full', full);
    if (B.screen) B.screen.mini(full);
    if (B.eyes) B.eyes.layout(full ? 'normal' : (now && now.kind === 'youtube' ? 'music' : 'normal'));
  };
  M.videoFull = () => full && !!now;
  M.isVideo = () => !!(now && now.video);
  B.wantOpenEars(() => !!now && now.kind === 'youtube');   // "pause", "louder", "stop" work without "Bujji" while something plays

  /* ---------- play / pause / next / stop / volume ---------- */
  M.play = async (q) => {
    q = String(q || '').trim();
    if (!q || /^(some |a |any |my |the )?(music|song|songs|tune|tunes)$/.test(B.norm(q))) {
      const mine = M.myList(), files = await M.songs();
      const all = mine.map((s) => ({ kind: 'youtube', id: s.id, title: s.name, bpm: s.bpm })).concat(files.map((s) => ({ kind: 'file', song: s, title: s.name })));
      if (!all.length) { B.say('Tell me a song name, like: Robot, play Jingle Bells!'); return 'no saved songs'; }
      queue = all.sort(() => Math.random() - 0.5);
      return start(queue.shift());
    }
    B.caption('Looking for ' + q + '...');
    const mark = B.stopMark ? B.stopMark() : 0;
    const found = await M.find(q);
    if (B.stoppedSince && B.stoppedSince(mark)) return 'stopped';   // v14.7: a STOP while I looked: no song starts by itself
    if (!found) { B.say("I couldn't find that song. Try saying it another way!"); return 'not found'; }
    if (found.kind === 'limit') { B.say("I've looked up lots of songs today! Let's play one from my list."); return 'limit'; }
    if (found.kind === 'none') { B.say("Let's pick a different song!"); return 'not kid friendly'; }
    return start(found);
  };
  function start(song) {
    if (!song) return 'nothing';
    paused = false;
    if (song.kind === 'file') return playFile(song.song).then(() => 'playing ' + song.title);
    candidates = (song.more || []).slice();
    loadYouTube(song);
    return 'playing ' + song.title;
  }
  M.pause = () => { if (!now) return; paused = true; if (now.kind === 'youtube') post('pauseVideo'); else if (audio) audio.pause(); };
  M.resume = () => { if (!now) return false; paused = false; if (now.kind === 'youtube') post('playVideo'); else if (audio) audio.play().catch(() => {}); return true; };
  M.next = async (ended) => {
    if (queue.length) return start(queue.shift());
    if (ended) { M.stop(true); return; }
    B.say('That was my last song! Ask me for another one.');
  };
  M.stop = (quiet) => {
    clearTimeout(startTimer); clearInterval(tempoTimer);
    if (now && now.kind === 'youtube') post('stopVideo');
    stopFile();
    if (frame) { frame.remove(); frame = null; ytReady = false; }
    full = false; if (box) box.classList.remove('b-full'); if (B.screen) B.screen.mini(false);
    hideBox();
    now = null; paused = false; queue = [];
    M.dance(false);
    B.state.set('music', false);
    if (B.eyes) { B.eyes.state('waiting'); B.eyes.tempo(0); B.eyes.badge('music', null); }
    if (!quiet) B.log('music stopped');
  };
  M.setVolume = (v) => {
    volume = B.clamp(Math.round(v), 0, 100);
    if (now && now.kind === 'youtube') post('setVolume', [volume]);
    if (audio) audio.volume = volume / 100;
  };
  M.playing = () => !!now;
  M.title = () => (now ? now.title : '');
  // Turn the music down while someone talks to me, so I can hear them.
  let duckTimer = null;
  M.duck = () => {
    if (!now) return;
    const v = volume;
    if (now.kind === 'youtube') post('setVolume', [Math.min(v, 20)]); else if (audio) audio.volume = Math.min(v, 20) / 100;
    clearTimeout(duckTimer);
    duckTimer = setTimeout(() => { if (now) M.setVolume(v); }, 6000);
  };
  B.on('heard', (h) => { if (now && /\b(robot|robo)\b/.test(h.norm)) M.duck(); });
  B.on('stop-all', (e) => {
    const r = (e && e.reason) || '';
    if (/stop word|barge|tap/.test(r) && now) M.stop();
    else if (dancing) M.dance(false);                 // any stop (an edge stop, another phone's STOP, table mode) ends the dance
  });
  B.promptPart(() => (now ? 'Music is playing now: ' + now.title + '. To change it, use the play_song tool.' : ''), 60);

  /* ---------- spoken commands ---------- */
  const R = (re) => (n) => (re.test(n) ? true : null);
  const W = '^(?:robot |robo )?(?:please )?';
  B.intent({ name: 'music: pause', priority: 50, match: (n) => (now ? R(new RegExp(W + '(?:pause|pause (?:the |this )?(?:music|song)|hold the music)$'))(n) : null), run: () => M.pause() });
  B.intent({ name: 'music: resume', priority: 50, match: (n) => (now && paused ? R(new RegExp(W + '(?:play|resume|continue|unpause|keep playing|play again)$'))(n) : null), run: () => M.resume() });
  B.intent({ name: 'music: stop', priority: 50, match: R(new RegExp(W + '(?:stop|turn off|end|no more) (?:the |this )?(?:music|song)$|^(?:robot |robo )?music off$')), run: () => { M.stop(); return B.say('Okay, music off!'); } });
  B.intent({ name: 'music: next', priority: 50, match: (n) => (now ? R(new RegExp(W + '(?:next|next song|skip|skip (?:this|it|this song)|another song|change the song)$'))(n) : null), run: () => M.next() });
  B.intent({ name: 'music: louder', priority: 50, match: (n) => (now ? R(new RegExp(W + '(?:louder|volume up|turn it up|turn up the (?:music|volume)|more volume)$'))(n) : null), run: () => M.setVolume(volume + 20) });
  B.intent({ name: 'music: quieter', priority: 50, match: (n) => (now ? R(new RegExp(W + '(?:quieter|softer|volume down|turn it down|turn down the (?:music|volume)|less volume|too loud)$'))(n) : null), run: () => M.setVolume(volume - 20) });
  B.intent({ name: 'music: volume n', priority: 50, match: (n) => { const m = new RegExp(W + 'volume (\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)$').exec(n); if (!m || !now) return null; const map = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }; const v = map[m[1]] || Number(m[1]); return { v: v <= 10 ? v * 10 : v }; }, run: (a) => M.setVolume(a.v) });
  B.intent({ name: 'music: what song', priority: 50, match: (n) => (now ? R(new RegExp(W + '(?:what song is this|whats this song|what is this song|what is playing|whats playing)$'))(n) : null), run: () => B.say('This is ' + now.title + '!') });
  const danceNo = () => (!M.danceAllowed() ? 'Only my boss can make my wheels dance. But watch my eyes!' : B.car.available() ? 'My dancing wheels are turned off in settings, but watch my eyes!' : 'My wheels are not connected, but watch my eyes dance!');
  B.intent({ name: 'music: dance', priority: 50, match: (n) => (now ? R(new RegExp(W + '(?:dance|lets dance|dance with me|dance to (?:the|this) (?:music|song)|show me your moves)$'))(n) : null),
    run: () => { if (M.onTable()) { if (B.eyes) B.eyes.mood('wiggle'); return B.sensors.sayTableNo(); } const ok = M.dance(true); if (B.eyes) B.eyes.mood('wiggle'); return B.say(ok ? "Let's dance!" : danceNo()); } });
  // Wave 1 (NB-6): "Bujji, dance" with no song: the safe dance to a fixed beat (before the page's own drive-word dance)
  B.intent({ name: 'fun: dance', priority: 49, match: (n) => (!now && R(new RegExp(W + '(?:dance|lets dance|dance with me|dance for me|do a dance|do a little dance|show me a dance|show me your moves)$'))(n) ? true : null),
    run: () => { if (B.eyes) B.eyes.mood('wiggle'); if (M.onTable()) return B.sensors.sayTableNo(); const ok = M.freeDance(); return B.say(ok ? "Let's dance!" : danceNo()); } });
  B.intent({ name: 'music: stop dancing', priority: 50, match: R(new RegExp(W + '(?:stop dancing|no more dancing|enough dancing)$')), run: () => { M.dance(false); return B.say('Okay, no more dancing.'); } });
  B.intent({ name: 'music: play', priority: 45, match: (n) => { const m = new RegExp(W + '(?:play|put on|start)(?: me)?(?: the)?(?: song)? ?(.*)$').exec(n); if (!m) return null; if (/^(a game|game|simon says|hide and seek|quiz|with me|tag|freeze|musical|the game|listening|translating|the race|race|the timer|a timer|timer|the clock|a countdown|countdown|cooking|tutoring|the referee|referee|sanchalak|the gossip|gossip)\b/.test(m[1]) || /\b(video|videos|cartoon|cartoons|movie|show|episode)\b/.test(m[1])) return null; return { q: m[1] }; }, run: (a) => M.play(a.q) });
  // (a low priority: "show me the shopping list", "show me Paris on the map", "show me what you can do" go to their own skills first)
  const VID = /\b(video|videos|cartoon|cartoons|movie|movies|show|episode|clip|trailer|youtube)\b/;
  B.intent({ name: 'video: show', priority: 30, match: (n) => {
    const m = new RegExp(W + '(?:show me|show us|let me watch|lets watch|i want to watch|watch|put on|play)(?: me| us)?(?: the| a| an| some)? ?(.*?)(?: video| videos| on youtube)?$').exec(n);
    if (!m) return null;
    const q = m[1].trim();
    if (/^(?:a map|the map|map|your|you|the list|my list|the shopping|shopping|grocery|the score|scores?|the scoreboard|scoreboard|the photos?|my photos?|photos?|the board|how(?! to\b)|what|where|who|everyone|everybody|me|us|this|that|it|out|a dance|dance|a trick|tricks?)\b/.test(q)) return null;
    if (/\bon (?:a |the )?map\b|\bmap of\b/.test(q)) return null;
    if (/\b(play|put on)\b/.test(n) && !VID.test(n)) return null;   // plain "play X" = a song
    if (!/\b(show me|show us|watch)\b/.test(n) && !VID.test(n)) return null;
    if (!q && !VID.test(n)) return null;                             // "watch me!" is not a video
    return { q: q };
  }, run: (a) => M.playVideo(a.q) });
  B.intent({ name: 'video: bigger', priority: 50, match: (n) => (now && now.kind === 'youtube' ? R(new RegExp(W + '(?:bigger|make it bigger|full screen|fullscreen|make it big|big screen)$'))(n) : null), run: () => M.setFull(true) });
  B.intent({ name: 'video: smaller', priority: 50, match: (n) => (now && now.kind === 'youtube' ? R(new RegExp(W + '(?:smaller|make it smaller|small screen|make it small|little window)$'))(n) : null), run: () => M.setFull(false) });
  B.intent({ name: 'video: back to face', priority: 51, match: (n) => (now && now.kind === 'youtube' ? R(new RegExp(W + '(?:back to (?:your )?face|show (?:me )?your face|close the video|stop the video|stop video|turn off the video|no more videos?|close it)$'))(n) : null), run: () => { M.stop(); return B.say(B.ack()); } });

  B.tool({
    name: 'play_video',
    description: 'Show a video on the robot\'s screen from YouTube (full screen, kid-friendly), e.g. a cartoon, a how-to, or a music video. Use when someone asks to see or watch something. Say one short sentence first.',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'What to show, e.g. "a cartoon about dinosaurs" or "how to fold a paper airplane"', maxLength: 120 } }, required: ['query'], additionalProperties: false },
    run: (inp) => M.playVideo(inp.query)
  });
  B.tool({
    name: 'play_song',
    description: 'Play a song or music on the robot (from her saved songs, or found on YouTube). Use it whenever someone asks for a song or music. Say one short happy sentence before using it.',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'The song name and singer, e.g. "Jingle Bells". Empty for her saved songs.', maxLength: 120 } }, required: ['query'], additionalProperties: false },
    run: (inp) => M.play(inp.query)
  });

  /* ---------- settings ---------- */
  B.settingsSection('Music', (box) => {
    const ui = B.ui;
    box.appendChild(ui.el('label', { text: 'My YouTube songs (one per line: Name | link | beats per minute)' }));
    const ta = ui.el('textarea', { placeholder: 'Jingle Bells | https://www.youtube.com/watch?v=... | 120' });
    ta.value = B.setting('songList', '');
    ta.addEventListener('change', () => B.setSetting('songList', ta.value));
    box.appendChild(ta);
    box.appendChild(ui.hint('Songs on this list play first and need no search. Beats per minute is optional (it sets my dance speed).'));
    box.appendChild(ui.el('label', { text: 'My YouTube videos and cartoons (one per line: Name | link)' }));
    const tv = ui.el('textarea', { placeholder: 'Dinosaur cartoon | https://www.youtube.com/watch?v=...' });
    tv.value = B.setting('videoList', '');
    tv.addEventListener('change', () => B.setSetting('videoList', tv.value));
    box.appendChild(tv);
    box.appendChild(ui.hint('"Bujji, play a cartoon" picks from this list. Other videos are found with a search (kid-friendly only), full screen, and they never play something else by themselves.'));
    const pick = ui.el('input', { type: 'file', multiple: 'multiple', accept: 'audio/*', style: 'display:none' });
    const info = ui.hint('');
    const show = () => M.songs().then((s) => { info.textContent = s.length ? 'Songs saved on this phone: ' + s.map((x) => x.name).join(', ') : 'No songs saved on this phone yet.'; });
    pick.addEventListener('change', async () => { const f = Array.from(pick.files || []); pick.value = ''; if (f.length) { await M.addSongs(f); show(); } });
    box.appendChild(ui.row([ui.button('Add songs from this phone', () => pick.click()), ui.confirmButton('Remove my phone songs', 'Tap again to remove them', () => M.removeAllSongs().then(show))]));
    box.appendChild(info); show();
    box.appendChild(ui.check('Only family-friendly songs from search', 'kidSafeSongs', true));
    box.appendChild(ui.check('Let the car dance when someone says "dance" (floor only, never on a table)', 'carDance', true));
    box.appendChild(ui.check('Dance by myself when a song starts (small and slow; floor only; owner mode or "let them drive")', 'autoDance', false));
    box.appendChild(ui.hint('Song searches today left: ' + searchCap.left() + ' of 15 (each is about 1 cent from the included API credit).'));
  }, 60);
})();
