/**
 * Recherche de villes / codes postaux sur la base nationale française
 * (package `codes-postaux`, données INSEE / DGFiP, licence MIT).
 * Permet de proposer une commune même s’il n’y a aucune mission dans l’app.
 */
import postalData from 'codes-postaux/codes-postaux.json';

export type FrenchAddressSuggestion = {
  key: string;
  label: string;
  city: string;
  postalCode: string;
};

type RawEntry = {
  codePostal: string;
  codeCommune: string;
  nomCommune: string;
  libelleAcheminement: string;
};

const ENTRIES: RawEntry[] = postalData as RawEntry[];

/** Longueur minimale de saisie pour lancer une recherche (évite de parcourir toute la base à vide). */
export const MIN_FRANCE_ADDRESS_QUERY_LENGTH = 2;

/**
 * Retourne jusqu’à `maxResults` communes correspondant à la requête
 * (nom de commune, libellé d’acheminement ou code postal).
 */
export function searchFrenchAddresses(
  query: string,
  maxResults = 50
): FrenchAddressSuggestion[] {
  const q = query.trim();
  if (q.length < MIN_FRANCE_ADDRESS_QUERY_LENGTH) return [];

  const qLower = q.toLowerCase();
  const qDigits = q.replace(/\D/g, '');

  const isPostalOnly = qDigits.length >= 2 && /^[\d\s]+$/.test(q.trim());

  const out: FrenchAddressSuggestion[] = [];
  const seen = new Set<string>();

  const push = (e: RawEntry) => {
    const k = `${e.codePostal}|${e.nomCommune}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({
      key: k,
      city: e.nomCommune,
      postalCode: e.codePostal,
      label: `${e.nomCommune} (${e.codePostal})`,
    });
  };

  if (isPostalOnly) {
    for (const e of ENTRIES) {
      if (e.codePostal.includes(qDigits)) {
        push(e);
        if (out.length >= maxResults) break;
      }
    }
  } else {
    for (const e of ENTRIES) {
      const nom = e.nomCommune.toLowerCase();
      const lib = e.libelleAcheminement.toLowerCase();
      if (
        nom.includes(qLower) ||
        lib.includes(qLower.replace(/\s/g, '')) ||
        (qDigits.length >= 2 && e.codePostal.includes(qDigits))
      ) {
        push(e);
        if (out.length >= maxResults) break;
      }
    }
  }

  out.sort((a, b) => a.label.localeCompare(b.label, 'fr', { sensitivity: 'base' }));
  return out;
}
