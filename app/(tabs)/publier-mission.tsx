import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useHeaderHeight } from '@react-navigation/elements';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AddressAutocomplete } from '@/components/AddressAutocomplete';
import {
  MIN_FRANCE_ADDRESS_QUERY_LENGTH,
  searchFrenchAddresses,
} from '@/lib/fr-postal-search';
import {
  isMissionPast,
  isMissionStartDateTimeInPast,
  isMissionStartPassed,
} from '@/lib/mission-date';
import { MISSION_TIME_SLOTS } from '@/lib/mission-time-slots';
import { RECURRENCE_BATCH_INITIAL } from '@/lib/recurrence-extension';
import { useAppStore } from '@/store/app-store';
import type {
  AssociationMemberPreview,
  Mission,
  MissionVisibility,
  MissionVolunteerGender,
} from '@/types';

const VOLUNTEER_GENDER_OPTIONS: {
  key: MissionVolunteerGender;
  label: string;
}[] = [
  { key: 'mixte', label: 'Non précisé' },
  { key: 'hommes', label: 'Hommes' },
  { key: 'femmes', label: 'Femmes' },
];

const FRENCH_DAYS = [
  'Dimanche', 'Lundi', 'Mardi', 'Mercredi',
  'Jeudi', 'Vendredi', 'Samedi',
];

type RecurrenceType = 'none' | 'daily' | 'weekly' | 'monthly';

const RECURRENCE_OPTIONS: { key: RecurrenceType; label: string }[] = [
  { key: 'none', label: 'Ponctuelle' },
  { key: 'daily', label: 'Chaque jour' },
  { key: 'weekly', label: 'Chaque semaine' },
  { key: 'monthly', label: 'Chaque mois' },
];

const WEEKDAY_OPTIONS = [
  { key: 1, label: 'Lundi' },
  { key: 2, label: 'Mardi' },
  { key: 3, label: 'Mercredi' },
  { key: 4, label: 'Jeudi' },
  { key: 5, label: 'Vendredi' },
  { key: 6, label: 'Samedi' },
  { key: 0, label: 'Dimanche' },
];

const MAX_OCCURRENCES = 52;

function computeMoment(startTime: string): Mission['moment'] {
  const hour = parseInt(startTime.split(':')[0], 10);
  if (hour < 12) return 'matin';
  if (hour < 18) return 'apres-midi';
  return 'soir';
}

function formatDateInfo(d: Date) {
  const isoDate = [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
  const frenchDate = d.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const dayName = FRENCH_DAYS[d.getDay()];
  return { isoDate, frenchDate, dayName };
}

function startOfLocalToday(): Date {
  const x = new Date();
  x.setHours(0, 0, 0, 0);
  return x;
}

/** Créneaux déjà passés pour une mission ponctuelle (date + heure actuelle). Réservé à la création. */
function isPonctuelleStartSlotInPast(
  missionDate: Date | null,
  recurrence: RecurrenceType,
  slot: string,
  enabled: boolean
): boolean {
  if (
    !enabled ||
    !missionDate ||
    recurrence !== 'none'
  ) {
    return false;
  }
  const { isoDate } = formatDateInfo(missionDate);
  return isMissionStartDateTimeInPast(isoDate, slot);
}

function timeToMinutes(hhmm: string): number | null {
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Plage sur plusieurs dates (récap) : pas de contrainte sur les heures si endIso > startIso.
 * Si endIso < startIso : incohérent.
 * Même date ISO : toute paire d’horaires valide est acceptée — si fin ≤ début à l’horloge,
 * la fin est le lendemain (créneau à cheval sur minuit), aligné avec {@link getEndTimeSlotOptions}.
 */
function associationMemberRowLabel(m: AssociationMemberPreview): string {
  const u = m.username?.trim();
  if (u) return `@${u}`;
  const name = `${m.firstName} ${m.lastName}`.trim();
  return name || 'Membre';
}

function timesConsistentWithDates(
  startIso: string,
  endIso: string,
  startTime: string,
  endTime: string
): boolean {
  if (startIso < endIso) return true;
  if (startIso > endIso) return false;
  const sm = timeToMinutes(startTime);
  const em = timeToMinutes(endTime);
  return sm !== null && em !== null;
}

type EndTimeSlotOption = { value: string; label: string; key: string };

/**
 * Premiers créneaux : début + 30 min jusqu’à 23:30 le jour J, puis le lendemain
 * (00:00 → jusqu’à l’heure de début incl.) avec le libellé « (lendemain) ».
 */
function getEndTimeSlotOptions(startTime: string): EndTimeSlotOption[] {
  const sm = timeToMinutes(startTime);
  if (sm === null) {
    return MISSION_TIME_SLOTS.map((t) => ({
      value: t,
      label: t,
      key: t,
    }));
  }
  const minEndSameDay = sm + 30;
  const sameDay: EndTimeSlotOption[] = [];
  for (const t of MISSION_TIME_SLOTS) {
    const tm = timeToMinutes(t);
    if (tm === null) continue;
    if (tm >= minEndSameDay) {
      sameDay.push({ value: t, label: t, key: `d0-${t}` });
    }
  }
  const nextDay: EndTimeSlotOption[] = [];
  for (const t of MISSION_TIME_SLOTS) {
    const tm = timeToMinutes(t);
    if (tm === null) continue;
    if (tm <= sm) {
      const label = `${t} (lendemain)`;
      nextDay.push({ value: t, label, key: `d1-${t}` });
    }
  }
  return [...sameDay, ...nextDay];
}

/** Libellé du bouton : précise le lendemain si la fin tombe après minuit (horloge ≤ début). */
function endTimeSummaryLabel(endTime: string, startTime: string): string {
  if (!endTime) return '';
  const sm = timeToMinutes(startTime);
  const em = timeToMinutes(endTime);
  if (sm === null || em === null) return endTime;
  if (em <= sm) return `${endTime} (lendemain)`;
  return endTime;
}

function generateDates(
  startDate: Date,
  endDate: Date,
  recurrence: RecurrenceType,
  weekday?: number,
  monthDay?: number
): Date[] {
  if (recurrence === 'none') return [new Date(startDate)];

  const dates: Date[] = [];
  const end = new Date(endDate);
  end.setHours(23, 59, 59);

  if (recurrence === 'daily') {
    const cur = new Date(startDate);
    while (cur <= end && dates.length < MAX_OCCURRENCES) {
      dates.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
  } else if (recurrence === 'weekly' && weekday !== undefined) {
    const cur = new Date(startDate);
    while (cur.getDay() !== weekday) cur.setDate(cur.getDate() + 1);
    while (cur <= end && dates.length < MAX_OCCURRENCES) {
      dates.push(new Date(cur));
      cur.setDate(cur.getDate() + 7);
    }
  } else if (recurrence === 'monthly' && monthDay !== undefined) {
    const cur = new Date(startDate.getFullYear(), startDate.getMonth(), monthDay);
    if (cur < startDate) cur.setMonth(cur.getMonth() + 1);
    while (cur <= end && dates.length < MAX_OCCURRENCES) {
      if (cur.getDate() === monthDay) {
        dates.push(new Date(cur));
      }
      cur.setMonth(cur.getMonth() + 1);
      cur.setDate(monthDay);
    }
  }

  return dates;
}

export default function PublishScreen() {
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const headerHeight = useHeaderHeight();
  const scrollRef = useRef<ScrollView>(null);
  const descriptionSectionY = useRef(0);
  const locationBlurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [locationFieldFocus, setLocationFieldFocus] = useState<
    'city' | 'postal' | null
  >(null);
  const [debouncedCityQ, setDebouncedCityQ] = useState('');
  const [debouncedPostalQ, setDebouncedPostalQ] = useState('');
  const { editId: editIdRaw } = useLocalSearchParams<{
    editId?: string | string[];
  }>();
  const editIdResolved = Array.isArray(editIdRaw) ? editIdRaw[0] : editIdRaw;
  const editId =
    typeof editIdResolved === 'string' && editIdResolved.trim().length > 0
      ? editIdResolved.trim()
      : undefined;

  const addMission = useAppStore((s) => s.addMission);
  const addMissions = useAppStore((s) => s.addMissions);
  const fetchAssociationMembers = useAppStore(
    (s) => s.fetchAssociationMembers
  );
  const updateMission = useAppStore((s) => s.updateMission);
  const deleteMission = useAppStore((s) => s.deleteMission);
  const deleteMissionsByRecurrenceGroup = useAppStore(
    (s) => s.deleteMissionsByRecurrenceGroup
  );
  const missions = useAppStore((s) => s.missions);
  const currentUser = useAppStore((s) => s.currentUser);

  const isAssoFrance =
    (currentUser?.addressScope ?? 'france') !== 'international';
  const associationProfileCountry =
    currentUser?.associationCountry?.trim() ?? '';

  const missionToEdit = useMemo(
    () => (editId ? missions.find((m) => m.id === editId) ?? null : null),
    [editId, missions]
  );
  const isEditMode = Boolean(editId && missionToEdit);

  /** Créneau commencé mais pas terminé : seul le nombre de bénévoles est modifiable. */
  const editVolunteersOnly = useMemo(
    () =>
      Boolean(
        isEditMode &&
          missionToEdit &&
          !missionToEdit.deletedAt &&
          isMissionStartPassed(missionToEdit) &&
          !isMissionPast(missionToEdit)
      ),
    [isEditMode, missionToEdit]
  );

  const [title, setTitle] = useState('');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [address, setAddress] = useState('');
  const [useAssociationAddress, setUseAssociationAddress] = useState(false);
  const showFrancePlaceAssist =
    !useAssociationAddress && isAssoFrance;
  const [date, setDate] = useState<Date | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [showStartTimeOptions, setShowStartTimeOptions] = useState(false);
  const [showEndTimeOptions, setShowEndTimeOptions] = useState(false);
  const [volunteers, setVolunteers] = useState('');
  const [volunteerGender, setVolunteerGender] =
    useState<MissionVolunteerGender>('mixte');
  const [membersOnlyMission, setMembersOnlyMission] = useState(false);
  const [assocMembersPick, setAssocMembersPick] = useState<
    AssociationMemberPreview[]
  >([]);
  const [assocMembersPickLoading, setAssocMembersPickLoading] =
    useState(false);
  const [preEnrolledMemberIds, setPreEnrolledMemberIds] = useState<string[]>(
    []
  );
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState<
    'idle' | 'mission' | 'series'
  >('idle');
  const editFormHydrated = useRef(false);
  const editAlertShown = useRef(false);

  const [recurrence, setRecurrence] = useState<RecurrenceType>('none');
  const [recurrenceWeekday, setRecurrenceWeekday] = useState<number | null>(
    null
  );
  const [recurrenceMonthDay, setRecurrenceMonthDay] = useState('');
  const [endDate, setEndDate] = useState<Date | null>(null);
  const [showEndDatePicker, setShowEndDatePicker] = useState(false);

  const resetNewMissionForm = useCallback(() => {
    setTitle('');
    setCity('');
    setPostalCode('');
    setAddress('');
    setUseAssociationAddress(false);
    setDate(null);
    setShowDatePicker(false);
    setStartTime('');
    setEndTime('');
    setShowStartTimeOptions(false);
    setShowEndTimeOptions(false);
    setVolunteers('');
    setVolunteerGender('mixte');
    setMembersOnlyMission(false);
    setPreEnrolledMemberIds([]);
    setDescription('');
    setRecurrence('none');
    setRecurrenceWeekday(null);
    setRecurrenceMonthDay('');
    setEndDate(null);
    setShowEndDatePicker(false);
    setLocationFieldFocus(null);
    if (locationBlurTimer.current) {
      clearTimeout(locationBlurTimer.current);
      locationBlurTimer.current = null;
    }
    Keyboard.dismiss();
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, []);

  const resetAfterEditSession = useCallback(() => {
    resetNewMissionForm();
    editFormHydrated.current = false;
    editAlertShown.current = false;
  }, [resetNewMissionForm]);

  const leavePublishEditor = useCallback(() => {
    resetAfterEditSession();
    router.setParams({ editId: undefined });
    if (router.canGoBack()) {
      router.back();
    }
  }, [resetAfterEditSession]);

  const confirmResetPublishForm = useCallback(() => {
    Alert.alert(
      'Réinitialiser le formulaire ?',
      'Tous les champs seront vidés. Tu pourras republier une nouvelle mission.',
      [
        { text: 'Annuler', style: 'cancel' },
        {
          text: 'Réinitialiser',
          onPress: () => resetNewMissionForm(),
        },
      ]
    );
  }, [resetNewMissionForm]);

  useEffect(() => {
    if (!editId) {
      editFormHydrated.current = false;
      editAlertShown.current = false;
      return;
    }
    if (missions.length === 0) return;

    const found = missions.find((m) => m.id === editId);
    if (!found) {
      if (!editAlertShown.current) {
        editAlertShown.current = true;
        Alert.alert(
          'Mission introuvable',
          'Impossible de charger cette mission pour modification.',
          [{ text: 'OK', onPress: () => leavePublishEditor() }]
        );
      }
      return;
    }

    if (currentUser && found.associationId !== currentUser.id) {
      if (!editAlertShown.current) {
        editAlertShown.current = true;
        Alert.alert('Accès refusé', 'Cette mission ne t’appartient pas.', [
          { text: 'OK', onPress: () => leavePublishEditor() },
        ]);
      }
      return;
    }

    if (found.deletedAt) {
      if (!editAlertShown.current) {
        editAlertShown.current = true;
        Alert.alert(
          'Mission supprimée',
          'Cette mission a été supprimée et n’est plus modifiable.',
          [{ text: 'OK', onPress: () => leavePublishEditor() }]
        );
      }
      return;
    }

    if (isMissionPast(found)) {
      if (!editAlertShown.current) {
        editAlertShown.current = true;
        Alert.alert(
          'Mission terminée',
          'Cette mission est terminée et ne peut plus être modifiée.',
          [{ text: 'OK', onPress: () => leavePublishEditor() }]
        );
      }
      return;
    }

    if (editFormHydrated.current) return;
    editFormHydrated.current = true;

    setTitle(found.title);
    setDescription(found.description);
    setCity(found.city);
    setPostalCode(found.postalCode);
    setAddress(found.address);
    setVolunteers(String(found.volunteersNeeded));
    setVolunteerGender(found.volunteerGender ?? 'mixte');
    setMembersOnlyMission(found.visibility === 'members_only');
    const d = new Date(`${found.isoDate}T12:00:00`);
    if (!Number.isNaN(d.getTime())) setDate(d);
    setStartTime(found.startTime);
    setEndTime(found.endTime);
    setUseAssociationAddress(false);
    setRecurrence('none');
    setEndDate(null);
    setRecurrenceWeekday(null);
    setRecurrenceMonthDay('');
  }, [editId, missions, currentUser, leavePublishEditor]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedCityQ(city.trim()), 280);
    return () => clearTimeout(t);
  }, [city]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedPostalQ(postalCode.trim()), 280);
    return () => clearTimeout(t);
  }, [postalCode]);

  const locationSuggestionQuery =
    locationFieldFocus === 'postal' ? debouncedPostalQ : debouncedCityQ;

  const locationSuggestions = useMemo(() => {
    if (!showFrancePlaceAssist) return [];
    return searchFrenchAddresses(locationSuggestionQuery, 55);
  }, [showFrancePlaceAssist, locationSuggestionQuery]);

  const showLocationSuggestions =
    showFrancePlaceAssist &&
    locationFieldFocus !== null &&
    locationSuggestionQuery.length >= MIN_FRANCE_ADDRESS_QUERY_LENGTH &&
    locationSuggestions.length > 0;

  const endTimeSlotOptions = useMemo(
    () => getEndTimeSlotOptions(startTime),
    [startTime]
  );

  useEffect(() => {
    if (!startTime || !endTime) return;
    if (!endTimeSlotOptions.some((o) => o.value === endTime)) {
      setEndTime('');
    }
  }, [startTime, endTime, endTimeSlotOptions]);

  const clearLocationBlurTimer = () => {
    if (locationBlurTimer.current) {
      clearTimeout(locationBlurTimer.current);
      locationBlurTimer.current = null;
    }
  };

  const scheduleLocationFieldBlur = () => {
    clearLocationBlurTimer();
    locationBlurTimer.current = setTimeout(() => {
      setLocationFieldFocus(null);
      locationBlurTimer.current = null;
    }, 250);
  };

  useEffect(() => {
    return () => {
      if (locationBlurTimer.current) {
        clearTimeout(locationBlurTimer.current);
      }
    };
  }, []);

  useEffect(() => {
    const showEvt =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvt, (e) => {
      setKeyboardInset(e.endCoordinates.height);
    });
    const hideSub = Keyboard.addListener(hideEvt, () => {
      setKeyboardInset(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!editId && editFormHydrated.current) {
        resetAfterEditSession();
      }
    }, [editId, resetAfterEditSession])
  );

  useFocusEffect(
    useCallback(() => {
      if (currentUser?.role !== 'association' || isEditMode) return;
      let alive = true;
      void (async () => {
        setAssocMembersPickLoading(true);
        const list = await fetchAssociationMembers();
        if (!alive) return;
        setAssocMembersPick(list);
        setAssocMembersPickLoading(false);
      })();
      return () => {
        alive = false;
      };
    }, [currentUser?.role, isEditMode, fetchAssociationMembers])
  );

  const needsEndDate = recurrence !== 'none';

  const confirmDeleteThisMission = () => {
    if (!missionToEdit) return;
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
              const r = await deleteMission(missionToEdit.id);
              setDeleteLoading('idle');
              if (r.success) {
                leavePublishEditor();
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
    if (!missionToEdit) return;
    const gid = missionToEdit.recurrenceGroupId;
    if (!gid) return;
    Alert.alert(
      'Veux-tu supprimer cette mission et les suivantes ?',
      'Les dates à partir de celle-ci seront retirées des annonces. Un message automatique sera envoyé pour chaque mission concernant des bénévoles déjà acceptés.',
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
                missionToEdit.isoDate
              );
              setDeleteLoading('idle');
              if (r.success) {
                leavePublishEditor();
              } else {
                Alert.alert('Erreur', r.error ?? 'Échec de la suppression.');
              }
            })();
          },
        },
      ]
    );
  };

  const handlePublish = async () => {
    const profileAddr = currentUser?.associationAddress?.trim() ?? '';
    const profileCp = currentUser?.associationPostalCode?.trim() ?? '';
    const profileCity = currentUser?.associationCity?.trim() ?? '';
    const profileCountry =
      currentUser?.associationCountry?.trim() || 'France';
    const profileLocationComplete = useAssociationAddress
      ? isAssoFrance
        ? !!(profileAddr && profileCp && profileCity)
        : !!(profileAddr && profileCity && profileCountry)
      : true;

    const resolvedCity = useAssociationAddress
      ? profileCity
      : city.trim();
    const resolvedPostalCode = useAssociationAddress
      ? profileCp
      : postalCode.trim();
    const resolvedAddress = useAssociationAddress
      ? profileAddr
      : address.trim();
    const resolvedMissionCountry = useAssociationAddress
      ? profileCountry
      : isAssoFrance
        ? 'France'
        : profileCountry;
    /** Rue optionnelle si ville + CP sont renseignés (évite « Champs manquants » si seule la rue manque). */
    const addressForMission = resolvedAddress.trim() || 'Non précisée';

    if (isEditMode && missionToEdit && editVolunteersOnly) {
      if (!volunteers.trim()) {
        Alert.alert(
          'Champs manquants',
          'Indique le nombre de bénévoles recherchés.'
        );
        return;
      }
      const n = parseInt(volunteers, 10);
      if (!Number.isFinite(n) || n < 1) {
        Alert.alert(
          'Nombre invalide',
          'Indique un nombre entier au moins égal à 1.'
        );
        return;
      }
      setSubmitting(true);
      const result = await updateMission(missionToEdit.id, {
        title: missionToEdit.title,
        description: missionToEdit.description,
        city: missionToEdit.city,
        postalCode: missionToEdit.postalCode,
        address: missionToEdit.address,
        country: missionToEdit.country,
        date: missionToEdit.date,
        isoDate: missionToEdit.isoDate,
        day: missionToEdit.day,
        startTime: missionToEdit.startTime,
        endTime: missionToEdit.endTime,
        moment: missionToEdit.moment,
        distance: missionToEdit.distance,
        volunteersNeeded: n,
        volunteerGender: missionToEdit.volunteerGender,
        visibility: missionToEdit.visibility,
      });
      setSubmitting(false);
      if (result.success) {
        Alert.alert(
          'Mission mise à jour',
          'Le nombre de bénévoles recherchés a été enregistré.',
          [{ text: 'OK', onPress: () => leavePublishEditor() }]
        );
      } else {
        Alert.alert('Erreur', result.error ?? 'La mise à jour a échoué.');
      }
      return;
    }

    if (!title.trim()) {
      Alert.alert('Champs manquants', 'Indique un titre pour la mission.');
      return;
    }
    if (useAssociationAddress && !profileLocationComplete) {
      Alert.alert(
        'Champs manquants',
        isAssoFrance
          ? 'La ville, le code postal et la rue de ton association ne sont pas tous renseignés sur ton compte. Complète ton profil ou désactive l\u2019option pour saisir manuellement.'
          : 'Le pays, la ville et la rue du siège ne sont pas tous renseignés sur ton compte. Complète ton profil ou désactive l\u2019option pour saisir manuellement.'
      );
      return;
    }
    if (!useAssociationAddress) {
      if (showFrancePlaceAssist) {
        if (!resolvedCity || !resolvedPostalCode) {
          Alert.alert(
            'Champs manquants',
            'Indique la ville et le code postal du lieu de la mission.'
          );
          return;
        }
      } else {
        if (!isAssoFrance) {
          if (!profileCountry.trim()) {
            Alert.alert(
              'Pays du siège',
              'Indique le pays de ton association dans ton profil pour publier une mission.'
            );
            return;
          }
          if (!resolvedCity.trim()) {
            Alert.alert(
              'Champs manquants',
              'Indique la ville du lieu de la mission.'
            );
            return;
          }
        } else if (!resolvedCity.trim()) {
          Alert.alert(
            'Champs manquants',
            'Indique la ville du lieu de la mission.'
          );
          return;
        }
      }
    }
    if (!date) {
      Alert.alert(
        'Champs manquants',
        'Choisis une date pour la mission.'
      );
      return;
    }
    if (!startTime || !endTime) {
      Alert.alert(
        'Champs manquants',
        'Choisis l\u2019heure de début et l\u2019heure de fin.'
      );
      return;
    }
    if (!volunteers.trim()) {
      Alert.alert(
        'Champs manquants',
        'Indique le nombre de bénévoles recherchés.'
      );
      return;
    }
    if (!description.trim()) {
      Alert.alert(
        'Champs manquants',
        'Merci de remplir la description de la mission.'
      );
      return;
    }

    if (isEditMode && missionToEdit) {
      if (useAssociationAddress && !profileLocationComplete) {
        Alert.alert(
          'Champs manquants',
          isAssoFrance
            ? 'La ville, le code postal et la rue de ton association ne sont pas tous renseignés sur ton compte.'
            : 'Le pays, la ville et la rue du siège ne sont pas tous renseignés sur ton compte.'
        );
        return;
      }
      const info = formatDateInfo(date);
      if (
        !timesConsistentWithDates(
          info.isoDate,
          info.isoDate,
          startTime,
          endTime
        )
      ) {
        Alert.alert(
          'Horaires invalides',
          'Vérifie les heures de début et de fin (format HH:MM).'
        );
        return;
      }
      if (isMissionStartDateTimeInPast(info.isoDate, startTime)) {
        Alert.alert(
          'Date ou heure passée',
          'Tu ne peux pas enregistrer une mission dont la date et l\u2019heure de début sont déjà passées.'
        );
        return;
      }
      setSubmitting(true);
      const moment = computeMoment(startTime);
      const result = await updateMission(missionToEdit.id, {
        title: title.trim(),
        description: description.trim(),
        city: resolvedCity,
        postalCode: resolvedPostalCode,
        address: addressForMission,
        country: resolvedMissionCountry,
        date: info.frenchDate,
        isoDate: info.isoDate,
        day: info.dayName,
        startTime,
        endTime,
        moment,
        distance: missionToEdit.distance,
        volunteersNeeded: parseInt(volunteers, 10) || 1,
        volunteerGender,
        visibility: membersOnlyMission ? 'members_only' : 'public',
      });
      setSubmitting(false);
      if (result.success) {
        Alert.alert(
          'Mission mise à jour',
          'Les modifications ont été enregistrées.',
          [{ text: 'OK', onPress: () => leavePublishEditor() }]
        );
      } else {
        Alert.alert(
          'Erreur',
          result.error ?? 'La mise à jour a échoué.'
        );
      }
      return;
    }

    if (endDate && endDate < date) {
      Alert.alert(
        'Dates incohérentes',
        'La date de fin doit être après la date de début.'
      );
      return;
    }

    if (recurrence === 'weekly' && recurrenceWeekday === null) {
      Alert.alert(
        'Jour manquant',
        'Choisis le jour de la semaine pour la récurrence.'
      );
      return;
    }

    const parsedMonthDay = parseInt(recurrenceMonthDay, 10);
    if (recurrence === 'monthly' && (!parsedMonthDay || parsedMonthDay < 1 || parsedMonthDay > 31)) {
      Alert.alert(
        'Jour du mois invalide',
        'Entre un jour du mois valide (1-31).'
      );
      return;
    }

    const publishDayIso = formatDateInfo(date).isoDate;
    if (
      !timesConsistentWithDates(
        publishDayIso,
        publishDayIso,
        startTime,
        endTime
      )
    ) {
      Alert.alert(
        'Horaires invalides',
        'Vérifie les heures de début et de fin (format HH:MM).'
      );
      return;
    }

    const moment = computeMoment(startTime);

    let resolvedEndDate: Date;
    if (recurrence === 'none') {
      resolvedEndDate = date;
    } else if (
      recurrence === 'weekly' &&
      !endDate &&
      recurrenceWeekday !== null
    ) {
      const first = new Date(date);
      while (first.getDay() !== recurrenceWeekday) {
        first.setDate(first.getDate() + 1);
      }
      resolvedEndDate = new Date(first);
      resolvedEndDate.setDate(
        resolvedEndDate.getDate() + (RECURRENCE_BATCH_INITIAL - 1) * 7
      );
    } else if (recurrence === 'daily' && !endDate) {
      resolvedEndDate = new Date(date);
      resolvedEndDate.setDate(
        resolvedEndDate.getDate() + (RECURRENCE_BATCH_INITIAL - 1)
      );
    } else if (recurrence === 'monthly' && !endDate) {
      const endFar = new Date(date);
      endFar.setFullYear(endFar.getFullYear() + 2);
      const monthlyPreview = generateDates(
        date,
        endFar,
        'monthly',
        undefined,
        parsedMonthDay
      );
      const batch = monthlyPreview.slice(0, RECURRENCE_BATCH_INITIAL);
      if (batch.length === 0) {
        resolvedEndDate = endFar;
      } else {
        resolvedEndDate = new Date(batch[batch.length - 1]!);
        resolvedEndDate.setHours(23, 59, 59);
      }
    } else {
      const defaultEnd = new Date(date);
      defaultEnd.setMonth(defaultEnd.getMonth() + 3);
      resolvedEndDate = endDate ?? defaultEnd;
    }

    let dates = generateDates(
      date,
      resolvedEndDate,
      recurrence,
      recurrenceWeekday ?? undefined,
      recurrence === 'monthly' ? parsedMonthDay : undefined
    );

    const openEndedBatch =
      recurrence !== 'none' &&
      !endDate &&
      (recurrence === 'daily' ||
        (recurrence === 'weekly' && recurrenceWeekday !== null) ||
        recurrence === 'monthly');
    if (openEndedBatch) {
      dates = dates.slice(0, RECURRENCE_BATCH_INITIAL);
    }

    if (dates.length === 0) {
      Alert.alert(
        'Aucune date',
        'Aucune date ne correspond à cette récurrence dans la période choisie.'
      );
      return;
    }

    const nowMs = Date.now();
    for (const d of dates) {
      const inf = formatDateInfo(d);
      if (isMissionStartDateTimeInPast(inf.isoDate, startTime, nowMs)) {
        Alert.alert(
          'Date ou heure passée',
          'Tu ne peux pas publier une mission dont la date et l\u2019heure de début sont déjà passées. Modifie la date, la récurrence ou les horaires.'
        );
        return;
      }
    }

    const volunteerSlots = parseInt(volunteers, 10) || 1;
    const preEnrolledPayload =
      currentUser?.role === 'association' ? preEnrolledMemberIds : [];
    if (preEnrolledPayload.length > volunteerSlots) {
      Alert.alert(
        'Trop de membres sélectionnés',
        `Tu as indiqué ${volunteerSlots} place${volunteerSlots > 1 ? 's' : ''} et sélectionné ${preEnrolledPayload.length} membre${preEnrolledPayload.length > 1 ? 's' : ''} à inscrire d'office. Augmente le nombre de bénévoles recherchés ou décoche des membres.`
      );
      return;
    }

    setSubmitting(true);

    if (dates.length === 1) {
      const info = formatDateInfo(dates[0]);
      const result = await addMission({
        title: title.trim(),
        description: description.trim(),
        city: resolvedCity,
        postalCode: resolvedPostalCode,
        address: addressForMission,
        country: resolvedMissionCountry,
        date: info.frenchDate,
        isoDate: info.isoDate,
        day: info.dayName,
        startTime,
        endTime,
        moment,
        distance: 0,
        volunteersNeeded: volunteerSlots,
        volunteerGender,
        visibility: (membersOnlyMission
          ? 'members_only'
          : 'public') as MissionVisibility,
        preEnrolledMemberIds:
          preEnrolledPayload.length > 0 ? preEnrolledPayload : undefined,
      });
      setSubmitting(false);

      if (result.success) {
        resetAfterEditSession();
        router.replace('/(tabs)');
      } else {
        Alert.alert('Erreur', result.error || 'La publication a échoué.');
      }
    } else {
      const vis: MissionVisibility = membersOnlyMission
        ? 'members_only'
        : 'public';
      const missionsData = dates.map((d) => {
        const info = formatDateInfo(d);
        return {
          title: title.trim(),
          description: description.trim(),
          city: resolvedCity,
          postalCode: resolvedPostalCode,
          address: addressForMission,
          country: resolvedMissionCountry,
          date: info.frenchDate,
          isoDate: info.isoDate,
          day: info.dayName,
          startTime,
          endTime,
          moment,
          distance: 0,
          volunteersNeeded: volunteerSlots,
          volunteerGender,
          visibility: vis,
          preEnrolledMemberIds:
            preEnrolledPayload.length > 0 ? preEnrolledPayload : undefined,
        };
      });

      const result = await addMissions(missionsData);
      setSubmitting(false);

      if (result.success) {
        resetAfterEditSession();
        router.replace('/(tabs)');
      } else {
        Alert.alert('Erreur', result.error || 'La publication a échoué.');
      }
    }
  };

  if (editId && missions.length === 0) {
    return (
      <View style={styles.loadingEdit}>
        <ActivityIndicator size="large" color="#000000" />
        <Text style={styles.loadingEditText}>Chargement de la mission…</Text>
      </View>
    );
  }

  if (editId && missions.length > 0 && !missionToEdit) {
    return null;
  }

  return (
    <KeyboardAvoidingView
      style={styles.keyboardAvoid}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={headerHeight}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.container,
          {
            paddingTop: insets.top + 36,
            paddingBottom: 28 + keyboardInset + tabBarHeight,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
      >
      {isEditMode ? (
        <Text style={styles.title}>Modifier la mission</Text>
      ) : (
        <View style={styles.publishHeaderRow}>
          <Text style={[styles.title, styles.publishHeaderTitle]}>
            Publier une mission
          </Text>
          <TouchableOpacity
            onPress={confirmResetPublishForm}
            disabled={submitting}
            hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Réinitialiser le formulaire de publication"
          >
            <Text
              style={[
                styles.resetFormBtn,
                submitting && styles.resetFormBtnDisabled,
              ]}
            >
              Réinitialiser
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {editVolunteersOnly ? (
        <View style={styles.volunteersOnlyBanner}>
          <Text style={styles.volunteersOnlyBannerText}>
            La mission a commencé : seul le nombre de bénévoles recherchés peut
            être modifié.
          </Text>
        </View>
      ) : null}

      <View
        pointerEvents={editVolunteersOnly ? 'none' : 'auto'}
        style={editVolunteersOnly ? styles.fieldsLockedDimmed : undefined}
      >
      <View style={styles.field}>
        <Text style={styles.label}>Titre de la mission</Text>
        <TextInput
          style={styles.input}
          placeholder="Ex : Distribution alimentaire"
          placeholderTextColor="#777777"
          value={title}
          onChangeText={setTitle}
          editable={!editVolunteersOnly}
        />
      </View>

      <View style={styles.field}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Lieu de la mission</Text>
            <Text style={styles.switchHint}>
              Reprendre l&apos;adresse sur le profil
            </Text>
          </View>
          <Switch
            value={useAssociationAddress}
            onValueChange={setUseAssociationAddress}
            disabled={editVolunteersOnly}
            trackColor={{ false: '#ccc', true: '#6366F1' }}
            thumbColor="#ffffff"
          />
        </View>

        {useAssociationAddress ? (
          <View style={styles.assocAddressPreview}>
            <Text style={styles.assocAddressPreviewLabel}>
              Adresse du profil
            </Text>
            {!isAssoFrance ? (
              <Text style={styles.assocPreviewLine}>
                <Text style={styles.assocPreviewKey}>Pays : </Text>
                {currentUser?.associationCountry?.trim()
                  ? currentUser.associationCountry
                  : 'Non renseigné'}
              </Text>
            ) : null}
            <Text style={styles.assocPreviewLine}>
              <Text style={styles.assocPreviewKey}>Ville : </Text>
              {currentUser?.associationCity?.trim()
                ? currentUser.associationCity
                : 'Non renseigné'}
            </Text>
            <Text style={styles.assocPreviewLine}>
              <Text style={styles.assocPreviewKey}>Code postal : </Text>
              {currentUser?.associationPostalCode?.trim()
                ? currentUser.associationPostalCode
                : 'Non renseigné'}
            </Text>
            <Text style={styles.assocPreviewLine}>
              <Text style={styles.assocPreviewKey}>Rue : </Text>
              {currentUser?.associationAddress?.trim()
                ? currentUser.associationAddress
                : 'Non renseigné'}
            </Text>
          </View>
        ) : (
          <>
            {isAssoFrance ? (
              <View style={styles.field}>
                <Text style={styles.label}>Pays du lieu</Text>
                <View style={styles.readOnlyCountryBox}>
                  <Text style={styles.readOnlyCountryText}>France</Text>
                </View>
              </View>
            ) : null}
            {showFrancePlaceAssist ? (
              <>
                <AddressAutocomplete
                  label="Adresse du lieu (France)"
                  placeholder="Recherche : numéro, rue, code postal, ville…"
                  value={address}
                  onChangeText={setAddress}
                  onSelect={(a) => {
                    setAddress(a.streetLine);
                    setPostalCode(a.postalCode);
                    setCity(a.city);
                  }}
                  inputStyle={styles.input}
                />
                <View style={styles.locationManualBlock}>
                  <Text style={[styles.label, { marginTop: 8 }]}>Ville</Text>
                  <View style={styles.autocompleteWrapper}>
                    <TextInput
                      style={styles.input}
                      placeholder="Ex : Paris (ville uniquement)"
                      placeholderTextColor="#777777"
                      value={city}
                      onChangeText={setCity}
                      autoCorrect={false}
                      onFocus={() => {
                        clearLocationBlurTimer();
                        setLocationFieldFocus('city');
                      }}
                      onBlur={scheduleLocationFieldBlur}
                    />
                  </View>
                  <Text style={styles.label}>Code postal</Text>
                  <View style={styles.autocompleteWrapper}>
                    <TextInput
                      style={styles.input}
                      placeholder="Ex : 75010"
                      placeholderTextColor="#777777"
                      value={postalCode}
                      onChangeText={setPostalCode}
                      keyboardType="numeric"
                      maxLength={5}
                      autoCorrect={false}
                      onFocus={() => {
                        clearLocationBlurTimer();
                        setLocationFieldFocus('postal');
                      }}
                      onBlur={scheduleLocationFieldBlur}
                    />
                  </View>
                  {showLocationSuggestions && (
                    <View style={styles.suggestionsBox}>
                      <ScrollView
                        style={styles.suggestionsScroll}
                        nestedScrollEnabled
                        keyboardShouldPersistTaps="handled"
                      >
                        {locationSuggestions.map((row) => (
                          <TouchableOpacity
                            key={row.key}
                            style={styles.suggestionItem}
                            activeOpacity={0.7}
                            onPress={() => {
                              setCity(row.city);
                              setPostalCode(row.postalCode);
                              clearLocationBlurTimer();
                              setLocationFieldFocus(null);
                            }}
                          >
                            <Text style={styles.suggestionText}>
                              {row.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>
                  )}
                </View>
              </>
            ) : (
              <>
                {!isAssoFrance ? (
                  <View style={styles.field}>
                    <Text style={styles.label}>Pays du lieu</Text>
                    <View style={styles.readOnlyCountryBox}>
                      <Text style={styles.readOnlyCountryText}>
                        {associationProfileCountry
                          ? associationProfileCountry
                          : 'Non renseigné — complète le pays du siège dans ton profil.'}
                      </Text>
                    </View>
                  </View>
                ) : null}
                <Text style={styles.label}>Rue / numéro</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Adresse du lieu de la mission"
                  placeholderTextColor="#777777"
                  value={address}
                  onChangeText={setAddress}
                />
                <Text style={styles.label}>Ville</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ville"
                  placeholderTextColor="#777777"
                  value={city}
                  onChangeText={setCity}
                />
                <Text style={styles.label}>Code postal (optionnel)</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Si applicable"
                  placeholderTextColor="#777777"
                  value={postalCode}
                  onChangeText={setPostalCode}
                />
              </>
            )}
          </>
        )}
      </View>

      {/* ── Date (de début si récurrence) ── */}
      <View style={styles.field}>
        <Text style={styles.label}>
          {isEditMode ? 'Date' : needsEndDate ? 'Date de début' : 'Date'}
        </Text>
        <TouchableOpacity
          style={styles.dateButton}
          onPress={() => setShowDatePicker(!showDatePicker)}
          disabled={editVolunteersOnly}
        >
          <Text
            style={[
              styles.dateButtonText,
              editVolunteersOnly && styles.dateButtonTextDisabled,
            ]}
          >
            {date
              ? date.toLocaleDateString('fr-FR', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })
              : 'Choisir une date'}
          </Text>
        </TouchableOpacity>
        {showDatePicker && (
          <View style={styles.pickerBox}>
            <DateTimePicker
              value={date || new Date()}
              mode="date"
              display={Platform.OS === 'ios' ? 'inline' : 'default'}
              themeVariant="light"
              textColor="#000000"
              accentColor="#000000"
              minimumDate={isEditMode ? undefined : startOfLocalToday()}
              onChange={(_event, selectedDate) => {
                if (selectedDate) setDate(selectedDate);
                if (Platform.OS !== 'ios') setShowDatePicker(false);
              }}
            />
          </View>
        )}
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Heure de début</Text>
        <TouchableOpacity
          style={styles.dateButton}
          onPress={() => setShowStartTimeOptions(!showStartTimeOptions)}
          disabled={editVolunteersOnly}
        >
          <Text
            style={[
              styles.dateButtonText,
              editVolunteersOnly && styles.dateButtonTextDisabled,
            ]}
          >
            {startTime || 'Choisir une heure de début'}
          </Text>
        </TouchableOpacity>
        {showStartTimeOptions && (
          <View style={styles.optionsBox}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {MISSION_TIME_SLOTS.map((t) => {
                const slotPast = isPonctuelleStartSlotInPast(
                  date,
                  recurrence,
                  t,
                  !isEditMode
                );
                return (
                  <TouchableOpacity
                    key={t}
                    disabled={slotPast}
                    style={[
                      styles.optionChip,
                      startTime === t && styles.optionChipActive,
                      slotPast && styles.optionChipDisabled,
                    ]}
                    onPress={() => {
                      if (slotPast) return;
                      setStartTime(t);
                      setShowStartTimeOptions(false);
                    }}
                  >
                    <Text
                      style={[
                        styles.optionChipText,
                        startTime === t && styles.optionChipTextActive,
                        slotPast && styles.optionChipTextDisabled,
                      ]}
                    >
                      {t}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Heure de fin</Text>
        <TouchableOpacity
          style={styles.dateButton}
          onPress={() => setShowEndTimeOptions(!showEndTimeOptions)}
          disabled={editVolunteersOnly}
        >
          <Text
            style={[
              styles.dateButtonText,
              editVolunteersOnly && styles.dateButtonTextDisabled,
            ]}
          >
            {endTime
              ? endTimeSummaryLabel(endTime, startTime)
              : 'Choisir une heure de fin'}
          </Text>
        </TouchableOpacity>
        {showEndTimeOptions && (
          <View style={styles.optionsBox}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {endTimeSlotOptions.map((opt) => (
                <TouchableOpacity
                  key={opt.key}
                  style={[
                    styles.optionChip,
                    endTime === opt.value && styles.optionChipActive,
                  ]}
                  onPress={() => {
                    setEndTime(opt.value);
                    setShowEndTimeOptions(false);
                  }}
                >
                  <Text
                    style={[
                      styles.optionChipText,
                      endTime === opt.value && styles.optionChipTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}
      </View>
      </View>

      <View style={styles.field}>
        <Text style={styles.label}>Nombre de bénévoles recherchés</Text>
        <TextInput
          style={styles.input}
          placeholder="Ex : 5"
          placeholderTextColor="#777777"
          value={volunteers}
          onChangeText={setVolunteers}
          keyboardType="numeric"
        />
      </View>

      <View
        pointerEvents={editVolunteersOnly ? 'none' : 'auto'}
        style={editVolunteersOnly ? styles.fieldsLockedDimmed : undefined}
      >
        <View style={[styles.field, styles.fieldParticipantGender]}>
          <Text style={styles.label}>Participants souhaités</Text>
          <Text
            style={[styles.switchHint, styles.switchHintParticipantGender]}
          >
            Hommes, femmes, ou préférence non indiquée.
          </Text>
          <View style={styles.chipsRow}>
            {VOLUNTEER_GENDER_OPTIONS.map((opt) => (
              <TouchableOpacity
                key={opt.key}
                style={[
                  styles.chip,
                  volunteerGender === opt.key && styles.chipActive,
                ]}
                onPress={() => setVolunteerGender(opt.key)}
              >
                <Text
                  style={[
                    styles.chipText,
                    volunteerGender === opt.key && styles.chipTextActive,
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.field}>
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Mission réservée aux membres</Text>
              <Text style={styles.switchHint}>
                Visible uniquement par les bénévoles inscrits comme membres de
                ton association.
              </Text>
            </View>
            <Switch
              value={membersOnlyMission}
              onValueChange={setMembersOnlyMission}
              trackColor={{ false: '#ccc', true: '#6366F1' }}
              thumbColor="#ffffff"
            />
          </View>
        </View>

        {!isEditMode && currentUser?.role === 'association' ? (
          <View style={styles.field}>
            <Text style={styles.label}>Inscrire d&apos;office des membres</Text>
            <Text style={styles.switchHint}>
              Ils sont ajoutés comme bénévoles déjà acceptés sur chaque date
              publiée. Ne pas dépasser le nombre de places indiqué plus haut.
            </Text>
            {volunteerGender !== 'mixte' ? (
              <Text style={styles.preEnrollGenderHint}>
                Seuls les membres dont le profil correspond à «{' '}
                {volunteerGender === 'hommes' ? 'Hommes' : 'Femmes'} » seront
                acceptés.
              </Text>
            ) : null}
            {assocMembersPickLoading ? (
              <ActivityIndicator
                style={styles.assocMembersPickLoader}
                color="#6366F1"
              />
            ) : assocMembersPick.length === 0 ? (
              <Text style={styles.assocMembersPickEmpty}>
                Aucun membre enregistré. Tu peux en ajouter depuis Paramètres,
                rubrique Membres.
              </Text>
            ) : (
              <View style={styles.assocMembersPickList}>
                {assocMembersPick.map((m) => {
                  const selected = preEnrolledMemberIds.includes(
                    m.volunteerId
                  );
                  return (
                    <TouchableOpacity
                      key={m.volunteerId}
                      style={[
                        styles.assocMemberPickRow,
                        selected && styles.assocMemberPickRowSelected,
                      ]}
                      onPress={() => {
                        setPreEnrolledMemberIds((prev) =>
                          prev.includes(m.volunteerId)
                            ? prev.filter((id) => id !== m.volunteerId)
                            : [...prev, m.volunteerId]
                        );
                      }}
                      activeOpacity={0.7}
                    >
                      <Ionicons
                        name={
                          selected ? 'checkbox' : 'square-outline'
                        }
                        size={22}
                        color={selected ? '#6366F1' : '#9CA3AF'}
                      />
                      <Text
                        style={[
                          styles.assocMemberPickLabel,
                          selected && styles.assocMemberPickLabelSelected,
                        ]}
                        numberOfLines={1}
                      >
                        {associationMemberRowLabel(m)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        ) : null}
      </View>

      <View
        style={styles.field}
        onLayout={(e) => {
          descriptionSectionY.current = e.nativeEvent.layout.y;
        }}
      >
        <Text style={styles.label}>Description</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          placeholder="Décris la mission"
          placeholderTextColor="#777777"
          value={description}
          onChangeText={setDescription}
          editable={!editVolunteersOnly}
          multiline
          numberOfLines={5}
          onFocus={() => {
            const delay = Platform.OS === 'ios' ? 320 : 200;
            setTimeout(() => {
              const y = Math.max(0, descriptionSectionY.current - 24);
              scrollRef.current?.scrollTo({ y, animated: true });
            }, delay);
          }}
        />
      </View>

      {!isEditMode && (
        <>
          {/* ════════════ RÉCURRENCE ════════════ */}
          <View style={styles.field}>
            <Text style={styles.label}>Récurrence</Text>
            <View style={styles.chipsRow}>
              {RECURRENCE_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.key}
                  style={[
                    styles.chip,
                    recurrence === opt.key && styles.chipActive,
                  ]}
                  onPress={() => {
                    setRecurrence(opt.key);
                    if (opt.key === 'none') {
                      setEndDate(null);
                      setShowEndDatePicker(false);
                    }
                    if (opt.key === 'weekly' && date) {
                      setRecurrenceWeekday(date.getDay());
                    }
                    if (opt.key === 'monthly' && date) {
                      setRecurrenceMonthDay(String(date.getDate()));
                    }
                  }}
                >
                  <Text
                    style={[
                      styles.chipText,
                      recurrence === opt.key && styles.chipTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {recurrence === 'weekly' && (
            <View style={styles.field}>
              <Text style={styles.label}>Jour de la semaine</Text>
              <View style={styles.chipsRow}>
                {WEEKDAY_OPTIONS.map((wd) => (
                  <TouchableOpacity
                    key={wd.key}
                    style={[
                      styles.chip,
                      recurrenceWeekday === wd.key && styles.chipActive,
                    ]}
                    onPress={() => setRecurrenceWeekday(wd.key)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        recurrenceWeekday === wd.key && styles.chipTextActive,
                      ]}
                    >
                      {wd.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {recurrence === 'monthly' && (
            <View style={styles.field}>
              <Text style={styles.label}>Jour du mois</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex : 15"
                placeholderTextColor="#777777"
                value={recurrenceMonthDay}
                onChangeText={setRecurrenceMonthDay}
                keyboardType="numeric"
                maxLength={2}
              />
            </View>
          )}

          {needsEndDate && (
            <View style={styles.field}>
              <Text style={styles.label}>
                Date de fin de la récurrence (optionnel)
              </Text>
              <Text style={styles.hintSub}>
                Sans date limite, 12 occurrences sont créées automatiquement à
                partir de la première date.
              </Text>
              <TouchableOpacity
                style={styles.dateButton}
                onPress={() => setShowEndDatePicker(!showEndDatePicker)}
              >
                <Text style={styles.dateButtonText}>
                  {endDate
                    ? endDate.toLocaleDateString('fr-FR', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })
                    : 'Aucune date limite (12 occurrences)'}
                </Text>
              </TouchableOpacity>
              {endDate ? (
                <TouchableOpacity
                  style={styles.clearEndDateBtn}
                  onPress={() => {
                    setEndDate(null);
                    setShowEndDatePicker(false);
                  }}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.clearEndDateText}>
                    Retirer la date limite
                  </Text>
                </TouchableOpacity>
              ) : null}
              {showEndDatePicker && (
                <View style={styles.pickerBox}>
                  <DateTimePicker
                    value={endDate || date || new Date()}
                    mode="date"
                    minimumDate={date || new Date()}
                    display={Platform.OS === 'ios' ? 'inline' : 'default'}
                    themeVariant="light"
                    textColor="#000000"
                    accentColor="#000000"
                    onChange={(_event, selectedDate) => {
                      if (selectedDate) setEndDate(selectedDate);
                      if (Platform.OS !== 'ios') setShowEndDatePicker(false);
                    }}
                  />
                </View>
              )}
            </View>
          )}
        </>
      )}

      <TouchableOpacity
        style={[
          styles.button,
          submitting && styles.buttonDisabled,
          !(
            isEditMode &&
            missionToEdit &&
            !missionToEdit.deletedAt &&
            !isMissionPast(missionToEdit)
          ) && styles.buttonMarginBottomLarge,
        ]}
        onPress={handlePublish}
        disabled={submitting}
      >
        {submitting ? (
          <ActivityIndicator color="#ffffff" />
        ) : (
          <Text style={styles.buttonText}>
            {isEditMode ? 'Enregistrer les modifications' : 'Publier'}
          </Text>
        )}
      </TouchableOpacity>

      {isEditMode &&
      missionToEdit &&
      !missionToEdit.deletedAt &&
      !isMissionPast(missionToEdit) ? (
        <View style={styles.editDeleteSection}>
          <Text style={styles.editDeleteSectionTitle}>
            Retirer l&apos;annonce
          </Text>
          <Text style={styles.editDeleteHint}>
            {editVolunteersOnly
              ? 'Le créneau a commencé : tu peux uniquement ajuster le nombre de bénévoles recherchés, ou supprimer l\u2019annonce ci-dessous.'
              : "Tu peux retirer l\u2019annonce sans enregistrer d\u2019autres changements."}
          </Text>
          <TouchableOpacity
            style={[
              styles.editDeleteMissionBtn,
              deleteLoading === 'mission' && styles.editDeleteBtnDisabled,
            ]}
            onPress={confirmDeleteThisMission}
            disabled={deleteLoading !== 'idle' || submitting}
            activeOpacity={0.75}
          >
            {deleteLoading === 'mission' ? (
              <ActivityIndicator color="#DC2626" size="small" />
            ) : (
              <Text style={styles.editDeleteMissionBtnText}>
                Supprimer l&apos;annonce
              </Text>
            )}
          </TouchableOpacity>
          {missionToEdit.recurrenceGroupId ? (
            <TouchableOpacity
              style={[
                styles.editDeleteSeriesBtn,
                deleteLoading === 'series' && styles.editDeleteBtnDisabled,
              ]}
              onPress={confirmDeleteRecurrenceSeries}
              disabled={deleteLoading !== 'idle' || submitting}
              activeOpacity={0.75}
            >
              {deleteLoading === 'series' ? (
                <ActivityIndicator color="#991B1B" size="small" />
              ) : (
                <Text style={styles.editDeleteSeriesBtnText}>
                  Supprimer cette mission et les suivantes
                </Text>
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  loadingEdit: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    padding: 24,
    gap: 16,
  },
  loadingEditText: {
    fontSize: 16,
    color: '#555555',
  },
  keyboardAvoid: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  container: {
    padding: 20,
    backgroundColor: '#ffffff',
    flexGrow: 1,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    marginBottom: 12,
    color: '#000000',
  },
  publishHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 12,
  },
  publishHeaderTitle: {
    flex: 1,
    marginBottom: 0,
  },
  resetFormBtn: {
    fontSize: 15,
    fontWeight: '600',
    color: '#4F46E5',
    paddingTop: 6,
  },
  resetFormBtnDisabled: {
    color: '#A5B4FC',
  },
  volunteersOnlyBanner: {
    backgroundColor: '#FEF3C7',
    padding: 12,
    borderRadius: 12,
    marginBottom: 14,
  },
  volunteersOnlyBannerText: {
    fontSize: 14,
    color: '#92400E',
    lineHeight: 20,
  },
  fieldsLockedDimmed: {
    opacity: 0.55,
  },
  dateButtonTextDisabled: {
    color: '#999999',
  },
  field: {
    marginBottom: 14,
  },
  readOnlyCountryBox: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  readOnlyCountryText: {
    fontSize: 16,
    color: '#111111',
  },
  /** Espace sous les chips (avant la description). */
  fieldParticipantGender: {
    marginBottom: 22,
  },
  switchHintParticipantGender: {
    marginBottom: 10,
  },
  locationManualBlock: {
    position: 'relative',
    zIndex: 12,
  },
  autocompleteWrapper: {
    position: 'relative',
    zIndex: 10,
  },
  suggestionsBox: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    marginTop: -6,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    overflow: 'hidden',
    maxHeight: 240,
  },
  suggestionsScroll: {
    maxHeight: 240,
  },
  suggestionItem: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  suggestionText: {
    fontSize: 15,
    color: '#333333',
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#222222',
    marginBottom: 8,
  },
  hintSub: {
    fontSize: 13,
    color: '#666666',
    marginBottom: 8,
    lineHeight: 18,
  },
  clearEndDateBtn: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingVertical: 4,
  },
  clearEndDateText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#B91C1C',
    textDecorationLine: 'underline',
  },
  input: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 16,
    color: '#000000',
  },
  textArea: {
    minHeight: 120,
    textAlignVertical: 'top',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 10,
  },
  switchHint: {
    fontSize: 12,
    color: '#666666',
    marginTop: 4,
  },
  assocAddressPreview: {
    backgroundColor: '#EEF2FF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#C7D2FE',
  },
  assocAddressPreviewLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6366F1',
    marginBottom: 6,
  },
  assocAddressPreviewText: {
    fontSize: 15,
    color: '#333333',
    lineHeight: 22,
  },
  assocPreviewLine: {
    fontSize: 15,
    color: '#333333',
    lineHeight: 22,
    marginBottom: 6,
  },
  assocPreviewKey: {
    fontWeight: '600',
    color: '#6366F1',
  },
  dateButton: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  dateButtonText: {
    fontSize: 16,
    color: '#000000',
  },
  pickerBox: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    marginTop: 8,
    overflow: 'hidden',
  },
  optionsBox: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    paddingVertical: 10,
    paddingLeft: 10,
    marginTop: 8,
  },
  optionChip: {
    backgroundColor: '#f1f1f1',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 999,
    marginRight: 8,
  },
  optionChipActive: {
    backgroundColor: '#000000',
  },
  optionChipDisabled: {
    opacity: 0.38,
  },
  optionChipText: {
    color: '#000000',
    fontWeight: '600',
  },
  optionChipTextActive: {
    color: '#ffffff',
  },
  optionChipTextDisabled: {
    opacity: 0.7,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  chip: {
    backgroundColor: '#f1f1f1',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  chipActive: {
    backgroundColor: '#000000',
  },
  chipText: {
    color: '#000000',
    fontWeight: '600',
    fontSize: 14,
  },
  chipTextActive: {
    color: '#ffffff',
  },
  button: {
    backgroundColor: '#000000',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 12,
  },
  buttonMarginBottomLarge: {
    marginBottom: 30,
  },
  editDeleteSection: {
    marginTop: 12,
    marginBottom: 28,
    paddingTop: 20,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    gap: 12,
  },
  editDeleteSectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#111827',
  },
  editDeleteHint: {
    fontSize: 14,
    color: '#4B5563',
    lineHeight: 20,
  },
  editDeleteMissionBtn: {
    borderWidth: 1,
    borderColor: '#DC2626',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  editDeleteMissionBtnText: {
    color: '#DC2626',
    fontWeight: '600',
    fontSize: 15,
  },
  editDeleteSeriesBtn: {
    borderWidth: 1,
    borderColor: '#991B1B',
    backgroundColor: '#FEF2F2',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  editDeleteSeriesBtnText: {
    color: '#991B1B',
    fontWeight: '600',
    fontSize: 15,
  },
  editDeleteBtnDisabled: {
    opacity: 0.55,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  preEnrollGenderHint: {
    fontSize: 13,
    color: '#4B5563',
    marginBottom: 10,
    lineHeight: 18,
  },
  assocMembersPickLoader: {
    marginVertical: 12,
  },
  assocMembersPickEmpty: {
    fontSize: 14,
    color: '#6B7280',
    lineHeight: 20,
    marginTop: 4,
  },
  assocMembersPickList: {
    marginTop: 6,
    gap: 8,
  },
  assocMemberPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    backgroundColor: '#FAFAFA',
  },
  assocMemberPickRowSelected: {
    borderColor: '#A5B4FC',
    backgroundColor: '#EEF2FF',
  },
  assocMemberPickLabel: {
    flex: 1,
    fontSize: 16,
    color: '#374151',
  },
  assocMemberPickLabelSelected: {
    fontWeight: '600',
    color: '#312E81',
  },
});
