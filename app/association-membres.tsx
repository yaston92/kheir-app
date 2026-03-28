import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppStore } from '@/store/app-store';
import type { AssociationMemberPreview } from '@/types';

export default function AssociationMembresScreen() {
  const insets = useSafeAreaInsets();
  const currentUser = useAppStore((s) => s.currentUser);
  const fetchAssociationMembers = useAppStore(
    (s) => s.fetchAssociationMembers
  );
  const addAssociationMember = useAppStore((s) => s.addAssociationMember);
  const removeAssociationMember = useAppStore(
    (s) => s.removeAssociationMember
  );
  const searchVolunteersByUsername = useAppStore(
    (s) => s.searchVolunteersByUsername
  );

  const [members, setMembers] = useState<AssociationMemberPreview[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState('');
  const [suggestions, setSuggestions] = useState<
    { id: string; username: string; firstName: string; lastName: string }[]
  >([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const m = await fetchAssociationMembers();
    setMembers(m);
  }, [fetchAssociationMembers]);

  useFocusEffect(
    useCallback(() => {
      if (currentUser?.role !== 'association') return;
      let active = true;
      void (async () => {
        setLoading(true);
        await reload();
        if (active) setLoading(false);
      })();
      return () => {
        active = false;
      };
    }, [currentUser?.role, reload])
  );

  useEffect(() => {
    if (currentUser?.role !== 'association') return;
    const q = searchInput.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(() => {
      void (async () => {
        const rows = await searchVolunteersByUsername(q);
        setSuggestions(rows);
        setSearching(false);
      })();
    }, 280);
    return () => clearTimeout(t);
  }, [searchInput, searchVolunteersByUsername, currentUser?.role]);

  if (currentUser?.role !== 'association') {
    return (
      <View style={[styles.centered, { paddingTop: insets.top + 24 }]}>
        <Text style={styles.title}>Accès réservé</Text>
        <Text style={styles.hint}>Connecte-toi avec un compte association.</Text>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={() => router.back()}
        >
          <Text style={styles.primaryBtnText}>Retour</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const memberIds = new Set(members.map((m) => m.volunteerId));

  const confirmAdd = (row: {
    id: string;
    username: string;
    firstName: string;
    lastName: string;
  }) => {
    if (memberIds.has(row.id)) {
      Alert.alert('Déjà membre', `${row.username} figure déjà dans la liste.`);
      return;
    }
    Alert.alert(
      'Ajouter un membre ?',
      `@${row.username} (${row.firstName} ${row.lastName}) pourra voir en priorité tes missions et les annonces réservées aux membres.`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Ajouter',
          onPress: () => {
            void (async () => {
              setBusyId(row.id);
              const r = await addAssociationMember(row.id);
              setBusyId(null);
              if (r.success) {
                setSearchInput('');
                setSuggestions([]);
                await reload();
              } else {
                Alert.alert('Impossible d’ajouter', r.error ?? '');
              }
            })();
          },
        },
      ]
    );
  };

  const confirmRemove = (m: AssociationMemberPreview) => {
    Alert.alert(
      'Retirer ce membre ?',
      `@${m.username} ne verra plus les missions internes ni la priorité d’affichage.`,
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Retirer',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setBusyId(m.volunteerId);
              const r = await removeAssociationMember(m.volunteerId);
              setBusyId(null);
              if (r.success) {
                await reload();
              } else {
                Alert.alert('Erreur', r.error ?? '');
              }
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
        { paddingTop: insets.top + 16, paddingBottom: 40 },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.pageTitle}>Membres</Text>
      <Text style={styles.pageHint}>
        Inscris des bénévoles (recherche par leur nom d’utilisateur) pour leur
        donner la priorité sur tes missions et permettre les annonces réservées
        aux membres.
      </Text>

      <Text style={styles.label}>Rechercher un bénévole</Text>
      <TextInput
        style={styles.input}
        placeholder="Ex : camille_b (pseudo)"
        placeholderTextColor="#777777"
        autoCapitalize="none"
        autoCorrect={false}
        value={searchInput}
        onChangeText={setSearchInput}
      />
      {searching ? (
        <ActivityIndicator style={{ marginBottom: 12 }} color="#4F46E5" />
      ) : null}
      {suggestions.length > 0 ? (
        <View style={styles.suggestions}>
          {suggestions.map((s) => (
            <TouchableOpacity
              key={s.id}
              style={styles.suggestionRow}
              onPress={() => confirmAdd(s)}
              disabled={busyId !== null}
            >
              <Text style={styles.suggestionUser}>@{s.username}</Text>
              <Text style={styles.suggestionName}>
                {s.firstName} {s.lastName}
              </Text>
              {memberIds.has(s.id) ? (
                <Text style={styles.suggestionTag}>Déjà membre</Text>
              ) : (
                <Text style={styles.suggestionCta}>Ajouter</Text>
              )}
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      <Text style={[styles.label, { marginTop: 20 }]}>Membres inscrits</Text>
      {loading ? (
        <ActivityIndicator size="large" color="#000000" />
      ) : members.length === 0 ? (
        <Text style={styles.empty}>Aucun membre pour l’instant.</Text>
      ) : (
        <View style={styles.list}>
          {members.map((m) => (
            <View key={m.volunteerId} style={styles.memberRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.memberUser}>@{m.username}</Text>
                <Text style={styles.memberName}>
                  {m.firstName} {m.lastName}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => confirmRemove(m)}
                disabled={busyId !== null}
                hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
              >
                {busyId === m.volunteerId ? (
                  <ActivityIndicator size="small" color="#B91C1C" />
                ) : (
                  <Text style={styles.removeLink}>Retirer</Text>
                )}
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 20,
    backgroundColor: '#ffffff',
    flexGrow: 1,
  },
  centered: {
    flex: 1,
    padding: 24,
    backgroundColor: '#ffffff',
    alignItems: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
  },
  hint: {
    fontSize: 15,
    color: '#555555',
    textAlign: 'center',
    marginBottom: 20,
  },
  primaryBtn: {
    backgroundColor: '#000000',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 12,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontWeight: '700',
  },
  pageTitle: {
    fontSize: 26,
    fontWeight: '800',
    marginBottom: 8,
    color: '#000000',
  },
  pageHint: {
    fontSize: 14,
    color: '#555555',
    lineHeight: 20,
    marginBottom: 20,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
    color: '#222222',
  },
  input: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 16,
    marginBottom: 8,
    color: '#000000',
  },
  suggestions: {
    borderWidth: 1,
    borderColor: '#e5e5e5',
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 8,
  },
  suggestionRow: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  suggestionUser: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111111',
  },
  suggestionName: {
    fontSize: 14,
    color: '#666666',
    flex: 1,
    minWidth: 120,
  },
  suggestionTag: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748B',
  },
  suggestionCta: {
    fontSize: 14,
    fontWeight: '700',
    color: '#4F46E5',
  },
  list: {
    gap: 10,
  },
  empty: {
    fontSize: 15,
    color: '#666666',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  memberUser: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111111',
  },
  memberName: {
    fontSize: 14,
    color: '#555555',
  },
  removeLink: {
    fontSize: 15,
    fontWeight: '600',
    color: '#B91C1C',
  },
});
