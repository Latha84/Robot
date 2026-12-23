/*
  Bujji: MAPS AND PLACES (round 2), with free OpenStreetMap services, no keys, no sign-ups:
  - "How long to drive to the airport?" -> place search (Nominatim) + a driving route (OSRM) -> "About 45 minutes, 30 miles (without traffic)."
  - "Where's the nearest Costco?"    -> searches near home, picks the closest, says how far.
  - "Show me a map of Paris"   -> an OpenStreetMap map on the screen.
  The map shows the route, "© OpenStreetMap contributors", and an "Open in Google Maps" button (a button only; it never opens by itself).
  Home = the approximate weather area she typed on the phone (rounded to about 10 km). Never hard-coded.
  Usage rules kept: at most 1 request a second, results kept on the phone for 7 days, only when someone asks.
*/
(function () {
  'use strict';
  const B = window.Brain;
  if (!B || B.maps) return;
  const MP = B.maps = {};
  MP.config = {
    search: 'https://nominatim.openstreetmap.org/search',
    routes: ['https://routing.openstreetmap.de/routed-car/route/v1/driving/', 'https://router.project-osrm.org/route/v1/driving/'],
    tiles: 'https://tile.openstreetmap.org/'
  };
  const home = () => { const p = B.setting('weatherPlace', null); return p && p.lat != null ? p : null; };
  MP.home = home;

  /* ---------- polite fetching: one at a time, 1.1 s apart, cached 7 days ---------- */
  let last = 0, chain = Promise.resolve();
  const cache = () => B.store.get('mapCache', {});
  MP.get = (url) => {
    const c = cache();
    if (c[url] && Date.now() - c[url].at < 7 * 86400000) return Promise.resolve(c[url].data);
    const p = chain.then(async () => {
      const wait = 1100 - (Date.now() - last);
      if (wait > 0) await B.sleep(wait);
      last = Date.now();
      const r = await (MP.fetch || window.fetch)(url, { headers: { 'Accept-Language': 'en' }, referrerPolicy: 'strict-origin-when-cross-origin' });
      if (!r.ok) throw new Error('map service ' + r.status);
      const data = await r.json();
      const cc = cache(); cc[url] = { at: Date.now(), data: data };
      const keys = Object.keys(cc); if (keys.length > 80) delete cc[keys.sort((a, b) => cc[a].at - cc[b].at)[0]];
      B.store.set('mapCache', cc);
      return data;
    });
    chain = p.catch(() => {});
    return p;
  };
  const toRad = (d) => d * Math.PI / 180;
  MP.km = (a, b) => { const R = 6371, dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon); const x = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  const box = (h, d) => [h.lon - d, h.lat + d, h.lon + d, h.lat - d].map((x) => x.toFixed(3)).join(',');
  const nameOf = (r) => { const a = r.address || {}; const town = a.city || a.town || a.village || a.suburb || a.county || ''; return (r.name || (r.display_name || '').split(',')[0]) + (town && town !== r.name ? ' in ' + town : ''); };
  MP.find = async (q) => {
    const h = home();
    const url = MP.config.search + '?format=jsonv2&addressdetails=1&limit=5&q=' + encodeURIComponent(q.slice(0, 80)) + (h ? '&viewbox=' + box(h, 1.5) + '&bounded=0' : '');
    const res = await MP.get(url);
    if (!res || !res.length) return null;
    const r = res[0];
    return { lat: Number(r.lat), lon: Number(r.lon), name: nameOf(r), full: r.display_name };
  };
  MP.nearest = async (what) => {
    const h = home();
    if (!h) return null;
    for (const d of [0.4, 1.2]) {
      const url = MP.config.search + '?format=jsonv2&addressdetails=1&limit=25&bounded=1&viewbox=' + box(h, d) + '&q=' + encodeURIComponent(what.slice(0, 60));
      const res = await MP.get(url);
      if (res && res.length) {
        const list = res.map((r) => ({ lat: Number(r.lat), lon: Number(r.lon), name: nameOf(r), full: r.display_name })).map((p) => Object.assign(p, { km: MP.km(h, p) })).sort((a, b) => a.km - b.km);
        return list[0];
      }
    }
    return null;
  };
  MP.route = async (a, b) => {
    for (const base of MP.config.routes) {
      try {
        const j = await MP.get(base + a.lon.toFixed(5) + ',' + a.lat.toFixed(5) + ';' + b.lon.toFixed(5) + ',' + b.lat.toFixed(5) + '?overview=simplified&geometries=geojson');
        const r = j && j.routes && j.routes[0];
        if (r) return { secs: r.duration, meters: r.distance, line: (r.geometry && r.geometry.coordinates) || [] };
      } catch (e) { B.log('route service: ' + e.message); }
    }
    return null;
  };
  MP.timeWords = (secs) => { const m = Math.round(secs / 60); if (m < 60) return m + ' minute' + (m === 1 ? '' : 's'); const h = Math.floor(m / 60), r = m % 60; const rr = Math.round(r / 5) * 5; return h + ' hour' + (h === 1 ? '' : 's') + (rr ? ' and ' + rr + ' minutes' : ''); };
  MP.miles = (meters) => { const mi = meters / 1609.344; return mi < 10 ? Math.round(mi * 10) / 10 : Math.round(mi); };
  MP.googleLink = (a, b) => (a ? 'https://www.google.com/maps/dir/?api=1&origin=' + a.lat + ',' + a.lon + '&destination=' + b.lat + ',' + b.lon + '&travelmode=driving' : 'https://www.google.com/maps/search/?api=1&query=' + b.lat + ',' + b.lon);

  /* ---------- the map on the screen (OpenStreetMap tiles, no map library) ---------- */
  const proj = (lat, lon, z) => { const n = 256 * Math.pow(2, z); const s = Math.sin(toRad(lat)); return { x: (lon + 180) / 360 * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n }; };
  MP.show = (o) => {
    if (!B.screen) return null;
    const s = B.screen.open('map', { title: o.title });
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:relative;width:100%;height:calc(100% - 64px);min-height:220px;overflow:hidden;border-radius:14px;background:#aad3df';
    s.body.style.overflow = 'hidden';
    s.body.appendChild(wrap);
    const W = wrap.clientWidth || 800, H = wrap.clientHeight || 400;
    const pts = [o.to].concat(o.from ? [o.from] : []).concat((o.line || []).map((c) => ({ lat: c[1], lon: c[0] })));
    let z = 15;
    for (; z > 3; z--) {
      const ps = pts.map((p) => proj(p.lat, p.lon, z));
      const w = Math.max.apply(null, ps.map((p) => p.x)) - Math.min.apply(null, ps.map((p) => p.x)), h = Math.max.apply(null, ps.map((p) => p.y)) - Math.min.apply(null, ps.map((p) => p.y));
      if (w <= W - 70 && h <= H - 70) break;
    }
    if (!o.from && !(o.line || []).length) z = Math.min(z, 12);
    const ps = pts.map((p) => proj(p.lat, p.lon, z));
    const cx = (Math.max.apply(null, ps.map((p) => p.x)) + Math.min.apply(null, ps.map((p) => p.x))) / 2, cy = (Math.max.apply(null, ps.map((p) => p.y)) + Math.min.apply(null, ps.map((p) => p.y))) / 2;
    const ox = cx - W / 2, oy = cy - H / 2, n = Math.pow(2, z);
    for (let tx = Math.floor(ox / 256); tx <= Math.floor((ox + W) / 256); tx++) for (let ty = Math.floor(oy / 256); ty <= Math.floor((oy + H) / 256); ty++) {
      if (ty < 0 || ty >= n) continue;
      const img = document.createElement('img');
      img.alt = ''; img.width = 256; img.height = 256; img.decoding = 'async';
      img.referrerPolicy = 'strict-origin-when-cross-origin';
      img.src = MP.config.tiles + z + '/' + (((tx % n) + n) % n) + '/' + ty + '.png';
      img.style.cssText = 'position:absolute;left:' + Math.round(tx * 256 - ox) + 'px;top:' + Math.round(ty * 256 - oy) + 'px;width:256px;height:256px';
      wrap.appendChild(img);
    }
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('width', W); svg.setAttribute('height', H); svg.style.cssText = 'position:absolute;left:0;top:0';
    if ((o.line || []).length) {
      const path = document.createElementNS(NS, 'polyline');
      path.setAttribute('points', o.line.map((c) => { const p = proj(c[1], c[0], z); return (p.x - ox).toFixed(1) + ',' + (p.y - oy).toFixed(1); }).join(' '));
      path.setAttribute('fill', 'none'); path.setAttribute('stroke', '#1f6feb'); path.setAttribute('stroke-width', '7'); path.setAttribute('stroke-linejoin', 'round'); path.setAttribute('stroke-opacity', '.85');
      svg.appendChild(path);
    }
    const dot = (p, color, label) => {
      const q = proj(p.lat, p.lon, z), c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', q.x - ox); c.setAttribute('cy', q.y - oy); c.setAttribute('r', 11); c.setAttribute('fill', color); c.setAttribute('stroke', '#fff'); c.setAttribute('stroke-width', 4);
      svg.appendChild(c);
      const right = q.x - ox > W - 120, t = document.createElementNS(NS, 'text'); t.setAttribute('x', right ? q.x - ox - 16 : q.x - ox + 16); if (right) t.setAttribute('text-anchor', 'end'); t.setAttribute('y', q.y - oy + 6); t.setAttribute('font-size', '20'); t.setAttribute('font-weight', '800'); t.setAttribute('fill', '#111'); t.setAttribute('stroke', '#fff'); t.setAttribute('stroke-width', '4'); t.setAttribute('paint-order', 'stroke'); t.textContent = label;
      svg.appendChild(t);
    };
    if (o.from) dot(o.from, '#1f6feb', 'Home');
    dot(o.to, '#e5484d', o.toLabel || '');
    wrap.appendChild(svg);
    const attr = document.createElement('a'); attr.href = 'https://www.openstreetmap.org/copyright'; attr.target = '_blank'; attr.rel = 'noopener'; attr.textContent = '© OpenStreetMap contributors';
    attr.style.cssText = 'position:absolute;right:6px;bottom:6px;background:rgba(255,255,255,.85);color:#333;font:12px sans-serif;padding:2px 6px;border-radius:6px';
    wrap.appendChild(attr);
    const bar = document.createElement('div'); bar.style.cssText = 'display:flex;gap:10px;align-items:center;margin-top:8px;flex-wrap:wrap';
    const info = document.createElement('div'); info.className = 'b-mid'; info.style.flex = '1'; info.textContent = o.info || '';
    const g = document.createElement('a'); g.className = 'b-btn'; g.textContent = 'Open in Google Maps'; g.href = MP.googleLink(o.from, o.to); g.target = '_blank'; g.rel = 'noopener'; g.style.textDecoration = 'none';
    bar.appendChild(info); bar.appendChild(g);
    s.body.appendChild(bar);
    return { zoom: z, tiles: wrap.querySelectorAll('img').length };
  };

  /* ---------- what she asks ---------- */
  const needHome = () => B.say('Tell me our area in my settings first, in the weather part. Then I can find places near home!');
  MP.driveTime = async (place) => {
    const h = home(); if (!h) return needHome();
    B.caption('Looking up ' + place + '...');
    let to; try { to = await MP.find(place); } catch (e) { return B.say("I can't reach the map service right now."); }
    if (!to) return B.say("I couldn't find " + place + ' on the map.');
    const r = await MP.route(h, to);
    if (!r) { MP.show({ title: to.name, to: to, toLabel: place, info: to.full }); return B.say("I found " + place + " but couldn't get a driving route right now. It's on my screen."); }
    const line = 'About ' + MP.timeWords(r.secs) + ' to ' + place + ' by car, ' + MP.miles(r.meters) + ' miles. That is without traffic.';
    MP.show({ title: 'Drive to ' + to.name, from: h, to: to, toLabel: place, line: r.line, info: line });
    return B.say(line);
  };
  MP.nearestPlace = async (what) => {
    const h = home(); if (!h) return needHome();
    B.caption('Looking for the nearest ' + what + '...');
    let p; try { p = await MP.nearest(what); } catch (e) { return B.say("I can't reach the map service right now."); }
    if (!p) return B.say("I couldn't find a " + what + ' near home.');
    const r = await MP.route(h, p);
    const line = 'The nearest ' + what + ' I found is ' + p.name + ', ' + (r ? 'about ' + MP.timeWords(r.secs) + ' away by car (' + MP.miles(r.meters) + ' miles).' : 'about ' + Math.round(p.km / 1.609) + ' miles away as the crow flies.');
    MP.show({ title: 'Nearest ' + what, from: h, to: p, toLabel: what, line: r ? r.line : [], info: line });
    return B.say(line);
  };
  MP.showPlace = async (place) => {
    let to; try { to = await MP.find(place); } catch (e) { return B.say("I can't reach the map service right now."); }
    if (!to) return B.say("I couldn't find " + place + ' on the map.');
    MP.show({ title: 'Map of ' + to.name, to: to, toLabel: place, info: to.full });
    return B.say('Here is ' + place + ' on the map!');
  };
  const W = '^(?:hey |ok |okay )?(?:please )?(?:can you |could you |tell me )?';
  const notDate = (x) => !(B.quick && B.quick.dateFor && B.quick.dateFor(x));
  B.intent({ name: 'maps: drive time', priority: 42, match: (n) => { const m = new RegExp(W + '(?:how long (?:does it take |will it take |would it take )?(?:to drive |to get |to go )?(?:to|until)|how far is|how far to|how far away is|drive time to|driving time to|how long is the drive to|how many miles to|distance to|how long to drive to) (?:the )?(.{2,60}?)(?: from here| from home)?$').exec(n); return m && notDate(m[1]) && !/\b(sleeps?|days?|christmas|new year)\b/.test(m[1]) ? { p: m[1] } : null; }, run: (a) => MP.driveTime(a.p) });
  B.intent({ name: 'maps: nearest', priority: 42, match: (n) => { const m = new RegExp(W + '(?:where is |wheres |find |show me |is there )?(?:the |a |an )?(?:nearest|closest) (.{2,40})$|' + W + '(?:find|is there) (?:a |an )?(.{2,40}) (?:near me|near here|near us|nearby|close by)$').exec(n); return m ? { w: (m[1] || m[2]).replace(/\s+(?:near me|nearby)$/, '') } : null; }, run: (a) => MP.nearestPlace(a.w) });
  B.intent({ name: 'maps: show', priority: 42, match: (n) => { const m = new RegExp(W + '(?:show (?:me |us )?)?(?:a |the )?map (?:of|for) (.{2,60})$|' + W + 'show (?:me |us )?(.{2,60}) on (?:a |the )?map$').exec(n); return m ? { p: m[1] || m[2] } : null; }, run: (a) => MP.showPlace(a.p) });
  // "Where is Paris?" (a place name in capitals) -> the map; "where is the remote?" stays with the camera
  // (not for people: "where is Latha?", or anyone added in faces or memory, stays a normal question)
  const isPerson = (w) => { w = String(w).toLowerCase(); if (/^(latha|bujji|mom|mommy|dad|daddy|grandma|grandpa)$/.test(w)) return true; try { if (B.faces && B.faces.people().some((p) => String(p.name).toLowerCase() === w)) return true; if (B.memory && B.memory.facts && B.memory.facts().some((f) => String(f.who || '').toLowerCase() === w)) return true; } catch (e) { /* ignore */ } return false; };
  B.intent({ name: 'maps: where is (place)', priority: 41, match: (n, raw) => { const m = /\b[Ww]here(?:'s| is)\s+((?:the\s+)?[A-Z][\w'.-]*(?:\s+[A-Z][\w'.-]*){0,4})[?.!]*$/.exec(raw); return m && !/^(the\s+)?(remote|ball|phone|key|keys|bag|cat|dog)$/i.test(m[1]) && !isPerson(m[1].replace(/^the\s+/i, '')) ? { p: m[1].replace(/^the\s+/i, '') } : null; }, run: (a) => MP.showPlace(a.p) });
  B.tool({
    name: 'maps',
    description: 'Places and driving: how long it takes to drive somewhere from home, the nearest store or place of a kind, or a map of a place. Shows an OpenStreetMap map on the screen.',
    input_schema: { type: 'object', properties: { action: { type: 'string', enum: ['drive_time', 'nearest', 'show'] }, place: { type: 'string', maxLength: 80, description: 'A place name or a kind of place (e.g. "Costco", "a gas station")' } }, required: ['action', 'place'], additionalProperties: false },
    run: (i) => (i.action === 'drive_time' ? MP.driveTime(i.place) : i.action === 'nearest' ? MP.nearestPlace(i.place) : MP.showPlace(i.place)).then(() => 'shown')
  });
})();
