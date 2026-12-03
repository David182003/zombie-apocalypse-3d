// Pantalla «Laboratorio gráfico»: demostraciones interactivas de los contenidos del curso.
//   - Rasterización: Bresenham y DDA para líneas, punto medio para círculos (lienzo 2D).
//   - Morphing: interpolación entre geometrías con morph targets (escena 3D).
//   - Transformaciones y MVP: matrices de modelo, vista y proyección y viewport (escena 3D).
// Las escenas 3D se dibujan con el mismo RenderManager que el juego mientras el laboratorio está abierto.

import * as THREE from 'three';
import { MorphingDemo } from '../graphics/MorphingDemo.js';
import { RasterizationDemo } from '../graphics/RasterizationDemo.js';
import { TransformDemo } from '../graphics/TransformDemo.js';

export class LabScreen {
  constructor(root, renderManager, zombieModel) {
    this.root = root;
    this.rm = renderManager;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x14161a);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    this.camera.position.set(0, 2.6, 6.5);
    this.camera.lookAt(0, 1.2, 0);
    renderManager.track(this.camera);
    this.scene.add(new THREE.HemisphereLight(0xb8c4d8, 0x2a2420, 1.2));
    const key = new THREE.DirectionalLight(0xffe2c0, 3.2);
    key.position.set(4, 8, 5);
    key.castShadow = renderManager.quality.shadows;
    key.shadow.mapSize.set(1024, 1024);
    this.scene.add(key);
    const grid = new THREE.GridHelper(12, 12, 0x555a63, 0x30343b);
    this.scene.add(grid);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.raster = new RasterizationDemo(root.querySelector('#lab-raster'));
    this.morph = new MorphingDemo(root.querySelector('#lab-morph'), this.scene);
    this.mvp = new TransformDemo(root.querySelector('#lab-mvp'), this.scene, zombieModel);
    this.tab = 'raster';
    for (const b of root.querySelectorAll('[data-tab]')) b.addEventListener('click', () => this.show(b.dataset.tab));
    window.addEventListener('resize', () => { if (this.open && this.tab === 'raster') this.raster.resize(); });
    this.open = false;
  }

  show(tab) {
    this.tab = tab;
    for (const b of this.root.querySelectorAll('[data-tab]')) b.classList.toggle('active', b.dataset.tab === tab);
    for (const p of this.root.querySelectorAll('.lab-panel')) p.classList.toggle('hidden', p.id !== `lab-${tab}`);
    this.root.classList.toggle('lab-3d', tab !== 'raster');
    this.morph.visible = tab === 'morph';
    this.mvp.visible = tab === 'mvp';
    if (tab === 'raster') requestAnimationFrame(() => this.raster.resize());
  }

  enter() {
    this.open = true;
    this.show(this.tab);
  }

  leave() { this.open = false; }

  /** Un fotograma del laboratorio (solo las pestañas 3D dibujan con WebGL). */
  frame(dt) {
    if (this.tab === 'raster') {
      this.rm.renderer.setClearColor(0x0d0f12, 1);
      this.rm.renderer.clear();
      return;
    }
    if (this.tab === 'morph') {
      this.camera.position.set(0, 2.4, 5.6);
      this.camera.lookAt(0, 1.5, 0);
      this.morph.update(dt);
    } else {
      this.mvp.apply(this.camera);
    }
    this.camera.updateMatrixWorld();
    this.rm.render(this.scene, this.camera);
    if (this.tab === 'mvp') this.mvp.report(this.camera, this.rm.width, this.rm.height, this.rm.renderer);
  }
}
