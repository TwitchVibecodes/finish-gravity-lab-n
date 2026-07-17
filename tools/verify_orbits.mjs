// Verification harness: integrate candidate periodic 3-body orbits with RK4
// at tiny dt and check (a) energy conservation, (b) periodicity: state returns
// to initial state after the published period T.
// Units: G = 1, all masses = 1 (standard choreography units).

function accel(pos, m, G = 1) {
  const n = m.length;
  const a = Array.from({ length: n }, () => [0, 0]);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = pos[j][0] - pos[i][0];
      const dy = pos[j][1] - pos[i][1];
      const r2 = dx * dx + dy * dy;
      const r = Math.sqrt(r2);
      const f = G / (r2 * r);
      a[i][0] += f * m[j] * dx;
      a[i][1] += f * m[j] * dy;
      a[j][0] -= f * m[i] * dx;
      a[j][1] -= f * m[i] * dy;
    }
  }
  return a;
}

function energy(pos, vel, m, G = 1) {
  let E = 0;
  for (let i = 0; i < m.length; i++) {
    E += 0.5 * m[i] * (vel[i][0] ** 2 + vel[i][1] ** 2);
    for (let j = i + 1; j < m.length; j++) {
      const dx = pos[j][0] - pos[i][0];
      const dy = pos[j][1] - pos[i][1];
      E -= (G * m[i] * m[j]) / Math.hypot(dx, dy);
    }
  }
  return E;
}

// RK4 on the full state
function rk4Step(pos, vel, m, dt) {
  const n = m.length;
  const clone = (s) => s.map((v) => [v[0], v[1]]);
  const deriv = (p, v) => [clone(v), accel(p, m)];
  const add = (s, d, h) => s.map((row, i) => [row[0] + h * d[i][0], row[1] + h * d[i][1]]);

  const [k1p, k1v] = deriv(pos, vel);
  const [k2p, k2v] = deriv(add(pos, k1p, dt / 2), add(vel, k1v, dt / 2));
  const [k3p, k3v] = deriv(add(pos, k2p, dt / 2), add(vel, k2v, dt / 2));
  const [k4p, k4v] = deriv(add(pos, k3p, dt), add(vel, k3v, dt));

  const newPos = pos.map((row, i) => [
    row[0] + (dt / 6) * (k1p[i][0] + 2 * k2p[i][0] + 2 * k3p[i][0] + k4p[i][0]),
    row[1] + (dt / 6) * (k1p[i][1] + 2 * k2p[i][1] + 2 * k3p[i][1] + k4p[i][1]),
  ]);
  const newVel = vel.map((row, i) => [
    row[0] + (dt / 6) * (k1v[i][0] + 2 * k2v[i][0] + 2 * k3v[i][0] + k4v[i][0]),
    row[1] + (dt / 6) * (k1v[i][1] + 2 * k2v[i][1] + 2 * k3v[i][1] + k4v[i][1]),
  ]);
  return [newPos, newVel];
}

function verify(name, pos0, vel0, m, T, dt = 1e-4) {
  let pos = pos0.map((r) => [...r]);
  let vel = vel0.map((r) => [...r]);
  const E0 = energy(pos, vel, m);
  const steps = Math.round(T / dt);
  const h = T / steps; // land exactly on T
  for (let s = 0; s < steps; s++) [pos, vel] = rk4Step(pos, vel, m, h);
  const E1 = energy(pos, vel, m);
  // max distance of any body from its start
  let maxD = 0;
  for (let i = 0; i < m.length; i++) {
    maxD = Math.max(maxD, Math.hypot(pos[i][0] - pos0[i][0], pos[i][1] - pos0[i][1]));
  }
  const dE = Math.abs((E1 - E0) / E0);
  const ok = maxD < 0.05 && dE < 1e-6;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${name.padEnd(22)} T=${T.toFixed(4).padStart(9)}  ` +
      `returnErr=${maxD.toExponential(2)}  dE/E=${dE.toExponential(2)}`
  );
  return ok;
}

// ---------------- Candidates ----------------

// 1. Chenciner–Montgomery figure-8 (2000)
{
  const x1 = [0.97000436, -0.24308753];
  const v3 = [-0.93240737, -0.86473146];
  verify(
    "figure-8",
    [x1, [-x1[0], -x1[1]], [0, 0]],
    [[-v3[0] / 2, -v3[1] / 2], [-v3[0] / 2, -v3[1] / 2], v3],
    [1, 1, 1],
    6.32591398
  );
}

// 2. Lagrange equilateral triangle (derived exactly, so this checks my algebra):
// equal masses at circumradius R rotating with v = sqrt(G*m/(sqrt(3)*R))
{
  const R = 1;
  const v = Math.sqrt(1 / (Math.sqrt(3) * R));
  const pos = [], vel = [];
  for (let k = 0; k < 3; k++) {
    const th = (2 * Math.PI * k) / 3;
    pos.push([R * Math.cos(th), R * Math.sin(th)]);
    vel.push([-v * Math.sin(th), v * Math.cos(th)]);
  }
  const T = (2 * Math.PI * R) / v;
  verify("lagrange-triangle", pos, vel, [1, 1, 1], T);
}

// 3. Šuvakov–Dmitrašinović family (2013): x1=(-1,0) x2=(1,0) x3=(0,0),
//    v1=v2=(p1,p2), v3=(-2p1,-2p2), equal masses.
const SD = [
  ["butterfly-I", 0.30689, 0.12551, 6.2356],
  ["butterfly-II", 0.39295, 0.09758, 7.0039],
  ["bumblebee", 0.18428, 0.58719, 63.5345],
  ["moth-I", 0.46444, 0.39606, 14.8939],
  ["moth-II", 0.43917, 0.45297, 28.6703],
  ["butterfly-III", 0.40592, 0.23016, 13.8658],
  ["goggles", 0.0833, 0.12789, 10.4668],
  ["dragonfly", 0.08058, 0.58884, 21.271],
  ["yarn", 0.55906, 0.34919, 55.5018],
  ["yin-yang-Ia", 0.51394, 0.30474, 17.3284],
  ["yin-yang-IIa", 0.41682, 0.33033, 54.2076],
];
for (const [name, p1, p2, T] of SD) {
  verify(
    name,
    [[-1, 0], [1, 0], [0, 0]],
    [[p1, p2], [p1, p2], [-2 * p1, -2 * p2]],
    [1, 1, 1],
    T,
    5e-5
  );
}
