import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { volunteerEngagementsNeedsAttention } from '@/lib/volunteer-engagements-badge';
import { useAppStore } from '@/store/app-store';

type TabIconProps = {
  name: ComponentProps<typeof Ionicons>['name'];
  color: string;
  size: number;
};

type TabBarLabelProps = {
  focused: boolean;
  color: string;
  position: 'below-icon' | 'beside-icon';
  children: string;
};

function FittingTabLabel({
  color,
  position,
  children,
  text,
}: TabBarLabelProps & { text?: string }) {
  const shown = text ?? children;
  const isBeside = position === 'beside-icon';
  return (
    <Text
      allowFontScaling
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.52}
      style={[
        styles.tabBarLabelText,
        { color },
        isBeside ? styles.tabBarLabelBeside : null,
      ]}
    >
      {shown}
    </Text>
  );
}

function fittingTabLabel(short: string) {
  return (props: TabBarLabelProps) => (
    <FittingTabLabel {...props} text={short} />
  );
}

function TabIcon({ name, color, size }: TabIconProps) {
  return <Ionicons name={name} size={size} color={color} />;
}

function EngagementsTabIcon({
  name,
  color,
  size,
  showDot,
}: TabIconProps & { showDot: boolean }) {
  return (
    <View style={{ width: size + 10, height: size + 4, alignItems: 'center' }}>
      <Ionicons name={name} size={size} color={color} />
      {showDot ? (
        <View
          style={{
            position: 'absolute',
            top: -1,
            right: 4,
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: '#EF4444',
          }}
        />
      ) : null}
    </View>
  );
}

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const currentUser = useAppStore((s) => s.currentUser);
  const missions = useAppStore((s) => s.missions);
  const candidatures = useAppStore((s) => s.candidatures);
  const unreadChatMissionIds = useAppStore((s) => s.unreadChatMissionIds);
  const notificationPrefs = useAppStore((s) => s.notificationPrefs);
  const engagementsAckEpoch = useAppStore((s) => s.engagementsAckEpoch);

  const isVolunteer = currentUser?.role === 'benevole';

  const [engagementsTabDot, setEngagementsTabDot] = useState(false);

  useEffect(() => {
    if (!isVolunteer || !currentUser) {
      setEngagementsTabDot(false);
      return;
    }
    let cancelled = false;
    void volunteerEngagementsNeedsAttention(
      currentUser.id,
      candidatures,
      missions
    ).then((needs) => {
      if (!cancelled) setEngagementsTabDot(needs);
    });
    return () => {
      cancelled = true;
    };
  }, [
    isVolunteer,
    currentUser?.id,
    candidatures,
    missions,
    engagementsAckEpoch,
  ]);

  const pendingCandidaturesCount = useMemo(() => {
    if (!currentUser || currentUser.role !== 'association') return 0;
    const myMissionIds = missions
      .filter((m) => m.associationId === currentUser.id && !m.deletedAt)
      .map((m) => m.id);
    return candidatures.filter(
      (c) => myMissionIds.includes(c.missionId) && c.status === 'en_attente'
    ).length;
  }, [currentUser, missions, candidatures]);

  const messagesBadge =
    notificationPrefs.missionChatUnread && unreadChatMissionIds.length > 0
      ? unreadChatMissionIds.length > 99
        ? '99+'
        : unreadChatMissionIds.length
      : undefined;

  const candidaturesTabBadge =
    !isVolunteer &&
    notificationPrefs.associationBadgePending &&
    pendingCandidaturesCount > 0
      ? pendingCandidaturesCount > 99
        ? '99+'
        : pendingCandidaturesCount
      : undefined;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#000000',
        tabBarInactiveTintColor: '#888888',
        tabBarLabel: (props) => <FittingTabLabel {...props} />,
        tabBarIconStyle: { marginTop: 8 },
        tabBarItemStyle: { paddingVertical: 6, paddingHorizontal: 0 },
        tabBarStyle: {
          borderTopWidth: 1,
          borderTopColor: '#e8e8e8',
          paddingTop: 14,
          paddingBottom: Math.max(insets.bottom, 12),
          minHeight: 64 + Math.max(insets.bottom, 12),
          // Évite le rognage des onglets à droite (labels / badges) en réservant
          // un peu plus d’air à droite que à gauche pour décaler l’ensemble vers la gauche.
          paddingLeft: Math.max(insets.left, 6),
          paddingRight: Math.max(insets.right, 6) + 8,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Accueil',
          tabBarIcon: (props) => <TabIcon name="home-outline" {...props} />,
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: 'Messagerie',
          tabBarIcon: (props) => <TabIcon name="mail-outline" {...props} />,
          tabBarBadge: messagesBadge,
        }}
      />
      <Tabs.Screen
        name="publier-mission"
        options={{
          title: 'Publier une mission',
          tabBarLabel: fittingTabLabel('Publier'),
          href: isVolunteer ? null : undefined,
          tabBarIcon: (props) => (
            <TabIcon name="add-circle-outline" {...props} />
          ),
        }}
      />
      <Tabs.Screen
        name="candidatures-recues"
        options={{
          title: 'Candidatures reçues',
          tabBarLabel: fittingTabLabel('Candidatures'),
          href: isVolunteer ? null : undefined,
          tabBarIcon: (props) => <TabIcon name="people-outline" {...props} />,
          tabBarBadge: candidaturesTabBadge,
        }}
      />
      <Tabs.Screen
        name="nos-missions"
        options={{
          title: 'Nos missions',
          href: isVolunteer ? null : undefined,
          tabBarIcon: (props) => <TabIcon name="grid-outline" {...props} />,
        }}
      />
      <Tabs.Screen
        name="missions"
        options={{
          title: 'Missions disponibles',
          tabBarLabel: fittingTabLabel('Missions'),
          href: !isVolunteer ? null : undefined,
          tabBarIcon: (props) => <TabIcon name="search-outline" {...props} />,
        }}
      />
      <Tabs.Screen
        name="mes-demandes"
        options={{
          title: 'Mes demandes',
          tabBarLabel: fittingTabLabel('Demandes'),
          href: !isVolunteer ? null : undefined,
          tabBarIcon: (props) => <TabIcon name="hourglass-outline" {...props} />,
        }}
      />
      <Tabs.Screen
        name="mes-engagements"
        options={{
          title: 'Mes engagements',
          tabBarLabel: fittingTabLabel('Engagements'),
          href: !isVolunteer ? null : undefined,
          tabBarIcon: (props) => (
            <EngagementsTabIcon
              {...props}
              showDot={engagementsTabDot}
              name="hand-left-outline"
            />
          ),
        }}
      />
      <Tabs.Screen
        name="parametres"
        options={{
          title: 'Paramètres',
          href: null,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBarLabelText: {
    width: '100%',
    fontSize: 9,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 2,
  },
  tabBarLabelBeside: {
    marginTop: 0,
    marginBottom: 0,
    marginStart: 5,
    lineHeight: 22,
    textAlign: 'left',
    flexShrink: 1,
    minWidth: 0,
  },
});
