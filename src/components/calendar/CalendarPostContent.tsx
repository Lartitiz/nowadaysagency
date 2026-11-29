import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { TextareaWithVoice as Textarea } from "@/components/ui/textarea-with-voice";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sparkles, Copy, Loader2, MoreHorizontal, CheckCircle2 } from "lucide-react";
import type { CalendarPost } from "@/lib/calendar-constants";
import { downloadVisualUrls } from "@/lib/download-visual-urls";
import { toast } from "sonner";
import { isCalendarStories } from "@/lib/calendar-stories-resume";
import { CalendarStoriesOverview } from "./post-dialog/CalendarStoriesOverview";

interface Props {
  editingPost: CalendarPost | null;
  theme: string;
  contentDraft: string | null;
  setContentDraft: (v: string | null) => void;
  accroche: string | null;
  setAccroche: (v: string | null) => void;
  status: string;
  setStatus: (s: string) => void;
  isGenerating: boolean;
  onSmartGenerate: () => void;
  onCopy: () => void;
  onOpenAtelier: () => void;
  onNavigateToDeepen: () => void;
  postCanal: string;
  format: string | null;
  angle: string | null;
  objectif: string | null;
  notes: string;
  mediaUrls: string[];
  onSaveAndClose: () => void;
  onShowContentViewer?: () => void;
  /** Contenu structuré à jour (story_sequence_detail, relu après une retouche). */
  storyDetail?: any;
  /** Ouvre l'éditeur de stories, sur la story donnée si un numéro est passé. */
  onOpenStoriesEditor?: (storyIndex?: number) => void;
}

export function CalendarPostContent({
  editingPost, theme, contentDraft, setContentDraft, accroche, setAccroche,
  status, setStatus, isGenerating, onSmartGenerate, onCopy, onOpenAtelier,
  onNavigateToDeepen, postCanal, format,
  angle, objectif, notes, mediaUrls, onSaveAndClose, onShowContentViewer,
  storyDetail, onOpenStoriesEditor,
}: Props) {
  const navigate = useNavigate();
  const [isEditing, setIsEditing] = useState(false);
  const [isDownloadingVisuals, setIsDownloadingVisuals] = useState(false);

  if (!editingPost || !theme.trim()) return null;

  const hasContent = !!(contentDraft || editingPost.generated_content_id);
  const isPublished = status === "published";
  const isReady = status === "ready" || status === "draft_ready";

  const handleDownloadVisuals = async () => {
    if (isDownloadingVisuals || mediaUrls.length === 0) return;
    setIsDownloadingVisuals(true);
    try {
      const count = await downloadVisualUrls(mediaUrls, theme || "carrousel");
      toast.success(count === 1 ? "Visuel téléchargé" : `${count} visuels téléchargés dans une archive`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Les visuels n'ont pas pu être téléchargés.");
    } finally {
      setIsDownloadingVisuals(false);
    }
  };

  // Plus de troncature : on affiche tout, scroll naturel via max-h
  const contentEditableJsx = (
    <div
      contentEditable
      suppressContentEditableWarning
      onBlur={(e) => {
        const newText = e.currentTarget.innerText || "";
        if (newText !== contentDraft) {
          setContentDraft(newText);
        }
      }}
      className="rounded-[10px] border border-border bg-card p-3 text-sm leading-relaxed whitespace-pre-wrap cursor-text transition-colors hover:bg-muted/30 focus:bg-muted/30 focus:outline-none focus:ring-1 focus:ring-primary/30 max-h-[420px] overflow-y-auto"
    >
      {contentDraft}
    </div>
  );

  const VisualActions = () => {
    const ssd = editingPost?.story_sequence_detail as any;
    const hasStructuredContent = !!ssd && ssd.type !== "photo_composition";
    const isCarousel = ssd?.type === "carousel" || ssd?.type === "carousel_photo" || ssd?.type === "carousel_mix";
    const hasVisuals = mediaUrls && mediaUrls.length > 0;

    if (!hasStructuredContent) return null;

    return (
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onShowContentViewer?.()}
          className="rounded-pill text-xs gap-1.5 text-foreground hover:bg-muted"
        >
          👁️ {ssd?.type === "reel"
            ? "Voir le script"
            : ssd?.type === "stories"
            ? "Voir la séquence"
            : "Voir les slides"}
        </Button>
        {hasVisuals && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleDownloadVisuals}
            disabled={isDownloadingVisuals}
            className="inline-flex items-center gap-1.5 rounded-pill px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            {isDownloadingVisuals ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "📥"}
            {mediaUrls.length === 1 ? "Télécharger le visuel" : `Télécharger les ${mediaUrls.length} visuels`}
          </Button>
        )}
        {ssd?.type === "reel" && (Array.isArray(ssd.sections) || Array.isArray(ssd.script)) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onOpenAtelier}
            className="rounded-pill text-xs gap-1.5 text-primary hover:bg-primary/10"
          >
            🎬 Reprendre la vidéo
          </Button>
        )}
        {isCalendarStories(ssd) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onOpenAtelier}
            className="rounded-pill text-xs gap-1.5 text-primary hover:bg-primary/10"
          >
            ✏️ Modifier les stories
          </Button>
        )}
        {isCarousel && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onOpenAtelier}
            className="rounded-pill text-xs gap-1.5 text-primary hover:bg-primary/10"
          >
            {ssd?.visual_html?.length ? "✏️ Modifier le carrousel" : "🎨 Générer les visuels"}
          </Button>
        )}
      </div>
    );
  };

  // Série de stories : les visuels font foi, le texte n'est qu'un résumé
  // (le modifier ici ne changeait rien aux stories). Vignettes + éditeur.
  const storiesDetail = storyDetail ?? editingPost.story_sequence_detail;
  if (isCalendarStories(storiesDetail)) {
    return (
      <div className="space-y-3">
        <CalendarStoriesOverview
          detail={storiesDetail} contentDraft={contentDraft} isPublished={isPublished}
          onOpenEditor={(i) => (onOpenStoriesEditor ? onOpenStoriesEditor(i) : onOpenAtelier())}
          onCopy={onCopy}
        />
        <div className="flex items-center gap-2 pt-1">
          {isPublished ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground bg-muted px-2.5 py-1 rounded-pill">
              <CheckCircle2 className="h-3 w-3" /> Publiées
            </span>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setStatus("published")} className="rounded-pill text-xs gap-1.5">
              ✅ Marquer comme publiées
            </Button>
          )}
          {!isPublished && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="rounded-pill px-2" aria-label="Plus d'actions">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={onSmartGenerate}>🔄 Nouvelle version IA</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      <label className="text-xs font-semibold mb-2 block text-foreground">✍️ Contenu</label>

      {isEditing ? (
        <div className="space-y-2">
          <Textarea
            value={contentDraft || ""}
            onChange={(e) => setContentDraft(e.target.value)}
            className="rounded-[10px] min-h-[120px] text-sm"
            placeholder="Écris ou colle ton contenu ici..."
            aria-label="Contenu du post"
          />
          <Button variant="outline" size="sm" onClick={() => setIsEditing(false)} className="rounded-pill text-xs">
            ✅ Terminer l'édition
          </Button>
        </div>

      ) : isPublished && hasContent ? (
        <div className="space-y-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground bg-muted px-2.5 py-1 rounded-pill">
            <CheckCircle2 className="h-3 w-3" /> Publié
          </span>
          <div className="rounded-[10px] border border-border bg-card p-3 text-sm leading-relaxed whitespace-pre-wrap opacity-80 max-h-[420px] overflow-y-auto">
            {contentDraft}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onCopy} className="rounded-pill text-xs gap-1.5">
              <Copy className="h-3 w-3" /> Copier le texte
            </Button>


          </div>
        </div>

      ) : hasContent && isReady ? (
        <div className="space-y-3">
          {contentEditableJsx}
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onCopy} className="rounded-pill text-xs gap-1.5">
              <Copy className="h-3 w-3" /> Copier le texte
            </Button>
            <Button size="sm" onClick={() => setStatus("published")} className="rounded-pill text-xs gap-1.5">
              ✅ Marquer comme publié
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="rounded-pill px-2">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setIsEditing(true)}>✏️ Modifier le texte</DropdownMenuItem>
                <DropdownMenuItem onClick={onSmartGenerate}>🔄 Nouvelle version IA</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <VisualActions />
        </div>

      ) : hasContent ? (
        <div className="space-y-3">
          {contentEditableJsx}
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onCopy} className="rounded-pill text-xs gap-1.5">
              <Copy className="h-3 w-3" /> Copier le texte
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="rounded-pill px-2">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={onSmartGenerate}>🔄 Nouvelle version IA</DropdownMenuItem>
                <DropdownMenuItem onClick={() => { setContentDraft(null); setAccroche(null); }} className="text-destructive">
                  🗑️ Supprimer le contenu
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <VisualActions />
        </div>

      ) : (
        <div className="space-y-3">
          {!angle && (
            <p className="text-xs italic text-muted-foreground">💡 Choisis un angle pour un meilleur résultat</p>
          )}
          <p className="text-xs text-muted-foreground">Pas encore de contenu.</p>
          <Button
            onClick={onSmartGenerate}
            disabled={isGenerating || !theme.trim()}
            className="w-full rounded-pill gap-2"
            size="default"
          >
            {isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            ✨ Rédiger avec l'IA
          </Button>
          <button
            onClick={() => setIsEditing(true)}
            className="block w-full text-center text-xs text-muted-foreground hover:text-primary transition-colors"
          >
            ou écrire moi-même
          </button>
        </div>
      )}
    </div>
  );
}
