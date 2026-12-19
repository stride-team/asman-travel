import { add, dateLabel, describeNights, intInRange, isRegion, isSlug, isTour, REGIONS, toDate, tourImage, tourPrice } from './travel-model';
import type { Tour } from './travel-model';

const TOUR_API = '/api/v1/tours';
const PAGE_SIZE = 12;
const FAV_KEY = 'asman-saved-tours-v1';
const FAV_LIMIT = 12;

interface Search {
  region: string;
  departure: string;
  travelers: string;
  budget: string;
  sort: string;
}
interface CatalogResponse { tours?: unknown; total?: unknown; }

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
function readUrl(): Search {
  const params = new URLSearchParams(location.search);
  const [region, departure, travelers, budget, sort] = ['region', 'departure', 'travelers', 'budget', 'sort'].map(k => params.get(k) ?? '');
  return {
    region: isRegion(region) ? region : '',
    departure: toDate(departure) ? departure : '',
    travelers: intInRange(travelers, 1, 30) ? travelers : '',
    budget: intInRange(budget, 1, 999999999) ? budget : '',
    sort: sort === 'price' ? 'price' : 'soonest',
  };
}
function saveUrl(search: Search) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value && value !== 'soonest') params.set(key, value);
  }
  const query = params.toString();
  history.replaceState(history.state, '', location.pathname + (query ? '?' + query : '') + location.hash);
}
function searchParams(search: Search, hot: boolean, page: number) {
  const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE), sort: search.sort === 'price' ? 'price_asc' : 'date' });
  if (hot) params.set('hot', 'true');
  if (search.region) params.set('region', search.region);
  if (search.departure) params.set('dateFrom', search.departure);
  if (search.travelers) params.set('travelers', search.travelers);
  if (search.budget) {
    params.set('maxPrice', search.budget);
    params.set('currency', 'KGS');
  }
  return params;
}
function requestHref(search: Search) {
  const params = new URLSearchParams();
  if (search.region) params.set('region', search.region);
  if (search.departure) params.set('dates', dateLabel(search.departure));
  if (search.travelers) params.set('travelers', search.travelers);
  if (search.budget) params.set('budget', `до ${search.budget} сом`);
  const q = params.toString();
  return '/find/' + (q ? '?' + q : '');
}
async function getJson<T>(url: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(11000);
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Catalog is unavailable');
  return await response.json() as T;
}
function flightLabel(tour: Tour) {
  return [tour.departureCity, dateLabel(tour.departureDate)].filter(Boolean).join(' · ');
}
function fillCard(parent: HTMLElement, tour: Tour, saved: Set<string>, onToggle: (tour: Tour) => void) {
  const card = add(parent, 'article', '', 'at-tour-card');
  const picture = add(card, 'figure', '', 'at-tour-picture');
  const photo = tourImage(tour);
  const image = add(picture, 'img');
  image.src = photo.src;
  image.alt = photo.fromCatalog ? tour.destination || REGIONS[tour.region] : '';
  image.width = 640;
  image.height = 426;
  image.loading = 'lazy';
  image.decoding = 'async';
  if (photo.fromCatalog) image.addEventListener('error', () => {
    image.src = tourImage({ ...tour, image: '' }).src;
    image.alt = '';
    caption.textContent = 'Иллюстрация направления';
  }, { once: true });
  const caption = add(picture, 'figcaption', photo.fromCatalog ? 'Фото предложения' : 'Иллюстрация направления');
  const copy = add(card, 'div', '', 'at-tour-copy');
  const meta = add(copy, 'p', [REGIONS[tour.region], tour.destination].filter((x, i, all) => x && all.indexOf(x) === i).join(' / '), 'at-tour-meta');
  if (tour.hot) add(meta, 'span', 'Горящий', 'at-tour-hot');
  const h = add(copy, 'h3');
  const link = add(h, 'a', tour.title);
  link.href = '/tours/' + encodeURIComponent(tour.slug) + '/';
  if (tour.summary) add(copy, 'p', tour.summary, 'at-tour-summary');
  add(copy, 'p', [flightLabel(tour), describeNights(tour.nights)].filter(Boolean).join(' · '), 'at-tour-facts');
  const footer = add(copy, 'div', '', 'at-tour-actions');
  add(footer, 'strong', tourPrice(tour));
  const button = add(footer, 'button', saved.has(tour.slug) ? '★' : '☆', 'at-save');
  button.type = 'button';
  button.dataset.favorite = tour.slug;
  button.setAttribute('aria-label', 'Избранное: ' + tour.title);
  button.setAttribute('aria-pressed', String(saved.has(tour.slug)));
  button.addEventListener('click', () => onToggle(tour));
}
function countLabel(n: number) {
  const last = n % 10, tens = n % 100;
  return `${n} ${last === 1 && tens !== 11 ? 'предложение' : last >= 2 && last <= 4 && (tens < 12 || tens > 14) ? 'предложения' : 'предложений'}`;
}
export function mountCatalog(root: HTMLElement) {
  if (root.dataset.catalogReady) return;
  root.dataset.catalogReady = 'true';
  const qs = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const form = qs<HTMLFormElement>('[data-filters]');
  const tools = qs('[data-results-tools]');
  const list = qs('[data-tour-list]');
  const count = qs('[data-results-count]');
  const stateBox = qs('[data-catalog-state]');
  const stateTitle = qs('[data-state-title]');
  const stateText = qs('[data-state-text]');
  const clear = qs<HTMLButtonElement>('[data-clear]');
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
  let onlySaved = false;
  let page = 1;
  let request: AbortController | undefined;
  let isLoadingMore = false;

  function syncForm() {
    for (const key of ['region', 'departure', 'travelers', 'budget'] as const) {
      const field = form.elements.namedItem(key);
      if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) field.value = search[key];
    }
    sort.value = search.sort;
  }
  function showState(title: string, message: string, options: { canClear?: boolean; canRetry?: boolean; loading?: boolean } = {}) {
    stateBox.hidden = false;
    stateTitle.textContent = title;
    stateText.textContent = message;
    clear.hidden = !options.canClear;
    retry.hidden = !options.canRetry;
    requestLink.href = requestHref(search);
    requestLink.hidden = Boolean(options.loading);
  }
  function updateFavoriteControls() {
    favoriteCount.textContent = String(saved.size);
    toggle.setAttribute('aria-pressed', String(onlySaved));
    list.querySelectorAll<HTMLButtonElement>('[data-favorite]').forEach(button => {
      const checked = saved.has(button.dataset.favorite ?? '');
      button.setAttribute('aria-pressed', String(checked));
      button.textContent = checked ? '★' : '☆';
    });
  }
  function toggleSaved(tour: Tour) {
    if (saved.has(tour.slug)) saved.delete(tour.slug);
    else {
      const first = saved.values().next().value;
      if (saved.size >= FAV_LIMIT && first !== undefined) saved.delete(first);
      saved.add(tour.slug);
    }
    writeFavorites(saved);
    updateFavoriteControls();
    if (onlySaved) {
      // Keep focus stable when removing an item from the saved-only view.
      const from = list.querySelector<HTMLButtonElement>('[data-favorite="' + tour.slug + '"]');
      from?.closest('article')?.remove();
      const remaining = list.querySelectorAll('article').length;
      count.textContent = countLabel(remaining);
      if (!remaining) showState('Избранное пока пусто', 'Поставьте звёздочку у тура, который хотите сохранить.');
      toggle.focus({ preventScroll: true });
    }
  }
  async function loadFavoriteTours(signal: AbortSignal) {
    const results: Tour[] = [];
    const slugs = [...saved];
    // Batch requests so a large local selection never floods the service.
    for (let i = 0; i < slugs.length; i += 4) {
      const batch = await Promise.all(slugs.slice(i, i + 4).map(slug => getJson<{ tour?: unknown }>(TOUR_API + '/' + encodeURIComponent(slug), signal)));
      for (const data of batch) if (data && isTour(data.tour) && (!hot || data.tour.hot)) results.push(data.tour);
    }
    return results;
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
      more.textContent = 'Загрузка…';
    } else {
      page = 1;
      list.replaceChildren();
      more.hidden = true;
      count.hidden = false;
      count.textContent = 'Загружаем предложения…';
      showState('Загружаем каталог', 'Проверяем опубликованные предложения.', { loading: true });
    }
    try {
      let items: Tour[], total: number;
      if (onlySaved) {
        items = await loadFavoriteTours(controller.signal);
        total = items.length;
      } else {
        const data = await getJson<CatalogResponse>(TOUR_API + '?' + searchParams(search, hot, page), controller.signal);
        if (!data || !Array.isArray(data.tours)) throw new Error('Invalid catalog response');
        items = data.tours.filter(isTour);
        total = typeof data.total === 'number' && Number.isSafeInteger(data.total) && data.total >= items.length ? data.total : items.length;
      }
      if (controller.signal.aborted || !root.isConnected) return;
      if (!items.length && !append) {
        const filtered = Boolean(search.region || search.departure || search.travelers || search.budget);
        if (onlySaved) {
          showState('Нет доступных избранных туров', 'Выберите предложения из каталога. Туры с истёкшим сроком здесь не показываются.');
        } else if (filtered) {
          showState('Нет туров по этим параметрам', 'Попробуйте убрать один из фильтров или отправьте менеджеру запрос с вашими параметрами.', { canClear: true });
        } else if (hot) {
          showState('Сейчас нет горящих туров', 'Посмотрите общий каталог или оставьте заявку, чтобы обсудить подходящие даты и бюджет.');
        } else {
          showState('Сейчас нет опубликованных туров', 'Маршрут всё равно можно обсудить: расскажите менеджеру о поездке, которую планируете.');
        }
        count.textContent = 'Нет доступных предложений.';
        return;
      }
      stateBox.hidden = true;
      const oldCards = list.children.length;
      items.forEach(tour => fillCard(list, tour, saved, toggleSaved));
      if (append && items.length) list.children.item(oldCards)?.querySelector<HTMLElement>('h3 a')?.focus();
      count.textContent = list.children.length < total ? `Показано ${list.children.length} из ${total}` : countLabel(list.children.length);
      more.hidden = onlySaved || !items.length || list.children.length >= total;
    } catch {
      if (controller.signal.aborted || !root.isConnected) return;
      if (append) {
        page -= 1;
        moreError.hidden = false;
        moreError.textContent = 'Не удалось загрузить следующую страницу. Повторите попытку.';
      } else {
        showState('Не удалось загрузить каталог', 'Предложения сейчас недоступны. Попробуйте ещё раз или свяжитесь с агентством.', { canRetry: true });
        count.textContent = 'Ошибка загрузки каталога.';
      }
    } finally {
      if (!controller.signal.aborted) {
        isLoadingMore = false;
        more.disabled = false;
        more.textContent = 'Показать ещё';
      }
    }
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    search = {
      region: String(values.get('region') ?? ''),
      departure: String(values.get('departure') ?? ''),
      travelers: String(values.get('travelers') ?? ''),
      budget: String(values.get('budget') ?? ''),
      sort: sort.value,
    };
    if (search.departure && !toDate(search.departure)) {
      filterError.textContent = 'Проверьте дату вылета.';
      filterError.hidden = false;
      return;
    }
    filterError.hidden = true;
    onlySaved = false;
    updateFavoriteControls();
    saveUrl(search);
    void load();
  });
  sort.addEventListener('change', () => {
    search.sort = sort.value;
    onlySaved = false;
    updateFavoriteControls();
    saveUrl(search);
    void load();
  });
  clear.addEventListener('click', () => {
    search = { region: '', departure: '', travelers: '', budget: '', sort: 'soonest' };
    syncForm();
    saveUrl(search);
    void load();
  });
  toggle.addEventListener('click', () => {
    onlySaved = !onlySaved;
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
  form.hidden = tools.hidden = false;
  void load();
}
export function mountTourDetail(root: HTMLElement) {
  if (root.dataset.detailReady) return;
  root.dataset.detailReady = 'true';
  const qs = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const status = qs('[data-detail-status]');
  const statusTitle = qs('[data-detail-status-title]');
  const statusText = qs('[data-detail-status-text]');
  const body = qs('[data-detail-body]');
  function fail(title: string, text: string) {
    statusTitle.textContent = title;
    statusText.textContent = text;
  }
  const pathSlug = location.pathname.match(/^\/tours\/([^/]+)\/?$/)?.[1];
  const slug = pathSlug ?? new URLSearchParams(location.search).get('slug');
  status.hidden = false;
  if (!isSlug(slug)) {
    fail('Тур не выбран', 'Откройте предложение из каталога или отправьте заявку на индивидуальный подбор.');
    return;
  }
  void getJson<{ tour?: unknown }>(TOUR_API + '/' + encodeURIComponent(slug)).then(result => {
    if (!root.isConnected) return;
    if (!result) return fail('Предложение больше недоступно', 'Возможно, срок тура истёк. Посмотрите другие варианты в каталоге.');
    if (!isTour(result.tour)) throw new Error('Invalid tour response');
    const tour = result.tour;
    const destination = [REGIONS[tour.region], tour.destination].filter((x, i, all) => x && all.indexOf(x) === i).join(' / ');
    qs('[data-detail-title]').textContent = tour.title;
    qs('[data-detail-destination]').textContent = destination;
    const summary = qs('[data-detail-summary]');
    if (tour.summary) {
      summary.textContent = tour.summary;
      summary.hidden = false;
    }
    qs('[data-detail-description]').textContent = tour.description || tour.summary || 'Менеджер уточнит условия путешествия по запросу.';
    qs('[data-detail-price]').textContent = tourPrice(tour);
    const figure = qs('[data-detail-picture]');
    const image = figure.querySelector('img')!;
    const photo = tourImage(tour);
    image.src = photo.src;
    image.alt = photo.fromCatalog ? tour.destination || REGIONS[tour.region] : '';
    const caption = qs('[data-detail-caption]');
    if (photo.fromCatalog) image.addEventListener('error', () => {
      image.src = tourImage({ ...tour, image: '' }).src;
      image.alt = '';
      caption.textContent = 'Иллюстрация направления';
    }, { once: true });
    caption.textContent = photo.fromCatalog ? 'Фото предложения' : 'Иллюстрация направления';
    figure.hidden = false;
    const facts = qs('[data-detail-facts]');
    const values = [
      ['Направление', destination],
      ['Город вылета', tour.departureCity],
      ['Дата вылета', dateLabel(tour.departureDate)],
      ['Продолжительность', describeNights(tour.nights)],
      ['Максимум туристов', typeof tour.travelersMax === 'number' && Number.isInteger(tour.travelersMax) && tour.travelersMax > 0 ? String(tour.travelersMax) : ''],
      ['Категория отеля', Number.isInteger(tour.hotelStars) && tour.hotelStars ? String(tour.hotelStars) + ' ★' : ''],
      ['Питание', tour.mealPlan],
    ];
    for (const [term, value] of values) {
      if (!value) continue;
      const row = add(facts, 'div');
      add(row, 'dt', term);
      add(row, 'dd', value);
    }
    const params = new URLSearchParams({ region: tour.region, tour: tour.slug });
    if (dateLabel(tour.departureDate)) params.set('dates', dateLabel(tour.departureDate));
    root.querySelectorAll<HTMLAnchorElement>('[data-tour-inquiry]').forEach(link => { link.href = '/find/?' + params.toString(); });
    document.title = tour.title + ' | Asman Travel';
    status.hidden = true;
    body.hidden = false;
  }).catch(() => {
    if (root.isConnected) fail('Не удалось загрузить тур', 'Перезагрузите страницу, вернитесь в каталог или свяжитесь с агентством.');
  });
}
