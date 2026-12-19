import type { Locale } from './routes';
import { regionKeys } from '../data/asman-editorial';

export type EditorialLocale = Exclude<Locale, 'ru'>;
export type RegionKey = typeof regionKeys[number];
export const articleSlugs = ['budget', 'dates', 'packing', 'hotel', 'preparation'] as const;
export const serviceSlugs = ['trip-selection', 'hot-tours'] as const;
export type ArticleSlug = typeof articleSlugs[number];
export type ServiceSlug = typeof serviceSlugs[number];
export type Section = readonly [heading: string, ...paragraphs: string[]];

interface Region {
  name: string; title: string; intro: string; invitation: string;
  facets: readonly Section[]; faq: readonly Section[];
}
interface Article { title: string; topic: string; deck: string; sections: readonly Section[] }
interface Service { title: string; deck: string; sections: readonly Section[] }
interface EditorialCopy {
  breadcrumb: string; about: string; destinations: string; services: string; journal: string;
  reviews: string; privacy: string; contacts: string; notFound: string; illustration: string;
  find: string; offers: string; read: string; faq: string; start: string; catalog: string;
  contactMethods: string; profile: string; listing: string; mainAction: string; plan: string;
  locationNote: string; message: string; directory: string;
  aboutContent: { label: string; deck: string; sections: readonly Section[]; question: string; option: string };
  destinationIndex: { title: string; deck: string; note: string };
  serviceIndex: { title: string; deck: string; process: string; steps: readonly string[] };
  journalIndex: { title: string; deck: string; latest: string; latestLabel: string };
  reviewsContent: { title: string; deck: string; label: string; source: string; published: string };
  privacyContent: { title: string; deck: string; sections: readonly Section[] };
  contactsContent: { title: string; deck: string; action: string; description: string; openForm: string };
  missing: { title: string; deck: string; back: string };
  regions: Record<RegionKey, Region>;
  articles: Record<ArticleSlug, Article>;
  servicePages: Record<ServiceSlug, Service>;
}

const en = {
  breadcrumb: 'Breadcrumb', about: 'About us', destinations: 'Destinations', services: 'Services',
  journal: 'Travel Journal', reviews: 'Reviews', privacy: 'Privacy', contacts: 'Contact', notFound: 'Page not found',
  illustration: 'Travel illustration', find: 'Find a tour', offers: 'See offers', read: 'Read the guide',
  faq: 'Frequently asked questions', start: 'Where to start', catalog: 'Go to the catalogue',
  contactMethods: 'Ways to contact Asman Travel', profile: 'Open Instagram profile', listing: 'Open the 2GIS listing',
  mainAction: 'Start here', plan: 'Planning your trip', message: 'Message us', directory: 'Directory',
  locationNote: 'Check the current office address and opening hours with the agency before visiting.',
  aboutContent: {
    label: 'Meet the travel agency',
    deck: 'A good holiday starts with a question: how do you want to spend those days?',
    sections: [
      ['Your holiday first, options second', 'Asman Travel JLD helps you explore trips that fit your budget. Start with a destination, browse published offers, or tell us what you want to do if you haven’t chosen a place yet.', 'Dates, who’s travelling and what you can’t do without are a useful starting point. Confirm the availability and terms of a specific offer before booking.'],
      ['Compare what’s included', 'Put two offers side by side and compare dates, accommodation and extras as well as the advertised price. A less expensive option may leave costs outside the package.'],
    ],
    question: 'Where would you like to go?', option: 'Choose a destination or leave the choice open if you’d like some ideas.',
  },
  destinationIndex: {
    title: 'Where would you like to go?',
    deck: 'A quiet week by the sea or a trip built around new cities? Start with the kind of holiday you want.',
    note: 'The destination guides help you narrow the choice. They are not flight schedules or live availability.',
  },
  serviceIndex: {
    title: 'Plan a trip that fits',
    deck: 'You can come with firm dates or simply an idea of a holiday. We start with what you already know.',
    process: 'How to get started',
    steps: ['Describe the holiday you want and your budget.', 'Compare suitable options, terms and what’s included.', 'Check the final price and decide whether to book.'],
  },
  journalIndex: {
    title: 'The Travel Journal',
    deck: 'Practical guides for the decisions that shape a trip: dates, budget, accommodation and what to pack.',
    latest: 'Latest from the journal', latestLabel: 'Planning and practical tips',
  },
  reviewsContent: {
    title: 'Traveller reviews',
    deck: 'Read or leave a review through the agency listing on 2GIS.',
    label: 'Reviews at the source', source: 'Asman Travel on 2GIS', published: 'What travellers shared',
  },
  privacyContent: {
    title: 'What we ask for and why',
    deck: 'Tour planning only needs contact details and general information about the trip.',
    sections: [
      ['Enquiry data', 'The form asks for your name and phone number, as well as your destination, approximate dates, budget and party size. Any comment or selected tour is included in your enquiry.', 'Do not enter card details, identity document numbers or health information. These are not needed for a tour enquiry.'],
      ['Why it’s needed', 'The information lets Asman Travel reply and discuss possible trips. The form requires your consent before sending. You can browse the public pages and published tours without sending an enquiry.'],
      ['Favourites and external links', 'Your favourites may be saved in your browser. Remove the items in the catalogue or clear the site data in your browser settings. Instagram and 2GIS have their own privacy rules.'],
      ['Questions about an enquiry', 'Use the agency’s contact details to ask about correcting or deleting information you submitted. Please don’t post your phone number or enquiry details in public comments.'],
    ],
  },
  contactsContent: {
    title: 'Let’s talk about your trip',
    deck: 'Ask about dates and destinations. If you prefer to use the form, tell us your budget and how many people are travelling.',
    action: 'Request tour suggestions', description: 'Fill in a few details. You don’t need travel documents or payment information for a first enquiry.', openForm: 'Open the enquiry form',
  },
  missing: { title: 'This page is off the itinerary', deck: 'The address may have changed. Head back to the homepage or start with a destination.', back: 'Back to the homepage' },
  regions: {
    turkey: {
      name: 'Turkey', title: 'A holiday between mountains and sea',
      intro: 'Do you want a week by the water, or beach days mixed with long walks? Start with your ideal day rather than with a hotel name.',
      invitation: 'Would you rather be a short walk from the beach, find a family-size room or stay somewhere with places to explore nearby?',
      facets: [
        ['Days by the water', 'Check where the beach is, how to reach it and which facilities are included.'],
        ['Travelling with children', 'Share the ages of your children so you can discuss suitable rooms, meals and transport times.'],
        ['Beach and exploring', 'If you don’t want to stay at the hotel every day, look at what’s nearby and how long it takes to get there.'],
      ],
      faq: [
        ['Which dates are available?', 'Browse published offers or include a date range in your enquiry. Availability and final prices need to be confirmed before booking.'],
        ['How do I compare similar hotels?', 'Compare the room, location, meals, beach access and package details. Two equally priced options may include different services.'],
      ],
    },
    egypt: {
      name: 'Egypt', title: 'Warm days by the Red Sea',
      intro: 'A relaxed poolside break and a week of snorkelling call for different things. Decide how much time you want to spend in the water and what matters on shore.',
      invitation: 'Tell us whether an easy entry into the sea, access to a reef or the hotel grounds matter most.',
      facets: [
        ['At the beach', 'Ask about the walk to the beach, water access and any pier, especially when travelling with children.'],
        ['Beneath the surface', 'If snorkelling is the main reason for the trip, check reef access and the options available for your dates.'],
        ['Outside the hotel', 'Allow time to explore and check distances in advance. Don’t assume trips outside the resort are included.'],
      ],
      faq: [
        ['What matters with children?', 'Compare travel times, room arrangements, water access and meal options. Share your children’s ages when asking for a quote.'],
        ['Are excursions included?', 'That depends on the offer. Ask for a breakdown of what is included and what costs extra.'],
      ],
    },
    asia: {
      name: 'Asia', title: 'Tropical coast or city streets? Try both',
      intro: 'Some trips revolve around the islands and sea; others are about city walks, food and culture. If you haven’t chosen a country yet, describe the holiday you want.',
      invitation: 'How long are you willing to travel, how often would you move hotels, and how many days should stay free?',
      facets: [
        ['Island holidays', 'Look beyond the room and beach: getting to an island hotel can be a separate part of the journey.'],
        ['City breaks', 'Choose a neighbourhood that suits your pace: markets and museums, or quiet evenings and fewer transfers.'],
        ['City and coast', 'Allow a buffer between stops. Compare the time spent travelling as well as the total cost.'],
      ],
      faq: [
        ['Can I leave the country open?', 'Yes. Give an approximate date range and budget, and select the region without choosing a specific offer.'],
        ['How do I know whether the dates work?', 'Check separately for the specific resort. Weather, travel times and entry requirements vary by destination and route.'],
      ],
    },
    europe: {
      name: 'Europe', title: 'Cities you’ll want to walk through',
      intro: 'A weekend in one city is a different trip from a route across several countries. Choose a pace that leaves room both to explore and to relax.',
      invitation: 'Which cities or coastlines interest you? Let us know how flexible the dates are so the options can be compared.',
      facets: [
        ['One city', 'Choose a neighbourhood where you can begin the day on foot. Even on a short break, leave some time without a list of sights.'],
        ['By the coast', 'Check access to the shore and what is nearby. Not every seaside stay suits a beach holiday.'],
        ['More than one stop', 'Allow time for travel, check-in and changes. Taking one city off the list can give you a free day.'],
      ],
      faq: [
        ['What should I check before paying?', 'Confirm dates, cancellation terms and the package contents. Check official entry and transit rules for your nationality and route.'],
        ['Do I need fixed dates to ask?', 'An approximate period and a note about how far you can move the trip are enough to start. Prices and places depend on the booking date.'],
      ],
    },
  },
  articles: {
    budget: {
      title: 'How to compare tours when the budget is tight', topic: 'Budget',
      deck: 'A price on a card is not the cost of the whole trip. Here’s how to compare more fairly.',
      sections: [
        ['Compare like with like', 'Check whether the figure covers one person, two or the whole party. Compare dates, nights, room, meals, baggage and departure city before judging the price.'],
        ['Write down what the package leaves out', 'Allow for transport you need, meals outside the package, personal expenses, baggage and any charges for changing or cancelling.'],
        ['Keep a little room in the budget', 'Set a ceiling for the entire trip. If your dates are flexible, ask for nearby alternatives. Don’t pay until the terms are confirmed.'],
      ],
    },
    dates: {
      title: 'Choose travel dates without losing holiday time', topic: 'Itinerary',
      deck: 'Two seven-night offers can leave you with very different amounts of time on the ground.',
      sections: [
        ['Follow the trip day by day', 'Mark the airport journey, departure, connections, check-in and the return. Look at how many complete days you actually have.'],
        ['Say how flexible you are', 'Check whether you can move the departure by a few days. Compare total cost and travel time, not just the date on the card.'],
        ['Leave a free day', 'An unplanned day early in the trip makes it easier to recover from the journey or adapt to the weather.'],
      ],
    },
    packing: {
      title: 'What to prepare before departure', topic: 'Checklist',
      deck: 'A little preparation keeps documents, chargers and baggage rules from becoming last-minute problems.',
      sections: [
        ['Check documents and rules', 'Match names on the booking to the documents. Confirm entry, transit and baggage requirements with official sources and the carrier.'],
        ['Keep essentials available offline', 'Save booking confirmations, addresses and useful contacts somewhere you can reach without internet. Do not share passport details in public chats.'],
        ['Keep what you need nearby', 'Put documents, a charger and essential belongings where you can reach them. Ask your carrier what can go in your hand baggage.'],
      ],
    },
    hotel: {
      title: 'Choose the right hotel in Egypt', topic: 'Accommodation',
      deck: 'Start with what you’ll do every day: walk to the beach, snorkel, swim or spend time by the pool.',
      sections: [
        ['Check the location and access', 'Ask how to get between the room and the part of the resort you’ll use most. Beach descriptions don’t always tell you whether there’s a pier or a gradual entrance.'],
        ['Compare rooms, not just stars', 'Confirm the bedding, space for everyone, meals, noise and access arrangements. Look at recent traveller photos as well as the listing.'],
        ['Confirm what the price includes', 'Before paying, ask which meals and services are part of the offer and which would cost extra. Availability depends on the booking dates.'],
      ],
    },
    preparation: {
      title: 'Prepare for your first package holiday', topic: 'Practical guide',
      deck: 'Confirm the essentials before paying and keep them easy to find on the day of travel.',
      sections: [
        ['Get the terms in writing', 'Check the traveller names, dates, room, meals, baggage and cancellation terms. Ask for a breakdown of anything still unclear.'],
        ['Make a departure-day plan', 'Note when to leave, which airport and terminal you need, and how you will get to your accommodation. Do not assume onward transport is included.'],
        ['Know where to get help', 'Save the confirmation and contact details you may need offline. Check documents and local requirements for your actual route before leaving.'],
      ],
    },
  },
  servicePages: {
    'trip-selection': {
      title: 'Individual tour planning',
      deck: 'Share the destinations you are considering, when you can travel, who’s coming and how much you want to spend.',
      sections: [
        ['Start with your priorities', 'Give three details that would change your decision: the dates, the total budget and something the trip must include. If you’re open to places, say so.'],
        ['Compare the practical details', 'Talk through the travel time, room type, meals and included services, then compare possible extras or changes.'],
        ['Confirm before making any payment', 'A request is not a booking. Confirm availability, the full amount and conditions before you pay. Do not send documents or card details through the enquiry form.'],
      ],
    },
    'hot-tours': {
      title: 'Last-minute offers',
      deck: 'If you have flexible dates, start with published offers. A listing is an option to check, not a reservation.',
      sections: [
        ['Check your date window', 'Know how soon you can leave and how flexible your return date is. Review the departure city, nights and occupancy alongside the price.'],
        ['Compare the whole trip', 'Ask what’s included and which parts cost extra. Confirm the currency and whether the figure is per person or for the complete booking.'],
        ['No offer for your dates?', 'Try a different date range or contact the agency about your budget and priorities. There’s no reason to book an option that doesn’t fit.'],
      ],
    },
  },
} as const satisfies EditorialCopy;

const ky = {
  breadcrumb: 'Навигация жолу', about: 'Биз жөнүндө', destinations: 'Багыттар', services: 'Кызматтар',
  journal: 'Саякат журналы', reviews: 'Пикирлер', privacy: 'Купуялык', contacts: 'Байланыш', notFound: 'Барак табылган жок',
  illustration: 'Саякат иллюстрациясы', find: 'Тур тандоо', offers: 'Сунуштарды көрүү', read: 'Макаланы окуу',
  faq: 'Көп берилген суроолор', start: 'Эмнеден баштоо керек?', catalog: 'Каталогго өтүү',
  contactMethods: 'Asman Travel менен байланышуу жолдору', profile: 'Instagram профилин ачуу', listing: '2ГИС карточкасын ачуу',
  mainAction: 'Биринчи кадам', plan: 'Саякатты пландоо', message: 'Кабар жазыңыз', directory: 'Маалымдама',
  locationNote: 'Келүүдөн мурун агенттиктен кеңсенин дарегин жана иш убактысын тактап алыңыз.',
  aboutContent: {
    label: 'Туристтик агенттик жөнүндө',
    deck: 'Жакшы эс алуу мейманкана тандоодон эмес, «Бул күндөрдү кантип өткөргүм келет?» деген суроодон башталат.',
    sections: [
      ['Адегенде сиз каалаган эс алуу, андан кийин варианттар', 'Asman Travel JLD бюджетиңизге ылайык тур тандоого жардам берет. Алгач багыттарды, жарыяланган сунуштарды карасаңыз болот. Багытты чече элек болсоңуз, кандай эс алууну каалаганыңызды айтыңыз.', 'Так же болжолдуу күндөрдү, канча адам барарын жана эң маанилүү шарттарды белгилеңиз. Брондоодон мурун орун бар экенин жана шарттарды тактаңыз.'],
      ['Турга эмне кирерин салыштырыңыз', 'Бааны гана эмес, күндөрдү, жайгашууну жана кошумча төлөмдөрдү да салыштырыңыз. Арзан көрүнгөн вариантта керектүү кызматтар өзүнчө төлөнүшү мүмкүн.'],
    ],
    question: 'Кайда баргыңыз келет?', option: 'Багытты тандаңыз же бир нече вариантты карап чыгуу үчүн тандоону ачык калтырыңыз.',
  },
  destinationIndex: {
    title: 'Кайда саякаттайбыз?',
    deck: 'Деңиз жээгинде тынч эс алууну каалайсызбы же жаңы шаарларды кыдыргыңыз келеби? Өзүңүзгө жакын эс алуу түрүнөн баштаңыз.',
    note: 'Багыттар боюнча маалымат тандоого жардам берет. Ал каттамдардын жадыбалы же бош орундар тууралуу маалымат эмес.',
  },
  serviceIndex: {
    title: 'Сизге ылайык тур тандоо',
    deck: 'Так күндөрдү белгилеп келсеңиз да, деңизге баруу оюн жаңы эле ойлосоңуз да болот. Саякат тууралуу билип турган нерселерден баштайбыз.',
    process: 'Кантип баштоо керек?',
    steps: ['Каалаган эс алууңузду жана болжолдуу бюджетти айтыңыз.', 'Ылайыктуу варианттарды, шарттарды жана турга кирген кызматтарды салыштырыңыз.', 'Акыркы бааны тактап, брондоо тууралуу чечим кабыл алыңыз.'],
  },
  journalIndex: {
    title: 'Саякат журналы',
    deck: 'Саякатты даярдоодогу негизги суроолор: күндөр, бюджет, жашай турган жер жана ала турган буюмдар.',
    latest: 'Журналдагы жаңы макалалар', latestLabel: 'Пландоо боюнча кеңештер',
  },
  reviewsContent: {
    title: 'Саякатчылардын пикирлери',
    deck: 'Агенттиктин 2ГИС карточкасынан пикирлерди окусаңыз же өз пикириңизди калтырсаңыз болот.',
    label: 'Пикирлердин булагы', source: 'Asman Travel 2ГИСте', published: 'Саякатчылар бөлүшкөн пикирлер',
  },
  privacyContent: {
    title: 'Кандай маалымат сурайбыз жана эмне үчүн?',
    deck: 'Тур тандоо үчүн байланыш маалыматы жана саякат тууралуу жалпы маалымат жетиштүү.',
    sections: [
      ['Өтүнмөдөгү маалымат', 'Форма атыңызды, телефон номериңизди, багытты, болжолдуу күндөрдү, бюджетиңизди жана канча адам саякатка чыгарын сурайт. Комментарий жазсаңыз же белгилүү бир турду тандасаңыз, булар да өтүнмөгө кирет.', 'Документтин номерин, төлөм картасынын же ден соолукка байланыштуу маалыматты жазбаңыз. Булар тур тандоо үчүн керектелбейт.'],
      ['Маалымат эмне үчүн керектелет?', 'Маалымат Asman Travel сиз менен байланышып, варианттарды талкуулашы үчүн керектелет. Жөнөтүүдөн мурун форма макулдугуңузду сурайт. Ачык барактарды жана жарыяланган турларды өтүнмө бербей эле көрө аласыз.'],
      ['Тандалгандар жана тышкы шилтемелер', 'Тандалган турлар браузериңизде сакталышы мүмкүн. Аларды каталогдон алып салыңыз же браузердин жөндөөлөрүнөн сайттын маалыматтарын тазалаңыз. Instagram жана 2ГИСке өткөндө алардын эрежелери колдонулат.'],
      ['Өтүнмө боюнча суроолор', 'Жөнөткөн маалыматыңызды тактоо, оңдоо же өчүрүү үчүн Asman Travel менен байланышыңыз. Телефон номериңизди же өтүнмөнүн чоо-жайын ачык комментарийлерде жазбаңыз.'],
    ],
  },
  contactsContent: {
    title: 'Саякат тууралуу сүйлөшөлү',
    deck: 'Багыт же күндөр тууралуу сураңыз. Форманы колдонсоңуз, бюджетти жана канча киши барарын белгилеңиз.',
    action: 'Тур тандоого өтүнмө калтырыңыз', description: 'Бир нече талааны толтуруңуз. Биринчи кайрылуу үчүн документтердин же төлөмдүн маалыматы талап кылынбайт.', openForm: 'Өтүнмө формасын ачуу',
  },
  missing: { title: 'Бул барак маршрутта жок', deck: 'Дарек өзгөргөн болушу мүмкүн. Башкы бетке кайтыңыз же багыттардан баштаңыз.', back: 'Башкы бетке кайтуу' },
  regions: {
    turkey: {
      name: 'Түркия', title: 'Деңиз менен тоолордун ортосунда эс алуу',
      intro: 'Бир жума суу жээгинде болгуңуз келеби же пляжды узак сейилдөө менен алмаштыргыңыз келеби? Мейманкананын атынан эмес, өзүңүз каалаган күндөн баштаңыз.',
      invitation: 'Пляжга жакындык, үй-бүлөгө ылайыктуу бөлмө же сейилдегенге ыңгайлуу жер: кайсынысы сиз үчүн маанилүү?',
      facets: [
        ['Суу жээгиндеги күндөр', 'Пляж кайда экенин, ал жакка кантип барууга болорун жана баага кайсы кызматтар кирерин тактаңыз.'],
        ['Балдар менен саякат', 'Балдардын жашын айтыңыз. Бул ылайыктуу бөлмөнү, тамактанууну жана жолдун ыңгайлуулугун талкуулоого жардам берет.'],
        ['Деңиз жана сейилдөө', 'Мейманканада гана калгыңыз келбесе, жакын жерде эмнелер бар экенин жана жолго канча убакыт кетерин караңыз.'],
      ],
      faq: [
        ['Кайсы күндөрү барса болот?', 'Жарыяланган турларды караңыз же өтүнмөгө болжолдуу күндөрдү жазыңыз. Брондоодон мурун бош орунду жана акыркы бааны тактаңыз.'],
        ['Окшош эки мейманкананы кантип салыштырабыз?', 'Бөлмөнү, жайгашкан жерин, тамактанууну, пляжга барууну жана пакетке кирген кызматтарды салыштырыңыз. Бирдей баа бирдей шартты билдирбейт.'],
      ],
    },
    egypt: {
      name: 'Египет', title: 'Кызыл деңиздин жээгиндеги жылуу күндөр',
      intro: 'Бассейндин жанында эс алуу менен маска тагынып, суу астын көрүүнүн шарттары ар башка. Деңизде канча убакыт өткөрөрүңүздү жана жээкте эмне маанилүү экенин ойлонуңуз.',
      invitation: 'Сууга жай кирүү, коралл рифине жетүү же мейманкананын аймагы маанилүүбү?',
      facets: [
        ['Жээктеги эс алуу', 'Сууга кантип кирерин, пирс бар-жогун жана пляжга чейинки аралыкты сураңыз. Бул балдар менен барганда өзгөчө маанилүү.'],
        ['Суу астындагы дүйнө', 'Максат снорклинг болсо, рифке кантип жетүүгө болорун жана сиздин күндөрүңүзгө кайсы варианттар туура келерин тактаңыз.'],
        ['Мейманканадан тышкары', 'Сейилдөөгө убакыт калтырып, аралыктарды алдын ала караңыз. Турга кирбеген жүрүүлөрдү өзүнчө пландаңыз.'],
      ],
      faq: [
        ['Балдар менен барганда эмнеге көңүл бурабыз?', 'Жолдун ыңгайлуулугун, бөлмөнү, сууга кирүүнү жана тамактанууну салыштырыңыз. Конкреттүү вариант үчүн балдардын жашын айтыңыз.'],
        ['Экскурсиялар баага киреби?', 'Бул сунуштан көз каранды. Пакетке кирген жана өзүнчө төлөнгөн кызматтардын тизмесин сураңыз.'],
      ],
    },
    asia: {
      name: 'Азия', title: 'Тропикпи же шаарбы? Экөөнү тең тандаса болот',
      intro: 'Бирөөлөр аралдарга жана деңизге, башкалар шаар кыдырып, жаңы даамдарды татууга барышат. Өлкөнү тандай элек болсоңуз, эмне кылгыңыз келерин айтыңыз.',
      invitation: 'Жолго канча убакыт бөлөсүз? Мейманкананы алмаштыргыңыз келеби? Канча күндү эркин калтыргыңыз келет?',
      facets: [
        ['Аралдагы эс алуу', 'Бөлмө менен пляжды гана эмес, мейманканага кантип жетериңизди да караңыз. Аралга жетүү өзүнчө жол болушу мүмкүн.'],
        ['Шаар кыдыруу', 'Районду өзүңүздүн темпиңизге ылайык тандаңыз: базарлар жана музейлер же тынч кечтер жана аз жол жүрүү.'],
        ['Шаар жана жээк', 'Эки форматты айкалыштырсаңыз, ортодогу жолго убакыт калтырыңыз. Бааны гана эмес, жолго кеткен убакытты да караңыз.'],
      ],
      faq: [
        ['Өлкөнү тандабай эле кайрылса болобу?', 'Ооба. Өтүнмөдө аймакты, болжолдуу күндөрдү жана бюджетти белгилеп, конкреттүү турду тандабай койсоңуз болот.'],
        ['Күндөр туура келерин кантип билебиз?', 'Ар бир курорт үчүн өзүнчө тактаңыз. Аба ырайы, жолдун узактыгы жана кирүү эрежелери маршрутка жараша айырмаланат.'],
      ],
    },
    europe: {
      name: 'Европа', title: 'Жөө кыдыргың келген шаарлар',
      intro: 'Бир шаарда дем алыш өткөрүү менен бир нече өлкөнү кыдыруу эки башка саякат. Кыдырып да, эс алып да жетишчү темпти тандаңыз.',
      invitation: 'Кызыккан шаарларды же жээкти белгилеңиз. Күндөрдү канчалык жылдыра аларыңызды айтсаңыз, варианттарды салыштыруу жеңилдейт.',
      facets: [
        ['Бир шаар', 'Күнүңүздү жөө баштоо ыңгайлуу болгон районду тандаңыз. Кыска сапарда да алдын ала пландалбаган убакыт калтырыңыз.'],
        ['Деңиз боюнда', 'Жээкке жетүү канчалык ыңгайлуу экенин жана айланасында эмне бар экенин караңыз. Деңизге жакын ар бир мейманкана пляждык эс алууга ылайыктуу эмес.'],
        ['Бир нече аялдама', 'Жолго, отурукташууга жана унаа алмаштырууга убакыт кошуңуз. Бир шаарды калтырып кетүү кээде бир бош күн берет.'],
      ],
      faq: [
        ['Төлөөдөн мурун эмнени текшерүү керек?', 'Күндөрдү, жокко чыгаруу шарттарын жана турдун курамын тактаңыз. Жарандыгыңызга жана маршрутуңузга тиешелүү документ талаптарын расмий булактан текшериңиз.'],
        ['Так күндөрсүз варианттарды караса болобу?', 'Болжолдуу мезгилди жана сапарды канча күнгө жылдыра аларыңызды айтыңыз. Баа менен бош орундар брондоо учурунда такталат.'],
      ],
    },
  },
  articles: {
    budget: {
      title: 'Бюджет чектелүү болсо, турларды кантип салыштырабыз?', topic: 'Бюджет',
      deck: 'Карточкадагы баа бүт сапардын чыгымын көрсөтпөйт. Толук чыгымды эсептеп көрүңүз.',
      sections: [
        ['Бирдей шарттарды салыштырыңыз', 'Баа бир адамгабы, эки адамгабы же бүт топко эсептелгенин тактаңыз. Күндөрдү, түндөрдүн санын, бөлмөнү, тамактанууну, багажды жана учуп кетүүчү шаарды салыштырыңыз.'],
        ['Маанилүү кошумча чыгымдарды жазыңыз', 'Керектүү жол кирени, пакетке кирбеген тамакты, багажды, жеке чыгымдарды жана өзгөртүү же жокко чыгаруу төлөмдөрүн кошуңуз.'],
        ['Бюджетке бир аз запас калтырыңыз', 'Брондоого гана эмес, бүт сапарга сарптай ала турган чекти белгилеңиз. Күндөр ийкемдүү болсо, жакын күндөрдүн баасын да сураңыз. Шарттарын тактамайынча төлөбөңүз.'],
      ],
    },
    dates: {
      title: 'Күндөрдү туура тандап, эс алуу убактысын кантип сактайбыз?', topic: 'Маршрут',
      deck: 'Жети түндүк эки турда жеринде өткөрө турган убакыт айырмаланышы мүмкүн.',
      sections: [
        ['Жолду күн боюнча карап чыгыңыз', 'Аэропортко чейинки жолду, учууну, унаа алмаштырууну, мейманканага кирүүнү жана кайтууну белгилеңиз. Толук эс алуу күндөрүн санаңыз.'],
        ['Күндөр канчалык ийкемдүү экенин белгилеңиз', 'Учуу күнүн бир нече күнгө жылдырууга болорун караңыз. Жалпы бааны жана жолго кеткен убакытты кошо салыштырыңыз.'],
        ['Бош күн калтырыңыз', 'Сапардын башында пландалбаган бир күн жолдон кийин эс алууга же аба ырайына жараша планды өзгөртүүгө жардам берет.'],
      ],
    },
    packing: {
      title: 'Учууга чейин эмнелерди даярдоо керек?', topic: 'Текшерүү тизмеси',
      deck: 'Документ, кубаттагыч жана багаж тууралуу акыркы мүнөттө эстебеш үчүн кыскача тизме.',
      sections: [
        ['Документтерди жана эрежелерди текшериңиз', 'Брондогу аты-жөнү документке дал келиши керек. Кирүү, транзит жана багаж талаптарын расмий булактан жана ташуучудан тактаңыз.'],
        ['Керектүү маалыматты интернетсиз ачылгандай сактаңыз', 'Бронду тастыктаган файлдарды, жашай турган даректи жана байланыш маалыматтарын жүктөп алыңыз. Паспорт маалыматын ачык чатка жибербеңиз.'],
        ['Жолдо керектүү буюмдарды кол жетер жерге салыңыз', 'Документтерди, кубаттагычты жана зарыл буюмдарды өзүнчө кармаңыз. Кол жүгүндөгү чектөөлөрдү авиакомпаниядан тактаңыз.'],
      ],
    },
    hotel: {
      title: 'Египетте мейманкананы кантип тандайбыз?', topic: 'Жайгашуу',
      deck: 'Күн сайын эмне кылаарыңыздан баштаңыз: пляжда болосузбу, суу астын көрөсүзбү же бассейнде эс аласызбы?',
      sections: [
        ['Жайгашкан жерин жана жетүү жолун караңыз', 'Бөлмөдөн эң көп бара турган жерге кантип жетериңизди сураңыз. Пляждын сүрөттөмөсүнөн сууга жай кирүүгө болорун же пирс керектигин дайыма биле албайсыз.'],
        ['Жылдызын гана эмес, бөлмөсүн салыштырыңыз', 'Керебеттерди, канча киши батаарын, тамактанууну жана ызы-чуу деңгээлин тактаңыз. Расмий сүрөттөрдөн тышкары саякатчылардын акыркы сүрөттөрүн да караңыз.'],
        ['Баага эмнелер кирерин тактаңыз', 'Төлөөдөн мурун тамактануу жана башка кызматтардын кайсынысы пакетке кирерин, кайсынысы өзүнчө төлөнөрүн сураңыз. Бош орундар күндөргө жараша болот.'],
      ],
    },
    preparation: {
      title: 'Биринчи турга даярдануу', topic: 'Практикалык кеңештер',
      deck: 'Негизги шарттарды төлөөгө чейин тактап, керектүү маалыматты жолдо оңой табылгандай сактаңыз.',
      sections: [
        ['Шарттарды жазуу түрүндө тактаңыз', 'Аты-жөндөрдү, күндөрдү, бөлмөнү, тамактанууну, багажды жана жокко чыгаруу шарттарын текшериңиз. Түшүнүксүз төлөмдөрдү өзүнчө сураңыз.'],
        ['Учуп кетүүчү күнгө план түзүңүз', 'Үйдөн качан чыгарыңызды, аэропортту, терминалды жана мейманканага жетүү жолун белгилеңиз. Унаа кызматы турга сөзсүз кирет деп ойлобоңуз.'],
        ['Кайда кайрыларыңызды билиңиз', 'Керектүү тастыктоолорду жана байланыштарды интернетсиз ача тургандай сактаңыз. Учууга чейин өзүңүздүн маршрутуңуз боюнча документ талаптарын тактаңыз.'],
      ],
    },
  },
  servicePages: {
    'trip-selection': {
      title: 'Жеке тур тандоо',
      deck: 'Карап жаткан багыттарды, саякатка чыга турган күндөрдү, канча киши барарын жана болжолдуу бюджетти белгилеңиз.',
      sections: [
        ['Артыкчылыктарыңызды айтыңыз', 'Тандооңузга таасир эте турган үч нерсени айтыңыз: күндөр, толук бюджет жана сөзсүз болушу керек болгон шарт. Багытты так чече элек болсоңуз, аны да белгилеңиз.'],
        ['Практикалык шарттарды салыштырыңыз', 'Жолго кеткен убакытты, бөлмөнү, тамактанууну жана баага кирген кызматтарды тактаңыз. Кошумча төлөмдөрдү да салыштырыңыз.'],
        ['Төлөөгө чейин тактаңыз', 'Өтүнмө брондоо эмес. Төлөөдөн мурун бош орунду, толук бааны жана шарттарды тактаңыз. Формага документ же банк картасынын маалыматын жазбаңыз.'],
      ],
    },
    'hot-tours': {
      title: 'Жакынкы күндөргө турлар',
      deck: 'Күндөрүңүз ийкемдүү болсо, жарыяланган сунуштардан баштаңыз. Жарыя брондоо болуп эсептелбейт.',
      sections: [
        ['Мүмкүн болгон күндөрдү тактаңыз', 'Качан эрте учуп кете аларыңызды жана кайтуу күнүн канчалык жылдыра аларыңызды белгилеңиз. Баа менен кошо учуп кетүүчү шаарды, түндөрдү жана бөлмөнүн шарттарын караңыз.'],
        ['Бүт сапарды салыштырыңыз', 'Кайсы кызматтар баага кирип, кайсынысы өзүнчө төлөнөрүн сураңыз. Валютаны жана баа бир адамгабы же бүт тургабы, тактаңыз.'],
        ['Күндөрүңүзгө сунуш жокпу?', 'Башка күндөрдү караңыз же агенттикке бюджетти жана талаптарыңызды жазыңыз. Ылайыксыз вариантты шашылыш брондоонун кереги жок.'],
      ],
    },
  },
} as const satisfies EditorialCopy;

export const editorialCopy: Record<EditorialLocale, EditorialCopy> = { ky, en };
