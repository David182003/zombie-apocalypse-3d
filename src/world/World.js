// Escenario: ciudad (world.glb), cielo, sol con sombras, luz ambiente, farolas, fuego y niebla.
//
// La ciudad (assets/world) la exportó tools/web/export_world.py de la versión de escritorio en Python,
// con su generador determinista; world.json trae las cajas de colisión, las luces y los parámetros de iluminación.
// Unidades de luz: el sombreado de escritorio expresa las luces como irradiancia/π, así que en
// Three.js (BRDF de Lambert = albedo/π) las intensidades se multiplican por π para el mismo aspecto.

import * as THREE from 'three';
import { skyFragment, skyVertex } from '../graphics/shaders/skyShader.js';
import { mergeByMaterial } from '../systems/StaticMerge.js';
import { CollisionSystem } from './CollisionSystem.js';

const HALF = 92;                       // límite jugable (±metros), igual que el escritorio
const RENDER_DISTANCE = 140;
// Superficies del suelo: reciben sombra pero no la proyectan (ahorra la pasada de sombras).
const GROUND = new Set(['asphalt', 'asphalt_lines', 'sidewalk', 'dirt']);
export const LAMP_SLOTS = 4;           // luces puntuales de farola activas a la vez

const linear = (rgb) => new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.LinearSRGBColorSpace);

/** Color normalizado e intensidad (componente máxima) de un color HDR. */
function split(rgb) {
  const m = Math.max(...rgb, 1e-6);
  return [linear(rgb.map((v) => v / m)), m];
}

function makeSky(info) {
  const uniforms = {
    uSunDir: { value: new THREE.Vector3(...info.sun.dir).normalize() },
    uSunColor: { value: new THREE.Vector3(...info.sun.color) },
    uFogColor: { value: new THREE.Vector3(...info.fog) },
    uZenith: { value: new THREE.Vector3(...info.zenith) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}

export class World {
  /**
   * @param {THREE.Scene} scene
   * @param {object} quality  {shadows: bool, shadowSize: number, anisotropy: number}
   */
  constructor(scene, quality) {
    this.scene = scene;
    this.quality = quality;
    this.half = HALF;
    this.smoke = [];
  }

  async load(gltfLoader, baseUrl, onProgress) {
    const info = await (await fetch(`${baseUrl}world.json`)).json();
    this.info = info;
    this.collision = new CollisionSystem(info.boxes, info.surfaces);
    this.spawn = info.spawn;
    this.spawnYaw = info.spawn_yaw;
    this.smoke = info.smoke;

    const gltf = await gltfLoader.loadAsync(`${baseUrl}world.glb`, (e) => {
      if (e.total) onProgress(e.loaded / e.total);
    });
    const root = gltf.scene;
    root.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      for (const t of [m.map, m.normalMap, m.roughnessMap, m.aoMap]) {
        if (t) t.anisotropy = this.quality.anisotropy;
      }
      if (m.name === 'lamp_bulb') m.emissiveIntensity = 6;  // bulbo de farola (HDR)
    });
    // Rendimiento: 169 mallas pequeñas (≈ 20 000 triángulos) → una por material (31 llamadas por pasada).
    const city = mergeByMaterial(root, { castShadow: this.quality.shadows, receiveShadow: this.quality.shadows, noShadow: GROUND });
    city.name = 'ciudad';
    city.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });   // la ciudad es estática
    this.scene.add(city);
    this._lights(info);
    this.scene.add(makeSky(info));
    this.scene.fog = new THREE.FogExp2(linear(info.fog), 2.2 / RENDER_DISTANCE);
    this.scene.background = linear(info.fog);
  }

  _lights(info) {
    const PI = Math.PI;
    const hemi = new THREE.HemisphereLight(linear(info.ambient.sky), linear(info.ambient.ground), PI);
    this.scene.add(hemi);

    const [sunColor, sunI] = split(info.sun.color);
    const sun = new THREE.DirectionalLight(sunColor, sunI * PI);
    this.sunDir = new THREE.Vector3(...info.sun.dir).normalize();
    sun.castShadow = this.quality.shadows;
    if (sun.castShadow) {
      const s = this.quality.shadowSize;
      sun.shadow.mapSize.set(s, s);
      const r = 45;
      Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 220 });
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.04;
    }
    this.scene.add(sun, sun.target);
    this.sun = sun;

    // Farolas: WebGL calcula TODAS las luces de la escena en cada píxel, así que en lugar de 9 luces
    // puntuales hay un grupo fijo de LAMP_SLOTS que se colocan en las farolas más cercanas al jugador
    // (el número de luces no cambia, así que los shaders no se recompilan).
    this.lamps = info.lights.map((l) => {
      const [c, i] = split(l.color);
      return { pos: l.pos, color: c, base: i * PI, radius: l.radius, fire: !!l.fire, d: 0 };
    });
    this.lampLights = [];
    for (let k = 0; k < Math.min(LAMP_SLOTS, this.lamps.length); k++) {
      const p = new THREE.PointLight(0xffffff, 0, 10, 2);
      this.scene.add(p);
      this.lampLights.push(p);
    }
  }

  /** Asigna las farolas más cercanas a los huecos de luz; las del borde se atenúan para no «saltar». */
  _updateLamps(t, focus) {
    const lamps = this.lamps;
    for (const l of lamps) l.d = Math.hypot(l.pos[0] - focus[0], l.pos[2] - focus[2]);
    const order = this._lampOrder || (this._lampOrder = lamps.map((_, i) => i));
    order.sort((a, b) => lamps[a].d - lamps[b].d);
    const n = this.lampLights.length;
    const edge = order.length > n ? lamps[order[n]].d : Infinity;   // distancia de la primera que no cabe
    const flicker = 0.75 + 0.25 * Math.sin(t * 13.1) * Math.sin(t * 7.3 + 1.2) + 0.1 * Math.sin(t * 31);
    for (let k = 0; k < n; k++) {
      const l = lamps[order[k]], light = this.lampLights[k];
      const fade = Math.min(1, Math.max(0, (edge - l.d) / 8));
      light.position.set(l.pos[0], l.pos[1], l.pos[2]);
      light.color.copy(l.color);
      light.distance = l.radius;
      light.intensity = l.base * fade * (l.fire ? flicker : 1);       // el barril encendido parpadea
    }
  }

  /** El volumen de sombras sigue al jugador (ajustado a texels para que no tiemble). */
  update(t, focus) {
    const sun = this.sun;
    if (sun.castShadow) {
      const texel = (2 * 45) / this.quality.shadowSize;
      const fx = Math.round(focus[0] / texel) * texel, fz = Math.round(focus[2] / texel) * texel;
      sun.target.position.set(fx, 0, fz);
      sun.position.set(fx + this.sunDir.x * 100, this.sunDir.y * 100, fz + this.sunDir.z * 100);
    } else {
      sun.position.copy(this.sunDir).multiplyScalar(100);
    }
    this._updateLamps(t, focus);
  }
}
