import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ContentCoachingDialog from "../components/dashboard/ContentCoachingDialog";
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), insert: vi.fn(), scope: "workspace-a", user: "user-a", onEvent: null as any }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: mocks.user } }) }));
vi.mock("@/hooks/use-workspace-query", () => ({ useWorkspaceId: () => mocks.scope, useWorkspaceReady: () => true }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
// The stream helper is driven through the same mock: its result is the final answer,
// and a test can push ideas one by one through mocks.events before it resolves.
vi.mock("@/lib/content-coaching-stream", () => ({ streamContentCoaching: async (body: any, onEvent: any) => {
  mocks.onEvent = onEvent; const r = await mocks.invoke("content-coaching", { body }); if (r?.error) throw new Error(r.error.message); return r?.data;
} }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ insert: mocks.insert }) } }));
vi.mock("@/components/coaching/CoachingShell", () => ({ default: ({ open, children }: any) => open ? <div>{children}</div> : null }));
vi.mock("@/components/ui/textarea-with-voice", () => ({ TextareaWithVoice: (props: any) => <textarea {...props} /> }));
const idea = (subject: string) => ({ subject, angle: "Analyse", insight: "Une idée centrale précise", mechanism: "Un mécanisme à développer", reader_benefit: "Choisir selon son besoin", outline: ["Montrer", "Expliquer"], example: "Un exemple fictif", nuance: "Une limite essentielle", grounding: "Un public précis", objective_tag: "credibilite", sources: [], to_verify: [] });
const response = (name = "Idée") => ({ data: { version: 2, ideas: [1, 2, 3, 4].map(n => idea(`${name} ${n}`)) }, error: null });
function setup(props: any = {}) { const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); const onSelect = vi.fn(); const view = (p: any = {}) => <QueryClientProvider client={client}><ContentCoachingDialog open onOpenChange={() => {}} onSelect={onSelect} initialChannel="linkedin" {...props} {...p} /></QueryClientProvider>; const rendered = render(view()); return { client, onSelect, view, ...rendered }; }
beforeEach(() => { cleanup(); sessionStorage.clear(); mocks.scope = "workspace-a"; mocks.user = "user-a"; mocks.onEvent = null; vi.clearAllMocks(); mocks.invoke.mockResolvedValue(response()); mocks.insert.mockImplementation((payload: any) => ({ select: () => ({ single: async () => ({ data: { id: payload.id }, error: null }) }) })); });
describe("direct coach journey", () => {
  it("generates immediately without a subject questionnaire and keeps full brief and channel", async () => {
    const { onSelect } = setup();
    await screen.findByText("Idée 1");
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.invoke.mock.calls[0][1].body.answers.sujet).toBe("");
    fireEvent.click(screen.getAllByRole("button", { name: "Créer" })[0]);
    expect(onSelect.mock.calls[0][0]).toMatchObject({ subject: "Idée 1", canal: "linkedin", format: "" });
    expect(onSelect.mock.calls[0][0].editorialAngle).toContain("Une limite essentielle");
  });
  it("LinkedIn propose le format « Vidéo », envoyé comme vidéo LinkedIn à la création", async () => {
    const { onSelect } = setup();
    await screen.findByText("Idée 1");
    const format = screen.getByLabelText("Format") as HTMLSelectElement;
    expect([...format.options].map(o => o.text)).toEqual(["À choisir ensuite", "Post", "Carrousel", "Vidéo"]);
    fireEvent.change(format, { target: { value: "reel" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Créer" })[0]);
    expect(onSelect.mock.calls[0][0]).toMatchObject({ canal: "linkedin", format: "reel" });
  });
  it("reopens cached ideas without another paid generation", async () => {
    const { rerender, view } = setup(); await screen.findByText("Idée 1");
    rerender(view({ open: false })); rerender(view());
    await screen.findByText("Idée 1"); expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
  it("keeps the same selection when the creator returns on a different channel", async () => {
    const { rerender, view, onSelect } = setup(); await screen.findByText("Idée 1");
    rerender(view({ open: false, initialChannel: "newsletter" })); rerender(view({ initialChannel: "newsletter" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Créer" })[0]);
    expect(mocks.invoke).toHaveBeenCalledTimes(1); expect(onSelect.mock.calls[0][0].canal).toBe("newsletter");
  });
  it("retains previous ideas after a failed new batch and sends semantic history", async () => {
    setup(); await screen.findByText("Idée 1"); mocks.invoke.mockResolvedValueOnce({ error: { message: "Indisponible" } });
    fireEvent.click(screen.getByText("D'autres idées")); await screen.findByText("Indisponible");
    expect(screen.getByText("Idée 1")).toBeInTheDocument();
    expect(mocks.invoke.mock.calls[1][1].body.previous_ideas[0]).toMatchObject({ subject: "Idée 1", insight: "Une idée centrale précise" });
  });
  it("ignores a late result in another workspace and returns to A's own cache", async () => {
    let resolve: (v: any) => void = () => {}; mocks.invoke.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const { rerender, view } = setup(); mocks.scope = "workspace-b"; mocks.invoke.mockResolvedValueOnce(response("B")); rerender(view()); await screen.findByText("B 1");
    resolve(response("A")); await waitFor(() => expect(screen.queryByText("A 1")).not.toBeInTheDocument());
    mocks.scope = "workspace-a"; rerender(view()); await screen.findByText("A 1");
  });
  it("saves the whole idea once with an explicit receipt", async () => {
    setup(); await screen.findByText("Idée 1"); const keep = screen.getAllByRole("button", { name: "Garder" })[0]; fireEvent.click(keep); fireEvent.click(keep);
    await screen.findByRole("button", { name: "Gardée" }); expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.insert.mock.calls[0][0]).toMatchObject({ workspace_id: "workspace-a", canal: "linkedin", personal_elements: { editorial_brief: { nuance: "Une limite essentielle" } } });
  });
  it("asks only the missing activity when the server lacks context", async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { needs_activity: true } }); setup();
    expect(await screen.findByLabelText("Ton activité")).toBeInTheDocument(); expect(screen.getByRole("button", { name: "Trouver mes idées" })).toBeDisabled();
  });
  it("shows each idea as soon as it arrives, lets the user keep it, and keeps it when the selection completes", async () => {
    let finish: (v: any) => void = () => {}; mocks.invoke.mockImplementationOnce(() => new Promise(r => { finish = r; }));
    setup();
    expect(await screen.findByText("Je cherche des pistes dans ton activité…")).toBeInTheDocument();
    await waitFor(() => expect(mocks.onEvent).toBeTruthy());
    act(() => { mocks.onEvent({ type: "stage", stage: "writing" }); mocks.onEvent({ type: "idea", idea: idea("Idée 1"), ready: 1, total: 4 }); });
    expect(await screen.findByText("Idée 1")).toBeInTheDocument();
    expect(screen.getByText("1 idée sur 4 prête, la suite arrive…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Créer" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Garder" })); await screen.findByRole("button", { name: "Gardée" });
    act(() => ["Idée 2", "Idée 3", "Idée 4"].forEach((subject, i) => mocks.onEvent({ type: "idea", idea: idea(subject), ready: i + 2, total: 4 })));
    expect(await screen.findByText("Tes 4 idées sont prêtes.")).toBeInTheDocument(); expect(screen.queryByText(/la suite arrive/)).not.toBeInTheDocument();
    act(() => finish(response()));
    expect(await screen.findByText("4 idées pour commencer. Le format se choisit ensuite.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Gardée" })).toHaveLength(1);
  });
  it("keeps the ideas already shown when the rest of the selection fails", async () => {
    let finish: (v: any) => void = () => {}; mocks.invoke.mockImplementationOnce(() => new Promise(r => { finish = r; }));
    setup(); await waitFor(() => expect(mocks.onEvent).toBeTruthy());
    act(() => { mocks.onEvent({ type: "idea", idea: idea("Idée 1"), ready: 1, total: 4 }); mocks.onEvent({ type: "idea", idea: idea("Idée 2"), ready: 2, total: 4 }); });
    act(() => finish({ error: { message: "Coupé" } }));
    expect(await screen.findByText(/Seulement 2 idées sur 4/)).toBeInTheDocument();
    expect(screen.getByText("Idée 2")).toBeInTheDocument();
  });
  it("shows the pistes, then each idea while it is written, in a stable place", async () => {
    let finish: (v: any) => void = () => {}; mocks.invoke.mockImplementationOnce(() => new Promise(r => { finish = r; }));
    setup(); await waitFor(() => expect(mocks.onEvent).toBeTruthy());
    act(() => [0, 1, 2, 3].forEach(slot => mocks.onEvent({ type: "draft", slot, piste: `Piste ${slot + 1}` })));
    expect(await screen.findByText("Piste 1")).toBeInTheDocument(); expect(screen.getByText("Piste 4")).toBeInTheDocument();
    expect(screen.getByText("Tes idées s'écrivent sous tes yeux. Tu peux refermer cette fenêtre et revenir.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Créer" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Piste trouvée")).toHaveLength(4); expect(screen.queryByText("J'écris l'idée…")).not.toBeInTheDocument();
    act(() => mocks.onEvent({ type: "stage", stage: "writing" }));
    expect(await screen.findAllByText("J'écris l'idée…")).toHaveLength(4);
    act(() => mocks.onEvent({ type: "draft", slot: 1, piste: "Piste 2", fields: { subject: "Idée 2 en cours", insight: "Une thèse qui s'é" } }));
    expect(await screen.findByText("Idée 2 en cours")).toBeInTheDocument(); expect(screen.getByText("Une thèse qui s'é")).toBeInTheDocument();
    act(() => mocks.onEvent({ type: "idea", idea: idea("Idée 2"), ready: 1, total: 4, slot: 1 }));
    expect(await screen.findByText("Idée 2")).toBeInTheDocument(); expect(screen.queryByText("Idée 2 en cours")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Créer" })).toHaveLength(1);
    const headings = () => screen.getAllByRole("heading", { level: 3 }).map(h => h.textContent);
    expect(headings()).toEqual(["Piste 1", "Idée 2", "Piste 3", "Piste 4"]);
    act(() => { mocks.onEvent({ type: "draft", slot: 3, gone: true }); ["Idée 1", "Idée 3"].forEach((s, i) => mocks.onEvent({ type: "idea", idea: idea(s), ready: i + 2, total: 4, slot: i * 2 })); });
    await waitFor(() => expect(headings()).toEqual(["Idée 1", "Idée 2", "Idée 3"]));
    act(() => finish({ data: { version: 2, ideas: ["Idée 3", "Idée 2", "Idée 5", "Idée 1"].map(idea) }, error: null }));
    await screen.findByText("4 idées pour commencer. Le format se choisit ensuite.");
    expect(headings()).toEqual(["Idée 1", "Idée 2", "Idée 3", "Idée 5"]);
  });
});
