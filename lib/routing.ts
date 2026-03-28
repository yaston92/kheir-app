import { haversineKm } from '@/lib/geocoding';

const OSRM_CHUNK = 25;

/** FOSSGIS : profil piéton dédié (différent du « foot » générique sur router.project-osrm.org). */
const OSRM_FOOT_TABLE_BASES = [
  'https://routing.openstreetmap.de/routed-foot/table/v1/foot',
  'https://router.project-osrm.org/table/v1/foot',
] as const;

const OSRM_USER_AGENT =
  'KheirApp/1.0 (https://github.com/kheir-app; routing; contact via app)';

/**
 * File + pause : les serveurs OSRM publics imposent ≈ 1 req/s ; sans ça, plusieurs écrans
 * (accueil + missions) ou plusieurs paquets peuvent se faire refuser ou timeout.
 */
let osrmRequestChain: Promise<void> = Promise.resolve();

function enqueueOsrmRequest<T>(fn: () => Promise<T>): Promise<T> {
  let settled: (value: T) => void;
  let rejected: (reason: unknown) => void;
  const result = new Promise<T>((resolve, reject) => {
    settled = resolve;
    rejected = reject;
  });

  osrmRequestChain = osrmRequestChain.then(async () => {
    try {
      settled!(await fn());
    } catch (e) {
      rejected!(e);
    }
    await new Promise<void>((r) => setTimeout(r, 1100));
  });

  return result;
}

/**
 * Distances à pied (km) via OSRM profil `foot` (réseau piéton / sentiers).
 * Si l’itinéraire n’est pas trouvé, repli sur la distance haversine (km).
 *
 * https://project-osrm.org/ : usage raisonné, voir conditions des serveurs FOSSGIS.
 */
export async function getWalkingDistancesKm(
  origin: { lat: number; lon: number },
  destinations: { lat: number; lon: number }[]
): Promise<number[]> {
  if (destinations.length === 0) return [];

  const results: (number | null)[] = new Array(destinations.length).fill(null);

  for (let offset = 0; offset < destinations.length; offset += OSRM_CHUNK) {
    const chunk = destinations.slice(offset, offset + OSRM_CHUNK);
    const chunkDists = await enqueueOsrmRequest(() =>
      fetchOsrmFootTable(origin, chunk)
    );
    for (let i = 0; i < chunk.length; i++) {
      results[offset + i] = chunkDists[i];
    }
  }

  return results.map((km, i) => {
    if (km != null && Number.isFinite(km)) return km;
    const h = haversineKm(origin, destinations[i]);
    return Math.round(h * 10) / 10;
  });
}

async function fetchOsrmFootTable(
  origin: { lat: number; lon: number },
  chunk: { lat: number; lon: number }[]
): Promise<(number | null)[]> {
  if (chunk.length === 0) return [];

  const pathCoords = [
    `${origin.lon},${origin.lat}`,
    ...chunk.map((d) => `${d.lon},${d.lat}`),
  ].join(';');

  const destIndices = chunk.map((_, i) => i + 1).join(';');

  const query = `sources=0&destinations=${destIndices}&annotations=distance`;

  for (let bi = 0; bi < OSRM_FOOT_TABLE_BASES.length; bi++) {
    if (bi > 0) {
      await new Promise<void>((r) => setTimeout(r, 1100));
    }
    const base = OSRM_FOOT_TABLE_BASES[bi];
    const url = `${base}/${pathCoords}?${query}`;
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': OSRM_USER_AGENT,
        },
      });
      if (!res.ok) continue;

      const json = (await res.json()) as {
        code?: string;
        distances?: (number | null)[][];
      };

      if (json.code !== 'Ok' || !json.distances?.[0]) continue;

      const row = json.distances[0];
      if (row.length !== chunk.length) continue;

      return chunk.map((_, j) => {
        const meters = row[j];
        if (meters == null || !Number.isFinite(meters)) return null;
        return Math.round((meters / 1000) * 10) / 10;
      });
    } catch {
      continue;
    }
  }

  return chunk.map(() => null);
}
