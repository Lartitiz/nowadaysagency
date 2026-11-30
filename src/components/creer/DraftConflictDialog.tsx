import { titleFromText } from "@/lib/idea-title";
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useWorkspaceId } from "@/hooks/use-workspace-query";
import { storedIdeaTakesFormat } from "@/features/creer/idea-format-guard";
import { externalizeCarouselMedia } from "@/lib/carousel-media";

const STEP_LABELS: Record<string, string> = {
  idea: "première idée",
  format: "choix du format",
  questions: "questions de cadrage",
  structure_review: "structure",
  hook_selection: "choix de l'accroche",
  user_slides: "tes slides",
  generating: "génération en cours",
  result: "contenu généré",
  edit: "relecture",
};

export interface DraftSummary {
  step: string;
  ideaText: string;
  selectedFormat: string | null;
  result: any;
  editContent: string;
  editingIdeaId?: string | null;
  visualSlides?: { slide_number: number; html: string }[];
  questions?: { id: string; question: string }[];
  answers?: Record<string, string>;
  isLinkedInCarousel?: boolean;
  photoCount?: number;
  photoSubject?: string;
  photoDescription?: string;
  forcedChannel?: string | null;
}

interface Props {
  open: boolean;
  draft: DraftSummary;
  newSubject: string;
  /** La demande rouvre un contenu déjà écrit (calendrier, Mes idées). */
  resuming?: boolean;
  onResume: () => void;
  onStartNew: () => void;
}

export default function DraftConflictDialog({ open, draft, newSubject, resuming = false, onResume, onStartNew }: Props) {
  const { user } = useAuth();
  const workspaceId = useWorkspaceId();
  const [saveFirst, setSaveFirst] = useState(true);
  const [busy, setBusy] = useState(false);
  // L'échec s'écrit aussi dans la fenêtre : au rejeu du 26/11, le message flottant n'a pas été vu.
  const [saveError, setSaveError] = useState<string | null>(null);
  const active = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const unsavedPhotoDraft = !draft.result && !draft.editContent && ((draft.photoCount ?? 0) > 0 || !!draft.photoSubject || !!draft.photoDescription);
  // Rejeu à l'écran du 26/11/2026 : sur un brouillon parti de photos, la case était
  // cochée d'office alors que l'enregistrement est impossible (les photos de départ ne
  // sont pas archivées dans Mes idées), et « Démarrer le nouveau contenu » ne faisait
  // rien de visible. On ne propose plus la case : la fenêtre dit que ce brouillon sera
  // abandonné, et le bouton démarre.
  const willSave = saveFirst && !unsavedPhotoDraft;

  const draftTitle = draft.ideaText?.trim() || "Contenu sans titre";
  const stepLabel = STEP_LABELS[draft.step] || draft.step;

  const saveDraftToIdeas = async () => {
    // The existing idea-saving path does not archive initial photo bytes.
    // Never announce that those photos are saved and then delete their draft.
    if (unsavedPhotoDraft) throw new Error("Reprends ce brouillon pour conserver ses photos, ou décoche l’enregistrement pour l’abandonner explicitement.");
    if (!user) throw new Error("Reconnecte-toi pour enregistrer ton contenu.");
    // A brief is resumed through the existing brief flow, with the same answers.
    if (!draft.result && draft.questions?.length) {
      const { error } = await supabase.from("content_briefs").insert({
        user_id: user.id,
        workspace_id: workspaceId && workspaceId !== user.id ? workspaceId : null,
        subject: draftTitle,
        format: draft.selectedFormat,
        questions: draft.questions,
        answers: draft.answers || {},
      });
      if (error) throw error;
      return;
    }
    const raw = draft.result?.raw ?? draft.result;
    const localContent = raw
      ? { ...raw, ...(draft.visualSlides?.length ? { visual_html: draft.visualSlides } : {}) }
      : (draft.editContent ? { content: draft.editContent } : draft.ideaText ? { content: draft.ideaText } : null);
    // Le brouillon gardé sur l'appareil porte ses photos dans le texte des slides.
    // Écrites telles quelles, elles faisaient une fiche de 1 à 2 Mo, en double
    // (content_data + content_draft) : mesuré en base le 28/11/2026. On les range
    // à part comme le fait la sauvegarde continue, la fiche ne garde que leurs liens.
    const contentData = localContent ? await externalizeCarouselMedia(localContent, user.id) : localContent;
    const canal = draft.forcedChannel || (draft.isLinkedInCarousel || draft.selectedFormat === "linkedin" ? "linkedin"
      : draft.selectedFormat === "newsletter" ? "newsletter"
      : draft.selectedFormat?.startsWith("pinterest") ? "pinterest" : "instagram");
    const payload: any = {
      user_id: user.id,
      workspace_id: workspaceId && workspaceId !== user.id ? workspaceId : undefined,
      titre: `📝 ${titleFromText(draftTitle)}`,
      angle: "brouillon",
      format: draft.selectedFormat || "post",
      canal,
      notes: "Brouillon mis de côté depuis l'espace Créer",
      content_draft:
        typeof contentData === "string" ? contentData : contentData ? JSON.stringify(contentData) : null,
      content_data: contentData,
    };
    // Fiche d'un autre format : nouvelle fiche, l'ancienne reste intacte (idea-format-guard.ts).
    if (draft.editingIdeaId && await storedIdeaTakesFormat(draft.editingIdeaId, payload.format)) {
      const { error } = await supabase
        .from("saved_ideas")
        .update({ ...payload, user_id: undefined, updated_at: new Date().toISOString() })
        .eq("id", draft.editingIdeaId);
      if (error) throw error;
    } else {
      const { error } = await supabase.from("saved_ideas").insert(payload);
      if (error) throw error;
    }
  };

  const handleStartNew = async () => {
    setBusy(true);
    setSaveError(null);
    try {
      if (willSave) {
        await saveDraftToIdeas();
        if (!active.current) return;
        toast.success("Brouillon enregistré dans ta boîte à idées");
      }
    } catch (e) {
      console.error("Save draft to ideas failed:", e);
      const message = "Impossible d’enregistrer le contenu. Il est conservé ici : réessaie ou reprends-le.";
      if (active.current) { toast.error(message); setSaveError(message); }
      return;
    } finally {
      if (active.current) setBusy(false);
    }
    if (active.current) onStartNew();
  };

  return (
    <Dialog open={open} onOpenChange={() => {}}>
      <DialogContent className="sm:max-w-md" onInteractOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Tu as déjà un contenu en cours</DialogTitle>
          <DialogDescription>
            {resuming ? "Qu'est-ce qu'on en fait avant d'ouvrir celui que tu reprends\u00a0?" : "Qu'est-ce qu'on en fait avant de lancer le nouveau\u00a0?"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="rounded-xl border border-border bg-muted/40 p-3">
            <p className="text-2xs uppercase tracking-wider text-muted-foreground font-semibold">
              En cours — {stepLabel}
            </p>
            <p className="text-sm text-foreground line-clamp-2">{draftTitle}</p>
          </div>

          {newSubject && (
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-3">
              <p className="text-2xs uppercase tracking-wider text-primary font-semibold">
                {resuming ? "À reprendre" : "Nouvelle demande"}
              </p>
              <p className="text-sm text-foreground line-clamp-2">{newSubject}</p>
            </div>
          )}

          {unsavedPhotoDraft ? (
            <p className="text-sm text-foreground" data-testid="draft-photo-notice">
              Ce brouillon part de photos : il ne peut pas être gardé dans tes idées tant qu’il n’est pas créé. Reprends-le pour le terminer, sinon il sera abandonné.
            </p>
          ) : (
            <label className="flex items-start gap-2 text-sm text-muted-foreground cursor-pointer">
              <Checkbox
                checked={saveFirst}
                onCheckedChange={(v) => setSaveFirst(v === true)}
                className="mt-0.5"
              />
              <span>Enregistrer le contenu en cours dans mes idées avant de le quitter</span>
            </label>
          )}
        </div>

        {saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}
        <div className="flex flex-col gap-2 pt-2">
          <Button className="rounded-full" onClick={handleStartNew} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {resuming ? "Ouvrir le contenu choisi" : "Démarrer le nouveau contenu"}
          </Button>
          <Button variant="outline" className="rounded-full" onClick={onResume} disabled={busy}>
            {resuming ? "Garder mon contenu en cours" : "Reprendre mon contenu en cours"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
