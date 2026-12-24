/*
  Bujji: HANDY HELPERS (round 2).
  - "Who is this?" / "who's in front of you?" / "who do you see?": names the adults Latha added, left to right,
    using the on-phone face tool only (never Claude). Others: "someone I don't know yet".
  - Shopping list (on this phone): "add milk and eggs to the shopping list", "what's on my list", "remove milk", "clear the list".
  - "How do you say thank you in Tamil?": a big card with the Tamil/Telugu letters + English letters, read out loud.
  - "Take a photo": a 3-2-1 countdown, a flash, saved ONLY on this phone (Settings: My photos).
  - "What's the news?": 3 short headlines from Wikipedia's free "In the news" list, with anything upsetting skipped.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.helpers) return;
  const H = B.helpers = {};
  const W = '^(?:hey |ok |okay )?(?:please )?(?:can you |could you )?';
  const re = (s) => { const x = new RegExp(W + s + '$'); return (n) => x.exec(n); };   // re('...')(n) -> the match or null

  /* ---------- who is this? (faces on the phone only) ---------- */
  H.whoIsThis = async () => {
    const F = B.faces;
    if (!F || !F.people().length) return B.say("I only know the faces Latha added, and there aren't any yet.");
    let list = [];
    try { list = await F.whoIsHere(B.host.video); } catch (e) { return B.say("My face tool isn't ready. Is the internet on?"); }
    if (!list.length) return B.say("I don't see anyone's face. Look at me!");
    const known = list.filter((x) => x.name);
    if (B.eyes) B.eyes.mood(known.length ? 'love' : 'puzzled', 1300);
    if (list.length === 1) {
      const p = list[0];
      if (!p.name) return B.say("I don't know this person yet. What's your name?", { listenAfter: true });
      if (B.lang) B.lang.setPerson(p.person);
      const hi = p.person && p.person.lang === 'ta' ? 'Vanakkam ' + p.name + '!' : p.person && p.person.lang === 'te' ? 'Namaskaram ' + p.name + '!' : 'Hi ' + p.name + '!';
      return B.say(B.vary('thatis', ["That's ", 'I see ', 'That is my friend ']) + p.name + '! ' + hi);
    }
    const names = list.map((x) => x.name || 'someone I don\'t know yet');
    const said = names.length === 2 ? names.join(' and ') : names.slice(0, -1).join(', ') + ', and ' + names[names.length - 1];
    return B.say('From my left to my right, I see ' + said + '!' + (known.length ? ' Hello, everyone!' : ''));
  };
  B.intent({ name: 'who is this', priority: 41, match: (n) => (re("(?:who is this|whos this|who is that|whos that|who is in front of you|whos in front of you|who do you see|who can you see|who is here|whos here|do you know who this is|who am i talking to|who are these people)")(n) ? true : null), run: () => H.whoIsThis() });

  /* ---------- shopping list ---------- */
  let list = B.store.get('shopping', []);
  const save = () => B.store.set('shopping', list);
  H.list = () => list.slice();
  const items = (s) => String(s).replace(/\b(some|a|an|the|please|also)\b/g, ' ').split(/,|\band\b|\bplus\b/).map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x && x.length < 40);
  H.add = (s) => { const add = items(s).filter((x) => list.indexOf(x) < 0); list = list.concat(add); save(); return add; };
  H.remove = (s) => { const rm = items(s); const before = list.length; list = list.filter((x) => !rm.some((r) => x === r || x.indexOf(r) >= 0)); save(); return before - list.length; };
  H.showList = () => {
    if (!B.screen) return;
    const s = B.screen.open('shopping', { title: 'Shopping list' });
    if (!list.length) { s.body.innerHTML = '<div class="b-big">The list is empty.</div>'; return; }
    const ul = document.createElement('ul'); ul.className = 'b-big'; ul.style.paddingLeft = '1.2em';
    list.forEach((x) => { const li = document.createElement('li'); li.textContent = x; ul.appendChild(li); });
    s.body.appendChild(ul);
  };
  const LIST = '(?:my |the |our )?(?:shopping |grocery |groceries )?list';
  B.intent({ name: 'list: add', priority: 42, match: (n) => { const m = re('(?:add|put) (.{2,80}?) (?:to|on|in) ' + LIST)(n); return m ? { s: m[1] } : null; }, run: (a) => { const add = H.add(a.s); H.showList(); return B.say(add.length ? 'Added ' + add.join(' and ') + '!' : 'That is already on the list.'); } });
  B.intent({ name: 'list: read', priority: 42, match: (n) => (re("(?:whats on|what is on|read|show me|show|tell me) " + LIST + "|what do (?:i|we) need to buy|what do i need from the store")(n) ? true : null), run: () => { H.showList(); return B.say(list.length ? 'You need: ' + list.join(', ') + '.' : 'Your shopping list is empty!'); } });
  B.intent({ name: 'list: remove', priority: 42, match: (n) => { const m = re('(?:remove|take|delete|cross) (?:off )?(.{2,60}?) (?:from|off) ' + LIST)(n); return m ? { s: m[1] } : null; }, run: (a) => { const k = H.remove(a.s); H.showList(); return B.say(k ? 'Removed!' : "That wasn't on the list."); } });
  let clearAsk = -1e12;                              // (not 0: B.now() starts at 0, so a bare "yes" in the first 20 s emptied the list)
  B.intent({ name: 'list: clear', priority: 42, match: (n) => (re('(?:clear|empty|delete|erase) ' + LIST)(n) ? true : null), run: () => { clearAsk = B.now(); return B.say('Clear the whole list? Say yes, clear it.', { listenAfter: true }); } });
  B.intent({ name: 'list: clear yes', priority: 43, match: (n) => (B.now() - clearAsk < 20000 && /^(?:yes|yeah|yes please)\b.*(?:clear|empty|it)?$/.test(n) ? true : null), run: () => { clearAsk = -1e12; list = []; save(); B.screen && B.screen.close('shopping'); return B.say('The shopping list is empty now.'); } });

  /* ---------- how do you say X in Tamil / Telugu / Hindi / ... (one tiny Claude call) ---------- */
  const SAY_SCHEMA = { type: 'object', properties: { native: { type: 'string' }, roman: { type: 'string' }, note: { type: 'string' } }, required: ['native', 'roman', 'note'], additionalProperties: false };
  const sayCap = B.cap('howToSay', 40);
  H.howToSay = async (phrase, lang) => {
    const key = B.talk && B.talk.key();
    if (!key) return B.say('I need my thinking key for that.');
    if (!sayCap.ok()) return B.say("I've taught lots of words today! Ask me again tomorrow.");
    sayCap.use();
    let j = null;
    try {
      const r = await B.talk.once({ key: key, maxTokens: 150, schema: SAY_SCHEMA, system: 'You teach everyday phrases in a friendly, family-safe way. Give the most natural everyday way to say it: native script, the same in simple English letters, and a very short tip (a few words).', content: 'How do you say "' + phrase.slice(0, 80) + '" in ' + lang + '?' });
      j = r.json;
    } catch (e) { j = null; if (B.talk.stopped && B.talk.stopped(e)) return null; }   // v14.7: a STOP: quiet
    if (!j || !j.roman) return B.say("Hmm, I'm not sure about that one.");
    if (B.screen) {
      const s = B.screen.open('say', { title: '"' + phrase + '" in ' + lang });
      s.body.innerHTML = '<div class="b-big" style="font-size:clamp(34px,9vmin,72px)"></div><div class="b-big" style="color:#6ff3ff"></div><div class="b-mid" style="color:#9db3c8"></div>';
      s.body.children[0].textContent = j.native; s.body.children[1].textContent = j.roman; s.body.children[2].textContent = j.note || '';
    }
    const code = /tamil/i.test(lang) ? 'ta' : /telugu/i.test(lang) ? 'te' : '';
    await B.say('In ' + lang + ', you say:');
    await B.say(code && B.lang && B.lang.hasVoice(code) ? j.native : j.roman);
    return 'done';
  };
  B.intent({ name: 'how do you say', priority: 41, match: (n) => { const m = re('(?:how do (?:you|i|we) say|how to say|what is|whats|say) (.{1,60}?) in (tamil|telugu|hindi|english|spanish|french|kannada|malayalam|japanese|chinese|german)')(n); return m && !/^(the time|today)/.test(m[1]) ? { p: m[1], l: m[2].charAt(0).toUpperCase() + m[2].slice(1) } : null; }, run: (a) => H.howToSay(a.p, a.l) });

  /* ---------- take a photo (saved on this phone only) ---------- */
  const PDB = 'lathaRobotPhotos';
  const pdb = () => new Promise((res, rej) => { const r = indexedDB.open(PDB, 1); r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  H.photos = async () => { try { const d = await pdb(); return await new Promise((res) => { const q = d.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => res(q.result || []); q.onerror = () => res([]); }); } catch (e) { return []; } };
  // Save one photo on this phone only (never uploaded). kind: 'photo' | 'candid' | 'group'
  H.savePhoto = async (blob, kind) => { const d = await pdb(); const id = Date.now() + Math.random(); await new Promise((res, rej) => { const t = d.transaction('photos', 'readwrite'); t.objectStore('photos').put({ id: id, blob: blob, kind: kind || 'photo', at: new Date().toISOString() }); t.oncomplete = res; t.onerror = () => rej(t.error); }); B.emit('photo-saved', { id: id, kind: kind || 'photo' }); return id; };
  H.deletePhotos = () => new Promise((res) => { const r = indexedDB.deleteDatabase(PDB); r.onsuccess = r.onerror = r.onblocked = () => res(); });
  // v14.7: the 3-2-1 countdown (and "take a photo") is a skill: a STOP (a stop word, a tap) ends it at once, and then no
  // picture is taken. countdownOverlay(secs) -> true when it counted all the way down, false when a STOP ended it.
  let counting = 0, photoBusy = false, cdBox = null;
  B.skill({ id: 'photo countdown', busy: () => counting > 0 || photoBusy, stop: () => { photoBusy = false; counting = 0; if (cdBox) { cdBox.remove(); cdBox = null; } } });
  H.countdownOverlay = async (secs) => {
    B.addScreenCss && B.addScreenCss();
    const mark = B.stopMark ? B.stopMark() : 0, stopped = () => !!(B.stoppedSince && B.stoppedSince(mark));
    const o = cdBox = document.createElement('div');
    o.style.cssText = 'position:fixed;inset:0;z-index:31;display:flex;align-items:center;justify-content:center;pointer-events:none;font:800 min(40vw,40vh)/1 -apple-system,sans-serif;color:#fff;text-shadow:0 0 40px #6ff3ff';
    document.body.appendChild(o);
    counting++;
    for (let i = secs; i >= 1 && !stopped() && o.isConnected; i--) { o.textContent = String(i); B.say(String(i)); await B.sleep(900); }
    const done = !stopped() && o.isConnected;
    o.remove(); if (cdBox === o) cdBox = null;
    counting = Math.max(0, counting - 1);
    return done;
  };
  H.flash = () => { const f = document.createElement('div'); f.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:.9;z-index:32;pointer-events:none;transition:opacity .5s'; document.body.appendChild(f); requestAnimationFrame(() => { f.style.opacity = '0'; }); setTimeout(() => f.remove(), 600); };
  H.takePhoto = async () => {
    if (B.state.has('privateRoom')) return B.say('No pictures in here! This room is private.');   // the daughter's room
    const v = B.host.video;
    if (!v || !v.videoWidth) return B.say("My camera isn't ready yet.");
    const mark = B.stopMark ? B.stopMark() : 0, stopped = () => !photoBusy || !!(B.stoppedSince && B.stoppedSince(mark));   // v14.7
    photoBusy = true;
    await B.say('Say cheese! Three seconds!');
    if (stopped() || !(await H.countdownOverlay(3)) || stopped()) { photoBusy = false; return null; }   // a STOP: no picture
    photoBusy = false;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    H.flash();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    try { await H.savePhoto(blob); }
    catch (e) { return B.say("I couldn't save the photo."); }
    if (B.eyes) B.eyes.mood('happy', 1200);
    return B.say(B.vary('photo', ['Got it! Beautiful!', 'Click! Saved on my phone.', 'Perfect picture!']));
  };
  B.intent({ name: 'take a photo', priority: 41, match: (n) => (re('(?:take|click|snap) (?:a |our |my |the )?(?:photo|picture|pic|selfie|group photo)(?: of us| of me| of everyone)?')(n) ? true : null), run: () => H.takePhoto() });

  /* ---------- news (free, no key: Wikipedia "In the news"), gentle only ---------- */
  const SAD = /\b(kill|killed|dead|death|dies|died|attack|war|bomb|shoot|shooting|murder|crash|disaster|earthquake|flood|terror|hostage|massacre|wounded|injur|fire|riot|violence|abuse|missile|strike)\w*/i;
  H.headlines = async () => {
    const d = new Date(), p = (x) => String(x).padStart(2, '0');
    const cacheKey = 'news.' + B.dayStr(0);
    let items = B.store.get(cacheKey, null);
    if (!items) {
      const r = await fetch('https://en.wikipedia.org/api/rest_v1/feed/featured/' + d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate()));
      const j = await r.json();
      items = (j.news || []).map((x) => String(x.story || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').replace(/\s*\(pictured\)/, '').trim()).filter(Boolean);
      B.store.set(cacheKey, items);
    }
    return items.filter((t) => !SAD.test(t)).slice(0, 3);
  };
  B.intent({ name: 'news', priority: 41, match: (n) => (re("(?:whats the news|what is the news|tell me the news|news|any news|whats happening in the world|headlines|todays news)(?: today)?")(n) ? true : null),
    run: async () => {
      let h = [];
      try { h = await H.headlines(); } catch (e) { return B.say("I can't get the news right now."); }
      if (!h.length) return B.say("I didn't find any happy news today. Let's make our own: you're awesome!");
      return B.say('Here is some news from around the world. ' + h.join(' Next: ') + ' That is all for now!');
    } });

  /* ---------- settings ---------- */
  B.settingsSection('Helpers', (box) => {
    const ui = B.ui;
    box.appendChild(ui.hint('Shopping list: ' + (list.length ? list.join(', ') : 'empty') + '.'));
    box.appendChild(ui.row([ui.confirmButton('Clear the shopping list', 'Tap again to clear it', () => { list = []; save(); })]));
    const gal = ui.el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-top:8px' });
    const info = ui.hint('');
    const show = async () => {
      gal.textContent = '';
      const ph = await H.photos();
      info.textContent = ph.length ? 'My photos (only on this phone): ' + ph.length + '. Tap one to save it to your phone.' : 'No photos yet. Say "Bujji, take a photo".';
      ph.slice(-12).reverse().forEach((p) => {
        const url = URL.createObjectURL(p.blob);
        const fname = (String(B.name ? B.name() : 'robot').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'robot') + '-' + Math.round(p.id) + '.jpg';   // v14.7: my name, as she sees it in Files
        const a = ui.el('a', { href: url, download: fname });
        a.appendChild(ui.el('img', { src: url, style: 'width:110px;height:82px;object-fit:cover;border-radius:8px' }));
        // On the iPhone, a tap on "Save to Photos" opens the share sheet ("Save Image" puts it in the camera roll). Only on a tap.
        const file = typeof File === 'function' ? new File([p.blob], fname, { type: 'image/jpeg' }) : null;
        const can = file && navigator.canShare && navigator.canShare({ files: [file] });
        gal.appendChild(ui.el('div', { style: 'display:flex;flex-direction:column;gap:4px' }, [a].concat(can ? [ui.button('Save to Photos', () => { navigator.share({ files: [file] }).catch(() => {}); })] : [])));
      });
    };
    box.appendChild(info); box.appendChild(gal);
    box.appendChild(ui.row([ui.confirmButton('Delete all my photos', 'Tap again to delete all photos', () => H.deletePhotos().then(show))]));
    show();
  }, 85);
})();
