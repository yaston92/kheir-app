import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useHeaderHeight } from '@react-navigation/elements';
import { router, useFocusEffect } from 'expo-router';
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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

import { WithdrawParticipationModal } from '@/components/WithdrawParticipationModal';
import {
  getAckAccepteeIds,
  getAckAnnonceRetireeIds,
  getAckRetireeIds,
  mergeAckAccepteeIds,
  mergeAckAnnonceRetireeIds,
  mergeAckRetireeIds,
} from '@/lib/badges';
import {
  isCandidatureNegativeStatusStillVisibleToVolunteer,
  isMissionPast,
  isMissionStartPassed,
  missionStartTimestamp,
} from '@/lib/mission-date';
import {
  volunteerPastParticipleRetire,
  volunteerPastParticipleRetirePlural,
} from '@/lib/mission-gender';
import { useAppStore } from '@/store/app-store';
import type { CandidatureWithMission } from '@/types';

type Tab =
  | 'confirmed'
  | 'finished'
  | 'removed_volunteer'
  | 'annonce_retiree';

export default function MesEngagementsScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const headerHeight = useHeaderHeight();

  const candidatures = useAppStore((s) => s.candidatures);
  const missions = useAppStore((s) => s.missions);
  const currentUser = useAppStore((s) => s.currentUser);
  const fetchCandidatures = useAppStore((s) => s.fetchCandidatures);
  const deleteCandidature = useAppStore((s) => s.deleteCandidature);
  const sendMessage = useAppStore((s) => s.sendMessage);

  const [activeTab, setActiveTab] = useState<Tab>('confirmed');
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [withdrawTarget, setWithdrawTarget] = useState<{
    candidatureId: string;
    missionId: string;
    missionTitle: string;
  } | null>(null);
  const [ackAcceptee, setAckAcceptee] = useState<string[]>([]);
  const [ackRetiree, setAckRetiree] = useState<string[]>([]);
  const [ackAnnonce, setAckAnnonce] = useState<string[]>([]);
  /** Recalcule les onglets retrait / annonce supprimée quand la fenêtre 48h dépasse. */
  const [engagementListTick, setEngagementListTick] = useState(0);

  const touchEngagementsAck = useAppStore((s) => s.touchEngagementsAck);

  const engagementsAcceptees = useMemo(() => {
    if (!currentUser) return [];
    return candidatures
      .filter(
        (c) =>
          c.volunteerId === currentUser.id && c.status === 'acceptee'
      )
      .map((c) => {
        const mission = missions.find((m) => m.id === c.missionId);
        return mission ? { ...c, mission } : null;
      })
      .filter((c): c is CandidatureWithMission => c !== null);
  }, [candidatures, missions, currentUser]);

  const engagementsConfirmes = useMemo(
    () =>
      engagementsAcceptees
        .filter((e) => !isMissionPast(e.mission))
        .sort(
          (a, b) =>
            missionStartTimestamp(a.mission) - missionStartTimestamp(b.mission)
        ),
    [engagementsAcceptees]
  );

  const engagementsTermines = useMemo(
    () =>
      engagementsAcceptees
        .filter((e) => isMissionPast(e.mission))
        .sort(
          (a, b) =>
            missionStartTimestamp(b.mission) - missionStartTimestamp(a.mission)
        ),
    [engagementsAcceptees]
  );

  const engagementsRetiresParAsso = useMemo(() => {
    if (!currentUser) return [];
    const now = Date.now();
    return candidatures
      .filter(
        (c) =>
          c.volunteerId === currentUser.id &&
          c.status === 'retiree_par_association'
      )
      .map((c) => {
        const mission = missions.find((m) => m.id === c.missionId);
        return mission ? { ...c, mission } : null;
      })
      .filter((c): c is CandidatureWithMission => c !== null)
      .filter((c) =>
        isCandidatureNegativeStatusStillVisibleToVolunteer(
          c.mission,
          c.statusChangedAt,
          now
        )
      )
      .sort((a, b) => b.mission.isoDate.localeCompare(a.mission.isoDate));
  }, [candidatures, missions, currentUser, engagementListTick]);

  const engagementsAnnonceRetiree = useMemo(() => {
    if (!currentUser) return [];
    const now = Date.now();
    return candidatures
      .filter(
        (c) =>
          c.volunteerId === currentUser.id &&
          c.status === 'annonce_retiree_par_association'
      )
      .map((c) => {
        const mission = missions.find((m) => m.id === c.missionId);
        return mission ? { ...c, mission } : null;
      })
      .filter((c): c is CandidatureWithMission => c !== null)
      .filter((c) =>
        isCandidatureNegativeStatusStillVisibleToVolunteer(
          c.mission,
          c.statusChangedAt,
          now
        )
      )
      .sort((a, b) => b.mission.isoDate.localeCompare(a.mission.isoDate));
  }, [candidatures, missions, currentUser, engagementListTick]);

  const onRefresh = useCallback(async () => {
    await fetchCandidatures();
  }, [fetchCandidatures]);

  useEffect(() => {
    const id = setInterval(
      () => setEngagementListTick((n) => n + 1),
      60_000
    );
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    void Promise.all([
      getAckAccepteeIds(currentUser.id),
      getAckRetireeIds(currentUser.id),
      getAckAnnonceRetireeIds(currentUser.id),
    ]).then(([a, r, an]) => {
      if (!cancelled) {
        setAckAcceptee(a);
        setAckRetiree(r);
        setAckAnnonce(an);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, candidatures]);

  const unseenConfirmes = useMemo(
    () =>
      engagementsConfirmes.filter((e) => !ackAcceptee.includes(e.id)),
    [engagementsConfirmes, ackAcceptee]
  );
  const unseenRetires = useMemo(
    () =>
      engagementsRetiresParAsso.filter((e) => !ackRetiree.includes(e.id)),
    [engagementsRetiresParAsso, ackRetiree]
  );
  const unseenAnnonce = useMemo(
    () =>
      engagementsAnnonceRetiree.filter((e) => !ackAnnonce.includes(e.id)),
    [engagementsAnnonceRetiree, ackAnnonce]
  );

  /** Évite de mettre les listes dérivées dans useFocusEffect : elles changent après chaque tick → callback recréé → boucle « Maximum update depth » tant que l’onglet est focalisé. */
  const engagementsConfirmesRef = useRef(engagementsConfirmes);
  const engagementsRetiresParAssoRef = useRef(engagementsRetiresParAsso);
  const engagementsAnnonceRetireeRef = useRef(engagementsAnnonceRetiree);
  engagementsConfirmesRef.current = engagementsConfirmes;
  engagementsRetiresParAssoRef.current = engagementsRetiresParAsso;
  engagementsAnnonceRetireeRef.current = engagementsAnnonceRetiree;

  useFocusEffect(
    useCallback(() => {
      setEngagementListTick((n) => n + 1);
    }, [])
  );

  useFocusEffect(
    useCallback(() => {
      if (!currentUser) return;
      const run = async () => {
        if (activeTab === 'confirmed') {
          const ids = engagementsConfirmesRef.current.map((e) => e.id);
          if (ids.length) {
            await mergeAckAccepteeIds(currentUser.id, ids);
          }
        } else if (activeTab === 'removed_volunteer') {
          const ids = engagementsRetiresParAssoRef.current.map((e) => e.id);
          if (ids.length) {
            await mergeAckRetireeIds(currentUser.id, ids);
          }
        } else if (activeTab === 'annonce_retiree') {
          const ids = engagementsAnnonceRetireeRef.current.map((e) => e.id);
          if (ids.length) {
            await mergeAckAnnonceRetireeIds(currentUser.id, ids);
          }
        }
        const [a, r, an] = await Promise.all([
          getAckAccepteeIds(currentUser.id),
          getAckRetireeIds(currentUser.id),
          getAckAnnonceRetireeIds(currentUser.id),
        ]);
        setAckAcceptee(a);
        setAckRetiree(r);
        setAckAnnonce(an);
        touchEngagementsAck();
      };
      void run();
    }, [currentUser?.id, activeTab, touchEngagementsAck])
  );

  const openWithdrawModal = (
    candidatureId: string,
    missionId: string,
    missionTitle: string
  ) => {
    setWithdrawTarget({ candidatureId, missionId, missionTitle });
  };

  const confirmWithdraw = async (optionalMessage: string) => {
    const t = withdrawTarget;
    if (!t) return;
    const m = missions.find((x) => x.id === t.missionId);
    if (m && isMissionStartPassed(m)) {
      setWithdrawTarget(null);
      Alert.alert(
        'Action impossible',
        'La mission a déjà commencé ou est terminée : tu ne peux plus annuler ta participation depuis l\u2019app. Contacte l\u2019association via la messagerie si besoin.'
      );
      return;
    }
    setCancellingId(t.candidatureId);
    try {
      if (optionalMessage) {
        const content = `Annulation de participation : ${optionalMessage}`;
        const sent = await sendMessage(t.missionId, content);
        if (!sent.success) {
          Alert.alert(
            'Attention',
            'Ta participation sera annulée mais le message n\u2019a pas pu être envoyé à l\u2019association.'
          );
        }
      }
      const deleted = await deleteCandidature(t.candidatureId);
      if (!deleted) {
        Alert.alert('Erreur', 'Impossible d\u2019annuler ta participation.');
      }
    } finally {
      setCancellingId(null);
      setWithdrawTarget(null);
    }
  };

  const displayed = useMemo(() => {
    if (activeTab === 'confirmed') return engagementsConfirmes;
    if (activeTab === 'finished') return engagementsTermines;
    if (activeTab === 'removed_volunteer') return engagementsRetiresParAsso;
    return engagementsAnnonceRetiree;
  }, [
    activeTab,
    engagementsConfirmes,
    engagementsTermines,
    engagementsRetiresParAsso,
    engagementsAnnonceRetiree,
  ]);

  const retirePp = volunteerPastParticipleRetire(currentUser?.gender);
  const retirePpPlural = volunteerPastParticipleRetirePlural(
    currentUser?.gender
  );
  const retireLabel =
    retirePp.charAt(0).toUpperCase() + retirePp.slice(1);
  const retireLabelPlural =
    retirePpPlural.charAt(0).toUpperCase() + retirePpPlural.slice(1);

  const emptyMessage = useMemo(() => {
    if (activeTab === 'confirmed') {
      return "Pas d’engagements confirmés à venir pour le moment.\nIls s’affichent ici lorsque tu participes à des missions futures.";
    }
    if (activeTab === 'finished') {
      return "Pas de missions terminées pour l’instant.\nAprès leurs dates de fin, tes engagements passés s’affichent ici.";
    }
    if (activeTab === 'removed_volunteer') {
      return `Tu n’as pas encore été ${retirePp} de missions par une association.`;
    }
    return "Pas de missions dont les annonces ont été supprimées par une association.";
  }, [activeTab, retirePp]);

  return (
    <Fragment>
      <WithdrawParticipationModal
        visible={withdrawTarget !== null}
        missionTitle={withdrawTarget?.missionTitle ?? ''}
        onClose={() => {
          if (!cancellingId) setWithdrawTarget(null);
        }}
        onConfirm={confirmWithdraw}
        loading={cancellingId !== null}
      />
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
      <Text style={styles.title}>Mes engagements</Text>
      <Text style={styles.subtitle}>
        Où en sont tes missions une fois ta candidature acceptée.
      </Text>

      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[
            styles.tab,
            activeTab === 'confirmed' && styles.tabActive,
          ]}
          onPress={() => setActiveTab('confirmed')}
        >
          <View style={styles.tabLabelRow}>
            <Text
              style={[
                styles.tabText,
                activeTab === 'confirmed' && styles.tabTextActive,
              ]}
              numberOfLines={2}
            >
              Confirmés
            </Text>
            {unseenConfirmes.length > 0 && activeTab !== 'confirmed' ? (
              <View style={styles.tabBadge} />
            ) : null}
          </View>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.tab,
            activeTab === 'finished' && styles.tabActive,
          ]}
          onPress={() => setActiveTab('finished')}
        >
          <Text
            style={[
              styles.tabText,
              activeTab === 'finished' && styles.tabTextActive,
            ]}
            numberOfLines={2}
          >
            Terminées
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.tab,
            activeTab === 'removed_volunteer' && styles.tabActive,
          ]}
          onPress={() => setActiveTab('removed_volunteer')}
        >
          <View style={styles.tabLabelRow}>
            <Text
              style={[
                styles.tabText,
                activeTab === 'removed_volunteer' && styles.tabTextActive,
              ]}
              numberOfLines={2}
            >
              {retireLabelPlural}
            </Text>
            {unseenRetires.length > 0 && activeTab !== 'removed_volunteer' ? (
              <View style={styles.tabBadge} />
            ) : null}
          </View>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.tab,
            activeTab === 'annonce_retiree' && styles.tabActive,
          ]}
          onPress={() => setActiveTab('annonce_retiree')}
        >
          <View style={styles.tabLabelRow}>
            <Text
              style={[
                styles.tabText,
                activeTab === 'annonce_retiree' && styles.tabTextActive,
              ]}
              numberOfLines={2}
            >
              Missions supprimées
            </Text>
            {unseenAnnonce.length > 0 && activeTab !== 'annonce_retiree' ? (
              <View style={styles.tabBadge} />
            ) : null}
          </View>
        </TouchableOpacity>
      </View>

      {displayed.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>{emptyMessage}</Text>
        </View>
      ) : (
        displayed.map((item) => (
          <View
            key={item.id}
            style={[
              styles.card,
              (activeTab === 'removed_volunteer' ||
                activeTab === 'annonce_retiree') &&
                styles.cardRemoved,
            ]}
          >
            <View style={styles.cardHeader}>
              {activeTab === 'removed_volunteer' ? (
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{item.mission.title}</Text>
                </View>
              ) : (
                <TouchableOpacity
                  style={{ flex: 1 }}
                  onPress={() =>
                    router.push({
                      pathname: '/mission-detail',
                      params: { id: item.missionId, backTitle: 'Engagements' },
                    })
                  }
                >
                  <Text style={styles.cardTitle}>{item.mission.title}</Text>
                </TouchableOpacity>
              )}
              <View
                style={[
                  styles.badge,
                  (activeTab === 'removed_volunteer' ||
                    activeTab === 'annonce_retiree') &&
                    styles.badgeRemoved,
                  activeTab === 'finished' && styles.badgeFinished,
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    (activeTab === 'removed_volunteer' ||
                      activeTab === 'annonce_retiree') &&
                      styles.badgeTextRemoved,
                    activeTab === 'finished' && styles.badgeTextFinished,
                  ]}
                >
                  {activeTab === 'confirmed'
                    ? 'Confirmé'
                    : activeTab === 'finished'
                      ? 'Terminée'
                      : activeTab === 'removed_volunteer'
                        ? retireLabel
                        : 'Mission supprimée'}
                </Text>
              </View>
            </View>

            {activeTab === 'removed_volunteer' && (
              <Text style={styles.removedNotice}>
                Tu as été {retirePp} de cette mission par l&apos;association : tu
                n&apos;y participes plus. Tu ne peux pas envoyer une nouvelle
                candidature pour cette mission.
              </Text>
            )}
            {activeTab === 'annonce_retiree' && (
              <Text style={styles.annonceRetireeNotice}>
                Annonce supprimée par l&apos;association : cette mission
                n&apos;est plus publiée.
              </Text>
            )}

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

            {activeTab === 'finished' &&
            (item.attendanceOutcome === 'present' ||
              item.attendanceOutcome === 'absent') ? (
              <Text style={styles.presenceOutcomeText}>
                {item.attendanceOutcome === 'present'
                  ? 'Pointage : l\u2019association indique que tu étais présent.'
                  : 'Pointage : l\u2019association indique que tu étais absent.'}
              </Text>
            ) : null}

            {activeTab === 'confirmed' ? (
              <>
                <TouchableOpacity
                  style={styles.chatButton}
                  onPress={() =>
                    router.push({
                      pathname: '/mission-chat',
                      params: {
                        missionId: item.missionId,
                        missionTitle: item.mission.title,
                        backTitle: 'Engagements',
                      },
                    })
                  }
                >
                  <Text style={styles.chatButtonText}>Messagerie</Text>
                </TouchableOpacity>

                {cancellingId === item.id ? (
                  <ActivityIndicator
                    style={styles.cancelLoader}
                    color="#EF4444"
                  />
                ) : !isMissionStartPassed(item.mission) ? (
                  <TouchableOpacity
                    style={styles.cancelButton}
                    onPress={() =>
                      openWithdrawModal(
                        item.id,
                        item.missionId,
                        item.mission.title
                      )
                    }
                  >
                    <Text style={styles.cancelButtonText}>
                      Annuler ma participation
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </>
            ) : activeTab === 'finished' ? (
              <TouchableOpacity
                style={styles.chatButton}
                onPress={() =>
                  router.push({
                    pathname: '/mission-chat',
                    params: {
                      missionId: item.missionId,
                      missionTitle: item.mission.title,
                      backTitle: 'Engagements',
                    },
                  })
                }
              >
                <Text style={styles.chatButtonText}>Messagerie</Text>
              </TouchableOpacity>
            ) : activeTab === 'annonce_retiree' ? (
              <TouchableOpacity
                style={styles.chatButton}
                onPress={() =>
                  router.push({
                    pathname: '/mission-chat',
                    params: {
                      missionId: item.missionId,
                      missionTitle: item.mission.title,
                      backTitle: 'Engagements',
                    },
                  })
                }
              >
                <Text style={styles.chatButtonText}>Messagerie</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ))
      )}
    </ScrollView>
    </KeyboardAvoidingView>
    </Fragment>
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
    gap: 6,
    marginBottom: 20,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f0f0f0',
    minHeight: 48,
  },
  tabLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  tabBadge: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EF4444',
  },
  tabActive: {
    backgroundColor: '#000000',
  },
  tabText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#333333',
    textAlign: 'center',
  },
  tabTextActive: {
    color: '#ffffff',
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
  cardRemoved: {
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FFFBFB',
  },
  removedNotice: {
    fontSize: 14,
    fontWeight: '600',
    color: '#991B1B',
    marginBottom: 10,
    lineHeight: 20,
  },
  annonceRetireeNotice: {
    fontSize: 14,
    fontWeight: '600',
    color: '#B45309',
    marginBottom: 10,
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
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeRemoved: {
    backgroundColor: '#FEE2E2',
  },
  badgeFinished: {
    backgroundColor: '#E0E7FF',
  },
  badgeText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#065F46',
  },
  badgeTextRemoved: {
    color: '#991B1B',
  },
  badgeTextFinished: {
    color: '#3730A3',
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
  presenceOutcomeText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0F766E',
    marginTop: 6,
    marginBottom: 2,
    lineHeight: 20,
  },
  chatButton: {
    marginTop: 12,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#6366F1',
  },
  chatButtonText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 14,
  },
  cancelButton: {
    marginTop: 8,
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
  cancelLoader: {
    marginTop: 12,
    paddingVertical: 10,
  },
});
