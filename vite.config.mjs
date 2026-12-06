import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Keep Create React App's variable names, so REACT_APP_API_URL works unchanged
  // in .env files and in Vercel's project settings.
  envPrefix: 'REACT_APP_',
  // Port 3001 matches the backend's default CORS_ORIGINS.
  server: { port: 3001 },
  build: { outDir: 'build' },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/setupTests.js',
    include: ['src/**/*.test.{js,jsx}'],
  },
});
