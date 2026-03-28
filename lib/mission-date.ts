import type { Mission } from '@/types';

const MS_DAY = 86400000;

/**
 * Timestamp local (ms) du début (jour ISO + heure de début).
 * Jour : YYYY-MM-DD (éventuellement préfixé avant un "T…").
 * Heure : HH:MM ou HH:MM:SS (retour Supabase / TIME), éventuellement avec espaces.
 */
export function missionStartTimestampMs(
  isoDate: string,
  startTime: string
): number {
  const dayPart = isoDate.trim().slice(0, 10);
  const parts = dayPart.split('-').map((x) => parseInt(x, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return 0;
  const [y, mo, d] = parts;

  const tm = startTime.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!tm) return 0;
  const sh = parseInt(tm[1], 10);
  const sm = parseInt(tm[2], 10);
  if (sh < 0 || sh > 23 || sm < 0 || sm > 59) return 0;

  const start = new Date(y, mo - 1, d, sh, sm, 0, 0);
  const t = start.getTime();
  return Number.isNaN(t) ? 0 : t;
}

/**
 * Timestamp du début de mission (jour + heure de début), pour tris et scores.
 */
export function missionStartTimestamp(mission: Mission): number {
  return missionStartTimestampMs(mission.isoDate, mission.startTime);
}

/**
 * True si la date ISO + heure de début sont déjà passées (ou invalides).
 * Utile pour refuser la publication / mise à jour d’une mission dans le passé.
 */
export function isMissionStartDateTimeInPast(
  isoDate: string,
  startTime: string,
  nowMs: number = Date.now()
): boolean {
  const t = missionStartTimestampMs(isoDate, startTime);
  if (!Number.isFinite(t) || t === 0) return true;
  return t <= nowMs;
}

/**
 * True dès que l’instant de début (jour + heure de début) est atteint ou dépassé.
 * À utiliser pour masquer les annonces « plus disponibles » côté bénévole.
 */
export function isMissionStartPassed(
  mission: Mission,
  nowMs: number = Date.now()
): boolean {
  const start = missionStartTimestamp(mission);
  if (start === 0) return true;
  return start <= nowMs;
}

/**
 * Fin de mission en ms (local). Si l'heure de fin est avant l'heure de début
 * sur le même jour calendaire, la fin est le lendemain (créneau après minuit),
 * comme la logique de `missionTimeSegmentsMinutes` (mission-moment-filter).
 */
export function missionEndTimestampMs(
  isoDate: string,
  startTime: string,
  endTime: string
): number {
  const dayPart = isoDate.trim().slice(0, 10);
  const parts = dayPart.split('-').map((x) => parseInt(x, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return 0;
  const [y, mo, d] = parts;

  const em = endTime.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!em) return 0;
  const eh = parseInt(em[1], 10);
  const emin = parseInt(em[2], 10);
  if (eh < 0 || eh > 23 || emin < 0 || emin > 59) return 0;

  let end = new Date(y, mo - 1, d, eh, emin, 0, 0);
  const startMs = missionStartTimestampMs(isoDate, startTime);
  if (startMs > 0 && end.getTime() <= startMs) {
    end = new Date(end.getTime() + MS_DAY);
  }
  const t = end.getTime();
  return Number.isNaN(t) ? 0 : t;
}

/**
 * True when the mission end time (jour + heure de fin) est déjà passée.
 * Variante sans objet Mission (ex. ligne SQL snake_case).
 * Avec `startTime`, les fins avant minuit (ex. 22h–02h) sont correctes.
 */
export function isMissionPastByISOAndEndTime(
  isoDate: string,
  endTime: string,
  nowMs: number = Date.now(),
  startTime?: string
): boolean {
  if (startTime != null && startTime.trim().length > 0) {
    const endMs = missionEndTimestampMs(isoDate, startTime, endTime);
    if (endMs > 0) return nowMs > endMs;
  }
  const parts = isoDate.trim().slice(0, 10).split('-').map((x) => parseInt(x, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return false;
  const [y, mo, d] = parts;
  const timeParts = endTime.split(':');
  const eh = parseInt(timeParts[0] ?? '23', 10);
  const em = parseInt(timeParts[1] ?? '59', 10);
  const end = new Date(y, mo - 1, d, Number.isNaN(eh) ? 23 : eh, Number.isNaN(em) ? 59 : em, 0, 0);
  return nowMs > end.getTime();
}

/**
 * True when the mission end time (jour + heure de fin) est déjà passée.
 */
export function isMissionPast(
  mission: Mission,
  nowMs: number = Date.now()
): boolean {
  const endMs = missionEndTimestampMs(
    mission.isoDate,
    mission.startTime,
    mission.endTime
  );
  if (endMs === 0) {
    return isMissionPastByISOAndEndTime(
      mission.isoDate,
      mission.endTime,
      nowMs
    );
  }
  return nowMs > endMs;
}

/**
 * Timestamp local (ms) de la fin affichée (jour ISO + heure de fin),
 * avec extension au jour suivant si le créneau traverse minuit.
 */
export function missionEndTimestamp(mission: Mission): number {
  const t = missionEndTimestampMs(
    mission.isoDate,
    mission.startTime,
    mission.endTime
  );
  if (t > 0) return t;
  const parts = mission.isoDate.trim().slice(0, 10).split('-').map((x) => parseInt(x, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return 0;
  const [y, mo, d] = parts;
  const timeParts = mission.endTime.split(':');
  const eh = parseInt(timeParts[0] ?? '23', 10);
  const em = parseInt(timeParts[1] ?? '59', 10);
  const end = new Date(
    y,
    mo - 1,
    d,
    Number.isNaN(eh) ? 23 : eh,
    Number.isNaN(em) ? 59 : em,
    0,
    0
  );
  const tt = end.getTime();
  return Number.isNaN(tt) ? 0 : tt;
}

/** YYYY-MM-DD du jour local (fuseau de l’appareil). */
export function localCalendarIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const mo = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

/** La mission a lieu le même jour calendaire que `date` (local). */
export function isMissionOnLocalCalendarDay(
  mission: Mission,
  date: Date = new Date()
): boolean {
  const day = mission.isoDate.trim().slice(0, 10);
  return day === localCalendarIsoDate(date);
}

function formatCountdownFromSeconds(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}

/**
 * Libellé minuteur pour une carte « mission du jour » : début ou fin selon l’horaire.
 * `null` si ce n’est pas le jour J local ou si le créneau est terminé.
 */
export function formatMissionCountdownForTodayCard(
  mission: Mission,
  nowMs: number = Date.now()
): string | null {
  if (!isMissionOnLocalCalendarDay(mission, new Date(nowMs))) return null;
  const start = missionStartTimestamp(mission);
  const end = missionEndTimestamp(mission);
  if (start === 0 || end === 0 || nowMs > end) return null;
  if (nowMs < start) {
    return `Dans ${formatCountdownFromSeconds((start - nowMs) / 1000)}`;
  }
  return `Fin dans ${formatCountdownFromSeconds((end - nowMs) / 1000)}`;
}

/**
 * True après la fin du jour calendaire de la mission (23:59:59.999, fuseau local).
 * Distinct de {@link isMissionPast} qui utilise l’heure de fin affichée.
 */
export function isMissionCalendarDayPast(mission: Mission): boolean {
  const parts = mission.isoDate.split('-').map((x) => parseInt(x, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return false;
  const [y, mo, d] = parts;
  const endOfDay = new Date(y, mo - 1, d, 23, 59, 59, 999);
  return Date.now() > endOfDay.getTime();
}

const MS_HOUR = 3600000;

/** Durée pendant laquelle une mission supprimée reste visible pour le bénévole (liste, messagerie…). */
export const MISSION_DELETED_VOLUNTEER_VISIBILITY_MS = 48 * MS_HOUR;

/**
 * Après suppression par l’association (`deletedAt`), le bénévole voit encore l’entrée
 * pendant {@link MISSION_DELETED_VOLUNTEER_VISIBILITY_MS}, puis elle disparaît.
 */
export function isDeletedMissionVisibleToVolunteer(
  mission: Mission,
  nowMs: number = Date.now()
): boolean {
  if (!mission.deletedAt) return true;
  const t = new Date(mission.deletedAt).getTime();
  if (Number.isNaN(t)) return true;
  return nowMs - t < MISSION_DELETED_VOLUNTEER_VISIBILITY_MS;
}

/**
 * Instant à partir duquel la ligne disparaît (listes refus / retraits / annonce retirée) :
 * le **plus tôt** entre la fin de mission ({@link missionEndTimestamp}) et
 * `statusChangedAt` + {@link MISSION_DELETED_VOLUNTEER_VISIBILITY_MS}.
 */
function volunteerNegativeListingHideAtMs(
  mission: Mission,
  statusChangedAtIso: string
): number {
  const tStatus = new Date(statusChangedAtIso).getTime();
  const t48 = Number.isNaN(tStatus)
    ? Number.POSITIVE_INFINITY
    : tStatus + MISSION_DELETED_VOLUNTEER_VISIBILITY_MS;
  const endMission = missionEndTimestamp(mission);
  if (endMission <= 0 && !Number.isFinite(t48)) {
    return Number.POSITIVE_INFINITY;
  }
  if (endMission <= 0) return t48;
  if (!Number.isFinite(t48)) return endMission;
  return Math.min(endMission, t48);
}

/**
 * Refus, retrait par l’asso, annonce retirée : visible tant que `now` est strictement avant
 * le plus tôt entre la fin de mission et 48h après le dernier changement de statut.
 */
export function isCandidatureNegativeStatusStillVisibleToVolunteer(
  mission: Mission,
  statusChangedAtIso: string,
  nowMs: number = Date.now()
): boolean {
  const hideAt = volunteerNegativeListingHideAtMs(mission, statusChangedAtIso);
  if (!Number.isFinite(hideAt)) return true;
  return nowMs < hideAt;
}

/** Urgence d’affichage de la date (liste / cartes) : « l’annonce » se rapproche du jour J. */
export type MissionDateUrgency = 'past' | 'imminent' | 'soon' | 'normal';

/** Début de mission déjà passé, ou &lt; 48 h, ou &lt; 7 j, ou au-delà. */
export function missionDateUrgency(
  mission: Mission,
  nowMs: number = Date.now()
): MissionDateUrgency {
  const start = missionStartTimestamp(mission);
  if (start <= nowMs) return 'past';
  const delta = start - nowMs;
  if (delta <= 48 * MS_HOUR) return 'imminent';
  if (delta <= 7 * MS_DAY) return 'soon';
  return 'normal';
}

/** Couleur du libellé de date selon l’urgence (cohérent avec cardMeta ~ #666). */
export function missionDateListingColor(urgency: MissionDateUrgency): string {
  switch (urgency) {
    case 'past':
      return '#9CA3AF';
    case 'imminent':
      return '#DC2626';
    case 'soon':
      return '#CA8A04';
    case 'normal':
    default:
      return '#666666';
  }
}
