// « Je te pose des questions » (écran Idée de /creer, 14/11/2026) : partie sans écran.
//
// Elle raconte un moment vécu en 4 réponses (scène, paroles, ressenti, déclic) ;
// un titre et un angle en sont tirés (content-coaching, modes story_questions /
// story_idea, supabase/functions/content-coaching/story.ts).
//
// Ses réponses vivent À PART des réponses de l'étape Précisions : ces dernières
// sont vidées quand le sujet change (passage à l'étape Format) et par « Passer ».
// Elles sont ajoutées au moment d'écrire (`withStoryAnswers`), dans un ordre choisi :
// le serveur lit les 3 premières réponses comme anecdote, émotion, conviction
// (stream-body.ts, preGenAnswers) → scène, ressenti, déclic, puis les paroles.
// Développées, elles font reconnaître « son propre cas » (lived-case.ts) : le
// contenu raconte SA scène au lieu d'un vécu inventé.
import { invokeWithTimeout } from "@/lib/invoke-with-timeout";

export type StoryBeat =
  | "scene" | "paroles" | "ressenti" | "declic"
  // Deux chemins (29/11/2026) : « à enregistrer » et « à envoyer ».
  | "croyance" | "preuve" | "geste" | "injustice" | "destinataire";
/** `help` : relances pour creuser quand rien ne vient (Loom du 30/11/2026), repliées sous la question. */
export interface StoryQuestion { id: StoryBeat; question: string; placeholder: string; help?: string[] }
export interface StoryAnswer { id: StoryBeat; question: string; answer: string }
export interface StoryIdea { titre: string; angle: string }
/** Histoire prise pour le contenu : ses réponses et le titre qu'elle a gardé. */
export interface TakenStory { subject: string; answers: StoryAnswer[] }

/** Même texte que GENERIC_STORY_QUESTIONS côté serveur : repli hors ligne. */
export const GENERIC_STORY_QUESTIONS: StoryQuestion[] = [
  { id: "scene", question: "Raconte-moi un moment récent qui t'a marquée dans ton travail.", placeholder: "Le jour, le lieu, ce qui s'est passé." },
  { id: "paroles", question: "Qu'est-ce qui a été dit, mot pour mot ?", placeholder: "Sa phrase, puis ta réponse." },
  { id: "ressenti", question: "Qu'as-tu ressenti sur le moment ?", placeholder: "Agacée, touchée, surprise…" },
  { id: "declic", question: "Qu'est-ce que tu veux que tes lectrices en retiennent ?", placeholder: "Ce que tu en as tiré, en une phrase." },
];

/**
 * Deux chemins (demande de Laetitia du 29/11/2026) : faire sortir une histoire qui
 * donne une raison de partager le post (monnaie sociale). Elle choisit d'abord le
 * but, puis 4 questions fixes qui reprennent la même histoire. Plus d'attente : les
 * questions ne passent plus par l'IA (l'ancienne version adaptait des questions
 * générales scène / paroles / ressenti / déclic à sa fiche).
 */
export type StoryGoal = "enregistrer" | "envoyer";

export const STORY_PATHS: Record<StoryGoal, StoryQuestion[]> = {
  enregistrer: [
    { id: "croyance", question: "Quel conseil tout le monde donne dans ton métier, et que tu ne suis pas ?", placeholder: "« Il faut… », alors que moi je…", help: ["Une phrase qu'on répète en formation, en podcast ou sur LinkedIn, et qui t'agace ?", "Une chose que tu déconseilles à tes clientes, alors que d'autres la vendent ?", "Un « il faut » que tu as arrêté de faire, et tu t'en portes mieux ?"] },
    { id: "scene", question: "Raconte une fois où tu as fait l'inverse : avec qui, et qu'est-ce qui s'est passé ?", placeholder: "C'était avec une cliente qui…", help: ["La dernière cliente avec qui tu as fait autrement : qu'est-ce qu'elle voulait au départ ?", "Le moment où tu as dit « non, on ne va pas faire comme ça » ?", "Une fois où tu as hésité à suivre le conseil, puis tu ne l'as pas suivi ?"] },
    { id: "preuve", question: "Qu'est-ce que ça a changé, concrètement ? Un chiffre, un geste ou une phrase entendue.", placeholder: "Avant elle…, maintenant elle…", help: ["Une phrase qu'elle t'a dite après, mot pour mot ?", "Ce qu'elle fait maintenant et qu'elle ne faisait pas avant ?", "Un chiffre que tu as vu bouger : réponses, ventes, temps gagné ?"] },
    { id: "geste", question: "Si une lectrice voulait essayer demain matin, elle ferait quoi en premier ?", placeholder: "D'abord, elle…", help: ["Le tout premier geste, celui qui prend cinq minutes ?", "Ce que tu fais faire en premier à une cliente qui arrive ?", "Ce qu'elle peut arrêter de faire dès demain ?"] },
  ],
  envoyer: [
    { id: "injustice", question: "Qu'est-ce qui t'énerve dans ton secteur, que tes clientes subissent sans le savoir ?", placeholder: "On leur fait croire que…", help: ["Une promesse qu'on leur vend et qui ne tient pas ?", "Un tarif, une règle ou un piège qu'elles découvrent trop tard ?", "Une phrase de vendeur qui te fait lever les yeux au ciel ?"] },
    { id: "scene", question: "Raconte une fois où tu l'as vu de près : qui, quand, ce qui s'est passé.", placeholder: "Une cliente m'a montré…", help: ["Une cliente qui est arrivée chez toi après s'être fait avoir : qu'est-ce qu'elle t'a montré ?", "Un devis, un message ou un contrat que tu as relu pour quelqu'un ?", "Le jour où tu as compris que ça arrivait souvent ?"] },
    { id: "preuve", question: "Qu'est-ce qui prouve que ce n'est pas juste ton avis ? Un chiffre, un exemple, une règle.", placeholder: "Un chiffre, une règle, un exemple vu…", help: ["Combien de clientes t'en ont parlé cette année ?", "Une règle, une loi ou un chiffre public que tu connais ?", "Un exemple que tout le monde peut vérifier ?"] },
    { id: "destinataire", question: "À qui ta lectrice aurait envie d'envoyer ce post ?", placeholder: "À une amie qui…", help: ["Une amie qui est en train de signer le même genre de contrat ?", "Une collègue qui se pose la question en ce moment ?", "Quelqu'un qui lui a donné le mauvais conseil ?"] },
  ],
};

export const STORY_GOAL_LABEL: Record<StoryGoal, string> = {
  enregistrer: "Post à enregistrer : un conseil à contre-pied",
  envoyer: "Post à envoyer : une injustice prouvée, un ennemi commun",
};

/**
 * Consigne d'écriture du chemin : surtout la FIN du post, qui déclenche le geste.
 * 29/11/2026 (essai réel) : le post « à enregistrer » finissait sur le geste PUIS une
 * question ouverte, qui reprenait la dernière place ; les règles générales d'écriture
 * permettent une question finale, la consigne du chemin l'interdit ici.
 */
export const STORY_GOAL_BRIEF: Record<StoryGoal, string> = {
  enregistrer: "Post fait pour être ENREGISTRÉ. Il défend un conseil à contre-pied de ce que tout le monde dit dans son métier, prouvé par son histoire. Termine par le geste concret à essayer (sa réponse « demain matin »), assez clair pour qu'on garde le post pour l'appliquer. Ce geste est la DERNIÈRE chose écrite dans le texte : rien après, ni question, ni « et vous ? », ni phrase d'ouverture.",
  envoyer: "Post fait pour être ENVOYÉ à quelqu'un. Il nomme une injustice que ses clientes subissent sans le savoir, prouvée par son histoire et sa preuve (jamais un coup de gueule sans preuve). Termine en pensant à la personne à qui on l'enverrait (sa réponse « à qui »), sans écrire « partage ce post ». Cette pensée est la DERNIÈRE chose écrite dans le texte : pas de question après.",
};

/** Le chemin d'une histoire, lu dans ses réponses (les anciennes histoires n'en ont pas). */
export function storyGoalOf(answers: StoryAnswer[]): StoryGoal | null {
  if (answers.some((a) => a.id === "croyance" || a.id === "geste")) return "enregistrer";
  if (answers.some((a) => a.id === "injustice" || a.id === "destinataire")) return "envoyer";
  return null;
}

/** Préfixe des clés : le modèle qui rédige voit que c'est son vécu, pas une précision. */
export const STORY_KEY_PREFIX = "Histoire vécue · ";
const GENERATION_ORDER: StoryBeat[] = ["scene", "ressenti", "declic", "paroles"];
/**
 * Avec un chemin, le serveur lit les 3 premières valeurs comme anecdote, émotion
 * (« guide le ton de TOUT le contenu »), conviction : la scène, la consigne du
 * chemin, puis ce qu'elle défend. La preuve et la fin suivent.
 */
const GOAL_ORDER: Record<StoryGoal, StoryBeat[]> = {
  enregistrer: ["scene", "croyance", "preuve", "geste"],
  envoyer: ["scene", "injustice", "preuve", "destinataire"],
};
export const STORY_GOAL_KEY = STORY_KEY_PREFIX + "But du post";

const workspaceBody = (workspaceId?: string | null) => (workspaceId ? { workspace_id: workspaceId } : {});

/** Les 4 questions adaptées à sa fiche ; les questions générales si l'appel échoue. */
export async function fetchStoryQuestions(workspaceId?: string | null): Promise<{ questions: StoryQuestion[]; fallback: boolean; capMessage?: string }> {
  const { data, error } = await invokeWithTimeout("content-coaching", { body: { mode: "story_questions", ...workspaceBody(workspaceId) } }, 40000);
  if (data?.error === "free_steps_daily_cap") return { questions: GENERIC_STORY_QUESTIONS, fallback: true, capMessage: data.message };
  const list = Array.isArray(data?.questions) ? data.questions : [];
  if (error || list.length !== 4) return { questions: GENERIC_STORY_QUESTIONS, fallback: true };
  return { questions: list, fallback: !!data.fallback };
}

/** Repli sans IA, identique au serveur : 1re phrase de la scène, déclic en angle. */
export function fallbackStoryIdea(answers: StoryAnswer[]): StoryIdea {
  const filled = answers.filter((a) => a.answer.trim());
  const firstSentence = (s: string) => (s.trim().split(/(?<=[.!?…])\s/)[0] || s).trim();
  const cut = (s: string, words: number) => { const w = s.split(/\s+/); return w.length > words ? w.slice(0, words).join(" ") + "…" : s; };
  const scene = filled.find((a) => a.id === "scene")?.answer || filled[0]?.answer || "";
  const declic = filled.find((a) => a.id === "declic" || a.id === "croyance" || a.id === "injustice")?.answer || "";
  return { titre: cut(firstSentence(scene), 14), angle: declic ? cut(firstSentence(declic), 30) : "" };
}

/** Titre et angle tirés de ses réponses ; jamais d'échec visible (repli sur ses mots). */
export async function fetchStoryIdea(answers: StoryAnswer[], workspaceId?: string | null): Promise<StoryIdea> {
  const filled = answers.filter((a) => a.answer.trim());
  if (filled.length === 0) return { titre: "", angle: "" };
  // Le but voyage dans la 1re question (le serveur garde 4 paires au plus) : le
  // titre proposé annonce le conseil à contre-pied ou l'injustice.
  const goal = storyGoalOf(filled);
  const pairs = filled.map(({ question, answer }, i) => ({ question: i === 0 && goal ? `[${STORY_GOAL_LABEL[goal]}] ${question}` : question, answer }));
  const { data, error } = await invokeWithTimeout("content-coaching", {
    body: { mode: "story_idea", story_answers: pairs, ...workspaceBody(workspaceId) },
  }, 40000);
  const idea = data?.idea;
  if (error || !idea || typeof idea.titre !== "string" || !idea.titre.trim()) return fallbackStoryIdea(filled);
  return { titre: idea.titre.trim(), angle: typeof idea.angle === "string" ? idea.angle.trim() : "" };
}

/** Texte de l'idée posé dans « Ton idée » : le titre, puis l'angle s'il existe. */
export function storyIdeaText(idea: StoryIdea): string {
  return [idea.titre, idea.angle].filter((s) => s && s.trim()).join("\n");
}

/** Réponses envoyées à l'écriture : son histoire d'abord (ordre GENERATION_ORDER), puis les Précisions. */
export function withStoryAnswers(answers: Record<string, string>, story: TakenStory | null | undefined): Record<string, string> {
  if (!story || story.answers.length === 0) return answers;
  const out: Record<string, string> = {};
  const goal = storyGoalOf(story.answers);
  const put = (beat: StoryBeat) => {
    const a = story.answers.find((s) => s.id === beat);
    if (a && a.answer.trim()) out[STORY_KEY_PREFIX + a.question] = a.answer.trim();
  };
  if (goal) {
    // La 1re réponse remplie reste l'anecdote, même si la scène a été passée.
    const [first, ...rest] = GOAL_ORDER[goal].filter((b) => story.answers.some((a) => a.id === b && a.answer.trim()));
    if (first) put(first);
    out[STORY_GOAL_KEY] = STORY_GOAL_BRIEF[goal];
    rest.forEach(put);
  } else {
    GENERATION_ORDER.forEach(put);
  }
  for (const [k, v] of Object.entries(answers)) if (!(k in out)) out[k] = v;
  return out;
}

/** Bloc ajouté au sujet des questions Précisions : elles creusent l'histoire au lieu de la redemander. */
export function storyContextForQuestions(story: TakenStory | null | undefined): string {
  if (!story || story.answers.length === 0) return "";
  const lines = story.answers.filter((a) => a.answer.trim()).map((a) => `- ${a.question} ${a.answer.trim()}`);
  // Loom du 28/11/2026 : « qu'est-ce qui a changé… », « quelle stratégie… » redemandés
  // alors qu'elle venait de le raconter. Consigne explicite : ne demander que ce qui manque.
  return lines.length ? `\n\n[Histoire déjà racontée par l'utilisatrice, ne pas la redemander]\n${lines.join("\n")}\n[Consigne : ne pose AUCUNE question dont la réponse est déjà dans cette histoire, même tournée autrement. Demande seulement un détail concret qui manque vraiment (un chiffre, une phrase dite, un exemple). Si rien d'essentiel ne manque, ne pose aucune question.]` : "";
}

const significantWords = (s: string) => new Set(
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length >= 4),
);

/**
 * L'histoire suit-elle encore le sujet ? Elle peut retoucher le titre (garder),
 * pas écrire un autre sujet (lâcher, sinon une histoire sans rapport partirait
 * dans le contenu). Gardée si au moins 40 % des mots du titre restent.
 */
export function storyStillApplies(story: TakenStory | null | undefined, subject: string): boolean {
  if (!story) return false;
  if (subject.trim() === story.subject.trim()) return true;
  const titleWords = significantWords(story.subject);
  if (titleWords.size === 0) return subject.trim().length > 0;
  const now = significantWords(subject);
  let kept = 0;
  titleWords.forEach((w) => { if (now.has(w)) kept++; });
  return kept / titleWords.size >= 0.4;
}
