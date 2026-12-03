// Objetos recogibles (lógica): botiquines y cajas de munición.
//
// Se recogen al pasar a menos de RADIUS metros. La munición solo se recoge si la reserva no está
// llena; los botiquines, si queda hueco en el inventario. Los que sueltan los zombis caducan.

export const KINDS = ['medkit', 'ammo'];
export const AMMO_PER_BOX = 60;
export const RADIUS = 1.3;
export const DROP_TTL = 60;

export class PickupField {
  constructor(rng) {
    this.rng = rng;
    this.items = [];
    this._uid = 0;
  }

  add(kind, x, z, ttl = null, y = 0) {
    if (!KINDS.includes(kind)) throw new Error(`Tipo de objeto desconocido: ${kind}`);
    const it = { kind, pos: [x, y, z], ttl, age: 0, uid: ++this._uid };
    this.items.push(it);
    return it;
  }

  scatter(nav, nAmmo, nMedkit, near = null, rmin = 0, rmax = 1e9) {
    for (const [kind, n] of [['ammo', nAmmo], ['medkit', nMedkit]]) {
      for (let i = 0; i < n; i++) {
        const pt = nav.randomFreePoint(this.rng, near, rmin, rmax);
        if (pt) this.add(kind, pt[0] + this.rng.uniform(-0.6, 0.6), pt[1] + this.rng.uniform(-0.6, 0.6));
      }
    }
  }

  clear() { this.items = []; }

  count(kind) { return this.items.filter((it) => it.kind === kind).length; }

  /** Envejece los objetos y recoge los cercanos. Devuelve [{kind, amount}] recogidos. */
  update(dt, player, weapon, inventory) {
    const got = [];
    const pp = player.position;
    this.items = this.items.filter((it) => {
      it.age += dt;
      if (it.ttl !== null && it.age > it.ttl) return false;
      const near = player.alive && Math.hypot(it.pos[0] - pp[0], it.pos[2] - pp[2]) < RADIUS &&
        Math.abs(it.pos[1] - pp[1]) < 1.6;
      if (!near) return true;
      const amount = it.kind === 'ammo' ? weapon.addAmmo(AMMO_PER_BOX) : inventory.addMedkit(1);
      if (amount > 0) {
        got.push({ kind: it.kind, amount });
        return false;
      }
      return true;
    });
    return got;
  }
}
