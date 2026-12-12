import { matchFinalPhotos, photoMatchReserveMs } from "./final-photo-match.ts";
// Tests du contrat checkQuota → callAnthropic → logUsage pour carousel-ai.
// La logique métier (prompts, gates, correction) reste non testée ici : ce fichier
// vérifie uniquement l'ORCHESTRATION — quota bloque avant l'IA, l'IA réussie
// déclenche logUsage avec les bons arguments, un échec IA ne loggue jamais.
// On injecte de faux comportements via `_deps` (seam d'injection de dépendances,
// cf. index.ts) : aucun appel réseau réel (Supabase, Anthropic) n'est effectué.
//
// Lancer : deno test --allow-env --allow-read supabase/functions/carousel-ai/index_test.ts

import {
  assert,
  assertEquals,
  assertExists,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { AnthropicError, HAIKU_MODEL } from "../_shared/anthropic.ts";
import { progressionReceipt, progressionJudgeCallMs, PROGRESSION_FORMAT_RETRY_MS } from "../_shared/carousel-progression.ts";
import { handleRequest, _deps, normalizeSlideType, writerTimeoutMs } from "./index.ts";
import { normalizeOverlayPosition } from "./shared.ts";
import { QUESTIONS_ADDRESS_OVERRIDE } from "./questions-address.ts";
import { createContinuousNarrative } from "./continuous-narrative.ts";

Deno.test("prose continue : photos directes observées et refus photo conservé sans débit",async()=>{
  resetDeps();_deps.prepareNarrative=createContinuousNarrative;
  let debits=0;_deps.logUsage=(async()=>{debits++;}) as any;
  _deps.callCarouselWriter=async(o)=>{
    const blocks=o.messages[0].content as any[];
    assert(blocks.some(b=>b.type==="image"&&b.source.data==="aGVsbG8="));
    return JSON.stringify({photo_mismatch:{reason:"Le sujet promet un meuble absent des photos."}});
  };
  const oldFetch=globalThis.fetch;
  globalThis.fetch=(()=>Promise.resolve(new Response("{}",{status:503}))) as typeof fetch;
  try{
    const response=await handleRequest(makeHooksRequest({type:"express_full",carousel_type:"photo",slide_count:4,scenario_origin:"automatic",photos:[{base64:"aGVsbG8="}],deepening_answers:{fait:"Mon meuble"}}));
    assertEquals((await response.json()).error,"photo_mismatch");assertEquals(debits,0);
  }finally{globalThis.fetch=oldFetch;resetDeps();}
});

// SUPABASE_URL / SERVICE_ROLE_KEY ne sont jamais lus (checkQuota/logUsage/runPipeline
// sont TOUJOURS mockés via _deps dans ces tests), mais on pose des valeurs factices
// par prudence — même patron que plan-limiter_test.ts.
Deno.env.set("SUPABASE_URL", "http://localhost");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test");

const TEST_USER_ID = "test-user-1";
async function verdict(doc:any, issues:string[]=[]){return {...await progressionReceipt(doc,"completed"),verdict:issues.length?"needs_repair" as const:"acceptable" as const,issues};}
// Exercise the actual three handlers; only external services are faked.
for (const qualityMax of [false, true]) for (const variant of ["text", "mix", "photo"]) for (const news of [undefined, "ACTUALITÉ_TEST : annonce fournie sans résultat mesuré."]) Deno.test(`révision contextuelle branchée de bout en bout : ${variant}, actu=${!!news}, Max=${qualityMax}`, async () => {
  resetDeps();
  let researched = "";
  _deps.fetchDepthMaterial = (async (o: any) => { researched = o.subject; return "MATIÈRE_RECHERCHE_TEST : un mécanisme documenté du sujet, avec un fait sourcé (Source, 2025), assez long pour être gardé."; }) as any;
  const draft = { slides: [
    { slide_number: 1, slide_type: "text_only", title: "Les retours sur la maquette", body: "Une réponse commune permet de choisir entre les demandes." },
    { slide_number: 2, slide_type: "text_only", title: "Quand les retours se contredisent", body: "Les demandes se contredisent. C'est un signal, pas un accident." },
    { slide_number: 3, slide_type: "text_only", title: "Avant de reprendre le fichier", body: "Je te demande de choisir entre les demandes." },
    { slide_number: 4, slide_type: "text_only", title: "La réponse commune", body: "J'attends votre réponse avant de modifier la maquette." },
  ], caption: { body: "Les retours arrivent par e-mail.", hashtags: [] } };
  _deps.callAnthropic = (async (options: any, sink: any) => {
    assertEquals(options.model, qualityMax ? "claude-fable-5-2" : "claude-opus-5-5");
    Object.assign(sink, { model: options.model, total_tokens: 30 });
    const prompt = options.system + JSON.stringify(options.messages) + JSON.stringify(options.tool);
    for (const contradiction of ["ARC NARRATIF OBLIGATOIRE", "MÉCANISME INVISIBLE", "CROYANCE SOUS-JACENTE", "AU MOINS 1 analogie", "30-50 mots MINIMUM", "le retournement FORMULÉ", "finale=dernière slide uniquement (question ouverte)", "Mieux vaut une généralisation honnête", "ce que ce mouvement révèle", "cf. DEPTH_LAYER_DUAL"]) {
      assert(!prompt.includes(contradiction), `Contradiction dans le prompt réellement envoyé : ${contradiction}`);
    }
    assert(prompt.includes("Une explication descriptive et une liste utile sont légitimes"));
    assert(prompt.includes("Construis d'abord le propos entier"));
    assert(prompt.includes("ce qu'elle reprend de la précédente"));
    assert(prompt.includes("Retours par e-mail"));
    assert(prompt.includes("MATIÈRE_RECHERCHE_TEST"), "la recherche nourrit aussi la rédaction avec une actu");
    if (news) { assert(researched.includes("ACTUALITÉ_TEST")); assert(prompt.includes("ACTUALITÉ_TEST")); assert(prompt.includes("L'angle choisi (accroche et développement) est la thèse du carrousel")); }
    return JSON.stringify(draft);
  }) as any;
  const previousFetch = globalThis.fetch, key = Deno.env.get("ANTHROPIC_API_KEY");
  Deno.env.set("ANTHROPIC_API_KEY", "test-no-network");
  let reviews = 0;
  let finalJudged=false;
  _deps.reviewThread=async(doc:any)=>{assertEquals(doc.slides[1].body,"Les demandes se contredisent.");finalJudged=true;return verdict(doc);};
  globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
    const request = init?.body ? JSON.parse(String(init.body)) : {};
    let text = "{}";
    const isReview = request.tools?.[0]?.name === "review_carousel_fields";
    if (isReview) {
      assert(String(request.system?.[0]?.text).includes("révision éditoriale de ce carrousel"));
      assertEquals(_url, "https://api.anthropic.com/v1/messages");
      assertEquals(request.model, "claude-opus-5-5");
      reviews++;
      const message = request.messages[0].content;
      assert(message.includes("BRIEF ACTUEL PRIORITAIRE"));
      assert(message.includes("CONTEXTE_PHOTO_CONSERVÉ"));
      assert(message.includes("Attendre une réponse commune"));
      assert(message.includes("FIL CONFIRMÉ À PRÉSERVER : FIL_VALIDÉ"));
      assert(message.includes("STRUCTURE CHOISIE À PRÉSERVER : PLAN_VALIDÉ"));
      assert(request.system[0].text.includes("RELECTURE DE L'ENSEMBLE AVANT LES CHAMPS"));
      const sequence = JSON.parse(message.split("SÉQUENCE DES SLIDES (repères de lecture uniquement, non modifiables) :\n")[1].split("\nCHAMPS ÉDITABLES")[0]);
      assertEquals(sequence.length, 4);
      assertEquals(sequence[1].field_ids, ["slides.1.title", "slides.1.body"]);
      const fields = JSON.parse(message.split("CHAMPS ÉDITABLES DANS L'ORDRE DU CARROUSEL :\n")[1]);
      text = JSON.stringify({ reviews: fields.map((f: any) => {
        const before = " C'est un signal, pas un accident.";
        return { field_id: f.field_id, decision: f.text.includes(before) ? "edit" : "keep", reason: "analyse du rôle du passage", edits: f.text.includes(before) ? [{ before, after: "" }] : [] };
      }) });
    }
    if (isReview) return Promise.resolve(new Response(JSON.stringify({ model: "claude-opus-5-5", stop_reason: "tool_use", content: [{ type: "tool_use", name: "review_carousel_fields", input: JSON.parse(text) }], usage: { input_tokens: 1, output_tokens: 1 } })));
    return Promise.resolve(new Response(JSON.stringify({ content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } })));
  }) as typeof fetch;
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: variant, quality_max: qualityMax, news_context: news, photo_contexts: [{ context: "CONTEXTE_PHOTO_CONSERVÉ : trois demandes reçues par e-mail." }], slide_count: 4, narrative_thread: "FIL_VALIDÉ", content_structure: "PLAN_VALIDÉ", deepening_answers: { faits: "Retours par e-mail. Attendre une réponse commune avant la modification de la maquette." } }));
    assertEquals(res.status, 200);
    const output = await res.json();
    assertEquals(output.writer, { version: "opus55-fable52-medium-v3", model: qualityMax ? "claude-fable-5-2" : "claude-opus-5-5", effort: "medium" });
    assertEquals(typeof output.content, "string");
    const parsed = JSON.parse(output.content.match(/\{[\s\S]*\}/)[0]);
    assertEquals(parsed.slides[1].body, "Les demandes se contredisent.");
    assertEquals(parsed.slides.length, 4);
    assertEquals(parsed.editorial_review.status, "reviewed");
    // Une seule relecture : ses retouches ne sont plus revérifiées par une 2e passe (30/09).
    assertEquals(parsed.editorial_review.pass, 1);
    assertEquals(parsed.editorial_review.model, "claude-opus-5-5");
    assertEquals(parsed.editorial_review.version, "connected-sequence-opus55-medium-v10");
    assertEquals(parsed.editorial_review.total_usage.total_tokens, 2);
    assertEquals(reviews, 1);
    assert(finalJudged,"le juge lit après les retouches finales");
  } finally {
    globalThis.fetch = previousFetch;
    if (key === undefined) Deno.env.delete("ANTHROPIC_API_KEY"); else Deno.env.set("ANTHROPIC_API_KEY", key);
  }
});
const TEST_WORKSPACE_ID = "11111111-1111-1111-1111-111111111111";
// Visite du 08/10 : « Photos brutes » affichait « Contrôle rédactionnel : 60/100 »,
// note des slides que l'app efface. Avec photos_only, la note juge la légende seule.
for (const photosOnly of [false, true]) Deno.test(`photo : note rédactionnelle, photos_only=${photosOnly}`, async () => {
  resetDeps();
  const tic = "Ce n'est pas un hasard. C'est un choix.";
  const draft = { slides: [1, 2, 3].map((n) => ({ slide_number: n, slide_type: "photo_full", photo_index: n, overlay_text: `${tic} Passage ${n}.` })),
    caption: { body: "Je fabrique mes savons à la main, en petites séries.", hashtags: [] } };
  let judged = 0, templateCalls = 0;
  _deps.callAnthropic = (async (o: any, sink: any) => {
    Object.assign(sink, { model: o.model, total_tokens: 3 });
    if (String(o.system).includes("GABARIT VISUEL")) templateCalls++;
    return JSON.stringify(draft);
  }) as any;
  _deps.reviewThread = async (doc: any) => { judged++; return verdict(doc); };
  const previousFetch = globalThis.fetch, key = Deno.env.get("ANTHROPIC_API_KEY");
  Deno.env.set("ANTHROPIC_API_KEY", "test-no-network");
  globalThis.fetch = ((_u: unknown, init?: RequestInit) => {
    if (String(init?.body ?? "").includes("GABARIT VISUEL")) templateCalls++;
    return Promise.resolve(new Response(JSON.stringify({ content: [{ type: "text", text: "{}" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } })));
  }) as typeof fetch;
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: "photo", slide_count: 3, photo_contexts: [{ context: "a" }, { context: "b" }, { context: "c" }], ...(photosOnly ? { photos_only: true } : {}) }));
    assertEquals(res.status, 200);
    const parsed = JSON.parse((await res.json()).content.match(/\{[\s\S]*\}/)[0]);
    if (photosOnly) {
      assertEquals(parsed.quality_check.scored_on, "caption_only");
      assertEquals(parsed.quality_check.reversal_negation_count, 0);
      // 09/10 : le texte des slides est vidé dès l'écriture ; ni juge du fil,
      // ni gabarits, ni couverture ; la légende reste.
      assertEquals(judged, 0);
      assertEquals(templateCalls, 0);
      assert(parsed.slides.every((sl: any) => sl.overlay_text === null && sl.title === "" && sl.body === "" && sl.slide_type === "photo_full"));
      assertEquals(parsed.caption.body, draft.caption.body);
      assertEquals(parsed.progression_review.reason, "pure-photo-no-text");
      assertEquals(parsed.structure_warnings, []);
    } else {
      assertEquals(parsed.quality_check.scored_on, undefined);
      assertEquals(judged, 1);
      assert(templateCalls > 0, "mode photo normal : la mise en page tourne toujours");
      assert(parsed.slides.some((sl: any) => String(sl.overlay_text || "").includes("Passage")));
    }
  } finally {
    globalThis.fetch = previousFetch;
    if (key === undefined) Deno.env.delete("ANTHROPIC_API_KEY"); else Deno.env.set("ANTHROPIC_API_KEY", key);
  }
});

for(const qualityMax of [false, true]) Deno.test(`writer quota and usage, hooks/slides, Max=${qualityMax}`, async () => {
  for(const type of ["hooks", "slides"]) {
    resetDeps();
    const order: string[] = [];
    let category = "", logged: any[] = [];
    const checked: string[] = [];
    _deps.checkQuota = (async (_id: string, cat: string) => { category = cat; checked.push(cat); if (cat !== "quality_max") order.push("quota"); return { allowed: true, plan: "outil" }; }) as any;
    _deps.callCarouselWriter = (async (options: any, sink: any) => {
      order.push("writer");
      assertEquals(options.model, qualityMax ? "claude-fable-5-2" : "claude-opus-5-5");
      Object.assign(sink, { model: options.model, total_tokens: 123 });
      return JSON.stringify(type === "hooks" ? { hooks: [] } : { slides: [], caption: {} });
    }) as any;
    _deps.logUsage = (async (...args: any[]) => { order.push("usage"); logged = args; }) as any;
    const res = await handleRequest(makeHooksRequest({ type, quality_max: qualityMax }));
    await res.text();
    assertEquals(res.status, 200);
    assertEquals(order, ["quota", "writer", "usage"]);
    // Grille 01/10/2026 : un carrousel rédigé (slides) = 1 unité `carousel`,
    // Qualité Max compris ; les accroches restent en `content`. Qualité Max
    // ajoute seulement un contrôle d'accès `quality_max` AVANT le quota.
    const expected = type === "slides" ? "carousel" : "content";
    assertEquals(category, expected);
    assertEquals(checked, qualityMax ? ["quality_max", expected] : [expected]);
    assertEquals(logged[1], expected);
    assertEquals(logged[3], 123);
    assertEquals(logged[4], qualityMax ? "claude-fable-5-2" : "claude-opus-5-5");
    assertEquals(logged[5], TEST_WORKSPACE_ID);
  }
});
for (const [userId, expected] of [[TEST_USER_ID, "claude-opus-5-5"], ["52e6c03c-a7de-4c20-9b4a-276751f976e8", "claude-opus-5"]] as const) Deno.test(`writer_bench (back to Opus 5) honoured only for the QA account (${expected})`, async () => {
  resetDeps();
  _deps.runPipeline = (async () => ({ ok: true, userId, supabase: makeFakeSupabase(userId) as any, corsHeaders: {}, quota: null })) as any;
  let model = "";
  _deps.callCarouselWriter = (async (options: any, sink: any) => {
    model = options.model;
    Object.assign(sink, { model: options.model, total_tokens: 1 });
    return JSON.stringify({ hooks: [] });
  }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "hooks", writer_bench: "claude-opus-5" }));
  await res.text();
  assertEquals(res.status, 200);
  assertEquals(model, expected);
});
// 04/10/2026 : 3 rédactions sur 8 coupées à 120 s fixes en prod. La rédaction
// texte suit désormais le budget global : fin au plus tard 240 s après le début
// de la requête, jamais moins de 120 s ; les réparations gardent leur plafond.
Deno.test("délai de rédaction calé sur le budget global de la requête", () => {
  assertEquals(writerTimeoutMs(0, 0), 240_000);
  assertEquals(writerTimeoutMs(0, 30_000), 210_000);
  assertEquals(writerTimeoutMs(0, 150_000), 120_000);
});
for (const type of ["express_full", "slides", "hooks"]) Deno.test(`rédaction ${type} : plus de coupure à 120 s, réparation inchangée`, async () => {
  resetDeps();
  const timeouts: number[] = [];
  _deps.callCarouselWriter = (async (options: any, sink: any) => {
    timeouts.push(options.abortTimeoutMs);
    Object.assign(sink, { model: options.model, total_tokens: 1 });
    // Toute relance éventuelle (réparation) garde son propre plafond de 120 s.
    return JSON.stringify(type === "hooks" ? { hooks: [] } : { slides: [{ slide_number: 1, slide_type: "text_only", title: "Une seule", body: "Une seule slide." }], caption: {} });
  }) as any;
  _deps.callAnthropic = (async (_o: any, sink: any) => { Object.assign(sink, { total_tokens: 0 }); return "{}"; }) as any;
  const res = await handleRequest(makeHooksRequest({ type, carousel_type: "storytelling", slide_count: 6 }));
  await res.text();
  assertEquals(res.status, 200);
  assert(timeouts[0] > 200_000 && timeouts[0] <= 240_000, `rédaction : ${timeouts[0]}`);
  for (const t of timeouts.slice(1)) assert(t <= 120_000, `réparation : ${t}`);
});
Deno.test("Max quota denial never calls writer or bills usage", async () => {
  resetDeps();
  _deps.checkQuota = (async (_id: string, category: string) => { assertEquals(category, "quality_max"); return { allowed: false, plan: "free", reason: "quality_max" }; }) as any;
  _deps.callCarouselWriter = (async () => { throw new Error("FORBIDDEN"); }) as any;
  _deps.logUsage = (async () => { throw new Error("FORBIDDEN"); }) as any;
  const res = await handleRequest(makeHooksRequest({ quality_max: true }));
  assertEquals(res.status, 429);
  await res.text();
});
Deno.test("Mes slides never uses new writer, preserves authored text", async () => {
  resetDeps();
  _deps.callCarouselWriter = (async () => { throw new Error("FORBIDDEN"); }) as any;
  _deps.checkQuota = (async () => { throw new Error("FORBIDDEN"); }) as any;
  _deps.logUsage = (async () => { throw new Error("FORBIDDEN"); }) as any;
  const slides = [{ slide_number: 1, slide_type: "text_only", title: "Mon titre", body: "C'est un signal, pas un accident." }];
  const res = await handleRequest(makeHooksRequest({ type: "assign_templates", quality_max: true, slides }));
  assertEquals(res.status, 200);
  const out = await res.json();
  assertEquals(out.result.slides[0].title, slides[0].title);
  assertEquals(out.result.slides[0].body, slides[0].body);
});

/**
 * Client fictif : un propriétaire explicite pour TEST_WORKSPACE_ID et des tables
 * de marque vides. Un contexte autorisé vide reste un scénario de génération valide.
 * Les cas refusés/échoués sont testés séparément, sans repli personnel implicite.
 * Pas de fichier partagé — chaque *_test.ts du repo est autonome par convention.
 */
function makeFakeSupabase(ownerId: string = TEST_USER_ID) {
  // deno-lint-ignore no-explicit-any
  function builder(table?: string): any {
    // deno-lint-ignore no-explicit-any
    const b: any = {};
    b.select = () => b;
    const filters: Record<string, unknown> = {};
    b.eq = (column: string, value: unknown) => { filters[column] = value; return b; };
    b.neq = () => b;
    b.gte = () => b;
    b.lte = () => b;
    b.contains = () => b;
    b.order = () => b;
    b.limit = () => b;
    b.in = () => b;
    b.is = () => b;
    b.single = () => Promise.resolve({ data: null, error: null });
    b.maybeSingle = () => {
      const owner = { workspace_id: TEST_WORKSPACE_ID, user_id: ownerId, role: "owner" };
      const matchesOwner = table === "workspace_members" && Object.entries(filters).every(([key, value]) => owner[key as keyof typeof owner] === value);
      return Promise.resolve({ data: matchesOwner ? owner : null, error: null });
    };
    b.insert = () => Promise.resolve({ data: null, error: null });
    b.update = () => b;
    b.delete = () => b;
    b.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
    return b;
  }
  return {
    from: (table?: string) => builder(table),
    rpc: () => Promise.resolve({ data: null, error: null }),
    auth: { getUser: () => Promise.resolve({ data: { user: { id: TEST_USER_ID } }, error: null }) },
  };
}

/** Réinitialise TOUS les champs de `_deps` avant chaque test (état de module partagé). */
function resetDeps() {
  // Réécriture automatique du fil : coupée en ligne depuis le 27/11/2026, rallumée ici
  // pour que les tests de la réécriture gardent leur sens (le test « coupée » la remet à false).
  _deps.autoThreadRepair = true;
  // Trace des refus de validation : muette par défaut (aucun réseau).
  _deps.noterRefusValidation = async () => {};
  _deps.matchPhotos = async (doc) => doc;
  // Photos libres de droit coupées par défaut (aucun réseau).
  _deps.stockAmbient = async (doc: any) => doc;
  _deps.prepareNarrative = async () => null;
  // Derniers contenus de la marque : aucun par défaut (aucun réseau).
  _deps.fetchRecentTexts = async () => [];
  // Accroches déjà écrites sur le sujet : aucune par défaut (aucun réseau).
  _deps.fetchHooks = async () => [];
  // Recherche « creuser le sujet » coupée par défaut (aucun réseau).
  _deps.fetchDepthMaterial = async () => "";
  // Compte rendu du plan : rien en base par défaut (aucun réseau).
  _deps.logPlan = async () => {};
  _deps.callCarouselWriter = ((options: any, sink: any) => _deps.callAnthropic(options, sink)) as any;
  // Juge du fil neutralisé par défaut (aucun réseau) ; les tests du fil le remplacent.
  _deps.reviewThread = (async (doc:any) => verdict(doc)) as any;
  _deps.runPipeline = (async () => ({
    ok: true,
    userId: TEST_USER_ID,
    // deno-lint-ignore no-explicit-any
    supabase: makeFakeSupabase() as any,
    corsHeaders: {},
    quota: null,
    // deno-lint-ignore no-explicit-any
  })) as any;
  // deno-lint-ignore no-explicit-any
  _deps.checkQuota = (async () => ({ allowed: true, plan: "free" })) as any;
  // deno-lint-ignore no-explicit-any
  _deps.logUsage = (async () => {}) as any;
  _deps.callAnthropic = (async () => {
    throw new Error("_deps.callAnthropic non configuré pour ce test");
    // deno-lint-ignore no-explicit-any
  }) as any;
}

function makeHooksRequest(overrides: Record<string, unknown> = {}): Request {
  const body = {
    type: "hooks",
    carousel_type: "storytelling",
    subject: "Sujet de test",
    objective: "engagement",
    workspace_id: TEST_WORKSPACE_ID,
    ...overrides,
  };
  return new Request("http://localhost/carousel-ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

for (const requested of ["linkedin", "instagram", undefined]) {
  for (const hasSpecificPersona of [true, false]) {
    Deno.test(`persona carrousel : ${requested || "défaut"}, spécifique=${hasSpecificPersona}`, async () => {
      resetDeps();
      const sb = makeFakeSupabase();
      const from = sb.from;
      sb.from = (table?: string) => {
        const b = from(table);
        if (table === "persona") {
          let chosen: any = null;
          b.contains = (_column: string, channels: string[]) => {
            chosen = hasSpecificPersona ? { step_1_frustrations: `PUBLIC_${channels[0]}` } : null;
            return b;
          };
          b.eq = (column: string) => {
            if (column === "is_primary") chosen = { step_1_frustrations: "PUBLIC_PRINCIPAL" };
            return b;
          };
          b.maybeSingle = () => Promise.resolve({ data: chosen, error: null });
        }
        return b;
      };
      _deps.runPipeline = (async () => ({ ok: true, userId: TEST_USER_ID, supabase: sb, corsHeaders: {}, quota: null })) as any;
      let prompt = "";
      _deps.callAnthropic = (async (options: any) => {
        prompt = options.system;
        return JSON.stringify({ hooks: [{ text: "Accroche fictive" }] });
      }) as any;
      const response = await handleRequest(makeHooksRequest({ channel: requested }));
      await response.text();
      assertEquals(response.status, 200);
      assertEquals(prompt.includes(hasSpecificPersona ? `PUBLIC_${requested || "instagram"}` : "PUBLIC_PRINCIPAL"), true);
    });
  }
}

// ---------- Test 1 : quota épuisée bloque avant l'appel IA ----------

Deno.test("quota épuisée bloque avant l'appel IA (429 limit_reached, callAnthropic jamais appelé, logUsage jamais appelé)", async () => {
  resetDeps();

  _deps.checkQuota = (async () => ({
    allowed: false,
    plan: "free",
    reason: "total",
    message: "quota épuisé",
    // deno-lint-ignore no-explicit-any
  })) as any;

  // Poison pill : si le code appelle quand même l'IA malgré le quota refusé, le
  // test échoue bruyamment plutôt que de laisser passer une régression silencieuse.
  _deps.callAnthropic = (async () => {
    throw new Error("callAnthropic ne doit jamais être appelé quand le quota est épuisé");
    // deno-lint-ignore no-explicit-any
  }) as any;

  let logUsageCalled = false;
  // deno-lint-ignore no-explicit-any
  _deps.logUsage = (async () => {
    logUsageCalled = true;
  }) as any;

  const res = await handleRequest(makeHooksRequest());

  assertEquals(res.status, 429);
  const bodyJson = await res.json();
  assertEquals(bodyJson.error, "limit_reached");
  assertEquals(logUsageCalled, false);
});

// ---------- Test 2 : quota disponible → IA puis logUsage, contrat frontend respecté ----------

Deno.test("quota disponible → appelle l'IA puis logUsage avec les bons arguments, renvoie { content }", async () => {
  resetDeps();

  _deps.checkQuota = (async () => ({
    allowed: true,
    plan: "free",
    remaining: 5,
    // deno-lint-ignore no-explicit-any
  })) as any;

  const fakeAiContent = JSON.stringify({ hooks: [{ id: "A", text: "Hook de test", word_count: 3, style: "curiosité" }] });
  // deno-lint-ignore no-explicit-any
  _deps.callAnthropic = (async () => fakeAiContent) as any;

  // deno-lint-ignore no-explicit-any
  let logUsageArgs: any[] | null = null;
  _deps.logUsage = (async (...args: unknown[]) => {
    logUsageArgs = args;
    // deno-lint-ignore no-explicit-any
  }) as any;

  const res = await handleRequest(makeHooksRequest());

  assertEquals(res.status, 200);
  const bodyJson = await res.json();
  // Contrat frontend de ce endpoint : { content: "<string>" } — cf. runGenerationAndRespond
  // dans index.ts (`new Response(JSON.stringify({ content }), ...)`).
  assertEquals(typeof bodyJson.content, "string");
  assertEquals(bodyJson.content, fakeAiContent);

  assertExists(logUsageArgs);
  const args = logUsageArgs as unknown as unknown[];
  // logUsage(userId, category, actionType, tokensUsed, modelUsed, workspaceId)
  assertEquals(args[0], TEST_USER_ID);
  assertEquals(args[1], "content"); // "hooks" n'est pas dans la liste "suggestion" → catégorie "content"
  assertEquals(args[2], "carousel_hooks");
  assertEquals(args[5], TEST_WORKSPACE_ID);
});

// ---------- Test 3 : échec de l'appel IA → logUsage n'est jamais appelé ----------

Deno.test("échec de l'appel IA → logUsage n'est jamais appelé, l'erreur est reflétée dans la réponse", async () => {
  resetDeps();

  _deps.checkQuota = (async () => ({
    allowed: true,
    plan: "free",
    remaining: 5,
    // deno-lint-ignore no-explicit-any
  })) as any;

  // deno-lint-ignore no-explicit-any
  _deps.callAnthropic = (async () => {
    throw new AnthropicError("erreur simulée", 500);
    // deno-lint-ignore no-explicit-any
  }) as any;

  let logUsageCalled2 = false;
  // deno-lint-ignore no-explicit-any
  _deps.logUsage = (async () => {
    logUsageCalled2 = true;
  }) as any;

  const res = await handleRequest(makeHooksRequest());

  // Le catch d'AnthropicError dans handleRequest remonte e.status tel quel (cf.
  // index.ts : `status: e.status >= 400 && e.status < 600 ? e.status : 500`).
  assertEquals(res.status, 500);
  const bodyJson = await res.json();
  assertEquals(bodyJson.error, "erreur simulée");
  assertEquals(logUsageCalled2, false);
});

// ---------- Tests 4-5 : rappel anti-refus (photo_mismatch) dans le SYSTEM des chemins vision ----------
// Bug live 17/08 : sans description utilisateur, le modèle refusait des photos
// pour des motifs interdits (univers de marque, esthétique, identité) lus dans
// le CONTEXTE BRANDING du system — l'interdit ne vivait que dans la description
// du tool, rencontrée trop tard. Le rappel doit être dans le system quand des
// photos partent en vision, et SEULEMENT là (les chemins sans photos n'ont pas
// à traîner un bloc sur des photos inexistantes).

// Marqueur du bloc PHOTO_MISMATCH_SYSTEM_REMINDER (cf. index.ts).
const REMINDER_MARKER = "TU GÉNÈRES, TU NE JUGES PAS";

function makeMixPhotosRequest(): Request {
  const body = {
    type: "express_full",
    carousel_type: "mix",
    subject: "Qui je suis : le visage derrière la marque",
    objective: "engagement",
    workspace_id: TEST_WORKSPACE_ID,
    // Coupe la recherche « creuser le sujet » (fetchDepthMaterial ferait un
    // appel réseau réel hors de _deps).
    deepening_answers: { anecdote: "réponse de test" },
    photos: [{ base64: "aGVsbG8=", mimeType: "image/jpeg" }],
  };
  return new Request("http://localhost/carousel-ai", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

Deno.test("mix avec photos : rappel anti-refus dans le system, photo_mismatch remonté sans logUsage", async () => {
  resetDeps();

  let capturedSystem = "";
  // deno-lint-ignore no-explicit-any
  _deps.callAnthropic = (async (params: any) => {
    if (params?.tool?.name === "plan_envisage") return "{}"; // plan envisagé : hors sujet ici
    if (!capturedSystem) capturedSystem = String(params?.system ?? "");
    // Refus structuré : le handler doit court-circuiter AVANT correction/gates
    // (aucun autre appel IA) et ne JAMAIS débiter.
    return JSON.stringify({ photo_mismatch: { reason: "Refus simulé pour le test." } });
    // deno-lint-ignore no-explicit-any
  }) as any;

  let logUsageCalled = false;
  // deno-lint-ignore no-explicit-any
  _deps.logUsage = (async () => {
    logUsageCalled = true;
  }) as any;

  const res = await handleRequest(makeMixPhotosRequest());

  assertEquals(res.status, 200); // 200 volontaire : l'erreur structurée passe par le corps
  const bodyJson = await res.json();
  assertEquals(bodyJson.error, "photo_mismatch");
  assert(
    capturedSystem.includes(REMINDER_MARKER),
    "le rappel anti-refus doit être injecté dans le message system du chemin vision mix",
  );
  assert(
    capturedSystem.includes("PAS à juger les photos"),
    "le rappel doit neutraliser explicitement le CONTEXTE BRANDING comme motif de refus",
  );
  // Verrous v2 (retest live 17/08 : le refus se coulait dans l'exception en lisant
  // « mon univers » comme une promesse de montrer l'univers de marque).
  assert(
    capturedSystem.includes("Un sujet identitaire ou abstrait"),
    "le rappel doit interdire le refus sur les sujets identitaires/abstraits",
  );
  assert(
    capturedSystem.includes("ne justifie JAMAIS un refus global"),
    "le rappel doit imposer d'écarter une photo plutôt que de tout refuser",
  );
  assertEquals(logUsageCalled, false);
});

Deno.test("structure_proposal : rappel anti-refus présent avec photos, absent sans photos", async () => {
  resetDeps();

  const capturedSystems: string[] = [];
  // deno-lint-ignore no-explicit-any
  _deps.callAnthropic = (async (params: any) => {
    capturedSystems.push(String(params?.system ?? ""));
    return JSON.stringify({
      strategic_rationale: "ok",
      narrative_thread: "récit de test",
      slides: [{ slide_number: 1, role: "hook", title_suggestion: "Titre", strategic_note: "note" }],
      total_slides: 1,
      carousel_type: "mix",
    });
    // deno-lint-ignore no-explicit-any
  }) as any;

  const makeStructureRequest = (withPhotos: boolean) =>
    new Request("http://localhost/carousel-ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "structure_proposal",
        carousel_type: "mix",
        subject: "Sujet de test",
        workspace_id: TEST_WORKSPACE_ID,
        ...(withPhotos ? { photos: [{ base64: "aGVsbG8=", mimeType: "image/jpeg" }] } : {}),
      }),
    });

  const resWith = await handleRequest(makeStructureRequest(true));
  assertEquals(resWith.status, 200);
  assertExists((await resWith.json()).result);

  const resWithout = await handleRequest(makeStructureRequest(false));
  assertEquals(resWithout.status, 200);
  assertExists((await resWithout.json()).result);

  assertEquals(capturedSystems.length, 2);
  assert(capturedSystems[0].includes(REMINDER_MARKER), "avec photos : rappel attendu dans le system");
  assert(!capturedSystems[1].includes(REMINDER_MARKER), "sans photos : pas de rappel (aucune photo à juger)");
});

// R4: exercise the actual handler after context failure, including usage boundaries.
for (const failedTable of ["workspace_members", "brand_profile"]) Deno.test(`context ${failedTable} failure stops carousel writer and billing`, async () => {
  resetDeps();
  const sb = makeFakeSupabase(), from = sb.from;
  sb.from = (table?: string) => {
    const b = from(table);
    if (table === failedTable) {
      b.maybeSingle = () => Promise.resolve({data: null, error: {message: "PRIVATE R4 diagnostic"}});
    }
    return b;
  };
  _deps.runPipeline = (async () => ({ok: true, userId: TEST_USER_ID, supabase: sb, corsHeaders: {}, quota: null})) as any;
  let writer = 0, usage = 0;
  _deps.callAnthropic = (async () => {writer++; return "{}";}) as any;
  _deps.logUsage = (async () => {usage++;}) as any;
  const response = await handleRequest(makeHooksRequest());
  assertEquals(response.status, 500);
  const body = await response.text();
  assert(!body.includes("PRIVATE R4"));
  assertEquals(writer, 0);
  assertEquals(usage, 0);
});
Deno.test("inaccessible workspace never becomes a personal carousel generation", async () => {
  resetDeps();
  let writer = 0, usage = 0;
  _deps.callAnthropic = (async () => {writer++; return "{}";}) as any;
  _deps.logUsage = (async () => {usage++;}) as any;
  const response = await handleRequest(makeHooksRequest({workspace_id: "22222222-2222-2222-2222-222222222222"}));
  assertEquals(response.status, 500);
  await response.text();
  assertEquals(writer, 0);
  assertEquals(usage, 0);
});

for (const repair of ['success', 'short', 'failure']) Deno.test(`texte incomplet : réparation bornée ${repair}, reçu conservé`, async () => {
  resetDeps();
  const oldFetch = globalThis.fetch, key = Deno.env.get('ANTHROPIC_API_KEY');
  Deno.env.set('ANTHROPIC_API_KEY', 'synthetic-no-network');
  let reviews = 0, writes = 0, logged: any[] = [];
  globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
    const req = JSON.parse(String(init?.body || '{}'));
    if (req.tools?.[0]?.name === 'review_carousel_fields') {
      reviews++;
      const fields = JSON.parse(req.messages[0].content.split("CHAMPS ÉDITABLES DANS L'ORDRE DU CARROUSEL :\n")[1]);
      const text = JSON.stringify({reviews: fields.map((f: any) => ({field_id:f.field_id,decision:'keep',reason:'Texte situé et utile',edits:[]}))});
      return Promise.resolve(new Response(JSON.stringify({model:'claude-opus-5-5',stop_reason:'tool_use',content:[{type:'tool_use',name:'review_carousel_fields',input:JSON.parse(text)}],usage:{input_tokens:1,output_tokens:1}})));
    }
    return Promise.resolve(new Response(JSON.stringify({content:[{type:'text',text:'{}'}],stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1}})));
  }) as typeof fetch;
  const full = {slides:[{slide_number:1,title:'8 erreurs à expliquer',body:'',role:'hook'}, ...Array.from({length:8},(_,i)=>({slide_number:i+2,title:`${i+1}. Une erreur précise`,body:'Une explication située qui aide à choisir le prochain geste.',role:'erreur'})),{slide_number:10,title:'Choisis ton prochain geste',body:'Relis un contenu pour vérifier son objectif.',role:'conclusion'}],caption:{body:'Une légende fidèle au sujet.'}};
  const short = { ...full, slides: full.slides.slice(0,7) };
  _deps.callCarouselWriter = (async (opts: any, sink: any) => {
    writes++; Object.assign(sink,{model:opts.model,input_tokens:10,output_tokens:20,total_tokens:30});
    if (writes===2) { assert(opts.messages[0].content.includes('DÉFAUTS STRUCTURELS')); if(repair==='failure') throw Error('synthetic failure'); }
    return JSON.stringify(writes===2 && repair==='success' ? full : short);
  }) as any;
  _deps.logUsage = (async (...args: any[])=>{logged=args;}) as any;
  try {
    const res = await handleRequest(makeHooksRequest({type:'express_full',carousel_type:'text',subject:'8 erreurs de communication',slide_count:10,deepening_answers:{faits:'Développe chaque erreur distinctement.'}}));
    assertEquals(res.status,200);
    const out = await res.json(), parsed=JSON.parse(out.content);
    // 60 = deux passes de rédaction ; +2 = l'étage de schémas après l'écriture (03/10/2026).
    assertEquals(writes,2); assertEquals(logged[3],62); assert(reviews>0);
    assertEquals(parsed.slides.length,repair==='success'?10:7);
    assertEquals(parsed.structure_warnings.length===0,repair==='success');
    assertEquals(parsed.slides[1].body,full.slides[1].body);
  } finally { globalThis.fetch=oldFetch; if(key===undefined)Deno.env.delete('ANTHROPIC_API_KEY');else Deno.env.set('ANTHROPIC_API_KEY',key); }
});

// Final progression: all variants, bounded repair, unavailable status, deadlines and invariants.
for(const variant of ["text","photo","mix"]) for(const outcome of ["acceptable","repair","same","reordered","unavailable","invalid","time-budget","late-repair","too-late-repair"]) Deno.test(`progression finale ${variant} / ${outcome}`,async()=>{
  resetDeps();
  const oldFetch=globalThis.fetch,now=Date.now;let offset=0;
  Date.now=()=>now()+offset;
  globalThis.fetch=(()=>Promise.resolve(new Response("{}",{status:503}))) as typeof fetch;
  const draft={slides:[
    {slide_number:1,slide_type:"photo_full",photo_index:1,role:"hook",overlay_text:"Les retours demandent une direction commune."},
    {slide_number:2,slide_type:"photo_full",photo_index:2,role:"body",overlay_text:"Les remarques contradictoires restent à départager."},
    {slide_number:3,slide_type:"photo_full",photo_index:3,role:"conclusion",overlay_text:"Le choix validé guide les corrections."},
  ],caption:{body:"Un choix commun précède les modifications.",hashtags:[]}};
  const fixed=structuredClone(draft);fixed.slides[1].overlay_text="Les remarques contradictoires doivent donc être départagées avant de modifier la maquette.";
  let writes=0,judges=0,lastJudgedDoc:any;
  _deps.callCarouselWriter=(async(o:any,sink:any)=>{
    writes++;Object.assign(sink,{model:o.model,total_tokens:10});
    if(outcome==="time-budget")offset=300_000;
    if (writes === 2 && outcome === "late-repair") {
      assert(o.abortTimeoutMs > 50_000 && o.abortTimeoutMs <= 55_000);
    }
    if(writes===1 || outcome==="same")return JSON.stringify(draft);
    assert(JSON.stringify(o.messages[0].content).includes("DÉFAUTS DE FIL"));
    if(outcome==="reordered")fixed.slides.reverse();
    return JSON.stringify({...lastJudgedDoc,slides:fixed.slides.map((s,i)=>({...lastJudgedDoc.slides[i],...s}))});
  }) as any;
  _deps.reviewThread=async(doc:any, options:any)=>{
    assert(options.sources.find((s:any)=>s.id==="request").text.includes("Demandes contradictoires."));
    // Juge final : plafond par appel + temps propre de relance. Juge du récit
    // (photo/mixte, sans callTimeoutMs) : un seul appel au plafond.
    // 2e juge (après réparation) : borné à sa réserve, relance comprise.
    if (options.callTimeoutMs !== undefined && judges > 0) {
      assertEquals(options.callTimeoutMs, options.abortTimeoutMs);
      assert(options.abortTimeoutMs <= 45_000);
    } else if (options.callTimeoutMs !== undefined) {
      assertEquals(options.callTimeoutMs, progressionJudgeCallMs(doc.slides.length));
      assert(options.abortTimeoutMs <= options.callTimeoutMs + PROGRESSION_FORMAT_RETRY_MS);
    } else assert(options.abortTimeoutMs <= progressionJudgeCallMs(doc.slides.length));
    if (judges === 0 && outcome === "late-repair") offset = 160_000;
    if (judges === 0 && outcome === "too-late-repair") offset = 200_000;
    judges++;lastJudgedDoc=structuredClone(doc);
    if(outcome==="unavailable"||outcome==="invalid")return progressionReceipt(doc,outcome);
    return verdict(doc,outcome==="acceptable" || (judges===2&&["repair","late-repair"].includes(outcome))?[]:["La conclusion est insuffisamment préparée."]);
  };
  try {
    const res=await handleRequest(makeHooksRequest({type:"express_full",carousel_type:variant,subject:"Choisir une direction avant de modifier",slide_count:3,deepening_answers:{faits:"Demandes contradictoires. Le client choisit une direction commune, puis les corrections commencent."},...(variant!=="text"?{photos:[{base64:"aGVsbG8=",mimeType:"image/jpeg"},{base64:"aGVsbG8=",mimeType:"image/jpeg"},{base64:"aGVsbG8=",mimeType:"image/jpeg"}]}:{})}));
    assertEquals(res.status,200);const data=await res.json(),doc=JSON.parse(data.content);
    assertEquals(doc.slides.map((x:any)=>x.photo_index),[1,2,3]);
    assertEquals(doc.slides.length,3);
    assert(doc.generation_receipt.writing_version);
    assertEquals(doc.progression_review.reviewed_text_hash.length,64);
    if(outcome==="repair"||outcome==="late-repair") {assertEquals(writes,2);assertEquals(judges,2);assertEquals(doc.slides[1].overlay_text,fixed.slides[1].overlay_text);assertEquals(doc.progression_review.verdict,"acceptable");}
    else if(outcome==="too-late-repair") {assertEquals(writes,1);assertEquals(judges,1);assertEquals(doc.progression_review.verdict,"needs_repair");}
    else if(outcome==="same"||outcome==="reordered") {assertEquals(writes,2);assertEquals(doc.slides[1].overlay_text,draft.slides[1].overlay_text);assertEquals(doc.progression_review.verdict,"needs_repair");}
    else {assertEquals(writes,1);assertEquals(doc.progression_review.execution_status,outcome==="time-budget"?"skipped":outcome==="acceptable"?"completed":outcome);}
    if(outcome!=="acceptable"&&outcome!=="repair"&&outcome!=="late-repair")assert(doc.structure_warnings.length>0);
    if(outcome==="time-budget")assertEquals(judges,0);
  }finally {globalThis.fetch=oldFetch;Date.now=now;}
});

// 06/10/2026 : rédaction 82 s, 35 s laissés à la réparation → coupée pour rien.
for (const writeMs of [80_000, 30_000]) Deno.test(`progression finale texte : réparation lancée seulement si son délai couvre la rédaction (${writeMs / 1000} s)`, async () => {
  resetDeps();
  const oldFetch = globalThis.fetch, now = Date.now; let offset = 0;
  Date.now = () => now() + offset;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const draft = { slides: [
    { slide_number: 1, role: "hook", title: "Les retours demandent une direction commune." },
    { slide_number: 2, role: "body", title: "Les remarques contradictoires restent à départager." },
    { slide_number: 3, role: "conclusion", title: "Le choix validé guide les corrections." },
  ], caption: { body: "Un choix commun précède les modifications.", hashtags: [] } };
  let writes = 0, judges = 0, repairTimeout = 0;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    writes++; Object.assign(sink, { model: o.model, total_tokens: 10 });
    await Promise.resolve(); // le chrono démarre avant la réponse, comme un vrai appel réseau
    if (writes === 1) offset += writeMs; else repairTimeout = o.abortTimeoutMs;
    return JSON.stringify(draft);
  }) as any;
  _deps.reviewThread = async (doc: any) => {
    // Le juge finit à 170 s : il reste 100 s, donc 45 s de délai de réparation.
    if (judges++ === 0) offset = 170_000;
    return verdict(doc, ["La conclusion est insuffisamment préparée."]);
  };
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", subject: "Choisir une direction avant de modifier", slide_count: 3 }));
    assertEquals(res.status, 200);
    const data = await res.json(), doc = JSON.parse(data.content);
    assertEquals(doc.progression_review.verdict, "needs_repair");
    assert(doc.structure_warnings.length > 0);
    if (writeMs > 45_000) {
      assertEquals([writes, judges], [1, 1]);
      assertEquals(doc.progression_review.repair_skipped, "time-budget");
      assertEquals(data.timings.thread_repair_skipped, 1);
    } else {
      assertEquals(writes, 2);
      assert(repairTimeout > 40_000 && repairTimeout <= 45_000);
      assertEquals(doc.progression_review.repair_skipped, undefined);
      assertEquals(doc.progression_review.repair.attempted, true);
    }
  } finally { globalThis.fetch = oldFetch; Date.now = now; }
});

// UN SEUL JUGE en photo et mixte (09/10/2026, mesuré en ligne, 10 slides) :
// préparation 13 s, rédaction 34 s, juge final 37 s. Avec le juge du récit en
// plus (33 s), aucune réparation ne tenait (repair_skipped: time-budget). Seul,
// le juge final laisse ~36 s à la réparation, assez pour réécrire (34 s).
// Réserve d'association calculée (09/10/2026, 2 photos → 54 s au lieu de 95 s) :
// la réparation a 41 s de plus, une rédaction de 50 s se répare aussi ; à 90 s
// elle n'a toujours pas le temps.
for (const carousel_type of ["photo", "mix"]) for (const writeMs of [34_000, 50_000, 90_000]) Deno.test(`un seul juge ${carousel_type} : réparation lancée quand elle tient (rédaction ${writeMs / 1000} s)`, async () => {
  resetDeps(); _deps.prepareNarrative = createContinuousNarrative;
  const oldFetch = globalThis.fetch, now = Date.now; let offset = 0;
  Date.now = () => now() + offset;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const paragraphs = ["Le geste rend chaque dessin unique.", "Les formes restent utiles au quotidien.", "Quelques objets suffisent pour la table."];
  let writes = 0, judges = 0, repairTimeout = 0;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    writes++; if (sink) Object.assign(sink, { model: o.model, total_tokens: 7 });
    await Promise.resolve();
    if (writes === 1) offset += writeMs; else repairTimeout = o.abortTimeoutMs;
    return JSON.stringify({ idea: "Une singularité utile", hook: "Une pièce unique pour le quotidien", paragraphs, caption: {} });
  }) as any;
  _deps.reviewThread = async (doc: any) => {
    // + 13 s de préparation (plan, photos), comptés ici pour garder write_ms exact.
    if (judges++ === 0) { offset += 13_000 + 37_000; return verdict(doc, ["La conclusion est insuffisamment préparée."]); }
    return verdict(doc);
  };
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type, scenario_origin: "automatic", slide_count: 4, subject: "Une pièce peinte à la main reste utile", photos: [1, 2].map(() => ({ base64: "aGVsbG8=" })) }));
    assertEquals(res.status, 200);
    const data = await res.json(), doc = JSON.parse(data.content);
    assert(!("judge_ms" in data.timings), "plus de juge du récit");
    if (writeMs < 90_000) {
      assertEquals([writes, judges], [2, 2]);
      // 270 s − réserve (54 s) − écoulé (13 + rédaction + 37 s) − 2e juge et marge (55 s).
      const expected = 270_000 - photoMatchReserveMs({ photos: [1, 2].map(() => ({ base64: "aGVsbG8=" })) }) - (13_000 + writeMs + 37_000) - 55_000;
      assert(repairTimeout >= writeMs && Math.abs(repairTimeout - expected) <= 50, `délai de réparation ${repairTimeout}`);
      assertEquals(doc.progression_review.repair.attempted, true);
      assertEquals(doc.progression_review.repair_skipped, undefined);
      assertEquals(doc.narrative_draft.repair.reason, "accepted-by-final-review");
    } else {
      // Rédaction lente : la réparation n'aurait pas eu le temps de la refaire.
      assertEquals([writes, judges], [1, 1]);
      assertEquals(doc.narrative_draft.review.reason, "final-review");
      assertEquals(doc.progression_review.repair_skipped, "time-budget");
    }
  } finally { globalThis.fetch = oldFetch; Date.now = now; resetDeps(); }
});

// 08/10/2026 : rupture locale → seules les slides concernées et leurs voisines
// sont réécrites ; le 2e juge relit TOUT et décide si la version est gardée.
for (const outcome of ["local-accepted", "local-not-better", "global"]) Deno.test(`progression finale texte : réparation ${outcome}`, async () => {
  resetDeps();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const draft = { slides: [
    { slide_number: 1, role: "hook", title: "Les retours demandent une direction commune." },
    { slide_number: 2, role: "body", title: "Les retours arrivent de trois personnes différentes." },
    { slide_number: 3, role: "body", title: "Chacune défend une priorité différente pour la maquette." },
    { slide_number: 4, role: "body", title: "La couleur du bouton change encore." },
    { slide_number: 5, role: "body", title: "Le client tranche entre les priorités en une réunion." },
    { slide_number: 6, role: "conclusion", title: "Le choix validé guide les corrections." },
  ], caption: { body: "Un choix commun précède les modifications.", hashtags: [] } };
  const fixed = "Tant que personne ne tranche, la couleur du bouton change encore.";
  let writes = 0, judges = 0, repairPrompt = "";
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    writes++; Object.assign(sink, { model: o.model, total_tokens: 10 });
    if (writes === 1) return JSON.stringify(draft);
    repairPrompt = JSON.stringify(o.messages[0].content);
    if (outcome === "global") return JSON.stringify({ ...draft, slides: draft.slides.map((s, i) => i === 3 ? { ...s, title: fixed } : s) });
    return JSON.stringify({ slides: [draft.slides[2], { ...draft.slides[3], title: fixed }] });
  }) as any;
  _deps.reviewThread = async (doc: any) => {
    judges++;
    const base = await progressionReceipt(doc, "completed");
    const boundaries = doc.slides.slice(1).map((_: any, i: number) => ({ from: `slides.${i}`, to: `slides.${i + 1}`, kind: judges === 1 && i === 2 ? "rupture" : "progression", inherits: "x", advances: "y" }));
    const good = judges === 2 && outcome !== "local-not-better";
    const report = { trajectory: { kind: outcome === "global" && judges === 1 ? "descriptive_catalogue" : "developed_idea" }, boundaries,
      defects: good ? [] : [{ type: "rupture", severity: "major", slide_ids: ["slides.3"], field_ids: ["slides.3.title"], reason: "Lien manquant.", repair: "Relier." }] };
    return { ...base, verdict: good ? "acceptable" as const : "needs_repair" as const, report, issues: good ? [] : ["slide 4 : Lien manquant. Relier."] };
  };
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", subject: "Choisir une direction avant de modifier", slide_count: 6 }));
    assertEquals(res.status, 200);
    const data = await res.json(), doc = JSON.parse(data.content);
    assertEquals([writes, judges], [2, 2]);
    const repair = doc.progression_review.repair ?? JSON.parse(data.content).progression_review.repair;
    if (outcome === "global") {
      assert(repairPrompt.includes("Même nombre, ordre et associations photo"));
      assert(!repairPrompt.includes("RÉPARATION LOCALE"));
      assertEquals(repair.scope, "global");
      assertEquals(repair.global_reason, "descriptive_catalogue");
    } else {
      assert(repairPrompt.includes("RÉPARATION LOCALE : réécris SEULEMENT les slides 3, 4 (sur 6"));
      assertEquals(repair.scope, "local");
      assertEquals(repair.slides, [3, 4]);
      assertEquals(data.timings.thread_repair_local, 2);
    }
    assertEquals(doc.slides.length, 6);
    for (const i of [0, 1, 4, 5]) assertEquals(doc.slides[i].title, draft.slides[i].title);
    if (outcome === "local-not-better") {
      assertEquals(repair.accepted, false);
      assertEquals(repair.candidate_verdict, "needs_repair");
      assertEquals(doc.slides[3].title, draft.slides[3].title, "réparation refusée : brouillon jugé conservé");
      assertEquals(doc.progression_review.verdict, "needs_repair");
      assert(doc.structure_warnings.length > 0);
    } else {
      assertEquals(repair.accepted, true);
      assertEquals(doc.slides[3].title, fixed);
      assertEquals(doc.progression_review.verdict, "acceptable");
      assertEquals(data.timings.thread_repair_accepted, 1);
    }
  } finally { globalThis.fetch = oldFetch; }
});

// À 12 slides, rédaction 84 s, 65 s de délai : la réécriture complète est
// sautée (#1385) mais une réparation locale de 2 slides (~44 s prévues) part.
for (const local of [true, false]) Deno.test(`progression finale texte : budget de réparation ${local ? "locale" : "complète"} à 12 slides`, async () => {
  resetDeps();
  const oldFetch = globalThis.fetch, now = Date.now; let offset = 0;
  Date.now = () => now() + offset;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const draft = { slides: Array.from({ length: 12 }, (_, i) => ({ slide_number: i + 1, role: i === 0 ? "hook" : i === 11 ? "conclusion" : "body", title: `Étape ${i + 1} : un choix précis à faire avant la maquette.` })),
    caption: { body: "Un choix commun précède les modifications.", hashtags: [] } };
  let writes = 0, judges = 0;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    writes++; Object.assign(sink, { model: o.model, total_tokens: 10 });
    await Promise.resolve();
    if (writes === 1) { offset += 84_000; return JSON.stringify(draft); }
    return JSON.stringify({ slides: [5, 6].map((i) => draft.slides[i]) });
  }) as any;
  _deps.reviewThread = async (doc: any) => {
    // Le juge finit à 150 s : il reste 120 s, donc 65 s de délai de réparation.
    if (judges++ === 0) offset = 150_000;
    const base = await progressionReceipt(doc, "completed");
    const report = { trajectory: { kind: local ? "developed_idea" : "descriptive_catalogue" },
      boundaries: doc.slides.slice(1).map((_: any, i: number) => ({ from: `slides.${i}`, to: `slides.${i + 1}`, kind: i === 5 ? "rupture" : "progression" })),
      defects: [{ type: "rupture", severity: "major", slide_ids: ["slides.6"], reason: "Lien manquant.", repair: "Relier." }] };
    return { ...base, verdict: "needs_repair" as const, report, issues: ["slide 7 : Lien manquant. Relier."] };
  };
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", subject: "Choisir une direction avant de modifier", slide_count: 12 }));
    assertEquals(res.status, 200);
    const data = await res.json(), doc = JSON.parse(data.content);
    if (local) {
      assertEquals([writes, judges], [2, 2]);
      assertEquals(doc.progression_review.repair.scope, "local");
      assertEquals(doc.progression_review.repair.slides, [6, 7]);
      assert(doc.progression_review.repair.expected_ms < 65_000);
      assertEquals(doc.progression_review.repair_skipped, undefined);
    } else {
      assertEquals([writes, judges], [1, 1]);
      assertEquals(doc.progression_review.repair_skipped, "time-budget");
    }
  } finally { globalThis.fetch = oldFetch; Date.now = now; }
});

// 20/10/2026 (mobile, 15 slides) : juge fini à 173,5 s, réparation locale 32 s,
// puis 2e juge 64 s → « invalid », carrousel à 275 s. Le 2e juge recevait le
// plafond du 1er (63 s + 45 s de relance) au lieu des 48 s réservés pour lui.
// Ici il consomme tout le temps qu'on lui donne : il doit s'arrêter à 48 s et
// laisser 10 s pour finir. Fini à 185 s, réparation + 2e juge ne tiennent plus :
// la réparation ne part pas.
for (const judgeEndMs of [173_500, 185_000]) Deno.test(`progression finale texte : 2e juge borné à sa réserve à 15 slides (juge fini à ${judgeEndMs / 1000} s)`, async () => {
  resetDeps();
  const oldFetch = globalThis.fetch, now = Date.now; let offset = 0;
  // Horloge FIGÉE (seul le temps simulé avance) : avec now() + offset, une
  // milliseconde réelle pendant le 2e juge donnait 48 001 ms et faisait
  // échouer « thread_recheck_ms <= 48 000 » au hasard (CI du 20/10/2026).
  const t0 = now();
  Date.now = () => t0 + offset;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const draft = { slides: Array.from({ length: 15 }, (_, i) => ({ slide_number: i + 1, role: i === 0 ? "hook" : i === 14 ? "conclusion" : "body", title: `Étape ${i + 1} : un choix précis à faire avant la maquette.` })),
    caption: { body: "Un choix commun précède les modifications.", hashtags: [] } };
  let writes = 0, judges = 0, recheck: any = null;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    writes++; Object.assign(sink, { model: o.model, total_tokens: 10 });
    await Promise.resolve();
    if (writes === 1) { offset += 63_000; return JSON.stringify(draft); }
    offset += 32_000;
    return JSON.stringify({ slides: [5, 6].map((i) => ({ ...draft.slides[i], title: `Étape ${i + 1}, donc un choix relié à la précédente.` })) });
  }) as any;
  _deps.reviewThread = async (doc: any, options: any) => {
    if (judges++ === 0) {
      offset = judgeEndMs;
      const base = await progressionReceipt(doc, "completed");
      const report = { trajectory: { kind: "developed_idea" },
        boundaries: doc.slides.slice(1).map((_: any, i: number) => ({ from: `slides.${i}`, to: `slides.${i + 1}`, kind: i === 5 ? "rupture" : "progression" })),
        defects: [{ type: "rupture", severity: "major", slide_ids: ["slides.6"], reason: "Lien manquant.", repair: "Relier." }] };
      return { ...base, verdict: "needs_repair" as const, report, issues: ["slide 7 : Lien manquant. Relier."] };
    }
    // 2e juge lent : il prend tout le temps accordé puis rend un rapport refusé.
    recheck = { abort: options.abortTimeoutMs, call: options.callTimeoutMs, left: 270_000 - offset };
    offset += options.abortTimeoutMs;
    return progressionReceipt(doc, "invalid");
  };
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", subject: "Choisir une direction avant de modifier", slide_count: 15 }));
    assertEquals(res.status, 200);
    const data = await res.json(), doc = JSON.parse(data.content);
    assertEquals(doc.slides.length, 15);
    assertEquals(doc.progression_review.verdict, "needs_repair");
    assert(data.timings.total_ms <= 270_000, `total ${data.timings.total_ms}`);
    if (judgeEndMs < 180_000) {
      assertEquals([writes, judges], [2, 2]);
      // judgeCapMs à 15 slides = 48 s, même plafond par appel (pas de relance en plus).
      assertEquals(recheck.abort, 48_000);
      assertEquals(recheck.call, 48_000);
      assert(recheck.left - recheck.abort >= 10_000, "10 s gardées pour finir");
      assertEquals(doc.progression_review.repair.attempted, true);
      assertEquals(doc.progression_review.repair.accepted, false);
      assertEquals(doc.progression_review.repair.reason, "review-invalid");
      assertEquals(doc.slides[6].title, draft.slides[6].title, "réparation refusée : brouillon jugé conservé");
      assert(data.timings.thread_recheck_ms <= 48_000);
    } else {
      assertEquals([writes, judges], [1, 1]);
      assertEquals(doc.progression_review.repair_skipped, "time-budget");
    }
  } finally { globalThis.fetch = oldFetch; Date.now = now; }
});

// Le juge écrit une entrée par slide et par frontière : à 20 slides, 45 s fixes le coupaient.
for (const n of [12, 20]) Deno.test(`progression finale texte : plafond du juge à ${n} slides`, async () => {
  resetDeps();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const draft = { slides: Array.from({ length: n }, (_, i) => ({ slide_number: i + 1, role: i === 0 ? "hook" : i === n - 1 ? "conclusion" : "body", title: `Étape ${i + 1} : un choix précis à faire avant la maquette.` })),
    caption: { body: "Un choix commun précède les modifications.", hashtags: [] } };
  let cap = 0, call = 0;
  _deps.callCarouselWriter = (async (o: any, sink: any) => { Object.assign(sink, { model: o.model, total_tokens: 10 }); return JSON.stringify(draft); }) as any;
  _deps.reviewThread = async (doc: any, options: any) => { cap = options.abortTimeoutMs; call = options.callTimeoutMs; return verdict(doc); };
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", subject: "Choisir une direction avant de modifier", slide_count: n }));
    assertEquals(res.status, 200); await res.json();
    // 09/10/2026 : 45 s pour l'appel ET sa relance de format → relance coupée.
    assertEquals(call, n === 20 ? 78_000 : 60_000);
    assertEquals(cap, call + 45_000);
  } finally { globalThis.fetch = oldFetch; }
});

Deno.test("texte utilisateur : pas de certification ni de réécriture globale automatique",async()=>{
  resetDeps();let judged=0;_deps.reviewThread=async(doc:any)=>{judged++;return verdict(doc);};
  _deps.callCarouselWriter=(async()=>JSON.stringify({slides:[{slide_number:1,title:"Mon titre",body:"Mon passage."}],caption:{}})) as any;
  const oldFetch=globalThis.fetch;globalThis.fetch=(()=>Promise.resolve(new Response("{}",{status:503}))) as typeof fetch;
  try{const res=await handleRequest(makeHooksRequest({type:"slides",slide_count:1,user_slides:[{title:"Mon titre",body:"Mon passage."}]}));const d=JSON.parse((await res.json()).content);assertEquals(judged,0);assertEquals(d.progression_review.execution_status,"skipped");assertEquals(d.progression_review.reason,"user-authored");}finally{globalThis.fetch=oldFetch;}
});

for (const kind of ["photo", "mix"]) Deno.test(`structure ${kind} : deux photos n'imposent ni avant/après ni longueur`, async () => {
  resetDeps();
  let prompt = "";
  _deps.callAnthropic = (async (o: any) => {
    prompt = o.system + JSON.stringify(o.messages);
    return JSON.stringify({ slides: [{ slide_number: 1, role: "hook", title_suggestion: "Titre", strategic_note: "note", overlay_position: "top_left" }], total_slides: 1 });
  }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: kind, slide_count: 3, photos: [
    { base64: "aGVsbG8=", context: "Deux étapes du service", libraryContext: "Portrait observé" }, { base64: "aGVsbG8=" },
  ] }));
  assertEquals(res.status, 200); await res.text();
  assert(prompt.includes("exactement 3 slides"));
  assert(prompt.includes("Deux photos ne prouvent pas un avant/après"));
  assert(prompt.includes("Deux étapes du service"));
  assert(prompt.includes("indications de bibliothèque, potentiellement déduites"));
  for (const stale of ["3 à 4", "5 à 7", "7 à 9", "slide pivot", "Utiliser CHAQUE"]) assert(!prompt.includes(stale), stale);
});
Deno.test("premier carrousel produit : le plan attribue des photos différentes", async () => {
  resetDeps();
  let prompt = "";
  _deps.callAnthropic = (async (options: any) => {
    prompt = options.system + JSON.stringify(options.messages);
    return JSON.stringify({ total_slides: 3, slides: [
      { slide_number: 1, role: "hook", photo_index: 1, photo_observation: "Photo 1" },
      { slide_number: 2, role: "body", photo_index: 1, photo_observation: "Photo 1" },
      { slide_number: 3, role: "conclusion", photo_index: 2, photo_observation: "Photo 2" },
    ] });
  }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", slide_count: 3,
    prefer_distinct_photos: true, photos: [1, 2, 3].map(() => ({ base64: "aGVsbG8=" })) }));
  assertEquals(res.status, 200);
  const { result } = await res.json();
  assertEquals(result.slides.map((slide: any) => slide.photo_index), [1, 3, 2]);
  assertEquals(result.slides[1].photo_observation, undefined);
  assert(prompt.includes("chaque photo_index doit être unique"));
});

for (const carousel_type of ["photo", "mix"]) for (const withPixels of [false, true]) Deno.test(`questions ${carousel_type} avec pixels=${withPixels} : précisions essentielles facultatives`, async () => {
  resetDeps(); let prompt = "";
  _deps.callAnthropic = (async (o: any) => {
    prompt = JSON.stringify(o.messages);
    assertEquals(o.tool.input_schema.properties.questions.maxItems, 2);
    assert(!o.tool.description.includes("3 questions"));
    return JSON.stringify({ questions: [] });
  }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "deepening_questions", carousel_type, subject: "Les étapes de mon diagnostic", photo_description: "Un portrait accompagne le récit", deepening_answers: { fait: "FAIT_DÉJÀ_FOURNI" }, ...(withPixels ? { photos: [{ base64: "aGVsbG8=", context: "Étape déjà expliquée" }] } : {}) }));
  assertEquals(res.status, 200);
  assertEquals(JSON.parse((await res.json()).content).questions, []);
  assert(prompt.includes("FAIT_DÉJÀ_FOURNI"));
  assert(prompt.includes("zéro, une ou deux questions"));
  assert(!prompt.includes("exactement 3 questions"));
  assert(prompt.includes("Ne redemande pas ce qui est déjà fourni"));
  assert(!prompt.includes("POURQUOI PROFOND"));
  assert(!prompt.includes("ÉMOTION/SCÈNE VÉCUE"));
});

for (const subject of ["Découverte des céramiques après onboarding", "Histoire de marque illustrée par des portraits", "Expliquer un choix de conseil", "Transformation documentée d’un espace"]) Deno.test(`photo narrative : contrat et preuves traversent le vrai handler : ${subject}`, async () => {
  resetDeps(); let writerPrompt=""; let judged=0;
  const plan=Array.from({length:4},(_,i)=>({slide_number:i+1,role:i===0?"hook":"explication",title_suggestion:`Titre ${i}`,strategic_note:"Apport au récit",photo_index:1,slide_type:"photo_full",story_beat:"Progression fournie",photo_observation:"Fleur peinte, aucun bouquet visible",image_relation:"Accompagne l’histoire de marque sans scène littérale",factual_basis:"Raison fournie dans le brief"}));
  const slides=plan.map(s=>({...s,overlay_text:"Texte suffisamment développé pour comprendre le choix exposé et son lien avec la suite du récit."}));
  _deps.callCarouselWriter=(async(o:any,sink:any)=>{writerPrompt=o.system+JSON.stringify(o.messages);Object.assign(sink,{total_tokens:1,model:o.model});return JSON.stringify({slides,caption:{body:""}});}) as any;
  _deps.reviewThread=(async(_doc:any,options:any)=>{judged++;assert(options.preserveStructure);assert(options.sourceContext.includes("Fleur peinte"));return verdict(_doc);}) as any;
  const oldFetch=globalThis.fetch;
  globalThis.fetch=(()=>Promise.resolve(new Response(JSON.stringify({content:[{type:"text",text:"{}"}],stop_reason:"end_turn",usage:{input_tokens:1,output_tokens:1}})))) as typeof fetch;
  try {
    const res=await handleRequest(makeHooksRequest({type:"express_full",carousel_type:"photo",subject,confirmed_structure:plan,narrative_thread:"Intention puis découverte, choix, aboutissement"}));
    assertEquals(res.status,200);const out=await res.json();const doc=JSON.parse(out.content);
    assertEquals(doc.slides.map((s:any)=>s.photo_index),[1,1,1,1]);
    assert(writerPrompt.includes("PHOTOS ET RÉCIT DE MARQUE"));assert(writerPrompt.includes("Fleur peinte, aucun bouquet visible"));
    assert(writerPrompt.includes("sans illustrer chaque phrase"));assert(writerPrompt.includes("Sources à vérifier contre le brief et la marque"));
    assertEquals(judged,1);
  }finally{globalThis.fetch=oldFetch;}
});

// QA du 12/11/2026 : LinkedIn → Partir de photos, les questions disaient
// « votre méthode ». Elles parlent à l'utilisatrice : tutoiement, relance sinon.
Deno.test("questions photo LinkedIn : consigne de tutoiement en dernier et relance si vouvoiement", async () => {
  resetDeps(); const calls: any[] = [];
  _deps.callAnthropic = (async (o: any) => {
    calls.push(o);
    return calls.length === 1
      ? JSON.stringify({ questions: [{ question: "Quelle est votre méthode ?", placeholder: "Ce que vous avez réellement rénové" }] })
      : JSON.stringify({ questions: [{ question: "Quelle est ta méthode ?", placeholder: "Ce que tu as réellement rénové" }] });
  }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "deepening_questions", carousel_type: "photo", channel: "linkedin", subject: "Rénovation d'une longère", photos: [{ base64: "aGVsbG8=" }] }));
  assertEquals(res.status, 200);
  const questions = JSON.parse((await res.json()).content).questions;
  assertEquals(questions[0].question, "Quelle est ta méthode ?");
  assertEquals(calls.length, 2);
  // Les règles de vouvoiement des slides restent, la consigne des questions passe après.
  const system: string = calls[0].system;
  assert(/vouvoiement/i.test(system));
  assert(system.trimEnd().endsWith(QUESTIONS_ADDRESS_OVERRIDE.trim()));
  assert(JSON.stringify(calls[1].messages).includes("Réécris exactement les mêmes questions"));
});

Deno.test("questions photo : pas de relance quand les questions tutoient déjà", async () => {
  resetDeps(); let n = 0;
  _deps.callAnthropic = (async () => { n++; return JSON.stringify({ questions: [{ question: "Qu'as-tu changé ? Tes clientes disent « votre accueil »", placeholder: "Ex. : le sol" }] }); }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "deepening_questions", carousel_type: "photo", channel: "linkedin", subject: "Rénovation", photos: [{ base64: "aGVsbG8=" }] }));
  assertEquals(res.status, 200);
  assertEquals(n, 1);
});

for (const carousel_type of ["storytelling", "photo"]) Deno.test(`questions ${carousel_type} sans pixels LinkedIn : consigne de tutoiement en dernier`, async () => {
  resetDeps(); let system = "";
  _deps.callAnthropic = (async (o: any) => { system = o.system; return JSON.stringify({ questions: [] }); }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "deepening_questions", carousel_type, channel: "linkedin", subject: "Rénovation" }));
  assertEquals(res.status, 200);
  assert(system.trimEnd().endsWith(QUESTIONS_ADDRESS_OVERRIDE.trim()));
});

for (const subject of ["", "Carrousel basé sur les photos uploadées"]) Deno.test(`photos seules : aucun objectif demandé (${subject || "vide"})`, async () => {
  resetDeps();
  _deps.callAnthropic = (async () => { throw new Error("Aucune clarification IA nécessaire"); }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "deepening_questions", carousel_type: "photo", subject, objective: undefined, photos: [{ base64: "aGVsbG8=" }] }));
  assertEquals(res.status, 200);
  assertEquals(JSON.parse((await res.json()).content).questions, []);
});

Deno.test("position du texte : valeur abîmée du modèle de structure ramenée à une position connue (vu en live le 25/11/2026)", async () => {
  const seen = ['bottom_right".replace("bottom_right', "bottom_right", "Top-Right", "top left", "bottom_centre", "CENTER", "milieu", "", null, 3];
  assertEquals(seen.map(normalizeOverlayPosition), ["bottom_center", "bottom_center", "top_center", "top_left", "bottom_center", "center", undefined, undefined, undefined, undefined]);
});

for (const kind of ["photo", "mix"]) Deno.test(`plan ${kind} : positions IA hors enum puis reprise du plan`, async () => {
  resetDeps();
  const positions = ['bottom_right".replace("bottom_right', "bottom_right", "top_right", "top_left", "top_center", "bottom_left", "bottom_center", "center"];
  const plan = positions.map((overlay_position, i) => ({ slide_number: i + 1, role: i ? "body" : "hook", title_suggestion: `Titre ${i}`, strategic_note: `Note ${i}`, photo_index: i + 1, slide_type: "photo_full", story_beat: `Lien ${i}`, overlay_position }));
  _deps.callAnthropic = (async () => JSON.stringify({ slides: plan, total_slides: plan.length })) as any;
  const res = await handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: kind, photos: plan.map(() => ({ base64: "aGVsbG8=" })) }));
  assertEquals(res.status, 200);
  const { result } = await res.json();
  const expected = plan.map((s, i) => ({ ...s, overlay_position: ["bottom_center", "bottom_center", "top_center", ...positions.slice(3)][i] }));
  assertEquals(result.slides, expected);
  // Le même plan déjà conservé dans le navigateur doit pouvoir être repris.
  let writes = 0;
  _deps.callCarouselWriter = (async (_o: any, sink: any) => {
    writes++; Object.assign(sink, { total_tokens: 1, model: "claude-opus-5-5" });
    return JSON.stringify({ slides: plan.map(s => ({ ...s, overlay_text: `Passage conservé ${s.slide_number}` })), caption: {} });
  }) as any;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  try {
    for (const confirmed_structure of [result.slides, plan]) {
      const next = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: kind, slide_count: plan.length, confirmed_structure, photos: plan.map(() => ({ base64: "aGVsbG8=" })) }));
      assertEquals(next.status, 200);
      const doc = JSON.parse((await next.json()).content);
      assertEquals(doc.slides.map((s: any) => s.photo_index), plan.map(s => s.photo_index));
      assertEquals(doc.slides.map((s: any) => s.overlay_text), plan.map(s => `Passage conservé ${s.slide_number}`));
      assertEquals(doc.slides.map((s: any) => s.overlay_position), expected.map(s => s.overlay_position));
    }
    assertEquals(writes, 2);
  } finally { globalThis.fetch = oldFetch; }
  // Position illisible : le champ facultatif est retiré, le plan n'est plus rejeté (25/11/2026).
  const illisible = await handleRequest(makeHooksRequest({ type: "express_full", confirmed_structure: [{ ...plan[0], overlay_position: "unknown" }] }));
  assertEquals(illisible.status, 200); await illisible.text();
});

Deno.test("plan IA : champs optionnels null au retour et à la reprise, sans perdre texte ni photos valides", async () => {
  resetDeps();
  const plan = [1, 2, 3].map((n) => ({ slide_number: n, role: n === 1 ? "hook" : "body", title_suggestion: `Titre ${n}`, strategic_note: `Note ${n}`, photo_index: n === 2 ? null : n, slide_type: "photo_full", story_beat: null, photo_observation: null, image_relation: null, factual_basis: null, visual_anchor: null, overlay_position: null }));
  _deps.callAnthropic = (async () => JSON.stringify({ slides: plan, total_slides: 3 })) as any;
  const res = await handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", photos: plan.map(() => ({ base64: "aGVsbG8=" })) }));
  const { result } = await res.json();
  assertEquals(result.slides.map((s: any) => s.photo_index), [1, undefined, 3]);
  assertEquals(result.slides.map((s: any) => s.title_suggestion), plan.map(s => s.title_suggestion));
  assert(result.slides.every((s: any) => !("story_beat" in s) && !("overlay_position" in s)));
  let writes = 0;
  _deps.callCarouselWriter = (async (_o: any, sink: any) => {
    writes++; Object.assign(sink, { total_tokens: 1, model: "claude-opus-5-5" });
    return JSON.stringify({ slides: plan.map((s, i) => ({ slide_number: i + 1, slide_type: "photo_full", photo_index: i + 1, overlay_text: s.title_suggestion })), caption: {} });
  }) as any;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  try {
    const next = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: "photo", slide_count: 3, scenario_origin: "automatic", confirmed_structure: plan, photos: plan.map(() => ({ base64: "aGVsbG8=" })) }));
    assertEquals(next.status, 200);
    const doc = JSON.parse((await next.json()).content);
    assertEquals(writes, 1);
    assertEquals(doc.slides.map((s: any) => s.photo_index), [1, 2, 3]);
    assertEquals(doc.slides.map((s: any) => s.overlay_text), plan.map(s => s.title_suggestion));
  } finally { globalThis.fetch = oldFetch; }
});

for (const variant of ["photo", "mix"]) for (const outcome of ["improved", "same", "unavailable", "style-only"]) Deno.test(`défaut mineur de fil ${variant} / ${outcome} : une reprise seulement si utile`, async () => {
  resetDeps();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const draft = { slides: [1, 2, 3].map((n) => ({ slide_number: n, role: n === 3 ? "conclusion" : n === 1 ? "hook" : "body", slide_type: "photo_full", photo_index: n, overlay_text: ["La forme choisie précède le décor.", "Le décor rappelle la vaisselle ancienne.", "Ces objets sont faits pour servir au quotidien."][n - 1] })), caption: {} };
  let writes = 0, reviews = 0, latest: any;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    writes++; Object.assign(sink, { total_tokens: 1, model: o.model });
    if (writes === 1) return JSON.stringify(draft);
    assert(JSON.stringify(o.messages).includes("DÉFAUTS DE FIL"));
    const fixed = structuredClone(latest); fixed.slides[1].overlay_text = "Ce geste à main levée rend chaque dessin unique, même quand les motifs se ressemblent.";
    return JSON.stringify(fixed);
  }) as any;
  _deps.reviewThread = async (doc: any) => {
    reviews++; latest = structuredClone(doc);
    if (reviews === 2 && outcome === "unavailable") return progressionReceipt(doc, "unavailable");
    return { ...await verdict(doc, ["La seconde slide doit expliquer ce que le geste change."]), verdict: "acceptable", report: { defects: reviews === 2 && outcome === "improved" ? [] : [{ severity: "minor", type: outcome === "style-only" ? "voice" : "repetition" }] } };
  };
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: variant, slide_count: 3, scenario_origin: "automatic", subject: "La main levée rend chaque dessin unique même si les motifs se ressemblent.", photos: [1, 2, 3].map(() => ({ base64: "aGVsbG8=" })) }));
    assertEquals(res.status, 200); const doc = JSON.parse((await res.json()).content);
    assertEquals(writes, outcome === "style-only" ? 1 : 2);
    assertEquals(reviews, outcome === "style-only" ? 1 : 2);
    assertEquals(doc.slides.map((s: any) => s.photo_index), [1, 2, 3]);
    assertEquals(doc.slides[1].overlay_text, outcome === "improved" ? "Ce geste à main levée rend chaque dessin unique, même quand les motifs se ressemblent." : draft.slides[1].overlay_text);
    if (outcome !== "style-only") {
      const {attempted,accepted,trigger,reason}=doc.progression_review.repair;
      assertEquals({attempted,accepted,trigger}, { attempted: true, accepted: outcome === "improved", trigger: "minor_continuity" });
      assertEquals(reason,outcome === "improved" ? "accepted" : outcome === "unavailable" ? "review-unavailable" : "candidate-not-acceptable-or-not-improved");
    }
    else assertEquals(doc.progression_review.repair, undefined);
  } finally { globalThis.fetch = oldFetch; }
});

for (const variant of ["photo", "mix"]) for (const quality_max of [false, true]) Deno.test(`rédacteur historique : propos automatique remplaçable ${variant} / Max=${quality_max}`, async () => {
  resetDeps();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const plan = [1,2,3].map(n => ({slide_number:n,role:"description",title_suggestion:`Objet ${n}`,strategic_note:"Décrire",photo_index:n,slide_type:"photo_full"}));
  let writes = 0;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    writes++;
    const prompt = o.system + JSON.stringify(o.messages);
    assert(prompt.includes("PLAN AUTOMATIQUE — RÉPARTITION À CONSERVER"));
    assert(prompt.includes("réécris librement le fil, les rôles, les titres"));
    assert(!prompt.includes("STRUCTURE IMPOSÉE PAR L'UTILISATEUR"));
    assert(!prompt.includes("FIL CONFIRMÉ À PRÉSERVER"));
    assertEquals(o.model, quality_max ? "claude-fable-5-2" : "claude-opus-5-5");
    Object.assign(sink,{model:o.model,total_tokens:1});
    return JSON.stringify({slides:plan.map(s => ({slide_number:s.slide_number,role:"argument",photo_index:s.photo_index,slide_type:"photo_full",overlay_text:`Propos développé ${s.slide_number}`})),caption:{}});
  }) as any;
  try {
    const res = await handleRequest(makeHooksRequest({type:"express_full",carousel_type:variant,quality_max,scenario_origin:"automatic",confirmed_structure:plan,narrative_thread:"Une visite descriptive",photo_contexts:plan.map(()=>({context:"Objet visible"}))}));
    assertEquals(res.status,200);
    const doc = JSON.parse((await res.json()).content);
    assertEquals(writes,1);
    assertEquals(doc.slides.map((s:any)=>s.role),["argument","argument","argument"]);
    assertEquals(doc.slides.map((s:any)=>s.photo_index),[1,2,3]);
  } finally { globalThis.fetch = originalFetch; }
});

for(const carousel_type of ["photo","mix"])for(const quality_max of [false,true])Deno.test(`nouveau parcours complet : prose relue puis distribuée ${carousel_type}, Max=${quality_max}`,async()=>{
  resetDeps();_deps.prepareNarrative=createContinuousNarrative;
  const oldFetch=globalThis.fetch;
  globalThis.fetch=(()=>Promise.resolve(new Response("{}",{status:503}))) as typeof fetch;
  const paragraphs=["Un objet peut rester utile même quand une pièce s'use.","Si cette pièce peut être remplacée, l'objet retrouve son usage.","La possibilité de réparer devient donc un critère de choix dès l'achat."];
  let writes=0,reviews=0;
  _deps.callCarouselWriter=async(o,s)=>{
    writes++;assertEquals(o.tool?.name,"ecrire_texte_suivi");
    assertEquals(o.model,quality_max?"claude-fable-5-2":"claude-opus-5-5");
    assert(!JSON.stringify(o.messages).includes("Titre automatique à oublier"));
    if(s)Object.assign(s,{model:o.model,total_tokens:10});
    return JSON.stringify({idea:"Réparer prolonge l'usage",hook:"Choisir un objet qui peut rester",paragraphs,caption:{}});
  };
  _deps.reviewThread=async(doc)=>{reviews++;return verdict(doc);};
  const plan=[1,2,3,4].map(i=>({slide_number:i,role:"description",title_suggestion:"Titre automatique à oublier",strategic_note:"Photo",photo_index:i,slide_type:"photo_full",contribution:"Relation transmise",inherits:"Point précédent",develops:"Conséquence",source_ids:["brand"],image_role:"Ambiance"}));
  try{
    const response=await handleRequest(makeHooksRequest({type:"express_full",carousel_type,quality_max,scenario_origin:"automatic",confirmed_structure:plan,photo_contexts:plan.map(()=>({context:"Objet réparable"})),subject:"Développer ce que permet la réparation",deepening_answers:{fait:"Les pièces peuvent être remplacées."}}));
    assertEquals(response.status,200);const doc=JSON.parse((await response.json()).content);
    assertEquals(writes,1);assertEquals(reviews,1); // un seul juge : le juge final
    assertEquals(doc.slides.slice(1).map((s:any)=>s.overlay_text),paragraphs);
    assertEquals(doc.slides.map((s:any)=>s.photo_index),[1,2,3,4]);
    assertEquals(doc.narrative_draft.version,"continuous-prose-v5-fil");
    assertEquals(doc.generation_receipt.writing_version,"fil-v14-objection-courte");
    assertEquals(doc.progression_review.verdict,"acceptable");
  }finally{globalThis.fetch=oldFetch;resetDeps();}
});

for (const carousel_type of ["photo", "mix"]) for (const improved of [false, true]) Deno.test(`continuous final review repairs the whole prose ${carousel_type}, improved=${improved}`, async () => {
  resetDeps(); _deps.prepareNarrative = createContinuousNarrative;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const initial = ["Le geste rend chaque dessin unique.", "Les formes restent utiles au quotidien.", "Quelques objets suffisent pour la table."];
  const fixed = ["Le geste rend chaque dessin unique, meme sur des formes simples.", "Cette singularite accompagne donc un objet dont on se sert.", "L'usage quotidien rend cette singularite familiere."];
  let writes = 0, reviews = 0;
  _deps.callCarouselWriter = async (o, sink) => {
    writes++;
    assertEquals(o.tool?.name, "ecrire_texte_suivi");
    if (writes === 2) assert(JSON.stringify(o.messages).includes("FACETTES_SANS_PROGRESSION"));
    if (sink) Object.assign(sink, { model: o.model, total_tokens: 7 });
    return JSON.stringify({ idea: "Une singularite utile", hook: "Une piece unique pour le quotidien", paragraphs: writes === 1 ? initial : fixed, caption: {} });
  };
  _deps.reviewThread = async (doc) => {
    reviews++;
    // Un seul juge (09/10/2026) : 1 = juge final, 2 = contrôle après réparation.
    const defect = reviews === 1 || (reviews === 2 && !improved);
    return { ...await verdict(doc), issues: defect ? ["FACETTES_SANS_PROGRESSION"] : [], report: { defects: defect ? [{ severity: "minor", type: "unclear_idea" }] : [] } };
  };
  try {
    const response = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type, scenario_origin: "automatic", slide_count: 4, subject: "Une piece peinte a la main reste utile", photos: [1, 2].map(() => ({ base64: "aGVsbG8=" })) }));
    assertEquals(response.status, 200);
    const doc = JSON.parse((await response.json()).content);
    assertEquals(writes, 2); assertEquals(reviews, 2);
    assertEquals(doc.slides.slice(1).map((s: any) => s.overlay_text || s.body), improved ? fixed : initial);
    assertEquals(doc.slides.map((s: any) => s.photo_index), carousel_type === "photo" ? [1, 2, 1, 2] : [1, 2, 1, null]);
    assertEquals(doc.progression_review.repair.accepted, improved);
    assertEquals(doc.narrative_draft.paragraphs, improved ? fixed : initial);
    if (improved) {
      assertEquals(doc.narrative_draft.repair.reason, "accepted-by-final-review");
      assertEquals(doc.narrative_draft.review.reviewed_text_hash, doc.progression_review.reviewed_text_hash);
    }
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

for (const carousel_type of ["photo", "mix"]) Deno.test(`photos suivent la dernière réécriture et non le plan : ${carousel_type}`, async () => {
  resetDeps(); _deps.prepareNarrative = createContinuousNarrative; _deps.matchPhotos = matchFinalPhotos;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  let writes = 0, reviews = 0, matches = 0; const visualInputs: any[] = [];
  const initial = ["Un pot rose accompagne les fleurs.", "Sa forme prend place dans un intérieur.", "Les objets nous accompagnent."];
  const final = ["Les cerises peintes sur les bols rendent chaque repas familier.", "Cette présence quotidienne change notre regard sur les objets.", "L'usage rend ces objets familiers."];
  _deps.callCarouselWriter = async () => JSON.stringify({idea:"La familiarité vient de l'usage",hook:"Ce qui devient familier",paragraphs:++writes === 1 ? initial : final,caption:{}});
  _deps.reviewThread = async doc => ({...await verdict(doc),issues:++reviews === 1 ? ["Développer la progression"] : [],report:{defects:reviews === 1 ? [{severity:"minor",type:"juxtaposition"}] : []}});
  _deps.callAnthropic = async o => {
    if (o.tool?.name === "plan_envisage") return "{}"; // plan envisagé : hors sujet ici
    matches++;
    const payload = JSON.stringify(o.messages);
    visualInputs.push({writes,reviews,payload});
    const rows = [1,2,3,...(carousel_type === "photo" ? [4] : [])].map(slide => ({slide,photo:slide === 2 ? 2 : 1,relation:slide === 2 ? "literal" : "ambient",reason:"Photo cohérente avec ce passage",directive:"Image pour le passage",accepted:true}));
    return JSON.stringify({assignments:rows});
  };
  try {
    const response=await handleRequest(makeHooksRequest({type:"express_full",carousel_type,scenario_origin:"automatic",slide_count:4,subject:"Pourquoi les objets deviennent familiers",photos:[{base64:"cG90"},{base64:"Ym9scw=="}]}));
    assertEquals(response.status,200); const doc=JSON.parse((await response.json()).content);
    assertEquals(matches,2); assertEquals(doc.slides[1].photo_index,2);
    assertEquals(doc.progression_review.repair.reason,"accepted");
    assertEquals(visualInputs.map(v => [v.writes,v.reviews]),[[2,2],[2,2]]);
    assert(visualInputs.every(v => v.payload.includes(final[0]) && !v.payload.includes(initial[0])));
    assertEquals(doc.slides.slice(1).map((s:any)=>s.overlay_text||s.body),final);
    assertEquals(doc.photo_review.verdict,"acceptable");
    assertEquals(doc.progression_review.repair.accepted,true);
  } finally { globalThis.fetch=oldFetch; resetDeps(); }
});

Deno.test("type de slide : variantes du modèle de structure normalisées (vu en live : « text » faisait échouer la génération)", async () => {
  assertEquals(["text", "Texte", "photo", "text_only", "photo-integrated", "carte"].map(normalizeSlideType), ["text_only", "text_only", "photo_full", "text_only", "photo_integrated", undefined]);
  // Carrousel photo : la proposition ressort en photo_full partout, même si le modèle écrit « text ».
  resetDeps();
  _deps.callAnthropic = (async () => JSON.stringify({ total_slides: 3, slides: [
    { slide_number: 1, role: "hook", photo_index: 1, slide_type: "photo" },
    { slide_number: 2, role: "body", photo_index: 2, slide_type: "text" },
    { slide_number: 3, role: "conclusion", photo_index: 3, slide_type: "text" },
  ] })) as any;
  const res = await handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", slide_count: 3, photos: [1, 2, 3].map(() => ({ base64: "aGVsbG8=" })) }));
  const { result } = await res.json();
  assertEquals(result.slides.map((s: any) => s.slide_type), ["photo_full", "photo_full", "photo_full"]);
});

// 09/10/2026 (test réel, photo 10 slides) : le plan rendait image_role à null
// sur 7 slides → « Données invalides » avant toute rédaction.
Deno.test("plan renvoyé avec des champs facultatifs à null (image_role, contribution…) : accepté ; champ obligatoire à null : refusé", async () => {
  resetDeps();
  _deps.callAnthropic = (async () => JSON.stringify({ total_slides: 2, slides: [{ slide_number: 1, role: "hook", photo_index: 1 }, { slide_number: 2, role: "body", photo_index: 1 }] })) as any;
  const slide = (n: number, extra: Record<string, unknown> = {}) => ({ slide_number: n, role: "body", title_suggestion: "t", strategic_note: "n", photo_index: 1,
    image_role: null, contribution: null, inherits: null, develops: null, source_ids: null, story_beat: null, ...extra });
  const send = (confirmed_structure: unknown[]) => handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", slide_count: 2,
    photos: [{ base64: "aGVsbG8=" }], confirmed_structure }));
  const ok = await send([slide(1), slide(2, { image_role: "Ambiance" })]);
  assertEquals(ok.status, 200, await ok.clone().text());
  const bad = await send([slide(1, { title_suggestion: null }), slide(2)]);
  assertEquals(bad.status, 400);
  assert((await bad.text()).includes("title_suggestion"));
});

Deno.test("structure confirmée renvoyée avec « text » : acceptée (plus de « Données invalides »)", async () => {
  resetDeps();
  _deps.callAnthropic = (async () => JSON.stringify({ total_slides: 2, slides: [{ slide_number: 1, role: "hook", photo_index: 1 }, { slide_number: 2, role: "body", photo_index: 1 }] })) as any;
  const res = await handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", slide_count: 2, photos: [{ base64: "aGVsbG8=" }],
    confirmed_structure: [{ slide_number: 1, role: "hook", title_suggestion: "a", strategic_note: "b", slide_type: "photo" }, { slide_number: 2, role: "body", title_suggestion: "c", strategic_note: "d", slide_type: "text" }] }));
  assertEquals(res.status, 200);
});


// 10/10/2026 (mesure en ligne) : un plan photo revenait vide sans motif après
// 72 s → « structure_vide » et carrousel sans plan. Un second appel identique
// le rattrape ; deux plans vides gardent l'ancienne réponse.
Deno.test("plan vide sans motif : second appel identique, plan rendu", async () => {
  resetDeps();
  const seen: any[] = [];
  _deps.callAnthropic = (async (o: any) => {
    seen.push(o);
    return JSON.stringify(seen.length === 1 ? { total_slides: 0, slides: [] }
      : { total_slides: 1, slides: [{ slide_number: 1, role: "hook", title_suggestion: "Titre", strategic_note: "n", photo_index: 1 }] });
  }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", slide_count: 1, photos: [{ base64: "aGVsbG8=" }] }));
  const { result } = await res.json();
  assertEquals(result.slides.length, 1);
  assertEquals(seen.length, 2);
  assertEquals(seen[1].system, seen[0].system, "le second appel demande exactement le même plan");
  assertEquals(JSON.stringify(seen[1].messages), JSON.stringify(seen[0].messages));
  assert(seen[0].signal instanceof AbortSignal, "chaque appel reçoit un signal d'annulation");
});

Deno.test("plan avec slides en texte JSON : accepté sans second appel", async () => {
  resetDeps();
  let calls = 0;
  _deps.callAnthropic = (async () => { calls++; return JSON.stringify({ total_slides: 1, slides: JSON.stringify([{ slide_number: 1, role: "hook", title_suggestion: "T", strategic_note: "n", photo_index: 1 }]) }); }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", slide_count: 1, photos: [{ base64: "aGVsbG8=" }] }));
  const { result } = await res.json();
  assertEquals(result.slides.length, 1);
  assertEquals(calls, 1);
});

Deno.test("relance du plan avancée : compte QA seulement", async () => {
  const slow = (seen: number[]) => (async (o: any) => {
    seen.push(Date.now());
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, seen.length === 1 ? 400 : 10);
      o.signal?.addEventListener("abort", () => { clearTimeout(t); reject(new Error("annulé")); }, { once: true });
    });
    return JSON.stringify({ total_slides: 1, slides: [{ slide_number: 1, role: "hook", title_suggestion: "T", strategic_note: "n", photo_index: 1 }] });
  }) as any;
  const QA_ID = "52e6c03c-a7de-4c20-9b4a-276751f976e8";
  const send = () => handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", slide_count: 1, photos: [{ base64: "aGVsbG8=" }], qa_structure_hedge_after_ms: 50 }));

  resetDeps();
  const other: number[] = [];
  _deps.callAnthropic = slow(other);
  assertEquals((await send()).status, 200);
  assertEquals(other.length, 1, "une cliente ne peut pas avancer la relance");

  resetDeps();
  const qa: number[] = [];
  _deps.runPipeline = (async () => ({ ok: true, userId: QA_ID, supabase: makeFakeSupabase(QA_ID), corsHeaders: {}, quota: null })) as any;
  _deps.callAnthropic = slow(qa);
  const qaRes = await send();
  assertEquals(qaRes.status, 200, await qaRes.clone().text());
  assertEquals(qa.length, 2, "le compte QA voit le second appel");
});

// 11/10/2026 (test réel) : un plan à 7 slides pour 10 demandées. Le plan validé
// fixe ensuite la longueur du carrousel : on redemande, puis le plus proche.
Deno.test("plan à la mauvaise longueur : second appel ; aucun juste : le plus proche", async () => {
  const plan = (n: number) => JSON.stringify({ total_slides: n, slides: Array.from({ length: n }, (_, i) => ({ slide_number: i + 1, role: i ? "body" : "hook", title_suggestion: "T", strategic_note: "n", photo_index: 1 })) });
  const send = () => handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", slide_count: 10, photos: [{ base64: "aGVsbG8=" }] }));

  resetDeps();
  let calls = 0;
  _deps.callAnthropic = (async () => plan(++calls === 1 ? 7 : 10)) as any;
  assertEquals((await (await send()).json()).result.slides.length, 10);
  assertEquals(calls, 2);

  resetDeps();
  calls = 0;
  _deps.callAnthropic = (async () => plan(++calls === 1 ? 7 : 9)) as any;
  assertEquals((await (await send()).json()).result.slides.length, 9, "le plus proche des 10 demandées");
  assertEquals(calls, 2);

  resetDeps();
  calls = 0;
  _deps.callAnthropic = (async () => { calls++; return plan(6); }) as any;
  const auto = await handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", photos: [{ base64: "aGVsbG8=" }] }));
  assertEquals((await auto.json()).result.slides.length, 6, "longueur automatique : aucun nombre imposé");
  assertEquals(calls, 1);
});

Deno.test("plan vide deux fois : structure_vide comme avant ; refus photo : un seul appel", async () => {
  resetDeps();
  let calls = 0;
  _deps.callAnthropic = (async () => { calls++; return JSON.stringify({ slides: [] }); }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", photos: [{ base64: "aGVsbG8=" }] }));
  assertEquals((await res.json()).error, "structure_vide");
  assertEquals(calls, 2);

  calls = 0;
  _deps.callAnthropic = (async () => { calls++; return JSON.stringify({ slides: [], photo_mismatch: { reason: "Les photos montrent un chat" } }); }) as any;
  const refus = await handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", photos: [{ base64: "aGVsbG8=" }] }));
  assertEquals((await refus.json()).error, "photo_mismatch");
  assertEquals(calls, 1);
});

// ── Photo : la mise en page lit le texte FINAL (04/10/2026) ──
// Avant : les gabarits (gros chiffre, liste, attribution) étaient posés AVANT
// la relecture éditoriale ; la relecture corrigeait ensuite l'overlay et l'item
// mis en valeur n'existait plus dans le texte livré. Le vrai handler photo est
// exercé ; seuls le rédacteur, la relecture et la passe gabarits sont simulés.
Deno.test("photo : relecture qui corrige un overlay mis en valeur → l'extrait suit le texte final, aucun mot perdu, reçu à jour", async () => {
  resetDeps();
  const { invalidateProgressionReceipt } = await import("../_shared/carousel-editorial-snapshot.ts");
  const draft = { slides: [
    { slide_number: 1, slide_type: "photo_full", photo_index: 1, overlay_text: "Ce salon, je l'ai trouvé comme ça, encombré et sombre." },
    { slide_number: 2, slide_type: "photo_full", photo_index: 1, overlay_text: "Trois gestes ont suffi : vider le plan de travail, ouvrir les volets, poser un bouquet sur la table.",
      // Mise en page écrite par le rédacteur : doit être ignorée (champ dérivé).
      template: "liste", points: ["Un rangement", "La lumière"] },
    { slide_number: 3, slide_type: "photo_full", photo_index: 1, overlay_text: "La propriétaire m'a dit : on respire enfin dans cette pièce." },
    { slide_number: 4, slide_type: "photo_full", photo_index: 1, overlay_text: "Une pièce à vivre se range avant de se décorer." },
  ], caption: { body: "Un salon remis en ordre avant la vente.", hashtags: [] } };
  _deps.callAnthropic = (async (options: any, sink: any) => { Object.assign(sink, { model: options.model, total_tokens: 30 }); return JSON.stringify(draft); }) as any;
  const order: string[] = [];
  let reviewedIds: string[] = [];
  const previousFetch = globalThis.fetch, key = Deno.env.get("ANTHROPIC_API_KEY");
  Deno.env.set("ANTHROPIC_API_KEY", "test-no-network");
  const toolReply = (name: string, input: unknown) => Promise.resolve(new Response(JSON.stringify({ model: "claude-opus-5-5", stop_reason: "tool_use", content: [{ type: "tool_use", name, input }], usage: { input_tokens: 1, output_tokens: 1 } })));
  globalThis.fetch = ((_url: unknown, init?: RequestInit) => {
    const request = init?.body ? JSON.parse(String(init.body)) : {};
    const tool = request.tools?.[0]?.name;
    if (tool === "review_carousel_fields") {
      order.push("relecture");
      const fields = JSON.parse(request.messages[0].content.split("CHAMPS ÉDITABLES DANS L'ORDRE DU CARROUSEL :\n")[1]);
      reviewedIds = fields.map((f: any) => f.field_id);
      const before = "poser un bouquet sur la table";
      return toolReply(tool, { reviews: fields.map((f: any) => f.text.includes(before)
        ? { field_id: f.field_id, decision: "edit", reason: "fait non fourni", edits: [{ before, after: "laisser entrer la lumière du soir" }] }
        : { field_id: f.field_id, decision: "keep", reason: "utile", edits: [] }) });
    }
    if (tool === "poser_les_gabarits") {
      order.push("gabarits");
      // Passe gabarits « naïve » : propose toujours les trois items du brouillon.
      return toolReply(tool, { slides: [
        { slide_number: 1, template: "couverture" },
        { slide_number: 2, template: "liste", points: ["vider le plan de travail", "ouvrir les volets", "poser un bouquet sur la table"] },
        { slide_number: 3, template: "citation", attribution: "La propriétaire" },
        { slide_number: 4, template: "finale" },
      ] });
    }
    return Promise.resolve(new Response(JSON.stringify({ content: [{ type: "text", text: "{}" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } })));
  }) as typeof fetch;
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: "photo", slide_count: 4, subject: "Remettre un salon en ordre avant une vente" }));
    assertEquals(res.status, 200);
    const doc = JSON.parse((await res.json()).content);
    // La mise en page est posée APRÈS la relecture, qui n'a vu aucun champ dérivé.
    assertEquals(order, ["relecture", "gabarits"]);
    assert(!reviewedIds.some((id) => /\.(points|big_number|attribution)(\.|$)/.test(id)), `champs de mise en page relus : ${reviewedIds}`);
    // Texte final = texte relu, entier.
    assertEquals(doc.slides[1].overlay_text, "Trois gestes ont suffi : vider le plan de travail, ouvrir les volets, laisser entrer la lumière du soir.");
    assertEquals(doc.slides[2].overlay_text, draft.slides[2].overlay_text);
    // Chaque extrait mis en valeur figure dans le texte final de sa slide.
    for (const s of doc.slides) {
      for (const p of s.points || []) assert(s.overlay_text.includes(p), `item hors du texte final : « ${p} »`);
      if (s.big_number) assert(s.overlay_text.includes(s.big_number));
      if (s.attribution) assert(s.overlay_text.includes(s.attribution));
    }
    assertEquals(doc.slides[1].template, "liste");
    assertEquals(doc.slides[1].points, ["vider le plan de travail", "ouvrir les volets"]);
    assertEquals(doc.slides[2].attribution, "La propriétaire");
    // Le reçu de relecture correspond au contenu livré : pas de « Le texte a changé ».
    const checked = invalidateProgressionReceipt(doc);
    assert(checked.progression_review.execution_status !== "stale");
    assert(!(checked.structure_warnings || []).some((w: string) => w.includes("a changé")));
  } finally {
    globalThis.fetch = previousFetch;
    if (key === undefined) Deno.env.delete("ANTHROPIC_API_KEY"); else Deno.env.set("ANTHROPIC_API_KEY", key);
  }
});

// « Ton cas d'abord » (04/10/2026) : avec un cas personnel fourni, la recherche
// passe en mode appui et la rédaction reçoit son cas comme preuve centrale ;
// sans cas, la recherche de profondeur et la lecture sociale restent (#1292).
for (const lived of [true, false]) Deno.test(`ton cas d'abord : recherche et rédaction, cas fourni=${lived}`, async () => {
  resetDeps();
  // deno-lint-ignore no-explicit-any
  let research: any = null, system = "", user = "";
  // deno-lint-ignore no-explicit-any
  _deps.fetchDepthMaterial = (async (o: any) => { research = o; return "« 2 100 € TTC » : un site vitrine coûte dès 1 000 € en agence (La Fabrique du Net, 2026), assez long pour être gardé."; }) as any;
  // deno-lint-ignore no-explicit-any
  _deps.callAnthropic = (async (options: any) => { system = options.system; user = JSON.stringify(options.messages); throw new Error("arrêt du test après capture"); }) as any;
  const deepening_answers = lived
    ? { "Qu'est-ce que l'IA a changé ?": "Avant je ne faisais que la stratégie. Aujourd'hui je livre stratégie, site et e-mails pour 2 100 € TTC." }
    : undefined;
  await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: "prise_de_position", subject: "Oui, j'utilise l'IA générative", deepening_answers }));
  assertEquals(research.mode, lived ? "support" : "depth");
  if (lived) {
    assert(String(research.livedCase).includes("2 100 € TTC"));
    assert(system.includes("TON CAS D'ABORD"));
    assert(system.includes("MATIÈRE D'APPUI"));
    assert(!system.includes("un « on » ou « nous » collectif peut porter cette lecture"));
    assert(user.includes("SON CAS PERSONNEL"));
  } else {
    assert(system.includes("un « on » ou « nous » collectif peut porter cette lecture"));
    assert(system.includes("MATIÈRE DE PROFONDEUR"));
    assert(!system.includes("TON CAS D'ABORD"));
  }
});

// Actu (05/10/2026, « l'actu déclenche, ton ressenti porte le contenu ») : le
// sujet envoyé par le front est l'accroche écrite par l'IA (NewsjackingPanel),
// souvent en « je ». Elle ne coupe plus la recherche de profondeur ; avec ses
// réponses, son ressenti porte le contenu (consigne unique, sans « Ton cas d'abord »).
for (const withFeeling of [false, true]) Deno.test(`actu : recherche en profondeur et consigne d'actu, ressenti fourni=${withFeeling}`, async () => {
  resetDeps();
  // deno-lint-ignore no-explicit-any
  let research: any = null, system = "", user = "";
  // deno-lint-ignore no-explicit-any
  _deps.fetchDepthMaterial = (async (o: any) => { research = o; return "Meta Verified coûte 9,99 € par mois aux États-Unis depuis 2023 (Meta, 2023) ; assez long pour être gardé dans le bloc."; }) as any;
  // deno-lint-ignore no-explicit-any
  _deps.callAnthropic = (async (options: any) => { system = options.system; user = JSON.stringify(options.messages); throw new Error("arrêt du test après capture"); }) as any;
  const news_context = "ACTUALITÉ : Meta lance Verified en France à 9,99 € par mois\nSource : Le Monde\nRésumé : abonnement de certification.\n\nANGLE CHOISI :\nVéhicule : declencheur_externe\nHook : J'ai peur de devoir payer 9,99 € pour exister\nDéveloppement : payer pour être vue.";
  const deepening_answers = withFeeling
    ? { "Quand tu parles de ce sujet, qu'est-ce qu'on te répond, et qu'est-ce que tu sens derrière ?": "On me répond que c'est le prix de la visibilité. Moi j'y vois une taxe sur les petites marques." }
    : null;
  await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: null, subject: "J'ai peur de devoir payer 9,99 € pour exister", news_context, deepening_answers, editorial_angle: null, objective: "visibilite", scenario_origin: "automatic" }));
  assertEquals(research.mode, "depth");
  assertEquals(research.livedCase, undefined);
  assert(String(research.subject).includes("Meta lance Verified"));
  assert(system.includes("MATIÈRE DE PROFONDEUR"));
  assert(!system.includes("MATIÈRE D'APPUI"));
  assert(!system.includes("TON CAS D'ABORD"));
  assert(system.includes("ACTUALITÉ FOURNIE"));
  if (withFeeling) {
    assert(system.includes("L'ACTU DÉCLENCHE, SON RESSENTI PORTE LE CONTENU"));
    assert(!system.includes("Le cas d'actualité reste le sujet jusqu'à la dernière slide"));
    assert(user.includes("SON RESSENTI SUR L'ACTU"));
  } else {
    assert(!system.includes("L'ACTU DÉCLENCHE"));
    assert(system.includes("Le cas d'actualité reste le sujet jusqu'à la dernière slide"));
    assert(system.includes("un « on » ou « nous » collectif peut porter cette lecture"));
  }
});

// 07/10/2026 : slides en brouillon pendant l'écriture, puis étape « fil » annoncée.
Deno.test("carrousel texte : slides en brouillon pendant l'écriture, seulement pour la 1re rédaction", async () => {
  resetDeps();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const doc = { slides: [
    { slide_number: 1, role: "hook", title: "Les retours demandent une direction commune." },
    { slide_number: 2, role: "body", title: "Les remarques contradictoires restent à départager." },
    { slide_number: 3, role: "conclusion", title: "Le choix validé guide les corrections." },
  ], caption: { body: "Un choix commun précède les modifications.", hashtags: [] } };
  const full = JSON.stringify(doc);
  const streamed: boolean[] = [];
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    Object.assign(sink, { model: o.model, total_tokens: 10 });
    streamed.push(typeof o.onText === "function");
    if (o.onText) for (let cut = 1; cut <= full.length; cut += 9) o.onText(full.slice(0, cut));
    return full;
  }) as any;
  _deps.reviewThread = async (d: any) => verdict(d);
  try {
    const req = makeHooksRequest({ type: "express_full", subject: "Choisir une direction", slide_count: 3 });
    const res = await handleRequest(new Request(req.url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: await req.text() }));
    const events = (await res.text()).split("\n\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
    const drafts = events.filter((e) => e.stage === "draft");
    assertEquals(drafts.map((e) => e.slides.length), [1, 2, 3]);
    assertEquals(drafts[2].slides[1], { n: 2, title: "Les remarques contradictoires restent à départager.", text: "" });
    const stages = events.filter((e) => e.type === "status").map((e) => e.stage);
    assert(stages.indexOf("checking") > stages.lastIndexOf("draft"));
    assertEquals(events.at(-1).type, "done");
    assertEquals(streamed[0], true);
    assert(streamed.slice(1).every((s) => !s));
  } finally { globalThis.fetch = oldFetch; }
});

// 08/10/2026 : titres prévus (Haiku) affichés pendant que le rédacteur réfléchit.
for (const outcome of ["ok", "fails"] as const) Deno.test(`carrousel texte : plan envisagé pendant la réflexion (${outcome})`, async () => {
  resetDeps();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const full = JSON.stringify({ slides: [
    { slide_number: 1, role: "hook", title: "Les retours demandent une direction commune." },
    { slide_number: 2, role: "body", title: "Les remarques contradictoires restent à départager." },
    { slide_number: 3, role: "conclusion", title: "Le choix validé guide les corrections." },
  ], caption: { body: "Un choix commun précède les modifications.", hashtags: [] } });
  let outlineCall: any = null, logged: any[] = [];
  _deps.callAnthropic = (async (o: any, sink: any) => {
    if (o.tool?.name === "plan_envisage") {
      outlineCall = o;
      if (outcome === "fails") throw new Error("indisponible");
      Object.assign(sink, { input_tokens: 100, output_tokens: 20, total_tokens: 120 });
      return JSON.stringify({ titles: ["Couverture", " <b>Le constat</b> ", "", "La conclusion", 42] });
    }
    throw new Error("appel inattendu");
  }) as any;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    Object.assign(sink, { model: o.model, input_tokens: 1000, output_tokens: 10, total_tokens: 1010 });
    return full;
  }) as any;
  _deps.logUsage = (async (...args: any[]) => { logged = args; }) as any;
  try {
    const req = makeHooksRequest({ type: "express_full", subject: "Choisir une direction", slide_count: 3 });
    const res = await handleRequest(new Request(req.url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: await req.text() }));
    const events = (await res.text()).split("\n\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
    assertEquals(outlineCall.model, HAIKU_MODEL);
    assert(outlineCall.messages[0].content.includes("NE RÉDIGE PAS LE CARROUSEL"));
    const outline = events.filter((e) => e.stage === "outline");
    if (outcome === "ok") {
      assertEquals(outline.map((e) => e.titles), [["Couverture", "Le constat", "La conclusion"]]);
      assertEquals(logged[3], 1010 + 120); // une seule ligne de crédit, jetons du plan compris
    } else {
      assertEquals(outline, []);
      assertEquals(logged[3], 1010);
    }
    assertEquals(events.at(-1).type, "done");
    // Le plan n'entre jamais dans le carrousel livré.
    assert(!JSON.parse(JSON.parse(events.at(-1).full).content).slides.some((s: any) => s.title === "Le constat"));
  } finally { globalThis.fetch = oldFetch; }
});

// Bilan hebdo 05/10/2026 : sur le récit continu (photo, mixte), le contrôle qualité
// mesurait sans la fiche de marque ni les accroches précédentes → recopie de fiche
// comptée 0, d'où des 100/100. Et les derniers contenus doivent atteindre le rédacteur.
for (const carousel_type of ["photo", "mix"]) Deno.test(`récit continu ${carousel_type} : recopie de fiche mesurée, contenus récents transmis au rédacteur`, async () => {
  resetDeps(); _deps.prepareNarrative = createContinuousNarrative;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const bio = "Je travaille surtout la faïence, parfois le grès, et je décore chaque pièce à main levée.";
  const base = makeFakeSupabase();
  const supabase = { ...base, from: (table: string) => {
    const b = base.from(table);
    if (table === "brand_profile") b.maybeSingle = () => Promise.resolve({ data: { voice_description: bio }, error: null });
    return b;
  } };
  _deps.runPipeline = (async () => ({ ok: true, userId: TEST_USER_ID, supabase, corsHeaders: {}, quota: null })) as any;
  _deps.fetchRecentTexts = async () => ["Des pavots peints\nJe vis dans la Drôme, entourée d'arbres et de nature."];
  const systems: string[] = [];
  _deps.callCarouselWriter = async (o, s) => {
    systems.push(String(o.system));
    if (s) Object.assign(s, { model: o.model, total_tokens: 10 });
    return JSON.stringify({ idea: "Le décor sert la table", hook: "Ce que la main laisse sur la table", caption: {},
      paragraphs: [bio, "Le décor vient sur une forme déjà faite pour servir.", "À table, le motif accompagne le geste de chaque jour."] });
  };
  const plan = [1, 2, 3, 4].map((i) => ({ slide_number: i, role: "description", title_suggestion: "Titre", strategic_note: "Photo", photo_index: i, slide_type: "photo_full",
    contribution: "Relation transmise", inherits: "Point précédent", develops: "Conséquence", source_ids: ["brand"], image_role: "Ambiance" }));
  try {
    const response = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type, scenario_origin: "automatic", confirmed_structure: plan,
      photo_contexts: plan.map(() => ({ context: "Assiette peinte" })), subject: "Présenter mes pièces du quotidien" }));
    assertEquals(response.status, 200);
    const doc = JSON.parse((await response.json()).content);
    assert(systems[0].includes("DÉJÀ ÉCRIT RÉCEMMENT"));
    assert(systems[0].includes("entourée d'arbres"));
    assertEquals(doc.narrative_draft.recent_echo.before, 0);
    assert(doc.quality_check.brand_copy_overlap >= 1, JSON.stringify(doc.quality_check));
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

// 08/10/2026 : la redite d'un contenu récent est aussi mesurée sur les parcours
// classiques (carrousel texte ici) : consigne au rédacteur + compteur du gate,
// qui alimente la re-passe gardée.
Deno.test("carrousel texte : contenus récents transmis au rédacteur, phrase reprise comptée par le gate", async () => {
  resetDeps();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const repeated = "Je vis dans la Drôme, entourée d'arbres et de nature.";
  _deps.fetchRecentTexts = async () => [`Des pavots peints\n${repeated}`];
  const systems: string[] = [];
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    systems.push(String(o.system));
    Object.assign(sink, { model: o.model, total_tokens: 10 });
    return JSON.stringify({ slides: [
      { slide_number: 1, role: "hook", title: "Ce que le paysage change à mes décors" },
      { slide_number: 2, role: "body", title: repeated },
      { slide_number: 3, role: "conclusion", title: "Chaque saison apporte ses couleurs aux pièces." },
    ], caption: { body: "Le paysage nourrit les décors.", hashtags: [] } });
  }) as any;
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", subject: "Ce que le paysage change à mes décors", slide_count: 3 }));
    assertEquals(res.status, 200);
    const doc = JSON.parse((await res.json()).content);
    assert(systems[0].includes("DÉJÀ ÉCRIT RÉCEMMENT"));
    assert(systems[0].includes("entourée d'arbres"));
    assert(doc.quality_check.recent_echoes >= 1, JSON.stringify(doc.quality_check));
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

Deno.test("carrousel texte : sans contenus récents, ni consigne ni compteur", async () => {
  resetDeps();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const systems: string[] = [];
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    systems.push(String(o.system));
    Object.assign(sink, { model: o.model, total_tokens: 10 });
    return JSON.stringify({ slides: [
      { slide_number: 1, role: "hook", title: "Ce que le paysage change à mes décors" },
      { slide_number: 2, role: "body", title: "Je vis dans la Drôme, entourée d'arbres et de nature." },
      { slide_number: 3, role: "conclusion", title: "Chaque saison apporte ses couleurs aux pièces." },
    ], caption: { body: "Le paysage nourrit les décors.", hashtags: [] } });
  }) as any;
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", subject: "Ce que le paysage change à mes décors", slide_count: 3 }));
    const doc = JSON.parse((await res.json()).content);
    assert(!systems[0].includes("DÉJÀ ÉCRIT RÉCEMMENT"));
    assertEquals(doc.quality_check.recent_echoes, 0);
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

// 08/10/2026 : attente vivante des carrousels photo et mixte. Récit continu :
// plan envisagé (Haiku, sans plan validé) puis couverture et paragraphes de la
// 1re rédaction en brouillon ; le carrousel livré reste celui de la rédaction.
for (const carousel_type of ["photo", "mix"]) Deno.test(`récit continu ${carousel_type} : plan envisagé puis paragraphes en brouillon, contenu final inchangé`, async () => {
  resetDeps(); _deps.prepareNarrative = createContinuousNarrative;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const narrative = { idea: "Le décor sert la table", hook: "Ce que la main laisse sur la table", caption: { hook: "Une table", body: "Le décor accompagne.", cta: "", hashtags: [] },
    paragraphs: ["Le décor vient sur une forme déjà faite pour servir.", "À table, le motif accompagne le geste de chaque jour.", "Chaque pièce garde la trace de la main qui l'a peinte."] };
  const full = JSON.stringify(narrative);
  const streamed: boolean[] = [];
  let logged: any[] = [], outlineCall: any = null;
  _deps.callAnthropic = (async (o: any, sink: any) => {
    if (o.tool?.name !== "plan_envisage") throw new Error("appel inattendu");
    outlineCall = o;
    Object.assign(sink, { input_tokens: 100, output_tokens: 20, total_tokens: 120 });
    return JSON.stringify({ titles: ["La couverture", "La forme", "Le décor", "La main"] });
  }) as any;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    Object.assign(sink, { model: o.model, input_tokens: 1000, output_tokens: 10, total_tokens: 1010 });
    streamed.push(typeof o.onText === "function");
    if (o.onText) for (let cut = 1; cut <= full.length; cut += 7) o.onText(full.slice(0, cut));
    return full;
  }) as any;
  _deps.logUsage = (async (...args: any[]) => { logged = args; }) as any;
  try {
    const req = makeHooksRequest({ type: "express_full", carousel_type, scenario_origin: "automatic", subject: "Présenter mes pièces du quotidien",
      photo_contexts: [{ context: "Assiette peinte" }, { context: "Atelier" }], slide_count: 4 });
    const res = await handleRequest(new Request(req.url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: await req.text() }));
    const events = (await res.text()).split("\n\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
    assertEquals(outlineCall.model, HAIKU_MODEL);
    assert(!JSON.stringify(outlineCall.messages).includes("base64"), "le plan n'envoie jamais les photos");
    assertEquals(events.filter((e) => e.stage === "outline").map((e) => e.titles), [["La couverture", "La forme", "Le décor", "La main"]]);
    const drafts = events.filter((e) => e.stage === "draft");
    assertEquals(drafts.map((e) => e.slides.length), [1, 2, 3, 4]); // la couverture d'abord, seule
    assertEquals(drafts[3].slides[0], { n: 1, title: "Ce que la main laisse sur la table", text: "" });
    assertEquals(drafts[3].slides[3], { n: 4, title: "", text: "Chaque pièce garde la trace de la main qui l'a peinte." });
    const stages = events.filter((e) => e.type === "status").map((e) => e.stage);
    // (L'ordre plan/brouillon dépend des durées réelles ; l'écran préfère les slides.)
    assert(stages.lastIndexOf("draft") < stages.indexOf("checking"));
    assertEquals(streamed, [true]);
    const done = JSON.parse(events.at(-1).full);
    const doc = JSON.parse(done.content);
    assertEquals(doc.narrative_draft.paragraphs, narrative.paragraphs);
    assertEquals(doc.slides.length, 4);
    assert(!doc.slides.some((s: any) => [s.title, s.overlay_text].includes("La forme")), "le plan n'entre jamais dans le carrousel");
    assert(done.timings.write_ms >= 0 && done.timings.thread_judge_ms >= 0 && !("judge_ms" in done.timings) && done.timings.total_ms >= done.timings.prep_ms);
    assertEquals(logged[3], 1010 + 120); // une seule ligne de crédit, jetons du plan compris
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

// Plan déjà validé à l'étape « structure » (parcours classique) : ses titres
// partent tout de suite, sans appel au plan ; les slides de la 1re rédaction
// (sortie d'outil) arrivent en brouillon avec leur photo.
for (const carousel_type of ["photo", "mix"]) Deno.test(`carrousel ${carousel_type} à plan validé : plan immédiat sans appel, slides en brouillon avec leur photo`, async () => {
  resetDeps();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const plan = [1, 2, 3].map((i) => ({ slide_number: i, role: i === 1 ? "hook" : i === 3 ? "conclusion" : "body", title_suggestion: ["Ouvrir l'atelier", "Le geste", "La table"][i - 1], strategic_note: "Note", photo_index: i, slide_type: "photo_full" }));
  const written = { slides: plan.map((p, i) => ({ slide_number: i + 1, role: p.role, slide_type: "photo_full", photo_index: i + 1,
    overlay_text: ["La forme choisie précède le décor.", "Le décor rappelle la vaisselle ancienne.", "Ces objets sont faits pour servir au quotidien."][i] })),
    caption: { body: "Des pièces faites pour servir.", hashtags: [] } };
  const full = JSON.stringify(written);
  const streamed: boolean[] = [];
  let outlineCalls = 0;
  _deps.callAnthropic = (async (o: any, sink: any) => {
    if (o.tool?.name === "plan_envisage") outlineCalls++;
    Object.assign(sink, { model: o.model, total_tokens: 1 });
    return JSON.stringify({ slides: [] });
  }) as any;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    Object.assign(sink, { model: o.model, total_tokens: 10 });
    streamed.push(typeof o.onText === "function");
    if (o.onText) for (let cut = 1; cut <= full.length; cut += 11) o.onText(full.slice(0, cut));
    return full;
  }) as any;
  try {
    const req = makeHooksRequest({ type: "express_full", carousel_type, scenario_origin: "user_validated", confirmed_structure: plan, subject: "Présenter mes pièces du quotidien",
      photo_contexts: plan.map(() => ({ context: "Assiette peinte" })) });
    const res = await handleRequest(new Request(req.url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: await req.text() }));
    const events = (await res.text()).split("\n\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
    assertEquals(outlineCalls, 0);
    const statuses = events.filter((e) => e.type === "status");
    assertEquals(statuses.filter((e) => e.stage === "outline").map((e) => e.titles), [["Ouvrir l'atelier", "Le geste", "La table"]]);
    assert(statuses.findIndex((e) => e.stage === "outline") < statuses.findIndex((e) => e.stage === "writing"), "le plan validé part avant la rédaction");
    const drafts = statuses.filter((e) => e.stage === "draft");
    assertEquals(drafts.map((e) => e.slides.length), [1, 2, 3]);
    assertEquals(drafts[2].slides[1], { n: 2, title: "Le décor rappelle la vaisselle ancienne.", text: "", photo: 2 });
    assertEquals(streamed[0], true);
    assert(streamed.slice(1).every((s) => !s), "réparations et relances ne repartent jamais à l'écran");
    const done = JSON.parse(events.at(-1).full);
    assert(done.timings.write_ms >= 0 && done.timings.gate_ms >= 0 && done.timings.thread_ms >= 0);
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

Deno.test("photo dump sans texte : aucun plan envisagé", async () => {
  resetDeps();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  let outlineCalls = 0;
  _deps.callAnthropic = (async (o: any, sink: any) => {
    if (o.tool?.name === "plan_envisage") outlineCalls++;
    Object.assign(sink, { model: o.model, total_tokens: 1 });
    return JSON.stringify({ slides: [] });
  }) as any;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    Object.assign(sink, { model: o.model, total_tokens: 10 });
    return JSON.stringify({ slides: [1, 2, 3].map((n) => ({ slide_number: n, slide_type: "photo_full", photo_index: n, overlay_text: "" })), caption: { body: "Trois photos.", hashtags: [] } });
  }) as any;
  try {
    const req = makeHooksRequest({ type: "express_full", carousel_type: "photo", no_overlay: true, subject: "Mes photos" });
    const res = await handleRequest(new Request(req.url, { method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" }, body: await req.text() }));
    const events = (await res.text()).split("\n\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
    assertEquals(outlineCalls, 0);
    assertEquals(events.filter((e) => e.stage === "outline"), []);
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

// Réserve d'association calculée (09/10/2026) : le récit photo/mixte reçoit
// la réserve de SES photos (59 s à 3 photos), plus 95 s fixes.
for (const carousel_type of ["photo", "mix"]) Deno.test(`récit continu ${carousel_type} : la réserve d'association dépend du nombre de photos`, async () => {
  resetDeps();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const photos = [1, 2, 3].map((i) => ({ base64: "cG90", context: `Photo ${i}` }));
  const seen: number[] = [];
  _deps.prepareNarrative = (async (o: any) => { seen.push(o.reserveMs); throw new Error("arrêt du test"); }) as any;
  try {
    const req = makeHooksRequest({ type: "express_full", carousel_type, scenario_origin: "automatic", subject: "Mes pièces", photos, slide_count: 4 });
    await (await handleRequest(new Request(req.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: await req.text() }))).text();
    assertEquals(seen, [photoMatchReserveMs({ photos })]);
    assertEquals(seen[0], 59000);
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

// Durées gardées en base (09/10/2026) : les journaux edge s'effacent en quelques
// heures. La ligne content_quality_events du carrousel porte content_preview.durees.
for (const carousel_type of ["photo", "mix"]) Deno.test(`récit continu ${carousel_type} : durées par étape enregistrées avec la mesure de qualité, sans texte`, async () => {
  resetDeps(); _deps.prepareNarrative = createContinuousNarrative;
  const oldFetch = globalThis.fetch;
  const inserts: any[] = [];
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.includes("content_quality_events") && init?.body) inserts.push(JSON.parse(init.body));
    return new Response("{}", { status: 503 });
  }) as typeof fetch;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    if (sink) Object.assign(sink, { model: o.model, total_tokens: 7 });
    return JSON.stringify({ idea: "Une singularité utile", hook: "Une pièce unique pour le quotidien",
      paragraphs: ["Le geste rend chaque dessin unique.", "Les formes restent utiles au quotidien.", "Quelques objets suffisent pour la table."], caption: {} });
  }) as any;
  _deps.matchPhotos = async (doc: any) => ({ ...doc, photo_review: { execution_status: "completed", reason: "reviewed", ambient_fallback: [3] } });
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type, scenario_origin: "automatic", slide_count: 4,
      subject: "Une pièce peinte à la main reste utile", photos: [1, 2].map(() => ({ base64: "aGVsbG8=" })) }));
    assertEquals(res.status, 200);
    const timings = (await res.json()).timings;
    const row = [inserts].flat(2).find((r: any) => r?.content_preview?.durees);
    assert(row, "aucune ligne avec durées");
    const d = row.content_preview.durees;
    assertEquals(d.label, `continuous_${carousel_type}`);
    assertEquals(d.photos, 2);
    assertEquals(d.slides, 4);
    assertEquals(d.association, { status: "completed", raison: "reviewed", ambiance: 1 });
    assertEquals(d.write_ms, timings.write_ms);
    assertEquals(d.total_ms, timings.total_ms);
    assert(typeof d.match_ms === "number" && typeof d.thread_judge_ms === "number");
    assert(!JSON.stringify(d).includes("dessin"), "aucun texte du carrousel dans les durées");
    assert(row.content_preview.fil, "l'issue du fil reste enregistrée");
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

// 12/10/2026 : le compte rendu du plan est gardé en base (bilan du lundi), pas
// seulement dans les journaux edge. Nombres et codes seulement, jamais de texte.
Deno.test("plan : compte rendu gardé en base, sans texte, pour chaque issue", async () => {
  const rows: any[] = [];
  const capture = () => { _deps.logPlan = (async (userId: string, ws: unknown, plan: any, model?: string) => { rows.push({ userId, ws, plan, model }); }) as any; };
  const slides = (n: number) => Array.from({ length: n }, (_, i) => ({ slide_number: i + 1, role: i ? "body" : "hook", title_suggestion: "Titre confidentiel", strategic_note: "Note confidentielle", ...(i ? {} : { photo_index: 1 }) }));
  const send = (extra: Record<string, unknown> = {}) => handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", slide_count: 3, photos: [{ base64: "aGVsbG8=" }, { base64: "aGVsbG8=" }], ...extra }));

  // Plan vide rattrapé par le second appel.
  resetDeps(); capture();
  let calls = 0;
  _deps.callAnthropic = (async () => JSON.stringify(++calls === 1 ? { slides: [] } : { total_slides: 3, slides: slides(3) })) as any;
  assertEquals((await send()).status, 200);
  assertEquals(rows.length, 1);
  const r = rows[0];
  assertEquals([r.userId, r.ws], [TEST_USER_ID, TEST_WORKSPACE_ID]);
  assert(typeof r.model === "string" && r.model.length > 0);
  const { duree_ms, ...rest } = r.plan;
  assert(typeof duree_ms === "number" && duree_ms >= 0);
  assertEquals(rest, { type: "photo", appels: 2, gagnant: 2, delai_depasse: false, plans_vides: 1, mauvaise_longueur: 0, photos: 2,
    slides_demandees: 3, slides_obtenues: 3, slides_avec_photo: 1, longueur_approchee: false, erreur: null, erreurs_appels: ["structure_vide"] });
  assertEquals(/confidentiel/i.test(JSON.stringify(rows)), false, "jamais de texte du plan");

  // Deux plans vides : erreur structure_vide rendue à l'écran, et gardée.
  resetDeps(); capture(); rows.length = 0;
  _deps.callAnthropic = (async () => JSON.stringify({ slides: [] })) as any;
  assertEquals((await (await send()).json()).error, "structure_vide");
  assertEquals([rows[0].plan.erreur, rows[0].plan.plans_vides, rows[0].plan.slides_obtenues], ["structure_vide", 2, null]);

  // Erreur définitive de l'API (pas de second appel) : levée comme avant, gardée en code.
  resetDeps(); capture(); rows.length = 0;
  _deps.callAnthropic = (async () => { throw Object.assign(new Error("Rate limited « détail »"), { status: 429 }); }) as any;
  await send().catch(() => null);
  assertEquals([rows[0].plan.erreur, rows[0].plan.appels], ["http_429", 1]);

  // Une base qui échoue ne casse jamais le plan.
  resetDeps();
  _deps.logPlan = (async () => { throw new Error("base lente"); }) as any;
  _deps.callAnthropic = (async () => JSON.stringify({ total_slides: 3, slides: slides(3) })) as any;
  assertEquals((await send()).status, 200);
});

// Photos libres de droit (12/10/2026) : seulement en « Tes photos en fond »,
// après l'association finale, avec le contexte de marque ; reçu dans les durées.
for (const carousel_type of ["photo", "mix"]) Deno.test(`récit continu ${carousel_type} : photos d'ambiance libres de droit ${carousel_type === "photo" ? "proposées" : "jamais demandées"}`, async () => {
  resetDeps(); _deps.prepareNarrative = createContinuousNarrative;
  const oldFetch = globalThis.fetch;
  const inserts: any[] = [];
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.includes("content_quality_events") && init?.body) inserts.push(JSON.parse(init.body));
    return new Response("{}", { status: 503 });
  }) as typeof fetch;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    if (sink) Object.assign(sink, { model: o.model, total_tokens: 7 });
    return JSON.stringify({ idea: "Une singularité utile", hook: "Une pièce unique pour le quotidien",
      paragraphs: ["Le geste rend chaque dessin unique.", "Les formes restent utiles au quotidien.", "Quelques objets suffisent pour la table."], caption: {} });
  }) as any;
  _deps.matchPhotos = async (doc: any) => ({ ...doc, photo_review: { execution_status: "completed", reason: "reviewed", ambient_fallback: [3] } });
  const seen: any[] = [];
  _deps.stockAmbient = (async (doc: any, opts: any) => {
    seen.push({ matched: doc.photo_review?.reason, branding: typeof opts.brandingContext === "string" });
    return { ...doc, slides: doc.slides.map((s: any, i: number) => i === 2 ? { ...s, stock_ambient: { id: "9" } } : s),
      photo_review: { ...doc.photo_review, stock_ambient: { status: "completed", slides: [3] } } };
  }) as any;
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type, scenario_origin: "automatic", slide_count: 4,
      subject: "Une pièce peinte à la main reste utile", photos: [1, 2].map(() => ({ base64: "aGVsbG8=" })) }));
    assertEquals(res.status, 200);
    const json = await res.json();
    const content = JSON.parse(json.content);
    const d = [inserts].flat(2).find((r: any) => r?.content_preview?.durees).content_preview.durees;
    if (carousel_type === "photo") {
      assertEquals(seen, [{ matched: "reviewed", branding: true }]);
      assertEquals(content.slides[2].stock_ambient, { id: "9" });
      assertEquals(d.association.libres, 1);
      assert(typeof json.timings.stock_ms === "number");
    } else {
      assertEquals(seen, []);
      assertEquals(d.association.libres, undefined);
    }
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

// QA du 12/11/2026 (Auriana) : « Tes photos en fond » (carousel_type photo) est
// son rendu préféré, sur Instagram ET LinkedIn. La paire avant/après marquée par
// l'étape « Que montre chaque photo ? » doit arriver au plan (répartition des
// photos) et à la rédaction du récit, avec le contexte de chaque photo.
const PAIR_PHOTOS = [
  { base64: "aGVsbG8=", mimeType: "image/jpeg", context: "AVANT — cuisine" },
  { base64: "aGVsbG8=", mimeType: "image/jpeg", context: "Façade de l'immeuble" },
  { base64: "aGVsbG8=", mimeType: "image/jpeg", context: "APRÈS — cuisine" },
];
const allText = (o: any) => [String(o?.system ?? ""), ...(o?.messages || []).flatMap((m: any) =>
  typeof m.content === "string" ? [m.content] : (m.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text))].join("\n");
for (const channel of ["instagram", "linkedin"]) {
  Deno.test(`photos en fond (${channel}) : contexte et paire avant/après dans le plan`, async () => {
    resetDeps();
    const prompts: string[] = [];
    _deps.callAnthropic = (async (o: any) => {
      prompts.push(allText(o));
      return JSON.stringify({ strategic_rationale: "ok", narrative_thread: "fil", total_slides: 3, carousel_type: "photo",
        slides: [1, 2, 3].map(n => ({ slide_number: n, role: "content", title_suggestion: "T", strategic_note: "n", photo_index: n })) });
    }) as any;
    try {
      const res = await handleRequest(makeHooksRequest({ type: "structure_proposal", carousel_type: "photo", channel, slide_count: 3, photos: PAIR_PHOTOS }));
      assertEquals(res.status, 200);
      const p = prompts.join("\n");
      assert(p.includes("Photo 2 — contexte fourni par la personne : Façade de l'immeuble"));
      assert(p.includes("la photo 1 est l'avant, la photo 3 est l'après"));
      assert(p.includes("deux slides photo qui se suivent"));
    } finally { resetDeps(); }
  });

  Deno.test(`photos en fond (${channel}) : contexte et paire avant/après dans la rédaction du récit`, async () => {
    resetDeps(); _deps.prepareNarrative = createContinuousNarrative;
    const prompts: string[] = [];
    _deps.callCarouselWriter = (async (o: any) => {
      prompts.push(allText(o));
      return JSON.stringify({ photo_mismatch: { reason: "arrêt du test après la lecture du prompt" } });
    }) as any;
    const oldFetch = globalThis.fetch;
    globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
    try {
      await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: "photo", channel, slide_count: 5, scenario_origin: "automatic", photos: PAIR_PHOTOS }));
      const p = prompts.join("\n");
      assert(prompts.length > 0, "la rédaction du récit doit être appelée");
      assert(p.includes("Façade de l'immeuble"));
      assert(p.includes("la photo 1 est l'avant, la photo 3 est l'après"), "consigne avant/après absente du récit");
    } finally { globalThis.fetch = oldFetch; resetDeps(); }
  });
}

// Appel à investir (QA du 12/11/2026, règle étendue au carrousel) : la règle
// ferme de _shared/investment-solicitation.ts arrive à la rédaction seulement
// si la demande parle de faire investir d'autres personnes.
for (const [subject, expected] of [
  ["je cherche des investisseurs pour cofinancer un immeuble, ticket à partir de 50 k€", true],
  ["avant / après de la rénovation d'un salon", false],
] as const) Deno.test(`carrousel : règle « appel à investir » ${expected ? "présente" : "absente"} (${subject.slice(0, 30)}…)`, async () => {
  resetDeps();
  let system = "";
  _deps.callCarouselWriter = (async (options: any, sink: any) => {
    system = JSON.stringify(options.system);
    Object.assign(sink, { model: options.model, total_tokens: 1 });
    return JSON.stringify({ hooks: [] });
  }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "hooks", subject }));
  await res.text();
  assertEquals(res.status, 200);
  assertEquals(system.includes("APPEL À INVESTIR"), expected);
});

// Bilan hebdo 16/11/2026 : une cliente lance 2 carrousels du même sujet à 2 min
// d'écart. La ligne du 1er ne s'écrit qu'à sa fin (~3 min) : au départ du 2e la
// lecture des accroches est vide, la garde anti-redite restait non armée (0/2).
// Les accroches sont relues juste avant le gate : l'accroche arrivée entre-temps arme la garde.
for (const variant of ["text", "photo", "mix"]) Deno.test(`garde anti-redite ${variant} : accroche arrivée pendant la rédaction → garde armée au gate`, async () => {
  resetDeps(); if (variant !== "text") _deps.prepareNarrative = createContinuousNarrative;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const lectures: Array<[string, string, unknown]> = [];
  const SUJET = "Une pièce peinte à la main reste utile";
  _deps.fetchHooks = (async (userId: string, subject: string, _limit: unknown, workspaceId: unknown) => {
    lectures.push([userId, subject, workspaceId]);
    // 1re lecture (départ de la requête) : rien. Ensuite : la 1re génération a fini.
    return lectures.length === 1 ? [] : ["Ce qui m'a retenue si longtemps dans la robe d'avocate"];
  }) as any;
  const paragraphs = ["Le geste rend chaque dessin unique.", "Les formes restent utiles au quotidien.", "Quelques objets suffisent pour la table."];
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    if (sink) Object.assign(sink, { model: o.model, total_tokens: 10 });
    return variant === "text"
      ? JSON.stringify({ slides: ["Une pièce unique pour le quotidien", ...paragraphs.slice(0, 2)].map((title, i) => ({ slide_number: i + 1, role: i === 0 ? "hook" : i === 2 ? "conclusion" : "body", title })), caption: { body: "Le geste et l'usage vont ensemble.", hashtags: [] } })
      : JSON.stringify({ idea: "Une singularité utile", hook: "Une pièce unique pour le quotidien", paragraphs, caption: {} });
  }) as any;
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: variant, subject: SUJET, slide_count: variant === "text" ? 3 : 4,
      ...(variant !== "text" ? { scenario_origin: "automatic", photos: [1, 2].map(() => ({ base64: "aGVsbG8=" })) } : {}) }));
    assertEquals(res.status, 200);
    const doc = JSON.parse((await res.json()).content);
    assert(lectures.length >= 2, "les accroches doivent être relues avant le gate");
    for (const l of lectures) assertEquals(l, [TEST_USER_ID, SUJET, TEST_WORKSPACE_ID]);
    // null = garde non armée ; 0 = armée, aucune redite (accroches différentes).
    assertEquals(doc.quality_check.hook_echoes_before, 0);
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

Deno.test("garde anti-redite : une relecture en panne ne bloque pas la génération", async () => {
  resetDeps();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  let lectures = 0;
  _deps.fetchHooks = (async () => { if (++lectures > 1) throw new Error("Panne simulée"); return []; }) as any;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    Object.assign(sink, { model: o.model, total_tokens: 10 });
    return JSON.stringify({ slides: [
      { slide_number: 1, role: "hook", title: "Les retours demandent une direction commune." },
      { slide_number: 2, role: "body", title: "Les remarques contradictoires restent à départager." },
      { slide_number: 3, role: "conclusion", title: "Le choix validé guide les corrections." },
    ], caption: { body: "Un choix commun précède les modifications.", hashtags: [] } });
  }) as any;
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: "text", subject: "Choisir une direction avant de modifier", slide_count: 3 }));
    assertEquals(res.status, 200);
    assertEquals(lectures, 2);
    assertEquals(JSON.parse((await res.json()).content).quality_check.hook_echoes_before, null);
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

// ── Sonde « 🚫 Générations refusées » (26/11/2026) ──
Deno.test("refus de validation : la demande refusée laisse une trace (fonction, message, compte), la demande valide n'en laisse pas", async () => {
  resetDeps();
  const traces: any[] = [];
  _deps.noterRefusValidation = (async (userId: any, fonction: string, message: string, body: any) => { traces.push({ userId, fonction, message, type: body?.type }); }) as any;
  // Plan renvoyé avec un champ que la validation refuse (ici un numéro de slide en texte).
  const refusee = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: "photo", confirmed_structure: [{ slide_number: "un", role: "hook", title_suggestion: "T", strategic_note: "N" }] }));
  assertEquals(refusee.status, 400);
  assert((await refusee.text()).includes("Données invalides"));
  assertEquals(traces.length, 1);
  assertEquals(traces[0].fonction, "carousel-ai");
  assertEquals(traces[0].type, "express_full");
  assert(traces[0].message.startsWith("Données invalides: confirmed_structure.0.slide_number"), traces[0].message);
  assert(typeof traces[0].userId === "string" && traces[0].userId.length > 0, "compte connu au moment du refus");
  // Le cas du 25/11 (position abîmée) ne refuse plus depuis #2053 : aucune trace.
  traces.length = 0;
  _deps.callCarouselWriter = (async (_o: any, sink: any) => { Object.assign(sink, { total_tokens: 1, model: "claude-opus-5-5" }); return JSON.stringify({ slides: [{ slide_number: 1, role: "hook", photo_index: 1, slide_type: "photo_full", overlay_text: "Passage" }], caption: {} }); }) as any;
  const oldFetch = globalThis.fetch;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  try {
    const ok = await handleRequest(makeHooksRequest({ type: "express_full", carousel_type: "photo", slide_count: 1, photos: [{ base64: "aGVsbG8=" }], confirmed_structure: [{ slide_number: 1, role: "hook", title_suggestion: "T", strategic_note: "N", photo_index: 1, slide_type: "photo_full", overlay_position: 'bottom_right".replace("bottom_right' }] }));
    await ok.text();
    assertEquals(traces.length, 0);
  } finally { globalThis.fetch = oldFetch; resetDeps(); }
});

// 26/11/2026 (mixte 9 slides, trois essais en ligne) : 1er contrôle 40 à 56 s, le 2e
// coupé à 45,0 s (« review-invalid »), réparation jetée, ~80 s perdues. Le 2e reçoit
// la durée mesurée du 1er + 25 % ; si ce temps ne tient pas, la réparation ne part pas.
import { recheckJudgeCapMs } from "./steps/finalize.ts";
Deno.test("2e contrôle : calé sur la durée mesurée du 1er, borné", () => {
  assertEquals(recheckJudgeCapMs(45_000, 0, 60_000), 45_000);
  assertEquals(recheckJudgeCapMs(45_000, 20_000, 60_000), 45_000);
  assertEquals(recheckJudgeCapMs(45_000, 56_000, 60_000), 70_000);
  assertEquals(recheckJudgeCapMs(45_000, 100_000, 60_000), 75_000);
});
for (const judgeEndMs of [100_000, 175_000]) Deno.test(`2e contrôle : 1er contrôle de 56 s, fini à ${judgeEndMs / 1000} s`, async () => {
  resetDeps();
  const oldFetch = globalThis.fetch, now = Date.now; let offset = 0;
  const t0 = now();
  Date.now = () => t0 + offset;
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 503 }))) as typeof fetch;
  const draft = { slides: [
    { slide_number: 1, role: "hook", title: "Les retours demandent une direction commune." },
    { slide_number: 2, role: "body", title: "Les remarques contradictoires restent à départager." },
    { slide_number: 3, role: "conclusion", title: "Le choix validé guide les corrections." },
  ], caption: { body: "Un choix commun précède les modifications.", hashtags: [] } };
  let writes = 0, judges = 0, recheck: any = null;
  _deps.callCarouselWriter = (async (o: any, sink: any) => {
    writes++; Object.assign(sink, { model: o.model, total_tokens: 10 });
    await Promise.resolve();
    if (writes === 1) offset += 30_000; else offset += 30_000;
    return JSON.stringify(draft);
  }) as any;
  _deps.reviewThread = async (doc: any, options: any) => {
    if (judges++ === 0) {
      offset = judgeEndMs;
      const r: any = await verdict(doc, ["La conclusion est insuffisamment préparée."]);
      Object.defineProperty(r, "elapsed_ms", { value: 56_000, enumerable: false });
      return r;
    }
    recheck = { abort: options.abortTimeoutMs, call: options.callTimeoutMs };
    return verdict(doc);
  };
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", subject: "Choisir une direction avant de modifier", slide_count: 3 }));
    assertEquals(res.status, 200);
    const doc = JSON.parse((await res.json()).content);
    assert(!JSON.stringify(doc).includes("elapsed_ms"), "la durée ne part pas dans le reçu");
    if (judgeEndMs < 150_000) {
      assertEquals([writes, judges], [2, 2]);
      // 56 s + 25 % = 70 s pour le 2e contrôle, au lieu de 45 s.
      assertEquals([recheck.abort, recheck.call], [70_000, 70_000]);
    } else {
      // Il reste 95 s : 30 s de réparation + 70 s de contrôle + 10 s ne tiennent pas, rien n'est lancé.
      assertEquals([writes, judges], [1, 1]);
      assertEquals(doc.progression_review.repair_skipped, "time-budget");
    }
  } finally { globalThis.fetch = oldFetch; Date.now = now; }
});

// 27/11/2026 : réécriture automatique coupée en ligne (6 lancées en 7 jours, 2 gardées,
// ~70 s d'attente à chaque fois). Le juge reste, ses remarques partent telles quelles.
Deno.test("fil : réécriture automatique coupée → un seul appel d'écriture, un seul juge, les remarques restent", async () => {
  resetDeps();
  _deps.autoThreadRepair = false;
  const draft = { slides: [
    { slide_number: 1, role: "hook", title: "Les retours demandent une direction commune." },
    { slide_number: 2, role: "body", title: "Les remarques contradictoires restent à départager." },
    { slide_number: 3, role: "conclusion", title: "Le choix validé guide les corrections." },
  ], caption: { body: "Un choix commun précède les modifications.", hashtags: [] } };
  let writes = 0, judges = 0;
  _deps.callCarouselWriter = (async (o: any, sink: any) => { writes++; Object.assign(sink, { model: o.model, total_tokens: 10 }); return JSON.stringify(draft); }) as any;
  _deps.reviewThread = async (doc: any) => { judges++; return verdict(doc, ["La conclusion est insuffisamment préparée."]); };
  try {
    const res = await handleRequest(makeHooksRequest({ type: "express_full", subject: "Choisir une direction avant de modifier", slide_count: 3 }));
    assertEquals(res.status, 200);
    const data = await res.json(), doc = JSON.parse(data.content);
    assertEquals([writes, judges], [1, 1]);
    assertEquals(doc.progression_review.verdict, "needs_repair");
    assertEquals(doc.progression_review.issues, ["La conclusion est insuffisamment préparée."]);
    assertEquals(doc.progression_review.repair, undefined);
    assertEquals(doc.progression_review.repair_skipped, undefined);
    assertEquals(data.timings.thread_repair_ms, undefined);
    assert(doc.structure_warnings.length > 0);
  } finally { resetDeps(); }
});

// 27/11/2026 : un appel bloqué aux questions est relancé vite (15 s sans photo, 20 s avec),
// au lieu de 30 et 60 s ; un essai normal prend 3 à 5 s.
for (const [withPixels, attendu] of [[false, 15000], [true, 20000]] as const) Deno.test(`questions carrousel : délai d'un essai ${attendu} ms (photos=${withPixels})`, async () => {
  resetDeps(); const delais: number[] = [];
  _deps.callAnthropic = (async (o: any) => { delais.push(o.abortTimeoutMs); return JSON.stringify({ questions: [] }); }) as any;
  const res = await handleRequest(makeHooksRequest({ type: "deepening_questions", carousel_type: withPixels ? "photo" : "storytelling", subject: "Rénovation", ...(withPixels ? { photos: [{ base64: "aGVsbG8=" }] } : {}) }));
  assertEquals(res.status, 200);
  assertEquals(delais, [attendu]);
});
