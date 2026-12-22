import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.local-installers/**'] },
    proxy: mode === 'auth' ? { '^/api/(session|users)$': 'http://127.0.0.1:3000' } : undefined,
  },
  build: { rollupOptions: { output: { manualChunks: { charts: ['recharts'], icons: ['lucide-react'] } } } },
}));
