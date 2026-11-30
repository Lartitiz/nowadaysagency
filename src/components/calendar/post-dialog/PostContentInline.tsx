// Le contenu d'un post du calendrier (slides, script) montré DANS la fenêtre,
// avec retour à la version d'origine. Avant le 30/11/2026, c'était une vue qui
// glissait sur le côté (bouton plein écran) : deux façons d'ouvrir le même
// contenu, Laetitia en voulait une seule, comme l'écran des stories.
// `savedPreviewContent` et `previewMounted` restent dans la fenêtre (anti-mise
// à jour après démontage) et arrivent en props.
import { useState, type MutableRefObject } from "react";
import { SavedContentPreview } from "@/components/SavedContentPreview";
import { RevertToOriginalButton } from "@/components/ContentPreview";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { friendlyError } from "@/lib/error-messages";
import { toast } from "sonner";
import { isCalendarStories } from "@/lib/calendar-stories-resume";
import type { CalendarPost } from "@/lib/calendar-constants";

interface PostContentInlineProps {
  editingPost: CalendarPost | null;
  column: string;
  value: string;
  savedPreviewContent: any;
  setSavedPreviewContent: (content: any) => void;
  previewMounted: MutableRefObject<boolean>;
  handleOpenAtelier: () => Promise<void>;
}

export function PostContentInline({ editingPost, column, value, savedPreviewContent, setSavedPreviewContent, previewMounted, handleOpenAtelier }: PostContentInlineProps) {
  // Relu après un retour à l'original (la vue sur le côté se fermait, ici elle reste).
  const [revision, setRevision] = useState(0);
  const type = (editingPost?.story_sequence_detail as any)?.type || "";
  // Rien à montrer ici : pas de contenu structuré, une composition photo, ou une
  // série de stories (elle a déjà ses vignettes dans la fenêtre).
  if (!editingPost || !type || type === "photo_composition" || isCalendarStories(editingPost.story_sequence_detail)) return null;
  return (
    <section className="space-y-3 rounded-[12px] border border-border bg-card/40 p-3" data-testid="post-content-inline">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-semibold">
            {(editingPost?.story_sequence_detail as any)?.type === "reel" ? "🎬 Script complet"
              : (editingPost?.story_sequence_detail as any)?.type === "carousel" ? "📑 Slides détaillées"
              : (editingPost?.story_sequence_detail as any)?.type === "carousel_photo" ? "📸 Carrousel photo"
              : (editingPost?.story_sequence_detail as any)?.type === "carousel_mix" ? "✨ Carrousel mixte"
              : "📱 Séquence complète"}
          </h3>
          {/^carousel/.test((editingPost?.story_sequence_detail as any)?.type || "") && <Button size="sm" className="rounded-pill" onClick={() => { void handleOpenAtelier(); }}>Modifier dans l’éditeur de carrousel</Button>}
        </div>
        <div className="space-y-4">
          {<SavedContentPreview
            key={`${editingPost.id}:${revision}`}
            target={{ table: "calendar_posts", id: editingPost.id, scope: { column, value } }}
            editable={!/^carousel/.test((savedPreviewContent as any)?.type || "")}
            onLoaded={(row) => { if (previewMounted.current) setSavedPreviewContent(row.story_sequence_detail); }}
            onSaved={(receipt) => {
              if (previewMounted.current) setSavedPreviewContent(receipt.row.story_sequence_detail);
            }}
          />}
          {editingPost && (editingPost as any).original_content_data && (
            <RevertToOriginalButton onRevert={async () => {
              const original = (editingPost as any).original_content_data;
              const { error } = await supabase.from("calendar_posts").update({ story_sequence_detail: original, updated_at: new Date().toISOString() } as any).eq("id", editingPost.id);
              if (error) {
                console.error("Erreur technique:", error);
                toast.error("Erreur", { description: friendlyError(error) });
                return;
              }
              toast.success("Version originale restaurée");
              if (previewMounted.current) { setSavedPreviewContent(original); setRevision((r) => r + 1); }
            }} />
          )}
        </div>
    </section>
  );
}
