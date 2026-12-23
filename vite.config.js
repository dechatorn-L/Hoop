import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// Cross-origin isolation lets the WASM runtime use several threads. vercel.json sends the same headers.
const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  plugins: [basicSsl()],
  server: {
    port: 5173,
    open: false,
    host: true,
    headers,
  },
  preview: {
    headers,
  },
  build: {
    outDir: 'dist',
  },
});
