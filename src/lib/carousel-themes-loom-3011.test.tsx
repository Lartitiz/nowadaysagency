// Thèmes de l'écran de retouche et carrousel « photo + design » : retours du
// Loom du 30/11/2026 (Ma charte noire, thème sauté sur les slides photo, noir
// sur rose vif, texte calé en haut de l'aplat, vignette dans le coin).
import { describe, expect, it } from "vitest";
import { composeMixSlide } from "../../supabase/functions/_shared/mix-slide-layouts";
import { applyTheme, carouselThemes, editorThemes, prepareSlideHtml, type CarouselDocument } from "./carousel-editor";
import { contrast } from "./carousel-layouts";

// Charte de Laetitia : rose vif, bordeaux, fond crème.
const CH = { color_primary: "#FB3D80", color_secondary: "#91014B", color_accent: "#FFB3CE", color_background: "#FFF6EE", color_text: "#2B1B22", font_title: "Libre Baskerville", font_body: "IBM Plex Sans" };
const mid = { isFirst: false, isLast: false, previous: null, photoCount: 6 };
const dom = (html: string) => new DOMParser().parseFromString(html, "text/html");
const LONG = "Pendant dix ans, j'ai cru qu'il fallait tout montrer pour être crédible : chaque étape, chaque essai raté, chaque pièce cassée au four. En réalité, ce que les gens retiennent, c'est une seule image forte et une phrase vraie. Le reste, c'est du bruit. Aujourd'hui je choisis une pièce, je raconte pourquoi elle compte, et je laisse le reste dans l'atelier. Mes ventes n'ont pas baissé, au contraire : on me pose enfin des questions sur le travail, plus sur le prix.";

const slide = (id: string, html: string) => ({ id, html: prepareSlideHtml(html), data: {}, locked: false }) as unknown as CarouselDocument["slides"][number];
const mixSlide = (id: string, spec: Parameters<typeof composeMixSlide>[0]) => slide(id, composeMixSlide(spec, CH, mid)!.html.replace(/\{\{PHOTO_\d\}\}/g, "https://exemple.test/p.jpg"));

describe("thèmes : « Ma charte » vient de la charte enregistrée", () => {
  it("jamais du fond noir de la couverture photo", () => {
    const [charte] = editorThemes("#111111", [CH.color_primary, CH.color_secondary, CH.color_accent], { background: CH.color_background, text: CH.color_text });
    expect(charte.background).toBe("#fff6ee");
    expect(charte.text).toBe("#2b1b22");
    // Rose vif sur crème ne se lit pas (≈3:1) : titres en bordeaux.
    expect(charte.heading).toBe("#91014b");
  });

  it("4 thèmes × charte à texte foncé ou clair : titres et textes à 4,5:1 au moins", () => {
    const charters = [
      { colors: [CH.color_primary, CH.color_secondary], bg: CH.color_background, text: CH.color_text },
      { colors: ["#ffd23f", "#3a2e8f"], bg: "#1d1b3a", text: "#f4f1ff" }, // charte sombre, texte clair
      { colors: ["#9ad1c4"], bg: undefined, text: undefined }, // pas de fond enregistré, couleur pâle
    ];
    for (const c of charters) {
      for (const t of carouselThemes(c.colors[0], c.bg, c.text, c.colors)) {
        expect(contrast(t.heading, t.background), `${t.id} titre ${c.colors[0]}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.text, t.background), `${t.id} texte ${c.colors[0]}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("thèmes : les slides photo changent aussi, sauf le texte posé sur la photo", () => {
  const doc = (): CarouselDocument => ({
    slides: [
      mixSlide("couv", { slide_number: 1, slide_type: "photo_full", photo_index: 1, overlay_text: "500 000 signatures" }),
      mixSlide("aplat", { slide_number: 7, slide_type: "photo_integrated", photo_index: 2, photo_layout: "top_photo", title: "Ce qui a tout changé", body: "Une seule image forte et une phrase vraie." }),
      mixSlide("texte", { slide_number: 8, slide_type: "text_only", title: "Le reste, c'est du bruit", body: "Je choisis une pièce et je raconte pourquoi elle compte." }),
    ],
  }) as CarouselDocument;

  it("slide photo + aplat : fond, aplat et texte prennent le thème ; la couverture plein cadre ne bouge pas", () => {
    const d = doc();
    const doux = carouselThemes("#fb3d80", "#fff6ee", "#2b1b22", ["#fb3d80", "#91014b"]).find((t) => t.id === "doux")!;
    const out = applyTheme(d, doux);
    expect(out.changed).toBe(2);
    expect(out.skipped).toBe(1);
    expect(out.document.slides[0].html).toBe(d.slides[0].html);
    const aplat = dom(out.document.slides[1].html);
    expect(aplat.querySelector<HTMLElement>('[data-slide-text="title"]')!.style.color).not.toMatch(/26, 26, 26|1a1a1a/i);
    const card = aplat.querySelector<HTMLElement>('[data-pptx-shape="card"]')!;
    expect(card.style.backgroundColor).toBeTruthy();
    // La photo est intacte.
    expect(aplat.body.innerHTML).toContain("exemple.test/p.jpg");
  });

  it("« Cette slide » : seule la slide affichée change", () => {
    const d = doc();
    const sombre = carouselThemes("#fb3d80").find((t) => t.id === "sombre")!;
    const out = applyTheme(d, sombre, "aplat");
    expect(out.changed).toBe(1);
    expect(out.document.slides[2].html).toBe(d.slides[2].html);
    expect(out.document.slides[1].html).not.toBe(d.slides[1].html);
  });
});

describe("carrousel « photo + design » composé avec la charte rose + bordeaux", () => {
  it("l'aplat prend le bordeaux et porte un texte clair, plus jamais du noir sur rose vif", () => {
    const { html } = composeMixSlide({ slide_number: 4, slide_type: "photo_integrated", photo_index: 2, photo_layout: "top_photo", title: "Ce qui a tout changé", body: "Une seule image forte et une phrase vraie." }, CH, mid)!;
    const d = dom(html);
    const card = d.querySelector<HTMLElement>('[data-pptx-shape="card"]')!;
    expect(card.style.background).toMatch(/145, 1, 75|91014b/i);
    const title = d.querySelector<HTMLElement>('[data-slide-text="title"]')!;
    expect(title.style.color).not.toMatch(/26, 26, 26|1a1a1a/i);
  });

  it("vignette : photo en bandeau sur la largeur du texte, l'ensemble centré en hauteur", () => {
    const c = composeMixSlide({ slide_number: 9, slide_type: "photo_integrated", photo_index: 3, title: "Ce que j'ai appris", body: LONG.split(" ").slice(0, 80).join(" ") }, CH, mid)!;
    expect(c.layout).toBe("vignette");
    const d = dom(c.html);
    const photo = d.querySelector<HTMLElement>("[data-pptx-photo]")!;
    expect(photo.style.width).toBe("920px");
    expect(photo.style.left).toBe("80px");
    // Centré : la photo ne colle plus au haut de la slide quand il reste de la place.
    const text = d.querySelector<HTMLElement>("[data-mix-text]")!;
    expect(parseFloat(text.style.top)).toBeGreaterThan(parseFloat(photo.style.top) + parseFloat(photo.style.height));
  });
});
