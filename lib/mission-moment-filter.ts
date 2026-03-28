import type { Mission } from '@/types';

/**
 * Plages « moment de la journée » pour le filtre bénévole (heures de début/fin de mission).
 * Chevauchement : une mission est retenue si son horaire intersecte au moins une de ces plages.
 *
 * - matin : 04:00 – 11:59
 * - après-midi : 12:00 – 17:59
 * - soir : 18:00 – 23:59 et 00:00 – 03:59 (fenêtre qui traverse minuit)
 */
export const MOMENT_DAY_WINDOWS: Record<
  'matin' | 'apres-midi' | 'soir',
  { startMin: number; endMin: number }[]
> = {
  matin: [{ startMin: 4 * 60, endMin: 11 * 60 + 59 }],
  'apres-midi': [{ startMin: 12 * 60, endMin: 17 * 60 + 59 }],
  soir: [
    { startMin: 18 * 60, endMin: 23 * 60 + 59 },
    { startMin: 0, endMin: 3 * 60 + 59 },
  ],
};

function parseTimeToMinutes(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const min = Number(match[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Segments de la mission sur la journée (0–1439 min).
 * Si l'heure de fin < heure de début, la mission est traitée comme traversant minuit
 * (ex. 22:00–02:00 → [22h–23h59] ∪ [00h–02h]).
 */
export function missionTimeSegmentsMinutes(
  mission: Mission
): { startMin: number; endMin: number }[] {
  const s = parseTimeToMinutes(mission.startTime);
  const e = parseTimeToMinutes(mission.endTime);
  if (s === null || e === null) return [];

  if (e >= s) {
    return [{ startMin: s, endMin: e }];
  }

  return [
    { startMin: s, endMin: 23 * 60 + 59 },
    { startMin: 0, endMin: e },
  ];
}

/** Chevauchement de deux intervalles inclusifs [a0,a1] et [b0,b1]. */
function inclusiveRangesOverlap(
  a0: number,
  a1: number,
  b0: number,
  b1: number
): boolean {
  return a0 <= b1 && b0 <= a1;
}

function segmentOverlapsWindows(
  seg: { startMin: number; endMin: number },
  windows: { startMin: number; endMin: number }[]
): boolean {
  for (const w of windows) {
    if (
      inclusiveRangesOverlap(
        seg.startMin,
        seg.endMin,
        w.startMin,
        w.endMin
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Indique si la plage horaire de la mission chevauche le « moment » choisi.
 */
export function missionMatchesMomentOfDay(
  mission: Mission,
  moment: '' | 'matin' | 'apres-midi' | 'soir'
): boolean {
  if (moment === '') return true;
  const windows = MOMENT_DAY_WINDOWS[moment];
  const segments = missionTimeSegmentsMinutes(mission);
  if (segments.length === 0) return false;

  for (const seg of segments) {
    if (segmentOverlapsWindows(seg, windows)) return true;
  }
  return false;
}

/**
 * Filtre « plage horaire » bénévole (début / fin) : la mission est retenue si
 * son créneau intersecte au moins partiellement la disponibilité du bénévole.
 * Sans borne renseignée pour un côté, on prend 00:00 ou 23:59 comme extrémité.
 */
export function missionOverlapsVolunteerHourWindow(
  mission: Mission,
  volunteerStartMin: number | null,
  volunteerEndMin: number | null
): boolean {
  if (volunteerStartMin === null && volunteerEndMin === null) {
    return true;
  }
  const v0 = volunteerStartMin ?? 0;
  const v1 = volunteerEndMin ?? 23 * 60 + 59;
  const segments = missionTimeSegmentsMinutes(mission);
  if (segments.length === 0) return false;

  for (const seg of segments) {
    if (
      inclusiveRangesOverlap(seg.startMin, seg.endMin, v0, v1)
    ) {
      return true;
    }
  }
  return false;
}
