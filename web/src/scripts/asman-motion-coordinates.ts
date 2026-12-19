// Approximate illustrative points, not airport routes or schedules.
export const origin = { lat: 42.8746, lon: 74.5698 };
export const coordinates = {
  turkey: {lat: 41.0082, lon: 28.9784},
  egypt: {lat: 30.0444, lon: 31.2357},
  asia: {lat: 8.015, lon: 98.328},
  europe: {lat: 41.9028, lon: 12.4964},
} as const;
export type Destination = keyof typeof coordinates;
export function isDestination(value: string | undefined): value is Destination {
  return typeof value === 'string' && Object.hasOwn(coordinates, value);
}
