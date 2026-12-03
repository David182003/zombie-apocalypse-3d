// Oleadas progresivas, puntuación y condición de victoria.
//
// Ciclo: PREPARACIÓN (cuenta atrás) → OLEADA n (los zombis aparecen poco a poco, con un máximo
// simultáneo) → SUPERADA (cuando no queda ninguno: bonificación y suministros) → PREPARACIÓN ...
// → VICTORIA al superar la última (con totalWaves = Infinity, como en la partida con misión, las
// oleadas siguen hasta la extracción). La derrota la decide la salud del jugador.

export class WaveConfig {
  constructor({ totalWaves = 8, firstDelay = 10, intermission = 20, spawnRmin = 28, spawnRmax = 60 } = {}) {
    Object.assign(this, { totalWaves, firstDelay, intermission, spawnRmin, spawnRmax });
  }

  count(n) { return 6 + 4 * (n - 1); }                         // 6, 10, 14 ... 34
  maxAlive(n) { return Math.min(8 + 2 * n, 22); }
  runnerProb(n) { return Math.min(0.08 + 0.08 * (n - 1), 0.6); }
  health(n) { return 100 * (1 + 0.12 * (Math.min(n, 12) - 1)); }   // la cabeza sigue siendo letal
  speedMult(n) { return 1 + 0.04 * (Math.min(n, 12) - 1); }
  spawnInterval(n) { return Math.max(0.6, 2.6 - 0.25 * n); }
  dropChance() { return { ammo: 0.22, medkit: 0.07 }; }
}

export class Score {
  static KILL = 100;
  static HEADSHOT = 50;
  static WAVE = 500;
  static VICTORY = 5000;

  constructor() {
    this.points = 0;
    this.kills = 0;
    this.headshots = 0;
    this.shots = 0;
    this.hits = 0;
    this.time = 0;
    this.wavesCleared = 0;
  }

  onKill(headshot) {
    this.kills += 1;
    this.points += Score.KILL;
    if (headshot) {
      this.headshots += 1;
      this.points += Score.HEADSHOT;
    }
  }

  onWave(n) {
    this.wavesCleared = n;
    this.points += Score.WAVE * n;
  }

  get accuracy() {
    return this.shots ? this.hits / this.shots : 0;
  }
}

export class WaveDirector {
  /** `zombies` necesita `aliveCount` y `spawnHunter(playerPos, rmin, rmax, opciones)`. */
  constructor(cfg = new WaveConfig(), rng) {
    this.cfg = cfg;
    this.rng = rng;
    this.state = 'prepare';           // prepare | active | cleared | victory
    this.wave = 0;                    // oleada en curso o la última terminada
    this.timer = cfg.firstDelay;      // cuenta atrás en prepare/cleared
    this.toSpawn = 0;
    this.spawnTimer = 0;
    this.events = [];                 // ['wave_start', n] | ['wave_clear', n] | ['victory']
  }

  /** Empieza directamente en la oleada `n` (pruebas). */
  startAt(n, delay = 0) {
    this.wave = n - 1;
    this.state = 'prepare';
    this.timer = delay;
  }

  remaining(alive) { return this.toSpawn + alive; }

  /** Oleada que se muestra en el HUD (en la preparación, la próxima). */
  get displayWave() {
    return this.state === 'prepare' || this.state === 'cleared' ? this.wave + 1 : this.wave;
  }

  get countdown() { return Math.max(0, Math.ceil(this.timer)); }

  update(dt, zombies, playerPos) {
    if (this.state === 'victory') return;
    let alive = zombies.aliveCount;
    if (this.state === 'prepare' || this.state === 'cleared') {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.wave += 1;
        this.state = 'active';
        this.toSpawn = this.cfg.count(this.wave);
        this.spawnTimer = 0;
        this.events.push(['wave_start', this.wave]);
      }
      return;
    }
    this.spawnTimer -= dt;
    const n = this.wave;
    while (this.toSpawn > 0 && this.spawnTimer <= 0 && alive < this.cfg.maxAlive(n)) {
      const ok = zombies.spawnHunter(playerPos, this.cfg.spawnRmin, this.cfg.spawnRmax, {
        runner: this.rng.random() < this.cfg.runnerProb(n),
        health: this.cfg.health(n),
        speedMult: this.cfg.speedMult(n),
      });
      if (!ok) {
        this.spawnTimer = 0.5;
        break;
      }
      this.toSpawn -= 1;
      alive += 1;
      this.spawnTimer += this.cfg.spawnInterval(n) * this.rng.uniform(0.6, 1.4);
    }
    if (this.toSpawn === 0 && alive === 0) {
      this.events.push(['wave_clear', this.wave]);
      if (this.wave >= this.cfg.totalWaves) {
        this.state = 'victory';
        this.events.push(['victory']);
      } else {
        this.state = 'cleared';
        this.timer = this.cfg.intermission;
      }
    }
  }

  popEvents() {
    const ev = this.events;
    this.events = [];
    return ev;
  }
}
