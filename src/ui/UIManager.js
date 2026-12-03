// UIManager: pantallas (carga, menú, pausa, fin, laboratorio, error) con transición de opacidad,
// paneles del menú (instrucciones, configuración, créditos), ajustes guardados y estadísticas
// finales. Los botones llaman a las acciones que recibe en `actions`.

const $ = (id) => document.getElementById(id);
const SCREENS = ['loading', 'menu', 'pause', 'end', 'lab', 'error'];
const SETTINGS_KEY = 'zombie-apocalypse-3d.settings';

export function loadSettings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; }
}

export function saveSettings(s) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* sin almacenamiento */ }
}

export class UIManager {
  constructor() {
    this.current = 'loading';
    this.settings = { quality: 'medium', sensitivity: 0.1, volume: 0.9, dynamicResolution: true, ...loadSettings() };
  }

  /** Muestra una pantalla (o ninguna con null) con fundido de 0,35 s. */
  screen(id) {
    this.current = id;
    for (const s of SCREENS) {
      const el = $(s);
      if (s === id) {
        el.classList.remove('hidden');
        requestAnimationFrame(() => el.classList.add('visible'));
      } else if (!el.classList.contains('hidden')) {
        el.classList.remove('visible');
        clearTimeout(el._hide);
        el._hide = setTimeout(() => { if (this.current !== s) el.classList.add('hidden'); }, 350);
      }
    }
    for (const p of document.querySelectorAll('.menu-panel')) p.classList.add('hidden');
    $('menu').classList.remove('panel-open');
  }

  progress(fraction, label) {
    $('load-bar').style.width = `${Math.round(fraction * 100)}%`;
    if (label) $('load-text').textContent = label;
  }

  error(err) {
    console.error(err);
    this.screen('error');
    $('error-text').textContent = `${err.message || err}. Abre el juego desde un servidor HTTP local ` +
      '(ver README) en un navegador con WebGL 2: Chrome, Edge o Firefox actualizados.';
  }

  /** Conecta botones y controles. `actions`: play(fresh), resume, toMenu, lab, settings(s). */
  bind(actions) {
    $('btn-play').onclick = () => actions.play(true);
    $('btn-resume').onclick = () => actions.resume();
    $('btn-restart').onclick = () => actions.play(true);
    $('btn-menu').onclick = () => actions.toMenu();
    $('btn-again').onclick = () => actions.play(true);
    $('btn-end-menu').onclick = () => actions.toMenu();
    $('btn-lab').onclick = () => actions.lab();
    $('btn-lab-back').onclick = () => actions.toMenu(false);
    for (const b of document.querySelectorAll('[data-panel]')) {
      b.onclick = () => { $(b.dataset.panel).classList.remove('hidden'); $('menu').classList.add('panel-open'); };
    }
    for (const b of document.querySelectorAll('.menu-panel .back')) {
      b.onclick = () => { b.closest('.menu-panel').classList.add('hidden'); $('menu').classList.remove('panel-open'); };
    }
    const s = this.settings;
    $('opt-quality').value = s.quality;
    $('opt-sens').value = s.sensitivity;
    $('opt-volume').value = s.volume;
    $('opt-dynres').checked = s.dynamicResolution;
    const changed = () => {
      s.sensitivity = Number($('opt-sens').value);
      s.volume = Number($('opt-volume').value);
      s.dynamicResolution = $('opt-dynres').checked;
      saveSettings(s);
      actions.settings(s);
    };
    $('opt-sens').oninput = changed;
    $('opt-volume').oninput = changed;
    $('opt-dynres').onchange = changed;
    $('opt-quality').onchange = (e) => {                     // la calidad cambia el renderizador: recarga
      s.quality = e.target.value;
      saveSettings(s);
      location.reload();
    };
  }

  showRecords(records) {
    const d = records.data;
    $('menu-records').textContent = d.games
      ? `Récord: ${d.bestScore} puntos · mejor oleada ${d.bestWave} · ${d.games} partidas · ${d.victories} extracciones`
      : '';
  }

  showEnd(game, victory) {
    const s = game.score;
    $('end-title').textContent = victory ? 'HAS ESCAPADO' : 'HAS MUERTO';
    $('end-title').className = victory ? 'win' : '';
    const time = `${Math.floor(s.time / 60)}:${String(Math.floor(s.time % 60)).padStart(2, '0')}`;
    const steps = ['Baterías', 'Radio', 'Resistir', 'Extracción'];
    const idx = ['batteries', 'radio', 'hold', 'extract', 'done'].indexOf(game.mission.stage);
    $('end-stats').innerHTML = [
      ['Puntos', `${s.points}${game.newRecord ? ' <span class="record">¡NUEVO RÉCORD!</span>' : ` (récord ${game.records.data.bestScore})`}`],
      ['Objetivos', `${steps.slice(0, idx).join(' · ') || 'ninguno'} (${Math.min(idx, 4)}/4)`],
      ['Baterías', `${game.mission.collected.size}/3`],
      ['Oleada alcanzada', String(game.reachedWave)],
      ['Bajas', `${s.kills} (a la cabeza: ${s.headshots})`],
      ['Precisión', `${(s.accuracy * 100).toFixed(0)} %`],
      ['Tiempo', time],
    ].map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
    this.screen('end');
  }
}
