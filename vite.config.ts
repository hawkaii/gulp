import { defineConfig } from 'vite';

export default defineConfig({
  appType: 'mpa',
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        faq: 'faq/index.html',
        leaderboard: 'leaderboard/index.html',
      },
    },
  },
});
