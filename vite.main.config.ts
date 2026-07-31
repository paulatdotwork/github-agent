import { defineConfig } from 'vite';

// Main-process Vite config. The @electron-forge/plugin-vite controls the
// output directory (.vite/) and externalizes electron/node builtins, so we
// leave the build options to the plugin.
export default defineConfig({});
