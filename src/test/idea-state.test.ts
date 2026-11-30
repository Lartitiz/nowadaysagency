import { describe, it, expect } from "vitest";
import { canalAfterFormatChange, calendarPlacementLabel, getIdeaState, formatLabel, sourceLabel } from "@/lib/idea-state";

describe("getIdeaState — trois états lisibles", () => {
  it("une idée du diagnostic, sans contenu, est « à faire »", () => {
    expect(getIdeaState({ status: "to_explore", content_draft: null, content_data: null })).toBe("todo");
  });

  it("une idée notée à la main (statut par défaut SQL) est « à faire »", () => {
    expect(getIdeaState({ status: null })).toBe("todo");
  });

  it("un contenu généré rangé en idée (content_data) est « en cours »", () => {
    expect(getIdeaState({ status: "to_explore", content_data: { stories: [{ text: "…" }] } })).toBe("in_progress");
  });

  it("un brouillon mis de côté (content_draft texte) est « en cours »", () => {
    expect(getIdeaState({ status: null, content_draft: "SLIDE 1 : …" })).toBe("in_progress");
  });

  it("un content_data vide ne compte pas comme un brouillon", () => {
    expect(getIdeaState({ status: "to_explore", content_data: {} })).toBe("todo");
    expect(getIdeaState({ status: "to_explore", content_draft: "   " })).toBe("todo");
  });

  it("une actu sauvegardée reste « à faire » même si content_data porte l'article", () => {
    expect(getIdeaState({ status: "to_explore", format: "actu", content_data: { titre: "…", resume: "…" } })).toBe("todo");
  });

  it("le lien vers un post du calendrier l'emporte : « créée »", () => {
    expect(getIdeaState({ status: "to_explore", calendar_post_id: "abc" })).toBe("created");
    expect(getIdeaState({ status: "drafting", calendar_post_id: "abc", content_data: { a: 1 } })).toBe("created");
  });

  it("les anciens statuts restent compris", () => {
    expect(getIdeaState({ status: "published" })).toBe("created");
    expect(getIdeaState({ status: "drafting" })).toBe("in_progress");
    expect(getIdeaState({ status: "ready", content_draft: "texte" })).toBe("in_progress");
    expect(getIdeaState({ status: "idea" })).toBe("todo");
  });
});

describe("contenu supprimé du calendrier (30/11/2026)", () => {
  it("« planned » sans lien vers le calendrier n'est plus « au calendrier »", () => {
    expect(getIdeaState({ status: "planned" })).toBe("todo");
    expect(getIdeaState({ status: "planned", has_content: true })).toBe("in_progress");
    expect(getIdeaState({ status: "planned", calendar_post_id: "abc" })).toBe("created");
  });
});

describe("libellés", () => {
  it("traduit les formats techniques", () => {
    expect(formatLabel("story_serie")).toBe("Série de stories");
    expect(formatLabel("post_carrousel")).toBe("Carrousel");
    expect(formatLabel(null)).toBe("Contenu");
    expect(formatLabel("bidule")).toBe("Bidule");
    // Une vidéo gardée pour LinkedIn ne se dit jamais « Reel ».
    expect(formatLabel("reel", "linkedin")).toBe("Vidéo");
    expect(formatLabel("reel", "instagram")).toBe("Reel");
    expect(formatLabel("reel")).toBe("Reel");
  });

  it("dit d'où vient l'idée seulement quand c'est utile", () => {
    expect(sourceLabel("diagnostic")).toBe("idée du diagnostic");
    expect(sourceLabel("newsjacking")).toBe("actu repérée");
    expect(sourceLabel(null, "actu")).toBe("actu repérée");
    expect(sourceLabel("creer")).toBeNull();
    expect(sourceLabel(null)).toBeNull();
  });

  it("ne promet pas une programmation automatique quand seule la date calendrier est connue", () => {
    const label = calendarPlacementLabel("17 sept.");
    expect(label).toBe("prévu au calendrier le 17 sept.");
    expect(label).not.toContain("programm");
  });
});

describe("canalAfterFormatChange (fiche d'idée)", () => {
  const li = { format: "reel", canal: "linkedin" };
  it("une idée LinkedIn reste sur LinkedIn pour un carrousel ou une vidéo", () => {
    expect(canalAfterFormatChange(li, "carousel")).toBe("linkedin");
    expect(canalAfterFormatChange({ format: "carousel", canal: "linkedin" }, "reel")).toBe("linkedin");
    expect(canalAfterFormatChange(li, "linkedin")).toBe("linkedin");
    expect(canalAfterFormatChange(li, "reel")).toBe("linkedin");
  });
  it("post et story restent des formats Instagram, une idée Instagram ne bouge pas", () => {
    expect(canalAfterFormatChange(li, "story")).toBe("instagram");
    expect(canalAfterFormatChange(li, "post")).toBe("instagram");
    expect(canalAfterFormatChange({ format: "post", canal: "instagram" }, "reel")).toBe("instagram");
    expect(canalAfterFormatChange({ format: "post", canal: null }, "post")).toBe("instagram");
    expect(canalAfterFormatChange({ format: "post", canal: "instagram" }, "linkedin")).toBe("linkedin");
  });
});
