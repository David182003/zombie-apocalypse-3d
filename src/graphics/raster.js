// Algoritmos de rasterización sobre una rejilla de píxeles enteros (sin dependencias).
//
// - ddaLine: Analizador Diferencial Digital. Avanza `pasos = max(|dx|, |dy|)` veces sumando
//   incrementos en coma flotante (dx/pasos, dy/pasos) y REDONDEA cada punto.
// - bresenhamLine: solo enteros. Mantiene el error e = dx − dy (con dx = |x1−x0|, dy = −|y1−y0|) y
//   en cada paso decide si avanza en x, en y o en ambos comparando 2e con dy y dx. Válido en los
//   8 octantes.
// - midpointCircle: punto medio. Calcula un octante (de x = 0 a x = y) con la variable de decisión
//   p0 = 1 − r; si p < 0 el punto medio está dentro del círculo y se mantiene y (p += 2x + 3);
//   si no, se baja y (p += 2(x − y) + 5). Los otros 7 octantes salen por simetría (±x, ±y).
// Cada función devuelve también los pasos de decisión, que el laboratorio muestra en una tabla.

/** @returns {{points: number[][], steps: object[]}} */
export function ddaLine(x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0;
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  const points = [], steps = [];
  if (n === 0) return { points: [[x0, y0]], steps: [{ i: 0, x: x0, y: y0 }] };
  const sx = dx / n, sy = dy / n;
  let x = x0, y = y0;
  for (let i = 0; i <= n; i++) {
    const px = Math.round(x), py = Math.round(y);
    points.push([px, py]);
    steps.push({ i, x: +x.toFixed(3), y: +y.toFixed(3), px, py });
    x += sx;
    y += sy;
  }
  return { points, steps };
}

export function bresenhamLine(x0, y0, x1, y1) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0, y = y0;
  const points = [], steps = [];
  for (let i = 0; ; i++) {
    points.push([x, y]);
    steps.push({ i, x, y, e: err });
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }                  // avanzar en x
    if (e2 <= dx) { err += dx; y += sy; }                  // avanzar en y
  }
  return { points, steps };
}

export function midpointCircle(cx, cy, r) {
  const set = new Map();
  const steps = [];
  const plot = (x, y) => set.set(`${x},${y}`, [x, y]);
  let x = 0, y = r, p = 1 - r;
  while (x <= y) {
    steps.push({ x, y, p });
    for (const [a, b] of [[x, y], [y, x], [-x, y], [-y, x], [x, -y], [y, -x], [-x, -y], [-y, -x]]) plot(cx + a, cy + b);
    x += 1;
    if (p < 0) p += 2 * x + 1;                              // punto medio dentro: misma y
    else { y -= 1; p += 2 * (x - y) + 1; }                 // fuera: baja y
  }
  return { points: [...set.values()], steps };
}

/** Distancia máxima de los centros de los píxeles a la línea ideal (para comparar algoritmos). */
export function lineError(points, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
  return Math.max(...points.map(([x, y]) => Math.abs((x - x0) * dy - (y - y0) * dx) / len));
}

/** Diferencia máxima entre la distancia de cada píxel al centro y el radio. */
export function circleError(points, cx, cy, r) {
  return Math.max(...points.map(([x, y]) => Math.abs(Math.hypot(x - cx, y - cy) - r)));
}

/** ¿Cada píxel toca al siguiente (vecindad de 8)? */
export function isConnected(points) {
  for (let i = 1; i < points.length; i++) {
    if (Math.max(Math.abs(points[i][0] - points[i - 1][0]), Math.abs(points[i][1] - points[i - 1][1])) !== 1) return false;
  }
  return true;
}
