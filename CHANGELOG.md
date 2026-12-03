# CHANGELOG

## [1.1.0] — 2026-12-02 — Repositorio web y rendimiento

### Estructura
- Proyecto web independiente: `index.html` en la raíz, `src/`, `assets/`, `lib/three`, `tests/`, `docs/`.
  La versión de escritorio en Python ya no está en este repositorio.
- Despliegue: Vercel sin configuración (Vite) y GitHub Pages con `.github/workflows/deploy.yml`.
- `jugar.bat` abre el juego sin npm (servidor de Python).

### Rendimiento
- Ciudad fusionada por material (`systems/StaticMerge.js`): 169 → 31 mallas por pasada. Las superficies del suelo
  ya no proyectan sombra.
- Botiquines, munición, baterías y radio también fusionados por material.
- Zombis fuera de la vista: ni se dibujan ni se animan. Solo proyectan sombra los que están a menos de 28 m.
- Farolas: grupo fijo de 4 luces colocadas en las más cercanas (antes, 9 luces en cada píxel).
- Linterna fuera de la escena cuando está apagada. Shaders de todas las combinaciones compilados al cargar.
- Resolución dinámica (opción en Configuración), con la resolución activa en el contador de FPS (F).
- Pointer Lock con `unadjustedMovement` (ratón sin aceleración del sistema).
- Calidad baja sin antialiasing.
- Escena de prueba con 22 zombis: de 533 a 169 llamadas de dibujo y de 13 a 7 luces por píxel.

## [1.0.0] — 2026-12-02 — Entrega final web
- Misión: 3 baterías → radio → defensa → extracción, con interacción (Raycaster + E) y baliza GLSL.
- Laboratorio Gráfico: Bresenham, DDA, punto medio, morphing y MVP.
- Menús con transiciones, HUD con objetivo y brújula, linterna, AnimationMixer, decals instanciados.
- Arquitectura modular (GameManager, InputManager, RenderManager, ResourceManager, ZombieManager…) y Vite.
- 21 pruebas de lógica y 20 casos en navegador.
