import { isMissionPast } from '@/lib/mission-date';
import type { Candidature, Mission, User } from '@/types';

/** Compare pays mission / profil bénévole (insensible à la casse). */
export function volunteerMissionCountryMatchesUser(
  mission: Mission,
  user: User | null | undefined
): boolean {
  if (!user || user.role !== 'benevole') return true;
  const mc = (mission.country || 'France').trim().toLowerCase();
  const uc = (user.userCountry || 'France').trim().toLowerCase();
  return mc === uc;
}

export function volunteerHasMembersOnlyBypassCandidature(
  mission: Mission,
  userId: string,
  candidatures: Candidature[]
): boolean {
  return candidatures.some(
    (c) =>
      c.missionId === mission.id &&
      c.volunteerId === userId &&
      (c.status === 'en_attente' ||
        c.status === 'acceptee' ||
        c.status === 'annonce_retiree_par_association')
  );
}

/** Bénévole : mission interne sans être membre ni avoir une candidature liée. */
export function volunteerIsNonMemberOnMembersOnlyMission(
  mission: Mission,
  user: User | null | undefined,
  candidatures: Candidature[],
  memberAssociationIds?: ReadonlySet<string>
): boolean {
  if (!user || user.role !== 'benevole') return false;
  if (mission.visibility !== 'members_only' || !mission.associationId) {
    return false;
  }
  if (memberAssociationIds?.has(mission.associationId)) return false;
  return !volunteerHasMembersOnlyBypassCandidature(
    mission,
    user.id,
    candidatures
  );
}

/**
 * Accès fiche / messagerie : membres (missions internes), même pays, ou candidature encore « active ».
 */
export function volunteerMayAccessMissionByCountry(
  mission: Mission,
  user: User | null | undefined,
  candidatures: Candidature[],
  memberAssociationIds?: ReadonlySet<string>
): boolean {
  if (!user || user.role !== 'benevole') return true;
  if (mission.visibility === 'members_only' && mission.associationId) {
    const isMember =
      memberAssociationIds?.has(mission.associationId) ?? false;
    if (
      !isMember &&
      !volunteerHasMembersOnlyBypassCandidature(
        mission,
        user.id,
        candidatures
      )
    ) {
      return false;
    }
  }
  if (volunteerMissionCountryMatchesUser(mission, user)) return true;
  return volunteerHasMembersOnlyBypassCandidature(
    mission,
    user.id,
    candidatures
  );
}

function acceptedCountOnMission(
  candidatures: Candidature[],
  missionId: string
): number {
  return candidatures.filter(
    (c) => c.missionId === missionId && c.status === 'acceptee'
  ).length;
}

/** Toutes les places sont occupées (côté données candidatures chargées). */
export function isMissionVolunteerSlotsFull(
  mission: Mission,
  candidatures: Candidature[]
): boolean {
  return acceptedCountOnMission(candidatures, mission.id) >= mission.volunteersNeeded;
}

function volunteerIsAcceptedOnMission(
  candidatures: Candidature[],
  volunteerId: string,
  missionId: string
): boolean {
  return candidatures.some(
    (c) =>
      c.volunteerId === volunteerId &&
      c.missionId === missionId &&
      c.status === 'acceptee'
  );
}

/** Retrait par l’association : plus d’affichage dans les listes de découverte (onglet Retiré). */
function volunteerIsRetiredByAssociationOnMission(
  candidatures: Candidature[],
  volunteerId: string,
  missionId: string
): boolean {
  return candidatures.some(
    (c) =>
      c.volunteerId === volunteerId &&
      c.missionId === missionId &&
      c.status === 'retiree_par_association'
  );
}

function volunteerIsRefusedOnMission(
  candidatures: Candidature[],
  volunteerId: string,
  missionId: string
): boolean {
  return candidatures.some(
    (c) =>
      c.volunteerId === volunteerId &&
      c.missionId === missionId &&
      c.status === 'refusee'
  );
}

/**
 * Liste missions bénévole : masque les annonces complètes sauf si le bénévole
 * est déjà accepté sur cette mission.
 */
export function filterVolunteerMissionsHideFullUnlessAccepted(
  missions: Mission[],
  candidatures: Candidature[],
  user: User | null | undefined
): Mission[] {
  if (!user || user.role !== 'benevole') return missions;
  return missions.filter((m) => {
    if (!isMissionVolunteerSlotsFull(m, candidatures)) return true;
    return volunteerIsAcceptedOnMission(candidatures, user.id, m.id);
  });
}

/**
 * Liste recherche / accueil bénévole : créneau non terminé, pays cohérent, pas déjà
 * accepté sur la mission (Mes engagements / Ce jour), pas retiré par l’association
 * (historique dans l’onglet Retiré), missions complètes masquées.
 */
export function filterVolunteerMissionsBrowseVisible(
  missions: Mission[],
  candidatures: Candidature[],
  user: User | null | undefined,
  memberAssociationIds?: ReadonlySet<string>,
  nowMs: number = Date.now()
): Mission[] {
  if (!user || user.role !== 'benevole') return missions;
  const notEnded = missions.filter((m) => !isMissionPast(m, nowMs));
  const sameCountry = notEnded.filter((m) =>
    volunteerMissionCountryMatchesUser(m, user)
  );
  const audienceOk = sameCountry.filter((m) => {
    if (m.visibility !== 'members_only' || !m.associationId) return true;
    return memberAssociationIds?.has(m.associationId) ?? false;
  });
  const notAlreadyAccepted = audienceOk.filter(
    (m) => !volunteerIsAcceptedOnMission(candidatures, user.id, m.id)
  );
  const notRemovedByAssociation = notAlreadyAccepted.filter(
    (m) =>
      !volunteerIsRetiredByAssociationOnMission(
        candidatures,
        user.id,
        m.id
      )
  );
  const notRefused = notRemovedByAssociation.filter(
    (m) => !volunteerIsRefusedOnMission(candidatures, user.id, m.id)
  );
  return filterVolunteerMissionsHideFullUnlessAccepted(
    notRefused,
    candidatures,
    user
  );
}

/**
 * Écran détail : le bénévole peut voir une mission complète s’il était accepté,
 * a une demande en cours ou un historique (annonce retirée par l’association).
 * Refus et retrait par l’association : pas d’accès à la fiche.
 */
export function volunteerMayViewFullMissionDetail(
  candidature: Candidature | null | undefined
): boolean {
  if (!candidature) return false;
  switch (candidature.status) {
    case 'acceptee':
    case 'en_attente':
    case 'annonce_retiree_par_association':
      return true;
    default:
      return false;
  }
}
