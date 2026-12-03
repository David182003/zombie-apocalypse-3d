// InputManager: entrada de teclado y ratón con Pointer Lock.
//
// Las teclas físicas (KeyboardEvent.code) se traducen a acciones del juego. `isDown(acción)` dice si
// está pulsada y `wasPressed(acción)` si se pulsó en este fotograma. El movimiento del ratón solo
// se acumula con el puntero capturado. `setVirtual` permite a las pruebas automáticas simular entrada.

export const BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  crouch: ['KeyC', 'ControlLeft'],
  reload: ['KeyR'],
  mode: ['KeyB'],
  medkit: ['KeyH'],
  interact: ['KeyE'],
  flashlight: ['KeyL'],
  pause: ['KeyP'],
  restart: ['Enter', 'NumpadEnter'],
  stats: ['KeyF'],
  fire: ['Mouse0'],
  aim: ['Mouse2'],
};

const CODE_TO_ACTION = new Map();
for (const [action, codes] of Object.entries(BINDINGS)) for (const c of codes) CODE_TO_ACTION.set(c, action);

export class InputManager {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressed = new Set();
    this.virtual = new Set();
    this.mouse = [0, 0];
    this.locked = false;
    this.onLockChange = null;

    window.addEventListener('keydown', (e) => {
      const a = CODE_TO_ACTION.get(e.code);
      if (!a) return;
      if (!e.repeat) this.pressed.add(a);
      this.down.add(a);
      if (a !== 'restart') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.down.delete(CODE_TO_ACTION.get(e.code)));
    window.addEventListener('blur', () => this.down.clear());
    canvas.addEventListener('mousedown', (e) => {
      const a = CODE_TO_ACTION.get(`Mouse${e.button}`);
      if (a && this.locked) { this.down.add(a); this.pressed.add(a); }
    });
    window.addEventListener('mouseup', (e) => this.down.delete(CODE_TO_ACTION.get(`Mouse${e.button}`)));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouse[0] += e.movementX;
      this.mouse[1] += e.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) { this.down.delete('fire'); this.down.delete('aim'); }
      if (this.onLockChange) this.onLockChange(this.locked);
    });
  }

  lock() {
    try {
      // unadjustedMovement: movimiento del ratón sin la aceleración del sistema (como en un juego nativo).
      const p = this.canvas.requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(() => { const q = this.canvas.requestPointerLock(); if (q && q.catch) q.catch(() => {}); });
    } catch { /* algunos navegadores no permiten capturar el puntero sin gesto del usuario */ }
  }

  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  isDown(action) { return this.down.has(action) || this.virtual.has(action); }
  wasPressed(action) { return this.pressed.has(action); }

  consumeMouse() {
    const d = [this.mouse[0], this.mouse[1]];
    this.mouse[0] = this.mouse[1] = 0;
    return d;
  }

  /** Simulación para pruebas: mantiene una acción pulsada y la marca como recién pulsada. */
  setVirtual(action, on) {
    if (on) {
      if (!this.virtual.has(action)) this.pressed.add(action);
      this.virtual.add(action);
    } else {
      this.virtual.delete(action);
    }
  }

  /** Llamar al final de cada fotograma. */
  endFrame() { this.pressed.clear(); }
}
