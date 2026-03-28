/**
 * Autocomplétion d'adresses en France via la Base Adresse Nationale (data.gouv.fr).
 * @see https://adresse.data.gouv.fr/outils/api-doc/
 */

export type BanAddressResult = {
  id: string;
  /** Libellé complet affiché à l'utilisateur */
  label: string;
  /** Rue + numéro (ou nom de voie) pour stockage */
  streetLine: string;
  postalCode: string;
  city: string;
  lat: number;
  lon: number;
};

function buildStreetLine(p: {
  name?: string;
  housenumber?: string;
  street?: string;
  label?: string;
}): string {
  const name = p.name?.trim();
  if (name) return name;
  const parts = [p.housenumber?.trim(), p.street?.trim()].filter(Boolean);
  if (parts.length > 0) return parts.join(' ');
  return (p.label ?? '').trim();
}

export async function searchFrenchAddresses(
  query: string,
  limit = 8
): Promise<BanAddressResult[]> {
  const q = query.trim();
  if (q.length < 3) return [];

  try {
    const url = `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}&limit=${limit}`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'KheirApp/1.0 (adresse)',
      },
    });
    if (!res.ok) return [];

    const json = (await res.json()) as {
      features?: {
        properties?: {
          id?: string;
          label?: string;
          name?: string;
          housenumber?: string;
          street?: string;
          postcode?: string;
          city?: string;
        };
        geometry?: { coordinates?: [number, number] };
      }[];
    };

    const out: BanAddressResult[] = [];

    for (let i = 0; i < (json.features?.length ?? 0); i++) {
      const f = json.features![i];
      const p = f.properties;
      const coords = f.geometry?.coordinates;
      if (!p?.label || !coords || coords.length < 2) continue;

      const lon = coords[0];
      const lat = coords[1];
      if (typeof lat !== 'number' || typeof lon !== 'number') continue;

      const streetLine = buildStreetLine(p);
      const postalCode = (p.postcode ?? '').replace(/\s/g, '');
      const city = (p.city ?? '').trim();

      out.push({
        id: String(p.id ?? `ban-${i}-${lat}-${lon}`),
        label: p.label,
        streetLine: streetLine || city || p.label,
        postalCode,
        city,
        lat,
        lon,
      });
    }

    return out;
  } catch {
    return [];
  }
}
