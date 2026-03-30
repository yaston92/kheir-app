import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AddressAutocomplete } from '@/components/AddressAutocomplete';
import { CountryPickerField } from '@/components/CountryPickerField';
import {
  isValidUsernameFormat,
  normalizeUsername,
  sanitizeUsernameInput,
} from '@/lib/validation';
import { useAppStore } from '@/store/app-store';
import type {
  AddressScope,
  UserGender,
  UserRole,
  VolunteerPublicNameMode,
} from '@/types';

export default function RegisterScreen() {
  const register = useAppStore((s) => s.register);
  const insets = useSafeAreaInsets();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole | null>(null);
  const [associationName, setAssociationName] = useState('');
  const [associationAddress, setAssociationAddress] = useState('');
  const [associationPostalCode, setAssociationPostalCode] = useState('');
  const [associationCity, setAssociationCity] = useState('');
  const [siret, setSiret] = useState('');
  const [userAddress, setUserAddress] = useState('');
  const [userPostalCode, setUserPostalCode] = useState('');
  const [userCity, setUserCity] = useState('');
  const [username, setUsername] = useState('');
  const [gender, setGender] = useState<UserGender | null>(null);
  const [publicNameMode, setPublicNameMode] =
    useState<VolunteerPublicNameMode>('username');
  const [addressScope, setAddressScope] = useState<AddressScope | null>(null);
  const [manualCountry, setManualCountry] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setAddressScope(null);
    setManualCountry('');
  }, [role]);

  const handleRegister = async () => {
    if (!role) {
      Alert.alert('Rôle manquant', 'Merci de choisir un rôle.');
      return;
    }

    if (!addressScope) {
      Alert.alert(
        'Localisation',
        'Merci d’indiquer si tu es en France ou dans le reste du monde.'
      );
      return;
    }

    if (
      role === 'benevole' &&
      (!gender || (gender !== 'homme' && gender !== 'femme'))
    ) {
      Alert.alert('Genre', 'Merci d’indiquer si tu es homme ou femme.');
      return;
    }

    if (role === 'benevole' && (!firstName.trim() || !lastName.trim())) {
      Alert.alert('Champs manquants', 'Merci de remplir ton prénom et ton nom.');
      return;
    }

    if (role === 'benevole') {
      if (addressScope === 'france') {
        if (
          !userAddress.trim() ||
          !userPostalCode.trim() ||
          !userCity.trim()
        ) {
          Alert.alert(
            'Adresse obligatoire',
            'Merci d’indiquer ta rue, ton code postal et ta ville (recherche d’adresse).'
          );
          return;
        }
        if (userPostalCode.replace(/\s/g, '').length !== 5) {
          Alert.alert(
            'Code postal',
            'Le code postal doit contenir 5 chiffres.'
          );
          return;
        }
      } else {
        if (!manualCountry.trim() || !userAddress.trim() || !userCity.trim()) {
          Alert.alert(
            'Adresse obligatoire',
            'Merci d’indiquer le pays, la rue et la ville.'
          );
          return;
        }
      }
    }

    if (role === 'association' && !associationName.trim()) {
      Alert.alert('Champ manquant', "Merci d'indiquer la raison sociale.");
      return;
    }

    if (role === 'association') {
      if (addressScope === 'france') {
        if (
          !associationAddress.trim() ||
          !associationPostalCode.trim() ||
          !associationCity.trim()
        ) {
          Alert.alert(
            'Champs manquants',
            'Merci d\'indiquer la rue, le code postal et la ville du siège.'
          );
          return;
        }
        if (associationPostalCode.replace(/\s/g, '').length !== 5) {
          Alert.alert(
            'Code postal',
            'Le code postal doit contenir 5 chiffres.'
          );
          return;
        }
      } else {
        if (
          !manualCountry.trim() ||
          !associationAddress.trim() ||
          !associationCity.trim()
        ) {
          Alert.alert(
            'Champs manquants',
            'Merci d’indiquer le pays, la rue et la ville du siège.'
          );
          return;
        }
      }
      const siretDigits = siret.replace(/\s/g, '');
      if (addressScope === 'france' && siretDigits.length !== 14) {
        Alert.alert(
          'SIRET invalide',
          'Le numéro SIRET doit contenir 14 chiffres.'
        );
        return;
      }
      if (
        addressScope === 'international' &&
        siretDigits.length > 0 &&
        siretDigits.length !== 14
      ) {
        Alert.alert(
          'SIRET invalide',
          'Si tu renseignes un SIRET, il doit contenir 14 chiffres (ou laisse vide).'
        );
        return;
      }
    }

    const u = normalizeUsername(username);
    if (!isValidUsernameFormat(u)) {
      Alert.alert(
        'Nom d\'utilisateur',
        'Identifiant : 3 à 20 caractères (lettres, chiffres, _) ; les espaces deviennent des _.'
      );
      return;
    }

    if (!email.trim() || !password.trim()) {
      Alert.alert('Champs manquants', 'Merci de remplir l’e-mail et le mot de passe.');
      return;
    }

    if (password.length < 6) {
      Alert.alert(
        'Mot de passe trop court',
        'Le mot de passe doit contenir au moins 6 caractères.'
      );
      return;
    }

    setLoading(true);
    const result = await register({
      firstName: role === 'association' ? associationName.trim() : firstName,
      lastName: role === 'association' ? '' : lastName,
      email,
      password,
      role,
      username: u,
      associationName: role === 'association' ? associationName : '',
      siret:
        role === 'association' ? siret.replace(/\s/g, '') : '',
      associationAddress:
        role === 'association' ? associationAddress.trim() : '',
      associationPostalCode:
        role === 'association' && addressScope === 'france'
          ? associationPostalCode.replace(/\s/g, '').trim()
          : role === 'association'
            ? associationPostalCode.replace(/\s/g, '').trim()
            : '',
      associationCity:
        role === 'association' ? associationCity.trim() : '',
      userAddress: role === 'benevole' ? userAddress.trim() : '',
      userPostalCode:
        role === 'benevole'
          ? userPostalCode.replace(/\s/g, '').trim()
          : '',
      addressScope,
      userCountry:
        role === 'benevole'
          ? addressScope === 'france'
            ? 'France'
            : manualCountry.trim()
          : 'France',
      associationCountry:
        role === 'association'
          ? addressScope === 'france'
            ? 'France'
            : manualCountry.trim()
          : 'France',
      userCity: role === 'benevole' ? userCity.trim() : '',
      gender:
        role === 'benevole' && gender ? gender : undefined,
      volunteerPublicNameMode:
        role === 'benevole' ? publicNameMode : undefined,
    });
    setLoading(false);

    if (result.success) {
      if ('needsEmailVerification' in result && result.needsEmailVerification) {
        router.replace({
          pathname: '/verify-email',
          params: { email: result.email },
        } as unknown as Href);
      } else {
        router.replace('/');
      }
    } else {
      Alert.alert('Erreur', result.error ?? "L'inscription a échoué.");
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.container,
          {
            paddingTop: insets.top + 16,
            paddingBottom: Math.max(insets.bottom, 16) + 24,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
      >
        <View style={styles.header}>
          <Image
            source={require('../assets/images/kheir-wordmark-on-white.png')}
            style={styles.logoImage}
            resizeMode="contain"
            accessibilityRole="header"
            accessibilityLabel="Kheir"
          />
          <Text style={styles.subtitle}>Crée ton compte</Text>
        </View>

        <View style={styles.form}>
          <Text style={styles.label}>Je suis...</Text>
          <View style={styles.roleRow}>
            <TouchableOpacity
              style={[
                styles.roleButton,
                role === 'benevole' && styles.roleButtonActive,
              ]}
              onPress={() => setRole('benevole')}
            >
              <Text
                style={[
                  styles.roleButtonText,
                  role === 'benevole' && styles.roleButtonTextActive,
                ]}
              >
                Bénévole
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.roleButton,
                role === 'association' && styles.roleButtonActive,
              ]}
              onPress={() => setRole('association')}
            >
              <Text
                style={[
                  styles.roleButtonText,
                  role === 'association' && styles.roleButtonTextActive,
                ]}
              >
                Association
              </Text>
            </TouchableOpacity>
          </View>

          {role === 'benevole' && (
            <>
              <Text style={styles.label}>Genre</Text>
              <View style={styles.roleRow}>
                <TouchableOpacity
                  style={[
                    styles.roleButton,
                    gender === 'homme' && styles.roleButtonActive,
                  ]}
                  onPress={() => setGender('homme')}
                >
                  <Text
                    style={[
                      styles.roleButtonText,
                      gender === 'homme' && styles.roleButtonTextActive,
                    ]}
                  >
                    Homme
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.roleButton,
                    gender === 'femme' && styles.roleButtonActive,
                  ]}
                  onPress={() => setGender('femme')}
                >
                  <Text
                    style={[
                      styles.roleButtonText,
                      gender === 'femme' && styles.roleButtonTextActive,
                    ]}
                  >
                    Femme
                  </Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>Prénom</Text>
              <TextInput
                style={styles.input}
                placeholder="Ton prénom"
                placeholderTextColor="#999999"
                value={firstName}
                onChangeText={setFirstName}
              />

              <Text style={styles.label}>Nom</Text>
              <TextInput
                style={styles.input}
                placeholder="Ton nom"
                placeholderTextColor="#999999"
                value={lastName}
                onChangeText={setLastName}
              />

              <Text style={styles.label}>Où habites-tu ?</Text>
              <View style={styles.roleRow}>
                <TouchableOpacity
                  style={[
                    styles.roleButton,
                    addressScope === 'france' && styles.roleButtonActive,
                  ]}
                  onPress={() => setAddressScope('france')}
                >
                  <Text
                    style={[
                      styles.roleButtonText,
                      addressScope === 'france' &&
                        styles.roleButtonTextActive,
                    ]}
                  >
                    France
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.roleButton,
                    addressScope === 'international' &&
                      styles.roleButtonActive,
                  ]}
                  onPress={() => setAddressScope('international')}
                >
                  <Text
                    style={[
                      styles.roleButtonText,
                      addressScope === 'international' &&
                        styles.roleButtonTextActive,
                    ]}
                    numberOfLines={2}
                  >
                    Reste du monde
                  </Text>
                </TouchableOpacity>
              </View>

              {addressScope === 'france' && (
                <>
                  <AddressAutocomplete
                    label="Adresse (obligatoire)"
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
              )}

              {addressScope === 'international' && (
                <>
                  <CountryPickerField
                    label="Pays"
                    value={manualCountry}
                    onChange={setManualCountry}
                    placeholder="Choisir un pays"
                  />
                  <Text style={styles.label}>Rue / numéro</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Adresse complète"
                    placeholderTextColor="#999999"
                    value={userAddress}
                    onChangeText={setUserAddress}
                  />
                  <Text style={styles.label}>Ville</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ville"
                    placeholderTextColor="#999999"
                    value={userCity}
                    onChangeText={setUserCity}
                  />
                  <Text style={styles.label}>
                    Code postal (optionnel)
                  </Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Si applicable"
                    placeholderTextColor="#999999"
                    value={userPostalCode}
                    onChangeText={setUserPostalCode}
                  />
                </>
              )}
            </>
          )}

          {role === 'association' && (
            <>
              <Text style={styles.label}>Raison sociale</Text>
              <TextInput
                style={styles.input}
                placeholder="Ex : Association Espoir"
                placeholderTextColor="#999999"
                value={associationName}
                onChangeText={setAssociationName}
              />

              <Text style={styles.label}>Où se trouve le siège ?</Text>
              <View style={styles.roleRow}>
                <TouchableOpacity
                  style={[
                    styles.roleButton,
                    addressScope === 'france' && styles.roleButtonActive,
                  ]}
                  onPress={() => setAddressScope('france')}
                >
                  <Text
                    style={[
                      styles.roleButtonText,
                      addressScope === 'france' &&
                        styles.roleButtonTextActive,
                    ]}
                  >
                    France
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.roleButton,
                    addressScope === 'international' &&
                      styles.roleButtonActive,
                  ]}
                  onPress={() => setAddressScope('international')}
                >
                  <Text
                    style={[
                      styles.roleButtonText,
                      addressScope === 'international' &&
                        styles.roleButtonTextActive,
                    ]}
                    numberOfLines={2}
                  >
                    Reste du monde
                  </Text>
                </TouchableOpacity>
              </View>

              {addressScope === 'france' && (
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
                    placeholder="Ex : 75010"
                    placeholderTextColor="#999999"
                    value={associationPostalCode}
                    onChangeText={setAssociationPostalCode}
                    keyboardType="numeric"
                    maxLength={5}
                  />

                  <Text style={styles.label}>Ville</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ex : Paris"
                    placeholderTextColor="#999999"
                    value={associationCity}
                    onChangeText={setAssociationCity}
                  />
                </>
              )}

              {addressScope === 'international' && (
                <>
                  <CountryPickerField
                    label="Pays"
                    value={manualCountry}
                    onChange={setManualCountry}
                    placeholder="Choisir un pays"
                  />
                  <Text style={styles.label}>Rue / numéro (siège)</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Adresse du siège"
                    placeholderTextColor="#999999"
                    value={associationAddress}
                    onChangeText={setAssociationAddress}
                  />
                  <Text style={styles.label}>Ville</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Ville"
                    placeholderTextColor="#999999"
                    value={associationCity}
                    onChangeText={setAssociationCity}
                  />
                  <Text style={styles.label}>
                    Code postal (optionnel)
                  </Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Si applicable"
                    placeholderTextColor="#999999"
                    value={associationPostalCode}
                    onChangeText={setAssociationPostalCode}
                  />
                </>
              )}

              <Text style={styles.label}>
                SIRET
                {addressScope === 'international'
                  ? ' (optionnel hors France)'
                  : ''}
              </Text>
              <TextInput
                style={styles.input}
                placeholder={
                  addressScope === 'international'
                    ? '14 chiffres si tu en as un'
                    : '14 chiffres'
                }
                placeholderTextColor="#999999"
                value={siret}
                onChangeText={setSiret}
                keyboardType="numeric"
                maxLength={14}
              />
            </>
          )}

          {role !== null && (
            <>
              <Text style={styles.label}>Nom d&apos;utilisateur</Text>
              <TextInput
                style={styles.input}
                placeholder="ex : Marie_Dupont"
                placeholderTextColor="#999999"
                value={username}
                onChangeText={(t) => setUsername(sanitizeUsernameInput(t))}
                autoCapitalize="words"
                autoCorrect={false}
              />
              {role === 'benevole' && (
                <>
                  <Text style={styles.label}>
                    Ce qui sera visible par les tiers
                  </Text>
                  <View style={styles.roleRow}>
                    <TouchableOpacity
                      style={[
                        styles.roleButton,
                        publicNameMode === 'username' &&
                          styles.roleButtonActive,
                      ]}
                      onPress={() => setPublicNameMode('username')}
                    >
                      <Text
                        style={[
                          styles.roleButtonText,
                          publicNameMode === 'username' &&
                            styles.roleButtonTextActive,
                        ]}
                        numberOfLines={2}
                      >
                        Pseudo
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.roleButton,
                        publicNameMode === 'real_name' &&
                          styles.roleButtonActive,
                      ]}
                      onPress={() => setPublicNameMode('real_name')}
                    >
                      <Text
                        style={[
                          styles.roleButtonText,
                          publicNameMode === 'real_name' &&
                            styles.roleButtonTextActive,
                        ]}
                        numberOfLines={2}
                      >
                        Prénom et nom
                      </Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}

              <Text style={styles.label}>Email</Text>
              <TextInput
                style={styles.input}
                placeholder="ton@email.com"
                placeholderTextColor="#999999"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />

              <Text style={styles.label}>Mot de passe</Text>
              <TextInput
                style={styles.input}
                placeholder="6 caractères minimum"
                placeholderTextColor="#999999"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
              />
            </>
          )}

          <TouchableOpacity
            style={[styles.button, loading && styles.buttonDisabled]}
            onPress={handleRegister}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.buttonText}>Créer mon compte</Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>Déjà un compte ?</Text>
          <TouchableOpacity onPress={() => router.back()}>
            <Text style={styles.footerLink}>Se connecter</Text>
          </TouchableOpacity>
        </View>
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
    flexGrow: 1,
    justifyContent: 'flex-start',
    paddingHorizontal: 24,
  },
  header: {
    alignItems: 'center',
    marginBottom: 32,
  },
  logoImage: {
    width: '100%',
    maxWidth: 280,
    aspectRatio: 1024 / 175,
    marginBottom: 8,
    backgroundColor: '#ffffff',
  },
  subtitle: {
    fontSize: 18,
    color: '#555555',
  },
  form: {
    marginBottom: 24,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#222222',
    marginBottom: 8,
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
  roleRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  roleButton: {
    flex: 1,
    backgroundColor: '#f5f5f5',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  roleButtonActive: {
    backgroundColor: '#000000',
    borderColor: '#000000',
  },
  roleButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#000000',
  },
  roleButtonTextActive: {
    color: '#ffffff',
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
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  footerText: {
    fontSize: 15,
    color: '#555555',
  },
  footerLink: {
    fontSize: 15,
    fontWeight: '700',
    color: '#000000',
  },
});
