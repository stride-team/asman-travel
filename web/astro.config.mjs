import { defineConfig } from 'astro/config';

const site = process.env.SITE_URL || undefined;
const preview = !site || process.env.PREVIEW_MODE === 'true';
export default defineConfig({
  ...(site && {site}),
  trailingSlash: 'always',
  output: 'static',
  site,
  vite: {
    // Keep Astro scripts external: the Go server permits only same-origin scripts.
    build: { assetsInlineLimit: 0 },
    define: { __ASMAN_PREVIEW__: JSON.stringify(preview) },
    server: {proxy: {'/api': 'http://127.0.0.1:3000'}},
  },
});
