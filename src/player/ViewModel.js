// Brazos y arma en primera persona (viewmodel).
//
// Los dos GLB (fusil y brazos posados sobre él) están en el MISMO espacio: metros, -Z = cañón,
// origen = alza trasera. Se dibujan en una escena aparte, después del mundo y con el búfer de
// profundidad limpio (nunca atraviesan paredes) y con un FOV propio de 54°. Aquí se decide dónde va
// el conjunto respecto a la cámara: cadera, apuntado con miras, balanceo, inercia, carrera,
// retroceso (muelle amortiguado) y recarga procedural.

import * as THREE from 'three';

const smooth = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const DEG = Math.PI / 180;

export class ViewModel {
  static FOV = 54;
  static ADS_EYE_RELIEF = 0.085;      // distancia del ojo al alza al apuntar (m)
  static ADS_FOV_SCALE = 0.82;        // zoom del mundo al apuntar
  static ADS_RATE = 11;

  constructor() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(ViewModel.FOV, 1, 0.01, 10);
    this.root = new THREE.Group();
    this.root.matrixAutoUpdate = false;
    this.scene.add(this.root);
    this.enabled = false;
    this.anchors = {};
    this.hipPos = [0.115, -0.125, -0.17];
    this.hipYaw = 5 * DEG;
    this.hipPitch = 2.5 * DEG;
    this.adsPitch = 0;
    this.ads = 0;
    this.sprint = 0;
    this.sway = [0, 0];
    this.vyOffset = 0;
    this.moving = 0;
    this.phase = 0;
    this.prevAngles = null;
    this.time = 0;
    this.kick = [0, 0, 0, 0];         // retroceso: [z, pitch, yaw, roll]
    this.kickVel = [0, 0, 0, 0];
    this.reloadP = 0;                 // 0..1 progreso de la recarga (lo fija el combate)
    this.reloadBump = 0;              // golpe breve al insertar el cargador
    this.offset = new THREE.Matrix4();
    this._m = new THREE.Matrix4();
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
  }

  /** Copia las luces del mundo para que el arma se ilumine igual que la escena. */
  setLights(world) {
    const hemi = world.scene.children.find((o) => o.isHemisphereLight);
    if (hemi) this.scene.add(hemi.clone());
    this.sun = world.sun.clone();
    this.sun.castShadow = false;
    this.sunIntensity = world.sun.intensity;
    this.sunLit = 1;                  // 0 = el jugador está a la sombra de un edificio
    this.scene.add(this.sun, this.sun.target);
    this.sunDir = world.sunDir;
  }

  attach(weaponGltf, armsGltf) {
    const json = weaponGltf.parser.json;
    this.anchors = json.asset?.extras?.anchors ?? {};
    const pose = armsGltf.parser.json.asset?.extras?.pose;
    if (pose) {
      this.hipPos = pose.hip_pos;
      this.hipYaw = pose.hip_yaw_deg * DEG;
      this.hipPitch = (pose.hip_pitch_deg ?? 0) * DEG;
    }
    // Apuntado: la línea alza → punto de mira debe coincidir con el eje de la vista.
    if (this.anchors.sight_front && this.anchors.sight_rear) {
      const r = this.anchors.sight_rear, f = this.anchors.sight_front;
      this.adsPitch = -Math.atan2(f[1] - r[1], -(f[2] - r[2]));
    }
    for (const g of [armsGltf.scene, weaponGltf.scene]) {
      g.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
      this.root.add(g);
    }
    this.muzzle = new THREE.Object3D();
    const m = this.anchors.muzzle ?? [0, -0.06, -0.55];
    this.muzzle.position.set(m[0], m[1], m[2] - 0.03);
    this.root.add(this.muzzle);
    this.enabled = true;
  }

  update(dt, cam, player, aiming) {
    if (!this.enabled) return;
    this.time += dt;
    const moving = Math.hypot(player.velocity[0], player.velocity[2]);
    const sprinting = player.sprinting && moving > 0.5 && player.onGround;
    this.ads = smooth(this.ads, aiming && !sprinting ? 1 : 0, ViewModel.ADS_RATE, dt);
    this.sprint = smooth(this.sprint, sprinting ? 1 : 0, 8, dt);

    // inercia: el arma se retrasa respecto al giro de la cámara
    if (this.prevAngles && dt > 0) {
      const k = 0.012 * (1 - 0.75 * this.ads);
      const clamp = (v) => Math.max(-0.07, Math.min(0.07, v));
      this.sway[0] = smooth(this.sway[0], clamp((-(cam.yaw - this.prevAngles[0]) / dt) * k), 10, dt);
      this.sway[1] = smooth(this.sway[1], clamp((-(cam.pitch - this.prevAngles[1]) / dt) * k), 10, dt);
    }
    this.prevAngles = [cam.yaw, cam.pitch];
    this.vyOffset = smooth(this.vyOffset, Math.max(-0.02, Math.min(0.02, -player.velocity[1] * 0.004)), 12, dt);
    this.moving = player.onGround ? Math.min(1, moving / 4.2) : 0;
    this.phase = player.bobPhase;
    // muelle del retroceso (casi crítico): vuelve a 0 en ~0,15 s
    const k = 380, c = 2 * Math.sqrt(380) * 0.9;
    for (let i = 0; i < 4; i++) {
      this.kickVel[i] += (-k * this.kick[i] - c * this.kickVel[i]) * dt;
      this.kick[i] += this.kickVel[i] * dt;
    }
    this.reloadBump = smooth(this.reloadBump, 0, 9, dt);
  }

  fireKick(rng) {
    const f = 1 - 0.55 * this.ads;
    const v = [1.05, 2.7, rng.uniform(-1, 1) * 0.5, rng.uniform(-1, 1) * 1.0];
    for (let i = 0; i < 4; i++) this.kickVel[i] += v[i] * f;
  }

  magInserted() { this.reloadBump = 1; }

  fovScale() { return this.enabled ? 1 - (1 - ViewModel.ADS_FOV_SCALE) * this.ads : 1; }

  /** Transformación arma → cámara para el estado actual. */
  _offsetMatrix() {
    const a = this.ads, s = this.sprint, ph = this.phase;
    const amp = this.moving * (1 - 0.85 * a) * (1 + 0.6 * s);
    const r = this.reloadP > 0 ? Math.sin(Math.PI * Math.min(Math.max(this.reloadP, 0), 1)) ** 0.8 : 0;
    const pos = [0, 1, 2].map((i) => (1 - a) * this.hipPos[i] + a * [0, 0, -ViewModel.ADS_EYE_RELIEF][i]);
    pos[0] += Math.sin(ph) * 0.007 * amp + 0.03 * s - 0.035 * r;
    pos[1] += -Math.abs(Math.cos(ph)) * 0.006 * amp + Math.sin(this.time * 1.7) * 0.0012 * (1 - 0.7 * a)
      - 0.045 * s - 0.07 * r + 0.012 * this.reloadBump + this.vyOffset;
    pos[2] += 0.03 * s + 0.03 * r + this.kick[0];
    const yaw = (1 - a) * this.hipYaw + this.sway[0] + 28 * DEG * s - 12 * DEG * r + this.kick[2];
    const pitch = (1 - a) * this.hipPitch + a * this.adsPitch + this.sway[1] - 14 * DEG * s
      + Math.sin(ph) * 0.01 * amp + 14 * DEG * r + this.kick[1];
    const roll = -10 * DEG * s + this.sway[0] * 0.5 - 38 * DEG * r + this.kick[3];
    this._e.set(pitch, yaw, roll, 'YXZ');               // R = Ry · Rx · Rz
    return this.offset.makeRotationFromEuler(this._e).setPosition(pos[0], pos[1], pos[2]);
  }

  /**
   * El arma no recibe el mapa de sombras del mundo: un rayo hacia el sol decide si el jugador está
   * a la sombra y se atenúa el sol de la escena del arma de forma suave.
   */
  updateSunlight(dt, collision, eye) {
    if (!this.sun) return;
    const d = this.sunDir;
    const shaded = collision.raycast(eye, [d.x, d.y, d.z], 200) !== null;
    this.sunLit = smooth(this.sunLit, shaded ? 0.12 : 1, 6, dt);
    this.sun.intensity = this.sunIntensity * this.sunLit;
  }

  /** Coloca la cámara del viewmodel como la del mundo y el arma delante. */
  sync(worldCamera, aspect) {
    if (!this.enabled) return;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(worldCamera.position);
    this.camera.quaternion.copy(worldCamera.quaternion);
    this.camera.updateMatrixWorld();
    this.root.matrix.multiplyMatrices(this.camera.matrixWorld, this._offsetMatrix());
    this.root.updateMatrixWorld(true);
    if (this.sun) {
      this.sun.position.copy(this.camera.position).addScaledVector(this.sunDir, 50);
      this.sun.target.position.copy(this.camera.position);
      this.sun.target.updateMatrixWorld();
    }
  }

  muzzleWorld(out = new THREE.Vector3()) {
    return this.muzzle ? this.muzzle.getWorldPosition(out) : null;
  }
}
