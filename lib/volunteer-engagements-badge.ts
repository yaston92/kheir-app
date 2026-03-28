import {
  getAckAccepteeIds,
  getAckAnnonceRetireeIds,
  getAckRetireeIds,
} from '@/lib/badges';
import {
  isCandidatureNegativeStatusStillVisibleToVolunteer,
  isMissionPast,
} from '@/lib/mission-date';
import type { Candidature, Mission } from '@/types';

/**
 * Point sur l’onglet Engagements : nouveautés sur Confirmés (à venir), Retirés ou
 * Missions supprimées, pas les « Terminées ».
 */
export async function volunteerEngagementsNeedsAttention(
  userId: string,
  candidatures: Candidature[],
  missions: Mission[]
): Promise<boolean> {
  const [ackA, ackR, ackAn] = await Promise.all([
    getAckAccepteeIds(userId),
    getAckRetireeIds(userId),
    getAckAnnonceRetireeIds(userId),
  ]);
  const setA = new Set(ackA);
  const setR = new Set(ackR);
  const setAn = new Set(ackAn);

  for (const c of candidatures) {
    if (c.volunteerId !== userId) continue;

    if (c.status === 'acceptee') {
      const m = missions.find((x) => x.id === c.missionId);
      if (
        m &&
        !m.deletedAt &&
        !isMissionPast(m) &&
        !setA.has(c.id)
      ) {
        return true;
      }
    }
    if (c.status === 'retiree_par_association' && !setR.has(c.id)) {
      const rm = missions.find((x) => x.id === c.missionId);
      if (
        rm &&
        isCandidatureNegativeStatusStillVisibleToVolunteer(
          rm,
          c.statusChangedAt
        )
      ) {
        return true;
      }
    }
    if (
      c.status === 'annonce_retiree_par_association' &&
      !setAn.has(c.id)
    ) {
      const am = missions.find((x) => x.id === c.missionId);
      if (
        am &&
        isCandidatureNegativeStatusStillVisibleToVolunteer(
          am,
          c.statusChangedAt
        )
      ) {
        return true;
      }
    }
  }
  return false;
}
