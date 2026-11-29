import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { createPlotsHandler } from './server/plots.js';

export default defineConfig(({ mode }) => ({
  plugins: [react(), {
    name: 'nisarg-local-read-api',
    configureServer(server) {
      const handler = createPlotsHandler({ env: { ...process.env, ...loadEnv(mode, process.cwd(), ''), NODE_ENV: 'development' } });
      server.middlewares.use('/api/plots', async (req, res) => {
        const request = new Request(`http://${req.headers.host}/api/plots`, { method: req.method });
        const response = await handler(request);
        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        res.end(Buffer.from(await response.arrayBuffer()));
      });
    },
  }],
  server: { host: '0.0.0.0', allowedHosts: true },
  build: {
    outDir: 'dist',
    modulePreload: false,
    cssCodeSplit: false,
    rollupOptions: { output: { codeSplitting: false } }
  }
}));
