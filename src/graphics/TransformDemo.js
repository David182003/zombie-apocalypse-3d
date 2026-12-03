// Laboratorio: transformaciones geométricas y el pipeline Modelo-Vista-Proyección (MVP).
//
// Un zombi (GLB) con controles de traslación, rotación y escala, y una cámara que orbita. Se
// muestran en vivo las matrices que usa Three.js y el recorrido de un punto local (la coronilla,
// (0, 1,75, 0) en coordenadas del modelo):
//   mundo  = M · p_local                  M = T · R · S   (object.matrixWorld)
//   vista  = V · mundo                    V = inversa de la matriz de la cámara (matrixWorldInverse)
//   recorte = P · vista                   P = perspectiva (fov, aspecto, near, far)
//   NDC    = recorte.xyz / recorte.w      división de perspectiva, cada eje en [−1, 1]
//   píxel  = ((x + 1)/2 · ancho, (1 − y)/2 · alto)     transformación de viewport
// Un marcador HTML se coloca en ese píxel calculado a mano: coincide con la cabeza dibujada por
// WebGL, lo que comprueba el cálculo. Los ejes del modelo (AxesHelper hijo) giran con él; la
// rejilla y los ejes del mundo no.

import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const fmt = (m) => {
  const e = m.elements;                                    // Three.js guarda por columnas
  const rows = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => e[c * 4 + r].toFixed(2).padStart(6)).join(' '));
  return rows.join('\n');
};

export class TransformDemo {
  constructor(root, scene, model) {
    this.root = root;
    this.group = new THREE.Group();
    if (model) {
      const z = cloneSkinned(model);
      z.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
      this.group.add(z);
    }
    const localAxes = new THREE.AxesHelper(0.9);
    localAxes.position.y = 0.02;
    this.group.add(localAxes);
    this.worldAxes = new THREE.AxesHelper(2.5);
    this.worldAxes.position.set(-3, 0.01, -3);
    scene.add(this.group, this.worldAxes);
    this.local = new THREE.Vector4(0, 1.75, 0, 1);
    this.ui = Object.fromEntries(['tx', 'tz', 'ry', 'sc', 'orbit'].map((k) => [k, root.querySelector(`[name=mvp-${k}]`)]));
    this.out = root.querySelector('.mvp-info');
    this.marker = root.querySelector('.mvp-marker');
  }

  set visible(v) {
    this.group.visible = v;
    this.worldAxes.visible = v;
    this.marker.style.display = v ? 'block' : 'none';
  }

  /** Aplica los controles al objeto y coloca la cámara en órbita. */
  apply(camera) {
    const v = (k) => Number(this.ui[k].value);
    this.group.position.set(v('tx'), 0, v('tz'));                         // traslación
    this.group.rotation.set(0, THREE.MathUtils.degToRad(v('ry')), 0);      // rotación
    this.group.scale.setScalar(v('sc'));                                   // escalado
    const a = THREE.MathUtils.degToRad(v('orbit'));
    camera.position.set(Math.sin(a) * 6.5, 2.6, Math.cos(a) * 6.5);
    camera.lookAt(0, 1.1, 0);
    camera.updateMatrixWorld();
    this.group.updateMatrixWorld(true);
  }

  /** Recorre el pipeline con el punto local y muestra las matrices. Devuelve el píxel calculado. */
  report(camera, width, height, renderer) {
    const M = this.group.matrixWorld, V = camera.matrixWorldInverse, P = camera.projectionMatrix;
    const world = this.local.clone().applyMatrix4(M);
    const view = world.clone().applyMatrix4(V);
    const clip = view.clone().applyMatrix4(P);
    const ndc = new THREE.Vector3(clip.x / clip.w, clip.y / clip.w, clip.z / clip.w);
    const px = [(ndc.x + 1) / 2 * width, (1 - ndc.y) / 2 * height];
    this.marker.style.transform = `translate(${px[0]}px, ${px[1]}px)`;
    const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
    const f = (a, n = 3) => a.map((x) => x.toFixed(n)).join(', ');
    this.out.textContent =
`Modelo M = T·R·S (matrixWorld)
${fmt(M)}

Vista V (matrixWorldInverse)
${fmt(V)}

Proyección P (fov ${camera.fov.toFixed(0)}°, aspecto ${camera.aspect.toFixed(3)}, near ${camera.near}, far ${camera.far})
${fmt(P)}

p_local  = (${f([this.local.x, this.local.y, this.local.z])}, 1)
mundo    = M·p        = (${f([world.x, world.y, world.z])})
vista    = V·M·p      = (${f([view.x, view.y, view.z])})
recorte  = P·V·M·p    = (${f([clip.x, clip.y, clip.z, clip.w])})
NDC      = xyz / w    = (${f([ndc.x, ndc.y, ndc.z])})
viewport = (${px[0].toFixed(1)}, ${px[1].toFixed(1)}) px de ${width} × ${height} CSS
búfer de dibujo = ${buf.x} × ${buf.y} px (pixelRatio ${renderer.getPixelRatio()})`;
    return { ndc, px };
  }
}
