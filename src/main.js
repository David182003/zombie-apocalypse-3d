// Punto de entrada (inicialización del videojuego):
//   1. RenderManager crea el renderizador WebGL y ajusta el lienzo a la ventana.
//   2. ResourceManager carga en paralelo la ciudad, los modelos GLB y los sonidos, con progreso.
//   3. Se crean GameManager, LabScreen y UIManager y se conectan los menús.
//   4. Bucle principal con requestAnimationFrame y THREE.Timer (delta time limitado a 0,1 s).
//
// Parámetros de URL para pruebas y demostraciones:
//   ?test        inicia la partida sin menú ni captura del ratón y expone window.zag
//   &seed=N      semilla de la IA y de la colocación de objetos
//   &wave=N      empieza en la oleada N
//   &hold=S      segundos de espera del rescate (por defecto 90)
//   &quality=low|medium|high

import * as THREE from 'three';
import { AudioManager } from './core/AudioManager.js';
import { GameManager } from './core/GameManager.js';
import { InputManager } from './core/InputManager.js';
import { RenderManager } from './core/RenderManager.js';
import { AUDIO_URL, ResourceManager, WORLD_URL } from './core/ResourceManager.js';
import { LabScreen } from './ui/LabScreen.js';
import { UIManager } from './ui/UIManager.js';
import { World } from './world/World.js';
import { VARIANT_FILES } from './zombies/ZombieManager.js';

const params = new URLSearchParams(location.search);
const TEST = params.has('test');

async function main(ui) {
  const canvas = document.getElementById('game');
  const rm = new RenderManager(canvas, params.get('quality') || ui.settings.quality, { preserveDrawingBuffer: TEST });

  // ---- recursos: ciudad (55 %), modelos (35 %), sonidos (10 %)
  const res = new ResourceManager((p, label) => ui.progress(p, label));
  res.register('world', 55);
  res.register('models', 35);
  res.register('audio', 10);
  const scene = new THREE.Scene();
  const world = new World(scene, rm.quality);
  const audio = new AudioManager(AUDIO_URL);
  res.report('world', 0, 'Cargando la ciudad…');
  const [models] = await Promise.all([
    res.loadModels(),
    world.load(res.gltf, WORLD_URL, (f) => res.report('world', f)),
    audio.load((n, total) => res.report('audio', n / total)),
  ]);
  if (!world.collision) throw new Error('No se pudo cargar la ciudad');
  const zombies = VARIANT_FILES.filter((v) => models[v]).map((v) => ({ name: v, gltf: models[v] }));
  if (!zombies.length) throw new Error('No se pudo cargar ningún modelo de zombi');
  res.report('world', 1, 'Preparando shaders…');

  const input = new InputManager(canvas);
  const game = new GameManager({
    rm, world, input, audio, models, zombies,
    options: {
      seed: params.has('seed') ? Number(params.get('seed')) : undefined,
      startWave: Number(params.get('wave') || 1),
      holdTime: params.has('hold') ? Number(params.get('hold')) : undefined,
    },
  });
  game.settings.sensitivity = ui.settings.sensitivity;
  audio.setVolume(ui.settings.volume);
  rm.dynamicResolution = ui.settings.dynamicResolution;
  const lab = new LabScreen(document.getElementById('lab'), rm, models.zombie_doctor?.scene ?? zombies[0].gltf.scene);
  game.prewarm();                                // shaders listos antes de jugar

  // ---- acciones de los menús
  const play = (fresh) => {
    audio.resume();
    lab.leave();
    if (fresh) game.newGame();
    game.state = 'playing';
    ui.screen(null);
    if (!TEST) input.lock();
  };
  const pause = () => {
    if (game.state !== 'playing') return;
    game.state = 'paused';
    ui.screen('pause');
    input.unlock();
  };
  const toMenu = (reset = true) => {
    lab.leave();
    if (reset) game.newGame();
    game.state = 'menu';
    ui.showRecords(game.records);
    ui.screen('menu');
  };
  const openLab = () => {
    game.state = 'lab';
    game.hud.setVisible(false);                  // el HUD solo se actualiza dentro de game.frame()
    input.unlock();
    ui.screen('lab');
    lab.enter();
  };
  ui.bind({
    play, resume: () => play(false), toMenu, lab: openLab,
    settings: (s) => {
      game.settings.sensitivity = s.sensitivity;
      audio.setVolume(s.volume);
      rm.dynamicResolution = s.dynamicResolution;
      if (!s.dynamicResolution && rm.resScale !== 1) rm.setResolutionScale(1);
    },
  });
  input.onLockChange = (locked) => { if (!locked && !TEST) pause(); };
  canvas.addEventListener('click', () => { if (game.state === 'playing' && !input.locked && !TEST) input.lock(); });
  game.onGameOver = (victory) => {
    input.unlock();
    setTimeout(() => { if (game.state === 'over') ui.showEnd(game, victory); }, TEST ? 0 : 1800);
  };

  // ---- bucle principal
  const timer = new THREE.Timer();
  timer.connect(document);                       // ignora el tiempo con la pestaña en segundo plano
  const loop = (now) => {
    timer.update(now);
    const dt = TEST ? 1 / 60 : Math.min(0.1, timer.getDelta());
    if (game.state === 'playing' && input.wasPressed('pause')) pause();
    else if (game.state === 'paused' && input.wasPressed('pause')) play(false);
    if (game.state === 'over' && input.wasPressed('restart')) play(true);
    if (!TEST && game.state === 'playing') rm.adapt(timer.getDelta());
    if (game.state === 'lab') {
      lab.frame(dt);
      input.endFrame();
    } else {
      game.frame(dt);
    }
    requestAnimationFrame(loop);
  };

  if (TEST) {
    window.zag = { game, lab, ui, THREE, play, pause, toMenu, openLab };
    play(true);
  } else {
    toMenu(false);
  }
  requestAnimationFrame(loop);
}

const ui = new UIManager();
main(ui).catch((err) => ui.error(err));
