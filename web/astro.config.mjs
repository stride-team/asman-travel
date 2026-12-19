import { defineConfig } from 'astro/config';

const site = process.env.SITE_URL || undefined;
const preview = !site || process.env.PREVIEW_MODE === 'true';
const publicLocales = process.env.PUBLIC_SITE_LOCALES === 'true';
export default defineConfig({
  ...(site && {site}),
  trailingSlash: 'always',
  output: 'static',
  site,
  vite: {
    // Keep Astro scripts external: the Go server permits only same-origin scripts.
    build: { assetsInlineLimit: 0 },
    define: {
      __ASMAN_PREVIEW__: JSON.stringify(preview),
      __ASMAN_PUBLIC_LOCALES__: JSON.stringify(publicLocales),
    },
    server: {proxy: {'/api': 'http://127.0.0.1:3000'}},
  },
});
