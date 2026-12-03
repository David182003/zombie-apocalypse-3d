// Navegación de la horda: rejilla de ocupación + campo de flujo hacia el jugador.
//
// Un único cálculo sirve a todos los zombis: Dijkstra desde la celda del jugador sobre celdas de
// 2 m (8 vecinos, sin cortar esquinas). Cada zombi baja por la distancia hacia la celda vecina
// más cercana al jugador. Se recalcula solo cuando el jugador cambia de celda (como mucho cada
// `minInterval` segundos), lo que cuesta menos de 1 ms con la rejilla del mapa (92 × 92).

const SQRT2 = Math.SQRT2;
const NEIGH = [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1],
  [-1, -1, SQRT2], [-1, 1, SQRT2], [1, -1, SQRT2], [1, 1, SQRT2]];

/** Montículo binario mínimo de pares (prioridad, valor). */
class MinHeap {
  constructor() { this.p = []; this.v = []; }
  get size() { return this.p.length; }
  push(pri, val) {
    const p = this.p, v = this.v;
    let i = p.length;
    p.push(pri); v.push(val);
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (p[j] <= p[i]) break;
      [p[i], p[j]] = [p[j], p[i]]; [v[i], v[j]] = [v[j], v[i]];
      i = j;
    }
  }
  pop() {
    const p = this.p, v = this.v;
    const top = [p[0], v[0]];
    const lp = p.pop(), lv = v.pop();
    if (p.length) {
      p[0] = lp; v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < p.length && p[l] < p[m]) m = l;
        if (r < p.length && p[r] < p[m]) m = r;
        if (m === i) break;
        [p[i], p[m]] = [p[m], p[i]]; [v[i], v[m]] = [v[m], v[i]];
        i = m;
      }
    }
    return top;
  }
}

export class NavGrid {
  constructor(collision, half, cell = 2, agentRadius = 0.35, minBlockHeight = 0.5) {
    this.cell = cell;
    this.half = half;
    this.n = Math.ceil((2 * half) / cell);
    const n = this.n;
    this.blocked = new Uint8Array(n * n);                       // índice ix * n + iz
    for (let b = 0; b < collision.count; b++) {
      const lo = collision.mins[b], hi = collision.maxs[b];
      if (hi[1] - Math.max(lo[1], 0) < minBlockHeight || hi[1] < minBlockHeight) continue;  // bordillos
      const x0 = this.toCellF(lo[0] - agentRadius), x1 = this.toCellF(hi[0] + agentRadius);
      const z0 = this.toCellF(lo[2] - agentRadius), z1 = this.toCellF(hi[2] + agentRadius);
      // celda bloqueada si su CENTRO cae dentro de la caja ensanchada
      const ix0 = Math.max(0, Math.ceil(x0 - 0.5)), ix1 = Math.min(n - 1, Math.floor(x1 - 0.5));
      const iz0 = Math.max(0, Math.ceil(z0 - 0.5)), iz1 = Math.min(n - 1, Math.floor(z1 - 0.5));
      for (let i = ix0; i <= ix1; i++) for (let k = iz0; k <= iz1; k++) this.blocked[i * n + k] = 1;
    }
    this.dist = new Float64Array(n * n).fill(Infinity);   // Float64: comparación exacta con el montículo
    this.targetCell = null;
    this.age = 1e9;
    this.minInterval = 0.4;
  }

  toCellF(v) { return (v + this.half) / this.cell; }

  cellOf(x, z) {
    const n = this.n;
    const i = Math.min(n - 1, Math.max(0, Math.floor((x + this.half) / this.cell)));
    const k = Math.min(n - 1, Math.max(0, Math.floor((z + this.half) / this.cell)));
    return [i, k];
  }

  center(i, k) {
    return [-this.half + (i + 0.5) * this.cell, -this.half + (k + 0.5) * this.cell];
  }

  free(i, k) {
    return i >= 0 && i < this.n && k >= 0 && k < this.n && !this.blocked[i * this.n + k];
  }

  nearestFree(i, k, radius = 4) {
    if (this.free(i, k)) return [i, k];
    for (let r = 1; r <= radius; r++) {
      for (let d = -r; d <= r; d++) {
        for (const [a, b] of [[i + d, k - r], [i + d, k + r], [i - r, k + d], [i + r, k + d]]) {
          if (this.free(a, b)) return [a, b];
        }
      }
    }
    return null;
  }

  /** Recalcula el campo si el objetivo cambió de celda. Devuelve true si se recalculó. */
  update(dt, tx, tz) {
    this.age += dt;
    const cell = this.nearestFree(...this.cellOf(tx, tz));
    if (!cell || this.age < this.minInterval) return false;
    const same = this.targetCell && cell[0] === this.targetCell[0] && cell[1] === this.targetCell[1];
    if (same && this.age <= 5) return false;
    this.targetCell = cell;
    this.age = 0;
    this.compute(cell);
    return true;
  }

  /** Dijkstra completo desde `cell`. */
  compute(cell) {
    const n = this.n, dist = this.dist, blocked = this.blocked;
    dist.fill(Infinity);
    const heap = new MinHeap();
    const start = cell[0] * n + cell[1];
    dist[start] = 0;
    heap.push(0, start);
    while (heap.size) {
      const [d, c] = heap.pop();
      if (d > dist[c]) continue;
      const i = Math.floor(c / n), k = c % n;
      for (const [di, dk, cost] of NEIGH) {
        const a = i + di, b = k + dk;
        if (a < 0 || a >= n || b < 0 || b >= n || blocked[a * n + b]) continue;
        if (di && dk && (blocked[(i + di) * n + k] || blocked[i * n + k + dk])) continue;  // sin cortar esquinas
        const nd = d + cost;
        if (nd < dist[a * n + b]) {
          dist[a * n + b] = nd;
          heap.push(nd, a * n + b);
        }
      }
    }
    return dist;
  }

  /** Dirección [x, z] unitaria hacia la celda vecina con menor distancia, o null. */
  direction(x, z) {
    const n = this.n;
    const [i, k] = this.cellOf(x, z);
    const norm = (cx, cz) => {
      const dx = cx - x, dz = cz - z, l = Math.hypot(dx, dz) || 1e-6;
      return [dx / l, dz / l];
    };
    if (!Number.isFinite(this.dist[i * n + k])) {
      const c = this.nearestFree(i, k, 2);
      return c ? norm(...this.center(...c)) : null;
    }
    let best = this.dist[i * n + k], bc = null;
    for (const [di, dk] of NEIGH) {
      const a = i + di, b = k + dk;
      if (a < 0 || a >= n || b < 0 || b >= n || this.dist[a * n + b] >= best) continue;
      if (di && dk && (this.blocked[(i + di) * n + k] || this.blocked[i * n + k + dk])) continue;
      best = this.dist[a * n + b];
      bc = [a, b];
    }
    return bc ? norm(...this.center(...bc)) : null;
  }

  /** Punto libre al azar; si se indica `near`, a una distancia entre rmin y rmax. */
  randomFreePoint(rng, near = null, rmin = 0, rmax = 1e9, tries = 200) {
    for (let t = 0; t < tries; t++) {
      let i, k;
      if (!near) {
        i = rng.int(0, this.n);
        k = rng.int(0, this.n);
      } else {
        const ang = rng.uniform(0, 2 * Math.PI), r = rng.uniform(rmin, rmax);
        [i, k] = this.cellOf(near[0] + Math.cos(ang) * r, near[1] + Math.sin(ang) * r);
      }
      if (!this.free(i, k)) continue;
      const [x, z] = this.center(i, k);
      if (!near || (Math.hypot(x - near[0], z - near[1]) >= rmin &&
                    Math.hypot(x - near[0], z - near[1]) <= rmax + this.cell)) return [x, z];
    }
    return null;
  }
}
