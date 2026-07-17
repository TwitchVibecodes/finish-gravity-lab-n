/* Gravity Lab — physics core.
 *
 * Adaptive RK4 n-body integrator, G = 1.
 * The substep size shrinks near close encounters using the pairwise
 * free-fall timescale  tau = sqrt(d^3 / (m_i + m_j));  h <= ETA * min(tau).
 * This scheme was validated in tools/verify_app_rk4.mjs: it holds the
 * figure-8 for 10+ periods with |dE/E| ~ 1e-10 and survives the sharp
 * close encounters of the butterfly/yarn/dragonfly choreographies.
 */
'use strict';
(function (GL) {

  const ETA = 0.012;        // substep safety factor vs. free-fall time
  const H_MAX = 0.004;      // absolute substep cap (sim time units)

  class Sim {
    constructor() {
      this.bodies = [];         // {x,y,vx,vy,m,r,color,name,id}
      this.time = 0;
      this.collisions = true;
      this.radiusScale = 0.3;   // body radius = radiusScale * cbrt(m)
      this.mergeEvents = [];    // {x,y,r,color} drained by the renderer
      this._nextId = 1;
      this._cap = 0;            // allocated capacity
      this._alloc(64);
      this.paused = false;
    }

    _alloc(n) {
      if (n <= this._cap) return;
      let cap = Math.max(64, this._cap || 64);
      while (cap < n) cap *= 2;
      this._cap = cap;
      // state
      this.px = new Float64Array(cap); this.py = new Float64Array(cap);
      this.vx = new Float64Array(cap); this.vy = new Float64Array(cap);
      this.m = new Float64Array(cap);
      // RK4 scratch
      this.ax = new Float64Array(cap); this.ay = new Float64Array(cap);
      this.tpx = new Float64Array(cap); this.tpy = new Float64Array(cap);
      this.tvx = new Float64Array(cap); this.tvy = new Float64Array(cap);
      this.k1vx = new Float64Array(cap); this.k1vy = new Float64Array(cap);
      this.k2px = new Float64Array(cap); this.k2py = new Float64Array(cap);
      this.k2vx = new Float64Array(cap); this.k2vy = new Float64Array(cap);
      this.k3px = new Float64Array(cap); this.k3py = new Float64Array(cap);
      this.k3vx = new Float64Array(cap); this.k3vy = new Float64Array(cap);
      this.k4px = new Float64Array(cap); this.k4py = new Float64Array(cap);
      this.k4vx = new Float64Array(cap); this.k4vy = new Float64Array(cap);
    }

    radiusOf(m) { return this.radiusScale * Math.cbrt(Math.max(m, 1e-9)); }

    addBody(b) {
      b.id = this._nextId++;
      b.r = this.radiusOf(b.m);
      if (!b.trail) b.trail = [];
      this.bodies.push(b);
      this._alloc(this.bodies.length);
      return b;
    }

    removeBody(b) {
      const i = this.bodies.indexOf(b);
      if (i >= 0) this.bodies.splice(i, 1);
    }

    clear() { this.bodies.length = 0; this.time = 0; }

    loadPreset(cfg) {
      this.clear();
      this.collisions = cfg.collisions;
      this.radiusScale = cfg.radiusScale;
      for (const b of cfg.bodies) this.addBody(Object.assign({}, b));
    }

    _syncIn() {
      const bs = this.bodies, n = bs.length;
      this._alloc(n);
      for (let i = 0; i < n; i++) {
        const b = bs[i];
        this.px[i] = b.x; this.py[i] = b.y;
        this.vx[i] = b.vx; this.vy[i] = b.vy;
        this.m[i] = b.m;
      }
      return n;
    }

    _syncOut(n) {
      const bs = this.bodies;
      for (let i = 0; i < n; i++) {
        const b = bs[i];
        b.x = this.px[i]; b.y = this.py[i];
        b.vx = this.vx[i]; b.vy = this.vy[i];
      }
    }

    // gravitational acceleration for positions (qx,qy) into (outx,outy)
    _accel(n, qx, qy, outx, outy) {
      const m = this.m;
      for (let i = 0; i < n; i++) { outx[i] = 0; outy[i] = 0; }
      for (let i = 0; i < n; i++) {
        const xi = qx[i], yi = qy[i], mi = m[i];
        for (let j = i + 1; j < n; j++) {
          const dx = qx[j] - xi, dy = qy[j] - yi;
          const r2 = dx * dx + dy * dy;
          const r = Math.sqrt(r2);
          const f = 1 / (r2 * r + 1e-18);
          const fx = f * dx, fy = f * dy;
          outx[i] += m[j] * fx; outy[i] += m[j] * fy;
          outx[j] -= mi * fx; outy[j] -= mi * fy;
        }
      }
    }

    // min over pairs of free-fall time sqrt(d^3/(mi+mj))
    _minTau(n) {
      const px = this.px, py = this.py, m = this.m;
      let minT2 = Infinity;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const dx = px[j] - px[i], dy = py[j] - py[i];
          const d2 = dx * dx + dy * dy;
          const t2 = (d2 * Math.sqrt(d2)) / (m[i] + m[j]); // d^3/(mi+mj)
          if (t2 < minT2) minT2 = t2;
        }
      }
      return Math.sqrt(minT2);
    }

    _rk4(n, h) {
      const { px, py, vx, vy, tpx, tpy, tvx, tvy } = this;
      const h2 = h / 2, h6 = h / 6;
      // k1
      this._accel(n, px, py, this.k1vx, this.k1vy);
      // k2 at p + h/2*v, v + h/2*k1v
      for (let i = 0; i < n; i++) {
        tpx[i] = px[i] + h2 * vx[i]; tpy[i] = py[i] + h2 * vy[i];
        this.k2px[i] = vx[i] + h2 * this.k1vx[i];
        this.k2py[i] = vy[i] + h2 * this.k1vy[i];
      }
      this._accel(n, tpx, tpy, this.k2vx, this.k2vy);
      // k3 at p + h/2*k2p, v + h/2*k2v
      for (let i = 0; i < n; i++) {
        tpx[i] = px[i] + h2 * this.k2px[i]; tpy[i] = py[i] + h2 * this.k2py[i];
        this.k3px[i] = vx[i] + h2 * this.k2vx[i];
        this.k3py[i] = vy[i] + h2 * this.k2vy[i];
      }
      this._accel(n, tpx, tpy, this.k3vx, this.k3vy);
      // k4 at p + h*k3p, v + h*k3v
      for (let i = 0; i < n; i++) {
        tpx[i] = px[i] + h * this.k3px[i]; tpy[i] = py[i] + h * this.k3py[i];
        this.k4px[i] = vx[i] + h * this.k3vx[i];
        this.k4py[i] = vy[i] + h * this.k3vy[i];
      }
      this._accel(n, tpx, tpy, this.k4vx, this.k4vy);
      for (let i = 0; i < n; i++) {
        px[i] += h6 * (vx[i] + 2 * this.k2px[i] + 2 * this.k3px[i] + this.k4px[i]);
        py[i] += h6 * (vy[i] + 2 * this.k2py[i] + 2 * this.k3py[i] + this.k4py[i]);
        vx[i] += h6 * (this.k1vx[i] + 2 * this.k2vx[i] + 2 * this.k3vx[i] + this.k4vx[i]);
        vy[i] += h6 * (this.k1vy[i] + 2 * this.k2vy[i] + 2 * this.k3vy[i] + this.k4vy[i]);
      }
    }

    // merge overlapping bodies (momentum-conserving); works on arrays,
    // mirrors changes into this.bodies. Returns new n.
    _mergePass(n) {
      const bs = this.bodies;
      let merged = true;
      while (merged) {
        merged = false;
        for (let i = 0; i < n && !merged; i++) {
          const ri = bs[i].r;
          for (let j = i + 1; j < n; j++) {
            const dx = this.px[j] - this.px[i], dy = this.py[j] - this.py[i];
            const rr = ri + bs[j].r;
            if (dx * dx + dy * dy < rr * rr * 0.64) { // touch at 80% of visual radii
              const a = i, b = j; // survivor = heavier
              const [s, t] = this.m[a] >= this.m[b] ? [a, b] : [b, a];
              const M = this.m[s] + this.m[t];
              this.mergeEvents.push({
                x: (this.px[s] * this.m[s] + this.px[t] * this.m[t]) / M,
                y: (this.py[s] * this.m[s] + this.py[t] * this.m[t]) / M,
                r: Math.max(bs[s].r, bs[t].r),
                color: bs[s].color,
              });
              this.px[s] = (this.px[s] * this.m[s] + this.px[t] * this.m[t]) / M;
              this.py[s] = (this.py[s] * this.m[s] + this.py[t] * this.m[t]) / M;
              this.vx[s] = (this.vx[s] * this.m[s] + this.vx[t] * this.m[t]) / M;
              this.vy[s] = (this.vy[s] * this.m[s] + this.vy[t] * this.m[t]) / M;
              this.m[s] = M;
              bs[s].m = M;
              bs[s].r = this.radiusOf(M);
              // remove t: swap with last
              const last = n - 1;
              if (t !== last) {
                this.px[t] = this.px[last]; this.py[t] = this.py[last];
                this.vx[t] = this.vx[last]; this.vy[t] = this.vy[last];
                this.m[t] = this.m[last];
                bs[t] = bs[last];
              }
              bs.length = last;
              n = last;
              merged = true;
              break;
            }
          }
        }
      }
      return n;
    }

    /* Advance simulation by dtFrame (sim time units). Substep budget keeps a
     * frame affordable even during violent encounters with many bodies. */
    step(dtFrame) {
      let n = this._syncIn();
      if (n === 0 || dtFrame <= 0) { this.time += dtFrame; return; }
      const maxSub = this.maxSubOverride ||
        (n <= 8 ? 3000 : n <= 40 ? 800 : n <= 120 ? 240 : 90);
      let t = 0, steps = 0;
      while (t < dtFrame && steps < maxSub) {
        let h = Math.min(dtFrame - t, H_MAX, ETA * this._minTau(n));
        if (!(h > 1e-9)) h = 1e-9;
        this._rk4(n, h);
        if (this.collisions && n > 1) n = this._mergePass(n);
        t += h; steps++;
        if (n === 0) break;
      }
      this.time += t;
      this._syncOut(n);
    }

    /* Total mechanical energy (KE + PE). */
    energy() {
      const bs = this.bodies; let E = 0;
      for (let i = 0; i < bs.length; i++) {
        const a = bs[i];
        E += 0.5 * a.m * (a.vx * a.vx + a.vy * a.vy);
        for (let j = i + 1; j < bs.length; j++) {
          const b = bs[j];
          E -= (a.m * b.m) / Math.hypot(b.x - a.x, b.y - a.y);
        }
      }
      return E;
    }

    centerOfMass() {
      let x = 0, y = 0, M = 0;
      for (const b of this.bodies) { x += b.m * b.x; y += b.m * b.y; M += b.m; }
      return M > 0 ? { x: x / M, y: y / M, M } : { x: 0, y: 0, M: 0 };
    }

    totalMass() {
      let M = 0; for (const b of this.bodies) M += b.m; return M;
    }

    /* Ghost-trajectory preview: clone the system, add the candidate body,
     * integrate forward and record its path. Everything moves, so the
     * prediction is exact (until chaos does its thing). */
    previewPath(ghost, dtFrame, maxFrames) {
      const sim = new Sim();
      sim.collisions = this.collisions;
      sim.radiusScale = this.radiusScale;
      sim.maxSubOverride = 24;   // keep aiming-preview cheap during encounters
      const n = this.bodies.length;
      const frames = maxFrames || (n <= 10 ? 360 : n <= 50 ? 150 : 70);
      for (const b of this.bodies) {
        sim.addBody({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, m: b.m, color: b.color });
      }
      const g = sim.addBody({ x: ghost.x, y: ghost.y, vx: ghost.vx, vy: ghost.vy, m: ghost.m, color: '#fff' });
      const path = [];
      let impact = null;
      for (let f = 0; f < frames; f++) {
        sim.step(dtFrame);
        if (sim.bodies.indexOf(g) < 0) {          // the ghost merged with something
          const ev = sim.mergeEvents[sim.mergeEvents.length - 1];
          if (ev) impact = { x: ev.x, y: ev.y };
          break;
        }
        path.push(g.x, g.y);
      }
      return { path, impact };
    }
  }

  GL.Sim = Sim;

})(typeof globalThis !== 'undefined' ? globalThis : window);
