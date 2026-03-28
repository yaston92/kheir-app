import type { Mission, User, UserGender } from '@/types';

/** Missions visibles pour un bénévole (masque hommes/femmes selon le profil). Les associations voient tout. */
export function filterMissionsForVolunteerGender(
  missions: Mission[],
  user: User | null | undefined
): Mission[] {
  if (!user || user.role !== 'benevole') return missions;
  return missions.filter(
    (m) =>
      !m.deletedAt && volunteerMatchesMissionGender(user.gender, m)
  );
}

/** Le bénévole peut-il postuler à cette mission au vu du genre demandé ? */
export function volunteerMatchesMissionGender(
  userGender: UserGender,
  mission: Mission
): boolean {
  const v = mission.volunteerGender;
  if (v === 'mixte') return true;
  if (v === 'hommes') return userGender === 'homme';
  if (v === 'femmes') return userGender === 'femme';
  return true;
}

/** Participe passé « retiré » / « retirée » selon le genre du bénévole. */
export function volunteerPastParticipleRetire(
  gender: UserGender | undefined
): 'retiré' | 'retirée' {
  return gender === 'femme' ? 'retirée' : 'retiré';
}

/** Même accord, forme plurielle (onglets, pastilles). */
export function volunteerPastParticipleRetirePlural(
  gender: UserGender | undefined
): 'retirés' | 'retirées' {
  return gender === 'femme' ? 'retirées' : 'retirés';
}

export function missionVolunteerGenderLabel(
  g: Mission['volunteerGender']
): string {
  switch (g) {
    case 'mixte':
      return 'Non précisé';
    case 'hommes':
      return 'Hommes uniquement';
    case 'femmes':
      return 'Femmes uniquement';
    default:
      return 'Non précisé';
  }
}
