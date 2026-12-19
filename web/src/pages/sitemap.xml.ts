import type { APIRoute } from 'astro';
import {locales, localizePath} from '../i18n/routes';
declare const __ASMAN_PUBLIC_LOCALES__: boolean;
declare const __ASMAN_PREVIEW__: boolean;

const editorialRoutes = [
  '/', '/destinations/', '/destinations/turkey/', '/destinations/egypt/', '/destinations/asia/', '/destinations/europe/',
  '/tours/', '/hot-tours/', '/services/', '/services/trip-selection/', '/services/hot-tours/',
  '/about/', '/contacts/', '/journal/', '/journal/budget/', '/journal/dates/', '/journal/packing/',
  '/journal/hotel/', '/journal/preparation/', '/trip-planner/',
];
const escape = (s:string) => s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');

export const GET: APIRoute = ({site}) => {
  if (!site || __ASMAN_PREVIEW__) return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>', {headers: {'Content-Type':'application/xml; charset=utf-8'}});
  const urls = editorialRoutes.flatMap(path => {
    const absolute = (lang:(typeof locales)[number])=>escape(new URL(localizePath(path,lang),site).href);
    if (!__ASMAN_PUBLIC_LOCALES__) return [`<url><loc>${absolute('ru')}</loc></url>`];
    const variants = locales.map(lang=>`<xhtml:link rel="alternate" hreflang="${lang}" href="${absolute(lang)}"/>`).join('') +
        `<xhtml:link rel="alternate" hreflang="x-default" href="${absolute('ru')}"/>`;
    return locales.map(lang=>`<url><loc>${absolute(lang)}</loc>${variants}</url>`);
  });
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}</urlset>`, {headers: {'Content-Type':'application/xml; charset=utf-8'}});
};
