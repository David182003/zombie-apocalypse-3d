// Generador pseudoaleatorio con semilla (mulberry32): partidas y pruebas reproducibles.

export class Rng {
  constructor(seed = Date.now()) {
    this.state = (seed >>> 0) || 1;
  }

  /** Número en [0, 1). */
  random() {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  uniform(a, b) {
    return a + (b - a) * this.random();
  }

  /** Entero en [a, b). */
  int(a, b) {
    return a + Math.floor(this.random() * (b - a));
  }

  pick(list) {
    return list[this.int(0, list.length)];
  }
}
