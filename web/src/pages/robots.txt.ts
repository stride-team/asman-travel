import type { APIRoute } from 'astro';
declare const __ASMAN_PREVIEW__: boolean;

export const GET: APIRoute = ({site}) => {
  const preview = !site || __ASMAN_PREVIEW__;
  const rules = preview
    ? 'User-agent: *\nDisallow: /\n'
    : `User-agent: *\nDisallow: /admin/\nDisallow: /api/\nSitemap: ${new URL('/sitemap.xml', site)}\n`;
  return new Response(rules, {headers: {'Content-Type':'text/plain; charset=utf-8'}});
};
