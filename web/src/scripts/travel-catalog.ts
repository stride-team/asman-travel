import { add, dateLabel, describeNights, intInRange, isCurrency, isRegion, isSlug, isTour, numberLabel, safeTourMedia, toDate, TOUR_FALLBACK, tourImage, tourPrice } from './travel-model';
import { localeFromPath, localizePath, stripLocale, type Locale } from '../i18n/routes';
import { funnelCopy, funnelMessage, STYLE_KEYS } from '../i18n/funnel/copy';
import type { Tour } from './travel-model';

const TOUR_API = '/api/v1/tours';
const PAGE_SIZE = 12;
const FAV_KEY = 'asman-saved-tours-v1';
const FAV_LIMIT = 12;

const FILTER_KEYS = ['region','query','resort','city','departure','until','travelers','budget','currency','nightsMin','nightsMax','stars','meal','style','hotOnly'] as const;
type FilterKey = typeof FILTER_KEYS[number];
type Sort = 'soonest' | 'latest' | 'price' | 'price-desc';
type Search = Record<FilterKey, string> & {sort: Sort};
interface CatalogResponse { tours?: unknown; total?: unknown; }
const SORT_API: Record<Sort,string> = { soonest:'date', latest:'latest', price:'price_asc', 'price-desc':'price_desc' };

function parseSort(value: string): Sort { return Object.hasOwn(SORT_API,value) ? value as Sort : 'soonest'; }
function isCatalogDate(value: string) { return value >= '2000-01-01' && value <= '2200-12-31' && !!toDate(value); }
const cleanTerm = (s: string, limit: number) => s.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,limit);
function searchValues(input: Pick<URLSearchParams,'get'> | Pick<FormData,'get'>, sort: string) {
  const get = (k: FilterKey) => String(input.get(k) ?? '');
  const numeric = (k: FilterKey, max: number) => intInRange(get(k),1,max) ? get(k) : '';
  const currency = get('currency');
  const first = isCatalogDate(get('departure')) ? get('departure') : '';
  const last = isCatalogDate(get('until')) ? get('until') : '';
  const nightsMin = numeric('nightsMin',365);
  const nightsMax = numeric('nightsMax',365);
  const style = get('style');
  return {
    region: isRegion(get('region')) ? get('region') : '',
    query: cleanTerm(get('query'),120), resort:cleanTerm(get('resort'),120), city: cleanTerm(get('city'),100),
    departure:first, until: first && last && last < first ? '' : last,
    travelers:numeric('travelers',30), budget:numeric('budget',100000000),
    currency:isCurrency(currency) ? currency : '', nightsMin,
    nightsMax:nightsMin && nightsMax && Number(nightsMax)<Number(nightsMin) ? '' : nightsMax,
    stars:numeric('stars',5), meal:cleanTerm(get('meal'),80),
    style:STYLE_KEYS.some(code => code===style) ? style : '', hotOnly: ['true','on','1'].includes(get('hotOnly')) ? 'true' : '', sort:parseSort(sort),
  } satisfies Search;
}
function readFavorites() {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(FAV_KEY) ?? '[]');
    return new Set(Array.isArray(value) ? value.filter(isSlug).slice(0, FAV_LIMIT) : []);
  } catch { return new Set<string>(); }
}
function writeFavorites(saved: Set<string>) {
  try { window.localStorage.setItem(FAV_KEY, JSON.stringify([...saved])); }
  catch { /* favorites still work for this visit */ }
}
function toggleTourFavorite(saved: Set<string>, slug: string) {
  if (saved.has(slug)) saved.delete(slug);
  else {
    const first = saved.values().next().value;
    if (saved.size >= FAV_LIMIT && first !== undefined) saved.delete(first);
    saved.add(slug);
  }
  writeFavorites(saved);
}
function readUrl(): Search {
  const params = new URLSearchParams(location.search);
  return searchValues(params, params.get('sort') ?? '');
}
function saveUrl(search: Search) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value && value !== 'soonest') params.set(key, value);
  }
  const query = params.toString();
  history.replaceState(history.state, '', location.pathname + (query ? '?' + query : '') + location.hash);
}
function searchParams(search: Search, hot: boolean, page: number, locale: Locale) {
  const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE), sort: SORT_API[search.sort], lang:locale });
  if (hot || search.hotOnly) params.set('hot', 'true');
  const fieldNames = { region:'region',query:'q',resort:'resort',city:'departureCity',departure:'dateFrom',until:'dateTo',travelers:'travelers',budget:'maxPrice',currency:'currency',nightsMin:'nightsMin',nightsMax:'nightsMax',stars:'hotelStars',meal:'mealPlan',style:'travelStyle' } as const;
  Object.entries(fieldNames).forEach(([name,key]) => {const value=search[name as keyof typeof fieldNames]; if(value) params.set(key,value);});
  if (search.budget && !search.currency) params.set('currency','KGS');
  return params;
}
function requestHref(search: Search, locale: Locale) {
  const params = new URLSearchParams();
  const t=funnelCopy(locale).copy;
  if (search.region) params.set('region', search.region);
  if (search.city) params.set('departureCity',search.city);
  if (search.nightsMin && (!search.nightsMax || search.nightsMin===search.nightsMax)) params.set('nights',search.nightsMin);
  if (search.departure || search.until) params.set('dates', [dateLabel(search.departure, locale),dateLabel(search.until, locale)].filter(Boolean).join(' – '));
  if (search.travelers) params.set('travelers', search.travelers);
  if (search.style) params.set('travelStyle',search.style);
  if (search.budget) {
    const currency=isCurrency(search.currency) ? search.currency : 'KGS';
    params.set('budget',funnelMessage(t.budgetTo,{amount:numberLabel(Number(search.budget),locale)}));
    params.set('currency',currency);
  } else if (search.currency) params.set('currency',search.currency);
  const q = params.toString();
  return localizePath('/trip-planner/' + (q ? '?' + q : ''),locale);
}
const tourEndpoint = (slug: string, locale: Locale) => TOUR_API + '/' + encodeURIComponent(slug) + '?lang=' + locale;
const tourPath = (slug: string, locale: Locale) => localizePath('/tours/' + encodeURIComponent(slug) + '/',locale);
function tourInquiry(tour: Tour, locale: Locale) {
  const params = new URLSearchParams({ region: tour.region, tour: tour.slug });
  const dates = dateLabel(tour.departureDate, locale);
  if (dates) params.set('dates', dates);
  if (tour.departureCity) params.set('departureCity', tour.departureCity);
  if (tour.nights) params.set('nights', String(tour.nights));
  if (tour.details?.travelStyle) params.set('travelStyle', tour.details.travelStyle);
  if (isCurrency(tour.priceCurrency)) params.set('currency', tour.priceCurrency);
  return localizePath('/trip-planner/?' + params.toString(), locale);
}
function offerRegion(tour: Tour, locale: Locale) {
  const regions = funnelCopy(locale).regions;
  const localRegion = regions[tour.region];
  const duplicate = ['ru', 'ky', 'en'].some(lang => funnelCopy(lang as Locale).regions[tour.region]===tour.destination);
  return duplicate || !tour.destination ? localRegion : localRegion + ' / ' + tour.destination;
}
async function getJson<T>(url: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(11000);
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Catalog is unavailable');
  return await response.json() as T;
}
function flightLabel(tour: Tour, locale: Locale) {
  return [tour.departureCity, dateLabel(tour.departureDate,locale)].filter(Boolean).join(' · ');
}
function fillCard(parent: HTMLElement, tour: Tour, saved: Set<string>, onToggle: (tour: Tour) => void, locale: Locale) {
  const {copy:t,regions}=funnelCopy(locale);
  const card = add(parent, 'article', '', 'at-tour-card');
  const picture = add(card, 'figure', '', 'at-tour-picture');
  const photo = tourImage(tour);
  const image = add(picture, 'img');
  image.src = photo.src;
  image.alt = photo.fromCatalog ? tour.destination || regions[tour.region] : '';
  image.width = 640;
  image.height = 426;
  image.loading = 'lazy';
  image.decoding = 'async';
  if (photo.fromCatalog) image.addEventListener('error', () => {
    image.src = TOUR_FALLBACK[tour.region];
    image.alt = '';
    caption.textContent = t.illustration;
  }, { once: true });
  const caption = add(picture, 'figcaption', photo.fromCatalog ? t.tourPhoto : t.illustration);
  const copy = add(card, 'div', '', 'at-tour-copy');
  const meta = add(copy, 'p', offerRegion(tour,locale), 'at-tour-meta');
  if (tour.hot) add(meta, 'span', t.hotBadge, 'at-tour-hot');
  const h = add(copy, 'h3');
  const link = add(h, 'a', tour.title);
  link.href = tourPath(tour.slug,locale);
  if (tour.contentLanguage) link.lang=tour.contentLanguage;
  if (tour.summary) {
    const summary=add(copy, 'p', tour.summary, 'at-tour-summary');
    if(tour.contentLanguage) summary.lang=tour.contentLanguage;
  }
  const hotel = [tour.details?.resort,tour.details?.hotelName, tour.hotelStars ? `${tour.hotelStars} ★` : '', tour.mealPlan].filter(Boolean).join(' · ');
  add(copy, 'p', [flightLabel(tour,locale), describeNights(tour.nights,locale), hotel].filter(Boolean).join(' · '), 'at-tour-facts');
  const footer = add(copy, 'div', '', 'at-tour-actions');
  add(footer, 'strong', tourPrice(tour,locale));
  const controls = add(footer, 'div', '', 'at-actions');
  const inquiry = add(controls, 'a', t.quickRequest, 'at-btn at-btn--outline');
  inquiry.href = tourInquiry(tour, locale);
  inquiry.dataset.quickInquiry = '';
  inquiry.setAttribute('aria-label', funnelMessage(t.quickRequestLabel, {title:tour.title}));
  const button = add(controls, 'button', saved.has(tour.slug) ? '★' : '☆', 'at-save');
  button.type = 'button';
  button.dataset.favorite = tour.slug;
  button.setAttribute('aria-label', funnelMessage(t.favoriteLabel,{title:tour.title}));
  button.setAttribute('aria-pressed', String(saved.has(tour.slug)));
  button.addEventListener('click', () => onToggle(tour));
}
function compareSavedTours(a:Tour,b:Tour, sort:Sort) {
  if(sort==='price'||sort==='price-desc'){
    const comparable=Boolean(a.priceCurrency)&&Boolean(b.priceCurrency);
    if(comparable && a.priceCurrency!==b.priceCurrency) return a.priceCurrency.localeCompare(b.priceCurrency);
    if(comparable && a.priceCurrency===b.priceCurrency && a.priceAmount!==null && b.priceAmount!==null){
      return (a.priceAmount-b.priceAmount)*(sort==='price' ? 1 : -1);
    }
    if(a.priceAmount===null && b.priceAmount!==null)return 1;
    if(a.priceAmount!==null && b.priceAmount===null)return -1;
  }
  if(sort==='latest')return 0; // Favourites use newest saved first, without inventing publish dates.
  return (a.departureDate??'9999-99-99').localeCompare(b.departureDate??'9999-99-99');
}
function countLabel(n: number, locale: Locale) {
  if(locale==='ky') return `${numberLabel(n,locale)} сунуш`;
  if(locale==='en') return `${numberLabel(n,locale)} ${n===1?'offer':'offers'}`;
  const last = n % 10, tens = n % 100;
  return `${numberLabel(n,locale)} ${last === 1 && tens !== 11 ? 'предложение' : last >= 2 && last <= 4 && (tens < 12 || tens > 14) ? 'предложения' : 'предложений'}`;
}
export function mountCatalog(root: HTMLElement) {
  if (root.dataset.catalogReady) return;
  root.dataset.catalogReady = 'true';
  const locale = localeFromPath(location.pathname);
  const {copy:t}=funnelCopy(locale);
  const qs = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const form = qs<HTMLFormElement>('[data-filters]');
  const tools = qs('[data-results-tools]');
  const list = qs('[data-tour-list]');
  const count = qs('[data-results-count]');
  const stateBox = qs('[data-catalog-state]');
  const stateTitle = qs('[data-state-title]');
  const stateText = qs('[data-state-text]');
  const clear = qs<HTMLButtonElement>('[data-clear]');
  const clearFilters = qs<HTMLButtonElement>('[data-reset-filters]');
  const retry = qs<HTMLButtonElement>('[data-retry]');
  const filterError = qs('[data-filter-error]');
  const requestLink = qs<HTMLAnchorElement>('[data-empty-request]');
  const sort = qs<HTMLSelectElement>('[data-sort]');
  const toggle = qs<HTMLButtonElement>('[data-favorites-toggle]');
  const favoriteCount = qs('[data-favorites-count]');
  const more = qs<HTMLButtonElement>('[data-load-more]');
  const moreError = qs('[data-more-error]');
  const saved = readFavorites();
  const hot = root.dataset.hot === 'true';
  let search = readUrl();
  const dedicated = root.dataset.favorites === 'true';
  let onlySaved = dedicated;
  let page = 1;
  let request: AbortController | undefined;
  let isLoadingMore = false;

  function syncForm() {
    for (const key of FILTER_KEYS) {
      const field = form.elements.namedItem(key);
      if (field instanceof HTMLInputElement && field.type === 'checkbox') field.checked = !!search[key];
      else if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) field.value = search[key];
    }
    sort.value = search.sort;
    clearFilters.hidden = !FILTER_KEYS.some(key=>!!search[key]);
  }
  function showState(title: string, message: string, options: { canClear?: boolean; canRetry?: boolean; loading?: boolean } = {}) {
    stateBox.hidden = false;
    stateTitle.textContent = title;
    stateText.textContent = message;
    clear.hidden = !options.canClear;
    retry.hidden = !options.canRetry;
    requestLink.href = requestHref(search,locale);
    requestLink.hidden = Boolean(options.loading);
  }
  function updateFavoriteControls() {
    favoriteCount.textContent = numberLabel(saved.size,locale);
    toggle.setAttribute('aria-pressed', String(onlySaved));
    list.querySelectorAll<HTMLButtonElement>('[data-favorite]').forEach(button => {
      const checked = saved.has(button.dataset.favorite ?? '');
      button.setAttribute('aria-pressed', String(checked));
      button.textContent = checked ? '★' : '☆';
    });
  }
  function toggleSaved(tour: Tour) {
    toggleTourFavorite(saved,tour.slug);
    updateFavoriteControls();
    if (onlySaved) {
      // Keep focus stable when removing an item from the saved-only view.
      const from = list.querySelector<HTMLButtonElement>('[data-favorite="' + tour.slug + '"]');
      const oldCard = from?.closest('article');
      const nextCard = oldCard?.nextElementSibling ?? oldCard?.previousElementSibling;
      oldCard?.remove();
      const remaining = list.querySelectorAll('article').length;
      count.textContent = countLabel(remaining,locale);
      if (!remaining) showState(t.favoriteEmpty, t.starTour);
      (nextCard?.querySelector<HTMLElement>('h3 a') ?? (toggle.hidden ? qs('#at-results-title') : toggle)).focus();
    }
  }
  async function loadFavoriteTours(signal: AbortSignal) {
    const results: Tour[] = [];
    const slugs = [...saved].reverse();
    // Batch requests so a large local selection never floods the service.
    for (let i = 0; i < slugs.length; i += 4) {
      const batch = await Promise.all(slugs.slice(i, i + 4).map(slug => getJson<{ tour?: unknown }>(tourEndpoint(slug,locale), signal)));
      for (const data of batch) if (data && isTour(data.tour) && (!(hot || search.hotOnly) || data.tour.hot)) results.push(data.tour);
    }
    return results.sort((a,b)=>compareSavedTours(a,b,search.sort));
  }
  async function load(append = false) {
    if (append && isLoadingMore) return;
    request?.abort();
    const controller = new AbortController();
    request = controller;
    isLoadingMore = append;
    moreError.hidden = true;
    if (append) {
      more.disabled = true;
      more.textContent = t.loading;
    } else {
      page = 1;
      list.replaceChildren();
      more.hidden = true;
      count.hidden = false;
      count.textContent = t.loadingOffers;
      showState(t.loadingCatalog, t.checkingOffers, { loading: true });
    }
    try {
      let items: Tour[], total: number;
      if (onlySaved) {
        items = await loadFavoriteTours(controller.signal);
        total = items.length;
      } else {
        const data = await getJson<CatalogResponse>(TOUR_API + '?' + searchParams(search, hot, page, locale), controller.signal);
        if (!data || !Array.isArray(data.tours)) throw new Error('Invalid catalog response');
        items = data.tours.filter(isTour);
        total = typeof data.total === 'number' && Number.isSafeInteger(data.total) && data.total >= items.length ? data.total : items.length;
      }
      if (controller.signal.aborted || !root.isConnected) return;
      if (!items.length && !append) {
        const filtered = FILTER_KEYS.some(key=>!!search[key]);
        if (onlySaved) {
          showState(saved.size ? t.favoriteUnavailable : t.favoriteEmpty, saved.size ? t.favoriteExpired : t.starTour);
        } else if (filtered) {
          showState(t.filterEmpty, t.filterAdvice, { canClear: true });
        } else if (hot) {
          showState(t.hotEmpty, t.hotEmptyAdvice);
        } else {
          showState(t.allEmpty, t.allEmptyAdvice);
        }
        count.textContent = t.noOffers;
        return;
      }
      stateBox.hidden = true;
      const oldCards = list.children.length;
      items.forEach(tour => fillCard(list, tour, saved, toggleSaved,locale));
      if (append && items.length) list.children.item(oldCards)?.querySelector<HTMLElement>('h3 a')?.focus();
      count.textContent = list.children.length < total ? funnelMessage(t.showing,{count:numberLabel(list.children.length,locale),total:numberLabel(total,locale)}) : countLabel(list.children.length,locale);
      more.hidden = onlySaved || !items.length || list.children.length >= total;
    } catch {
      if (controller.signal.aborted || !root.isConnected) return;
      if (append) {
        page -= 1;
        moreError.hidden = false;
        moreError.textContent = t.moreError;
      } else {
        showState(t.catalogError, t.catalogErrorAdvice, { canRetry: true });
        count.textContent = t.catalogError;
      }
    } finally {
      if (!controller.signal.aborted) {
        isLoadingMore = false;
        more.disabled = false;
        more.textContent = t.more;
      }
    }
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    const rawDeparture=String(values.get('departure')??'');
    const rawUntil=String(values.get('until')??'');
    const nightsMin=Number(values.get('nightsMin'));
    const nightsMax=Number(values.get('nightsMax'));
    const issue=(rawDeparture && !isCatalogDate(rawDeparture) || rawUntil && !isCatalogDate(rawUntil) || rawDeparture && rawUntil && rawUntil<rawDeparture)
      ? t.wrongDate : nightsMin && nightsMax && nightsMin>nightsMax ? t.wrongNights : '';
    if(issue){
      filterError.textContent=issue;
      filterError.hidden=false;
      return;
    }
    search=searchValues(values,sort.value);
    clearFilters.hidden = !FILTER_KEYS.some(key=>!!search[key]);
    filterError.hidden = true;
    onlySaved = false;
    form.hidden = false;
    updateFavoriteControls();
    saveUrl(search);
    void load();
  });
  sort.addEventListener('change', () => {
    search.sort = parseSort(sort.value);
    if(!dedicated)onlySaved = false;
    form.hidden = onlySaved;
    updateFavoriteControls();
    saveUrl(search);
    void load();
  });
  const reset = () => {
    search = searchValues(new URLSearchParams(), 'soonest');
    filterError.hidden = true;
    syncForm();
    form.querySelector<HTMLSelectElement>('select[name="region"]')?.focus();
    saveUrl(search);
    void load();
  };
  clear.addEventListener('click', reset);
  clearFilters.addEventListener('click', reset);
  toggle.addEventListener('click', () => {
    onlySaved = !onlySaved;
    form.hidden = onlySaved;
    updateFavoriteControls();
    void load();
  });
  retry.addEventListener('click', () => void load());
  more.addEventListener('click', () => {
    if (isLoadingMore) return;
    page += 1;
    void load(true);
  });
  syncForm();
  updateFavoriteControls();
  const advanced = qs<HTMLDetailsElement>('[data-advanced-filters]');
  advanced.open = ['query','resort','city','until','nightsMin','nightsMax','stars','meal','currency','style','hotOnly'].some(key=>!!search[key as FilterKey]);
  form.hidden = onlySaved;
  toggle.hidden = dedicated;
  tools.hidden = false;
  void load();
}
export function mountTourDetail(root: HTMLElement) {
  if (root.dataset.detailReady) return;
  root.dataset.detailReady = 'true';
  const locale = localeFromPath(location.pathname);
  const {copy:t}=funnelCopy(locale);
  const qs = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const status = qs('[data-detail-status]');
  const statusTitle = qs('[data-detail-status-title]');
  const statusText = qs('[data-detail-status-text]');
  const body = qs('[data-detail-body]');
  const saved = readFavorites();
  function fail(title: string, text: string) {
    statusTitle.textContent = title;
    statusText.textContent = text;
  }
  const pathSlug = stripLocale(location.pathname).match(/^\/tours\/([^/]+)\/?$/)?.[1];
  const slug = pathSlug ?? new URLSearchParams(location.search).get('slug');
  statusText.hidden = false;
  if (!isSlug(slug)) {
    fail(t.noTour,t.noTourAdvice);
    return;
  }
  fail(t.checkingOffer, t.loadingOffer);
  void getJson<{ tour?: unknown }>(tourEndpoint(slug,locale)).then(result => {
    if (!root.isConnected) return;
    if (!result) return fail(t.expiredTour,t.expiredAdvice);
    if (!isTour(result.tour)) throw new Error('Invalid tour response');
    const tour = result.tour;
    const destination = offerRegion(tour,locale);
    const title = statusTitle;
    title.textContent = tour.title;
    qs('[data-detail-destination]').textContent = destination;
    const summary = qs('[data-detail-summary]');
    if (tour.summary) {
      summary.textContent = tour.summary;
      summary.hidden = false;
    }
    const description=qs('[data-detail-description]');
    description.textContent = tour.description || tour.summary || t.detailsOnRequest;
    const sourceLanguage = root.querySelector<HTMLElement>('[data-source-language]');
    if (sourceLanguage && tour.contentLanguage!==locale) sourceLanguage.hidden=false;
    title.lang=summary.lang=tour.contentLanguage??'ru';
    if(tour.description||tour.summary) description.lang=tour.contentLanguage??'ru';
    const price=tourPrice(tour,locale);
    qs('[data-detail-price]').textContent = price;
    qs('[data-sticky-price]').textContent = price;
    const figure = qs('[data-detail-picture]');
    const image = figure.querySelector('img')!;
    const photo = tourImage(tour);
    image.src = photo.src;
    image.alt = photo.fromCatalog ? destination : '';
    const caption = qs('[data-detail-caption]');
    if (photo.fromCatalog) image.addEventListener('error', () => {
      image.src = TOUR_FALLBACK[tour.region];
      image.alt = '';
      caption.textContent = t.illustration;
    }, { once: true });
    caption.textContent = photo.fromCatalog ? t.tourPhoto : t.illustration;
    figure.hidden = false;
    const gallery=qs('[data-detail-gallery]');
    const galleryPaths=Array.isArray(tour.details?.images)?[...new Set(tour.details.images.filter(safeTourMedia))].filter(path=>path!==photo.src).slice(0,8):[];
    for(const path of galleryPaths){
      const item=add(gallery,'img');
      item.src=path;item.alt=destination;item.loading='lazy';item.decoding='async';
      item.addEventListener('error',()=>{item.remove();gallery.hidden=!gallery.childElementCount;},{once:true});
    }
    gallery.hidden=!gallery.childElementCount;
    const facts = qs('[data-detail-facts]');
    const values = [
      [t.direction, destination],
      [t.resort,tour.details?.resort],
      [t.hotel,tour.details?.hotelName],
      [t.tripStyle,STYLE_KEYS.some(style=>style===tour.details?.travelStyle) ? t[tour.details?.travelStyle as typeof STYLE_KEYS[number]] : ''],
      [t.room,tour.details?.roomCategory],
      [t.departureCity, tour.departureCity],
      [t.departDate, dateLabel(tour.departureDate,locale)],
      [t.duration, describeNights(tour.nights,locale)],
      [t.maxParty, typeof tour.travelersMax === 'number' && Number.isInteger(tour.travelersMax) && tour.travelersMax > 0 ? numberLabel(tour.travelersMax,locale) : ''],
      [t.hotelCategory, Number.isInteger(tour.hotelStars) && tour.hotelStars ? String(tour.hotelStars) + ' ★' : ''],
      [t.meal, tour.mealPlan],
    ];
    for (const [term, value] of values) {
      if (!value) continue;
      const row = add(facts, 'div');
      add(row, 'dt', term);
      add(row, 'dd', value);
    }
    const extras=qs('[data-detail-extras]');
    for(const [label,value] of [[t.flight,tour.details?.flightInfo],[t.included,tour.details?.includes],[t.extra,tour.details?.extras],[t.booking,tour.details?.bookingTerms]] as const){
      if (!value || Array.isArray(value) && !value.length) continue;
      add(extras,'h3',label);
      if(Array.isArray(value)){
        const items=add(extras,'ul');
        value.filter(v=>typeof v==='string'&&v.trim()).slice(0,30).forEach(v=>add(items,'li',v));
      } else add(extras,'p',value);
    }
    root.querySelectorAll<HTMLAnchorElement>('[data-tour-inquiry]').forEach(link => { link.href = tourInquiry(tour,locale); });
    const bookmark = qs<HTMLButtonElement>('[data-detail-save]');
    const refreshFavorites=() => {
      bookmark.textContent=saved.has(slug)?t.savedTour:t.saveTour;
      bookmark.setAttribute('aria-pressed',String(saved.has(slug)));
      root.querySelectorAll<HTMLButtonElement>('button[data-favorite]').forEach(button=>{
        const checked=saved.has(button.dataset.favorite??'');
        button.setAttribute('aria-pressed',String(checked));
        button.textContent=checked?'★':'☆';
      });
    };
    const onToggle=(item:Tour)=>{toggleTourFavorite(saved,item.slug);refreshFavorites();};
    bookmark.addEventListener('click',()=>onToggle(tour));
    refreshFavorites();
    const shareStatus=qs('[data-share-status]');
    qs<HTMLButtonElement>('[data-detail-share]').addEventListener('click',async ()=>{
      const share = { title: tour.title, url: new URL(tourPath(slug,locale),location.origin).href };
      shareStatus.hidden=true;
      if(typeof navigator.share==='function'){
        try { await navigator.share(share); return; } catch(error) { if(error instanceof Error&&error.name==='AbortError')return; }
      }
      try { await navigator.clipboard.writeText(share.url); shareStatus.textContent=t.copied; }
      catch { shareStatus.textContent=t.copyUnavailable; }
      shareStatus.hidden=false;
    });
    const relatedParams=new URLSearchParams({region:tour.region,limit:'4',lang:locale,sort:'date'});
    void getJson<CatalogResponse>(TOUR_API+'?'+relatedParams).then(data=>{
      if(!root.isConnected || !data || !Array.isArray(data.tours))return;
      const items=data.tours.filter(isTour).filter(item=>item.slug!==tour.slug).slice(0,3);
      if(!items.length)return;
      const list=qs('[data-related-list]');
      items.forEach(item=>fillCard(list,item,saved,onToggle,locale));
      qs('[data-related-tours]').hidden=false;
    }).catch(()=>undefined);
    document.title = tour.title + ' | Asman Travel';
    title.dataset.detailTitle = '';
    qs('[data-detail-title-slot]').replaceWith(title);
    status.hidden = true;
    body.hidden = false;
  }).catch(() => {
    if (root.isConnected) fail(t.detailError,t.detailErrorAdvice);
  });
}
