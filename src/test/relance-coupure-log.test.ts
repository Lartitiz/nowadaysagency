import { describe, expect, it, vi } from "vitest";

const insert = vi.hoisted(() => vi.fn(() => Promise.resolve({ error: null })));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(() => ({ insert })) } }));

import { EVENEMENT_RELANCE_COUPURE, issueDeLaRelance, logRelanceCoupure } from "@/lib/relance-coupure-log";

describe("trace des relances après coupure (bilan du lundi ⚡)", () => {
  it("classe l'issue : annulée d'abord, puis ratée si erreur, sinon réussie", () => {
    expect(issueDeLaRelance({ message: "x" }, true)).toBe("annulee");
    expect(issueDeLaRelance({ message: "x" }, false)).toBe("ratee");
    expect(issueDeLaRelance(null, false)).toBe("reussie");
  });

  it("écrit une ligne dans le journal lu par cron-health, rien sans compte", () => {
    logRelanceCoupure(null, "reussie");
    expect(insert).not.toHaveBeenCalled();
    logRelanceCoupure("u1", "ratee", "Le serveur a interrompu la génération avant la fin. Réessaie.");
    expect(insert).toHaveBeenCalledWith({
      user_id: "u1",
      event: EVENEMENT_RELANCE_COUPURE,
      payload: { fonction: "carousel-ai", issue: "ratee", message: "Le serveur a interrompu la génération avant la fin. Réessaie." },
    });
  });

  it("garde le même nom d'évènement que cron-health", async () => {
    const { readFileSync } = await import("node:fs");
    const edge = readFileSync("supabase/functions/cron-health/relances-coupure.ts", "utf8");
    expect(edge).toContain(`EVENEMENT_RELANCE = "${EVENEMENT_RELANCE_COUPURE}"`);
  });
});
