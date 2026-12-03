// Zombis: variantes, IA con máquina de estados, percepción, movimiento, daño y dibujado.
//
// Estados:  wander → (ve u oye al jugador) → chase → (a < 1,3 m) attack → chase …
//           cualquier estado → dead (salud ≤ 0) → cadáver (se retira a los 25 s).
// Percepción: vista (30 m, 140°, línea de visión real contra las cajas del mundo, revisada cada
// 0,25 s), cercanía (< 3,5 m) y ruido (los disparos alertan en 55 m).
// Movimiento: en línea recta si ve al jugador; si no, por el campo de flujo (navigation.js). Giro
// limitado, separación entre zombis y colisiones AABB.
// Daño por zona: cabeza = siempre letal, torso ×1, extremidades ×0,75.

import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { addHit, applyPose, Pose, poseAttack, poseDeath, poseIdle, poseWalk, Rig } from './ZombieAnimator.js';

export const VARIANT_FILES = ['zombie_red_shirt', 'zombie_flannel', 'zombie_woman', 'zombie_doctor', 'zombie_suit', 'zombie_old'];
const RADIUS = 0.3, HEIGHT = 1.75;
const SIGHT = 30, FOV_COS = Math.cos((70 * Math.PI) / 180), NEAR_SENSE = 3.5, HEAR = 55;
const ATTACK_RANGE = 1.3, ATTACK_HIT_RANGE = 1.75, ATTACK_TIME = 1.0, ATTACK_HIT_AT = 0.45;
const CORPSE_TIME = 25;
// Rendimiento: los zombis fuera de la vista no se dibujan ni se animan (su caja no sigue a la pose,
// así que Three.js no puede descartarlos solo); solo proyectan sombra los cercanos.
const CULL_RADIUS = 1.8, ALWAYS_VISIBLE = 4, SHADOW_DISTANCE = 28;
const ZONE_MULT = { head: 3, torso: 1, limb: 0.75 };

const sub2 = (a, b) => [a[0] - b[0], a[2] - b[2]];
const len2 = (v) => Math.hypot(v[0], v[1]);

/** Intersección rayo-cápsula (segmento a-b, radio r) por muestreo de esferas. Devuelve t o null. */
export function rayCapsule(o, d, a, b, r) {
  let best = null;
  const n = 6;
  for (let k = 0; k <= n; k++) {
    const c = [a[0] + (b[0] - a[0]) * (k / n), a[1] + (b[1] - a[1]) * (k / n), a[2] + (b[2] - a[2]) * (k / n)];
    const oc = [o[0] - c[0], o[1] - c[1], o[2] - c[2]];
    const bq = oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2];
    const cq = oc[0] * oc[0] + oc[1] * oc[1] + oc[2] * oc[2] - r * r;
    const disc = bq * bq - cq;
    if (disc >= 0) {
      const t = -bq - Math.sqrt(disc);
      if (t > 0 && (best === null || t < best)) best = t;
    }
  }
  return best;
}

export class ZombieManager {
  constructor({ scene, collision, nav, audio, particles, rng }) {
    Object.assign(this, { scene, collision, nav, audio, particles, rng });
    this.variants = [];
    this.zombies = [];
    this.kills = 0;
    this.uid = 0;
    this.time = 0;
    this.onDeath = null;              // (zombi, disparoALaCabeza)
    this.onPlayerHit = null;          // (daño)
    this.right = [1, 0, 0];
    this.shadows = true;
    this._frustum = new THREE.Frustum();
    this._viewProj = new THREE.Matrix4();
    this._sphere = new THREE.Sphere();
  }

  /** `gltfs`: [{name, gltf}] ya cargados. */
  setVariants(gltfs) {
    for (const { name, gltf } of gltfs) {
      let skinned = null;
      gltf.scene.traverse((o) => { if (o.isSkinnedMesh && !skinned) skinned = o; });
      if (!skinned) { console.warn(`'${name}' no tiene esqueleto; se ignora.`); continue; }
      gltf.scene.traverse((o) => {                         // pelo (tarjetas recortadas por alfa): mate
        if (o.isMesh && o.material.alphaTest > 0) { o.material.roughness = 1; o.material.metalness = 0; }
      });
      const extras = gltf.parser.json.asset?.extras ?? {};
      this.variants.push({ name, gltf, rig: new Rig(skinned.skeleton), runner: extras.speed === 'runner' });
    }
  }

  get enabled() { return this.variants.length > 0; }
  get aliveCount() { return this.zombies.reduce((n, z) => n + (z.state !== 'dead' ? 1 : 0), 0); }

  _instance(vi) {
    const v = this.variants[vi];
    const obj = cloneSkinned(v.gltf.scene);
    let skel = null;
    const meshes = [];
    obj.traverse((o) => {
      if (o.isSkinnedMesh) {
        meshes.push(o);
        o.castShadow = this.shadows;
        o.frustumCulled = false;                       // la caja de la malla no sigue a la pose
        skel = skel || o.skeleton;
      }
    });
    const bones = v.rig.bones.map((b) => skel.bones.find((x) => x.name === b.name));
    const pelvis = bones[v.rig.pelvis];
    const rootOffset = new THREE.Object3D();          // traslación/rotación de la pelvis y caída
    rootOffset.matrixAutoUpdate = false;
    pelvis.parent.add(rootOffset);
    rootOffset.add(pelvis);
    const group = new THREE.Group();
    group.add(obj);
    this.scene.add(group);
    return { group, bones, rootOffset, meshes, culled: false, castsShadow: this.shadows };
  }

  spawn(x, z, { yaw = null, vi = null, state = 'wander', runner = null, health = 100, speedMult = 1 } = {}) {
    if (!this.enabled) return null;
    const r = this.rng;
    vi = vi ?? r.int(0, this.variants.length);
    if (runner === null) runner = this.variants[vi].runner && r.random() < 0.7;
    const zb = {
      vi, uid: ++this.uid, pos: [x, 0, z], yaw: yaw ?? r.uniform(-Math.PI, Math.PI),
      v: {
        seed: r.uniform(0, 6.28), limp: (r.random() < 0.35 ? 1 : 0) * r.uniform(0.4, 1),
        reachL: (r.random() < 0.75 ? 1 : 0) * r.uniform(0.6, 1), reachR: (r.random() < 0.75 ? 1 : 0) * r.uniform(0.6, 1),
        headTilt: r.uniform(-0.35, 0.35), fallForward: r.random() < 0.4,
      },
      walkSpeed: r.uniform(0.75, 1.15) * speedMult,
      runSpeed: (runner ? r.uniform(3.2, 4.2) : r.uniform(1.5, 2.1)) * speedMult,
      health, maxHealth: health, state, tState: 0, phase: 0, speed: 0, vel: [0, 0, 0], target: null,
      aware: false, hunter: false, seenT: 99, senseTimer: r.uniform(0, 0.25), idleTimer: 0,
      groanTimer: r.uniform(2, 9), hitT: 9, hitStrength: 0, attackDone: false,
      pose: null, fadeFrom: null, fadeT: 1, lastKind: 'idle',
      ...this._instance(vi),
    };
    this.zombies.push(zb);
    this._place(zb);
    return zb;
  }

  /** Zombi de oleada: aparece lejos (fuera de la vista si se puede) y va a por el jugador. */
  spawnHunter(playerPos, rmin, rmax, { runner = false, health = 100, speedMult = 1 } = {}) {
    if (!this.enabled) return false;
    const fwd = [-this.right[2], this.right[0]];           // frente aproximado del jugador (x, z)
    let best = null;
    for (let i = 0; i < 8; i++) {
      const pt = this.nav.randomFreePoint(this.rng, [playerPos[0], playerPos[2]], rmin, rmax);
      if (!pt) continue;
      const d = [pt[0] - playerPos[0], pt[1] - playerPos[2]];
      const l = len2(d) || 1e-6;
      best = pt;
      if ((d[0] * fwd[0] + d[1] * fwd[1]) / l < 0.25) break;   // detrás o a un lado: no aparece a la vista
    }
    if (!best) return false;
    const zb = this.spawn(best[0], best[1], { runner, health, speedMult, state: 'chase' });
    zb.hunter = true;
    zb.aware = true;
    zb.seenT = 5;
    return true;
  }

  clear() {
    for (const z of this.zombies) this.scene.remove(z.group);
    this.zombies = [];
    this.kills = 0;
  }

  /** Un ruido (disparo) atrae a los zombis cercanos que aún no persiguen. */
  hear(pos, radius = HEAR) {
    for (const z of this.zombies) {
      if (z.state === 'dead' || z.aware) continue;
      if (Math.hypot(z.pos[0] - pos[0], z.pos[2] - pos[2]) < radius) {
        z.target = [...pos];
        this._setState(z, 'chase');
      }
    }
  }

  update(dt, player, cam) {
    if (!this.enabled) return;
    this.time += dt;
    const fwd = cam.forward();
    const rl = Math.hypot(fwd[0], fwd[2]) || 1;
    this.right = [-fwd[2] / rl, 0, fwd[0] / rl];
    const eye = cam.eye;
    this.nav.update(dt, player.position[0], player.position[2]);
    for (const z of this.zombies) {
      z.tState += dt;
      z.hitT += dt;
      z.fadeT += dt;
      if (z.state === 'dead') continue;
      this._sense(z, dt, player, eye);
      this._think(z, dt, player);
      this._move(z, dt, player);
      this._sounds(z, dt);
    }
    this._separate(player);
    for (const z of this.zombies) {
      if (z.state === 'dead' && z.tState >= CORPSE_TIME) this.scene.remove(z.group);
    }
    this.zombies = this.zombies.filter((z) => z.state !== 'dead' || z.tState < CORPSE_TIME);
    for (const z of this.zombies) this._animate(z);
  }

  _setState(z, state) {
    if (z.state === state) return;
    z.state = state;
    z.tState = 0;
    if (state === 'attack') z.attackDone = false;
  }

  _sense(z, dt, player, eye) {
    z.seenT += dt;
    z.senseTimer -= dt;
    if (!player.alive) { z.aware = false; return; }
    if (z.senseTimer > 0) return;
    z.senseTimer = 0.25;
    const head = [z.pos[0], z.pos[1] + 1.6, z.pos[2]];
    const to = [eye[0] - head[0], eye[1] - head[1], eye[2] - head[2]];
    const d = Math.hypot(...to);
    const fwd = [Math.sin(z.yaw), 0, -Math.cos(z.yaw)];
    let see = false;
    if (d < NEAR_SENSE) see = true;
    else if ((d < SIGHT && (to[0] * fwd[0] + to[2] * fwd[2]) / d > FOV_COS) || (z.aware && d < SIGHT * 1.5)) {
      const hit = this.collision.raycast(head, to.map((v) => v / d), d);
      see = !hit || hit.t > d - 0.4;
    }
    if (see) {
      z.seenT = 0;
      if (!z.aware) {
        z.aware = true;
        this.audio.playAt('zombie_alert', head, 0.9);
      }
      z.target = null;
      if (z.state !== 'chase' && z.state !== 'attack') this._setState(z, 'chase');
    } else if (z.aware && z.seenT > 12 && !z.hunter) {
      z.aware = false;                                        // lo perdió: deambula
    }
  }

  _think(z, dt, player) {
    const dxz = sub2(player.position, z.pos);
    const dist = len2(dxz);
    if (z.state === 'attack') {
      if (!z.attackDone && z.tState >= ATTACK_HIT_AT) {
        z.attackDone = true;
        const facing = (Math.sin(z.yaw) * dxz[0] - Math.cos(z.yaw) * dxz[1]) / Math.max(dist, 1e-6);
        if (player.alive && dist < ATTACK_HIT_RANGE && facing > 0.3) {
          player.takeDamage(this.rng.uniform(11, 17), z.pos);
          if (this.onPlayerHit) this.onPlayerHit();
        }
      }
      if (z.tState >= ATTACK_TIME) this._setState(z, z.aware ? 'chase' : 'wander');
      return;
    }
    if (z.state === 'chase') {
      if (z.aware && player.alive && dist < ATTACK_RANGE) {
        this._setState(z, 'attack');
        this.audio.playAt('zombie_attack', [z.pos[0], 1.6, z.pos[2]], 0.9);
        return;
      }
      if (!z.aware && (!z.target || len2(sub2(z.target, z.pos)) < 2)) {
        z.target = null;
        this._setState(z, 'wander');
      }
      return;
    }
    // deambular: objetivo aleatorio cercano con pausas
    if (!z.target || len2(sub2(z.target, z.pos)) < 1.5) {
      z.idleTimer -= dt;
      if (z.idleTimer <= 0) {
        const p = this.nav.randomFreePoint(this.rng, [z.pos[0], z.pos[2]], 4, 14);
        z.target = p ? [p[0], 0, p[1]] : null;
        z.idleTimer = this.rng.uniform(2, 7);
      }
    }
  }

  _move(z, dt, player) {
    let desired = null, speed = 0;
    const toward = (p) => { const d = sub2(p, z.pos); const l = len2(d) || 1e-6; return [d[0] / l, d[1] / l]; };
    if (z.state === 'chase') {
      speed = z.aware ? z.runSpeed : z.walkSpeed * 1.3;
      if (z.aware) {
        const dist = len2(sub2(player.position, z.pos));
        desired = z.seenT < 1 || dist < 5 ? toward(player.position) : this.nav.direction(z.pos[0], z.pos[2]);
        if (dist < ATTACK_RANGE * 0.8) speed = 0;
      } else if (z.target) {
        desired = toward(z.target);
      }
    } else if (z.state === 'wander' && z.target) {
      desired = toward(z.target);
      speed = z.walkSpeed * 0.8;
    } else if (z.state === 'attack' && z.aware) {
      desired = toward(player.position);
    }
    if (z.hitT < 0.35) speed *= 0.15;                            // aturdido por el impacto
    if (desired) {
      const targetYaw = Math.atan2(desired[0], -desired[1]);
      const TAU = 2 * Math.PI;
      const diff = ((((targetYaw - z.yaw + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
      const rate = speed > 2.5 ? 5 : 3;
      z.yaw += Math.max(-rate * dt, Math.min(rate * dt, diff));
      speed *= Math.max(0, Math.cos(diff));                       // gira antes de avanzar
    }
    z.speed += (speed - z.speed) * Math.min(1, dt * 4);
    z.vel[0] = Math.sin(z.yaw) * z.speed;
    z.vel[2] = -Math.cos(z.yaw) * z.speed;
    z.vel[1] -= 20 * dt;
    this.collision.moveBody(z.pos, z.vel, dt, RADIUS, HEIGHT);
    const stride = z.speed > 2.5 ? 1.7 : 0.95;
    z.phase = (z.phase + ((dt * z.speed) / stride) * Math.PI) % (2 * Math.PI);
  }

  _separate(player) {
    const live = this.zombies.filter((z) => z.state !== 'dead');
    for (let a = 0; a < live.length; a++) {
      const za = live[a];
      let dx = 0, dz = 0;
      for (let b = 0; b < live.length; b++) {
        if (a === b) continue;
        const ex = za.pos[0] - live[b].pos[0], ez = za.pos[2] - live[b].pos[2];
        const d = Math.hypot(ex, ez);
        if (d < 0.7 && d > 1e-6) { dx += ((0.7 - d) * ex) / d * 0.5; dz += ((0.7 - d) * ez) / d * 0.5; }
      }
      const px = za.pos[0] - player.position[0], pz = za.pos[2] - player.position[2];
      const dp = Math.hypot(px, pz);
      if (dp < 0.9) { dx += (px / Math.max(dp, 1e-6)) * (0.9 - dp); dz += (pz / Math.max(dp, 1e-6)) * (0.9 - dp); }
      if (dx || dz) this.collision.moveBody(za.pos, [dx, 0, dz], 1, RADIUS, HEIGHT);   // no atraviesa al jugador
    }
  }

  _sounds(z, dt) {
    z.groanTimer -= dt;
    if (z.groanTimer <= 0) {
      z.groanTimer = this.rng.uniform(4, 10) * (z.aware ? 0.6 : 1);
      this.audio.playAt('zombie_groan', [z.pos[0], 1.6, z.pos[2]], 0.8, 3, 40);
    }
  }

  // ------------------------------------------------------------------ daño
  _hitboxes(z) {
    const rig = this.variants[z.vi].rig;
    const P = (name) => {
      const v = new THREE.Vector3().setFromMatrixPosition(z.bones[rig.index.get(name)].matrixWorld);
      return [v.x, v.y, v.z];
    };
    const head = P('Bip01 Head'), neck = P('Bip01 Neck'), chest = P('Bip01 Spine2');
    let up = [head[0] - neck[0], head[1] - neck[1], head[2] - neck[2]];
    const ul = Math.hypot(...up) || 1e-6;
    up = up.map((v) => v / ul);
    const along = (p, k) => [p[0] + up[0] * k, p[1] + up[1] * k, p[2] + up[2] * k];
    const boxes = [['head', along(head, 0.03), along(head, 0.14), 0.12],
      ['torso', P('Bip01 Pelvis'), chest, 0.19],
      ['torso', chest, neck, 0.08]];                              // cuello fino: no tapa la cabeza
    for (const s of 'LR') {
      boxes.push(['limb', P(`Bip01 ${s} Thigh`), P(`Bip01 ${s} Calf`), 0.11],
        ['limb', P(`Bip01 ${s} Calf`), P(`Bip01 ${s} Foot`), 0.08],
        ['limb', P(`Bip01 ${s} UpperArm`), P(`Bip01 ${s} Forearm`), 0.075],
        ['limb', P(`Bip01 ${s} Forearm`), P(`Bip01 ${s} Hand`), 0.065]);
    }
    return boxes;
  }

  /** Primer zombi vivo alcanzado: {t, target, zone, point} o null. */
  raycast(o, d, maxDist) {
    let best = null;
    for (const z of this.zombies) {
      if (z.state === 'dead') continue;
      const c = [z.pos[0], z.pos[1] + 0.9, z.pos[2]];
      const oc = [c[0] - o[0], c[1] - o[1], c[2] - o[2]];
      const tc = oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2];
      const miss = Math.hypot(oc[0] - d[0] * tc, oc[1] - d[1] * tc, oc[2] - d[2] * tc);
      if (tc < 0 || tc - 1.2 > maxDist || miss > 1.2) continue;     // descarte rápido por esfera
      for (const [zone, a, b, r] of this._hitboxes(z)) {
        const t = rayCapsule(o, d, a, b, r);
        if (t !== null && t <= maxDist && (!best || t < best.t)) {
          best = { t, target: z, zone, point: [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t] };
        }
      }
    }
    return best;
  }

  /** Aplica daño. Devuelve true si el zombi muere. */
  damage(z, amount, zone, point, dir) {
    if (z.state === 'dead') return false;
    let dmg = amount * ZONE_MULT[zone];
    if (zone === 'head') dmg = Math.max(dmg, z.maxHealth);         // a la cabeza siempre es letal
    z.health -= dmg;
    z.hitT = 0;
    z.hitStrength = zone === 'head' ? 1.4 : 1.0;
    this.particles.emit(10, point, { vel: dir.map((v) => v * 2), jitter: 1.6, life: [0.3, 0.8], size: [0.03, 0.02], color: [0.28, 0.02, 0.015], alpha: 0.95, drag: 0.4, buoyancy: -9.8 });
    this.particles.emit(4, point, { vel: dir.map((v) => -v * 0.6), jitter: 0.4, life: [0.3, 0.6], size: [0.06, 0.25], color: [0.3, 0.03, 0.02], alpha: 0.45, drag: 3 });
    if (!z.aware) {                                                // le disparan: sabe dónde estás
      z.aware = true;
      z.seenT = 0;
      this._setState(z, 'chase');
    }
    if (z.health <= 0) {
      this._setState(z, 'dead');
      z.speed = 0;
      this.kills += 1;
      this.audio.playAt('zombie_death', [z.pos[0], 1.5, z.pos[2]], 0.9);
      if (this.onDeath) this.onDeath(z, zone === 'head');
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ animación
  _poseFor(z) {
    const rig = this.variants[z.vi].rig;
    let p = new Pose(rig), kind;
    if (z.state === 'dead') {
      kind = 'dead';
      poseDeath(p, Math.min(1, z.tState / 1.4), z.v);
    } else if (z.state === 'attack') {
      kind = 'attack';
      poseAttack(p, Math.min(1, z.tState / ATTACK_TIME), z.v);
    } else if (z.speed > 0.15) {
      const run = z.speed > 2.5;
      kind = run ? 'run' : 'walk';
      poseWalk(p, z.phase, z.v, run);
      if (!run && z.speed < 0.6) {                                 // arranque: mezcla con el reposo
        const q = new Pose(rig);
        poseIdle(q, this.time, z.v);
        p.blend(q, 1 - z.speed / 0.6);
      }
    } else {
      kind = 'idle';
      poseIdle(p, this.time + z.v.seed, z.v);
    }
    if (kind !== z.lastKind) {                                     // transición suave de 0,25 s
      if (z.pose) { z.fadeFrom = z.pose; z.fadeT = 0; }
      z.lastKind = kind;
    }
    if (z.fadeFrom && z.fadeT < 0.25) {
      const q = z.fadeFrom.copy();
      q.blend(p, z.fadeT / 0.25);
      p = q;
    }
    if (z.hitT < 0.6 && z.state !== 'dead') addHit(p, z.hitT, z.hitStrength);
    z.pose = p;
    return p;
  }

  _place(z) {
    z.group.position.set(z.pos[0], z.pos[1], z.pos[2]);
    z.group.rotation.y = Math.PI - z.yaw;                           // el modelo mira a +Z
  }

  _animate(z) {
    if (z.culled) { this._place(z); return; }                          // fuera de la vista: solo se mueve
    applyPose(this.variants[z.vi].rig, z.bones, this._poseFor(z), z.rootOffset);
    this._place(z);
    z.group.updateMatrixWorld(true);
  }

  /** Antes de dibujar: oculta los zombis fuera del frustum de la cámara y limita las sombras. */
  cull(camera, eye) {
    this._viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._viewProj);
    const sphere = this._sphere;
    for (const z of this.zombies) {
      const d = Math.hypot(z.pos[0] - eye[0], z.pos[2] - eye[2]);
      sphere.center.set(z.pos[0], z.pos[1] + 0.9, z.pos[2]);
      sphere.radius = CULL_RADIUS;
      const visible = d < ALWAYS_VISIBLE || this._frustum.intersectsSphere(sphere);
      if (visible && z.culled) { z.culled = false; this._animate(z); }   // vuelve a la vista: pose al día
      z.culled = !visible;
      z.group.visible = visible;
      const shadow = this.shadows && d < SHADOW_DISTANCE;
      if (shadow !== z.castsShadow) {
        z.castsShadow = shadow;
        for (const m of z.meshes) m.castShadow = shadow;
      }
    }
  }

  /** Pose fija para las capturas de prueba (sin IA). */
  freezeForTest(mode) {
    for (const z of this.zombies) {
      z.speed = mode === 'run' ? 3.6 : mode === 'walk' ? 1 : 0;
      if (mode === 'attack') { z.state = 'attack'; z.tState = 0.35; }
      if (mode === 'death') { z.state = 'dead'; z.tState = 2; }
      this._animate(z);
    }
  }
}
