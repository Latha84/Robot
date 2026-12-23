/*
  Latha's Robot: LIBRARY LOADER.
  The phone keeps the Claude key in this page's storage, so outside code must be exactly the code I tested.
  Every library is pinned to one version and checked with a SHA-384 fingerprint before it runs.
  If the fingerprint doesn't match (the file changed on the CDN), it does NOT run, and the feature says so.
  Model files (numbers only, not code) load from the same pinned version.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.libs) return;
  const LIBS = B.libs = {};
  const CDN = 'https://cdn.jsdelivr.net/npm/';
  LIBS.FACEAPI = {
    url: CDN + '@vladmandic/face-api@1.7.15/dist/face-api.js',
    sri: 'sha384-M5nePoB6/w/a9JhtegEibSLGiJy/+QMZZMfvcxjWVCQW/HPwrQ7i21V/Px/8AyVA',
    models: CDN + '@vladmandic/face-api@1.7.15/model/'
  };
  LIBS.MEDIAPIPE = {
    bundle: CDN + '@mediapipe/tasks-vision@1.5.0/vision_bundle.mjs',
    bundleSri: 'sha384-dJBGhpC3UO52ZM5cjrvcEmAQNY3y30Ay1ZytbLAGtocGNxM8sBujvxpTxAG8iTTK',
    loader: CDN + '@mediapipe/tasks-vision@1.5.0/wasm/vision_wasm_internal.js',
    loaderSri: 'sha384-1htDoe0DSURKIKXZUzvs/M0J1waXG5mPy6xzjnWy/ePkBOGAzG1WL5oRnc1Mvxmt',
    wasm: CDN + '@mediapipe/tasks-vision@1.5.0/wasm/vision_wasm_internal.wasm',
    wasmSri: 'sha384-91ZwdQ513oxh14wrzNxsT6Sdy7K+AL5uw4wabSZTqM/UaRipfuujVW7j2XBjq1yi',
    person: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
    pose: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
    face: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'   // party photographer: smiles, open eyes
  };
  // A self-hosted copy (e.g. "brain/vendor/") can replace the CDN later; the fingerprints stay the same.
  const base = () => String(B.setting('libBase', '') || '');
  const swap = (url) => { const b = base(); return b ? b + url.split('/').pop() : url; };

  const toB64 = (buf) => { let s = ''; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  // perf-lab P06: a copy of each pinned file is kept in this phone's own storage (the Cache API), so the second start
  // needs no download (and works without internet). The fingerprint is still checked EVERY time, also for the kept copy:
  // a kept copy that does not match is thrown away and downloaded again. Nothing is sent anywhere.
  const CACHE = 'bujji-libs-v1';
  LIBS.CACHE = CACHE;
  const kept = async (url) => { try { if (!window.caches) return null; const r = await (await caches.open(CACHE)).match(url); return r ? await r.arrayBuffer() : null; } catch (e) { return null; } };
  const keep = (url, buf) => { try { if (window.caches) caches.open(CACHE).then((c) => c.put(url, new Response(buf.slice(0), { headers: { 'content-type': 'application/octet-stream' } }))).catch(() => {}); } catch (e) { /* storage full or blocked: fine */ } };
  const drop = (url) => { try { if (window.caches) caches.open(CACHE).then((c) => c.delete(url)).catch(() => {}); } catch (e) { /* ignore */ } };
  LIBS.forget = () => (window.caches ? caches.delete(CACHE).catch(() => false) : Promise.resolve(false));
  // Download a file (or take the kept copy) and check its fingerprint. Returns the bytes, or throws.
  LIBS.verified = async (url, sri) => {
    const src = swap(url);
    const want = String(sri || '').replace(/^sha384-/, '');
    let buf = await kept(src);
    if (buf && sri && !/PIN_ME/.test(sri)) {
      if (toB64(await crypto.subtle.digest('SHA-384', buf)) === want) return buf;
      drop(src);                                          // a kept copy that does not match: never run it
    }
    const res = await fetch(src, { cache: 'force-cache', mode: 'cors', credentials: 'omit' });
    if (!res.ok) throw new Error('download failed (' + res.status + ')');
    buf = await res.arrayBuffer();
    if (!sri || /PIN_ME/.test(sri)) throw new Error('this library is not pinned yet');
    const got = toB64(await crypto.subtle.digest('SHA-384', buf));
    if (got !== want) throw new Error('fingerprint mismatch: the library changed, so I did not run it');
    keep(src, buf);
    return buf;
  };
  // Model files (numbers only, not code): kept the same way after the first download. A file asked for twice in a
  // short time (download, then start) is downloaded only once.
  const recent = {};
  LIBS.data = async (url) => {
    const src = swap(url);
    if (recent[src]) return (await recent[src]).slice(0);
    const p = recent[src] = (async () => {
      let buf = await kept(src);
      if (buf && buf.byteLength) return buf;
      const res = await fetch(src, { mode: 'cors', credentials: 'omit' });
      if (!res.ok) throw new Error('download failed (' + res.status + ')');
      buf = await res.arrayBuffer();
      keep(src, buf);
      return buf;
    })();
    p.then(() => setTimeout(() => { if (recent[src] === p) delete recent[src]; }, 15000), () => { if (recent[src] === p) delete recent[src]; });
    return (await p).slice(0);
  };
  const loaded = {};
  // Load a checked classic script (runs like a normal <script>).
  LIBS.script = (url, sri, type) => {
    if (loaded[url]) return loaded[url];
    loaded[url] = (async () => {
      const buf = await LIBS.verified(url, sri);
      const blobUrl = URL.createObjectURL(new Blob([buf], { type: type || 'text/javascript' }));
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = blobUrl; s.onload = resolve; s.onerror = () => reject(new Error('script failed to start'));
        document.head.appendChild(s);
      });
      return true;
    })();
    loaded[url].catch(() => { delete loaded[url]; });
    return loaded[url];
  };
  // A checked file as a blob: URL (for wasm and module loaders).
  LIBS.blobUrl = async (url, sri, type) => URL.createObjectURL(new Blob([await LIBS.verified(url, sri)], { type: type || 'application/octet-stream' }));
  LIBS.faceapi = async () => {
    if (window.faceapi) return window.faceapi;
    await LIBS.script(LIBS.FACEAPI.url, LIBS.FACEAPI.sri);
    if (!window.faceapi) throw new Error('face tool did not load');
    return window.faceapi;
  };
})();
