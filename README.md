# ZOMBIE APOCALYPSE 3D

Shooter en primera persona de supervivencia zombi que se juega en el navegador.
Three.js r187 sobre WebGL 2 · JavaScript (módulos ES) · Vite.

**Misión:** recupera las 3 baterías siguiendo la brújula, llévalas a la radio y pide rescate,
resiste 90 s a las oleadas y corre a la zona de extracción (la columna de luz del norte de la avenida).

## Ejecutar en local

Necesitas un navegador con WebGL 2 (Chrome, Edge o Firefox actualizados).

**Con Node.js 18 o superior:**
```
npm install
npm run dev
```
Se abre Suvestime la hability Michiwas in juego some pruebas de calidad.http://localhost:5173/.

> **Windows (PowerShell):** si aparece «la ejecución de scripts está deshabilitada», usa `npm.cmd install` y
> `npm.cmd run dev`, o ejecuta una vez `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

**Sin instalar nada (Python 3):** doble clic en `jugar.bat`, o `python -m http.server 8000` y abre
http://localhost:8000/. El juego carga Three.js desde `lib/three` con un importmap. No abras `index.html` con doble
clic: los modelos se cargan por HTTP.

## Publicar

| Destino | Pasos |
|---|---|
| **Vercel** | Sube el repositorio a GitHub → en vercel.com, *Add New → Project* → elige el repositorio → *Deploy*. Vercel detecta Vite: comando `npm run build`, carpeta `dist`. |
| **GitHub Pages** | En el repositorio: *Settings → Pages → Source: GitHub Actions*. Cada `push` a `main` ejecuta `.github/workflows/deploy.yml` (pruebas, compilación y publicación). |
| **Cualquier hosting estático** | `npm run build` y sube el contenido de `dist/`. |

## Controles
| Acción | Tecla |
|---|---|
| Moverse / correr / saltar / agacharse | W A S D / Shift / Espacio / C o Ctrl |
| Mirar / disparar / apuntar | Ratón / clic izquierdo / clic derecho |
| Interactuar (baterías, radio) | E |
| Recargar / modo de disparo / botiquín / linterna | R / B / H / L |
| Pausa / reiniciar / FPS | Esc o P / Enter / F |

## Estructura
```
index.html              página del juego (HUD y pantallas en HTML/CSS)
css/style.css
src/
  main.js               arranque, carga y bucle requestAnimationFrame
  core/                 GameManager, InputManager, AudioManager, RenderManager, ResourceManager
  player/               PlayerController, CameraController, ViewModel (brazos y arma)
  combat/               Weapon, CombatSystem
  zombies/              ZombieManager (IA), ZombieAnimator (esqueleto)
  world/                World (escena y luces), CollisionSystem, NavGrid
  gameplay/             MissionManager, MissionView, Inventory, Pickups, WaveDirector, Records
  systems/              AnimationManager (AnimationMixer), StaticMerge (fusión de mallas)
  graphics/             rasterización, morphing, MVP y shaders GLSL
  ui/                   UIManager, HUD, LabScreen (Laboratorio Gráfico)
  fx/                   Effects (decals instanciados, partículas, fogonazo)
assets/                 models/ (GLB), audio/ (WAV), world/ (ciudad: world.glb + world.json)
lib/three/              Three.js r187 (MIT), usado también por Vite
tests/                  logic.test.mjs (Node) y browser_test.py (Playwright)
docs/                   documento del curso, diagramas y evidencias
```

## Rendimiento
Medidas en una escena con 22 zombis (Chromium sin interfaz, WebGL por software):
- **Llamadas de dibujo:** de 533 a 169.
  - Ciudad fusionada por material: 169 → 31 mallas.
  - Objetos fusionados por material.
  - Zombis fuera de la vista descartados.
- **Luces calculadas por píxel:** de 13 a 7.
  - 4 farolas activas: las más cercanas al jugador.
  - Linterna y baliza fuera de la escena cuando están apagadas.
  - Los shaders se compilan al cargar, para que no haya tirones.
- **Resolución dinámica:** baja la resolución si caen los FPS. Se puede desactivar en Configuración.
- **Otros ajustes:** sombras solo para los zombis cercanos; ratón sin aceleración del sistema (Pointer Lock con `unadjustedMovement`); la GPU dedicada se pide con `powerPreference: high-performance`.
- **Pendiente:** medir los FPS con una tarjeta gráfica real (tecla F).

## Pruebas
```
npm test                                     # 21 pruebas de lógica (Node)
pip install playwright
python -m playwright install chromium
python tests/browser_test.py                 # 20 casos en un navegador real; capturas en docs/evidencias
```

## Licencias
Código y recursos propios del proyecto. Terceros: Three.js (MIT), modelos Microsoft Rocketbox (MIT) y fusil
«M4A1» de TORI106 (CC BY 4.0). Detalle en `ASSET_REGISTRY.md` y `assets/models/licenses/`.
