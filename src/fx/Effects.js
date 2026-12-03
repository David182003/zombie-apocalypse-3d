// Efectos de combate y ambiente.
//
// - Decals: agujeros de bala en un único THREE.InstancedMesh (pool circular de quads orientados a
//   la normal, desplazamiento de polígono para evitar z-fighting): una sola llamada de dibujo.
// - Particles: pool fijo de partículas (polvo, chispas, sangre, humo) dibujado con un único
//   THREE.Points y un shader de círculo suave con tamaño en metros.
// - MuzzleFlash: estrella aditiva en la boca del cañón (escena del viewmodel) y luz puntual breve.

import * as THREE from 'three';
import { particleFragment, particleVertex } from '../graphics/shaders/particleShader.js';

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Orificio oscuro con anillo de hormigón astillado más claro que la pared (se lee en sombra). */
function holeTexture() {
  return canvasTexture(128, (g, s) => {
    const c = s / 2;
    let rg = g.createRadialGradient(c, c, 0, c, c, c);
    rg.addColorStop(0, 'rgba(10,9,8,1)');
    rg.addColorStop(0.16, 'rgba(14,12,10,1)');
    rg.addColorStop(0.22, 'rgba(150,142,128,0.95)');
    rg.addColorStop(0.5, 'rgba(120,112,100,0.55)');
    rg.addColorStop(1, 'rgba(120,112,100,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(20,18,16,0.8)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 7; i++) {                      // grietas radiales finas
      const a = (i / 7) * Math.PI * 2 + Math.random() * 0.5;
      g.beginPath();
      g.moveTo(c + Math.cos(a) * 12, c + Math.sin(a) * 12);
      g.lineTo(c + Math.cos(a + 0.2) * (28 + Math.random() * 20), c + Math.sin(a + 0.2) * (28 + Math.random() * 20));
      g.stroke();
    }
    rg = g.createRadialGradient(c, c, 0, c, c, 14);
    rg.addColorStop(0, 'rgba(0,0,0,1)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, s, s);
  });
}

/** Estrella de fogonazo: núcleo brillante + rayos irregulares. */
function flashTexture() {
  return canvasTexture(128, (g, s) => {
    const c = s / 2;
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const len = c * (0.55 + Math.random() * 0.45);
      g.save();
      g.translate(c, c);
      g.rotate(a);
      const lg = g.createLinearGradient(0, 0, len, 0);
      lg.addColorStop(0, 'rgba(255,230,170,0.9)');
      lg.addColorStop(1, 'rgba(255,140,40,0)');
      g.fillStyle = lg;
      g.beginPath();
      g.moveTo(0, -5); g.lineTo(len, 0); g.lineTo(0, 5);
      g.fill();
      g.restore();
    }
    const rg = g.createRadialGradient(c, c, 0, c, c, c * 0.45);
    rg.addColorStop(0, 'rgba(255,250,230,1)');
    rg.addColorStop(1, 'rgba(255,160,60,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, s, s);
  });
}

/**
 * Agujeros de bala con InstancedMesh: los 64 agujeros comparten geometría y material y se dibujan
 * en UNA llamada. Cada instancia guarda su matriz de modelo (traslación al punto de impacto,
 * rotación para mirar a lo largo de la normal y escala aleatoria); el pool es circular.
 */
export class Decals {
  constructor(scene, max = 64) {
    const mat = new THREE.MeshStandardMaterial({
      map: holeTexture(), transparent: true, depthWrite: false, roughness: 0.9,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = 1;
    this.mesh.frustumCulled = false;
    this.max = max;
    this.mesh.count = 0;
    this.next = 0;
    scene.add(this.mesh);
    this._o = new THREE.Object3D();
    this._t = new THREE.Vector3();
  }

  add(point, normal) {
    const o = this._o;
    o.position.set(point[0] + normal[0] * 0.005, point[1] + normal[1] * 0.005, point[2] + normal[2] * 0.005);
    this._t.set(point[0] + normal[0], point[1] + normal[1], point[2] + normal[2]);
    o.rotation.set(0, 0, 0);
    o.lookAt(this._t);                                  // +Z local del plano = normal de la superficie
    o.rotateZ(Math.random() * Math.PI * 2);
    o.scale.setScalar(0.12 + Math.random() * 0.06);
    o.updateMatrix();
    this.mesh.setMatrixAt(this.next, o.matrix);
    this.next = (this.next + 1) % this.max;
    this.mesh.count = Math.min(this.max, this.mesh.count + 1);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.mesh.count = 0;
    this.next = 0;
  }
}

export class Particles {
  constructor(scene, max = 1500) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);              // rgb + alfa máxima
    this.size = new Float32Array(max * 2);             // tamaño inicial y final (m)
    this.life = new Float32Array(max);                 // segundos restantes (<= 0: libre)
    this.total = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.buoy = new Float32Array(max);                 // aceleración vertical
    this.next = 0;
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('color4', this.aCol);
    geo.setAttribute('psize', this.aSize);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 }, uLight: { value: new THREE.Color(0.6, 0.55, 0.5) } },
      transparent: true,
      depthWrite: false,
      vertexShader: particleVertex,
      fragmentShader: particleFragment,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  /** Emite `n` partículas en `p`. Opciones: vel, jitter, life [min,max], size [ini,fin], color, alpha, drag, buoyancy. */
  emit(n, p, o) {
    const [l0, l1] = o.life;
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.max;
      const j = o.jitter ?? 0;
      for (let a = 0; a < 3; a++) {
        this.pos[i * 3 + a] = p[a] + (o.spread ? (Math.random() - 0.5) * o.spread : 0);
        this.vel[i * 3 + a] = (o.vel ? o.vel[a] : 0) + (Math.random() * 2 - 1) * j;
      }
      this.col.set([...o.color, o.alpha ?? 1], i * 4);
      this.size[i * 2] = o.size[0];
      this.size[i * 2 + 1] = o.size[1];
      this.life[i] = this.total[i] = l0 + Math.random() * (l1 - l0);
      this.drag[i] = o.drag ?? 0;
      this.buoy[i] = o.buoyancy ?? 0;
    }
  }

  update(dt, pixelScale) {
    this.material.uniforms.uScale.value = pixelScale;
    const P = this.aPos.array, C = this.aCol.array, S = this.aSize.array;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { S[i] = 0; continue; }
      this.life[i] -= dt;
      const t = 1 - this.life[i] / this.total[i];           // 0 al nacer, 1 al morir
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= k; this.vel[i * 3 + 2] *= k;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k + this.buoy[i] * dt;
      for (let a = 0; a < 3; a++) {
        this.pos[i * 3 + a] += this.vel[i * 3 + a] * dt;
        P[i * 3 + a] = this.pos[i * 3 + a];
      }
      if (this.pos[i * 3 + 1] < 0.01 && this.buoy[i] < 0) { this.pos[i * 3 + 1] = 0.01; this.vel.fill(0, i * 3, i * 3 + 3); }
      C[i * 4] = this.col[i * 4]; C[i * 4 + 1] = this.col[i * 4 + 1]; C[i * 4 + 2] = this.col[i * 4 + 2];
      C[i * 4 + 3] = this.col[i * 4 + 3] * Math.min(1, (1 - t) * 3) * Math.min(1, t * 12 + 0.2);
      S[i] = this.size[i * 2] + (this.size[i * 2 + 1] - this.size[i * 2]) * t;
    }
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = true;
  }

  clear() { this.life.fill(0); }
}

export class MuzzleFlash {
  static TIME = 0.05;

  constructor(vmScene, worldScene, muzzle) {
    const mat = new THREE.SpriteMaterial({
      map: flashTexture(), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      transparent: true, toneMapped: false,
    });
    this.sprite = new THREE.Sprite(mat);
    this.sprite.visible = false;
    if (muzzle) muzzle.add(this.sprite);
    else vmScene.add(this.sprite);
    this.light = new THREE.PointLight(new THREE.Color(1, 0.67, 0.29), 0, 10, 2);
    worldScene.add(this.light);
    this.left = 0;
  }

  fire() {
    this.left = MuzzleFlash.TIME;
    this.sprite.material.rotation = Math.random() * Math.PI * 2;
    this.scale = 0.8 + Math.random() * 0.4;
  }

  /** Avanza el temporizador (lógica). */
  tick(dt) {
    this.left = Math.max(0, this.left - dt);
  }

  /** Coloca el sprite y la luz (dibujado). */
  update(muzzleWorld) {
    const k = this.left / MuzzleFlash.TIME;
    this.sprite.visible = k > 0;
    this.sprite.scale.setScalar(0.18 * (this.scale ?? 1) * (0.6 + 0.4 * k));
    this.light.intensity = k * 9 * Math.PI;
    if (muzzleWorld) this.light.position.copy(muzzleWorld);
  }
}
