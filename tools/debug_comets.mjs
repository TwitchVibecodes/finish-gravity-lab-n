import { readFileSync } from 'fs';
import vm from 'vm';
const ctx = vm.createContext({ Math, console });
ctx.globalThis = ctx;
vm.runInContext(readFileSync('js/presets.js', 'utf8'), ctx);
vm.runInContext(readFileSync('js/physics.js', 'utf8'), ctx);
const { PRESETS, Sim } = ctx;
const TRIALS = Number(process.argv[2] || process.env.TRIALS || 4);
for (let trial = 0; trial < TRIALS; trial++) {
  const p = PRESETS.find((q) => q.id === 'comets');
  const cfg = p.make();
  const sim = new Sim();
  sim.loadPreset(cfg);
  for (let f = 0; f < 45 * 60; f++) {
    sim.step(cfg.timeScale / 60);
    if (sim.mergeEvents.length) {
      for (const ev of sim.mergeEvents) {
        console.log('trial', trial, 't=' + sim.time.toFixed(1),
          'merge at r=' + Math.hypot(ev.x, ev.y).toFixed(2),
          'survivors:', sim.bodies.map((b) => b.name || '?').join(','));
      }
      sim.mergeEvents.length = 0;
    }
  }
  console.log('trial', trial, 'final:', sim.bodies.map((b) => b.name || '?').join(','), '\n');
}
