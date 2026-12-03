// HUD en HTML/CSS sobre el lienzo WebGL (composición de ART_DIRECTION §7.2):
//   arriba izquierda  salud, resistencia, puntos y botiquines
//   arriba derecha    objetivo de la misión (título naranja, texto, progreso)
//   arriba centro     brújula: flecha y distancia hasta el objetivo
//   centro            mira dinámica, marcador de impacto, aviso de interacción «[E] …»
//   abajo izquierda   oleada y zombis restantes · abajo derecha  munición, modo y linterna
// más rótulos de oleada, avisos, barra de curación y viñeta de daño. Solo se toca el DOM cuando un
// valor cambia (caché por clave).

const $ = (id) => document.getElementById(id);

export class HUD {
  constructor() {
    this.el = {};
    for (const id of ['hud', 'vignette', 'crosshair', 'hitmarker', 'hp-val', 'hp-bar', 'st-bar', 'score', 'kills',
      'med-val', 'medkits', 'wave-title', 'wave-sub', 'ammo-mag', 'ammo-res', 'ammo-mode', 'mag-bar', 'reload-hint',
      'banner', 'banner-title', 'banner-sub', 'notices', 'heal', 'heal-bar', 'fps', 'obj-title', 'obj-text', 'obj-steps',
      'compass', 'compass-arrow', 'compass-dist', 'interact', 'torch']) this.el[id] = $(id);
    this.cache = new Map();
    this.cross = ['t', 'b', 'l', 'r'].map((c) => this.el.crosshair.querySelector(`.${c}`));
  }

  _set(key, fn, value) {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    fn(value);
  }

  text(id, value) { this._set(`t:${id}`, (v) => { this.el[id].textContent = v; }, value); }
  html(id, value) { this._set(`h:${id}`, (v) => { this.el[id].innerHTML = v; }, value); }
  style(id, prop, value) { this._set(`s:${id}:${prop}`, (v) => { this.el[id].style[prop] = v; }, value); }
  show(id, on) { this._set(`v:${id}`, (v) => this.el[id].classList.toggle('hidden', !v), on); }

  setVisible(on) { this.show('hud', on); }

  update(g) {
    const p = g.player, w = g.combat.weapon, inv = g.inventory, wv = g.waves, m = g.mission;
    const over = g.state === 'over';
    // salud, resistencia, puntos y botiquines
    this.text('hp-val', String(Math.ceil(p.health)));
    this.style('hp-val', 'color', p.health < 25 ? '#c0392b' : '');
    this.style('hp-bar', 'width', `${p.health}%`);
    this.style('hp-bar', 'background', p.health < 25 ? '#c0392b' : '');
    this.style('st-bar', 'width', `${(p.stamina / p.maxStamina) * 100}%`);
    this.style('st-bar', 'opacity', p.exhausted ? '0.45' : '1');
    this.text('score', String(g.score.points));
    this.text('kills', String(g.score.kills));
    this.text('med-val', `${inv.medkits}/${inv.maxMedkits}`);
    this.style('medkits', 'opacity', inv.medkits ? '1' : '0.45');
    // munición y linterna
    this.text('ammo-mag', String(w.ammo));
    this.text('ammo-res', ` / ${w.reserve}`);
    this.text('ammo-mode', w.mode === 'auto' ? 'AUTO' : 'SEMI');
    this.style('mag-bar', 'width', `${(w.reloading ? w.reloadProgress : w.ammo / w.spec.magSize) * 100}%`);
    this.show('reload-hint', !w.reloading && w.ammo <= 8 && w.reserve > 0);
    this.style('ammo-mag', 'color', w.ammo === 0 ? '#c0392b' : '');
    this.text('torch', g.flashlightOn ? 'LINTERNA [L] ●' : 'LINTERNA [L] ○');
    // oleada
    const finite = Number.isFinite(wv.cfg.totalWaves);
    const of = finite ? `/${wv.cfg.totalWaves}` : '';
    if (wv.state === 'active') {
      this.text('wave-title', `OLEADA ${wv.wave}${of}`);
      this.text('wave-sub', `${wv.remaining(g.zombies.aliveCount)} zombis restantes`);
    } else if (wv.state === 'victory') {
      this.text('wave-title', `OLEADAS ${wv.cfg.totalWaves}${of}`);
      this.text('wave-sub', 'Todas superadas');
    } else {
      this.text('wave-title', `OLEADA ${wv.wave + 1}${of} EN ${wv.countdown} s`);
      this.text('wave-sub', 'Busca munición y botiquines');
    }
    let banner = false;
    if (!over && (wv.state === 'prepare' || wv.state === 'cleared')) {
      banner = wv.state === 'prepare' || wv.timer > wv.cfg.intermission - 4 || wv.countdown <= 5;
      this.text('banner-title', wv.state === 'prepare' ? 'PREPÁRATE' : `OLEADA ${wv.wave} SUPERADA`);
      this._set('bannerAccent', (v) => this.el['banner-title'].classList.toggle('accent', v), wv.state === 'cleared');
      this.text('banner-sub', `Siguiente oleada en ${wv.countdown} s`);
    }
    if (!over && g.banner) {                                   // rótulos de la misión
      banner = true;
      this.text('banner-title', g.banner.title);
      this._set('bannerAccent', (v) => this.el['banner-title'].classList.toggle('accent', v), true);
      this.text('banner-sub', g.banner.sub);
    }
    this.show('banner', banner);
    // objetivo y brújula
    const obj = m.objective();
    this.text('obj-title', obj.title);
    this.text('obj-text', obj.text);
    const stageIdx = ['batteries', 'radio', 'hold', 'extract', 'done'].indexOf(m.stage);
    this.html('obj-steps', ['Baterías', 'Radio', 'Resistir', 'Extracción'].map((s, i) =>
      `<span class="${i < stageIdx ? 'done' : i === stageIdx ? 'cur' : ''}">${s}</span>`).join(''));
    const tgt = m.target(p.position);
    this.show('compass', !!tgt && !over);
    if (tgt) {
      const dx = tgt[0] - p.position[0], dz = tgt[1] - p.position[2];
      const ang = Math.atan2(dx, -dz) - g.cam.yaw;                // 0 = de frente
      this.style('compass-arrow', 'transform', `rotate(${((ang * 180) / Math.PI).toFixed(0)}deg)`);
      this.text('compass-dist', `${Math.round(Math.hypot(dx, dz))} m`);
    }
    // interacción
    const prompt = !over && g.interactPrompt;
    this.show('interact', !!prompt);
    if (prompt) this.html('interact', prompt.usable ? `<b>[E]</b> ${prompt.text}` : prompt.text);
    // mira (se abre con la dispersión y desaparece al apuntar) y marcador de impacto
    const gap = Math.max(4, g.spreadPx);
    const ca = over ? 0 : Math.max(0, 1 - g.vm.ads * 2);
    this.style('crosshair', 'opacity', ca.toFixed(2));
    const offs = [`translateY(${-gap - 9}px)`, `translateY(${gap}px)`, `translateX(${-gap - 9}px)`, `translateX(${gap}px)`];
    this.cross.forEach((el, i) => this._set(`x${i}`, (v) => { el.style.transform = v; }, offs[i]));
    const hm = Math.max(g.combat.hitMarker / 0.18, g.combat.killMarker / 0.45);
    this.style('hitmarker', 'opacity', Math.min(1, hm).toFixed(2));
    this._set('kill', (v) => this.el.hitmarker.classList.toggle('kill', v), g.combat.killMarker > 0);
    // viñeta roja al recibir daño (permanente con poca salud)
    const vig = Math.max(p.hurtT < 0.6 ? 1 - p.hurtT / 0.6 : 0, p.alive && p.health < 25 ? 0.45 : 0, p.alive ? 0 : 0.6);
    this.style('vignette', 'opacity', vig.toFixed(2));
    // curación
    this.show('heal', inv.healing);
    if (inv.healing) this.style('heal-bar', 'width', `${inv.healProgress * 100}%`);
    // avisos
    const html = g.notices.map((n) => `<div style="opacity:${Math.min(1, (2.5 - n.age) / 0.5).toFixed(2)}">${n.text}</div>`).join('');
    this.html('notices', html);
    // FPS
    this.show('fps', g.showFps);
    if (g.showFps) this.text('fps', `${g.fps.toFixed(0)} FPS · resolución ${Math.round(g.rm.resScale * 100)} % · ${g.rm.stats.calls} llamadas · ${g.rm.stats.triangles} triángulos`);
  }
}
