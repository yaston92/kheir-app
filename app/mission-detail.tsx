import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackHeaderLeftProps } from '@react-navigation/native-stack';
import {
  HeaderBackButton,
  useHeaderHeight,
} from '@react-navigation/elements';
import { useLocalSearchParams, router, useRouter } from 'expo-router';
import {
  Fragment,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { WithdrawParticipationModal } from '@/components/WithdrawParticipationModal';
import { useVolunteerRoadKm } from '@/hooks/useVolunteerRoadKm';
import { accountShowsWalkingKm } from '@/lib/address-scope';
import {
  detectRecurrenceKind,
  getExtensionHintAfterRequest,
  getExtensionHintBeforeRequest,
  isExtendableRecurrenceGroup,
} from '@/lib/recurrence-extension';
import {
  missionVolunteerGenderLabel,
  volunteerMatchesMissionGender,
  volunteerPastParticipleRetire,
} from '@/lib/mission-gender';
import {
  isDeletedMissionVisibleToVolunteer,
  isMissionPast,
  isMissionStartPassed,
} from '@/lib/mission-date';
import { computeVolunteerPresenceRollup } from '@/lib/volunteer-presence-rate';
import {
  isMissionVolunteerSlotsFull,
  volunteerIsNonMemberOnMembersOnlyMission,
  volunteerMayAccessMissionByCountry,
  volunteerMayViewFullMissionDetail,
} from '@/lib/mission-volunteer-visibility';
import { useAppStore } from '@/store/app-store';
import type { User } from '@/types';

type AddMode = 'registered' | 'external';

export default function MissionDetailScreen() {
  const navigation = useNavigation();
  const navRouter = useRouter();
  const { id, backTitle } = useLocalSearchParams<{
    id: string;
    backTitle?: string;
  }>();
  const missions = useAppStore((s) => s.missions);
  const candidatures = useAppStore((s) => s.candidatures);
  const currentUser = useAppStore((s) => s.currentUser);
  const memberAssociationIds = useAppStore((s) => s.memberAssociationIds);
  const memberAssoSet = useMemo(
    () => new Set(memberAssociationIds),
    [memberAssociationIds]
  );
  const applyToMission = useAppStore((s) => s.applyToMission);
  const deleteCandidature = useAppStore((s) => s.deleteCandidature);
  const sendMessage = useAppStore((s) => s.sendMessage);
  const updateCandidatureStatus = useAppStore((s) => s.updateCandidatureStatus);
  const searchUserByEmail = useAppStore((s) => s.searchUserByEmail);
  const addParticipant = useAppStore((s) => s.addParticipant);
  const requestRecurrenceExtension = useAppStore(
    (s) => s.requestRecurrenceExtension
  );
  const fetchRecurrenceExtensionPending = useAppStore(
    (s) => s.fetchRecurrenceExtensionPending
  );
  const cancelRecurrenceExtension = useAppStore(
    (s) => s.cancelRecurrenceExtension
  );
  const deleteMission = useAppStore((s) => s.deleteMission);
  const deleteMissionsByRecurrenceGroup = useAppStore(
    (s) => s.deleteMissionsByRecurrenceGroup
  );
  const setParticipantAttendanceOutcome = useAppStore(
    (s) => s.setParticipantAttendanceOutcome
  );
  const clearParticipantAttendanceOutcome = useAppStore(
    (s) => s.clearParticipantAttendanceOutcome
  );

  const [submitting, setSubmitting] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState<
    'idle' | 'mission' | 'series'
  >('idle');
  const [recurrenceExtendRequested, setRecurrenceExtendRequested] =
    useState(false);
  const [extendingRecurrence, setExtendingRecurrence] = useState(false);
  const [cancellingRecurrence, setCancellingRecurrence] = useState(false);

  const headerBackLabel =
    typeof backTitle === 'string' && backTitle.trim().length > 0
      ? backTitle.trim()
      : 'Accueil';

  useLayoutEffect(() => {
    navigation.setOptions({
      headerBackTitle: headerBackLabel,
      headerLeft: (props: NativeStackHeaderLeftProps) => (
        <HeaderBackButton
          {...props}
          onPress={() => {
            if (navRouter.canGoBack()) {
              navRouter.back();
            } else {
              navRouter.replace('/(tabs)');
            }
          }}
        />
      ),
    });
  }, [navigation, headerBackLabel, navRouter]);

  const recurrenceExtendEligible = useMemo(() => {
    const m = missions.find((x) => x.id === id);
    if (!m?.recurrenceGroupId || m.deletedAt) return false;
    const gm = missions.filter(
      (x) =>
        x.recurrenceGroupId === m.recurrenceGroupId && !x.deletedAt
    );
    if (gm.length < 2) return false;
    const sorted = [...gm].sort((a, b) => a.isoDate.localeCompare(b.isoDate));
    const lastIso = sorted[sorted.length - 1]!.isoDate;
    if (m.isoDate !== lastIso) return false;
    return isExtendableRecurrenceGroup(gm);
  }, [missions, id]);

  /** Quotidien / hebdo / mensuel (textes et seuil de matérialisation). */
  const extendRecurrenceKind = useMemo(() => {
    const m = missions.find((x) => x.id === id);
    if (!m?.recurrenceGroupId) return null;
    const gm = missions.filter(
      (x) =>
        x.recurrenceGroupId === m.recurrenceGroupId && !x.deletedAt
    );
    return detectRecurrenceKind(gm);
  }, [missions, id]);

  useFocusEffect(
    useCallback(() => {
      const m = missions.find((x) => x.id === id);
      if (!m?.recurrenceGroupId) return;
      void fetchRecurrenceExtensionPending(m.recurrenceGroupId).then(
        setRecurrenceExtendRequested
      );
    }, [id, missions, fetchRecurrenceExtensionPending])
  );

  const handleRequestRecurrenceExtend = useCallback(async () => {
    const m = missions.find((x) => x.id === id);
    const gid = m?.recurrenceGroupId;
    if (!gid) return;
    setExtendingRecurrence(true);
    const r = await requestRecurrenceExtension(gid);
    setExtendingRecurrence(false);
    if (r.success) {
      setRecurrenceExtendRequested(true);
    } else {
      Alert.alert(
        'Erreur',
        r.error ?? 'Impossible d\u2019enregistrer la demande.'
      );
    }
  }, [id, missions, requestRecurrenceExtension]);

  const handleCancelRecurrenceExtend = useCallback(() => {
    const m = missions.find((x) => x.id === id);
    const gid = m?.recurrenceGroupId;
    if (!gid) return;

    Alert.alert(
      'Annuler le prolongement ?',
      'La demande sera supprimée. Tu pourras en refaire une plus tard.',
      [
        { text: 'Non', style: 'cancel' },
        {
          text: 'Oui, annuler',
          style: 'destructive',
          onPress: async () => {
            setCancellingRecurrence(true);
            const r = await cancelRecurrenceExtension(gid);
            setCancellingRecurrence(false);
            if (r.success) {
              setRecurrenceExtendRequested(false);
            } else {
              Alert.alert(
                'Erreur',
                r.error ?? 'Impossible d\u2019annuler pour le moment.'
              );
            }
          },
        },
      ]
    );
  }, [id, missions, cancelRecurrenceExtension]);

  const [addMode, setAddMode] = useState<AddMode>('registered');
  const [searchEmail, setSearchEmail] = useState('');
  const [foundUser, setFoundUser] = useState<User | null>(null);
  const [searchDone, setSearchDone] = useState(false);
  const [searching, setSearching] = useState(false);
  const [externalName, setExternalName] = useState('');
  const [applyMessage, setApplyMessage] = useState('');
  const [withdrawParticipationOpen, setWithdrawParticipationOpen] =
    useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [attendanceMarkingId, setAttendanceMarkingId] = useState<string | null>(
    null
  );

  const headerHeight = useHeaderHeight();
  const scrollRef = useRef<ScrollView>(null);
  const scrollFieldIntoView = useCallback(() => {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 300);
  }, []);

  const mission = missions.find((m) => m.id === id);
  const { km: volunteerRoadKm, loading: volunteerRoadKmLoading } =
    useVolunteerRoadKm(mission, currentUser ?? null);

  const canVolunteerApplyByGender = useMemo(() => {
    if (!mission || !currentUser || currentUser.role !== 'benevole') {
      return true;
    }
    const c = candidatures.find(
      (x) => x.missionId === mission.id && x.volunteerId === currentUser.id
    );
    if (
      c?.status === 'annonce_retiree_par_association' ||
      c?.status === 'acceptee' ||
      c?.status === 'en_attente' ||
      c?.status === 'retiree_par_association'
    ) {
      return true;
    }
    return volunteerMatchesMissionGender(currentUser.gender, mission);
  }, [mission, currentUser, candidatures]);

  const myCandidature = useMemo(() => {
    if (!currentUser || !id) return null;
    return candidatures.find(
      (c) => c.missionId === id && c.volunteerId === currentUser.id
    ) ?? null;
  }, [candidatures, currentUser, id]);
  const alreadyApplied = myCandidature !== null;
  const isPending = myCandidature?.status === 'en_attente';
  const isRemovedByAsso =
    myCandidature?.status === 'retiree_par_association';
  const isAnnonceRetiree =
    myCandidature?.status === 'annonce_retiree_par_association';

  const acceptedCount = useMemo(
    () =>
      !id
        ? 0
        : candidatures.filter(
            (c) => c.missionId === id && c.status === 'acceptee'
          ).length,
    [candidatures, id]
  );

  const isAccepted = useMemo(() => {
    if (!currentUser || !id) return false;
    return candidatures.some(
      (c) =>
        c.missionId === id &&
        c.volunteerId === currentUser.id &&
        c.status === 'acceptee'
    );
  }, [candidatures, currentUser, id]);

  const isOwner = Boolean(
    mission && currentUser?.id === mission.associationId
  );

  const pendingCount = useMemo(
    () =>
      !id
        ? 0
        : candidatures.filter(
            (c) => c.missionId === id && c.status === 'en_attente'
          ).length,
    [candidatures, id]
  );

  const remainingSpots = mission
    ? mission.volunteersNeeded - acceptedCount
    : 0;

  const acceptedParticipants = useMemo(
    () =>
      !id
        ? []
        : candidatures.filter(
            (c) =>
              c.missionId === id &&
              (c.status === 'acceptee' ||
                c.status === 'annonce_retiree_par_association')
          ),
    [candidatures, id]
  );

  const presenceHintByVolunteerId = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of acceptedParticipants) {
      if (!p.volunteerId) continue;
      const r = computeVolunteerPresenceRollup(
        p.volunteerId,
        candidatures,
        missions
      );
      if (r.ratePercent != null && r.counted > 0) {
        map.set(
          p.volunteerId,
          `${r.ratePercent} % (${r.present} / ${r.counted})`
        );
      }
    }
    return map;
  }, [acceptedParticipants, candidatures, missions]);

  const canAccessChat = isOwner || isAccepted || isAnnonceRetiree;

  if (!mission) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Mission introuvable</Text>
      </View>
    );
  }

  if (
    currentUser?.role === 'benevole' &&
    !isOwner &&
    (myCandidature?.status === 'refusee' ||
      myCandidature?.status === 'retiree_par_association')
  ) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Mission non disponible</Text>
        <Text style={styles.unavailableText}>
          {myCandidature?.status === 'refusee'
            ? 'Ta candidature pour cette mission a été refusée. Tu ne peux plus consulter cette annonce.'
            : 'Tu as été retiré de cette mission par l\u2019association. Tu ne peux plus consulter cette annonce.'}
        </Text>
      </View>
    );
  }

  if (
    currentUser?.role === 'benevole' &&
    !isOwner &&
    volunteerIsNonMemberOnMembersOnlyMission(
      mission,
      currentUser,
      candidatures,
      memberAssoSet
    )
  ) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Mission non disponible</Text>
        <Text style={styles.unavailableText}>
          Cette annonce est réservée aux membres inscrits de cette association.
        </Text>
      </View>
    );
  }

  if (
    currentUser?.role === 'benevole' &&
    !isOwner &&
    !volunteerMayAccessMissionByCountry(
      mission,
      currentUser,
      candidatures,
      memberAssoSet
    )
  ) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Mission non disponible</Text>
        <Text style={styles.unavailableText}>
          Cette annonce est publiée dans un autre pays que celui indiqué sur
          ton profil. Tu ne peux consulter que les missions de ton pays.
        </Text>
      </View>
    );
  }

  const canViewDeletedAsVolunteer =
    isAccepted || isPending || isRemovedByAsso || isAnnonceRetiree;

  if (mission.deletedAt && !isOwner && !canViewDeletedAsVolunteer) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Annonce indisponible</Text>
        <Text style={styles.unavailableText}>
          Cette mission n&apos;est plus proposée.
        </Text>
      </View>
    );
  }

  if (
    currentUser?.role === 'benevole' &&
    !isOwner &&
    mission.deletedAt &&
    !isDeletedMissionVisibleToVolunteer(mission) &&
    canViewDeletedAsVolunteer
  ) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Fiche non disponible</Text>
        <Text style={styles.unavailableText}>
          Cette annonce supprimée n&apos;est plus accessible dans ton espace
          (délai de consultation écoulé).
        </Text>
      </View>
    );
  }

  if (
    currentUser?.role === 'benevole' &&
    !isOwner &&
    isMissionVolunteerSlotsFull(mission, candidatures) &&
    !volunteerMayViewFullMissionDetail(myCandidature)
  ) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Mission complète</Text>
        <Text style={styles.unavailableText}>
          Toutes les places sont pourvues. Cette annonce n&apos;est plus
          proposée aux nouveaux bénévoles.
        </Text>
      </View>
    );
  }

  if (
    currentUser?.role === 'benevole' &&
    !isOwner &&
    isMissionPast(mission) &&
    !volunteerMayViewFullMissionDetail(myCandidature)
  ) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Mission terminée</Text>
        <Text style={styles.unavailableText}>
          Le créneau de cette mission est passé. Elle n&apos;est plus ouverte
          aux candidatures.
        </Text>
      </View>
    );
  }

  const exemptVolunteerGenderMismatch =
    isAccepted || isPending || isAnnonceRetiree;

  if (
    currentUser?.role === 'benevole' &&
    !exemptVolunteerGenderMismatch &&
    !volunteerMatchesMissionGender(currentUser.gender, mission)
  ) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Annonce non disponible</Text>
        <Text style={styles.unavailableText}>
          Cette mission est réservée aux{' '}
          {mission.volunteerGender === 'hommes' ? 'hommes' : 'femmes'}. Elle
          n&apos;est pas proposée sur ton compte.
        </Text>
      </View>
    );
  }

  const confirmDeleteThisMission = () => {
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
              setDeleteLoading('mission');
              const r = await deleteMission(mission.id);
              setDeleteLoading('idle');
              if (r.success) {
                router.back();
              } else {
                Alert.alert('Erreur', r.error ?? 'Échec de la suppression.');
              }
            })();
          },
        },
      ]
    );
  };

  const confirmDeleteRecurrenceSeries = () => {
    const gid = mission.recurrenceGroupId;
    if (!gid) return;
    Alert.alert(
      'Veux-tu supprimer cette mission et les suivantes ?',
      'Cette mission et les suivantes seront retirées des annonces. Un message automatique sera envoyé dans chaque conversation concernant des bénévoles déjà acceptés.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Supprimer',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setDeleteLoading('series');
              const r = await deleteMissionsByRecurrenceGroup(
                gid,
                mission.isoDate
              );
              setDeleteLoading('idle');
              if (r.success) {
                router.back();
              } else {
                Alert.alert('Erreur', r.error ?? 'Échec de la suppression.');
              }
            })();
          },
        },
      ]
    );
  };

  const handleRemoveParticipant = (
    candidatureId: string,
    volunteerName: string
  ) => {
    if (isMissionStartPassed(mission)) {
      Alert.alert(
        'Action impossible',
        'La mission a déjà commencé : tu ne peux plus retirer un participant depuis la fiche.'
      );
      return;
    }
    Alert.alert(
      'Retirer le participant',
      `Retirer ${volunteerName} de cette mission ?`,
      [
        { text: 'Non', style: 'cancel' },
        {
          text: 'Retirer',
          style: 'destructive',
          onPress: async () => {
            setRemovingId(candidatureId);
            await updateCandidatureStatus(
              candidatureId,
              'retiree_par_association'
            );
            setRemovingId(null);
          },
        },
      ]
    );
  };

  const handleJoin = async () => {
    if (
      currentUser?.role === 'benevole' &&
      !volunteerMatchesMissionGender(currentUser.gender, mission)
    ) {
      Alert.alert(
        'Profil non concerné',
        mission.volunteerGender === 'hommes'
          ? 'Cette mission est réservée aux hommes.'
          : 'Cette mission est réservée aux femmes.'
      );
      return;
    }
    setSubmitting(true);
    const success = await applyToMission(mission.id, {
      message: applyMessage,
    });
    setSubmitting(false);

    if (success) {
      setApplyMessage('');
      Alert.alert(
        'Demande envoyée',
        'Ta demande de participation a bien été envoyée. Elle est en attente de validation par l\u2019association.\n\n' +
          'Tu peux la suivre dans \u00ab Mes demandes \u00bb, onglet \u00ab En attente \u00bb.',
        [
          {
            text: 'Voir \u00ab Mes demandes \u00bb',
            onPress: () => router.push('/mes-demandes'),
          },
          { text: 'OK', style: 'cancel' },
        ]
      );
    } else {
      Alert.alert(
        'Erreur',
        'Impossible d\u2019envoyer ta demande. Tu as peut-être déjà postulé.'
      );
    }
  };

  const handleSearchUser = async () => {
    if (!searchEmail.trim()) return;
    setSearching(true);
    setFoundUser(null);
    setSearchDone(false);
    const user = await searchUserByEmail(searchEmail.trim());
    setFoundUser(user);
    setSearchDone(true);
    setSearching(false);
  };

  const handleAddRegistered = async () => {
    if (!foundUser) return;
    setSubmitting(true);
    const ok = await addParticipant(
      mission.id,
      foundUser.id,
      `${foundUser.firstName} ${foundUser.lastName}`
    );
    setSubmitting(false);
    if (ok) {
      Alert.alert('Inscrit', `${foundUser.firstName} ${foundUser.lastName} a été inscrit(e) à la mission.`);
      setFoundUser(null);
      setSearchEmail('');
      setSearchDone(false);
    } else {
      Alert.alert('Erreur', 'Impossible d\u2019inscrire ce bénévole.');
    }
  };

  const handleAddExternal = async () => {
    if (!externalName.trim()) {
      Alert.alert('Champ requis', 'Indique le nom du participant.');
      return;
    }
    setSubmitting(true);
    const ok = await addParticipant(mission.id, null, externalName.trim());
    setSubmitting(false);
    if (ok) {
      Alert.alert('Ajouté', `${externalName.trim()} a été ajouté(e) à la mission.`);
      setExternalName('');
    } else {
      Alert.alert('Erreur', 'Impossible d\u2019ajouter ce participant.');
    }
  };

  const confirmWithdrawParticipation = async (optionalMessage: string) => {
    if (!myCandidature) return;
    if (isMissionStartPassed(mission)) {
      setWithdrawParticipationOpen(false);
      Alert.alert(
        'Action impossible',
        'La mission a déjà commencé ou est terminée : tu ne peux plus annuler ta participation depuis l\u2019app.'
      );
      return;
    }
    setSubmitting(true);
    try {
      if (optionalMessage) {
        const content = `Annulation de participation : ${optionalMessage}`;
        const sent = await sendMessage(mission.id, content);
        if (!sent.success) {
          Alert.alert(
            'Attention',
            'Ta participation sera annulée mais le message n\u2019a pas pu être envoyé à l\u2019association.'
          );
        }
      }
      const deleted = await deleteCandidature(myCandidature.id);
      if (!deleted) {
        Alert.alert('Erreur', 'Impossible d\u2019annuler ta participation.');
      }
    } finally {
      setSubmitting(false);
      setWithdrawParticipationOpen(false);
    }
  };

  return (
    <Fragment>
      <WithdrawParticipationModal
        visible={withdrawParticipationOpen}
        missionTitle={mission.title}
        onClose={() => {
          if (!submitting) setWithdrawParticipationOpen(false);
        }}
        onConfirm={confirmWithdrawParticipation}
        loading={submitting}
      />
    <KeyboardAvoidingView
      style={styles.kav}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={headerHeight}
    >
    <ScrollView
      ref={scrollRef}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <Text style={styles.title}>{mission.title}</Text>
      <Text style={styles.association}>{mission.associationName}</Text>

      {mission.deletedAt ? (
        <View style={styles.removedBanner}>
          <Text style={styles.removedBannerText}>
            Cette mission a été supprimée.
          </Text>
        </View>
      ) : null}

      <View style={styles.infoBox}>
        <Text style={styles.infoLabel}>Ville</Text>
        <Text style={styles.infoValue}>
          {mission.postalCode
            ? `${mission.city} (${mission.postalCode})`
            : mission.city}
        </Text>
      </View>

      {mission.address ? (
        <View style={styles.infoBox}>
          <Text style={styles.infoLabel}>Adresse exacte</Text>
          <Text style={styles.infoValue}>{mission.address}</Text>
        </View>
      ) : null}

      {currentUser?.role === 'benevole' &&
        accountShowsWalkingKm(currentUser) && (
        <View style={styles.infoBox}>
          <Text style={styles.infoLabel}>Distance depuis chez toi</Text>
          <Text style={styles.infoValue}>
            {volunteerRoadKmLoading
              ? 'Calcul en cours…'
              : volunteerRoadKm != null
                ? `${volunteerRoadKm} km (à pied)`
                : 'Non calculée (vérifie ton adresse dans ton profil).'}
          </Text>
        </View>
      )}

      <View style={styles.infoBox}>
        <Text style={styles.infoLabel}>Jour</Text>
        <Text style={styles.infoValue}>{mission.day}</Text>
      </View>

      <View style={styles.infoBox}>
        <Text style={styles.infoLabel}>Date</Text>
        <Text style={styles.infoValue}>{mission.date}</Text>
      </View>

      <View style={styles.infoBox}>
        <Text style={styles.infoLabel}>Horaire</Text>
        <Text style={styles.infoValue}>
          {mission.startTime} - {mission.endTime}
        </Text>
      </View>

      <View style={styles.infoBox}>
        <Text style={styles.infoLabel}>Bénévoles recherchés</Text>
        <Text style={styles.infoValue}>{mission.volunteersNeeded}</Text>
      </View>

      <View style={styles.infoBox}>
        <Text style={styles.infoLabel}>Participants</Text>
        <Text style={styles.infoValue}>
          {missionVolunteerGenderLabel(mission.volunteerGender)}
        </Text>
      </View>

      <View style={[styles.spotsBox, remainingSpots <= 0 && styles.spotsBoxFull]}>
        <Text style={[styles.spotsCount, remainingSpots <= 0 && styles.spotsCountFull]}>
          {remainingSpots > 0
            ? `${remainingSpots} place${remainingSpots > 1 ? 's' : ''} restante${remainingSpots > 1 ? 's' : ''}`
            : 'Complet'}
        </Text>
        <Text style={styles.spotsSub}>
          {acceptedCount}/{mission.volunteersNeeded} bénévole{mission.volunteersNeeded > 1 ? 's' : ''} inscrit{mission.volunteersNeeded > 1 ? 's' : ''}
        </Text>
      </View>

      {isOwner && !mission.deletedAt && pendingCount > 0 && (
        <TouchableOpacity
          style={styles.pendingBox}
          activeOpacity={0.75}
          onPress={() =>
            router.push({
              pathname: '/candidatures-en-attente',
              params: { missionId: mission.id },
            })
          }
          accessibilityRole="button"
          accessibilityLabel="Voir les candidatures en attente pour cette mission"
        >
          <Text style={styles.pendingText}>Candidatures en attente</Text>
          <Text style={styles.pendingHint}>Voir les candidatures ›</Text>
        </TouchableOpacity>
      )}

      <View style={styles.descriptionBox}>
        <Text style={styles.sectionTitle}>Description</Text>
        <Text style={styles.description}>{mission.description}</Text>
      </View>

      {isOwner && !mission.deletedAt && !isMissionPast(mission) && (
        <TouchableOpacity
          style={styles.editMissionButton}
          onPress={() =>
            router.push({
              pathname: '/publier-mission',
              params: { editId: mission.id },
            })
          }
          activeOpacity={0.8}
        >
          <Text style={styles.editMissionButtonText}>Modifier l&apos;annonce</Text>
        </TouchableOpacity>
      )}

      {isOwner && !mission.deletedAt && !isMissionPast(mission) && (
        <View style={styles.ownerDeleteActions}>
          <TouchableOpacity
            style={[
              styles.deleteMissionBtn,
              deleteLoading === 'mission' && styles.deleteActionDisabled,
            ]}
            onPress={confirmDeleteThisMission}
            disabled={deleteLoading !== 'idle'}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Supprimer l'annonce, demande de confirmation"
          >
            {deleteLoading === 'mission' ? (
              <ActivityIndicator color="#DC2626" size="small" />
            ) : (
              <Text style={styles.deleteMissionBtnText}>
                Supprimer l&apos;annonce
              </Text>
            )}
          </TouchableOpacity>
          {mission.recurrenceGroupId ? (
            <TouchableOpacity
              style={[
                styles.deleteSeriesBtn,
                deleteLoading === 'series' && styles.deleteActionDisabled,
              ]}
              onPress={confirmDeleteRecurrenceSeries}
              disabled={deleteLoading !== 'idle'}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Supprimer cette mission et les suivantes dans la série, demande de confirmation"
            >
              {deleteLoading === 'series' ? (
                <ActivityIndicator color="#991B1B" size="small" />
              ) : (
                <Text style={styles.deleteSeriesBtnText}>
                  Supprimer cette mission et les suivantes
                </Text>
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      )}

      {isOwner && !mission.deletedAt && recurrenceExtendEligible && (
        <View style={styles.extendRecurrenceWrap}>
          <TouchableOpacity
            style={[
              styles.extendRecurrenceButton,
              recurrenceExtendRequested && styles.extendRecurrenceButtonUsed,
            ]}
            onPress={handleRequestRecurrenceExtend}
            disabled={recurrenceExtendRequested || extendingRecurrence}
            activeOpacity={recurrenceExtendRequested ? 1 : 0.85}
            accessibilityRole="button"
            accessibilityState={{
              disabled: recurrenceExtendRequested || extendingRecurrence,
            }}
            accessibilityLabel={
              recurrenceExtendRequested
                ? 'Prolongement de la série déjà demandé'
                : 'Prolonger la série (12 prochaines dates)'
            }
          >
            {extendingRecurrence ? (
              <ActivityIndicator
                color={recurrenceExtendRequested ? '#6b7280' : '#ffffff'}
              />
            ) : (
              <>
                <Text
                  style={[
                    styles.extendRecurrenceButtonText,
                    recurrenceExtendRequested &&
                      styles.extendRecurrenceButtonTextUsed,
                  ]}
                >
                  {recurrenceExtendRequested
                    ? 'Prolongement enregistré'
                    : 'Prolonger (12 prochaines dates)'}
                </Text>
                <Text
                  style={[
                    styles.extendRecurrenceHint,
                    recurrenceExtendRequested && styles.extendRecurrenceHintUsed,
                  ]}
                >
                  {extendRecurrenceKind
                    ? recurrenceExtendRequested
                      ? getExtensionHintAfterRequest(extendRecurrenceKind)
                      : getExtensionHintBeforeRequest(extendRecurrenceKind)
                    : ''}
                </Text>
              </>
            )}
          </TouchableOpacity>

          {recurrenceExtendRequested && !extendingRecurrence && (
            <TouchableOpacity
              style={styles.extendRecurrenceCancelBtn}
              onPress={handleCancelRecurrenceExtend}
              disabled={cancellingRecurrence}
              accessibilityRole="button"
              accessibilityLabel="Annuler la demande de prolongement"
            >
              {cancellingRecurrence ? (
                <ActivityIndicator color="#B91C1C" size="small" />
              ) : (
                <Text style={styles.extendRecurrenceCancelText}>
                  Annuler la demande
                </Text>
              )}
            </TouchableOpacity>
          )}
        </View>
      )}

      {isOwner && acceptedParticipants.length > 0 && (
        <View style={styles.participantsSection}>
          <Text style={styles.sectionTitle}>
            Participants inscrits ({acceptedParticipants.length})
          </Text>
          <Text style={styles.participantsSectionHint}>
            Après le début de la mission, indique qui était présent ou absent
            pour suivre le taux de présence de chaque bénévole inscrit.
          </Text>
          {acceptedParticipants.map((p) => (
            <View key={p.id} style={styles.participantRow}>
              <View style={styles.participantCol}>
                <Text style={styles.participantName}>
                  {p.volunteerName}
                  {!p.volunteerId ? ' (externe)' : ''}
                </Text>
                {p.volunteerId &&
                presenceHintByVolunteerId.has(p.volunteerId) ? (
                  <Text style={styles.participantPresenceHint}>
                    Taux de présence (historique) :{' '}
                    {presenceHintByVolunteerId.get(p.volunteerId)}
                  </Text>
                ) : null}
                {isOwner && p.volunteerId && isMissionStartPassed(mission) ? (
                  <View style={styles.participantAttendanceBlock}>
                    {p.attendanceOutcome == null ? (
                      <Text style={styles.participantAttendancePrompt}>
                        Pointage jour J :
                      </Text>
                    ) : (
                      <Text style={styles.participantAttendanceDone}>
                        {p.attendanceOutcome === 'present'
                          ? 'Pointage : présent'
                          : 'Pointage : absent (impacte le taux de présence)'}
                      </Text>
                    )}
                    {attendanceMarkingId === p.id ? (
                      <ActivityIndicator color="#000000" size="small" />
                    ) : p.attendanceOutcome == null ? (
                      <View style={styles.participantAttendanceBtns}>
                        <TouchableOpacity
                          style={styles.attendanceBtnPresent}
                          onPress={async () => {
                            setAttendanceMarkingId(p.id);
                            const ok =
                              await setParticipantAttendanceOutcome(
                                p.id,
                                'present'
                              );
                            setAttendanceMarkingId(null);
                            if (!ok) {
                              Alert.alert('Erreur', 'Pointage impossible.');
                            }
                          }}
                        >
                          <Text style={styles.attendanceBtnPresentText}>
                            Présent
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.attendanceBtnAbsent}
                          onPress={async () => {
                            setAttendanceMarkingId(p.id);
                            const ok =
                              await setParticipantAttendanceOutcome(
                                p.id,
                                'absent'
                              );
                            setAttendanceMarkingId(null);
                            if (!ok) {
                              Alert.alert('Erreur', 'Pointage impossible.');
                            }
                          }}
                        >
                          <Text style={styles.attendanceBtnAbsentText}>
                            Absent
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <TouchableOpacity
                        onPress={() => {
                          Alert.alert(
                            'Modifier le pointage ?',
                            'Tu peux corriger si tu t’es trompé.',
                            [
                              { text: 'Annuler', style: 'cancel' },
                              {
                                text: 'Effacer le pointage',
                                style: 'destructive',
                                onPress: async () => {
                                  const ok =
                                    await clearParticipantAttendanceOutcome(
                                      p.id
                                    );
                                  if (!ok) {
                                    Alert.alert(
                                      'Erreur',
                                      'Modification impossible.'
                                    );
                                  }
                                },
                              },
                            ]
                          );
                        }}
                      >
                        <Text style={styles.attendanceCorrectLink}>
                          Modifier le pointage
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : null}
              </View>
              {removingId === p.id ? (
                <ActivityIndicator color="#EF4444" size="small" />
              ) : !mission.deletedAt && !isMissionStartPassed(mission) ? (
                <TouchableOpacity
                  onPress={() =>
                    handleRemoveParticipant(p.id, p.volunteerName)
                  }
                >
                  <Text style={styles.removeLink}>Retirer</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ))}
        </View>
      )}

      {isOwner && !mission.deletedAt && !isMissionPast(mission) ? (
        <View style={styles.addSection}>
          <Text style={styles.sectionTitle}>Inscrire un participant</Text>

          <View style={styles.modeToggle}>
            <TouchableOpacity
              style={[styles.modeBtn, addMode === 'registered' && styles.modeBtnActive]}
              onPress={() => { setAddMode('registered'); setFoundUser(null); setSearchDone(false); }}
            >
              <Text style={[styles.modeBtnText, addMode === 'registered' && styles.modeBtnTextActive]}>
                Bénévole inscrit
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modeBtn, addMode === 'external' && styles.modeBtnActive]}
              onPress={() => setAddMode('external')}
            >
              <Text style={[styles.modeBtnText, addMode === 'external' && styles.modeBtnTextActive]}>
                Participant externe
              </Text>
            </TouchableOpacity>
          </View>

          {addMode === 'registered' ? (
            <View>
              <View style={styles.searchRow}>
                <TextInput
                  style={styles.searchInput}
                  placeholder="Email du bénévole"
                  value={searchEmail}
                  onChangeText={(t) => { setSearchEmail(t); setSearchDone(false); setFoundUser(null); }}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
                <TouchableOpacity
                  style={[styles.searchBtn, searching && styles.buttonDisabled]}
                  onPress={handleSearchUser}
                  disabled={searching}
                >
                  {searching ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Text style={styles.searchBtnText}>Rechercher</Text>
                  )}
                </TouchableOpacity>
              </View>

              {foundUser && (
                <View style={styles.foundUserBox}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.foundUserName}>
                      {foundUser.firstName} {foundUser.lastName}
                    </Text>
                    <Text style={styles.foundUserEmail}>{foundUser.email}</Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.addBtn, submitting && styles.buttonDisabled]}
                    onPress={handleAddRegistered}
                    disabled={submitting}
                  >
                    {submitting ? (
                      <ActivityIndicator color="#fff" size="small" />
                    ) : (
                      <Text style={styles.addBtnText}>Inscrire</Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}

              {searchDone && !foundUser && (
                <Text style={styles.notFoundText}>
                  Aucun bénévole trouvé avec cet email
                </Text>
              )}
            </View>
          ) : (
            <View>
              <TextInput
                style={styles.input}
                placeholder="Nom du participant"
                value={externalName}
                onChangeText={setExternalName}
              />
              <TouchableOpacity
                style={[styles.addBtn, submitting && styles.buttonDisabled]}
                onPress={handleAddExternal}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.addBtnText}>Ajouter</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>
      ) : currentUser?.role === 'benevole' ? (
        alreadyApplied ? (
          <View>
            <View
              style={[
                styles.appliedBox,
                isRemovedByAsso && styles.appliedBoxRemoved,
              ]}
            >
              <Text
                style={[
                  styles.appliedText,
                  isRemovedByAsso && styles.appliedTextRemoved,
                ]}
              >
                {isPending
                  ? 'Demande envoyée, en attente de réponse'
                  : isRemovedByAsso
                    ? `Tu as été ${volunteerPastParticipleRetire(currentUser?.gender)} de cette mission par l\u2019association. Tu ne peux pas envoyer une nouvelle candidature pour cette mission.`
                    : isAnnonceRetiree
                      ? 'Cette mission a été supprimée.'
                      : myCandidature?.status === 'acceptee'
                        ? 'Candidature acceptée'
                        : 'Candidature refusée — tu ne peux pas renouveler ta demande pour cette mission.'}
              </Text>
            </View>
            {isPending && !!myCandidature?.volunteerMessage?.trim() && (
              <View style={styles.myMessageBox}>
                <Text style={styles.myMessageLabel}>
                  Message envoyé avec ta demande
                </Text>
                <Text style={styles.myMessageText}>
                  {myCandidature.volunteerMessage}
                </Text>
              </View>
            )}
            {isPending && (
              <TouchableOpacity
                style={[styles.withdrawButton, submitting && styles.buttonDisabled]}
                onPress={() => {
                  Alert.alert(
                    'Retirer la candidature',
                    'Annuler ta demande pour cette mission ?',
                    [
                      { text: 'Non', style: 'cancel' },
                      {
                        text: 'Oui, retirer',
                        style: 'destructive',
                        onPress: async () => {
                          setSubmitting(true);
                          await deleteCandidature(myCandidature!.id);
                          setSubmitting(false);
                        },
                      },
                    ]
                  );
                }}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color="#EF4444" />
                ) : (
                  <Text style={styles.withdrawButtonText}>
                    Retirer ma candidature
                  </Text>
                )}
              </TouchableOpacity>
            )}
            {myCandidature?.status === 'acceptee' &&
            !isMissionStartPassed(mission) ? (
              <TouchableOpacity
                style={[styles.withdrawButton, submitting && styles.buttonDisabled]}
                onPress={() => setWithdrawParticipationOpen(true)}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color="#EF4444" />
                ) : (
                  <Text style={styles.withdrawButtonText}>
                    Annuler ma participation
                  </Text>
                )}
              </TouchableOpacity>
            ) : null}
            {myCandidature?.status === 'acceptee' &&
            myCandidature &&
            isMissionStartPassed(mission) ? (
              <View style={styles.attendanceCommitBox}>
                <Text style={styles.attendanceCommitTitle}>
                  {isMissionPast(mission)
                    ? 'Pointage (mission terminée)'
                    : 'Pointage de présence'}
                </Text>
                <Text style={styles.attendanceCommitHint}>
                  {myCandidature.attendanceOutcome === 'present'
                    ? isMissionPast(mission)
                      ? 'L\u2019association indique que tu étais présent. Cela est pris en compte dans ton taux de présence.'
                      : 'L\u2019association indique que tu es présent. Cela sera pris en compte dans ton taux de présence une fois le créneau terminé.'
                    : myCandidature.attendanceOutcome === 'absent'
                      ? isMissionPast(mission)
                        ? 'L\u2019association indique que tu étais absent. Cela est pris en compte dans ton taux de présence.'
                        : 'L\u2019association indique que tu es absent. Cela sera pris en compte dans ton taux de présence une fois le créneau terminé.'
                      : isMissionPast(mission)
                        ? 'L\u2019association n\u2019a pas encore indiqué si tu étais présent ou absent sur ce créneau.'
                        : 'Après le début du créneau, l\u2019association pourra indiquer si tu étais présent ou absent.'}
                </Text>
                {!isMissionPast(mission) ? (
                  <Text style={styles.attendanceCommitFootnote}>
                    Après le début du créneau, tu ne peux plus annuler ta
                    participation depuis l\u2019application. Pour un imprévu,
                    contacte l\u2019association via la messagerie.
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : !mission.deletedAt ? (
          <View>
            {isMissionStartPassed(mission) &&
            !isMissionPast(mission) &&
            !isMissionVolunteerSlotsFull(mission, candidatures) ? (
              <View style={styles.lateSignupBanner}>
                <Text style={styles.lateSignupBannerText}>
                  La mission a commencé : tu peux encore postuler tant qu&apos;il
                  reste des places et que le créneau n&apos;est pas terminé.
                </Text>
              </View>
            ) : null}
            <Text style={styles.messageLabel}>
              Message pour l&apos;association (optionnel)
            </Text>
            <Text style={styles.messageHint}>
              Précise par exemple tes disponibilités ou contraintes (max. 500 caractères).
            </Text>
            <TextInput
              style={[styles.input, styles.applyMessageInput]}
              placeholder="Ex : je ne suis disponible qu&apos;1h sur le créneau…"
              placeholderTextColor="#999999"
              value={applyMessage}
              onChangeText={setApplyMessage}
              onFocus={scrollFieldIntoView}
              multiline
              maxLength={500}
              editable={canVolunteerApplyByGender}
            />
            {!canVolunteerApplyByGender && (
              <Text style={styles.genderMismatchHint}>
                {mission.volunteerGender === 'hommes'
                  ? 'Cette mission est réservée aux hommes.'
                  : 'Cette mission est réservée aux femmes.'}
              </Text>
            )}
            <TouchableOpacity
              style={[
                styles.button,
                (submitting || !canVolunteerApplyByGender) &&
                  styles.buttonDisabled,
              ]}
              onPress={handleJoin}
              disabled={submitting || !canVolunteerApplyByGender}
            >
              {submitting ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.buttonText}>Envoyer ma demande</Text>
              )}
            </TouchableOpacity>
          </View>
        ) : null
      )
      : null}

      {canAccessChat && (
        <TouchableOpacity
          style={styles.chatButton}
          onPress={() =>
            router.push({
              pathname: '/mission-chat',
              params: {
                missionId: mission.id,
                missionTitle: mission.title,
                backTitle: 'Détail',
              },
            })
          }
        >
          <Text style={styles.chatButtonText}>Messagerie de la mission</Text>
        </TouchableOpacity>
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
  unavailableText: {
    fontSize: 16,
    color: '#555555',
    lineHeight: 24,
    marginTop: 8,
  },
  association: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333333',
    marginBottom: 20,
  },
  removedBanner: {
    backgroundColor: '#FEF3C7',
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#FBBF24',
  },
  removedBannerText: {
    fontSize: 15,
    color: '#92400E',
    lineHeight: 22,
  },
  infoBox: {
    backgroundColor: '#f5f5f5',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  infoLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#666666',
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  infoValue: {
    fontSize: 17,
    color: '#000000',
    fontWeight: '500',
  },
  spotsBox: {
    backgroundColor: '#EEF2FF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  spotsBoxFull: {
    backgroundColor: '#FEF2F2',
  },
  spotsCount: {
    fontSize: 16,
    fontWeight: '700',
    color: '#6366F1',
  },
  spotsCountFull: {
    color: '#EF4444',
  },
  spotsSub: {
    fontSize: 13,
    color: '#666666',
  },
  pendingBox: {
    backgroundColor: '#FEF3C7',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#FCD34D',
  },
  pendingText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#92400E',
  },
  pendingHint: {
    fontSize: 13,
    fontWeight: '600',
    color: '#B45309',
    marginTop: 4,
  },
  descriptionBox: {
    backgroundColor: '#f5f5f5',
    borderRadius: 16,
    padding: 16,
    marginTop: 8,
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 10,
    color: '#000000',
  },
  description: {
    fontSize: 16,
    color: '#444444',
    lineHeight: 24,
  },
  editMissionButton: {
    backgroundColor: '#ffffff',
    borderWidth: 2,
    borderColor: '#6366F1',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 20,
  },
  editMissionButtonText: {
    color: '#6366F1',
    fontSize: 16,
    fontWeight: '700',
  },
  ownerDeleteActions: {
    gap: 8,
    marginBottom: 16,
  },
  deleteMissionBtn: {
    borderWidth: 1,
    borderColor: '#DC2626',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  deleteMissionBtnText: {
    color: '#DC2626',
    fontWeight: '600',
    fontSize: 15,
  },
  deleteSeriesBtn: {
    borderWidth: 1,
    borderColor: '#991B1B',
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  deleteSeriesBtnText: {
    color: '#991B1B',
    fontWeight: '600',
    fontSize: 15,
  },
  deleteActionDisabled: {
    opacity: 0.6,
  },
  extendRecurrenceWrap: {
    marginBottom: 16,
  },
  extendRecurrenceButton: {
    backgroundColor: '#6366F1',
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  extendRecurrenceButtonUsed: {
    backgroundColor: '#e5e7eb',
    borderWidth: 1,
    borderColor: '#d1d5db',
  },
  extendRecurrenceButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  extendRecurrenceButtonTextUsed: {
    color: '#6b7280',
  },
  extendRecurrenceHint: {
    marginTop: 8,
    fontSize: 13,
    lineHeight: 18,
    color: 'rgba(255,255,255,0.92)',
    textAlign: 'center',
  },
  extendRecurrenceHintUsed: {
    color: '#6b7280',
  },
  extendRecurrenceCancelBtn: {
    marginTop: 10,
    paddingVertical: 8,
    alignItems: 'center',
  },
  extendRecurrenceCancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#B91C1C',
    textDecorationLine: 'underline',
  },
  messageLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#222222',
    marginBottom: 6,
  },
  messageHint: {
    fontSize: 13,
    color: '#666666',
    marginBottom: 8,
    lineHeight: 18,
  },
  applyMessageInput: {
    minHeight: 88,
    textAlignVertical: 'top',
    marginBottom: 14,
  },
  myMessageBox: {
    marginTop: 12,
    padding: 12,
    backgroundColor: '#F3F4F6',
    borderRadius: 10,
  },
  myMessageLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#6B7280',
    marginBottom: 6,
    textTransform: 'uppercase',
  },
  myMessageText: {
    fontSize: 14,
    color: '#374151',
    lineHeight: 20,
  },
  button: {
    backgroundColor: '#000000',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  genderMismatchHint: {
    fontSize: 14,
    color: '#B45309',
    fontWeight: '600',
    marginBottom: 12,
    lineHeight: 20,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  chatButton: {
    backgroundColor: '#6366F1',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 12,
  },
  chatButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  withdrawButton: {
    marginTop: 10,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  withdrawButtonText: {
    color: '#EF4444',
    fontSize: 15,
    fontWeight: '600',
  },
  lateSignupBanner: {
    backgroundColor: '#FEF3C7',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#FBBF24',
  },
  lateSignupBannerText: {
    fontSize: 14,
    color: '#92400E',
    lineHeight: 20,
    fontWeight: '600',
  },
  appliedBox: {
    backgroundColor: '#f0f9f4',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  appliedBoxRemoved: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  appliedText: {
    color: '#10B981',
    fontSize: 16,
    fontWeight: '600',
  },
  appliedTextRemoved: {
    color: '#991B1B',
    textAlign: 'center',
  },
  participantsSection: {
    backgroundColor: '#f5f5f5',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
  },
  participantsSectionHint: {
    fontSize: 13,
    color: '#555555',
    lineHeight: 19,
    marginBottom: 12,
  },
  participantRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e5e5',
    gap: 12,
  },
  participantCol: {
    flex: 1,
    minWidth: 0,
  },
  participantName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#000000',
  },
  participantPresenceHint: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 4,
    lineHeight: 17,
  },
  participantAttendanceBlock: {
    marginTop: 10,
    gap: 8,
  },
  participantAttendancePrompt: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
  },
  participantAttendanceDone: {
    fontSize: 13,
    color: '#0f172a',
    lineHeight: 18,
  },
  participantAttendanceBtns: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  attendanceBtnPresent: {
    backgroundColor: '#166534',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  attendanceBtnPresentText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 13,
  },
  attendanceBtnAbsent: {
    backgroundColor: '#fecaca',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ef4444',
  },
  attendanceBtnAbsentText: {
    color: '#991b1b',
    fontWeight: '600',
    fontSize: 13,
  },
  attendanceCorrectLink: {
    fontSize: 13,
    fontWeight: '600',
    color: '#6366F1',
    textDecorationLine: 'underline',
  },
  attendanceCommitBox: {
    backgroundColor: '#f0fdf4',
    borderRadius: 14,
    padding: 14,
    marginTop: 14,
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  attendanceCommitTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#14532d',
    marginBottom: 6,
  },
  attendanceCommitHint: {
    fontSize: 13,
    color: '#166534',
    lineHeight: 19,
    marginBottom: 8,
  },
  attendanceCommitFootnote: {
    fontSize: 12,
    color: '#15803d',
    lineHeight: 17,
    fontStyle: 'italic',
  },
  removeLink: {
    fontSize: 14,
    fontWeight: '600',
    color: '#EF4444',
  },
  addSection: {
    backgroundColor: '#f5f5f5',
    borderRadius: 16,
    padding: 16,
    marginBottom: 8,
  },
  modeToggle: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#e3e3e3',
  },
  modeBtnActive: {
    backgroundColor: '#000000',
  },
  modeBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#333333',
  },
  modeBtnTextActive: {
    color: '#ffffff',
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    borderWidth: 1,
    borderColor: '#ddd',
  },
  searchBtn: {
    backgroundColor: '#6366F1',
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchBtnText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 14,
  },
  foundUserBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EEF2FF',
    borderRadius: 12,
    padding: 14,
    gap: 12,
  },
  foundUserName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#000000',
  },
  foundUserEmail: {
    fontSize: 13,
    color: '#666666',
    marginTop: 2,
  },
  notFoundText: {
    textAlign: 'center',
    color: '#EF4444',
    fontSize: 14,
    fontWeight: '500',
  },
  input: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    borderWidth: 1,
    borderColor: '#ddd',
    marginBottom: 10,
  },
  addBtn: {
    backgroundColor: '#000000',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 4,
  },
  addBtnText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 15,
  },
});
