// Titre d'une idée tiré du texte qu'elle a tapé (questions de Créer, brouillon).
// Avant le 30/11/2026, le titre était coupé à 120 caractères en plein mot
// (« …d'attendre d'êtr ») et ce bout coupé était recopié au calendrier.
// Le titre s'arrête maintenant après un mot entier, avec « … ».

const MAX_TITLE = 120;
const TAIL = /[\s,;:–—-]+$/;

/** Titre court tiré d'un texte libre : inchangé s'il tient, sinon coupé après un mot, avec « … ». */
export function titleFromText(text: string | null | undefined, max = MAX_TITLE): string {
  const raw = String(text ?? "").trim();
  if (raw.length <= max) return raw;
  const flat = raw.replace(/\s+/g, " ");
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  const base = space > max * 0.5 ? cut.slice(0, space) : cut;
  return base.replace(TAIL, "") + "…";
}

// Longueurs des titres coupés par l'ancien code : 120 (`slice(0, 120)`) et
// 123 (« 📝 » + espace devant, brouillon mis de côté).
const LEGACY_CUT_LENGTHS = new Set([120, 123]);
const ENDS_CLEAN = /[.!?…»"”)\]]\s*$/;

/** Répare à l'affichage un titre coupé en plein mot par l'ancien code. Les autres titres ne bougent pas. */
export function repairCutTitle<T extends string | null | undefined>(title: T): T {
  if (typeof title !== "string" || !LEGACY_CUT_LENGTHS.has(title.length) || ENDS_CLEAN.test(title)) return title;
  const flat = title.replace(/\s+/g, " ").trim();
  const space = flat.lastIndexOf(" ");
  const base = space > 40 ? flat.slice(0, space) : flat;
  return (base.replace(TAIL, "") + "…") as T;
}
