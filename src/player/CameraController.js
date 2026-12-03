// Cámara en primera persona (lógica): orientación yaw/pitch, balanceo al caminar y retroceso.
// yaw = 0 mira hacia -Z; yaw positivo gira a la derecha (hacia +X); pitch positivo mira arriba.

export const MAX_PITCH = (89 * Math.PI) / 180;

export class CameraController {
  constructor(fovDeg = 75) {
    this.position = [0, 0, 0];         // posición de los ojos (sin balanceo)
    this.yaw = 0;
    this.pitch = 0;
    this.baseFov = fovDeg;
    this.fov = fovDeg;
    this.bob = [0, 0, 0];              // desplazamiento por caminar (lo fija el jugador)
    this.recoilPitch = 0;              // retroceso al disparar (se recupera solo)
    this.recoilYaw = 0;
    this.recoilRecovery = 9;           // 1/s
  }

  rotate(dx, dy, sensDeg, invertY = false) {
    const s = (sensDeg * Math.PI) / 180;
    this.yaw += dx * s;
    this.pitch += (invertY ? dy : -dy) * s;
    this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch));
  }

  addRecoil(pitch, yaw = 0) {
    this.recoilPitch += pitch;
    this.recoilYaw += yaw;
  }

  update(dt) {
    const k = Math.exp(-this.recoilRecovery * dt);
    this.recoilPitch *= k;
    this.recoilYaw *= k;
  }

  /** Ángulos efectivos (con retroceso). */
  angles() {
    const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch + this.recoilPitch));
    return [this.yaw + this.recoilYaw, pitch];
  }

  forward() {
    const [yaw, pitch] = this.angles();
    const cp = Math.cos(pitch);
    return [Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  }

  forwardFlat() { return [Math.sin(this.yaw), 0, -Math.cos(this.yaw)]; }
  rightFlat() { return [Math.cos(this.yaw), 0, Math.sin(this.yaw)]; }

  get eye() {
    return [this.position[0] + this.bob[0], this.position[1] + this.bob[1], this.position[2] + this.bob[2]];
  }
}
