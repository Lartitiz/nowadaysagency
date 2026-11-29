import { reelSourceKey } from "@/lib/reel-publication";
/**
 * ReelResult — le résultat d'un script de Reel, en PARCOURS de 4 étapes.
 *
 * Avant, tout arrivait d'un bloc sur un seul écran : script, montage (au
 * milieu), plan de tournage, caption, publication. Deux problèmes : on ne
 * savait pas par où commencer, et l'ordre ne suivait pas la réalité — on ne
 * peut pas publier une vidéo qui n'est pas encore tournée ni montée.
 *
 * Les 4 étapes suivent le vrai geste : j'écris → je tourne → je monte → je
 * légende et je publie. L'étape « tournage » est sautée quand le script n'a
 * pas de plan de tournage (champ additif), l'étape « montage » quand il n'a
 * aucune section.
 *
 * La navigation est ENTIÈREMENT libre (pas seulement vers les étapes passées) :
 * beaucoup de créatrices ne montent jamais dans l'app — elles tournent au
 * téléphone et montent ailleurs — et pour elles la légende est le livrable
 * principal. Un parcours en aller simple la leur enterrerait derrière 3 clics.
 *
 * ⚠️ Pourquoi des ONGLETS NOMMÉS et pas un stepper à pastilles : la page
 * /creer affiche DÉJÀ son propre stepper « Étape 4 sur 4 — Ton contenu prêt »
 * juste au-dessus. Un second stepper au même dessin et au même « sur 4 » se
 * lisait comme une contradiction (constaté en live le 03/08/2026 : deux barres
 * empilées, deux significations). Des onglets portant leur nom sont
 * visiblement un SOUS-niveau, et rendent le saut direct vers « Légende »
 * évident au lieu de le cacher derrière une pastille « 4 ».
 */
import { readableReelFormat, readableShotPurpose, readableVisualCue, shotTypeLabel } from "@/lib/reel-shot-purpose";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowRight, Copy, Loader2, Pencil } from "lucide-react";
import { useMarkCarouselEditorShown } from "@/lib/carousel-editor-shown";
import { useHideAppBreadcrumb } from "@/lib/app-breadcrumb";
import AiGeneratedMention from "@/components/AiGeneratedMention";
import RedFlagsChecker, { fixRedFlags } from "@/components/RedFlagsChecker";
import { hasLinkedInVideoCaption } from "@/features/creer/linkedin-video-caption";
import ReelMontage, { type ReelMontageProject } from "@/components/creer/ReelMontage";
import { cn } from "@/lib/utils";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";

export type ReelStepKey = "script" | "tournage" | "montage" | "caption";
type StepKey = ReelStepKey;

interface StepDef {
  key: StepKey;
  label: string;
}

interface Props {
  result: any;
  workspaceId?: string;
  initialMp4Url?: string | null;
  /**
   * Remonte l'avancée du parcours au parent (CreerStepResult), qui s'en sert
   * pour n'afficher « Publier ou programmer » qu'à la dernière étape et pour
   * que « Autres actions → Copier » copie ce qui est À L'ÉCRAN.
   */
  onStepChange?: (s: { key: StepKey; step: number; isLast: boolean; montageDone: boolean }) => void;
  /**
   * Remonte l'URL DURABLE du reel monté (bucket `calendar-media`) : c'est elle
   * que le contenu joindra à `media_urls` et que la publication utilisera.
   */
  onMp4Change?: (url: string | null) => void;
  /** Persiste les corrections locales dans la source de vérité du résultat. */
  onResultChange?: (result: any) => void;
  /** Reel créé à partir d'une photo : elle est proposée au montage. */
  startPhoto?: string | null;
  /** « Tout est enregistré » et l'historique des versions : sur la ligne des onglets (atelier du 26/11/2026). */
  saveStatus?: ReactNode;
  /** « Éditer le texte » : rangé dans l'onglet Script. */
  onEdit?: () => void;
  /** Vidéo LinkedIn (28/11/2026) : même parcours, légende écrite pour LinkedIn. */
  channel?: "linkedin" | "instagram";
  captionLoading?: boolean;
  onRegenerateCaption?: () => void;
}

function correctedSection(section: any) {
  if (!section || typeof section !== "object") return section;
  return {
    ...section,
    ...(typeof section.texte_parle === "string" ? { texte_parle: fixRedFlags(section.texte_parle) } : {}),
    ...(typeof section.texte_overlay === "string" ? { texte_overlay: fixRedFlags(section.texte_overlay) } : {}),
  };
}

export default function ReelResult({ result, workspaceId, initialMp4Url, onStepChange, onMp4Change, onResultChange, startPhoto, saveStatus, onEdit, channel, captionLoading, onRegenerateCaption }: Props) {
  const onLinkedIn = channel === "linkedin";
  // Atelier du reel (26/11/2026) : comme le carrousel, le haut de la page se replie dans
  // la barre fine du menu pour que la vidéo et le passage soient visibles dès l'arrivée.
  useMarkCarouselEditorShown();
  useHideAppBreadcrumb();
  // `format_label` est le libellé LISIBLE produit par la génération (« Face cam
  // confession ») ; `format_type` est la clé technique (`face_cam_confession`).
  // On affichait la clé — même bug que #688 ailleurs dans l'app.
  const formatType = readableReelFormat(result?.format_label || result?.format_type || result?.format);
  const dureeCible = result?.duree_cible || result?.duration;
  const sections = result?.sections || (Array.isArray(result?.script) ? result.script : result?.script?.sections) || [];
  const personalTip = result?.personal_tip || result?.conseil_personnalise;
  const lectureTest = result?.lecture_test;
  // Shot list de tournage (chantier « scripts Reels ») — champ additif : les
  // contenus générés avant ce chantier ne l'ont pas, l'étape est sautée.
  const planTournage = Array.isArray(result?.plan_tournage) ? result.plan_tournage : [];
  // Caption + amplification (audit reels 12/07) : ces champs étaient générés et
  // sauvegardés au calendrier mais invisibles ici — le moment où elle juge son reel.
  const caption = result?.caption && typeof result.caption === "object" ? result.caption : null;
  const hashtags: string[] = Array.isArray(result?.hashtags)
    ? result.hashtags.filter((h: unknown) => typeof h === "string")
    : [];
  const coverText = typeof result?.cover_text === "string" && result.cover_text.trim() ? result.cover_text : null;
  // Couverture = accroche seule + un mot clé mis en valeur (socle, 05/10/2026).
  const coverKeyword = typeof result?.cover_mot_cle === "string" && result.cover_mot_cle.trim() ? result.cover_mot_cle.trim() : null;
  const amplificationStories = Array.isArray(result?.amplification_stories)
    ? result.amplification_stories.filter((a: any) => a && typeof a.text === "string")
    : [];

  const copy = useCopyToClipboard();

  const handleCopyCaption = () => {
    // LinkedIn : jamais la légende Instagram d'origine à la place de la légende LinkedIn.
    if (onLinkedIn && !hasLinkedInVideoCaption(result)) return;
    const parts = [caption?.text, caption?.cta, hashtags.length ? hashtags.join(" ") : null].filter(Boolean);
    copy(parts.join("\n\n"), "Légende copiée !");
  };

  const fullText = sections
    .map((s: any) => [s.texte_parle, s.texte_overlay].filter(Boolean).join("\n"))
    .filter(Boolean)
    .join("\n\n");

  // Vit ICI, pas dans ScriptStep : l'étape est démontée quand on la quitte,
  // les corrections anti red-flags doivent lui survivre.
  const [checkedText, setCheckedText] = useState(fullText);

  /**
   * RedFlagsChecker travaille sur une concaténation lisible. Pour qu'une
   * correction soit réelle, on la réapplique aux champs structurés qui
   * alimentent le script, le montage et la sauvegarde, puis on remonte un
   * nouvel objet au parent (déclenche aussi son autosauvegarde).
   */
  const handleRedFlagsFix = () => {
    const nextSections = sections.map(correctedSection);
    const nextResult = {
      ...result,
      ...(Array.isArray(result?.sections) ? { sections: nextSections } : {}),
      ...(Array.isArray(result?.script)
        ? { script: result.script.map(correctedSection) }
        : Array.isArray(result?.script?.sections)
          ? { script: { ...result.script, sections: nextSections } }
          : {}),
    };
    const nextFullText = nextSections
      .map((s: any) => [s.texte_parle, s.texte_overlay].filter(Boolean).join("\n"))
      .filter(Boolean)
      .join("\n\n");
    setCheckedText(nextFullText);
    onResultChange?.(nextResult);
  };

  // Le montage ne sait travailler que sur les sections qui ont un texte parlé
  // (`spoken` dans ReelMontage). Un script sans aucun texte parlé ouvrirait une
  // étape vide où « Assembler » est impossible : autant ne pas la proposer.
  const hasSpoken = sections.some((s: any) => typeof s?.texte_parle === "string" && s.texte_parle.trim());

  // Étapes réellement disponibles pour CE script.
  const steps: StepDef[] = [
    { key: "script", label: "Script" },
    ...(planTournage.length > 0 ? [{ key: "tournage" as const, label: "Tournage" }] : []),
    ...(hasSpoken ? [{ key: "montage" as const, label: "Montage" }] : []),
    { key: "caption", label: "Légende" },
  ];

  const returnedPassage = new URLSearchParams(window.location.search).get("studio_passage");
  const returningFromStudio = hasSpoken && returnedPassage !== null && /^\d+$/.test(returnedPassage)
    && Number(returnedPassage) < sections.filter((s: any) => typeof s?.texte_parle === "string" && s.texte_parle.trim()).length;
  const [stepKey, setStepKey] = useState<StepKey>(returningFromStudio ? "montage" : "script");
  const currentIndex = Math.max(0, steps.findIndex((s) => s.key === stepKey));
  const isLast = currentIndex === steps.length - 1;

  // Le montage est MONTÉ à la première visite et gardé en vie ensuite (masqué
  // en CSS) : il lance un appel IA + une recherche Pexels par section, et
  // surtout les clips choisis et les prises de voix ne doivent pas disparaître
  // parce qu'on est allé lire sa légende.
  const [montageVisited, setMontageVisited] = useState(false);
  const [montagePhase, setMontagePhase] = useState<"idle" | "rendering" | "done" | "error">("idle");
  // URL durable du montage — `null` tant qu'aucune vidéo n'est rattachable.
  const [mp4Url, setMp4Url] = useState<string | null>(initialMp4Url || null);
  const montageDone = montagePhase === "done" || !!mp4Url;
  // Vidéo rattachée après l'ouverture (reel repris du calendrier) : on la prend.
  useEffect(() => { if (initialMp4Url) setMp4Url(current => current ?? initialMp4Url); }, [initialMp4Url]);
  useEffect(() => {
    if (stepKey === "montage") setMontageVisited(true);
  }, [stepKey]);

  // Régénération : le parcours et la vérif anti red-flags doivent repartir du
  // NOUVEAU script. Sans ça, régénérer depuis l'étape « Légende » laissait la
  // cliente sur la légende du nouveau contenu sans jamais voir son script, et
  // RedFlagsChecker continuait d'analyser l'ANCIEN texte.
  // On se cale sur le texte du script (et pas sur l'objet `result`, dont
  // l'identité peut changer à chaque rendu du parent, ce qui bloquerait tout
  // le monde à l'étape 1).
  const sourceKey = reelSourceKey(result);
  // Dernière version du reel envoyée au parent : le montage et la vidéo s'enregistrent
  // parfois dans le même instant, chacun doit partir de l'autre et pas d'une copie ancienne.
  const latestResult = useRef(result);
  latestResult.current = result;
  const pushResult = (patch: Record<string, unknown>) => {
    const next = { ...latestResult.current, ...patch };
    latestResult.current = next;
    onResultChange?.(next);
  };
  /** La vidéo fabriquée est gardée avec le contenu, liée au script qui l'a produite. */
  const rememberMp4 = (url: string | null) => {
    const saved = latestResult.current?.montage_mp4?.url ?? null;
    if (saved === url) return;
    pushResult({ montage_mp4: url ? { url, source: sourceKey } : null });
  };
  const prevScript = useRef(sourceKey);
  useEffect(() => {
    if (prevScript.current === sourceKey) return;
    prevScript.current = sourceKey;
    setStepKey("script");
    setCheckedText(fullText);
    // Keep takes and selected clips available after editing the script.
    setMontagePhase("idle");
    setMp4Url(null);
    onMp4Change?.(null);
  }, [sourceKey, fullText, onMp4Change]);

  useEffect(() => {
    onStepChange?.({ key: stepKey, step: currentIndex + 1, isLast, montageDone });
  }, [onStepChange, stepKey, currentIndex, isLast, montageDone]);

  const goNext = () => {
    const next = steps[currentIndex + 1];
    if (next) setStepKey(next.key);
  };

  const nextLabel =
    steps[currentIndex + 1]?.key === "tournage"
      ? "Passer au tournage"
      : steps[currentIndex + 1]?.key === "montage"
        ? "Monter ma vidéo"
        : "Écrire ma légende";

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Une seule ligne : les onglets, le format du reel, la sauvegarde.
          Onglets nommés — surtout PAS un second stepper à pastilles
          numérotées : voir l'en-tête du fichier. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div role="tablist" aria-label={onLinkedIn ? "Étapes de ta vidéo" : "Étapes de ton reel"} className="flex flex-wrap gap-1.5">
          {steps.map((s, i) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              id={`reel-tab-${s.key}`}
              aria-selected={i === currentIndex}
              aria-controls="reel-step-panel"
              tabIndex={i === currentIndex ? 0 : -1}
              onClick={() => setStepKey(s.key)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                e.preventDefault();
                const delta = e.key === "ArrowRight" ? 1 : -1;
                const next = steps[(currentIndex + delta + steps.length) % steps.length];
                setStepKey(next.key);
                document.getElementById(`reel-tab-${next.key}`)?.focus();
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm transition-colors",
                i === currentIndex
                  ? "bg-primary text-primary-foreground font-medium"
                  : "border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/50",
              )}
            >
              {s.label}
              {/* Le rendu MP4 continue quand on quitte l'étape : sans ce
                  signal, elle croit avoir tout perdu en allant lire sa légende. */}
              {s.key === "montage" && montagePhase === "rendering" && (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-label="montage en cours" />
              )}
            </button>
          ))}
        </div>
        {(formatType || dureeCible) && (
          <span className="flex items-center gap-1.5">
            {formatType && <Badge className="bg-primary/10 text-primary border-primary/20 font-normal">{formatType}</Badge>}
            {dureeCible && <Badge variant="secondary" className="font-mono font-normal">{dureeCible}</Badge>}
          </span>
        )}
        {saveStatus && (
          <div data-testid="reel-save-status" className="md:ml-auto min-w-0 text-muted-foreground [&>div]:border-0 [&>div]:px-0 [&>div]:py-0 md:[&>div]:text-right md:[&>div>div]:justify-end">
            {saveStatus}
          </div>
        )}
      </div>

      <div id="reel-step-panel" role="tabpanel" aria-labelledby={`reel-tab-${stepKey}`} className="space-y-4">
      {stepKey === "script" && (
        <ScriptStep
          onEdit={onEdit}
          lectureTest={lectureTest}
          sections={sections}
          checkedText={checkedText}
          onCheckedTextChange={handleRedFlagsFix}
        />
      )}

      {stepKey === "tournage" && (
        <div className={READING}><TournageStep planTournage={planTournage} personalTip={personalTip} /></div>
      )}

      {/* Monté à la première visite, jamais démonté ensuite. */}
      {montageVisited && (
        <div className={cn(stepKey !== "montage" && "hidden")}>
          <ReelMontage
            sections={sections}
            subject={result?.subject || result?.pillar}
            workspaceId={workspaceId}
            initialProject={result?.montage_project as ReelMontageProject | undefined}
            onProjectChange={project => pushResult({ montage_project: project })}
            onPhaseChange={setMontagePhase}
            onMp4Ready={(url) => { setMp4Url(url); onMp4Change?.(url); rememberMp4(url); }}
            startPhoto={startPhoto}
            initialMp4Url={mp4Url}
          />
        </div>
      )}

      {stepKey === "caption" && (
        <div className={READING}><CaptionStep
          caption={onLinkedIn && !hasLinkedInVideoCaption(result) ? null : caption}
          hashtags={onLinkedIn && !hasLinkedInVideoCaption(result) ? [] : hashtags}
          linkedIn={onLinkedIn}
          captionLoading={!!captionLoading}
          onRegenerateCaption={onRegenerateCaption}
          coverText={coverText}
          coverKeyword={coverKeyword}
          amplificationStories={onLinkedIn ? [] : amplificationStories}
          personalTip={planTournage.length > 0 ? null : personalTip}
          montageDone={montageDone}
          mp4Url={mp4Url}
          onCopyCaption={handleCopyCaption}
        /></div>
      )}
      </div>

      {!isLast && (
        <div className={cn("space-y-2", READING)}>
          <Button onClick={goNext} className="w-full gap-2 h-11 text-sm font-semibold">
            {nextLabel} <ArrowRight className="h-4 w-4" />
          </Button>
          {/* Sortie de secours pour celles qui ne montent pas dans l'app :
              leur livrable, c'est la légende, pas le MP4. */}
          {stepKey !== "montage" && steps[currentIndex + 1]?.key !== "caption" && (
            <button
              type="button"
              onClick={() => setStepKey("caption")}
              className="w-full text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground transition-colors"
            >
              Je monte ailleurs — aller directement à la légende
            </button>
          )}
        </div>
      )}

      <AiGeneratedMention />
    </div>
  );
}

/* ── Étape 1 — Mon script ─────────────────────────────────────────────── */

/** Les onglets de lecture gardent une colonne lisible ; seul le montage prend toute la largeur. */
const READING = "mx-auto w-full max-w-2xl";

function ScriptStep({
  lectureTest,
  sections,
  checkedText,
  onCheckedTextChange,
  onEdit,
}: {
  onEdit?: () => void;
  lectureTest?: string;
  sections: any[];
  checkedText: string;
  onCheckedTextChange: (t: string) => void;
}) {
  return (
    <div className={cn("space-y-4", READING)}>
      {onEdit && (
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={onEdit} className="gap-2">
            <Pencil className="h-4 w-4" /> Éditer le texte
          </Button>
        </div>
      )}
      {lectureTest && (
        <div className="rounded-lg bg-accent/30 border border-accent p-4 space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-foreground uppercase tracking-wide">📖 Ton texte en entier</span>
            <Badge variant="secondary" className="text-2xs">à lire d'une traite</Badge>
          </div>
          <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">{lectureTest}</p>
          <p className="text-2xs text-muted-foreground italic">Lis ce texte d'une traite à voix haute. S'il sonne fluide → tu peux tourner. S'il sonne robotique → relance la génération.</p>
        </div>
      )}

      <div className="space-y-2">
        {sections.map((section: any, i: number) => (
          <Card key={i} className="border-border">
            <CardContent className="p-3 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                {section.timing && (
                  <Badge variant="secondary" className="font-mono text-2xs">
                    {section.timing}
                  </Badge>
                )}
                {section.label && (
                  <span className="text-xs font-semibold text-foreground">{section.label}</span>
                )}
              </div>
              {section.format_visuel && (
                <p className="text-xs italic text-muted-foreground">📹 {readableVisualCue(section.format_visuel)}</p>
              )}
              {section.texte_parle && (
                <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">{section.texte_parle}</p>
              )}
              {section.texte_overlay && (
                <Badge className="bg-primary/10 text-primary border-primary/20 text-2xs font-normal">
                  📝 {section.texte_overlay}
                </Badge>
              )}
              {section.cut && (
                <p className="text-2xs text-muted-foreground font-mono">Cut : {section.cut}</p>
              )}
              {section.tip && (
                <p className="text-xs text-muted-foreground">💡 {section.tip}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <RedFlagsChecker content={checkedText} onFix={onCheckedTextChange} />
    </div>
  );
}

/* ── Étape 2 — Mon tournage ───────────────────────────────────────────── */

function TournageStep({ planTournage, personalTip }: { planTournage: any[]; personalTip?: string }) {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-foreground uppercase tracking-wide">🎥 Ton plan de tournage</span>
          <Badge variant="secondary" className="text-2xs">{planTournage.length} plans</Badge>
        </div>
        <p className="text-2xs text-muted-foreground">
          {planTournage.some((shot: any) => shot?.type === "face_cam")
            ? "Tout se tourne au téléphone, dans cet ordre : d'abord les prises où tu parles face caméra, ensuite les plans d'illustration."
            : "Tout se tourne au téléphone, dans cet ordre. Tu n'apparais pas : ta voix se posera sur ces plans."}
        </p>
        <div className="space-y-2">
          {planTournage.map((shot: any, i: number) => (
            <div key={i} className="flex gap-2.5 items-start rounded-lg bg-muted/30 p-2.5">
              <span className="font-mono text-2xs text-muted-foreground pt-0.5 shrink-0">{i + 1}.</span>
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Badge variant="secondary" className="text-2xs">
                    {shotTypeLabel(shot.type)}
                  </Badge>
                  {shot.duree && <span className="font-mono text-2xs text-muted-foreground">{shot.duree}</span>}
                </div>
                {shot.plan && <p className="text-sm text-foreground leading-snug">{shot.plan}</p>}
                {shot.sert_pour && (
                  <p className="text-2xs text-muted-foreground">Sert pour : {readableShotPurpose(String(shot.sert_pour))}</p>
                )}
                {shot.conseil && <p className="text-xs text-muted-foreground">💡 {shot.conseil}</p>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {personalTip && (
        <div className="rounded-lg bg-primary/5 border border-primary/20 p-3">
          <p className="text-xs font-semibold text-primary mb-1">🎯 Conseil personnalisé</p>
          <p className="text-sm text-foreground">{personalTip}</p>
        </div>
      )}
    </div>
  );
}

/* ── Étape 4 — Légende et publication ─────────────────────────────────── */

/** Texte de couverture avec son mot clé mis en valeur, s'il s'y trouve tel quel. */
export function CoverWithKeyword({ text, keyword }: { text: string; keyword?: string | null }) {
  const k = (keyword || "").trim();
  const at = k ? text.toLocaleLowerCase("fr").indexOf(k.toLocaleLowerCase("fr")) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark data-cover-keyword className="rounded-sm bg-primary/15 px-0.5 font-semibold text-primary">{text.slice(at, at + k.length)}</mark>
      {text.slice(at + k.length)}
    </>
  );
}

function CaptionStep({
  caption,
  hashtags,
  coverText,
  coverKeyword = null,
  amplificationStories,
  personalTip,
  montageDone,
  mp4Url,
  onCopyCaption,
  linkedIn = false,
  captionLoading = false,
  onRegenerateCaption,
}: {
  linkedIn?: boolean;
  captionLoading?: boolean;
  onRegenerateCaption?: () => void;
  caption: any;
  hashtags: string[];
  coverText: string | null;
  coverKeyword?: string | null;
  amplificationStories: any[];
  personalTip?: string | null;
  montageDone: boolean;
  mp4Url: string | null;
  onCopyCaption: () => void;
}) {
  return (
    <div className="space-y-4">
      {/* État RÉEL du rattachement — jamais une promesse par défaut :
          la vidéo n'est annonçable que si elle est rangée chez nous. */}
      {montageDone && mp4Url && (
        <div className="rounded-lg border border-success/30 bg-success-bg p-3">
          <p className="text-xs font-semibold text-success mb-1">📼 Ta vidéo montée est jointe</p>
          <p className="text-xs text-foreground">
            Elle part avec ce contenu quand tu publies ou que tu programmes.
          </p>
        </div>
      )}
      {montageDone && !mp4Url && (
        <div className="rounded-lg border border-warning/30 bg-warning-bg p-3">
          <p className="text-xs font-semibold text-warning mb-1">📼 Ta vidéo montée n'a pas pu être jointe</p>
          <p className="text-xs text-foreground">
            Reviens à l'étape « Montage » pour la télécharger, puis choisis-la toi-même au moment de publier.
          </p>
        </div>
      )}

      {/* Vidéo LinkedIn : la légende est réécrite pour LinkedIn. Tant qu'elle
          n'est pas là, on le dit : on ne montre jamais la légende Instagram. */}
      {linkedIn && !caption?.text && (
        <div className="rounded-lg border border-border bg-card p-4 space-y-2" data-testid="linkedin-video-caption-pending">
          <span className="text-xs font-bold text-foreground uppercase tracking-wide">📝 Légende LinkedIn</span>
          {captionLoading ? (
            <p className="text-sm text-muted-foreground">J'écris la légende LinkedIn de ta vidéo…</p>
          ) : (
            <>
              <p className="text-sm text-foreground">La légende LinkedIn n'a pas pu être écrite.</p>
              {onRegenerateCaption && (
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onRegenerateCaption}>Réessayer</Button>
              )}
            </>
          )}
        </div>
      )}

      {caption?.text && (
        <div className="rounded-lg border border-border bg-card p-4 space-y-2" data-testid={linkedIn ? "linkedin-video-caption" : undefined}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-foreground uppercase tracking-wide">{linkedIn ? "📝 Légende LinkedIn" : "📝 Légende"}</span>
            <div className="flex items-center gap-1">
              {linkedIn && onRegenerateCaption && (
                <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={captionLoading} onClick={onRegenerateCaption}>
                  {captionLoading ? "J'écris…" : "Réécrire"}
                </Button>
              )}
              <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={onCopyCaption}>
                <Copy className="h-3 w-3" />
                Copier
              </Button>
            </div>
          </div>
          <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">{caption.text}</p>
          {caption.cta && <p className="text-sm font-medium text-foreground">{caption.cta}</p>}
          {hashtags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {hashtags.map((h, i) => (
                <Badge key={i} variant="secondary" className="text-2xs font-normal">{h}</Badge>
              ))}
            </div>
          )}
        </div>
      )}

      {coverText && (
        <div className="rounded-lg border border-border bg-card p-3">
          <p className="text-xs font-semibold text-muted-foreground mb-1">{linkedIn ? "🖼️ Texte de l'image de couverture" : "🖼️ Texte de la cover"}</p>
          <p className="text-sm text-foreground">
            <CoverWithKeyword text={coverText} keyword={coverKeyword} />
          </p>
        </div>
      )}

      {amplificationStories.length > 0 && (
        <div className="rounded-lg border border-border bg-card p-4 space-y-2">
          <span className="text-xs font-bold text-foreground uppercase tracking-wide">📣 À poster en story dans l'heure</span>
          <p className="text-2xs text-muted-foreground">
            Repartage ton reel en story avec ces accroches : c'est ce qui lance ses premières vues.
          </p>
          <div className="space-y-2">
            {amplificationStories.map((story: any, i: number) => (
              <div key={i} className="rounded-lg bg-muted/30 p-2.5 space-y-1">
                <p className="text-sm text-foreground">{story.text}</p>
                {story.sticker_type && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Badge variant="secondary" className="text-2xs">
                      {story.sticker_type === "sondage" ? "📊 Sondage" : story.sticker_type === "question_ouverte" ? "💬 Question ouverte" : story.sticker_type}
                    </Badge>
                    {Array.isArray(story.sticker_options) && story.sticker_options.length > 0 && (
                      <span className="text-2xs text-muted-foreground">{story.sticker_options.join(" · ")}</span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Le conseil personnalisé vit à l'étape « tournage ». Sans plan de
          tournage cette étape n'existe pas : on le remonte ici. */}
      {personalTip && (
        <div className="rounded-lg bg-primary/5 border border-primary/20 p-3">
          <p className="text-xs font-semibold text-primary mb-1">🎯 Conseil personnalisé</p>
          <p className="text-sm text-foreground">{personalTip}</p>
        </div>
      )}
    </div>
  );
}
