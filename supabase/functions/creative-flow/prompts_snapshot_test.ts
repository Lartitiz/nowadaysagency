// Tests SNAPSHOT des constructeurs de prompts de creative-flow (extraits en
// fonctions top-level par les refactors #777/#803/#811). Les prompts sont le
// cœur du produit : rien d'autre ne verrouille leur sortie, une dérive
// accidentelle (réordonnancement de blocs, condition inversée, bloc partagé
// modifié dans _shared/copywriting-prompts.ts ou format-briefs.ts) passerait
// inaperçue en CI. Chaque builder est appelé avec une matrice d'entrées
// représentatives et sa sortie comparée à un snapshot figé.
//
// Un test rouge ici n'est PAS forcément un bug : si la dérive de prompt est
// VOULUE, régénère les snapshots et relis le diff du .snap comme une review
// de prompt :
//   deno test --no-check --allow-env --allow-read --allow-write --node-modules-dir=none supabase/functions/creative-flow/prompts_snapshot_test.ts -- --update
//
// Lancer (flags EXACTS de la CI, script npm test:edges) :
//   deno test --no-check --allow-env --allow-read --node-modules-dir=none supabase/functions/creative-flow/prompts_snapshot_test.ts

import { assertSnapshot } from "../../edge-tests/snapshot.ts";
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { setTestEnv } from "../_shared/test-edge-harness.ts";

setTestEnv();

// Importer index.ts exécute AUSSI `serve(handler)` en haut de fichier (effet
// de bord non testé ici). Sans neutraliser Deno.listen(), ça tente un vrai
// socket TCP et plante en CI (pas de --allow-net). On neutralise AVANT
// l'import (obligatoirement dynamique) — même danse que index_test.ts.
const realListen = Deno.listen;
// deno-lint-ignore no-explicit-any
(Deno as any).listen = () => ({
  [Symbol.asyncIterator]() {
    return { next: () => new Promise(() => {}) }; // ne se résout jamais : pas de crash, juste une tâche de fond inerte
  },
  accept: () => new Promise(() => {}),
  close() {},
  addr: { transport: "tcp", hostname: "localhost", port: 0 },
  rid: -1,
  ref() {},
  unref() {},
  // deno-lint-ignore no-explicit-any
}) as any;
const {
  buildAnglesPrompt,
  buildQuestionsPrompt,
  buildFictionalLinkedInQuestions,
  isExplicitlyFictionalBrief,
  isFactualFictionalLinkedInBrief,
  alignFactualLinkedInHook,
  buildFollowUpPrompt,
  buildHooksPrompt,
  buildAdjustPrompt,
  buildDictationPrompt,
  buildGeneratePrompt,
  resolveFormatHint,
} = await import("./index.ts");
const { loadStoriesGenerateData } = await import("./formats/stories.ts");
// deno-lint-ignore no-explicit-any
(Deno as any).listen = realListen;

// Les préfixes système (COMMON_PREFIX / QUESTIONS_PREFIX) sont assemblés par
// le handler à partir du contexte utilisateur — hors du périmètre des
// builders. Un placeholder court garde les snapshots centrés sur ce que
// CHAQUE builder ajoute (les blocs partagés importés — ANTI_BIAS,
// FORMAT_STRUCTURES, briefs par format… — restent DANS le snapshot : ils font
// partie du prompt livré, leur dérive doit casser le test).
const COMMON_PREFIX = "[COMMON_PREFIX — socle système assemblé par le handler]";
const QUESTIONS_PREFIX = "[QUESTIONS_PREFIX — socle questions assemblé par le handler]";

const ANGLE = {
  title: "Le mythe du talent",
  pitch: "Déconstruire l'idée que la céramique demande un don inné.",
  structure: ["constat", "bascule", "preuve", "application"],
  tone: "complice et cash",
  format_livraison: "carrousel",
};

const ANSWERS = [
  { question: "La dernière fois qu'on t'a demandé une remise, tu as répondu quoi ?", answer: "J'ai dit non, et la cliente a signé quand même." },
  { question: "C'est quoi le truc qui t'agace dans la culture du prix cassé ?", answer: "Que ça dévalorise tout l'artisanat, pas juste mon travail." },
  { question: "Comment tu présentes tes tarifs maintenant ?", answer: "Une grille publique sur mon site, zéro négociation." },
];

function promptDoc(p: { systemPrompt: string; userPrompt: string }): string {
  return `── SYSTEM PROMPT ──\n${p.systemPrompt}\n\n── USER PROMPT ──\n${p.userPrompt}`;
}

// buildGeneratePrompt ne touche plus la base (lot F, 14/10/2026) : le garde-fou
// vente et le catalogue photos des stories sont lus avant par
// loadStoriesGenerateData (formats/stories.ts), puis passés dans `storiesData`.
// Les cas stories ci-dessous lisent le fake via cette fonction.

// Fake minimal des deux requêtes du chemin stories, façon postgrest chaîné
// (mêmes conventions que les fakes .single()/.maybeSingle() du harnais).
function fakeSupabaseStories(opts: { venteCount: number; photos: { id: string; description: string | null }[] }) {
  return {
    from(table: string) {
      if (table === "stories_sequences") {
        // deno-lint-ignore no-explicit-any
        const b: any = {};
        b.select = () => b;
        b.eq = () => b;
        b.gte = () => Promise.resolve({ count: opts.venteCount });
        return b;
      }
      if (table === "user_photos") {
        // deno-lint-ignore no-explicit-any
        const b: any = {};
        b.select = () => b;
        b.eq = () => b;
        b.order = () => b;
        b.limit = () => Promise.resolve({ data: opts.photos, error: null });
        return b;
      }
      throw new Error(`table inattendue sur le chemin stories : ${table}`);
    },
  };
}

// Base commune des params de buildGeneratePrompt — chaque cas surcharge.
const GENERATE_BASE = {
  userId: "test-user-id",
  workspace_id: null,
  body: {},
  COMMON_PREFIX,
  context: "Pourquoi je ne fais plus de remises sur mes créations",
  contentType: null as string | null,
  editorialFormat: null,
  editorialFormatLabel: null,
  angle: ANGLE,
  answers: ANSWERS,
  followUpAnswers: [] as { question: string; answer: string }[],
  calendarBlock: "",
  objectiveBlock: "",
  newsContextBlock: "",
  preGenBlock: "",
  effectiveObjective: null as string | null,
  pinterest_link: null,
  pinterest_board: null,
  variation: false,
  previousContent: null as string | null,
  isCarousel: false,
  isReel: false,
  isStories: false,
  isLinkedIn: false,
  isPinterest: false,
  isNewsletter: false,
  isPhotoMode: false,
};

// ── step "angles" ──

Deno.test("buildAnglesPrompt — minimal (sans format éditorial, sans objectif, sans calendrier)", async (t) => {
  await assertSnapshot(t, promptDoc(buildAnglesPrompt({
    COMMON_PREFIX,
    editorialFormatLabel: null,
    contentType: "instagram",
    context: "Pourquoi je ne fais plus de remises sur mes créations",
    effectiveObjective: null,
    calendarBlock: "",
  })));
});

Deno.test("buildAnglesPrompt — complet (format éditorial + objectif vente + calendrier)", async (t) => {
  await assertSnapshot(t, promptDoc(buildAnglesPrompt({
    COMMON_PREFIX,
    editorialFormatLabel: "Mythe à déconstruire",
    contentType: "linkedin",
    context: "Pourquoi je ne fais plus de remises sur mes créations",
    effectiveObjective: "vente",
    calendarBlock: "\nCONTEXTE CALENDRIER : post prévu le 12 mars, thème du mois « coulisses d'atelier ».",
  })));
});

// ── step "questions" (guidance par canal : émotion / pro / profondeur) ──

Deno.test("buildQuestionsPrompt — Instagram minimal (sans branding ni blocs contextuels)", async (t) => {
  await assertSnapshot(t, promptDoc(buildQuestionsPrompt({
    QUESTIONS_PREFIX,
    brandingContext: "",
    brandVocabBlock: "",
    context: "Pourquoi je ne fais plus de remises sur mes créations",
    contentType: "instagram",
    editorialFormatLabel: null,
    angle: ANGLE,
    calendarBlock: "",
    objectiveBlock: "",
    newsContextBlock: "",
    recentBriefsContext: "",
  })));
});

Deno.test("buildQuestionsPrompt — LinkedIn complet (branding + vocab + newsjacking + historique briefs)", async (t) => {
  await assertSnapshot(t, promptDoc(buildQuestionsPrompt({
    QUESTIONS_PREFIX,
    brandingContext: "Céramiste à Lyon, elle apprend aux débutantes à tourner sans se décourager. Combat : revaloriser l'artisanat.",
    brandVocabBlock: "\nVOCABULAIRE DE MARQUE : « la terre ne ment pas », « tourner rond », « atelier-refuge ».\n",
    context: "Pourquoi je ne fais plus de remises sur mes créations",
    contentType: "linkedin",
    editorialFormatLabel: "Prise de position",
    angle: ANGLE,
    calendarBlock: "\nCONTEXTE CALENDRIER : post prévu le 12 mars.",
    objectiveBlock: "\nOBJECTIF : vente.",
    newsContextBlock: "\nACTUALITÉ : un reportage TV sur les prix de l'artisanat fait polémique cette semaine.",
    recentBriefsContext: "HISTORIQUE RÉCENT : « le vernis raté » (03/03), « pourquoi je ne prends plus de commandes perso » (26/02).",
  })));
});

Deno.test("buildQuestionsPrompt — récit LinkedIn personnel sans crise imposée", async (t) => {
  await assertSnapshot(t, promptDoc(buildQuestionsPrompt({
    QUESTIONS_PREFIX,
    brandingContext: "Elle anime des ateliers de communication.",
    brandVocabBlock: "",
    context: "Ce que j'aime dans la préparation et l'animation d'un atelier au 104factory",
    contentType: "linkedin",
    editorialFormatLabel: "Storytelling pro",
    angle: { title: "Le plaisir de transmettre", structure: ["préparation", "atelier", "ressenti"], tone: "personnel" },
    calendarBlock: "",
    objectiveBlock: "\nOBJECTIF : confiance.",
    newsContextBlock: "",
    recentBriefsContext: "",
  })));
});

Deno.test("questions LinkedIn fictives — sans contexte réel ni motivation inventée", () => {
  assert(isExplicitlyFictionalBrief("Carnet Azur est un produit entièrement fictif."));
  assert(isExplicitlyFictionalBrief("Atelier imaginaire : exemple de post."));
  assert(!isExplicitlyFictionalBrief("Je raconte une commande réelle."));
  const { questions } = buildFictionalLinkedInQuestions();
  assertEquals(questions.length, 3);
  assert(questions.every(({ question, placeholder }) => question && placeholder));
  const text = JSON.stringify(questions);
  assertStringIncludes(text, "post LinkedIn");
  assertStringIncludes(text, "Rien à ajouter");
  assert(!/souvenir|client|atelier|pourquoi|motivation/i.test(text));
});

Deno.test("buildQuestionsPrompt — post_linkedin réel reconnu comme LinkedIn", () => {
  const prompt = buildQuestionsPrompt({
    QUESTIONS_PREFIX,
    brandingContext: "",
    brandVocabBlock: "",
    context: "Pourquoi je ne fais plus de remises sur mes créations",
    contentType: "post_linkedin",
    editorialFormatLabel: "Prise de position",
    angle: ANGLE,
    calendarBlock: "",
    objectiveBlock: "",
    newsContextBlock: "",
    recentBriefsContext: "",
  });
  assertStringIncludes(prompt.systemPrompt, "- Canal : LinkedIn");
  assertStringIncludes(prompt.systemPrompt, "Questions orientées POINT DE VUE");
});

// Non-régression « canal des questions » : le front (use-content-generator)
// envoie « linkedin_post » au step questions. Une égalité stricte sur
// "linkedin"/"post_linkedin" retombait sur « Canal : Instagram » → la 1re
// question parlait de « contenu Instagram » dans un parcours LinkedIn.
for (const [contentType, expected] of [
  ["linkedin_post", "LinkedIn"],
  ["post_linkedin", "LinkedIn"],
  ["linkedin", "LinkedIn"],
  ["newsletter", "Newsletter"],
  ["post_newsletter", "Newsletter"],
  ["post_pinterest", "Pinterest"],
  ["instagram_post", "Instagram"],
] as const) {
  Deno.test(`buildQuestionsPrompt — canal juste pour contentType « ${contentType} »`, () => {
    const { systemPrompt } = buildQuestionsPrompt({
      QUESTIONS_PREFIX, brandingContext: "", brandVocabBlock: "",
      context: "Pourquoi je ne fais plus de remises sur mes créations",
      contentType, editorialFormatLabel: null, angle: ANGLE,
      calendarBlock: "", objectiveBlock: "", newsContextBlock: "", recentBriefsContext: "",
    });
    assertStringIncludes(systemPrompt, `- Canal : ${expected}`);
    if (expected !== "Instagram") assert(!/instagram/i.test(systemPrompt), `« Instagram » dans un parcours ${expected}`);
  });
}

Deno.test("buildQuestionsPrompt — parcours LinkedIn réel (linkedin_post) : consignes LinkedIn actives", () => {
  const { systemPrompt } = buildQuestionsPrompt({
    QUESTIONS_PREFIX, brandingContext: "", brandVocabBlock: "",
    context: "Pourquoi je ne fais plus de remises sur mes créations",
    contentType: "linkedin_post", editorialFormatLabel: null, angle: ANGLE,
    calendarBlock: "", objectiveBlock: "", newsContextBlock: "", recentBriefsContext: "",
  });
  assertStringIncludes(systemPrompt, "Questions orientées POINT DE VUE");
});

// Garde « format demandé d'abord » : angle.format_livraison (suggestion IA du
// step "angles") ne doit jamais remplacer le format choisi par l'utilisatrice.
Deno.test("resolveFormatHint — contentType prime sur angle.format_livraison", () => {
  assertEquals(resolveFormatHint("post_linkedin", { format_livraison: "carrousel" }), "post_linkedin");
  assertEquals(resolveFormatHint("post_instagram", { format_livraison: "reel" }), "post_instagram");
  assertEquals(resolveFormatHint("post_pinterest", { format_livraison: "Stories" }), "post_pinterest");
});

Deno.test("resolveFormatHint — format_livraison seulement sans contentType", () => {
  assertEquals(resolveFormatHint(null, { format_livraison: "Carrousel" }), "carrousel");
  assertEquals(resolveFormatHint("  ", { format_livraison: "reel" }), "reel");
  assertEquals(resolveFormatHint(undefined, undefined), "");
  assertEquals(resolveFormatHint(undefined, { format_livraison: 42 }), "");
});

Deno.test("buildQuestionsPrompt — Newsletter (guidance profondeur)", async (t) => {
  await assertSnapshot(t, promptDoc(buildQuestionsPrompt({
    QUESTIONS_PREFIX,
    brandingContext: "",
    brandVocabBlock: "",
    context: "Pourquoi je ne fais plus de remises sur mes créations",
    contentType: "newsletter",
    editorialFormatLabel: null,
    angle: ANGLE,
    calendarBlock: "",
    objectiveBlock: "",
    newsContextBlock: "",
    recentBriefsContext: "",
  })));
});

// ── step "follow-up" ──

Deno.test("buildFollowUpPrompt — avec contexte branding", async (t) => {
  await assertSnapshot(t, promptDoc(buildFollowUpPrompt({
    QUESTIONS_PREFIX,
    brandingContext: "Céramiste à Lyon, combat : revaloriser l'artisanat.",
    brandVocabBlock: "\nVOCABULAIRE DE MARQUE : « la terre ne ment pas ».\n",
    context: "Pourquoi je ne fais plus de remises sur mes créations",
    answers: ANSWERS,
  })));
});

Deno.test("buildFollowUpPrompt — sans contexte branding", async (t) => {
  await assertSnapshot(t, promptDoc(buildFollowUpPrompt({
    QUESTIONS_PREFIX,
    brandingContext: "",
    brandVocabBlock: "",
    context: "Pourquoi je ne fais plus de remises sur mes créations",
    answers: ANSWERS.slice(0, 1),
  })));
});

// ── step "hooks" (reels) ──

Deno.test("buildHooksPrompt — minimal (sans réponses, sans exclusions, face cam libre)", async (t) => {
  await assertSnapshot(t, promptDoc(buildHooksPrompt({
    COMMON_PREFIX,
    answers: undefined,
    excludeHooksRaw: undefined,
    faceCam: null,
    context: "Pourquoi je ne fais plus de remises sur mes créations",
    effectiveObjective: null,
    objective: null,
  })));
});

Deno.test("buildHooksPrompt — complet (réponses + hooks refusés + pas de face cam + objectif)", async (t) => {
  await assertSnapshot(t, promptDoc(buildHooksPrompt({
    COMMON_PREFIX,
    answers: ANSWERS.slice(0, 2),
    excludeHooksRaw: ["J'ai arrêté les remises du jour au lendemain.", "Et si le problème c'était ton prix ?"],
    faceCam: "non",
    context: "Pourquoi je ne fais plus de remises sur mes créations",
    effectiveObjective: "confiance",
    objective: "vente",
  })));
});

// ── step "adjust" (guidances par type d'ajustement) ──

Deno.test("buildAdjustPrompt — « Plus long » sur un carrousel (guidance slide supplémentaire) avec angle", async (t) => {
  await assertSnapshot(t, promptDoc(buildAdjustPrompt({
    COMMON_PREFIX,
    editorialFormatLabel: "Mythe à déconstruire",
    effectiveObjective: "vente",
    angle: ANGLE,
    currentContent: "SLIDE 1 : Le talent n'existe pas.\nSLIDE 2 : Ce qui existe, c'est 200 bols ratés.\nSLIDE 3 : Enregistre ce post.",
    adjustment: "Plus long",
  })));
});

Deno.test("buildAdjustPrompt — « Ajoute des chiffres » sans angle ni format", async (t) => {
  await assertSnapshot(t, promptDoc(buildAdjustPrompt({
    COMMON_PREFIX,
    editorialFormatLabel: null,
    effectiveObjective: null,
    angle: null,
    currentContent: "Le talent n'existe pas. Ce qui existe, c'est la régularité au tour.",
    adjustment: "Ajoute des chiffres",
  })));
});

Deno.test("buildAdjustPrompt — carrousel retouché dans « Modifier » (repères à conserver)", async (t) => {
  await assertSnapshot(t, promptDoc(buildAdjustPrompt({
    COMMON_PREFIX,
    editorialFormatLabel: null,
    effectiveObjective: null,
    angle: null,
    currentContent: "--- SLIDE 1 (hook) ---\nLe talent n'existe pas.\n\n--- SLIDE 2 (cta) ---\nEnregistre ce post.\n\n--- CAPTION ---\nCe qui existe, c'est la régularité.",
    adjustment: "Plus punchy",
  })));
});

// ── step "dictation" ──

Deno.test("buildDictationPrompt — dictée vocale vers post LinkedIn", async (t) => {
  await assertSnapshot(t, promptDoc(buildDictationPrompt({
    COMMON_PREFIX,
    sourceText: "Alors en vrai le truc c'est que on me demande tout le temps des remises et genre franchement j'en peux plus quoi, donc voilà j'ai décidé d'arrêter",
    targetFormat: "post LinkedIn",
  })));
});

// ── step "generate" (un cas par famille de format ; la consigne ne lit jamais
// la base, voir le test « aucune lecture en base » plus bas) ──

Deno.test("buildGeneratePrompt — carrousel avec angle, réponses et follow-up (aucune requête DB)", async (t) => {
  const r = await buildGeneratePrompt({
    ...GENERATE_BASE,
    contentType: "carrousel",
    followUpAnswers: [{ question: "Elle a dit quoi exactement en signant ?", answer: "« En fait votre prix, c'est le bon. »" }],
    isCarousel: true,
  });
  await assertSnapshot(t, promptDoc(r));
});

Deno.test("buildGeneratePrompt — newsletter sans angle (JSON de sortie dédié, blocs visuels exclus)", async (t) => {
  const r = await buildGeneratePrompt({
    ...GENERATE_BASE,
    contentType: "newsletter",
    angle: null,
    isNewsletter: true,
  });
  await assertSnapshot(t, promptDoc(r));
});

Deno.test("buildGeneratePrompt — LinkedIn avec format éditorial (FORMAT_STRUCTURES/WRITING_RESOURCES exclus)", async (t) => {
  const r = await buildGeneratePrompt({
    ...GENERATE_BASE,
    contentType: "linkedin",
    editorialFormat: "prise_de_position",
    editorialFormatLabel: "Prise de position",
    isLinkedIn: true,
  });
  await assertSnapshot(t, promptDoc(r));
});

Deno.test("buildGeneratePrompt — fiche LinkedIn fictive limitée aux faits du brief", async () => {
  const context = "Carnet Azur est entièrement fictif : 48 pages en papier 100 g/m², prix fictif 12 €, retrait dans un atelier imaginaire, sans livraison. Je veux un post présentant ces seuls faits. N’ajoute rien.";
  assert(isFactualFictionalLinkedInBrief(context));
  assert(!isFactualFictionalLinkedInBrief("Raconte une histoire fictive en LinkedIn."));
  const r = await buildGeneratePrompt({
    ...GENERATE_BASE,
    context,
    contentType: "post_linkedin",
    isLinkedIn: true,
    answers: [],
  });
  assertStringIncludes(r.systemPrompt, "seulement les caractéristiques affirmées");
  assertStringIncludes(r.userPrompt, "Carnet Azur");
  assert(!r.systemPrompt.includes(COMMON_PREFIX));
  assert(!r.systemPrompt.includes("Le mythe du talent"));
  assert(!r.systemPrompt.includes("PROFONDEUR (RÈGLE ABSOLUE)"));
});

Deno.test("post LinkedIn factuel — accroche identique au préfixe du corps", () => {
  const post = alignFactualLinkedInHook({
    content: "Exemple fictif : Carnet Azur.\n\n48 pages, papier 100 g/m².",
    accroche: "Exemple fictif : Carnet Azur, un carnet imaginaire de 48 pages.",
  });
  assertEquals(post.accroche, "Exemple fictif : Carnet Azur.");
  assertEquals(post.format, "linkedin");
  assertEquals(post.content, "Exemple fictif : Carnet Azur.\n\n48 pages, papier 100 g/m².");
});

Deno.test("buildGeneratePrompt — reel en mode variation avec contexte lancement", async (t) => {
  const r = await buildGeneratePrompt({
    ...GENERATE_BASE,
    body: {
      face_cam: "oui",
      time_available: "30min",
      is_launch: true,
      selected_hook: {
        type: "contre_intuition",
        type_label: "Contre-intuition",
        text: "Le talent, c'est le pire conseil qu'on m'ait donné.",
        text_overlay: "LE TALENT N'EXISTE PAS",
        format_recommande: "face_cam_confession",
        format_label: "Face cam confession",
        duree_cible: "~40 sec",
      },
      launch_context: {
        phase: "vente",
        chapter_label: "Semaine 2 — ouverture des inscriptions",
        audience_phase: "considération",
        objective: "vendre l'atelier tournage débutantes",
        angle_suggestion: "preuve par les élèves",
      },
    },
    contentType: "reel",
    effectiveObjective: "vente",
    variation: true,
    previousContent: "V1 du script : hook question, développement sur la régularité, CTA commentaire.",
    isReel: true,
  });
  await assertSnapshot(t, promptDoc(r));
});

Deno.test("buildGeneratePrompt — stories objectif vente : garde-fou 3 séquences/7j + catalogue photos avec choisies", async (t) => {
  const supabase = fakeSupabaseStories({
    venteCount: 3, // déclenche l'alerte ratio 80/20
    photos: [
      { id: "photo-choisie-sans-description", description: null }, // préférée → passe MÊME sans description
      { id: "photo-atelier", description: "Mains dans la terre sur le tour, lumière chaude d'atelier" },
      { id: "photo-non-decrite", description: null }, // ni préférée ni décrite → exclue du catalogue
      { id: "photo-bols", description: "Étagère de bols émaillés bleu nuit, rangés par taille" },
    ],
  });
  const body = {
    time_available: "15min",
    face_cam: "non",
    price_range: "premium",
    preferred_photo_ids: ["photo-choisie-sans-description"],
  };
  const storiesData = await loadStoriesGenerateData({ supabase, userId: "test-user-id", workspace_id: null, body, effectiveObjective: "vente" });
  const r = await buildGeneratePrompt({
    ...GENERATE_BASE,
    storiesData,
    body,
    contentType: "stories",
    effectiveObjective: "vente",
    isStories: true,
  });
  await assertSnapshot(t, promptDoc(r));
  // Le catalogue résolu (index → id, préférées en tête) fait partie du
  // contrat de sortie : c'est lui qui garantit le placement post-parse.
  await assertSnapshot(t, JSON.stringify(r.storiesPhotoCatalog, null, 2));
});

Deno.test("stories : photos chargées dans Créer (hors bibliothèque) → aucune autre photo de la bibliothèque proposée", async () => {
  const photos = [
    { id: "photo-atelier", description: "Mains dans la terre sur le tour, lumière chaude d'atelier" },
    { id: "photo-bols", description: "Étagère de bols émaillés bleu nuit, rangés par taille" },
  ];
  const sans = await loadStoriesGenerateData({ supabase: fakeSupabaseStories({ venteCount: 0, photos }), userId: "test-user-id", workspace_id: null, body: {} });
  assertEquals(sans.storiesPhotoCatalog.length, 2);
  const avec = await loadStoriesGenerateData({ supabase: fakeSupabaseStories({ venteCount: 0, photos }), userId: "test-user-id", workspace_id: null, body: { attached_photo_count: 3 } });
  assertEquals(avec.storiesPhotoCatalog, []);
});

// ── Prise de position (04/10/2026, même contrat que le carrousel depuis #1292) ──
const OPINION_ANGLE = {
  title: "Montrer son visage, le nouveau souris ?",
  structure: ["actu", "thèse", "lecture sociale", "position"],
  tone: "cash",
  format_livraison: "post",
};

Deno.test("buildGeneratePrompt — post Instagram d'opinion avec actu : position assumée, thèse, fin sans devoir", async () => {
  const r = await buildGeneratePrompt({
    ...GENERATE_BASE,
    contentType: "post",
    angle: OPINION_ANGLE,
    context: "Montre ton visage, le nouveau souris ?",
    newsContextBlock: "\nCONTEXTE ACTUALITÉ (NEWSJACKING)\nInstagram met en avant les comptes qui montrent leur visage.\n",
  });
  assertStringIncludes(r.systemPrompt, "PROFONDEUR ET PRISE DE POSITION");
  assertStringIncludes(r.systemPrompt, "assume-la en première personne");
  assertStringIncludes(r.systemPrompt, "comme une expérience partagée");
  assertStringIncludes(r.systemPrompt, "n'écris ni « sans garantie »");
  assertStringIncludes(r.systemPrompt, "l'angle choisi est la THÈSE du contenu");
  assertStringIncludes(r.systemPrompt, "Pas de devoir à faire pour conclure");
  // La légende ne pousse plus à dater un moment inventé.
  assert(!r.systemPrompt.includes(`Pas "en général" mais "la semaine dernière"`));
});

Deno.test("buildGeneratePrompt — reel et stories reçoivent la prise de position ; légende photo et carrousel non ; LinkedIn la sienne, une seule fois", async () => {
  const reel = await buildGeneratePrompt({ ...GENERATE_BASE, contentType: "reel", isReel: true, angle: { ...OPINION_ANGLE, format_livraison: "reel" } });
  assertStringIncludes(reel.systemPrompt, "PROFONDEUR ET PRISE DE POSITION");
  assertStringIncludes(reel.systemPrompt, "Une norme sociale ou une injonction");
  assert(!reel.systemPrompt.includes("l'angle choisi est la THÈSE"), "sans actu, pas de consigne newsjacking");

  const stories = await buildGeneratePrompt({
    ...GENERATE_BASE,
    storiesData: await loadStoriesGenerateData({ supabase: fakeSupabaseStories({ venteCount: 0, photos: [] }), userId: "test-user-id", workspace_id: null, body: {} }),
    contentType: "stories",
    isStories: true,
    angle: null,
  });
  assertStringIncludes(stories.systemPrompt, "PROFONDEUR ET PRISE DE POSITION");
  assertStringIncludes(stories.systemPrompt, "question simple (sondage, question ouverte)");
  assertStringIncludes(stories.systemPrompt, "ce que j'en pense, assumé");

  // LinkedIn : bloc propre au brief LinkedIn (linkedinBrief), pas en double.
  const linkedin = await buildGeneratePrompt({ ...GENERATE_BASE, isLinkedIn: true, contentType: "linkedin", body: {} });
  assertEquals(linkedin.systemPrompt.split("PROFONDEUR ET PRISE DE POSITION").length - 1, 1);
  assertStringIncludes(linkedin.systemPrompt, "assume-la en première personne");

  for (const flags of [{ isPhotoMode: true, contentType: "post" }, { isCarousel: true, contentType: "carrousel" }]) {
    const r = await buildGeneratePrompt({ ...GENERATE_BASE, ...flags, body: { photo_description: "un atelier" } });
    assert(!r.systemPrompt.includes("PROFONDEUR ET PRISE DE POSITION"), JSON.stringify(flags));
  }
});

// Reel récap (09/10/2026) : la ligne n'apparaît qu'avec le préfixe récap.
Deno.test("hooks reel : ligne REEL RÉCAP seulement pour un brief récap", () => {
  const block = (t: string) => `${t}\n\n${"Une matière assez longue pour faire un vrai sujet. ".repeat(4)}`;
  const veille = `1. ${block("Les Reels longs")}\n\n2. ${block("Les stats à 48 h")}`;
  const recap = buildHooksPrompt({ COMMON_PREFIX: "", excludeHooksRaw: [], context: `Récap de tous les sujets ci-dessous :\n\n${veille}` });
  assertStringIncludes(recap.systemPrompt, "REEL RÉCAP : le reel couvre 2 sujets");
  assertStringIncludes(recap.systemPrompt, "8. REEL RÉCAP (prime sur les règles 1 à 6)");
  assertStringIncludes(recap.userPrompt, "chaque hook annonce la série");
  assert(!buildHooksPrompt({ COMMON_PREFIX: "", excludeHooksRaw: [], context: veille }).systemPrompt.includes("REEL RÉCAP"));
});

// Lot F (14/10/2026) : la consigne generate n'interroge plus la base ; les
// lectures des stories vivent dans formats/stories.ts.
Deno.test("buildGeneratePrompt — aucune lecture en base dans prompts/generate.ts", async () => {
  const src = await Deno.readTextFile(new URL("./prompts/generate.ts", import.meta.url));
  assert(!/\.from\(\s*["']/.test(src), "prompts/generate.ts lit une table : passe par loadStoriesGenerateData (formats/stories.ts)");
  assert(!/\bsupabase\b/.test(src), "prompts/generate.ts reçoit un client supabase : les lectures se font dans le handler");
});

// Vidéo LinkedIn : le front garde le contentType du reel (« instagram_post »)
// et envoie channel: "linkedin" à part. La consigne ne doit plus dire Instagram.
Deno.test("buildQuestionsPrompt — vidéo LinkedIn : canal LinkedIn, jamais Instagram", () => {
  const { systemPrompt } = buildQuestionsPrompt({
    QUESTIONS_PREFIX, brandingContext: "", brandVocabBlock: "",
    context: "Pourquoi je ne fais plus de remises sur mes créations",
    contentType: "instagram_post", editorialFormatLabel: null, angle: ANGLE,
    calendarBlock: "", objectiveBlock: "", newsContextBlock: "", recentBriefsContext: "",
    linkedInVideo: true,
  });
  assertStringIncludes(systemPrompt, "- Canal : LinkedIn (vidéo face caméra)");
  assertStringIncludes(systemPrompt, "Questions orientées POINT DE VUE");
  assert(!/- Canal : Instagram/.test(systemPrompt));
});
