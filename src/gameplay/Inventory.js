// Inventario del jugador: botiquines y su uso.
//
// La munición de reserva vive en el arma (`Weapon.reserve`); el inventario guarda los consumibles.
// Usar un botiquín (tecla H) tarda HEAL_TIME segundos, durante los que no se puede disparar; cura de
// forma progresiva y se cancela si el jugador muere.

export class Inventory {
  static HEAL_TIME = 1.4;
  static HEAL_AMOUNT = 50;

  constructor(medkits = 1, maxMedkits = 3) {
    this.medkits = medkits;
    this.maxMedkits = maxMedkits;
    this.healingLeft = 0;
    this._pending = 0;
  }

  get healing() { return this.healingLeft > 0; }

  get healProgress() {
    return this.healing ? 1 - this.healingLeft / Inventory.HEAL_TIME : 0;
  }

  addMedkit(n = 1) {
    const take = Math.max(0, Math.min(n, this.maxMedkits - this.medkits));
    this.medkits += take;
    return take;
  }

  /** Empieza a curar si hay botiquín, falta salud y no se está curando ya. */
  useMedkit(player) {
    if (this.healing || this.medkits <= 0 || !player.alive || player.health >= player.maxHealth) return false;
    this.medkits -= 1;
    this.healingLeft = Inventory.HEAL_TIME;
    this._pending = Inventory.HEAL_AMOUNT;
    return true;
  }

  /** Aplica la curación progresiva. Devuelve true al terminar un botiquín. */
  update(dt, player) {
    if (!this.healing) return false;
    if (!player.alive) {
      this.healingLeft = this._pending = 0;
      return false;
    }
    const step = Math.min(dt, this.healingLeft);
    const amount = (Inventory.HEAL_AMOUNT * step) / Inventory.HEAL_TIME;
    player.heal(amount);
    this._pending -= amount;
    this.healingLeft -= step;
    if (this.healingLeft <= 1e-9) {
      if (this._pending > 1e-6) player.heal(this._pending);
      this.healingLeft = this._pending = 0;
      return true;
    }
    return false;
  }
}
