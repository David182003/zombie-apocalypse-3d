# Créditos y licencias de modelos 3D de terceros

## weapons/rifle_m4.glb
"M4A1" de **TORI106** (https://sketchfab.com/TORI106)
Fuente: https://sketchfab.com/3d-models/m4a1-33107f38b23c45cc8103768c0e961cdf
Licencia: **Creative Commons Attribution 4.0 (CC BY 4.0)** — http://creativecommons.org/licenses/by/4.0/
Cambios: reorientado y escalado a metros, origen en el alza, texturas recomprimidas
(color en JPEG, ORM a 1024 px). Generado con `tools/assets/build_viewmodel.py`.

## characters/fp_arms_rifle.glb
Derivado del avatar **Male_Adult_11** de la *Microsoft Rocketbox Avatar Library*
Fuente: https://github.com/microsoft/Microsoft-Rocketbox (commit 0943055db6ec570bcef9f2c8b41c9e5467c808f9)
Licencia: **MIT** (texto completo en `Rocketbox-MIT-LICENSE.txt`).
Cambios: recorte de antebrazos y manos, pose por IK sobre el fusil, skinning horneado,
suciedad y desaturación leve en el albedo, ORM calculado desde el mapa specular.

## zombies/*.glb (6 variantes)
Derivados de la *Microsoft Rocketbox Avatar Library* (avatares Male_Adult_06, Delivery_Male_01,
Female_Adult_08, Medical_Male_01, Business_Male_01, Male_Adult_14), commit 0943055db6ec570bcef9f2c8b41c9e5467c808f9.
Licencia: **MIT** (texto completo en `Rocketbox-MIT-LICENSE.txt`).
Cambios: texturas de color "infectadas" (procedurales), texturas a 1024 px, conversión a glTF con piel,
escala en metros. Generados con `tools/assets/build_zombies.py`.
