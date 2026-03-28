import { CandidaturesRecuesScreen } from '@/screens/candidatures-recues-screen';

/**
 * Écran Stack (header + retour) pour les candidatures filtrées depuis la fiche mission.
 * L’onglet « Candidatures » reste sur (tabs)/candidatures-recues.
 */
export default function CandidaturesEnAttenteScreen() {
  return <CandidaturesRecuesScreen variant="stack" />;
}
