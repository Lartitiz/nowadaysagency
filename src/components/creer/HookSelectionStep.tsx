import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft,
  ArrowRight,
  Heart,
  Shuffle,
  MessageCircleQuestion,
  HelpCircle,
  Hash,
  Clapperboard,
  Sparkles,
  RefreshCw,
  Loader2,
  Video,
  EyeOff,
} from "lucide-react";
import StickyStepBar from "./StickyStepBar";
import { readableReelFormat } from "@/lib/reel-shot-purpose";
import type { ReelFaceCam } from "@/lib/reel-film-preference";

// Lot 7 reels : l'utilisatrice choisit son angle d'attaque AVANT la génération
// complète. La forme de ReelHook = celle du `selected_hook` que reelBrief
// consomme côté edge (format-briefs.ts) : le choix repart tel quel au generate.
// Seul `text` est garanti : l'edge peut récupérer un hook renvoyé en simple
// chaîne (le modèle liste les phrases sans les envelopper). On préfère afficher
// un angle un peu nu que jeter les 3 et laisser l'écran vide.
export interface ReelHook {
  type?: string;
  type_label?: string;
  text: string;
  text_overlay?: string;
  format_recommande?: string;
  format_label?: string;
  duree_cible?: string;
}

interface Props {
  hooks: ReelHook[];
  loading: boolean;
  refreshing?: boolean;
  error?: string | null;
  onSelect: (hook: ReelHook) => void;
  onSkip: () => void;
  onRefresh: () => void;
  onBack: () => void;
  /** « Je me filme » / « Je ne me montre pas » : les pastilles ne s'affichent que si le changement est branché. */
  faceCam?: ReelFaceCam;
  onFaceCamChange?: (value: ReelFaceCam) => void;
  /** Vidéo LinkedIn : même écran, sans le mot « reel ». */
  linkedIn?: boolean;
}

const FACE_CAM_CHOICES: { value: ReelFaceCam; label: string; Icon: typeof Video }[] = [
  { value: "oui", label: "Je me filme", Icon: Video },
  { value: "non", label: "Je ne me montre pas", Icon: EyeOff },
];

/** Deux pastilles au-dessus des accroches : changer de choix redemande les accroches (gratuit). */
function FaceCamChoice({ faceCam, onChange, linkedIn }: { faceCam: ReelFaceCam; onChange: (value: ReelFaceCam) => void; linkedIn?: boolean }) {
  return (
    <div className="space-y-1.5">
      <p id="reel-face-cam-label" className="text-xs text-muted-foreground">{linkedIn ? "Pour cette vidéo" : "Pour ce reel"}</p>
      <div role="radiogroup" aria-labelledby="reel-face-cam-label" className="flex flex-wrap gap-2">
        {FACE_CAM_CHOICES.map(({ value, label, Icon }) => {
          const active = faceCam === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`reel-face-cam-${value}`}
              onClick={() => { if (!active) onChange(value); }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                active ? "border-primary bg-primary/10 text-primary font-medium" : "border-border text-muted-foreground hover:border-primary/40"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const TYPE_ICONS: Record<string, typeof Heart> = {
  vecu_perso: Heart,
  contre_intuition: Shuffle,
  objection_retournee: MessageCircleQuestion,
  question_choc: HelpCircle,
  fait_brut: Hash,
  scene_coupee: Clapperboard,
};

const hooksLoadingMessages = (linkedIn?: boolean) => [
  "Je cherche l'angle qui arrête le scroll…",
  linkedIn ? "Je teste plusieurs façons d'ouvrir ta vidéo…" : "Je teste plusieurs façons d'ouvrir ton reel…",
  "Je m'assure que chaque angle te ressemble…",
];

function HooksLoading({ linkedIn }: { linkedIn?: boolean }) {
  const HOOKS_LOADING_MESSAGES = hooksLoadingMessages(linkedIn);
  const [msgIdx, setMsgIdx] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setMsgIdx((i) => (i + 1) % HOOKS_LOADING_MESSAGES.length), 3500);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="py-12 text-center space-y-3 animate-fade-in">
      <Loader2 className="h-8 w-8 mx-auto animate-spin text-primary" />
      <p className="text-sm font-medium text-foreground">{HOOKS_LOADING_MESSAGES[msgIdx]}</p>
      <p className="text-xs text-muted-foreground">Les 3 premières secondes décident de tout.</p>
    </div>
  );
}

export default function HookSelectionStep({
  hooks,
  loading,
  refreshing,
  error,
  onSelect,
  onSkip,
  onRefresh,
  onBack,
  faceCam = "oui",
  onFaceCamChange,
  linkedIn,
}: Props) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  // Un refresh remplace les cartes : la sélection précédente n'a plus de sens.
  useEffect(() => {
    setSelectedIdx(null);
  }, [hooks]);

  if (loading) return <HooksLoading linkedIn={linkedIn} />;

  if (hooks.length === 0) {
    // Aucune carte à montrer : l'écran porte TOUTES ses sorties, y compris le
    // retour arrière (sans lui, une récupération ratée enfermait sur place).
    return (
      <div className="py-12 text-center space-y-4 animate-fade-in">
        <p role="alert" data-testid="hooks-error" className="text-sm text-muted-foreground">
          {error || "Je n'ai pas réussi à préparer les angles d'attaque."}
        </p>
        {/* Le choix « Je me filme / Je ne me montre pas » reste posé ici aussi : sans
            lui, « Continuer sans choisir » écrivait un plan face caméra sans jamais
            l'avoir demandé (Loom du 27/11/2026). Le changer relance les angles. */}
        {onFaceCamChange && (
          <div className="flex justify-center [&_[role=radiogroup]]:justify-center">
            <FaceCamChoice faceCam={faceCam} onChange={onFaceCamChange} linkedIn={linkedIn} />
          </div>
        )}
        <div className="flex items-center justify-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? (
              <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            )}
            Réessayer
          </Button>
          <Button size="sm" onClick={onSkip}>
            Continuer sans choisir
            <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
          </Button>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack} className="text-muted-foreground">
          <ArrowLeft className="h-3.5 w-3.5 mr-1.5" />
          Revenir aux questions
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <div>
        <p className="text-xs text-muted-foreground mb-1">Gratuit : cette étape ne consomme pas de crédit</p>
        <h2 className="text-lg font-semibold text-foreground">Choisis ton angle d'attaque</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Les 3 premières secondes décident de tout. Trois façons d'ouvrir {linkedIn ? "cette vidéo" : "ce reel"} : choisis celle qui te ressemble.
        </p>
      </div>

      {onFaceCamChange && <FaceCamChoice faceCam={faceCam} onChange={onFaceCamChange} linkedIn={linkedIn} />}

      {/* Récupération ratée alors que des angles sont déjà là (« 3 autres angles »
          qui échoue) : on garde les cartes ET on dit ce qui s'est passé. Sans ce
          message, l'écran montrait des angles sans jamais expliquer l'inertie. */}
      {error && (
        <p
          role="alert"
          data-testid="hooks-error"
          className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
        >
          {error}
        </p>
      )}

      <div className="space-y-2.5" role="radiogroup" aria-label="Angles d'attaque proposés">
        {hooks.map((hook, i) => {
          const Icon = TYPE_ICONS[hook.type] || Sparkles;
          const selected = selectedIdx === i;
          return (
            <button
              key={`${hook.text}-${i}`}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setSelectedIdx(i)}
              className={`w-full text-left rounded-xl border bg-card p-4 transition-colors ${
                selected ? "border-primary ring-1 ring-primary" : "border-border hover:border-primary/40"
              }`}
            >
              {/* Champs d'habillage rendus seulement s'ils existent : un hook
                  récupéré n'a parfois que son texte parlé, et un badge vide ou
                  un « undefined · undefined » se lit comme un écran cassé. */}
              {(hook.type_label || hook.format_label || hook.duree_cible) && (
                <div className="flex items-center gap-2 flex-wrap mb-2">
                  {hook.type_label && (
                    <Badge className="bg-primary/10 text-primary border-primary/20 gap-1 font-normal">
                      <Icon className="h-3 w-3" />
                      {hook.type_label}
                    </Badge>
                  )}
                  {(hook.format_label || hook.duree_cible) && (
                    <span className="text-xs text-muted-foreground">
                      {[readableReelFormat(hook.format_label), hook.duree_cible].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </div>
              )}
              <p className="text-sm text-foreground leading-relaxed">« {hook.text} »</p>
              {hook.text_overlay && (
                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                  <span className="text-2xs uppercase tracking-wide text-muted-foreground">Texte à l'écran</span>
                  <Badge variant="secondary" className="text-2xs font-normal">📝 {hook.text_overlay}</Badge>
                </div>
              )}
            </button>
          );
        })}
      </div>

      <div>
        <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? (
            <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
          )}
          3 autres angles
        </Button>
      </div>

      {/* Collée en bas pour que « Écrire le script complet » reste visible sans défiler
          sur téléphone, au-dessus de la barre du menu du bas (chantier I). */}
      <StickyStepBar testId="hooks-bar">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onBack} aria-label="Revenir aux questions" className="gap-1 text-muted-foreground shrink-0">
            <ArrowLeft className="h-3.5 w-3.5" /> Retour
          </Button>
          <Button
            size="lg"
            className="flex-1 gap-2"
            disabled={selectedIdx === null}
            onClick={() => selectedIdx !== null && onSelect(hooks[selectedIdx])}
          >
            Écrire le script complet
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
        {/* Sortie de secours : JAMAIS désactivée. `refreshing` ne doit verrouiller
            que le bouton qui le déclenche — sinon un refresh qui traîne fige tout
            l'écran sans le dire (vécu live 03/08). */}
        <div className="flex items-center justify-center gap-1 text-2xs text-muted-foreground">
          {selectedIdx === null && <span>Touche un angle juste au-dessus, ou :</span>}
          <Button variant="ghost" size="sm" className="h-7 px-1.5 text-xs text-muted-foreground underline underline-offset-2" onClick={onSkip}>
            Laisser l'IA choisir
          </Button>
        </div>
      </StickyStepBar>
    </div>
  );
}
