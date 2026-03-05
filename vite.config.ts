import {defineConfig} from 'vite';
import motionCanvas from '@motion-canvas/vite-plugin';

export default defineConfig({
  plugins: [
    motionCanvas(),
  ],
  server: {
    watch: {
      // Ignore output/, public/, node_modules, and variables.json so that
      // FFmpeg encoding, image generation, progressive cleanup, and backend
      // activity don't trigger HMR reloads mid-render (which restarts the
      // animation scene and loses all rendered frames).
      // The render server already restarts Vite before each render to force
      // a fresh read of variables.json, so HMR watching it is unnecessary.
      ignored: ['**/output/**', '**/public/**', '**/node_modules/**', '**/variables.json'],
    },
  },
});
