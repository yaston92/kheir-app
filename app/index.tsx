import { Redirect } from 'expo-router';

import { useAppStore } from '@/store/app-store';

/** Point d’entrée `/` : login si non connecté, sinon onglets principaux. */
export default function RootIndex() {
  const isAuthenticated = useAppStore((s) => s.isAuthenticated);

  if (!isAuthenticated) {
    return <Redirect href="/login" />;
  }
  return <Redirect href="/(tabs)" />;
}
