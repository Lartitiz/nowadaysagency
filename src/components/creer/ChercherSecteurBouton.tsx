// « Mon secteur » vide (Loom du 30/11/2026 : 5 actus grand public, 0 du secteur) :
// une recherche limitée au métier (newsjacking-ai, `secteur_seul`), dont les
// actus s'AJOUTENT à la liste : rien de ce qui est déjà affiché n'est effacé.
import { useState, type MutableRefObject } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { invokeWithHeartbeat } from "@/lib/invoke-with-heartbeat";
import type { Actu } from "./newsjacking-config";

export function nouvellesActusSecteur(avant: Actu[], recues: unknown): Actu[] {
  const liens = new Set(avant.map((a) => (a.source_url || "").toLowerCase()).filter(Boolean));
  return (Array.isArray(recues) ? (recues as Actu[]) : []).filter((a) => a?.type === "niche" && !liens.has((a.source_url || "").toLowerCase()));
}

export default function ChercherSecteurBouton({ workspaceId, actus, seenUrlsRef, onAjout }: {
  workspaceId?: string | null;
  actus: Actu[];
  seenUrlsRef: MutableRefObject<Set<string>>;
  /** Liste complète après ajout, et l'indice de la première actu ajoutée. */
  onAjout: (liste: Actu[], premier: number) => void;
}) {
  const [loading, setLoading] = useState(false);
  const chercher = async () => {
    setLoading(true);
    try {
      const { data, error } = await invokeWithHeartbeat("newsjacking-ai", {
        body: { workspace_id: workspaceId || undefined, intent: { vibes: [] }, force_macro: false, secteur_seul: true, excluded_urls: Array.from(seenUrlsRef.current).slice(-50) },
      }, 180000);
      if (error || data?.error) {
        toast.error(data?.error === "limit_reached" ? (data?.message || "Tu as atteint une de tes limites du mois.") : "La recherche dans ton secteur a échoué, réessaie.");
        return;
      }
      const neuves = nouvellesActusSecteur(actus, data?.actus);
      if (neuves.length === 0) {
        toast("Pas d'actu datée de ton secteur cette semaine. Réessaie dans quelques jours, ou colle le lien d'un article.");
        return;
      }
      for (const a of neuves) if (a.source_url) seenUrlsRef.current.add(a.source_url);
      onAjout([...actus, ...neuves], actus.length);
    } catch {
      toast.error("La recherche dans ton secteur a échoué, réessaie.");
    } finally {
      setLoading(false);
    }
  };
  return (
    <Button size="sm" onClick={chercher} disabled={loading} className="gap-1.5" data-testid="newsjacking-chercher-secteur">
      {loading ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Je cherche l'actu de ton métier… (environ 40 s)</> : (actus.some((a) => a.type === "niche") ? "🎯 Plus d'actus de mon secteur · 3 crédits" : "🎯 Chercher dans mon secteur · 3 crédits")}
    </Button>
  );
}
