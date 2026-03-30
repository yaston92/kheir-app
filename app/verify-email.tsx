import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppStore } from '@/store/app-store';

export default function VerifyEmailScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ email?: string | string[] }>();
  const email = useMemo(() => {
    const raw = params.email;
    if (Array.isArray(raw)) return (raw[0] ?? '').trim().toLowerCase();
    return (raw ?? '').trim().toLowerCase();
  }, [params.email]);

  const resendSignupVerificationEmail = useAppStore(
    (s) => s.resendSignupVerificationEmail
  );

  const [sending, setSending] = useState(false);

  const handleResend = async () => {
    if (!email) {
      Alert.alert('E-mail manquant', 'Reviens à l’inscription ou à la connexion.');
      return;
    }
    setSending(true);
    const result = await resendSignupVerificationEmail(email);
    setSending(false);
    if (result.success) {
      Alert.alert(
        'E-mail envoyé',
        'Vérifie ta boîte de réception et tes courriers indésirables.'
      );
    } else {
      Alert.alert('Erreur', result.error ?? 'Impossible d’envoyer le mail.');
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
            paddingTop: insets.top + 24,
            paddingBottom: Math.max(insets.bottom, 24),
          },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Image
            source={require('../assets/images/kheir-wordmark-on-white.png')}
            style={styles.logoImage}
            resizeMode="contain"
            accessibilityRole="header"
            accessibilityLabel="Kheir"
          />
          <Text style={styles.title}>Confirme ton adresse e-mail</Text>
          <Text style={styles.body}>
            Un lien de vérification a été envoyé
            {email ? (
              <>
                {' à :\n'}
                <Text style={styles.emailEmphasis}>{email}</Text>
              </>
            ) : (
              ' à l’adresse indiquée lors de l’inscription.'
            )}
            {'\n\n'}
            Ouvre ce lien pour activer ton compte, puis connecte-toi depuis
            l’app.
          </Text>
        </View>

        <TouchableOpacity
          style={[styles.button, sending && styles.buttonDisabled]}
          onPress={handleResend}
          disabled={sending || !email}
        >
          {sending ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.buttonText}>Renvoyer le mail</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondary}
          onPress={() => router.replace('/login')}
        >
          <Text style={styles.secondaryText}>Retour à la connexion</Text>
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
    flexGrow: 1,
    paddingHorizontal: 24,
  },
  header: {
    alignItems: 'center',
    marginBottom: 28,
  },
  logoImage: {
    width: '100%',
    maxWidth: 280,
    height: 52,
    marginBottom: 24,
    backgroundColor: '#FFFFFF',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#111827',
    textAlign: 'center',
    marginBottom: 14,
  },
  body: {
    fontSize: 16,
    lineHeight: 24,
    color: '#4B5563',
    textAlign: 'center',
  },
  emailEmphasis: {
    fontWeight: '600',
    color: '#111827',
  },
  button: {
    backgroundColor: '#000000',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 16,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  secondary: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2563EB',
  },
});
