import * as Linking from 'expo-linking';

import { supabase } from '@/lib/supabase';

/**
 * URL de redirection après confirmation e-mail :
 * - Si `EXPO_PUBLIC_AUTH_EMAIL_LANDING_URL` est une URL https (page `public/auth-email-ok.html` déployée),
 *   les mails pointent vers cette page (« Merci… ») puis ouvrent `kheir://auth/callback` avec les jetons.
 * - Sinon : deep link direct (peut afficher une page vide dans le navigateur).
 *
 * Supabase : ajoute l’URL exacte dans Authentication → URL configuration → Redirect URLs,
 * ainsi que `kheir://auth/callback` et les URLs exp:// en dev si besoin.
 */
export function getEmailRedirectUrl(): string {
  const landing = process.env.EXPO_PUBLIC_AUTH_EMAIL_LANDING_URL?.trim();
  if (landing && /^https:\/\//i.test(landing)) {
    return landing;
  }
  return Linking.createURL('auth/callback');
}

/**
 * Après clic sur le lien du mail de confirmation : établit la session (implicit #fragment ou PKCE ?code=).
 */
export async function consumeSupabaseAuthUrl(url: string): Promise<boolean> {
  if (
    !url ||
    (!url.includes('access_token') &&
      !url.includes('refresh_token') &&
      !url.includes('code='))
  ) {
    return false;
  }

  try {
    const codeMatch = url.match(/[?&#]code=([^&#]+)/);
    if (codeMatch?.[1]) {
      const code = decodeURIComponent(codeMatch[1]);
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error && __DEV__) {
        console.warn('[consumeSupabaseAuthUrl] exchangeCodeForSession', error);
      }
      return !error;
    }

    const hashIndex = url.indexOf('#');
    const fragment = hashIndex >= 0 ? url.slice(hashIndex + 1) : '';
    const queryString =
      fragment ||
      (url.includes('?') ? url.split('?').pop()!.split('#')[0] : '');
    if (!queryString) return false;

    const params = new URLSearchParams(queryString);
    const access_token = params.get('access_token');
    const refresh_token = params.get('refresh_token');
    if (!access_token || !refresh_token) return false;

    const { error } = await supabase.auth.setSession({
      access_token,
      refresh_token,
    });
    if (error && __DEV__) {
      console.warn('[consumeSupabaseAuthUrl] setSession', error);
    }
    return !error;
  } catch (e) {
    if (__DEV__) console.warn('[consumeSupabaseAuthUrl]', e);
    return false;
  }
}
