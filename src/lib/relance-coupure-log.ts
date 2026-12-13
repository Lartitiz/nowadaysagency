// Trace d'une relance de carrousel après une coupure de la plateforme (#2271).
// La relance cache la coupure à la cliente : sans cette ligne, aucune routine
// ne verrait que le serveur coupe plus souvent. Lue par le bilan du lundi
// (cron-health, « ⚡ Carrousels relancés après coupure »).
import { supabase } from "@/integrations/supabase/client";

export const EVENEMENT_RELANCE_COUPURE = "carrousel_relance_coupure";

export type IssueRelance = "reussie" | "ratee" | "annulee";

export function issueDeLaRelance(error: { message?: string } | null | undefined, aborted: boolean): IssueRelance {
  if (aborted) return "annulee";
  return error ? "ratee" : "reussie";
}

export function logRelanceCoupure(userId: string | null | undefined, issue: IssueRelance, message?: string): void {
  if (!userId) return;
  // eslint-disable-next-line nowadays/require-supabase-error-check -- trace fire-and-forget volontaire (erreur avalée par le .then(noop, noop))
  supabase.from("frontend_debug_logs").insert({
    user_id: userId,
    event: EVENEMENT_RELANCE_COUPURE,
    payload: { fonction: "carousel-ai", issue, message: message ? String(message).slice(0, 160) : null },
  }).then(() => {}, () => {});
}
