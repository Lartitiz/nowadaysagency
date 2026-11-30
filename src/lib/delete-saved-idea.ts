// Supprimer une idée depuis le panneau du calendrier, comme depuis Mes idées :
// la fiche, ses brouillons gardés sur l'appareil et, si elle était commencée,
// la demande jumelle des questions de Créer (sinon celle-ci réapparaîtrait
// dans Mes idées en « Pas terminé »). Ajouté avec la croix du panneau (30/11/2026).
import { supabase } from "@/integrations/supabase/client";
import { forgetIdeaDrafts } from "@/hooks/use-flow-persistence";
import { getIdeaState, type IdeaStateInput } from "@/lib/idea-state";
import { twinBriefIds } from "@/lib/brief-twins";

type Scope = { column: string; value: string };

export async function deleteSavedIdea(idea: IdeaStateInput & { id: string; titre: string }, scope: Scope): Promise<{ error: unknown }> {
  const { error } = await supabase.from("saved_ideas").delete().eq("id", idea.id);
  if (error) return { error };
  forgetIdeaDrafts(idea.id);
  if (getIdeaState(idea) !== "todo") {
    let query = (supabase.from("content_briefs") as any).select("id, subject").eq(scope.column, scope.value).is("calendar_post_id", null);
    if (scope.column === "user_id") query = query.is("workspace_id", null);
    const { data } = await query;
    const twins = twinBriefIds((data || []) as { id: string; subject: string | null }[], idea.titre);
    if (twins.length) {
      // L'idée est bien supprimée ; si la demande jumelle résiste, elle reviendra en « Pas terminé ».
      const { error: twinError } = await supabase.from("content_briefs").delete().in("id", twins);
      if (twinError) console.warn("Demande jumelle non supprimée", twinError);
    }
  }
  return { error: null };
}
