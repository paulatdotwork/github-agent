import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist/win-main',
    lib: { entry: 'src/main.ts', formats: ['cjs'], fileName: () => 'main.js' },
    rollupOptions: { external: ['electron', 'fs', 'path', 'child_process', 'os', 'crypto'] },
  },
});
