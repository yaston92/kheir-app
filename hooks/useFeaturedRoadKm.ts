import { useEffect, useState } from 'react';

import { volunteerUsesFranceMissionDiscovery } from '@/lib/address-scope';
import { getRoadKmByMissionId } from '@/lib/volunteer-mission-distance';
import type { Mission, User } from '@/types';

/**
 * Distances pour la liste « missions à la une » (bénévole).
 */
export function useFeaturedRoadKm(
  missions: Mission[],
  currentUser: User | null | undefined
) {
  const [kmById, setKmById] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(false);

  const key = missions.map((m) => m.id).join('|');

  useEffect(() => {
    if (
      !currentUser ||
      currentUser.role !== 'benevole' ||
      missions.length === 0 ||
      !volunteerUsesFranceMissionDiscovery(currentUser)
    ) {
      setKmById(new Map());
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    void (async () => {
      const map = await getRoadKmByMissionId(currentUser, missions);
      if (cancelled) return;
      setKmById(map);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [key, currentUser?.id, currentUser?.addressScope]);

  return { kmById, loading };
}
