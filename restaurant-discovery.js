import { calcDistanceKm, formatDistanceLabel } from './config-utils.js?v=27';

const NEARBY_RADIUS_KM = 3;
const NEARBY_RESULT_LIMIT = 10;

export async function fetchRestaurantCatalog() {
  const response = await fetch(new URL('./data/restaurants-tphcm.json', import.meta.url));
  if (!response.ok) throw new Error('Restaurant catalog unavailable');

  const { restaurants } = await response.json();
  if (!Array.isArray(restaurants)) throw new Error('Invalid restaurant catalog');
  return restaurants.filter((place) =>
    typeof place?.name === 'string' && place.name.trim() &&
    Number.isFinite(place.lat) && Math.abs(place.lat) <= 90 &&
    Number.isFinite(place.lng) && Math.abs(place.lng) <= 180,
  );
}

export function findNearbyRestaurants(restaurants, center, { approximate = false, radiusKm = NEARBY_RADIUS_KM } = {}) {
  if (!Number.isFinite(center?.lat) || !Number.isFinite(center?.lng)) return [];

  return restaurants
    .map((place) => ({
      place,
      distanceKm: calcDistanceKm(center.lat, center.lng, place.lat, place.lng),
    }))
    .filter(({ distanceKm }) => distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, NEARBY_RESULT_LIMIT)
    .map(({ place, distanceKm }) => ({
      place,
      distanceLabel: formatDistanceLabel(distanceKm, { approx: approximate }),
    }));
}

export function pickDailyRestaurant(restaurants, now = new Date()) {
  if (restaurants.length === 0) return null;
  const localDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000;
  return restaurants[localDay % restaurants.length];
}
