import {
  isMissionPast,
  missionStartTimestamp,
} from '@/lib/mission-date';
import type { Mission } from '@/types';

/** Modes de tri pour la liste missions (bénévole). */
export type VolunteerSortMode = 'relevance' | 'date' | 'distance';

/** Distance à pied max pour normaliser le score (au-delà = « loin »). */
const KM_NORM_CAP = 150;

/** Fenêtre en jours pour normaliser la proximité temporelle. */
const DAY_NORM_CAP = 90;

/** Poids distance vs date dans le score « pertinence » (somme = 1). */
const WEIGHT_KM = 0.45;
const WEIGHT_TIME = 0.55;

/**
 * Nombre max de missions pour lesquelles on calcule les km (coût géocodage / routage).
 * Les missions au-delà sont ignorées pour le classement « à la une ».
 */
export const MAX_MISSIONS_FOR_RANKING_KM = 100;

/**
 * Score de pertinence : plus bas = mieux (proche en km et bientôt dans le temps).
 * Créneau déjà commencé mais non terminé : traité comme urgent (pas pénalisé comme passé).
 * Si `km` est inconnu, on pénalise comme « très loin » pour ne pas tout mélanger au hasard.
 */
export function missionRelevanceScore(
  mission: Mission,
  km: number | null | undefined,
  nowMs: number = Date.now()
): number {
  const normKm =
    km == null || Number.isNaN(km)
      ? 1
      : Math.min(Math.max(km, 0) / KM_NORM_CAP, 1);

  const start = missionStartTimestamp(mission);
  const daysUntil = (start - nowMs) / (24 * 60 * 60 * 1000);
  let normTime: number;
  if (daysUntil < 0) {
    normTime = isMissionPast(mission, nowMs) ? 1 : 0;
  } else {
    normTime = Math.min(daysUntil / DAY_NORM_CAP, 1);
  }

  return WEIGHT_KM * normKm + WEIGHT_TIME * normTime;
}

/** Départage stable : date de début de mission, puis id (sans tenir compte du nom d’association). */
function compareStartTimeThenId(a: Mission, b: Mission): number {
  const t = missionStartTimestamp(a) - missionStartTimestamp(b);
  if (t !== 0) return t;
  return a.id.localeCompare(b.id);
}

function compareRelevance(
  a: Mission,
  b: Mission,
  kmById: Map<string, number>,
  nowMs: number,
  memberAssociationIds?: ReadonlySet<string>
): number {
  if (memberAssociationIds?.size) {
    const am = memberAssociationIds.has(a.associationId);
    const bm = memberAssociationIds.has(b.associationId);
    if (am !== bm) return am ? -1 : 1;
  }
  const sa = missionRelevanceScore(a, kmById.get(a.id), nowMs);
  const sb = missionRelevanceScore(b, kmById.get(b.id), nowMs);
  if (sa !== sb) return sa - sb;
  return compareStartTimeThenId(a, b);
}

function compareDistance(
  a: Mission,
  b: Mission,
  kmById: Map<string, number>,
  memberAssociationIds?: ReadonlySet<string>
): number {
  if (memberAssociationIds?.size) {
    const am = memberAssociationIds.has(a.associationId);
    const bm = memberAssociationIds.has(b.associationId);
    if (am !== bm) return am ? -1 : 1;
  }
  const ka = kmById.get(a.id);
  const kb = kmById.get(b.id);
  if (ka == null && kb == null) return compareStartTimeThenId(a, b);
  if (ka == null) return 1;
  if (kb == null) return -1;
  if (ka !== kb) return ka - kb;
  return compareStartTimeThenId(a, b);
}

function compareDate(
  a: Mission,
  b: Mission,
  memberAssociationIds?: ReadonlySet<string>
): number {
  if (memberAssociationIds?.size) {
    const am = memberAssociationIds.has(a.associationId);
    const bm = memberAssociationIds.has(b.associationId);
    if (am !== bm) return am ? -1 : 1;
  }
  return compareStartTimeThenId(a, b);
}

/**
 * Tri des missions bénévole après filtres.
 */
export function sortVolunteerMissions(
  missions: Mission[],
  mode: VolunteerSortMode,
  kmById: Map<string, number>,
  nowMs: number = Date.now(),
  memberAssociationIds?: ReadonlySet<string>
): Mission[] {
  const copy = [...missions];
  if (mode === 'date') {
    copy.sort((a, b) => compareDate(a, b, memberAssociationIds));
    return copy;
  }
  if (mode === 'distance') {
    copy.sort((a, b) =>
      compareDistance(a, b, kmById, memberAssociationIds)
    );
    return copy;
  }
  copy.sort((a, b) =>
    compareRelevance(a, b, kmById, nowMs, memberAssociationIds)
  );
  return copy;
}

/**
 * Missions encore dans la fenêtre « postuler possible » (fin non dépassée), tri par début, puis tronqué pour le calcul des km.
 */
export function capFutureMissionsForRanking(
  missions: Mission[],
  max: number = MAX_MISSIONS_FOR_RANKING_KM
): Mission[] {
  const now = Date.now();
  const pool = missions.filter(
    (m) => !m.deletedAt && !isMissionPast(m, now)
  );
  pool.sort((a, b) => missionStartTimestamp(a) - missionStartTimestamp(b));
  return pool.length <= max ? pool : pool.slice(0, max);
}

/**
 * Ordre « à la une » : même logique que la pertinence (blend km + date).
 */
export function rankFeaturedMissions(
  missions: Mission[],
  kmById: Map<string, number>,
  nowMs: number = Date.now(),
  memberAssociationIds?: ReadonlySet<string>
): Mission[] {
  return sortVolunteerMissions(
    missions,
    'relevance',
    kmById,
    nowMs,
    memberAssociationIds
  );
}
