import { act, fireEvent, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { useOnboarding } from "@/hooks/use-onboarding";
import { BRANDING_SAVE_ERROR_TITLE } from "@/features/onboarding/branding-save-error";

const m = vi.hoisted(() => ({
  userId: "qa-a",
  query: vi.fn(),
  writes: [] as Array<{ table: string; operation: string; data: Record<string, unknown> }>,
  navigate: vi.fn(),
  failCompletion: false,
  failSave: false,
  failTables: [] as string[],
  existingCompleted: false,
  metadata: {} as Record<string, string>,
  statusDelay: false,
  signedUrlFails: false,
  storage: [] as Array<[string, string]>,
  failDocInsertFor: "",
  invoke: vi.fn(async () => ({ data: null, error: null })),
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: m.userId, user_metadata: m.metadata } }) }));
vi.mock("@/contexts/DemoContext", () => ({ useDemoContext: () => ({ isDemoMode: false, demoData: null }) }));
vi.mock("@/contexts/WorkspaceContext", () => ({ useWorkspace: () => ({ ownWorkspace: null }) }));
vi.mock("@/hooks/use-workspace-query", () => ({
  useWorkspaceFilter: () => ({ column: "user_id", value: m.userId }),
  useWorkspaceId: () => m.userId,
  useProfileUserId: () => m.userId,
}));
vi.mock("react-router-dom", () => ({ useNavigate: () => m.navigate }));
vi.mock("@/lib/posthog-lazy", () => ({ posthog: { capture: vi.fn() } }));
vi.mock("@/lib/image-compress", () => ({ compressImageFile: async (file: File) => file }));
vi.mock("@/lib/onboarding-status", () => ({ resolveOnboardingStatus: async () => {
  if (m.statusDelay) await new Promise(resolve => setTimeout(resolve, 700));
  return "needs";
} }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: m.invoke },
    storage: { from: () => ({
      createSignedUrl: async (path: string) => {
        if (m.signedUrlFails) throw new Error("signed URL unavailable");
        return { data: { signedUrl: `https://signed.example/${path}` }, error: null };
      },
      upload: async (path: string) => { m.storage.push(["upload", path]); return { error: null }; },
      remove: async (paths: string[]) => { m.storage.push(["remove", paths[0]]); return { error: null }; },
    }) },
    from: (table: string) => {
      let operation = "read";
      let inserted: Record<string, unknown> = {};
      const chain = {
        select: () => chain,
        update: (data: Record<string, unknown>) => { operation = "update"; m.writes.push({ table, operation, data }); return chain; },
        insert: (data: Record<string, unknown>) => { operation = "insert"; inserted = data; m.writes.push({ table, operation, data }); return chain; },
        single: async () => inserted.file_name === m.failDocInsertFor
          ? { data: null, error: new Error("insert refused") }
          : { data: { id: `doc-${inserted.file_name}` }, error: null },
        eq: (...args: unknown[]) => { if (table === "user_documents") m.query("eq", ...args); return chain; },
        order: () => chain,
        limit: () => chain,
        in: (...args: unknown[]) => {
          m.query("in", ...args);
          return Promise.resolve({ data: [{ id: "file-a", file_name: "profil.png", file_url: "qa-a/onboarding/profil.png" }], error: null });
        },
        maybeSingle: async () => ({
          data: operation === "update" && !m.failCompletion
            ? { id: "saved" }
            : operation === "read" && m.existingCompleted && ["profiles", "user_plan_config"].includes(table)
              ? { id: "existing", onboarding_completed: true, onboarding_completed_at: "2026-09-01T09:00:00Z" }
              : null,
          error: null,
        }),
        then: (resolve: (value: { data: null; error: Error | null }) => void) =>
          Promise.resolve({ data: null, error: (m.failSave || m.failTables.includes(table)) && (operation === "insert" || operation === "update") ? new Error("offline") : null }).then(resolve),
      };
      return chain;
    },
  },
}));

beforeEach(() => { localStorage.clear(); m.userId = "qa-a"; m.failCompletion = false; m.failSave = false; m.failTables = []; m.existingCompleted = false; m.metadata = {}; m.statusDelay = false; m.signedUrlFails = false; m.storage.length = 0; m.invoke.mockClear(); m.failDocInsertFor = ""; m.query.mockClear(); m.writes.length = 0; m.navigate.mockClear(); });

describe("reprise des captures de l'onboarding", () => {
  it("attend le profil avant d'écrire un brouillon vide sur un autre appareil", async () => {
    m.metadata = { prenom: "QA", activite: "Agence de communication" };
    m.statusDelay = true;
    const { result } = renderHook(() => useOnboarding());
    await new Promise(resolve => setTimeout(resolve, 550));
    expect(localStorage.getItem("lac_onboarding_answers")).toBeNull();
    await waitFor(() => expect(result.current.answers.prenom).toBe("QA"));
    await waitFor(() => expect(JSON.parse(localStorage.getItem("lac_onboarding_answers") || "{}").prenom).toBe("QA"));
  });

  it("relit les réponses avant de reprendre une analyse interrompue", async () => {
    localStorage.setItem("lac_onboarding_step", "10");
    localStorage.setItem("lac_onboarding_answers", JSON.stringify({ prenom: "Test", website: "https://exemple.fr" }));
    localStorage.setItem("lac_onboarding_ts", new Date().toISOString());
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.draftRestored).toBe(true));
    expect(result.current.step).toBe(10);
    expect(result.current.answers.website).toBe("https://exemple.fr");
  });

  it("repart de l'écran 0 quand le brouillon a plus de 7 jours", async () => {
    localStorage.setItem("lac_onboarding_step", "6");
    localStorage.setItem("lac_onboarding_answers", JSON.stringify({ prenom: "Ancien", activite: "Céramiste" }));
    localStorage.setItem("lac_onboarding_ts", new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString());
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.draftRestored).toBe(true));
    expect(result.current.step).toBe(0);
    expect(result.current.answers.prenom).toBe("");
    expect(localStorage.getItem("lac_onboarding_answers")).toBeNull();
    await waitFor(() => expect(localStorage.getItem("lac_onboarding_step")).toBe("0"));
  });

  it("remet tout à zéro (marque, références visuelles, captures) après une remise à zéro du compte", async () => {
    localStorage.setItem("lac_onboarding_step", "11");
    localStorage.setItem("lac_onboarding_ts", new Date().toISOString());
    localStorage.setItem("lac_onboarding_answers", JSON.stringify({ prenom: "Ancien", visual_reference_links: [{ url: "https://ref.example" }] }));
    localStorage.setItem("lac_onboarding_branding", JSON.stringify({ positioning: "Ancien positionnement" }));
    localStorage.setItem("lac_onboarding_upload_ids:qa-a", JSON.stringify(["file-a"]));
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.uploadsRestored).toBe(true));
    await waitFor(() => expect(result.current.step).toBe(0));
    expect(result.current.answers.prenom).toBe("");
    expect(result.current.answers.visual_reference_links).toEqual([]);
    expect(result.current.brandingAnswers.positioning).toBe("");
    expect(result.current.uploadedFiles).toEqual([]);
    expect(JSON.parse(localStorage.getItem("lac_onboarding_upload_ids:qa-a") || "[]")).toEqual([]);
  });

  it("ne compte que les captures au bon format dans le plafond de 3", async () => {
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.uploadsRestored).toBe(true));
    const files = ["notes.pdf", "a.png", "b.jpg", "c.webp"].map(name => new File(["x"], name));
    await act(async () => { await result.current.handleFileUpload(files as unknown as FileList); });
    expect(result.current.uploadedFiles.map(f => f.name)).toEqual(["a.png", "b.jpg", "c.webp"]);
  });

  it("retire du stockage une capture dont la ligne n'a pas pu être créée, puis continue", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    m.failDocInsertFor = "a.png";
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.uploadsRestored).toBe(true));
    const files = ["a.png", "b.png"].map(name => new File(["x"], name));
    await act(async () => { await result.current.handleFileUpload(files as unknown as FileList); });
    const uploadedA = m.storage.find(([op, path]) => op === "upload" && path.endsWith("_a.png"))?.[1];
    expect(uploadedA).toMatch(/^qa-a\/onboarding\//);
    expect(m.storage).toContainEqual(["remove", uploadedA]);
    expect(result.current.uploadedFiles.map(f => f.name)).toEqual(["b.png"]);
    expect(result.current.uploading).toBe(false);
    log.mockRestore();
  });

  it("pré-scrape le site une seule fois, sans envoyer d'identifiant (le jeton suffit)", async () => {
    const { result } = renderHook(() => useOnboarding());
    act(() => { result.current.triggerPreScrape("https://exemple.fr"); result.current.triggerPreScrape("https://exemple.fr"); });
    expect(m.invoke).toHaveBeenCalledTimes(1);
    expect(m.invoke).toHaveBeenCalledWith("pre-scrape-website", { body: { websiteUrl: "https://exemple.fr" } });
  });

  it("ne revient pas au formulaire avec Échap pendant l'analyse", async () => {
    localStorage.setItem("lac_onboarding_step", "10");
    localStorage.setItem("lac_onboarding_ts", new Date().toISOString());
    localStorage.setItem("lac_onboarding_diagnostic:qa-a", JSON.stringify({ totalScore: 50 }));
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.draftRestored).toBe(true));
    act(() => fireEvent.keyDown(window, { key: "Escape" }));
    expect(result.current.step).toBe(10);
  });

  it("réaffiche le résultat enregistré après un rafraîchissement", async () => {
    const diagnosis = { totalScore: 57, strengths: [], weaknesses: [], priorities: [], channelScores: [] };
    localStorage.setItem("lac_onboarding_step", "11");
    localStorage.setItem("lac_onboarding_ts", new Date().toISOString());
    localStorage.setItem("lac_onboarding_diagnostic:qa-a", JSON.stringify(diagnosis));
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.diagnosticData).toEqual(diagnosis));
    expect(result.current.step).toBe(11);
  });

  it("saute les écrans fusionnés le 15/10 (7 = temps, 9 = différence)", async () => {
    localStorage.setItem("lac_onboarding_step", "6");
    localStorage.setItem("lac_onboarding_ts", new Date().toISOString());
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.draftRestored).toBe(true));
    expect(result.current.step).toBe(6);
    act(() => result.current.next());
    expect(result.current.step).toBe(8);
    act(() => result.current.prev());
    expect(result.current.step).toBe(6);
  });

  it("retrouve les documents du compte avant de lancer le diagnostic", async () => {
    localStorage.setItem("lac_onboarding_upload_ids:qa-a", JSON.stringify(["file-a"]));
    const { result } = renderHook(() => useOnboarding());
    expect(result.current.uploadsRestored).toBe(false);
    await waitFor(() => expect(result.current.uploadsRestored).toBe(true));
    expect(result.current.uploadedFiles).toEqual([{
      id: "file-a", name: "profil.png", url: "qa-a/onboarding/profil.png",
      previewUrl: "https://signed.example/qa-a/onboarding/profil.png",
    }]);
    expect(m.query).toHaveBeenCalledWith("eq", "user_id", "qa-a");
    expect(m.query).toHaveBeenCalledWith("eq", "context", "onboarding");
    expect(m.query).toHaveBeenCalledWith("in", "id", ["file-a"]);
  });

  it("conserve la capture si la signature de son aperçu échoue", async () => {
    localStorage.setItem("lac_onboarding_upload_ids:qa-a", JSON.stringify(["file-a"]));
    m.signedUrlFails = true;
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.uploadsRestored).toBe(true));
    expect(result.current.uploadedFiles).toEqual([{
      id: "file-a", name: "profil.png", url: "qa-a/onboarding/profil.png", previewUrl: undefined,
    }]);
  });

  it("ne reporte pas les captures d'un compte sur le suivant", async () => {
    localStorage.setItem("lac_onboarding_upload_ids:qa-a", JSON.stringify(["file-a"]));
    const { result, rerender } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.uploadedFiles).toHaveLength(1));
    m.userId = "qa-b";
    rerender();
    await waitFor(() => expect(result.current.uploadsRestored).toBe(true));
    expect(result.current.uploadedFiles).toEqual([]);
    expect(JSON.parse(localStorage.getItem("lac_onboarding_upload_ids:qa-b") || "[]")).toEqual([]);
  });

  it("garde le brouillon et le statut incomplet pendant l'analyse, puis confirme à la fin", async () => {
    localStorage.setItem("lac_onboarding_step", "9");
    localStorage.setItem("lac_onboarding_answers", JSON.stringify({ prenom: "Test", activite: "Céramiste" }));
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.draftRestored).toBe(true));
    await act(async () => { await result.current.handleFinish(); });
    expect(m.writes.find(w => w.table === "profiles" && w.operation === "insert")?.data.onboarding_completed).toBe(false);
    expect(m.writes.find(w => w.table === "user_plan_config" && w.operation === "insert")?.data.onboarding_completed).toBe(false);
    expect(localStorage.getItem("lac_onboarding_answers")).not.toBeNull();

    await act(async () => { await result.current.handleDiagnosticComplete(); });
    expect(m.writes.find(w => w.table === "profiles" && w.operation === "update" && "onboarding_completed" in w.data)?.data.onboarding_completed).toBe(true);
    expect(m.writes.find(w => w.table === "user_plan_config" && w.operation === "update")?.data.onboarding_completed).toBe(true);
    expect(localStorage.getItem("lac_onboarding_answers")).toBeNull();
    expect(m.navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
  });

  it("ne révoque pas un onboarding déjà terminé pendant une relance volontaire", async () => {
    m.existingCompleted = true;
    const { result } = renderHook(() => useOnboarding());
    await act(async () => { await result.current.handleFinish(); });
    const profile = m.writes.find(w => w.table === "profiles" && w.operation === "update" && "onboarding_completed" in w.data)?.data;
    const config = m.writes.find(w => w.table === "user_plan_config" && w.operation === "update")?.data;
    expect(profile?.onboarding_completed).toBe(true);
    expect(profile?.onboarding_completed_at).toBe("2026-09-01T09:00:00Z");
    expect(config?.onboarding_completed).toBe(true);
    expect(config?.onboarding_completed_at).toBe("2026-09-01T09:00:00Z");
  });

  it("ne quitte pas le résultat si aucune ligne de complétion n'a été mise à jour", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem("lac_onboarding_answers", JSON.stringify({ prenom: "Test" }));
    const { result } = renderHook(() => useOnboarding());
    m.failCompletion = true;
    await act(async () => { await result.current.handleDiagnosticComplete(); });
    expect(m.navigate).not.toHaveBeenCalled();
    expect(localStorage.getItem("lac_onboarding_answers")).not.toBeNull();

    m.failCompletion = false;
    await act(async () => { await result.current.handleDiagnosticComplete(); });
    expect(m.navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
    log.mockRestore();
  });

  it("prévient (un seul toast) quand le branding ne s'enregistre pas, sans bloquer la suite", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const toastError = vi.spyOn(toast, "error");
    localStorage.setItem("lac_onboarding_answers", JSON.stringify({ prenom: "Test", objectif: "visibility", blocage: "invisible" }));
    localStorage.setItem("lac_onboarding_branding", JSON.stringify({ positioning: "Portraits qui mettent à l'aise" }));
    const { result } = renderHook(() => useOnboarding());
    await waitFor(() => expect(result.current.brandingAnswers.positioning).toBe("Portraits qui mettent à l'aise"));
    m.failTables = ["brand_proposition", "brand_strategy"];
    let saved: boolean | undefined;
    await act(async () => { saved = await result.current.handleFinish(); });
    expect(saved).toBe(true);
    expect(m.writes.some(w => w.table === "brand_proposition")).toBe(true);
    expect(m.writes.some(w => w.table === "brand_strategy")).toBe(true);
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalledWith(BRANDING_SAVE_ERROR_TITLE, expect.anything());
    toastError.mockRestore();
    log.mockRestore();
  });

  it("ne valide pas l'onboarding si le profil ne s'enregistre pas, puis permet de réessayer", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    localStorage.setItem("lac_onboarding_answers", JSON.stringify({ prenom: "Test" }));
    const { result } = renderHook(() => useOnboarding());
    m.failSave = true;
    await act(async () => { await result.current.handleDiagnosticComplete(); });
    expect(m.navigate).not.toHaveBeenCalled();
    expect(localStorage.getItem("lac_onboarding_answers")).not.toBeNull();
    expect(m.writes.some(w => w.data.onboarding_completed === true)).toBe(false);

    m.failSave = false;
    await act(async () => { await result.current.handleDiagnosticComplete(); });
    expect(m.navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
    log.mockRestore();
  });
});
