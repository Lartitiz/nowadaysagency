import { supabase } from "@/integrations/supabase/client";

/**
 * Garde en base le dernier écran du questionnaire atteint (01/12/2026).
 *
 * La progression ne vivait que dans le navigateur (`lac_onboarding_step`) :
 * sans cookies acceptés, on ne savait pas où une inscrite s'était arrêtée
 * (PostHog n'en voyait que 3 sur 9). On écrit donc l'écran atteint dans la
 * colonne `profiles.onboarding_step`, qui existait déjà sans être lue par
 * l'outil (seul le bilan du lundi la lit).
 *
 * - On ne fait qu'AVANCER : une valeur plus haute déjà en base n'est jamais
 *   écrasée (retour en arrière, deuxième onglet, brouillon d'un autre appareil).
 * - Jamais sur un questionnaire déjà fini (refaire son démarrage ne doit pas
 *   faire croire à un abandon).
 * - Sans attente ni message d'erreur : c'est une mesure, pas une sauvegarde.
 *   Si la fiche profil n'existe pas encore, la mise à jour ne touche rien.
 */
export async function recordOnboardingStepReached(userId: string, step: number): Promise<void> {
  if (!userId || !Number.isInteger(step) || step < 1) return;
  try {
    const { error } = await supabase
      .from("profiles")
      .update({ onboarding_step: step })
      .eq("user_id", userId)
      .eq("onboarding_completed", false)
      .or(`onboarding_step.is.null,onboarding_step.lt.${step}`);
    // Lue mais sans message à l'écran : la personne n'a rien à faire d'une
    // mesure perdue, on la laisse seulement dans la console.
    if (error) console.warn("[onboarding] écran atteint non enregistré", error.message);
  } catch {
    /* mesure seulement : on ne bloque jamais le questionnaire */
  }
}
