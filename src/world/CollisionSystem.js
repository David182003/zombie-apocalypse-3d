// Colisiones con cajas alineadas a los ejes (AABB) y rayos contra el escenario.
//
// El cuerpo de un personaje es un prisma de lado 2·radio y alto `height`; `pos` son los PIES.
// La resolución se hace por ejes separados (X, Z y luego Y): detecta paredes y suelo y permite
// subir escalones o bordillos de hasta `stepHeight`. Vectores como arreglos [x, y, z].

const EPS = 1e-4;

export class CollisionSystem {
  /** @param {number[][]} boxes  [[minX, minY, minZ, maxX, maxY, maxZ], ...] */
  constructor(boxes = [], surfaces = [], groundY = 0) {
    this.groundY = groundY;
    this.mins = boxes.map((b) => [b[0], b[1], b[2]]);
    this.maxs = boxes.map((b) => [b[3], b[4], b[5]]);
    this.surfaces = boxes.map((_, i) => surfaces[i] || 'concrete');
  }

  get count() {
    return this.mins.length;
  }

  addBox(lo, hi, surface = 'concrete') {
    this.mins.push([...lo]);
    this.maxs.push([...hi]);
    this.surfaces.push(surface);
  }

  surfaceOf(index) {
    return index < 0 ? 'concrete' : this.surfaces[index];
  }

  /** Índices de las cajas que se solapan con el cuerpo. */
  query(pos, radius, height) {
    const out = [];
    const lx = pos[0] - radius, hx = pos[0] + radius;
    const ly = pos[1], hy = pos[1] + height;
    const lz = pos[2] - radius, hz = pos[2] + radius;
    for (let i = 0; i < this.mins.length; i++) {
      const mn = this.mins[i], mx = this.maxs[i];
      if (lx < mx[0] - EPS && hx > mn[0] + EPS && ly < mx[1] - EPS && hy > mn[1] + EPS &&
          lz < mx[2] - EPS && hz > mn[2] + EPS) out.push(i);
    }
    return out;
  }

  /**
   * Primer impacto de un rayo (método de las placas) contra las cajas y el suelo.
   * `dir` debe estar normalizado. Devuelve {t, point, normal, index} o null (index -1 = suelo).
   */
  raycast(origin, dir, maxDist = 200) {
    let bestT = maxDist, bestN = null, bestI = -2;
    for (let i = 0; i < this.mins.length; i++) {
      let enter = -Infinity, exit = Infinity, axis = 0;
      let miss = false;
      for (let a = 0; a < 3; a++) {
        const d = dir[a], o = origin[a];
        if (Math.abs(d) < 1e-12) {
          if (o < this.mins[i][a] || o > this.maxs[i][a]) { miss = true; break; }
          continue;
        }
        let t1 = (this.mins[i][a] - o) / d, t2 = (this.maxs[i][a] - o) / d;
        if (t1 > t2) [t1, t2] = [t2, t1];
        if (t1 > enter) { enter = t1; axis = a; }
        if (t2 < exit) exit = t2;
      }
      if (miss || enter > exit || exit <= 0 || enter <= 0 || enter >= bestT) continue;
      bestT = enter;
      bestI = i;
      bestN = [0, 0, 0];
      bestN[axis] = dir[axis] > 0 ? -1 : 1;
    }
    if (dir[1] < -1e-9) {
      const tg = (this.groundY - origin[1]) / dir[1];
      if (tg > 0 && tg < bestT) { bestT = tg; bestN = [0, 1, 0]; bestI = -1; }
    }
    if (!bestN) return null;
    return {
      t: bestT, normal: bestN, index: bestI,
      point: [origin[0] + dir[0] * bestT, origin[1] + dir[1] * bestT, origin[2] + dir[2] * bestT],
    };
  }

  /** Avanza un cuerpo `dt` segundos. Modifica `pos` y `vel`; devuelve si está en el suelo. */
  moveBody(pos, vel, dt, radius, height, stepHeight = 0.4) {
    for (const axis of [0, 2]) {
      const d = vel[axis] * dt;
      if (d === 0) continue;
      pos[axis] += d;
      for (const i of this.query(pos, radius, height)) {
        if (!this.query(pos, radius, height).includes(i)) continue;   // ya resuelta por un paso previo
        const top = this.maxs[i][1];
        if (top - pos[1] <= stepHeight) {                             // escalón o bordillo: subir
          const trial = [pos[0], top, pos[2]];
          if (this.query(trial, radius, height).every((j) => j === i)) {
            pos[1] = top;
            continue;
          }
        }
        pos[axis] = d > 0 ? this.mins[i][axis] - radius - EPS : this.maxs[i][axis] + radius + EPS;
        vel[axis] = 0;
      }
    }
    let onGround = false;
    const dy = vel[1] * dt;
    pos[1] += dy;
    for (const i of this.query(pos, radius, height)) {
      if (dy <= 0) {
        pos[1] = this.maxs[i][1];
        if (vel[1] < 0) vel[1] = 0;
        onGround = true;
      } else {
        pos[1] = this.mins[i][1] - height - EPS;
        vel[1] = Math.min(vel[1], 0);
      }
    }
    if (pos[1] <= this.groundY) {
      pos[1] = this.groundY;
      vel[1] = Math.max(vel[1], 0);
      onGround = true;
    }
    return onGround;
  }

  /** ¿Cabe un cuerpo de esta altura en `pos`? (para levantarse tras agacharse). */
  ceilingClear(pos, radius, height) {
    return this.query(pos, radius, height).length === 0;
  }
}
