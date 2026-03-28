import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useHeaderHeight } from '@react-navigation/elements';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  isCandidatureNegativeStatusStillVisibleToVolunteer,
  isMissionPast,
  missionStartTimestamp,
} from '@/lib/mission-date';
import { useAppStore } from '@/store/app-store';
import type { CandidatureWithMission } from '@/types';

type Tab = 'pending' | 'refused';

export default function MesDemandesScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const headerHeight = useHeaderHeight();

  const candidatures = useAppStore((s) => s.candidatures);
  const missions = useAppStore((s) => s.missions);
  const currentUser = useAppStore((s) => s.currentUser);
  const fetchCandidatures = useAppStore((s) => s.fetchCandidatures);
  const deleteCandidature = useAppStore((s) => s.deleteCandidature);

  const [activeTab, setActiveTab] = useState<Tab>('pending');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [seenRefusedIds, setSeenRefusedIds] = useState<string[]>([]);
  /** Recalcule le filtre « en attente » (ex. mission devenue terminée). */
  const [pendingListTick, setPendingListTick] = useState(0);

  const storageKey = currentUser
    ? `kheir_seen_refused_${currentUser.id}`
    : null;

  useEffect(() => {
    if (!storageKey) return;
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(storageKey);
        if (!cancelled && raw) {
          const parsed = JSON.parse(raw) as string[];
          if (Array.isArray(parsed)) setSeenRefusedIds(parsed);
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [storageKey]);

  useFocusEffect(
    useCallback(() => {
      setPendingListTick((n) => n + 1);
    }, [])
  );

  useEffect(() => {
    const id = setInterval(() => setPendingListTick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  const persistSeen = useCallback(
    async (ids: string[]) => {
      if (!storageKey) return;
      setSeenRefusedIds(ids);
      try {
        await AsyncStorage.setItem(storageKey, JSON.stringify(ids));
      } catch {
        /* ignore */
      }
    },
    [storageKey]
  );

  const allMyRequests = useMemo(() => {
    if (!currentUser) return [];
    return candidatures
      .filter((c) => c.volunteerId === currentUser.id)
      .map((c) => {
        const mission = missions.find((m) => m.id === c.missionId);
        return mission ? { ...c, mission } : null;
      })
      .filter((c): c is CandidatureWithMission => c !== null);
  }, [candidatures, missions, currentUser]);

  const pendingRequests = useMemo(() => {
    const list = allMyRequests.filter(
      (r) =>
        r.status === 'en_attente' && !isMissionPast(r.mission)
    );
    list.sort((a, b) => {
      const sa = missionStartTimestamp(a.mission);
      const sb = missionStartTimestamp(b.mission);
      if (sa !== sb) {
        if (sa === 0) return 1;
        if (sb === 0) return -1;
        return sa - sb;
      }
      return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
    });
    return list;
  }, [allMyRequests, pendingListTick]);
  const refusedRequests = useMemo(() => {
    const now = Date.now();
    const list = allMyRequests.filter(
      (r) =>
        r.status === 'refusee' &&
        isCandidatureNegativeStatusStillVisibleToVolunteer(
          r.mission,
          r.statusChangedAt,
          now
        )
    );
    list.sort((a, b) =>
      b.statusChangedAt.localeCompare(a.statusChangedAt)
    );
    return list;
  }, [allMyRequests, pendingListTick]);

  const unseenRefused = useMemo(
    () => refusedRequests.filter((r) => !seenRefusedIds.includes(r.id)),
    [refusedRequests, seenRefusedIds]
  );

  const markRefusedTabSeen = useCallback(() => {
    if (refusedRequests.length === 0) return;
    const merged = [
      ...new Set([
        ...seenRefusedIds,
        ...refusedRequests.map((r) => r.id),
      ]),
    ];
    void persistSeen(merged);
  }, [refusedRequests, seenRefusedIds, persistSeen]);

  const onRefresh = useCallback(async () => {
    await fetchCandidatures();
  }, [fetchCandidatures]);

  const handleCancel = (candidatureId: string, missionTitle: string) => {
    Alert.alert(
      'Annuler la demande',
      `Annuler ta demande pour "${missionTitle}" ?`,
      [
        { text: 'Non', style: 'cancel' },
        {
          text: 'Oui, annuler',
          style: 'destructive',
          onPress: async () => {
            setProcessingId(candidatureId);
            await deleteCandidature(candidatureId);
            setProcessingId(null);
          },
        },
      ]
    );
  };

  const displayed = activeTab === 'pending' ? pendingRequests : refusedRequests;

  return (
    <KeyboardAvoidingView
      style={styles.kav}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={headerHeight}
    >
    <ScrollView
      contentContainerStyle={[
        styles.container,
        {
          paddingTop: insets.top + 36,
          paddingBottom: 32 + tabBarHeight,
        },
      ]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={
        <RefreshControl refreshing={false} onRefresh={onRefresh} />
      }
    >
      <Text style={styles.title}>Mes demandes</Text>
      <Text style={styles.subtitle}>
        Candidatures en attente et refusées.
      </Text>

      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'pending' && styles.tabActive]}
          onPress={() => setActiveTab('pending')}
        >
          <Text
            style={[
              styles.tabText,
              activeTab === 'pending' && styles.tabTextActive,
            ]}
          >
            En attente
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'refused' && styles.tabActive]}
          onPress={() => {
            markRefusedTabSeen();
            setActiveTab('refused');
          }}
        >
          <Text
            style={[
              styles.tabText,
              activeTab === 'refused' && styles.tabTextActive,
            ]}
          >
            Refusées
          </Text>
          {unseenRefused.length > 0 && activeTab !== 'refused' && (
            <View style={styles.tabBadge} />
          )}
        </TouchableOpacity>
      </View>

      {displayed.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            {activeTab === 'pending'
              ? 'Aucune demande en attente pour le moment.'
              : 'Aucune demande refusée.'}
          </Text>
        </View>
      ) : (
        displayed.map((item) => (
          <View key={item.id} style={styles.card}>
            {activeTab === 'pending' ? (
              <>
                <TouchableOpacity
                  style={styles.missionPressable}
                  activeOpacity={0.7}
                  onPress={() =>
                    router.push({
                      pathname: '/mission-detail',
                      params: { id: item.mission.id, backTitle: 'Demandes' },
                    })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`Ouvrir la fiche mission ${item.mission.title}`}
                >
                  <View style={styles.cardHeader}>
                    <Text style={styles.cardTitle}>{item.mission.title}</Text>
                    <View
                      style={[
                        styles.badge,
                        { backgroundColor: '#FEF3C7' },
                      ]}
                    >
                      <Text style={[styles.badgeText, { color: '#92400E' }]}>
                        En attente
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.cardAssociation}>
                    {item.mission.associationName}
                  </Text>
                  <Text style={styles.cardText}>
                    Ville : {item.mission.city}
                  </Text>
                  <Text style={styles.cardText}>
                    Date : {item.mission.date}
                  </Text>
                  <Text style={styles.cardText}>
                    Horaire : {item.mission.startTime} - {item.mission.endTime}
                  </Text>
                  {!!item.volunteerMessage?.trim() && (
                    <View style={styles.volunteerMsgPreview}>
                      <Text style={styles.volunteerMsgLabel}>Ton message</Text>
                      <Text style={styles.volunteerMsgText}>
                        {item.volunteerMessage}
                      </Text>
                    </View>
                  )}
                  <Text style={styles.openDetailHint}>
                    Voir la fiche mission ›
                  </Text>
                </TouchableOpacity>

                {processingId === item.id ? (
                  <ActivityIndicator
                    style={styles.actionLoader}
                    color="#EF4444"
                  />
                ) : (
                  <TouchableOpacity
                    style={styles.cancelButton}
                    onPress={() =>
                      handleCancel(item.id, item.mission.title)
                    }
                  >
                    <Text style={styles.cancelButtonText}>
                      Retirer ma demande
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            ) : (
              <>
                <View
                  style={styles.missionPressable}
                  accessibilityRole="text"
                  accessibilityLabel={`Mission refusée : ${item.mission.title}`}
                >
                  <View style={styles.cardHeader}>
                    <Text style={styles.cardTitle}>{item.mission.title}</Text>
                    <View
                      style={[
                        styles.badge,
                        { backgroundColor: '#FEE2E2' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          { color: '#991B1B' },
                        ]}
                      >
                        Refusée
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.cardAssociation}>
                    {item.mission.associationName}
                  </Text>
                  <Text style={styles.cardText}>
                    Ville : {item.mission.city}
                  </Text>
                  <Text style={styles.cardText}>
                    Date : {item.mission.date}
                  </Text>
                  <Text style={styles.cardText}>
                    Horaire : {item.mission.startTime} - {item.mission.endTime}
                  </Text>
                  {!!item.volunteerMessage?.trim() && (
                    <View style={styles.volunteerMsgPreview}>
                      <Text style={styles.volunteerMsgLabel}>Ton message</Text>
                      <Text style={styles.volunteerMsgText}>
                        {item.volunteerMessage}
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={styles.refusedNoReapplyHint}>
                  L&apos;association a refusé ta candidature. Tu ne peux plus
                  consulter cette annonce ni renouveler ta demande.
                </Text>
              </>
            )}
          </View>
        ))
      )}
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  kav: {
    flex: 1,
  },
  container: {
    padding: 20,
    backgroundColor: '#ffffff',
    flexGrow: 1,
    paddingBottom: 32,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: '#555555',
    marginBottom: 16,
    lineHeight: 22,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 20,
  },
  tab: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#f0f0f0',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  tabActive: {
    backgroundColor: '#000000',
  },
  tabText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333333',
  },
  tabTextActive: {
    color: '#ffffff',
  },
  tabBadge: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EF4444',
  },
  emptyBox: {
    backgroundColor: '#f5f5f5',
    borderRadius: 16,
    padding: 24,
  },
  emptyText: {
    color: '#444444',
    fontSize: 16,
    textAlign: 'center',
    lineHeight: 24,
  },
  card: {
    backgroundColor: '#f5f5f5',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
  },
  missionPressable: {
    marginHorizontal: -4,
    marginTop: -4,
    padding: 4,
    borderRadius: 12,
  },
  openDetailHint: {
    fontSize: 14,
    fontWeight: '600',
    color: '#000000',
    marginTop: 10,
  },
  volunteerMsgPreview: {
    marginTop: 10,
    padding: 10,
    backgroundColor: '#EEF2FF',
    borderRadius: 10,
  },
  volunteerMsgLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4338CA',
    marginBottom: 4,
  },
  volunteerMsgText: {
    fontSize: 14,
    color: '#1E1B4B',
    lineHeight: 20,
  },
  refusedNoReapplyHint: {
    marginTop: 12,
    fontSize: 14,
    color: '#666666',
    lineHeight: 20,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
    gap: 8,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#000000',
    flex: 1,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  cardAssociation: {
    fontSize: 15,
    fontWeight: '600',
    color: '#333333',
    marginBottom: 8,
  },
  cardText: {
    fontSize: 15,
    color: '#555555',
    marginBottom: 4,
  },
  actionLoader: {
    marginTop: 12,
    paddingVertical: 10,
  },
  cancelButton: {
    marginTop: 12,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  cancelButtonText: {
    color: '#EF4444',
    fontWeight: '600',
    fontSize: 14,
  },
});
