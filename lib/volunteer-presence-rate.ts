import { isMissionStartPassed } from '@/lib/mission-date';
import type { Candidature, Mission } from '@/types';

export type PresenceRollup = {
  /** Missions avec pointage (présent ou absent), mission déjà commencée. */
  counted: number;
  present: number;
  absent: number;
  /** Pourcentage entier 0–100, ou null si aucune donnée. */
  ratePercent: number | null;
};

/**
 * Taux basé sur les missions acceptées où l’association a indiqué présent ou absent après le début.
 */
export function computeVolunteerPresenceRollup(
  volunteerId: string,
  candidatures: Candidature[],
  missions: Mission[]
): PresenceRollup {
  const missionById = new Map(missions.map((m) => [m.id, m]));
  let present = 0;
  let absent = 0;

  for (const c of candidatures) {
    if (c.volunteerId !== volunteerId) continue;
    if (
      c.status !== 'acceptee' &&
      c.status !== 'annonce_retiree_par_association'
    ) {
      continue;
    }
    if (c.attendanceOutcome !== 'present' && c.attendanceOutcome !== 'absent') {
      continue;
    }
    const m = missionById.get(c.missionId);
    if (!m) continue;
    if (!isMissionStartPassed(m)) continue;

    if (c.attendanceOutcome === 'present') present += 1;
    else absent += 1;
  }

  const counted = present + absent;
  return {
    counted,
    present,
    absent,
    ratePercent:
      counted === 0 ? null : Math.round((present / counted) * 100),
  };
}
