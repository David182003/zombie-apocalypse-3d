// AudioManager: audio con Web Audio API: efectos 2D y posicionales (PannerNode) sobre un compresor maestro.
//
// Los sonidos con variantes (rifle_shot_1.wav, rifle_shot_2.wav...) se agrupan por nombre base y se
// elige uno al azar en cada reproducción. El contexto de audio arranca con el primer gesto del
// usuario (exigencia de los navegadores); hasta entonces el juego sigue en silencio.

export const SOUND_FILES = [
  'bolt', 'breath', 'casing_1', 'casing_2', 'casing_3', 'dry_fire', 'flesh_1', 'flesh_2', 'flesh_3', 'heal',
  'impact_concrete_1', 'impact_concrete_2', 'impact_concrete_3', 'impact_metal_1', 'impact_metal_2',
  'mag_in', 'mag_out', 'pickup_ammo', 'pickup_medkit', 'player_hurt_1', 'player_hurt_2',
  'rifle_shot_1', 'rifle_shot_2', 'rifle_shot_3', 'victory', 'wave_clear', 'wave_start',
  'zombie_alert_1', 'zombie_alert_2', 'zombie_attack_1', 'zombie_attack_2', 'zombie_death_1', 'zombie_death_2',
  'zombie_groan_1', 'zombie_groan_2', 'zombie_groan_3', 'zombie_groan_4',
];

const MAX_VOICES = 28;

export class AudioManager {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.groups = new Map();         // nombre base -> [AudioBuffer]
    this.voices = 0;
    this.enabled = typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext);
    if (!this.enabled) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = this.ctx.createDynamicsCompressor();   // evita la saturación con muchos disparos
    comp.threshold.value = -10;
    comp.ratio.value = 6;
    this.master.connect(comp).connect(this.ctx.destination);
  }

  /** Descarga y decodifica todos los sonidos. `onProgress(cargados, total)`. */
  async load(onProgress = () => {}) {
    if (!this.enabled) return;
    let done = 0;
    await Promise.all(SOUND_FILES.map(async (name) => {
      try {
        const res = await fetch(`${this.baseUrl}${name}.wav`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
        const base = name.replace(/_\d+$/, '');
        if (!this.groups.has(base)) this.groups.set(base, []);
        this.groups.get(base).push(buf);
      } catch (err) {
        console.warn(`Sonido '${name}' no disponible: ${err.message}`);
      }
      onProgress(++done, SOUND_FILES.length);
    }));
  }

  setVolume(v) {
    if (this.enabled) this.master.gain.value = v;
  }

  resume() {
    if (this.enabled && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  /** Coloca el oído del jugador (posición y orientación de la cámara). */
  setListener(pos, forward) {
    if (!this.enabled) return;
    const l = this.ctx.listener, t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setValueAtTime(pos[0], t); l.positionY.setValueAtTime(pos[1], t); l.positionZ.setValueAtTime(pos[2], t);
      l.forwardX.setValueAtTime(forward[0], t); l.forwardY.setValueAtTime(forward[1], t); l.forwardZ.setValueAtTime(forward[2], t);
      l.upX.setValueAtTime(0, t); l.upY.setValueAtTime(1, t); l.upZ.setValueAtTime(0, t);
    } else {
      l.setPosition(...pos);
      l.setOrientation(...forward, 0, 1, 0);
    }
  }

  _source(name, volume) {
    if (!this.enabled || this.ctx.state !== 'running' || this.voices >= MAX_VOICES) return null;
    const list = this.groups.get(name);
    if (!list || !list.length) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = 0.96 + Math.random() * 0.08;      // pequeña variación de tono
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    this.voices += 1;
    src.onended = () => { this.voices -= 1; };
    return { src, gain };
  }

  /** Sonido 2D (interfaz, el arma del jugador). `pan` en [-1, 1]. */
  play(name, volume = 1, pan = 0) {
    const v = this._source(name, volume);
    if (!v) return;
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      v.gain.connect(p).connect(this.master);
    } else {
      v.gain.connect(this.master);
    }
    v.src.start();
  }

  /** Sonido en el mundo: atenuación con la distancia y panorámica según la posición. */
  playAt(name, pos, volume = 1, refDistance = 4, maxDistance = 80) {
    const v = this._source(name, volume);
    if (!v) return;
    const p = this.ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = refDistance;
    p.maxDistance = maxDistance;
    p.rolloffFactor = 1;
    if (p.positionX) {
      p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2];
    } else {
      p.setPosition(...pos);
    }
    v.gain.connect(p).connect(this.master);
    v.src.start();
  }
}
