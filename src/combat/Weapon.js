// Arma (lógica pura, sin gráficos): cadencia, munición, recarga, modos y dispersión.
//
// `Weapon.update` recibe el estado del gatillo y de la tecla de recarga y devuelve los eventos del
// fotograma: 'shot', 'dry', 'reload_start', 'mag_out', 'mag_in', 'bolt', 'reload_done'.
// Quien la usa (combat.js) convierte los eventos en rayos, sonidos y efectos.

export const RIFLE = Object.freeze({
  name: 'Fusil de asalto',
  rpm: 750,                     // disparos por minuto
  magSize: 30,
  reserveStart: 90,
  reserveMax: 210,
  damage: 34,                   // por impacto
  range: 180,
  spreadHipDeg: 2.0,            // dispersión de cadera (semiángulo del cono)
  spreadAdsDeg: 0.25,           // apuntando con miras
  spreadMoveDeg: 1.6,           // añadida al moverse a plena velocidad
  spreadPerShotDeg: 0.35,       // aumenta con el fuego continuo...
  spreadMaxExtraDeg: 2.5,
  spreadRecovery: 6.0,          // ...y se recupera (1/s)
  recoilPitchDeg: [0.45, 0.7],
  recoilYawDeg: 0.22,
  reloadTime: 2.2,              // con bala en la recámara
  reloadEmptyTime: 2.7,         // en vacío (incluye el cerrojo)
  modes: ['auto', 'semi'],
  magOutAt: 0.18,               // momentos de la recarga (fracción) para sonidos y animación
  magInAt: 0.62,
  boltAt: 0.86,
});

export class Weapon {
  constructor(spec = RIFLE) {
    this.spec = spec;
    this.ammo = spec.magSize;
    this.reserve = spec.reserveStart;
    this.modeIndex = 0;
    this.cooldown = 0;
    this.reloadLeft = 0;
    this.reloadTotal = 0;
    this.reloadEmpty = false;
    this.spreadExtra = 0;
    this.shotsFired = 0;
    this._triggerPrev = false;
    this._marks = new Set();
  }

  get mode() { return this.spec.modes[this.modeIndex]; }
  get reloading() { return this.reloadLeft > 0; }

  /** 0 → 1 durante la recarga; 0 si no se recarga. */
  get reloadProgress() {
    return this.reloading ? 1 - this.reloadLeft / this.reloadTotal : 0;
  }

  canReload() {
    return !this.reloading && this.reserve > 0 && this.ammo < this.spec.magSize;
  }

  /** Semiángulo del cono de dispersión (grados). `aiming` y `moveFactor` en [0, 1]. */
  spreadDeg(aiming, moveFactor) {
    const s = this.spec;
    const base = s.spreadHipDeg + (s.spreadAdsDeg - s.spreadHipDeg) * aiming;
    const move = s.spreadMoveDeg * moveFactor * (1 - 0.6 * aiming);
    return base + move + this.spreadExtra * (1 - 0.5 * aiming);
  }

  toggleMode() {
    this.modeIndex = (this.modeIndex + 1) % this.spec.modes.length;
    return this.mode;
  }

  startReload() {
    if (!this.canReload()) return false;
    this.reloadEmpty = this.ammo === 0;
    this.reloadTotal = this.reloadEmpty ? this.spec.reloadEmptyTime : this.spec.reloadTime;
    this.reloadLeft = this.reloadTotal;
    this._marks.clear();
    return true;
  }

  /** Recoge munición. Devuelve lo realmente añadido. */
  addAmmo(amount) {
    const take = Math.max(0, Math.min(amount, this.spec.reserveMax - this.reserve));
    this.reserve += take;
    return take;
  }

  update(dt, trigger, reloadPressed = false, canFire = true) {
    const s = this.spec;
    const events = [];
    const pressedNow = trigger && !this._triggerPrev;
    this._triggerPrev = trigger;
    this.spreadExtra = Math.max(0, this.spreadExtra - s.spreadRecovery * dt * Math.max(this.spreadExtra, 0.4));

    if (reloadPressed && this.startReload()) events.push('reload_start');
    if (this.reloading) {
      this.reloadLeft -= dt;
      const p = this.reloadLeft > 0 ? this.reloadProgress : 1;
      const marks = [['mag_out', s.magOutAt], ['mag_in', s.magInAt]];
      if (this.reloadEmpty) marks.push(['bolt', s.boltAt]);
      for (const [name, at] of marks) {
        if (p >= at && !this._marks.has(name)) {
          this._marks.add(name);
          events.push(name);
        }
      }
      if (this.reloadLeft <= 0) {
        const take = Math.min(s.magSize - this.ammo, this.reserve);
        this.ammo += take;
        this.reserve -= take;
        this.reloadLeft = 0;
        events.push('reload_done');
      }
      this.cooldown = Math.max(0, this.cooldown - dt);
      return events;
    }

    this.cooldown -= dt;
    const want = this.mode === 'auto' ? trigger : pressedNow;
    if (!canFire || !want) {
      this.cooldown = Math.max(this.cooldown, 0);
      return events;
    }
    if (this.ammo <= 0) {
      if (pressedNow) {
        events.push('dry');
        if (this.startReload()) events.push('reload_start');    // recarga automática al vaciar
      }
      this.cooldown = Math.max(this.cooldown, 0);
      return events;
    }
    const interval = 60 / s.rpm;
    while (this.cooldown <= 0 && this.ammo > 0) {              // varios disparos si la cadencia lo exige
      this.ammo -= 1;
      this.shotsFired += 1;
      this.spreadExtra = Math.min(s.spreadMaxExtraDeg, this.spreadExtra + s.spreadPerShotDeg);
      events.push('shot');
      this.cooldown += interval;
      if (this.mode !== 'auto') break;
    }
    if (this.ammo === 0 && this.startReload()) events.push('reload_start');
    return events;
  }
}

/** Dirección aleatoria dentro de un cono (muestreo uniforme sobre el casquete esférico). */
export function spreadDirection(forward, right, up, halfAngleDeg, u1, u2) {
  const a = (Math.max(halfAngleDeg, 0) * Math.PI) / 180;
  const cosT = 1 - u1 * (1 - Math.cos(a));
  const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
  const phi = 2 * Math.PI * u2;
  const d = [0, 1, 2].map((i) => forward[i] * cosT + right[i] * Math.cos(phi) * sinT + up[i] * Math.sin(phi) * sinT);
  const l = Math.hypot(...d);
  return d.map((v) => v / l);
}
