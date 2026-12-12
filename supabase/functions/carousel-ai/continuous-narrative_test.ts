import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  composeNarrative,
  createContinuousNarrative,
  narrativeAngleFamily,
  parseNarrative,
  usesContinuousNarrative,
  RECIT_CONTINU_SOLUTION_FIN,
  closingQuestion,
} from "./continuous-narrative.ts";
import {
  audienceAddressRule,
  COVER_WRITING,
  LIVED_CASE_FIRST,
  NEWS_FEELING_FIRST,
  RECIT_CONTINU_MOT_CLE,
  RECIT_CONTINU_PARAGRAPHE,
  RECIT_CONTINU_SERIE_PHOTO,
  SOCLE_FAMILLES,
} from "../_shared/socle.ts";
import { COMMON } from "../_shared/carousel-editorial-contract.ts";
import { photoMatchReserveMs } from "./final-photo-match.ts";
import { LINKEDIN_MIX_RECIT_LENGTH, linkedinMixLongPassages } from "./variant-writing.ts";
const original = {
  idea: "Le temps de réparation change le choix d'un objet",
  hook: "Un objet se choisit aussi après l'achat",
  paragraphs: [
    "Le premier prix ne dit pas combien de temps l'objet pourra servir.",
    "Quand la pièce usée se remplace, cette durée dépend aussi de la réparation.",
    "Cela donne un autre critère de choix : pouvoir garder ce qui fonctionne encore.",
  ],
  caption: { hook: "", body: "", cta: "", hashtags: [] },
};
const base = {
  body: {
    carousel_type: "photo",
    scenario_origin: "automatic",
    slide_count: 4,
    photo_contexts: [{ context: "Objet démontable" }],
  },
  brandingContext: "Pièces remplaçables. Réparation proposée.",
  photoContext: "Objet démontable",
  newsContext: "",
  authoredText: "",
  startedAt: Date.now(),
  usage: {},
  emitStatus: () => {},
};

for (const quality_max of [false, true]) {
  Deno.test(`texte suivi ${quality_max ? "Max" : "standard"} : aucune rubrique du plan, relecture avant composition`, async () => {
    const events: string[] = [];
    const result = await createContinuousNarrative({
      ...base,
      body: {
        ...base.body,
        quality_max,
        confirmed_structure: Array.from(
          { length: 4 },
          (_, i) => ({
            slide_number: i + 1,
            photo_index: 1,
            slide_type: "photo_full",
            title_suggestion: "PLAN_PHOTO_A_ECARTER",
            role: "description",
          }),
        ),
      },
      usage: {},
      write: async (o, s) => {
        events.push("write");
        assertEquals(o.model, quality_max ? "claude-fable-5-2" : "claude-opus-5-5");
        // Fable écrit plus lentement : 140 s au lieu de 100 s (budget global intact).
        if (events.length === 1) assertEquals(o.abortTimeoutMs, quality_max ? 140000 : 100000);
        assertEquals(o.tool?.name, "ecrire_texte_suivi");
        assert(o.system?.includes("25 à 40"));
        assert(o.system?.includes("caption.body"));
        assert(!JSON.stringify(o).includes("PLAN_PHOTO_A_ECARTER"));
        assert(JSON.stringify(o).includes("Pièces remplaçables"));
        if (s) Object.assign(s, { model: o.model, total_tokens: 5 });
        return JSON.stringify(original);
      },
    });
    // Un seul juge (09/10/2026) : le récit n'est plus relu ici, le juge final
    // relit le carrousel composé, tel qu'il s'affiche.
    assertEquals(events, ["write"]);
    assertEquals(result?.doc.narrative_draft.review.execution_status, "skipped");
    assertEquals(result?.doc.narrative_draft.review.reason, "final-review");
    assertEquals(result?.doc.narrative_draft.repair.reason, "final-review");
    assertEquals(result?.doc.slides.map((s: any) => s.overlay_text), [
      original.hook,
      ...original.paragraphs,
    ]);
    assertEquals(result?.doc.slides.map((s: any) => s.photo_index), [
      1,
      1,
      1,
      1,
    ]);
  });
}

Deno.test("mixte : la distribution conserve les paragraphes, le choix des photos et les positions", () => {
  const body = {
    ...base.body,
    carousel_type: "mix",
    confirmed_structure: [
      {
        slide_type: "photo_full",
        photo_index: 2,
        overlay_position: "top_left",
      },
      { slide_type: "text_only" },
      {
        slide_type: "photo_integrated",
        photo_index: 1,
        photo_layout: "right_photo",
      },
      { slide_type: "photo_full", photo_index: 2 },
    ],
  };
  const doc = composeNarrative(original, body);
  assertEquals(
    doc.slides.map((s: any) => s.overlay_text || s.body || s.title),
    [original.hook, ...original.paragraphs],
  );
  assertEquals(doc.slides.map((s) => s.photo_index), [2, null, 1, 2]);
  assert("overlay_position" in doc.slides[0]);
  assertEquals(doc.slides[0].overlay_position, "top_left");
  assert("photo_layout" in doc.slides[2]);
  assertEquals(doc.slides[2].photo_layout, "right_photo");
});

Deno.test("photos brutes envoyées sans pixels ni contexte : pas de récit continu (sinon « Choisis les photos »)", () => {
  // Corps réel du mode « Photos brutes » (visite du 05/10) : le front n'envoie
  // ni photos, ni photo_contexts, ni drapeau no_overlay. Le récit continu
  // levait après coup « Choisis les photos du carrousel avant de générer ».
  const pureDump = {
    type: "express_full",
    carousel_type: "photo",
    subject: "Qui je suis",
    photo_description: "",
    slide_structure: null,
    confirmed_structure: null,
    scenario_origin: "automatic",
  };
  assert(!usesContinuousNarrative(pureDump));
  assert(!usesContinuousNarrative({ ...pureDump, photos: [], photo_contexts: [] }));
  assert(usesContinuousNarrative({ ...pureDump, photo_contexts: [{}] }));
  assert(usesContinuousNarrative({ ...pureDump, photos: [{ base64: "x" }] }));
  assert(usesContinuousNarrative({ ...pureDump, slide_structure: [{ photo_index: 1 }, {}] }));
  // 09/10 : « Photos brutes » signalé par l'app = parcours classique allégé, jamais le récit continu.
  assert(!usesContinuousNarrative({ ...pureDump, photo_contexts: [{}], photos_only: true }));
});

Deno.test("scénarios humains, photos brutes et texte fourni gardent leur parcours", () => {
  for (
    const patch of [
      { scenario_origin: "user_validated" },
      { scenario_origin: "user_authored" },
      { no_overlay: true },
      { user_slides: [{ body: "Texte fourni" }] },
      { carousel_type: "text" },
      { text_first: true },
    ]
  ) assert(!usesContinuousNarrative({ ...base.body, ...patch }));
  assert(
    !usesContinuousNarrative({
      carousel_type: "photo",
      confirmed_structure: [{ role: "hook" }, { role: "fin" }],
    }),
  );
});

Deno.test("réponse incomplète ou mauvais nombre : erreur explicite, aucun récit de remplacement", async () => {
  assertThrows(() =>
    parseNarrative(
      JSON.stringify({ ...original, paragraphs: ["Un seul paragraphe"] }),
      4,
    )
  );
  assertThrows(() => parseNarrative("{}", 4));
  await assertRejects(
    () =>
      createContinuousNarrative({
        ...base,
        write: async () => {
          throw Error("provider-unavailable");
        },
      }),
    Error,
    "provider-unavailable",
  );
});

Deno.test("carrousel photo : chaque slide reste photo_full avec son texte, même si la structure dit text_only (vu en live 04/10)", () => {
  const n = { idea: "Idée", hook: "Accroche du carrousel", paragraphs: ["Deuxième passage du récit.", "Troisième passage du récit.", "Dernier passage du récit."], caption: { hook: "h", body: "b", cta: "", hashtags: [] } };
  const out = composeNarrative(n as any, { carousel_type: "photo", photos: [{}, {}], confirmed_structure: [
    { slide_number: 1, slide_type: "photo_full", photo_index: 1 }, { slide_number: 2, slide_type: "text_only" },
    { slide_number: 3, slide_type: "photo_full", photo_index: 2 }, { slide_number: 4, slide_type: "text_only" },
  ] });
  assertEquals(out.slides.map((s: any) => s.slide_type), ["photo_full", "photo_full", "photo_full", "photo_full"]);
  assertEquals(out.slides.map((s: any) => s.overlay_text), ["Accroche du carrousel", ...n.paragraphs]);
  assert(out.slides.every((s: any) => Number.isInteger(s.photo_index)));
});

// ═══ Socle, étape 2 : le récit continu reçoit les règles du socle ═══════════

async function systemFor(body: any, extra: Record<string, unknown> = {}): Promise<string> {
  let system = "";
  await createContinuousNarrative({
    ...base,
    body: { ...base.body, ...body },
    usage: {},
    ...extra,
    write: async (o) => {
      system ||= o.system || "";
      return JSON.stringify({ ...original, paragraphs: body.slide_count ? original.paragraphs.slice(0, body.slide_count - 1) : original.paragraphs });
    },
  });
  return system;
}

Deno.test("socle : photo, vous, vécu fourni, série photo → tu/vous en tête, Ton cas d'abord, couverture, unité photo", async () => {
  const system = await systemFor({
    slide_count: undefined,
    deepening_answers: { fait: "J'ai augmenté mes tarifs de 300 € l'an dernier et j'ai eu peur de perdre mes clientes." },
    editorial_intent: { mode: "serie_visuelle" },
  }, { audienceAddress: "vous" });
  assert(system.startsWith(`${audienceAddressRule("vous")}\n\n${COMMON}`), "règle ferme tu/vous en tête");
  for (const part of [LIVED_CASE_FIRST, COVER_WRITING, RECIT_CONTINU_MOT_CLE, RECIT_CONTINU_PARAGRAPHE, RECIT_CONTINU_SERIE_PHOTO, SOCLE_FAMILLES.J.cas_dabord.texte!, "25 à 40", RECIT_CONTINU_SOLUTION_FIN]) {
    assert(system.includes(part), part.slice(0, 60));
  }
  // Contradictions d'avant supprimées.
  assert(!system.includes("sans minimum de mots"));
  assert(!system.includes("3 à 19") && system.includes("de 3 à 9 paragraphes"));
  assert(!system.includes(NEWS_FEELING_FIRST));
});

Deno.test("socle : mixte avec actu et ressenti → actu-ressenti, consigne d'actu, famille C ; sans réglage tu/vous, tête inchangée", async () => {
  const system = await systemFor({
    carousel_type: "mix",
    news_context: "Meta change l'ordre du fil Instagram (source : Meta, 2026).",
    deepening_answers: { ressenti: "Ça me fatigue, je publie déjà peu et je ne veux pas courir après l'algorithme." },
  }, { newsContext: "Meta change l'ordre du fil Instagram (source : Meta, 2026)." });
  assert(system.startsWith(COMMON), "aucune règle tu/vous sans réglage");
  assert(system.includes(NEWS_FEELING_FIRST));
  assert(system.includes("ACTUALITÉ : le fait déclencheur reste visible dès le début"));
  assert(system.includes(SOCLE_FAMILLES.C.couverture_accroche.texte!));
  assert(!system.includes(LIVED_CASE_FIRST));
  assert(!system.includes("25 à 40"), "le repère photo reste réservé au carrousel photo");
  assert(system.includes("Prévois exactement 3 paragraphes"));
});

Deno.test("socle : famille d'angle du récit continu", () => {
  assertEquals(narrativeAngleFamily({ editorial_angle: "histoire-cliente" }), "B");
  assertEquals(narrativeAngleFamily({ editorial_intent: { mode: "liste" } }), "E");
  assertEquals(narrativeAngleFamily({ news_context: "Une actu." }), "C");
  assertEquals(narrativeAngleFamily({ editorial_angle: "Un brief libre, long, écrit par la personne." }), null);
  assertEquals(narrativeAngleFamily({}), null);
});

Deno.test("socle : mot clé de couverture gardé seulement s'il est un extrait court de l'accroche", () => {
  for (const carousel_type of ["photo", "mix"]) {
    const body = { ...base.body, carousel_type };
    const ok = composeNarrative({ ...original, cover_accent: "après l'achat" }, body);
    assertEquals(ok.slides[0].cover_accent, "après l'achat");
    assert(ok.slides.slice(1).every((s: any) => !("cover_accent" in s)));
    for (const bad of ["avant l'achat", original.hook, ""]) {
      assert(!("cover_accent" in composeNarrative({ ...original, cover_accent: bad }, body).slides[0]), bad);
    }
  }
  assertEquals(parseNarrative(JSON.stringify({ ...original, cover_accent: " après l'achat " })).cover_accent, "après l'achat");
});

Deno.test("socle : en longueur Auto, un texte de plus de 9 paragraphes est réécrit une fois", async () => {
  const long = { ...original, paragraphs: Array.from({ length: 12 }, (_, i) => `Paragraphe ${i + 1}, une idée distincte.`) };
  const feedbacks: string[] = [];
  let writes = 0;
  const result = await createContinuousNarrative({
    ...base,
    body: { ...base.body, slide_count: undefined },
    usage: {},
    write: async (o) => {
      writes++;
      const sent = JSON.parse((o.messages[0].content as any)[0].text);
      if (sent.feedback) feedbacks.push(sent.feedback);
      return JSON.stringify(writes === 1 ? long : original);
    },
  });
  assertEquals(writes, 2);
  assert(feedbacks[0].includes("12 paragraphes : 9 au plus"));
  assertEquals(result?.doc.slides.length, 4);
});

// Bilan hebdo 05/10/2026 : cinq carrousels photo d'une même marque recopiaient
// la même présentation. Les derniers contenus sont montrés au rédacteur, et une
// redite mot pour mot déclenche UNE réécriture gardée seulement si elle redit moins.
const recentTexts = [
  "Des bols pour le quotidien\nLe premier prix ne dit pas combien de temps l'objet pourra servir.\nJe vis dans la Drôme, entourée d'arbres.",
];
const rewritten = {
  ...original,
  paragraphs: [
    "Ce qu'on paie au départ ne renseigne pas sur la durée de vie de l'objet.",
    ...original.paragraphs.slice(1),
  ],
};
// Un seul juge (09/10/2026) : la réécriture est gardée dès qu'elle redit
// moins ; le juge final relit ensuite le texte retenu et répare le fil.
Deno.test("redite d'un contenu récent : réécriture gardée si elle redit moins, sans juge du récit", async () => {
  let writes = 0;
  const systems: string[] = [];
  const output = await createContinuousNarrative({
    ...base,
    recentTexts,
    usage: {},
    write: async (o) => {
      systems.push(String(o.system));
      return JSON.stringify(++writes === 1 ? original : rewritten);
    },
  });
  assert(systems[0].includes("DÉJÀ ÉCRIT RÉCEMMENT"));
  assert(systems[0].includes("entourée d'arbres"));
  assertEquals(writes, 2);
  const echo = output?.doc.narrative_draft.recent_echo;
  assert(echo, "recent_echo manquant");
  assertEquals([echo.before, echo.after, echo.accepted, echo.reason], [1, 0, true, "accepted"]);
  const slide2 = output?.doc.slides[1];
  assert(slide2 && "overlay_text" in slide2, "slide 2 sans overlay_text");
  assertEquals(slide2.overlay_text, rewritten.paragraphs[0]);
  assertEquals(output?.doc.narrative_draft.review.reason, "final-review");
});

Deno.test("redite d'un contenu récent : candidate qui redit autant → texte d'origine", async () => {
  let writes = 0;
  const output = await createContinuousNarrative({
    ...base,
    recentTexts,
    usage: {},
    write: async () => { writes++; return JSON.stringify(original); },
  });
  assertEquals(writes, 2);
  assertEquals(output?.doc.narrative_draft.recent_echo.reason, "candidate-not-better");
});

Deno.test("redite : phrase fournie dans la demande du jour = pas une redite ; sans contenus récents, rien ne change", async () => {
  for (const extra of [{ recentTexts, authoredText: "Le premier prix ne dit pas combien de temps l'objet pourra servir." }, {}]) {
    let writes = 0;
    const systems: string[] = [];
    const output = await createContinuousNarrative({
      ...base,
      ...extra,
      usage: {},
      write: async (o) => { writes++; systems.push(String(o.system)); return JSON.stringify(original); },
    });
    assertEquals(writes, 1);
    assertEquals(output?.doc.narrative_draft.recent_echo.before, 0);
    assertEquals(systems[0].includes("DÉJÀ ÉCRIT RÉCEMMENT"), "recentTexts" in extra);
  }
});

Deno.test("redite : budget trop court → mesurée et tracée, pas de réécriture", async () => {
  let writes = 0;
  const output = await createContinuousNarrative({
    ...base,
    recentTexts,
    startedAt: Date.now() - 180000,
    usage: {},
    write: async () => { writes++; return JSON.stringify(original); },
  });
  assertEquals(writes, 1);
  assertEquals(output?.doc.narrative_draft.recent_echo, {
    before: 1, after: 1, attempted: false, accepted: false, reason: "time-budget",
    passages: ["Le premier prix ne dit pas combien de temps l'objet pourra servir"],
  });
});

// Réserve d'association calculée (09/10/2026) : avec 95 s fixes, une rédaction
// Fable partie après ~13 s de préparation était coupée à ~122 s (mesurée
// jusqu'à 140 s). À 3 photos la réserve est de 59 s : Fable garde ses 140 s.
Deno.test("réserve d'association à 3 photos : la rédaction Max garde ses 140 s après 13 s de préparation", async () => {
  const photos = [1, 2, 3].map(() => ({ base64: "cG90" }));
  const reserveMs = photoMatchReserveMs({ photos });
  assertEquals(reserveMs, 59000);
  const caps: number[] = [];
  await createContinuousNarrative({
    ...base,
    body: { ...base.body, quality_max: true, photos },
    startedAt: Date.now() - 13000,
    reserveMs,
    usage: {},
    write: async (o, s) => {
      caps.push(o.abortTimeoutMs || 0);
      if (s) Object.assign(s, { model: o.model, total_tokens: 5 });
      return JSON.stringify(original);
    },
  });
  assertEquals(caps[0], 140000);
  // L'ancienne réserve fixe coupait cette rédaction à ~122 s.
  assert(270000 - 95000 - 13000 - 40000 < 125000);
});

// Passe Auriana du 12/11/2026 : le mixte LinkedIn faisait 50 à 70 mots par slide
// (« c'est un article, pas un carrousel »). Repère de 30 mots, mixte LinkedIn seulement.
Deno.test("mixte LinkedIn : repère de 30 mots par paragraphe, absent ailleurs", async () => {
  const linkedin = await systemFor({ carousel_type: "mix", channel: "linkedin" });
  assert(linkedin.includes(LINKEDIN_MIX_RECIT_LENGTH));
  assert(linkedin.includes("30 mots au plus"));
  for (const body of [{ carousel_type: "mix" }, { carousel_type: "photo", channel: "linkedin" }, { carousel_type: "mix", channel: "instagram" }]) {
    assert(!(await systemFor(body)).includes("LINKEDIN, CARROUSEL MIXTE"), JSON.stringify(body));
  }
});

Deno.test("mixte LinkedIn : des paragraphes trop longs sont réécrits une fois, gardés s'ils raccourcissent", async () => {
  const wordy = "Une idée développée avec beaucoup de mots pour montrer comment un carrousel LinkedIn finit par ressembler à un article entier découpé en morceaux, alors que chaque slide devrait se lire en quelques secondes, avec une seule idée nette, posée simplement, sans détour ni liste de détails secondaires.";
  const long = { ...original, paragraphs: [wordy, original.paragraphs[1], wordy] };
  const feedbacks: string[] = [];
  let writes = 0;
  const result = await createContinuousNarrative({
    ...base,
    body: { ...base.body, carousel_type: "mix", channel: "linkedin" },
    usage: {},
    write: async (o) => {
      writes++;
      const sent = JSON.parse((o.messages[0].content as any)[0].text);
      if (sent.feedback) feedbacks.push(sent.feedback);
      return JSON.stringify(writes === 1 ? long : original);
    },
  });
  assertEquals(writes, 2);
  assert(feedbacks[0].includes("Paragraphes trop longs pour un carrousel LinkedIn : 1, 3"));
  assertEquals(linkedinMixLongPassages(result!.doc.slides.slice(1).map((s: any) => [s.title, s.body, s.overlay_text].filter(Boolean).join(" ")), { carousel_type: "mix", channel: "linkedin" }), []);
});

Deno.test("mixte LinkedIn : mesure des passages trop longs, rien hors mixte LinkedIn", () => {
  const p40 = Array.from({ length: 40 }, () => "mot").join(" ");
  const p41 = p40 + " mot";
  assertEquals(linkedinMixLongPassages([p40, p41, ""], { carousel_type: "mix", channel: "linkedin" }), [2]);
  assertEquals(linkedinMixLongPassages([p41], { carousel_type: "mix" }), []);
  assertEquals(linkedinMixLongPassages([p41], { carousel_type: "photo", channel: "linkedin" }), []);
});

Deno.test("fin du récit (13/11/2026) : solution sur les slides, nuance avant, une ouverture, photo et mixte", async () => {
  for (const carousel_type of ["photo", "mix"]) {
    const system = await systemFor({ carousel_type, slide_count: undefined });
    assert(system.includes(RECIT_CONTINU_SOLUTION_FIN), carousel_type);
    assert(!system.includes("cta vide si aucune invitation utile"), "l'ancienne fin sans ouverture a disparu");
    assert(system.includes("caption.cta porte en une phrase la question pour les commentaires"));
  }
  for (const part of ["reste dans paragraphs", "jamais en avant-dernier paragraphe", "UNE ouverture tirée du sujet", "Jamais commerciale", "La couverture (hook) promet ce que la fin conclut"]) {
    assert(RECIT_CONTINU_SOLUTION_FIN.includes(part), part);
  }
});

Deno.test("fin du récit : la question finale de la dernière slide remplit un cta vide, sans rien inventer", () => {
  assertEquals(closingQuestion("Le risque se concentre dans un lot, alors je le traite d'abord. Sur votre dernière opération, lequel est parti en dernier, et à quel prix ?"), "Sur votre dernière opération, lequel est parti en dernier, et à quel prix ?");
  assertEquals(closingQuestion("Une fin sans question."), "");
  assertEquals(closingQuestion(undefined), "");
  const raw = (cta: string, last: string) => JSON.stringify({ idea: "Idée", hook: "Accroche", paragraphs: ["Un.", "Deux.", last], caption: { hook: "h", body: "b", cta, hashtags: [] } });
  assertEquals(parseNarrative(raw("", "Et vous, lequel part en dernier ?")).caption.cta, "Et vous, lequel part en dernier ?");
  assertEquals(parseNarrative(raw("Dis-moi en commentaire.", "Et vous, lequel part en dernier ?")).caption.cta, "Dis-moi en commentaire.");
  assertEquals(parseNarrative(raw("", "Fin affirmée.")).caption.cta, "");
});
