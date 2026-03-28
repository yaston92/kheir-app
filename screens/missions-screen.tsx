import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import Slider from '@react-native-community/slider';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { getRoadKmFromAssociationToMissions } from '@/lib/association-mission-distance';
import {
  accountShowsWalkingKm,
  volunteerUsesFranceMissionDiscovery,
} from '@/lib/address-scope';
import {
  formatAssociationAddress,
  formatVolunteerAddress,
  geocodeMissionLocation,
  geocodeVolunteerOrigin,
} from '@/lib/geocoding';
import {
  formatMissionCountdownForTodayCard,
  isMissionOnLocalCalendarDay,
  isMissionPast,
  missionDateListingColor,
  missionDateUrgency,
  missionStartTimestamp,
} from '@/lib/mission-date';
import { searchFrenchAddresses } from '@/lib/fr-postal-search';
import { MISSION_TIME_SLOTS } from '@/lib/mission-time-slots';
import {
  missionMatchesMomentOfDay,
  missionOverlapsVolunteerHourWindow,
} from '@/lib/mission-moment-filter';
import {
  sortVolunteerMissions,
  type VolunteerSortMode,
} from '@/lib/mission-ranking';
import { filterMissionsForVolunteerGender } from '@/lib/mission-gender';
import { filterVolunteerMissionsBrowseVisible } from '@/lib/mission-volunteer-visibility';
import { getWalkingDistancesKm } from '@/lib/routing';
import { useAppStore } from '@/store/app-store';
import type { Mission } from '@/types';

// ─── Constantes pour les filtres ───────────────────────────────────────────

/** Valeur max. du curseur « distance à pied » (km). 0 = pas de filtre distance. */
const DISTANCE_SLIDER_MAX_KM = 80;

const DAYS = [
  'Lundi',
  'Mardi',
  'Mercredi',
  'Jeudi',
  'Vendredi',
  'Samedi',
  'Dimanche',
];

// ─── Helpers ───────────────────────────────────────────────────────────────

function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${d}`;
}

function formatFrenchDate(date: Date | null): string {
  if (!date) return '';
  return date.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function timeToMinutes(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

type MomentFilterValue = '' | 'matin' | 'apres-midi' | 'soir';

export type MissionsScreenProps = {
  /** Onglet association : même rendu que `?scope=association` sans paramètre d’URL. */
  forcedScope?: 'association';
};

// ─── Écran principal ───────────────────────────────────────────────────────

export default function MissionsScreen({
  forcedScope,
}: MissionsScreenProps = {}) {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const { scope } = useLocalSearchParams<{ scope?: string }>();
  const allMissions = useAppStore((s) => s.missions);
  const candidatures = useAppStore((s) => s.candidatures);
  const currentUser = useAppStore((s) => s.currentUser);
  const deleteMission = useAppStore((s) => s.deleteMission);
  const deleteMissionsByRecurrenceGroup = useAppStore(
    (s) => s.deleteMissionsByRecurrenceGroup
  );
  const memberAssociationIds = useAppStore((s) => s.memberAssociationIds);

  const acceptedCountByMission = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of candidatures) {
      if (c.status === 'acceptee') {
        counts.set(c.missionId, (counts.get(c.missionId) || 0) + 1);
      }
    }
    return counts;
  }, [candidatures]);

  const missionIdsWithPendingCandidature = useMemo(() => {
    const ids = new Set<string>();
    for (const c of candidatures) {
      if (c.status === 'en_attente') ids.add(c.missionId);
    }
    return ids;
  }, [candidatures]);

  /** Missions où le bénévole connecté a une candidature en attente de réponse. */
  const missionIdsWhereMyCandidaturePending = useMemo(() => {
    const ids = new Set<string>();
    if (!currentUser) return ids;
    for (const c of candidatures) {
      if (
        c.volunteerId === currentUser.id &&
        c.status === 'en_attente'
      ) {
        ids.add(c.missionId);
      }
    }
    return ids;
  }, [candidatures, currentUser]);

  const isAssoScope =
    forcedScope === 'association' || scope === 'association';

  const memberAssoSet = useMemo(
    () => new Set(memberAssociationIds),
    [memberAssociationIds]
  );

  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const volunteerFranceBrowse =
    volunteerUsesFranceMissionDiscovery(currentUser);

  const missions = useMemo(() => {
    const active = allMissions.filter((m) => !m.deletedAt);
    if (isAssoScope && currentUser) {
      return active.filter((m) => m.associationId === currentUser.id);
    }
    const genderOk = filterMissionsForVolunteerGender(active, currentUser);
    return filterVolunteerMissionsBrowseVisible(
      genderOk,
      candidatures,
      currentUser,
      memberAssoSet
    );
  }, [allMissions, isAssoScope, currentUser, candidatures, memberAssoSet]);

  const allAssociationNames = useMemo(() => {
    const names = new Set(allMissions.map((m) => m.associationName));
    return [...names].sort();
  }, [allMissions]);

  // ── État des filtres ──
  const [associationFilter, setAssociationFilter] = useState('');
  const [showAssociationSuggestions, setShowAssociationSuggestions] =
    useState(false);

  const associationSuggestions = useMemo(() => {
    const q = associationFilter.trim().toLowerCase();
    if (q === '') return [];
    return allAssociationNames.filter((name) =>
      name.toLowerCase().includes(q)
    );
  }, [associationFilter, allAssociationNames]);

  const [cityFilter, setCityFilter] = useState('');
  const [showCitySuggestions, setShowCitySuggestions] = useState(false);
  const [debouncedCityQuery, setDebouncedCityQuery] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedCityQuery(cityFilter.trim()), 280);
    return () => clearTimeout(t);
  }, [cityFilter]);

  /** Base nationale codes-postaux (toute la France), pas seulement les missions chargées. */
  const citySuggestions = useMemo(
    () => searchFrenchAddresses(debouncedCityQuery, 55),
    [debouncedCityQuery]
  );
  const [distanceMaxKm, setDistanceMaxKm] = useState(0);
  const [debouncedDistanceMaxKm, setDebouncedDistanceMaxKm] = useState(0);
  const [roadDistances, setRoadDistances] = useState<{
    loading: boolean;
    error: string | null;
    kmByMissionId: Map<string, number>;
  }>({ loading: false, error: null, kmByMissionId: new Map() });

  const [assoRoadDistances, setAssoRoadDistances] = useState<{
    loading: boolean;
    error: string | null;
    kmByMissionId: Map<string, number>;
  }>({ loading: false, error: null, kmByMissionId: new Map() });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedDistanceMaxKm(distanceMaxKm), 350);
    return () => clearTimeout(t);
  }, [distanceMaxKm]);

  /** Association, ville et distance : un seul de ces filtres à la fois (bénévole). */
  const { lockAssociation, lockCity, lockDistance } = useMemo(() => {
    if (isAssoScope) {
      return {
        lockAssociation: false,
        lockCity: false,
        lockDistance: false,
      };
    }
    const hasAssoc = associationFilter.trim() !== '';
    const hasCity = cityFilter.trim() !== '';
    const hasDist = distanceMaxKm > 0;
    return {
      lockAssociation: hasCity || hasDist,
      lockCity: hasAssoc || hasDist,
      lockDistance: hasAssoc || hasCity,
    };
  }, [isAssoScope, associationFilter, cityFilter, distanceMaxKm]);

  /** Cas improbable (ex. ancien état) : ville + distance remplies → on retire la distance. */
  useEffect(() => {
    if (isAssoScope) return;
    if (cityFilter.trim() !== '' && distanceMaxKm > 0) {
      setDistanceMaxKm(0);
    }
  }, [isAssoScope, cityFilter, distanceMaxKm]);

  /** Hors France : pas de filtre ville / distance (ni calcul d’itinéraires). */
  useEffect(() => {
    if (isAssoScope || volunteerFranceBrowse) return;
    setCityFilter('');
    setShowCitySuggestions(false);
    setDistanceMaxKm(0);
    setDebouncedDistanceMaxKm(0);
  }, [isAssoScope, volunteerFranceBrowse]);

  const [startDateFilter, setStartDateFilter] = useState<Date | null>(null);
  const [endDateFilter, setEndDateFilter] = useState<Date | null>(null);
  const [dayFilter, setDayFilter] = useState('');
  const [momentFilter, setMomentFilter] = useState<MomentFilterValue>('');
  const [startHourFilter, setStartHourFilter] = useState('');
  const [endHourFilter, setEndHourFilter] = useState('');

  // ── Visibilité des sélecteurs ──
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);
  const [showStartHourOptions, setShowStartHourOptions] = useState(false);
  const [showEndHourOptions, setShowEndHourOptions] = useState(false);

  const [volunteerSortMode, setVolunteerSortMode] =
    useState<VolunteerSortMode>('relevance');

  /** Bénévole : n’afficher que les missions `members_only` des assos dont il est membre. */
  const [onlyMemberReservedMissions, setOnlyMemberReservedMissions] =
    useState(false);

  useEffect(() => {
    if (volunteerFranceBrowse) return;
    setVolunteerSortMode((m) => (m === 'distance' ? 'relevance' : m));
  }, [volunteerFranceBrowse]);

  const [filtersExpanded, setFiltersExpanded] = useState(false);

  /** Côté association : par défaut on ne liste pas les missions déjà terminées. */
  const [showFinishedAssociationMissions, setShowFinishedAssociationMissions] =
    useState(false);

  // ── Validation des plages ──
  const startIso = startDateFilter ? toIsoDate(startDateFilter) : '';
  const endIso = endDateFilter ? toIsoDate(endDateFilter) : '';

  const invalidDateRange =
    startDateFilter !== null &&
    endDateFilter !== null &&
    startIso > endIso;

  const startHourMinutes = startHourFilter
    ? timeToMinutes(startHourFilter)
    : null;
  const endHourMinutes = endHourFilter ? timeToMinutes(endHourFilter) : null;

  const invalidHourRange =
    startHourMinutes !== null &&
    endHourMinutes !== null &&
    endHourMinutes < startHourMinutes;

  // ── Filtrage synchrone (sans distance km réelle : géré à part) ──
  const missionsMatchingSyncFilters = useMemo(() => {
    if (invalidDateRange || invalidHourRange) return [];

    return missions.filter((mission) => {
      const matchesAssociation =
        associationFilter.trim() === '' ||
        mission.associationName
          .toLowerCase()
          .includes(associationFilter.toLowerCase());

      const cityQ = cityFilter.trim().toLowerCase();
      const cityLabel = mission.postalCode
        ? `${mission.city} (${mission.postalCode})`
        : mission.city;
      const matchesCity =
        cityQ === '' ||
        cityLabel.toLowerCase().includes(cityQ) ||
        mission.city.toLowerCase().includes(cityQ) ||
        mission.postalCode.includes(cityQ);

      const matchesStartDate =
        startIso === '' || mission.isoDate >= startIso;

      const matchesEndDate = endIso === '' || mission.isoDate <= endIso;

      const matchesDay = dayFilter === '' || mission.day === dayFilter;

      const matchesMoment = missionMatchesMomentOfDay(mission, momentFilter);

      const matchesHourWindow = missionOverlapsVolunteerHourWindow(
        mission,
        startHourMinutes,
        endHourMinutes
      );

      const matchesMemberReservedFilter =
        isAssoScope ||
        !onlyMemberReservedMissions ||
        (mission.visibility === 'members_only' &&
          memberAssoSet.has(mission.associationId));

      return (
        matchesAssociation &&
        matchesCity &&
        matchesStartDate &&
        matchesEndDate &&
        matchesDay &&
        matchesMoment &&
        matchesHourWindow &&
        matchesMemberReservedFilter
      );
    });
  }, [
    missions,
    associationFilter,
    cityFilter,
    startIso,
    endIso,
    dayFilter,
    momentFilter,
    startHourMinutes,
    endHourMinutes,
    invalidDateRange,
    invalidHourRange,
    isAssoScope,
    onlyMemberReservedMissions,
    memberAssoSet,
  ]);

  // ── Distances à pied (OSRM foot) : adresse exacte profil → lieu mission ──
  useEffect(() => {
    let cancelled = false;

    async function run() {
      if (
        isAssoScope ||
        !currentUser ||
        currentUser.role !== 'benevole' ||
        !volunteerFranceBrowse
      ) {
        setRoadDistances({
          loading: false,
          error: null,
          kmByMissionId: new Map(),
        });
        return;
      }

      const candidates = missionsMatchingSyncFilters;
      if (candidates.length === 0) {
        setRoadDistances({
          loading: false,
          error: null,
          kmByMissionId: new Map(),
        });
        return;
      }

      const originQuery = formatVolunteerAddress(currentUser);
      if (!originQuery.trim()) {
        setRoadDistances({
          loading: false,
          error:
            'Renseigne ton adresse (rue, code postal, ville) dans ton profil pour afficher les distances.',
          kmByMissionId: new Map(),
        });
        return;
      }

      setRoadDistances((prev) => ({
        loading: true,
        error: null,
        kmByMissionId: prev.kmByMissionId,
      }));

      const originCoords = await geocodeVolunteerOrigin(currentUser);
      if (cancelled) return;

      if (!originCoords) {
        setRoadDistances({
          loading: false,
          error:
            'Impossible de localiser ton adresse. Vérifie les informations de ton profil.',
          kmByMissionId: new Map(),
        });
        return;
      }

      const geoResults = await Promise.all(
        candidates.map(async (m) => ({
          id: m.id,
          coords: await geocodeMissionLocation(m),
        }))
      );

      if (cancelled) return;

      const orderedIds: string[] = [];
      const destCoords: { lat: number; lon: number }[] = [];
      for (const r of geoResults) {
        if (!r.coords) continue;
        orderedIds.push(r.id);
        destCoords.push(r.coords);
      }

      if (destCoords.length === 0) {
        setRoadDistances({
          loading: false,
          error: null,
          kmByMissionId: new Map(),
        });
        return;
      }

      const kms = await getWalkingDistancesKm(originCoords, destCoords);
      if (cancelled) return;

      const kmByMissionId = new Map<string, number>();
      for (let i = 0; i < orderedIds.length; i++) {
        kmByMissionId.set(orderedIds[i], kms[i]);
      }

      setRoadDistances({
        loading: false,
        error: null,
        kmByMissionId,
      });
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [isAssoScope, currentUser, volunteerFranceBrowse, missionsMatchingSyncFilters]);

  // ── Distances siège association → lieu mission (Nos missions) ──
  useEffect(() => {
    let cancelled = false;

    async function run() {
      if (
        !isAssoScope ||
        !currentUser ||
        currentUser.role !== 'association' ||
        !accountShowsWalkingKm(currentUser)
      ) {
        setAssoRoadDistances({
          loading: false,
          error: null,
          kmByMissionId: new Map(),
        });
        return;
      }

      const candidates = missionsMatchingSyncFilters;
      if (candidates.length === 0) {
        setAssoRoadDistances({
          loading: false,
          error: null,
          kmByMissionId: new Map(),
        });
        return;
      }

      const originQuery = formatAssociationAddress(currentUser);
      if (!originQuery.trim()) {
        setAssoRoadDistances({
          loading: false,
          error:
            'Renseigne l’adresse du siège (rue, code postal, ville) dans ton profil pour trier par distance.',
          kmByMissionId: new Map(),
        });
        return;
      }

      setAssoRoadDistances((prev) => ({
        loading: true,
        error: null,
        kmByMissionId: prev.kmByMissionId,
      }));

      const map = await getRoadKmFromAssociationToMissions(
        currentUser,
        candidates
      );
      if (cancelled) return;

      setAssoRoadDistances({
        loading: false,
        error: null,
        kmByMissionId: map,
      });
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [isAssoScope, currentUser, missionsMatchingSyncFilters]);

  const assoAllPastMissionsHidden = useMemo(() => {
    if (!isAssoScope || showFinishedAssociationMissions) return false;
    const sync = missionsMatchingSyncFilters;
    if (sync.length === 0) return false;
    return sync.every((m) => isMissionPast(m));
  }, [isAssoScope, showFinishedAssociationMissions, missionsMatchingSyncFilters]);

  const filteredMissions = useMemo(() => {
    if (invalidDateRange || invalidHourRange) return [];

    let list = missionsMatchingSyncFilters;

    const maxKm = debouncedDistanceMaxKm;
    const hasKmFilter =
      !isAssoScope && volunteerFranceBrowse && maxKm > 0;

    if (hasKmFilter) {
      if (roadDistances.error) {
        list = [];
      } else if (!roadDistances.loading) {
        list = list.filter((m) => {
          const km = roadDistances.kmByMissionId.get(m.id);
          return km != null && km <= maxKm;
        });
      }
    }

    if (isAssoScope && !showFinishedAssociationMissions) {
      list = list.filter((m) => !isMissionPast(m));
    }

    return list;
  }, [
    missionsMatchingSyncFilters,
    debouncedDistanceMaxKm,
    isAssoScope,
    volunteerFranceBrowse,
    showFinishedAssociationMissions,
    roadDistances.loading,
    roadDistances.error,
    roadDistances.kmByMissionId,
    invalidDateRange,
    invalidHourRange,
  ]);

  const sortedFilteredMissions = useMemo(() => {
    if (isAssoScope) {
      if (
        accountShowsWalkingKm(currentUser) &&
        assoRoadDistances.kmByMissionId.size > 0
      ) {
        return sortVolunteerMissions(
          filteredMissions,
          'distance',
          assoRoadDistances.kmByMissionId,
          Date.now(),
          memberAssoSet
        );
      }
      const copy = [...filteredMissions];
      copy.sort(
        (a, b) => missionStartTimestamp(a) - missionStartTimestamp(b)
      );
      return copy;
    }
    if (volunteerFranceBrowse) {
      return sortVolunteerMissions(
        filteredMissions,
        volunteerSortMode,
        roadDistances.kmByMissionId,
        Date.now(),
        memberAssoSet
      );
    }
    return sortVolunteerMissions(
      filteredMissions,
      'date',
      new Map(),
      Date.now(),
      memberAssoSet
    );
  }, [
    filteredMissions,
    isAssoScope,
    currentUser,
    assoRoadDistances.kmByMissionId,
    volunteerSortMode,
    roadDistances.kmByMissionId,
    volunteerFranceBrowse,
    memberAssoSet,
  ]);

  const distancesLoadingBanner =
    !isAssoScope && volunteerFranceBrowse && roadDistances.loading;

  const kmFilterError =
    !isAssoScope &&
    volunteerFranceBrowse &&
    debouncedDistanceMaxKm > 0 &&
    roadDistances.error
      ? roadDistances.error
      : null;

  // ── Actions ──
  const resetFilters = () => {
    setAssociationFilter('');
    setShowAssociationSuggestions(false);
    setCityFilter('');
    setShowCitySuggestions(false);
    setDistanceMaxKm(0);
    setDebouncedDistanceMaxKm(0);
    setStartDateFilter(null);
    setEndDateFilter(null);
    setDayFilter('');
    setMomentFilter('');
    setStartHourFilter('');
    setEndHourFilter('');
    setShowStartPicker(false);
    setShowEndPicker(false);
    setShowStartHourOptions(false);
    setShowEndHourOptions(false);
    setOnlyMemberReservedMissions(false);
  };

  const confirmDeleteMission = (mission: Mission) => {
    Alert.alert(
      'Veux-tu supprimer cette annonce ?',
      'Elle disparaîtra des listes. Les bénévoles acceptés recevront un message automatique dans la conversation.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Supprimer',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const r = await deleteMission(mission.id);
              if (!r.success) Alert.alert('Erreur', r.error ?? 'Échec');
            })();
          },
        },
      ]
    );
  };

  const confirmDeleteSeries = (mission: Mission) => {
    const gid = mission.recurrenceGroupId;
    if (!gid) return;
    Alert.alert(
      'Veux-tu supprimer cette mission et les suivantes ?',
      'Les dates à partir de celle-ci seront retirées des annonces. Un message automatique sera envoyé pour chaque mission concernant des bénévoles déjà acceptés.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Supprimer',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const r = await deleteMissionsByRecurrenceGroup(
                gid,
                mission.isoDate
              );
              if (!r.success) Alert.alert('Erreur', r.error ?? 'Échec');
            })();
          },
        },
      ]
    );
  };

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
        {
          paddingTop: insets.top + 36,
          paddingBottom: 20 + tabBarHeight,
        },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>
        {isAssoScope ? 'Nos missions' : 'Missions disponibles'}
      </Text>
      {isAssoScope ? (
        <>
          <Text style={styles.subtitle}>
            Les missions dont la date de fin est passée sont masquées par défaut.
          </Text>
          <View style={styles.assoPastToggleRow}>
            <Text style={styles.assoPastToggleLabel}>
              Afficher les missions terminées
            </Text>
            <Switch
              accessibilityLabel="Afficher les missions terminées"
              value={showFinishedAssociationMissions}
              onValueChange={setShowFinishedAssociationMissions}
              trackColor={{ false: '#D4D4D4', true: '#A5B4FC' }}
              thumbColor={
                showFinishedAssociationMissions ? '#4F46E5' : '#f4f3f4'
              }
            />
          </View>
        </>
      ) : (
        <>
          <Text style={styles.subtitle}>
            Recherche une mission selon tes critères.
          </Text>
        </>
      )}

      {/* ════════════════════ FILTRES ════════════════════ */}
      <View style={styles.filtersBox}>
        <TouchableOpacity
          style={[
            styles.filtersHeader,
            filtersExpanded && styles.filtersHeaderExpanded,
          ]}
          onPress={() => setFiltersExpanded((v) => !v)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={
            filtersExpanded ? 'Masquer les filtres' : 'Afficher les filtres'
          }
          accessibilityState={{ expanded: filtersExpanded }}
        >
          <Text style={styles.filtersTitle}>Filtres</Text>
          <Ionicons
            name={filtersExpanded ? 'chevron-up' : 'chevron-down'}
            size={22}
            color="#222222"
          />
        </TouchableOpacity>

        {filtersExpanded ? (
          <>
        {/* ── Association (bénévole uniquement) ── */}
        {!isAssoScope && (
          <View style={styles.autocompleteWrapper}>
            <TextInput
              style={[styles.input, lockAssociation && styles.inputDisabled]}
              placeholder="Association (ex : Espoir)"
              placeholderTextColor="#777777"
              value={associationFilter}
              editable={!lockAssociation}
              onChangeText={(text) => {
                setAssociationFilter(text);
                setShowAssociationSuggestions(text.trim().length > 0);
              }}
              onFocus={() => {
                if (lockAssociation) return;
                if (associationFilter.trim().length > 0)
                  setShowAssociationSuggestions(true);
              }}
            />
            {showAssociationSuggestions &&
              !lockAssociation &&
              associationSuggestions.length > 0 && (
                <View style={styles.suggestionsBox}>
                  {associationSuggestions.map((name) => (
                    <TouchableOpacity
                      key={name}
                      style={styles.suggestionItem}
                      onPress={() => {
                        setAssociationFilter(name);
                        setShowAssociationSuggestions(false);
                      }}
                    >
                      <Text style={styles.suggestionText}>{name}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
          </View>
        )}

        {/* ── Ville / code postal (France uniquement côté bénévole) ── */}
        {(isAssoScope || volunteerFranceBrowse) && (
        <View style={styles.autocompleteWrapper}>
          <TextInput
            style={[styles.input, lockCity && styles.inputDisabled]}
            placeholder="Ville ou code postal (ex : Paris, 75010)"
            placeholderTextColor="#777777"
            value={cityFilter}
            autoCorrect={false}
            editable={!lockCity}
            onChangeText={(text) => {
              setCityFilter(text);
              setShowCitySuggestions(true);
            }}
            onFocus={() => {
              if (lockCity) return;
              setShowCitySuggestions(true);
            }}
            onBlur={() => {
              setTimeout(() => setShowCitySuggestions(false), 200);
            }}
          />
          {showCitySuggestions && !lockCity && citySuggestions.length > 0 && (
            <View style={styles.suggestionsBox}>
              <ScrollView
                style={styles.suggestionsScroll}
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                {citySuggestions.map((row) => (
                  <TouchableOpacity
                    key={row.key}
                    style={styles.suggestionItem}
                    activeOpacity={0.7}
                    onPress={() => {
                      setCityFilter(row.label);
                      setShowCitySuggestions(false);
                    }}
                  >
                    <Text style={styles.suggestionText}>{row.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
        )}

        {/* ── Distance (bénévole France uniquement) ── */}
        {!isAssoScope && volunteerFranceBrowse && (
          <View
            style={[
              styles.distanceSliderBox,
              lockDistance && styles.distanceSliderBoxDisabled,
            ]}
            pointerEvents={lockDistance ? 'none' : 'auto'}
          >
            <View style={styles.distanceSliderHeader}>
              <Text style={styles.distanceSliderLabel}>Distance à pied max.</Text>
              <Text style={styles.distanceSliderValue}>
                {distanceMaxKm === 0
                  ? 'Pas de limite'
                  : `≤ ${distanceMaxKm} km`}
              </Text>
            </View>
            <Text style={styles.distanceSliderHint}>
              Depuis ton adresse (profil). 0 km : aucun filtre par distance.
            </Text>
            <Slider
              style={styles.distanceSlider}
              minimumValue={0}
              maximumValue={DISTANCE_SLIDER_MAX_KM}
              step={1}
              value={distanceMaxKm}
              onValueChange={setDistanceMaxKm}
              minimumTrackTintColor="#000000"
              maximumTrackTintColor="#D4D4D4"
              thumbTintColor="#000000"
            />
            <View style={styles.distanceSliderTicks}>
              <Text style={styles.distanceSliderTick}>0</Text>
              <Text style={styles.distanceSliderTick}>
                {DISTANCE_SLIDER_MAX_KM} km
              </Text>
            </View>
            {roadDistances.error && (
              <Text style={styles.distanceProfileError}>{roadDistances.error}</Text>
            )}
            {distancesLoadingBanner && (
              <View style={styles.distanceLoadingRow}>
                <ActivityIndicator color="#6366F1" size="small" />
                <Text style={styles.distanceLoadingText}>
                  Calcul des distances à pied…
                </Text>
              </View>
            )}
          </View>
        )}

        {/* ── Période (du … au …) ── */}
        <Text style={styles.sectionLabel}>Période</Text>
        <Text style={styles.dateRangeHint}>
          Indique une date de début et une date de fin. Pour un seul jour,
          choisis la même date aux deux champs.
        </Text>

        <View style={styles.dateRow}>
          <TouchableOpacity
            style={styles.dateButton}
            onPress={() => setShowStartPicker(!showStartPicker)}
          >
            <Text style={styles.dateButtonText}>
              {startDateFilter
                ? `Début : ${formatFrenchDate(startDateFilter)}`
                : 'Choisir une date de début'}
            </Text>
          </TouchableOpacity>
          {startDateFilter && (
            <TouchableOpacity
              style={styles.clearButton}
              onPress={() => {
                setStartDateFilter(null);
                setShowStartPicker(false);
              }}
            >
              <Text style={styles.clearButtonText}>Effacer</Text>
            </TouchableOpacity>
          )}
        </View>
        {showStartPicker && (
          <View style={styles.pickerBox}>
            <DateTimePicker
              value={startDateFilter || new Date()}
              mode="date"
              display={Platform.OS === 'ios' ? 'inline' : 'default'}
              themeVariant="light"
              textColor="#000000"
              accentColor="#000000"
              onChange={(_event, selectedDate) => {
                if (selectedDate) {
                  setStartDateFilter(selectedDate);
                }
                if (Platform.OS !== 'ios') setShowStartPicker(false);
              }}
            />
          </View>
        )}

        <View style={styles.dateRow}>
          <TouchableOpacity
            style={styles.dateButton}
            onPress={() => setShowEndPicker(!showEndPicker)}
          >
            <Text style={styles.dateButtonText}>
              {endDateFilter
                ? `Fin : ${formatFrenchDate(endDateFilter)}`
                : 'Choisir une date de fin'}
            </Text>
          </TouchableOpacity>
          {endDateFilter && (
            <TouchableOpacity
              style={styles.clearButton}
              onPress={() => {
                setEndDateFilter(null);
                setShowEndPicker(false);
              }}
            >
              <Text style={styles.clearButtonText}>Effacer</Text>
            </TouchableOpacity>
          )}
        </View>
        {showEndPicker && (
          <View style={styles.pickerBox}>
            <DateTimePicker
              value={endDateFilter || new Date()}
              mode="date"
              display={Platform.OS === 'ios' ? 'inline' : 'default'}
              themeVariant="light"
              textColor="#000000"
              accentColor="#000000"
              onChange={(_event, selectedDate) => {
                if (selectedDate) {
                  setEndDateFilter(selectedDate);
                }
                if (Platform.OS !== 'ios') setShowEndPicker(false);
              }}
            />
          </View>
        )}

        {invalidDateRange && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>
              La date de fin doit être postérieure ou égale à la date de début.
            </Text>
          </View>
        )}

        {/* ── Plage horaire ── */}
        <Text style={styles.sectionLabel}>Plage horaire</Text>
        {!isAssoScope && (
          <Text style={styles.momentFilterHint}>
            Sont incluses les missions dont le créneau croise ta plage, ne serait-ce
            qu’en partie. Tu peux préciser tes disponibilités réelles dans ta
            candidature.
          </Text>
        )}

        <View style={styles.dateRow}>
          <TouchableOpacity
            style={styles.dateButton}
            onPress={() =>
              setShowStartHourOptions(!showStartHourOptions)
            }
          >
            <Text style={styles.dateButtonText}>
              {startHourFilter
                ? `Début : ${startHourFilter}`
                : 'Choisir une heure de début'}
            </Text>
          </TouchableOpacity>
          {startHourFilter !== '' && (
            <TouchableOpacity
              style={styles.clearButton}
              onPress={() => {
                setStartHourFilter('');
                setShowStartHourOptions(false);
              }}
            >
              <Text style={styles.clearButtonText}>Effacer</Text>
            </TouchableOpacity>
          )}
        </View>
        {showStartHourOptions && (
          <View style={styles.optionsBox}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {MISSION_TIME_SLOTS.map((time) => {
                const isActive = startHourFilter === time;
                return (
                  <TouchableOpacity
                    key={time}
                    style={[
                      styles.optionChip,
                      isActive && styles.optionChipActive,
                    ]}
                    onPress={() => {
                      setStartHourFilter(time);
                      setShowStartHourOptions(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.optionChipText,
                        isActive && styles.optionChipTextActive,
                      ]}
                    >
                      {time}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        <View style={styles.dateRow}>
          <TouchableOpacity
            style={styles.dateButton}
            onPress={() => setShowEndHourOptions(!showEndHourOptions)}
          >
            <Text style={styles.dateButtonText}>
              {endHourFilter
                ? `Fin : ${endHourFilter}`
                : 'Choisir une heure de fin'}
            </Text>
          </TouchableOpacity>
          {endHourFilter !== '' && (
            <TouchableOpacity
              style={styles.clearButton}
              onPress={() => {
                setEndHourFilter('');
                setShowEndHourOptions(false);
              }}
            >
              <Text style={styles.clearButtonText}>Effacer</Text>
            </TouchableOpacity>
          )}
        </View>
        {showEndHourOptions && (
          <View style={styles.optionsBox}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {MISSION_TIME_SLOTS.map((time) => {
                const isActive = endHourFilter === time;
                return (
                  <TouchableOpacity
                    key={time}
                    style={[
                      styles.optionChip,
                      isActive && styles.optionChipActive,
                    ]}
                    onPress={() => {
                      setEndHourFilter(time);
                      setShowEndHourOptions(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.optionChipText,
                        isActive && styles.optionChipTextActive,
                      ]}
                    >
                      {time}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {invalidHourRange && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>
              L'heure de fin doit être postérieure ou égale à l'heure de début.
            </Text>
          </View>
        )}

        {/* ── Jour ── */}
        <Text style={styles.sectionLabel}>
          {isAssoScope ? 'Jour' : 'Jour disponible'}
        </Text>
        <View style={styles.chipsRow}>
          {DAYS.map((day) => {
            const isActive = dayFilter === day;
            return (
              <TouchableOpacity
                key={day}
                style={[styles.chip, isActive && styles.chipActive]}
                onPress={() => setDayFilter(isActive ? '' : day)}
              >
                <Text
                  style={[
                    styles.chipText,
                    isActive && styles.chipTextActive,
                  ]}
                >
                  {day}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* ── Moment ── */}
        <Text style={styles.sectionLabel}>
          {isAssoScope ? 'Moment' : 'Moment disponible'}
        </Text>
        <View style={styles.chipsRow}>
          {([
            { value: 'matin', label: 'Matin' },
            { value: 'apres-midi', label: 'Après-midi' },
            { value: 'soir', label: 'Soir' },
          ] as const).map((item) => (
            <TouchableOpacity
              key={item.value}
              style={[
                styles.chip,
                momentFilter === item.value && styles.chipActive,
              ]}
              onPress={() =>
                setMomentFilter(
                  momentFilter === item.value ? '' : item.value
                )
              }
            >
              <Text
                style={[
                  styles.chipText,
                  momentFilter === item.value && styles.chipTextActive,
                ]}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        {!isAssoScope && (
          <Text style={styles.momentFilterHint}>
            Filtre selon les horaires réels de la mission : matin 4h–11h59,
            après-midi 12h–17h59, soir 18h–3h59. Si une mission chevauche plusieurs
            créneaux (ex. 10h–20h), elle apparaît pour chaque moment concerné.
            Précise ta disponibilité dans ta candidature si besoin.
          </Text>
        )}

        <TouchableOpacity style={styles.resetButton} onPress={resetFilters}>
          <Text style={styles.resetButtonText}>
            Réinitialiser les filtres
          </Text>
        </TouchableOpacity>
          </>
        ) : null}
      </View>

      {!isAssoScope && currentUser?.role === 'benevole' ? (
        <View style={[styles.assoPastToggleRow, { marginTop: 4, marginBottom: volunteerFranceBrowse ? 6 : 14 }]}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={styles.assoPastToggleLabel}>
              Uniquement missions réservées aux membres
            </Text>
            <Text style={styles.memberOnlyFilterHint}>
              {memberAssoSet.size === 0
                ? 'Aucune association ne t’a inscrit comme membre pour l’instant.'
                : 'Annonces internes des associations dont tu fais partie.'}
            </Text>
          </View>
          <Switch
            accessibilityLabel="Filtrer les missions réservées aux membres"
            value={onlyMemberReservedMissions}
            onValueChange={setOnlyMemberReservedMissions}
            disabled={memberAssoSet.size === 0}
            trackColor={{ false: '#D4D4D4', true: '#A5B4FC' }}
            thumbColor={
              onlyMemberReservedMissions ? '#4F46E5' : '#f4f3f4'
            }
          />
        </View>
      ) : null}

      {!isAssoScope && volunteerFranceBrowse ? (
        <View style={styles.sortSection}>
          <Text style={styles.sortSectionTitle}>Trier par</Text>
          <View style={styles.sortChipsRow}>
            {(
              [
                { mode: 'relevance' as const, label: 'Pertinence' },
                { mode: 'date' as const, label: 'Date' },
                { mode: 'distance' as const, label: 'Distance' },
              ] as const
            ).map(({ mode, label }) => {
              const active = volunteerSortMode === mode;
              return (
                <TouchableOpacity
                  key={mode}
                  style={[styles.sortChip, active && styles.sortChipActive]}
                  onPress={() => setVolunteerSortMode(mode)}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.sortChipText,
                      active && styles.sortChipTextActive,
                    ]}
                  >
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.sortHint}>
            Pertinence = équilibre entre distance à pied et date de la mission.
          </Text>
          <Text style={styles.sortHintDateLegend}>
            La date est en rouge si le début est dans moins de 48 h, en orange
            dans moins de 7 jours, en gris pour les échéances plus éloignées.
          </Text>
        </View>
      ) : null}

      {isAssoScope &&
      accountShowsWalkingKm(currentUser) &&
      assoRoadDistances.error ? (
        <Text style={[styles.distanceProfileError, { marginBottom: 10 }]}>
          {assoRoadDistances.error} Tri par date en attendant.
        </Text>
      ) : null}
      {isAssoScope &&
      accountShowsWalkingKm(currentUser) &&
      assoRoadDistances.loading ? (
        <View style={[styles.distanceLoadingRow, { marginBottom: 14 }]}>
          <ActivityIndicator color="#6366F1" size="small" />
          <Text style={styles.distanceLoadingText}>
            Calcul des distances à pied depuis le siège…
          </Text>
        </View>
      ) : null}

      {/* ════════════════════ RÉSULTATS ════════════════════ */}
      {invalidDateRange || invalidHourRange ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            Corrige les filtres de date ou d'horaire pour voir les missions.
          </Text>
        </View>
      ) : sortedFilteredMissions.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            {kmFilterError
              ? kmFilterError
              : (() => {
                  const maxKm = debouncedDistanceMaxKm;
                  const hasKm =
                    !isAssoScope && volunteerFranceBrowse && maxKm > 0;
                  if (
                    hasKm &&
                    !roadDistances.loading &&
                    !roadDistances.error
                  ) {
                    return `Aucune mission dans un rayon de ${maxKm} km à pied.`;
                  }
                  if (assoAllPastMissionsHidden) {
                    return 'Les missions correspondant à tes filtres sont terminées. Active « Afficher les missions terminées » pour les voir.';
                  }
                  return 'Aucune mission ne correspond à tes filtres.';
                })()}
          </Text>
        </View>
      ) : (
        sortedFilteredMissions.map((mission) => {
          const missionEnded = isMissionPast(mission);
          const cardTodayCd =
            !missionEnded &&
            isMissionOnLocalCalendarDay(mission, new Date(nowTick))
              ? formatMissionCountdownForTodayCard(mission, nowTick)
              : null;
          const showMyPendingBadge =
            !isAssoScope &&
            missionIdsWhereMyCandidaturePending.has(mission.id);
          const hasTopRightChips =
            !missionEnded && (Boolean(cardTodayCd) || showMyPendingBadge);
          return (
          <View
            key={mission.id}
            style={[
              styles.card,
              missionEnded && styles.cardFinished,
              hasTopRightChips ? styles.cardWithTopRightChips : null,
            ]}
          >
            {missionEnded ? (
              <View style={styles.finishedMissionBadge}>
                <Text style={styles.finishedMissionBadgeText}>
                  Mission terminée
                </Text>
              </View>
            ) : null}
            {missionEnded && showMyPendingBadge ? (
              <View style={styles.pendingAppliedPillRowEnded}>
                <View style={styles.pendingAppliedPillEnded}>
                  <Text style={styles.pendingAppliedPillEndedText}>
                    En attente
                  </Text>
                </View>
              </View>
            ) : null}
            {hasTopRightChips ? (
              <View style={styles.cardTopRightStack} pointerEvents="none">
                {cardTodayCd ? (
                  <Text style={styles.cardTodayTimerChip} numberOfLines={1}>
                    {cardTodayCd}
                  </Text>
                ) : null}
                {showMyPendingBadge ? (
                  <View style={styles.pendingAppliedPill}>
                    <Text
                      style={styles.pendingAppliedPillText}
                      accessibilityLabel="Candidature en attente de réponse de l’association"
                    >
                      En attente
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : null}
            <Text
              style={[
                styles.cardTitle,
                missionEnded && styles.cardTitleFinished,
                hasTopRightChips ? styles.cardTitleWithTopRightChips : null,
              ]}
            >
              {mission.title}
            </Text>
            <Text
              style={[
                styles.cardSubtitle,
                missionEnded && styles.cardSubtitleFinished,
              ]}
            >
              {mission.associationName}
            </Text>
            {mission.visibility === 'members_only' ? (
              <View style={styles.membersOnlyBadge}>
                <Text style={styles.membersOnlyBadgeText}>
                  {isAssoScope
                    ? 'Réservée aux membres'
                    : 'Membre — mission prioritaire'}
                </Text>
              </View>
            ) : null}
            <Text
              style={[styles.cardMeta, missionEnded && styles.cardMetaFinished]}
            >
              {mission.postalCode
                ? `${mission.city} (${mission.postalCode})`
                : mission.city}
              ,{' '}
              <Text
                style={{
                  color: missionEnded
                    ? '#E2E8F0'
                    : missionDateListingColor(missionDateUrgency(mission)),
                  fontWeight: '600',
                }}
              >
                {mission.date}
              </Text>
            </Text>
            <Text
              style={[styles.cardMeta, missionEnded && styles.cardMetaFinished]}
            >
              Jour : {mission.day}
            </Text>
            <Text
              style={[styles.cardMeta, missionEnded && styles.cardMetaFinished]}
            >
              Horaire : {mission.startTime} - {mission.endTime}
            </Text>
            {!isAssoScope &&
              accountShowsWalkingKm(currentUser) &&
              roadDistances.kmByMissionId.has(mission.id) && (
                <Text
                  style={[
                    styles.cardMeta,
                    missionEnded && styles.cardMetaFinished,
                  ]}
                >
                  {roadDistances.kmByMissionId.get(mission.id)} km à pied
                </Text>
              )}
            {isAssoScope &&
              accountShowsWalkingKm(currentUser) &&
              assoRoadDistances.kmByMissionId.has(mission.id) && (
                <Text
                  style={[
                    styles.cardMeta,
                    missionEnded && styles.cardMetaFinished,
                  ]}
                >
                  Distance à pied depuis le siège :{' '}
                  {assoRoadDistances.kmByMissionId.get(mission.id)} km
                </Text>
              )}
            {(() => {
              const accepted = acceptedCountByMission.get(mission.id) || 0;
              const remaining = mission.volunteersNeeded - accepted;
              return (
                <View
                  style={[
                    styles.spotsRow,
                    missionEnded && styles.spotsRowFinished,
                  ]}
                >
                  <Text
                    style={[
                      styles.spotsText,
                      remaining <= 0 && styles.spotsTextFull,
                      missionEnded && styles.spotsTextFinished,
                      missionEnded &&
                        remaining <= 0 &&
                        styles.spotsTextFullFinished,
                    ]}
                  >
                    {remaining > 0
                      ? `${remaining} place${remaining > 1 ? 's' : ''} restante${remaining > 1 ? 's' : ''}`
                      : 'Complet'}
                  </Text>
                  <Text
                    style={[
                      styles.spotsSub,
                      missionEnded && styles.spotsSubFinished,
                    ]}
                  >
                    {accepted}/{mission.volunteersNeeded} bénévole{mission.volunteersNeeded > 1 ? 's' : ''}
                  </Text>
                </View>
              );
            })()}

            {isAssoScope && missionIdsWithPendingCandidature.has(mission.id) ? (
              <Text
                style={[
                  styles.pendingText,
                  missionEnded && styles.pendingTextFinished,
                ]}
              >
                Candidatures en attente
              </Text>
            ) : null}

            {isAssoScope && !missionEnded && (
              <View style={styles.assoCardActions}>
                <TouchableOpacity
                  style={styles.deleteMissionBtn}
                  onPress={() => confirmDeleteMission(mission)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.deleteMissionBtnText}>
                    Supprimer l&apos;annonce
                  </Text>
                </TouchableOpacity>
                {mission.recurrenceGroupId ? (
                  <TouchableOpacity
                    style={styles.deleteSeriesBtn}
                    onPress={() => confirmDeleteSeries(mission)}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.deleteSeriesBtnText}>
                      Supprimer cette mission et les suivantes
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            )}

            {isAssoScope ? (
              <TouchableOpacity
                style={styles.assoChatButton}
                onPress={() =>
                  router.push({
                    pathname: '/mission-chat',
                    params: {
                      missionId: mission.id,
                      missionTitle: mission.title,
                      backTitle: 'Nos missions',
                    },
                  })
                }
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Messagerie pour ${mission.title}`}
              >
                <Text style={styles.assoChatButtonText}>Messagerie</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={styles.button}
              onPress={() =>
                router.push({
                  pathname: '/mission-detail',
                  params: {
                    id: mission.id,
                    backTitle: isAssoScope ? 'Nos missions' : 'Missions',
                  },
                })
              }
            >
              <Text style={styles.buttonText}>Voir le détail</Text>
            </TouchableOpacity>
          </View>
          );
        })
      )}
    </ScrollView>
  );
}

// ─── Styles ────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    padding: 20,
    backgroundColor: '#ffffff',
    flexGrow: 1,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    marginBottom: 8,
    color: '#000000',
  },
  subtitle: {
    fontSize: 16,
    color: '#555555',
    marginBottom: 18,
    lineHeight: 22,
  },
  assoPastToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
    paddingVertical: 4,
    gap: 12,
  },
  assoPastToggleLabel: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    color: '#333333',
  },
  memberOnlyFilterHint: {
    fontSize: 13,
    color: '#64748B',
    marginTop: 6,
    lineHeight: 18,
  },
  filtersBox: {
    backgroundColor: '#f5f5f5',
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
  },
  filtersHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  filtersHeaderExpanded: {
    marginBottom: 12,
  },
  filtersTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#000000',
  },
  input: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 16,
    marginBottom: 12,
    color: '#000000',
  },
  inputDisabled: {
    opacity: 0.45,
    backgroundColor: '#f0f0f0',
  },
  distanceLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  distanceLoadingText: {
    fontSize: 14,
    color: '#6366F1',
    fontWeight: '600',
  },
  distanceProfileError: {
    fontSize: 13,
    color: '#B91C1C',
    lineHeight: 18,
    marginBottom: 8,
  },
  distanceSliderBox: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e5e5e5',
  },
  distanceSliderBoxDisabled: {
    opacity: 0.45,
    backgroundColor: '#f0f0f0',
  },
  distanceSliderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  distanceSliderLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#222222',
    flex: 1,
    marginRight: 8,
  },
  distanceSliderValue: {
    fontSize: 15,
    fontWeight: '700',
    color: '#000000',
  },
  distanceSliderHint: {
    fontSize: 13,
    color: '#666666',
    marginBottom: 8,
    lineHeight: 18,
  },
  distanceSlider: {
    width: '100%',
    height: 40,
    marginBottom: 2,
  },
  distanceSliderTicks: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  distanceSliderTick: {
    fontSize: 12,
    color: '#888888',
  },
  sectionLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#222222',
    marginTop: 4,
    marginBottom: 10,
  },
  dateRangeHint: {
    fontSize: 13,
    color: '#666666',
    lineHeight: 19,
    marginTop: -4,
    marginBottom: 12,
  },
  dateRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
    alignItems: 'center',
  },
  dateButton: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  dateButtonText: {
    fontSize: 16,
    color: '#000000',
  },
  clearButton: {
    backgroundColor: '#e3e3e3',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  clearButtonText: {
    color: '#000000',
    fontWeight: '600',
    fontSize: 14,
  },
  pickerBox: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    marginBottom: 12,
    overflow: 'hidden',
  },
  optionsBox: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingVertical: 10,
    paddingLeft: 10,
    marginBottom: 12,
  },
  optionChip: {
    backgroundColor: '#f1f1f1',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 999,
    marginRight: 8,
  },
  optionChipActive: {
    backgroundColor: '#000000',
  },
  optionChipText: {
    color: '#000000',
    fontWeight: '600',
  },
  optionChipTextActive: {
    color: '#ffffff',
  },
  errorBox: {
    backgroundColor: '#fdeaea',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  errorText: {
    color: '#b42318',
    fontSize: 14,
    fontWeight: '600',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  chip: {
    backgroundColor: '#ffffff',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  chipActive: {
    backgroundColor: '#000000',
  },
  chipText: {
    color: '#000000',
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#ffffff',
  },
  autocompleteWrapper: {
    position: 'relative',
    zIndex: 10,
  },
  suggestionsBox: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    marginTop: -8,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    overflow: 'hidden',
    maxHeight: 240,
  },
  suggestionsScroll: {
    maxHeight: 240,
  },
  suggestionItem: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  suggestionText: {
    fontSize: 15,
    color: '#333333',
  },
  resetButton: {
    backgroundColor: '#e3e3e3',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  resetButtonText: {
    color: '#000000',
    fontWeight: '600',
  },
  sortSection: {
    marginBottom: 20,
  },
  sortSectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 10,
  },
  sortChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  sortChip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: '#f0f0f0',
    borderWidth: 1,
    borderColor: '#e5e5e5',
  },
  sortChipActive: {
    backgroundColor: '#EEF2FF',
    borderColor: '#6366F1',
  },
  sortChipText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#444444',
  },
  sortChipTextActive: {
    color: '#4338CA',
  },
  sortHint: {
    fontSize: 12,
    color: '#777777',
    lineHeight: 17,
  },
  sortHintDateLegend: {
    fontSize: 12,
    color: '#777777',
    lineHeight: 17,
    marginTop: 6,
  },
  momentFilterHint: {
    fontSize: 12,
    color: '#666666',
    lineHeight: 17,
    marginBottom: 14,
    marginTop: 4,
  },
  emptyBox: {
    backgroundColor: '#f5f5f5',
    borderRadius: 16,
    padding: 20,
  },
  emptyText: {
    color: '#444444',
    fontSize: 16,
    textAlign: 'center',
  },
  card: {
    backgroundColor: '#f5f5f5',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  cardFinished: {
    backgroundColor: '#475569',
    borderWidth: 1,
    borderColor: '#334155',
  },
  cardWithTopRightChips: {
    position: 'relative',
    paddingTop: 18,
  },
  cardTopRightStack: {
    position: 'absolute',
    top: 10,
    right: 12,
    zIndex: 2,
    alignItems: 'flex-end',
    gap: 6,
    maxWidth: '58%',
  },
  cardTodayTimerChip: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    overflow: 'hidden',
  },
  pendingAppliedPill: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FCD34D',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pendingAppliedPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#B45309',
    letterSpacing: 0.15,
  },
  pendingAppliedPillRowEnded: {
    alignSelf: 'flex-end',
    marginBottom: 10,
  },
  pendingAppliedPillEnded: {
    backgroundColor: 'rgba(254, 243, 199, 0.95)',
    borderWidth: 1,
    borderColor: '#FBBF24',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pendingAppliedPillEndedText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#92400E',
    letterSpacing: 0.15,
  },
  cardTitleWithTopRightChips: {
    paddingRight: 4,
    maxWidth: '88%',
  },
  finishedMissionBadge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    marginBottom: 12,
  },
  finishedMissionBadgeText: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  cardTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 6,
    color: '#000000',
  },
  cardSubtitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333333',
    marginBottom: 6,
  },
  membersOnlyBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#EDE9FE',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginBottom: 8,
  },
  membersOnlyBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#5B21B6',
  },
  cardMeta: {
    fontSize: 14,
    color: '#666666',
    marginBottom: 6,
  },
  cardTitleFinished: {
    color: '#F8FAFC',
  },
  cardSubtitleFinished: {
    color: '#E2E8F0',
  },
  cardMetaFinished: {
    color: '#CBD5E1',
  },
  spotsRow: {
    backgroundColor: '#EEF2FF',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 6,
    marginBottom: 6,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  spotsText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#6366F1',
  },
  spotsTextFull: {
    color: '#EF4444',
  },
  spotsRowFinished: {
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
  },
  spotsTextFinished: {
    color: '#C7D2FE',
  },
  spotsTextFullFinished: {
    color: '#FCA5A5',
  },
  spotsSub: {
    fontSize: 13,
    color: '#666666',
  },
  spotsSubFinished: {
    color: '#CBD5E1',
  },
  pendingText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#92400E',
    marginTop: 4,
    marginBottom: 2,
  },
  pendingTextFinished: {
    color: '#FDE68A',
  },
  assoCardActions: {
    gap: 8,
    marginBottom: 12,
  },
  deleteMissionBtn: {
    borderWidth: 1,
    borderColor: '#DC2626',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  deleteMissionBtnText: {
    color: '#DC2626',
    fontWeight: '600',
    fontSize: 14,
  },
  deleteSeriesBtn: {
    borderWidth: 1,
    borderColor: '#991B1B',
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  deleteSeriesBtnText: {
    color: '#991B1B',
    fontWeight: '600',
    fontSize: 14,
  },
  assoChatButton: {
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#6366F1',
    marginBottom: 8,
  },
  assoChatButtonText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 15,
  },
  button: {
    backgroundColor: '#000000',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  buttonText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 15,
  },
});
