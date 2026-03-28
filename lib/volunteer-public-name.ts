import type { User } from '@/types';

/**
 * Nom affiché aux associations (candidatures, messagerie) pour un bénévole.
 */
export function volunteerLabelForAssociation(user: User): string {
  if (user.role !== 'benevole') {
    return (
      user.associationName?.trim() ||
      `${user.firstName} ${user.lastName}`.trim() ||
      'Association'
    );
  }
  const mode = user.volunteerPublicNameMode ?? 'username';
  if (mode === 'username') {
    const u = user.username?.trim();
    if (u) return u;
  }
  const real = `${user.firstName} ${user.lastName}`.trim();
  return real || 'Bénévole';
}
