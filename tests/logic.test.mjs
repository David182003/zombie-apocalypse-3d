// Pruebas de la lógica del juego (sin navegador):  node --test tests
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { spreadDirection, Weapon } from '../src/combat/Weapon.js';
import { Rng } from '../src/core/rng.js';
import { CameraController } from '../src/player/CameraController.js';
import { PlayerController } from '../src/player/PlayerController.js';
import { Inventory } from '../src/gameplay/Inventory.js';
import { AMMO_PER_BOX, PickupField } from '../src/gameplay/Pickups.js';
import { Records } from '../src/gameplay/Records.js';
import { Score, WaveConfig, WaveDirector } from '../src/gameplay/WaveDirector.js';
import { CollisionSystem } from '../src/world/CollisionSystem.js';
import { NavGrid } from '../src/world/NavGrid.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

class FakeInput {
  constructor(...keys) { this.keys = new Set(keys); this.dx = 0; this.dy = 0; }
  isDown(a) { return this.keys.has(a); }
  consumeMouse() { const d = [this.dx, this.dy]; this.dx = this.dy = 0; return d; }
}

function run(player, cam, input, seconds, dt = 1 / 60) {
  for (let i = 0; i < Math.round(seconds / dt); i++) player.update(dt, input, cam);
}

class MemoryStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

// ------------------------------------------------------------------ colisiones
test('raycast contra caja y suelo, y fallo', () => {
  const cw = new CollisionSystem([[-1, 0, -6, 1, 3, -4]], ['metal']);
  const h = cw.raycast([0, 1, 0], [0, 0, -1], 100);
  assert.ok(near(h.t, 4) && h.index === 0 && h.normal[2] === 1);
  assert.equal(cw.surfaceOf(h.index), 'metal');
  const g = cw.raycast([0, 2, 0], [0, -1, 0], 100);
  assert.ok(near(g.t, 2) && g.index === -1);
  assert.equal(cw.raycast([0, 1, 0], [0, 1, 0], 100), null);
});

test('el cuerpo choca con un muro, sube un bordillo y cae al suelo', () => {
  const cw = new CollisionSystem([[-5, 0, -3, 5, 0.15, -2], [-5, 0, -10, 5, 3, -9]]);
  const pos = [0, 0, 0], vel = [0, 0, -4];
  for (let i = 0; i < 180; i++) { vel[1] -= 20 / 60; cw.moveBody(pos, vel, 1 / 60, 0.35, 1.8); vel[2] = -4; }
  assert.ok(pos[2] > -9 && pos[2] < -8.6, `z=${pos[2]}`);            // frenado por el muro
  assert.ok(near(pos[1], 0, 1e-9) || pos[1] === 0);
  const p2 = [0, 0, -1.5], v2 = [0, 0, -2];
  cw.moveBody(p2, v2, 0.5, 0.35, 1.8);
  assert.ok(near(p2[1], 0.15));                                     // subió el bordillo
});

// ------------------------------------------------------------------ navegación
test('el campo de flujo rodea un muro hasta el objetivo', () => {
  const cw = new CollisionSystem([[-20, 0, -1, 10, 3, 1]]);           // muro con hueco en x > 10
  const nav = new NavGrid(cw, 30);
  nav.update(1, 0, -10);
  let x = 0, z = 10;
  for (let i = 0; i < 400; i++) {
    const d = nav.direction(x, z);
    if (!d) break;
    x += d[0] * 0.25; z += d[1] * 0.25;
    assert.ok(!(x > -20 && x < 10 && z > -1.3 && z < 1.3), 'atraviesa el muro');
  }
  assert.ok(Math.hypot(x - 0, z + 10) < 2.5, `llegó a (${x.toFixed(1)}, ${z.toFixed(1)})`);
});

test('punto libre al azar a la distancia pedida', () => {
  const cw = new CollisionSystem([[-2, 0, -2, 2, 4, 2]]);
  const nav = new NavGrid(cw, 30);
  const rng = new Rng(4);
  for (let i = 0; i < 20; i++) {
    const p = nav.randomFreePoint(rng, [0, 0], 4, 20);
    const d = Math.hypot(...p);
    assert.ok(d >= 4 && d <= 22 && !(Math.abs(p[0]) < 2.4 && Math.abs(p[1]) < 2.4));
  }
});

// ------------------------------------------------------------------ arma
test('cadencia independiente de los FPS y recarga', () => {
  for (const dt of [1 / 30, 1 / 144]) {
    const w = new Weapon();
    let shots = 0;
    for (let i = 0; i < Math.round(1 / dt); i++) shots += w.update(dt, true).filter((e) => e === 'shot').length;
    assert.ok(shots >= 12 && shots <= 13, `${shots} disparos con dt=${dt}`);
  }
  const w = new Weapon();
  w.ammo = 5;
  assert.deepEqual(w.update(0.01, false, true), ['reload_start']);
  let ev = [];
  for (let i = 0; i < 300; i++) ev = ev.concat(w.update(0.01, true));
  assert.ok(ev.includes('mag_out') && ev.includes('mag_in') && !ev.includes('bolt') && ev.includes('reload_done'));
  assert.equal(w.ammo + w.reserve, 95 - ev.filter((e) => e === 'shot').length);
});

test('semiautomático: un disparo por pulsación; vacío: clic y recarga automática', () => {
  const w = new Weapon();
  w.toggleMode();
  let n = 0;
  for (let i = 0; i < 30; i++) n += w.update(1 / 60, true).filter((e) => e === 'shot').length;
  assert.equal(n, 1);
  const e = new Weapon();
  e.ammo = 0;
  e.update(1 / 60, false);
  assert.deepEqual(e.update(1 / 60, true), ['dry', 'reload_start']);
  assert.ok(e.reloadEmpty);
});

test('la dispersión crece con el fuego continuo y el cono respeta el ángulo', () => {
  const w = new Weapon();
  const s0 = w.spreadDeg(0, 0);
  for (let i = 0; i < 20; i++) w.update(1 / 60, true);
  assert.ok(w.spreadDeg(0, 0) > s0 && w.spreadDeg(1, 0) < w.spreadDeg(0, 0));
  const rng = new Rng(1);
  for (let i = 0; i < 200; i++) {
    const d = spreadDirection([0, 0, -1], [1, 0, 0], [0, 1, 0], 3, rng.random(), rng.random());
    assert.ok(Math.acos(-d[2]) <= (3 * Math.PI) / 180 + 1e-9);
  }
});

// ------------------------------------------------------------------ jugador
test('caminar, correr y mirar', () => {
  const cw = new CollisionSystem();
  const p = new PlayerController(cw, [0, 0, 0]);
  const cam = new CameraController();
  run(p, cam, new FakeInput('forward'), 1);
  const walk = -p.position[2];
  const p2 = new PlayerController(cw, [0, 0, 0]);
  run(p2, new CameraController(), new FakeInput('forward', 'sprint'), 1);
  assert.ok(walk > 3 && walk < 4.5 && -p2.position[2] > walk * 1.3);
  const inp = new FakeInput();
  inp.dx = 900;                                                     // 900 px · 0,1° = 90° a la derecha
  p.update(1 / 60, inp, cam);
  const f = cam.forwardFlat();
  assert.ok(near(f[0], 1, 1e-3) && near(f[2], 0, 1e-3));
});

test('resistencia: se agota corriendo, impide correr y se regenera tras un retardo', () => {
  const p = new PlayerController(new CollisionSystem(), [0, 0, 0]);
  const cam = new CameraController();
  const sprint = new FakeInput('forward', 'sprint');
  run(p, cam, sprint, 4);
  assert.ok(p.stamina > 15 && p.stamina < 25 && !p.exhausted);
  for (let i = 0; i < 120 && p.stamina > 0; i++) run(p, cam, sprint, 1 / 60);
  assert.ok(p.stamina === 0 && p.exhausted);
  run(p, cam, sprint, 1 / 60);
  assert.ok(!p.sprinting);
  run(p, cam, new FakeInput(), 0.8);
  assert.ok(p.stamina === 0);
  run(p, cam, new FakeInput(), 2.5);
  assert.ok(p.stamina > PlayerController.EXHAUSTED_UNTIL && !p.exhausted);
});

test('daño, muerte y curación limitada', () => {
  const p = new PlayerController(new CollisionSystem(), [0, 0, 0]);
  p.takeDamage(30, [1, 0, 0]);
  assert.ok(p.health === 70 && p.hurtT === 0);
  assert.ok(near(p.heal(100), 30) && p.health === 100);
  p.takeDamage(500);
  assert.ok(!p.alive && p.heal(50) === 0);
});

// ------------------------------------------------------------------ inventario y objetos
test('el botiquín cura de forma progresiva y respeta los límites', () => {
  const p = new PlayerController(new CollisionSystem(), [0, 0, 0]);
  const inv = new Inventory();
  assert.ok(!inv.useMedkit(p));                                     // salud llena: no se gasta
  p.takeDamage(70);
  assert.ok(inv.useMedkit(p) && inv.medkits === 0 && inv.healing);
  assert.ok(!inv.useMedkit(p));
  let done = false;
  for (let i = 0; i < Math.round(Inventory.HEAL_TIME * 60) + 2; i++) {
    done = inv.update(1 / 60, p) || done;
    if (i === 30) assert.ok(p.health > 30 && p.health < 80);
  }
  assert.ok(done && !inv.healing && near(p.health, 80, 1e-6));
  assert.equal(inv.addMedkit(5), 3);
});

test('objetos: solo se recogen si caben y las caídas caducan', () => {
  const p = new PlayerController(new CollisionSystem(), [0, 0, 0]);
  const w = new Weapon();
  const inv = new Inventory(3);
  const f = new PickupField(new Rng(0));
  f.add('ammo', 0.5, 0);
  f.add('medkit', 0, 0.5);
  f.add('ammo', 10, 0);
  f.add('ammo', 20, 0, 2);
  assert.deepEqual(f.update(0.1, p, w, inv), [{ kind: 'ammo', amount: AMMO_PER_BOX }]);
  assert.equal(f.count('medkit'), 1);                               // inventario lleno
  inv.medkits = 1;
  assert.deepEqual(f.update(0.1, p, w, inv), [{ kind: 'medkit', amount: 1 }]);
  w.reserve = w.spec.reserveMax;
  p.position = [10, 0, 0];
  assert.deepEqual(f.update(0.1, p, w, inv), []);
  f.update(2, p, w, inv);
  assert.equal(f.count('ammo'), 1);                                 // la caída caducó
});

// ------------------------------------------------------------------ oleadas y puntuación
class FakeZombies {
  constructor() { this.aliveCount = 0; this.spawned = []; }
  spawnHunter(pos, rmin, rmax, opts) { this.aliveCount += 1; this.spawned.push(opts); return true; }
  killAll() { this.aliveCount = 0; }
}

test('partida completa de 3 oleadas hasta la victoria', () => {
  const cfg = new WaveConfig({ totalWaves: 3, firstDelay: 2, intermission: 1 });
  const d = new WaveDirector(cfg, new Rng(2));
  const zm = new FakeZombies();
  assert.ok(d.state === 'prepare' && d.countdown === 2 && d.displayWave === 1);
  let events = [];
  for (let n = 1; n <= 3; n++) {
    for (let i = 0; i < 4000; i++) {
      d.update(0.05, zm, [0, 0, 0]);
      assert.ok(zm.aliveCount <= cfg.maxAlive(Math.max(d.wave, 1)));
      if (d.state === 'active' && d.toSpawn === 0) break;
    }
    let total = 0;
    for (let i = 1; i <= n; i++) total += cfg.count(i);
    assert.ok(d.wave === n && zm.spawned.length === total);
    zm.killAll();
    d.update(0.05, zm, [0, 0, 0]);
    events = events.concat(d.popEvents());
  }
  assert.deepEqual(events, [['wave_start', 1], ['wave_clear', 1], ['wave_start', 2], ['wave_clear', 2],
    ['wave_start', 3], ['wave_clear', 3], ['victory']]);
  d.update(5, zm, [0, 0, 0]);
  assert.ok(d.state === 'victory' && d.popEvents().length === 0);
});

test('máximo de zombis simultáneos y dificultad creciente', () => {
  const cfg = new WaveConfig();
  assert.ok(cfg.count(1) === 6 && cfg.count(8) === 34 && cfg.maxAlive(20) === 22);
  assert.ok(cfg.runnerProb(1) < cfg.runnerProb(5) && cfg.health(8) > cfg.health(2));
  const d = new WaveDirector(cfg, new Rng(0));
  d.startAt(6);
  const zm = new FakeZombies();
  for (let i = 0; i < 2000; i++) d.update(0.05, zm, [0, 0, 0]);
  assert.ok(d.wave === 6 && zm.aliveCount === cfg.maxAlive(6) && d.toSpawn === cfg.count(6) - cfg.maxAlive(6));
});

test('puntuación y precisión', () => {
  const s = new Score();
  s.onKill(false);
  s.onKill(true);
  s.onWave(2);
  s.shots = 10; s.hits = 4;
  assert.equal(s.points, 2 * Score.KILL + Score.HEADSHOT + Score.WAVE * 2);
  assert.ok(near(s.accuracy, 0.4));
});

// ------------------------------------------------------------------ récords
test('los récords se guardan y un registro dañado se aparta', () => {
  const st = new MemoryStorage();
  const r = new Records(st, 'k');
  const s = new Score();
  s.onKill(true);
  s.shots = 25; s.hits = 20;
  assert.ok(r.submit(s, 3, false));
  assert.ok(!r.submit(new Score(), 1, false));
  const saved = JSON.parse(st.getItem('k'));
  assert.ok(saved.bestScore === s.points && saved.bestWave === 3 && saved.games === 2 && near(saved.bestAccuracy, 0.8));
  assert.deepEqual(new Records(st, 'k').data, saved);
  st.setItem('k', '{roto');
  const r2 = new Records(st, 'k');
  assert.ok(r2.data.bestScore === 0 && st.getItem('k.corrupto') === '{roto' && st.getItem('k') === null);
});

// ------------------------------------------------------------------ rasterización
import { bresenhamLine, circleError, ddaLine, isConnected, lineError, midpointCircle } from '../src/graphics/raster.js';

test('Bresenham y DDA: extremos, número de píxeles, continuidad y error ≤ 0,5 px en los 8 octantes', () => {
  const ends = [[10, 3], [3, 10], [-3, 10], [-10, 3], [-10, -3], [-3, -10], [3, -10], [10, -3], [7, 0], [0, -7]];
  for (const [x1, y1] of ends) {
    for (const alg of [bresenhamLine, ddaLine]) {
      const { points } = alg(0, 0, x1, y1);
      assert.deepEqual(points[0], [0, 0]);
      assert.deepEqual(points.at(-1), [x1, y1]);
      assert.equal(points.length, Math.max(Math.abs(x1), Math.abs(y1)) + 1);
      assert.ok(isConnected(points));
      // error medido a lo largo del eje secundario (lo que cada paso decide)
      const major = Math.abs(x1) >= Math.abs(y1);
      for (const [x, y] of points) {
        const ideal = major ? (y1 / x1) * x : (x1 / y1) * y;
        assert.ok(Math.abs((major ? y : x) - ideal) <= 0.5 + 1e-9, `${alg.name} ${x1},${y1}`);
      }
      assert.ok(lineError(points, 0, 0, x1, y1) <= 0.5 + 1e-9);
    }
  }
});

test('Bresenham usa solo enteros y coincide con DDA salvo en empates', () => {
  const b = bresenhamLine(2, 1, 17, 9);
  assert.ok(b.steps.every((s) => Number.isInteger(s.e)));
  const d = ddaLine(2, 1, 17, 9).points;
  const diff = b.points.filter((p, i) => p[0] !== d[i][0] || p[1] !== d[i][1]).length;
  assert.ok(diff <= 2, `difieren ${diff} píxeles`);
});

test('Punto medio: 8 simetrías, continuidad y distancia al radio < 0,5 px', () => {
  for (const r of [1, 5, 12, 20]) {
    const { points } = midpointCircle(0, 0, r);
    const keys = new Set(points.map(([x, y]) => `${x},${y}`));
    for (const [x, y] of points) {
      for (const [a, b] of [[y, x], [-x, y], [x, -y], [-y, -x]]) assert.ok(keys.has(`${a},${b}`));
    }
    assert.ok(circleError(points, 0, 0, r) < 0.5 + 1e-9, `r=${r}`);
    assert.ok(keys.has(`0,${r}`) && keys.has(`${r},0`) && keys.has(`0,${-r}`) && keys.has(`${-r},0`));
  }
});

// ------------------------------------------------------------------ misión
import { BATTERIES, MissionManager } from '../src/gameplay/MissionManager.js';

test('misión: baterías → radio → resistir → extracción → victoria', () => {
  const m = new MissionManager({ batteries: [[10, 0], [20, 0], [30, 0]], radio: [0, 5], extraction: [0, -60] }, { holdTime: 5 });
  assert.equal(m.prompt('radio', 0), `La radio necesita ${BATTERIES} baterías (0/${BATTERIES})`);
  assert.ok(!m.interact('radio', 0));
  assert.deepEqual(m.target([0, 0, 0]), [10, 0]);
  assert.ok(m.interact('battery', 0) && !m.interact('battery', 0));      // no se recoge dos veces
  m.interact('battery', 2); m.interact('battery', 1);
  assert.equal(m.stage, 'radio');
  assert.ok(m.interact('radio', 0) && m.stage === 'hold');
  m.update(3, [0, 0, 0]);
  assert.equal(m.objective().text, 'El helicóptero llega en 0:02');
  m.update(2.5, [0, 0, 0]);
  assert.equal(m.stage, 'extract');
  m.update(0.1, [0, 0, -50]);
  assert.equal(m.stage, 'extract');                                       // aún fuera de la zona
  m.update(0.1, [1, 0, -58]);
  assert.ok(m.done);
  assert.deepEqual(m.popEvents().map((e) => e[0]), ['battery', 'battery', 'battery', 'radio', 'extract', 'victory']);
});

test('misión: colocación en celdas libres, baterías lejos de la salida', () => {
  const cw = new CollisionSystem([[-10, 0, -10, 10, 5, 10]]);
  const nav = new NavGrid(cw, 92);
  const lay = MissionManager.place(nav, new Rng(3), [0, 0, 72]);
  assert.equal(lay.batteries.length, 3);
  for (const b of lay.batteries) {
    assert.ok(nav.free(...nav.cellOf(...b)) && Math.hypot(b[0], b[1] - 72) >= 20);
  }
  assert.ok(Math.hypot(lay.radio[0], lay.radio[1] - 72) <= 10);
  assert.ok(Math.hypot(lay.extraction[0], lay.extraction[1] - 72) > 100);
});
