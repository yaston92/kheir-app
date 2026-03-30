import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { create } from 'zustand';

import {
  detectRecurrenceKind,
  formatDateInfoForMission,
  generateExtensionDatesAfterLast,
  getMonthDayFromMission,
  getTemplateMissionForGroup,
  isPastMaterializationThreshold,
  RECURRENCE_BATCH_EXTENSION,
} from '@/lib/recurrence-extension';
import {
  isMissionPast,
  isMissionPastByISOAndEndTime,
  isMissionStartDateTimeInPast,
  isMissionStartPassed,
} from '@/lib/mission-date';
import { volunteerMatchesMissionGender } from '@/lib/mission-gender';
import { volunteerMissionCountryMatchesUser } from '@/lib/mission-volunteer-visibility';
import { getEmailRedirectUrl } from '@/lib/auth-deep-link';
import { supabase } from '@/lib/supabase';
import { isValidUsernameFormat, normalizeUsername } from '@/lib/validation';
import { volunteerLabelForAssociation } from '@/lib/volunteer-public-name';
import {
  loadNotificationPrefs as loadNotificationPrefsFromStorage,
  saveNotificationPrefs,
} from '@/lib/badges';
import type {
  AddressScope,
  AppSpace,
  AssociationMemberPreview,
  AttendanceOutcome,
  Candidature,
  CandidatureStatus,
  CandidatureWithMission,
  Message,
  Mission,
  MissionCreateInput,
  User,
  UserGender,
  UserRole,
  VolunteerPublicNameMode,
} from '@/types';
import type { NotificationPrefs } from '@/types/notifications';
import { DEFAULT_NOTIFICATION_PREFS } from '@/types/notifications';

const MAX_VOLUNTEER_MESSAGE = 500;

/** Message automatique dans le fil avant suppression logique de la mission. */
const CHAT_NOTICE_MISSION_REMOVED_BY_ASSOCIATION =
  'La mission a été supprimée.';

async function insertMissionRemovedChatNotice(
  missionId: string,
  assoc: User
): Promise<void> {
  const { data: accepted } = await supabase
    .from('candidatures')
    .select('id')
    .eq('mission_id', missionId)
    .eq('status', 'acceptee')
    .limit(1);

  if (!accepted?.length) return;

  const { data: alreadySent } = await supabase
    .from('messages')
    .select('id')
    .eq('mission_id', missionId)
    .eq('sender_id', assoc.id)
    .eq('content', CHAT_NOTICE_MISSION_REMOVED_BY_ASSOCIATION)
    .eq('is_system', true)
    .limit(1);

  if (alreadySent?.length) return;

  const senderName =
    assoc.associationName?.trim() ||
    `${assoc.firstName} ${assoc.lastName}`.trim() ||
    'Association';

  const { error } = await supabase.from('messages').insert({
    mission_id: missionId,
    sender_id: assoc.id,
    sender_name: senderName,
    content: CHAT_NOTICE_MISSION_REMOVED_BY_ASSOCIATION,
    is_system: true,
  });

  if (error && __DEV__) {
    console.warn('[insertMissionRemovedChatNotice]', error);
  }
}

/** Conversation fermée à l’archivage : pas d’insert message (trigger SQL) — la suppression mission reste possible. */
function missionChatArchivedAt(
  chatPurgeAt: string | null | undefined
): boolean {
  const raw = chatPurgeAt?.trim();
  if (!raw) return false;
  const t = new Date(raw).getTime();
  if (Number.isNaN(t)) return false;
  return t <= Date.now();
}

async function markAccepteesAsAnnonceRetiree(
  missionIds: string[]
): Promise<void> {
  if (missionIds.length === 0) return;
  const { error } = await supabase
    .from('candidatures')
    .update({ status: 'annonce_retiree_par_association' })
    .in('mission_id', missionIds)
    .eq('status', 'acceptee');
  if (error && __DEV__) {
    console.warn('[markAccepteesAsAnnonceRetiree]', error);
  }
}

// ─── Mapping snake_case (Supabase) → camelCase (app) ───────────────────────

function mapMission(row: Record<string, unknown>): Mission {
  return {
    id: row.id as string,
    title: row.title as string,
    description: (row.description as string) || '',
    city: row.city as string,
    postalCode: (row.postal_code as string) || '',
    address: (row.address as string) || '',
    country: ((row.country as string) || 'France').trim() || 'France',
    date: row.date as string,
    isoDate: row.iso_date as string,
    day: row.day as string,
    startTime: row.start_time as string,
    endTime: row.end_time as string,
    moment: row.moment as Mission['moment'],
    distance: (row.distance as number) || 0,
    associationId: (row.association_id as string) || '',
    associationName: row.association_name as string,
    volunteersNeeded: (row.volunteers_needed as number) || 1,
    recurrenceGroupId: (row.recurrence_group_id as string | null) ?? null,
    volunteerGender:
      (row.volunteer_gender as Mission['volunteerGender']) ?? 'mixte',
    visibility:
      (row.visibility as Mission['visibility']) === 'members_only'
        ? 'members_only'
        : 'public',
    deletedAt: (row.deleted_at as string | null) ?? null,
    chatPurgeAt: (row.chat_purge_at as string | null) ?? null,
    chatRetentionWarningSentAt:
      (row.chat_retention_warning_sent_at as string | null) ?? null,
  };
}

function mapCandidature(row: Record<string, unknown>): Candidature {
  const outcomeRaw = row.attendance_outcome as string | null | undefined;
  const outcome: AttendanceOutcome | null =
    outcomeRaw === 'present' || outcomeRaw === 'absent' ? outcomeRaw : null;
  return {
    id: row.id as string,
    missionId: row.mission_id as string,
    volunteerId: (row.volunteer_id as string) || '',
    volunteerName: row.volunteer_name as string,
    volunteerPhone: (row.volunteer_phone as string) || '',
    volunteerMessage: (row.volunteer_message as string) || '',
    status: row.status as CandidatureStatus,
    createdAt: row.created_at as string,
    statusChangedAt:
      (row.status_changed_at as string | null | undefined) ??
      (row.created_at as string),
    attendanceCommitted:
      row.attendance_committed === undefined
        ? true
        : Boolean(row.attendance_committed),
    attendanceOutcome: outcome,
    attendanceMarkedAt: (row.attendance_marked_at as string | null) ?? null,
  };
}

type EnrollMembersResult = { ok: true } | { ok: false; error: string };

async function softDeleteMissionsForRollback(
  missionIds: string[],
  associationId: string
): Promise<void> {
  if (missionIds.length === 0) return;
  const now = new Date().toISOString();
  await supabase
    .from('missions')
    .update({ deleted_at: now })
    .in('id', missionIds)
    .eq('association_id', associationId);
}

/**
 * Inscrit des membres comme candidatures déjà acceptées sur une ou plusieurs missions.
 * Vérifie place dans `volunteersNeeded`, appartenance à `association_members` et genre mission.
 */
async function enrollAssociationMembersAsAccepted(params: {
  associationId: string;
  missionIds: string[];
  volunteerIds: string[];
  volunteerGender: Mission['volunteerGender'];
  volunteersNeeded: number;
}): Promise<EnrollMembersResult> {
  const unique = [...new Set(params.volunteerIds.map((id) => id.trim()).filter(Boolean))];
  if (unique.length === 0) return { ok: true };

  if (unique.length > params.volunteersNeeded) {
    return {
      ok: false,
      error: `Tu ne peux pas inscrire plus de membres (${unique.length}) que de places (${params.volunteersNeeded}). Augmente le nombre de bénévoles recherchés ou décoche des membres.`,
    };
  }

  const { data: memberRows, error: memErr } = await supabase
    .from('association_members')
    .select('volunteer_id')
    .eq('association_id', params.associationId)
    .in('volunteer_id', unique);

  if (memErr) {
    return { ok: false, error: memErr.message };
  }
  const allowed = new Set(
    (memberRows ?? []).map((r) => r.volunteer_id as string)
  );
  for (const id of unique) {
    if (!allowed.has(id)) {
      return {
        ok: false,
        error:
          'Un ou plusieurs bénévoles sélectionnés ne font pas partie des membres de ton association.',
      };
    }
  }

  const { data: profileRows, error: pErr } = await supabase
    .from('profiles')
    .select(
      'id, username, first_name, last_name, gender, volunteer_public_name_mode, role, phone, email, association_name, siret, association_address, association_postal_code, association_city, user_address, user_postal_code, user_city, address_scope, user_country, association_country'
    )
    .in('id', unique);

  if (pErr) {
    return { ok: false, error: pErr.message };
  }

  const byId = new Map(
    (profileRows ?? []).map((row) => [
      row.id as string,
      mapProfile(row as Record<string, unknown>),
    ])
  );

  const genderProbe: Pick<Mission, 'volunteerGender'> = {
    volunteerGender: params.volunteerGender,
  };

  for (const id of unique) {
    const u = byId.get(id);
    if (!u || u.role !== 'benevole') {
      return {
        ok: false,
        error: 'Profil bénévole introuvable pour un membre sélectionné.',
      };
    }
    if (!volunteerMatchesMissionGender(u.gender, genderProbe as Mission)) {
      return {
        ok: false,
        error: `${volunteerLabelForAssociation(u)} ne correspond pas au genre demandé pour cette mission (ou choisis « Non précisé »).`,
      };
    }
  }

  const candidatureRows: Record<string, unknown>[] = [];
  for (const missionId of params.missionIds) {
    for (const id of unique) {
      const u = byId.get(id)!;
      candidatureRows.push({
        mission_id: missionId,
        volunteer_id: id,
        volunteer_name: volunteerLabelForAssociation(u),
        volunteer_phone: u.phone || '',
        volunteer_message: '',
        status: 'acceptee',
      });
    }
  }

  const { error: insErr } = await supabase
    .from('candidatures')
    .insert(candidatureRows);

  if (insErr) {
    return { ok: false, error: insErr.message };
  }
  return { ok: true };
}

function mapProfile(
  row: Record<string, unknown>,
  email?: string
): User {
  return {
    id: row.id as string,
    firstName: row.first_name as string,
    lastName: row.last_name as string,
    email: email || (row.email as string) || '',
    phone: (row.phone as string) || '',
    role: row.role as UserRole,
    associationName: (row.association_name as string) || '',
    siret: (row.siret as string) || '',
    associationAddress: (row.association_address as string) || '',
    associationPostalCode: (row.association_postal_code as string) || '',
    associationCity: (row.association_city as string) || '',
    username: (row.username as string) || '',
    userAddress: (row.user_address as string) || '',
    userPostalCode: (row.user_postal_code as string) || '',
    userCity: (row.user_city as string) || '',
    gender: ((row.gender as UserGender) || 'homme') as UserGender,
    volunteerPublicNameMode:
      row.volunteer_public_name_mode === 'real_name'
        ? 'real_name'
        : 'username',
    addressScope:
      row.address_scope === 'international' ? 'international' : 'france',
    userCountry: ((row.user_country as string) || 'France').trim() || 'France',
    associationCountry:
      ((row.association_country as string) || 'France').trim() || 'France',
  };
}

/** Lecture fichier image côté RN (fetch(uri).blob() est souvent vide selon les URIs galerie). */
function inferImageMimeFromUri(uri: string): string {
  const u = uri.toLowerCase();
  if (u.includes('.png')) return 'image/png';
  if (u.includes('.webp')) return 'image/webp';
  if (u.includes('.heic') || u.includes('.heif')) return 'image/heic';
  return 'image/jpeg';
}

function fileExtensionForImageMime(mime: string): string {
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  return 'jpg';
}

function mapMessage(row: Record<string, unknown>): Message {
  return {
    id: row.id as string,
    missionId: row.mission_id as string,
    senderId: row.sender_id as string,
    senderName: row.sender_name as string,
    content: (row.content as string) ?? '',
    createdAt: row.created_at as string,
    imageStoragePath: (row.image_storage_path as string | null) ?? null,
    isSystem: Boolean(row.is_system),
  };
}

type RegisterResult =
  | { success: true }
  | { success: true; needsEmailVerification: true; email: string }
  | { success: false; error: string };

type LoginResult =
  | { success: true }
  | { success: false; error: string; needsEmailVerification?: boolean };

// ─── Interface du store ────────────────────────────────────────────────────

interface AppState {
  // Auth
  isAuthenticated: boolean;
  currentUser: User | null;
  currentSpace: AppSpace;
  isLoading: boolean;

  /** Préférences indicateurs accueil (persistées) */
  notificationPrefs: NotificationPrefs;

  // Données (cache local, synchronisé avec Supabase)
  missions: Mission[];
  candidatures: Candidature[];
  missionMessages: Message[];
  unreadChatMissionIds: string[];
  /** Après « vu » dans Mes engagements (AsyncStorage) : recalcule le point sur la tab bar. */
  engagementsAckEpoch: number;
  touchEngagementsAck: () => void;

  // Auth
  checkSession: () => Promise<void>;
  register: (data: {
    firstName: string;
    lastName: string;
    email: string;
    password: string;
    role: UserRole;
    associationName: string;
    siret: string;
    associationAddress: string;
    associationPostalCode: string;
    associationCity: string;
    username: string;
    /** Bénévole : domicile (obligatoire à l'inscription) */
    userAddress: string;
    userPostalCode: string;
    userCity: string;
    addressScope: AddressScope;
    /** Bénévole : pays du domicile (« France » ou saisie libre). */
    userCountry: string;
    /** Association : pays du siège. */
    associationCountry: string;
    /** Obligatoire pour les bénévoles ; ignoré pour les associations (défaut base). */
    gender?: UserGender;
    /** Bénévole : nom légal ou pseudo visible par les associations (défaut app : pseudo). */
    volunteerPublicNameMode?: VolunteerPublicNameMode;
  }) => Promise<RegisterResult>;
  resendSignupVerificationEmail: (
    email: string
  ) => Promise<{ success: boolean; error?: string }>;
  checkUsernameAvailable: (
    username: string,
    excludeUserId?: string | null
  ) => Promise<boolean>;
  updateProfile: (data: {
    username?: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    newPassword?: string;
    associationName?: string;
    siret?: string;
    associationAddress?: string;
    associationPostalCode?: string;
    associationCity?: string;
    userAddress?: string;
    userPostalCode?: string;
    userCity?: string;
    gender?: UserGender;
    volunteerPublicNameMode?: VolunteerPublicNameMode;
    addressScope?: AddressScope;
    userCountry?: string;
    associationCountry?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  login: (email: string, password: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
  switchSpace: () => void;

  loadNotificationPrefs: () => Promise<void>;
  setNotificationPref: <K extends keyof NotificationPrefs>(
    key: K,
    value: NotificationPrefs[K]
  ) => Promise<void>;

  // Données
  fetchMissions: (opts?: { skipExtensionProcess?: boolean }) => Promise<void>;
  /** Matérialise les prolongements de récurrence lorsque la fenêtre J-21 est atteinte. */
  processPendingRecurrenceExtensions: () => Promise<void>;
  requestRecurrenceExtension: (
    groupId: string
  ) => Promise<{ success: boolean; error?: string }>;
  cancelRecurrenceExtension: (
    groupId: string
  ) => Promise<{ success: boolean; error?: string }>;
  fetchRecurrenceExtensionPending: (groupId: string) => Promise<boolean>;
  fetchCandidatures: () => Promise<void>;
  /** IDs des associations dont le bénévole connecté est membre inscrit. */
  memberAssociationIds: string[];
  fetchMyAssociationMemberships: () => Promise<void>;
  fetchAssociationMembers: () => Promise<AssociationMemberPreview[]>;
  addAssociationMember: (
    volunteerId: string
  ) => Promise<{ success: boolean; error?: string }>;
  removeAssociationMember: (
    volunteerId: string
  ) => Promise<{ success: boolean; error?: string }>;
  searchVolunteersByUsername: (
    query: string
  ) => Promise<{ id: string; username: string; firstName: string; lastName: string }[]>;
  addMission: (
    mission: MissionCreateInput
  ) => Promise<{ success: boolean; error?: string }>;
  addMissions: (
    missions: MissionCreateInput[]
  ) => Promise<{ success: boolean; error?: string; count?: number }>;
  updateMission: (
    missionId: string,
    data: Omit<
      Mission,
      'id' | 'associationId' | 'associationName' | 'recurrenceGroupId'
    > & {
      associationName?: string;
    }
  ) => Promise<{ success: boolean; error?: string }>;
  deleteMission: (missionId: string) => Promise<{ success: boolean; error?: string }>;
  /** Supprime les missions du groupe dont la date (iso) est >= à celle de la mission de référence. */
  deleteMissionsByRecurrenceGroup: (
    groupId: string,
    fromIsoDateInclusive: string
  ) => Promise<{ success: boolean; error?: string; count?: number }>;
  fetchMissionMessages: (missionId: string) => Promise<void>;
  sendMessage: (
    missionId: string,
    contentOrPayload:
      | string
      | { text?: string; localImageUri?: string | null }
  ) => Promise<{ success: boolean; error?: string }>;
  /** Dernière ouverture du fil par les autres (pour « lu » / accusé de lecture). */
  fetchMissionChatPeerReads: (
    missionId: string
  ) => Promise<
    { userId: string; displayName: string; lastReadAt: string }[]
  >;
  addRealtimeMessage: (message: Message) => void;
  applyToMission: (
    missionId: string,
    options?: { message?: string }
  ) => Promise<boolean>;
  updateCandidatureStatus: (
    id: string,
    status: CandidatureStatus
  ) => Promise<boolean>;
  /** Association : pointage présent / absent après le début de mission. */
  setParticipantAttendanceOutcome: (
    candidatureId: string,
    outcome: AttendanceOutcome
  ) => Promise<boolean>;
  clearParticipantAttendanceOutcome: (candidatureId: string) => Promise<boolean>;
  deleteCandidature: (id: string) => Promise<boolean>;
  searchUserByEmail: (email: string) => Promise<User | null>;
  addParticipant: (
    missionId: string,
    volunteerId: string | null,
    volunteerName: string
  ) => Promise<boolean>;
  fetchUnreadChats: () => Promise<void>;
  markChatRead: (missionId: string) => Promise<void>;

  // Sélecteurs (synchrones, depuis le cache local)
  hasApplied: (missionId: string) => boolean;
  getVolunteerRequests: () => CandidatureWithMission[];
  getVolunteerEngagements: () => CandidatureWithMission[];
  getAssociationApplications: () => CandidatureWithMission[];
}

// ─── Store Zustand ─────────────────────────────────────────────────────────

export const useAppStore = create<AppState>((set, get) => ({
  isAuthenticated: false,
  currentUser: null,
  currentSpace: 'benevole',
  isLoading: true,
  notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
  missions: [],
  candidatures: [],
  memberAssociationIds: [],
  missionMessages: [],
  unreadChatMissionIds: [],
  engagementsAckEpoch: 0,

  touchEngagementsAck: () =>
    set((s) => ({ engagementsAckEpoch: s.engagementsAckEpoch + 1 })),

  // ═══════════════════════════════════════════════════════════════════════
  // AUTHENTIFICATION
  // ═══════════════════════════════════════════════════════════════════════

  checkSession: async () => {
    try {
      set({ isLoading: true });
      const { data: { session } } = await supabase.auth.getSession();

      if (!session?.user) {
        set({
          isAuthenticated: false,
          currentUser: null,
          memberAssociationIds: [],
          isLoading: false,
        });
        return;
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .single();

      if (profile) {
        const user = mapProfile(profile, session.user.email ?? '');
        set({
          isAuthenticated: true,
          currentUser: user,
          currentSpace: user.role,
          isLoading: false,
        });
        await get().fetchMissions();
        await get().fetchCandidatures();
        await get().fetchMyAssociationMemberships();
        await get().loadNotificationPrefs();
      } else {
        set({
          isAuthenticated: false,
          currentUser: null,
          memberAssociationIds: [],
          isLoading: false,
        });
      }
    } catch {
      set({
        isAuthenticated: false,
        currentUser: null,
        memberAssociationIds: [],
        isLoading: false,
      });
    }
  },

  loadNotificationPrefs: async () => {
    const user = get().currentUser;
    if (!user) return;
    const prefs = await loadNotificationPrefsFromStorage(user.id);
    set({ notificationPrefs: prefs });
  },

  setNotificationPref: async (key, value) => {
    const user = get().currentUser;
    if (!user) return;
    const prev = get().notificationPrefs;
    const next = { ...prev, [key]: value };
    set({ notificationPrefs: next });
    await saveNotificationPrefs(user.id, next);
  },

  register: async (data) => {
    try {
      const u = normalizeUsername(data.username);
      if (!isValidUsernameFormat(u)) {
        return {
          success: false,
          error:
            'Nom d\'utilisateur : 3 à 20 car. (lettres, chiffres, _) ; espaces → _.',
        };
      }

      const available = await get().checkUsernameAvailable(u, null);
      if (!available) {
        return {
          success: false,
          error: 'Ce nom d\'utilisateur est déjà pris.',
        };
      }

      const { data: authData, error: authError } =
        await supabase.auth.signUp({
          email: data.email.trim().toLowerCase(),
          password: data.password,
          options: {
            emailRedirectTo: getEmailRedirectUrl(),
            data: {
              first_name: data.firstName.trim(),
              last_name: data.lastName.trim(),
              phone: '',
              role: data.role,
              username: u,
              association_name:
                data.role === 'association'
                  ? data.associationName.trim()
                  : '',
              siret:
                data.role === 'association'
                  ? data.siret.trim()
                  : '',
              association_address:
                data.role === 'association'
                  ? data.associationAddress.trim()
                  : '',
              association_postal_code:
                data.role === 'association'
                  ? data.associationPostalCode.trim()
                  : '',
              association_city:
                data.role === 'association'
                  ? data.associationCity.trim()
                  : '',
              user_address:
                data.role === 'benevole' ? data.userAddress.trim() : '',
              user_postal_code:
                data.role === 'benevole'
                  ? data.userPostalCode.replace(/\s/g, '').trim()
                  : '',
              user_city:
                data.role === 'benevole' ? data.userCity.trim() : '',
              ...(data.role === 'benevole' && data.gender
                ? { gender: data.gender }
                : {}),
              ...(data.role === 'benevole'
                ? {
                    volunteer_public_name_mode:
                      data.volunteerPublicNameMode === 'real_name'
                        ? 'real_name'
                        : 'username',
                  }
                : {}),
              address_scope:
                data.addressScope === 'international'
                  ? 'international'
                  : 'france',
              user_country:
                data.role === 'benevole'
                  ? data.userCountry.trim()
                  : 'France',
              association_country:
                data.role === 'association'
                  ? data.associationCountry.trim()
                  : 'France',
            },
          },
        });

      if (authError) {
        return { success: false, error: authError.message };
      }

      if (!authData.session) {
        if (authData.user?.id) {
          return {
            success: true,
            needsEmailVerification: true,
            email: data.email.trim().toLowerCase(),
          };
        }
        return {
          success: false,
          error:
            'Inscription incomplète. Réessaie ou contacte le support si le problème persiste.',
        };
      }

      const uid = authData.user!.id;
      const email = authData.user!.email ?? '';

      const profilePatch: {
        address_scope: AddressScope;
        user_country?: string;
        association_country?: string;
      } = {
        address_scope:
          data.addressScope === 'international'
            ? 'international'
            : 'france',
      };
      if (data.role === 'benevole') {
        profilePatch.user_country = data.userCountry.trim();
      } else {
        profilePatch.association_country = data.associationCountry.trim();
      }

      await supabase.from('profiles').update(profilePatch).eq('id', uid);

      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', uid)
        .single();

      if (!profile) {
        return {
          success: false,
          error: 'Profil introuvable après inscription.',
        };
      }

      let user = mapProfile(profile, email);
      if (
        data.addressScope === 'international' &&
        user.addressScope !== 'international'
      ) {
        user = {
          ...user,
          addressScope: 'international',
          ...(data.role === 'benevole'
            ? { userCountry: data.userCountry.trim() }
            : {
                associationCountry: data.associationCountry.trim(),
              }),
        };
      }

      set({
        isAuthenticated: true,
        currentUser: user,
        currentSpace: user.role,
      });
      await get().fetchMissions();
      await get().fetchCandidatures();
      await get().fetchMyAssociationMemberships();
      await get().loadNotificationPrefs();

      return { success: true };
    } catch (e: unknown) {
      const message =
        e instanceof Error ? e.message : "L'inscription a échoué.";
      return { success: false, error: message };
    }
  },

  resendSignupVerificationEmail: async (email) => {
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) {
      return { success: false, error: 'Adresse e-mail manquante.' };
    }
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: trimmed,
      options: { emailRedirectTo: getEmailRedirectUrl() },
    });
    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true };
  },

  login: async (email, password) => {
    try {
      const { data: authData, error: authError } =
        await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });

      if (authError) {
        const needsEmailVerification =
          authError.code === 'email_not_confirmed' ||
          authError.message
            ?.toLowerCase()
            .includes('email not confirmed');
        return {
          success: false,
          error: needsEmailVerification
            ? 'Tu dois d’abord confirmer ton e-mail : ouvre le lien reçu après inscription, puis reconnecte-toi.'
            : authError.message,
          ...(needsEmailVerification ? { needsEmailVerification: true } : {}),
        };
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authData.user.id)
        .single();

      if (!profile) {
        return { success: false, error: 'Profil introuvable.' };
      }

      const user = mapProfile(profile, authData.user.email ?? '');
      set({
        isAuthenticated: true,
        currentUser: user,
        currentSpace: user.role,
      });
      await get().fetchMissions();
      await get().fetchCandidatures();
      await get().fetchMyAssociationMemberships();
      await get().loadNotificationPrefs();

      return { success: true };
    } catch (e: unknown) {
      const message =
        e instanceof Error ? e.message : 'La connexion a échoué.';
      return { success: false, error: message };
    }
  },

  logout: async () => {
    await supabase.auth.signOut();
    set({
      isAuthenticated: false,
      currentUser: null,
      currentSpace: 'benevole',
      missions: [],
      candidatures: [],
      memberAssociationIds: [],
      notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
    });
  },

  switchSpace: () => {
    set((state) => ({
      currentSpace:
        state.currentSpace === 'benevole' ? 'association' : 'benevole',
    }));
  },

  // ═══════════════════════════════════════════════════════════════════════
  // CHARGEMENT DES DONNÉES
  // ═══════════════════════════════════════════════════════════════════════

  fetchMissions: async (opts?: { skipExtensionProcess?: boolean }) => {
    try {
      const { data, error } = await supabase
        .from('missions')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && data) {
        set({ missions: data.map(mapMission) });
      }
      if (!opts?.skipExtensionProcess) {
        await get().processPendingRecurrenceExtensions();
      }
    } catch {
      // silencieux ; les données existantes restent en cache
    }
  },

  processPendingRecurrenceExtensions: async () => {
    const user = get().currentUser;
    if (!user || user.role !== 'association') return;

    const { data: pendingRows, error: pErr } = await supabase
      .from('recurrence_extension')
      .select('recurrence_group_id, association_id')
      .not('pending_extension_requested_at', 'is', null);

    if (pErr || !pendingRows?.length) return;

    const assoName =
      user.associationName || `${user.firstName} ${user.lastName}`;
    let didMaterialize = false;

    for (const row of pendingRows) {
      if (row.association_id !== user.id) continue;

      const groupId = row.recurrence_group_id as string;

      const { data: missionRows, error: mErr } = await supabase
        .from('missions')
        .select('*')
        .eq('recurrence_group_id', groupId)
        .is('deleted_at', null);

      if (mErr || !missionRows?.length) {
        await supabase
          .from('recurrence_extension')
          .delete()
          .eq('recurrence_group_id', groupId);
        continue;
      }

      const missions = missionRows.map(mapMission);
      const recurrenceKind = detectRecurrenceKind(missions);
      if (!recurrenceKind) continue;

      const sorted = [...missions].sort((a, b) =>
        a.isoDate.localeCompare(b.isoDate)
      );
      const maxIso = sorted[sorted.length - 1]!.isoDate;

      if (!isPastMaterializationThreshold(maxIso, recurrenceKind)) continue;

      const template = getTemplateMissionForGroup(missions);
      if (!template || template.associationId !== user.id) continue;

      const monthDay =
        recurrenceKind === 'monthly'
          ? getMonthDayFromMission(template)
          : 1;

      const dateObjs = generateExtensionDatesAfterLast(
        recurrenceKind,
        maxIso,
        RECURRENCE_BATCH_EXTENSION,
        monthDay
      );
      const existingIso = new Set(missions.map((m) => m.isoDate));

      const rowsToInsert = [];
      for (const d of dateObjs) {
        const { isoDate, frenchDate, dayName } = formatDateInfoForMission(d);
        if (existingIso.has(isoDate)) continue;
        rowsToInsert.push({
          title: template.title,
          description: template.description,
          city: template.city,
          postal_code: template.postalCode,
          address: template.address,
          date: frenchDate,
          iso_date: isoDate,
          day: dayName,
          start_time: template.startTime,
          end_time: template.endTime,
          moment: template.moment,
          distance: template.distance,
          association_id: user.id,
          association_name: assoName,
          volunteers_needed: template.volunteersNeeded,
          recurrence_group_id: groupId,
          volunteer_gender: template.volunteerGender,
          visibility:
            template.visibility === 'members_only'
              ? 'members_only'
              : 'public',
        });
      }

      if (rowsToInsert.length === 0) {
        await supabase
          .from('recurrence_extension')
          .update({
            pending_extension_requested_at: null,
            updated_at: new Date().toISOString(),
          })
          .eq('recurrence_group_id', groupId);
        continue;
      }

      const { error: insErr } = await supabase
        .from('missions')
        .insert(rowsToInsert);
      if (insErr) continue;

      didMaterialize = true;
      await supabase
        .from('recurrence_extension')
        .update({
          pending_extension_requested_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq('recurrence_group_id', groupId);
    }

    if (didMaterialize) {
      await get().fetchMissions({ skipExtensionProcess: true });
    }
  },

  requestRecurrenceExtension: async (groupId: string) => {
    const user = get().currentUser;
    if (!user || user.role !== 'association') {
      return { success: false, error: 'Réservé aux associations.' };
    }

    const { data: ms } = await supabase
      .from('missions')
      .select('id')
      .eq('recurrence_group_id', groupId)
      .eq('association_id', user.id)
      .is('deleted_at', null)
      .limit(1);

    if (!ms?.length) {
      return { success: false, error: 'Série introuvable.' };
    }

    const { error } = await supabase.from('recurrence_extension').upsert(
      {
        recurrence_group_id: groupId,
        association_id: user.id,
        pending_extension_requested_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'recurrence_group_id' }
    );

    if (error) return { success: false, error: error.message };
    return { success: true };
  },

  cancelRecurrenceExtension: async (groupId: string) => {
    const user = get().currentUser;
    if (!user || user.role !== 'association') {
      return { success: false, error: 'Réservé aux associations.' };
    }

    const { data: ms } = await supabase
      .from('missions')
      .select('id')
      .eq('recurrence_group_id', groupId)
      .eq('association_id', user.id)
      .is('deleted_at', null)
      .limit(1);

    if (!ms?.length) {
      return { success: false, error: 'Série introuvable.' };
    }

    const { error } = await supabase
      .from('recurrence_extension')
      .update({
        pending_extension_requested_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('recurrence_group_id', groupId)
      .eq('association_id', user.id);

    if (error) return { success: false, error: error.message };
    return { success: true };
  },

  fetchRecurrenceExtensionPending: async (groupId: string) => {
    const { data } = await supabase
      .from('recurrence_extension')
      .select('pending_extension_requested_at')
      .eq('recurrence_group_id', groupId)
      .maybeSingle();
    return Boolean(data?.pending_extension_requested_at);
  },

  fetchCandidatures: async () => {
    try {
      const { error: purgeErr } = await supabase.rpc(
        'delete_candidatures_pending_after_mission_end'
      );
      if (purgeErr && __DEV__) {
        console.warn(
          '[fetchCandidatures] delete_candidatures_pending_after_mission_end',
          purgeErr.message
        );
      }

      const { data, error } = await supabase
        .from('candidatures')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && data) {
        set({ candidatures: data.map(mapCandidature) });
        /** Recalcule les badges messagerie (bénévole : missions acceptées enfin connues). */
        void get().fetchUnreadChats();
      }
    } catch {
      // silencieux
    }
  },

  fetchMyAssociationMemberships: async () => {
    const user = get().currentUser;
    if (!user || user.role !== 'benevole') {
      set({ memberAssociationIds: [] });
      return;
    }
    try {
      const { data, error } = await supabase
        .from('association_members')
        .select('association_id')
        .eq('volunteer_id', user.id);
      if (error) {
        if (__DEV__) {
          console.warn('[fetchMyAssociationMemberships]', error.message);
        }
        set({ memberAssociationIds: [] });
        return;
      }
      set({
        memberAssociationIds: (data ?? []).map(
          (r) => r.association_id as string
        ),
      });
    } catch {
      set({ memberAssociationIds: [] });
    }
  },

  fetchAssociationMembers: async () => {
    const user = get().currentUser;
    if (!user || user.role !== 'association') return [];
    try {
      const { data: rows, error } = await supabase
        .from('association_members')
        .select('volunteer_id')
        .eq('association_id', user.id);
      if (error || !rows?.length) {
        if (__DEV__ && error) {
          console.warn('[fetchAssociationMembers]', error.message);
        }
        return [];
      }
      const ids = [...new Set(rows.map((r) => r.volunteer_id as string))];
      const { data: profs } = await supabase
        .from('profiles')
        .select('id, username, first_name, last_name')
        .in('id', ids);
      const byId = new Map((profs ?? []).map((p) => [p.id as string, p]));
      const out: AssociationMemberPreview[] = [];
      for (const id of ids) {
        const p = byId.get(id);
        if (!p) continue;
        out.push({
          volunteerId: id,
          username: (p.username as string) || '',
          firstName: (p.first_name as string) || '',
          lastName: (p.last_name as string) || '',
        });
      }
      out.sort((a, b) =>
        a.username.localeCompare(b.username, 'fr', { sensitivity: 'base' })
      );
      return out;
    } catch {
      return [];
    }
  },

  addAssociationMember: async (volunteerId) => {
    const user = get().currentUser;
    if (!user || user.role !== 'association') {
      return { success: false, error: 'Réservé aux associations.' };
    }
    const vid = volunteerId.trim();
    if (!vid || vid === user.id) {
      return { success: false, error: 'Bénévole invalide.' };
    }
    try {
      const { data: profile, error: pErr } = await supabase
        .from('profiles')
        .select('id, role')
        .eq('id', vid)
        .maybeSingle();
      if (pErr || !profile || profile.role !== 'benevole') {
        return {
          success: false,
          error: 'Ce compte n’est pas un profil bénévole.',
        };
      }
      const { error } = await supabase.from('association_members').insert({
        association_id: user.id,
        volunteer_id: vid,
      });
      if (error) {
        if (error.code === '23505') {
          return {
            success: false,
            error: 'Ce bénévole est déjà membre.',
          };
        }
        return { success: false, error: error.message };
      }
      return { success: true };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur inconnue';
      return { success: false, error: msg };
    }
  },

  removeAssociationMember: async (volunteerId) => {
    const user = get().currentUser;
    if (!user || user.role !== 'association') {
      return { success: false, error: 'Réservé aux associations.' };
    }
    try {
      const { error } = await supabase
        .from('association_members')
        .delete()
        .eq('association_id', user.id)
        .eq('volunteer_id', volunteerId.trim());
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur inconnue';
      return { success: false, error: msg };
    }
  },

  searchVolunteersByUsername: async (query) => {
    const user = get().currentUser;
    if (!user || user.role !== 'association') return [];
    const safe = query
      .trim()
      .replace(/[^a-zA-Z0-9_]/g, '')
      .slice(0, 20);
    if (safe.length < 2) return [];
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, username, first_name, last_name')
        .eq('role', 'benevole')
        .ilike('username', `${safe}%`)
        .neq('id', user.id)
        .limit(20);
      if (error || !data) return [];
      return data.map((r) => ({
        id: r.id as string,
        username: (r.username as string) || '',
        firstName: (r.first_name as string) || '',
        lastName: (r.last_name as string) || '',
      }));
    } catch {
      return [];
    }
  },

  // ═══════════════════════════════════════════════════════════════════════
  // ACTIONS MÉTIER
  // ═══════════════════════════════════════════════════════════════════════

  addMission: async (missionData) => {
    const user = get().currentUser;
    if (!user) return { success: false, error: 'Non connecté' };

    if (
      isMissionStartDateTimeInPast(
        missionData.isoDate,
        missionData.startTime
      )
    ) {
      return {
        success: false,
        error:
          'La date et l’heure de début ne peuvent pas être dans le passé.',
      };
    }

    const preEnrolled =
      user.role === 'association'
        ? missionData.preEnrolledMemberIds ?? []
        : [];

    try {
      const { data: inserted, error } = await supabase
        .from('missions')
        .insert({
          title: missionData.title,
          description: missionData.description,
          city: missionData.city,
          postal_code: missionData.postalCode,
          address: missionData.address,
          country: missionData.country.trim() || 'France',
          date: missionData.date,
          iso_date: missionData.isoDate,
          day: missionData.day,
          start_time: missionData.startTime,
          end_time: missionData.endTime,
          moment: missionData.moment,
          distance: missionData.distance,
          association_id: user.id,
          association_name:
            user.associationName || `${user.firstName} ${user.lastName}`,
          volunteers_needed: missionData.volunteersNeeded,
          recurrence_group_id: null,
          volunteer_gender: missionData.volunteerGender,
          visibility:
            missionData.visibility === 'members_only'
              ? 'members_only'
              : 'public',
        })
        .select('id')
        .single();

      if (error) return { success: false, error: error.message };
      const missionId = inserted?.id as string;
      if (!missionId) {
        return { success: false, error: 'Mission créée sans identifiant.' };
      }

      if (preEnrolled.length > 0) {
        const enroll = await enrollAssociationMembersAsAccepted({
          associationId: user.id,
          missionIds: [missionId],
          volunteerIds: preEnrolled,
          volunteerGender: missionData.volunteerGender,
          volunteersNeeded: missionData.volunteersNeeded,
        });
        if (!enroll.ok) {
          await softDeleteMissionsForRollback([missionId], user.id);
          return { success: false, error: enroll.error };
        }
      }

      await get().fetchMissions();
      await get().fetchCandidatures();
      return { success: true };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur inconnue';
      return { success: false, error: msg };
    }
  },

  addMissions: async (missionsData) => {
    const user = get().currentUser;
    if (!user) return { success: false, error: 'Non connecté' };

    for (const m of missionsData) {
      if (isMissionStartDateTimeInPast(m.isoDate, m.startTime)) {
        return {
          success: false,
          error:
            'Au moins une occurrence a une date ou heure de début déjà passée.',
        };
      }
    }

    const assoName =
      user.associationName || `${user.firstName} ${user.lastName}`;
    const recurrenceGroupId =
      missionsData.length > 1
        ? typeof globalThis.crypto?.randomUUID === 'function'
          ? globalThis.crypto.randomUUID()
          : `xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`.replace(/[xy]/g, (c) => {
              const r = (Math.random() * 16) | 0;
              const v = c === 'x' ? r : (r & 0x3) | 0x8;
              return v.toString(16);
            })
        : null;

    const rows = missionsData.map((m) => ({
      title: m.title,
      description: m.description,
      city: m.city,
      postal_code: m.postalCode,
      address: m.address,
      country: m.country.trim() || 'France',
      date: m.date,
      iso_date: m.isoDate,
      day: m.day,
      start_time: m.startTime,
      end_time: m.endTime,
      moment: m.moment,
      distance: m.distance,
      association_id: user.id,
      association_name: assoName,
      volunteers_needed: m.volunteersNeeded,
      recurrence_group_id: recurrenceGroupId,
      volunteer_gender: m.volunteerGender,
      visibility:
        m.visibility === 'members_only' ? 'members_only' : 'public',
    }));

    const preEnrolled =
      user.role === 'association'
        ? missionsData.find((m) => m.preEnrolledMemberIds?.length)
            ?.preEnrolledMemberIds ?? []
        : [];
    const templateMission = missionsData[0];

    try {
      const { data: insertedRows, error } = await supabase
        .from('missions')
        .insert(rows)
        .select('id');
      if (error) return { success: false, error: error.message };

      const missionIds = (insertedRows ?? []).map((r) => r.id as string);
      if (missionIds.length !== rows.length) {
        return {
          success: false,
          error: 'Publication interrompue : identifiants de mission manquants.',
        };
      }

      if (preEnrolled.length > 0 && templateMission) {
        const enroll = await enrollAssociationMembersAsAccepted({
          associationId: user.id,
          missionIds,
          volunteerIds: preEnrolled,
          volunteerGender: templateMission.volunteerGender,
          volunteersNeeded: templateMission.volunteersNeeded,
        });
        if (!enroll.ok) {
          await softDeleteMissionsForRollback(missionIds, user.id);
          return { success: false, error: enroll.error };
        }
      }

      await get().fetchMissions();
      await get().fetchCandidatures();
      return { success: true, count: rows.length };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur inconnue';
      return { success: false, error: msg };
    }
  },

  updateMission: async (missionId, data) => {
    const user = get().currentUser;
    if (!user) return { success: false, error: 'Non connecté.' };

    const existing = get().missions.find((m) => m.id === missionId);
    if (!existing || existing.associationId !== user.id) {
      return {
        success: false,
        error: 'Mission introuvable ou tu n’es pas autorisé à la modifier.',
      };
    }
    if (existing.deletedAt) {
      return {
        success: false,
        error: 'Cette mission a été supprimée et n’est plus modifiable.',
      };
    }
    if (isMissionPast(existing)) {
      return {
        success: false,
        error:
          'La mission est terminée : elle ne peut plus être modifiée.',
      };
    }

    if (isMissionStartPassed(existing)) {
      const acceptedCount = get().candidatures.filter(
        (c) => c.missionId === missionId && c.status === 'acceptee'
      ).length;
      const raw = data.volunteersNeeded;
      const next =
        typeof raw === 'number' ? raw : parseInt(String(raw), 10);
      if (!Number.isFinite(next) || next < 1) {
        return { success: false, error: 'Nombre de bénévoles invalide.' };
      }
      if (next < acceptedCount) {
        return {
          success: false,
          error: `Tu as déjà ${acceptedCount} bénévole${acceptedCount > 1 ? 's' : ''} accepté${acceptedCount > 1 ? 's' : ''}. Le nombre recherché doit être au moins égal.`,
        };
      }
      try {
        const { error } = await supabase
          .from('missions')
          .update({ volunteers_needed: next })
          .eq('id', missionId);

        if (error) return { success: false, error: error.message };

        await get().fetchMissions();
        return { success: true };
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : 'Erreur inconnue';
        return { success: false, error: msg };
      }
    }

    const associationName =
      data.associationName ??
      (user.associationName ||
        `${user.firstName} ${user.lastName}`.trim() ||
        existing.associationName);

    const iso = data.isoDate ?? existing.isoDate;
    const st = data.startTime ?? existing.startTime;
    if (isMissionStartDateTimeInPast(iso, st)) {
      return {
        success: false,
        error:
          'La date et l’heure de début ne peuvent pas être dans le passé.',
      };
    }

    const resolvedVisibility =
      data.visibility === 'members_only'
        ? 'members_only'
        : data.visibility === 'public'
          ? 'public'
          : existing.visibility;

    try {
      const { error } = await supabase
        .from('missions')
        .update({
          title: data.title,
          description: data.description,
          city: data.city,
          postal_code: data.postalCode,
          address: data.address,
          country: data.country.trim() || 'France',
          date: data.date,
          iso_date: data.isoDate,
          day: data.day,
          start_time: data.startTime,
          end_time: data.endTime,
          moment: data.moment,
          distance: data.distance,
          volunteers_needed: data.volunteersNeeded,
          association_name: associationName,
          volunteer_gender: data.volunteerGender,
          visibility:
            resolvedVisibility === 'members_only'
              ? 'members_only'
              : 'public',
        })
        .eq('id', missionId);

      if (error) return { success: false, error: error.message };

      await get().fetchMissions();
      return { success: true };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur inconnue';
      return { success: false, error: msg };
    }
  },

  deleteMission: async (missionId) => {
    const user = get().currentUser;
    if (!user || user.role !== 'association') {
      return { success: false, error: 'Action réservée aux associations.' };
    }

    const existing = get().missions.find((m) => m.id === missionId);
    if (!existing || existing.associationId !== user.id) {
      return {
        success: false,
        error: 'Mission introuvable ou tu n’es pas autorisé à la supprimer.',
      };
    }
    if (existing.deletedAt) {
      return {
        success: false,
        error: 'Cette mission a déjà été supprimée.',
      };
    }
    if (isMissionPast(existing)) {
      return {
        success: false,
        error:
          'Impossible de supprimer une mission dont la date de fin est déjà passée.',
      };
    }

    try {
      if (!missionChatArchivedAt(existing.chatPurgeAt)) {
        await insertMissionRemovedChatNotice(missionId, user);
      }

      const { error } = await supabase
        .from('missions')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', missionId)
        .eq('association_id', user.id);

      if (error) return { success: false, error: error.message };

      await markAccepteesAsAnnonceRetiree([missionId]);

      await get().fetchMissions();
      await get().fetchCandidatures();
      return { success: true };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur inconnue';
      return { success: false, error: msg };
    }
  },

  deleteMissionsByRecurrenceGroup: async (
    groupId,
    fromIsoDateInclusive
  ) => {
    const user = get().currentUser;
    if (!user || user.role !== 'association') {
      return { success: false, error: 'Action réservée aux associations.' };
    }
    if (!groupId.trim()) {
      return { success: false, error: 'Série invalide.' };
    }
    if (!fromIsoDateInclusive.trim()) {
      return { success: false, error: 'Date invalide.' };
    }

    try {
      const { data: targetRows, error: selErr } = await supabase
        .from('missions')
        .select('id, chat_purge_at, iso_date, start_time, end_time')
        .eq('association_id', user.id)
        .eq('recurrence_group_id', groupId)
        .gte('iso_date', fromIsoDateInclusive)
        .is('deleted_at', null);

      if (selErr) return { success: false, error: selErr.message };

      const rawRows = targetRows ?? [];
      if (rawRows.length === 0) {
        await get().fetchMissions();
        return { success: true, count: 0 };
      }

      const deletableRows = rawRows.filter((row) => {
        const iso = row.iso_date as string;
        const st = row.start_time as string;
        const et = row.end_time as string;
        return !isMissionPastByISOAndEndTime(iso, et, Date.now(), st);
      });

      const ids = [...new Set(deletableRows.map((r) => r.id as string))];
      const countBefore = ids.length;

      if (countBefore === 0) {
        return {
          success: false,
          error:
            'Aucune mission supprimable : les créneaux concernés sont déjà terminés.',
        };
      }

      for (const row of deletableRows) {
        const mid = row.id as string;
        if (!missionChatArchivedAt(row.chat_purge_at as string | null)) {
          await insertMissionRemovedChatNotice(mid, user);
        }
      }

      const { error } = await supabase
        .from('missions')
        .update({ deleted_at: new Date().toISOString() })
        .in('id', ids)
        .eq('association_id', user.id);

      if (error) return { success: false, error: error.message };

      await markAccepteesAsAnnonceRetiree(ids);

      const { data: remainingInGroup } = await supabase
        .from('missions')
        .select('id')
        .eq('recurrence_group_id', groupId)
        .is('deleted_at', null)
        .limit(1);

      if (!remainingInGroup?.length) {
        await supabase
          .from('recurrence_extension')
          .delete()
          .eq('recurrence_group_id', groupId)
          .eq('association_id', user.id);
      }

      await get().fetchMissions();
      await get().fetchCandidatures();
      return { success: true, count: countBefore };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur inconnue';
      return { success: false, error: msg };
    }
  },

  fetchMissionMessages: async (missionId) => {
    try {
      await supabase.rpc('run_mission_chat_retention_jobs');
    } catch {
      /* purge horaire côté serveur de repli : ignorer */
    }
    try {
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('mission_id', missionId)
        .order('created_at', { ascending: true });

      if (error) {
        set({ missionMessages: [] });
        return;
      }
      set({ missionMessages: (data ?? []).map(mapMessage) });
    } catch {
      set({ missionMessages: [] });
    }
  },

  sendMessage: async (missionId, contentOrPayload) => {
    const user = get().currentUser;
    if (!user) {
      return { success: false, error: 'Non connecté.' };
    }

    const payload =
      typeof contentOrPayload === 'string'
        ? { text: contentOrPayload, localImageUri: null as string | null }
        : {
            text: contentOrPayload.text ?? '',
            localImageUri: contentOrPayload.localImageUri ?? null,
          };

    const trimmedText = payload.text.trim();
    const localUri = payload.localImageUri?.trim() || null;

    if (!trimmedText && !localUri) {
      return { success: false, error: 'Message vide.' };
    }

    const senderName =
      user.role === 'association'
        ? user.associationName || user.firstName
        : volunteerLabelForAssociation(user);

    try {
      let imageStoragePath: string | null = null;
      if (localUri) {
        const base64 = await FileSystem.readAsStringAsync(localUri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const mime = inferImageMimeFromUri(localUri);
        const ext = fileExtensionForImageMime(mime);
        const path = `${missionId}/${user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
        const binaryString = atob(base64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        const { error: upErr } = await supabase.storage
          .from('mission-chat')
          .upload(path, bytes, {
            contentType: mime,
            upsert: false,
          });
        if (upErr) {
          return {
            success: false,
            error:
              upErr.message ||
              'Envoi de la photo refusé (stockage ou droits).',
          };
        }
        imageStoragePath = path;
      }

      const { error } = await supabase.from('messages').insert({
        mission_id: missionId,
        sender_id: user.id,
        sender_name: senderName,
        content: trimmedText,
        image_storage_path: imageStoragePath,
      });
      if (error) {
        if (imageStoragePath) {
          await supabase.storage.from('mission-chat').remove([imageStoragePath]);
        }
        return {
          success: false,
          error:
            error.message ||
            'Envoi refusé (vérifie ta connexion ou les droits sur cette mission).',
        };
      }
      await get().fetchMissionMessages(missionId);
      await get().fetchMissions();
      return { success: true };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Erreur réseau.';
      return { success: false, error: msg };
    }
  },

  fetchMissionChatPeerReads: async (missionId) => {
    const user = get().currentUser;
    if (!user) return [];

    try {
      const { data, error } = await supabase
        .from('mission_chat_read_state')
        .select('user_id, last_read_at')
        .eq('mission_id', missionId)
        .neq('user_id', user.id);

      if (error) {
        if (__DEV__) console.warn('[fetchMissionChatPeerReads]', error);
        return [];
      }
      if (!data?.length) return [];

      const mission = get().missions.find((m) => m.id === missionId);
      const inThread = get().candidatures.filter(
        (c) =>
          c.missionId === missionId &&
          (c.status === 'acceptee' ||
            c.status === 'annonce_retiree_par_association')
      );

      return data.map((row) => {
        const uid = row.user_id as string;
        let displayName = 'Participant';
        if (mission && uid === mission.associationId) {
          displayName = mission.associationName?.trim() || "L'association";
        } else {
          const c = inThread.find((x) => x.volunteerId === uid);
          if (c?.volunteerName) displayName = c.volunteerName;
        }
        return {
          userId: uid,
          displayName,
          lastReadAt: row.last_read_at as string,
        };
      });
    } catch {
      return [];
    }
  },

  addRealtimeMessage: (message) => {
    set((state) => {
      if (state.missionMessages.some((m) => m.id === message.id)) return state;
      return { missionMessages: [...state.missionMessages, message] };
    });
  },

  applyToMission: async (missionId, options) => {
    const user = get().currentUser;
    if (!user) return false;

    const mission = get().missions.find((m) => m.id === missionId);
    if (mission?.deletedAt) {
      return false;
    }
    if (mission && isMissionPast(mission)) {
      return false;
    }
    if (
      mission &&
      !volunteerMatchesMissionGender(user.gender, mission)
    ) {
      return false;
    }
    if (
      user.role === 'benevole' &&
      mission &&
      !volunteerMissionCountryMatchesUser(mission, user)
    ) {
      return false;
    }
    if (
      user.role === 'benevole' &&
      mission &&
      mission.visibility === 'members_only' &&
      mission.associationId &&
      !get().memberAssociationIds.includes(mission.associationId)
    ) {
      return false;
    }

    const volunteerMessage = (options?.message ?? '')
      .trim()
      .slice(0, MAX_VOLUNTEER_MESSAGE);

    try {
      const existing = get().candidatures.find(
        (c) => c.missionId === missionId && c.volunteerId === user.id
      );
      if (
        existing?.status === 'refusee' ||
        existing?.status === 'retiree_par_association'
      ) {
        return false;
      }
      if (existing?.status === 'annonce_retiree_par_association') {
        const { error: delErr } = await supabase
          .from('candidatures')
          .delete()
          .eq('id', existing.id);
        if (delErr) return false;
      }

      const { error } = await supabase.from('candidatures').insert({
        mission_id: missionId,
        volunteer_id: user.id,
        volunteer_name: volunteerLabelForAssociation(user),
        volunteer_phone: '',
        volunteer_message: volunteerMessage,
        status: 'en_attente',
      });

      if (error) {
        if (__DEV__) {
          console.warn('[applyToMission]', error.message);
        }
        return false;
      }

      await get().fetchCandidatures();
      return true;
    } catch {
      return false;
    }
  },

  updateCandidatureStatus: async (candidatureId, status) => {
    try {
      const { error } = await supabase
        .from('candidatures')
        .update({ status })
        .eq('id', candidatureId);

      if (error) return false;

      await get().fetchCandidatures();
      return true;
    } catch {
      return false;
    }
  },

  setParticipantAttendanceOutcome: async (candidatureId, outcome) => {
    try {
      const { error } = await supabase.rpc(
        'set_participant_attendance_outcome',
        {
          p_candidature_id: candidatureId,
          p_outcome: outcome,
        }
      );
      if (error) return false;
      await get().fetchCandidatures();
      return true;
    } catch {
      return false;
    }
  },

  clearParticipantAttendanceOutcome: async (candidatureId) => {
    try {
      const user = get().currentUser;
      if (!user || user.role !== 'association') return false;
      const c = get().candidatures.find((x) => x.id === candidatureId);
      if (!c) return false;
      const m = get().missions.find((x) => x.id === c.missionId);
      if (!m || m.associationId !== user.id) return false;
      const { error } = await supabase
        .from('candidatures')
        .update({
          attendance_outcome: null,
          attendance_marked_at: null,
        })
        .eq('id', candidatureId);
      if (error) return false;
      await get().fetchCandidatures();
      return true;
    } catch {
      return false;
    }
  },

  deleteCandidature: async (candidatureId) => {
    try {
      const user = get().currentUser;
      const c = get().candidatures.find((x) => x.id === candidatureId);
      if (
        user?.role === 'benevole' &&
        c?.volunteerId === user.id &&
        c.status === 'acceptee'
      ) {
        const m = c.missionId
          ? get().missions.find((x) => x.id === c.missionId)
          : undefined;
        if (
          m &&
          (isMissionStartPassed(m) || isMissionPast(m))
        ) {
          return false;
        }
      }
      const missionId = c?.missionId;
      const volunteerLeavingChat =
        user &&
        user.role === 'benevole' &&
        c &&
        c.volunteerId === user.id &&
        (c.status === 'acceptee' ||
          c.status === 'annonce_retiree_par_association');

      const { error } = await supabase
        .from('candidatures')
        .delete()
        .eq('id', candidatureId);

      if (error) return false;

      await get().fetchCandidatures();

      if (volunteerLeavingChat && missionId && user) {
        set((s) => ({
          unreadChatMissionIds: s.unreadChatMissionIds.filter(
            (id) => id !== missionId
          ),
          missionMessages:
            s.missionMessages.length > 0 &&
            s.missionMessages.every((m) => m.missionId === missionId)
              ? []
              : s.missionMessages,
        }));

        const key = `kheir_chat_read_${user.id}`;
        try {
          const raw = await AsyncStorage.getItem(key);
          if (raw) {
            const lastRead: Record<string, string> = JSON.parse(raw);
            if (lastRead[missionId]) {
              delete lastRead[missionId];
              await AsyncStorage.setItem(key, JSON.stringify(lastRead));
            }
          }
        } catch {
          /* ignore */
        }

        const { error: readDelErr } = await supabase
          .from('mission_chat_read_state')
          .delete()
          .eq('user_id', user.id)
          .eq('mission_id', missionId);
        if (readDelErr && __DEV__) {
          console.warn(
            '[deleteCandidature] mission_chat_read_state',
            readDelErr
          );
        }
      }

      void get().fetchUnreadChats();
      return true;
    } catch {
      return false;
    }
  },

  checkUsernameAvailable: async (username, excludeUserId = null) => {
    const u = normalizeUsername(username);
    if (!isValidUsernameFormat(u)) return false;
    try {
      const { data, error } = await supabase.rpc('is_username_available', {
        p_username: u,
        p_exclude_user_id: excludeUserId,
      });
      if (error) return false;
      return data === true;
    } catch {
      return false;
    }
  },

  updateProfile: async (data) => {
    const user = get().currentUser;
    if (!user) return { success: false, error: 'Non connecté.' };

    const profileUpdate: Record<string, unknown> = {};

    if (data.username !== undefined) {
      const u = normalizeUsername(data.username);
      if (u !== normalizeUsername(user.username)) {
        if (!isValidUsernameFormat(u)) {
          return {
            success: false,
            error:
              'Nom d\'utilisateur : 3 à 20 car. (lettres, chiffres, _) ; espaces → _.',
          };
        }
        const ok = await get().checkUsernameAvailable(u, user.id);
        if (!ok) {
          return {
            success: false,
            error: 'Ce nom d\'utilisateur est déjà pris.',
          };
        }
      }
      profileUpdate.username = u;
    }

    if (data.firstName !== undefined) {
      profileUpdate.first_name = data.firstName.trim();
    }
    if (data.lastName !== undefined) {
      profileUpdate.last_name = data.lastName.trim();
    }
    if (data.userAddress !== undefined) {
      profileUpdate.user_address = data.userAddress.trim();
    }
    if (data.userPostalCode !== undefined) {
      profileUpdate.user_postal_code = data.userPostalCode
        .replace(/\s/g, '')
        .trim();
    }
    if (data.userCity !== undefined) {
      profileUpdate.user_city = data.userCity.trim();
    }
    if (data.associationName !== undefined) {
      profileUpdate.association_name = data.associationName.trim();
    }
    if (data.siret !== undefined) {
      profileUpdate.siret = data.siret.replace(/\s/g, '').trim();
    }
    if (data.associationAddress !== undefined) {
      profileUpdate.association_address = data.associationAddress.trim();
    }
    if (data.associationPostalCode !== undefined) {
      profileUpdate.association_postal_code = data.associationPostalCode
        .replace(/\s/g, '')
        .trim();
    }
    if (data.associationCity !== undefined) {
      profileUpdate.association_city = data.associationCity.trim();
    }
    if (data.gender !== undefined) {
      if (data.gender !== 'homme' && data.gender !== 'femme') {
        return { success: false, error: 'Genre invalide.' };
      }
      profileUpdate.gender = data.gender;
    }

    if (data.volunteerPublicNameMode !== undefined) {
      if (user.role !== 'benevole') {
        return {
          success: false,
          error: 'Ce réglage ne concerne que les bénévoles.',
        };
      }
      if (
        data.volunteerPublicNameMode !== 'real_name' &&
        data.volunteerPublicNameMode !== 'username'
      ) {
        return { success: false, error: 'Mode d’affichage invalide.' };
      }
      profileUpdate.volunteer_public_name_mode =
        data.volunteerPublicNameMode;
    }

    if (data.addressScope !== undefined) {
      if (
        data.addressScope !== 'france' &&
        data.addressScope !== 'international'
      ) {
        return { success: false, error: 'Périmètre d’adresse invalide.' };
      }
      profileUpdate.address_scope = data.addressScope;
    }
    if (data.userCountry !== undefined) {
      if (user.role !== 'benevole') {
        return {
          success: false,
          error: 'Le pays du domicile ne s’applique qu’aux bénévoles.',
        };
      }
      profileUpdate.user_country = data.userCountry.trim() || 'France';
    }
    if (data.associationCountry !== undefined) {
      if (user.role !== 'association') {
        return {
          success: false,
          error: 'Le pays du siège ne s’applique qu’aux associations.',
        };
      }
      profileUpdate.association_country =
        data.associationCountry.trim() || 'France';
    }

    const newEmail =
      data.email !== undefined
        ? data.email.trim().toLowerCase()
        : undefined;
    if (newEmail !== undefined && newEmail !== user.email.toLowerCase()) {
      profileUpdate.email = newEmail;
    }

    try {
      if (Object.keys(profileUpdate).length > 0) {
        const { error: pErr } = await supabase
          .from('profiles')
          .update(profileUpdate)
          .eq('id', user.id);
        if (pErr) return { success: false, error: pErr.message };
      }

      if (newEmail !== undefined && newEmail !== user.email.toLowerCase()) {
        const { error: eErr } = await supabase.auth.updateUser({
          email: newEmail,
        });
        if (eErr) return { success: false, error: eErr.message };
      }

      if (
        data.newPassword !== undefined &&
        data.newPassword.trim().length > 0
      ) {
        if (data.newPassword.trim().length < 6) {
          return {
            success: false,
            error: 'Le mot de passe doit contenir au moins 6 caractères.',
          };
        }
        const { error: pwErr } = await supabase.auth.updateUser({
          password: data.newPassword.trim(),
        });
        if (pwErr) return { success: false, error: pwErr.message };
      }

      await get().checkSession();
      return { success: true };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Mise à jour impossible.';
      return { success: false, error: msg };
    }
  },

  searchUserByEmail: async (email) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('email', email.trim().toLowerCase())
        .eq('role', 'benevole')
        .single();

      if (error || !data) return null;
      return mapProfile(data);
    } catch {
      return null;
    }
  },

  addParticipant: async (missionId, volunteerId, volunteerName) => {
    const user = get().currentUser;
    if (!user) return false;

    const mission = get().missions.find((m) => m.id === missionId);
    if (mission?.deletedAt) return false;

    try {
      if (volunteerId) {
        const existing = get().candidatures.find(
          (c) => c.missionId === missionId && c.volunteerId === volunteerId
        );
        if (existing) {
          return await get().updateCandidatureStatus(existing.id, 'acceptee');
        }
      }

      const insertData: Record<string, unknown> = {
        mission_id: missionId,
        volunteer_name: volunteerName,
        volunteer_phone: '',
        volunteer_message: '',
        status: 'acceptee',
      };
      if (volunteerId) {
        insertData.volunteer_id = volunteerId;
      }

      const { error } = await supabase.from('candidatures').insert(insertData);
      if (error) return false;

      await get().fetchCandidatures();
      return true;
    } catch {
      return false;
    }
  },

  fetchUnreadChats: async () => {
    const state = get();
    const user = state.currentUser;
    if (!user) {
      set({ unreadChatMissionIds: [] });
      return;
    }

    const ownedIds = state.missions
      .filter((m) => m.associationId === user.id)
      .map((m) => m.id);
    const volunteerChatMissionIds = state.candidatures
      .filter(
        (c) =>
          c.volunteerId === user.id &&
          (c.status === 'acceptee' ||
            c.status === 'annonce_retiree_par_association')
      )
      .map((c) => c.missionId);
    const relevantIds = [...new Set([...ownedIds, ...volunteerChatMissionIds])];

    if (relevantIds.length === 0) {
      set({ unreadChatMissionIds: [] });
      return;
    }

    const key = `kheir_chat_read_${user.id}`;
    const raw = await AsyncStorage.getItem(key);
    let lastRead: Record<string, string> = raw ? JSON.parse(raw) : {};

    try {
      /** Aligner le cache local sur le serveur (autre appareil, réinstall, etc.). */
      const { data: serverReads, error: readErr } = await supabase
        .from('mission_chat_read_state')
        .select('mission_id, last_read_at')
        .eq('user_id', user.id)
        .in('mission_id', relevantIds);

      if (!readErr && serverReads?.length) {
        let merged = false;
        for (const row of serverReads) {
          const mid = row.mission_id as string;
          const srv = row.last_read_at as string;
          const loc = lastRead[mid];
          if (!loc || new Date(srv) > new Date(loc)) {
            lastRead[mid] = srv;
            merged = true;
          }
        }
        if (merged) {
          await AsyncStorage.setItem(key, JSON.stringify(lastRead));
        }
      } else if (readErr && __DEV__) {
        console.warn('[fetchUnreadChats] mission_chat_read_state', readErr);
      }

      // Ne pas compter ses propres messages comme « non lus » (ex. annulation avec message).
      const { data, error: msgErr } = await supabase
        .from('messages')
        .select('mission_id, created_at')
        .in('mission_id', relevantIds)
        .neq('sender_id', user.id)
        .order('created_at', { ascending: false });

      if (msgErr) {
        if (__DEV__) console.warn('[fetchUnreadChats] messages', msgErr);
        return;
      }

      if (!data || data.length === 0) {
        set({ unreadChatMissionIds: [] });
        return;
      }

      const latestByMission: Record<string, string> = {};
      for (const row of data) {
        const mid = row.mission_id as string;
        if (!latestByMission[mid]) {
          latestByMission[mid] = row.created_at as string;
        }
      }

      const unread: string[] = [];
      for (const [missionId, latest] of Object.entries(latestByMission)) {
        const lr = lastRead[missionId];
        if (!lr || new Date(latest) > new Date(lr)) {
          unread.push(missionId);
        }
      }

      set({ unreadChatMissionIds: unread });
    } catch (e) {
      if (__DEV__) console.warn('[fetchUnreadChats]', e);
    }
  },

  markChatRead: async (missionId) => {
    const user = get().currentUser;
    if (!user) return;

    const nowIso = new Date().toISOString();

    const key = `kheir_chat_read_${user.id}`;
    const raw = await AsyncStorage.getItem(key);
    const lastRead: Record<string, string> = raw ? JSON.parse(raw) : {};
    lastRead[missionId] = nowIso;
    await AsyncStorage.setItem(key, JSON.stringify(lastRead));

    const { error: upsertErr } = await supabase
      .from('mission_chat_read_state')
      .upsert(
        {
          mission_id: missionId,
          user_id: user.id,
          last_read_at: nowIso,
        },
        { onConflict: 'mission_id,user_id' }
      );
    if (upsertErr && __DEV__) {
      console.warn('[markChatRead] mission_chat_read_state', upsertErr);
    }

    set((state) => ({
      unreadChatMissionIds: state.unreadChatMissionIds.filter(
        (id) => id !== missionId
      ),
    }));
  },

  // ═══════════════════════════════════════════════════════════════════════
  // SÉLECTEURS (synchrones, depuis le cache local)
  // ═══════════════════════════════════════════════════════════════════════

  hasApplied: (missionId) => {
    const state = get();
    if (!state.currentUser) return false;
    return state.candidatures.some(
      (c) =>
        c.missionId === missionId &&
        c.volunteerId === state.currentUser!.id
    );
  },

  getVolunteerRequests: () => {
    const state = get();
    if (!state.currentUser) return [];
    return state.candidatures
      .filter((c) => c.volunteerId === state.currentUser!.id)
      .map((c) => {
        const mission = state.missions.find((m) => m.id === c.missionId);
        if (!mission) return null;
        return { ...c, mission };
      })
      .filter((c): c is CandidatureWithMission => c !== null);
  },

  getVolunteerEngagements: () => {
    const state = get();
    if (!state.currentUser) return [];
    return state.candidatures
      .filter(
        (c) =>
          c.volunteerId === state.currentUser!.id &&
          c.status === 'acceptee'
      )
      .map((c) => {
        const mission = state.missions.find((m) => m.id === c.missionId);
        if (!mission) return null;
        return { ...c, mission };
      })
      .filter((c): c is CandidatureWithMission => c !== null);
  },

  getAssociationApplications: () => {
    const state = get();
    if (!state.currentUser) return [];

    const userMissionIds = state.missions
      .filter((m) => m.associationId === state.currentUser!.id)
      .map((m) => m.id);

    return state.candidatures
      .filter((c) => userMissionIds.includes(c.missionId))
      .map((c) => {
        const mission = state.missions.find((m) => m.id === c.missionId);
        if (!mission) return null;
        return { ...c, mission };
      })
      .filter((c): c is CandidatureWithMission => c !== null);
  },
}));
