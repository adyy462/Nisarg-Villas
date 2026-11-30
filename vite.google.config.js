import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// A separate build prevents the private Google interface from falling back to
// the optional HTTP hosting adapter when its Google session is unavailable.
export default defineConfig({
  plugins: [react()],
  define: { __NISARG_INTERNAL_APP__: 'true' },
  build: {
    outDir: 'dist-google',
    emptyOutDir: true,
    modulePreload: false,
    cssCodeSplit: false,
    rollupOptions: { output: { codeSplitting: false } },
  },
});
