// GameManager: crea los sistemas del juego, controla los estados y avanza la partida.
//
// Estados:  menu → playing ⇄ paused → over (muerte o extracción) → playing (reinicio) | menu
//           menu ⇄ lab (laboratorio gráfico; lo dibuja LabScreen)
// Cada fotograma: update(dt) — entrada → jugador → arma → combate → interacción → curación →
// zombis → misión y oleadas → objetos y efectos — y después render() — cámara (matrices de vista y
// proyección), luces que siguen al jugador, y RenderManager: mundo + brazos/arma.

import * as THREE from 'three';
import { CombatSystem } from '../combat/CombatSystem.js';
import { Decals, MuzzleFlash, Particles } from '../fx/Effects.js';
import { Inventory } from '../gameplay/Inventory.js';
import { MissionManager, POINTS } from '../gameplay/MissionManager.js';
import { MissionView } from '../gameplay/MissionView.js';
import { PickupView } from '../gameplay/PickupView.js';
import { DROP_TTL, PickupField } from '../gameplay/Pickups.js';
import { Records } from '../gameplay/Records.js';
import { Score, WaveConfig, WaveDirector } from '../gameplay/WaveDirector.js';
import { CameraController } from '../player/CameraController.js';
import { PlayerController } from '../player/PlayerController.js';
import { ViewModel } from '../player/ViewModel.js';
import { AnimationManager } from '../systems/AnimationManager.js';
import { mergeByMaterial } from '../systems/StaticMerge.js';
import { HUD } from '../ui/HUD.js';
import { NavGrid } from '../world/NavGrid.js';
import { ZombieManager } from '../zombies/ZombieManager.js';
import { Rng } from './rng.js';

const DEG = Math.PI / 180;

export class GameManager {
  /**
   * @param {object} deps  {rm: RenderManager, world: World, input: InputManager, audio: AudioManager,
   *                        models: {nombre: gltf}, zombies: [{name, gltf}], options}
   */
  constructor({ rm, world, input, audio, models, zombies, options = {} }) {
    this.rm = rm;
    this.world = world;
    this.input = input;
    this.audio = audio;
    this.options = options;
    this.rng = new Rng(options.seed ?? Date.now());
    this.scene = world.scene;
    this.camera = new THREE.PerspectiveCamera(75, rm.aspect, 0.15, 400);
    this.camera.rotation.order = 'YXZ';
    rm.track(this.camera);
    this.cam = new CameraController(75);
    this.collision = world.collision;
    this.nav = new NavGrid(this.collision, world.half);
    this.player = new PlayerController(this.collision, world.spawn);
    this.hud = new HUD();
    this.records = new Records();
    this.waveCfg = new WaveConfig({ totalWaves: Infinity });   // las oleadas siguen hasta la extracción
    this.settings = { sensitivity: 0.1 };
    this.time = 0;
    this.showFps = false;
    this.fps = 60;
    this._fpsAcc = [0, 0];

    this.animations = new AnimationManager();
    this.vm = new ViewModel();
    this.vm.setLights(world);
    this.vm.attach(models.weapon, models.arms);
    this.decals = new Decals(this.scene);
    this.particles = new Particles(this.scene);
    this.flash = new MuzzleFlash(this.vm.scene, this.scene, this.vm.muzzle);
    this.combat = new CombatSystem({ collision: this.collision, audio, decals: this.decals, particles: this.particles,
      flash: this.flash, rng: this.rng });
    this.zombies = new ZombieManager({ scene: this.scene, collision: this.collision, nav: this.nav, audio,
      particles: this.particles, rng: this.rng });
    this.zombies.shadows = world.quality.shadows;
    this.zombies.setVariants(zombies);
    this.combat.targetRaycast = (o, d, max) => this.zombies.raycast(o, d, max);
    this.combat.onTargetHit = (z, zone, point, dir) => this.zombies.damage(z, this.combat.weapon.spec.damage, zone, point, dir);
    this.zombies.onDeath = (z, head) => this._onZombieDeath(z, head);
    this.zombies.onPlayerHit = () => {
      this.audio.play('player_hurt', 0.9);
      this.cam.addRecoil(this.rng.uniform(-3, 3) * DEG, this.rng.uniform(-4, 4) * DEG);
    };
    this.pickups = new PickupField(this.rng);
    // Los modelos de objetos se fusionan por material: menos llamadas de dibujo por cada copia.
    const merged = (k) => mergeByMaterial(models[k].scene);
    this.pickupView = new PickupView(this.scene, { medkit: merged('medkit'), ammo: merged('ammo') }, this.animations);
    this.missionView = new MissionView(this.scene, { battery: merged('battery'), radio: merged('radio') }, this.animations);

    // linterna: SpotLight que sigue a la cámara (siempre en la escena; intensidad 0 si está apagada)
    this.flashlight = new THREE.SpotLight(new THREE.Color(1, 0.93, 0.8), 0, 34, 0.42, 0.45, 1.6);
    this.flashlight.visible = false;
    this.scene.add(this.flashlight, this.flashlight.target);
    this.flashlightOn = false;

    this.newGame();
    this.state = 'menu';
  }

  // ---------------------------------------------------------------- partida
  newGame() {
    const w = this.world;
    this.score = new Score();
    this.inventory = new Inventory();
    this.notices = [];
    this.banner = null;
    this.newRecord = false;
    this.interactPrompt = null;
    this._saved = false;
    this._breathT = 0;
    this._smokeT = 0;
    this._ashT = 0;
    this.player.reset(w.spawn);
    this.cam.yaw = w.spawnYaw;
    this.cam.pitch = 0;
    this.cam.recoilPitch = this.cam.recoilYaw = 0;
    this.combat.reset();
    this.zombies.clear();
    this.decals.clear();
    this.particles.clear();
    this.pickups.clear();
    this.pickupView.clear();
    this.waves = new WaveDirector(this.waveCfg, this.rng);
    if (this.options.startWave > 1) this.waves.startAt(this.options.startWave, 3);
    const s = [w.spawn[0], w.spawn[2]];
    this.pickups.scatter(this.nav, 1, 1, s, 4, 10);            // dos cerca de la salida para aprender
    this.pickups.scatter(this.nav, 9, 5);
    this.layout = MissionManager.place(this.nav, this.rng, w.spawn);
    this.mission = new MissionManager(this.layout, { holdTime: this.options.holdTime ?? 90 });
    this.missionView.setLayout(this.layout);
    this.setBanner('RECUPERA LAS BATERÍAS', 'Sigue la brújula · [E] para recoger', 5);
    this.state = 'playing';
  }

  notice(text) {
    this.notices.unshift({ text, age: 0 });
    this.notices.length = Math.min(this.notices.length, 4);
  }

  setBanner(title, sub, seconds) {
    this.banner = { title, sub, t: seconds };
  }

  get gameOver() { return !this.player.alive || this.mission.done; }
  get victory() { return this.mission.done; }
  get reachedWave() { return Math.max(1, this.waves.wave); }

  _onZombieDeath(z, headshot) {
    this.score.onKill(headshot);
    if (!z.hunter) return;
    const { ammo, medkit } = this.waveCfg.dropChance();      // botín de los zombis de oleada
    const r = this.rng.random();
    if (r < medkit) this.pickups.add('medkit', z.pos[0], z.pos[2], DROP_TTL);
    else if (r < medkit + ammo) this.pickups.add('ammo', z.pos[0], z.pos[2], DROP_TTL);
  }

  _finish() {
    if (this._saved) return;
    this._saved = true;
    this.newRecord = this.records.submit(this.score, this.reachedWave, this.victory);
    this.state = 'over';
    if (this.onGameOver) this.onGameOver(this.victory);
  }

  // ---------------------------------------------------------------- lógica
  update(dt) {
    this.time += dt;
    const inp = this.input;
    const playing = this.state === 'playing';
    if (inp.wasPressed('stats')) this.showFps = !this.showFps;
    if (this.state !== 'playing' && this.state !== 'over') {
      this._idleCamera(dt);
      inp.consumeMouse();
      return;
    }
    const control = playing ? inp : { isDown: () => false, consumeMouse: () => inp.consumeMouse() };
    this.player.update(dt, control, this.cam, this.settings.sensitivity);
    const aiming = playing && (inp.isDown('aim') || this.options.forceAim);
    this.vm.update(dt, this.cam, this.player, aiming);
    if (playing && inp.wasPressed('flashlight')) {
      this.flashlightOn = !this.flashlightOn;
      this.audio.play('dry_fire', 0.25);
    }

    let trigger = playing && inp.isDown('fire');
    if (playing && inp.wasPressed('medkit')) {
      if (this.inventory.useMedkit(this.player)) this.audio.play('heal', 0.8);
      else if (this.inventory.medkits === 0) this.notice('No tienes botiquines');
    }
    if (this.inventory.healing) trigger = false;               // no se dispara mientras se cura
    const shots = this.combat.shots, hits = this.combat.targetHits;
    this.combat.update(dt, { trigger, reload: playing && inp.wasPressed('reload'), mode: playing && inp.wasPressed('mode') },
      this.cam, this.player, this.vm);
    this.flash.tick(dt);
    this.score.shots += this.combat.shots - shots;
    this.score.hits += this.combat.targetHits - hits;
    this._interaction(playing);
    if (this.inventory.update(dt, this.player)) this.notice('Salud restablecida');
    for (const [pos, radius] of this.combat.noise) this.zombies.hear(pos, radius);
    this.combat.noise = [];
    this.zombies.update(dt, this.player, this.cam);
    this._survival(dt);
    this._mission(dt);
    if (this.gameOver) this._finish();
    this.cam.fov = this.cam.baseFov * this.vm.fovScale();
    this.animations.update(dt);
    this.missionView.update(dt, this.time);
    this._effects(dt);
  }

  /** Objeto bajo la mira (rayo desde el centro de la pantalla) y uso con la tecla E. */
  _interaction(playing) {
    this.interactPrompt = null;
    if (!playing || !this.player.alive) { this.missionView.pick(this.camera, -1); return; }
    this._syncCamera();
    const wall = this.collision.raycast(this.cam.eye, this.cam.forward(), 3);
    const hit = this.missionView.pick(this.camera, wall ? wall.t : Infinity);
    if (!hit) return;
    const text = this.mission.prompt(hit.kind, hit.id);
    if (!text) return;
    const usable = (hit.kind === 'battery') || this.mission.stage === 'radio';
    this.interactPrompt = { text, usable };
    if (usable && this.input.wasPressed('interact') && this.mission.interact(hit.kind, hit.id) && hit.kind === 'battery') {
      this.missionView.remove('battery', hit.id);
    }
  }

  _mission(dt) {
    if (this.banner) {
      this.banner.t -= dt;
      if (this.banner.t <= 0) this.banner = null;
    }
    this.mission.update(dt, this.player.position, this.player.alive);
    for (const ev of this.mission.popEvents()) {
      if (ev[0] === 'battery') {
        this.score.points += POINTS.battery;
        this.audio.play('pickup_ammo', 0.9);
        this.notice(`Batería ${ev[1]}/3 · +${POINTS.battery}`);
        if (ev[1] === 3) this.setBanner('BATERÍAS COMPLETAS', 'Vuelve a la radio de campaña', 4);
      } else if (ev[0] === 'radio') {
        this.score.points += POINTS.radio;
        this.audio.play('wave_clear', 0.9);
        this.setBanner('RESCATE EN CAMINO', `Resiste ${Math.round(this.mission.holdTime)} s`, 4);
        if (this.waves.state === 'prepare' || this.waves.state === 'cleared') this.waves.timer = Math.min(this.waves.timer, 3);
      } else if (ev[0] === 'extract') {
        this.audio.play('wave_start', 0.8);
        this.missionView.setExtractionActive(true);
        this.setBanner('¡LLEGA EL HELICÓPTERO!', 'Corre a la baliza roja', 5);
      } else if (ev[0] === 'victory') {
        this.score.points += Score.VICTORY;
        this.audio.play('victory', 0.9);
      }
    }
  }

  _survival(dt) {
    if (!this.gameOver) this.score.time += dt;
    for (const n of this.notices) n.age += dt;
    this.notices = this.notices.filter((n) => n.age < 2.5);
    for (const { kind, amount } of this.pickups.update(dt, this.player, this.combat.weapon, this.inventory)) {
      if (kind === 'ammo') { this.audio.play('pickup_ammo', 0.8); this.notice(`+${amount} balas`); }
      else { this.audio.play('pickup_medkit', 0.8); this.notice('+1 botiquín'); }
    }
    this._breathT -= dt;                                       // respiración al agotarse
    if (this.player.exhausted && this.player.alive && this._breathT <= 0) {
      this.audio.play('breath', 0.6);
      this._breathT = 2;
    }
    if (!this.player.alive || this.mission.done) return;
    this.waves.update(dt, this.zombies, this.player.position);
    for (const ev of this.waves.popEvents()) {
      if (ev[0] === 'wave_start') this.audio.play('wave_start', 0.7);
      else if (ev[0] === 'wave_clear') {
        this.score.onWave(ev[1]);
        this.audio.play('wave_clear', 0.8);
        const p = this.player.position;                       // suministros cerca para la siguiente
        this.pickups.scatter(this.nav, 2, 1, [p[0], p[2]], 6, 18);
        this.notice('Suministros cerca');
      }
    }
  }

  _effects(dt) {
    this._smokeT -= dt;                                        // humo y brasas del barril encendido
    if (this._smokeT <= 0) {
      this._smokeT = 0.12;
      for (const s of this.world.smoke) {
        this.particles.emit(1, s, { vel: [0.2, 1.1, 0], jitter: 0.25, spread: 0.3, life: [3, 5], size: [0.4, 2.6], color: [0.22, 0.2, 0.19], alpha: 0.35, drag: 0.3, buoyancy: 0.15 });
        this.particles.emit(1, s, { vel: [0, 1.6, 0], jitter: 0.5, spread: 0.2, life: [0.6, 1.2], size: [0.05, 0.02], color: [4, 1.6, 0.4], alpha: 1, drag: 0.5, buoyancy: 0.6 });
      }
      if (this.mission.stage === 'extract') {                   // humo rojo de la bengala de extracción
        const e = this.layout.extraction;
        this.particles.emit(2, [e[0], 0.4, e[1]], { vel: [0.3, 1.8, 0.1], jitter: 0.4, spread: 0.4, life: [3, 5], size: [0.4, 3], color: [0.75, 0.12, 0.08], alpha: 0.4, drag: 0.4, buoyancy: 0.25 });
      }
    }
    this._ashT -= dt;                                          // ceniza que flota alrededor del jugador
    if (this._ashT <= 0) {
      this._ashT = 0.06;
      const p = this.player.position, r = this.rng;
      const a = r.uniform(0, Math.PI * 2), d = r.uniform(1, 14);
      this.particles.emit(1, [p[0] + Math.cos(a) * d, r.uniform(0.3, 6), p[2] + Math.sin(a) * d],
        { vel: [r.uniform(-0.3, 0.3), -0.25, r.uniform(-0.3, 0.3)], jitter: 0.1, life: [5, 8], size: [0.035, 0.03], color: [0.75, 0.72, 0.7], alpha: 0.55, drag: 0.05 });
    }
  }

  /** Cámara lenta alrededor de la avenida para el fondo del menú y la pausa. */
  _idleCamera(dt) {
    if (this.state === 'menu') {
      this.cam.yaw += dt * 0.05;
      this.cam.pitch = 0.04;
      this.cam.position = [this.world.spawn[0], 1.8, this.world.spawn[2]];
      this.cam.bob = [0, 0, 0];
    }
  }

  // ---------------------------------------------------------------- dibujado
  /**
   * Cámara de Three.js desde el controlador: posición = ojo; rotación con orden YXZ (yaw y luego
   * pitch). Three.js deriva de ahí la matriz de vista (matrixWorldInverse). El FOV cambia al apuntar
   * y entonces se recalcula la matriz de proyección.
   */
  _syncCamera() {
    const cam = this.camera, c = this.cam;
    const [yaw, pitch] = c.angles();
    const eye = c.eye;
    cam.position.set(eye[0], eye[1], eye[2]);
    cam.rotation.set(pitch, -yaw, 0, 'YXZ');
    if (cam.fov !== c.fov) { cam.fov = c.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    return eye;
  }

  /**
   * Compila de antemano los shaders de todas las combinaciones de luces (linterna y baliza encendidas o
   * apagadas) y de los zombis, para que no haya tirones la primera vez que aparecen en pantalla.
   */
  prewarm() {
    const extra = new THREE.Group();
    for (const v of this.zombies.variants) extra.add(v.gltf.scene);
    this.scene.add(extra);
    const ext = this.missionView.extraction, torch = this.flashlight;
    const was = [ext.visible, torch.visible];
    for (const [e, f] of [[false, false], [false, true], [true, false], [true, true]]) {
      ext.visible = e;
      torch.visible = f;
      this.rm.compile(this.scene, this.camera);
      if (this.vm.enabled) this.rm.compile(this.vm.scene, this.vm.camera);
    }
    [ext.visible, torch.visible] = was;
    this.scene.remove(extra);
  }

  render() {
    const rm = this.rm, cam = this.camera, c = this.cam, dt = this._dt ?? 0;
    const eye = this._syncCamera();
    this.audio.setListener(eye, c.forward());
    this.world.update(this.time, this.player.position);
    this.pickupView.sync(this.pickups, this.time, eye);
    const f = c.forward();                                     // linterna: un poco a la derecha y abajo del ojo
    const r = [-f[2], 0, f[0]];
    this.flashlight.position.set(eye[0] + r[0] * 0.25, eye[1] - 0.2, eye[2] + r[2] * 0.25);
    this.flashlight.target.position.set(eye[0] + f[0] * 10, eye[1] + f[1] * 10, eye[2] + f[2] * 10);
    this.flashlight.target.updateMatrixWorld();
    // Apagada se saca de la escena (visible = false): una luz con intensidad 0 también se calcula
    // en cada píxel. Los dos juegos de shaders se compilan al cargar (prewarm), sin tirones.
    this.flashlight.visible = this.flashlightOn && this.state !== 'menu';
    this.flashlight.intensity = Math.PI * 60;
    this.vm.updateSunlight(dt, this.collision, eye);
    this.vm.sync(cam, rm.aspect);
    this.flash.update(this.vm.muzzleWorld());
    this.particles.update(dt, rm.pixelScale(cam.fov));
    this.spreadPx = this.combat.spreadPixels(this.vm, this.player, cam.fov, rm.height);
    this.zombies.cull(cam, eye);
    const showArms = this.vm.enabled && this.state !== 'menu' && this.player.alive;
    rm.render(this.scene, cam, showArms ? this.vm.scene : null, this.vm.camera);
    this.hud.setVisible(this.state === 'playing' || this.state === 'over');
    if (this.state !== 'menu') this.hud.update(this);
  }

  /** Un fotograma completo (lógica + dibujado). Los FPS se miden con el reloj real. */
  frame(dt) {
    const now = performance.now();
    if (this._last !== undefined) {
      this._fpsAcc[0] += (now - this._last) / 1000;
      this._fpsAcc[1] += 1;
      if (this._fpsAcc[0] >= 0.5) {
        this.fps = this._fpsAcc[1] / this._fpsAcc[0];
        this._fpsAcc = [0, 0];
      }
    }
    this._last = now;
    this._dt = dt;
    this.update(dt);
    this.render();
    this.input.endFrame();
  }

  /** Avanza la simulación sin dibujar (pruebas automáticas). */
  advance(seconds, dt = 1 / 60) {
    for (let t = 0; t < seconds; t += dt) {
      this._dt = dt;
      this.update(dt);
      this.input.endFrame();
    }
  }
}
