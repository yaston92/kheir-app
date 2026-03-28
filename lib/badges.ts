import AsyncStorage from '@react-native-async-storage/async-storage';

import type { NotificationPrefs } from '@/types/notifications';
import { DEFAULT_NOTIFICATION_PREFS } from '@/types/notifications';

const ACK_ACCEPTEE_PREFIX = 'kheir_ack_acceptee_';
const ACK_RETIREE_PREFIX = 'kheir_ack_retiree_';
const ACK_ANNONCE_RETIREE_PREFIX = 'kheir_ack_annonce_retiree_';
const NOTIF_PREFS_PREFIX = 'kheir_notif_prefs_';

export async function getAckAccepteeIds(userId: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(ACK_ACCEPTEE_PREFIX + userId);
    if (!raw) return [];
    const p = JSON.parse(raw) as unknown;
    return Array.isArray(p) ? (p as string[]) : [];
  } catch {
    return [];
  }
}

/** Marque des candidatures acceptées comme « vues » (ex. après ouverture de Mes engagements). */
export async function mergeAckAccepteeIds(
  userId: string,
  candidatureIds: string[]
): Promise<void> {
  if (candidatureIds.length === 0) return;
  const prev = await getAckAccepteeIds(userId);
  const merged = [...new Set([...prev, ...candidatureIds])];
  await AsyncStorage.setItem(
    ACK_ACCEPTEE_PREFIX + userId,
    JSON.stringify(merged)
  );
}

export async function getAckRetireeIds(userId: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(ACK_RETIREE_PREFIX + userId);
    if (!raw) return [];
    const p = JSON.parse(raw) as unknown;
    return Array.isArray(p) ? (p as string[]) : [];
  } catch {
    return [];
  }
}

/** Marque les retraits par l’asso comme « vus » (Mes engagements). */
export async function mergeAckRetireeIds(
  userId: string,
  candidatureIds: string[]
): Promise<void> {
  if (candidatureIds.length === 0) return;
  const prev = await getAckRetireeIds(userId);
  const merged = [...new Set([...prev, ...candidatureIds])];
  await AsyncStorage.setItem(
    ACK_RETIREE_PREFIX + userId,
    JSON.stringify(merged)
  );
}

export async function getAckAnnonceRetireeIds(
  userId: string
): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(ACK_ANNONCE_RETIREE_PREFIX + userId);
    if (!raw) return [];
    const p = JSON.parse(raw) as unknown;
    return Array.isArray(p) ? (p as string[]) : [];
  } catch {
    return [];
  }
}

export async function mergeAckAnnonceRetireeIds(
  userId: string,
  candidatureIds: string[]
): Promise<void> {
  if (candidatureIds.length === 0) return;
  const prev = await getAckAnnonceRetireeIds(userId);
  const merged = [...new Set([...prev, ...candidatureIds])];
  await AsyncStorage.setItem(
    ACK_ANNONCE_RETIREE_PREFIX + userId,
    JSON.stringify(merged)
  );
}

export async function getSeenRefusedIds(userId: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(`kheir_seen_refused_${userId}`);
    if (!raw) return [];
    const p = JSON.parse(raw) as unknown;
    return Array.isArray(p) ? (p as string[]) : [];
  } catch {
    return [];
  }
}

export async function loadNotificationPrefs(
  userId: string
): Promise<NotificationPrefs> {
  try {
    const raw = await AsyncStorage.getItem(NOTIF_PREFS_PREFIX + userId);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
    const p = JSON.parse(raw) as Partial<NotificationPrefs> & {
      associationBadgeChat?: boolean;
    };
    const base = { ...DEFAULT_NOTIFICATION_PREFS, ...p };
    if (p.missionChatUnread === undefined && p.associationBadgeChat !== undefined) {
      base.missionChatUnread = p.associationBadgeChat;
    }
    return base;
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export async function saveNotificationPrefs(
  userId: string,
  prefs: NotificationPrefs
): Promise<void> {
  await AsyncStorage.setItem(
    NOTIF_PREFS_PREFIX + userId,
    JSON.stringify(prefs)
  );
}
