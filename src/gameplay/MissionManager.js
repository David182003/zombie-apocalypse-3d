// Misión principal (lógica pura): de la supervivencia a la extracción.
//
//   1. batteries  Recupera 3 baterías repartidas por la ciudad (tecla E al mirarlas de cerca).
//   2. radio      Llévalas a la radio de campaña junto a la salida y pide el rescate (tecla E).
//   3. hold       Resiste HOLD_TIME segundos hasta que llegue el helicóptero (las oleadas siguen).
//   4. extract    Corre a la zona de extracción marcada con la baliza y entra en ella.
//   5. done       Victoria.
// Las oleadas de zombis (WaveDirector) corren en paralelo durante toda la partida.
// Eventos para el juego: ['battery', n], ['radio'], ['extract'], ['victory'].

export const STAGES = ['batteries', 'radio', 'hold', 'extract', 'done'];
export const BATTERIES = 3;
export const HOLD_TIME = 90;
export const ZONE_RADIUS = 4;
export const POINTS = { battery: 250, radio: 500 };

export class MissionManager {
  /**
   * @param {object} layout  {batteries: [[x, z]...], radio: [x, z], extraction: [x, z]}
   */
  constructor(layout, { holdTime = HOLD_TIME, zoneRadius = ZONE_RADIUS } = {}) {
    this.layout = layout;
    this.holdTime = holdTime;
    this.zoneRadius = zoneRadius;
    this.stage = 'batteries';
    this.collected = new Set();
    this.holdLeft = holdTime;
    this.events = [];
  }

  /** Coloca la misión: baterías lejos y separadas, radio cerca de la salida, extracción al otro extremo. */
  static place(nav, rng, spawn) {
    const s = [spawn[0], spawn[2]];
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const batteries = [];
    for (let t = 0; t < 400 && batteries.length < BATTERIES; t++) {
      const p = nav.randomFreePoint(rng, s, 32, 95);
      if (p && batteries.every((b) => dist(b, p) > 30)) batteries.push(p);
    }
    for (let t = 0; t < 400 && batteries.length < BATTERIES; t++) {       // mapa estrecho: relajar la separación
      const p = nav.randomFreePoint(rng, s, 20, 120);
      if (p && batteries.every((b) => dist(b, p) > 12)) batteries.push(p);
    }
    const radio = nav.randomFreePoint(rng, s, 5, 8) || [s[0] + 3, s[1] - 5];
    // extracción: el extremo opuesto de la avenida (simétrico a la salida respecto al centro del mapa)
    const want = nav.nearestFree(...nav.cellOf(s[0], -s[1] * 1.14), 8);
    let extraction = want ? nav.center(...want) : null;
    if (!extraction) {                                  // mapa sin avenida: el punto libre más lejano
      let best = -1;
      for (let t = 0; t < 300; t++) {
        const p = nav.randomFreePoint(rng);
        if (p && dist(p, s) > best) { best = dist(p, s); extraction = p; }
      }
    }
    return { batteries, radio, extraction };
  }

  get done() { return this.stage === 'done'; }

  /** ¿Se puede usar ahora el objeto (`kind`, `id`)? Devuelve el texto del aviso o null. */
  prompt(kind, id) {
    if (kind === 'battery' && this.stage === 'batteries' && !this.collected.has(id)) return 'Recoger batería';
    if (kind === 'radio') {
      if (this.stage === 'radio') return 'Pedir rescate por radio';
      if (this.stage === 'batteries') return `La radio necesita ${BATTERIES} baterías (${this.collected.size}/${BATTERIES})`;
    }
    return null;
  }

  /** El jugador pulsa E sobre un objeto. Devuelve true si hubo efecto. */
  interact(kind, id) {
    if (kind === 'battery' && this.stage === 'batteries' && !this.collected.has(id)) {
      this.collected.add(id);
      this.events.push(['battery', this.collected.size]);
      if (this.collected.size >= BATTERIES) this.stage = 'radio';
      return true;
    }
    if (kind === 'radio' && this.stage === 'radio') {
      this.stage = 'hold';
      this.holdLeft = this.holdTime;
      this.events.push(['radio']);
      return true;
    }
    return false;
  }

  update(dt, playerPos, alive = true) {
    if (!alive) return;
    if (this.stage === 'hold') {
      this.holdLeft -= dt;
      if (this.holdLeft <= 0) {
        this.holdLeft = 0;
        this.stage = 'extract';
        this.events.push(['extract']);
      }
    } else if (this.stage === 'extract') {
      const e = this.layout.extraction;
      if (Math.hypot(playerPos[0] - e[0], playerPos[2] - e[1]) <= this.zoneRadius) {
        this.stage = 'done';
        this.events.push(['victory']);
      }
    }
  }

  /** Punto [x, z] al que guía la brújula del HUD (la batería pendiente más cercana, la radio o la zona). */
  target(playerPos) {
    if (this.stage === 'batteries') {
      let best = null, bd = Infinity;
      this.layout.batteries.forEach((b, i) => {
        if (this.collected.has(i)) return;
        const d = Math.hypot(b[0] - playerPos[0], b[1] - playerPos[2]);
        if (d < bd) { bd = d; best = b; }
      });
      return best;
    }
    if (this.stage === 'radio') return this.layout.radio;
    if (this.stage === 'extract' || this.stage === 'hold') return this.layout.extraction;
    return null;
  }

  /** Texto del objetivo actual para el HUD. */
  objective() {
    const n = this.collected.size;
    switch (this.stage) {
      case 'batteries': return { title: 'RECUPERA LAS BATERÍAS', text: `Baterías para la radio: ${n}/${BATTERIES}` };
      case 'radio': return { title: 'PIDE RESCATE', text: 'Vuelve a la radio de campaña y usa [E]' };
      case 'hold': {
        const t = Math.ceil(this.holdLeft);
        return { title: 'RESISTE', text: `El helicóptero llega en ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` };
      }
      case 'extract': return { title: 'EXTRACCIÓN', text: 'Corre a la baliza roja' };
      default: return { title: 'EXTRAÍDO', text: 'Has salido de la ciudad' };
    }
  }

  get completedSteps() {
    return this.collected.size + (['hold', 'extract', 'done'].includes(this.stage) ? 1 : 0) +
      (['extract', 'done'].includes(this.stage) ? 1 : 0) + (this.stage === 'done' ? 1 : 0);
  }

  popEvents() {
    const ev = this.events;
    this.events = [];
    return ev;
  }
}
