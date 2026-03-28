import { Ionicons } from '@expo/vector-icons';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useFeaturedRoadKm } from '@/hooks/useFeaturedRoadKm';
import { accountShowsWalkingKm } from '@/lib/address-scope';
import { filterMissionsForVolunteerGender } from '@/lib/mission-gender';
import { filterVolunteerMissionsBrowseVisible } from '@/lib/mission-volunteer-visibility';
import {
  formatMissionCountdownForTodayCard,
  isMissionOnLocalCalendarDay,
  isMissionPast,
  missionDateListingColor,
  missionDateUrgency,
  missionStartTimestamp,
} from '@/lib/mission-date';
import {
  capFutureMissionsForRanking,
  rankFeaturedMissions,
} from '@/lib/mission-ranking';
import { useAppStore } from '@/store/app-store';

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const isAuthenticated = useAppStore((s) => s.isAuthenticated);
  const currentUser = useAppStore((s) => s.currentUser);
  const missions = useAppStore((s) => s.missions);
  const candidatures = useAppStore((s) => s.candidatures);
  const fetchMissions = useAppStore((s) => s.fetchMissions);
  const fetchCandidatures = useAppStore((s) => s.fetchCandidatures);
  const fetchMyAssociationMemberships = useAppStore(
    (s) => s.fetchMyAssociationMemberships
  );
  const fetchUnreadChats = useAppStore((s) => s.fetchUnreadChats);
  const memberAssociationIds = useAppStore((s) => s.memberAssociationIds);

  const [expandFeatured, setExpandFeatured] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchUnreadChats();
    }, [fetchUnreadChats])
  );

  const memberAssoSet = useMemo(
    () => new Set(memberAssociationIds),
    [memberAssociationIds]
  );

  const onRefresh = useCallback(async () => {
    await Promise.all([
      fetchMissions(),
      fetchCandidatures(),
      fetchMyAssociationMemberships(),
    ]);
    await fetchUnreadChats();
  }, [
    fetchMissions,
    fetchCandidatures,
    fetchMyAssociationMemberships,
    fetchUnreadChats,
  ]);

  const isVolunteer = currentUser?.role === 'benevole';

  const missionsVisibleToVolunteer = useMemo(() => {
    const active = missions.filter((m) => !m.deletedAt);
    return filterVolunteerMissionsBrowseVisible(
      filterMissionsForVolunteerGender(active, currentUser),
      candidatures,
      currentUser,
      memberAssoSet
    );
  }, [missions, currentUser, candidatures, memberAssoSet]);

  const assoMissions = useMemo(
    () =>
      currentUser
        ? missions.filter(
            (m) => m.associationId === currentUser.id && !m.deletedAt
          )
        : [],
    [missions, currentUser?.id]
  );

  /**
   * Missions asso encore dans leur créneau (jusqu’à l’heure de fin affichée),
   * y compris celles déjà commencées si non terminées.
   */
  const assoActiveMissionsHome = useMemo(() => {
    const now = Date.now();
    return assoMissions.filter((m) => !isMissionPast(m, now));
  }, [assoMissions]);

  /** Engagements bénévole : candidature acceptée uniquement, jour J local, créneau non terminé. */
  const volunteerTodayEngagements = useMemo(() => {
    if (!isVolunteer || !currentUser) return [];
    const linked = new Set(
      candidatures
        .filter(
          (c) =>
            c.volunteerId === currentUser.id && c.status === 'acceptee'
        )
        .map((c) => c.missionId)
    );
    const now = Date.now();
    return missions
      .filter(
        (m) =>
          !m.deletedAt &&
          linked.has(m.id) &&
          isMissionOnLocalCalendarDay(m, new Date(now)) &&
          !isMissionPast(m, now)
      )
      .sort(
        (a, b) => missionStartTimestamp(a) - missionStartTimestamp(b)
      );
  }, [isVolunteer, currentUser, candidatures, missions]);

  const featuredCandidatesVolunteer = useMemo(
    () =>
      isVolunteer
        ? capFutureMissionsForRanking(missionsVisibleToVolunteer)
        : [],
    [isVolunteer, missionsVisibleToVolunteer]
  );

  const { kmById: featuredKmById, loading: featuredKmLoading } =
    useFeaturedRoadKm(featuredCandidatesVolunteer, currentUser);

  const rankedFeaturedVolunteer = useMemo(
    () =>
      rankFeaturedMissions(
        featuredCandidatesVolunteer,
        featuredKmById,
        nowTick,
        memberAssoSet
      ),
    [featuredCandidatesVolunteer, featuredKmById, nowTick, memberAssoSet]
  );

  const assoMissionsByDate = useMemo(() => {
    return [...assoActiveMissionsHome].sort(
      (a, b) => missionStartTimestamp(a) - missionStartTimestamp(b)
    );
  }, [assoActiveMissionsHome]);

  const acceptedCountByMission = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of candidatures) {
      if (c.status === 'acceptee') {
        counts.set(c.missionId, (counts.get(c.missionId) || 0) + 1);
      }
    }
    return counts;
  }, [candidatures]);

  const missionIdsWhereMyCandidaturePending = useMemo(() => {
    const ids = new Set<string>();
    if (!currentUser || currentUser.role !== 'benevole') return ids;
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

  const featuredMissions = useMemo(() => {
    const initial = 6;
    if (!currentUser) return [];
    if (isVolunteer) {
      const list = rankedFeaturedVolunteer;
      return expandFeatured ? list : list.slice(0, initial);
    }
    return expandFeatured
      ? assoMissionsByDate
      : assoMissionsByDate.slice(0, initial);
  }, [
    currentUser,
    isVolunteer,
    rankedFeaturedVolunteer,
    assoMissionsByDate,
    expandFeatured,
  ]);

  const featuredTotalCount = isVolunteer
    ? rankedFeaturedVolunteer.length
    : assoActiveMissionsHome.length;

  if (!isAuthenticated || !currentUser) {
    return <Redirect href="/login" />;
  }

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
        {
          paddingTop: insets.top + 12,
          paddingBottom: 32 + tabBarHeight,
        },
      ]}
      refreshControl={
        <RefreshControl refreshing={false} onRefresh={onRefresh} />
      }
    >
      <View style={styles.headerBanner}>
        <View style={styles.headerTopRow}>
          <View style={styles.headerRowSlot} />
          <View style={styles.headerWordmarkCenter}>
            <Image
              source={require('../../assets/images/kheir-wordmark-on-white.png')}
              style={styles.headerWordmarkImage}
              resizeMode="contain"
              accessibilityRole="header"
              accessibilityLabel="Kheir"
            />
          </View>
          <TouchableOpacity
            style={styles.settingsButton}
            onPress={() => router.push('/parametres')}
            activeOpacity={0.7}
            accessibilityLabel="Paramètres"
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="settings-outline" size={26} color="#111827" />
          </TouchableOpacity>
        </View>
        <Text style={styles.greeting}>
          Bonjour, {currentUser.firstName}
        </Text>
      </View>

      <View style={styles.spaceCard}>
        <View style={styles.spaceInfo}>
          <View
            style={[
              styles.spaceDot,
              { backgroundColor: isVolunteer ? '#10B981' : '#6366F1' },
            ]}
          />
          <Text style={styles.spaceLabel}>
            Espace {isVolunteer ? 'Bénévole' : 'Association'}
          </Text>
        </View>
      </View>

      {isVolunteer && volunteerTodayEngagements.length > 0 ? (
        <View style={styles.todaySection}>
          <Text style={styles.todaySectionTitle}>Ce jour · tes missions</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.todayScrollContent}
          >
            {volunteerTodayEngagements.map((mission) => (
              <TouchableOpacity
                key={mission.id}
                style={styles.todayCard}
                onPress={() =>
                  router.push({
                    pathname: '/mission-detail',
                    params: { id: mission.id, backTitle: 'Accueil' },
                  })
                }
                activeOpacity={0.75}
              >
                <Text style={styles.todayCardTimer} numberOfLines={1}>
                  {formatMissionCountdownForTodayCard(mission, nowTick) ?? '—'}
                </Text>
                <Text style={styles.todayCardTitle} numberOfLines={2}>
                  {mission.title}
                </Text>
                <Text style={styles.todayCardMeta}>
                  {mission.startTime} – {mission.endTime}
                </Text>
                <Text style={styles.todayCardMeta} numberOfLines={1}>
                  {mission.city}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <View
        style={[
          styles.preview,
          isVolunteer && volunteerTodayEngagements.length > 0
            ? styles.previewAfterToday
            : null,
        ]}
      >
        <Text style={styles.previewTitle}>
          {isVolunteer ? 'Missions à la une' : 'Vos prochaines missions'}
        </Text>
        {featuredMissions.length === 0 ? (
          <View style={styles.emptyPreview}>
            <Text style={styles.emptyPreviewText}>
              {isVolunteer
                ? 'Aucune mission disponible pour le moment.'
                : assoMissions.length === 0
                  ? 'Vous n\'avez pas encore publié de mission.'
                  : 'Aucune mission à venir pour le moment.'}
            </Text>
          </View>
        ) : null}
        {featuredMissions.map((mission) => {
          const featuredTodayCd = isMissionOnLocalCalendarDay(
            mission,
            new Date(nowTick)
          )
            ? formatMissionCountdownForTodayCard(mission, nowTick)
            : null;
          const showMyPendingOnFeatured =
            isVolunteer &&
            missionIdsWhereMyCandidaturePending.has(mission.id);
          const hasFeaturedTopRight =
            Boolean(featuredTodayCd) || showMyPendingOnFeatured;
          return (
          <TouchableOpacity
            key={mission.id}
            style={[styles.card, hasFeaturedTopRight && styles.cardWithTopRight]}
            onPress={() =>
              router.push({
                pathname: '/mission-detail',
                params: { id: mission.id, backTitle: 'Accueil' },
              })
            }
          >
            {hasFeaturedTopRight ? (
              <View style={styles.cardTopRightStack} pointerEvents="none">
                {featuredTodayCd ? (
                  <Text style={styles.cardTodayTimerChip} numberOfLines={1}>
                    {featuredTodayCd}
                  </Text>
                ) : null}
                {showMyPendingOnFeatured ? (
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
                hasFeaturedTopRight ? styles.cardTitleWithTopRightChips : null,
              ]}
            >
              {mission.title}
            </Text>
            <Text style={styles.cardAssociation}>
              {mission.associationName}
            </Text>
            <Text style={styles.cardText}>
              {mission.city},{' '}
              <Text
                style={{
                  color: missionDateListingColor(missionDateUrgency(mission)),
                  fontWeight: '600',
                }}
              >
                {mission.date}
              </Text>
            </Text>
            {!isVolunteer ? (
              (() => {
                const accepted =
                  acceptedCountByMission.get(mission.id) ?? 0;
                const remaining = mission.volunteersNeeded - accepted;
                return (
                  <View style={styles.assoSpotsRow}>
                    <Text
                      style={[
                        styles.assoSpotsText,
                        remaining <= 0 && styles.assoSpotsTextFull,
                      ]}
                    >
                      {remaining > 0
                        ? `${remaining} place${remaining > 1 ? 's' : ''} restante${remaining > 1 ? 's' : ''}`
                        : 'Complet'}
                    </Text>
                    <Text style={styles.assoSpotsSub}>
                      {accepted}/{mission.volunteersNeeded} bénévole
                      {mission.volunteersNeeded > 1 ? 's' : ''}
                    </Text>
                  </View>
                );
              })()
            ) : null}
            {isVolunteer &&
              accountShowsWalkingKm(currentUser) &&
              (featuredKmLoading || featuredKmById.has(mission.id)) && (
                <Text style={styles.cardKm}>
                  {featuredKmLoading
                    ? 'Distance…'
                    : `${featuredKmById.get(mission.id)} km à pied depuis chez toi`}
                </Text>
              )}
          </TouchableOpacity>
          );
        })}
        {featuredTotalCount > 6 && (
          <TouchableOpacity
            style={styles.featuredMoreButton}
            onPress={() => setExpandFeatured((v) => !v)}
            activeOpacity={0.7}
          >
            <Text style={styles.featuredMoreText}>
              {expandFeatured
                ? 'Afficher moins'
                : `Afficher plus (${featuredTotalCount - 6} autre${featuredTotalCount - 6 > 1 ? 's' : ''})`}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 24,
    backgroundColor: '#ffffff',
    flexGrow: 1,
  },
  headerBanner: {
    marginBottom: 14,
    paddingHorizontal: 4,
    alignItems: 'center',
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginBottom: 4,
  },
  /** Même largeur que le bouton paramètres pour centrer le wordmark à l’écran. */
  headerRowSlot: {
    width: 50,
    flexShrink: 0,
  },
  headerWordmarkCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  headerWordmarkImage: {
    width: '100%',
    maxWidth: 256,
    aspectRatio: 1024 / 175,
    backgroundColor: '#FFFFFF',
  },
  settingsButton: {
    width: 50,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e8e8e8',
    backgroundColor: '#fafafa',
  },
  greeting: {
    width: '100%',
    maxWidth: 320,
    marginTop: 2,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
    color: '#4B5563',
    textAlign: 'center',
    alignSelf: 'center',
  },
  spaceCard: {
    backgroundColor: '#f5f5f5',
    borderRadius: 14,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  spaceInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  spaceDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  spaceLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: '#000000',
  },
  preview: {
    marginTop: 12,
  },
  previewAfterToday: {
    marginTop: 8,
  },
  previewTitle: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 16,
    color: '#000000',
  },
  todaySection: {
    marginTop: 8,
    marginBottom: 4,
  },
  todaySectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0F766E',
    marginBottom: 10,
  },
  todayScrollContent: {
    paddingRight: 8,
    gap: 12,
  },
  todayCard: {
    width: 200,
    backgroundColor: '#ECFEFF',
    borderRadius: 14,
    padding: 14,
    marginRight: 12,
    borderWidth: 1,
    borderColor: '#99F6E4',
  },
  todayCardTimer: {
    alignSelf: 'flex-end',
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    marginBottom: 8,
    overflow: 'hidden',
  },
  todayCardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 6,
  },
  todayCardMeta: {
    fontSize: 13,
    color: '#4B5563',
  },
  card: {
    backgroundColor: '#f5f5f5',
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
  },
  cardWithTopRight: {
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
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
    color: '#000000',
  },
  cardTitleWithTopRightChips: {
    paddingRight: 4,
    maxWidth: '88%',
  },
  cardAssociation: {
    fontSize: 15,
    fontWeight: '600',
    color: '#333333',
    marginBottom: 4,
  },
  cardText: {
    fontSize: 15,
    color: '#555555',
  },
  assoSpotsRow: {
    backgroundColor: '#EEF2FF',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  assoSpotsText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#6366F1',
  },
  assoSpotsTextFull: {
    color: '#EF4444',
  },
  assoSpotsSub: {
    fontSize: 13,
    color: '#666666',
  },
  emptyPreview: {
    backgroundColor: '#f5f5f5',
    borderRadius: 14,
    padding: 20,
    marginBottom: 14,
  },
  emptyPreviewText: {
    color: '#999999',
    fontSize: 15,
    textAlign: 'center',
  },
  cardKm: {
    fontSize: 14,
    color: '#6366F1',
    fontWeight: '600',
    marginTop: 6,
  },
  featuredMoreButton: {
    paddingVertical: 12,
    paddingHorizontal: 4,
    alignItems: 'center',
    marginBottom: 4,
  },
  featuredMoreText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#6366F1',
  },
});
