export const REGIONS = {
  turkey: 'Турция',
  egypt: 'Египет',
  asia: 'Азия',
  europe: 'Европа',
} as const;
export type Region = keyof typeof REGIONS;
export const TOUR_FALLBACK: Record<Region, string> = {
  turkey: '/media/turkey.webp',
  egypt: '/media/egypt.webp',
  asia: '/media/asia.webp',
  europe: '/media/europe.webp',
};
export interface Tour {
  slug: string;
  title: string;
  region: Region;
  destination: string;
  summary: string;
  description: string;
  departureCity: string;
  departureDate: string | null;
  nights: number | null;
  travelersMax: number | null;
  priceAmount: number | null;
  priceCurrency: 'KGS' | 'USD' | 'EUR' | '';
  priceUnit: 'person' | 'booking' | '';
  mealPlan: string;
  hotelStars: number | null;
  image: string;
  hot: boolean;
}

export function isRegion(value: unknown): value is Region {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(REGIONS, value);
}

export const isSlug = (value: unknown): value is string => typeof value === 'string' &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 100;

export function isTour(value: unknown): value is Tour {
  if (!value || typeof value !== 'object') return false;
  const tour = value as Partial<Tour>;
  return isSlug(tour.slug) && isRegion(tour.region) && typeof tour.title === 'string' && Boolean(tour.title.trim());
}

export const intInRange = (value: string, min: number, max: number) =>
  /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) >= min && Number(value) <= max;

export const toDate = (value: unknown) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T12:00:00.000Z');
  return Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value ? null : date;
};

const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const dateLabel = (value: unknown) => {
  const date = toDate(value);
  return date ? dateFormat.format(date) : '';
};
const numbers = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const currencyNames = { KGS: 'сом', USD: 'USD', EUR: 'EUR' } as const;

export function tourPrice(tour: Tour) {
  if (!Number.isFinite(tour.priceAmount) || typeof tour.priceAmount !== 'number' || tour.priceAmount <= 0 ||
      !Object.prototype.hasOwnProperty.call(currencyNames, tour.priceCurrency)) return 'По запросу';
  const unit = tour.priceUnit === 'person' ? ' / чел.' : tour.priceUnit === 'booking' ? ' / за тур' : '';
  return `${numbers.format(tour.priceAmount)} ${currencyNames[tour.priceCurrency as keyof typeof currencyNames]}${unit}`;
}
export function tourImage(tour: Tour) {
  // The renderer accepts only locally served media paths. Remote URLs, even if
  // present in a CMS response, cannot load third-party tracking on this page.
  const local = typeof tour.image === 'string' && /^\/media\/(?:[a-z\d_-]+\/)*[a-z\d_.-]+\.(?:avif|webp|jpe?g|png)$/i.test(tour.image);
  return local ? { src: tour.image, fromCatalog: true } : { src: TOUR_FALLBACK[tour.region], fromCatalog: false };
}
export function describeNights(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return '';
  const ten = value % 10;
  const hundred = value % 100;
  return `${value} ${hundred >= 11 && hundred <= 14 ? 'ночей' : ten === 1 ? 'ночь' : ten >= 2 && ten <= 4 ? 'ночи' : 'ночей'}`;
}

export function add<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement, tag: K, value?: string, className?: string,
) {
  const element = document.createElement(tag);
  if (value) element.textContent = value;
  if (className) element.className = className;
  parent.append(element);
  return element;
}
