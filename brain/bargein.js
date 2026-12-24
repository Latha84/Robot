/*
  Latha's Robot: BARGE-IN (feature B): "Robot, stop" / "wait" cuts my talking right away.
  While I talk, a second pair of ears listens. It ignores my own words (the speaker is near the mic),
  and only reacts to a stop word I did not say myself: stop, wait, quiet, enough, pause, hold on, or "Robot".
  Then: the car stops, my voice stops, the answer still coming from Claude is cut off.
  A tap on my face always stops me too (that is in the robot page already).
  Needs an iPhone test: Safari may not like listening while it talks. If it breaks talking, turn it off in settings.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.bargein) return;
  const G = B.bargein = {};
  const SR = () => window.SpeechRecognition || window.webkitSpeechRecognition || null;
  // (Tamil/Telugu words sit outside the \b part: \b only knows English letters)
  const STOP = new RegExp('\\b(stop|stopp|wait|quiet|silence|shush|shh|enough|pause|hold on|be quiet|shut up|robot|robo|no no|' + (B.STOP_ROMAN || 'nirutthu|niruthu|aapu|aagu') + ')\\b|(ஸ்டாப்|நிறுத்து|ரோபோ|ఆపు|ఆగు|రోబో' + (B.STOP_NATIVE ? '|' + B.STOP_NATIVE : '') + ')');
  // Wave 1 (I1 c): a STOP-only barge-in while the car moves by itself (a dance, following, a route, a car game):
  // only real stop words count then (not "Robot", "pause" or "quiet"), so my talking is not cut for nothing.
  const STOP_ONLY = new RegExp('\\b(stop|stopp|halt|freeze|whoa|woah|enough|' + (B.STOP_ROMAN || 'aapu|niruthu') + ')\\b|(' + (B.STOP_NATIVE || 'ஸ்டாப்|நிறுத்து|ఆపు') + ')');
  let rec = null, spokenWords = new Set(), startedAt = 0, active = false, stopOnly = false;
  const controls = [];
  G.addControl = (fn) => { if (typeof fn === 'function') controls.push(fn); };

  const carMoving = () => { const s = B.car && B.car.status && B.car.status(); return !!(s && s.moving) || !!(B.movingSkill && B.movingSkill()); };
  G.stopOnlyWanted = () => !!B.setting('bargeInStop', false) && carMoving();
  G.enabled = () => (!!B.setting('bargeIn', false) || G.stopOnlyWanted()) && !!SR();   // off until brain/phone-check.html shows it works on this iPhone
  // Words I am saying right now (so my own voice coming back into the mic doesn't stop me).
  const words = (s) => B.norm(s).split(' ').filter(Boolean);
  G.setSpoken = (text) => { words(text).forEach((w) => spokenWords.add(w)); };
  // What a heard phrase means while I talk: '' (nothing), or the stop word someone else said.
  G.check = (heard) => {
    const ws = words(heard).filter((w) => !spokenWords.has(w));
    const foreign = ws.join(' ');
    const m = (stopOnly ? STOP_ONLY : STOP).exec(foreign);
    return m ? (m[1] || m[2]) : '';
  };
  G.start = (spokenSoFar) => {
    spokenWords = new Set();
    if (spokenSoFar) G.setSpoken(spokenSoFar);
    if (!G.enabled() || active) return false;
    // v14.8 (R14): loud mode lets go of the microphone while I talk with my wheels parked (louder speaker). While the
    // wheels move by themselves the STOP ears stay on no matter what (holdMic() is false then).
    if (B.loud && B.loud.holdMic && B.loud.holdMic()) { B.log('barge-in ears rest (loud mode, wheels parked)'); return false; }
    stopOnly = !B.setting('bargeIn', false);         // only the STOP-while-driving kind is on
    const R = SR();
    let r;
    try {
      r = new R();
      r.lang = (B.lang && B.lang.listenLang && B.lang.listenLang()) || 'en-US';
      r.interimResults = true; r.continuous = true; r.maxAlternatives = 1;
    } catch (e) { return false; }
    rec = r; active = true; startedAt = B.now();
    r.onresult = (ev) => {
      if (rec !== r || B.now() - startedAt < 400) return;
      let text = '';
      for (let i = 0; i < ev.results.length; i++) text += ev.results[i][0].transcript + ' ';
      // v14.8: a skill that reads something long ("what can you do?") may take "next" / "again" here too
      const mine = words(text).filter((w) => !spokenWords.has(w)).join(' ');
      if (mine && controls.some((fn) => { try { return !!fn(mine); } catch (e) { return false; } })) { B.log('barge-in: a reading control'); G.stop(); return; }
      const hit = G.check(text);
      if (hit) {
        B.log('barge-in: heard "' + hit + '" while talking');
        G.stop();
        B.stopAll('barge-in');
        if (B.talk) B.talk.abort();
        if (B.eyes) B.eyes.state('listening');
        B.emit('bargein', { word: hit, text: text.trim() });
      }
    };
    r.onerror = (ev) => { if (rec === r) B.log('barge-in ears: ' + ((ev && ev.error) || '?')); };
    r.onend = () => { if (rec === r) { rec = null; active = false; } };
    try { r.start(); } catch (e) { rec = null; active = false; return false; }
    return true;
  };
  G.stop = () => {
    const r = rec; rec = null; active = false;
    if (r) { try { r.abort(); } catch (e) { /* ignore */ } }
  };
  G.active = () => active;

  B.settingsSection('Interrupting', (box) => {
    box.appendChild(B.ui.check('Let people stop me by saying "stop", "wait" or "Robot" while I talk', 'bargeIn', false));
    box.appendChild(B.ui.check('While my wheels move by themselves, listen for STOP even while I talk (stop words only)', 'bargeInStop', false));
    box.appendChild(B.ui.hint('If my voice cuts out or gets quiet on this phone, turn this off. Tapping my face always stops me.'));
  }, 20);
})();
