import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppStore } from '@/store/app-store';
import type { NotificationPrefs } from '@/types/notifications';

export default function ParametresScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const currentUser = useAppStore((s) => s.currentUser);
  const logout = useAppStore((s) => s.logout);
  const notificationPrefs = useAppStore((s) => s.notificationPrefs);
  const setNotificationPref = useAppStore((s) => s.setNotificationPref);

  const isVolunteer = currentUser?.role === 'benevole';

  const row = (
    label: string,
    description: string,
    prefKey: keyof NotificationPrefs,
    value: boolean
  ) => (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowDesc}>{description}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={(v) => void setNotificationPref(prefKey, v)}
        trackColor={{ false: '#ccc', true: isVolunteer ? '#10B981' : '#6366F1' }}
        thumbColor="#ffffff"
      />
    </View>
  );

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
        {
          paddingTop: insets.top + 36,
          paddingBottom: 40 + tabBarHeight,
        },
      ]}
    >
      <Text style={styles.pageTitle}>Paramètres</Text>

      <TouchableOpacity
        style={styles.profileCard}
        onPress={() => router.push('/profil')}
        activeOpacity={0.75}
      >
        <Text style={styles.profileCardTitle}>Mon profil</Text>
        <Text style={styles.profileChevron}>›</Text>
      </TouchableOpacity>

      {currentUser?.role === 'association' ? (
        <TouchableOpacity
          style={styles.profileCard}
          onPress={() => router.push('/association-membres')}
          activeOpacity={0.75}
        >
          <Text style={styles.profileCardTitle}>Membres de l&apos;association</Text>
          <Text style={styles.profileChevron}>›</Text>
        </TouchableOpacity>
      ) : null}

      <Text style={styles.sectionTitle}>Notifications visuelles</Text>
      <Text style={styles.sectionHint}>
        Active ou désactive les pastilles et compteurs sur l&apos;accueil. Cela
        ne supprime pas les messages ni les candidatures.
      </Text>

      <View style={styles.card}>
        {isVolunteer ? (
          <>
            {row(
              'Mes demandes',
              'Pastille quand une candidature est refusée et pas encore vue dans l’onglet Refusées (onglet En attente / Refusées).',
              'volunteerBadgeRefused',
              notificationPrefs.volunteerBadgeRefused
            )}
            <View style={styles.separator} />
            {row(
              'Mes engagements',
              'Pastille pour une nouvelle acceptation ou un retrait par l’association (à voir dans Mes engagements).',
              'volunteerBadgeAcceptee',
              notificationPrefs.volunteerBadgeAcceptee
            )}
            <View style={styles.separator} />
            {row(
              'Messages non lus',
              'Pastille sur l’onglet Messagerie quand une conversation a du nouveau.',
              'missionChatUnread',
              notificationPrefs.missionChatUnread
            )}
          </>
        ) : (
          <>
            {row(
              'Candidatures reçues',
              'Compteur sur l’onglet Candidatures quand des demandes sont en attente.',
              'associationBadgePending',
              notificationPrefs.associationBadgePending
            )}
            <View style={styles.separator} />
            {row(
              'Messages non lus',
              'Pastille sur l’onglet Messagerie quand une conversation a du nouveau.',
              'missionChatUnread',
              notificationPrefs.missionChatUnread
            )}
          </>
        )}
      </View>

      <TouchableOpacity
        style={styles.logoutButton}
        onPress={async () => {
          await logout();
          router.replace('/login');
        }}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel="Se déconnecter"
      >
        <Text style={styles.logoutButtonText}>Se déconnecter</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 20,
    paddingBottom: 40,
    backgroundColor: '#ffffff',
  },
  /** Même style que le titre « Nos missions » / missions-screen */
  pageTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 24,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F3F4F6',
    borderRadius: 14,
    paddingVertical: 18,
    paddingHorizontal: 18,
    marginBottom: 28,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  profileCardTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#000000',
  },
  profileChevron: {
    fontSize: 22,
    fontWeight: '300',
    color: '#9CA3AF',
    marginTop: -2,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#000000',
    marginBottom: 8,
  },
  sectionHint: {
    fontSize: 14,
    color: '#666666',
    lineHeight: 20,
    marginBottom: 14,
  },
  card: {
    backgroundColor: '#fafafa',
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderWidth: 1,
    borderColor: '#eeeeee',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 12,
  },
  rowText: {
    flex: 1,
  },
  rowLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111111',
    marginBottom: 4,
  },
  rowDesc: {
    fontSize: 13,
    color: '#666666',
    lineHeight: 18,
  },
  separator: {
    height: 1,
    backgroundColor: '#e5e5e5',
    marginHorizontal: 12,
  },
  logoutButton: {
    marginTop: 32,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e0e0e0',
    marginBottom: 8,
  },
  logoutButtonText: {
    color: '#999999',
    fontSize: 15,
    fontWeight: '600',
  },
});
