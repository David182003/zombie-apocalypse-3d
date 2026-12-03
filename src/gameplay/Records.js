// Récords persistentes en el almacenamiento del navegador (localStorage).
//
// Si el registro guardado está dañado se aparta con la clave `<clave>.corrupto` y se empieza de
// cero. `storage` es inyectable para las pruebas (cualquier objeto con getItem/setItem/removeItem).

const DEFAULT = { bestScore: 0, bestWave: 0, victories: 0, games: 0, totalKills: 0, bestAccuracy: 0 };

export class Records {
  constructor(storage = globalThis.localStorage, key = 'zombie-apocalypse-3d.records') {
    this.storage = storage;
    this.key = key;
    this.data = { ...DEFAULT };
    this.load();
  }

  load() {
    let raw = null;
    try {
      raw = this.storage?.getItem(this.key) ?? null;
    } catch {
      return;                                                   // almacenamiento no disponible
    }
    if (raw === null) return;
    try {
      const obj = JSON.parse(raw);
      if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) throw new Error('formato inesperado');
      for (const k of Object.keys(DEFAULT)) {
        const v = Number(obj[k] ?? DEFAULT[k]);
        if (!Number.isFinite(v)) throw new Error(`valor no válido en ${k}`);
        this.data[k] = v;
      }
    } catch (err) {
      console.warn(`Récords ilegibles (${err.message}); se guardan aparte.`);
      try {
        this.storage.setItem(`${this.key}.corrupto`, raw);
        this.storage.removeItem(this.key);
      } catch { /* sin almacenamiento: se sigue con los valores por defecto */ }
      this.data = { ...DEFAULT };
    }
  }

  /** Registra una partida terminada. Devuelve true si es nuevo récord de puntos. */
  submit(score, waveReached, victory) {
    const d = this.data;
    const newBest = score.points > d.bestScore;
    d.bestScore = Math.max(d.bestScore, score.points);
    d.bestWave = Math.max(d.bestWave, waveReached);
    d.games += 1;
    d.victories += victory ? 1 : 0;
    d.totalKills += score.kills;
    if (score.shots >= 20) d.bestAccuracy = Math.max(d.bestAccuracy, Math.round(score.accuracy * 1e4) / 1e4);
    this.save();
    return newBest;
  }

  save() {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.data));
    } catch (err) {
      console.warn(`No se pudieron guardar los récords: ${err.message}`);
    }
  }
}
