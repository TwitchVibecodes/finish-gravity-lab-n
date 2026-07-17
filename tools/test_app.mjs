// Headless tests of the ACTUAL shipped app code (js/presets.js + js/physics.js).
import { readFileSync } from 'fs';
import vm from 'vm';

const ctx = vm.createContext({ Math, console, globalThis: undefined });
ctx.globalThis = ctx;
vm.runInContext(readFileSync('js/presets.js', 'utf8'), ctx);
vm.runInContext(readFileSync('js/physics.js', 'utf8'), ctx);
const { PRESETS, Sim } = ctx;

let failures = 0;
function check(cond, label) {
  if (!cond) { failures++; console.log('  FAIL: ' + label); }
}

// ---- 1. Every preset generates a sane config ----
console.log('== preset generation ==');
for (const p of PRESETS) {
  const cfg = p.make();
  let ok = true;
  check(Array.isArray(cfg.bodies), p.id + ': bodies array');
  for (const b of cfg.bodies) {
    if (![b.x, b.y, b.vx, b.vy, b.m].every(Number.isFinite) || b.m <= 0) ok = false;
  }
  check(ok, p.id + ': finite state, positive mass');
  check(cfg.viewRadius > 0 && cfg.timeScale > 0 && cfg.radiusScale > 0, p.id + ': positive scales');
  // total momentum ~ 0 so systems don't drift off-screen
  let px = 0, py = 0, M = 0;
  for (const b of cfg.bodies) { px += b.m * b.vx; py += b.m * b.vy; M += b.m; }
  if (cfg.bodies.length) {
    check(Math.hypot(px, py) / M < 1e-9, p.id + ': zero total momentum (|p|/M=' + (Math.hypot(px, py) / M).toExponential(1) + ')');
  }
  console.log('  ok: ' + p.id + ' (' + cfg.bodies.length + ' bodies)');
}

// ---- 2. Integrate every preset for 45 real-seconds-equivalent ----
console.log('== 45s integration of every preset ==');
for (const p of PRESETS) {
  const cfg = p.make();
  if (!cfg.bodies.length) continue;
  const sim = new Sim();
  sim.loadPreset(cfg);
  const E0 = sim.energy();
  const n0 = sim.bodies.length;
  const frames = 45 * 60;
  for (let f = 0; f < frames; f++) sim.step(cfg.timeScale / 60);
  let bad = false, maxR = 0;
  const com = sim.centerOfMass();
  for (const b of sim.bodies) {
    if (![b.x, b.y, b.vx, b.vy].every(Number.isFinite)) bad = true;
    maxR = Math.max(maxR, Math.hypot(b.x - com.x, b.y - com.y));
  }
  check(!bad, p.id + ': no NaN after 45s');
  const isChoreo = p.group.startsWith('Choreo');
  if (isChoreo) {
    check(sim.bodies.length === 3, p.id + ': still 3 bodies');
    const dE = Math.abs((sim.energy() - E0) / E0);
    check(dE < 1e-3, p.id + ': energy drift ' + dE.toExponential(1));
    check(maxR < cfg.viewRadius * 3, p.id + ': bodies stayed near view (maxR=' + maxR.toFixed(2) + ')');
  } else if (p.id === 'chaos') {
    // violent relaxation legitimately ejects some bodies ("evaporation");
    // just require that merging happened and nothing blew up numerically
    check(sim.bodies.length < n0, 'chaos: bodies merged (' + n0 + '→' + sim.bodies.length + ')');
  } else {
    check(maxR < cfg.viewRadius * 4, p.id + ': no ejection (maxR=' + maxR.toFixed(1) + ' view=' + cfg.viewRadius + ')');
  }
  console.log('  ok: ' + p.id + ' n ' + n0 + '→' + sim.bodies.length + ' maxR=' + maxR.toFixed(1));
}

// ---- 3. Planetary stability: orbits hold for 120s, moon stays bound ----
console.log('== planetary long-run ==');
{
  const p = PRESETS.find(q => q.id === 'planetary');
  const cfg = p.make();
  const sim = new Sim();
  sim.loadPreset(cfg);
  const planets = sim.bodies.filter(b => b.name && b.name !== 'Sun' && b.name !== 'Pebble');
  const moon = sim.bodies.find(b => b.name === 'Pebble');
  const thale = sim.bodies.find(b => b.name === 'Thale');
  const sun = sim.bodies.find(b => b.name === 'Sun');
  const r0 = new Map(planets.map(b => [b.name, Math.hypot(b.x - sun.x, b.y - sun.y)]));
  let moonMax = 0;
  for (let f = 0; f < 120 * 60; f++) {
    sim.step(cfg.timeScale / 60);
    if (moon && thale && sim.bodies.includes(moon) && sim.bodies.includes(thale)) {
      moonMax = Math.max(moonMax, Math.hypot(moon.x - thale.x, moon.y - thale.y));
    }
  }
  for (const b of planets) {
    if (!sim.bodies.includes(b)) { console.log('  note: ' + b.name + ' merged (allowed)'); continue; }
    const r = Math.hypot(b.x - sun.x, b.y - sun.y);
    const ratio = r / r0.get(b.name);
    check(ratio > 0.6 && ratio < 1.7, b.name + ' orbit stable (r ratio ' + ratio.toFixed(2) + ')');
    console.log('  ok: ' + b.name + ' r ratio ' + ratio.toFixed(3));
  }
  check(moonMax < 1.7, 'moon stays inside Hill sphere (max dist ' + moonMax.toFixed(2) + ', r_H=1.66)');
  console.log('  ok: moon max distance from Thale = ' + moonMax.toFixed(2));
}

// ---- 3b. Comets survive: no body loss over 45s, across several seeds ----
console.log('== comet survival ==');
{
  const p = PRESETS.find(q => q.id === 'comets');
  for (let trial = 0; trial < 4; trial++) {
    const cfg = p.make();
    const sim = new Sim();
    sim.loadPreset(cfg);
    const n0 = sim.bodies.length;
    for (let f = 0; f < 45 * 60; f++) sim.step(cfg.timeScale / 60);
    check(sim.bodies.length === n0, 'comets trial ' + trial + ': all bodies survive (' + n0 + '→' + sim.bodies.length + ')');
    console.log('  ok: trial ' + trial + ' — ' + sim.bodies.length + '/' + n0 + ' bodies survive');
  }
}

// ---- 4. Collision merging: momentum & mass conservation ----
console.log('== merge physics ==');
{
  const sim = new Sim();
  sim.collisions = true;
  sim.radiusScale = 0.3;
  sim.addBody({ x: -2, y: 0.01, vx: 2, vy: 0, m: 3, color: '#fff' });
  sim.addBody({ x: 2, y: -0.01, vx: -1, vy: 0, m: 1, color: '#fff' });
  const px0 = 3 * 2 + 1 * -1;
  for (let f = 0; f < 600 && sim.bodies.length > 1; f++) sim.step(0.02);
  check(sim.bodies.length === 1, 'head-on bodies merged');
  const b = sim.bodies[0];
  check(Math.abs(b.m - 4) < 1e-12, 'mass conserved');
  check(Math.abs(b.m * b.vx - px0) < 1e-9, 'momentum conserved (px=' + (b.m * b.vx).toFixed(6) + ')');
  console.log('  ok: merge conserves mass & momentum');
}

// ---- 5. Preview path runs and detects impact ----
console.log('== preview ==');
{
  const sim = new Sim();
  sim.collisions = true;
  sim.radiusScale = 0.4;
  sim.addBody({ x: 0, y: 0, vx: 0, vy: 0, m: 600, color: '#fc0' });
  // aimed straight at the star -> should impact
  const { path, impact } = sim.previewPath({ x: 20, y: 0, vx: -8, vy: 0, m: 1 }, 0.05, 400);
  check(impact !== null, 'head-on preview detects impact');
  // circular orbit -> no impact, long path
  const v = Math.sqrt(600 / 20);
  const r2 = sim.previewPath({ x: 20, y: 0, vx: 0, vy: v, m: 1 }, 0.05, 400);
  check(r2.impact === null && r2.path.length > 300, 'orbital preview survives (' + r2.path.length / 2 + ' pts)');
  console.log('  ok: preview impact=' + JSON.stringify(impact !== null) + ', orbit pts=' + r2.path.length / 2);
}

// ---- 6. Figure-8 in-app fidelity: 5 periods at app frame rate ----
console.log('== figure-8 in-app fidelity ==');
{
  const p = PRESETS.find(q => q.id === 'figure-8');
  const cfg = p.make();
  const sim = new Sim();
  sim.loadPreset(cfg);
  const init = cfg.bodies.map(b => [b.x, b.y]);
  const T = 6.32591398;
  const dtF = cfg.timeScale / 60;
  const frames = Math.round((5 * T) / dtF);
  for (let f = 0; f < frames; f++) sim.step(dtF);
  // final partial step to land exactly on 5T
  sim.step(5 * T - frames * dtF);
  let maxD = 0;
  for (let i = 0; i < 3; i++) {
    maxD = Math.max(maxD, Math.hypot(sim.bodies[i].x - init[i][0], sim.bodies[i].y - init[i][1]));
  }
  check(maxD < 0.02, 'figure-8 returns after 5 periods (err=' + maxD.toExponential(2) + ')');
  console.log('  ok: figure-8 5-period return error = ' + maxD.toExponential(2));
}

console.log(failures === 0 ? '\nALL TESTS PASSED' : '\n' + failures + ' FAILURES');
process.exit(failures === 0 ? 0 : 1);
