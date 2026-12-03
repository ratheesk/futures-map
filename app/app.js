/* Futures Map: one page, one network.
   You (after O/L) -> A/L streams, vocational training, public service -> courses and routes
   -> job families (ISCO-08 unit groups) -> fields of work. 118k job titles sit inside the families.
   Data: data/meta.json + data/jobs.json, built by scripts/build.py. Rendering: d3-force + canvas. */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (n) => n.toLocaleString('en-US');
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  const COL = { root: '#ffffff', stage: '#ffffff', stream: '#a78bfa', any: '#a78bfa', course: '#60a5fa', sector: '#34d399',
    nvq: '#34d399', govlevel: '#fbbf24', gov: '#fbbf24', work: '#fb7185', world: '#f1f5f9' };
  const WORLD_COL = { make: '#f59e0b', tech: '#22d3ee', science: '#818cf8', health: '#f472b6', nature: '#4ade80', art: '#c084fc',
    stage: '#fb923c', food: '#facc15', people: '#38bdf8', business: '#a3e635', lead: '#e879f9', move: '#f87171' };
  const STREAM_ORDER = ['bio', 'physical', 'etech', 'biotech', 'commerce', 'arts'];
  // Three starting points: what you can do with the schooling you have.
  const STAGES = [['st:pre', 'Without O/L', 'pre'], ['st:ol', 'After O/L', 'ol'], ['st:al', 'After A/L', 'al']];
  const GOV_LEVELS = [ // [id, label, entries, stage it hangs from]
    ['g-ol', 'Public service after O/L', ['ol'], 'st:ol'],
    ['g-nvq', 'After NVQ Level 5', ['nvq5'], 'st:ol'],
    ['g-al', 'Public service and professions after A/L', ['al', 'al-science', 'al-or-foundation', 'al-diploma'], 'st:al'],
    ['g-deg', 'After a degree', ['degree', 'degree-or-ncoe', 'degree-or-professional', 'degree-plus-service'], 'st:al'],
  ];
  const ENTRY_LABEL = { 'None': 'no qualification', 'Upto grade 8': 'up to grade 8', 'Upto grade 9': 'up to grade 9', 'Upto O/L': 'studied up to O/L (no pass needed)', 'Pass O/L': 'O/L pass', 'Pass A/L': 'A/L pass', 'Other': 'other', 'Not Found': 'not stated' };
  const RADIUS = { root: 0, stage: 300, stream: 560, any: 560, work: 600, course: 800, sector: 620, govlevel: 620, nvq: 930, gov: 900, group: 1220, world: 1540 };
  const SIZE = { root: 20, stage: 14, stream: 10, any: 8, work: 9, course: 4.5, sector: 5.5, govlevel: 6, nvq: 3.2, gov: 4.5, world: 15 };
  const TOUR_MS = 11000, IDLE_MS = 90000;

  let M, J, titlesLower;
  const N = new Map(); // id -> node
  const nodes = [], links = [], kids = new Map(), parents = new Map();
  const groupTitles = [];
  let district = new URLSearchParams(location.search).get('district') || localStorage.getItem('fm-district') || '';
  let selected = null, hovered = null, hl = null, hlLinks = null, focusTitle = null;
  let touring = new URLSearchParams(location.search).get('tour') !== '0', tourTimer = null, idleTimer = null;
  let transform = d3.zoomIdentity, W = 0, H = 0, DPR = 1;
  const cv = $('#graph'), cx = cv.getContext('2d');
  let zoom, quad;

  Promise.all([fetch('data/meta.json').then((r) => r.json()), fetch('data/jobs.json').then((r) => r.json())])
    .then(([meta, jobs]) => { M = meta; J = jobs; init(); })
    .catch((e) => { $('#loading span').textContent = 'Could not load the data (' + e.message + '). Serve this folder over http.'; });

  // ------------------------------------------------------------------ graph
  function add(id, type, label, extra = {}) {
    const n = { id, type, label, r: SIZE[type] || 4, ...extra };
    N.set(id, n); nodes.push(n); kids.set(id, []); parents.set(id, []);
    return n;
  }
  function link(a, b) {
    if (!N.has(a) || !N.has(b)) return;
    links.push({ source: a, target: b });
    kids.get(a).push(b); parents.get(b).push(a);
  }
  const liveNvq = (c) => c.levels.length > 0;
  const nvqCount = (c) => (district ? c.districts[district] || 0 : Object.values(c.districts).reduce((a, b) => a + b, 0));
  const routesOf = (n) => parents.get(n.id).filter((id) => N.get(id).type !== 'world');

  function build() {
    M.groups.forEach((g, i) => { g.i = i; groupTitles[i] = []; });
    J.group.forEach((gi, ti) => groupTitles[gi].push(ti));

    add('root', 'root', 'You');
    for (const [id, label] of STAGES) { add(id, 'stage', label); link('root', id); }
    // After O/L: choose an A/L stream, which leads to degrees
    for (const id of STREAM_ORDER) { const s = M.streams.find((x) => x.id === id); add('s:' + id, 'stream', 'A/L ' + s.name, { data: s }); link('st:ol', 's:' + id); }
    add('any', 'any', 'Open to several A/L streams');
    STREAM_ORDER.forEach((id) => link('s:' + id, 'any'));
    for (const c of M.ugc) {
      add(c.id, 'course', c.name, { data: c });
      c.streams.forEach((s) => link(s === 'any' ? 'any' : 's:' + s, c.id));
    }
    // NVQ courses hang from the LOWEST schooling any offering accepts (TVEC register entry field)
    for (const c of M.nvq.filter(liveNvq)) {
      const st = 'st:' + (c.stage || 'ol');
      const sid = 'sec:' + st + ':' + (c.sector || 'Other');
      if (!N.has(sid)) { add(sid, 'sector', (c.sector || 'Other') + { 'st:pre': ' (NVQ, no O/L pass)', 'st:ol': ' (NVQ, after O/L)', 'st:al': ' (NVQ, after A/L)' }[st], { stage: st }); link(st, sid); }
      add(c.id, 'nvq', c.name, { data: c });
      link(sid, c.id);
    }
    // Without O/L: start work and learn on the job (ISCO skill level 1, major group 9)
    add('work', 'work', 'Start work, learn on the job'); link('st:pre', 'work');
    for (const [id, label, entries, st] of GOV_LEVELS) {
      const rs = M.gov.filter((r) => entries.includes(r.entry));
      if (!rs.length) continue;
      add(id, 'govlevel', label); link(st, id);
      rs.forEach((r) => { add('gov:' + r.id, 'gov', r.name, { data: r }); link(id, 'gov:' + r.id); });
    }
    for (const w of M.worlds) add('w:' + w.id, 'world', w.name, { data: w });
    for (const g of M.groups) {
      add('g:' + g.code, 'group', g.name, { data: g, r: 2.2 + Math.sqrt(g.count) * 0.33 });
      link('g:' + g.code, 'w:' + g.world);
    }
    for (const c of M.ugc) c.isco.forEach((x) => link(c.id, 'g:' + x));
    for (const c of M.nvq.filter(liveNvq)) c.isco.forEach((x) => link(c.id, 'g:' + x));
    for (const r of M.gov) r.isco.forEach((x) => link('gov:' + r.id, 'g:' + x));
    for (const g of M.groups) if (g.code[0] === '9') link('work', 'g:' + g.code);
  }

  // ------------------------------------------------------------------ layout
  function layout() {
    const tau = Math.PI * 2;
    // first ring: fixed; the six streams sit together, vocational and public routes get wider arcs
    const ring1 = ['st:pre', 'st:ol', 'st:al'];
    const span = { 'st:pre': 1, 'st:ol': 1.5, 'st:al': 1.1 };
    const total = ring1.reduce((t, id) => t + (span[id] || 1), 0);
    let a = -Math.PI / 2 - 0.9;
    for (const id of ring1) {
      const w = (span[id] || 1) / total * tau, n = N.get(id);
      n.angle = a + w / 2; a += w;
      n.fx = Math.cos(n.angle) * RADIUS[n.type]; n.fy = Math.sin(n.angle) * RADIUS[n.type];
    }
    Object.assign(N.get('root'), { fx: 0, fy: 0, angle: 0 });
    // each node starts at the circular mean angle of its parents, so the force run is short
    const angleOf = (id, seen = new Set()) => {
      const n = N.get(id);
      if (n.angle != null) return n.angle;
      if (seen.has(id)) return null;
      seen.add(id);
      let sx = 0, sy = 0;
      for (const p of parents.get(id)) { if (N.get(p).type === 'world') continue; const pa = angleOf(p, seen); if (pa != null) { sx += Math.cos(pa); sy += Math.sin(pa); } }
      n.angle = sx || sy ? Math.atan2(sy, sx) : null;
      return n.angle;
    };
    nodes.forEach((n) => { if (n.type !== 'world') angleOf(n.id); });
    // fields of work on the outer ring, ordered by where their families already sit
    const worlds = nodes.filter((n) => n.type === 'world');
    for (const w of worlds) {
      let sx = 0, sy = 0;
      for (const g of parents.get(w.id)) { const n = N.get(g); if (n.angle != null) { sx += Math.cos(n.angle); sy += Math.sin(n.angle); } }
      w.pref = sx || sy ? Math.atan2(sy, sx) : 0;
    }
    worlds.sort((x, y) => x.pref - y.pref).forEach((w, i) => {
      w.angle = worlds[0].pref + (i / worlds.length) * tau;
      w.fx = Math.cos(w.angle) * RADIUS.world; w.fy = Math.sin(w.angle) * RADIUS.world;
    });
    // families with no Sri Lankan route hang off their field only
    nodes.filter((n) => n.type === 'group' && n.angle == null).forEach((n) => (n.angle = N.get('w:' + n.data.world).angle + (Math.random() - 0.5) * 0.5));
    nodes.forEach((n) => {
      if (n.fx != null) { n.x = n.fx; n.y = n.fy; return; }
      const r = RADIUS[n.type] * (0.92 + Math.random() * 0.16);
      n.x = Math.cos(n.angle) * r; n.y = Math.sin(n.angle) * r;
    });
    const sim = d3.forceSimulation(nodes)
      .force('link', d3.forceLink(links).id((d) => d.id).distance((l) => (l.target.type === 'world' ? 260 : 120)).strength((l) => (l.target.type === 'world' ? 0.02 : 0.08)))
      .force('charge', d3.forceManyBody().strength((d) => -(8 + d.r * 4)).distanceMax(320))
      .force('radial', d3.forceRadial((d) => RADIUS[d.type] ?? 900).strength(0.6))
      .force('collide', d3.forceCollide((d) => d.r + 2.5))
      .stop();
    for (let i = 0; i < 260; i++) sim.tick();
    quad = d3.quadtree(nodes, (d) => d.x, (d) => d.y);
  }

  // ------------------------------------------------------------------ render
  function resize() {
    DPR = window.devicePixelRatio || 1; W = innerWidth; H = innerHeight;
    cv.width = W * DPR; cv.height = H * DPR;
  }
  const colorOf = (n) => (n.type === 'group' ? WORLD_COL[n.data.world] : COL[n.type]);
  const t0 = performance.now();

  function draw(now) {
    const k = transform.k;
    cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    cx.clearRect(0, 0, W, H);
    cx.translate(transform.x, transform.y); cx.scale(k, k);

    cx.lineWidth = 1 / k; cx.strokeStyle = 'rgba(255,255,255,0.03)';
    for (const r of [300, 590, 860, 1220, 1540]) { cx.beginPath(); cx.arc(0, 0, r, 0, Math.PI * 2); cx.stroke(); }

    const active = hl != null;
    cx.lineWidth = 0.7 / k;
    cx.strokeStyle = active ? 'rgba(160,170,195,0.03)' : 'rgba(160,170,195,0.08)';
    cx.beginPath();
    for (const l of links) { if (active && hlLinks.has(l)) continue; curve(l.source, l.target); }
    cx.stroke();
    if (active) {
      cx.lineWidth = 1.4 / k;
      for (const l of hlLinks) {
        cx.strokeStyle = hexA(colorOf(l.target.type === 'world' ? l.source : l.target), 0.6);
        cx.beginPath(); curve(l.source, l.target); cx.stroke();
      }
      // impulses travelling outward along the lit paths
      const t = (now - t0) / 1700;
      cx.fillStyle = 'rgba(255,255,255,0.95)';
      for (const l of hlLinks) {
        const p = (t + l.phase) % 1, q = ctrl(l.source, l.target);
        cx.beginPath();
        cx.arc(bez(l.source.x, q[0], l.target.x, p), bez(l.source.y, q[1], l.target.y, p), 1.9 / Math.sqrt(k), 0, Math.PI * 2);
        cx.fill();
      }
    }

    for (const n of nodes) {
      const on = !active || hl.has(n.id);
      const dimmed = n.type === 'nvq' && district && !nvqCount(n.data);
      const c = colorOf(n);
      cx.globalAlpha = on ? (dimmed ? 0.3 : 1) : 0.1;
      if (on && active && (n === selected || n.type !== 'group' || hl.size < 60)) { cx.shadowColor = c; cx.shadowBlur = 16; }
      cx.fillStyle = n.type === 'group' && !routesOf(n).length ? hexA(c, 0.45) : c;
      cx.beginPath(); cx.arc(n.x, n.y, n.r, 0, Math.PI * 2); cx.fill();
      cx.shadowBlur = 0;
      if (n === selected || n === hovered) { cx.strokeStyle = '#fff'; cx.lineWidth = 2 / k; cx.beginPath(); cx.arc(n.x, n.y, n.r + 4 / k, 0, Math.PI * 2); cx.stroke(); }
    }
    cx.globalAlpha = 1;

    // labels stay the same size on screen; placed in priority order and skipped where they would overlap
    cx.setTransform(DPR, 0, 0, DPR, 0, 0);
    cx.textAlign = 'center'; cx.textBaseline = 'top'; cx.lineJoin = 'round';
    const cands = [];
    for (const n of nodes) {
      const lit = active && hl.has(n.id);
      const always = n.type === 'root' || n.type === 'stage' || n.type === 'stream' || n.type === 'work' || n.type === 'world' || n.type === 'any' || n.type === 'govlevel';
      const show = n === hovered || n === selected || (always && (!active || lit)) || lit ||
        (!active && (n.r * k > 10 || (k > 2.2 && n.type !== 'nvq') || k > 3.5));
      if (!show) continue;
      const pri = (n === selected || n === hovered ? 1e6 : 0) + (always ? 1e5 : 0) + (lit ? 1e4 : 0) + n.r;
      cands.push([pri, n, always, lit]);
    }
    cands.sort((x, y) => y[0] - x[0]);
    const placed = [];
    for (const [, n, always, lit] of cands) {
      const fs = n.type === 'root' || n.type === 'stage' ? 15 : always ? 13 : 11.5;
      cx.font = `${always || n === selected ? 600 : 500} ${fs}px Inter, sans-serif`;
      const label = n.label.length > 44 ? n.label.slice(0, 42) + '…' : n.label;
      const w = cx.measureText(label).width;
      const px = n.x * k + transform.x, py = n.y * k + transform.y, rr = n.r * k + 4;
      if (px < -200 || px > W + 200 || py < -50 || py > H + 50) continue;
      // try below, above, right, left of the node; skip the label if every spot is taken
      const spots = [[px, py + rr], [px, py - rr - fs - 2], [px + rr + w / 2 + 2, py - fs / 2], [px - rr - w / 2 - 2, py - fs / 2]];
      const must = n === selected || n === hovered;
      let sx = null, sy = null;
      for (const [x, y] of spots) {
        const r = [x - w / 2 - 3, y - 1, x + w / 2 + 3, y + fs + 2];
        if (must || !placed.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) { placed.push(r); sx = x; sy = y; break; }
      }
      if (sx == null) continue;
      cx.strokeStyle = 'rgba(11,13,18,0.9)'; cx.lineWidth = 3.5; cx.strokeText(label, sx, sy);
      cx.fillStyle = !active || lit ? (always ? '#f1f5f9' : '#cbd5e1') : 'rgba(203,213,225,0.3)';
      cx.fillText(label, sx, sy);
    }
    requestAnimationFrame(draw);
  }
  // gentle curves read as nerve fibres rather than a wiring diagram
  function ctrl(a, b) {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
    return [mx - dy * 0.12, my + dx * 0.12];
  }
  function curve(a, b) { const q = ctrl(a, b); cx.moveTo(a.x, a.y); cx.quadraticCurveTo(q[0], q[1], b.x, b.y); }
  const bez = (a, q, b, t) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * q + t * t * b;
  function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }

  // ------------------------------------------------------------------ highlight
  // A node lights up every route back to "You", and what it leads to one step outward.
  function collect(n) {
    const set = new Set([n.id]);
    const up = (id) => { for (const p of parents.get(id)) { const t = N.get(p).type; if (t === 'group' || t === 'world' || set.has(p)) continue; set.add(p); up(p); } };
    const down = (id, depth) => {
      for (const c of kids.get(id)) {
        const t = N.get(c).type;
        if (t === 'world' && n.type !== 'group') continue;
        if (!set.has(c)) set.add(c);
        if (depth > 0 && t !== 'group' && t !== 'world') down(c, depth - 1);
      }
    };
    if (n.type === 'world') {
      for (const g of parents.get(n.id)) { set.add(g); up(g); }
    } else {
      up(n.id);
      down(n.id, n.type === 'root' || n.type === 'stage' ? 1 : n.type === 'stream' || n.type === 'sector' || n.type === 'govlevel' || n.type === 'any' || n.type === 'work' ? 1 : 0);
      if (n.type === 'group') set.add('w:' + n.data.world);
    }
    return set;
  }
  function setHighlight(n) {
    if (!n) { hl = null; hlLinks = null; return; }
    hl = collect(n);
    hlLinks = new Set(links.filter((l) => hl.has(l.source.id) && hl.has(l.target.id)));
    hlLinks.forEach((l) => (l.phase = Math.random()));
  }

  function select(n, opts = {}) {
    selected = n; focusTitle = opts.title ?? null;
    setHighlight(n);
    if (!n) { $('#panel').hidden = true; return; }
    if (opts.panel !== false) panel(n);
    if (opts.fly !== false) flyTo(hl);
  }

  function flyTo(set) {
    const pts = [...set].map((id) => N.get(id));
    const x0 = d3.min(pts, (d) => d.x) - 70, x1 = d3.max(pts, (d) => d.x) + 70, y0 = d3.min(pts, (d) => d.y) - 70, y1 = d3.max(pts, (d) => d.y) + 70;
    const panelW = $('#panel').hidden || W < 1100 ? 0 : 450;
    const availW = W - panelW, availH = H - 200;
    const k = Math.min(3, 0.9 * Math.min(availW / (x1 - x0), availH / (y1 - y0)));
    const t = d3.zoomIdentity.translate(availW / 2, 100 + availH / 2).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    d3.select(cv).transition().duration(1400).ease(d3.easeCubicInOut).call(zoom.transform, t);
  }
  const homeTransform = () => d3.zoomIdentity.translate(W / 2, H / 2 + 10).scale(Math.min(W / 3500, (H - 150) / 3300));
  function fitAll() { d3.select(cv).transition().duration(1200).call(zoom.transform, homeTransform()); }

  // ------------------------------------------------------------------ side panel
  const kindLine = (label, color) => `<div class="kind"><i style="background:${color}"></i>${esc(label)}</div>`;
  const chip = (id, label) => `<span class="chip" data-node="${esc(id)}">${esc(label)}</span>`;
  const groupsOf = (isco) => isco.map((x) => N.get('g:' + x)).filter(Boolean);
  const sumTitles = (gs) => gs.reduce((s, n) => s + n.data.count, 0);
  const metric = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;

  function panel(n) {
    let h = '';
    const d = n.data;
    if (n.type === 'group') {
      const tis = groupTitles[d.i];
      const sampleTi = focusTitle ?? tis.find((ti) => J.desc[ti] >= 0) ?? tis[0];
      const routes = routesOf(n).map((id) => N.get(id));
      const uni = routes.filter((r) => r.type === 'course'), voc = routes.filter((r) => r.type === 'nvq'), pub = routes.filter((r) => r.type === 'gov'), work = routes.some((r) => r.type === 'work');
      const streams = [...new Set(uni.flatMap((c) => c.data.streams))];
      h += kindLine('Job family · ' + N.get('w:' + d.world).label, WORLD_COL[d.world]);
      h += `<h2>${esc(d.name)}</h2>`;
      h += `<div class="metrics">${metric(fmt(d.count), 'job titles')}${metric(routes.length, 'Sri Lankan routes')}${metric(esc(tierShort(d.tier)), 'usual level')}</div>`;
      if (J.desc[sampleTi] >= 0) h += `<h3>${esc(J.titles[sampleTi])}</h3><p class="lede">${esc(J.descs[J.desc[sampleTi]])}</p>`;
      else if (focusTitle != null) h += `<h3>${esc(J.titles[sampleTi])}</h3>`;
      h += `<h3>Routes from Sri Lanka</h3>`;
      if (uni.length) h += `<div class="route"><div class="step">A/L <b>${esc(streams.map((s) => (s === 'any' ? 'several streams' : streamName(s))).join(', '))}</b>, then a degree</div><div class="chips">${uni.map((c) => chip(c.id, c.label)).join('')}</div></div>`;
      if (work) h += `<div class="route"><div class="step"><b>No O/L needed:</b> start work and learn on the job</div></div>`;
      for (const [st, txt] of [['pre', 'An <b>NVQ course</b> with no O/L pass needed'], ['ol', 'After an O/L pass, an <b>NVQ course</b>'], ['al', 'After A/L, an <b>NVQ course</b>']]) {
        const vs = voc.filter((c) => (c.data.stage || 'ol') === st);
        if (vs.length) h += `<div class="route"><div class="step">${txt}${district ? `, ${vs.filter((c) => nvqCount(c.data)).length} of ${vs.length} offered in ${esc(district)}` : ''}</div><div class="chips">${vs.map((c) => chip(c.id, c.label + levels(c.data))).join('')}</div></div>`;
      }
      if (pub.length) h += `<div class="route"><div class="step"><b>Public service and professions</b></div><div class="chips">${pub.map((c) => chip(c.id, c.label)).join('')}</div></div>`;
      if (!routes.length) h += `<p class="lede">Usual level: ${esc(M.tiers[d.tier])}. No Sri Lankan course is linked to this family yet; a careers adviser can suggest where to train.</p>`;
      h += `<h3>Job titles in this family</h3><input class="filter" id="tf" placeholder="Filter ${fmt(d.count)} titles">`;
      h += `<div class="titles" id="tl"></div><span class="more" id="tm"></span>`;
    } else if (n.type === 'course') {
      const gs = groupsOf(d.isco);
      h += kindLine('State university degree', COL.course) + `<h2>${esc(d.name)}</h2>`;
      h += `<div class="metrics">${metric(d.universities.length, 'universities')}${metric(fmt(sumTitles(gs)), 'job titles it leads to')}</div>`;
      h += `<h3>A/L stream</h3><div class="chips">${d.streams.map((s) => chip(s === 'any' ? 'any' : 's:' + s, s === 'any' ? 'Several streams (subject rules below)' : streamName(s))).join('')}</div>`;
      h += offersTable(d);
      if (d.ol) {
        const g = Object.entries(d.ol.grades).filter(([k]) => !(d.ol.sinhalaOrTamil && (k === 'Sinhala' || k === 'Tamil')));
        const lang = d.ol.sinhalaOrTamil ? [`Sinhala or Tamil Language ${GRADE[d.ol.grades.Sinhala || d.ol.grades.Tamil]}`] : [];
        h += `<h3>O/L grades needed</h3><p class="lede">${[...g.map(([k, v]) => `${k} ${GRADE[v]}`), ...lang].map(esc).join(', ')}</p>`;
      }
      h += `<h3>Leads to</h3><div class="chips">${gs.map((g) => chip(g.id, g.label)).join('')}</div>`;
      h += `<h3>Entry rules</h3>`;
      if (d.rules.length) {
        const seen = new Set();
        for (const r of d.rules) {
          if (!r.req || seen.has(r.req)) continue; seen.add(r.req);
          const t = r.req.length > 520 ? r.req.slice(0, 500).replace(/\s\S*$/, '') + '… (continues in the handbook)' : r.req;
          h += `<p class="lede rule">${esc(t)}</p>`;
        }
        const r0 = d.rules.find((r) => r.duration || r.intake);
        if (r0) h += `<p class="lede">${r0.duration ? 'Duration: ' + esc(r0.duration.replace(/^0/, '')) + '. ' : ''}${r0.intake ? 'Places this year: ' + fmt(r0.intake) + '.' : ''}</p>`;
      } else h += `<p class="lede">See section 2.2 of the UGC Student Handbook 2025/2026 for the subject rules of this course.</p>`;
      if (d.aptitude) h += `<p class="lede"><b>You must also pass a practical or aptitude test</b> held by the university.</p>`;
      h += `<p class="note">Quoted from the UGC Student Handbook 2025/2026. Selection also depends on your Z-score and district. Check the handbook for your year.</p>`;
    } else if (n.type === 'nvq') {
      const gs = groupsOf(d.isco);
      const ds = Object.entries(d.districts).sort((a, b) => b[1] - a[1]);
      h += kindLine('NVQ course · ' + d.sector, COL.nvq) + `<h2>${esc(d.name)}</h2>`;
      h += `<div class="metrics">${metric('L' + d.levels.join(', '), 'NVQ levels')}${metric(d.centres, d.centres === 1 ? 'training centre' : 'training centres')}${metric(ds.length, 'districts')}</div>`;
      h += `<h3>Who can join</h3><p class="lede">${Object.entries(d.entry).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${esc(ENTRY_LABEL[k] || k)}: ${v}`).join('<br>')}</p>`;
      h += `<h3>Leads to</h3><div class="chips">${gs.map((g) => chip(g.id, g.label)).join('')}</div>`;
      h += centreTable(d);
      if (d.units.length) h += `<h3>What you learn</h3><ul class="units">${d.units.map((u) => `<li>${esc(u)}</li>`).join('')}</ul><p class="note">Units of the National Competency Standard for this course.</p>`;
      h += `<h3>Districts</h3><p class="lede">${ds.map(([k, v]) => (k === district ? `<b>${esc(k)} (${v})</b>` : `${esc(k)} (${v})`)).join(', ')}</p>`;
      h += `<p class="note">Source: TVEC accredited course register (TVET Guide), read ${esc(M.nvqRead || '2026-12-03')}. Phone numbers from a May 2026 copy of the register: call the centre to check intake dates.</p>`;
    } else if (n.type === 'gov') {
      const gs = groupsOf(d.isco);
      h += kindLine('Public service or profession', COL.gov) + `<h2>${esc(d.name)}</h2><p class="lede">${esc(d.what)}</p>`;
      if (d.status !== 'checked') h += `<p class="warn">Not yet confirmed from a current official notice. Check before you rely on it.</p>`;
      h += `<h3>When</h3><p class="lede">${esc(M.entryLabels[d.entry] || d.entry)}</p>`;
      h += `<h3>Who can apply</h3><p class="lede rule">${esc(d.apply)}</p>`;
      if (d.age) h += `<p class="lede">Age: ${esc(d.age)}</p>`;
      h += `<h3>Leads to</h3><div class="chips">${gs.map((g) => chip(g.id, g.label)).join('')}</div>`;
      h += `<p class="note">Source: ${d.sources.map(esc).join('; ')}. Checked ${esc(M.govChecked || '')}. Rules change with every Gazette notice: check the current one before you apply.</p>`;
    } else if (n.type === 'world') {
      const gs = parents.get(n.id).map((id) => N.get(id)).sort((a, b) => b.data.count - a.data.count);
      h += kindLine('Field of work', '#f1f5f9') + `<h2>${esc(n.label)}</h2>`;
      h += `<div class="metrics">${metric(fmt(d.count), 'job titles')}${metric(gs.length, 'job families')}${metric(gs.filter((g) => routesOf(g).length).length, 'with a Sri Lankan route')}</div>`;
      h += `<h3>Job families</h3><div class="chips">${gs.map((g) => chip(g.id, `${g.label} · ${fmt(g.data.count)}`)).join('')}</div>`;
    } else {
      const ks = kids.get(n.id).map((id) => N.get(id)).filter((x) => x.type !== 'world');
      const gsSet = new Set();
      const walk = (id, depth) => kids.get(id).forEach((c) => { const t = N.get(c).type; if (t === 'group') gsSet.add(c); else if (depth && t !== 'world') walk(c, depth - 1); });
      walk(n.id, 3);
      const gs = [...gsSet].map((id) => N.get(id));
      const label = { root: 'Start here', stage: 'Starting point', stream: 'A/L stream', any: 'A/L', sector: 'NVQ sector', govlevel: 'Public service and professions', work: 'Starting point' }[n.type];
      h += kindLine(label, colorOf(n)) + `<h2>${esc(n.label)}</h2>`;
      h += `<div class="metrics">${metric(ks.length, n.type === 'root' ? 'pathways' : 'options')}${metric(gs.length, 'job families')}${metric(fmt(sumTitles(gs)), 'job titles')}</div>`;
      if (n.type === 'stream' || n.type === 'any') h += admissionNote();
      if (n.type === 'stream') h += `<p class="note">Plus the ${kids.get('any').length} degree courses open to students from several streams (each has its own subject rules).</p>`;
      if (n.id === 'st:pre') h += `<p class="note">NVQ courses whose entry is "up to grade 8", "up to grade 9" or "studied up to O/L": an O/L pass is not required. Source: TVEC register.</p>`;
      if (n.type === 'work') h += `<p class="note">Elementary jobs (ISCO skill level 1) need primary schooling and are learned on the job. Many lead on to NVQ courses later.</p>`;
      h += `<h3>${n.type === 'root' ? 'Where you can start' : 'Options'}</h3><div class="chips">${ks.map((x) => chip(x.id, x.label)).join('')}</div>`;
    }
    $('#panelBody').innerHTML = h;
    $('#panel').hidden = false;
    $('#panel').scrollTop = 0;
    if (n.type === 'group') titleList(n, '');
  }
  function titleList(n, q) {
    const tis = groupTitles[n.data.i];
    const ql = q.toLowerCase();
    const list = ql ? tis.filter((ti) => titlesLower[ti].includes(ql)) : tis.slice();
    if (focusTitle != null && !ql) { const i = list.indexOf(focusTitle); if (i > 0) { list.splice(i, 1); list.unshift(focusTitle); } }
    let shown = 160;
    const render = () => {
      $('#tl').innerHTML = list.slice(0, shown).map((ti) => `<div class="${ti === focusTitle ? 'hl' : ''}">${esc(J.titles[ti])}</div>`).join('');
      $('#tm').textContent = list.length > shown ? `Show more (${fmt(list.length - shown)} left)` : '';
    };
    render();
    $('#tm').onclick = () => { shown += 500; render(); };
    $('#tf').oninput = (e) => titleList(n, e.target.value);
    if (q) $('#tf').value = q;
  }
  const levels = (c) => (c.levels.length ? ' · L' + (c.levels.length > 1 ? Math.min(...c.levels) + '-' + Math.max(...c.levels) : c.levels[0]) : '');
  const streamName = (s) => (M.streams.find((x) => x.id === s) || {}).name || s;
  const tierShort = (t) => ({ start: 'On the job', nvq: 'NVQ 3-4', diploma: 'Diploma', degree: 'Degree', senior: 'Degree +' }[t]);



  // ------------------------------------------------------------------ NVQ centres
  const ENTRY_SHORT = { 'None': 'No qualification', 'Upto grade 8': 'Grade 8', 'Upto grade 9': 'Grade 9', 'Upto O/L': 'Up to O/L', 'Pass O/L': 'O/L pass', 'Pass A/L': 'A/L pass', 'Other': 'Other', 'Not Found': 'Not stated' };
  function centreTable(d) {
    if (!district) return `<h3>Where to train</h3><p class="lede">Offered at ${d.centres} ${d.centres === 1 ? 'centre' : 'centres'}. Choose your district at the bottom of the screen to see the centres near you.</p>`;
    const rows = d.offers.filter((o) => M.centres[o[0]].district === district);
    if (!rows.length) return `<h3>Where to train in ${esc(district)}</h3><p class="lede">Not offered in ${esc(district)} at the moment. See the districts below.</p>`;
    const by = new Map();
    for (const o of rows) { if (!by.has(o[0])) by.set(o[0], []); by.get(o[0]).push(o); }
    const html = [...by].map(([ci, os]) => {
      const c = M.centres[ci];
      const lines = os.map((o) => `${esc(o[1])}, ${esc(o[2])} months, ${esc(o[3])}, ${esc(o[4].toLowerCase())}. Entry: ${esc(ENTRY_SHORT[o[5]] || o[5])}`).join('<br>');
      return `<div class="centre"><b>${esc(c.name)}</b> <span class="dim">${esc(c.type || '')}${c.phone ? ', ' + esc(c.phone.replace(/^(\d{3})(\d{3})(\d+)$/, '$1 $2 $3')) : ''}</span><div class="dim">${lines}</div></div>`;
    }).join('');
    return `<h3>Where to train in ${esc(district)} (${by.size})</h3>${html}`;
  }

  // ------------------------------------------------------------------ university places and last year's cut-offs
  const GRADE = { S: '(ordinary pass)', C: '(credit)', B: '(very good pass)' };
  const zfmt = (v) => (v === null ? 'No one qualified' : v.toFixed(4));
  function offersTable(d) {
    const rows = d.offers.map((o) => {
      const cs = o.cutoffs;
      let cell;
      if (!cs.length) cell = '<span class="dim">New course: no figure yet</span>';
      else if (district) cell = cs.map((c) => (c.label ? `<small>${esc(STREAM_LABEL[c.label] || c.label)}</small> ` : '') + esc(zfmt(c.z[district]))).join('<br>');
      else cell = cs.map((c) => {
        const v = Object.values(c.z).filter((x) => x !== null);
        return (c.label ? `<small>${esc(STREAM_LABEL[c.label] || c.label)}</small> ` : '') + (v.length ? `${Math.min(...v).toFixed(2)} to ${Math.max(...v).toFixed(2)}` : 'No one qualified');
      }).join('<br>');
      return `<tr><td>${esc(o.university)}<br><small class="dim">Course code ${esc(o.code)}</small></td><td class="z">${cell}</td></tr>`;
    }).join('');
    const merit = d.offers.some((o) => o.cutoffs.some((c) => c.meritOnly));
    return `<h3>Where, and last year's Z-score</h3><table class="offers"><thead><tr><th>University</th><th>${district ? 'Min Z, ' + esc(district) : 'Min Z, all districts'}</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="note">${district ? '' : 'Choose your district at the bottom of the screen to see the score for your district. '}The lowest Z-score that won a place in 2024/25 (A/L 2024).${merit ? ' Selection for this course is on island-wide merit only, so the score is the same in every district.' : ''} "No one qualified" means no student from that district got a place. Scores change every year: use them as a guide to demand only.</p>`;
  }
  const STREAM_LABEL = { arts: 'Arts stream', commerce: 'Commerce stream', bio: 'Bio science stream', science: 'Bio or physical science', other: 'Other streams', any: 'Any subjects' };
  const DISADVANTAGED = ['Nuwara Eliya', 'Hambantota', 'Jaffna', 'Kilinochchi', 'Mannar', 'Mullaitivu', 'Vavuniya', 'Trincomalee', 'Batticaloa', 'Ampara', 'Puttalam', 'Anuradhapura', 'Polonnaruwa', 'Badulla', 'Monaragala', 'Ratnapura'];
  function admissionNote() {
    return `<h3>How university places are given</h3><p class="lede">You need at least an S in all three A/L subjects in one sitting (within three attempts) and 30% in the Common General Paper.
      Up to 40% of places go on island-wide merit, up to 55% to each district by population, and 5% to 16 educationally disadvantaged districts${district && DISADVANTAGED.includes(district) ? `, including ${esc(district)}` : ''}.
      Most Arts courses use island-wide merit only. University study is free, and most students get Mahapola or bursary support.</p>
      <p class="note">Source: UGC Student Handbook 2025/2026, sections 1.2 and 1.6.</p>`;
  }

  // ------------------------------------------------------------------ tour (monitor mode)
  function tourStep() {
    const candidates = nodes.filter((n) => n.type === 'group' && routesOf(n).length && !n.data.catchall);
    const n = pick(candidates);
    const ti = pick(groupTitles[n.data.i]);
    select(n, { panel: false, title: ti });
    const routes = routesOf(n).map((id) => N.get(id));
    const c = routes.find((r) => r.type === 'course'), v = routes.find((r) => r.type === 'nvq'), g = routes.find((r) => r.type === 'gov');
    const via = [];
    if (c) via.push(`A/L <b>${esc(c.data.streams.map((s) => (s === 'any' ? 'several streams' : streamName(s))).slice(0, 2).join(' or '))}</b>, then <b>${esc(c.label)}</b>`);
    const vp = routes.find((r) => r.type === 'nvq' && r.data.stage === 'pre');
    if (routes.some((r) => r.type === 'work')) via.unshift('<b>no O/L needed</b>, learn on the job');
    if (vp) via.push(`NVQ <b>${esc(vp.label)}</b> (no O/L pass needed)`);
    else if (v) via.push(`NVQ <b>${esc(v.label)}</b>`);
    if (g) via.push(`<b>${esc(g.label)}</b>`);
    $('#ticker').innerHTML = `<div class="k">A possible future · ${esc(N.get('w:' + n.data.world).label)}</div><div class="t">${esc(J.titles[ti])}</div>
      <div class="p">One of ${fmt(n.data.count)} titles in <b>${esc(n.label)}</b>.<br>Routes: ${via.join(' · ')}</div>`;
    $('#ticker').classList.remove('hide');
  }
  function setTour(on) {
    touring = on;
    $('#tour').textContent = on ? 'Pause tour' : 'Start tour';
    $('#tour').setAttribute('aria-pressed', String(on));
    clearInterval(tourTimer);
    $('#ticker').classList.toggle('hide', !on);
    if (on) { $('#panel').hidden = true; tourStep(); tourTimer = setInterval(tourStep, TOUR_MS); }
  }
  function userActed() {
    if (touring) setTour(false);
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => setTour(true), IDLE_MS);
  }

  // ------------------------------------------------------------------ search
  const kindName = (n) => ({ stage: 'Starting point', work: 'Starting point', stream: 'A/L stream', any: 'A/L', course: 'Degree course', sector: 'NVQ sector', nvq: 'NVQ course', govlevel: 'Public routes', gov: 'Public route', world: 'Field of work' }[n.type] || '');
  function search(q) {
    const box = $('#results');
    const ql = q.trim().toLowerCase();
    if (ql.length < 2) { box.classList.remove('on'); return; }
    const out = [];
    for (const n of nodes) if (n.type !== 'group' && n.type !== 'root' && n.label.toLowerCase().includes(ql)) out.push({ n, label: n.label, kind: kindName(n) });
    for (const n of nodes) if (n.type === 'group' && n.label.toLowerCase().includes(ql)) out.push({ n, label: n.label, kind: 'Job family' });
    const hits = [];
    for (let i = 0; i < titlesLower.length && hits.length < 400; i++) if (titlesLower[i].includes(ql)) hits.push(i);
    hits.sort((a, b) => J.titles[a].length - J.titles[b].length);
    hits.slice(0, 10).forEach((ti) => out.push({ n: N.get('g:' + M.groups[J.group[ti]].code), label: J.titles[ti], kind: 'Job title', ti }));
    const shown = out.slice(0, 16);
    box.innerHTML = shown.map((r, i) => `<button data-i="${i}" class="${i ? '' : 'sel'}"><span>${esc(r.label)}</span><small>${esc(r.kind)}</small></button>`).join('') ||
      '<button disabled><span>No match</span></button>';
    box.classList.add('on');
    box.onclick = (e) => { const bt = e.target.closest('button[data-i]'); if (bt) choose(shown[+bt.dataset.i]); };
    $('#q').onkeydown = (e) => { if (e.key === 'Enter' && shown[0]) choose(shown[0]); if (e.key === 'Escape') box.classList.remove('on'); };
  }
  function choose(r) { userActed(); $('#results').classList.remove('on'); select(r.n, { title: r.ti }); }

  // ------------------------------------------------------------------ init
  function init() {
    titlesLower = J.titles.map((t) => t.toLowerCase());
    build();
    layout();
    resize();
    addEventListener('resize', resize);

    $('#stats').innerHTML = [
      [M.total, 'job titles', 'hero'], [M.groups.length, 'job families'], [M.ugc.length, 'degree courses'],
      [M.nvq.filter(liveNvq).length, 'NVQ courses'], [M.nvq.filter((c) => liveNvq(c) && c.stage === 'pre').length, 'with no O/L pass needed'],
    ].map(([v, l, c]) => `<div class="stat ${c || ''}"><b data-v="${v}">0</b><span>${l}</span></div>`).join('');
    document.querySelectorAll('.stat b').forEach((el) => {
      const end = +el.dataset.v, s = performance.now();
      const f = (t) => { const p = Math.min(1, (t - s) / 2600); el.textContent = fmt(Math.round(end * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(f); };
      requestAnimationFrame(f);
    });
    $('#legend').innerHTML = [['#ffffff', 'You'], [COL.stream, 'A/L stream'], [COL.course, 'Degree course'], [COL.nvq, 'Vocational (NVQ)'],
      [COL.gov, 'Public service'], [COL.work, 'Learn on the job'], ['conic-gradient(#f472b6,#22d3ee,#4ade80,#f59e0b,#f472b6)', 'Job family'], ['#f1f5f9', 'Field of work']]
      .map(([c, l]) => `<span><i style="background:${c}"></i>${l}</span>`).join('');

    const ds = new Set(); M.nvq.forEach((c) => Object.keys(c.districts).forEach((x) => ds.add(x)));
    $('#district').innerHTML = '<option value="">All Sri Lanka</option>' + [...ds].sort().map((x) => `<option ${x === district ? 'selected' : ''}>${esc(x)}</option>`).join('');
    $('#district').onchange = (e) => { district = e.target.value; localStorage.setItem('fm-district', district); if (selected && !$('#panel').hidden) panel(selected); };

    zoom = d3.zoom().scaleExtent([0.15, 8]).on('zoom', (e) => { transform = e.transform; if (e.sourceEvent) userActed(); });
    d3.select(cv).call(zoom).on('dblclick.zoom', null);
    const hit = (ev) => {
      const [mx, my] = d3.pointer(ev, cv);
      const [x, y] = transform.invert([mx, my]);
      const n = quad.find(x, y, 14 / transform.k + 6);
      return n && Math.hypot(n.x - x, n.y - y) < n.r + 10 / transform.k ? n : null;
    };
    cv.addEventListener('pointermove', (ev) => { hovered = hit(ev); cv.style.cursor = hovered ? 'pointer' : 'grab'; });
    cv.addEventListener('click', (ev) => { userActed(); const n = hit(ev); select(n); });
    $('#panelBody').addEventListener('click', (e) => { const c = e.target.closest('[data-node]'); if (c) { userActed(); select(N.get(c.dataset.node)); } });
    $('#closePanel').onclick = () => { userActed(); select(null); };
    $('#q').oninput = (e) => { userActed(); search(e.target.value); };
    $('#tour').onclick = () => { if (touring) userActed(); else setTour(true); };
    $('#reset').onclick = () => { userActed(); select(null); fitAll(); };
    $('#info').onclick = about;
    addEventListener('keydown', (e) => { if (e.key === 'Escape') { select(null); $('#results').classList.remove('on'); } });

    d3.select(cv).call(zoom.transform, homeTransform());
    requestAnimationFrame(draw);
    $('#loading').classList.add('done');
    setTimeout(() => $('#loading').remove(), 800);
    const f = new URLSearchParams(location.search).get('focus');
    if (f && N.get(f)) { setTour(false); select(N.get(f)); }
    else if (touring) { $('#ticker').classList.add('hide'); setTimeout(() => setTour(true), 2600); }
    else setTour(false);
  }

  function about() {
    const d = $('#about');
    d.innerHTML = `<h2>About this map</h2>
      <p>${fmt(M.total)} unique job titles from five open occupation databases, grouped into ${M.groups.length} job families (ISCO-08).
      Sri Lankan routes: ${M.ugc.length} state university degree courses (UGC Student Handbook 2025/2026), ${M.nvq.filter(liveNvq).length} TVEC accredited NVQ courses
      with their districts, and ${M.gov.length} public service and professional routes.</p>
      <p>A job title is a name people use for their work: several can mean the same job, and some are used only in some countries.
      A route shows where a course can lead, not a guaranteed job. Always check current entry rules.</p>
      <ul>${M.sources.map((s) => `<li><a href="${s.url}" target="_blank" rel="noopener">${esc(s.name)}</a>, ${esc(s.by)} (${esc(s.licence)})</li>`).join('')}</ul>
      <p style="margin-top:16px"><button class="btn" onclick="this.closest('dialog').close()">Close</button></p>`;
    d.showModal();
  }
})();
