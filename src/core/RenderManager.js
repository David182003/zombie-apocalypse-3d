// Renderizador WebGL: creación, calidad, tamaño del lienzo (viewport) y dibujado en dos pasadas.
//
// Viewport: el lienzo ocupa la ventana (CSS 100vw × 100vh). Su búfer de dibujo mide
// ancho_css × pixelRatio por alto_css × pixelRatio; setSize(…, false) cambia solo el búfer y
// WebGL ajusta gl.viewport al mismo tamaño. Al cambiar la ventana se recalcula el búfer y la
// relación de aspecto de las cámaras (projectionMatrix). Una coordenada NDC (x, y) ∈ [−1, 1] pasa a
// píxel con  px = (x + 1)/2 · ancho,  py = (1 − y)/2 · alto.
//
// Resolución dinámica: si el promedio de un segundo baja de ~50 FPS se reduce la escala de
// resolución (hasta MIN_SCALE) y si sobra margen se sube de nuevo. La GPU dibuja menos píxeles y la
// imagen se estira al tamaño de la ventana: el juego se mantiene fluido en gráficas integradas.
//
// Pasadas: (1) mundo con la cámara del jugador; (2) se limpia SOLO la profundidad y se dibujan los
// brazos y el arma con su cámara de 54°, para que nunca atraviesen paredes.

import * as THREE from 'three';

export const QUALITY = {
  high: { name: 'high', shadows: true, shadowSize: 2048, anisotropy: 8, pixelRatio: 2, shadowType: THREE.PCFSoftShadowMap },
  medium: { name: 'medium', shadows: true, shadowSize: 1024, anisotropy: 4, pixelRatio: 1, shadowType: THREE.PCFShadowMap },
  low: { name: 'low', shadows: false, shadowSize: 512, anisotropy: 1, pixelRatio: 0.75, shadowType: THREE.PCFShadowMap },
};

/** Mapeo de tonos ACES (aproximación de Narkowicz), el mismo que usa la versión de escritorio. */
export function installToneMapping() {
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
    /vec3 CustomToneMapping\( vec3 color \) \{[^}]*\}/,
    `vec3 CustomToneMapping( vec3 color ) {
       color *= toneMappingExposure;
       const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
       return clamp((color * (a * color + b)) / (color * (c * color + d) + e), 0.0, 1.0);
     }`);
}

const MIN_SCALE = 0.6, SLOW = 1 / 50, FAST = 1 / 58;

export class RenderManager {
  constructor(canvas, qualityName = 'medium', { preserveDrawingBuffer = false } = {}) {
    this.canvas = canvas;
    this.quality = QUALITY[qualityName] || QUALITY.medium;
    installToneMapping();
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.quality.name !== 'low', powerPreference: 'high-performance', preserveDrawingBuffer });
    } catch {
      throw new Error('Este navegador o la tarjeta gráfica no permiten WebGL');
    }
    const r = this.renderer;
    r.autoClear = false;
    r.outputColorSpace = THREE.SRGBColorSpace;          // las texturas de color están en sRGB; se calcula en lineal
    r.toneMapping = THREE.CustomToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = this.quality.shadows;
    r.shadowMap.type = this.quality.shadowType;
    this.basePixelRatio = Math.min(window.devicePixelRatio || 1, this.quality.pixelRatio);
    this.resScale = 1;
    this.dynamicResolution = true;
    this._adapt = { t: 0, n: 0, cooldown: 0 };
    r.setPixelRatio(this.basePixelRatio);
    this.stats = { calls: 0, triangles: 0 };
    this.cameras = new Set();
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this.resize();
  }

  get width() { return this.canvas.clientWidth || window.innerWidth; }
  get height() { return this.canvas.clientHeight || window.innerHeight; }
  get aspect() { return this.width / this.height; }
  get pixelRatio() { return this.renderer.getPixelRatio(); }

  /** Registra cámaras cuya relación de aspecto debe seguir a la ventana. */
  track(camera) {
    this.cameras.add(camera);
    camera.aspect = this.aspect;
    camera.updateProjectionMatrix();
  }

  resize() {
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    for (const c of this.cameras) {
      c.aspect = this.aspect;
      c.updateProjectionMatrix();
    }
  }

  /** Resolución dinámica: llamar una vez por fotograma con el tiempo real transcurrido (s). */
  adapt(realDt) {
    if (!this.dynamicResolution || !(realDt > 0) || realDt > 0.25) return;   // pestaña oculta, pausas
    const a = this._adapt;
    a.t += realDt;
    a.n += 1;
    if (a.t < 1) return;
    const avg = a.t / a.n;
    a.t = 0;
    a.n = 0;
    if (a.cooldown > 0) { a.cooldown -= 1; return; }
    let s = this.resScale;
    if (avg > SLOW && s > MIN_SCALE) s = Math.max(MIN_SCALE, s - 0.1);
    else if (avg < FAST && s < 1) s = Math.min(1, s + 0.05);
    if (s !== this.resScale) this.setResolutionScale(s);
  }

  setResolutionScale(s) {
    this.resScale = s;
    this._adapt.cooldown = 2;                          // deja estabilizar 2 s antes del siguiente cambio
    this.renderer.setPixelRatio(this.basePixelRatio * s);
    this.resize();
  }

  /** Escala de píxeles para las partículas: alto_px / (2 · tan(fov/2)). */
  pixelScale(fovDeg) {
    return (this.height * this.pixelRatio) / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  /** Dibuja el mundo y, encima, la escena superpuesta (arma) con la profundidad limpia. */
  render(scene, camera, overlay = null, overlayCamera = null) {
    const r = this.renderer;
    r.clear();
    r.render(scene, camera);
    this.stats.calls = r.info.render.calls;
    this.stats.triangles = r.info.render.triangles;
    if (overlay) {
      r.clearDepth();
      r.render(overlay, overlayCamera);
      this.stats.calls += r.info.render.calls;
      this.stats.triangles += r.info.render.triangles;
    }
  }

  compile(scene, camera) {
    this.renderer.compile(scene, camera);
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
  }
}
