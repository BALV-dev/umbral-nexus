import { defineConfig } from 'vite';

const initJoltPath = decodeURIComponent(
  new URL('./src/physics/initJolt.ts', import.meta.url).pathname,
);
const initJoltBrowserPath = decodeURIComponent(
  new URL('./src/physics/initJoltBrowser.ts', import.meta.url).pathname,
);

export default defineConfig(({ command }) => ({
  base: './',
  resolve:
    command === 'build'
      ? {
          alias: [
            {
              find: /^\.\/initJolt$/,
              replacement: initJoltBrowserPath,
            },
            {
              find: initJoltPath,
              replacement: initJoltBrowserPath,
            },
          ],
        }
      : undefined,
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4096,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) {
            return 'three';
          }
          return undefined;
        },
      },
    },
  },
  optimizeDeps: {
    exclude: ['jolt-physics'],
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
}) as import('vite').UserConfig);
