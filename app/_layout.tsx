import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Linking from 'expo-linking';
import { useEffect } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { consumeSupabaseAuthUrl } from '@/lib/auth-deep-link';
import { supabase } from '@/lib/supabase';
import { useAppStore } from '@/store/app-store';

export default function RootLayout() {
  const isLoading = useAppStore((s) => s.isLoading);
  const checkSession = useAppStore((s) => s.checkSession);

  useEffect(() => {
    checkSession();
  }, []);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (
        event === 'SIGNED_IN' ||
        event === 'SIGNED_OUT' ||
        event === 'USER_UPDATED'
      ) {
        void checkSession();
      }
    });
    return () => data.subscription.unsubscribe();
  }, [checkSession]);

  useEffect(() => {
    let alive = true;
    const runUrl = async (url: string) => {
      const ok = await consumeSupabaseAuthUrl(url);
      if (alive && ok) await checkSession();
    };
    void (async () => {
      const initial = await Linking.getInitialURL();
      if (alive && initial) await runUrl(initial);
    })();
    const sub = Linking.addEventListener('url', (ev) => {
      void runUrl(ev.url);
    });
    return () => {
      alive = false;
      sub.remove();
    };
  }, [checkSession]);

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
          name="verify-email"
          options={{ title: 'Vérification e-mail', headerShown: false }}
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
