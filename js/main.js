/* Gravity Lab — rendering, camera, input & UI. */
'use strict';
(function () {
  const GL = window;
  const canvas = document.getElementById('space');
  const ctx = canvas.getContext('2d');

  // ---------------- state ----------------

  const sim = new GL.Sim();
  let preset = null;            // active preset descriptor
  let presetCfg = null;         // its generated config
  let timeScale = 1;            // sim seconds per real second
  let speedMul = 1;             // user speed slider multiplier
  let trailFrac = 0.6;          // user trail slider (0..1)
  let showTrails = true;
  let followMode = 'com';       // 'none' | 'com' | body object
  let selected = null;
  let E0 = 0;                   // energy baseline for drift readout
  let lastCount = 0;
  let presetBodyCount = 0;      // body count at load — lap counter validity
  let spawnMass = 1;

  const cam = { x: 0, y: 0, zoom: 20, tx: 0, ty: 0, tzoom: 20 };
  let W = 0, H = 0, DPR = 1;

  // input state
  let aim = null;               // {x0,y0,x1,y1} world coords while dragging
  let panning = null;           // {sx,sy,camx,camy}
  let spaceHeld = false;
  let spacePanned = false;      // space was used for panning → don't toggle pause on release
  const pointers = new Map();   // pinch support
  let pinch = null;

  // effects
  const sparks = [];            // {x,y,vx,vy,life,color}
  const rings = [];             // {x,y,r,life,color}

  // ---------------- starfield ----------------

  // Two depth layers, each drawn tiled with a small camera-derived offset so
  // panning gives gentle parallax instead of a frozen backdrop.
  let starFar = null, starNear = null;
  function makeStarLayer(count, scale, alphaMul) {
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(W * DPR);
    cv.height = Math.ceil(H * DPR);
    const c = cv.getContext('2d');
    c.scale(DPR, DPR);
    for (let i = 0; i < count; i++) {
      const x = Math.random() * W, y = Math.random() * H;
      const r = (Math.random() < 0.85 ? Math.random() * 0.9 + 0.25 : Math.random() * 1.6 + 0.8) * scale;
      const a = (0.12 + Math.random() * 0.55) * alphaMul;
      const tint = Math.random();
      c.fillStyle = tint < 0.75 ? `rgba(220,230,255,${a})`
                  : tint < 0.9 ? `rgba(255,225,190,${a})`
                  : `rgba(180,220,255,${a})`;
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    }
    return cv;
  }
  function buildStars() {
    const n = Math.round((W * H) / 3400);
    starFar = makeStarLayer(Math.round(n * 0.65), 0.75, 0.7);  // dim & distant
    starNear = makeStarLayer(Math.round(n * 0.35), 1.15, 1);   // brighter & closer
  }
  function drawStarLayer(layer, k) {
    // k = parallax in CSS px per world unit; wrap-tile so panning never
    // reveals an edge (offsets land in (-size, 0]).
    const pw = layer.width, ph = layer.height;
    let ox = (-cam.x * k * DPR) % pw; if (ox > 0) ox -= pw;
    let oy = (-cam.y * k * DPR) % ph; if (oy > 0) oy -= ph;
    ctx.drawImage(layer, ox, oy);
    ctx.drawImage(layer, ox + pw, oy);
    ctx.drawImage(layer, ox, oy + ph);
    ctx.drawImage(layer, ox + pw, oy + ph);
  }

  // ---------------- glow sprites ----------------

  const glowCache = new Map();
  function glowSprite(color) {
    let s = glowCache.get(color);
    if (s) return s;
    const size = 128;
    s = document.createElement('canvas');
    s.width = s.height = size;
    const c = s.getContext('2d');
    const g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, color + 'cc');
    g.addColorStop(0.25, color + '55');
    g.addColorStop(0.6, color + '18');
    g.addColorStop(1, color + '00');
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    glowCache.set(color, s);
    return s;
  }

  // ---------------- camera helpers ----------------

  function worldToScreen(wx, wy) {
    return [(wx - cam.x) * cam.zoom + W / 2, (wy - cam.y) * cam.zoom + H / 2];
  }
  function screenToWorld(sx, sy) {
    return [(sx - W / 2) / cam.zoom + cam.x, (sy - H / 2) / cam.zoom + cam.y];
  }

  function fitView() {
    if (sim.bodies.length === 0) {
      if (presetCfg) cam.tzoom = Math.min(W, H) / (2.3 * presetCfg.viewRadius);
      cam.tx = 0; cam.ty = 0;
      return;
    }
    const com = sim.centerOfMass();
    let rMax = 0;
    for (const b of sim.bodies) {
      rMax = Math.max(rMax, Math.hypot(b.x - com.x, b.y - com.y) + b.r * 3);
    }
    rMax = Math.max(rMax, (presetCfg ? presetCfg.viewRadius * 0.25 : 2));
    cam.tx = com.x; cam.ty = com.y;
    cam.tzoom = Math.min(W, H) / (2.3 * rMax);
  }

  // ---------------- preset loading ----------------

  function loadPreset(id, pushHash) {
    const p = GL.PRESET_BY_ID[id] || GL.PRESETS[0];
    preset = p;
    presetCfg = p.make();
    sim.loadPreset(presetCfg);
    sim.mergeEvents.length = 0;
    sim.time = 0;
    timeScale = presetCfg.timeScale;
    trailFrac = presetCfg.trailFrac;
    selected = null;
    followMode = 'com';
    sparks.length = 0; rings.length = 0;
    for (const b of sim.bodies) b.trail = [];
    E0 = sim.energy();
    lastCount = sim.bodies.length;
    presetBodyCount = sim.bodies.length;
    // camera: exact frame, no easing on load
    cam.x = cam.tx = 0; cam.y = cam.ty = 0;
    cam.zoom = cam.tzoom = Math.min(W, H) / (2.3 * presetCfg.viewRadius);
    const com = sim.centerOfMass();
    if (com.M > 0) { cam.x = cam.tx = com.x; cam.y = cam.ty = com.y; }
    // UI sync
    ui.presetSelect.value = p.id;
    ui.presetDesc.textContent = p.desc;
    ui.collisions.checked = sim.collisions;
    ui.trail.value = String(Math.round(trailFrac * 100));
    ui.follow.checked = true;          // followMode was reset to 'com' above
    setPaused(false);                  // a fresh scenario should always run
    if (pushHash !== false) {
      try { history.replaceState(null, '', '#' + p.id); } catch (e) { /* file:// */ }
    }
    hint('Drag anywhere to launch a body — scroll to zoom');
  }

  function resetEnergyBaseline() { E0 = sim.energy(); }

  // ---------------- UI wiring ----------------

  const ui = {};
  function $(id) { return document.getElementById(id); }

  function buildPresetOptions() {
    const sel = ui.presetSelect;
    const groups = new Map();
    for (const p of GL.PRESETS) {
      if (!groups.has(p.group)) {
        const og = document.createElement('optgroup');
        og.label = p.group;
        sel.appendChild(og);
        groups.set(p.group, og);
      }
      const opt = document.createElement('option');
      opt.value = p.id; opt.textContent = p.name;
      groups.get(p.group).appendChild(opt);
    }
  }

  let hintTimer = 0;
  function hint(text) {
    ui.hint.textContent = text;
    ui.hint.classList.add('show');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => ui.hint.classList.remove('show'), 4200);
  }

  function setPaused(p) {
    sim.paused = p;
    ui.playPause.textContent = p ? '▶' : '⏸';
    ui.playPause.title = p ? 'Play (Space)' : 'Pause (Space)';
  }

  function setupUI() {
    ui.presetSelect = $('preset-select');
    ui.presetDesc = $('preset-desc');
    ui.playPause = $('btn-play');
    ui.speed = $('speed');
    ui.speedLabel = $('speed-label');
    ui.trail = $('trail');
    ui.collisions = $('toggle-collisions');
    ui.trailsToggle = $('toggle-trails');
    ui.follow = $('toggle-follow');
    ui.hud = $('hud');
    ui.hint = $('hint');
    ui.selInfo = $('sel-info');
    ui.about = $('about');

    buildPresetOptions();

    ui.presetSelect.addEventListener('change', () => loadPreset(ui.presetSelect.value));
    ui.playPause.addEventListener('click', () => setPaused(!sim.paused));
    $('btn-restart').addEventListener('click', () => loadPreset(preset.id));
    $('btn-clear').addEventListener('click', clearAll);
    $('btn-fit').addEventListener('click', fitView);

    ui.speed.addEventListener('input', () => {
      speedMul = Math.pow(10, parseFloat(ui.speed.value));      // log slider −1..0.6
      ui.speedLabel.textContent = speedMul.toFixed(speedMul < 1 ? 2 : 1) + '×';
    });
    ui.trail.addEventListener('input', () => { trailFrac = parseInt(ui.trail.value, 10) / 100; });
    ui.collisions.addEventListener('change', () => { sim.collisions = ui.collisions.checked; });
    ui.trailsToggle.addEventListener('change', () => { showTrails = ui.trailsToggle.checked; });
    ui.follow.addEventListener('change', () => {
      followMode = ui.follow.checked ? 'com' : 'none';
    });

    document.querySelectorAll('.chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        spawnMass = parseFloat(chip.dataset.mass);
      });
    });

    $('btn-about').addEventListener('click', () => ui.about.classList.add('open'));
    $('about-close').addEventListener('click', () => ui.about.classList.remove('open'));
    ui.about.addEventListener('click', (e) => { if (e.target === ui.about) ui.about.classList.remove('open'); });

    $('btn-del').addEventListener('click', deleteSelected);

    window.addEventListener('keydown', (e) => {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      // Space does double duty (pause tap / pan modifier), so pause fires on
      // keyup — and only if the hold wasn't used for a space-drag pan.
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) spacePanned = false; spaceHeld = true; }
      else if (e.key === 'r' || e.key === 'R') loadPreset(preset.id);
      else if (e.key === 'f' || e.key === 'F') fitView();
      else if (e.key === 'c' || e.key === 'C') clearAll();
      else if (e.key === 'Escape') { ui.about.classList.remove('open'); selected = null; if (followMode !== 'com' && followMode !== 'none') followMode = ui.follow.checked ? 'com' : 'none'; }
      else if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected();
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        spaceHeld = false;
        if (!spacePanned && !(e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName))) setPaused(!sim.paused);
      }
    });
  }

  function clearAll() {
    sim.clear();
    selected = null;
    resetEnergyBaseline();
    lastCount = 0;
    if (followMode !== 'com' && followMode !== 'none') followMode = ui.follow.checked ? 'com' : 'none';
    hint('Cleared. Drag to launch something new.');
  }

  function deleteSelected() {
    if (!selected) return;
    sim.removeBody(selected);
    if (followMode === selected) followMode = ui.follow.checked ? 'com' : 'none';
    selected = null;
    resetEnergyBaseline();
    lastCount = sim.bodies.length;
  }

  // ---------------- input ----------------

  function bodyAt(sx, sy) {
    const [wx, wy] = screenToWorld(sx, sy);
    let best = null, bestD = Infinity;
    for (const b of sim.bodies) {
      const d = Math.hypot(b.x - wx, b.y - wy);
      const hitR = Math.max(b.r * 1.6, 10 / cam.zoom);
      if (d < hitR && d < bestD) { best = b; bestD = d; }
    }
    return best;
  }

  function velScale() {
    // full-view-radius drag ≈ 2× characteristic orbital speed
    const M = Math.max(sim.totalMass(), spawnMass, 1);
    const R = presetCfg ? presetCfg.viewRadius : 20;
    const vChar = Math.sqrt(M / (R * 0.5));
    return (2.2 * vChar) / R;
  }

  function setupInput() {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 1) e.preventDefault();   // middle-click: no browser autoscroll
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        // begin pinch: cancel aim/pan
        aim = null; panning = null;
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: cam.zoom };
        return;
      }
      if (e.button === 2 || e.button === 1 || spaceHeld) {
        if (spaceHeld) spacePanned = true;      // this Space hold is a pan, not a pause
        panning = { sx: e.clientX, sy: e.clientY, camx: cam.x, camy: cam.y };
        return;
      }
      const hit = bodyAt(e.clientX, e.clientY);
      if (hit) {
        selected = hit;
        updateSelInfo();
        return;
      }
      const hadSelection = !!selected;
      selected = null;
      const [wx, wy] = screenToWorld(e.clientX, e.clientY);
      aim = { x0: wx, y0: wy, x1: wx, y1: wy, sx: e.clientX, sy: e.clientY, deselect: hadSelection };
    });

    canvas.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      if (p) { p.x = e.clientX; p.y = e.clientY; }
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const [wx, wy] = screenToWorld(mid.x, mid.y);
        cam.zoom = cam.tzoom = Math.max(0.05, Math.min(4000, pinch.zoom * (d / pinch.d)));
        // keep midpoint anchored
        cam.x = cam.tx = wx - (mid.x - W / 2) / cam.zoom;
        cam.y = cam.ty = wy - (mid.y - H / 2) / cam.zoom;
        followMode = 'none'; ui.follow.checked = false;
        return;
      }
      if (panning) {
        cam.x = cam.tx = panning.camx - (e.clientX - panning.sx) / cam.zoom;
        cam.y = cam.ty = panning.camy - (e.clientY - panning.sy) / cam.zoom;
        followMode = 'none'; ui.follow.checked = false;
        return;
      }
      if (aim) {
        const [wx, wy] = screenToWorld(e.clientX, e.clientY);
        aim.x1 = wx; aim.y1 = wy;
      }
    });

    function endPointer(e) {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (panning) { panning = null; return; }
      if (aim) {
        // A near-zero drag right after deselecting a body is just a
        // "click away" — don't spawn a stray body for it.
        const dragPx = Math.hypot(e.clientX - aim.sx, e.clientY - aim.sy);
        if (aim.deselect && dragPx < 5) { aim = null; return; }
        const k = velScale();
        const vx = (aim.x1 - aim.x0) * k, vy = (aim.y1 - aim.y0) * k;
        const b = sim.addBody({
          x: aim.x0, y: aim.y0, vx, vy, m: spawnMass,
          color: pickSpawnColor(), name: '',
        });
        b.trail = [];
        aim = null;
        resetEnergyBaseline();
        lastCount = sim.bodies.length;
      }
    }
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = Math.pow(1.0015, -e.deltaY);
      const [wx, wy] = screenToWorld(e.clientX, e.clientY);
      const nz = Math.max(0.05, Math.min(4000, cam.zoom * factor));
      // anchor the cursor's world point
      cam.x = cam.tx = wx - (e.clientX - W / 2) / nz;
      cam.y = cam.ty = wy - (e.clientY - H / 2) / nz;
      cam.zoom = cam.tzoom = nz;
      if (followMode === 'com') { /* keep following; zoom only */
        const com = sim.centerOfMass();
        if (com.M > 0) { cam.tx = com.x; cam.ty = com.y; }
      }
    }, { passive: false });

    canvas.addEventListener('dblclick', (e) => {
      const hit = bodyAt(e.clientX, e.clientY);
      if (hit) { followMode = hit; ui.follow.checked = false; hint('Following ' + (hit.name || 'body') + ' — Esc to release'); }
    });
  }

  const SPAWN_COLORS = ['#cfe4ff', '#7dffc4', '#ff7ab8', '#b18cff', '#d8ff7a', '#6be4ff', '#ff9d5c'];
  let spawnColorIdx = 0;
  function pickSpawnColor() {
    if (spawnMass >= 200) return '#ffcf6b';
    return SPAWN_COLORS[(spawnColorIdx++) % SPAWN_COLORS.length];
  }

  function updateSelInfo() {
    if (!selected || sim.bodies.indexOf(selected) < 0) {
      ui.selInfo.classList.remove('show');
      return;
    }
    const b = selected;
    const v = Math.hypot(b.vx, b.vy);
    const dot = $('sel-dot');
    dot.style.background = b.color;
    dot.style.color = b.color;              // drives the glow (currentColor)
    $('sel-name-text').textContent = b.name || (b.m >= 200 ? 'Star' : b.m >= 20 ? 'Giant' : b.m >= 0.1 ? 'Planet' : 'Asteroid');
    $('sel-stats').textContent = 'm = ' + fmt(b.m) + '   v = ' + fmt(v);
    ui.selInfo.classList.add('show');
  }

  function fmt(x) {
    if (x === 0) return '0';
    const a = Math.abs(x);
    if (a >= 1000) return x.toFixed(0);
    if (a >= 10) return x.toFixed(1);
    if (a >= 0.01) return x.toFixed(2);
    return x.toExponential(1);
  }

  // ---------------- resize ----------------

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.ceil(W * DPR);
    canvas.height = Math.ceil(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    buildStars();
  }

  // ---------------- render ----------------

  function drawTrail(b) {
    const tr = b.trail;
    const n = tr.length / 2;
    if (n < 2) return;
    const chunks = 3;
    const per = Math.ceil(n / chunks);
    const lw = Math.max(1, Math.min(3, b.r * cam.zoom * 0.35));
    for (let cI = 0; cI < chunks; cI++) {
      const start = cI * per;
      const end = Math.min(n - 1, (cI + 1) * per);
      if (end <= start) continue;
      ctx.beginPath();
      let [sx, sy] = worldToScreen(tr[start * 2], tr[start * 2 + 1]);
      ctx.moveTo(sx, sy);
      for (let i = start + 1; i <= end; i++) {
        const [x, y] = worldToScreen(tr[i * 2], tr[i * 2 + 1]);
        ctx.lineTo(x, y);
      }
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = 0.06 + 0.3 * ((cI + 1) / chunks);
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function render(dtReal) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    // background
    ctx.fillStyle = '#04060e';
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // parallax: distant stars barely track the camera (capped so extreme
    // zoom-ins don't send the backdrop flying)
    const pk = Math.min(cam.zoom, 60);
    drawStarLayer(starFar, pk * 0.045);
    drawStarLayer(starNear, pk * 0.11);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    // subtle vignette
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,10,0.55)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);

    // trails
    if (showTrails && trailFrac > 0.01) {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const b of sim.bodies) drawTrail(b);
    }

    // aim preview
    if (aim) {
      const k = velScale();
      const ghost = { x: aim.x0, y: aim.y0, vx: (aim.x1 - aim.x0) * k, vy: (aim.y1 - aim.y0) * k, m: spawnMass };
      const dtF = (timeScale * speedMul) / 60;
      const { path, impact } = sim.previewPath(ghost, Math.max(dtF, 0.004));
      // predicted path
      if (path.length >= 4) {
        ctx.beginPath();
        let [sx, sy] = worldToScreen(path[0], path[1]);
        ctx.moveTo(sx, sy);
        for (let i = 2; i < path.length; i += 2) {
          const [x, y] = worldToScreen(path[i], path[i + 1]);
          ctx.lineTo(x, y);
        }
        ctx.setLineDash([4, 6]);
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (impact) {
        const [ix, iy] = worldToScreen(impact.x, impact.y);
        ctx.strokeStyle = 'rgba(255,120,120,0.9)';
        ctx.lineWidth = 2;
        const s = 7;
        ctx.beginPath();
        ctx.moveTo(ix - s, iy - s); ctx.lineTo(ix + s, iy + s);
        ctx.moveTo(ix + s, iy - s); ctx.lineTo(ix - s, iy + s);
        ctx.stroke();
      }
      // slingshot arrow
      const [ax, ay] = worldToScreen(aim.x0, aim.y0);
      const [bx, by] = worldToScreen(aim.x1, aim.y1);
      ctx.beginPath();
      ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      ctx.strokeStyle = 'rgba(140,190,255,0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
      const ang = Math.atan2(by - ay, bx - ax);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx - 10 * Math.cos(ang - 0.4), by - 10 * Math.sin(ang - 0.4));
      ctx.lineTo(bx - 10 * Math.cos(ang + 0.4), by - 10 * Math.sin(ang + 0.4));
      ctx.closePath();
      ctx.fillStyle = 'rgba(140,190,255,0.9)';
      ctx.fill();
      // ghost body
      const gr = Math.max(2.5, sim.radiusOf(spawnMass) * cam.zoom);
      ctx.beginPath();
      ctx.arc(ax, ay, gr, 0, 7);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fill();
      // speed label
      const spd = Math.hypot(ghost.vx, ghost.vy);
      ctx.font = '12px ui-monospace, monospace';
      ctx.fillStyle = 'rgba(200,220,255,0.85)';
      ctx.fillText('v = ' + fmt(spd), bx + 12, by - 8);
    }

    // bodies
    for (const b of sim.bodies) {
      const [sx, sy] = worldToScreen(b.x, b.y);
      const pr = Math.max(2.2, b.r * cam.zoom);
      if (sx < -pr * 6 || sx > W + pr * 6 || sy < -pr * 6 || sy > H + pr * 6) continue;
      const isStar = b.m >= 100;
      let glowR = pr * (isStar ? 7 : 4.5);
      if (isStar) {
        // slow breathing glow + diffraction spikes, phase-offset per star
        glowR *= 1 + 0.05 * Math.sin(nowSec * 2.3 + b.id * 1.7);
        const L = pr * (4.6 + 0.5 * Math.sin(nowSec * 1.7 + b.id));
        ctx.strokeStyle = b.color;
        ctx.globalAlpha = 0.22;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(sx - L, sy); ctx.lineTo(sx + L, sy);
        ctx.moveTo(sx, sy - L); ctx.lineTo(sx, sy + L);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.drawImage(glowSprite(b.color), sx - glowR, sy - glowR, glowR * 2, glowR * 2);
      ctx.beginPath();
      ctx.arc(sx, sy, pr, 0, 7);
      ctx.fillStyle = b.color;
      ctx.fill();
      // core highlight
      ctx.beginPath();
      ctx.arc(sx - pr * 0.25, sy - pr * 0.25, pr * 0.55, 0, 7);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fill();
      if (b === selected) {
        ctx.beginPath();
        ctx.arc(sx, sy, pr + 6, 0, 7);
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.setLineDash([3, 4]);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.setLineDash([]);
        // velocity vector
        const vk = Math.min(40 / Math.max(Math.hypot(b.vx, b.vy), 1e-9), cam.zoom * 0.5);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + b.vx * vk, sy + b.vy * vk);
        ctx.strokeStyle = 'rgba(140,255,190,0.8)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      if (b.name && cam.zoom * b.r > 3) {
        ctx.font = '11px ui-sans-serif, system-ui';
        ctx.fillStyle = 'rgba(200,215,240,0.6)';
        ctx.fillText(b.name, sx + pr + 5, sy + 3);
      }
    }

    // merge effects
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.life -= dtReal * 1.8;
      if (r.life <= 0) { rings.splice(i, 1); continue; }
      const [sx, sy] = worldToScreen(r.x, r.y);
      const rr = (1 - r.life) * (r.r * cam.zoom * 6 + 18) + 4;
      ctx.beginPath();
      ctx.arc(sx, sy, rr, 0, 7);
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = r.life * 0.8;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.life -= dtReal * 1.4;
      if (s.life <= 0) { sparks.splice(i, 1); continue; }
      s.x += s.vx * dtReal; s.y += s.vy * dtReal;
      const [sx, sy] = worldToScreen(s.x, s.y);
      ctx.beginPath();
      ctx.arc(sx, sy, 1.6, 0, 7);
      ctx.fillStyle = s.color;
      ctx.globalAlpha = s.life;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  // ---------------- HUD ----------------

  let fpsAvg = 60, hudTick = 0;
  function updateHUD(dtReal) {
    fpsAvg += (1 / Math.max(dtReal, 1e-4) - fpsAvg) * 0.05;
    if (++hudTick % 12 !== 0) return;
    let drift = '—';
    if (sim.bodies.length > 1 && Math.abs(E0) > 1e-12) {
      const d = Math.abs((sim.energy() - E0) / E0);
      drift = d < 1e-9 ? '<1e-7%' : (d * 100).toExponential(1) + '%';
    }
    // lap counter for periodic choreographies (hidden once the user
    // adds/removes bodies — the period no longer means anything then)
    let lap = '';
    if (presetCfg && presetCfg.period > 0 && sim.bodies.length === presetBodyCount) {
      lap = '   lap ' + (Math.floor(sim.time / presetCfg.period) + 1);
    }
    ui.hud.textContent =
      (sim.paused ? '⏸ paused   ' : '') +
      sim.bodies.length + ' bodies   t=' + sim.time.toFixed(1) + lap +
      '   ΔE ' + drift + '   ' + Math.round(fpsAvg) + ' fps';
  }

  // ---------------- main loop ----------------

  let lastT = 0, nowSec = 0;
  function tick(tms) {
    const dtReal = Math.min((tms - lastT) / 1000 || 0.016, 0.05);
    lastT = tms;
    nowSec = tms / 1000;

    if (!sim.paused) {
      sim.step(timeScale * speedMul * dtReal);
      // trails
      const maxPts = Math.max(8, Math.round(
        Math.min(600, 24000 / Math.max(sim.bodies.length, 1)) * trailFrac));
      for (const b of sim.bodies) {
        if (!b.trail) b.trail = [];
        b.trail.push(b.x, b.y);
        while (b.trail.length > maxPts * 2) b.trail.splice(0, 2);
      }
    }

    // merge events → effects & bookkeeping
    if (sim.mergeEvents.length) {
      for (const ev of sim.mergeEvents) {
        rings.push({ x: ev.x, y: ev.y, r: ev.r, life: 1, color: ev.color });
        for (let i = 0; i < 10; i++) {
          const a = Math.random() * 2 * Math.PI;
          const sp = (Math.random() * 0.5 + 0.3) * (ev.r * 8 + 2);
          sparks.push({ x: ev.x, y: ev.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, color: ev.color });
        }
      }
      sim.mergeEvents.length = 0;
    }
    if (sim.bodies.length !== lastCount) {
      lastCount = sim.bodies.length;
      resetEnergyBaseline();
      if (selected && sim.bodies.indexOf(selected) < 0) selected = null;
    }

    // camera follow + easing
    if (followMode === 'com') {
      const com = sim.centerOfMass();
      if (com.M > 0) { cam.tx = com.x; cam.ty = com.y; }
    } else if (followMode !== 'none' && followMode) {
      if (sim.bodies.indexOf(followMode) >= 0) { cam.tx = followMode.x; cam.ty = followMode.y; }
      else followMode = 'none';
    }
    const ease = 1 - Math.pow(0.001, dtReal);
    cam.x += (cam.tx - cam.x) * ease;
    cam.y += (cam.ty - cam.y) * ease;
    cam.zoom += (cam.tzoom - cam.zoom) * ease;

    render(dtReal);
    updateHUD(dtReal);
    if (selected) updateSelInfo(); else ui.selInfo.classList.remove('show');

    requestAnimationFrame(tick);
  }

  // ---------------- boot ----------------

  setupUI();
  setupInput();
  resize();
  window.addEventListener('resize', resize);
  speedMul = 1;
  const startId = (location.hash || '').replace('#', '');
  loadPreset(GL.PRESET_BY_ID[startId] ? startId : 'figure-8', false);
  window.addEventListener('hashchange', () => {
    const id = (location.hash || '').replace('#', '');
    if (GL.PRESET_BY_ID[id] && (!preset || preset.id !== id)) loadPreset(id, false);
  });
  requestAnimationFrame((t) => { lastT = t; requestAnimationFrame(tick); });

})();
