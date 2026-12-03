// Dibujado de los objetos recogibles: clones de los GLB animados con un AnimationClip de flotar y
// girar (AnimationManager); parpadean cuando están a punto de caducar.

import * as THREE from 'three';
import { AnimationManager } from '../systems/AnimationManager.js';

const VIEW_DISTANCE = 55;

export class PickupView {
  constructor(scene, templates, animations) {
    this.scene = scene;
    this.templates = templates;       // {medkit: Object3D, ammo: Object3D}
    this.animations = animations;
    this.clip = AnimationManager.floatSpin(0.12, 0.06, 4);
    this.objects = new Map();         // uid -> {root, model}
  }

  /** `eye`: posición de la cámara; los objetos a más de VIEW_DISTANCE no se dibujan (se ven como un punto). */
  sync(field, t, eye = null) {
    const alive = new Set();
    for (const it of field.items) {
      alive.add(it.uid);
      let o = this.objects.get(it.uid);
      if (!o) {
        const tpl = this.templates[it.kind];
        if (!tpl) continue;
        const root = tpl.clone();                     // traslación en el padre, animación en el hijo
        root.traverse((c) => { if (c.isMesh) c.castShadow = true; });
        const holder = new THREE.Group();
        holder.position.set(it.pos[0], it.pos[1], it.pos[2]);
        holder.add(root);
        this.scene.add(holder);
        this.animations.play(root, this.clip, it.uid * 0.7);
        o = { holder, root };
        this.objects.set(it.uid, o);
      }
      const far = eye && Math.hypot(it.pos[0] - eye[0], it.pos[2] - eye[2]) > VIEW_DISTANCE;
      o.holder.visible = !far && !(it.ttl !== null && it.ttl - it.age < 8 && Math.floor(t * 6) % 2);
    }
    for (const [uid, o] of this.objects) {
      if (!alive.has(uid)) this._remove(uid, o);
    }
  }

  _remove(uid, o) {
    this.animations.stop(o.root);
    this.scene.remove(o.holder);
    this.objects.delete(uid);
  }

  clear() {
    for (const [uid, o] of [...this.objects]) this._remove(uid, o);
  }
}
