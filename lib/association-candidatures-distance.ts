import { formatVolunteerAddress } from '@/lib/geocoding';
import { supabase } from '@/lib/supabase';
import { getRoadKmByMissionId } from '@/lib/volunteer-mission-distance';
import type { CandidatureWithMission, User, UserRole } from '@/types';

function profileRowToUser(row: Record<string, unknown>): User {
  return {
    id: row.id as string,
    username: (row.username as string) || '',
    firstName: (row.first_name as string) || '',
    lastName: (row.last_name as string) || '',
    email: '',
    phone: '',
    role: ((row.role as UserRole) || 'benevole') as UserRole,
    associationName: '',
    siret: '',
    associationAddress: '',
    associationPostalCode: '',
    associationCity: '',
    userAddress: (row.user_address as string) || '',
    userPostalCode: (row.user_postal_code as string) || '',
    userCity: (row.user_city as string) || '',
    gender: 'homme',
    addressScope:
      row.address_scope === 'international' ? 'international' : 'france',
    userCountry: ((row.user_country as string) || 'France').trim() || 'France',
    associationCountry:
      ((row.association_country as string) || 'France').trim() || 'France',
  };
}

/**
 * Pour chaque candidature en attente : distance à pied (domicile bénévole → lieu de la mission).
 * Regroupe par bénévole pour limiter les appels de routage.
 */
export async function fetchWalkingKmByCandidatureId(
  pending: CandidatureWithMission[]
): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  if (pending.length === 0) return out;

  const ids = [...new Set(pending.map((c) => c.volunteerId).filter(Boolean))];
  if (ids.length === 0) {
    for (const c of pending) out.set(c.id, null);
    return out;
  }

  const { data, error } = await supabase
    .from('profiles')
    .select(
      'id, role, user_address, user_postal_code, user_city, username, first_name, last_name, address_scope, user_country, association_country'
    )
    .in('id', ids);

  if (error || !data) {
    for (const c of pending) out.set(c.id, null);
    return out;
  }

  const profileById = new Map(
    data.map((row) => [
      row.id as string,
      profileRowToUser(row as Record<string, unknown>),
    ])
  );

  const byVolunteer = new Map<string, CandidatureWithMission[]>();
  for (const c of pending) {
    if (!c.volunteerId) {
      out.set(c.id, null);
      continue;
    }
    const list = byVolunteer.get(c.volunteerId) ?? [];
    list.push(c);
    byVolunteer.set(c.volunteerId, list);
  }

  for (const [volId, items] of byVolunteer) {
    const user = profileById.get(volId);
    const addrOk = user && formatVolunteerAddress(user).trim() !== '';
    if (!user || !addrOk) {
      for (const it of items) out.set(it.id, null);
      continue;
    }

    const missionById = new Map(items.map((it) => [it.mission.id, it.mission]));
    const uniqueMissions = [...missionById.values()];
    const forRouting: User = { ...user, role: 'benevole' };
    const kmMap = await getRoadKmByMissionId(forRouting, uniqueMissions);
    for (const it of items) {
      out.set(it.id, kmMap.get(it.mission.id) ?? null);
    }
  }

  return out;
}
