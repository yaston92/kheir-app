/** Préférences d’affichage des indicateurs sur l’accueil (AsyncStorage par utilisateur). */
export interface NotificationPrefs {
  /** Bénévole : point sur « Mes demandes » (refus non consultés) */
  volunteerBadgeRefused: boolean;
  /** Bénévole : point sur « Mes engagements » (nouvelle acceptation) */
  volunteerBadgeAcceptee: boolean;
  /** Association : compteur sur « Candidatures reçues » */
  associationBadgePending: boolean;
  /** Pastille sur l’icône messagerie (bénévole et association) */
  missionChatUnread: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  volunteerBadgeRefused: true,
  volunteerBadgeAcceptee: true,
  associationBadgePending: true,
  missionChatUnread: true,
};
