// Carga de recursos con progreso y manejo de errores: modelos GLB (GLTFLoader), JSON y sonidos.
//
// Cada recurso tiene un peso en la barra de progreso. Los modelos opcionales que fallan se anotan
// en `errors` y el juego sigue (con un aviso en consola); si falta uno obligatorio, load() lanza un
// error con un mensaje para el jugador.

import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const MODELS_URL = 'assets/models/';
export const AUDIO_URL = 'assets/audio/';
export const WORLD_URL = 'assets/world/';

export const MODEL_FILES = {
  weapon: { file: 'weapons/rifle_m4.glb', required: true },
  arms: { file: 'characters/fp_arms_rifle.glb', required: true },
  medkit: { file: 'props/medkit.glb', required: true },
  ammo: { file: 'props/ammo_box.glb', required: true },
  battery: { file: 'props/battery.glb', required: true },
  radio: { file: 'props/radio.glb', required: true },
  zombie_red_shirt: { file: 'zombies/zombie_red_shirt.glb' },
  zombie_flannel: { file: 'zombies/zombie_flannel.glb' },
  zombie_woman: { file: 'zombies/zombie_woman.glb' },
  zombie_doctor: { file: 'zombies/zombie_doctor.glb' },
  zombie_suit: { file: 'zombies/zombie_suit.glb' },
  zombie_old: { file: 'zombies/zombie_old.glb' },
};

export class ResourceManager {
  constructor(onProgress = () => {}) {
    this.gltf = new GLTFLoader();
    this.onProgress = onProgress;
    this.parts = {};                  // nombre -> [cargado (0..1), peso]
    this.errors = [];
    this.models = {};
  }

  /** Progreso total ponderado (0..1). */
  get progress() {
    let done = 0, total = 0;
    for (const [f, w] of Object.values(this.parts)) { done += f * w; total += w; }
    return total ? done / total : 0;
  }

  report(name, fraction, label) {
    if (this.parts[name]) this.parts[name][0] = fraction;
    this.onProgress(this.progress, label);
  }

  register(name, weight) { this.parts[name] = [0, weight]; }

  async loadJSON(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`No se pudo leer ${url} (HTTP ${res.status})`);
    return res.json();
  }

  /** Carga todos los modelos de MODEL_FILES en paralelo. */
  async loadModels() {
    const entries = Object.entries(MODEL_FILES);
    let n = 0;
    await Promise.all(entries.map(async ([key, { file, required }]) => {
      try {
        this.models[key] = await this.gltf.loadAsync(MODELS_URL + file);
      } catch (err) {
        const msg = `Modelo '${file}' no disponible: ${err.message || err}`;
        this.errors.push(msg);
        if (required) throw new Error(msg);
        console.warn(msg);
      }
      this.report('models', ++n / entries.length, 'Cargando modelos 3D…');
    }));
    return this.models;
  }
}
