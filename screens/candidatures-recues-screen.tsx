import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fetchWalkingKmByCandidatureId } from '@/lib/association-candidatures-distance';
import { accountShowsWalkingKm } from '@/lib/address-scope';
import { missionStartTimestamp } from '@/lib/mission-date';
import { computeVolunteerPresenceRollup } from '@/lib/volunteer-presence-rate';
import { useAppStore } from '@/store/app-store';
import type { CandidatureWithMission } from '@/types';

export type CandidaturesRecuesVariant = 'tab' | 'stack';

type Props = {
  variant?: CandidaturesRecuesVariant;
};

export function CandidaturesRecuesScreen({ variant = 'tab' }: Props) {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useContext(BottomTabBarHeightContext) ?? 0;
  const { missionId: missionIdRaw } = useLocalSearchParams<{
    missionId?: string | string[];
  }>();
  const missionIdFilter = Array.isArray(missionIdRaw)
    ? missionIdRaw[0]
    : missionIdRaw;

  const candidatures = useAppStore((s) => s.candidatures);
  const missions = useAppStore((s) => s.missions);
  const currentUser = useAppStore((s) => s.currentUser);
  const updateStatus = useAppStore((s) => s.updateCandidatureStatus);
  const fetchCandidatures = useAppStore((s) => s.fetchCandidatures);

  const pendingApplications = useMemo(() => {
    if (!currentUser) return [];
    const userMissionIds = missions
      .filter(
        (m) => m.associationId === currentUser.id && !m.deletedAt
      )
      .map((m) => m.id);

    let list = candidatures
      .filter(
        (c) =>
          userMissionIds.includes(c.missionId) && c.status === 'en_attente'
      )
      .map((c) => {
        const mission = missions.find((m) => m.id === c.missionId);
        return mission ? { ...c, mission } : null;
      })
      .filter((c): c is CandidatureWithMission => c !== null);

    if (missionIdFilter) {
      list = list.filter((c) => c.missionId === missionIdFilter);
    }

    return list;
  }, [candidatures, missions, currentUser, missionIdFilter]);

  /** Taux de présence historique (missions pointées par l’asso), par bénévole. */
  const presenceByVolunteerId = useMemo(() => {
    const map = new Map<
      string,
      { label: string; hasHistory: boolean }
    >();
    const seen = new Set<string>();
    for (const c of pendingApplications) {
      if (!c.volunteerId || seen.has(c.volunteerId)) continue;
      seen.add(c.volunteerId);
      const r = computeVolunteerPresenceRollup(
        c.volunteerId,
        candidatures,
        missions
      );
      if (r.ratePercent != null && r.counted > 0) {
        map.set(c.volunteerId, {
          hasHistory: true,
          label: `${r.ratePercent} % (${r.present}/${r.counted})`,
        });
      } else {
        map.set(c.volunteerId, {
          hasHistory: false,
          label: '',
        });
      }
    }
    return map;
  }, [pendingApplications, candidatures, missions]);

  const showWalkingKm = accountShowsWalkingKm(currentUser);

  const [kmByCandidatureId, setKmByCandidatureId] = useState<
    Map<string, number | null>
  >(() => new Map());
  const [distancesLoading, setDistancesLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!showWalkingKm || pendingApplications.length === 0) {
      setKmByCandidatureId(new Map());
      setDistancesLoading(false);
      return;
    }
    setDistancesLoading(true);
    void fetchWalkingKmByCandidatureId(pendingApplications)
      .then((map) => {
        if (!cancelled) setKmByCandidatureId(map);
      })
      .finally(() => {
        if (!cancelled) setDistancesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pendingApplications, showWalkingKm]);

  const displayedApplications = useMemo(() => {
    const list = [...pendingApplications];
    const sortByDistanceReady =
      showWalkingKm &&
      !distancesLoading &&
      kmByCandidatureId.size >= pendingApplications.length;
    list.sort((a, b) => {
      const startA = missionStartTimestamp(a.mission);
      const startB = missionStartTimestamp(b.mission);
      if (startA !== startB) {
        if (startA === 0) return 1;
        if (startB === 0) return -1;
        return startA - startB;
      }
      const ka = kmByCandidatureId.get(a.id);
      const kb = kmByCandidatureId.get(b.id);
      const timeCmp =
        a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
      if (!sortByDistanceReady) return timeCmp;
      if (ka == null && kb == null) return timeCmp;
      if (ka == null) return 1;
      if (kb == null) return -1;
      if (ka !== kb) return ka - kb;
      return timeCmp;
    });
    return list;
  }, [
    pendingApplications,
    kmByCandidatureId,
    distancesLoading,
    showWalkingKm,
  ]);

  const awaitingDistances =
    showWalkingKm &&
    pendingApplications.length > 0 &&
    (distancesLoading || kmByCandidatureId.size < pendingApplications.length);

  const filterMissionTitle = useMemo(() => {
    if (!missionIdFilter) return null;
    return missions.find((m) => m.id === missionIdFilter)?.title ?? null;
  }, [missions, missionIdFilter]);

  const [processingId, setProcessingId] = useState<string | null>(null);

  const onRefresh = useCallback(async () => {
    await fetchCandidatures();
  }, [fetchCandidatures]);

  const handleAccept = (candidatureId: string, volunteerName: string) => {
    Alert.alert(
      'Confirmer',
      `Accepter la candidature de ${volunteerName} ?`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Accepter',
          onPress: async () => {
            setProcessingId(candidatureId);
            await updateStatus(candidatureId, 'acceptee');
            setProcessingId(null);
          },
        },
      ]
    );
  };

  const handleReject = (candidatureId: string, volunteerName: string) => {
    Alert.alert(
      'Confirmer',
      `Refuser la candidature de ${volunteerName} ?`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Refuser',
          style: 'destructive',
          onPress: async () => {
            setProcessingId(candidatureId);
            await updateStatus(candidatureId, 'refusee');
            setProcessingId(null);
          },
        },
      ]
    );
  };

  const isStack = variant === 'stack';
  const contentPaddingTop = isStack ? 8 : insets.top + 36;
  const contentPaddingBottom = isStack
    ? 24 + Math.max(insets.bottom, 12)
    : 24 + tabBarHeight;

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
        {
          paddingTop: contentPaddingTop,
          paddingBottom: contentPaddingBottom,
        },
      ]}
      refreshControl={
        <RefreshControl refreshing={false} onRefresh={onRefresh} />
      }
    >
      {!isStack ? (
        <Text style={styles.title}>Candidatures reçues</Text>
      ) : null}
      <Text style={styles.subtitle}>
        {missionIdFilter
          ? filterMissionTitle
            ? `Demandes en attente pour : ${filterMissionTitle}`
            : 'Demandes en attente pour cette mission.'
          : 'Accepte ou refuse les bénévoles qui ont postulé à tes missions.'}
      </Text>

      {missionIdFilter ? (
        <TouchableOpacity
          style={styles.clearFilterBtn}
          onPress={() => router.replace('/candidatures-recues')}
          activeOpacity={0.7}
        >
          <Text style={styles.clearFilterText}>Voir toutes les candidatures</Text>
        </TouchableOpacity>
      ) : null}

      {pendingApplications.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            {missionIdFilter
              ? 'Aucune demande en attente pour cette mission.'
              : 'Aucune candidature en attente pour le moment.'}
          </Text>
        </View>
      ) : (
        displayedApplications.map((item) => {
          const isProcessing = processingId === item.id;
          const walkKm = kmByCandidatureId.get(item.id);
          const presence = item.volunteerId
            ? presenceByVolunteerId.get(item.volunteerId)
            : undefined;

          return (
            <View key={item.id} style={styles.card}>
              <Text style={styles.volunteerName}>
                {item.volunteerName}
              </Text>
              {item.volunteerId && presence ? (
                <Text
                  style={
                    presence.hasHistory
                      ? styles.presenceHint
                      : styles.presenceHintMuted
                  }
                >
                  {presence.hasHistory
                    ? `Taux de présence : ${presence.label}`
                    : 'Taux de présence : pas encore d’historique (missions non pointées ou aucune mission passée).'}
                </Text>
              ) : null}

              {!!item.volunteerMessage?.trim() && (
                <View style={styles.volunteerMessageBox}>
                  <Text style={styles.volunteerMessageLabel}>
                    Message du bénévole
                  </Text>
                  <Text style={styles.volunteerMessageText}>
                    {item.volunteerMessage}
                  </Text>
                </View>
              )}

              <Text style={styles.missionTitle}>
                {item.mission.title}
              </Text>
              {showWalkingKm ? (
                <Text style={styles.cardText}>
                  {awaitingDistances
                    ? 'Distance : …'
                    : walkKm == null
                      ? 'Distance : —'
                      : `Distance : ${Math.round(walkKm)} km`}
                </Text>
              ) : null}
              <Text style={styles.cardText}>
                Date : {item.mission.date}
              </Text>
              <Text style={styles.cardText}>
                Horaire : {item.mission.startTime} - {item.mission.endTime}
              </Text>

              <View style={styles.buttonsRow}>
                {isProcessing ? (
                  <ActivityIndicator
                    style={styles.processingIndicator}
                    color="#000000"
                  />
                ) : (
                  <>
                    <TouchableOpacity
                      style={styles.acceptButton}
                      onPress={() =>
                        handleAccept(item.id, item.volunteerName)
                      }
                    >
                      <Text style={styles.acceptButtonText}>
                        Accepter
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.rejectButton}
                      onPress={() =>
                        handleReject(item.id, item.volunteerName)
                      }
                    >
                      <Text style={styles.rejectButtonText}>
                        Refuser
                      </Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 20,
    backgroundColor: '#ffffff',
    flexGrow: 1,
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
    marginBottom: 12,
    lineHeight: 22,
  },
  clearFilterBtn: {
    alignSelf: 'flex-start',
    marginBottom: 18,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  clearFilterText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#6366F1',
    textDecorationLine: 'underline',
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
  },
  card: {
    backgroundColor: '#f5f5f5',
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
  },
  volunteerName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 6,
  },
  presenceHint: {
    fontSize: 14,
    fontWeight: '600',
    color: '#166534',
    marginBottom: 8,
    lineHeight: 20,
  },
  presenceHintMuted: {
    fontSize: 13,
    color: '#64748B',
    marginBottom: 8,
    lineHeight: 19,
  },
  volunteerMessageBox: {
    backgroundColor: '#EEF2FF',
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  volunteerMessageLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4338CA',
    marginBottom: 6,
    textTransform: 'uppercase',
  },
  volunteerMessageText: {
    fontSize: 15,
    color: '#1E1B4B',
    lineHeight: 22,
  },
  missionTitle: {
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
  buttonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  processingIndicator: {
    flex: 1,
    paddingVertical: 12,
  },
  acceptButton: {
    flex: 1,
    backgroundColor: '#000000',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  acceptButtonText: {
    color: '#ffffff',
    fontWeight: '600',
  },
  rejectButton: {
    flex: 1,
    backgroundColor: '#e3e3e3',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  rejectButtonText: {
    color: '#000000',
    fontWeight: '600',
  },
});
