// cron-health, scope weekly : carrousels relancés après une coupure de la
// plateforme, 13/12/2026.
// Le 12/12, deux carrousels lancés d'affilée ont été coupés en route par la
// plateforme (« Le serveur a interrompu la génération avant la fin »). Depuis
// #2271, l'écran relance seul une fois : la cliente attend plus longtemps,
// sans voir d'erreur, et la coupure ne se voyait plus nulle part. Chaque
// relance laisse une ligne dans `frontend_debug_logs`
// (`src/lib/relance-coupure-log.ts`) avec son issue : réussie, ratée ou
// annulée par la cliente. Ligne du bilan du lundi : « ⚡ Carrousels relancés
// après coupure ». Seuil : 🟠 au-delà de 3 relances sur 7 jours, ou dès
// qu'une relance est ratée (coupée une deuxième fois ou autre erreur).
// TOUS les comptes comptent, internes compris (les essais aussi se font couper).
import { DAY } from "./lecture.ts";

export const EVENEMENT_RELANCE = "carrousel_relance_coupure";
export const SEUIL_RELANCES = 3;

export function relancesCoupure(rows: any[], { isClient, now }: { isClient: (userId: string) => boolean; now: number }) {
  const sept = rows.filter((r) => {
    const t = Date.parse(r?.created_at);
    return Number.isFinite(t) && now - t <= 7 * DAY && now - t >= 0;
  }).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const issue = (r: any) => String(r?.payload?.issue || "inconnue");
  const ratees = sept.filter((r) => issue(r) === "ratee");
  return {
    relances: sept.length,
    reussies: sept.filter((r) => issue(r) === "reussie").length,
    ratees: ratees.length,
    annulees: sept.filter((r) => issue(r) === "annulee").length,
    comptes: new Set(sept.map((r) => r.user_id || "inconnu")).size,
    clientes: new Set(sept.filter((r) => r.user_id && isClient(r.user_id)).map((r) => r.user_id)).size,
    alerte: sept.length > SEUIL_RELANCES || ratees.length > 0,
    derniere_ratee: ratees[0] ? {
      date: String(ratees[0].created_at).slice(0, 10),
      message: String(ratees[0].payload?.message || "").slice(0, 160),
    } : null,
  };
}

export async function lireRelancesCoupure(supabase: any, fetchAllRows: (s: any, t: string, c: string, m?: (q: any) => any) => Promise<any[]>, now: number) {
  return fetchAllRows(supabase, "frontend_debug_logs", "user_id, created_at, payload", (q) => q.eq("event", EVENEMENT_RELANCE).gte("created_at", new Date(now - 7 * DAY).toISOString()));
}
