import { describe, it, expect } from "vitest";
import { buildQuestionsRequest } from "@/features/creer/generator/questions-request";

// Vidéo LinkedIn = parcours du reel joué sur LinkedIn. Le serveur ne peut pas le
// deviner au contentType (celui du reel) : le canal doit voyager à part, sinon
// les questions sont écrites « pour Instagram » (vu en ligne le 29/11/2026).
const ctx = { effectiveSubjectQ: "Pourquoi je montre mes ratés", existingContentQ: null, effectiveWorkspaceId: undefined, recentBriefsContext: "" };

describe("demande de questions — vidéo LinkedIn", () => {
  it("envoie le canal LinkedIn pour une vidéo LinkedIn", async () => {
    const { body } = await buildQuestionsRequest({ format: "reel", subject: "x", channel: "linkedin" }, ctx);
    expect((body as { channel?: string }).channel).toBe("linkedin");
    expect(body.contentType).toBe("instagram_post");
  });

  it("ne change rien pour un reel Instagram ni pour un post LinkedIn", async () => {
    const reel = await buildQuestionsRequest({ format: "reel", subject: "x" }, ctx);
    expect("channel" in reel.body).toBe(false);
    const post = await buildQuestionsRequest({ format: "linkedin", subject: "x", channel: "linkedin" }, ctx);
    expect("channel" in post.body).toBe(false);
    expect(post.body.contentType).toBe("linkedin_post");
  });
});
