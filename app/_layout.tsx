import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { useAppStore } from '@/store/app-store';

export default function RootLayout() {
  const isLoading = useAppStore((s) => s.isLoading);
  const checkSession = useAppStore((s) => s.checkSession);

  useEffect(() => {
    checkSession();
  }, []);

  if (isLoading) {
    return (
      <View style={styles.loading}>
        <Image
          source={require('../assets/images/kheir-splash-on-white.png')}
          style={styles.loadingLogoImage}
          resizeMode="contain"
          accessibilityLabel="Kheir"
        />
      </View>
    );
  }

  return (
    <>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: '#ffffff' },
          headerTintColor: '#000000',
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: '#ffffff' },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen
          name="login"
          options={{ title: 'Connexion', headerShown: false }}
        />
        <Stack.Screen
          name="register"
          options={{ title: 'Inscription', headerShown: false }}
        />
        <Stack.Screen
          name="(tabs)"
          options={{ headerShown: false, title: 'Accueil' }}
        />
        <Stack.Screen
          name="profil"
          options={{
            title: 'Mon profil',
            headerBackTitle: 'Paramètres',
          }}
        />
        <Stack.Screen
          name="association-membres"
          options={{
            title: 'Membres',
            headerBackTitle: 'Paramètres',
          }}
        />
        <Stack.Screen
          name="mission-detail"
          options={{ title: 'Détail mission' }}
        />
        <Stack.Screen
          name="candidatures-en-attente"
          options={{
            title: 'Candidatures en attente',
            headerBackTitle: 'Détail mission',
          }}
        />
        <Stack.Screen name="mission-chat" options={{ title: 'Messagerie' }} />
      </Stack>
      <StatusBar style="dark" />
    </>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 40,
  },
  loadingLogoImage: {
    width: '88%',
    maxWidth: 320,
    height: 220,
  },
});
