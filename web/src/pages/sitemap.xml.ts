import type { APIRoute } from 'astro';
declare const __ASMAN_PREVIEW__: boolean;

const editorialRoutes = [
  '/', '/destinations/', '/destinations/turkey/', '/destinations/egypt/',
  '/destinations/asia/', '/destinations/europe/', '/tours/', '/hot/',
  '/services/', '/en/', '/kg/', '/about/', '/contacts/', '/journal/', '/privacy/',
];

export const GET: APIRoute = ({site}) => {
  const urls = site && !__ASMAN_PREVIEW__
    ? editorialRoutes.map(path => `<url><loc>${new URL(path, site).href.replaceAll('&','&amp;')}</loc></url>`).join('')
    : '';
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`, {
    headers: {'Content-Type':'application/xml; charset=utf-8'},
  });
};
