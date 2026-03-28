/** Nom d'utilisateur : 3–20 caractères, lettres (a–z, A–Z), chiffres, underscore ; espaces → _ */
export const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,20}$/;

/**
 * Saisie en direct : chaque espace devient « _ », caractères invalides supprimés, max 20.
 * Pas de trim ici : un espace en fin de saisie doit produire un « _ » visible tout de suite.
 */
export function sanitizeUsernameInput(s: string): string {
  const underscored = s.replace(/\s+/g, '_');
  const cleaned = underscored.replace(/[^a-zA-Z0-9_]/g, '');
  return cleaned.slice(0, 20);
}

/** Valeur finalisée pour validation / envoi (début et fin sans espaces). */
export function normalizeUsername(s: string): string {
  return sanitizeUsernameInput(s.trim());
}

export function isValidUsernameFormat(s: string): boolean {
  const t = normalizeUsername(s);
  return USERNAME_PATTERN.test(t);
}
