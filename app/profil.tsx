import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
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

import { AddressAutocomplete } from '@/components/AddressAutocomplete';
import { CountryPickerField } from '@/components/CountryPickerField';
import { computeVolunteerPresenceRollup } from '@/lib/volunteer-presence-rate';
import {
  isValidUsernameFormat,
  normalizeUsername,
  sanitizeUsernameInput,
} from '@/lib/validation';
import { useAppStore } from '@/store/app-store';
import type {
  AddressScope,
  UserGender,
  VolunteerPublicNameMode,
} from '@/types';

export default function ProfilScreen() {
  const currentUser = useAppStore((s) => s.currentUser);
  const updateProfile = useAppStore((s) => s.updateProfile);
  const candidatures = useAppStore((s) => s.candidatures);
  const missions = useAppStore((s) => s.missions);

  const isVolunteer = currentUser?.role === 'benevole';

  const presenceRollup = useMemo(() => {
    if (!currentUser || currentUser.role !== 'benevole') return null;
    return computeVolunteerPresenceRollup(
      currentUser.id,
      candidatures,
      missions
    );
  }, [currentUser?.id, currentUser?.role, candidatures, missions]);

  const [username, setUsername] = useState(currentUser?.username ?? '');
  const [firstName, setFirstName] = useState(currentUser?.firstName ?? '');
  const [lastName, setLastName] = useState(currentUser?.lastName ?? '');
  const [email, setEmail] = useState(currentUser?.email ?? '');
  const [userAddress, setUserAddress] = useState(currentUser?.userAddress ?? '');
  const [userPostalCode, setUserPostalCode] = useState(
    currentUser?.userPostalCode ?? ''
  );
  const [userCity, setUserCity] = useState(currentUser?.userCity ?? '');

  const [associationName, setAssociationName] = useState(
    currentUser?.associationName || currentUser?.firstName || ''
  );
  const [siret, setSiret] = useState(currentUser?.siret ?? '');
  const [associationAddress, setAssociationAddress] = useState(
    currentUser?.associationAddress ?? ''
  );
  const [associationPostalCode, setAssociationPostalCode] = useState(
    currentUser?.associationPostalCode ?? ''
  );
  const [associationCity, setAssociationCity] = useState(
    currentUser?.associationCity ?? ''
  );

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [gender, setGender] = useState<UserGender>(
    currentUser?.gender ?? 'homme'
  );
  const [publicNameMode, setPublicNameMode] =
    useState<VolunteerPublicNameMode>(
      currentUser?.volunteerPublicNameMode === 'real_name'
        ? 'real_name'
        : 'username'
    );
  const [addressScope, setAddressScope] = useState<AddressScope>(
    currentUser?.addressScope === 'international' ? 'international' : 'france'
  );
  const [userCountryEdit, setUserCountryEdit] = useState(
    currentUser?.userCountry ?? 'France'
  );
  const [associationCountryEdit, setAssociationCountryEdit] = useState(
    currentUser?.associationCountry ?? 'France'
  );
  const [loading, setLoading] = useState(false);

  const lastHydratedUserId = useRef<string | null>(null);

  useEffect(() => {
    if (!currentUser) {
      lastHydratedUserId.current = null;
      return;
    }
    if (lastHydratedUserId.current === currentUser.id) return;
    lastHydratedUserId.current = currentUser.id;

    setUsername(currentUser.username ?? '');
    setFirstName(currentUser.firstName ?? '');
    setLastName(currentUser.lastName ?? '');
    setEmail(currentUser.email ?? '');
    setUserAddress(currentUser.userAddress ?? '');
    setUserPostalCode(currentUser.userPostalCode ?? '');
    setUserCity(currentUser.userCity ?? '');
    setAssociationName(
      currentUser.associationName || currentUser.firstName || ''
    );
    setSiret(currentUser.siret ?? '');
    setAssociationAddress(currentUser.associationAddress ?? '');
    setAssociationPostalCode(currentUser.associationPostalCode ?? '');
    setAssociationCity(currentUser.associationCity ?? '');
    setGender(currentUser.gender ?? 'homme');
    setPublicNameMode(
      currentUser.volunteerPublicNameMode === 'real_name'
        ? 'real_name'
        : 'username'
    );
    setAddressScope(
      currentUser.addressScope === 'international'
        ? 'international'
        : 'france'
    );
    setUserCountryEdit(currentUser.userCountry ?? 'France');
    setAssociationCountryEdit(currentUser.associationCountry ?? 'France');
    setNewPassword('');
    setConfirmPassword('');
  }, [currentUser]);

  if (!currentUser) {
    return null;
  }

  const handleSave = async () => {
    const u = normalizeUsername(username);
    if (!isValidUsernameFormat(u)) {
      Alert.alert(
        'Nom d\'utilisateur',
        '3 à 20 caractères (lettres, chiffres, _) ; les espaces deviennent des _.'
      );
      return;
    }

    if (isVolunteer && (!firstName.trim() || !lastName.trim())) {
      Alert.alert('Champs manquants', 'Merci de remplir le prénom et le nom.');
      return;
    }

    if (isVolunteer && addressScope === 'france') {
      if (userPostalCode.replace(/\s/g, '').length > 0) {
        if (userPostalCode.replace(/\s/g, '').length !== 5) {
          Alert.alert(
            'Code postal',
            'Le code postal doit contenir 5 chiffres (ou laisser vide).'
          );
          return;
        }
      }
    }

    if (isVolunteer && addressScope === 'international') {
      if (!userCountryEdit.trim() || !userAddress.trim() || !userCity.trim()) {
        Alert.alert(
          'Champs manquants',
          'Merci d’indiquer le pays, la rue et la ville.'
        );
        return;
      }
    }

    if (!isVolunteer) {
      if (!associationName.trim()) {
        Alert.alert('Champ manquant', 'Merci d\'indiquer la raison sociale.');
        return;
      }
      if (addressScope === 'france') {
        if (associationPostalCode.replace(/\s/g, '').length !== 5) {
          Alert.alert(
            'Code postal',
            'Le code postal doit contenir 5 chiffres.'
          );
          return;
        }
        if (siret.replace(/\s/g, '').length !== 14) {
          Alert.alert('SIRET invalide', 'Le SIRET doit contenir 14 chiffres.');
          return;
        }
      } else {
        if (
          !associationCountryEdit.trim() ||
          !associationAddress.trim() ||
          !associationCity.trim()
        ) {
          Alert.alert(
            'Champs manquants',
            'Merci d’indiquer le pays, la rue et la ville du siège.'
          );
          return;
        }
        const sd = siret.replace(/\s/g, '');
        if (sd.length > 0 && sd.length !== 14) {
          Alert.alert(
            'SIRET invalide',
            'Si tu renseignes un SIRET, il doit avoir 14 chiffres (ou laisse vide).'
          );
          return;
        }
      }
    }

    if (!email.trim()) {
      Alert.alert('Email', 'Merci d\'indiquer une adresse e-mail.');
      return;
    }

    if (newPassword.length > 0 || confirmPassword.length > 0) {
      if (newPassword.length < 6) {
        Alert.alert(
          'Mot de passe',
          'Le nouveau mot de passe doit contenir au moins 6 caractères.'
        );
        return;
      }
      if (newPassword !== confirmPassword) {
        Alert.alert(
          'Mot de passe',
          'La confirmation ne correspond pas au nouveau mot de passe.'
        );
        return;
      }
    }

    setLoading(true);
    const result = await updateProfile({
      username: u,
      ...(isVolunteer ? { gender } : {}),
      firstName: isVolunteer
        ? firstName.trim()
        : associationName.trim(),
      lastName: isVolunteer ? lastName.trim() : '',
      email: email.trim(),
      newPassword: newPassword.trim() || undefined,
      userAddress: isVolunteer ? userAddress.trim() : undefined,
      userPostalCode: isVolunteer
        ? userPostalCode.replace(/\s/g, '').trim()
        : undefined,
      userCity: isVolunteer ? userCity.trim() : undefined,
      associationName: !isVolunteer ? associationName.trim() : undefined,
      siret: !isVolunteer ? siret.replace(/\s/g, '') : undefined,
      associationAddress: !isVolunteer ? associationAddress.trim() : undefined,
      associationPostalCode: !isVolunteer
        ? associationPostalCode.replace(/\s/g, '').trim()
        : undefined,
      associationCity: !isVolunteer ? associationCity.trim() : undefined,
      volunteerPublicNameMode: isVolunteer ? publicNameMode : undefined,
      addressScope,
      userCountry: isVolunteer
        ? addressScope === 'france'
          ? 'France'
          : userCountryEdit.trim()
        : undefined,
      associationCountry: !isVolunteer
        ? addressScope === 'france'
          ? 'France'
          : associationCountryEdit.trim()
        : undefined,
    });
    setLoading(false);

    if (result.success) {
      setNewPassword('');
      setConfirmPassword('');
      Alert.alert('Enregistré', 'Ton profil a été mis à jour.', [
        {
          text: 'OK',
          onPress: () => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/');
            }
          },
        },
      ]);
    } else {
      Alert.alert('Erreur', result.error ?? 'Mise à jour impossible.');
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
      >
        <Text style={styles.intro}>
          Modifie tes informations et ton mot de passe.
        </Text>

        {isVolunteer && presenceRollup && presenceRollup.counted > 0 ? (
          <View style={styles.presenceCard}>
            <Text style={styles.presenceTitle}>Taux de présence</Text>
            <Text style={styles.presenceValue}>
              {presenceRollup.ratePercent} % — {presenceRollup.present}{' '}
              présence{presenceRollup.present > 1 ? 's' : ''} /{' '}
              {presenceRollup.counted} mission
              {presenceRollup.counted > 1 ? 's' : ''} pointée
              {presenceRollup.counted > 1 ? 's' : ''}
            </Text>
            <Text style={styles.presenceLegend}>
              Uniquement les missions où tu étais accepté et pour lesquelles
              l&apos;association a renseigné présent ou absent après le début
              du créneau.
            </Text>
          </View>
        ) : isVolunteer ? (
          <Text style={styles.presenceEmpty}>
            Ton taux de présence s&apos;affichera dès qu&apos;une association
            aura indiqué ta présence ou ton absence sur une mission terminée.
          </Text>
        ) : null}

        <Text style={styles.label}>Nom d&apos;utilisateur</Text>
        <TextInput
          style={styles.input}
          placeholder="ex : Jean_dupont"
          placeholderTextColor="#999999"
          value={username}
          onChangeText={(t) => setUsername(sanitizeUsernameInput(t))}
          autoCapitalize="words"
          autoCorrect={false}
        />
        {isVolunteer && (
          <>
            <Text style={styles.label}>
              Ce qui sera visible par les tiers
            </Text>
            <View style={styles.genderRow}>
              <TouchableOpacity
                style={[
                  styles.genderChip,
                  publicNameMode === 'username' && styles.genderChipActive,
                ]}
                onPress={() => setPublicNameMode('username')}
              >
                <Text
                  style={[
                    styles.genderChipText,
                    publicNameMode === 'username' &&
                      styles.genderChipTextActive,
                  ]}
                  numberOfLines={2}
                >
                  Pseudo
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.genderChip,
                  publicNameMode === 'real_name' && styles.genderChipActive,
                ]}
                onPress={() => setPublicNameMode('real_name')}
              >
                <Text
                  style={[
                    styles.genderChipText,
                    publicNameMode === 'real_name' &&
                      styles.genderChipTextActive,
                  ]}
                  numberOfLines={2}
                >
                  Prénom et nom
                </Text>
              </TouchableOpacity>
            </View>
          </>
        )}

        {isVolunteer && (
          <>
            <Text style={styles.label}>Genre</Text>
            <View style={styles.genderRow}>
              <TouchableOpacity
                style={[
                  styles.genderChip,
                  gender === 'homme' && styles.genderChipActive,
                ]}
                onPress={() => setGender('homme')}
              >
                <Text
                  style={[
                    styles.genderChipText,
                    gender === 'homme' && styles.genderChipTextActive,
                  ]}
                >
                  Homme
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.genderChip,
                  gender === 'femme' && styles.genderChipActive,
                ]}
                onPress={() => setGender('femme')}
              >
                <Text
                  style={[
                    styles.genderChipText,
                    gender === 'femme' && styles.genderChipTextActive,
                  ]}
                >
                  Femme
                </Text>
              </TouchableOpacity>
            </View>
          </>
        )}

        {isVolunteer ? (
          <>
            <Text style={styles.label}>Prénom</Text>
            <TextInput
              style={styles.input}
              value={firstName}
              onChangeText={setFirstName}
            />
            <Text style={styles.label}>Nom</Text>
            <TextInput
              style={styles.input}
              value={lastName}
              onChangeText={setLastName}
            />
            <Text style={styles.label}>Domicile</Text>
            <View style={styles.genderRow}>
              <TouchableOpacity
                style={[
                  styles.genderChip,
                  addressScope === 'france' && styles.genderChipActive,
                ]}
                onPress={() => setAddressScope('france')}
              >
                <Text
                  style={[
                    styles.genderChipText,
                    addressScope === 'france' &&
                      styles.genderChipTextActive,
                  ]}
                >
                  France
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.genderChip,
                  addressScope === 'international' && styles.genderChipActive,
                ]}
                onPress={() => setAddressScope('international')}
              >
                <Text
                  style={[
                    styles.genderChipText,
                    addressScope === 'international' &&
                      styles.genderChipTextActive,
                  ]}
                  numberOfLines={2}
                >
                  Reste du monde
                </Text>
              </TouchableOpacity>
            </View>
            {addressScope === 'france' ? (
              <>
                <AddressAutocomplete
                  label="Rue / numéro"
                  placeholder="Recherche : numéro, rue, ville… (France)"
                  value={userAddress}
                  onChangeText={setUserAddress}
                  onSelect={(a) => {
                    setUserAddress(a.streetLine);
                    setUserPostalCode(a.postalCode);
                    setUserCity(a.city);
                  }}
                  inputStyle={styles.input}
                />
                <Text style={styles.label}>Code postal</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex : 75010"
                  placeholderTextColor="#999999"
                  value={userPostalCode}
                  onChangeText={setUserPostalCode}
                  keyboardType="numeric"
                  maxLength={5}
                />
                <Text style={styles.label}>Ville</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ex : Paris"
                  placeholderTextColor="#999999"
                  value={userCity}
                  onChangeText={setUserCity}
                />
              </>
            ) : (
              <>
                <CountryPickerField
                  label="Pays"
                  value={userCountryEdit}
                  onChange={setUserCountryEdit}
                  placeholder="Choisir un pays"
                />
                <Text style={styles.label}>Rue / numéro</Text>
                <TextInput
                  style={styles.input}
                  value={userAddress}
                  onChangeText={setUserAddress}
                />
                <Text style={styles.label}>Ville</Text>
                <TextInput
                  style={styles.input}
                  value={userCity}
                  onChangeText={setUserCity}
                />
                <Text style={styles.label}>Code postal (optionnel)</Text>
                <TextInput
                  style={styles.input}
                  value={userPostalCode}
                  onChangeText={setUserPostalCode}
                />
              </>
            )}
          </>
        ) : (
          <>
            <Text style={styles.label}>Raison sociale</Text>
            <TextInput
              style={styles.input}
              value={associationName}
              onChangeText={setAssociationName}
            />
            <Text style={styles.label}>Siège</Text>
            <View style={styles.genderRow}>
              <TouchableOpacity
                style={[
                  styles.genderChip,
                  addressScope === 'france' && styles.genderChipActive,
                ]}
                onPress={() => setAddressScope('france')}
              >
                <Text
                  style={[
                    styles.genderChipText,
                    addressScope === 'france' &&
                      styles.genderChipTextActive,
                  ]}
                >
                  France
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.genderChip,
                  addressScope === 'international' && styles.genderChipActive,
                ]}
                onPress={() => setAddressScope('international')}
              >
                <Text
                  style={[
                    styles.genderChipText,
                    addressScope === 'international' &&
                      styles.genderChipTextActive,
                  ]}
                  numberOfLines={2}
                >
                  Reste du monde
                </Text>
              </TouchableOpacity>
            </View>
            {addressScope === 'france' ? (
              <>
                <AddressAutocomplete
                  label="Rue / numéro (siège)"
                  placeholder="Recherche : numéro et rue (France)"
                  value={associationAddress}
                  onChangeText={setAssociationAddress}
                  onSelect={(a) => {
                    setAssociationAddress(a.streetLine);
                    setAssociationPostalCode(a.postalCode);
                    setAssociationCity(a.city);
                  }}
                  inputStyle={styles.input}
                />
                <Text style={styles.label}>Code postal</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="numeric"
                  maxLength={5}
                  value={associationPostalCode}
                  onChangeText={setAssociationPostalCode}
                />
                <Text style={styles.label}>Ville</Text>
                <TextInput
                  style={styles.input}
                  value={associationCity}
                  onChangeText={setAssociationCity}
                />
              </>
            ) : (
              <>
                <CountryPickerField
                  label="Pays"
                  value={associationCountryEdit}
                  onChange={setAssociationCountryEdit}
                  placeholder="Choisir un pays"
                />
                <Text style={styles.label}>Rue / numéro (siège)</Text>
                <TextInput
                  style={styles.input}
                  value={associationAddress}
                  onChangeText={setAssociationAddress}
                />
                <Text style={styles.label}>Ville</Text>
                <TextInput
                  style={styles.input}
                  value={associationCity}
                  onChangeText={setAssociationCity}
                />
                <Text style={styles.label}>Code postal (optionnel)</Text>
                <TextInput
                  style={styles.input}
                  value={associationPostalCode}
                  onChangeText={setAssociationPostalCode}
                />
              </>
            )}
            <Text style={styles.label}>
              SIRET
              {addressScope === 'international' ? ' (optionnel hors France)' : ''}
            </Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              maxLength={14}
              value={siret}
              onChangeText={setSiret}
            />
          </>
        )}

        <Text style={styles.label}>E-mail</Text>
        <TextInput
          style={styles.input}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          value={email}
          onChangeText={setEmail}
        />

        <Text style={styles.label}>Nouveau mot de passe (optionnel)</Text>
        <TextInput
          style={styles.input}
          placeholder="Laisser vide pour ne pas changer"
          placeholderTextColor="#999999"
          value={newPassword}
          onChangeText={setNewPassword}
          secureTextEntry
        />
        <Text style={styles.label}>Confirmer le mot de passe</Text>
        <TextInput
          style={styles.input}
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          secureTextEntry
        />

        <TouchableOpacity
          style={[styles.button, loading && styles.buttonDisabled]}
          onPress={handleSave}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.buttonText}>Enregistrer</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  container: {
    padding: 24,
    paddingBottom: 40,
  },
  intro: {
    fontSize: 15,
    color: '#555555',
    marginBottom: 20,
  },
  presenceCard: {
    backgroundColor: '#ecfdf5',
    borderRadius: 14,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#a7f3d0',
  },
  presenceTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#14532d',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  presenceValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#166534',
    marginBottom: 8,
  },
  presenceLegend: {
    fontSize: 12,
    color: '#15803d',
    lineHeight: 17,
  },
  presenceEmpty: {
    fontSize: 13,
    color: '#64748B',
    marginBottom: 20,
    lineHeight: 19,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#222222',
    marginBottom: 8,
  },
  genderRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  genderChip: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: '#f5f5f5',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  genderChipActive: {
    backgroundColor: '#000000',
    borderColor: '#000000',
  },
  genderChipText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#000000',
  },
  genderChipTextActive: {
    color: '#ffffff',
  },
  input: {
    backgroundColor: '#f5f5f5',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: '#000000',
    marginBottom: 16,
  },
  button: {
    backgroundColor: '#000000',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '700',
  },
});
