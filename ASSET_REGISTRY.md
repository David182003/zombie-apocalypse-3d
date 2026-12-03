# ASSET_REGISTRY.md

Recursos del juego web, con su procedencia y licencia (revisadas el 2026-11-30).

## Modelos 3D (`assets/models/`)
| Archivo | Uso | Origen | Licencia |
|---|---|---|---|
| `weapons/rifle_m4.glb` | fusil en primera persona | "M4A1" de TORI106 ([Sketchfab](https://sketchfab.com/3d-models/m4a1-33107f38b23c45cc8103768c0e961cdf)) | **CC BY 4.0** (atribución en `licenses/CREDITS.md`). Modificado: orientación, escala, texturas |
| `characters/fp_arms_rifle.glb` | brazos en primera persona | Microsoft Rocketbox `Male_Adult_11` | **MIT** (`licenses/Rocketbox-MIT-LICENSE.txt`) |
| `zombies/*.glb` (6 variantes) | zombis | Microsoft Rocketbox (`Male_Adult_06`, `Delivery_Male_01`, `Female_Adult_08`, `Medical_Male_01`, `Business_Male_01`, `Male_Adult_14`) | **MIT**. Modificado: texturas infectadas, glTF con piel |
| `props/medkit.glb`, `props/ammo_box.glb` | objetos recogibles | generados por código | propios del proyecto |
| `props/battery.glb`, `props/radio.glb` | objetos de la misión | generados por código | propios del proyecto |

Los generadores de estos modelos (Python) forman parte de la versión de escritorio del proyecto, que se entrega aparte.

## Escenario (`assets/world/`)
| Archivo | Uso | Origen | Licencia |
|---|---|---|---|
| `world.glb`, `world.json` | ciudad, colisiones, luces | exportados del generador procedural de la versión de escritorio (geometría, coches, contenedores, barriles y texturas propios) | propios del proyecto |

## Audio (`assets/audio/`)
37 efectos `.wav` (disparos, recarga, impactos, zombis, oleadas, objetos, curación): síntesis procedural propia.

## Biblioteca
| Recurso | Uso | Licencia |
|---|---|---|
| `lib/three/` (Three.js r187: build, GLTFLoader, SkeletonUtils, BufferGeometryUtils) | motor de render | **MIT** (`lib/three/LICENSE`) |
| Vite (dependencia de desarrollo, no se distribuye) | servidor de desarrollo y compilación | **MIT** |

## Animaciones
- **Zombis:** animación procedural del esqueleto (`src/zombies/ZombieAnimator.js`).
- **Objetos:** clips con `AnimationClip` y `AnimationMixer` (`src/systems/AnimationManager.js`).
