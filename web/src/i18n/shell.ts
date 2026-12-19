import type { Locale } from './routes';

const ru = {
  title: 'Asman Travel | Подбор туров · Кыргызстан',
  description: 'Asman Travel поможет подобрать путешествие под твой бюджет. Турция, Египет, Азия и Европа.',
  skip: 'К содержимому', brandLabel: 'Asman Travel, главная', brandSubline: 'ПОДБОР ТУРОВ · КЫРГЫЗСТАН',
  slogan: 'Улетишь дешевле, чем думаешь.',
  primaryNavigation: 'Основная навигация', mobileNavigation: 'Мобильная навигация',
  menuLabel: 'Навигация сайта', menu: 'Меню', languages: 'Выбрать язык',
  home: 'Главная', destinations: 'Направления', tours: 'Туры', services: 'Услуги', about: 'О нас',
  contacts: 'Контакты', find: 'Подобрать тур', hot: 'Горящие туры',
  explore: 'Исследовать', sections: 'Разделы сайта', catalog: 'Каталог туров', journal: 'Журнал',
  agency: 'Агентство', aboutFull: 'О компании', agencyNav: 'Об агентстве и контактах',
  reviews: 'Отзывы', connect: 'На связи', privacy: 'Политика конфиденциальности', map: '2ГИС',
} as const;

type ShellStrings = { [Key in keyof typeof ru]: string };

export const shellText = {
  ru,
  ky: {
    title: 'Asman Travel | Тур тандоо · Кыргызстан',
    description: 'Asman Travel бюджетиңизге ылайык саякат тандоого жардам берет. Түркия, Египет, Азия жана Европа.',
    skip: 'Мазмунга өтүү', brandLabel: 'Asman Travel, башкы бет', brandSubline: 'ТУР ТАНДОО · КЫРГЫЗСТАН',
    slogan: 'Саякат сиз ойлогондон арзан.',
    primaryNavigation: 'Негизги навигация', mobileNavigation: 'Мобилдик навигация',
    menuLabel: 'Сайттын навигациясы', menu: 'Меню', languages: 'Тилди тандаңыз',
    home: 'Башкы бет', destinations: 'Багыттар', tours: 'Турлар', services: 'Кызматтар', about: 'Биз жөнүндө',
    contacts: 'Байланыш', find: 'Тур тандоо', hot: 'Ыкчам сунуштар',
    explore: 'Изилдөө', sections: 'Сайттын бөлүмдөрү', catalog: 'Турлар каталогу', journal: 'Журнал',
    agency: 'Агенттик', aboutFull: 'Агенттик жөнүндө', agencyNav: 'Агенттик жана байланыш',
    reviews: 'Пикирлер', connect: 'Байланыш', privacy: 'Купуялык саясаты', map: '2ГИС',
  },
  en: {
    title: 'Asman Travel | Tour planning · Kyrgyzstan',
    description: 'Plan a trip to suit your budget with Asman Travel. Explore Turkey, Egypt, Asia and Europe.',
    skip: 'Skip to content', brandLabel: 'Asman Travel, home', brandSubline: 'TOUR PLANNING · KYRGYZSTAN',
    slogan: 'Fly for less than you think.',
    primaryNavigation: 'Primary navigation', mobileNavigation: 'Mobile navigation',
    menuLabel: 'Site navigation', menu: 'Menu', languages: 'Choose language',
    home: 'Home', destinations: 'Destinations', tours: 'Tours', services: 'Services', about: 'About',
    contacts: 'Contact', find: 'Find a tour', hot: 'Last-minute tours',
    explore: 'Explore', sections: 'Explore the site', catalog: 'Tour catalogue', journal: 'Journal',
    agency: 'Agency', aboutFull: 'About us', agencyNav: 'Agency and contact',
    reviews: 'Reviews', connect: 'Get in touch', privacy: 'Privacy policy', map: '2GIS',
  },
} as const satisfies Record<Locale, ShellStrings>;
