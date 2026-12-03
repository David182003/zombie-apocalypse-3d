// Combate del jugador: convierte los eventos del arma en rayos, sonido y efectos.
//
// Por disparo: rayo desde el ojo con dispersión (cono) contra los zombis y el escenario. Si alcanza a
// un zombi, el cuerpo detiene la bala (daño por zona, sangre, marcador de impacto). Si no, el impacto
// en el escenario deja un agujero, partículas según la superficie (hormigón / metal) y sonido.
// Además: sonido del disparo y del casquillo, fogonazo con luz, retroceso de cámara y arma, y ruido
// que atrae a los zombis.

import { spreadDirection, Weapon } from './Weapon.js';

const RECOIL_PERMANENT = 0.35;        // fracción del retroceso vertical que no se recupera
const DEG = Math.PI / 180;

export class CombatSystem {
  constructor({ collision, audio, decals, particles, flash, rng }) {
    Object.assign(this, { collision, audio, decals, particles, flash, rng });
    this.weapon = new Weapon();
    this.shots = 0;
    this.targetHits = 0;
    this.hitMarker = 0;
    this.killMarker = 0;
    this.noise = [];                  // ruidos de este fotograma: [posición, radio]
    this.targetRaycast = null;        // (origen, dir, máx) -> {t, target, zone, point} | null
    this.onTargetHit = null;          // (objetivo, zona, punto, dir) -> true si muere
  }

  reset() {
    this.weapon = new Weapon();
    this.hitMarker = this.killMarker = 0;
    this.noise = [];
  }

  update(dt, { trigger, reload, mode }, cam, player, vm) {
    const w = this.weapon;
    if (mode) {
      w.toggleMode();
      this.audio.play('dry_fire', 0.35);
    }
    const canFire = vm.enabled ? vm.sprint < 0.35 : true;
    for (const ev of w.update(dt, trigger, reload, canFire)) {
      if (ev === 'shot') this._shoot(cam, player, vm);
      else if (ev === 'dry') this.audio.play('dry_fire', 0.8);
      else if (ev === 'mag_out' || ev === 'mag_in' || ev === 'bolt') {
        this.audio.play(ev, 0.85);
        if (ev === 'mag_in') vm.magInserted();
      }
    }
    vm.reloadP = w.reloadProgress;
    this.hitMarker = Math.max(0, this.hitMarker - dt);
    this.killMarker = Math.max(0, this.killMarker - dt);
  }

  /** Semiángulo actual de la dispersión en píxeles (para abrir la mira del HUD). */
  spreadPixels(vm, player, fovDeg, height) {
    const moving = Math.min(1, Math.hypot(player.velocity[0], player.velocity[2]) / 4.2);
    const a = this.weapon.spreadDeg(vm.ads, moving) * DEG;
    return (Math.tan(a) / Math.tan((fovDeg * DEG) / 2)) * (height / 2);
  }

  _shoot(cam, player, vm) {
    const s = this.weapon.spec;
    this.shots += 1;
    const moving = Math.min(1, Math.hypot(player.velocity[0], player.velocity[2]) / 4.2);
    const fwd = cam.forward();
    let right = [-fwd[2], 0, fwd[0]];
    const rl = Math.hypot(right[0], right[2]) || 1;
    right = [right[0] / rl, 0, right[2] / rl];
    const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
    const d = spreadDirection(fwd, right, up, this.weapon.spreadDeg(vm.ads, moving), this.rng.random(), this.rng.random());
    const eye = cam.eye;
    let hit = this.collision.raycast(eye, d, s.range);
    this.noise.push([eye, 55]);
    if (this.targetRaycast) {
      const th = this.targetRaycast(eye, d, hit ? hit.t : s.range);
      if (th) {
        this.targetHits += 1;
        const killed = this.onTargetHit ? this.onTargetHit(th.target, th.zone, th.point, d) : false;
        this.hitMarker = 0.18;
        if (killed) this.killMarker = 0.45;
        this.audio.playAt('flesh', th.point, 0.9);
        hit = null;                                         // el cuerpo detiene la bala
      }
    }
    if (hit) this._impact(hit, d);
    this.audio.play('rifle_shot', 0.95, 0.08);              // el arma está a la derecha
    this.audio.play('casing', 0.4, 0.35);
    const rp = this.rng.uniform(...s.recoilPitchDeg) * DEG * (1 - 0.45 * vm.ads);
    const ry = this.rng.uniform(-s.recoilYawDeg, s.recoilYawDeg) * DEG;
    cam.pitch = Math.min(cam.pitch + rp * RECOIL_PERMANENT, 89 * DEG);
    cam.addRecoil(rp * (1 - RECOIL_PERMANENT), ry);
    vm.fireKick(this.rng);
    this.flash.fire();
  }

  _impact(h, d) {
    this.decals.add(h.point, h.normal);
    const n = h.normal;
    const dn = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
    const out = [0, 1, 2].map((i) => 0.6 * n[i] + 0.4 * (d[i] - 2 * dn * n[i]));
    const p = [0, 1, 2].map((i) => h.point[i] + n[i] * 0.03);
    const pe = (k, o) => this.particles.emit(k, p, o);
    const surface = this.collision.surfaceOf(h.index);
    if (surface === 'metal') {
      pe(14, { vel: out.map((v) => v * 4.5), jitter: 2.5, life: [0.12, 0.35], size: [0.025, 0.01], color: [7, 4, 1.2], drag: 0.6, buoyancy: -9.8 });
      pe(3, { vel: n.map((v) => v * 0.6), jitter: 0.3, life: [0.4, 0.8], size: [0.06, 0.25], color: [0.35, 0.34, 0.33], alpha: 0.35, drag: 2, buoyancy: 0.3 });
    } else {
      pe(9, { vel: n.map((v) => v * 1.3), spread: 0.04, jitter: 0.7, life: [0.5, 1.2], size: [0.08, 0.55], color: [0.6, 0.55, 0.48], alpha: 0.55, drag: 2.6, buoyancy: 0.15 });
      pe(7, { vel: out.map((v) => v * 3), jitter: 1.8, life: [0.35, 0.8], size: [0.03, 0.025], color: [0.32, 0.29, 0.26], alpha: 0.95, drag: 0.3, buoyancy: -9.8 });
      pe(2, { vel: out.map((v) => v * 4), jitter: 2, life: [0.06, 0.15], size: [0.02, 0.01], color: [6, 3.2, 1], drag: 0.5, buoyancy: -9.8 });
    }
    this.audio.playAt(`impact_${surface}`, h.point, 0.75);
  }
}
