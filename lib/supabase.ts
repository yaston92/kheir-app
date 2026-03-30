import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

// ─── CONFIGURATION SUPABASE ───────────────────────────────────────────────
// Les valeurs sont lues depuis le fichier .env à la racine du projet.
// Préfixe EXPO_PUBLIC_ obligatoire pour qu'Expo les expose côté client.
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

/** Mémoire en Node : `expo export -p web` (SSG) n’a pas `window` ; AsyncStorage y plante. */
const serverAuthMemory: Record<string, string> = {};
const serverSideAuthStorage = {
  getItem: (key: string) =>
    Promise.resolve(serverAuthMemory[key] ?? null) as Promise<string | null>,
  setItem: (key: string, value: string) => {
    serverAuthMemory[key] = value;
    return Promise.resolve();
  },
  removeItem: (key: string) => {
    delete serverAuthMemory[key];
    return Promise.resolve();
  },
};

function authStorage() {
  if (typeof window === 'undefined') {
    return serverSideAuthStorage;
  }
  return AsyncStorage;
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: authStorage(),
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
