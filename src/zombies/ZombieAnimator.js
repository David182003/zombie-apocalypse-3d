// Animación esquelética PROCEDURAL de los zombis (esqueleto Biped de Rocketbox).
//
// No hay animaciones de zombi con licencia libre para este esqueleto, así que las poses se generan
// con código: ciclos paramétricos (fase de la marcha) y curvas por estado.
//
// Ejes anatómicos (en reposo) por hueso:
//   - tronco, cabeza, piernas, brazo y clavícula: ejes del personaje (X lateral, Y arriba, Z frente);
//   - antebrazo y mano: Y = desde la punta del hueso hacia la articulación, Z = frente ortogonalizado,
//     X = Y × Z (bisagra del codo una vez bajado el brazo).
// En cualquier miembro x < 0 = balanceo hacia delante, z = abducción (con signo de lado) e y = giro.
// Una rotación R (orden Y·X·Z) del hueso b se aplica como delta local D = M R Mᵀ con M = Rbᵀ·A
// (Rb = rotación de reposo en el espacio del modelo, A = marco anatómico):
//     cuaternión local = q_reposo · (qM · qR · qM⁻¹)
// Estados: idle, walk (arrastrando), run, attack, hit (aditivo) y death (caída).

import * as THREE from 'three';

const LIMB_PARTS = ['Forearm', 'Hand'];

/** Nombre original del nodo glTF (GLTFLoader cambia los espacios por guiones bajos en `name`). */
export const boneName = (b) => b.userData?.name ?? b.name;

/** Datos por esqueleto: marcos anatómicos y cuaterniones M para convertir ángulos en deltas. */
export class Rig {
  constructor(skeleton) {
    const bones = skeleton.bones;
    this.bones = bones;
    this.n = bones.length;
    this.index = new Map(bones.map((b, i) => [boneName(b), i]));
    const bindGlobal = skeleton.boneInverses.map((m) => m.clone().invert());
    const pos = bindGlobal.map((m) => new THREE.Vector3().setFromMatrixPosition(m));
    this.restQ = bones.map((b) => b.quaternion.clone());
    this.restP = bones.map((b) => b.position.clone());
    this.qM = [];
    this.qMi = [];
    for (let b = 0; b < this.n; b++) {
      const name = boneName(bones[b]);
      const Rb = new THREE.Matrix4().extractRotation(bindGlobal[b]);
      let A = new THREE.Matrix4();                                  // identidad: ejes del personaje
      const isLimb = (name.includes(' L ') || name.includes(' R ')) && LIMB_PARTS.some((p) => name.endsWith(` ${p}`));
      if (isLimb) {
        const ch = bones[b].children.filter((c) => c.isBone && (!boneName(c).includes('Finger') || name.includes('Hand')))
          .map((c) => this.index.get(boneName(c)));
        if (ch.length) {
          const mean = new THREE.Vector3();
          for (const c of ch) mean.add(pos[c]);
          mean.multiplyScalar(1 / ch.length);
          const up = mean.sub(pos[b]).normalize().negate();
          const fwd = new THREE.Vector3(0, 0, 1).addScaledVector(up, -up.z).normalize();
          const lat = new THREE.Vector3().crossVectors(up, fwd);
          A = new THREE.Matrix4().makeBasis(lat, up, fwd);
        }
      }
      const M = Rb.clone().transpose().multiply(A);                  // Rbᵀ · A
      const q = new THREE.Quaternion().setFromRotationMatrix(M);
      this.qM.push(q);
      this.qMi.push(q.clone().invert());
    }
    this.armDown = {};                                               // ángulo para bajar los brazos desde la pose A
    for (const side of 'LR') {
      const ua = pos[this.index.get(`Bip01 ${side} UpperArm`)];
      const fa = pos[this.index.get(`Bip01 ${side} Forearm`)];
      const d = fa.clone().sub(ua).normalize();
      this.armDown[side] = Math.atan2(Math.abs(d.x), -d.y);
    }
    this.pelvis = this.index.get('Bip01 Pelvis');
    this.pelvisPos = pos[this.pelvis];
  }
}

/** Ángulos por hueso + desplazamiento/rotación de la raíz (pelvis) de UNA instancia. */
export class Pose {
  constructor(rig) {
    this.rig = rig;
    this.a = new Float32Array(rig.n * 3);
    this.rootT = [0, 0, 0];
    this.rootR = [0, 0, 0];
    this.bodyPitch = 0;                    // giro de todo el cuerpo alrededor de los pies (caída)
  }

  set(name, x = 0, y = 0, z = 0, add = false) {
    const i = this.rig.index.get(name);
    if (i === undefined) return;
    if (add) { this.a[i * 3] += x; this.a[i * 3 + 1] += y; this.a[i * 3 + 2] += z; }
    else { this.a[i * 3] = x; this.a[i * 3 + 1] = y; this.a[i * 3 + 2] = z; }
  }

  /** Ángulos simétricos: z (abducción) e y (giro) cambian de signo en el lado derecho. */
  side(side, part, x = 0, y = 0, z = 0, add = true) {
    const s = side === 'L' ? 1 : -1;
    this.set(`Bip01 ${side} ${part}`, x, y * s, z * s, add);
  }

  blend(o, w) {
    for (let i = 0; i < this.a.length; i++) this.a[i] += (o.a[i] - this.a[i]) * w;
    for (let i = 0; i < 3; i++) {
      this.rootT[i] += (o.rootT[i] - this.rootT[i]) * w;
      this.rootR[i] += (o.rootR[i] - this.rootR[i]) * w;
    }
    this.bodyPitch += (o.bodyPitch - this.bodyPitch) * w;
  }

  copy() {
    const p = new Pose(this.rig);
    p.a.set(this.a);
    p.rootT = [...this.rootT];
    p.rootR = [...this.rootR];
    p.bodyPitch = this.bodyPitch;
    return p;
  }
}

function armsNeutral(p) {
  for (const side of 'LR') p.side(side, 'UpperArm', 0, 0, -p.rig.armDown[side] + 0.12);
}

export function poseIdle(p, t, v) {
  armsNeutral(p);
  const br = Math.sin(t * 1.3 + v.seed);
  p.set('Bip01 Spine', 0.18 + 0.02 * br);
  p.set('Bip01 Spine1', 0.08);
  p.set('Bip01 Neck', 0.1);
  p.set('Bip01 Head', 0.25 + 0.05 * Math.sin(t * 0.7), 0, v.headTilt + 0.08 * Math.sin(t * 0.5));
  p.rootT[1] = -0.03 + 0.008 * br;
  p.rootR[2] = 0.04 * Math.sin(t * 0.6 + v.seed);
  for (const side of 'LR') {
    p.side(side, 'UpperArm', -0.15 + 0.05 * br, 0, 0, true);
    p.side(side, 'Forearm', -0.25);
    p.side(side, 'Thigh', -0.08);
    p.side(side, 'Calf', 0.16);
    p.side(side, 'Foot', -0.08);
  }
}

/** Marcha arrastrada (`ph` = fase en radianes). `run`: carrera desgarbada. */
export function poseWalk(p, ph, v, run = false) {
  armsNeutral(p);
  const k = run ? 1.6 : 1.0;
  const limp = v.limp;
  for (const [side, off] of [['L', 0], ['R', Math.PI]]) {
    const s = Math.sin(ph + off), c = Math.cos(ph + off);
    const amp = (run ? 0.36 : 0.28) * (side === 'R' ? 1 - limp * 0.6 : 1);
    p.side(side, 'Thigh', -amp * s * k * 0.85 - 0.12);
    const swing = Math.max(0, Math.sin(ph + off + 1.2));
    p.side(side, 'Calf', 0.18 + (run ? 0.85 : 0.55) * swing);
    p.side(side, 'Foot', -0.15 + 0.25 * Math.max(0, -c));
    const reach = v[`reach${side}`];                 // brazos estirados (zombi clásico) o colgando
    if (run) {
      p.side(side, 'UpperArm', -0.6 - 0.6 * reach + 0.45 * s, 0, 0.15);
      p.side(side, 'Forearm', -0.9);
    } else {
      p.side(side, 'UpperArm', -0.15 - 1.2 * reach + 0.06 * Math.sin(2 * ph), 0, -0.1 * reach);
      p.side(side, 'Forearm', -0.15 - 0.35 * reach);
      p.side(side, 'Hand', 0.25 * reach);
    }
  }
  p.set('Bip01 Spine', run ? 0.42 : 0.25, 0.08 * Math.sin(ph), 0.06 * Math.sin(ph));
  p.set('Bip01 Spine1', 0.1);
  p.set('Bip01 Spine2', 0.05, 0, -0.05 * Math.sin(ph));
  p.set('Bip01 Neck', run ? -0.05 : 0.05);
  p.set('Bip01 Head', 0.1 + 0.05 * Math.sin(2 * ph), 0, v.headTilt + 0.06 * Math.sin(ph));
  p.rootT[1] = -0.04 - (run ? 0.06 : 0) + (run ? 0.025 : 0.015) * Math.cos(2 * ph)
    - 0.03 * limp * Math.max(0, Math.sin(ph + Math.PI));
  p.rootR[2] = (0.06 + 0.08 * limp) * Math.sin(ph);
  p.rootR[1] = 0.1 * Math.sin(ph);
}

/** Zarpazo con ambos brazos (t en [0, 1]). */
export function poseAttack(p, t, v) {
  armsNeutral(p);
  const raise = Math.min(1, t / 0.4);
  const strike = Math.max(0, Math.min(1, (t - 0.4) / 0.2));
  const rec = Math.max(0, (t - 0.7) / 0.3);
  const up = raise * (1 - strike);
  const armX = -0.8 - 1.5 * up - 0.4 * strike * (1 - rec);
  for (const side of 'LR') {
    p.side(side, 'UpperArm', armX, 0, 0.25 * up);
    p.side(side, 'Forearm', -0.9 * up - 0.2);
    p.side(side, 'Thigh', -0.25 * strike * (1 - rec) - 0.05);
    p.side(side, 'Calf', 0.25);
  }
  const lunge = strike * (1 - rec);
  p.set('Bip01 Spine', 0.15 - 0.25 * up + 0.45 * lunge);
  p.set('Bip01 Spine1', 0.1 * lunge);
  p.set('Bip01 Head', -0.2 * up + 0.2 * lunge, 0, v.headTilt);
  p.rootT[2] = 0.15 * lunge;
  p.rootT[1] = -0.06 * lunge - 0.03;
}

/** Caída hacia atrás (o adelante): rodillas que ceden y giro de todo el cuerpo sobre los pies. */
export function poseDeath(p, t, v) {
  armsNeutral(p);
  const fwd = v.fallForward;
  const buckle = Math.min(1, t / 0.35);
  const fall = Math.max(0, Math.min(1, (t - 0.15) / 0.65)) ** 1.6;
  const settle = Math.max(0, (t - 0.8) / 0.2);
  for (const side of 'LR') {
    p.side(side, 'Thigh', -0.7 * buckle * (1 - fall) - 0.1);
    p.side(side, 'Calf', 1.0 * buckle * (1 - 0.7 * fall));
    p.side(side, 'UpperArm', (fwd ? -1.2 : 0.3) * fall, 0, 0.5 * fall + 0.2);
    p.side(side, 'Forearm', -0.4 * fall);
  }
  p.set('Bip01 Spine', 0.3 * buckle * (1 - fall));
  p.set('Bip01 Head', (fwd ? 0.3 : -0.5) * fall, 0, v.headTilt + 0.4 * settle);
  p.bodyPitch = (fwd ? 1 : -1) * 1.48 * fall;
  p.rootT[1] = -0.35 * buckle * (1 - fall) + 0.1 * fall;
}

/** Reacción a un impacto (aditiva): sacudida del torso y la cabeza hacia atrás. */
export function addHit(p, t, strength) {
  const e = strength * Math.exp(-t * 9) * Math.sin(Math.min(t * 20, Math.PI));
  p.set('Bip01 Spine', -0.35 * e, 0, 0, true);
  p.set('Bip01 Spine1', -0.2 * e, 0, 0, true);
  p.set('Bip01 Head', -0.45 * e, 0, 0, true);
  p.rootT[2] -= 0.08 * e;
}

const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _t = new THREE.Matrix4();

/**
 * Aplica una pose a los huesos de una instancia. `rootOffset` (Object3D entre la pelvis y su padre)
 * recibe la traslación/rotación de la pelvis y el giro de caída alrededor de los pies.
 */
export function applyPose(rig, bones, pose, rootOffset) {
  for (let b = 0; b < rig.n; b++) {
    const x = pose.a[b * 3], y = pose.a[b * 3 + 1], z = pose.a[b * 3 + 2];
    const bone = bones[b];
    if (x === 0 && y === 0 && z === 0) {
      bone.quaternion.copy(rig.restQ[b]);
      continue;
    }
    _e.set(x, y, z, 'YXZ');                                          // R = Ry · Rx · Rz
    _q.setFromEuler(_e);
    bone.quaternion.copy(rig.restQ[b]).multiply(rig.qM[b]).multiply(_q).multiply(rig.qMi[b]);
  }
  // raíz = caída · traslación · (pivote en la pelvis) · rotación · (pivote)⁻¹
  const pv = rig.pelvisPos;
  _e.set(pose.rootR[0], pose.rootR[1], pose.rootR[2], 'YXZ');
  _m.makeRotationX(pose.bodyPitch);
  _m.multiply(_t.makeTranslation(pose.rootT[0], pose.rootT[1], pose.rootT[2]));
  _m.multiply(_t.makeTranslation(pv.x, pv.y, pv.z));
  _m.multiply(_t.makeRotationFromEuler(_e));
  _m.multiply(_t.makeTranslation(-pv.x, -pv.y, -pv.z));
  rootOffset.matrix.copy(_m);
  rootOffset.matrixWorldNeedsUpdate = true;
}
