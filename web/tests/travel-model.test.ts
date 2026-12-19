import { describe, expect, it } from 'vitest';
import { dateLabel, describeNights, intInRange, isRegion, isSlug, isTour, toDate, tourImage, tourPrice, type Tour } from '../src/scripts/travel-model';
const tour: Tour = {
  slug: 'fixture-tour', title: 'Локальная проверка', region: 'turkey',
  destination: 'Турция', summary: '', description: '', departureCity: '',
  departureDate: null, nights: null, travelersMax: null, priceAmount: null,
  priceCurrency: '', priceUnit: '', mealPlan: '', hotelStars: null, image: '', hot: false,
};

describe('travel catalog logic', () => {
  it('accepts only known regions and well-formed tour identifiers', () => {
    expect(isRegion('europe')).toBe(true);
    expect(isRegion('constructor')).toBe(false);
    expect(isSlug('new-tour-2')).toBe(true);
    expect(isSlug('new tour')).toBe(false);
    expect(isTour(tour)).toBe(true);
    expect(isTour({...tour,title:' '})).toBe(false);
  });
  it('rejects impossible or ambiguous dates', () => {
    expect(toDate('2028-02-29')?.toISOString().slice(0,10)).toBe('2028-02-29');
    expect(toDate('2027-02-29')).toBeNull();
    expect(dateLabel('29/02/2028')).toBe('');
    expect(dateLabel(null)).toBe('');
  });
  it('validates traveler counts as bounded integers', () => {
    expect(['1','30','31','1e1','2.5','0'].map(value => intInRange(value,1,30)))
      .toEqual([true,true,false,false,false,false]);
  });
  it('does not display a fabricated price or a unit that was not supplied', () => {
    expect(tourPrice(tour)).toBe('По запросу');
    expect(tourPrice({...tour,priceAmount:350,priceCurrency:'USD',priceUnit:'person'})).toBe('350 USD / чел.');
    expect(tourPrice({...tour,priceAmount:350,priceCurrency:'EUR',priceUnit:'booking'})).toBe('350 EUR / за тур');
  });
  it('uses an editorial illustration when no local media is supplied', () => {
    expect(tourImage({...tour,image:'https://example.invalid/image.png'})).toEqual({src:'/media/turkey.webp',fromCatalog:false});
    expect(tourImage({...tour,image:'/media/approved-review.webp'})).toEqual({src:'/media/approved-review.webp',fromCatalog:true});
  });
  it('formats Russian plurals for nights', () => {
    expect([1,2,5,11,22,null].map(n=>describeNights(n))).toEqual(['1 ночь','2 ночи','5 ночей','11 ночей','22 ночи','']);
  });
});
