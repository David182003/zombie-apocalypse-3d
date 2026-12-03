// Laboratorio: rasterización de líneas (Bresenham / DDA) y círculos (punto medio) sobre una rejilla
// de píxeles ampliados, comparada con el dibujo de la librería (Canvas 2D: lineTo y arc, con
// antialiasing y coordenadas en coma flotante).
//
// Interacción: arrastrar los puntos A y B (línea) y C (centro del círculo); deslizador del radio;
// elegir el algoritmo de línea; mostrar u ocultar el trazo de la librería.

import { bresenhamLine, circleError, ddaLine, lineError, midpointCircle } from './raster.js';

const COLS = 48, ROWS = 30;

export class RasterizationDemo {
  constructor(root) {
    this.root = root;
    this.canvas = root.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.a = [4, 24];
    this.b = [26, 6];
    this.c = [36, 15];
    this.r = 9;
    this.drag = null;
    this.ui = {
      alg: root.querySelector('[name=line-alg]'),
      lib: root.querySelector('[name=show-lib]'),
      px: root.querySelector('[name=show-px]'),
      radius: root.querySelector('[name=radius]'),
      info: root.querySelector('.raster-info'),
    };
    for (const el of [this.ui.alg, this.ui.lib, this.ui.px]) el.addEventListener('input', () => this.draw());
    this.ui.radius.addEventListener('input', (e) => { this.r = Number(e.target.value); this.draw(); });
    const cell = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      return [Math.floor(((e.clientX - rect.left) / rect.width) * COLS), Math.floor(((e.clientY - rect.top) / rect.height) * ROWS)];
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      const p = cell(e);
      const near = [['a', this.a], ['b', this.b], ['c', this.c]]
        .map(([k, q]) => [k, Math.hypot(q[0] - p[0], q[1] - p[1])]).sort((x, y) => x[1] - y[1])[0];
      if (near[1] <= 2.5) { this.drag = near[0]; this.canvas.setPointerCapture(e.pointerId); }
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const [x, y] = cell(e);
      this[this.drag] = [Math.max(0, Math.min(COLS - 1, x)), Math.max(0, Math.min(ROWS - 1, y))];
      this.draw();
    });
    this.canvas.addEventListener('pointerup', () => { this.drag = null; });
  }

  /** Resultados del estado actual (también los usan las pruebas automáticas). */
  compute() {
    const [x0, y0] = this.a, [x1, y1] = this.b, [cx, cy] = this.c;
    const bres = bresenhamLine(x0, y0, x1, y1);
    const dda = ddaLine(x0, y0, x1, y1);
    const circ = midpointCircle(cx, cy, this.r);
    const same = bres.points.filter((p, i) => p[0] === dda.points[i][0] && p[1] === dda.points[i][1]).length;
    return {
      bres, dda, circ,
      bresError: lineError(bres.points, x0, y0, x1, y1),
      ddaError: lineError(dda.points, x0, y0, x1, y1),
      circError: circleError(circ.points, cx, cy, this.r),
      differentPixels: bres.points.length - same,
    };
  }

  resize() {
    const w = this.canvas.clientWidth;
    if (!w) return;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round((w * ROWS / COLS) * dpr);
    this.draw();
  }

  draw() {
    const g = this.ctx, W = this.canvas.width, H = this.canvas.height;
    if (!W) return;
    const s = W / COLS;
    const res = this.compute();
    const line = this.ui.alg.value === 'dda' ? res.dda : res.bres;
    g.fillStyle = '#0d0f12';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,0.06)';
    g.lineWidth = 1;
    for (let i = 0; i <= COLS; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, H); g.stroke(); }
    for (let j = 0; j <= ROWS; j++) { g.beginPath(); g.moveTo(0, j * s); g.lineTo(W, j * s); g.stroke(); }
    if (this.ui.px.checked) {
      const fill = (pts, color) => {
        g.fillStyle = color;
        for (const [x, y] of pts) if (x >= 0 && y >= 0 && x < COLS && y < ROWS) g.fillRect(x * s + 1, y * s + 1, s - 2, s - 2);
      };
      fill(line.points, 'rgba(232,150,46,0.9)');
      fill(res.circ.points, 'rgba(90,190,220,0.85)');
    }
    if (this.ui.lib.checked) {                             // dibujo de la librería por los centros de los píxeles
      g.strokeStyle = '#ffffff';
      g.lineWidth = Math.max(1.5, s * 0.12);
      g.beginPath();
      g.moveTo((this.a[0] + 0.5) * s, (this.a[1] + 0.5) * s);
      g.lineTo((this.b[0] + 0.5) * s, (this.b[1] + 0.5) * s);
      g.stroke();
      g.beginPath();
      g.arc((this.c[0] + 0.5) * s, (this.c[1] + 0.5) * s, this.r * s, 0, Math.PI * 2);
      g.stroke();
    }
    g.font = `${Math.round(s * 0.7)}px sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const [label, p, col] of [['A', this.a, '#e8962e'], ['B', this.b, '#e8962e'], ['C', this.c, '#5abedc']]) {
      g.fillStyle = col;
      g.beginPath();
      g.arc((p[0] + 0.5) * s, (p[1] + 0.5) * s, s * 0.55, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#111';
      g.fillText(label, (p[0] + 0.5) * s, (p[1] + 0.52) * s);
    }
    this._info(res, line);
  }

  _info(res, line) {
    const dx = this.b[0] - this.a[0], dy = this.b[1] - this.a[1];
    const alg = this.ui.alg.value === 'dda' ? 'DDA' : 'Bresenham';
    const steps = (this.ui.alg.value === 'dda' ? res.dda.steps.slice(0, 6).map((p) => `<tr><td>${p.i}</td><td>(${p.x}, ${p.y})</td><td>→ (${p.px}, ${p.py})</td></tr>`)
      : res.bres.steps.slice(0, 6).map((p) => `<tr><td>${p.i}</td><td>(${p.x}, ${p.y})</td><td>e = ${p.e}</td></tr>`)).join('');
    const csteps = res.circ.steps.slice(0, 6).map((p) => `<tr><td>(${p.x}, ${p.y})</td><td>p = ${p.p}</td></tr>`).join('');
    this.ui.info.innerHTML = `
      <h4>Línea A(${this.a}) → B(${this.b}) · ${alg}</h4>
      <p>Δx = ${dx}, Δy = ${dy} · <b>${line.points.length}</b> píxeles = max(|Δx|, |Δy|) + 1<br>
      Error máximo a la recta ideal: Bresenham <b>${res.bresError.toFixed(3)}</b> px · DDA <b>${res.ddaError.toFixed(3)}</b> px<br>
      Píxeles distintos entre Bresenham y DDA: <b>${res.differentPixels}</b> (solo en empates de redondeo)</p>
      <table class="mini">${steps}</table>
      <h4>Círculo C(${this.c}), r = ${this.r} · punto medio</h4>
      <p><b>${res.circ.points.length}</b> píxeles (1 octante × 8 simetrías) · error radial máximo <b>${res.circError.toFixed(3)}</b> px</p>
      <table class="mini">${csteps}</table>
      <p class="note">Los algoritmos encienden píxeles enteros (bordes en escalera, sin antialiasing).
      La librería (Canvas 2D) traza en coma flotante y difumina el borde con cobertura parcial de píxel:
      se ve más suave, pero no es un conjunto de píxeles enteros. Bresenham solo usa sumas de enteros;
      DDA suma en coma flotante y redondea en cada paso.</p>`;
  }
}
