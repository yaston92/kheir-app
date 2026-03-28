import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import type { ReactElement } from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  isDeletedMissionVisibleToVolunteer,
  isMissionCalendarDayPast,
  isMissionPast,
  missionStartTimestamp,
} from '@/lib/mission-date';
import { supabase } from '@/lib/supabase';
import { useAppStore } from '@/store/app-store';
import type { Mission } from '@/types';

type ChatSection = { title: string; data: Mission[]; isArchived: boolean };

function sortChatMissions(list: Mission[], unreadSet: Set<string>): Mission[] {
  return [...list].sort((a, b) => {
    const aUnread = unreadSet.has(a.id) ? 1 : 0;
    const bUnread = unreadSet.has(b.id) ? 1 : 0;
    if (aUnread !== bUnread) return bUnread - aUnread;
    return missionStartTimestamp(a) - missionStartTimestamp(b);
  });
}

/** Fil archivé : mission supprimée, fin du créneau dépassée, ou jour calendaire passé (secours si horaire invalide). */
function isChatMissionArchived(m: Mission): boolean {
  return (
    !!m.deletedAt || isMissionPast(m) || isMissionCalendarDayPast(m)
  );
}

const styles = StyleSheet.create({
  listContent: {
    paddingBottom: 32,
  },
  hero: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    alignItems: 'center',
  },
  heroIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  /** Même style que le titre « Nos missions » / missions-screen */
  heroTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: '#000000',
  },
  sectionHeader: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 8,
  },
  sectionHeaderText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  emptyBox: {
    marginHorizontal: 24,
    marginTop: 32,
    padding: 28,
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#475569',
    marginTop: 12,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 15,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 22,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 10,
    paddingVertical: 14,
    paddingHorizontal: 14,
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  rowUnread: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  rowArchived: {
    opacity: 0.92,
  },
  rowIcon: {
    width: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 4,
  },
  rowTitleUnread: {
    fontWeight: '800',
    color: '#7F1D1D',
  },
  rowMeta: {
    fontSize: 13,
    color: '#94A3B8',
  },
  unreadPill: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#EF4444',
  },
  chevron: {
    fontSize: 22,
    fontWeight: '300',
    color: '#94A3B8',
  },
  screenRoot: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  sectionList: {
    flex: 1,
  },
  emptyScroll: {
    flex: 1,
  },
  emptyScrollInner: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
});

/** En-tête fixe sous l’encoche / Dynamic Island (safe area). */
function MessagesListHeader({ topInset }: { topInset: number }): ReactElement {
  return (
    <View style={[styles.hero, { paddingTop: topInset + 24 }]}>
      <View style={styles.heroIconWrap}>
        <Ionicons name="mail-outline" size={36} color="#1E293B" />
      </View>
      <Text style={styles.heroTitle}>Messagerie</Text>
    </View>
  );
}

function MessagesListEmpty({ isAssociation }: { isAssociation: boolean }): ReactElement {
  return (
    <View style={styles.emptyBox}>
      <Ionicons name="file-tray-outline" size={48} color="#94A3B8" />
      <Text style={styles.emptyTitle}>Aucune conversation</Text>
      <Text style={styles.emptyText}>
        {isAssociation
          ? 'Les fils liés à vos missions apparaîtront ici dès qu’un message est envoyé sur l’une d’elles.'
          : 'Dès qu’une mission te concerne et que quelqu’un écrit dans le fil, la conversation apparaîtra ici.'}
      </Text>
    </View>
  );
}

export default function MessagesScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const missions = useAppStore((s) => s.missions);
  const candidatures = useAppStore((s) => s.candidatures);
  const currentUser = useAppStore((s) => s.currentUser);
  const unreadChatMissionIds = useAppStore((s) => s.unreadChatMissionIds);
  const fetchMissions = useAppStore((s) => s.fetchMissions);
  const fetchCandidatures = useAppStore((s) => s.fetchCandidatures);
  const fetchUnreadChats = useAppStore((s) => s.fetchUnreadChats);

  const [refreshing, setRefreshing] = useState(false);
  const firstFocusRef = useRef(true);

  const unreadSet = useMemo(
    () => new Set(unreadChatMissionIds),
    [unreadChatMissionIds]
  );

  const chatSections = useMemo((): ChatSection[] => {
    if (!currentUser) return [];
    const ownedIds = new Set(
      missions.filter((m) => m.associationId === currentUser.id).map((m) => m.id)
    );
    const list: Mission[] = [];
    const now = Date.now();
    for (const m of missions) {
      if (ownedIds.has(m.id)) {
        list.push(m);
        continue;
      }
      const volunteerOnMission = candidatures.some(
        (c) =>
          c.volunteerId === currentUser.id &&
          c.missionId === m.id &&
          (c.status === 'acceptee' ||
            c.status === 'annonce_retiree_par_association')
      );
      if (!volunteerOnMission) continue;
      if (
        m.deletedAt &&
        !isDeletedMissionVisibleToVolunteer(m, now)
      ) {
        continue;
      }
      list.push(m);
    }
    const active: Mission[] = [];
    const archived: Mission[] = [];
    for (const m of list) {
      if (isChatMissionArchived(m)) archived.push(m);
      else active.push(m);
    }
    const sections: ChatSection[] = [];
    if (active.length > 0) {
      sections.push({
        title: 'En cours',
        data: sortChatMissions(active, unreadSet),
        isArchived: false,
      });
    }
    if (archived.length > 0) {
      sections.push({
        title: 'Terminés ou annulés',
        data: sortChatMissions(archived, unreadSet),
        isArchived: true,
      });
    }
    return sections;
  }, [missions, candidatures, currentUser, unreadSet]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        fetchMissions(),
        fetchCandidatures(),
        fetchUnreadChats(),
      ]);
      try {
        await supabase.rpc('run_mission_chat_retention_jobs');
      } catch {
        /* optionnel si migration pas encore appliquée */
      }
    } finally {
      setRefreshing(false);
    }
  }, [fetchMissions, fetchCandidatures, fetchUnreadChats]);

  useFocusEffect(
    useCallback(() => {
      if (firstFocusRef.current) {
        firstFocusRef.current = false;
        void onRefresh();
        return;
      }
      void fetchUnreadChats();
    }, [onRefresh, fetchUnreadChats])
  );

  const hasSections = chatSections.length > 0;

  const renderRow = (item: Mission, section: ChatSection) => {
    const isUnread = unreadSet.has(item.id);
    const isArchivedSection = section.isArchived;
    return (
      <TouchableOpacity
        style={[
          styles.row,
          isUnread && styles.rowUnread,
          isArchivedSection && styles.rowArchived,
        ]}
        onPress={() =>
          router.push({
            pathname: '/mission-chat',
            params: {
              missionId: item.id,
              missionTitle: item.title,
              backTitle: 'Messagerie',
            },
          })
        }
        activeOpacity={0.75}
      >
        <View style={styles.rowIcon}>
          <Ionicons
            name={isUnread ? 'mail-unread-outline' : 'mail-outline'}
            size={24}
            color={isUnread ? '#B91C1C' : '#64748B'}
          />
        </View>
        <View style={styles.rowBody}>
          <Text
            style={[styles.rowTitle, isUnread && styles.rowTitleUnread]}
            numberOfLines={2}
          >
            {item.title}
          </Text>
          <Text style={styles.rowMeta} numberOfLines={1}>
            {item.date} · {item.city}
            {item.deletedAt ? ' · Mission supprimée' : ''}
          </Text>
        </View>
        {isUnread ? <View style={styles.unreadPill} /> : null}
        <Text style={styles.chevron}>›</Text>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.screenRoot}>
      <MessagesListHeader topInset={insets.top} />
      {hasSections ? (
        <SectionList
          style={styles.sectionList}
          sections={chatSections}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: 32 + tabBarHeight },
          ]}
          stickySectionHeadersEnabled={false}
          removeClippedSubviews={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
          renderSectionHeader={({ section: { title } }) => (
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionHeaderText}>{title}</Text>
            </View>
          )}
          renderItem={({ item, section }) => renderRow(item, section)}
        />
      ) : (
        <ScrollView
          style={styles.emptyScroll}
          contentContainerStyle={[
            styles.emptyScrollInner,
            { paddingBottom: 32 + tabBarHeight },
          ]}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
          }
        >
          <MessagesListEmpty
            isAssociation={currentUser?.role === 'association'}
          />
        </ScrollView>
      )}
    </View>
  );
}
