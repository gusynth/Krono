import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwind()],
  server: {
    host: '127.0.0.1',
    watch: { ignored: ['**/src-tauri/target/**', '**/artifacts/**', '**/.test-data/**'] },
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (
              id.includes('/react/') ||
              id.includes('/react-dom/') ||
              id.includes('/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('/motion/') || id.includes('/framer-motion/')) {
              return 'vendor-motion';
            }
            if (id.includes('/lucide-react/')) {
              return 'vendor-icons';
            }
            if (id.includes('/zod/')) {
              return 'vendor-zod';
            }
          }
          return undefined;
        },
      },
    },
  },
});
