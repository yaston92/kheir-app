/**
 * Créneaux d’une demi-heure de 00:00 à 23:30 (publication, filtres missions).
 */
export const MISSION_TIME_SLOTS: string[] = (() => {
  const out: string[] = [];
  for (let slot = 0; slot < 48; slot++) {
    const h = Math.floor(slot / 2);
    const m = (slot % 2) * 30;
    out.push(
      `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    );
  }
  return out;
})();
