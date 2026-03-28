import {
  formatAssociationAddress,
  formatMissionAddress,
  geocodeAssociationOrigin,
  geocodeMissionLocation,
  haversineKm,
} from '@/lib/geocoding';
import { getWalkingDistancesKm } from '@/lib/routing';
import type { Mission, User } from '@/types';

/** Même chaîne d’adresse (siège vs mission) → un seul point pour éviter Nominatim vs Photon. */
function normalizeAddressForCompare(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Au-delà de cette distance à vol d’oiseau, on garde la distance routière OSRM. */
const NEAR_ZERO_HAVERSINE_KM = 0.08;

/**
 * Distances à pied (km) depuis le siège de l'association vers chaque mission.
 */
export async function getRoadKmFromAssociationToMissions(
  user: User | null | undefined,
  missions: Mission[]
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!user || user.role !== 'association' || missions.length === 0) {
    return out;
  }

  const originCoords = await geocodeAssociationOrigin(user);
  if (!originCoords) return out;

  const assoAddrNorm = normalizeAddressForCompare(
    formatAssociationAddress(user)
  );

  const geoResults = await Promise.all(
    missions.map(async (m) => {
      const missAddr = formatMissionAddress(m);
      const missNorm = normalizeAddressForCompare(missAddr);
      if (
        assoAddrNorm &&
        missNorm &&
        assoAddrNorm === missNorm
      ) {
        return { id: m.id, coords: originCoords };
      }
      const coords = await geocodeMissionLocation(m);
      return { id: m.id, coords };
    })
  );

  const orderedIds: string[] = [];
  const destCoords: { lat: number; lon: number }[] = [];
  for (const r of geoResults) {
    if (!r.coords) continue;
    orderedIds.push(r.id);
    destCoords.push(r.coords);
  }

  if (destCoords.length === 0) return out;

  const kms = await getWalkingDistancesKm(originCoords, destCoords);
  for (let i = 0; i < orderedIds.length; i++) {
    let km = kms[i];
    if (
      haversineKm(originCoords, destCoords[i]) <= NEAR_ZERO_HAVERSINE_KM
    ) {
      km = 0;
    }
    out.set(orderedIds[i], km);
  }
  return out;
}
