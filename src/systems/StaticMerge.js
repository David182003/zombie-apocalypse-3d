// Fusión de mallas estáticas por material (optimización de llamadas de dibujo).
//
// En WebGL cada malla visible es al menos una llamada de dibujo por pasada (color + sombras), y ese
// coste por llamada domina cuando las mallas tienen pocos triángulos. mergeByMaterial() junta todas
// las mallas de un modelo que comparten material en una sola BufferGeometry (con sus transformaciones
// ya aplicadas, relativas a la raíz), así que un objeto de 10 piezas pasa a 2–3 llamadas.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * @param {THREE.Object3D} root  modelo (no se modifica)
 * @param {object} opts  castShadow, receiveShadow, noShadow (Set de nombres de material que no proyectan)
 * @returns {THREE.Group}  grupo con una malla por material (los nombres de malla = nombre del material)
 */
export function mergeByMaterial(root, { castShadow = true, receiveShadow = true, noShadow = new Set() } = {}) {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  const m = new THREE.Matrix4();
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh) return;
    const g = o.geometry;
    // Solo se pueden fusionar geometrías con los mismos atributos e índice.
    const key = `${o.material.uuid}|${Object.keys(g.attributes).sort().join(',')}|${g.index ? 1 : 0}`;
    if (!groups.has(key)) groups.set(key, { material: o.material, geos: [] });
    groups.get(key).geos.push(g.clone().applyMatrix4(m.multiplyMatrices(toRoot, o.matrixWorld)));
  });
  const out = new THREE.Group();
  out.name = root.name;
  for (const { material, geos } of groups.values()) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    for (const geo of merged ? [merged] : geos) {         // si no se pueden fusionar, quedan separadas
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, material);
      mesh.name = material.name;
      mesh.castShadow = castShadow && !noShadow.has(material.name);
      mesh.receiveShadow = receiveShadow;
      out.add(mesh);
    }
  }
  return out;
}
