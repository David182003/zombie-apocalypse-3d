// Objetos 3D de la misión y selección con el ratón (rayo desde el centro de la pantalla).
//
// - Baterías y radio: clones de los GLB propios. Al mirarlos a menos de INTERACT_RANGE metros se
//   resaltan (emisivo) y el HUD muestra «[E] …». La selección usa THREE.Raycaster.setFromCamera con
//   el punto (0, 0) en NDC = centro de la pantalla y se descarta si una pared está más cerca.
// - Zona de extracción: columna de luz y anillo con ShaderMaterial propio (beaconShader.js), bengala
//   roja (PointLight que parpadea) y foco del helicóptero (SpotLight que barre la zona). Las luces
//   existen desde el principio con intensidad 0 para no recompilar los shaders al activarlas.

import * as THREE from 'three';
import { beaconFragment, beaconVertex, ringFragment } from '../graphics/shaders/beaconShader.js';
import { AnimationManager } from '../systems/AnimationManager.js';

export const INTERACT_RANGE = 2.6;

/** Destello suave (sprite aditivo) que marca los objetos de la misión en las calles oscuras. */
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, 'rgba(255,220,140,0.9)');
  rg.addColorStop(0.35, 'rgba(255,170,60,0.35)');
  rg.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Clip de pulso de escala (VectorKeyframeTrack sobre '.scale'). */
function pulseClip(s0 = 0.7, s1 = 1.15, period = 1.6) {
  return new THREE.AnimationClip('pulso', period, [
    new THREE.VectorKeyframeTrack('.scale', [0, period / 2, period], [s0, s0, s0, s1, s1, s1, s0, s0, s0]),
  ]);
}

function cloneWithOwnMaterials(tpl) {
  const o = tpl.clone();
  o.traverse((c) => {
    if (c.isMesh) {
      c.material = c.material.clone();             // el resaltado no debe afectar a otras copias
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  return o;
}

export class MissionView {
  constructor(scene, templates, animations) {
    this.scene = scene;
    this.templates = templates;
    this.animations = animations;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = INTERACT_RANGE;
    this.items = [];                    // {kind, id, root, glow}
    this.hovered = null;
    this.glowMaterial = new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending,
      depthWrite: false, transparent: true, fog: false });
    this.pulse = pulseClip();
    this._buildExtraction();
  }

  _buildExtraction() {
    const uniforms = {
      uTime: { value: 0 }, uIntensity: { value: 0 }, uPulse: { value: 0 },
      uColor: { value: new THREE.Color(3.2, 0.35, 0.18) },
    };
    this.beaconUniforms = uniforms;
    const common = { uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false };
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.4, 45, 32, 1, true),
      new THREE.ShaderMaterial({ ...common, vertexShader: beaconVertex, fragmentShader: beaconFragment, side: THREE.DoubleSide }));
    this.beacon.position.y = 22.5;
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(9, 9),
      new THREE.ShaderMaterial({ ...common, vertexShader: beaconVertex, fragmentShader: ringFragment }));
    this.ring.rotation.x = -Math.PI / 2;            // del plano XY al suelo (XZ)
    this.ring.position.y = 0.05;
    this.flare = new THREE.PointLight(new THREE.Color(1, 0.18, 0.08), 0, 22, 2);
    this.flare.position.y = 0.6;
    this.spot = new THREE.SpotLight(new THREE.Color(0.9, 0.95, 1.0), 0, 70, 0.32, 0.55, 1.2);
    this.spot.position.set(0, 32, 0);
    this.extraction = new THREE.Group();
    this.extraction.add(this.beacon, this.ring, this.flare, this.spot, this.spot.target);
    this.extraction.visible = false;
    this.scene.add(this.extraction);
  }

  /** Coloca baterías, radio y zona de extracción según la disposición de la misión. */
  setLayout(layout) {
    this.clear();
    layout.batteries.forEach((p, id) => this._add('battery', id, p, Math.random() * Math.PI * 2));
    const radio = this._add('radio', 0, layout.radio, Math.random() * Math.PI * 2);
    const led = [];
    radio.traverse((c) => { if (c.isMesh && (c.material.name === 'radio_led' || c.name.includes('radio_led'))) led.push(c); });
    for (const m of led) this.animations.play(m, AnimationManager.blink(0.2, 5, 1.2));
    this.extraction.position.set(layout.extraction[0], 0, layout.extraction[1]);
    this.extraction.visible = true;
    this.setExtractionActive(false);
  }

  _add(kind, id, p, yaw) {
    const tpl = this.templates[kind];
    const root = tpl ? cloneWithOwnMaterials(tpl) : new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.2), new THREE.MeshStandardMaterial());
    root.position.set(p[0], 0, p[1]);
    root.rotation.y = yaw;
    root.userData.interact = { kind, id };
    const glow = new THREE.Sprite(this.glowMaterial);
    glow.position.set(p[0], kind === 'radio' ? 0.45 : 0.3, p[1]);
    glow.raycast = () => {};                          // el destello no se puede seleccionar
    this.group.add(root, glow);
    this.animations.play(glow, this.pulse, id * 0.5);
    this.items.push({ kind, id, root, glow });
    return root;
  }

  remove(kind, id) {
    const i = this.items.findIndex((it) => it.kind === kind && it.id === id);
    if (i < 0) return;
    this.animations.stop(this.items[i].glow);
    this.group.remove(this.items[i].root, this.items[i].glow);
    this.items.splice(i, 1);
    if (this.hovered && this.hovered.kind === kind && this.hovered.id === id) this.hovered = null;
  }

  clear() {
    for (const it of this.items) {
      it.root.traverse((c) => { if (c.isMesh) this.animations.stop(c); });
      this.animations.stop(it.glow);
      this.group.remove(it.root, it.glow);
    }
    this.items = [];
    this.hovered = null;
  }

  setExtractionActive(on) {
    this.active = on;
  }

  /**
   * Objeto interactivo bajo el centro de la pantalla, o null. `wallDistance` = distancia a la primera
   * pared en esa dirección (si la pared está más cerca, el objeto queda oculto).
   */
  pick(camera, wallDistance = Infinity) {
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    const hits = this.raycaster.intersectObjects(this.items.map((it) => it.root), true);
    let found = null;
    for (const h of hits) {
      if (h.distance > wallDistance + 0.05) break;
      let o = h.object;
      while (o && !o.userData.interact) o = o.parent;
      if (o) { found = { ...o.userData.interact, root: o, distance: h.distance }; break; }
    }
    this._highlight(found);
    this.hovered = found;
    return found;
  }

  _highlight(found) {
    const target = found ? found.root : null;
    if (this._lit === target) return;
    if (this._lit) this._lit.traverse((c) => { if (c.isMesh && c.material.emissive) c.material.emissive.setRGB(...(c.userData.baseEmissive || [0, 0, 0])); });
    this._lit = target;
    if (target) {
      target.traverse((c) => {
        if (!c.isMesh || !c.material.emissive) return;
        if (!c.userData.baseEmissive) c.userData.baseEmissive = c.material.emissive.toArray();
        c.material.emissive.setRGB(0.09, 0.06, 0.015);
      });
    }
  }

  update(dt, t) {
    const u = this.beaconUniforms;
    u.uTime.value = t;
    const target = this.active ? 1 : 0;
    u.uIntensity.value += (target - u.uIntensity.value) * Math.min(1, dt * 1.5);
    u.uPulse.value = Math.sin(t * 3);
    const on = u.uIntensity.value;
    this.flare.intensity = on * Math.PI * 14 * (0.75 + 0.25 * Math.sin(t * 17) * Math.sin(t * 6.1));
    this.spot.intensity = on * Math.PI * 900;
    this.spot.target.position.set(Math.cos(t * 0.6) * 3, 0, Math.sin(t * 0.6) * 3);   // el foco barre la zona
  }
}
