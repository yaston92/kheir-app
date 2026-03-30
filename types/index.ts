// ─── Rôles et espaces ──────────────────────────────────────────────────────
export type UserRole = 'benevole' | 'association';
export type AppSpace = 'benevole' | 'association';

/** Genre du bénévole (inscription + profil). Les comptes association n’affichent pas ce champ. */
export type UserGender = 'homme' | 'femme';

/** Bénévole : ce que voient les associations (nom légal vs pseudo). */
export type VolunteerPublicNameMode = 'real_name' | 'username';

/** Inscription / profil : adresse en France (autocomplete, CP) ou hors France (saisie pays + rue + ville). */
export type AddressScope = 'france' | 'international';

/** Cible bénévoles pour une annonce d'association. */
export type MissionVolunteerGender = 'mixte' | 'hommes' | 'femmes';

/** Qui peut voir l'annonce dans la liste bénévole (RLS + filtres app). */
export type MissionVisibility = 'public' | 'members_only';

/** Ligne liste « membres de mon association » (côté asso). */
export interface AssociationMemberPreview {
  volunteerId: string;
  username: string;
  firstName: string;
  lastName: string;
}

/** Pointage de présence par l'association après le début de la mission. */
export type AttendanceOutcome = 'present' | 'absent';

// ─── Statuts de candidature ────────────────────────────────────────────────
export type CandidatureStatus =
  | 'en_attente'
  | 'acceptee'
  | 'refusee'
  /** Retiré de la mission par l'association (historique pour le bénévole) */
  | 'retiree_par_association'
  /** L’association a retiré l’annonce (toute la mission), distinct du retrait individuel */
  | 'annonce_retiree_par_association';

// ─── Utilisateur ───────────────────────────────────────────────────────────
export interface User {
  id: string;
  /** Identifiant unique (lettres, chiffres, _) */
  username: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  role: UserRole;
  associationName: string;
  siret: string;
  /** Rue / numéro du siège (inscription) */
  associationAddress: string;
  associationPostalCode: string;
  associationCity: string;
  /** Rue / numéro (domicile bénévole). */
  userAddress: string;
  userPostalCode: string;
  userCity: string;
  gender: UserGender;
  /**
   * Bénévole uniquement : affichage pour les associations (candidatures, messagerie).
   * Défaut : pseudo (`username`) sauf si le profil a explicitement `real_name`.
   */
  volunteerPublicNameMode?: VolunteerPublicNameMode;
  /** France = autocomplete + filtres distance ; international = saisie libre. */
  addressScope: AddressScope;
  userCountry: string;
  associationCountry: string;
}

// ─── Mission ───────────────────────────────────────────────────────────────
export interface Mission {
  id: string;
  title: string;
  description: string;
  city: string;
  postalCode: string;
  /** Adresse précise du lieu de la mission (rue, numéro) */
  address: string;
  /** Pays du lieu de la mission (défaut France pour l’existant). */
  country: string;
  date: string;
  isoDate: string;
  day: string;
  startTime: string;
  endTime: string;
  moment: 'matin' | 'apres-midi' | 'soir';
  distance: number;
  associationId: string;
  associationName: string;
  volunteersNeeded: number;
  /** Missions créées en une fois (récurrence) partagent le même id de série. */
  recurrenceGroupId: string | null;
  /** Public visé pour les bénévoles (annonce association). */
  volunteerGender: MissionVolunteerGender;
  /**
   * `public` : tous les bénévoles (filtres habituels).
   * `members_only` : uniquement les inscrits comme membres de l’association.
   */
  visibility: MissionVisibility;
  /** Si renseigné (ISO), l’annonce n’est plus proposée (suppression logique). */
  deletedAt?: string | null;
  /** Suppression des messages de la messagerie mission après cette date (UTC ISO). */
  chatPurgeAt?: string | null;
  /** Quand l’avertissement J-3 a été envoyé dans le fil (UTC ISO). */
  chatRetentionWarningSentAt?: string | null;
}

/** Champs mission pour création côté client (sans id asso ni série). */
export type MissionCreateFields = Omit<
  Mission,
  'id' | 'associationId' | 'associationName' | 'recurrenceGroupId'
>;

/** Payload `addMission` / `addMissions` : champs mission + membres inscrits d'office. */
export type MissionCreateInput = MissionCreateFields & {
  preEnrolledMemberIds?: string[];
};

// ─── Candidature (demande de participation) ────────────────────────────────
export interface Candidature {
  id: string;
  missionId: string;
  volunteerId: string;
  volunteerName: string;
  volunteerPhone: string;
  /** Message libre du bénévole avec la demande (dispo, contraintes…) */
  volunteerMessage: string;
  status: CandidatureStatus;
  createdAt: string;
  /** Dernier changement de statut (refus, retrait asso…) — UTC ISO. */
  statusChangedAt: string;
  /** Conservé côté API / historique ; le bénévole n’a plus d’UI pour le modifier. */
  attendanceCommitted: boolean;
  /** Pointage par l'association : null si pas encore renseigné. */
  attendanceOutcome: AttendanceOutcome | null;
  attendanceMarkedAt: string | null;
}

// ─── Candidature enrichie avec les infos de la mission ─────────────────────
export interface CandidatureWithMission extends Candidature {
  mission: Mission;
}

// ─── Message (messagerie par mission) ─────────────────────────────────────
export interface Message {
  id: string;
  missionId: string;
  senderId: string;
  senderName: string;
  content: string;
  createdAt: string;
  /** Chemin dans le bucket Storage mission-chat (URL signée côté client). */
  imageStoragePath?: string | null;
  /** Message automatique (rétention, annonce retirée…). */
  isSystem?: boolean;
}
