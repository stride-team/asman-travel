import { articleSlugs, serviceSlugs, type ArticleSlug, type RegionKey, type ServiceSlug } from './editorial-content';
import { regionKeys } from '../data/asman-editorial';

export type FunnelPage = 'tours' | 'hot' | 'tour' | 'find' | 'favorites';
export type EditorialPage = 'about' | 'contacts' | 'destinations' | 'region' | 'journal' | 'article' | 'privacy' | 'reviews' | 'services' | 'service' | '404';
export type LocalizedPageSpec =
  | { kind: 'funnel'; page: FunnelPage }
  | { kind: 'home' }
  | { kind: 'story' }
  | { kind: 'editorial'; page: EditorialPage; slug?: RegionKey | ArticleSlug | ServiceSlug };

export function localizedStaticPaths() {
  const fixedEditorial = ['about', 'contacts', 'destinations', 'journal', 'privacy', 'reviews', 'services', '404'] as const;
  const fixedFunnel = {
    tours: 'tours',
    tour: 'tour',
    'hot-tours': 'hot',
    hot: 'hot',
    'trip-planner': 'find',
    find: 'find',
    favorites: 'favorites',
  } as const;
  const entries: Array<{params: { path: string | undefined }; props: { spec: LocalizedPageSpec }}> = [
    { params: { path: undefined }, props: { spec: { kind: 'home' } } },
    { params: { path: 'journal/story' }, props: { spec: { kind: 'story' } } },
    ...fixedEditorial.map(page => ({ params: { path: page }, props: { spec: { kind: 'editorial' as const, page } } })),
    ...Object.entries(fixedFunnel).map(([path, page]) => ({ params: { path }, props: { spec: { kind: 'funnel' as const, page } } })),
    ...regionKeys.map(slug => ({ params: { path: `destinations/${slug}` }, props: { spec: { kind: 'editorial' as const, page: 'region' as const, slug } } })),
    ...articleSlugs.map(slug => ({ params: { path: `journal/${slug}` }, props: { spec: { kind: 'editorial' as const, page: 'article' as const, slug } } })),
    ...serviceSlugs.map(slug => ({ params: { path: `services/${slug}` }, props: { spec: { kind: 'editorial' as const, page: 'service' as const, slug } } })),
  ];
  return entries;
}
