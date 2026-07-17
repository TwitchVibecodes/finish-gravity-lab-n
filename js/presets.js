/* Gravity Lab — preset systems.
 *
 * Choreography initial conditions are published values, each one verified
 * numerically in tools/verify_orbits.mjs (RK4, dt<=5e-5): every orbit returns
 * to its initial state after one period with |dE/E| < 1e-6.
 *
 * Sources:
 *   - Figure-8: A. Chenciner & R. Montgomery, Ann. of Math. 152 (2000).
 *   - Butterfly/Moth/Yarn/etc: M. Šuvakov & V. Dmitrašinović, PRL 110 (2013).
 *   - Lagrange equilateral solution: J.-L. Lagrange (1772), derived exactly.
 * Units: G = 1 throughout.
 */
'use strict';
(function (GL) {

  // ---------- helpers ----------

  function rngFactory(seed) {
    let s = seed >>> 0;
    return function () {
      s |= 0; s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const PAL = {
    gold:   '#ffcf6b',
    cyan:   '#6be4ff',
    rose:   '#ff7ab8',
    mint:   '#7dffc4',
    violet: '#b18cff',
    ember:  '#ff9d5c',
    ice:    '#cfe4ff',
    lime:   '#d8ff7a',
  };
  const TRIO = [PAL.gold, PAL.cyan, PAL.rose];

  function body(x, y, vx, vy, m, color, name) {
    return { x, y, vx, vy, m, color: color || PAL.ice, name: name || '' };
  }

  // Šuvakov–Dmitrašinović standard configuration
  function sdBodies(p1, p2) {
    return [
      body(-1, 0, p1, p2, 1, TRIO[0]),
      body(1, 0, p1, p2, 1, TRIO[1]),
      body(0, 0, -2 * p1, -2 * p2, 1, TRIO[2]),
    ];
  }

  function choreo(id, name, desc, period, makeBodies, viewRadius, timeScale) {
    return {
      id, name, group: 'Choreographies (verified periodic)',
      desc: desc + ' — verified: returns to its start after each period.',
      make: () => ({
        bodies: makeBodies(),
        viewRadius: viewRadius || 1.7,
        timeScale: timeScale || 0.55,
        collisions: false,
        radiusScale: 0.038,
        trailFrac: 0.75,
        period,
      }),
    };
  }

  // ---------- choreography presets ----------

  const CHOREOGRAPHIES = [
    choreo('figure-8', 'Figure-8', 'Three equal suns chase each other along a single figure-eight (Chenciner–Montgomery, 2000)', 6.32591398, function () {
      const x1 = 0.97000436, y1 = -0.24308753;
      const vx3 = -0.93240737, vy3 = -0.86473146;
      return [
        body(x1, y1, -vx3 / 2, -vy3 / 2, 1, TRIO[0]),
        body(-x1, -y1, -vx3 / 2, -vy3 / 2, 1, TRIO[1]),
        body(0, 0, vx3, vy3, 1, TRIO[2]),
      ];
    }, 1.55, 0.65),

    // Period is exact: v = √(1/(√3·R)) ⇒ ω = √(1/(√3·R³)) ⇒ T = 2π·3^(1/4)·R^(3/2)
    choreo('lagrange', 'Lagrange Triangle', 'Lagrange’s 1772 solution: an equilateral triangle spinning forever', 2 * Math.PI * Math.pow(3, 0.25), function () {
      const R = 1, v = Math.sqrt(1 / (Math.sqrt(3) * R));
      const out = [];
      for (let k = 0; k < 3; k++) {
        const th = (2 * Math.PI * k) / 3;
        out.push(body(R * Math.cos(th), R * Math.sin(th), -v * Math.sin(th), v * Math.cos(th), 1, TRIO[k]));
      }
      return out;
    }, 1.6, 0.7),

    choreo('butterfly-1', 'Butterfly I', 'A butterfly-shaped periodic orbit (Šuvakov–Dmitrašinović, 2013)', 6.2356, () => sdBodies(0.30689, 0.12551), 1.55, 0.5),
    choreo('butterfly-2', 'Butterfly II', 'A wider butterfly with sharper close encounters', 7.0039, () => sdBodies(0.39295, 0.09758), 1.6, 0.5),
    choreo('butterfly-3', 'Butterfly III', 'A four-lobed butterfly variant', 13.8658, () => sdBodies(0.40592, 0.23016), 1.6, 0.6),
    choreo('moth-1', 'Moth I', 'The “moth” — wings traced by three suns', 14.8939, () => sdBodies(0.46444, 0.39606), 1.8, 0.6),
    choreo('moth-2', 'Moth II', 'A larger, lacier moth', 28.6703, () => sdBodies(0.43917, 0.45297), 2.1, 0.8),
    choreo('bumblebee', 'Bumblebee', 'A long, loopy 63-time-unit tour', 63.5345, () => sdBodies(0.18428, 0.58719), 2.6, 1.2),
    choreo('dragonfly', 'Dragonfly', 'Slender wings with daring near-misses', 21.271, () => sdBodies(0.08058, 0.58884), 2.2, 0.7),
    choreo('goggles', 'Goggles', 'Two eyes and a bridge — the “goggles” orbit', 10.4668, () => sdBodies(0.0833, 0.12789), 1.5, 0.45),
    choreo('yarn', 'Yarn', 'A ball of yarn wound by gravity for 55 time units', 55.5018, () => sdBodies(0.55906, 0.34919), 2.3, 1.1),
    choreo('yin-yang', 'Yin-Yang I', 'Interlocking teardrops, like a spinning yin-yang', 17.3284, () => sdBodies(0.51394, 0.30474), 1.9, 0.6),
  ];

  // ---------- engineered systems ----------

  // circular orbital speed about combined mass (two-body)
  function vCirc(M, m, r) { return Math.sqrt((M + m) / r); }

  function zeroTotalMomentum(bodies) {
    let px = 0, py = 0, M = 0;
    for (const b of bodies) { px += b.m * b.vx; py += b.m * b.vy; M += b.m; }
    for (const b of bodies) { b.vx -= px / M; b.vy -= py / M; }
    return bodies;
  }

  /* Planet spacing chosen so adjacent pairs sit ≥ ~6-8 mutual Hill radii
   * apart (R_Hm = ((m1+m2)/3M)^(1/3) · (a1+a2)/2) — computed, not guessed,
   * after an earlier layout failed the stability test by scattering. */
  function planetary() {
    const rng = rngFactory((Math.random() * 1e9) | 0);
    const M = 600;
    const bodies = [body(0, 0, 0, 0, M, PAL.gold, 'Sun')];
    const planets = [
      { r: 6,  m: 0.1,  c: PAL.ember,  n: 'Cinder' },
      { r: 10, m: 0.4,  c: PAL.cyan,   n: 'Meridian' },
      { r: 17, m: 0.8,  c: PAL.mint,   n: 'Thale' },
      { r: 28, m: 0.4,  c: PAL.violet, n: 'Vesper' },
      { r: 44, m: 3.0,  c: PAL.rose,   n: 'Basalt' },
    ];
    let moonHost = null;
    for (const p of planets) {
      const th = rng() * 2 * Math.PI;
      const v = vCirc(M, p.m, p.r);
      const b = body(p.r * Math.cos(th), p.r * Math.sin(th),
                     -v * Math.sin(th), v * Math.cos(th), p.m, p.c, p.n);
      bodies.push(b);
      if (p.n === 'Thale') moonHost = b;
    }
    // Moon around Thale (m=0.8, a=17). Hill radius = 17·(0.8/1800)^(1/3) ≈ 1.30;
    // orbit at 0.5 « r_H keeps it bound. Prograde circular speed about planet.
    {
      const d = 0.5, vm = Math.sqrt(moonHost.m / d);
      const phi = rng() * 2 * Math.PI;
      bodies.push(body(
        moonHost.x + d * Math.cos(phi), moonHost.y + d * Math.sin(phi),
        moonHost.vx - vm * Math.sin(phi), moonHost.vy + vm * Math.cos(phi),
        0.002, PAL.ice, 'Pebble'
      ));
    }
    // Asteroid belt between Thale and Vesper, clear of both Hill spheres
    for (let i = 0; i < 42; i++) {
      const r = 20.5 + rng() * 3;
      const th = rng() * 2 * Math.PI;
      const v = vCirc(M, 0, r) * (0.985 + rng() * 0.03);
      bodies.push(body(r * Math.cos(th), r * Math.sin(th),
                       -v * Math.sin(th), v * Math.cos(th),
                       0.0004 + rng() * 0.0012, PAL.ice));
    }
    zeroTotalMomentum(bodies);
    return { bodies, viewRadius: 50, timeScale: 2.4, collisions: true, radiusScale: 0.34, trailFrac: 0.35 };
  }

  function binarySuns() {
    const rng = rngFactory((Math.random() * 1e9) | 0);
    const M = 300, d = 6;
    // equal masses, separation d: each circles the COM at radius d/2 with v² = GM/(2d)
    const v = Math.sqrt(M / (2 * d));
    const bodies = [
      body(-d / 2, 0, 0, -v, M, PAL.gold, 'Castor'),
      body(d / 2, 0, 0, v, M, PAL.cyan, 'Pollux'),
    ];
    // circumbinary planets: far enough out that sqrt(G·2M/r) is a good circular speed
    const planets = [
      { r: 15, m: 1.0, c: PAL.mint,   n: 'Kepler' },
      { r: 22, m: 2.5, c: PAL.violet, n: 'Tatoo' },
      { r: 30, m: 0.6, c: PAL.rose,   n: 'Farside' },
    ];
    for (const p of planets) {
      const th = rng() * 2 * Math.PI;
      const vp = Math.sqrt((2 * M + p.m) / p.r);
      bodies.push(body(p.r * Math.cos(th), p.r * Math.sin(th),
                       -vp * Math.sin(th), vp * Math.cos(th), p.m, p.c, p.n));
    }
    zeroTotalMomentum(bodies);
    return { bodies, viewRadius: 34, timeScale: 2.0, collisions: true, radiusScale: 0.24, trailFrac: 0.45 };
  }

  function comets() {
    const rng = rngFactory((Math.random() * 1e9) | 0);
    const M = 800;
    const bodies = [body(0, 0, 0, 0, M, PAL.gold, 'Sun')];
    /* A Kreutz-style sungrazer family: nested confocal ellipses that all
     * share one apsidal line. For aligned confocal ellipses, r(θ) ordering is
     * linear in cosθ, so if BOTH periapsis and apoapsis strictly increase
     * outward the orbits can never intersect — no comet can hit another, by
     * geometry rather than luck. (Earlier versions used randomly-oriented
     * crossing ellipses and planets at r = 5 and 9; in 2D every orbit
     * crossing is a collision waiting for a phase match, and half the flock
     * died — see tools/debug_comets.mjs.)
     * Periapsis ≥ 2.8 clears the sun's merge radius (≈1.7). Each comet is
     * dropped at a random true anomaly θ of its own ellipse:
     *   r(θ) = p/(1+e·cosθ),  v_r = √(M/p)·e·sinθ,  v_t = √(M/p)·(1+e·cosθ). */
    const th0 = rng() * 2 * Math.PI;                 // shared apsidal orientation
    const cometCols = [PAL.ice, PAL.rose, PAL.violet, PAL.lime, PAL.ember, PAL.cyan, PAL.mint];
    for (let i = 0; i < 7; i++) {
      const rp = 2.8 + 0.4 * i + rng() * 0.15;       // periapsis: strictly increasing
      const ra = 20 + 2.2 * i + rng() * 1.6;         // apoapsis: strictly increasing
      const e = (ra - rp) / (ra + rp);
      const p = rp * (1 + e);                        // semi-latus rectum
      const th = rng() * 2 * Math.PI;                // true anomaly at release
      const r = p / (1 + e * Math.cos(th));
      const vr = Math.sqrt(M / p) * e * Math.sin(th);        // radial speed
      const vt = Math.sqrt(M / p) * (1 + e * Math.cos(th));  // tangential speed
      const wth = th0 + th;                          // world angle of the comet
      // Nested ⇒ direction is free. Alternate it: adjacent comets counter-
      // rotate, so near-apoapsis passes are fast — too fast for their tiny
      // mutual gravity to capture a slow same-direction neighbour.
      const dir = (i % 2) ? -1 : 1;
      bodies.push(body(r * Math.cos(wth), r * Math.sin(wth),
                       dir * (vr * Math.cos(wth) - vt * Math.sin(wth)),
                       dir * (vr * Math.sin(wth) + vt * Math.cos(wth)),
                       0.004, cometCols[i % cometCols.length], 'Comet ' + String.fromCharCode(65 + i)));
    }
    zeroTotalMomentum(bodies);
    return { bodies, viewRadius: 34, timeScale: 2.4, collisions: true, radiusScale: 0.22, trailFrac: 0.85 };
  }

  function chaosCloud() {
    const rng = rngFactory((Math.random() * 1e9) | 0);
    const N = 64, R = 20;
    const bodies = [];
    let Mtot = 0;
    const pts = [];
    for (let i = 0; i < N; i++) {
      const r = R * Math.sqrt(rng());
      const th = rng() * 2 * Math.PI;
      const m = 0.15 + Math.pow(rng(), 2.2) * 3.5;
      Mtot += m;
      pts.push({ x: r * Math.cos(th), y: r * Math.sin(th), m, r });
    }
    const cols = Object.values(PAL);
    for (const p of pts) {
      // sub-circular tangential speed → the disk shears, clumps and merges
      const mEnc = Mtot * Math.min(1, (p.r * p.r) / (R * R));
      const v = 0.72 * Math.sqrt(Math.max(mEnc, 0.5) / Math.max(p.r, 0.8));
      const jx = (rng() - 0.5) * 0.35, jy = (rng() - 0.5) * 0.35;
      const th = Math.atan2(p.y, p.x);
      bodies.push(body(p.x, p.y, -v * Math.sin(th) + jx, v * Math.cos(th) + jy,
                       p.m, cols[(rng() * cols.length) | 0]));
    }
    zeroTotalMomentum(bodies);
    return { bodies, viewRadius: 24, timeScale: 1.6, collisions: true, radiusScale: 0.28, trailFrac: 0.25 };
  }

  function emptyCanvas() {
    return { bodies: [], viewRadius: 20, timeScale: 1.8, collisions: true, radiusScale: 0.3, trailFrac: 0.6 };
  }

  const SYSTEMS = [
    { id: 'planetary', name: 'Planetary System', group: 'Systems & Sandbox',
      desc: 'A sun, five planets, a moon and an asteroid belt — all on computed circular orbits.', make: planetary },
    { id: 'binary', name: 'Binary Suns', group: 'Systems & Sandbox',
      desc: 'Twin stars waltzing around their common centre, with circumbinary planets.', make: binarySuns },
    { id: 'comets', name: 'Sun & Comets', group: 'Systems & Sandbox',
      desc: 'A family of sun-grazing comets on nested confocal ellipses — arranged so no two orbits can ever cross.', make: comets },
    { id: 'chaos', name: 'Chaos Cloud', group: 'Systems & Sandbox',
      desc: 'A shearing disk of debris that clumps, collides and merges into something new.', make: chaosCloud },
    { id: 'empty', name: 'Empty Space', group: 'Systems & Sandbox',
      desc: 'A blank canvas. Drag anywhere to fling a world into the void.', make: emptyCanvas },
  ];

  GL.PRESETS = CHOREOGRAPHIES.concat(SYSTEMS);
  GL.PRESET_BY_ID = {};
  for (const p of GL.PRESETS) GL.PRESET_BY_ID[p.id] = p;
  GL.PALETTE = PAL;

})(typeof globalThis !== 'undefined' ? globalThis : window);
