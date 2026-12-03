// Controlador del jugador en primera persona: movimiento, carrera, salto, agacharse y colisiones.
//
// Salud: daño de los zombis y muerte. Resistencia: correr la gasta y saltar cuesta; a cero queda
// agotado (no puede correr) hasta recuperar el 35 %. `input` es cualquier objeto con
// `isDown(acción)` y `consumeMouse()` (ver core/input.js).

export class PlayerController {
  static RADIUS = 0.35;
  static HEIGHT_STAND = 1.8;
  static HEIGHT_CROUCH = 1.15;
  static EYE_STAND = 1.65;
  static EYE_CROUCH = 1.0;
  static WALK = 4.2;
  static SPRINT = 7.0;
  static CROUCH_SPEED = 2.0;
  static JUMP_SPEED = 6.2;
  static GRAVITY = 20;
  static ACCEL_GROUND = 45;
  static ACCEL_AIR = 9;
  static STAMINA_SPRINT = 20;          // por segundo corriendo
  static STAMINA_JUMP = 12;
  static STAMINA_REGEN = 16;           // por segundo, tras STAMINA_DELAY sin gastar
  static STAMINA_DELAY = 0.9;
  static EXHAUSTED_UNTIL = 35;

  constructor(collision, position) {
    this.world = collision;
    this.maxHealth = 100;
    this.maxStamina = 100;
    this.reset(position);
  }

  reset(position) {
    this.position = [...position];
    this.velocity = [0, 0, 0];
    this.onGround = false;
    this.crouching = false;
    this.sprinting = false;
    this.eyeHeight = PlayerController.EYE_STAND;
    this.bobPhase = 0;
    this.health = this.maxHealth;
    this.hurtT = 9;                     // segundos desde el último daño (viñeta roja)
    this.hurtFrom = [0, 0, 0];
    this.stamina = this.maxStamina;
    this.exhausted = false;
    this._rest = 0;                     // segundos desde el último gasto de resistencia
  }

  get alive() { return this.health > 0; }
  get height() { return this.crouching ? PlayerController.HEIGHT_CROUCH : PlayerController.HEIGHT_STAND; }

  heal(amount) {
    if (!this.alive) return 0;
    const before = this.health;
    this.health = Math.min(this.maxHealth, this.health + amount);
    return this.health - before;
  }

  takeDamage(amount, sourcePos = null) {
    if (!this.alive) return;
    this.health = Math.max(0, this.health - amount);
    this.hurtT = 0;
    if (sourcePos) this.hurtFrom = [...sourcePos];
  }

  _spend(amount) {
    this.stamina = Math.max(0, this.stamina - amount);
    this._rest = 0;
    if (this.stamina <= 0) this.exhausted = true;
  }

  _regen(dt) {
    this._rest += dt;
    if (this._rest >= PlayerController.STAMINA_DELAY) {
      this.stamina = Math.min(this.maxStamina, this.stamina + PlayerController.STAMINA_REGEN * dt);
    }
    if (this.exhausted && this.stamina >= PlayerController.EXHAUSTED_UNTIL) this.exhausted = false;
  }

  update(dt, input, camera, mouseSens = 0.1, invertY = false) {
    this.hurtT += dt;
    const alive = this.alive;
    const down = (a) => alive && input.isDown(a);

    // mirada
    const [dx, dy] = input.consumeMouse();
    if (alive) camera.rotate(dx, dy, mouseSens, invertY);

    // agacharse (no se puede levantar si hay techo encima)
    if (down('crouch')) this.crouching = true;
    else if (this.crouching && this.world.ceilingClear(this.position, PlayerController.RADIUS, PlayerController.HEIGHT_STAND)) {
      this.crouching = false;
    }

    // dirección deseada
    const f = camera.forwardFlat(), r = camera.rightFlat();
    let wx = 0, wz = 0;
    if (down('forward')) { wx += f[0]; wz += f[2]; }
    if (down('back')) { wx -= f[0]; wz -= f[2]; }
    if (down('right')) { wx += r[0]; wz += r[2]; }
    if (down('left')) { wx -= r[0]; wz -= r[2]; }
    const len = Math.hypot(wx, wz);
    const moving = len > 1e-6;
    if (moving) { wx /= len; wz /= len; }
    this.sprinting = down('sprint') && moving && !this.crouching && down('forward') && !this.exhausted;
    if (this.sprinting && this.onGround) this._spend(PlayerController.STAMINA_SPRINT * dt);
    else this._regen(dt);
    const speed = this.crouching ? PlayerController.CROUCH_SPEED : this.sprinting ? PlayerController.SPRINT : PlayerController.WALK;

    // aceleración suave en el plano horizontal
    let ddx = wx * speed - this.velocity[0], ddz = wz * speed - this.velocity[2];
    const step = (this.onGround ? PlayerController.ACCEL_GROUND : PlayerController.ACCEL_AIR) * dt;
    const dist = Math.hypot(ddx, ddz);
    if (dist > step) { ddx *= step / dist; ddz *= step / dist; }
    this.velocity[0] += ddx;
    this.velocity[2] += ddz;

    // salto (más bajo si está agotado) y gravedad
    if (this.onGround && down('jump') && !this.crouching) {
      this.velocity[1] = PlayerController.JUMP_SPEED * (this.exhausted ? 0.7 : 1);
      this._spend(PlayerController.STAMINA_JUMP);
    }
    this.velocity[1] -= PlayerController.GRAVITY * dt;
    this.onGround = this.world.moveBody(this.position, this.velocity, dt, PlayerController.RADIUS, this.height);

    // cámara: altura de ojos suavizada (muerto: cae al suelo) y balanceo al caminar
    const targetEye = !alive ? 0.35 : this.crouching ? PlayerController.EYE_CROUCH : PlayerController.EYE_STAND;
    this.eyeHeight += (targetEye - this.eyeHeight) * (1 - Math.exp(-14 * dt));
    const planar = Math.hypot(this.velocity[0], this.velocity[2]);
    if (this.onGround && planar > 0.3) {
      this.bobPhase += dt * planar * 1.9;
      const amp = Math.min(planar / PlayerController.SPRINT, 1);
      camera.bob = [Math.cos(this.bobPhase) * 0.025 * amp * r[0], Math.sin(this.bobPhase * 2) * 0.035 * amp,
        Math.cos(this.bobPhase) * 0.025 * amp * r[2]];
    } else {
      const k = Math.exp(-10 * dt);
      camera.bob = camera.bob.map((v) => v * k);
    }
    camera.position = [this.position[0], this.position[1] + this.eyeHeight, this.position[2]];
    camera.update(dt);
  }
}
