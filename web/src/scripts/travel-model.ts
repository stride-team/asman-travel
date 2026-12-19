import type { Locale } from '../i18n/routes';
import { FUNNEL_INTL, funnelCopy } from '../i18n/funnel/copy';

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
  contentLanguage?: Locale;
  details?: {
    hotelName?: string;
    resort?: string;
    travelStyle?: string;
    roomCategory?: string;
    flightInfo?: string;
    includes?: string[];
    extras?: string[];
    bookingTerms?: string;
    images?: string[];
  };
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

const dateLocale = { ru: 'ru-RU', ky: FUNNEL_INTL.ky, en: FUNNEL_INTL.en } as const;
export const dateLabel = (value: unknown, locale: Locale = 'ru') => {
  const date = toDate(value);
  return date ? new Intl.DateTimeFormat(dateLocale[locale], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date) : '';
};

export const CURRENCIES = ['KGS', 'USD', 'EUR'] as const;
export type Currency = typeof CURRENCIES[number];
export const isCurrency = (value: unknown): value is Currency => typeof value === 'string' && CURRENCIES.some(code => code === value);

export function numberLabel(value: number, locale: Locale = 'ru') {
  return new Intl.NumberFormat(FUNNEL_INTL[locale], { maximumFractionDigits: 0 }).format(value);
}

export function currencyLabel(currency: Currency, locale: Locale = 'ru') {
  return currency === 'KGS' ? funnelCopy(locale).copy.currencyKgs : currency;
}

export function tourPrice(tour: Tour, locale: Locale = 'ru') {
  const t = funnelCopy(locale).copy;
  if (typeof tour.priceAmount !== 'number' || !Number.isFinite(tour.priceAmount) || tour.priceAmount <= 0 || !isCurrency(tour.priceCurrency)) return t.noPrice;
  const unit = tour.priceUnit === 'person' ? t.perPerson : tour.priceUnit === 'booking' ? t.perTour : '';
  return `${numberLabel(tour.priceAmount, locale)} ${currencyLabel(tour.priceCurrency, locale)}${unit}`;
}

export function safeTourMedia(value: unknown): value is string {
  // Render only locally served images to avoid third-party tracking.
  return typeof value === 'string' && /^\/media\/(?:[a-z\d_-]+\/)*[a-z\d_.-]+\.(?:avif|webp|jpe?g|png)$/i.test(value);
}

export function tourImage(tour: Tour) {
  if (safeTourMedia(tour.image)) return { src: tour.image, fromCatalog: true };
  const first = Array.isArray(tour.details?.images) ? tour.details.images.find(safeTourMedia) : undefined;
  return first ? { src: first, fromCatalog: true } : { src: TOUR_FALLBACK[tour.region], fromCatalog: false };
}

export function describeNights(value: unknown, locale: Locale = 'ru') {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return '';
  if (locale === 'ky') return `${numberLabel(value, locale)} түн`;
  if (locale === 'en') return `${numberLabel(value, locale)} ${value === 1 ? 'night' : 'nights'}`;
  const ten = value % 10;
  const hundred = value % 100;
  return `${numberLabel(value, locale)} ${hundred >= 11 && hundred <= 14 ? 'ночей' : ten === 1 ? 'ночь' : ten >= 2 && ten <= 4 ? 'ночи' : 'ночей'}`;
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
