import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the build works at mattgta13.github.io/price-quote/.
export default defineConfig({
  base: './',
  plugins: [react()],
  test: { environment: 'node' },
});
