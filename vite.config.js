import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/tdmliam/',
  plugins: [react()],
  build: {
    rollupOptions: { input: { hub: 'index.html', tutor: 'tutor/index.html' } }
  }
});
