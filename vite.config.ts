import { defineConfig } from 'vite';

export default defineConfig({
  appType: 'mpa',
  plugins: [
    {
      name: 'gulp-sim-route',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          const path = (req.url ?? '').split('?')[0];
          if (/^\/s\/[a-z0-9]{6,16}\/?$/.test(path)) req.url = '/index.html';
          next();
        });
      },
    },
  ],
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
      },
    },
  },
});
