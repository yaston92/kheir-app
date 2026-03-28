import { useHeaderHeight } from '@react-navigation/elements';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isDeletedMissionVisibleToVolunteer } from '@/lib/mission-date';
import { volunteerMayAccessMissionByCountry } from '@/lib/mission-volunteer-visibility';
import { supabase } from '@/lib/supabase';
import { useAppStore } from '@/store/app-store';
import type { Message } from '@/types';

function normalizeMissionChatStoragePath(raw: string): string {
  return raw
    .trim()
    .replace(/^\/+/, '')
    .replace(/^mission-chat\//, '');
}

function mapRealtimeMessage(row: Record<string, unknown>): Message {
  return {
    id: row.id as string,
    missionId: row.mission_id as string,
    senderId: row.sender_id as string,
    senderName: row.sender_name as string,
    content: (row.content as string) ?? '',
    createdAt: row.created_at as string,
    imageStoragePath: (row.image_storage_path as string | null) ?? null,
    isSystem: Boolean(row.is_system),
  };
}

function MissionChatImage({ storagePath }: { storagePath: string }) {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const path = normalizeMissionChatStoragePath(storagePath);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    setUri(null);
    if (!path) {
      setFailed(true);
      return;
    }
    void (async () => {
      const { data, error } = await supabase.storage
        .from('mission-chat')
        .createSignedUrl(path, 7200);
      if (cancelled) return;
      if (!error && data?.signedUrl) {
        setUri(data.signedUrl);
      } else {
        if (__DEV__) {
          console.warn('[MissionChatImage] signed url', error?.message ?? path);
        }
        setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [path]);

  if (failed) {
    return (
      <Text style={styles.imageErrorText}>Image indisponible</Text>
    );
  }
  if (!uri) {
    return (
      <View style={styles.imageLoadingWrap}>
        <ActivityIndicator color="#64748B" />
      </View>
    );
  }
  return (
    <Image
      source={{ uri }}
      style={styles.messageImage}
      resizeMode="cover"
      onError={() => setFailed(true)}
    />
  );
}

function formatTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function formatDateSeparator(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Palette pour les n premiers participants d’une conversation (visuellement éloignées).
 * Au-delà, on utilise des teintes HSL réparties pour éviter les doublons.
 */
const PARTICIPANT_NAME_COLORS = [
  '#4338CA',
  '#B45309',
  '#047857',
  '#BE185D',
  '#0E7490',
  '#A16207',
  '#7C3AED',
  '#C2410C',
  '#15803D',
  '#CA8A04',
  '#0F766E',
  '#9333EA',
  '#B91C1C',
  '#0369A1',
  '#65A30D',
  '#DB2777',
];

function colorForConversationSlot(index: number, total: number): string {
  if (total <= PARTICIPANT_NAME_COLORS.length) {
    return PARTICIPANT_NAME_COLORS[index];
  }
  const hue = Math.round((index * 360) / Math.max(total, 1)) % 360;
  return `hsl(${hue}, 58%, 40%)`;
}

/** Couleurs uniques par conversation : tri des ids → chaque personne a une couleur différente (tant que possible). */
function buildParticipantColorMap(userIds: string[]): Map<string, string> {
  const sorted = [...new Set(userIds)].sort();
  const map = new Map<string, string>();
  const n = sorted.length;
  sorted.forEach((id, i) => {
    map.set(id, colorForConversationSlot(i, n));
  });
  return map;
}

/** Ce destinataire a-t-il ouvert le chat après l’envoi de ce message ? */
function peerHasReadMessage(
  messageCreatedAt: string,
  peerId: string,
  peerRows: { userId: string; lastReadAt: string }[]
): boolean {
  const row = peerRows.find((p) => p.userId === peerId);
  if (!row) return false;
  return new Date(row.lastReadAt).getTime() >= new Date(messageCreatedAt).getTime();
}

export default function MissionChatScreen() {
  const navigation = useNavigation();
  const { missionId, missionTitle, backTitle } = useLocalSearchParams<{
    missionId: string;
    missionTitle?: string;
    backTitle?: string;
  }>();

  const headerBackLabel =
    typeof backTitle === 'string' && backTitle.trim().length > 0
      ? backTitle.trim()
      : 'Messagerie';

  useLayoutEffect(() => {
    navigation.setOptions({ headerBackTitle: headerBackLabel });
  }, [navigation, headerBackLabel]);

  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();

  const messages = useAppStore((s) => s.missionMessages);
  const missions = useAppStore((s) => s.missions);
  const candidatures = useAppStore((s) => s.candidatures);
  const currentUser = useAppStore((s) => s.currentUser);
  const memberAssociationIds = useAppStore((s) => s.memberAssociationIds);
  const fetchMissions = useAppStore((s) => s.fetchMissions);
  const fetchMissionMessages = useAppStore((s) => s.fetchMissionMessages);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const addRealtimeMessage = useAppStore((s) => s.addRealtimeMessage);
  const fetchMissionChatPeerReads = useAppStore(
    (s) => s.fetchMissionChatPeerReads
  );

  const markChatRead = useAppStore((s) => s.markChatRead);

  const [text, setText] = useState('');
  const [pendingImageUri, setPendingImageUri] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [peerReads, setPeerReads] = useState<
    { userId: string; displayName: string; lastReadAt: string }[]
  >([]);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [participantsOpen, setParticipantsOpen] = useState(false);
  const flatListRef = useRef<FlatList>(null);

  const mission = useMemo(
    () => missions.find((x) => x.id === missionId),
    [missions, missionId]
  );

  const retentionBannerText = useMemo(() => {
    if (!mission?.chatPurgeAt) return null;
    const d = new Date(mission.chatPurgeAt);
    if (Number.isNaN(d.getTime())) return mission.chatPurgeAt;
    const formatted = d.toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return `Archivage prévu le ${formatted}.`;
  }, [mission?.chatPurgeAt]);

  const pickImage = useCallback(async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Photos',
        'Autorise l’accès à la bibliothèque pour joindre une image.'
      );
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.8,
    });
    if (!res.canceled && res.assets[0]?.uri) {
      setPendingImageUri(res.assets[0].uri);
    }
  }, []);

  /** Destinataires « lecture » pour tes messages : asso → tous les bénévoles acceptés ; bénévole → asso + les autres bénévoles acceptés. */
  const expectedPeerIds = useMemo(() => {
    const m = mission;
    if (!m || !currentUser?.id) return [];

    const acceptedVolunteerIds = candidatures
      .filter(
        (c) =>
          c.missionId === missionId &&
          (c.status === 'acceptee' ||
            c.status === 'annonce_retiree_par_association') &&
          Boolean(c.volunteerId)
      )
      .map((c) => c.volunteerId);

    if (currentUser.id === m.associationId) {
      return acceptedVolunteerIds;
    }

    const peers: string[] = [m.associationId];
    for (const vid of acceptedVolunteerIds) {
      if (vid !== currentUser.id) {
        peers.push(vid);
      }
    }
    return peers;
  }, [mission, candidatures, missionId, currentUser?.id]);

  const getPeerDisplayName = useCallback(
    (peerId: string) => {
      const pr = peerReads.find((p) => p.userId === peerId);
      if (pr?.displayName) return pr.displayName;
      if (mission && peerId === mission.associationId) {
        return mission.associationName?.trim() || "L'association";
      }
      const c = candidatures.find(
        (x) => x.missionId === missionId && x.volunteerId === peerId
      );
      return c?.volunteerName || 'Participant';
    },
    [peerReads, mission, candidatures, missionId]
  );

  /** Qui peut lire et écrire dans ce fil (association + bénévoles acceptés). */
  const conversationParticipants = useMemo(() => {
    if (!mission || !currentUser?.id) return [];
    const rows: { label: string; isMe: boolean; userId: string }[] = [];
    const assoName = mission.associationName?.trim() || "L'association";
    rows.push({
      label: assoName,
      isMe: currentUser.id === mission.associationId,
      userId: mission.associationId,
    });
    const accepted = candidatures
      .filter(
        (c) =>
          c.missionId === missionId &&
          (c.status === 'acceptee' ||
            c.status === 'annonce_retiree_par_association') &&
          Boolean(c.volunteerId)
      )
      .slice()
      .sort((a, b) =>
        (a.volunteerName || '').localeCompare(b.volunteerName || '', 'fr')
      );
    for (const c of accepted) {
      rows.push({
        label: c.volunteerName?.trim() || 'Bénévole',
        isMe: c.volunteerId === currentUser.id,
        userId: c.volunteerId!,
      });
    }
    return rows;
  }, [mission, candidatures, missionId, currentUser?.id]);

  /** Couleurs distinctes dans cette conversation (pas de collision par simple modulo sur l’id). */
  const participantColorByUserId = useMemo(() => {
    const ids: string[] = [];
    for (const p of conversationParticipants) ids.push(p.userId);
    for (const m of messages) {
      if (m.missionId === missionId) ids.push(m.senderId);
    }
    return buildParticipantColorMap(ids);
  }, [conversationParticipants, messages, missionId]);

  const getParticipantColor = useCallback(
    (userId: string) => participantColorByUserId.get(userId) ?? '#64748B',
    [participantColorByUserId]
  );

  const loadPeerReads = useCallback(async () => {
    if (!missionId) return;
    const rows = await fetchMissionChatPeerReads(missionId);
    setPeerReads(rows);
  }, [missionId, fetchMissionChatPeerReads]);

  useEffect(() => {
    if (missionId) {
      void fetchMissions();
      fetchMissionMessages(missionId);
      markChatRead(missionId);
    }
  }, [missionId, fetchMissions, fetchMissionMessages, markChatRead]);

  useFocusEffect(
    useCallback(() => {
      void loadPeerReads();
    }, [loadPeerReads])
  );

  useEffect(() => {
    if (!missionId) return;

    const channel = supabase
      .channel(`messages:${missionId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `mission_id=eq.${missionId}`,
        },
        (payload) => {
          const msg = mapRealtimeMessage(
            payload.new as Record<string, unknown>
          );
          addRealtimeMessage(msg);
          markChatRead(missionId);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [missionId, addRealtimeMessage, markChatRead]);

  useEffect(() => {
    const showEvt =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvt, (e) => {
      setKeyboardHeight(e.endCoordinates.height);
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 80);
    });
    const hideSub = Keyboard.addListener(hideEvt, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  }, [messages.length]);

  const handleSend = useCallback(async () => {
    const t = text.trim();
    const imageToSend = pendingImageUri;
    if ((!t && !imageToSend) || !missionId) return;

    const prevText = text;
    const prevImg = pendingImageUri;
    setText('');
    setPendingImageUri(null);
    setSending(true);
    const result = await sendMessage(missionId, {
      text: t,
      localImageUri: imageToSend,
    });
    setSending(false);

    if (!result.success) {
      setText(prevText);
      setPendingImageUri(prevImg);
      Alert.alert(
        'Message non envoyé',
        result.error ??
          'Le message n\u2019a pas été enregistré. Réessaie dans un instant ou rouvre la conversation.'
      );
      return;
    }

    void loadPeerReads();
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 50);
  }, [text, pendingImageUri, missionId, sendMessage, loadPeerReads]);

  const canSend =
    Boolean(text.trim() || pendingImageUri) && !sending && !!missionId;

  /** iOS : ne pas trop remonter (barre de suggestions / accessoire clavier). */
  const keyboardVerticalOffset = useMemo(() => {
    if (Platform.OS === 'android') return 0;
    const raw = headerHeight + insets.top;
    const suggestionBarAllowance = 52;
    return Math.max(0, raw - suggestionBarAllowance);
  }, [headerHeight, insets.top]);

  /** Marge sous la zone de saisie quand le clavier est ouvert (surtout Android / bordures). */
  const inputExtraBottom = useMemo(() => {
    if (Platform.OS === 'ios') {
      return Math.max(insets.bottom, 6);
    }
    return Math.max(insets.bottom, 8) + (keyboardHeight > 0 ? 8 : 0);
  }, [insets.bottom, keyboardHeight]);

  const showReadReceiptsForMessage = useCallback(
    (item: Message) => {
      if (item.isSystem) return;
      if (item.senderId !== currentUser?.id) return;
      if (expectedPeerIds.length === 0) {
        Alert.alert(
          'Lecture',
          "Il n'y a pas d'autre participant à notifier pour cette mission."
        );
        return;
      }

      const seenLines: string[] = [];
      const unseenLines: string[] = [];

      for (const pid of expectedPeerIds) {
        const name = getPeerDisplayName(pid);
        const row = peerReads.find((p) => p.userId === pid);
        const lu = peerHasReadMessage(item.createdAt, pid, peerReads);

        if (lu && row) {
          seenLines.push(`• ${name} (lu)`);
        } else {
          unseenLines.push(`• ${name} (non lu)`);
        }
      }

      const blocks: string[] = [];
      if (seenLines.length > 0) {
        blocks.push(seenLines.join('\n'));
      }
      if (unseenLines.length > 0) {
        blocks.push(unseenLines.join('\n'));
      }

      const body = blocks.join('\n\n') || 'Aucune information de lecture.';

      Alert.alert('Lecture', body);
    },
    [currentUser?.id, expectedPeerIds, getPeerDisplayName, peerReads]
  );

  const volunteerDeletedMissionChatExpired = useMemo(() => {
    if (currentUser?.role !== 'benevole' || !mission?.deletedAt) {
      return false;
    }
    if (isDeletedMissionVisibleToVolunteer(mission)) return false;
    return candidatures.some(
      (c) =>
        c.missionId === missionId &&
        c.volunteerId === currentUser.id &&
        (c.status === 'acceptee' ||
          c.status === 'annonce_retiree_par_association')
    );
  }, [currentUser?.role, currentUser?.id, mission, missionId, candidatures]);

  const volunteerChatClosedAfterRefusalOrRemoval = useMemo(() => {
    if (currentUser?.role !== 'benevole' || !missionId) return false;
    return candidatures.some(
      (c) =>
        c.missionId === missionId &&
        c.volunteerId === currentUser.id &&
        (c.status === 'refusee' ||
          c.status === 'retiree_par_association')
    );
  }, [currentUser?.role, currentUser?.id, missionId, candidatures]);

  const memberAssoSet = useMemo(
    () => new Set(memberAssociationIds),
    [memberAssociationIds]
  );

  const volunteerBlockedByMissionCountry = useMemo(() => {
    if (!mission || !currentUser) return false;
    return !volunteerMayAccessMissionByCountry(
      mission,
      currentUser,
      candidatures,
      memberAssoSet
    );
  }, [mission, currentUser, candidatures, memberAssoSet]);

  const renderItem = useCallback(
    ({ item, index }: { item: Message; index: number }) => {
      const isMe = item.senderId === currentUser?.id;
      const prevItem = index > 0 ? messages[index - 1] : null;

      const currentDate = formatDateSeparator(item.createdAt);
      const prevDate = prevItem
        ? formatDateSeparator(prevItem.createdAt)
        : null;
      const showDateSep = currentDate !== prevDate;

      if (item.isSystem) {
        return (
          <>
            {showDateSep && (
              <View style={styles.dateSepRow}>
                <Text style={styles.dateSepText}>{currentDate}</Text>
              </View>
            )}
            <View style={styles.systemRow}>
              <View style={styles.systemCard}>
                <Text style={styles.systemText}>{item.content}</Text>
                <Text style={styles.systemTime}>
                  {formatTime(item.createdAt)}
                </Text>
              </View>
            </View>
          </>
        );
      }

      const showName =
        !isMe &&
        (!prevItem || prevItem.senderId !== item.senderId || showDateSep);

      const inner = (
        <>
          {showName && (
            <Text
              style={[
                styles.senderName,
                { color: getParticipantColor(item.senderId) },
              ]}
            >
              {item.senderName}
            </Text>
          )}
          {item.imageStoragePath ? (
            <MissionChatImage storagePath={item.imageStoragePath} />
          ) : null}
          {item.content.trim().length > 0 ? (
            <Text
              style={[
                styles.bubbleText,
                isMe ? styles.bubbleTextMe : styles.bubbleTextOther,
              ]}
            >
              {item.content}
            </Text>
          ) : null}
          <Text
            style={[
              styles.timeText,
              isMe ? styles.timeTextMe : styles.timeTextOther,
            ]}
          >
            {formatTime(item.createdAt)}
          </Text>
        </>
      );

      return (
        <>
          {showDateSep && (
            <View style={styles.dateSepRow}>
              <Text style={styles.dateSepText}>{currentDate}</Text>
            </View>
          )}
          <View
            style={[
              styles.bubbleRow,
              isMe ? styles.bubbleRowMe : styles.bubbleRowOther,
            ]}
          >
            <View
              style={[
                styles.bubbleColumn,
                isMe ? styles.bubbleColumnMe : styles.bubbleColumnOther,
              ]}
            >
              {isMe && expectedPeerIds.length > 0 ? (
                <Pressable
                  onLongPress={() => showReadReceiptsForMessage(item)}
                  delayLongPress={450}
                  android_disableSound
                >
                  <View
                    style={[
                      styles.bubble,
                      isMe ? styles.bubbleMe : styles.bubbleOther,
                    ]}
                  >
                    {inner}
                  </View>
                </Pressable>
              ) : (
                <View
                  style={[
                    styles.bubble,
                    isMe ? styles.bubbleMe : styles.bubbleOther,
                  ]}
                >
                  {inner}
                </View>
              )}
            </View>
          </View>
        </>
      );
    },
    [
      currentUser?.id,
      messages,
      expectedPeerIds,
      showReadReceiptsForMessage,
      getParticipantColor,
    ]
  );

  if (volunteerChatClosedAfterRefusalOrRemoval) {
    return (
      <View style={[styles.flex, styles.chatUnavailableWrap]}>
        <Text style={styles.chatUnavailableTitle}>Conversation non disponible</Text>
        <Text style={styles.chatUnavailableText}>
          Tu n&apos;as plus accès au fil de cette mission après un refus de
          candidature ou un retrait par l&apos;association.
        </Text>
      </View>
    );
  }

  if (volunteerDeletedMissionChatExpired) {
    return (
      <View style={[styles.flex, styles.chatUnavailableWrap]}>
        <Text style={styles.chatUnavailableTitle}>Conversation fermée</Text>
        <Text style={styles.chatUnavailableText}>
          Cette conversation n&apos;est plus disponible (délai après
          suppression de l&apos;annonce écoulé).
        </Text>
      </View>
    );
  }

  if (volunteerBlockedByMissionCountry) {
    return (
      <View style={[styles.flex, styles.chatUnavailableWrap]}>
        <Text style={styles.chatUnavailableTitle}>Messagerie indisponible</Text>
        <Text style={styles.chatUnavailableText}>
          Cette conversation concerne une mission dans un autre pays que celui
          de ton profil.
        </Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      {missionTitle ? (
        <View style={styles.missionBanner}>
          <Text style={styles.missionBannerText} numberOfLines={1}>
            {missionTitle}
          </Text>
        </View>
      ) : null}

      {retentionBannerText ? (
        <View style={styles.retentionBanner}>
          <Text style={styles.retentionBannerText}>{retentionBannerText}</Text>
        </View>
      ) : null}

      {conversationParticipants.length > 0 ? (
        <View style={styles.participantsStrip}>
          <TouchableOpacity
            style={styles.participantsToggle}
            onPress={() => setParticipantsOpen((v) => !v)}
            activeOpacity={0.65}
            accessibilityRole="button"
            accessibilityLabel={
              participantsOpen
                ? 'Masquer les participants'
                : 'Afficher les participants'
            }
          >
            <Text style={styles.participantsToggleLabel}>
              Participants ({conversationParticipants.length})
            </Text>
            <Text style={styles.participantsChevron}>
              {participantsOpen ? '▾' : '▸'}
            </Text>
          </TouchableOpacity>
          {participantsOpen ? (
            <View style={styles.participantsExpanded}>
              {conversationParticipants.map((p, index) => (
                <Text
                  key={`${p.userId}-${index}`}
                  style={[
                    styles.participantsStripLine,
                    { color: getParticipantColor(p.userId) },
                  ]}
                  numberOfLines={2}
                >
                  {'• '}
                  {p.label}
                  {p.isMe ? ' (toi)' : ''}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      <FlatList
        ref={flatListRef}
        data={messages}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        extraData={{ messages, peerReads }}
        contentContainerStyle={styles.messagesList}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>
              Aucun message pour l'instant.{'\n'}Lance la conversation !
            </Text>
          </View>
        }
      />

      {pendingImageUri ? (
        <View style={styles.pendingImageRow}>
          <Image
            source={{ uri: pendingImageUri }}
            style={styles.pendingImageThumb}
          />
          <TouchableOpacity
            style={styles.pendingImageRemove}
            onPress={() => setPendingImageUri(null)}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Retirer la photo"
          >
            <Ionicons name="close-circle" size={30} color="#B91C1C" />
          </TouchableOpacity>
        </View>
      ) : null}

      <View
        style={[
          styles.inputRow,
          {
            paddingBottom: inputExtraBottom,
            marginBottom:
              Platform.OS === 'android' && keyboardHeight > 0
                ? Math.min(keyboardHeight * 0.05, 12)
                : 0,
          },
        ]}
      >
        <TouchableOpacity
          style={styles.attachButton}
          onPress={pickImage}
          disabled={sending}
          accessibilityRole="button"
          accessibilityLabel="Joindre une photo"
        >
          <Ionicons name="image-outline" size={26} color="#334155" />
        </TouchableOpacity>
        <TextInput
          style={styles.textInput}
          placeholder="Écrire un message..."
          placeholderTextColor="#999999"
          value={text}
          onChangeText={setText}
          multiline
          maxLength={1000}
        />
        <TouchableOpacity
          style={[styles.sendButton, !canSend && styles.sendButtonDisabled]}
          onPress={() => void handleSend()}
          disabled={!canSend}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={styles.sendButtonText}>
            {sending ? '...' : 'Envoyer'}
          </Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  chatUnavailableWrap: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 28,
  },
  chatUnavailableTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 10,
    textAlign: 'center',
  },
  chatUnavailableText: {
    fontSize: 15,
    color: '#475569',
    textAlign: 'center',
    lineHeight: 22,
  },
  missionBanner: {
    backgroundColor: '#f5f5f5',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  missionBannerText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333333',
    textAlign: 'center',
  },
  retentionBanner: {
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  retentionBannerText: {
    fontSize: 13,
    color: '#64748B',
    lineHeight: 18,
    textAlign: 'center',
  },
  systemRow: {
    alignItems: 'center',
    marginBottom: 10,
    paddingHorizontal: 8,
  },
  systemCard: {
    backgroundColor: '#EEF2FF',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    maxWidth: '94%',
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  systemText: {
    fontSize: 14,
    color: '#312E81',
    lineHeight: 20,
    textAlign: 'center',
  },
  systemTime: {
    fontSize: 11,
    color: '#6366F1',
    marginTop: 8,
    textAlign: 'center',
  },
  messageImage: {
    width: 220,
    height: 220,
    borderRadius: 12,
    marginBottom: 6,
    backgroundColor: '#e5e5e5',
  },
  imageLoadingWrap: {
    width: 220,
    height: 160,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
    backgroundColor: '#f0f0f0',
    borderRadius: 12,
  },
  imageErrorText: {
    fontSize: 13,
    color: '#991B1B',
    marginBottom: 6,
  },
  participantsStrip: {
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  participantsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  participantsToggleLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
  },
  participantsChevron: {
    fontSize: 16,
    color: '#64748B',
    fontWeight: '600',
    marginLeft: 8,
  },
  participantsExpanded: {
    paddingBottom: 12,
    paddingTop: 2,
  },
  participantsStripLine: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 4,
    lineHeight: 20,
  },
  messagesList: {
    padding: 12,
    paddingBottom: 20,
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  emptyBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyText: {
    color: '#999999',
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
  dateSepRow: {
    alignItems: 'center',
    marginVertical: 12,
  },
  dateSepText: {
    fontSize: 12,
    color: '#999999',
    fontWeight: '600',
    backgroundColor: '#f0f0f0',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 10,
    overflow: 'hidden',
  },
  bubbleRow: {
    marginBottom: 8,
    flexDirection: 'row',
  },
  bubbleRowMe: {
    justifyContent: 'flex-end',
  },
  bubbleRowOther: {
    justifyContent: 'flex-start',
  },
  bubbleColumn: {
    maxWidth: '92%',
  },
  bubbleColumnMe: {
    alignItems: 'flex-end',
  },
  bubbleColumnOther: {
    alignItems: 'flex-start',
  },
  bubble: {
    maxWidth: '100%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
  },
  bubbleMe: {
    backgroundColor: '#000000',
    borderBottomRightRadius: 4,
  },
  bubbleOther: {
    backgroundColor: '#f0f0f0',
    borderBottomLeftRadius: 4,
  },
  senderName: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 2,
  },
  bubbleText: {
    fontSize: 15,
    lineHeight: 20,
  },
  bubbleTextMe: {
    color: '#ffffff',
  },
  bubbleTextOther: {
    color: '#000000',
  },
  timeText: {
    fontSize: 11,
    marginTop: 4,
    alignSelf: 'flex-end',
  },
  timeTextMe: {
    color: 'rgba(255,255,255,0.6)',
  },
  timeTextOther: {
    color: '#999999',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
    backgroundColor: '#ffffff',
    gap: 8,
    minHeight: 52,
  },
  attachButton: {
    paddingHorizontal: 4,
    paddingBottom: 10,
    justifyContent: 'center',
  },
  pendingImageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 12,
    backgroundColor: '#F8FAFC',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  pendingImageThumb: {
    width: 56,
    height: 56,
    borderRadius: 8,
    backgroundColor: '#e5e5e5',
  },
  pendingImageRemove: {
    paddingVertical: 4,
    paddingHorizontal: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  textInput: {
    flex: 1,
    backgroundColor: '#f5f5f5',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 15,
    color: '#000000',
    maxHeight: 120,
    minHeight: 44,
  },
  sendButton: {
    backgroundColor: '#000000',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 20,
    minWidth: 88,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendButtonDisabled: {
    opacity: 0.4,
  },
  sendButtonText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 14,
  },
});
