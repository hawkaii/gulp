import { defineConfig } from 'vite';

export default defineConfig({
  appType: 'mpa',
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        faq: 'faq/index.html',
        leaderboard: 'leaderboard/index.html',
        sim: 'sim/index.html',
      },
    },
  },
});
