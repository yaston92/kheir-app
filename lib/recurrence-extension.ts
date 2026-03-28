import type { Mission } from '@/types';

export type DetectedRecurrenceKind = 'daily' | 'weekly' | 'monthly';

/** Nombre d’occurrences lors d’une publication sans date de fin (lot initial). */
export const RECURRENCE_BATCH_INITIAL = 12;

/** Nombre d’occurrences ajoutées lors d’un prolongement. */
export const RECURRENCE_BATCH_EXTENSION = 12;

/** @deprecated utiliser RECURRENCE_BATCH_INITIAL */
export const RECURRENCE_WEEKS_INITIAL = RECURRENCE_BATCH_INITIAL;

/** @deprecated utiliser RECURRENCE_BATCH_EXTENSION */
export const RECURRENCE_WEEKS_EXTENSION = RECURRENCE_BATCH_EXTENSION;

/** @deprecated préférer getMaterializationDaysBeforeEnd (hébdo : J-21 avant la fin du lot). */
export const RECURRENCE_DAYS_BEFORE_EXTEND_MATERIALIZE = 21;

/** Jours avant la dernière date du lot pour matérialiser le prolongement (quotidien). */
export const RECURRENCE_DAYS_BEFORE_MATERIALIZE_DAILY = 7;

/** Jours avant la dernière date du lot (hebdomadaire). */
export const RECURRENCE_DAYS_BEFORE_MATERIALIZE_WEEKLY = 21;

/**
 * Mensuel : 0 = dès le jour de la dernière occurrence du lot (inclus), pas avant.
 */
export const RECURRENCE_DAYS_BEFORE_MATERIALIZE_MONTHLY = 0;

export function getMaterializationDaysBeforeEnd(
  kind: DetectedRecurrenceKind
): number {
  switch (kind) {
    case 'daily':
      return RECURRENCE_DAYS_BEFORE_MATERIALIZE_DAILY;
    case 'weekly':
      return RECURRENCE_DAYS_BEFORE_MATERIALIZE_WEEKLY;
    case 'monthly':
      return RECURRENCE_DAYS_BEFORE_MATERIALIZE_MONTHLY;
  }
}

const FRENCH_DAYS = [
  'Dimanche',
  'Lundi',
  'Mardi',
  'Mercredi',
  'Jeudi',
  'Vendredi',
  'Samedi',
];

export function computeMomentFromStartTime(
  startTime: string
): Mission['moment'] {
  const hour = parseInt(startTime.split(':')[0], 10);
  if (hour < 12) return 'matin';
  if (hour < 18) return 'apres-midi';
  return 'soir';
}

export function formatDateInfoForMission(d: Date) {
  const isoDate = [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
  const frenchDate = d.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const dayName = FRENCH_DAYS[d.getDay()];
  return { isoDate, frenchDate, dayName };
}

export function parseIsoDateLocal(iso: string): Date {
  return new Date(`${iso}T12:00:00`);
}

export function addCalendarDays(d: Date, days: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + days);
  return x;
}

/** Écart en jours entre deux dates ISO (première − deuxième occurrence triée). */
function gapDaysBetweenFirstTwo(sorted: Mission[]): number {
  const d0 = new Date(`${sorted[0].isoDate}T12:00:00`).getTime();
  const d1 = new Date(`${sorted[1].isoDate}T12:00:00`).getTime();
  return (d1 - d0) / (86400 * 1000);
}

/**
 * Détecte le type de récurrence à partir des deux premières dates triées.
 */
export function detectRecurrenceKind(
  missions: Mission[]
): DetectedRecurrenceKind | null {
  if (missions.length < 2) return null;
  const sorted = [...missions].sort((a, b) =>
    a.isoDate.localeCompare(b.isoDate)
  );
  const diff = gapDaysBetweenFirstTwo(sorted);
  if (diff >= 0.5 && diff <= 1.5) return 'daily';
  if (diff >= 5 && diff <= 9) return 'weekly';
  if (diff >= 25 && diff <= 38) return 'monthly';
  return null;
}

/** @deprecated préférer detectRecurrenceKind */
export function isLikelyWeeklyRecurrenceGroup(missions: Mission[]): boolean {
  return detectRecurrenceKind(missions) === 'weekly';
}

export function isExtendableRecurrenceGroup(missions: Mission[]): boolean {
  return detectRecurrenceKind(missions) !== null;
}

/**
 * Indique si on a atteint la fenêtre de matérialisation du prolongement,
 * selon le type de récurrence (1 semaine pour le quotidien, 3 semaines pour l’hebdo,
 * à partir du jour de la dernière date pour le mensuel).
 */
export function isPastMaterializationThreshold(
  lastIsoDate: string,
  kind: DetectedRecurrenceKind
): boolean {
  const days = getMaterializationDaysBeforeEnd(kind);
  const last = parseIsoDateLocal(lastIsoDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const threshold =
    days === 0
      ? new Date(last.getFullYear(), last.getMonth(), last.getDate())
      : addCalendarDays(last, -days);
  threshold.setHours(0, 0, 0, 0);
  return today.getTime() >= threshold.getTime();
}

/** Textes d’aide sous le bouton « Prolonger » (avant / après demande). */
export function getExtensionHintBeforeRequest(
  kind: DetectedRecurrenceKind
): string {
  switch (kind) {
    case 'daily':
      return 'Création des missions ~1 semaine avant la fin du lot.';
    case 'weekly':
      return 'Création des missions ~3 semaines avant la fin du lot.';
    case 'monthly':
      return 'Création des missions à partir du jour de la dernière date du lot.';
  }
}

export function getExtensionHintAfterRequest(
  kind: DetectedRecurrenceKind
): string {
  switch (kind) {
    case 'daily':
      return 'Les missions seront ajoutées ~1 semaine avant la fin. Tu peux annuler tant qu\u2019elles ne sont pas créées.';
    case 'weekly':
      return 'Les missions seront ajoutées ~3 semaines avant la fin. Tu peux annuler tant qu\u2019elles ne sont pas créées.';
    case 'monthly':
      return 'Les missions seront créées à partir du jour de la dernière date du lot. Tu peux annuler tant qu\u2019elles ne sont pas créées.';
  }
}

/** Prochaines N dates quotidiennes après la date ISO (premier créneau = lendemain). */
export function generateDailyDatesAfterLast(
  lastIsoDate: string,
  count: number
): Date[] {
  const last = parseIsoDateLocal(lastIsoDate);
  let cur = addCalendarDays(last, 1);
  const out: Date[] = [];
  for (let i = 0; i < count; i++) {
    out.push(new Date(cur));
    cur = addCalendarDays(cur, 1);
  }
  return out;
}

/** Prochaines N dates hebdomadaires après la date ISO (premier créneau = +7 j). */
export function generateWeeklyDatesAfterLast(
  lastIsoDate: string,
  count: number
): Date[] {
  const last = parseIsoDateLocal(lastIsoDate);
  let cur = addCalendarDays(last, 7);
  const out: Date[] = [];
  for (let i = 0; i < count; i++) {
    out.push(new Date(cur));
    cur = addCalendarDays(cur, 7);
  }
  return out;
}

/** Mois suivant avec le jour du mois demandé (clamp fin de mois). */
export function advanceOneMonthSameDay(ref: Date, monthDay: number): Date {
  const y = ref.getFullYear();
  const m = ref.getMonth();
  const dim = new Date(y, m + 2, 0).getDate();
  return new Date(y, m + 1, Math.min(monthDay, dim));
}

/** Prochaines N occurrences mensuelles après `lastIsoDate` (1re = mois suivant). */
export function generateMonthlyDatesAfterLast(
  lastIsoDate: string,
  count: number,
  monthDay: number
): Date[] {
  const last = parseIsoDateLocal(lastIsoDate);
  const out: Date[] = [];
  let cur = advanceOneMonthSameDay(last, monthDay);
  for (let i = 0; i < count; i++) {
    out.push(new Date(cur));
    cur = advanceOneMonthSameDay(cur, monthDay);
  }
  return out;
}

export function generateExtensionDatesAfterLast(
  kind: DetectedRecurrenceKind,
  lastIsoDate: string,
  count: number,
  monthDayForMonthly: number
): Date[] {
  switch (kind) {
    case 'daily':
      return generateDailyDatesAfterLast(lastIsoDate, count);
    case 'weekly':
      return generateWeeklyDatesAfterLast(lastIsoDate, count);
    case 'monthly':
      return generateMonthlyDatesAfterLast(
        lastIsoDate,
        count,
        monthDayForMonthly
      );
    default:
      return [];
  }
}

/** Mission la plus ancienne du groupe (modèle pour titre, lieu, horaires…). */
export function getTemplateMissionForGroup(
  missions: Mission[]
): Mission | null {
  if (missions.length === 0) return null;
  return [...missions].sort((a, b) => a.isoDate.localeCompare(b.isoDate))[0];
}

/** Jour du mois pour une série mensuelle (depuis la mission modèle). */
export function getMonthDayFromMission(m: Mission): number {
  return parseIsoDateLocal(m.isoDate).getDate();
}
