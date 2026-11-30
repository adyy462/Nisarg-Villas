import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { createWorkspaceHandlers } from './server/workspace.js';

export default defineConfig(({ mode }) => ({
  define: { __NISARG_INTERNAL_APP__: 'false' },
  plugins: [react(), {
    name: 'nisarg-local-workspace-api',
    configureServer(server) {
      const handlers = createWorkspaceHandlers({ env: { ...process.env, ...loadEnv(mode, process.cwd(), ''), NODE_ENV: 'development' } });
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, `http://${req.headers.host}`);
        const handler = { '/api/state': handlers.state, '/api/plots': handlers.state, '/api/mutate': handlers.mutate, '/api/file': handlers.file }[url.pathname];
        if (!handler) return next();
        try {
          const chunks = []; let length = 0;
          for await (const chunk of req) {
            length += chunk.length;
            if (length > 3_100_000) { res.statusCode = 413; res.end('Request too large'); return; }
            chunks.push(chunk);
          }
          const headers = Object.fromEntries(Object.entries(req.headers).filter(([,v]) => v !== undefined).map(([key,value]) => [key, Array.isArray(value) ? value.join(', ') : value]));
          const request = new Request(url, { method: req.method, headers, ...(!['GET','HEAD'].includes(req.method) ? { body: Buffer.concat(chunks) } : {}) });
          const response = await handler(request);
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch {
          res.statusCode = 500; res.setHeader('Content-Type','application/json');
          res.end(JSON.stringify({ok:false,error:'The local API could not complete this request.'}));
        }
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
