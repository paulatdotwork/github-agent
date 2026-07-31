import { defineConfig } from 'vite';

// Renderer Vite config for Electron Forge.
// `root` points at the renderer sources so Vite resolves index.html + renderer.ts.
// Output directory is controlled by @electron-forge/plugin-vite.
export default defineConfig({
  root: 'src/renderer',
});
