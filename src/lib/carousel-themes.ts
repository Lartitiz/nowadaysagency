// Thèmes du carrousel dans l'écran de retouche (sorti de carousel-editor.ts le
// 01/12/2026, retours du Loom du 30/11/2026).
//
// - « Ma charte » se construit sur la charte enregistrée (fond, texte, couleurs),
//   jamais sur une slide : la couverture photo voilée de noir donnait un thème
//   « Ma charte » noir, et les pastilles changeaient après chaque clic.
// - Les titres et les mots en couleur prennent une couleur de la charte qui se
//   lit à 4,5:1 sur le fond du thème (rose #FB3D80 sur blanc = 3,5:1).
// - Les slides photo changent aussi : fond, aplats et textes posés à côté de la
//   photo. Seuls les textes posés SUR la photo gardent leurs couleurs.
import { contrast } from "./carousel-layouts";
import { mainPhoto, ownText, parse, serialize, textNodes, type CarouselDocument, type EditorSlide } from "./carousel-editor";

export interface CarouselTheme {
  id: string;
  label: string;
  background: string;
  text: string;
  heading: string;
  card: string;
}

const HEX = /^#[0-9a-f]{6}$/i;
const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);
const mix = (hex: string, target: string, amount: number) => {
  const a = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
    b = [1, 3, 5].map((i) => parseInt(target.slice(i, i + 2), 16));
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * amount).toString(16).padStart(2, "0")).join("")}`;
};
/** Fonce (ou éclaircit, sur fond sombre) une couleur jusqu'à 4,5:1 sur `bg`. */
export function readableOn(color: string, bg: string, min = 4.5): string {
  if (contrast(color, bg) >= min) return color;
  const toward = contrast("#000000", bg) >= contrast("#ffffff", bg) ? "#000000" : "#ffffff";
  for (let k = 0.1; k < 1; k += 0.1) {
    const c = mix(color, toward, k);
    if (contrast(c, bg) >= min) return c;
  }
  return toward === "#000000" ? "#1a1a1a" : "#f5f5f5";
}
/** Première couleur de la charte lisible sur `bg` ; sinon la marque assombrie. */
const accentOn = (palette: string[], bg: string, fallback: string) =>
  palette.find((c) => contrast(c, bg) >= 4.5) || readableOn(fallback, bg);

/** Thèmes proposés pour tout le carrousel, à partir des couleurs de la charte. */
export function carouselThemes(brand: string, brandBackground?: string, brandText?: string, palette: string[] = []): CarouselTheme[] {
  const c = isHex(brand) ? brand.toLowerCase() : "#91014b";
  const colors = [c, ...palette.filter(isHex).map((x) => x.toLowerCase())];
  const charteBg = isHex(brandBackground) ? brandBackground.toLowerCase() : mix(c, "#ffffff", 0.94);
  const charteDark = contrast("#ffffff", charteBg) > contrast("#000000", charteBg);
  const softBg = mix(c, "#ffffff", 0.88);
  return [
    {
      id: "charte", label: "Ma charte", background: charteBg,
      text: readableOn(isHex(brandText) ? brandText.toLowerCase() : charteDark ? "#f5f5f5" : "#1a1a1a", charteBg),
      heading: accentOn(colors, charteBg, c),
      card: charteDark ? mix(charteBg, "#ffffff", 0.08) : "#ffffff",
    },
    { id: "contraste", label: "Contrasté", background: "#ffffff", text: "#111111", heading: accentOn(colors, "#ffffff", c), card: mix(c, "#ffffff", 0.9) },
    { id: "sombre", label: "Sombre", background: "#161616", text: "#f5f5f5", heading: readableOn(mix(c, "#ffffff", 0.45), "#161616"), card: "#262626" },
    { id: "doux", label: "Doux", background: softBg, text: readableOn(mix(c, "#000000", 0.55), softBg, 7), heading: readableOn(mix(c, "#000000", 0.25), softBg), card: mix(c, "#ffffff", 0.96) },
  ];
}

const rgbHex = (v: string) => {
  const m = v.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? `#${m.slice(1, 4).map((x) => Number(x).toString(16).padStart(2, "0")).join("")}` : v;
};
/**
 * Thèmes de l'écran de retouche : la charte enregistrée d'abord. Sans charte,
 * la couleur de titre du carrousel sert de marque ; le fond et le texte ne sont
 * jamais lus sur une slide (couverture photo voilée = « Ma charte » noire).
 */
export function editorThemes(titleColor: string, brandColors?: string[], charter?: { background?: string | null; text?: string | null }): CarouselTheme[] {
  const palette = (brandColors || []).filter(isHex);
  const brand = palette[0] || rgbHex(titleColor);
  return carouselThemes(brand, charter?.background || undefined, charter?.text || undefined, palette);
}

const num = (v: string | undefined) => {
  const n = parseFloat(v || "");
  return Number.isFinite(n) ? n : null;
};
/** Cadre d'un élément d'après le style posé par la mise en page (lui ou un parent positionné). */
function styleBox(el: HTMLElement | null): { x: number; y: number; w: number; h: number } | null {
  for (let cur = el; cur && cur !== cur.ownerDocument.body; cur = cur.parentElement) {
    const s = cur.style;
    if (/^0(px)?$/.test(s.inset)) return { x: 0, y: 0, w: 1080, h: 1350 };
    const x = num(s.left), y = num(s.top);
    if (x === null || y === null) continue;
    const w = /%$/.test(s.width) ? 1080 * (num(s.width)! / 100) : num(s.width);
    const h = /%$/.test(s.height) ? 1350 * (num(s.height)! / 100) : num(s.height);
    return { x, y, w: w ?? 0, h: h ?? 0 };
  }
  return null;
}
type Box = NonNullable<ReturnType<typeof styleBox>>;
/** Le point d'ancrage de l'élément tombe-t-il dans la photo ? */
const onPhoto = (el: HTMLElement, photo: Box) => {
  const b = styleBox(el);
  if (!b) return true; // inconnu : prudence, on n'y touche pas
  return b.x >= photo.x && b.x < photo.x + photo.w && b.y >= photo.y && b.y < photo.y + photo.h;
};

/**
 * Applique un thème au carrousel (ou à une seule slide avec `onlySlideId`) :
 * fond des slides, titres, textes et cartes. Sur une slide photo, seuls les
 * éléments posés à côté de la photo changent ; une photo plein cadre garde la
 * slide telle quelle (le texte posé dessus doit rester lisible sur la photo).
 */
export function applyTheme(document: CarouselDocument, theme: CarouselTheme, onlySlideId?: string): { document: CarouselDocument; changed: number; skipped: number } {
  let changed = 0, skipped = 0;
  const slides = document.slides.map((slide) => {
    if (onlySlideId && slide.id !== onlySlideId) return slide;
    const next = themeSlide(slide, theme);
    if (next === slide) skipped++;
    else changed++;
    return next;
  });
  return { document: { ...document, slides }, changed, skipped };
}

function themeSlide(slide: EditorSlide, theme: CarouselTheme): EditorSlide {
  if (slide.locked) return slide;
  const doc = parse(slide.html);
  const root = doc.body.firstElementChild as HTMLElement | null;
  if (!root) return slide;
  const photoEl = mainPhoto(doc);
  const photo = photoEl ? styleBox(photoEl) : null;
  // Photo plein cadre (ou introuvable sur la slide) : tout est posé dessus.
  if (photoEl && (!photo || (photo.w >= 1075 && photo.h >= 1345))) return slide;
  const free = (el: HTMLElement) => !photo || (!el.contains(photoEl!) && !onPhoto(el, photo));
  root.style.removeProperty("background");
  root.style.backgroundColor = theme.background;
  root.style.color = theme.text;
  root.querySelectorAll<HTMLElement>('[data-editor-shape="texture"]').forEach((t) => (t.style.opacity = "0.5"));
  // Cartes qui portent du texte : couleur de carte du thème. Décors sans texte
  // (barres, filets, pastilles) : teintes d'accent du thème, une par couleur
  // d'origine, pour garder les nuances (vu le 03/10/2026 : des barres
  // passées en couleur de carte disparaissaient sur le fond sombre).
  // Aplat de mise en page qui porte le texte (slides « photo + design ») :
  // fond de carte = fond du thème, pour que le texte du thème s'y lise.
  const accents = [theme.heading, mix(theme.heading, theme.background, 0.35), mix(theme.heading, theme.background, 0.6)];
  const accentOf = new Map<string, string>();
  root.querySelectorAll<HTMLElement>('[data-pptx-shape="card"],[data-editor-shape="decor"]').forEach((shape) => {
    const original = shape.style.backgroundColor || "";
    if ((!original && !shape.style.background) || !free(shape)) return;
    const box = styleBox(shape);
    const flat = !!photo && !!box && box.w >= 1000;
    const holdsText = !!shape.querySelector("[data-editor-id]") || !!ownText(shape).trim();
    let color = flat ? theme.background : theme.card;
    if (!holdsText && !flat) {
      if (!accentOf.has(original)) accentOf.set(original, accents[accentOf.size % accents.length]);
      color = accentOf.get(original)!;
    }
    shape.style.removeProperty("background");
    shape.style.backgroundColor = color;
  });
  textNodes(doc).forEach((el) => {
    if (!free(el)) return;
    const size = parseFloat(el.style.fontSize || "") || 0;
    const isHeading = /^H[1-3]$/.test(el.tagName) || el.dataset.slideText === "title" || el.dataset.pptxEditable === "title" || size >= 56;
    el.style.color = isHeading ? theme.heading : theme.text;
    // Mot mis en couleur dans le texte : une teinte du thème qui se distingue
    // du texte qui l'entoure et reste lisible sur le nouveau fond.
    el.querySelectorAll<HTMLElement>("[style*='color']").forEach((word) => {
      if (word.style.color) word.style.color = isHeading ? theme.text : theme.heading;
    });
    // Pastille ou CTA à fond coloré : le texte s'accorde au fond du thème.
    if (el.style.backgroundColor && !/rgba\([^)]*,\s*0\)/.test(el.style.backgroundColor)) {
      el.style.backgroundColor = theme.heading;
      el.style.color = theme.background;
    }
  });
  return { ...slide, html: serialize(doc) };
}

/** Message affiché après un thème. */
export function themeToast(label: string, changed: number, skipped: number, onlyOne: boolean): { title: string; description: string } {
  if (onlyOne) return { title: `Thème « ${label} » appliqué à cette slide`, description: "Tu peux annuler." };
  const total = changed + skipped;
  return {
    title: skipped ? `Thème « ${label} » appliqué à ${changed} slide${changed > 1 ? "s" : ""} sur ${total}` : `Thème « ${label} » appliqué aux ${changed} slides`,
    description: skipped
      ? `${skipped > 1 ? `${skipped} slides gardent leurs` : "1 slide garde ses"} couleurs : texte posé sur une photo plein cadre, ou slide verrouillée. Tu peux annuler.`
      : "Tu peux annuler.",
  };
}
