import type { AddressScope, User } from '@/types';

export function isFranceScope(scope: AddressScope | undefined): boolean {
  return scope !== 'international';
}

/**
 * Compte basé en France : on peut afficher / calculer des distances à pied.
 * Compte « reste du monde » : aucun affichage ni calcul de distance dans l’app.
 */
export function accountShowsWalkingKm(user: User | null | undefined): boolean {
  return user != null && isFranceScope(user.addressScope);
}

/** Bénévole en France : découverte avec ville / distance à pied. */
export function volunteerUsesFranceMissionDiscovery(
  user: User | null | undefined
): boolean {
  return user?.role === 'benevole' && isFranceScope(user.addressScope);
}
