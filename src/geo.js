// Is a phone or computer at the hotel? Distances on the earth's surface, and the punches on a position sent by the browser.
export const RADIUS_MIN = 50;
export const RADIUS_MAX = 2000;

const rad = (deg) => (deg * Math.PI) / 180;
/** Metres between two points (haversine). */
export function distanceMeters(lat1, lng1, lat2, lng2) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a))));
}
const inRange = (v, max) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;
/** { lat, lng, accuracy } from a request, or null when it is missing or not a real position. */
export function readPosition(p) {
  if (!p || !inRange(p.lat, 90) || !inRange(p.lng, 180) || typeof p.accuracy !== 'number' || !Number.isFinite(p.accuracy) || p.accuracy < 0) return null;
  return { lat: p.lat, lng: p.lng, accuracy: p.accuracy };
}
/** A reading is only used when it is at least this precise (metres): a vague one could be streets away. */
export const accuracyLimit = (radius) => Math.max(100, radius);
export const distanceText = (m) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);
