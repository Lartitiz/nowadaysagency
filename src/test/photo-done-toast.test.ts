import { expect, it, vi } from "vitest";

const success = vi.fn();
vi.mock("sonner", () => ({ toast: { success: (...a: unknown[]) => success(...a) } }));

import { photoDoneToast } from "@/lib/photo-done-toast";

it("sans porte vers la photo : le message seul (outil lancé dans Mes photos)", () => {
  photoDoneToast("Ton packshot est dans Mes photos", "p1");
  expect(success).toHaveBeenLastCalledWith("Ton packshot est dans Mes photos", undefined);
});

it("depuis le Studio : un bouton « Voir la photo » mène à la photo obtenue", () => {
  const see = vi.fn();
  photoDoneToast("Ton packshot est dans Mes photos", "p1", see);
  const options = success.mock.lastCall?.[1] as { action: { label: string; onClick: () => void } };
  expect(options.action.label).toBe("Voir la photo");
  options.action.onClick();
  expect(see).toHaveBeenCalledWith("p1");
});

it("sans photo rangée : pas de bouton qui ne mènerait nulle part", () => {
  photoDoneToast("Ton portrait est dans Mes photos", null, vi.fn());
  expect(success).toHaveBeenLastCalledWith("Ton portrait est dans Mes photos", undefined);
});
