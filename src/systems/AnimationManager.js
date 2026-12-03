// Animación de objetos con el sistema de animación de Three.js (AnimationClip + AnimationMixer).
//
// Los GLB del proyecto no traen clips (los zombis se animan por código en ZombieAnimator.js), así
// que los clips de los objetos se construyen aquí con pistas de fotogramas clave:
//   - NumberKeyframeTrack('.position[y]')   flotar
//   - QuaternionKeyframeTrack('.quaternion') girar (interpolación esférica entre claves)
//   - NumberKeyframeTrack('.material.emissiveIntensity') parpadeo de un piloto
// Cada objeto animado tiene su AnimationMixer; update(dt) los avanza con el delta time del bucle,
// así la animación no depende de los FPS. stop() libera la caché del mezclador.

import * as THREE from 'three';

export class AnimationManager {
  constructor() {
    this.mixers = new Map();          // raíz (Object3D) -> AnimationMixer
  }

  /** Clip de flotar y girar sobre Y en `period` segundos (y0 = altura base). */
  static floatSpin(y0 = 0.12, amp = 0.06, period = 4) {
    const n = 8;
    const times = [], ys = [], quats = [];
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * period;
      times.push(t);
      ys.push(y0 + amp * Math.sin((i / n) * Math.PI * 2));
      q.setFromAxisAngle(up, (i / n) * Math.PI * 2);
      quats.push(q.x, q.y, q.z, q.w);
    }
    return new THREE.AnimationClip('flotar_girar', period, [
      new THREE.NumberKeyframeTrack('.position[y]', times, ys),
      new THREE.QuaternionKeyframeTrack('.quaternion', times, quats),
    ]);
  }

  /** Clip de parpadeo de la intensidad emisiva de un material. */
  static blink(min = 0.2, max = 4, period = 1.2) {
    return new THREE.AnimationClip('parpadeo', period, [
      new THREE.NumberKeyframeTrack('.material.emissiveIntensity', [0, period * 0.15, period * 0.3, period],
        [min, max, min, min], THREE.InterpolateDiscrete),
    ]);
  }

  /** Reproduce `clip` en bucle sobre `root` (desfase opcional en segundos). */
  play(root, clip, offset = 0) {
    let mixer = this.mixers.get(root);
    if (!mixer) {
      mixer = new THREE.AnimationMixer(root);
      this.mixers.set(root, mixer);
    }
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity).play();
    action.time = offset % clip.duration;
    return action;
  }

  stop(root) {
    const mixer = this.mixers.get(root);
    if (!mixer) return;
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
    this.mixers.delete(root);
  }

  update(dt) {
    for (const m of this.mixers.values()) m.update(dt);
  }

  clear() {
    for (const root of [...this.mixers.keys()]) this.stop(root);
  }
}
