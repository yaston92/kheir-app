import { useEffect, useState } from 'react';

import { volunteerUsesFranceMissionDiscovery } from '@/lib/address-scope';
import { getRoadKmByMissionId } from '@/lib/volunteer-mission-distance';
import type { Mission, User } from '@/types';

/**
 * Distance à pied depuis le domicile du bénévole jusqu'à une mission (fiche détail).
 */
export function useVolunteerRoadKm(
  mission: Mission | undefined,
  currentUser: User | null | undefined
) {
  const [km, setKm] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (
      !mission ||
      !currentUser ||
      currentUser.role !== 'benevole' ||
      !volunteerUsesFranceMissionDiscovery(currentUser)
    ) {
      setKm(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    void (async () => {
      const map = await getRoadKmByMissionId(currentUser, [mission]);
      if (cancelled) return;
      setKm(map.get(mission.id) ?? null);
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [mission?.id, currentUser?.id, currentUser?.addressScope]);

  return { km, loading };
}
