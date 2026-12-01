import { describe, it, expect, vi, beforeEach } from "vitest";

const calls: Array<[string, unknown[]]> = [];
const chain: Record<string, (...args: unknown[]) => unknown> = {};
for (const m of ["update", "eq", "or"]) {
  chain[m] = (...args: unknown[]) => { calls.push([m, args]); return chain; };
}
const from = vi.fn((table: string) => { calls.push(["from", [table]]); return chain; });

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => from(t) } }));

import { recordOnboardingStepReached } from "@/features/onboarding/record-step-reached";

describe("recordOnboardingStepReached", () => {
  beforeEach(() => { calls.length = 0; from.mockClear(); });

  it("écrit l'écran atteint, seulement en avançant et seulement si le questionnaire n'est pas fini", async () => {
    await recordOnboardingStepReached("u1", 3);
    expect(calls).toEqual([
      ["from", ["profiles"]],
      ["update", [{ onboarding_step: 3 }]],
      ["eq", ["user_id", "u1"]],
      ["eq", ["onboarding_completed", false]],
      ["or", ["onboarding_step.is.null,onboarding_step.lt.3"]],
    ]);
  });

  it("n'écrit rien pour l'écran d'accueil ni pour une valeur bizarre", async () => {
    await recordOnboardingStepReached("u1", 0);
    await recordOnboardingStepReached("u1", Number.NaN);
    await recordOnboardingStepReached("", 4);
    expect(from).not.toHaveBeenCalled();
  });

  it("ne bloque jamais le questionnaire si la base refuse", async () => {
    from.mockImplementationOnce(() => { throw new Error("réseau"); });
    await expect(recordOnboardingStepReached("u1", 5)).resolves.toBeUndefined();
  });
});
