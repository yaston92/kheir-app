import { volunteerUsesFranceMissionDiscovery } from '@/lib/address-scope';
import {
  formatMissionAddress,
  formatVolunteerAddress,
  geocodeMissionLocation,
  geocodeVolunteerOrigin,
  haversineKm,
} from '@/lib/geocoding';
import { getWalkingDistancesKm } from '@/lib/routing';
import type { Mission, User } from '@/types';

function normalizeAddressForCompare(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

const NEAR_ZERO_HAVERSINE_KM = 0.08;

/**
 * Distances à pied (km) depuis le domicile du bénévole vers chaque mission.
 */
export async function getRoadKmByMissionId(
  user: User | null | undefined,
  missions: Mission[]
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (
    !user ||
    user.role !== 'benevole' ||
    missions.length === 0 ||
    !volunteerUsesFranceMissionDiscovery(user)
  ) {
    return out;
  }

  const originCoords = await geocodeVolunteerOrigin(user);
  if (!originCoords) return out;

  const homeAddrNorm = normalizeAddressForCompare(
    formatVolunteerAddress(user)
  );

  const geoResults = await Promise.all(
    missions.map(async (m) => {
      const missAddr = formatMissionAddress(m);
      const missNorm = normalizeAddressForCompare(missAddr);
      if (homeAddrNorm && missNorm && homeAddrNorm === missNorm) {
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

export async function getRoadDistanceKmForMission(
  user: User | null | undefined,
  mission: Mission
): Promise<number | null> {
  const map = await getRoadKmByMissionId(user, [mission]);
  return map.get(mission.id) ?? null;
}
