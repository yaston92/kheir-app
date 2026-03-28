import type { Mission, User } from '@/types';

const GEO_CACHE = new Map<string, { lat: number; lon: number }>();

/**
 * Adresse pour géolocaliser le bénévole (profil).
 */
function profileCountry(user: User, kind: 'user' | 'association'): string {
  const raw =
    kind === 'user' ? user.userCountry : user.associationCountry;
  const c = raw?.trim();
  return c || 'France';
}

export function formatVolunteerAddress(user: User): string {
  const city = user.userCity?.trim();
  const cp = user.userPostalCode?.trim();
  const street = user.userAddress?.trim();
  const country = profileCountry(user, 'user');
  if (street && cp && city) return `${street}, ${cp} ${city}, ${country}`;
  if (street && city) return `${street}, ${city}, ${country}`;
  if (cp && city) return `${cp} ${city}, ${country}`;
  if (city) return `${city}, ${country}`;
  return '';
}

/**
 * Adresse du siège association (profil), pour distances « Nos missions ».
 */
export function formatAssociationAddress(user: User): string {
  const city = user.associationCity?.trim();
  const cp = user.associationPostalCode?.trim();
  const street = user.associationAddress?.trim();
  const country = profileCountry(user, 'association');
  if (street && cp && city) return `${street}, ${cp} ${city}, ${country}`;
  if (street && city) return `${street}, ${city}, ${country}`;
  if (cp && city) return `${cp} ${city}, ${country}`;
  if (city) return `${city}, ${country}`;
  return '';
}

/**
 * Adresse du lieu de mission (rue + CP + ville).
 */
export function formatMissionAddress(mission: Mission): string {
  const city = mission.city?.trim();
  const cp = mission.postalCode?.trim();
  const street = mission.address?.trim();
  const country = mission.country?.trim() || 'France';
  if (street && cp && city) return `${street}, ${cp} ${city}, ${country}`;
  if (street && city) return `${street}, ${city}, ${country}`;
  if (cp && city) return `${cp} ${city}, ${country}`;
  if (city) return `${city}, ${country}`;
  return '';
}

/**
 * Distance à vol d'oiseau entre deux points WGS84 (km).
 */
export function haversineKm(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number }
): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

const NOMINATIM_CACHE = new Map<string, { lat: number; lon: number }>();

/**
 * Nominatim (OSM), souvent plus précis pour les adresses complètes en France.
 * Une seule requête à la fois côté usage (ex. point de départ bénévole).
 * https://operations.osmfoundation.org/policies/nominatim/
 */
export async function geocodeNominatim(
  query: string,
  opts?: { restrictFrance?: boolean }
): Promise<{ lat: number; lon: number } | null> {
  const q = query.trim();
  if (!q) return null;

  const restrictFrance = opts?.restrictFrance !== false;
  const key = `nom:${restrictFrance ? 'fr:' : 'ww:'}${q.toLowerCase()}`;
  const cached = NOMINATIM_CACHE.get(key);
  if (cached) return cached;

  try {
    const fr = restrictFrance ? '&countrycodes=fr' : '';
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}${fr}`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'KheirApp/1.0 (https://github.com/kheir-app)',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { lat?: string; lon?: string }[];
    const row = data?.[0];
    if (!row?.lat || !row?.lon) return null;
    const lat = parseFloat(row.lat);
    const lon = parseFloat(row.lon);
    if (Number.isNaN(lat) || Number.isNaN(lon)) return null;
    const point = { lat, lon };
    NOMINATIM_CACHE.set(key, point);
    return point;
  } catch {
    return null;
  }
}

/**
 * Point de départ bénévole : Nominatim d’abord (précision adresse), puis Photon.
 */
export async function geocodeVolunteerOrigin(
  user: User
): Promise<{ lat: number; lon: number } | null> {
  const q = formatVolunteerAddress(user);
  if (!q.trim()) return null;
  const restrictFrance = user.addressScope !== 'international';
  const n = await geocodeNominatim(q, { restrictFrance });
  if (n) return n;
  return geocodeAddress(q);
}

/**
 * Point de départ association (siège) : Nominatim puis Photon.
 */
export async function geocodeAssociationOrigin(
  user: User
): Promise<{ lat: number; lon: number } | null> {
  const q = formatAssociationAddress(user);
  if (!q.trim()) return null;
  const restrictFrance = user.addressScope !== 'international';
  const n = await geocodeNominatim(q, { restrictFrance });
  if (n) return n;
  return geocodeAddress(q);
}

/**
 * Géocodage via Photon (Komoot) : pas de clé, adapté au volume (missions).
 * https://photon.komoot.io
 */
export async function geocodeAddress(
  query: string
): Promise<{ lat: number; lon: number } | null> {
  const q = query.trim();
  if (!q) return null;

  const cached = GEO_CACHE.get(q.toLowerCase());
  if (cached) return cached;

  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=1&lang=fr`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'KheirApp/1.0 (benevole; contact via app)',
      },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      features?: { geometry?: { coordinates?: [number, number] } }[];
    };
    const coords = json.features?.[0]?.geometry?.coordinates;
    if (!coords || coords.length < 2) return null;
    const [lon, lat] = coords;
    if (typeof lat !== 'number' || typeof lon !== 'number') return null;
    const point = { lat, lon };
    GEO_CACHE.set(q.toLowerCase(), point);
    return point;
  } catch {
    return null;
  }
}

/**
 * Lieu de mission (Photon + cache). Volume élevé : pas Nominatim pour respecter les quotas OSM.
 */
export async function geocodeMissionLocation(
  mission: Mission
): Promise<{ lat: number; lon: number } | null> {
  const q = formatMissionAddress(mission);
  if (!q.trim()) return null;
  const restrictFrance = (mission.country?.trim() || 'France') === 'France';
  const n = await geocodeNominatim(q, { restrictFrance });
  if (n) return n;
  return geocodeAddress(q);
}
