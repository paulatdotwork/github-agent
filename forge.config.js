// Electron Forge config (CommonJS). TypeScript is compiled by the Vite plugin.
const { VitePlugin } = require('@electron-forge/plugin-vite');
const { LocalElectronPlugin } = require('@electron-forge/plugin-local-electron');

module.exports = {
  packagerConfig: {
    name: 'GitHubAgent',
    executableName: 'github-agent',
    asar: true,
  },
  rebuildConfig: {},
  makers: [
    { provider: 'dmg', platform: 'darwin' },
    { provider: 'zip', platform: 'darwin' },
  ],
  plugins: [
    new VitePlugin({
      build: [
        { entry: 'src/main.ts', config: 'vite.main.config.ts' },
        { entry: 'src/preload.ts', config: 'vite.preload.config.ts' },
      ],
      renderer: 'src/renderer',
    }),
    new LocalElectronPlugin(),
  ],
  hooks: {},
};
