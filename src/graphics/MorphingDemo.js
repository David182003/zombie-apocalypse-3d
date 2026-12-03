// Laboratorio: morphing entre geometrías con morph targets de Three.js.
//
// Base: cubo subdividido (24 × 24 por cara). Destino 1: esfera (cada vértice del cubo normalizado,
// la proyección «cubo → esfera»). Destino 2: «erizo» (esfera desplazada a lo largo de la normal con
// r' = r · (1 + 0,22 · |sin 5θ · sin 5φ|)). Todas comparten el mismo número y orden de vértices,
// condición necesaria para interpolar.
//
// Interpolación lineal por vértice (la evalúa el vertex shader de Three.js):
//   P = P_base + Σ wᵢ · (Pᵢ − P_base)
//   Cubo → esfera:   w = [t, 0]       ⇒  P = (1 − t)·P_cubo + t·P_esfera
//   Esfera → erizo:  w = [1 − t, t]   ⇒  P = (1 − t)·P_esfera + t·P_erizo
// Las normales se interpolan igual (morphAttributes.normal). Con «animar», t recorre [0, 1] y vuelve
// con suavizado t' = 3t² − 2t³.

import * as THREE from 'three';

function normalsFor(positions, index) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g.getAttribute('normal').array;
}

export class MorphingDemo {
  constructor(root, scene) {
    this.root = root;
    const geo = new THREE.BoxGeometry(2, 2, 2, 24, 24, 24);
    const base = geo.getAttribute('position').array;
    const n = base.length / 3;
    const sphere = new Float32Array(base.length), spiky = new Float32Array(base.length);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.fromArray(base, i * 3).normalize().multiplyScalar(1.35);
      sphere.set([v.x, v.y, v.z], i * 3);
      const th = Math.atan2(v.z, v.x), ph = Math.acos(v.y / 1.35);
      v.multiplyScalar(1 + 0.22 * Math.abs(Math.sin(5 * th) * Math.sin(5 * ph)));
      spiky.set([v.x, v.y, v.z], i * 3);
    }
    // las aristas del cubo tienen vértices duplicados por cara: las normales de la esfera y del
    // erizo se calculan sobre la posición (no por cara) para que la superficie se vea continua
    const sphereN = new Float32Array(sphere.length);
    for (let i = 0; i < n; i++) {
      v.fromArray(sphere, i * 3).normalize();
      sphereN.set([v.x, v.y, v.z], i * 3);
    }
    geo.morphAttributes.position = [new THREE.BufferAttribute(sphere, 3), new THREE.BufferAttribute(spiky, 3)];
    geo.morphAttributes.normal = [new THREE.BufferAttribute(sphereN, 3), new THREE.BufferAttribute(normalsFor(spiky, geo.index), 3)];
    this.vertexCount = n;
    this.material = new THREE.MeshStandardMaterial({ color: 0xb8a48c, roughness: 0.45, metalness: 0.15 });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = 1.6;
    this.mesh.castShadow = true;
    this.mesh.morphTargetInfluences = [0, 0];
    scene.add(this.mesh);
    this.t = 0;
    this.dir = 1;
    this.ui = {
      mode: root.querySelector('[name=morph-mode]'),
      t: root.querySelector('[name=morph-t]'),
      anim: root.querySelector('[name=morph-anim]'),
      wire: root.querySelector('[name=morph-wire]'),
      info: root.querySelector('.morph-info'),
    };
    this.ui.t.addEventListener('input', (e) => { this.t = Number(e.target.value); this.ui.anim.checked = false; });
    this.ui.wire.addEventListener('input', (e) => { this.material.wireframe = e.target.checked; });
  }

  set visible(v) { this.mesh.visible = v; }

  /** Pesos de los morph targets para el modo y el parámetro t actuales. */
  weights(t = this.t, mode = this.ui.mode.value) {
    return mode === 'cube-sphere' ? [t, 0] : [1 - t, t];
  }

  update(dt) {
    if (this.ui.anim.checked) {
      this.t += this.dir * dt * 0.4;
      if (this.t >= 1) { this.t = 1; this.dir = -1; }
      if (this.t <= 0) { this.t = 0; this.dir = 1; }
      this.ui.t.value = this.t;
    }
    const s = this.ui.anim.checked ? this.t * this.t * (3 - 2 * this.t) : this.t;
    const w = this.weights(s);
    this.mesh.morphTargetInfluences[0] = w[0];
    this.mesh.morphTargetInfluences[1] = w[1];
    this.mesh.rotation.y += dt * 0.35;
    const names = this.ui.mode.value === 'cube-sphere' ? ['P_cubo', 'P_esfera'] : ['P_esfera', 'P_erizo'];
    this.ui.info.innerHTML = `t = <b>${s.toFixed(3)}</b> · pesos = [${w.map((x) => x.toFixed(3)).join(', ')}]<br>
      P = (1 − t)·${names[0]} + t·${names[1]} · ${this.vertexCount} vértices interpolados en el vertex shader`;
  }
}
