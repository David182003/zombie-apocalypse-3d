"""Pruebas del juego web en un navegador real (Chrome/Chromium sin interfaz, con Playwright).

    pip install playwright
    python -m playwright install chromium          # o usa tu Chrome con --chrome RUTA
    python tests/browser_test.py [--chrome RUTA] [--shots CARPETA]

Levanta un servidor HTTP local, abre el juego con ?test (sin menú ni captura del ratón), ejecuta
cada caso de la matriz de pruebas, comprueba el resultado y guarda una captura por caso; después
prueba el menú real y tres resoluciones.
Termina con código 1 si algún caso falla.
"""
from __future__ import annotations

import argparse
import functools
import http.server
import json
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

AIM = """const aimAt = (g, x, y, z) => { const e = g.cam.eye; const dx = x - e[0], dy = y - e[1], dz = z - e[2];
  g.cam.yaw = Math.atan2(dx, -dz); g.cam.pitch = Math.atan2(dy, Math.hypot(dx, dz)); g.cam.recoilPitch = g.cam.recoilYaw = 0; };
const aimItem = (g, kind, id) => { const it = g.missionView.items.find((i) => i.kind === kind && i.id === id);
  const box = new window.zag.THREE.Box3().setFromObject(it.root), c = box.getCenter(new window.zag.THREE.Vector3());
  aimAt(g, c.x, box.min.y + Math.min(0.15, (box.max.y - box.min.y) / 2), c.z); };   // al cuerpo, no a la antena
// Se acerca al objeto probando 8 direcciones (algunas quedan dentro de un edificio) hasta ver el aviso.
const approach = (g, kind, id, p) => { for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4;
  g.zombies.clear(); g.player.position = [p[0] + Math.sin(a) * 1.4, 0, p[1] + Math.cos(a) * 1.4];
  g.advance(0.05); aimItem(g, kind, id); g.advance(1 / 60); if (g.interactPrompt) return g.interactPrompt.text; } return null; };
const pressE = (g) => { g.input.setVirtual('interact', true); g.advance(1 / 60); g.input.setVirtual('interact', false); };"""

CASES = [
    ("P-01", "Inicio del juego", "La ciudad, 6 zombis, el arma, 16 objetos, 3 baterías, la radio y el objetivo cargan sin errores", """
        async () => { const g = window.zag.game;
          const items = g.missionView.items.map((i) => i.kind).sort().join(',');
          return { ok: g.state === 'playing' && g.zombies.variants.length === 6 && g.pickups.items.length === 16 && g.vm.enabled &&
                     g.mission.stage === 'batteries' && items === 'battery,battery,battery,radio' &&
                     document.getElementById('obj-title').textContent.length > 0,
                   variants: g.zombies.variants.length, pickups: g.pickups.items.length, mission: items,
                   objective: document.getElementById('obj-title').textContent }; }"""),
    ("P-02", "Moverse y correr (W, Shift)", "Caminar ≈ 4 m/s; correr más rápido y gasta resistencia", """
        async () => { const g = window.zag.game; const z0 = g.player.position[2];
          g.input.setVirtual('forward', true); g.advance(1); const walk = z0 - g.player.position[2];
          g.input.setVirtual('sprint', true); const z1 = g.player.position[2]; g.advance(1);
          const run = z1 - g.player.position[2]; const st = g.player.stamina;
          g.input.setVirtual('forward', false); g.input.setVirtual('sprint', false); g.advance(0.3);
          return { ok: walk > 3 && walk < 4.5 && run > walk * 1.3 && st < 100,
                   walk: +walk.toFixed(2), run: +run.toFixed(2), stamina: Math.round(st) }; }"""),
    ("P-03", "Disparo al torso y a la cabeza", "Torso: −34 de salud y sigue vivo; cabeza: muere siempre", """
        async () => { const { game: g, THREE } = window.zag;
          g.player.position = [0, 0, 30]; g.waves.startAt(1, 0);
          let near = null;
          for (let t = 0; t < 60 && !near; t += 0.5) {
            g.advance(0.5); g.player.position[0] = 0; g.player.position[2] = 30;
            const e = g.cam.eye;
            for (const z of g.zombies.zombies) {
              if (z.state === 'dead') continue;
              const d = [z.pos[0] - e[0], z.pos[1] + 1.3 - e[1], z.pos[2] - e[2]], l = Math.hypot(...d);
              if (l < 9 && !g.collision.raycast(e, d.map((v) => v / l), l)) near = z;
            }
          }
          if (!near) return { ok: false, error: 'ningún zombi se acercó' };
          const rig = g.zombies.variants[near.vi].rig;
          const aim = (bone, dy = 0) => { g.scene.updateMatrixWorld(); const h = new THREE.Vector3().setFromMatrixPosition(near.bones[rig.index.get(bone)].matrixWorld);
            const e = g.cam.eye, dx = h.x - e[0], ddy = h.y + dy - e[1], dz = h.z - e[2];
            g.cam.yaw = Math.atan2(dx, -dz); g.cam.pitch = Math.atan2(ddy, Math.hypot(dx, dz)); g.cam.recoilPitch = g.cam.recoilYaw = 0; };
          const shoot = () => { g.input.setVirtual('fire', true); g.advance(1 / 60); g.input.setVirtual('fire', false); };
          g.combat.weapon.toggleMode(); g.options.forceAim = true; g.advance(0.4);   // apuntando (ADS): dispersión mínima
          const hp = near.health; aim('Bip01 Spine1'); shoot(); const torso = hp - near.health; const aliveAfter = near.state !== 'dead';
          g.advance(0.2); aim('Bip01 Head', 0.08); shoot(); const dead = near.state === 'dead';
          g.advance(0.8); aim('Bip01 Pelvis', -0.4); g.options.forceAim = false;
          return { ok: torso === 34 && aliveAfter && dead && g.score.kills === 1, torsoDamage: torso, headKill: dead, points: g.score.points }; }"""),
    ("P-04", "Recoger munición", "Al pasar por encima: +60 balas, la caja desaparece y aparece el aviso", """
        async () => { const { game: g, play } = window.zag; play(true);
          const box = g.pickups.items.find((it) => it.kind === 'ammo'); g.combat.weapon.reserve = 30;
          const n = g.pickups.count('ammo'); g.player.position = [box.pos[0], 0, box.pos[2] + 0.5]; g.cam.pitch = -0.2; g.advance(0.1);
          return { ok: g.combat.weapon.reserve === 90 && g.pickups.count('ammo') === n - 1 && g.notices[0]?.text === '+60 balas',
                   reserve: g.combat.weapon.reserve, notice: g.notices[0]?.text }; }"""),
    ("P-05", "Usar botiquín (H)", "Cura de forma progresiva (+50 en 1,4 s) y gasta un botiquín", """
        async () => { const g = window.zag.game; g.player.position = [0, 0, 40]; g.cam.yaw = 0; g.cam.pitch = 0;
          g.player.takeDamage(60); const hp = g.player.health, med = g.inventory.medkits;
          g.input.setVirtual('medkit', true); g.advance(1 / 60); g.input.setVirtual('medkit', false); g.advance(0.6);
          const mid = g.player.health;
          return { ok: med >= 1 && g.inventory.medkits === med - 1 && mid > hp && mid < hp + 50 && g.inventory.healing,
                   before: hp, midway: Math.round(mid) }; }"""),
    ("P-06", "Ataque de un zombi", "Un zombi a 1 m ataca y baja la salud; viñeta roja", """
        async () => { const g = window.zag.game; g.advance(1.2); const hp = g.player.health, p = g.player.position;
          const z = g.zombies.spawn(p[0], p[2] - 1.1, { yaw: Math.PI, vi: 0, state: 'chase' }); z.aware = true; z.seenT = 0;
          g.cam.yaw = 0; g.cam.pitch = -0.05; let t = 0;
          while (g.player.health === hp && t < 3) { g.advance(0.05); t += 0.05; }
          return { ok: g.player.health < hp, before: Math.round(hp), after: Math.round(g.player.health), seconds: +t.toFixed(2) }; }"""),
    ("P-07", "Caso límite: cargador vacío", "Clic seco y recarga automática; con la reserva llena no se recoge munición", """
        async () => { const g = window.zag.game; g.zombies.clear(); const w = g.combat.weapon;
          w.ammo = 0; w.reserve = w.spec.reserveMax; g.advance(0.1);
          g.input.setVirtual('fire', true); g.advance(1 / 60); g.input.setVirtual('fire', false);
          const reloading = w.reloading; g.advance(3); const afterReload = w.ammo;
          const box = g.pickups.items.find((it) => it.kind === 'ammo'); const n = g.pickups.count('ammo');
          g.player.position = [box.pos[0], 0, box.pos[2]]; w.reserve = w.spec.reserveMax; g.advance(0.1);
          return { ok: reloading && afterReload === 30 && g.pickups.count('ammo') === n, reloading, ammo: afterReload, boxesKept: g.pickups.count('ammo') === n }; }"""),
    ("P-08", "Pausa (Esc / P)", "La partida se detiene y aparece el menú de pausa", """
        async () => { const { game: g, pause } = window.zag; g.player.position = [0, 0, 40]; g.cam.yaw = 0; g.cam.pitch = 0;
          pause(); const t = g.score.time; g.advance(1);
          return { ok: g.state === 'paused' && g.score.time === t && !document.getElementById('pause').classList.contains('hidden'), state: g.state }; }"""),
    ("P-09", "Muerte y fin de partida", "Pantalla HAS MUERTO con estadísticas; récord guardado en localStorage", """
        async () => { const { game: g, play } = window.zag; play(false); g.player.takeDamage(999); g.advance(0.2);
          await new Promise((r) => setTimeout(r, 200));
          const rec = JSON.parse(localStorage.getItem('zombie-apocalypse-3d.records') || '{}');
          return { ok: g.state === 'over' && document.getElementById('end-title').textContent === 'HAS MUERTO' && rec.games >= 1,
                   title: document.getElementById('end-title').textContent, games: rec.games }; }"""),
    ("P-10", "Reinicio de la partida", "Jugar otra vez deja salud, puntos, munición y misión como al principio", """
        async () => { const { game: g, play } = window.zag; play(true);
          return { ok: g.state === 'playing' && g.player.health === 100 && g.score.points === 0 && g.combat.weapon.ammo === 30 &&
                     g.mission.stage === 'batteries' && g.mission.collected.size === 0 && g.missionView.items.length === 4,
                   health: g.player.health, points: g.score.points, stage: g.mission.stage }; }"""),
    ("P-11", "Interactuar: recoger una batería (E)", "Al mirarla a < 2,6 m aparece «[E] Recoger batería»; con E se recoge (+250) y desaparece", """
        async () => { const g = window.zag.game; """ + AIM + """
          g.zombies.clear(); const b = g.layout.batteries[0];
          const prompt = approach(g, 'battery', 0, b);
          pressE(g);
          return { ok: prompt === 'Recoger batería' && g.mission.collected.size === 1 && g.score.points === 250 && g.missionView.items.length === 3,
                   prompt, collected: g.mission.collected.size, points: g.score.points }; }"""),
    ("P-12", "Radio y defensa", "Con las 3 baterías la radio pide el rescate; empieza la cuenta atrás (hold = 3 s en la prueba)", """
        async () => { const g = window.zag.game; """ + AIM + """
          for (const id of [1, 2]) { g.mission.interact('battery', id); g.missionView.remove('battery', id); }
          g.advance(0.05); const afterBatteries = g.mission.stage;
          const r = g.layout.radio; const prompt = approach(g, 'radio', 0, r); pressE(g); g.zombies.clear(); g.advance(1);
          return { ok: afterBatteries === 'radio' && prompt === 'Pedir rescate por radio' && g.mission.stage === 'hold',
                   afterBatteries, prompt, stage: g.mission.stage }; }"""),
    ("P-13", "Extracción y victoria", "Al terminar la defensa se activa la baliza; en la zona: HAS ESCAPADO", """
        async () => { const g = window.zag.game; g.zombies.clear(); g.advance(2.5); g.zombies.clear();
          const stage = g.mission.stage, beacon = g.missionView.beaconUniforms.uIntensity.value;
          const e = g.layout.extraction; g.player.position = [e[0], 0, e[1] + 1.5]; g.advance(0.2);
          await new Promise((r) => setTimeout(r, 300));
          return { ok: stage === 'extract' && beacon > 0.5 && g.mission.done && g.state === 'over' &&
                     document.getElementById('end-title').textContent === 'HAS ESCAPADO',
                   stage, beacon: +beacon.toFixed(2), points: g.score.points, title: document.getElementById('end-title').textContent }; }"""),
    ("P-14", "Linterna (L)", "L enciende y apaga el SpotLight que sigue a la cámara (apagada sale de la escena)", """
        async () => { const { game: g, play } = window.zag; play(true); g.zombies.clear();
          const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const press = () => { g.input.setVirtual('flashlight', true); g.advance(1 / 60); g.input.setVirtual('flashlight', false); g.advance(1 / 60); };
          await frame(); const before = g.flashlight.visible;
          press(); await frame(); const on = g.flashlight.visible && g.flashlight.intensity > 0;
          press(); await frame(); const off = g.flashlight.visible;
          return { ok: !before && on && !off, before, on, off }; }"""),
    ("P-15", "Laboratorio: rasterización", "Bresenham: píxeles = max(|Δx|,|Δy|)+1, extremos incluidos, error ≤ 0,5 px; círculo de punto medio con error ≤ 0,5 px", """
        async () => { const { lab, openLab } = window.zag; openLab(); lab.show('raster'); await new Promise((r) => setTimeout(r, 300));
          const d = lab.raster; const res = d.compute(); const [x0, y0] = d.a, [x1, y1] = d.b; const pts = res.bres.points;
          const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) + 1;
          const ends = pts[0][0] === x0 && pts[0][1] === y0 && pts.at(-1)[0] === x1 && pts.at(-1)[1] === y1;
          return { ok: pts.length === n && ends && res.bresError <= 0.5 && res.circError <= 0.5 && res.circ.points.length > 0,
                   pixels: pts.length, expected: n, lineError: +res.bresError.toFixed(3), circleError: +res.circError.toFixed(3),
                   circlePixels: res.circ.points.length, differentFromDDA: res.differentPixels }; }"""),
    ("P-16", "Laboratorio: morphing", "Con t fijo, las influencias de los morph targets valen los pesos esperados en los dos modos", """
        async () => { const { lab } = window.zag; lab.show('morph'); const m = lab.morph; m.ui.anim.checked = false;
          const check = (mode, t) => { m.ui.mode.value = mode; m.t = t; m.update(0.016); return [...m.mesh.morphTargetInfluences].map((x) => +x.toFixed(3)); };
          const a = check('cube-sphere', 0.25), b = check('cube-sphere', 1), c = check('sphere-spiky', 0.6);
          await new Promise((r) => setTimeout(r, 300));
          return { ok: a[0] === 0.25 && a[1] === 0 && b[0] === 1 && c[0] === 0.4 && c[1] === 0.6, cubeSphere025: a, cubeSphere1: b, sphereSpiky06: c }; }"""),
    ("P-17", "Laboratorio: transformaciones y MVP", "El píxel calculado a mano (P·V·M + viewport) coincide con Vector3.project de Three.js (< 0,5 px)", """
        async () => { const { lab, THREE } = window.zag; lab.show('mvp'); const d = lab.mvp;
          d.ui.tx.value = 1.2; d.ui.ry.value = 40; d.ui.sc.value = 1.3; d.ui.orbit.value = -25;
          await new Promise((r) => setTimeout(r, 300));
          const cam = lab.camera; d.apply(cam); const w = innerWidth, h = innerHeight;
          const mine = d.report(cam, w, h, lab.rm.renderer).px;
          const v = new THREE.Vector3(d.local.x, d.local.y, d.local.z).applyMatrix4(d.group.matrixWorld).project(cam);
          const lib = [(v.x + 1) / 2 * w, (1 - v.y) / 2 * h]; const err = Math.hypot(mine[0] - lib[0], mine[1] - lib[1]);
          return { ok: err < 0.5, manual: mine.map((x) => +x.toFixed(1)), three: lib.map((x) => +x.toFixed(1)), errorPx: +err.toFixed(4) }; }"""),
    ("P-18", "Rendimiento de la lógica", "Con 22 zombis la lógica (IA, animación, física) cuesta < 4 ms por fotograma", """
        async () => { const { game: g, play } = window.zag; play(true); g.player.position = [0, 0, 30];
          g.player.maxHealth = g.player.health = 1e9; g.waves.startAt(7, 0);
          for (let i = 0; i < 40 && g.zombies.aliveCount < 22; i++) g.advance(0.5);
          const t0 = performance.now(); g.advance(5); const ms = (performance.now() - t0) / 300;
          g.player.maxHealth = 100; g.player.health = 100;
          return { ok: g.zombies.aliveCount >= 20 && ms < 4, zombies: g.zombies.aliveCount, msPerFrame: +ms.toFixed(2) }; }"""),
]


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve(root: Path) -> tuple[socketserver.TCPServer, int]:
    handler = functools.partial(_Quiet, directory=str(root))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, httpd.server_address[1]


# Capturas de evidencia con nombre (caso del que salen → archivo).
EVIDENCE = {
    "P-01": "02_escenario_principal.png", "P-06": "03_interaccion_enemigo.png",
    "P-12": "05_hud_mision.png", "P-13": "06_victoria.png", "P-09": "07_derrota.png",
    "P-15": "08_lab_rasterizacion.png", "P-16": "09_lab_morphing.png", "P-17": "10_lab_mvp.png",
}
# Antes de P-11 se mira la batería sin pulsar E, para fotografiar el aviso de interacción.
PREVIEW = {"P-11": ("04_mecanica_interaccion.png", """async () => { const g = window.zag.game; """ + AIM + """
    approach(g, 'battery', 0, g.layout.batteries[0]); }""")}
RESOLUTIONS = [(1920, 1080), (1280, 720), (1024, 768)]


def menu_case(page, base, shots):
    """P-19: menú principal, paneles y transición animada al empezar la partida (sin modo ?test)."""
    page.goto(f"{base}/")
    page.wait_for_selector("#menu:not(.hidden)", timeout=180000)
    page.wait_for_timeout(1500)
    page.screenshot(path=str(shots / "01_pantalla_inicio.png"))
    seen = {}
    for panel in ("panel-instr", "panel-config", "panel-credits"):
        page.click(f"[data-panel={panel}]")
        page.wait_for_timeout(300)
        seen[panel] = page.is_visible(f"#{panel}")
        if panel == "panel-config":
            page.screenshot(path=str(shots / "11_menu_configuracion.png"))
        page.click(f"#{panel} .back")
        page.wait_for_timeout(200)
    page.click("#btn-play")
    mid = page.evaluate("document.getElementById('menu').classList.contains('visible')")
    page.wait_for_timeout(600)
    hidden = page.evaluate("document.getElementById('menu').classList.contains('hidden')")
    hud = page.evaluate("!document.getElementById('hud').classList.contains('hidden')")
    ok = all(seen.values()) and hidden and hud
    return ok, {"panels": seen, "menuOcultoTras0_6s": hidden, "hudVisible": hud, "fundidoEnCurso": not mid}


def resolution_cases(browser, base, shots, seed):
    """P-20: el lienzo y el HUD se adaptan a varias resoluciones."""
    out, ok = {}, True
    for w, h in RESOLUTIONS:
        page = browser.new_page(viewport={"width": w, "height": h})
        page.goto(f"{base}/?test&seed={seed}")
        page.wait_for_function("window.zag", timeout=180000)
        page.wait_for_timeout(1200)
        r = page.evaluate("""() => { const c = document.querySelector('canvas'); const ids = ['objective', 'compass', 'crosshair'];
            const inside = ids.every((id) => { const b = document.getElementById(id).getBoundingClientRect();
              return b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight; });
            const hp = document.getElementById('hp-bar').getBoundingClientRect();
            const ammo = document.getElementById('ammo').getBoundingClientRect();
            return { canvas: [c.clientWidth, c.clientHeight], inside, overlap: !(hp.right < ammo.left || ammo.right < hp.left || hp.bottom < ammo.top || ammo.bottom < hp.top) }; }""")
        page.screenshot(path=str(shots / f"res_{w}x{h}.png"))
        page.close()
        good = r["canvas"] == [w, h] and r["inside"] and not r["overlap"]
        ok &= good
        out[f"{w}x{h}"] = r
    return ok, out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--chrome", help="ruta de Chrome/Chromium (por defecto, el de Playwright)")
    ap.add_argument("--shots", default=str(ROOT / "docs" / "evidencias"))
    ap.add_argument("--seed", type=int, default=11)
    args = ap.parse_args()
    shots = Path(args.shots)
    shots.mkdir(parents=True, exist_ok=True)
    httpd, port = serve(ROOT)
    base = f"http://127.0.0.1:{port}"
    results, errors = [], []

    def record(cid, name, expected, ok, res):
        results.append((cid, name, expected, ok, res))
        print(f"{'PASA' if ok else 'FALLA'}  {cid}  {name}: {json.dumps(res, ensure_ascii=False)}", flush=True)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, executable_path=args.chrome)
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        # hold=3: la defensa dura 3 s en lugar de 90 para poder probar la misión completa.
        page.goto(f"{base}/?test&seed={args.seed}&hold=3")
        page.wait_for_function("window.zag", timeout=180000)
        page.wait_for_timeout(1500)
        for cid, name, expected, code in CASES:
            if cid in PREVIEW:
                shot, prev = PREVIEW[cid]
                page.evaluate(prev)
                page.wait_for_timeout(300)
                page.screenshot(path=str(shots / shot))
            try:
                res = page.evaluate(code)
            except Exception as exc:  # noqa: BLE001
                res = {"ok": False, "error": str(exc)}
            page.wait_for_timeout(500)
            page.screenshot(path=str(shots / f"{cid}.png"))
            if cid in EVIDENCE:
                page.screenshot(path=str(shots / EVIDENCE[cid]))
            record(cid, name, expected, bool(res.pop("ok", False)), res)
        try:
            ok, res = menu_case(page, base, shots)
        except Exception as exc:  # noqa: BLE001
            ok, res = False, {"error": str(exc)}
        record("P-19", "Menú y transiciones", "Instrucciones, configuración y créditos se abren; al jugar, el menú se funde y aparece el HUD", ok, res)
        try:
            ok, res = resolution_cases(browser, base, shots, args.seed)
        except Exception as exc:  # noqa: BLE001
            ok, res = False, {"error": str(exc)}
        record("P-20", "Adaptación a resoluciones", "1920×1080, 1280×720 y 1024×768: lienzo a pantalla completa y HUD dentro de la pantalla sin solaparse", ok, res)
        version = browser.version
        browser.close()
    httpd.shutdown()
    real_errors = [e for e in errors if "favicon" not in e and "pointer lock" not in e.lower()]
    print(f"\nNavegador: Chromium {version}. Errores de consola: {len(real_errors)}")
    for e in real_errors:
        print("  ", e)
    (shots / "results.json").write_text(json.dumps(
        {"navegador": f"Chromium {version} (headless)", "erroresConsola": real_errors,
         "casos": [{"id": c, "caso": n, "esperado": e, "pasa": ok, "detalle": r} for c, n, e, ok, r in results]},
        ensure_ascii=False, indent=2), encoding="utf-8")
    failed = [r for r in results if not r[3]]
    print(f"{len(results) - len(failed)}/{len(results)} casos pasan")
    return 1 if failed or real_errors else 0


if __name__ == "__main__":
    sys.exit(main())
