# Carte de la création de contenu

> **À lire AVANT toute modification d'un générateur de contenu.**
> Pour chaque format : où il vit (écran, fonction serveur, modules partagés,
> tables, tests) et ce qu'une modification risque de toucher par ricochet.
>
> Lot 1 du chantier « robustesse création de contenu » (13/10/2026).
> Les noms de fonctions servent de repères plutôt que les numéros de ligne,
> qui bougent à chaque modification.
>
> **Tenir à jour** : si tu ajoutes, déplaces ou supprimes un fichier listé ici,
> mets la carte à jour dans la même PR.
> La section « Rayon d'impact » se régénère avec `node scripts/carte-impact.mjs`.

Complément : `supabase/functions/_shared/socle.ts` (tableau `SOCLE_CHEMINS`)
dit quelle **règle d'écriture** s'applique sur quel chemin de génération.
Cette carte dit quels **fichiers** et quels **tests** sont concernés.
Les deux se complètent.

---

## 1. Vue d'ensemble : format → fonction serveur

Liste canonique des formats côté front : `SUPPORTED_FORMATS` dans
`src/lib/format-normalizer.ts`. Elle contient post, carousel, reel, story,
linkedin, newsletter, pinterest, pinterest_visual, pinterest_inspiration et
pinterest_photo. Les alias sont dans `ALIASES`. Un carrousel LinkedIn est
`carousel` + `isLinkedInCarousel`.

| Format | Fonction serveur (génération) | Rendu du résultat (front) | Autres fonctions |
|---|---|---|---|
| Carrousel (texte / photo / mixte / « Mes slides » / photos brutes) | `carousel-ai` | `formatRenderers/CarouselResult.tsx`, `CarouselPhotoResult.tsx`, `CarouselEditor.tsx` | `carousel-visual` (mise en forme), `carousel-slide-image` (image d'une slide), `carousel-media-backfill` (admin) |
| Carrousel LinkedIn | `carousel-ai` (`isLinkedIn`) | idem, plus l'export PDF `src/lib/carousel-pdf.ts` | `linkedin-ai` action `caption-for-carousel` |
| Reel | `creative-flow` (`step: "hooks"` puis `"generate"`) | `ReelResult.tsx`, `ReelMontage.tsx` (+ `src/features/reel-montage/`) | `reel-render` (montage vidéo, sans IA) |
| Stories | `creative-flow` | `StoryResult.tsx`, `StoryPhotoSuggestions.tsx` | — |
| Post Instagram (légende) | `creative-flow` (SSE `streamDefaultPostSSE`) | `PostResult.tsx`, `PostPhotoEditor.tsx` | — |
| Post LinkedIn | `creative-flow` (SSE `runLinkedInTwoStep`) | `LinkedInResult.tsx` | `linkedin-ai` (`improve-post`, page `LinkedInPostGenerator.tsx`) |
| Newsletter | `creative-flow` (`runNewsletterTwoStep`) | `NewsletterResult.tsx` | — |
| Pinterest texte | `creative-flow` (`pinterestBrief`) | `PostResult.tsx` (défaut) | `pinterest-ai` (pages Pinterest hors /creer) |
| Pinterest visuel | `pinterest-visual` | `PinterestVisualResult.tsx` | — |
| Pinterest photo | `pinterest-photo-brief` | `PinterestPhotoBriefResult.tsx` | — |
| Pinterest inspiration | `pinterest-inspiration` | `PinterestInspirationStep.tsx` | — |
| Bio Instagram | `generate-content` (`bio-audit`, `bio-generator`) | `src/pages/InstagramBio.tsx` | `instagram-profile-coaching`, `audit-instagram-ai` (partie bio de l'audit) |
| Recyclage (un contenu → plusieurs formats) | `creative-flow` (`step: "recycle"`, `handleRecycleStep`) | `src/components/ContentRecycling.tsx` | — |
| Crosspost (→ LinkedIn, Instagram, reel, stories) | `linkedin-ai` action `crosspost` | `src/components/CrosspostFlow.tsx` | `src/lib/crosspost-*.ts` |
| Newsjacking (actu → angles) | `newsjacking-ai`, `newsjacking-angles`, `newsjacking-from-url` | `src/components/creer/NewsjackingPanel.tsx` | — |
| Menu IA sur sélection de texte | `ai-text-action` | `src/components/SelectionMenu.tsx`, `SelectionMenuProvider.tsx` | — |
| Brouillon rapide depuis le calendrier | `generate-content` (`calendar-quick`, `express-draft`) | `CalendarPostDialog.tsx`, `dashboard/SuggestedContents.tsx` | Depuis le 27/11/2026, « Rédiger avec l'IA » d'un post du calendrier part vers /creer pour le post (photo, texte), la story unique et la newsletter, comme déjà le carrousel, le reel, les stories et LinkedIn (`handleSmartGenerate`, `use-calendar-post-navigation.ts`). Le brouillon rapide sur place ne reste que pour le live et les autres canaux. |

### Comment on appelle l'IA et ce qui s'affiche pendant l'attente (27/11/2026)

Là où on voit le texte avant la fin. Trois façons d'appeler depuis le front : `invokeWithTimeout` (réponse d'un bloc), `invokeWithHeartbeat` (flux avec signaux de vie, `onStatus` reçoit les évènements `status` / `draft`), `useStreamingInvoke` (flux de texte, utilisé par `generateStream` pour les formats texte). Le choix par format se lit ici, pas dans le `switch` de `use-content-generator.ts`.

| Format | Appel depuis /creer | Ce qu'on voit avant la fin | Au fil de l'eau ? |
|---|---|---|---|
| Carrousel | `invokeWithHeartbeat` → `carousel-ai` | titres prévus, puis slides en brouillon (`CarouselDraftPreview`) | oui |
| Reel | `invokeWithHeartbeat` → `creative-flow` | accroche, texte parlé, scènes finies (`ReelDraftPreview`) | oui |
| Stories (sans photo) | `invokeWithHeartbeat` → `creative-flow` (depuis le 27/11/2026) | chaque story finie, en brouillon (`StoryDraftPreview`) | oui |
| Stories (mode photo) | `invokeWithHeartbeat`, réponse d'un bloc côté serveur (vision) | messages qui tournent | non |
| Post Instagram | `generateStream` → `useStreamingInvoke` → `streamDefaultPostSSE` | texte qui s'écrit mot à mot (`streamingContent`) | oui (déjà) |
| Post LinkedIn | `generateStream` → `runLinkedInTwoStep` (heartbeat + évènement `draft` avec le texte, depuis le 27/11/2026) | le texte écrit, par paliers, puis « Relecture finale » ; le post relu le remplace. Brouillon jamais gardé au rechargement (`streamIsDraft`) | oui |
| Newsletter | `generateStream` → `runNewsletterTwoStep` (heartbeat, sans texte) | étapes seulement | non |
| Pinterest texte | `generateStream` → `streamDefaultPostSSE` | texte qui s'écrit | oui |
| Questions, accroches du reel | `invokeWithTimeout` | écran d'attente | non (étapes gratuites) |

**La fiche par format** (`src/features/creer/format-sheets.ts`, 27/11/2026) reprend ce tableau et le complète, format par format : fonction des questions, fonction d'écriture, façon d'appeler, fil de l'eau, enregistrement tout seul dans Mes idées, règles d'écriture du socle. `src/test/format-sheets.test.ts` relit le vrai code et échoue si une case ne dit plus la vérité, ou si un « non » n'a pas sa raison. Tu changes le chemin d'un format (appel, brouillon, sauvegarde) : mets sa fiche à jour dans la même PR.

**Questions : une seule règle pour tous les formats** (décision de Laetitia du 27/11/2026). La forme d'une bonne question, la relance et le dernier filet vivent dans `supabase/functions/_shared/questions-form.ts` ; carrousel (texte et photos) et tous les autres formats (questions, suivi, photos) passent par elle. Seule exception voulue : « Je te pose des questions » (`content-coaching/story.ts`, questions d'histoire plus courtes, essai réel du 14/11/2026). Ne jamais écrire une seconde règle dans une fonction : `src/test/format-sheets.test.ts` (bloc « Questions ») échoue sinon.

Le `switch` du hook (`case "story"`, `"post"`, `"linkedin"` de `generate()`) n'est pas le chemin de /creer pour post, LinkedIn, newsletter et Pinterest : `use-do-generate.ts` les envoie à `generateStream`. Les évènements `draft` d'un format ne sont jamais lus pour un autre : serveur `formats/<format>.ts` (suivi du JSON pendant l'écriture), front un composant d'aperçu par format.

---

## 2. Parcours /creer (front)

### Fichiers

| Fichier | Rôle |
|---|---|
| `src/pages/CreerUnifie.tsx` (~3 500 lignes) | Orchestre tout le parcours : environ 85 `useState`, une cinquantaine de comparaisons `format === …` sans `switch`, plus `carouselSubMode` et `isLinkedInCarousel`. **C'est le fichier le plus couplé du front.** |
| `src/components/creer/CreerStepIdea.tsx` → `CreerStepFormat.tsx` → `CreerStepQuestions.tsx` → `HookSelectionStep.tsx` (reel) / `StructureReviewStep.tsx` (carrousel photo et mixte) / `UserSlidesStep.tsx` / `PinterestInspirationStep.tsx` → `CreerStepResult.tsx` → `CreerStepEdit.tsx` | Les étapes. Le type `Step` est dans `src/features/creer/creer-step.ts`. Le stepper visible (`CreerStepper.tsx`) n'affiche que 4 étapes. |
| `src/components/creer/LowCreditsBanner.tsx`, `PhotoMissingDialog.tsx`, `ConfirmResetDialog.tsx` | Affichage pur sorti de `CreerUnifie.tsx` (lot B, 14/10/2026) : bandeau « Plus que X crédits », fenêtre « Ce carrousel gagnerait à avoir des photos », fenêtre « Repartir de zéro ? ». Leur état (ouverte, type de carrousel) et ce que font les boutons restent dans la page. Tests en rendu réel : `src/test/creer-reprise-modifier-reset.test.tsx`, `creation-initial-draft.test.tsx` ; fenêtre des photos manquantes : `photo-missing-dialog.test.tsx` (boutons seuls) et `creer-photos-manquantes.test.tsx` (sur la vraie page : texte « mixte » / « photo », « Continuer en texte » relance en texte, « Ajouter des photos » revient au format en mixte sans perdre sujet, angle ni réponses, « Annuler » ne lance rien). |
| `src/features/creer/creer-step.ts`, `draft-conflict.ts`, `pending-stream.ts`, `edit-text-from-result.ts`, `content-brief.ts` | Fonctions sorties de `CreerUnifie.tsx` à l'identique (lot C, 14/10/2026) : étape rouverte au rechargement (`resolveSafeStep`) et listes de l'arrivée depuis le calendrier ou les idées (`FORMAT_MAP`, `SUPPORTED_FORMATS`, `ONE_SHOT_PARAMS`) ; « il y a déjà un contenu en cours » (`computeDraftConflict`) ; texte coupé en pleine génération (`parsePendingStreamText`) ; texte ouvert dans « Modifier » hors carrousel et stories (`flattenResultForEdit`) ; brief et compteur de briefs (`saveContentBrief`, `countContentBriefs`, filtre workspace écrit à la main, gardé tel quel). La page garde le moment où elles sont appelées. Tests en rendu réel : `creer-reprise-modifier-reset`, `creer-entrees-calendrier-brief`, `creation-initial-draft`. |
| `src/hooks/use-creer-exports.ts` | Exports sortis de `CreerUnifie.tsx` à l'identique (lot D, 14/10/2026) : carrousel (PPTX texte, PNG, PDF LinkedIn, PowerPoint éditable, « Ouvrir dans Canva » via `useOpenInCanva`) et Pinterest (PNG, PNG du brief photo, PPTX éditable). Les `import()` des fichiers d'export restent dynamiques. La page appelle le hook et garde les enveloppes démo. Test en rendu réel : `creer-publication-exports` (démo, visuels périmés, Mes slides, PNG partiel). Aucun test sur la vraie page pour les 3 exports Pinterest. |
| `src/hooks/use-launch-sequence.ts` + `src/components/creer/LaunchSequenceResults.tsx` | Séquence de lancement (angle « lancement » = 5 contenus, un par chapitre), sortie de `CreerUnifie.tsx` à l'identique (lot E, 14/10/2026). Le hook garde les chapitres, le chapitre en cours et la garde anti double-clic ; la page lui passe `generate`, le sujet et l'objectif au lancement (`handleLaunchSequence`, transmis à `useFormatNext`). L'affichage montre l'attente puis un onglet par chapitre. Sauvegarde `CREER_RESULT_KEY` et remises à zéro restent dans la page. Test en rendu réel : `src/test/creer-sequence-lancement.test.tsx`. |
| `src/hooks/use-reel-hooks.ts` | Reel : étape « angle d'attaque » (3 accroches proposées par l'appel gratuit `creative-flow` step `hooks`, choisir, continuer sans choisir, en demander 3 autres), sortie de `CreerUnifie.tsx` à l'identique (lot F, 14/10/2026). Le hook garde les angles, l'angle choisi (`selectedReelHook`, lu par `useDoGenerate`) et les réponses en attente ; la page lui passe `questions`, `doGenerate`, `setStep`… au moment de l'appel. Tests en rendu réel : `src/test/creer-angles-reel-photos.test.tsx`. Depuis le 27/11/2026, le hook porte aussi « Je me filme » / « Je ne me montre pas » (`faceCam`, `setFaceCam`, `screenProps`) : deux pastilles sur `HookSelectionStep`, choix gardé dans le navigateur (`src/lib/reel-film-preference.ts`), envoyé en `face_cam` aux accroches et à la génération (`use-do-generate.ts`), et repris au montage (`ReelMontage.tsx` ne repose pas la question). Changer de pastille redemande les accroches (appel gratuit). Test : `src/test/reel-film-preference.test.tsx`. |
| `src/hooks/use-reel-artifact.ts` | Reel monté : la vidéo (MP4 durable) reste liée au script qui l'a produite (`reelScope` = espace + création + script), sortie de `CreerUnifie.tsx` à l'identique (lot G1, 15/10/2026). Donne `reelMp4Url` (lu par `useCalendarSave` et la publication), `setReelMp4Url` (remis à `null` par « Repartir de zéro »), `activeReelScope` et `instagramInFlight` (gardes de la publication). `src/test/reel-editor-scope.test.tsx` exécute le corps du hook : garder les noms. |
| `src/hooks/use-reel-cloud.ts` | Reel enregistré tout seul dans Mes idées (13/11/2026), comme le carrousel et les stories : donne au reel son `_carousel_document_id` et active `useCarouselAutosave` (kind `reel`, fiche `format: "reel"`). Une régénération garde la même fiche ; un reel rouvert du calendrier sans fiche reliée ne s'enregistre pas (sinon une fiche par ouverture), avec fiche reliée il la reprend (`findLinkedReelIdea`, `calendar-reel-resume.ts`). Test : `src/test/reel-autosave.test.tsx`. |
| `src/hooks/use-creer-publish.ts` | Fenêtre « Publier ou programmer » de /creer, sortie de `CreerUnifie.tsx` à l'identique (lot G2, 15/10/2026) : ajout d'une image (bucket `calendar-media`), raisons de blocage, publication immédiate Instagram (reel, carrousel, image) et LinkedIn (post texte), connexion du compte depuis la fenêtre puis réouverture (`reopenPublish=1`), programmation (gardes + jeton qui expire). Appelé après `useCalendarSave`, `useCarouselAutosave` et `useReelArtifact`. `src/test/reel-publication.test.ts` extrait `handlePublishInstagram` de ce fichier et injecte ses variables par leur nom : n'en renommer aucune. |
| `src/hooks/use-creer-photos.ts` | Photos de /creer, sorties de `CreerUnifie.tsx` à l'identique (lot H, 15/10/2026), un hook par bloc appelé là où vivait le bloc (ordre des effets inchangé) : `useLibraryPhotosPreload` (photothèque → /creer et 1er contenu « produits » ; rend `firstProductRef` lu par la génération, `initialCreationId` remis à jour par le conflit de brouillon), `usePhotosRehydration` (IndexedDB + refetch serveur après rechargement), `usePhotosSnapshot` (copie `generatedWithPhotos`), `useAddCarouselPhoto`, `useLibraryAutoCast` (`library_photo_index` → `photo_index`). Reçoivent les enveloppes `saveFlowState` / `savePhotos` de la page. Tests en rendu réel : `creer-angles-reel-photos`, `creation-initial-draft`. |
| `src/hooks/use-creer-flow-persistence.ts` | Sauvegarde locale de /creer, sortie de `CreerUnifie.tsx` à l'identique (lot I, 15/10/2026), un hook par bloc appelé là où vivait le bloc : `useFreshEntryCleanup` (entrée « à blanc », `?new=1`), `useCreerResultSession` (visuels + séquence de lancement sous `creerResultKey(...)`, ex-`CREER_RESULT_KEY`), `useRestorePersistedFlow` (questions et résultat, texte coupé en plein streaming), `useAutoPersistFlow` (~35 clés sauvegardées au fil de l'eau + filet streaming 1,5 s + purge). ⚠️ Une clé oubliée dans `useAutoPersistFlow` = perte silencieuse au rechargement. `src/test/regeneration-backup.test.tsx` lit ce fichier et la page. |
| `src/hooks/use-photo-context-step.tsx` + `src/components/creer/PhotoContextStepDialog.tsx`, `src/features/creer/photo-context-step.ts` | « Que montre chaque photo ? » (QA du 12/11/2026, option A) : au lancement d'un carrousel photo ou mixte (hors « texte d'abord », premier contenu automatique, démo et photos relues d'un carrousel déjà fait), si une photo n'a pas de contexte, `doGenerate` s'arrête et ouvre la fenêtre : une ligne par photo, pré-remplie gratuitement (description de la photothèque, sinon nom de fichier lisible ; jamais d'appel IA), « Créer mon carrousel » ou « Passer ». Une seule question par lot de photos. Paire avant / après : « C'est l'avant » / « C'est l'après », écrite DANS le contexte (`AVANT — …` / `APRÈS — …`, 200 caractères au plus) ; `carousel-ai/photo-pair.ts` reconnaît ce marqueur. La création repart au rendu suivant (photos à jour). Depuis le 26/11/2026 : la croix ramène à l'écran d'avant (`onCancel`) ; une ligne restée vide (photo importée, hors « Mes photos ») reçoit une légende proposée toute seule (`src/features/creer/describe-imported-photo.ts` → `photo-describe` mode `describe_image`, sans crédit, rien en base ; « Je regarde la photo… » pendant l'attente ; jamais par-dessus un texte tapé) ; la réponse du Studio rangée comme description n'est jamais proposée (`isAssistantReply`). Test : `src/test/use-do-generate.test.tsx` (« étape Que montre chaque photo »), `photo-context-step.test.ts` et `describe-imported-photo.test.ts`. |
| `src/hooks/use-creer-settings-persistence.ts` | Réglages choisis par l'utilisatrice gardés au rechargement (chantier J, 18/10/2026) : photo du post (`photoMode`), lien et tableau Pinterest, « Rédaction la plus soignée », illustration de couverture, « J'écris d'abord », série de photos, contenu du calendrier, angle choisi du reel, structure validée du carrousel photo. Même copie de secours que `useAutoPersistFlow`, clés à part (`CREER_SETTINGS_KEYS`). ⚠️ Nouveau réglage = une clé ici. Test en rendu réel : `src/test/creer-reglages-rechargement.test.tsx`. |
| `src/hooks/use-creer-keep-content.ts` + `src/components/creer/KeepContentDialog.tsx`, `src/features/creer/keep-content.ts`, `LinkedInCarouselInvite.tsx` | « Tu as déjà un contenu » (chantier J, 18/10/2026) : avant qu'un changement de format, de sujet (ou d'idée choisie) ou « Créer le carrousel » d'un post LinkedIn n'efface le résultat, la page propose « Le garder dans mes idées » (copie dans `saved_ideas`, ou fiche déjà à jour laissée intacte), « Le remplacer » ou « Annuler » (retour au contenu dans son format d'origine). « Créer le carrousel » dit son coût (1 carrousel) et rend le post si le carrousel échoue. Fermer l'onglet pendant une génération demande confirmation. Test en rendu réel : `src/test/creer-garder-contenu.test.tsx`. |
| `src/hooks/use-creer-entry-init.ts` | Arrivée sur /creer depuis ailleurs (calendrier, boîte à idées, coach, actu, « Créer à partir de ce brief », 1er contenu), sortie de `CreerUnifie.tsx` à l'identique (lot J, 15/10/2026) : lecture du navigate state et des paramètres d'URL, saut d'étapes, retrait des paramètres à usage unique. Rend `initDone` et `justStrippedRef` (remis à zéro par le conflit de brouillon, posé par le changement de canal à l'étape format). `handleFormatNext` lui arrive par un relais (déclaré plus bas dans la page). `src/test/calendar-creer-contract.test.ts` lit ce fichier et la page. |
| `src/components/creer/CreerStepResult.tsx` | Le `switch (format)` qui choisit le bon `formatRenderers/*`. **C'est le point d'aiguillage naturel par format.** |
| `src/components/creer/CarouselEditor.tsx` + `CarouselEditorParts/` | Éditeur visuel du carrousel (après création des visuels), découpé par mission au lot E3 (plan : `docs/robustesse/gros-fichiers.md`, fiche 8). `CarouselEditor.tsx` garde le cœur : document, historique Annuler / Rétablir, `emit` et écho `inputKey`, actions, mise en page des colonnes. Dans `CarouselEditorParts/` : `SlideCanvas.tsx` (aperçu d'une slide : iframe, cadre de sélection, poignées, repères), `canvas-events.ts` (ses réactions souris / clavier), `CanvasToolbar.tsx` (barre flottante), `canvas-geometry.ts` (calculs sur la slide affichée), `EditorHeader.tsx` (titre, Annuler / Rétablir, raccourcis), `QualityPanel.tsx` (encadré sauvegarde / contrôle qualité), `SlideStrip.tsx` (miniatures et boutons des slides), `LayersPanel.tsx` (calques, sélection multiple), `TextSettings.tsx` et `ElementSettings.tsx` (onglet Élément), `SlideSettings.tsx` (onglets Slide et Carrousel), `AllSlidesPanel.tsx` (« Toutes les slides », « Mes styles »), `PanelBits.tsx` et `panel-controls.tsx` (petites briques). « Refaire cette slide » (chantier AA, 18/10/2026) : `SlideRedoDialog.tsx` (bouton de la ligne d'outils et fenêtre : un champ libre, 1 crédit, « Ta version » / « Nouvelle version », « Garder la nouvelle » = une étape d'Annuler), `use-slide-redo.ts` (état, appel, fenêtre rouverte à l'arrivée) et `slide-redo.ts` (demande à `carousel-ai` type `slide_redo`, photos lues dans les slides, slide refaite) ; l'appel réel, les crédits et la lecture des photos viennent de `src/hooks/use-slide-redo-api.ts` par `CarouselEditorConnected` (sans lui, pas de bouton). Test : `src/test/carousel-editor-slide-redo.test.tsx`. « Modifier le texte » (chantier X, 18/10/2026) : `TextListDialog.tsx` (tout le texte des slides et la légende en liste, ouvert par « Plus d'options » de `ResultActions.tsx` via `requestCarouselTextList` de `src/lib/carousel-editor-shown.ts` ; chaque correction passe par `patchElement`, une seule étape d'Annuler) ; en mode simple, `SlideStrip.tsx` met Monter / Descendre / Dupliquer sous la vignette choisie et « Slide supprimée · Annuler ». Test : `src/test/carousel-editor-text-list.test.tsx`. Gestes de base en mode simple (chantier AB, 18/10/2026) : `SimplePanel.tsx` ouvre « Mise en page » et « Thème du carrousel » dans les galeries `LayoutGallery` / `ThemeGallery` de `SlideSettings.tsx` (les mêmes que « Plus d'outils ») ; « Ajouter une icône » = `IconPicker.tsx` (environ 50 icônes lucide, recherche en français) et `editor-icons.ts` (icône = bloc `data-editor-shape="dessin"` + `data-editor-icon` qui porte le SVG à 100 % : un `<svg>` posé lui-même en absolu ne sort pas à l'export ; couleur écrite dans le trait ; « Centrer sur la slide » du menu « … », `ToolbarMore.tsx`). Test : `src/test/carousel-editor-gestes-simples.test.tsx`. Les morceaux reçoivent les valeurs de l'éditeur en props, sous leur nom d'origine ; l'état tapé reste dans `CarouselEditor`. Les tests du contrat `data-*` ne lisent que les fichiers suivis par git : `git add` avant de les lancer en local. |
| `src/hooks/use-format-next.ts` | Passage de l'étape format à l'étape suivante (et Pinterest inspiration). |
| `src/hooks/use-do-generate.ts` | Lance la génération selon le format : SSE texte, carrousel, Pinterest visuel ou photo. |
| `src/hooks/use-content-generator.ts` + `src/features/creer/generator/` | Appels réels aux fonctions serveur, découpés au lot 17 (`docs/robustesse/gros-fichiers.md`, fiche 17, 15/10/2026). Le hook garde le nom, les états, les compteurs d'époque, les **appels** (`invokeWithHeartbeat`, `invokeWithTimeout`, `streamInvoke`) et les 27 clés rendues ; il réexporte les types. Dans `generator/` : `types.ts`, `tolerant-json.ts` (`parseAIJson`, à ne pas confondre avec `src/lib/parse-ai-json.ts`), `error-messages.ts`, `bodies/` (un corps de demande + son délai par format : `carousel`, `reel`, `story`, `post`, `linkedin` ; un format n'importe jamais un autre, `src/test/content-generator-boundaries.test.ts`), `read-generate-response.ts` (quota avant l'erreur générique, garde de forme, renumérotation), `questions-request.ts` (mémoire anti-répétition, questions), `stream-body.ts` (table `contentTypeMap`, angle dans les 4 catalogues). Filet : `src/test/content-generator-*.test.tsx` (snapshots des corps envoyés, à ne jamais régénérer pour un autre format que celui visé). |
| `src/hooks/use-generate-visuals.ts` | Mise en forme des carrousels (`carousel-visual`). |
| `src/hooks/use-user-slides-generate.ts` | Carrousel « Mes slides ». |
| `src/features/creer/pinterest-generation.ts` | Pinterest visuel et photo. |
| `src/lib/content-structures.ts` | Angles et structures par format (`CONTENT_STRUCTURES`, `CONTENT_TYPE_SPECS`, `getAnglesForType`), plus la correspondance format → fonction serveur. |
| `src/lib/idea-brief-request.ts` | Mise en forme du brief envoyé au serveur. |
| `src/hooks/use-flow-persistence.ts` | Brouillon local du parcours (sessionStorage + copie de secours localStorage par utilisatrice et par onglet), conflit dans `DraftConflictDialog.tsx`. |
| `src/features/creer/idea-pick.ts` + `src/components/creer/CreerIdeaPicks.tsx`, `src/lib/ideas-to-develop.ts`, `src/lib/idea-create-link.ts` | Idées de Mes idées encore sans contenu (diagnostic d'abord) montrées sans repli sur l'écran Idée (chantier S, 18/10/2026). Un clic prend le même chemin que « Créer ce contenu » de Mes idées (`ideaCreateLink`, aussi utilisé par « Ta prochaine idée » de l'accueil) : titre, angle, format, canal, fiche reliée ; droit aux questions sauf carrousel / post sans angle (écran Format). `useIdeaPick` passe par `handleIdeaNext` puis appelle `handleFormatNext` au rendu suivant. Test en rendu réel : `src/test/idees-diagnostic-premier-plan.test.tsx`. |
| `src/lib/first-content-url.ts`, `first-content-destination.ts` | Premier contenu de l'onboarding (toujours un carrousel, `auto=1`). |

### Sauvegarde

| Où | Quoi | Code |
|---|---|---|
| `saved_ideas` | Autosave carrousel, « Enregistrer dans mes idées », édition d'aperçu | `use-carousel-autosave.ts`, `SaveToIdeasDialog`, `src/lib/content-preview-save.ts` (`savePreviewEdit`) |
| `generated_carousels` | Historique des carrousels | `persistCarousel` dans `CreerUnifie.tsx` |
| `content_briefs` | Brief de la création | `src/features/creer/content-brief.ts` (appelé par `CreerUnifie.tsx`) |
| `calendar_posts` | Envoi vers le calendrier ou retour vers le post d'origine | `src/hooks/use-calendar-save.ts` |
| Storage `calendar-visuals`, `calendar-media` | Images et vidéos | `src/features/creer/upload-helpers.ts`, `src/lib/carousel-media.ts` |

### Ne jamais perdre une modification (lot 6, 14/10/2026)

- **« Régénérer » et « Changer d'angle »** gardent la version d'avant, retouches
  comprises (`src/hooks/use-regeneration-backup.ts`). Si la nouvelle génération
  échoue, elle revient toute seule. Si elle réussit, un toast propose « Revenir à
  ma version précédente ». Pendant la régénération, la copie de secours du
  navigateur garde l'ancienne version au lieu d'un résultat vide.
- **Étape « Modifier »** (`CreerStepEdit`) : la frappe part dans la copie de
  secours au fil de l'eau (`onDraftChange`, 400 ms) ; « Retour » avec des
  modifications non appliquées demande d'abord (appliquer, continuer, ou revenir
  sans les appliquer). `editBaseline` mémorise la dernière version appliquée.
- Tests : `src/test/regeneration-backup.test.tsx`, `src/test/creer-step-edit.test.tsx`.
- Tout nouveau bouton qui relance la génération d'un résultat existant appelle
  `regenerationBackup.begin(regenerationSnapshot())` avant `doGenerate`.
- **« Refaire les visuels » et « Mes slides › Refaire une version »** (chantier U,
  18/10/2026, choix C4 de Laetitia) : sur un carrousel retouché, la fenêtre de
  l'app `RedoVisualsDialog.tsx` remplace `window.confirm` (`confirmRedo` de
  `use-generate-visuals.ts`). Rien n'est vidé avant l'accord ; « Annuler » ne
  change rien et ne lance aucun rendu ; « Garder une copie dans Mes idées » crée
  une fiche à part « (ma version retouchée) » ; après un nouveau design, « Revenir
  à ma version précédente » pendant 30 s (`use-regeneration-backup.ts`, qui suit
  aussi `visualSlides`).
  Depuis le 25/11/2026, le texte dépend de vraies retouches :
  `src/lib/carousel-retouched.ts` (`raw.carousel_retouched`, écrit par
  `CarouselEditor.tsx` : faux à l'arrivée de nouveaux visuels, vrai au premier
  geste ; absent = carrousel d'avant, traité comme retouché). Sans retouche : « Le
  design actuel sera remplacé par un nouveau », pas de bouton de copie. Test :
  `src/test/carousel-retouched.test.tsx`.
- **Copie locale trop lourde** (carrousel « Tes photos en fond », ~11 Mo de photos
  dans le HTML pour ~5 Mo de place dans l'onglet) : `saveFlowState` garde une copie
  sans visuels (`src/features/creer/flow-state-slim.ts`, `visualsInCloud`) ; au
  rechargement, `use-restore-visuals-from-idea.ts` relit les visuels dans la fiche
  de Mes idées (`editingIdeaId`) et coupe la sauvegarde automatique et le bouton
  payant pendant la relecture. Plus de « Sauvegarde locale indisponible » quand la
  fiche est enregistrée.
- Tests : `src/test/creer-refaire-visuels-rechargement.test.tsx` (vraie page /creer).
- **Texte tapé sur la slide de l'éditeur** (double-clic, « Écrire », Entrée ;
  chantier T, 18/10/2026) : enregistré à chaque mot ou après 600 ms de pause,
  sans recharger l'aperçu (`CarouselEditorParts/inline-typing.ts`, branché dans
  `canvas-events.ts`). Tant qu'un texte tapé n'est pas parti, l'encadré dit
  « Enregistrement en cours… » et quitter la page l'envoie en prévenant. Le
  double-clic place le curseur au point cliqué (plus de titre entier
  sélectionné). Test : `src/test/carousel-editor-typing.test.tsx`.

### Pas d'écrasement entre onglets ni de texte démesuré (lot 10, 14/10/2026)

- **« Enregistrer dans Mes idées » sur une idée déjà ouverte** (`SaveToIdeasDialog`,
  `editingIdeaId`) : version `updated_at` lue à l'ouverture, écriture seulement si
  elle n'a pas bougé. Sinon rien n'est écrasé : « Enregistrer une copie de mon
  contenu » ou « Recharger la dernière version ». Test :
  `src/test/save-to-ideas-version.test.tsx`.
- **Publication immédiate** (`recordImmediatePublication`, `use-calendar-save.ts`) :
  la fiche du calendrier ouverte n'est réécrite que si elle est encore dans sa
  version d'ouverture. Sinon on garde la version faite ailleurs et on y ajoute
  seulement le suivi (publié, lien du post, programmation coupée), avec un
  message. Tests : `src/test/use-calendar-save.test.tsx`.
- **Copie de secours du navigateur, une par onglet** (`use-flow-persistence.ts`) :
  chaque onglet écrit sa propre copie et signale sa présence. Un onglet qui a
  perdu sa sessionStorage ne reprend que sa propre copie ou celle d'un onglet
  fermé, jamais celle d'un onglet encore ouvert ; photos comprises. Test :
  `src/test/flow-backup-tabs.test.tsx`. Dans les tests, « fermer l'onglet » =
  vider sessionStorage ET retirer `creer_flow_presence:*` (`closeTab()`).
- **Longueurs maximales côté serveur** (400 en français, sans appel IA ni débit) :
  `ai-text-action` 8 000 caractères sélectionnés et 1 000 de consigne ;
  `creative-flow` étape `adjust`, champ `content` 15 000 caractères (cas
  `adjust — contenu trop long` du contrat). Le menu IA (`SelectionMenu.tsx`)
  affiche ce message du serveur au lieu de « Oups, quelque chose a coincé », et
  sa demande libre est plafonnée à 1 000 caractères
  (`src/test/selection-menu-error.test.tsx`).

### Une seule version du texte modifié (lot 7, 14/10/2026)

- **Carrousel et stories** : le texte de l'étape « Modifier » est remis à sa
  place dans les slides / stories, repère par repère (« --- SLIDE n --- »,
  « --- CAPTION --- », « --- STORY n --- »), par `applyEditedText`
  (`src/features/creer/edited-text.ts`). Plus de copie à plat `edited_text` pour
  ces formats : l'écran de résultat, le calendrier et la publication lisent la
  même structure. Un repère supprimé : refus clair, l'écran reste ouvert.
  Le visuel du carrousel suit (`replaceSlideText`, sinon « visuels à mettre à jour »).
- **Autres formats** (post, LinkedIn, newsletter, Pinterest, reel) : `edited_text`
  comme avant. Une retouche directe des slides, des stories ou du script du reel
  efface l'ancienne copie à plat (`withoutEditedText`).
- **« Ajuster »** : le bon type de contenu par format (reel, stories, carrousel,
  Pinterest) ; consigne de garder les repères (`adjustMarkersBlock` dans
  `creative-flow`) ; une réponse sans texte renvoie 502 sans débit, et le front
  n'affiche plus « Contenu ajusté ! » à tort.
- Tests : `src/test/edited-text.test.ts`, `src/test/creer-step-edit.test.tsx`,
  cas `adjust — carrousel` et `adjust — réponse sans contenu` du contrat
  `creative-flow`.

### Aller-retour avec le calendrier (navigate state)

- **Départ** : `src/pages/Calendar.tsx` (state `fromCalendar`,
  `calendarPostId`, `theme`, `objectif`, `angle`, `format`, `notes`,
  `postDate`, `existingContent`, `canal` + paramètres d'URL), plus
  la fenêtre d'un post (`CalendarPostDialog.tsx`, dont les départs vivent dans
  `src/hooks/use-calendar-post-navigation.ts` depuis le lot 7 de la fiche 13 :
  `resumeIdea`, `existingAccroche`, `launchId`, `contentType`…) et
  `CalendarCoachingDialog.tsx`.
- **Lecture** : `src/hooks/use-creer-entry-init.ts` (arrivée) et `locState` dans `CreerUnifie.tsx` (`fromCalendar = !!calendarPostId`). Depuis le 16/10/2026, `notes`, `existingAccroche` et `launchContext` (type de contenu, chapitre, phase d'audience) sont lus par `src/features/creer/calendar-entry-context.ts` : ajoutés au contenu existant après `[Repères du calendrier]`, retirés du texte de l'étape « Modifier » (`edit-text-from-result.ts`). Depuis le 16/10/2026 aussi, le canal du post (`canal` du state de `handleQuickGenerate`, ou `?canal=`) choisit le générateur LinkedIn quand le format ne le dit pas (`post_texte` → `linkedin`, `post_carrousel` → carrousel LinkedIn) : `src/features/creer/calendar-entry-canal.ts`. Non lus : `launchId`, `category` (déjà repris dans `objectif`), `chapter` seul hors `launchContext`.
- **Retour** : `handleAddToCalendar` → `handleSaveBackToCalendar`
  (`use-calendar-save.ts`), qui renvoie vers `/calendrier?date=…&post=…`.

> ⚠️ Renommer une clé du state casse le lien calendrier → générateur en
> silence (ni TypeScript ni le build ne le voient). Il faut toucher les deux
> côtés ensemble et lancer `src/test/idea-to-calendar*`,
> `r3-calendar-persistence*` et `use-calendar-save*`.

### Quota dans le parcours

- `LowCreditsBanner` (`src/components/creer/LowCreditsBanner.tsx`, affiché par `CreerUnifie.tsx`) et la pastille
  « N crédits restants ».
- `QuotaWallModal` n'est **pas** monté dans /creer : il est global, dans
  `AppHeader.tsx`, déclenché par `handleQuotaError`
  (`src/lib/quota-error-handler.ts`) depuis `use-do-generate`,
  `use-content-generator` et `use-generate-visuals`.
- `AiCreditsCounter` : `AppHeader.tsx` et `AppSidebar.tsx`.

### Mode démo dans le parcours

- `useDemoContext` dans `CreerUnifie.tsx` (scénario Auriana via
  `locState.demoScenario`, carrousel pré-rempli depuis
  `demoData.carousel_photo_demo`).
- Sauvegarde, calendrier et les 4 exports du carrousel remplacés par `demoToast`
  (enveloppes `effectiveHandle…` dans la page) ; « Ouvrir dans Canva » masqué.
  Les 3 exports Pinterest restent actifs en démo (fichier fabriqué dans le
  navigateur, sans appel serveur), comme le bouton « Télécharger les slides (ZIP) »
  de la fenêtre « Publier ou programmer ».
- Branches démo dans `use-do-generate.ts`, `use-format-next.ts` et
  `use-generate-visuals.ts`.
- Aucun composant `src/components/creer/*` ne lit le contexte démo :
  tout passe par la page et les hooks.

---

## 3. Fonctions serveur

### `creative-flow` : reel, stories, post Instagram, LinkedIn, newsletter, Pinterest texte, recyclage

**Organisation des fichiers** (découpage du lot 3, 13/10/2026 : code déplacé
à l'identique, comportement inchangé)

| Fichier | Contenu | Modifier ce fichier touche… |
|---|---|---|
| `index.ts` (~440 l.) | Handler : lecture, quota, validation, lecture du contexte en base, aiguillage des `step`, enrichissements, aiguillage streaming, appel, lecture de la réponse, crédit, erreurs | tous les formats |
| `shared.ts` | Délais IA, `gateNumbers`, `_deps`, `addrOpts`, `POST_ADDRESS_FIELDS`, `QUESTIONS_TOOL`, `FOLLOW_UP_TOOL`, `extractImagePayload`, `photoVoiceRule` | tous les formats |
| `prompts/assist.ts` | Consignes des étapes d'assistance : `buildAnglesPrompt`, `buildQuestionsPrompt`, `buildFollowUpPrompt`, `buildAdjustPrompt` (+ repères `ADJUST_MARKER_RE`), `buildDictationPrompt`, `resolveFormatHint` | tous les formats (étapes avant et après la rédaction) |
| `prompts/generate.ts` | `buildGeneratePrompt` : consigne de rédaction finale (brief par format, exclusions par format, JSON de sortie, contexte de lancement). Ne lit jamais la base : les données des stories arrivent dans `storiesData` | tous les formats |
| `context.ts` | `buildRequestContext` : actualité, branding, vocabulaire métier, voix, éléments personnels, **`COMMON_PREFIX`** (préfixe de tous les prompts), `QUESTIONS_PREFIX`, calendrier, objectif. Aucune lecture en base (reçoit `ctx`) | **tous les formats, toutes les étapes** : zone la plus sensible |
| `postprocess.ts` | `finishGenerated` : chaîne de finition après la réponse de Claude (hooks normalisés, tu / vous, passes LinkedIn, newsletter, reel, mise en forme des stories). Le retour anticipé des hooks remonte au handler (`earlyExit`) | tous les formats |
| `format-flags.ts` | `detectFormatFlags`, `resolveFormatHint`, `personaChannel` : **la** détection du format (contentType, sinon format de livraison de l'angle), utilisée par le handler, les questions, la température et la passe LinkedIn (`format-flags_test.ts`). Le mode photo garde sa lecture propre pour la consigne vision | tous les formats |
| `research.ts` | Recherches qui ajoutent des faits au prompt : `skipDepthResearch`, `planDepthResearch` (faut-il creuser, avec quel cas ; depuis le 27/11/2026 la recherche part dès la marque lue, en parallèle des autres lectures, et `index.ts` l'attend à la même place du prompt ; ligne `generate_duree` des journaux : pipeline_ms, contexte_ms, recherche_ms, preparation_ms ; reel où elle a répondu aux questions (au moins 8 mots, hors actu + ressenti) : aucune recherche depuis le 27/11/2026, décisions de Laetitia après mesure et comparaison à l'aveugle ; reel sans réponse et autres formats la gardent ; `essai_sans_recherche: true` dans le corps coupe la recherche pour une comparaison, comptes de test `isQaTestAccount` seulement ; test `research_plan_test.ts`), `creativeDepthBlock` (« creuser le sujet »), `runDeepResearchWebSearch` (recherche web, crédit `deep_research` seulement si elle réussit) | posts, reels, stories |
| `telemetry.ts` | `logGenerationQualityTelemetry` : note du texte final dans `content_quality_events`, sans appel IA | stories, reel, LinkedIn |
| `call-options.ts` | `callOptionsForStep` : modèle, tokens, température, délai et outil structuré par étape (fonction pure, `call-options_test.ts`) | tous les formats |
| `free-steps-cap.ts` (rangé dans `_shared/` le 14/11/2026, réexporté par creative-flow) | `freeStepsCapReached` : plafond quotidien des étapes gratuites (angles, questions, suite, accroches, dictée), 30 par jour en gratuit et 150 en payant, sans crédit ; compteur dans `ai_usage_hors_credit` (audit de coût du 20/10/2026, `free-steps-cap_test.ts`) | tous les formats |
| `formats/linkedin.ts` | `runLinkedInTwoStep`, `applyLinkedInCorrectionPass`, `streamLinkedInPhotoVision`, brief fictif | LinkedIn |
| `formats/newsletter.ts` | `runNewsletterTwoStep`, `applyNewsletterCorrectionPass` | la newsletter |
| `formats/stories.ts` | `applyStoriesCorrectionPass`, `finalizeRecycledStories`, lectures en base du brief (`loadStoriesGenerateData` : garde-fou 3 séquences vente en 7 jours, catalogue photos) | les stories, y compris recyclées |
| `formats/reel.ts` | `applyReelQualityPass`, `normalizeHooksResponse`, `enforceReelAudienceAddress`, étape `hooks` (`HOOKS_TOOL`, `buildHooksPrompt`). Durée maximale (12/11/2026) : `REEL_MAX_SECONDS` = 55 s, car le montage JSON2Video s'arrête à 60 s ; `reelSpokenWordCap` (75 mots en visibilité, 130 sinon), coupe dédiée `enforceReelMaxWords` si la relecture ne suffit pas (vise 10 mots sous le plafond, budget par passage via `reelSectionBudgets`, 2 passes au plus : une seule passe globale coupait 184 → 144 mots), trace `reel_trop_long` dans les journaux sinon ; `clampHookDuration` borne la durée annoncée sous chaque accroche. La durée de chaque script est rangée dans `content_quality_events.content_preview.durees.reel_secondes` (`telemetry.ts`) ; le bilan du lundi compte les reels de plus de 55 s (`cron-health/reels-trop-longs.ts`, alerte à partir de 3). Test : `reel_duree_test.ts`. Reel à partir de photos (13/11/2026) : la rédaction reçoit les photos (`reelPhotosOf`, `reelPhotoUserContent`, appel dans `index.ts`) et le brief demande un passage par photo dans l'ordre (`reelPhotoPassagesBlock`, ajouté par `prompts/generate.ts`), passages raccourcis selon le nombre de photos ; champ `photo` par section, `photos_vues` sert de source aux relectures, trace `reel_photos_oubliees` si une photo n'a pas de passage. Test : `reel_photos_test.ts`. Étude Instagram du 26/11/2026 (reels en voix off) : le brief (`_shared/format-briefs/reel.ts`) porte `REEL_PREMIERE_PHRASE` (paradoxe ou aveu, jamais une présentation ; aussi lue par l'étape `hooks`), `REEL_CREUX` (le récit passe par l'obstacle seulement si elle l'a raconté) et `REEL_TRAMES` (les quatre formats de l'étude comme trames que la rédaction choisit selon la matière, sans choix en plus à l'écran ; le portrait à la troisième personne seulement si l'accroche choisie l'ouvre). Deux filets en code : `reelHookIsPresentation` (accroche qui se présente écartée des propositions, ou réécrite par la relecture si la cliente ne l'a pas choisie) et `applyReelCreuxTip` (le conseil générique sous le script devient la question du creux). Test : `reel_recit_test.ts`. Chiffres de ses réponses aux questions comptés comme les siens par la relecture (`reelNumberSources`, 27/11/2026 : ils manquaient et la relecture effaçait « bébé de 2 mois », « surgras à 8 % ») ; test `reel_chiffres_reponses_test.ts` | le reel |
| `formats/post.ts` | `streamDefaultPostSSE`, `correctPostStreamContent`, `POST_TOOL` | le post Instagram / la légende |
| `formats/reel-linkedin.ts` | `withLinkedInVideoWording`, `LINKEDIN_VIDEO_WORDING` | la vidéo LinkedIn (29/11/2026) : quand la demande de reel (étapes `hooks` et `generate`) porte `channel: "linkedin"`, un bloc ajouté à la fin de la consigne interdit « reel », « story », « scroller », « Instagram » ; rien ne change pour un reel Instagram |
| `formats/photo.ts` | `runVisionQuestions`, `runVisionGenerate` | le mode photo, tous formats |
| `formats/recycle.ts` | `buildRecycleSystemPrompt`, `handleRecycleStep` | le recyclage |
| `formats/carousel.ts` | contrôle tu / vous d'un carrousel, réponse 410 du streaming retiré | le recyclage en carrousel, l'ajustement carrousel |
| `postprocess.ts` (questions) | `QUESTIONS_ADDRESS_FIELDS` : les questions d'avant création (`questions`, `follow-up`) sont toujours au tu, quel que soit le réglage tu / vous de la marque (QA du 12/11/2026). L'exemple de réponse n'est pas touché. Test : `questions_tutoiement_test.ts` | tous les formats de creative-flow |
| `user-tip-address.ts` | `tutoieUserTip` : le conseil `personal_tip` (stories, reel) s'adresse à l'utilisatrice, donc toujours au tu, même quand la marque vouvoie son public ; repère aussi l'impératif en « -ez » sans pronom (« Montrez… »), que le détecteur commun ne compte pas (QA du 12/11/2026). Appelé par `postprocess.ts` à l'étape `generate`. Test : `questions_tutoiement_test.ts` | stories, reel |

`index.ts` réexporte tout ce qui était exporté avant : les tests et les
appelants n'ont pas changé d'import. Découpage d'`index.ts` en cours (fiche 3
de `docs/robustesse/gros-fichiers.md`) : `prompts/*` et les autres fichiers
sortis d'`index.ts` n'importent jamais `index.ts`, et ni `formats/*` ni
`shared.ts` ne les importent (`boundaries_test.ts`).


**Aiguillage**
- Par `step` : `angles`, `questions`, `follow-up`, `hooks`, `generate`,
  `adjust`, `recycle`, `dictation`. Une chaîne de `if / else if` dans le
  handler principal. Tout autre `step` renvoie 400.
- Le format vient de `detectFormatFlags(contentType, angle, body)`
  (`format-flags.ts`, une seule détection depuis le lot F3), puis des
  drapeaux `isCarousel`, `isReel`, `isStories`, `isLinkedIn`,
  `isPinterest`, `isNewsletter`, `isCaption` et `isPhotoMode`, détectés
  **par sous-chaîne**. Le front envoie des noms différents pour un même
  format (`linkedin_post` / `post_linkedin`, `instagram_post` /
  `post_instagram`).

**Construction des prompts**
- `buildAnglesPrompt`, `buildQuestionsPrompt`, `buildFollowUpPrompt`,
  `buildHooksPrompt`, `buildGeneratePrompt`, `buildAdjustPrompt`,
  `buildDictationPrompt`, `buildRecycleSystemPrompt`.
- Les briefs par format sont dans `_shared/format-briefs.ts` :
  `carouselBrief`, `reelBrief`, `storiesBrief`, `linkedinBrief`,
  `pinterestBrief`, `newsletterBrief`, `captionBrief`, `photoCaptionBrief`.
  Depuis le découpage du 14/10/2026 : un fichier par format dans
  `_shared/format-briefs/` (`carousel.ts`, `pinterest.ts`, `newsletter.ts`,
  `caption.ts`, `photo-caption.ts`, `position.ts`, `linkedin.ts`, `reel.ts`,
  `stories.ts`, plus `common.ts` pour `annoncedItems`). `format-briefs.ts`
  n'est plus qu'un sommaire qui les réexporte (les imports existants ne
  changent pas). Pour retoucher un brief, modifie SON fichier ;
  `format-briefs/boundaries_test.ts` interdit qu'un brief en importe un
  autre (sauf `common.ts`) ou importe `position.ts`.

**Passes spécifiques à un format** (fichiers `formats/*`, voir ci-dessus)

| Format | Fonctions |
|---|---|
| Reel | `applyReelQualityPass` |
| Stories | `applyStoriesCorrectionPass`, `finalizeStoriesLayout`, `finalizeRecycledStories` |
| LinkedIn | `runLinkedInTwoStep`, `applyLinkedInCorrectionPass`, `streamLinkedInPhotoVision`, `buildFictionalLinkedInQuestions` |
| Newsletter | `runNewsletterTwoStep`, `applyNewsletterCorrectionPass` |
| Post Instagram | `streamDefaultPostSSE`, `correctPostStreamContent` |
| Photo | `runVisionQuestions`, `runVisionGenerate` |
| Carrousel | Le streaming est retiré : `retiredCarouselStreamResponse` renvoie 410 |

**⚠️ Code partagé qui fait des `if` sur le format** : c'est ici que modifier
un format en casse un autre.
- `buildGeneratePrompt` : `positionFormat`, l'exclusion par format de
  `FORMAT_STRUCTURES`, `WRITING_RESOURCES` et `VISUAL_ANALOGIES`, et le
  contexte de lancement pour les stories et les reels.
- `buildQuestionsPrompt` : sa propre détection de format (`ctypeQ`).
- `buildRecycleSystemPrompt` (`formats/recycle.ts`) : un bloc par format recyclé.
- Le handler principal :
  - recherche approfondie (légende, LinkedIn, reel, stories) ;
  - accroches précédentes (stories) ;
  - routage SSE par format ;
  - `maxTokens` et température pour LinkedIn ;
  - la chaîne de post-traitement par format, en fin de handler ;
  - la télémétrie qualité.

**Quota**
- `BILLED_STEPS = generate, adjust, recycle`. `runPipeline` →
  `checkQuota("content")` dans `_shared/request-pipeline.ts`.
- `logUsage("content", "creative_flow")` est appelé à la fin du chemin non
  streamé et dans chaque chemin streamé (LinkedIn, newsletter, post,
  photo, recyclage).
- La recherche approfondie a son propre
  `checkQuota` / `logUsage("deep_research")`.

**Tables**
- Lues directement : `stories_sequences`, `user_photos`.
- Via les modules partagés :
  - `profiles`, `workspace_members`, `brand_profile`, `voice_profile`
    (`user-context`) ;
  - `content_briefs` (`recent-briefs`) ;
  - `series`, `calendar_posts` (`series-context`) ;
  - `content_quality_events` (`previous-hooks`, `content-quality`).

**Appelants front**
- `use-content-generator.ts` : `generate` pour reel, stories,
  instagram_post et post_linkedin, `questions`, et le streaming. Le hook
  fait les appels ; les corps vivent dans `src/features/creer/generator/`
  (`bodies/*.ts`, `questions-request.ts`, `stream-body.ts`).
- `CreerUnifie.tsx` : `hooks`.
- `CreerStepEdit.tsx` : `adjust`.
- `ContentRecycling.tsx` : `recycle`.
- Aucun appelant front trouvé pour `angles`, `follow-up` et `dictation`.
  À vérifier avant toute suppression : un autre appelant que le front
  peut exister.

### `carousel-ai` (`index.ts` ~480 lignes + 11 fichiers sortis d'`index.ts` + 11 modules locaux) : carrousels

**Aiguillage**
- `switch (type)` : `hooks`, `slides`, `express_full`,
  `structure_proposal`, `suggest_topics`, `suggest_angles`,
  `deepening_questions`, `slide_redo` (« Refaire cette slide », chantier AA).
- `assign_templates` (slides fournies par l'utilisatrice) sort **avant** le
  `switch`, sans quota et sans réécriture éditoriale.
- Sous-aiguillage par `carousel_type` : `handleMixCarouselRequest` et
  `handlePhotoCarouselRequest`.

**Modules locaux**
`confirmed-structure`, `continuous-narrative`, `final-photo-match`,
`photo-narrative`, `stock-ambient`, `structure-hedge`,
`thread-local-repair`, `variant-writing`, `writer`, `writing-contract`,
`layout`.

**Fichiers sortis d'`index.ts`** (fiche 2 de `docs/robustesse/gros-fichiers.md`,
découpage en cours : code déplacé à l'identique, `index.ts` réexporte ce qui
était exporté)

| Fichier | Contenu | Modifier ce fichier touche… |
|---|---|---|
| `carousel-ai/shared.ts` (lot 1) | `_deps` (ce que les tests remplacent), budgets de temps (`CORRECTION_ABORT_MS`, `REPAIR_START_LIMIT_MS`, `REVIEW_START_LIMIT_MS`, `writerTimeoutMs`, `reviewAllowed`), choix des modèles, photos et leur contexte pour Claude, chronos et brouillon affiché, relance d'un carrousel trop court, refus photo sans crédit, `normalizeSlideType` et champs du plan, `CarouselRequestContext` / `echoContext` | **tous les parcours** |
| `carousel-ai/tools.ts` (lot 1) | Formats de sortie imposés à l'IA : questions, plan envisagé, carrousel mixte et photo, structure proposée ; rappel « ne refuse pas mes photos » (`PHOTO_MISMATCH_SYSTEM_REMINDER`) | les parcours qui utilisent l'outil modifié |
| `carousel-ai/prompts.ts` (lot 2) | Textes des prompts : système (`buildSystemPrompt`), accroches, slides, sujets, angles, questions d'approfondissement, carrousel express, photo et mixte (avec leurs variantes « actu »), bloc « texte d'abord » (`buildTextFirstBlock`). Aucune lecture en base, aucun appel à Claude | le parcours dont le prompt change (`buildSystemPrompt` : **tous**) |
| `carousel-ai/outline.ts` (lot 2) | « Plan envisagé » : `plannedTitles`, `emitPlannedTitles`, `startPhotoOutline`, `addOutlineUsage` (titres affichés pendant l'attente, jamais réutilisés) | l'affichage d'attente des carrousels texte, photo et mixte |
| `carousel-ai/steps/structure.ts` (lot 3) | Proposition de plan (`structure_proposal`, gratuite) : prompt système écrit en ligne, double appel de secours (`hedgedStructureCall`), bonne longueur, refus photo, une photo par slide, compte rendu en base (`recordStructureProposal`) | la proposition de plan des carrousels texte, photo et mixte |
| `carousel-ai/steps/finalize.ts` (lot 4) | **Zone rouge** : finition commune (`repairCarouselStructure`, `finalizeCarousel`, `enforceCarouselAudienceAddress`) : réparation de structure, juge du fil puis réparation locale ou globale gardée seulement si elle fait mieux (mêmes chiffres, citations, photos, ordre) ; depuis le 26/11/2026 le 2e contrôle (après réparation) reçoit la durée mesurée du 1er + 25 % (`recheckJudgeCapMs`, 45 s au moins, 75 s au plus à 14 slides), et la réparation ne part que si ce temps tient, reçu de génération, couverture, contrôle tu / vous | **tous les carrousels** (texte, photo, mixte, récit continu) |
| `carousel-ai/research-sources.ts` (16/10/2026) | `researchSourceWarnings` : un fait de la recherche web repris dans une slide ou la légende devient une piste de relecture « Fait trouvé sur le web » avec le lien de sa page (liens triés par `_shared/depth-research.ts` : seuls les faits dont la source correspond à une page trouvée sont gardés) | tous les carrousels générés (appelé par `steps/finalize.ts`) |
| `carousel-ai/steps/generate.ts` (lot 5) | `runGenerationAndRespond` : enchaînement commun (rédaction, structure, relecture, schémas plafonnés, redac-gate, fil, `logUsage`) | accroches, slides, express texte, idées de sujets et d'angles, questions texte |
| `carousel-ai/steps/continuous.ts` (lot 5) | `continuousCarouselResponse` : récit continu (prose, juge du fil, association des photos, photos d'ambiance, crédit). Dans `steps/` car le photo ET le mixte l'appellent | carrousels photo et mixte |
| `carousel-ai/steps/questions.ts` (lot 5) | Questions d'approfondissement (gratuites) : variante photo / mixte avec vision, variante texte via `runGenerationAndRespond` | les questions de tous les carrousels |
| `carousel-ai/questions-address.ts` (12/11/2026) | Les questions tutoient toujours l'utilisatrice : consigne `QUESTIONS_ADDRESS_OVERRIDE` ajoutée en dernier au prompt système des questions (les règles de vouvoiement des slides restent au-dessus), détection `questionsVouvoient` (hors citations) et une relance en cas de vouvoiement (variante photo / mixte avec vision) | les questions de tous les carrousels |
| `carousel-ai/modes/text.ts` (lot 5) | Parcours texte : `handleHooksRequest`, `handleSlidesRequest`, `handleSuggestTopicsRequest`, `handleSuggestAnglesRequest` (appels `build…Prompt(reqCtx.body, reqCtx.isLinkedIn)`) | accroches, slides, idées de sujets et d'angles |
| `carousel-ai/modes/mix.ts` (lot 6) | Parcours mixte avec plan validé, ou quand le récit continu ne s'applique pas (`handleMixCarouselRequest`) : vision ou texte, relance si trop court, refus photo, structure, relecture, fusion du plan, indexes photo, redac-gate, fil, schémas ; nettoyage « texte d'abord » (`enforceTextFirstDirectives`) | le carrousel mixte |
| `carousel-ai/modes/slide-redo.ts` (chantier AA, 18/10/2026) | « Refaire cette slide » (`handleSlideRedoRequest`, type `slide_redo`) : le rédacteur du carrousel réécrit UNE slide selon la consigne libre, avec le texte des autres slides ; garde-fous en code (aucun chiffre, témoignage ni vécu absent du carrousel, du brief et de la consigne : une relance puis refus) ; « mise en page seule » = texte recopié mot pour mot ; schéma demandé et dessin par `layout.ts` (`redoSlideSchema`, `redesignSlide` → `carousel-visual` avec `render_only` et un jeton interne `_shared/internal-grant.ts`) ; **un seul** `logUsage("content", "slide_redo")`, après le dessin. Slide verrouillée refusée, photo jamais changée | « Refaire cette slide » seulement |
| `carousel-ai/photo-pair.ts` (QA du 12/11/2026) | Paire avant / après indiquée par la personne : `detectBeforeAfterPair` reconnaît `AVANT — …` / `APRÈS — …` au début du contexte d'une photo (écrit par l'étape « Que montre chaque photo ? » de /creer, `src/features/creer/photo-context-step.ts`) ; exactement un de chaque, sinon rien. `beforeAfterPairRule` (ajoutée par `buildPhotoContextRecap` de `shared.ts`, donc plan, récit continu, photo, mixte, brief) : deux slides photo qui se suivent, l'avant puis l'après, chacune une fois. `beforeAfterMatchRule` : même consigne pour `final-photo-match.ts`. Sans marqueur : textes inchangés. Test : `photo-pair_test.ts` | les parcours photo et mixte, seulement quand une paire est marquée |
| `carousel-ai/photo-narrative.ts` (« Tes photos en fond », test LinkedIn du 12/11/2026) | Hors contrat de récit commun : plafond de 30 mots par slide (`PHOTO_OVERLAY_LENGTH` dans `photoWritingPrompt`, `PHOTO_OVERLAY_RECIT_LENGTH` dans le récit continu ; au-delà de 40 mots, une réécriture), et un seul narrateur « je » ou « nous » (`photoNarratorRule` : celui de la fiche de marque, `brandGuardText`, s'il est net, sinon celui de la 1re slide ; `photoNarratorCheck` mesure hors citations). Récit continu : UNE réécriture commune, gardée si elle fait mieux sans rien aggraver ; plan validé : défauts ajoutés à `repairCarouselStructure` (`photoOverlayIssues`, `photoNarratorIssues`, formulés sans « est trop longue » pour ne pas découper). Tous canaux, jamais le mixte ni les photos brutes. Test : `photo-narrative_test.ts` | le carrousel photo |
| `carousel-ai/narrative-thread.ts` (fil lu à voix haute, carrousel « fatigue synthétique » du 14/11/2026) | Récit continu photo et mixte seulement : consigne `RECIT_FIL_A_VOIX_HAUTE` (chaque paragraphe s'accroche au précédent par un mot de liaison de l'oral ou une reprise, jamais le même deux fois de suite ni la même amorce d'opinion ; la personne d'abord ; concret avant abstrait ; couverture comprise seule) ; actu via `narrativeNewsWriting` (consigne d'actu commune sans le sondage « un oui ou non », plus `RECIT_ACTU_SUR_SLIDE` : fait dit simplement, source courte, pas de revue de presse). Mesure sans IA `narrativeThreadDefects` (amorce répétée, même liaison deux fois de suite, fin « oui ou non ? ») ajoutée à la réécriture unique de `continuous-narrative.ts`, gardée si elle fait mieux sans rien aggraver. Depuis le 26/11/2026 (étude Instagram), le récit continu relit aussi les phrases du fil du carrousel texte, depuis une source unique dans `writing-contract.ts` (`RECIT_CONTINU_FIL` = `FIL_TEST_ENVOI`, `FIL_RAISON_DE_GLISSER`, `FIL_NE_PAS_DECROCHER`, `CAROUSEL_FACTS` ; légende : `CAROUSEL_CAPTION_WRITING`), et la même réécriture unique reçoit trois mesures de légende (`narrativeCaptionDefects` : légende qui recopie les slides, durée d'exemple non annoncée, question de `caption.cta` qui se répond par oui ou non ; reçu `thread_rewrite.caption_before` / `caption_after`). Aucun appel en plus quand rien n'est mesuré. Relecture du 26/11 au soir : `RECIT_RYTHME` (un paragraphe du milieu en une phrase de 14 mots au plus, slide 2 en 30 mots ; pas pour les familles liste, comparatif, FAQ, série photo), mesures `liaisonTic` (plus d'un paragraphe sur deux ouvert par un mot de liaison), `flatRhythm`, `heavySecond` dans `narrativeThreadDefects`, et `closingAside` retire une ligne d'humour qui raconte un vécu (« j'ai… », « on a… »). Le mixte hors LinkedIn reçoit le repère de longueur du carrousel texte (`MIX_RECIT_LENGTH` dans `variant-writing.ts` : 20 à 45 mots, 50 au plus). Test : `narrative-thread_test.ts` | le carrousel photo et mixte |
| `carousel-ai/modes/photo.ts` (lot 6) | Parcours photo avec plan validé, ou quand le récit continu ne s'applique pas (`handlePhotoCarouselRequest`, `emptySlidesText`) : vision, relance si trop court, refus photo, structure, relecture, fusion du plan, indexes photo, redac-gate, gabarits posés sur le texte final, fil, « photos brutes » | le carrousel photo |

`carousel-ai/boundaries_test.ts` garde ce rangement : aucun fichier n'importe
`index.ts` ; `shared.ts` et `tools.ts` n'importent ni `modes/` ni `steps/` ; un
fichier de `modes/` n'importe pas un autre mode ; chaque fichier sorti
d'`index.ts` est cité ici.

**Écriture d'un côté, mise en forme de l'autre (lot 8, 14/10/2026)**
- `carousel-ai` écrit : texte, structure du récit (`slide_type`,
  `photo_index`), légende.
- Les choix de design qu'il fait encore avant de répondre passent tous par
  `carousel-ai/layout.ts` :
  - schémas proposés après l'écriture (`placeTextSchemas`, `placeMixSchemas`) ;
  - plafond des schémas (`capVisualSchemas`) ;
  - disposition du mixte et gabarits photo écrits par la rédaction, ignorés
    (`withoutMixWriterLayout`, `withoutPhotoWriterLayout`) ;
  - styles d'overlay (`normalizeOverlayStyles`) ;
  - gabarits photo et leur revérification (`assignPhotoTemplates`,
    `revalidatePhotoLayoutContent`, `assignTemplatesToProvidedSlides`) ;
  - « Refaire cette slide » (chantier AA) : schéma demandé par l'utilisatrice
    (`redoSlideSchema` → `planRequestedSchema`) et dessin de la slide par
    carousel-visual (`redesignSlide`) ;
  - récit continu photo / mixte (lot 8b) : gabarit, style et position du texte
    sur photo (`narrativePhotoLayout`), disposition du mixte
    (`narrativeMixLayout`) et mot mis en valeur sur la couverture
    (`narrativeCoverAccent`, `cover_accent`). `continuous-narrative.ts` écrit
    les passages et leur structure, puis appelle ces fonctions passage par
    passage.
- Code déplacé à l'identique, appelé aux mêmes endroits et dans le même ordre
  (les gabarits photo passent avant la réparation du fil, puis sont
  revérifiés).
- Modifier une de ces étapes : modifie `layout.ts` (ou le module `_shared`
  qu'il appelle), pas `index.ts`. Le contrat du handler montre ce qui change.
- Le mot de couverture est toujours PROPOSÉ par l'IA dans l'appel d'écriture
  du récit continu (même prompt, socle règle 7) ; sa validation et sa pose
  sur la slide 1 sont dans `layout.ts`. Sortie identique (lot 8b, 14/10/2026).

**Quota**
- Catégorie `carousel` pour `slides` et `express_full`, y compris photo et
  mixte. C'est un plafond **dur**.
- Catégorie `content` pour `hooks` et `slide_redo` (1 crédit, action
  `slide_redo` dans `ai_usage`, carousel-visual ne débite pas une 2e fois) ;
  catégorie `suggestion` pour
  `suggest_*`, `deepening_questions` et `structure_proposal`.
- Contrôle d'accès `quality_max` en plus.

**Documentation existante** : `docs/carousel-editorial-review.md`,
`docs/carousel-subject-first.md`, `docs/carrousels-photo-recit.md`.

### `carousel-visual` (~2 800 lignes) : mise en forme visuelle des carrousels

- Branche sur `carousel_type` (photo / mixte / texte). Rendu par lots, mode
  `single`, rattrapage des slides manquantes, passe de contraste. Le rendu par
  le modèle (lots, rattrapage, `parseSlidesJson`) vit dans
  `carousel-visual/model-render.ts` (sorti d'`index.ts` à l'identique, 18/10/2026).
- « Refaire cette slide » (`carousel-visual/slide-redo.ts`, chantier AA) :
  `render_only` = la seule slide renvoyée, tout le carrousel reste fourni pour
  la charte et la grille ; `design_note` = consigne de mise en page (texte et
  mixte : rendu du modèle d'un lot d'une slide, avec la consigne ; photo :
  ajoutée à la direction artistique). Essais réels du 18/10/2026 : PR #1766,
  #1768, #1769. Avec le jeton interne de carousel-ai, pas de `logUsage` ici.
- Quota : `content`, ou `quality_max` si demandé.
  - Illustration de couverture : `photo_retouch`.
- Snapshot des prompts : `carousel-visual/prompts_snapshot_test.ts`.

### `carousel-slide-image` : image d'une slide

- Higgsfield ou OpenAI. Bloqué en plan gratuit.
- Quota `photo_retouch` (plafond dur). `logUsage` seulement après une image
  réussie.

### Autres générateurs

| Fonction | Aiguillage | Quota | Tests |
|---|---|---|---|
| `generate-content` (~650 l.) | `type` : `bio-audit`, `bio-generator`, `caption`, `calendar-quick`, `express-draft`, `weekly-suggestions`, `playground`, `edito-*`, `instagram-nom`, `launch-ideas`, `rhythm-adapt`… | `audit` (bio-audit) sinon `content` | `contract_test.ts` |
| `linkedin-ai` (~600 l. + `socle-linkedin.ts`) | `action` : `crosspost`, `caption-for-carousel`, `improve-post`, `adapt-instagram`, actions profil (`title`, `summary`…) | `categoryMap` : `content` / `adaptation` / `bio_profile` | `socle-linkedin_test.ts` + tests front `crosspost-*`, `linkedin-*` |
| `pinterest-ai` (~150 l.) | `name`, `bio`, `board-description`, `pin`, `keywords` | `content` | `contract_test.ts` |
| `pinterest-visual` | `pin_type` (infographie, checklist, mini_tuto, avant_apres, schema_visuel) | `content` | `index_test.ts` |
| `pinterest-photo-brief` | `pin_type` (photo_product, photo_lifestyle, photo_flat_lay) | `content` | `index_test.ts` |
| `pinterest-inspiration` | mode unique | `content` | via mock front |
| `ai-text-action` (menu sur sélection) | action de réécriture | `adaptation` | `index_test.ts` |
| `newsjacking-ai` / `-angles` / `-from-url` | recherche web / angles ; une actu n'est renvoyée que si son lien est une page trouvée par la recherche (`newsjacking-ai/sources.ts`, 18/10/2026) ; recherche sans actu non débitée | `deep_research` / `content` | `newsjacking-ai/index_test.ts`, `newsjacking-ai/sources_test.ts` |
| `storytelling-ai` | `improve`, `generate-story`, `generate-pitch`, `generate-recap` | `content` | `contract_test.ts` |
| `inspire-ai` | capture d'écran → format conseillé | `content` | `contract_test.ts` |
| `reel-render` | `archive`, `submit`, `status` (json2video, pas d'IA) | sans quota | `recipe_test`, `archive-url_test`, `reel_reference_test` |

---

## 4. Rayon d'impact des modules partagés

Ce tableau répond à la question : *si je touche ce fichier de
`supabase/functions/_shared/`, quels générateurs peuvent changer ?* Il compte
les imports **transitifs** : un module importé par un module partagé compte
aussi pour ses importeurs.

Régénérer : `node scripts/carte-impact.mjs` (tous les modules), ou
`node scripts/carte-impact.mjs redac-gate format-briefs` (quelques modules).

**Sous-dossiers (14/10/2026).** Quand un module est découpé en dossier
(`_shared/redac-gate/numbers.ts`), `carte-impact.mjs` le nomme d'après son
chemin (`redac-gate/numbers`). Le rapport d'impact de la CI
(`scripts/impact-creation.mjs`, `zoneOf`) lit la zone sur le **premier
segment** du nom : `redac-gate/numbers` est en zone orange comme
`redac-gate`, `format-briefs/reel` en zone verte comme `format-briefs`.

### 🔴 Zone rouge : touche presque tout

Ne pas modifier pour corriger un seul format. Ajouter plutôt un paramètre ou
une fonction dédiée, ou faire la correction dans le module du format.

| Module | Nombre de fonctions | Contenu |
|---|---|---|
| `cors` | 112 | En-têtes HTTP |
| `plan-limiter` | 74 | **Quota** (`checkQuota`, `logUsage`, `PLAN_LIMITS`) ; miroir front `src/lib/plan-limits.ts` |
| `rate-limiter` | 72 | Limite de débit |
| `anthropic` | 62 | Appels Claude, choix du modèle, timeouts |
| `workspace-guard` | 57 | Isolation par espace |
| `socle` | 37 | Les 7 règles d'écriture communes |
| `angle-families` | 37 | Familles d'angles |
| `input-validators` | 36 | Validation des entrées |
| `user-context` | 35 | Branding, voix, profil injectés dans les prompts |
| `audience-address` | 35 | Tu / vous |
| `parse-ai-json` | 31 | Lecture du JSON renvoyé par l'IA |
| `copywriting-prompts` | 21 | Consignes de rédaction (aussi audits, coaching, site…). `carousel-ai` n'en fait plus partie depuis le découpage de son `index.ts` (fiche 2, lot 2) : il importait `EDITORIAL_ANGLES_REFERENCE` sans jamais s'en servir |
| `base-prompts` | 19 | Consignes de base (aussi coaching, branding, site…) |

### 🟠 Zone orange : la chaîne de relecture des textes

Ces modules relisent et corrigent les textes générés. Ils sont importés
ensemble : modifier l'un change tous les formats texte, **y compris des
fonctions qui ne s'appellent pas « carousel »**.

| Module | Fonctions touchées |
|---|---|
| `carousel-editorial-review` | ai-text-action, carousel-ai, carousel-visual, creative-flow, engagement-insight, generate-content, linkedin-ai |
| `redac-gate`, `correction-pass`, `carousel-model` | ai-text-action, carousel-ai, creative-flow, engagement-insight, generate-content, linkedin-ai (sans les 3 fonctions Pinterest depuis le 14/10/2026 : `audience-address-pass` n'importe plus que `correction-pass/options.ts`) |
| `text-structure-guard` | les mêmes + pinterest-ai, pinterest-photo-brief, pinterest-visual |
| `content-clarity` | les mêmes + inspire-ai |
| `audience-address-pass` | carousel-ai, creative-flow, generate-content, linkedin-ai, pinterest-* |

> Découpage de `correction-pass.ts` (fiche 9 de
> `docs/robustesse/gros-fichiers.md`) : les prompts de relecture sont dans
> `_shared/correction-pass/prompts.ts`, les réglages dans `options.ts`,
> l'extraction et la réinjection des textes dans `fields.ts`, le repérage des
> carrousels à relire dans `polish-scan.ts`, les relectures (texte, carrousel,
> stories, reel) dans `passes.ts`, les passes factuelles dans
> `factual-passes.ts` (14/10/2026). `correction-pass.ts` n'est plus qu'un
> sommaire : pour retoucher une relecture, modifie le fichier de sa mission. Un sous-dossier garde la
> zone et le rang (écriture) de son module d'origine.
>
> Découpage de `redac-gate.ts` (fiche 7, terminé le 14/10/2026) : chaque
> famille vit dans `_shared/redac-gate/` : outils de texte (`text-utils.ts`),
> retournements (`reversals.ts`), chiffres inventés (`numbers.ts`), durées
> (`durations.ts`), redites (`echoes.ts`), élisions et mesures « slop »
> (`slop-signals.ts`), types et scores (`scoring.ts`), chiffres de la recherche
> (`research-numbers.ts`), témoignages inventés (`testimony.ts`), analyse du
> carrousel (`carousel-analysis.ts`), texte des consignes de re-passe
> (`fix-instructions.ts`), gate carrousel (`carousel-gate.ts`) et gate texte
> (`text-gate.ts`). `redac-gate.ts` n'est plus qu'un sommaire de réexports :
> pour retoucher une mesure ou un gate, modifie le fichier de sa mission.

> ⚠️ **Piège principal** : `redac-gate.ts` et `correction-pass.ts` importent
> `carousel-editorial-review.ts` et `carousel-model.ts`. Une retouche
> « pour les carrousels » dans ces fichiers change donc aussi :
> - les posts LinkedIn,
> - les épingles Pinterest,
> - le menu IA sur sélection de texte (`ai-text-action`),
> - `engagement-insight`.
>
> De même, `reel-postprocess.ts` importe `redac-gate.ts`.

### 🟢 Zone verte : propre à un format (ou presque)

| Module | Fonctions touchées |
|---|---|
| `format-briefs` et `format-briefs/*` (briefs reel, stories, LinkedIn, newsletter, Pinterest, légende, prise de position) | creative-flow |
| `story-formatting`, `linkedin-hook`, `multi-subject`, `vision-prompts`, `strip-markdown` | creative-flow |
| `lived-material` (26/11/2026) + `redac-gate/material-match` | carousel-ai, creative-flow (post, reel, stories Instagram). Matière vécue retrouvée : sans cas donné pour le contenu, le code (aucun appel à l'IA) cherche dans les anciennes réponses (`content_briefs.answers`), les phrases de clientes, les témoignages des offres et l'histoire (sauf pré-remplie par l'IA) les passages qui partagent au moins 3 mots de sens avec le sujet (dont 2 dans le passage), ou dont le brief portait le même sujet ; 2 au plus, posés dans `body.lived_material` par le serveur. Rien de retenu = prompts et contrôles inchangés. Les contrôles de vécu et de témoignage n'acceptent alors que ce qui s'y retrouve (`RETRIEVED_MATERIAL_MARK`). Test : `_shared/lived-material_test.ts`. |
| `carousel-length`, `carousel-plan-format`, `content-quality`, `previous-hooks`, `recent-briefs`, `depth-research` | carousel-ai, creative-flow (⚠️ deux fonctions : le carrousel ET les autres formats) |
| `carousel-cover`, `carousel-thread`, `carousel-progression`, `carousel-draft-stream`, `recent-passages`, `schema-limit`, `photo-slide-structure`, `photo-template-assign` | carousel-ai |
| `carousel-design-plan`, `format-render`, `mix-*`, `photo-overlay-templates`, `photo-editorial`, `schema-formatting`, `image-utils` | carousel-ai, carousel-visual |
| `photo-art-direction`, `photo-formatting`, `photo-visual-guards`, `verbatim-guard`, `invented-text-guard`, `carousel-sense-design`, `schema-telemetry` | carousel-visual |
| `pinterest-pin-guards`, `pinterest-two-step` | pinterest-visual, pinterest-photo-brief |
| `contrast-guard`, `font-size-guard` | carousel-visual, pinterest-visual, pinterest-photo-brief (+ carousel-ai pour contrast-guard) |

---

## 5. Tests par format

Commandes : `npm test` (front, Vitest) ; `npm run test:edges` (serveur,
Deno) ; `npm run visite` (Playwright sur l'app réelle, `e2e-visite/`).

### Ce qui fige le texte des prompts (snapshots)

Un snapshot garde une copie exacte du prompt envoyé à Claude. Si une
modification change ce texte, le test échoue et montre la différence.
**Dérive voulue** : régénère avec `-- --update` (commande en tête de chaque
fichier), puis relis le diff du `.snap` comme une relecture de prompt.
**Le diff touche un format que tu ne voulais pas modifier** : c'est une
régression, corrige le code et pas le snapshot.

| Fichier | Ce qu'il fige |
|---|---|
| `creative-flow/prompts_snapshot_test.ts` | angles ; questions (Instagram, LinkedIn, newsletter) ; follow-up ; hooks ; dictation (LinkedIn) ; adjust (carrousel) ; generate : carrousel, newsletter, LinkedIn, reel, stories avec vente |
| `creative-flow/handler_contract_test.ts` (lot 3) | le câblage du handler pour 17 parcours (questions, hooks, generate par format, adjust, recyclage, photo, streaming SSE, carrousel retiré) : tous les appels à Claude, la réponse au front, les crédits. Références générées sur le code d'avant le découpage. |
| `creative-flow/handler_contract_more_test.ts` (14/10/2026, avant découpage de `index.ts`) | le handler avec une marque remplie (profil, fiche de marque, voix, offres : `COMMON_PREFIX`, `QUESTIONS_PREFIX`, vocabulaire métier, bloc voix) ; calendrier avec lancement, objectif (4 clés + valeur libre), éléments personnels, actualité, variation, série ; angles, dictée, étape inconnue, corps invalide, Claude en 529, JSON illisible (502 sans crédit), recherche web (crédits `deep_research` puis `content`), stories en mode photo, reel sans face cam, LinkedIn « exemple fictif » ; détection du format pour 14 valeurs de `contentType` |
| `creative-flow/prompts_snapshot_formats_test.ts` (lot 2) | generate : post Instagram, Pinterest texte, légende photo, stories sans vente, newsletter avec angle ; questions : Pinterest, reel, stories, post Instagram ; recyclage (5 formats) ; mode photo : questions et brief + outil pour 6 formats, série avant / après |
| `carousel-ai/handler_contract_test.ts` (lot 8) | le câblage du handler pour 9 parcours (texte Instagram et LinkedIn, slides, accroches, mixte validé, mixte texte d'abord, photo validée, photos brutes, « Mes slides ») : tous les appels à Claude (rédaction, relectures, juges, schémas, gabarits), le carrousel renvoyé au front, les crédits. Références générées avant le déplacement vers `layout.ts`. Complété au lot 8b (18 parcours) puis avant le découpage d'`index.ts` (fiche 2, lot 0 : 24 cas, dont accroches LinkedIn, actu + lancement, structure mixte avec actu, une photo par slide, type inconnu). |
| `carousel-ai/prompts_snapshot_test.ts` (lot 2) | rédaction des carrousels : système (Instagram, LinkedIn, cas personnel, ressenti sur une actu) ; consignes texte / photo / mixte × Instagram / LinkedIn ; accroche et angle choisis ; actualité avec et sans ressenti ; guides de structure par type |
| `carousel-visual/prompts_snapshot_test.ts` | mise en forme visuelle des carrousels |
| `generate-content/contract_test.ts` (lot 2) | 14 `type` appelés par le front (bio-audit, bio-generator, caption, calendar-quick, express-draft, weekly-suggestions…) |
| `pinterest-ai/contract_test.ts` (lot 2) | les 5 actions (name, bio, board-description, pin, keywords) |
| `storytelling-ai/contract_test.ts` (lot 2) | les 4 types (improve, generate-story, generate-pitch, generate-recap) |
| `inspire-ai/contract_test.ts` (lot 2) | texte collé et capture d'écran |
| `_shared/format-briefs_snapshot_test.ts` (14/10/2026, avant découpage) | chaque brief de `format-briefs.ts`, branche par branche, sans passer par creative-flow : reel (objectifs, face cam non, hook partiel, inspiration, angle imposé, numérotation, récap, éléments perso), stories (5 min, 5 gammes de vente, photos, tu / vous, garde-fou, récap), chaque gabarit LinkedIn, Pinterest, newsletter, légende photo, post Instagram par objectif, prise de position (3 formats × actu × vécu) ; plus la liste exacte des exports |
| `ai-text-action/contract_test.ts` (lot 9) | menu IA sur sélection : quota (refus → 429 sans appel IA ; succès → un seul débit « adaptation » après l'IA ; échec IA → aucun débit), connexion (sans jeton ou jeton refusé → 401), espace (`workspace_id` d'autrui → 403 avant le quota ; espace partagé → branding, quota et débit sur cet espace) |
| `_shared/correction-pass-prompts_snapshot_test.ts` (14/10/2026, avant découpage) | les 6 prompts de relecture par format, le prompt « fidélité aux sources » (avec et sans source), les 3 prompts des passes factuelles ; plus la liste exacte des 23 exports de `correction-pass.ts` |
| `_shared/correction-pass-calls_snapshot_test.ts` (14/10/2026, avant découpage) | la requête envoyée à Claude et le résultat de chaque relecture (texte, carrousel balisé, stories, reel, 3 passes factuelles), Claude simulé ; les replis sur l'original (réponse courte, sans marqueur, hors bornes, erreur) |
| `_shared/redac-gate-*` (14/10/2026, avant découpage de `redac-gate.ts`) | `-exports_test.ts` : les 43 exports et 8 types ; `-fix-instructions_snapshot_test.ts` : texte exact des consignes de re-passe (texte, et carrousel capté dans la requête, chute de légende comprise) ; `-safety-nets_test.ts` : retraits en code de `runRedacGate` (schéma, `big_number`, `points`, CTA dupliqué), garde des sources de recherche, `protectOrderPrefixes` ; `-golden_snapshot_test.ts` : `runTextRedacGate` et `runRedacGate` de bout en bout avec un correcteur simulé |
| `_shared/carousel-editorial-snapshot_test.ts`, `socle_test.ts` | la relecture des carrousels et les règles communes |

Les fichiers `contract_test.ts` font passer une vraie requête dans le
handler déployé (Supabase et Claude simulés, voir
`_shared/test-edge-harness.ts`). Ils vérifient aussi :
- la forme de la réponse renvoyée au front ;
- le quota : un seul `logUsage` dans la bonne catégorie, et **aucun** si
  l'appel IA échoue.

Les fonctions qui importent le `serve()` de std/http (generate-content,
pinterest-ai, storytelling-ai) passent par `captureStdServeHandler`, qui
intercepte ce démarrage sans modifier le code de production.

### Tests par format

| Format | Serveur (Deno) | Front (`src/test/`) | Bout en bout |
|---|---|---|---|
| Carrousel | `carousel-ai/*_test.ts` (dont `index_test.ts`, ~2 000 l., et `prompts_snapshot_test.ts`), `_shared/carousel-*_test.ts`, `redac-gate-carousel-vecu_test.ts`, `carousel-visual/index_test.ts`, `carousel-slide-image/prompt_test.ts` | ~50 `carousel-*.test.ts(x)` (dont `carousel-editor-*`, lot E2), `use-carousel-*`, `use-generate-visuals`, `use-user-slides-generate`, `export-carousel-pptx-*`, `export-hybrid-*` (export hybride : placement du texte, zones photo, ordre des calques, liste des exports), `pptx-*`, `pure-photo-*` | `e2e/pptx-mixed-text.spec.ts`, `e2e/pptx-hybrid-photo-occultee.spec.ts` (XML des slides comparable à une référence locale : `PPTX_REF=save` / `check`, voir `e2e/pptx-reference.ts`), `e2e-visite/carousel-*-live.spec.ts` |
| Reel | `creative-flow/index_test.ts` (`applyReelQualityPass`), `_shared/reel-*_test.ts`, `reel-render/*_test.ts` | `reel-*.test.ts(x)` | `e2e-visite/reel-angles-live` |
| Stories | `creative-flow/index_test.ts`, `stories_secondary_test.ts`, `_shared/story-*_test.ts` | `story-*`, `multi-subject-stories` | `e2e-visite/stories-visuelles` |
| Post Instagram | `creative-flow/index_test.ts` (`correctPostStreamContent`), `prompts_snapshot_formats_test.ts` | `r1-*`, `publish-guards` | — |
| LinkedIn | `creative-flow/index_test.ts` (`runLinkedInTwoStep`), `linkedin-ai/socle-linkedin_test.ts` | `linkedin-*`, `use-linkedin-carousel-caption` | — |
| Newsletter | `creative-flow/index_test.ts` | `newsletter-word-count` | `e2e-visite/newsletter-live` |
| Pinterest | `pinterest-ai/contract_test.ts`, `pinterest-visual/index_test.ts`, `pinterest-photo-brief/index_test.ts`, `_shared/pinterest-*_test.ts`, `prompts_snapshot_formats_test.ts` (texte) | `pinterest-persistence`, `export-pinterest-editable-pptx` | `e2e-visite/pinterest-visual-feedback` |
| Recyclage | `stories_secondary_test.ts`, `prompts_snapshot_formats_test.ts` | — | `e2e-visite/recycle-live`, `verif-recycler-decoche` |
| Bio Instagram, brouillons rapides | `generate-content/contract_test.ts` | — | — |
| Storytelling, inspiration | `storytelling-ai/contract_test.ts`, `inspire-ai/contract_test.ts` | — | — |
| Crosspost | — | `crosspost-{flow,preview,services,continuity}` | — |
| Menu IA sur sélection de texte | `ai-text-action/index_test.ts` (re-passe de dérive), `ai-text-action/contract_test.ts` | `selection-menu` (appel via `invokeWithTimeout`, « Copier », erreur, mode démo) | — |
| Parcours /creer | — | `creation-*`, `creer-*`, `use-do-generate`, `use-format-next`, `generation-lifecycle`, `hook-selection-step`, `content-preview-*`, `draft-conflict-save` | `e2e/premier-contenu-reprise.authed.spec.ts`, `e2e-visite/fonctionnel-t1`, `quota-etape4`, `creer-429`, `contenus-figes*` |
| Calendrier ↔ générateur | — | `calendar-creer-contract` (clés du navigate state), `idea-to-calendar`, `r3-calendar-persistence`, `use-calendar-save`, `build-calendar-content`, `calendar-caption` | `e2e-visite/calendrier-*` |

### Trous restants

Comblés au lot 2 :
- les formats `creative-flow` non figés ;
- le recyclage et le mode photo ;
- les prompts de rédaction des carrousels ;
- generate-content, pinterest-ai, storytelling-ai et inspire-ai ;
- le contrat calendrier → /creer (`src/test/calendar-creer-contract.test.ts`).

Comblés au lot 9 (14/10/2026) :
- `ai-text-action` : quota, connexion et espace (`contract_test.ts`) ;
- `SelectionMenu` et `SelectionMenuProvider` (`src/test/selection-menu.test.tsx`).

Restent sans snapshot :
1. ~~**Les prompts des passes de correction**~~ : comblé le 14/10/2026 par
   `_shared/correction-pass-prompts_snapshot_test.ts` (texte des prompts) et
   `correction-pass-calls_snapshot_test.ts` (requêtes envoyées, dont le
   prompt du carrousel balisé, non exporté).
2. **`linkedin-ai`** (crosspost, caption-for-carousel, improve-post), en
   dehors de `socle-linkedin_test.ts`.
3. ~~**`carousel-ai` de bout en bout**~~ : comblé au lot 8 par
   `carousel-ai/handler_contract_test.ts` (prompt assemblé par le handler,
   blocs identité, clarté et structure confirmée compris), complété au lot 8b :
   `structure_proposal` (texte et photo), `suggest_topics`, `suggest_angles`,
   `deepening_questions` (texte, photo, mixte) et le récit continu photo /
   mixte en scénario automatique. Les 18 parcours de `carousel-ai` sont figés
   (24 cas depuis le lot 0 de la fiche 2, avant le découpage d'`index.ts`).
   Limite : le juge du fil y répond une forme invalide, sa réparation n'est
   pas jouée (comportement testé dans `index_test.ts`).
4. **Le prompt de `ai-text-action`** : son câblage est testé, pas le texte
   envoyé à Claude.

### Éditeur visuel du carrousel : comportement figé (lot E2, 14/10/2026)

Avant le découpage de `CarouselEditor.tsx` (lot E3), six fichiers de tests
figent ce que fait l'éditeur aujourd'hui. Ils ne modifient pas l'éditeur ;
après le découpage, ils doivent tous passer sans être retouchés.

| Fichier (`src/test/`) | Ce qui est protégé |
|---|---|
| `carousel-editor-resize-snap.test.tsx` | Poignées (droite, gauche, bas, coin ; largeur mini 60 px ; le coin agrandit aussi le texte), magnétisme (centre de la slide, bords des autres blocs, 8 px de portée, ⌘/Ctrl pour placer librement), repères roses, slide verrouillée |
| `carousel-editor-advanced-styles.test.tsx` | Rotation (remplace l'angle, garde une transformation existante, réglages rapprochés annulés en une fois), filtres photo (luminosité, contraste, saturation, noir et blanc, photo d'origine), ombre portée, ombre du texte, polices Google (lien ajouté une seule fois, report sur toutes les slides) |
| `carousel-editor-photo-drop.test.tsx` | Photo glissée depuis l'ordinateur : cadre sous le pointeur, sinon cadre vide, sinon première photo ; cadre éclairé au survol ; fichier non image, format refusé, slide verrouillée, ajout impossible ; annulation |
| `carousel-editor-heavy-undo.test.tsx` | Annuler / Rétablir à l'identique après une mise en page, un thème, « Appliquer à toutes les slides », « Police et couleur sur toutes les slides », un collage sur une autre slide |
| `carousel-editor-roundtrip.test.tsx` | Aller-retour `readCarouselDocument` → retouches → `documentOutput` → `mergeEditorRaw` → relecture identique ; branchement comme `CreerUnifie.tsx` : une seule émission par retouche, reçu de sauvegarde gardé, pas de relecture sur un écho, réouverture identique, régénération relue une fois |
| `carousel-editor-export-fidelity.test.tsx` | Après chaque retouche (texte, style, déplacement, taille, rotation, ombre, filtre, fond, police, verrou, ordre, masquage, duplication, photo, mise en page, thème, report), sur le vrai HTML du serveur : `data-pptx-editable`, `data-pptx-photo`, `data-pptx-shape` et `data-slide-text` restent sur les mêmes éléments |
| `carousel-editor-typing.test.tsx` (chantier T) | Texte tapé dans la slide : enregistré par mot ou pause sans cliquer ailleurs, encadré « Enregistrement en cours… » pendant la frappe, envoi avant de quitter la page, une étape d'Annuler, titre vidé remis, curseur au point cliqué |
| `carousel-editor-wiring.test.tsx` (lot E3-0) | Branchement des commandes que les autres tests ne passent pas par l'écran : encadré « Contrôle qualité » (bilan, Revérifier, Appliquer la correction, Voir cet élément), sélection multiple (aligner, centrer, grouper, dégrouper), flèches et Suppr dans l'aperçu, boutons des slides (monter, descendre, supprimer, verrouiller), calques masqués / retirés / remis, fond de la slide, texte sur la photo, intensité du voile, aperçu Instagram |

---

## 6. Garde-fous automatiques (lots 4 et 5)

| Garde-fou | Où | Bloque la CI ? | Ce qu'il empêche |
|---|---|---|---|
| Frontières entre formats | `supabase/functions/creative-flow/boundaries_test.ts` | oui (`npm run test:edges`) | un format qui importe le fichier d'un autre format ; une dépendance circulaire vers `index.ts` ; un fichier de `formats/` absent de cette carte |
| Frontières dans carousel-ai (fiche 2) | `supabase/functions/carousel-ai/boundaries_test.ts` | oui (`npm run test:edges`) | une dépendance circulaire vers `index.ts` ; `shared.ts` ou `tools.ts` qui importe un parcours ; un mode qui en importe un autre ; un fichier sorti d'`index.ts` absent de cette carte |
| Frontière design / écriture du carrousel (lot 8) | `supabase/functions/_shared/carousel-design-boundaries_test.ts` | oui (`npm run test:edges`) | un module de design qui importe un module d'écriture ; un module neutre qui fait passer de l'un à l'autre ; un nouveau chemin caché de `carousel-visual` vers l'écriture ; un fichier de `carousel-ai` autre que `layout.ts` qui importe le design ; un module partagé du carrousel non rangé |
| Frontière texte / design (lot 9) | `supabase/functions/_shared/design-text-boundaries_test.ts` | oui (`npm run test:edges`) | qu'une fonction de design (`carousel-visual`, `pinterest-visual`, `carousel-slide-image`, `visual-studio`) importe, directement ou par ricochet, la chaîne d'écriture des textes (`redac-gate`, `correction-pass`, `carousel-model`, `format-briefs`, `copywriting-prompts`) |
| Snapshots et contrats par format | voir section 5 | oui | qu'un prompt, un appel à Claude ou une réponse change sans qu'on le voie |
| Contrat calendrier → /creer | `src/test/calendar-creer-contract.test.ts` | oui (`npm test`) | une clé du navigate state renommée d'un seul côté |
| Rapport d'impact | `scripts/impact-creation.mjs`, étape « Impact sur la création de contenu » de la CI | non (informatif) | qu'une retouche « pour un format » en touche d'autres sans qu'on le sache : il liste les formats concernés, les fichiers partagés modifiés (avec leur zone) et les prompts figés qui changent |
| Règles pour les IA qui codent | `CLAUDE.md`, section « Création de contenu » | — | les modifications fourre-tout dans les fichiers communs |
| Vérification après Lovable | `scripts/verif-post-lovable.sh`, section 7 | — (à lancer à la main) | un chantier Lovable qui casse un format sans passer par une PR |
| Échecs par format en production | `src/lib/generation-telemetry.ts` → Sentry | — | une panne d'un seul format noyée dans des erreurs anonymes |

Le rapport d'impact se lit dans l'onglet *Actions* de GitHub : ouvrir le
lancement « CI », puis son résumé. En local :
`node scripts/impact-creation.mjs --base origin/main`.

Une exception aux frontières (un format qui DOIT en importer un autre) se
déclare dans `IMPORTS_AUTORISES` de `boundaries_test.ts`, avec sa raison.
Aujourd'hui : le recyclage importe les stories et le carrousel.

Frontière design / écriture du carrousel : les modules sont rangés en trois
listes (`DESIGN`, `WRITING`, `NEUTRAL`) en tête de
`carousel-design-boundaries_test.ts`. Un nouveau module partagé du carrousel
doit y être rangé. Les exceptions voulues sont dans `IMPORTS_AUTORISES` et
`CARROUSEL_AI_AUTORISES`, chacune avec sa raison. Aujourd'hui :
- schémas et gabarits photo → reçu de relecture (`carousel-editorial-snapshot`) :
  poser un schéma ou un gabarit périme ce reçu ;
- plafond des schémas → liste des champs texte (`carousel-editorial-review`) ;
- design « au service du sens » → règle commune du socle ;
- `carousel-visual` → contrat `COMPOSE` et tailles de lecture du socle ;
- `CARROUSEL_AI_AUTORISES` est vide depuis le lot 8b : dans `carousel-ai`,
  seul `layout.ts` importe le design.

Deux tests de frontière coexistent : celui-ci (par module du carrousel, lot 8)
et `_shared/design-text-boundaries_test.ts` (par fonction de design, lot 9).
Leurs listes de modules d'écriture sont tenues à part : un module d'écriture
ajouté se range dans les deux.

Le chemin `carousel-visual → … → carousel-editorial-review` relevé le
14/10/2026 passe par `schema-formatting` et `carousel-editorial-snapshot`
(pas par `carousel-editorial-contract`, qui n'importe rien) : c'est la
première exception ci-dessus.

### Bouton d'appel à l'action du carrousel texte (lot 8, 14/10/2026)

Le bouton de la dernière slide est dessiné dans le HTML (`data-slide-cta`).
Le modifier ou le retirer se fait dans l'éditeur visuel, qui range aussi son
libellé dans la slide : `cta_label` (`patchElement`, `""` = retiré). Une slide
texte ne l'envoie pas à `carousel-visual` (`visualSlidePayload`) : le rendu ne
change pas. Test : `src/test/carousel-result-cta.test.tsx`.

Depuis le 16/10/2026, l'écran de résultat du carrousel texte
(`formatRenderers/CarouselResult.tsx`) n'a plus de partie visuelle (aperçus,
champ du bouton, alerte « périmé », `updateCta` / `removeCta`) : il ne
s'affichait jamais avec des visuels, car `CreerStepResult` ouvre l'éditeur
visuel dès qu'il y en a. Même nettoyage que le carrousel photo.

Depuis le lot 8b (14/10/2026), le libellé est aussi rangé **à l'arrivée des
visuels** du carrousel texte : `use-generate-visuals.ts` passe les visuels à
`onCtaLabels`, et `/creer` applique `withVisualCtaLabels`
(`src/lib/carousel-cta-label.ts`) : bouton dessiné → `cta_label` = son libellé ;
plus de bouton alors qu'un libellé était rangé → `""`. Le HTML ne change pas.
Carrousels photo et mixte non concernés (le libellé vient du serveur). Tests :
`src/test/carousel-cta-label.test.tsx`, `use-generate-visuals.test.tsx`, et
sur la vraie page `/creer` `src/test/creer-cta-label-visuels.test.tsx`
(visuels arrivés → `cta_label` affiché, sauvegardé et restauré ; aucun
`cta_label` dans la demande à `carousel-visual`).

**Ce que couvre le rapport d'impact** (complété au lot 9) :
- fonctions serveur : les générateurs de texte, plus `carousel-visual`,
  `carousel-slide-image`, `pinterest-visual`, `pinterest-photo-brief`,
  `visual-studio` (studio visuel), `visual-direction-suggest` (direction photo
  et vidéo de la charte) et `studio-video` ;
- écrans et fichiers du front : `CreerUnifie.tsx`, les écrans de résultat,
  l'éditeur visuel du carrousel (`CarouselEditor.tsx`, `src/lib/carousel-editor.ts`),
  les exports, `use-generate-visuals.ts` (mise en forme visuelle),
  `use-user-slides-generate.ts` (slides écrites par l'utilisatrice),
  `ReelMontage.tsx` et `src/features/reel-montage/`, l'étape « Modifier » (`CreerStepEdit.tsx`,
  `src/features/creer/edited-text.ts`), le filet « Régénérer »
  (`use-regeneration-backup.ts`), le lancement des générations et le lien
  calendrier → générateur.
Un nouveau générateur ou un nouvel écran de création s'ajoute dans
`FUNCTION_LABELS` ou `FRONT_FILES` de `scripts/impact-creation.mjs`, avec son
cas dans `src/test/impact-creation.test.ts`.
Les briefs de `_shared/format-briefs/` ont leur propre table,
`FORMAT_BRIEF_FILES` : une retouche de `format-briefs/reel.ts` annonce
« Reel », pas tous les formats de creative-flow. Un nouveau fichier de brief
doit y figurer, sinon `src/test/impact-creation.test.ts` échoue.

**Frontière texte / design** (lot 9). Une fonction de design ne doit pas
embarquer la chaîne d'écriture des textes : sinon une retouche « pour
LinkedIn » dans `redac-gate` change aussi une mise en forme ou une épingle.
Le test suit tous les imports (directs et indirects). Un lien indirect voulu
se déclare dans `LIENS_INDIRECTS_AUTORISES`, avec sa raison ; une exception
qui ne sert plus fait aussi échouer le test. Aujourd'hui, une seule :
`pinterest-visual` → `audience-address-pass` → `correction-pass/options.ts`
(depuis le 14/10/2026, plus `carousel-model` ni `redac-gate` derrière).
L'épingle visuelle écrit aussi un titre et une description, qui passent le
contrôle tu / vous.

Les deux frontières se complètent : celle du lot 9 regarde, fonction par
fonction, si un module de design atteint la chaîne de réécriture des textes ;
celle du lot 8 range chaque module partagé du carrousel (design, écriture,
neutre) et vérifie que `carousel-ai` ne fait ses choix de design que par
`layout.ts`.

### Contrat des étiquettes HTML du carrousel (lot E1, 14/10/2026)

Le HTML d'une slide est écrit par le serveur (`carousel-visual`, `carousel-ai`
et leurs modules `_shared`), retouché par l'éditeur visuel
(`src/lib/carousel-editor.ts`, `CarouselEditor.tsx`) puis relu par les exports
PNG / PPTX. Ils se parlent par des attributs `data-*` (`data-slide-text`,
`data-pptx-editable`, `data-pptx-photo`…). La liste officielle, avec le rôle de
chacun et qui l'écrit / qui le lit, est dans
`supabase/functions/_shared/carousel-dom-contract.ts`.

- `src/test/carousel-dom-contract.test.ts` relit le code : attribut non déclaré,
  attribut partagé qui n'est plus écrit par le serveur ou plus lu par le front,
  attribut réservé à un côté qui passe de l'autre, valeur de `data-slide-text`
  inconnue → la CI bloque.
- `src/test/carousel-dom-contract-roundtrip.test.tsx` fait passer du vrai HTML
  serveur (texte éditorial, photo, photo « verre », mixte, slide texte de l'IA
  ancrée) dans l'éditeur : texte retrouvé, retouche écrite dans le HTML et les
  données, étiquettes d'export conservées, aller-retour sauvegarde → réouverture.

### Le circuit d'une modification (lot 5)

**Lovable directement sur `main`** convient pour l'interface : textes, styles,
un écran. Dès que la modification touche un générateur, passer par une
branche et une PR (Claude Code) :
- un fichier de `supabase/functions/` listé en section 3 ;
- un module `_shared` en zone rouge ou orange ;
- `creative-flow/index.ts` ou `shared.ts`.

La CI tourne alors **avant** la mise en production, et le rapport d'impact
est sous les yeux avant de fusionner.

**Après chaque chantier Lovable** : `bash scripts/verif-post-lovable.sh`.
Pour comparer à un commit précis : `DEPUIS=<commit> bash scripts/verif-post-lovable.sh`.
Sa section 7 « Création de contenu » :
- lance les tests des générateurs (snapshots, contrats, frontières entre formats) ;
- affiche le rapport d'impact depuis le commit d'avant le chantier.

**Après la mise en production d'un changement de générateur** : générer une
fois, dans l'app, chaque format listé par le rapport d'impact. Des tests sur
l'app réelle existent pour plusieurs formats (compte test « Camille »,
`e2e-visite/README.md`). Exemple :
`npm run visite -- newsletter-live reel-angles-live stories-visuelles recycle-live carousel-photo-live carousel-mix-live`.

**En production, Sentry** reçoit chaque génération ratée, groupée par
fonction, format et type d'erreur (`src/lib/generation-telemetry.ts`). Les
filtres utiles dans Sentry :
- `generation_format` : `linkedin`, `post`, `stories`, `reel`,
  `newsletter`, `carousel:mix`, `post+photo`… ;
- `generation_function` : la fonction serveur ;
- `generation_step` : `generate`, `questions`, `hooks`… ;
- `generation_error` : `SERVER_ERROR`, `TIMEOUT`, `NETWORK`, `GENERATION_ERROR`…

Une hausse sur un seul format juste après un déploiement désigne le coupable.

Ce qui n'est pas remonté :
- le texte de l'utilisatrice, jamais ;
- le quota atteint, la session expirée et l'accès refusé, qui ne sont pas
  des pannes.

---

## 7. Points d'attention relevés pendant la cartographie

Ce sont des constats, pas des corrections : rien n'a été modifié dans ce lot.

- **Noms de format incohérents entre front et serveur** :
  `linkedin_post` / `post_linkedin`, `instagram_post` / `post_instagram`.
  `creative-flow` compense en détectant par sous-chaîne. Ajouter un nouveau
  format dont le nom contient « post » ou « story » peut donc déclencher la
  mauvaise branche.
- **Plusieurs listes de formats** cohabitent :
  - `SUPPORTED_FORMATS` (`format-normalizer.ts`) ;
  - `FORMAT_OPTIONS` (`launch-templates.ts`) ;
  - `CONTENT_TYPE_SPECS` (`content-structures.ts`) ;
  - `CHANNELS` (`CreerStepFormat.tsx`).
- **Types sans appelant trouvé dans `src/`** (à confirmer avant toute
  suppression) :
  - `generate-content` : `suggest`, `ideas`, `bio`, `launch-plan`,
    `redaction-*`, `instagram-pinned`, `instagram-edito`, `raw` ;
  - `creative-flow` : `angles`, `follow-up`, `dictation` ;
  - la fonction `score-content` entière.
- **Quota à vérifier** :
  - l'appel « univers » de `newsjacking-ai` passe après `checkQuota`, mais
    ses tokens ne sont pas journalisés ;
  - `storytelling-ai` et `generate-comment` journalisent sans
    `workspace_id`.
- **`carousel-ai-candidate`** est retirée (répond 410) mais le dossier
  existe encore.
- **Éditeur visuel du carrousel (relevé au lot E2, 14/10/2026)** :
  - *Corrigé le 14/10/2026* : redimensionner un bloc **tourné** partait de sa
    boîte englobante à l'écran (`getBoundingClientRect`) ; un texte de 600 px
    tourné de 45° passait à ~497 px dès qu'on touchait sa poignée.
    `startResize` part maintenant de la vraie taille du bloc (`offsetWidth`).
    Test : `carousel-editor-resize-snap.test.tsx`.
  - *Corrigé le 14/10/2026* : « Police et couleur sur toutes les slides »
    ajoutait le lien de la police Google aux slides **verrouillées** ;
    `ensureFontLink` respecte maintenant le verrou. Test :
    `carousel-editor-advanced-styles.test.tsx`.
  - *Point d'attention pour le découpage (lot E3)* : l'éditeur reconnaît son
    propre écho à la **référence** des slides, de la légende et des visuels
    (`inputKey`). Un parent qui recrée ces objets, même identiques, fait relire
    l'éditeur, vide son historique et peut boucler (commit `ec445582`).
    `mergeEditorRaw` garde la référence ; tout nouveau branchement doit en
    faire autant.
  - *À vérifier à la main (relevé au lot E3, 14/10/2026, non corrigé)* : dans un
    navigateur piloté, juste après un clic sur un bouton de la barre flottante
    (ex. Italique), un glisser immédiat du même bloc ne l'a pas déplacé, par
    intermittence (2 essais sur 3), avant comme après le découpage. Piste :
    l'aperçu se recharge après la retouche et l'appui tombe pendant ce
    rechargement. Peut-être propre au pilotage automatique.
  - *Sans effet* : à la relecture, les données d'une slide portent aussi
    `editor_id` et `editor_locked` (recopiés de la sortie, réécrits à chaque
    enregistrement).
- **Corrigé le 14/10/2026** (relevé aux lots 2 et 3) :
  - /creer lit maintenant le paramètre d'URL `calendar_id` quand le state
    `calendarPostId` manque (lien rouvert, state perdu) ;
  - « Approfondir » (`handleNavigateToDeepen`) envoie `postDate` : le retour
    au calendrier tombe sur le bon jour ;
  - `step: "questions"` sans `angle` ne plante plus en 500 : le prompt dit
    qu'aucun angle n'est choisi (cas « questions — sans angle » du contrat).
