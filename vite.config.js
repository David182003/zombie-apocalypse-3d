// Configuración de Vite. El juego también funciona sin compilar (importmap + cualquier servidor estático);
// Vite aporta servidor de desarrollo con recarga y una compilación optimizada en dist/.
import { defineConfig } from 'vite';
import { cpSync } from 'node:fs';
import { resolve } from 'node:path';

const root = import.meta.dirname;
const three = resolve(root, 'lib/three');

/** Copia a dist/ los recursos que el juego carga en tiempo de ejecución (GLB, WAV, ciudad). */
function copyRuntimeAssets() {
  return {
    name: 'copy-runtime-assets',
    apply: 'build',
    closeBundle() {
      cpSync(resolve(root, 'assets'), resolve(root, 'dist/assets'), { recursive: true });
    },
  };
}

/** En la compilación Three.js va dentro del paquete: el importmap del modo sin compilar sobra. */
function dropImportMap() {
  return {
    name: 'drop-importmap',
    apply: 'build',
    transformIndexHtml: (html) => html.replace(/\s*<script type="importmap">[\s\S]*?<\/script>/, ''),
  };
}

export default defineConfig({
  base: './',
  publicDir: false,
  resolve: {
    alias: [
      { find: /^three\/addons\/(.*)$/, replacement: `${three}/examples/jsm/$1` },
      { find: /^three$/, replacement: `${three}/build/three.module.js` },
    ],
  },
  server: { port: 5173 },
  preview: { port: 4173 },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'bundle',          // 'assets/' queda para los recursos del juego
    chunkSizeWarningLimit: 1500,
  },
  plugins: [dropImportMap(), copyRuntimeAssets()],
});
