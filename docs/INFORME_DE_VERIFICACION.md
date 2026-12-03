# Informe de verificación — ZOMBIE APOCALYPSE 3D (v1.1)

Fecha: 2026-12-02. Solo se informa de lo que se ejecutó de verdad.
Entorno: servidor Linux en la nube **sin GPU**.
- WebGL 2 por software (SwiftShader).
- Node.js v22.23.5 y Vite 7.3.8.
- Chromium 158.0.8127.88 sin interfaz, controlado con Playwright.

## 1. Resumen
| Bloque | Resultado |
|---|---|
| Pruebas de lógica (`npm test`) | **21/21 pasan** |
| Casos en navegador (`python tests/browser_test.py`) | **20/20 pasan**, 0 errores de consola |
| `npm run build` | Pasa. Desde `dist/` la partida arranca sin errores de consola |
| `npm run dev` | Pasa. El juego carga en http://localhost:5173/ sin errores |
| Sin compilar (`python -m http.server`) | Pasa. Es el modo que usan las pruebas en navegador |
| Despliegue en Vercel / GitHub Pages | **Pendiente**: no se puede publicar desde este entorno |

## 2. Rendimiento (antes → después de la versión 1.1)
Escena de medida: 22 zombis alrededor del jugador, mirando hacia la avenida, 1280×720.

| Métrica | Antes | Después |
|---|---|---|
| Llamadas de dibujo (color + sombras + arma) | 533 | 169 |
| Llamadas sin zombis | 219 | 93 |
| Triángulos | 371 782 | 268 341 |
| Luces calculadas en cada píxel | 13 (9 farolas + linterna + 2 de la baliza + fogonazo, sol, ambiente) | 7 (4 farolas, fogonazo, sol, ambiente; linterna solo encendida) |
| Mallas de la ciudad | 169 | 31 |
| Coste de CPU de un fotograma (lógica + envío al render), medido con `performance.now` | 4,6–7,5 ms | 2,9–4,3 ms |

**Qué no se pudo medir:**
- **FPS con una GPU real.** Con WebGL por software el tiempo de dibujo no es representativo. Cuando varios zombis llenaban la pantalla a menos de 1 m, el dibujo por software llegó a 0,5–0,8 s por fotograma. No se pudo comprobar si esto ocurre con una GPU real; la resolución dinámica está pensada para estos picos.
- **Cómo medirlo:** en el juego, la tecla **F** muestra FPS, resolución activa, llamadas de dibujo y triángulos.

## 3. Pruebas de lógica (Node)
```
    ok 1 - raycast contra caja y suelo, y fallo
    ok 2 - el cuerpo choca con un muro, sube un bordillo y cae al suelo
    ok 3 - el campo de flujo rodea un muro hasta el objetivo
    ok 4 - punto libre al azar a la distancia pedida
    ok 5 - cadencia independiente de los FPS y recarga
    ok 6 - semiautomático: un disparo por pulsación; vacío: clic y recarga automática
    ok 7 - la dispersión crece con el fuego continuo y el cono respeta el ángulo
    ok 8 - caminar, correr y mirar
    ok 9 - resistencia: se agota corriendo, impide correr y se regenera tras un retardo
    ok 10 - daño, muerte y curación limitada
    ok 11 - el botiquín cura de forma progresiva y respeta los límites
    ok 12 - objetos: solo se recogen si caben y las caídas caducan
    ok 13 - partida completa de 3 oleadas hasta la victoria
    ok 14 - máximo de zombis simultáneos y dificultad creciente
    ok 15 - puntuación y precisión
    ok 16 - los récords se guardan y un registro dañado se aparta
    ok 17 - Bresenham y DDA: extremos, número de píxeles, continuidad y error ≤ 0,5 px en los 8 octantes
    ok 18 - Bresenham usa solo enteros y coincide con DDA salvo en empates
    ok 19 - Punto medio: 8 simetrías, continuidad y distancia al radio < 0,5 px
    ok 20 - misión: baterías → radio → resistir → extracción → victoria
    ok 21 - misión: colocación en celdas libres, baterías lejos de la salida
```

## 4. Casos en navegador
URL de prueba: `/?test&seed=11&hold=3`.
- `hold=3` hace que la defensa dure 3 s en lugar de 90.
- El modo `?test` desactiva la captura del ratón y expone `window.zag`.

```
    PASA  P-01  Inicio del juego: {"variants": 6, "pickups": 16, "mission": "battery,battery,battery,radio", "objective": "RECUPERA LAS BATERÍAS"}
    PASA  P-02  Moverse y correr (W, Shift): {"walk": 4.04, "run": 6.93, "stamina": 80}
    PASA  P-03  Disparo al torso y a la cabeza: {"torsoDamage": 34, "headKill": true, "points": 150}
    PASA  P-04  Recoger munición: {"reserve": 90, "notice": "+60 balas"}
    PASA  P-05  Usar botiquín (H): {"before": 40, "midway": 62}
    PASA  P-06  Ataque de un zombi: {"before": 90, "after": 74, "seconds": 0.5}
    PASA  P-07  Caso límite: cargador vacío: {"reloading": true, "ammo": 30, "boxesKept": true}
    PASA  P-08  Pausa (Esc / P): {"state": "paused"}
    PASA  P-09  Muerte y fin de partida: {"title": "HAS MUERTO", "games": 1}
    PASA  P-10  Reinicio de la partida: {"health": 100, "points": 0, "stage": "batteries"}
    PASA  P-11  Interactuar: recoger una batería (E): {"prompt": "Recoger batería", "collected": 1, "points": 250}
    PASA  P-12  Radio y defensa: {"afterBatteries": "radio", "prompt": "Pedir rescate por radio", "stage": "hold"}
    PASA  P-13  Extracción y victoria: {"stage": "extract", "beacon": 0.69, "points": 6250, "title": "HAS ESCAPADO"}
    PASA  P-14  Linterna (L): {"before": false, "on": true, "off": false}
    PASA  P-15  Laboratorio: rasterización: {"pixels": 23, "expected": 23, "lineError": 0.352, "circleError": 0.456, "circlePixels": 52, "differentFromDDA": 0}
    PASA  P-16  Laboratorio: morphing: {"cubeSphere025": [0.25, 0], "cubeSphere1": [1, 0], "sphereSpiky06": [0.4, 0.6]}
    PASA  P-17  Laboratorio: transformaciones y MVP: {"manual": [761.7, 219.2], "three": [761.7, 219.2], "errorPx": 0}
    PASA  P-18  Rendimiento de la lógica: {"zombies": 22, "msPerFrame": 0.58}
    PASA  P-19  Menú y transiciones: {"panels": {"panel-instr": true, "panel-config": true, "panel-credits": true}, "menuOcultoTras0_6s": true, "hudVisible": true, "fundidoEnCurso": true}
    PASA  P-20  Adaptación a resoluciones: {"1920x1080": {"canvas": [1920, 1080], "inside": true, "overlap": false}, "1280x720": {"canvas": [1280, 720], "inside": true, "overlap": false}, "1024x768": {"canvas": [1024, 768], "inside": true, "overlap": false}}
```
- Detalle en `docs/evidencias/results.json`.
- Hay una captura por caso.

## 5. Evidencias visuales (`docs/evidencias/`)
| Archivo | Qué muestra |
|---|---|
| 01_pantalla_inicio | Menú principal |
| 02_escenario_principal | Escenario, HUD, objetivo y brújula |
| 03_interaccion_enemigo | Un zombi ataca (viñeta roja) |
| 04_mecanica_interaccion | Batería resaltada con «[E] Recoger batería» |
| 05_hud_mision, 05b_hud_completo | HUD en la defensa y HUD completo |
| 06_victoria, 07_derrota | HAS ESCAPADO y HAS MUERTO |
| 08–10_lab_* | Laboratorio: rasterización, morphing y MVP |
| 11_menu_configuracion | Configuración, con la resolución dinámica |
| res_1920x1080, res_1280x720, res_1024x768 | Adaptación a distintas resoluciones |

## 6. Pendiente
- FPS reales con GPU (tecla F).
- Chrome, Edge y Firefox en Windows. Firefox no pudo instalarse en el entorno de prueba.
- Audio escuchado por una persona.
- Captura del ratón con un usuario real.
- Prueba con jugadores.
- Publicación en Vercel o GitHub Pages.
