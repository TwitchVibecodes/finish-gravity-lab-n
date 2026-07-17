// App integrator candidate 2: adaptive RK4 substeps within each frame.
function accel(pos, m, soft2) {
  const n = m.length, a = Array.from({ length: n }, () => [0, 0]);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const dx = pos[j][0] - pos[i][0], dy = pos[j][1] - pos[i][1];
    const r2 = dx * dx + dy * dy + soft2, r = Math.sqrt(r2), f = 1 / (r2 * r);
    a[i][0] += f * m[j] * dx; a[i][1] += f * m[j] * dy;
    a[j][0] -= f * m[i] * dx; a[j][1] -= f * m[i] * dy;
  }
  return a;
}
function minDist(pos) {
  let d = Infinity;
  for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++)
    d = Math.min(d, Math.hypot(pos[j][0] - pos[i][0], pos[j][1] - pos[i][1]));
  return d;
}
function energy(pos, vel, m) {
  let E = 0;
  for (let i = 0; i < m.length; i++) {
    E += 0.5 * m[i] * (vel[i][0] ** 2 + vel[i][1] ** 2);
    for (let j = i + 1; j < m.length; j++)
      E -= m[i] * m[j] / Math.hypot(pos[j][0] - pos[i][0], pos[j][1] - pos[i][1]);
  }
  return E;
}
function rk4(pos, vel, m, dt, soft2) {
  const add = (s, d, h) => s.map((r, i) => [r[0] + h * d[i][0], r[1] + h * d[i][1]]);
  const k1p = vel, k1v = accel(pos, m, soft2);
  const k2p = add(vel, k1v, dt / 2), k2v = accel(add(pos, k1p, dt / 2), m, soft2);
  const k3p = add(vel, k2v, dt / 2), k3v = accel(add(pos, k2p, dt / 2), m, soft2);
  const k4p = add(vel, k3v, dt), k4v = accel(add(pos, k3p, dt), m, soft2);
  return [
    pos.map((r, i) => [r[0] + dt / 6 * (k1p[i][0] + 2 * k2p[i][0] + 2 * k3p[i][0] + k4p[i][0]),
                       r[1] + dt / 6 * (k1p[i][1] + 2 * k2p[i][1] + 2 * k3p[i][1] + k4p[i][1])]),
    vel.map((r, i) => [r[0] + dt / 6 * (k1v[i][0] + 2 * k2v[i][0] + 2 * k3v[i][0] + k4v[i][0]),
                       r[1] + dt / 6 * (k1v[i][1] + 2 * k2v[i][1] + 2 * k3v[i][1] + k4v[i][1])]),
  ];
}
function frame(pos, vel, m, dtFrame) {
  let t = 0, steps = 0; const MAXSUB = 3000;
  while (t < dtFrame && steps < MAXSUB) {
    const d = minDist(pos);
    let h = Math.min(dtFrame - t, 0.004, 0.008 * d * Math.sqrt(d));
    h = Math.max(h, 1e-7);
    [pos, vel] = rk4(pos, vel, m, h, 0);
    t += h; steps++;
  }
  return [pos, vel, steps];
}
function test(name, pos0, vel0, T, periods) {
  const m = [1, 1, 1];
  let pos = pos0.map(r => [...r]), vel = vel0.map(r => [...r]);
  const E0 = energy(pos, vel, m);
  const dtFrame = 1 / 60 * 0.4;
  let total = 0, maxS = 0, frames = 0, t = 0;
  const target = T * periods;
  const t0 = process.hrtime.bigint();
  while (t < target) {
    const adv = Math.min(dtFrame, target - t);
    let s; [pos, vel, s] = frame(pos, vel, m, adv);
    t += adv; total += s; maxS = Math.max(maxS, s); frames++;
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const E1 = energy(pos, vel, m);
  let maxD = 0;
  for (let i = 0; i < 3; i++) maxD = Math.max(maxD, Math.hypot(pos[i][0] - pos0[i][0], pos[i][1] - pos0[i][1]));
  console.log(`${name.padEnd(12)} ${periods}T: returnErr=${maxD.toExponential(2)} dE/E=${Math.abs((E1 - E0) / E0).toExponential(2)} avgSub=${(total / frames).toFixed(1)} maxSub=${maxS} ms/frame=${(ms / frames).toFixed(3)}`);
}
const f8x = [0.97000436, -0.24308753], f8v = [-0.93240737, -0.86473146];
test('figure-8', [f8x, [-f8x[0], -f8x[1]], [0, 0]],
  [[-f8v[0] / 2, -f8v[1] / 2], [-f8v[0] / 2, -f8v[1] / 2], f8v], 6.32591398, 10);
const sd = (p1, p2) => [[[-1, 0], [1, 0], [0, 0]], [[p1, p2], [p1, p2], [-2 * p1, -2 * p2]]];
{ const [p, v] = sd(0.55906, 0.34919); test('yarn', p, v, 55.5018, 2); }
{ const [p, v] = sd(0.46444, 0.39606); test('moth-I', p, v, 14.8939, 5); }
{ const [p, v] = sd(0.30689, 0.12551); test('butterfly-I', p, v, 6.2356, 8); }
{ const [p, v] = sd(0.08058, 0.58884); test('dragonfly', p, v, 21.2710, 3); }
{ const [p, v] = sd(0.18428, 0.58719); test('bumblebee', p, v, 63.5345, 1); }
