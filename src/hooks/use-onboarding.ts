import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useDemoContext } from "@/contexts/DemoContext";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { friendlyError } from "@/lib/error-messages";
import { getActivityExamples } from "@/lib/activity-examples";
import { TOTAL_STEPS } from "@/lib/onboarding-constants";
import { nextOnboardingStep, prevOnboardingStep, onboardingProgress, onboardingTimeRemaining } from "@/lib/onboarding-steps";
import { markWelcomeSeen } from "@/lib/mark-welcome-seen";
import { type DiagnosticData } from "@/lib/diagnostic-data";
import { useWorkspaceFilter, useWorkspaceId, useProfileUserId } from "@/hooks/use-workspace-query";
import { useWorkspace } from "@/contexts/WorkspaceContext";
import { posthog } from "@/lib/posthog-lazy";
import { resolveOnboardingStatus } from "@/lib/onboarding-status";
import { isValidUrl } from "@/components/onboarding/OnboardingShared";
import { rememberProductOrService } from "@/lib/product-or-service";
import { ONBOARDING_BLOCKER_TO_INSIGHT, ONBOARDING_GOAL_TO_PILLAR } from "@/lib/onboarding-strategy-defaults";
import type { CharterReferenceLink } from "@/components/branding/charter/CharterReferenceLinks";
import { isOnboardingDraftExpired, purgeExpiredOnboardingDraft, purgeStaleOnboardingDraft } from "@/features/onboarding/draft-storage";
import { emptyBrandingAnswers, emptyOnboardingAnswers } from "@/features/onboarding/empty-answers";
import { effectiveActivityDetail } from "@/features/onboarding/activity-detail";
import { captureExtension, pickOnboardingCaptures, removeOrphanCapture } from "@/features/onboarding/capture-upload";
import { createBrandingSaveErrorReporter } from "@/features/onboarding/branding-save-error";
import { recordOnboardingStepReached } from "@/features/onboarding/record-step-reached";

/* ────────────────────────────────────────────── helpers */

function mapOnboardingTimeToPlan(temps: string): string {
  const mapping: Record<string, string> = {
    "15min": "less_2h",
    "30min": "less_2h",
    "1h": "less_2h",
    "2h": "2_5h",
    "more": "5_10h",
  };
  return mapping[temps] || "2_5h";
}

function mapObjectifToPlanGoal(objectif: string): string {
  const mapping: Record<string, string> = {
    "system": "structure",
    "visibility": "visibility",
    "sell": "clients",
    "zen": "structure",
    "expert": "visibility",
  };
  return mapping[objectif] || "visibility";
}

function getStepName(step: number): string {
  const names: Record<number, string> = {
    0: "welcome",
    1: "prenom_activite",
    2: "product_or_service",
    3: "links_docs",
    4: "canaux_combined",
    5: "objectif_temps",
    6: "blocage",
    8: "questions_libres",
    10: "building_diagnostic",
  };

  return names[step] || "unknown_" + step;
}

/* ────────────────────────────────────────────── types */

export interface Answers {
  prenom: string;
  activite: string;
  activity_type: string;
  activity_detail: string;
  canaux: string[];
  desired_channels: string[];
  blocage: string;
  objectif: string;
  temps: string;
  instagram: string;
  website: string;
  linkedin: string;
  linkedin_summary: string;
  change_priority: string;
  product_or_service: string;
  uniqueness: string;
  visual_reference_links?: CharterReferenceLink[];
}

export interface BrandingAnswers {
  positioning: string;
  mission: string;
  target_description: string;
  tone_keywords: string[];
  offers: { name: string; price: string; description: string }[];
  values: string[];
}

export interface UploadedFile {
  id: string;
  name: string;
  url: string;
  previewUrl?: string;
}

async function createOnboardingPreviewUrl(path: string): Promise<string | undefined> {
  try {
    const { data, error } = await supabase.storage
      .from("onboarding-uploads").createSignedUrl(path, 24 * 60 * 60);
    if (error) console.warn("Onboarding preview unavailable:", error);
    return data?.signedUrl;
  } catch (error) {
    console.warn("Onboarding preview unavailable:", error);
    return undefined;
  }
}

export function useOnboarding() {
  const { user } = useAuth();
  const { isDemoMode, demoData, skipDemoOnboarding } = useDemoContext();
  const { column, value } = useWorkspaceFilter();
  const workspaceId = useWorkspaceId();
  const profileUserId = useProfileUserId();
  const { ownWorkspace } = useWorkspace();
  const navigate = useNavigate();

  const demoDefaults = demoData?.onboarding;

  const [step, setStep] = useState(() => {
    if (isDemoMode || isOnboardingDraftExpired()) return 0; // brouillon expiré : on repart du début
    const saved = localStorage.getItem("lac_onboarding_step");
    return saved ? parseInt(saved, 10) : 0;
  });

  // ── Espace déjà brandé : prévenir plutôt que geler ────────────────────────
  // `diagnostic-enrichment` refuse d'écrire dès qu'un positionnement/mission
  // existe (garde-fou anti-injection sur le mauvais espace). Utile, mais du
  // coup refaire son onboarding volontairement ne rafraîchissait plus RIEN :
  // le diagnostic tournait, l'identité restait celle d'avant. On détecte donc
  // le cas ici pour poser la question à l'écran, et on ne remplace que sur un
  // « oui » explicite (`overwriteConfirmed`), transmis jusqu'à l'edge.
  const [brandedSpaceName, setBrandedSpaceName] = useState<string | null>(null);
  const [overwriteConfirmed, setOverwriteConfirmed] = useState(false);
  const [restoredFromSave, setRestoredFromSave] = useState(false);
  const [draftRestored, setDraftRestored] = useState(isDemoMode);
  const [profileReadCompleteForUser, setProfileReadCompleteForUser] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFile[]>([]);
  const [uploadsRestoredForUser, setUploadsRestoredForUser] = useState<string | null>(null);
  const uploadsRestored = isDemoMode || (!!user?.id && uploadsRestoredForUser === user.id);
  const [uploading, setUploading] = useState(false);
  const [diagnosticData, setDiagnosticData] = useState<DiagnosticData | null>(null);

  // Les captures sont déjà en base, mais leur liste n'était conservée qu'en
  // mémoire React. Après un rafraîchissement, le diagnostic repartait donc
  // sans documentIds alors que l'utilisatrice les avait bien importées.
  useEffect(() => {
    if (isDemoMode) return;
    if (!user?.id) return;
    let cancelled = false;
    setUploadedFiles([]);
    setUploadsRestoredForUser(null);
    const key = `lac_onboarding_upload_ids:${user.id}`;
    let ids: string[] = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || "[]");
      if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === "string").slice(0, 3);
    } catch { /* vieux cache invalide : aucune capture à restaurer */ }
    if (ids.length === 0) { setUploadsRestoredForUser(user.id); return; }
    void (async () => {
      const { data, error } = await supabase.from("user_documents")
        .select("id, file_name, file_url")
        .eq("user_id", user.id)
        .eq("context", "onboarding")
        .in("id", ids);
      if (cancelled) return;
      if (error) {
        toast.error("Impossible de relire tes captures", { description: "Le diagnostic tentera de les retrouver. Vérifie-les avant de continuer." });
      }
      const rows = new Map((data || []).map(row => [row.id, row]));
      const restored = await Promise.all(ids.filter(id => error || rows.has(id)).map(async id => {
        const row = rows.get(id);
        if (!row) return { id, name: "Capture importée", url: "" };
        return { id, name: row.file_name, url: row.file_url, previewUrl: await createOnboardingPreviewUrl(row.file_url) };
      }));
      if (cancelled) return;
      // Liste effacée entre-temps (remise à zéro du contrôle de statut) : ne pas ressusciter les captures.
      if (localStorage.getItem(key) !== null) setUploadedFiles(prev => [...restored, ...prev.filter(file => !ids.includes(file.id))].slice(0, 3));
      setUploadsRestoredForUser(user.id);
    })();
    return () => { cancelled = true; };
  }, [isDemoMode, user?.id]);

  useEffect(() => {
    if (!isDemoMode && user?.id && uploadsRestored) {
      localStorage.setItem(`lac_onboarding_upload_ids:${user.id}`, JSON.stringify(uploadedFiles.map(file => file.id)));
    }
  }, [isDemoMode, user?.id, uploadsRestored, uploadedFiles]);

  const [answers, setAnswers] = useState<Answers>({
    prenom: isDemoMode ? (demoDefaults?.prenom ?? "") : (localStorage.getItem("lac_prenom") || ""),
    activite: isDemoMode ? (demoDefaults?.activite ?? "") : (localStorage.getItem("lac_activite") || ""),
    activity_type: isDemoMode ? "art_design" : "",
    activity_detail: "",
    canaux: isDemoMode ? ["instagram", "website", "newsletter"] : [],
    desired_channels: isDemoMode ? ["tiktok", "newsletter"] : [],
    blocage: isDemoMode ? "invisible" : "",
    objectif: isDemoMode ? "visibility" : "",
    temps: isDemoMode ? "2h" : "",
    instagram: isDemoMode ? "@lea_portraits" : "",
    website: isDemoMode ? "www.leaportraits.fr" : "",
    linkedin: isDemoMode ? "" : "",
    linkedin_summary: isDemoMode ? "Photographe portraitiste spécialisée dans les portraits d'entrepreneures. J'aide les femmes à révéler leur image de marque à travers des photos authentiques." : "",
    change_priority: isDemoMode ? "Avoir une identité visuelle cohérente sur tous mes supports" : "",
    product_or_service: isDemoMode ? "services" : "",
    uniqueness: isDemoMode ? "Mon approche est très humaine, je mets les gens à l'aise" : "",
    visual_reference_links: [],
  });

  // Keep BrandingAnswers as state for backward compatibility (used by DiagnosticLoading fallback)
  const [brandingAnswers, setBrandingAnswers] = useState<BrandingAnswers>({
    positioning: isDemoMode ? (demoData?.branding.positioning ?? "") : "",
    mission: isDemoMode ? (demoData?.branding.mission ?? "") : "",
    target_description: isDemoMode ? "Femme entrepreneure, 30-45 ans, qui a lancé son activité depuis 1-3 ans." : "",
    tone_keywords: isDemoMode ? ["chaleureux", "direct", "inspirant"] : [],
    offers: isDemoMode ? (demoData?.offers?.map((o: { name: string; price: string; description: string }) => ({ name: o.name, price: o.price, description: o.description })) ?? []) : [{ name: "", price: "", description: "" }],
    values: isDemoMode ? ([...(demoData?.branding.values ?? [])]) : [],
  });

  // Persist step + answers to localStorage (debounced)
  useEffect(() => {
    // Une inscription confirmée sur un autre appareil n'a pas de brouillon
    // local. Attendre la lecture du profil avant d'enregistrer les valeurs
    // initiales vides, sinon celle-ci empêche le préremplissage asynchrone.
    if (isDemoMode || !draftRestored || !user?.id || profileReadCompleteForUser !== user.id) return;
    const timer = setTimeout(() => {
      localStorage.setItem("lac_onboarding_step", String(step));
      localStorage.setItem("lac_onboarding_answers", JSON.stringify(answers));
      localStorage.setItem("lac_onboarding_branding", JSON.stringify(brandingAnswers));
      localStorage.setItem("lac_onboarding_ts", new Date().toISOString());
    }, 500);
    return () => clearTimeout(timer);
  }, [step, isDemoMode, draftRestored, user?.id, profileReadCompleteForUser, answers, brandingAnswers]);

  // Dernier écran atteint gardé en base (01/12/2026) : le bilan du lundi voit
  // où chaque inscrite s'arrête, cookies acceptés ou non. Seulement pour son
  // propre questionnaire, et une seule écriture par nouvel écran atteint.
  const highestStepRecordedRef = useRef(0);
  useEffect(() => {
    if (isDemoMode || !user?.id || profileUserId !== user.id) return;
    if (step <= highestStepRecordedRef.current) return;
    highestStepRecordedRef.current = step;
    void recordOnboardingStepReached(user.id, step);
  }, [step, isDemoMode, user?.id, profileUserId]);

  // Restore answers from localStorage on mount
  useEffect(() => {
    if (isDemoMode) return;
    try {
      if (purgeExpiredOnboardingDraft()) return; // plus de 7 jours : 4 clés effacées, étape à 0
      const savedAnswers = localStorage.getItem("lac_onboarding_answers");
      const savedStep = localStorage.getItem("lac_onboarding_step");
      if (savedAnswers) {
        const parsed = JSON.parse(savedAnswers);
        setAnswers(prev => ({ ...prev, ...parsed }));
      }
      try {
        const savedBranding = localStorage.getItem("lac_onboarding_branding");
        if (savedBranding) {
          const parsedBranding = JSON.parse(savedBranding);
          setBrandingAnswers(prev => ({ ...prev, ...parsedBranding }));
        }
      } catch { /* ignore branding parse errors */ }
      if (savedStep && parseInt(savedStep, 10) > 0) {
        setRestoredFromSave(true);
      }
    } catch { /* ignore parse errors */ }
    finally { setDraftRestored(true); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (isDemoMode || !user?.id || step !== TOTAL_STEPS || diagnosticData) return;
    try {
      const saved = localStorage.getItem(`lac_onboarding_diagnostic:${user.id}`);
      if (saved) setDiagnosticData(JSON.parse(saved) as DiagnosticData);
    } catch { /* le contrôle de statut ramènera vers le formulaire */ }
  }, [isDemoMode, user?.id, step, diagnosticData]);

  // Toast when restored
  useEffect(() => {
    if (restoredFromSave && step > 0) {
      toast("On reprend où tu en étais 🌸");
      setRestoredFromSave(false);
    }
  }, [restoredFromSave]); // eslint-disable-line react-hooks/exhaustive-deps

  // Check if onboarding already completed OR if step is stale after a reset
  // Also pre-fill answers from DB when profile exists but onboarding not completed
  const prefillDone = useRef(false);
  useEffect(() => {
    if (isDemoMode || !user || !profileUserId) return;
    let cancelled = false;

    const check = async () => {
      const { data: profile } = await (supabase.from("profiles") as any)
        .select("onboarding_completed, prenom, activite, type_activite, product_or_service, activity_detail, canaux, main_blocker, main_goal, weekly_time, website_url, instagram_username, linkedin_url, linkedin_summary")
        .eq("user_id", profileUserId)
        .maybeSingle();

      const status = await resolveOnboardingStatus({
        profileUserId: profileUserId,
        planConfigUserId: user.id,
      });
      if (cancelled) return;
      const done = status === "done";

      if (done) {
        navigate("/dashboard", { replace: true });
        return;
      }

      // Safety: DB says NOT completed but localStorage has a step beyond the flow → reset to 0
      if (!done && step >= TOTAL_STEPS && !localStorage.getItem(`lac_onboarding_diagnostic:${user.id}`)) {
        console.warn("[onboarding] Stale step detected after reset, resetting to 0");
        purgeStaleOnboardingDraft(user.id); // 4 clés du brouillon + liste des captures de ce compte
        setStep(0);
        setAnswers(emptyOnboardingAnswers()); // visual_reference_links compris
        setBrandingAnswers(emptyBrandingAnswers());
        setUploadedFiles([]); // sinon l'effet de sauvegarde réécrit la liste des captures
      }

      // Pre-fill from DB when profile has data but onboarding not completed
      // Only if localStorage doesn't already have saved answers.
      // Fallback user_metadata : l'inscription y écrit prénom/activité (SignupForm),
      // seul canal qui survit à une confirmation d'email sur un autre appareil
      // (localStorage vide + insert profiles raté faute de session).
      const metaPrenom = typeof user.user_metadata?.prenom === "string" ? user.user_metadata.prenom : "";
      const metaActivite = typeof user.user_metadata?.activite === "string" ? user.user_metadata.activite : "";
      if (!done && (profile?.prenom || metaPrenom) && !prefillDone.current) {
        prefillDone.current = true;
        const hasLocalSave = !!localStorage.getItem("lac_onboarding_answers");
        if (!hasLocalSave) {
          console.log("[onboarding] Pre-filling answers from existing profile data");
          setAnswers(prev => ({
            ...prev,
            prenom: profile?.prenom || metaPrenom || prev.prenom,
            activite: profile?.activite || metaActivite || prev.activite,
            activity_type: profile?.type_activite || prev.activity_type,
            product_or_service: profile?.product_or_service || prev.product_or_service,
            activity_detail: profile?.activity_detail || prev.activity_detail,
            canaux: (profile?.canaux?.length ? profile.canaux : prev.canaux),
            blocage: profile?.main_blocker || prev.blocage,
            objectif: profile?.main_goal || prev.objectif,
            temps: profile?.weekly_time || prev.temps,
            instagram: profile?.instagram_username ? `@${profile.instagram_username}` : prev.instagram,
            website: profile?.website_url || prev.website,
            linkedin: profile?.linkedin_url || prev.linkedin,
            linkedin_summary: profile?.linkedin_summary || prev.linkedin_summary,
          }));
        }
      }
    };
    void check()
      .catch(error => console.error("[onboarding] Profile prefill failed:", error))
      .finally(() => { if (!cancelled) setProfileReadCompleteForUser(user.id); });
    return () => {cancelled = true;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, profileUserId, isDemoMode]);

  // Cet espace porte-t-il déjà une identité de marque écrite ?
  // Effet SÉPARÉ et calé sur `ownWorkspace.id` : l'espace arrive de façon
  // asynchrone (WorkspaceContext), donc le tester dans l'effet ci-dessus le
  // trouvait encore vide une fois sur deux → avertissement jamais affiché,
  // panne silencieuse. On interroge l'espace OWNER, pas l'espace actif : c'est
  // celui que le diagnostic écrit réellement (cf DiagnosticLoading, 30/06).
  useEffect(() => {
    if (isDemoMode || !user || !ownWorkspace?.id) return;
    let cancelled = false;
    (async () => {
      const { data: branded } = await (supabase.from("brand_profile") as any)
        .select("mission, positioning")
        .eq("workspace_id", ownWorkspace.id)
        .maybeSingle();
      if (cancelled) return;
      setBrandedSpaceName(
        branded && (branded.mission || branded.positioning) ? (ownWorkspace.name || "") : null
      );
    })();
    return () => { cancelled = true; };
  }, [user, isDemoMode, ownWorkspace?.id, ownWorkspace?.name]);

  const set = useCallback(<K extends keyof Answers>(key: K, val: Answers[K]) => {
    setAnswers(prev => ({ ...prev, [key]: val }));
  }, []);

  const setBranding = useCallback(<K extends keyof BrandingAnswers>(key: K, val: BrandingAnswers[K]) => {
    setBrandingAnswers(prev => ({ ...prev, [key]: val }));
  }, []);

  const next = useCallback(() => setStep(s => {
    const newStep = nextOnboardingStep(s);
    posthog.capture("onboarding_step_completed", {
      step: s,
      next_step: newStep,
      step_name: getStepName(s),
    });
    return newStep;
  }), []);
  const prev = useCallback(() => setStep(prevOnboardingStep), []);

  // Progression et temps restant : écrans fusionnés pris en compte.
  const progress = onboardingProgress(step, TOTAL_STEPS);
  const getTimeRemaining = onboardingTimeRemaining;

  // Keyboard shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // L'étape d'analyse lance une écriture et un appel Edge. Revenir en
      // arrière ici laisserait le verrou de lancement actif sans reprise UI.
      if (e.key === "Escape" && step > 0 && step < TOTAL_STEPS - 1) prev();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [step, prev]);

  // Pre-scrape website in background (triggered on leaving step 4)
  const preScrapeTriggered = useRef(false);
  const triggerPreScrape = useCallback((website?: string) => {
    if (isDemoMode || !user || preScrapeTriggered.current) return;
    const url = (website ?? answers.website)?.trim();
    if (!url || !isValidUrl(url)) return;
    preScrapeTriggered.current = true;
    supabase.functions.invoke("pre-scrape-website", {
      body: { websiteUrl: url }, // le serveur identifie la personne par son jeton
    }).catch(e => console.warn("Pre-scrape failed (non-blocking):", e));
  }, [isDemoMode, user, answers.website]);


  /* ── file upload ── */
  function sanitizeFileName(name: string): string {
    const ext = name.split(".").pop()?.toLowerCase() || "png";
    const base = name.replace(/\.[^.]+$/, "");
    const clean = base
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 50);
    return `${clean || "screenshot"}.${ext}`;
  }

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || !user) return;
    setUploading(true);
    try {
      const { accepted, rejected } = pickOnboardingCaptures(Array.from(files), 3 - uploadedFiles.length); // plafond de 3 : fichiers au bon format seulement
      rejected.forEach(file => toast.error("Format non supporté", { description: `${file.name} ignoré` }));
      for (const file of accepted) {
        const ext = captureExtension(file.name);

        // Compress large images before upload (target: 1.5 MB max)
        const { compressImageFile } = await import("@/lib/image-compress");
        const compressedFile = await compressImageFile(file);

        const safeName = sanitizeFileName(compressedFile.name);
        const filePath = `${user.id}/onboarding/${Date.now()}_${safeName}`;
        const { error: uploadError } = await supabase.storage
          .from("onboarding-uploads")
          .upload(filePath, compressedFile);

        if (uploadError) {
          console.error("Upload error:", uploadError);
          toast.error("Erreur", { description: `Import de ${file.name} échoué` });
          continue;
        }

        const { data: docRecord, error: docError } = await supabase
          .from("user_documents")
          .insert({
            user_id: user.id,
            file_name: file.name,
            file_url: filePath,
            file_type: ext,
            context: "onboarding",
          })
          .select("id")
          .single();
        // Pas de ligne user_documents : retirer le fichier du bucket, prévenir, passer au suivant.
        if (docError) { await removeOrphanCapture(filePath, docError); toast.error("Erreur", { description: `Import de ${file.name} échoué` }); continue; }

        if (docRecord) {
          const previewUrl = await createOnboardingPreviewUrl(filePath);
          const key = `lac_onboarding_upload_ids:${user.id}`;
          try {
            const saved = JSON.parse(localStorage.getItem(key) || "[]");
            const ids = Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [];
            localStorage.setItem(key, JSON.stringify([...new Set([...ids, docRecord.id])].slice(0, 3)));
          } catch {
            localStorage.setItem(key, JSON.stringify([docRecord.id]));
          }
          setUploadedFiles(prev => [...prev, {
            id: docRecord.id,
            name: file.name,
            url: filePath,
            previewUrl,
          }]);
        }
      }
    } catch (e: unknown) {
      console.error("Erreur technique:", e);
      toast.error("Erreur", { description: friendlyError(e as Error) });
    } finally {
      setUploading(false);
    }
  };

  const removeFile = async (fileId: string) => {
    const file = uploadedFiles.find(f => f.id === fileId);
    if (file) {
      const { error } = await supabase.from("user_documents").delete().eq("id", fileId);
      if (error) {
        console.error("Failed to delete document:", error);
        toast.error("Erreur", { description: "Le document n'a pas pu être supprimé." });
        return;
      }
      if (file.url) {
        const { error: storageError } = await supabase.storage.from("onboarding-uploads").remove([file.url]);
        if (storageError) console.warn("Failed to clean up onboarding upload:", storageError);
      }
    }
    setUploadedFiles(prev => prev.filter(f => f.id !== fileId));
  };

  /* ── save all ── */
  const finishPromiseRef = useRef<Promise<boolean> | null>(null);
  const completingRef = useRef(false);
  const performFinish = async () => {
    if (!profileUserId) {toast.error("Le profil est encore indisponible. Réessaie."); return false;}
    if (isDemoMode) return true;
    if (!user) return false;
    setSaving(true);
    try {
      // Use canaux from answers (user selection), enriched with link-based channels + desired channels
      const rawChannels: string[] = [...new Set([
        ...answers.canaux.filter(c => c !== "none"),
        ...answers.desired_channels,
      ])];
      if (answers.instagram && !rawChannels.includes("instagram")) rawChannels.push("instagram");
      if (answers.website && !rawChannels.includes("website")) rawChannels.push("website");
      if (answers.linkedin && !rawChannels.includes("linkedin")) rawChannels.push("linkedin");

      // Map onboarding keys to dashboard ChannelId keys
      const channelMapping: Record<string, string> = { "website": "site" };
      const canaux = rawChannels.map(c => channelMapping[c] || c);

      // 1. PROFILES
      const { data: existingProfile } = await supabase
        .from("profiles").select("id, onboarding_completed, onboarding_completed_at").eq("user_id", profileUserId).maybeSingle();
      const wasCompleted = existingProfile?.onboarding_completed === true;

      const profileData: Record<string, unknown> = {
        prenom: answers.prenom,
        activite: answers.activite,
        type_activite: answers.activity_type,
        product_or_service: answers.product_or_service,
        activity_detail: effectiveActivityDetail(answers) || null,
        canaux,
        main_blocker: answers.blocage,
        main_goal: answers.objectif,
        weekly_time: answers.temps,
        // Le diagnostic peut durer plus d'une minute. La fin de l'onboarding
        // est confirmée seulement après que son résultat a été vu et accepté.
        onboarding_completed: wasCompleted,
        onboarding_completed_at: wasCompleted ? existingProfile.onboarding_completed_at : null,
        onboarding_step: wasCompleted ? TOTAL_STEPS : TOTAL_STEPS - 1,
      };
      // Écriture INCONDITIONNELLE : le formulaire fait foi, y compris quand il
      // est vide. En « n'écrire que si non vide », un mauvais handle ou un vieux
      // texte « à propos » devenait indéboulonnable — l'onboarding le re-pré-
      // remplit depuis le profil, donc l'effacer à l'écran ne l'effaçait jamais
      // en base, et deep-diagnostic continuait de le manger à chaque passage.
      profileData.instagram_username = answers.instagram ? answers.instagram.replace(/^@/, "") : null;
      profileData.website_url = answers.website || null;
      profileData.linkedin_url = answers.linkedin || null;
      profileData.linkedin_summary = answers.linkedin_summary || null;

      if (existingProfile) {
        let { error: updateErr } = await supabase.from("profiles").update(profileData as any).eq("user_id", profileUserId);
        if (updateErr?.code === "42501" || updateErr?.code === "23514") {
          // Droit UPDATE pas encore déployé, ou réponse récente (« realisations », 13/11/2026)
          // refusée avant sa migration : sauver le reste (le choix reste dans le navigateur).
          const allowedProfileData = { ...profileData };
          delete allowedProfileData.product_or_service;
          ({ error: updateErr } = await supabase.from("profiles").update(allowedProfileData as any).eq("user_id", profileUserId));
        }
        if (updateErr) {
          console.error("Failed to update profile:", updateErr);
          toast.error("Erreur de sauvegarde", { description: "Ton profil n'a pas pu être enregistré. Vérifie ta connexion et réessaie." });
          return false;
        }
      } else {
        const { error: insertErr } = await supabase.from("profiles").insert({ user_id: profileUserId, ...profileData });
        if (insertErr) {
          console.error("Failed to insert profile:", insertErr);
          toast.error("Erreur de sauvegarde", { description: "Ton profil n'a pas pu être enregistré. Vérifie ta connexion et réessaie." });
          return false;
        }
      }
      rememberProductOrService(profileUserId, answers.product_or_service);

      // 2. user_plan_config — pre-configure plan from onboarding answers
      const planChannels = canaux.filter(c => c !== "none");
      const mappedGoal = mapObjectifToPlanGoal(answers.objectif);
      const mappedTime = mapOnboardingTimeToPlan(answers.temps);

      const { data: existingConfig } = await supabase
        .from("user_plan_config").select("id, onboarding_completed, onboarding_completed_at").eq("user_id", user.id).maybeSingle();
      const planWasCompleted = existingConfig?.onboarding_completed === true;
      const configData = {
        main_goal: mappedGoal,
        level: "beginner",
        weekly_time: mappedTime,
        channels: planChannels,
        onboarding_completed: planWasCompleted,
        onboarding_completed_at: planWasCompleted ? existingConfig.onboarding_completed_at : null,
      };
      if (existingConfig) {
        const { error: updErr } = await supabase.from("user_plan_config").update(configData).eq("user_id", user.id);
        if (updErr) {
          console.error("Failed to update plan_config:", updErr);
          toast.error("Erreur de sauvegarde", { description: "Ton profil n'a pas pu être enregistré. Vérifie ta connexion et réessaie." });
          return false;
        }
      } else {
        const { error: insErr } = await supabase.from("user_plan_config").insert({ user_id: user.id, ...configData });
        if (insErr) {
          console.error("Failed to insert plan_config:", insErr);
          toast.error("Erreur de sauvegarde", { description: "Ton profil n'a pas pu être enregistré. Vérifie ta connexion et réessaie." });
          return false;
        }
      }

      // NOTE: brand_profile and persona are now filled by the deep-diagnostic edge function, not here.

      // Explicit visual references are independent of inferred branding. Keep
      // existing links (and their notes) when the onboarding is revisited.
      if (answers.visual_reference_links?.length) {
        const charterQuery = supabase.from("brand_charter") as any;
        const { data: existingCharter, error: charterReadError } = await charterQuery
          .select("id,mood_board_urls").eq(column, value).maybeSingle();
        if (charterReadError) throw charterReadError;
        const existingLinks = Array.isArray(existingCharter?.mood_board_urls) ? existingCharter.mood_board_urls as CharterReferenceLink[] : [];
        const linkUrl = (item: CharterReferenceLink) => typeof item === "string" ? item : item.url;
        const seen = new Set(existingLinks.map(linkUrl));
        const mergedLinks = [...existingLinks];
        for (const link of answers.visual_reference_links) {
          if (!seen.has(linkUrl(link))) { mergedLinks.push(link); seen.add(linkUrl(link)); }
        }
        const write = existingCharter?.id
          ? charterQuery.update({ mood_board_urls: mergedLinks }).eq("id", existingCharter.id).eq(column, value).select("id").maybeSingle()
          : charterQuery.insert({ user_id: profileUserId, workspace_id: workspaceId && workspaceId !== user.id ? workspaceId : null, mood_board_urls: mergedLinks }).select("id").maybeSingle();
        const { data: savedCharter, error: charterWriteError } = await write;
        if (charterWriteError || !savedCharter) throw charterWriteError || new Error("Références visuelles non enregistrées");
      }

      // 3. BRAND_PROPOSITION — save positioning if available
      const reportBrandingError = createBrandingSaveErrorReporter(); // toast sans bloquer (3 et 4)
      // Lecture ET écriture scopées à l'espace actif, puis update PAR ID :
      // filtrer sur le seul `user_id` écrasait la proposition de TOUS les
      // espaces de la personne (dont ceux de ses clientes) d'un coup.
      if (brandingAnswers.positioning) {
        // `as any` : le nom de colonne est dynamique (user_id | workspace_id),
        // ce que les types générés de Supabase ne savent pas résoudre (TS2589).
        const { data: existingProp } = await (supabase.from("brand_proposition") as any)
          .select("id").eq(column, value).maybeSingle();
        const propData = { version_complete: brandingAnswers.positioning };
        if (existingProp) {
          reportBrandingError("update brand_proposition", (await supabase.from("brand_proposition").update(propData).eq("id", existingProp.id)).error);
        } else {
          const { error } = await supabase.from("brand_proposition").insert({
            user_id: profileUserId,
            workspace_id: workspaceId !== profileUserId ? workspaceId : undefined,
            ...propData,
          } as any);
          reportBrandingError("insert brand_proposition", error);
        }
      }

      // 4. BRAND_STRATEGY — distill objectif & blocage into strategy
      const strategyData: Record<string, unknown> = {};
      if (answers.objectif) {
        strategyData.pillar_major = ONBOARDING_GOAL_TO_PILLAR[answers.objectif] || answers.objectif;
      }
      if (answers.blocage) {
        strategyData.step_1_hidden_facets = ONBOARDING_BLOCKER_TO_INSIGHT[answers.blocage] || null;
      }
      if (Object.keys(strategyData).length > 0) {
        // Même scoping espace + update par id que brand_proposition ci-dessus.
        const { data: existingStrategy } = await (supabase.from("brand_strategy") as any)
          .select("id").eq(column, value).order("updated_at", { ascending: false }).limit(1).maybeSingle();
        if (existingStrategy) {
          reportBrandingError("update brand_strategy", (await supabase.from("brand_strategy").update(strategyData as any).eq("id", existingStrategy.id)).error);
        } else {
          const { error } = await supabase.from("brand_strategy").insert({
            user_id: profileUserId,
            workspace_id: workspaceId !== profileUserId ? workspaceId : undefined,
            ...strategyData,
          } as any);
          reportBrandingError("insert brand_strategy", error);
        }
      }

      return true;
    } catch (error: unknown) {
      console.error("Erreur technique:", error);
      toast.error("Erreur", { description: friendlyError(error as Error) });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleFinish = () => {
    if (!finishPromiseRef.current) {
      finishPromiseRef.current = performFinish().then(saved => {
        if (!saved) finishPromiseRef.current = null;
        return saved;
      });
    }
    return finishPromiseRef.current;
  };

  const handleSkipDemo = () => {
    skipDemoOnboarding();
    navigate("/dashboard", { replace: true });
  };

  const handleDiagnosticComplete = async (goCreate = false) => {
    if (completingRef.current) return;
    if (isDemoMode) {
      skipDemoOnboarding();
      navigate("/welcome", { replace: true });
      return;
    }
    if (!user) {
      navigate("/welcome", { replace: true });
      return;
    }
    if (!profileUserId) {toast.error("Le profil est encore indisponible. Réessaie."); return;}
    completingRef.current = true;
    if (!await handleFinish()) {
      completingRef.current = false;
      return;
    }
    // ── Écritures de COMPLETION : elles décident si toute l'app laisse passer ──
    // Tant qu'aucune des deux tables ne dit onboarding_completed=true,
    // ProtectedRoute renvoie vers /onboarding depuis n'importe quelle page.
    // supabase-js ne LÈVE pas ses erreurs : sans lire `error`, un échec
    // (réseau, RLS) partait en console.error muet et l'utilisatrice se faisait
    // téléporter au début de l'onboarding un peu plus tard (vécu 13/08, en
    // plein 1er contenu). On vérifie donc, on retente une fois, et on prévient
    // clairement si rien n'a pu être écrit.
    const completionProfile = {
      onboarding_completed: true,
      onboarding_completed_at: new Date().toISOString(),
      onboarding_step: TOTAL_STEPS,
    };
    let profileCompletionError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data, error } = await supabase
        .from("profiles")
        .update(completionProfile)
        .eq("user_id", profileUserId)
        .select("id")
        .maybeSingle();
      profileCompletionError = error || (!data ? new Error("Aucune ligne profiles mise à jour") : null);
      if (!profileCompletionError) break;
      console.error("[onboarding] completion write (profiles) failed:", profileCompletionError);
    }

    // Ensure user_plan_config.onboarding_completed is set
    // (safety net in case handleFinish had a silent failure)
    let configCompletionError: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data, error } = await (supabase.from("user_plan_config") as any)
        .update({ onboarding_completed: true, onboarding_completed_at: new Date().toISOString() })
        .eq("user_id", user.id)
        .select("id")
        .maybeSingle();
      configCompletionError = error || (!data ? new Error("Aucune ligne user_plan_config mise à jour") : null);
      if (!configCompletionError) break;
      console.error("[onboarding] completion write (user_plan_config) failed:", configCompletionError);
    }

    // Les DEUX écritures ont échoué (après retry) : le compte serait renvoyé
    // au début de l'onboarding à la prochaine vérification. On le dit au lieu
    // de continuer comme si de rien n'était.
    if (profileCompletionError && configCompletionError) {
      toast.error("La fin de ton démarrage n'a pas pu être enregistrée", {
        description: "Vérifie ta connexion — sans ça, l'app te redemandera le démarrage à la prochaine visite.",
        duration: 10000,
      });
      completingRef.current = false;
      finishPromiseRef.current = null;
      return;
    }

    try {
      if (diagnosticData) {
        const { error: auditError } = await supabase.from("branding_audits").insert({
          user_id: profileUserId,
          workspace_id: workspaceId !== profileUserId ? workspaceId : undefined,
          score_global: diagnosticData.totalScore,
          synthese: `Diagnostic initial : score ${diagnosticData.totalScore}/100`,
          points_forts: diagnosticData.strengths.map((s: string) => ({ titre: s, detail: s, source: "diagnostic" })),
          points_faibles: diagnosticData.weaknesses.map((w: { title: string; why: string }) => ({ titre: w.title, detail: w.why, source: "diagnostic", priorite: "high" })),
        } as any);
        if (auditError) throw auditError;

        const { error: diagError } = await supabase.from("profiles").update({
          diagnostic_data: diagnosticData as any,
        }).eq("user_id", profileUserId);
        if (diagError) throw diagError;
      }
    } catch (e) {
      console.error("Failed to save diagnostic:", e);
      toast.error("Ton diagnostic n'a pas pu être enregistré", {
        description: "Tes points forts/points faibles ne sont pas sauvegardés — tu peux relancer un diagnostic depuis ta fiche marque.",
      });
    }

    posthog.capture("onboarding_completed", {
      total_steps: TOTAL_STEPS,
      has_instagram: Boolean(answers.instagram),
      has_website: Boolean(answers.website),
      has_linkedin: Boolean(answers.linkedin),
      uploaded_files: uploadedFiles.length,
    });
    localStorage.removeItem("lac_prenom");
    localStorage.removeItem("lac_activite");
    localStorage.removeItem("lac_onboarding_step");
    localStorage.removeItem("lac_onboarding_answers");
    localStorage.removeItem("lac_onboarding_branding");
    localStorage.removeItem("lac_onboarding_ts");
    localStorage.removeItem(`lac_onboarding_upload_ids:${user.id}`);
    localStorage.removeItem(`lac_onboarding_diagnostic:${user.id}`);

    if (sessionStorage.getItem("lac_pending_offer") === "outil" || user.user_metadata?.pending_offer === "outil") {
      // Le choix est désormais porté par l'URL de welcome. La métadonnée
      // d'inscription n'a pas vocation à relancer ce détour à chaque login.
      void supabase.auth.updateUser({ data: { pending_offer: null } });
      navigate("/welcome?offer=outil", { replace: true });
      return;
    }
    if (goCreate) {
      // On n'envoie plus direct sur /creer : on intercale l'écran de validation
      // de marque (BrandingReview, rendu par /branding quand une fiche
      // « à valider » existe). Une fois la marque relue + confirmée, BrandingPage
      // enchaîne sur « générer mon 1er contenu » (next=creer, via le helper
      // resolveFirstContentDestination partagé).
      navigate("/branding?from=onboarding&next=creer", { replace: true });
      return;
    }
    // « Aller à mon espace » : le récapitulatif de fin d'onboarding remplace
    // la page de bienvenue (15/10/2026) — on la marque vue.
    await markWelcomeSeen(user.id);
    navigate("/dashboard", { replace: true });
  };

  const getPlaceholder = (field: string) => {
    const examples = getActivityExamples(effectiveActivityDetail(answers) || answers.activity_type);
    const map: Record<string, string> = {
      positioning: examples.post_examples?.[0] || "Ex: Je capture la confiance. Photographe portrait pour les femmes entrepreneures.",
      mission: "Ex: Rendre visible les femmes qui créent. Par l'image, par le regard, par la confiance.",
      target: "Ex: Marion, 35 ans, solopreneuse créative. Elle a besoin de photos pro mais repousse toujours...",
    };
    return map[field] || "";
  };

  return {
    step,
    setStep,
    answers,
    setAnswers,
    brandingAnswers,
    setBrandingAnswers,
    set,
    setBranding,
    next,
    prev,
    progress,
    saving,
    uploadedFiles,
    uploadsRestored,
    draftRestored,
    uploading,
    
    diagnosticData,
    setDiagnosticData,
    isDemoMode,
    demoData,
    handleFileUpload,
    removeFile,
    handleFinish,
    handleSkipDemo,
    brandedSpaceName,
    overwriteConfirmed,
    setOverwriteConfirmed,
    handleDiagnosticComplete,
    getPlaceholder,
    getTimeRemaining,
    triggerPreScrape,
  };
}
