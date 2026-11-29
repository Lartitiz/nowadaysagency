import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { LINKEDIN_VIDEO_WORDING, withLinkedInVideoWording } from "./reel-linkedin.ts";

Deno.test("vidéo LinkedIn : le bloc s'ajoute aux accroches et au script d'un reel LinkedIn", () => {
  for (const step of ["hooks", "generate"]) {
    const out = withLinkedInVideoWording("CONSIGNE", { isReel: true, step, body: { channel: "linkedin" } })!;
    assertStringIncludes(out, "CONSIGNE");
    assertStringIncludes(out, "n'écris jamais « reel »");
    assertEquals(out.endsWith(LINKEDIN_VIDEO_WORDING), true);
  }
});

Deno.test("vidéo LinkedIn : rien ne change pour un reel Instagram, un autre format ou une autre étape", () => {
  assertEquals(withLinkedInVideoWording("C", { isReel: true, step: "generate", body: {} }), "C");
  assertEquals(withLinkedInVideoWording("C", { isReel: true, step: "generate", body: { channel: "instagram" } }), "C");
  assertEquals(withLinkedInVideoWording("C", { isReel: false, step: "generate", body: { channel: "linkedin" } }), "C");
  assertEquals(withLinkedInVideoWording("C", { isReel: true, step: "questions", body: { channel: "linkedin" } }), "C");
  assertEquals(withLinkedInVideoWording(undefined, { isReel: true, step: "generate", body: { channel: "linkedin" } }), undefined);
});
