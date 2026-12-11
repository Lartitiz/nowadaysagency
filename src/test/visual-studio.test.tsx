import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({
  request: vi.fn(),
  list: vi.fn(),
  older: vi.fn(),
  upload: vi.fn(),
  redescribe: vi.fn(),
  space: "A",
  role: "owner",
  user: "user",
  demo: false,
}));
vi.mock("@/components/AppHeader", () => ({ default: () => null }));
vi.mock("@/lib/photo-redescribe", () => ({ redescribePhoto: (...a: unknown[]) => mock.redescribe(...a) }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: mock.user } }),
}));
vi.mock("@/contexts/WorkspaceContext", () => ({
  useWorkspace: () => ({
    activeWorkspace: { id: mock.space, name: `Espace ${mock.space}` },
    activeRole: mock.role,
    loading: false,
  }),
}));
vi.mock("@/contexts/DemoContext", () => ({
  useDemoContext: () => ({ isDemoMode: mock.demo }),
}));
vi.mock("@/components/photos/PhotoLibraryPickerDialog", () => ({
  PhotoLibraryPickerDialog: ({ open, onConfirm, maxSelectable, unavailablePhotoIds }: {
    open: boolean;
    onConfirm: (photos: Array<{ id: string; name: string; kind: string }>) => void;
    maxSelectable: number;
    unavailablePhotoIds?: string[];
  }) => open ? <div role="dialog" aria-label="Choisir des photos de référence">
    <span>Places disponibles : {maxSelectable}</span>
    <span>Déjà choisies : {unavailablePhotoIds?.join(", ") || "aucune"}</span>
    <button onClick={() => onConfirm([
      { id: "product-one", name: "Bol face", kind: "produit" },
      { id: "ambience-two", name: "Atelier", kind: "ambiance" },
    ])}>Utiliser deux photos</button>
  </div> : null,
}));
vi.mock("@/components/photos/PhotoPreparationDialog", () => ({
  default: ({ initialRecipe, onSaved }: { initialRecipe?: { exposure?: number; format?: string }; onSaved?: (photo: {id:string}) => void }) =>
    <div>Préparation ouverte · {initialRecipe?.format || "post"} · {initialRecipe?.exposure || 0}
      <button onClick={() => onSaved?.({id:"prepared-photo"})}>Enregistrer la préparation test</button>
    </div>,
}));
vi.mock("@/features/studio-video/StudioVideoPanel", () => ({
  StudioVideoPanel: ({ initialSource, onPickClip }: { initialSource?: { kind: string; id: string } | null; onPickClip?: (job: { id: string }) => void }) =>
    <div>Source du clip : {initialSource?.kind || "aucune"} · {initialSource?.id || "aucune"}
      {onPickClip && <button onClick={() => onPickClip({ id: "clip-ready" })}>Choisir le clip prêt</button>}
    </div>,
}));
vi.mock("@/features/studio-video/VideoStudioSessions", () => ({
  VideoStudioSessions: ({ initialSource, onPickClip }: { initialSource?: { kind: string; id: string } | null; onPickClip?: (job: { id: string }) => void }) =>
    <div>Source du clip : {initialSource?.kind || "aucune"} · {initialSource?.id || "aucune"}
      {onPickClip && <button onClick={() => onPickClip({ id: "clip-ready" })}>Choisir le clip prêt</button>}
    </div>,
}));
vi.mock("@/features/visual-studio/api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  studioRequest: mock.request,
  listStudioSessions: mock.list,
  listOlderStudioCompositions: mock.older,
}));
vi.mock("@/hooks/use-user-photos", () => ({
  useUploadLibraryPhotos: () => ({ mutate: mock.upload, progress: null, pendingUploads: [] }),
}));
import VisualStudioPage from "@/pages/VisualStudioPage";
import { draftKey, StudioRequestError, type StudioState } from "@/features/visual-studio/api";
const original = (): StudioState => ({
  session: {
    id: "session",
    workspace_id: mock.space,
    name: "Ma tasse",
    source_photo_id: "photo",
    source_url: "/source.jpg",
    revision: 0,
    messages: [{ role: "assistant", text: "Décris ton fond." }],
    proposal: null,
    updated_at: "",
    archived_at: null,
  },
  versions: [],
  writable: true,
  quota: { allowed: true, plan: "free" },
});
const proposal = {
  id: "proposal",
  operation: "background" as const,
  summary: "Un fond crème",
  background_prompt: "cream background",
  viewed_version_id: null,
  cost: 1 as const,
};
const clients: QueryClient[] = [];
function CurrentPath() { const location = useLocation(); return <><span hidden data-testid="current-path">{location.pathname + location.search}</span><span hidden data-testid="current-state">{JSON.stringify(location.state)}</span></>; }
function mount(path = "/photos/studio?session=session") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  clients.push(client);
  const element = (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <VisualStudioPage />
        <CurrentPath />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...render(element), element };
}
beforeEach(() => {
  mock.request.mockReset();
  mock.redescribe.mockReset();
  mock.list.mockReset();
  mock.older.mockReset();
  mock.upload.mockReset();
  mock.list.mockResolvedValue({ active: [], archived: [] });
  mock.space = "A";
  mock.role = "owner";
  mock.demo = false;
  mock.user = "user";
  localStorage.clear();
  Object.defineProperty(window, "innerWidth", { value: 1280, writable: true });
});
it("archives a session without deleting it and offers restoration", async () => {
  const start = original();
  mock.request.mockImplementation((body) => Promise.resolve(
    body.action === "read" ? start : {
      ...start,
      session: { ...start.session, archived_at: body.action === "archive" ? "2026-09-28T00:00:00Z" : null, revision: 1 },
    },
  ));
  mock.list.mockResolvedValue({ active: [{ id: "session", name: "Ma tasse", revision: 0, archived_at: null }], archived: [] });
  mount();
  await screen.findByText("Décris ton fond.");
  fireEvent.click(screen.getByRole("button", { name: "Mes sessions" }));
  fireEvent.click(await screen.findByRole("button", { name: "Archiver Ma tasse" }));
  await waitFor(() => expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({
    action: "archive", session_id: "session", revision: 0,
  })));
  // react-router 7 : l'adresse change dans une transition, donc un instant après le clic.
  await waitFor(() => {
    expect(screen.getByTestId("current-path")).toHaveTextContent("/photos/studio");
    expect(screen.getByTestId("current-path")).not.toHaveTextContent("session=session");
  });
  mock.list.mockResolvedValue({ active: [], archived: [{ id: "session", name: "Ma tasse", revision: 1, archived_at: "2026-09-28T00:00:00Z" }] });
  fireEvent.click(screen.getByRole("button", { name: "Mes sessions" }));
  fireEvent.click(await screen.findByRole("button", { name: "Restaurer Ma tasse" }));
  await waitFor(() => expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({
    action: "restore", session_id: "session", revision: 1,
  })));
});
afterEach(() => {
  cleanup();
  clients.forEach((c) => c.clear());
  clients.length = 0;
});
it("guide librement la suite après une image générique, sans boutons sous l’image", async () => {
  mock.request.mockResolvedValue({ ...original(), versions: [{
    id: "version-ready", status: "ready", proposal, url: "/version.png",
    library_photo_id: null, error_message: null, created_at: "",
  }] });
  mount();
  await screen.findByText("Décris ton fond.");
  expect(await screen.findByText("Voilà la nouvelle version. Qu’est-ce que tu veux ajuster maintenant ? Réponds-moi directement ici.")).toBeInTheDocument();
  const gallery = screen.getByRole("region", { name: "Visuels et versions" });
  expect(within(gallery).queryByRole("button", { name: "Joindre à ma demande" })).not.toBeInTheDocument();
  expect(within(gallery).queryByRole("link", { name: "Agrandir l’image" })).not.toBeInTheDocument();
});
it("remplace les anciennes actions par une question libre dans le chat", async () => {
  mock.request.mockResolvedValue({ ...original(), versions: [{
    id: "version-ready", status: "ready", proposal: { ...proposal, operation: "create" }, url: "/version.png",
    library_photo_id: "library-ready", error_message: null, created_at: "",
  }] });
  mount();
  await screen.findByText("Décris ton fond.");
  expect(await screen.findByText("Voilà l’image. Qu’est-ce que tu veux faire maintenant ? Réponds-moi directement ici.")).toBeInTheDocument();
  expect(screen.queryByText(/Avec cette image, tu peux/)).not.toBeInTheDocument();
  const gallery = screen.getByRole("region", { name: "Visuels et versions" });
  expect(within(gallery).queryByRole("button", { name: "Image sélectionnée" })).not.toBeInTheDocument();
  expect(within(gallery).queryByRole("button", { name: "Joindre à ma demande" })).not.toBeInTheDocument();
  expect(within(gallery).queryByRole("link", { name: "Agrandir l’image" })).not.toBeInTheDocument();
  expect(within(gallery).queryByRole("button", { name: "Ajouter à ma bibliothèque" })).not.toBeInTheDocument();
});
it("resends the first message after an interpretation failure without an invalid session read", async () => {
  let attempts = 0;
  mock.request.mockImplementation((body) => {
    const start = { ...original(), session: { ...original().session, id: body.session_id } };
    if (body.action === "create") return Promise.resolve(start);
    if (body.action === "message") {
      attempts += 1;
      if (attempts === 1) return Promise.reject(new StudioRequestError("Interprétation indisponible.", "refresh_request"));
      return Promise.resolve({ ...start, session: { ...start.session, revision: 1, messages: [
        { role: "user", text: body.message }, { role: "assistant", text: "Une proposition." },
      ] } });
    }
    return Promise.resolve(start);
  });
  mount("/photos/studio");
  await screen.findByRole("textbox", { name: "Ta demande" });
  fireEvent.change(screen.getByRole("textbox", { name: "Ta demande" }), { target: { value: "Une illustration fictive" } });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  expect(await screen.findByText("Interprétation indisponible.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Renvoyer ma demande" }));
  await waitFor(() => expect(attempts).toBe(2));
  await waitFor(() => expect(screen.getByTestId("current-path")).toHaveTextContent("/photos/studio?session="));
  expect(mock.request.mock.calls.some(([body]) => body.action === "read" && !body.session_id)).toBe(false);
});
it("shows an uncertain provider outcome without offering an unsafe retry", async () => {
  mock.request.mockResolvedValue({ ...original(), versions: [{
    id: "unknown", status: "uncertain", proposal, url: null,
    library_photo_id: null, error_message: "Réponse fournisseur perdue.", created_at: "",
  }] });
  mount();
  expect((await screen.findAllByText("Réponse fournisseur perdue.")).length).toBeGreaterThan(0);
  expect(screen.queryByRole("button", {name: "Réessayer cette image seulement"})).not.toBeInTheDocument();
});
it("asks which references to reuse before branching from an older version", async () => {
  const start: StudioState = { ...original(), versions: [{
    id: "older", status: "ready", proposal, url: "/old.png",
    library_photo_id: null, error_message: null, created_at: "",
  }] };
  mock.request.mockImplementation((body) => {
    if (body.action === "read") return Promise.resolve(start);
    if (body.action === "message" && !body.branch_reference_mode) {
      return Promise.reject(new StudioRequestError("Les références ont changé.", "branch_reference_choice"));
    }
    return Promise.resolve({ ...start, session: { ...start.session, revision: 1,
      messages: [...start.session.messages, { role: "user", text: body.message }, { role: "assistant", text: "Une autre prise." }] } });
  });
  mount();
  await screen.findByText("Décris ton fond.");
  fireEvent.change(screen.getByRole("textbox", { name: "Ta demande" }), {
    target: { value: "Une autre prise" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  expect(await screen.findByText(/Les références ont changé depuis cette version/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Envoyer" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Celles de cette version" }));
  await waitFor(() => expect(mock.request.mock.calls.some(([body]) =>
    body.action === "message" && body.branch_reference_mode === "version")).toBe(true));
  const sent = mock.request.mock.calls.map(([body]) => body).filter((body) => body.action === "message");
  expect(sent[1].request_id).toBe(sent[0].request_id);
  expect(mock.request.mock.calls.some(([body]) => body.action === "generate")).toBe(false);
});
it("sends the message with Enter and keeps Shift+Enter for a new line", async () => {
  mock.request.mockResolvedValue(original());
  mount();
  await screen.findByText("Décris ton fond.");
  const box = screen.getByRole("textbox", { name: "Ta demande" }) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: "Un fond brut" } });
  fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
  expect(mock.request.mock.calls.some(([body]) => body.action === "message")).toBe(false);
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(mock.request.mock.calls.some(([body]) =>
    body.action === "message" && body.message === "Un fond brut")).toBe(true));
});
it("opens deterministic preparation from the chat and returns the saved copy", async () => {
  const state: StudioState = { ...original(), session: {
    ...original().session, messages: [{role:"assistant",text:"Éclaircir sans redessiner",operation:"existing_tool",existing_tool:"preparation",preparation:{exposure:0.2,format:"post"},viewed_version_id:"v1"}],
  }, versions: [{id:"v1",status:"ready",proposal,url:"/studio-image.jpg",library_photo_id:null,error_message:null,created_at:""}] };
  mock.request.mockResolvedValue(state);
  const fetchMock = vi.spyOn(globalThis,"fetch").mockResolvedValue({
    ok: true,
    blob: async () => new Blob(["source"], {type:"image/jpeg"}),
  } as Response);
  try {
    mount();
    fireEvent.click(await screen.findByRole("button", {name:"Préparer cette photo sans la redessiner"}));
    expect(await screen.findByText("Préparation ouverte · post · 0.2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name:"Enregistrer la préparation test"}));
    await waitFor(() => expect(mock.request.mock.calls.some(([body]) => body.action === "reference" && body.photo_id === "prepared-photo")).toBe(true));
    expect(fetchMock).toHaveBeenCalledWith("/studio-image.jpg");
  } finally { fetchMock.mockRestore(); }
});
it("n'annonce pas « Voilà la nouvelle version » sous un renvoi vers l'outil Préparation", async () => {
  mock.request.mockResolvedValue({ ...original(), session: {
    ...original().session, messages: [{role:"assistant",text:"L’outil Préparation est le plus adapté.",operation:"existing_tool",existing_tool:"preparation",preparation:{exposure:0.2,format:"post"},viewed_version_id:"v1"}],
  }, versions: [{id:"v1",status:"ready",proposal,url:"/studio-image.jpg",library_photo_id:null,error_message:null,created_at:""}] });
  mount();
  await screen.findByRole("button", {name:"Préparer cette photo sans la redessiner"});
  expect(screen.queryByText(/Voilà la nouvelle version/)).not.toBeInTheDocument();
});
it("revient de Photo via Vidéo au passage d'origine du Reel", async () => {
  mock.request.mockResolvedValue({ ...original(), versions: [{
    id: "version-ready", status: "ready", proposal, url: "/version.png",
    library_photo_id: null, error_message: null, created_at: "",
  }] });
  mount("/photos/studio?session=session&reel_passage=1");
  await userEvent.click(await screen.findByRole("button", { name: "Clips vidéo" }));
  expect(screen.getByText("Source du clip : studio_version · version-ready")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByTestId("current-path")).toHaveTextContent("reel_passage=1"));
  fireEvent.click(screen.getByRole("button", { name: "Choisir le clip prêt" }));
  await waitFor(() => expect(screen.getByTestId("current-path")).toHaveTextContent("/creer?studio_passage=1&studio_clip=clip-ready"));
});
it("sending only interprets; explicit confirmation is locked against duplicate clicks", async () => {
  const start = original(),
    prepared = {
      ...start,
      session: { ...start.session, revision: 1, proposal },
    };
  let finish: (v: StudioState) => void = () => {};
  mock.request.mockImplementation((body) =>
    body.action === "read"
      ? Promise.resolve(start)
      : body.action === "message"
        ? Promise.resolve(prepared)
        : new Promise((r) => {
            finish = r;
          }),
  );
  mount();
  await screen.findByText("Décris ton fond.");
  fireEvent.change(screen.getByRole("textbox", { name: "Ta demande" }), {
    target: { value: "Un fond crème" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  const generate = await screen.findByRole("button", {
    name: /Générer cette image/,
  });
  expect(
    mock.request.mock.calls.filter(([b]) => b.action === "generate"),
  ).toHaveLength(0);
  fireEvent.click(generate);
  fireEvent.click(generate);
  await waitFor(() =>
    expect(
      mock.request.mock.calls.filter(([b]) => b.action === "generate"),
    ).toHaveLength(1),
  );
  await act(async () =>
    finish({
      ...prepared,
      session: { ...prepared.session, proposal: null },
      versions: [
        {
          id: "proposal",
          status: "processing",
          proposal,
          url: null,
          library_photo_id: null,
          error_message: null,
          created_at: "",
        },
      ],
    }),
  );
  await screen.findByText("Création en cours : compte environ 1 minute par image.");
});
it("a lost message acknowledgement preserves the text and request ID for retry", async () => {
  const start = original();
  let tries = 0;
  mock.request.mockImplementation((body) =>
    body.action === "read"
      ? Promise.resolve(start)
      : ++tries === 1
        ? Promise.reject(new Error("Connexion perdue"))
        : Promise.resolve({
            ...start,
            session: { ...start.session, revision: 1, proposal },
          }),
  );
  mount();
  await screen.findByText("Décris ton fond.");
  const input = screen.getByRole("textbox", { name: "Ta demande" });
  fireEvent.change(input, { target: { value: "Crème" } });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await screen.findByRole("alert");
  expect(input).toHaveValue("Crème");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Envoyer" })).toBeEnabled(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await screen.findByRole("button", { name: /Générer cette image/ });
  const requests = mock.request.mock.calls.filter(
    ([b]) => b.action === "message",
  );
  expect(requests[0][0].request_id).toBe(requests[1][0].request_id);
});
it("late workspace A responses cannot replace workspace B or erase A’s draft", async () => {
  let finish: (v: StudioState) => void = () => {};
  mock.request.mockImplementation((body) =>
    body.action === "read"
      ? Promise.resolve({
          ...original(),
          session: {
            ...original().session,
            messages: [
              { role: "assistant", text: `Bienvenue ${body.workspace_id}` },
            ],
          },
        })
      : new Promise((r) => {
          finish = r;
        }),
  );
  const view = mount();
  await screen.findByText("Bienvenue A");
  fireEvent.change(screen.getByRole("textbox", { name: "Ta demande" }), {
    target: { value: "Mon brouillon A" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  mock.space = "B";
  view.rerender(
    <QueryClientProvider client={clients[0]}>
      <MemoryRouter initialEntries={["/photos/studio?session=session"]}>
        <VisualStudioPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText("Bienvenue B");
  await act(async () =>
    finish({
      ...original(),
      session: {
        ...original().session,
        proposal,
        messages: [{ role: "assistant", text: "Réponse A tardive" }],
      },
    }),
  );
  expect(screen.queryByText("Réponse A tardive")).toBeNull();
  expect(localStorage.getItem(draftKey("user", "A", "session"))).toBe(
    "Mon brouillon A",
  );
  expect(screen.getByRole("textbox", { name: "Ta demande" })).toHaveValue("");
});
it("viewer can read but cannot send or generate", async () => {
  mock.role = "viewer";
  const start = original();
  mock.request.mockResolvedValue({
    ...start,
    session: { ...start.session, proposal },
  });
  mount();
  await screen.findByRole("button", { name: /Générer cette image/ });
  expect(
    screen.getByRole("button", { name: /Générer cette image/ }),
  ).toBeDisabled();
  expect(screen.getByRole("textbox", { name: "Ta demande" })).toBeDisabled();
});
it("every ready image goes to the library on its own, once, with download and content actions", async () => {
  const start = original(),
    v = {
      id: "v1",
      status: "ready" as const,
      proposal,
      url: "/version.jpg",
      library_photo_id: null,
      error_message: null,
      created_at: "",
    };
  const state = { ...start, versions: [v] };
  mock.request.mockImplementation(async (body: { action: string }) =>
    body.action === "save" ? { photo_id: "v1" } : state);
  mount();
  await screen.findByText("Rangée dans Mes photos");
  const saves = () => mock.request.mock.calls.filter(([b]) => b.action === "save");
  expect(saves()).toHaveLength(1);
  expect(saves()[0][0]).toMatchObject({ version_id: "v1", session_id: "session", workspace_id: mock.space });
  // 26/11/2026 : l'image rangée est décrite pour de bon (sa fiche naît avec la réponse du Studio).
  expect(mock.redescribe).toHaveBeenCalledTimes(1);
  expect(mock.redescribe).toHaveBeenCalledWith("v1", mock.space);
  expect(screen.getByRole("button", { name: /Télécharger/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Créer un contenu avec cette image" }));
  await waitFor(() => expect(screen.getByTestId("current-path")).toHaveTextContent("/creer"));
  expect(screen.getByTestId("current-state")).toHaveTextContent('"libraryPhotoIds":["v1"]');
  expect(saves()).toHaveLength(1);
});
it("reopens the latest active session, but not when a new session is asked", async () => {
  mock.request.mockResolvedValue(original());
  mock.list.mockResolvedValue({ active: [{ id: "session", name: "Ma tasse", revision: 0, archived_at: null }], archived: [] });
  const first = mount("/photos/studio");
  await waitFor(() => expect(screen.getByTestId("current-path")).toHaveTextContent("session=session"));
  first.unmount();
  mount("/photos/studio?new=1");
  await screen.findByRole("textbox", { name: "Ta demande" });
  expect(screen.getByTestId("current-path")).not.toHaveTextContent("session=session");
});
it("mobile stacks the conversation and confirmation before the image stream", async () => {
  window.innerWidth = 390;
  const start = original();
  mock.request.mockResolvedValue({
    ...start,
    session: { ...start.session, proposal },
  });
  mount();
  await screen.findByText("Décris ton fond.");
  const conversation = screen.getByRole("region", { name: "Conversation" });
  expect(within(conversation).getByRole("button", { name: /Générer cette image/ })).toBeVisible();
  expect(screen.getByRole("region", { name: "Visuels et versions" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("keeps confirmation and image actions in the conversation, with a visual-only gallery", async () => {
  const start = original();
  mock.request.mockResolvedValue({ ...start, session: { ...start.session, proposal } });
  mount();
  await screen.findByText("Décris ton fond.");
  const conversation = screen.getByRole("region", { name: "Conversation" });
  const gallery = screen.getByRole("region", { name: "Visuels et versions" });
  expect(within(conversation).getByRole("button", { name: /Générer cette image/ })).toBeInTheDocument();
  expect(within(gallery).queryByRole("button", { name: /Générer cette image/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("complementary", { name: "Détails et confirmation" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Composer une affiche ou un visuel" })).not.toBeInTheDocument();
});
it("shows the current reformulation once in the confirmation card", async () => {
  const start = original();
  mock.request.mockResolvedValue({ ...start, session: { ...start.session,
    messages: [
      { role: "user", text: "Un fond crème" },
      { role: "assistant", text: "Un fond crème", operation: "background" },
    ],
    proposal,
  } });
  mount();
  await screen.findByRole("region", { name: "Demande à confirmer" });
  expect(within(screen.getByRole("region", { name: "Conversation" })).getAllByText("Un fond crème")).toHaveLength(2);
  // One occurrence is the user's request, one is the visible confirmation.
  expect(within(screen.getByRole("region", { name: "Demande à confirmer" })).getByText("Un fond crème")).toBeVisible();
});
it("shows the product's physical placement before generation", async () => {
  const start = original();
  mock.request.mockResolvedValue({ ...start, session: { ...start.session, proposal: {
    ...proposal,
    operation: "product" as const,
    summary: "La céramique aux coquelicots dans la cour.",
    product_placement: "À plat sur la table en pierre, avec un contact visible.",
  } } });
  mount();
  const confirmation = await screen.findByRole("region", { name: "Demande à confirmer" });
  expect(within(confirmation).getByText("Position du produit :")).not.toBeVisible();
  fireEvent.click(within(confirmation).getByText("Voir les détails de la demande"));
  expect(within(confirmation).getByText("Position du produit :")).toBeVisible();
  expect(within(confirmation).getByText(/À plat sur la table en pierre/)).toBeVisible();
});
it("attaches several library photos in one choice with their distinct reference roles", async () => {
  let state = { ...original(), session: { ...original().session, references: [] as Array<{
    id: string; photo_id: string; name: string; role: string; url: string;
  }> } };
  mock.request.mockImplementation((body) => {
    if (body.action === "reference") {
      state = { ...state, session: { ...state.session, revision: state.session.revision + 1,
        references: [...state.session.references, { id: body.photo_id, photo_id: body.photo_id,
          name: body.photo_id === "product-one" ? "Bol face" : "Atelier", role: body.reference_role,
          url: `/ref-${body.photo_id}.png` }] } };
    }
    return Promise.resolve(state);
  });
  mount();
  await screen.findByText("Décris ton fond.");
  fireEvent.click(screen.getByRole("button", { name: "Depuis ma bibliothèque" }));
  expect(screen.getByText("Places disponibles : 8")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Utiliser deux photos" }));
  await waitFor(() => expect(mock.request.mock.calls.filter(([b]) => b.action === "reference")).toHaveLength(2));
  const attachments = mock.request.mock.calls.map(([body]) => body).filter((body) => body.action === "reference");
  expect(attachments.map(({ photo_id, reference_role, revision }) => ({ photo_id, reference_role, revision }))).toEqual([
    { photo_id: "product-one", reference_role: "product", revision: 0 },
    { photo_id: "ambience-two", reference_role: "style", revision: 1 },
  ]);
  expect(mock.request.mock.calls.some(([body]) => body.action === "generate")).toBe(false);
});
it("starts a session with several references while keeping the unfinished prompt", async () => {
  let state = { ...original(), session: { ...original().session, id: "new-session", source_photo_id: null,
    source_url: null, references: [] as Array<{ id: string; photo_id: string; name: string; role: string; url: string }> } };
  mock.request.mockImplementation((body) => {
    if (body.action === "create") {
      state = { ...state, session: { ...state.session, id: body.session_id } };
      return Promise.resolve(state);
    }
    if (body.action === "reference") {
      state = { ...state, session: { ...state.session, revision: state.session.revision + 1,
        references: [...state.session.references, { id: body.photo_id, photo_id: body.photo_id,
          name: body.photo_id === "product-one" ? "Bol face" : "Atelier", role: body.reference_role,
          url: `/ref-${body.photo_id}.png` }] } };
    }
    return Promise.resolve(state);
  });
  mount("/photos/studio");
  await screen.findByRole("textbox", { name: "Ta demande" });
  fireEvent.change(screen.getByRole("textbox", { name: "Ta demande" }), { target: { value: "Une scène pour mon offre" } });
  fireEvent.click(screen.getByRole("button", { name: "Depuis ma bibliothèque" }));
  fireEvent.click(screen.getByRole("button", { name: "Utiliser deux photos" }));
  await waitFor(() => expect(mock.request.mock.calls.filter(([b]) => b.action === "reference")).toHaveLength(2));
  const createdId = mock.request.mock.calls.find(([body]) => body.action === "create")?.[0].session_id;
  await waitFor(() => expect(screen.getByTestId("current-path")).toHaveTextContent(`/photos/studio?session=${createdId}`));
  expect(screen.getByRole("textbox", { name: "Ta demande" })).toHaveValue("Une scène pour mon offre");
  expect(mock.request.mock.calls.map(([body]) => body.action)).toEqual(["create", "reference", "reference"]);
});
it("attaches multiple local images beside an unfinished message and sends only those images", async () => {
  let state = { ...original(), session: { ...original().session, references: [] as Array<{
    id: string; photo_id: string; name: string; role: string; url: string;
  }> } };
  mock.upload.mockResolvedValue({ uploaded: 2, failed: 0, photoIds: ["local-one", "local-two"] });
  mock.request.mockImplementation((body) => {
    if (body.action === "reference") state = { ...state, session: { ...state.session,
      revision: state.session.revision + 1, references: [...state.session.references, {
        id: `ref-${body.photo_id}`, photo_id: body.photo_id, name: body.photo_id,
        role: body.reference_role, url: `/${body.photo_id}.png`,
      }],
    } };
    return Promise.resolve(state);
  });
  mount();
  await screen.findByText("Décris ton fond.");
  fireEvent.change(screen.getByRole("textbox", { name: "Ta demande" }), { target: { value: "La première pour le produit, la seconde pour l'ambiance" } });
  fireEvent.change(screen.getByLabelText("Importer plusieurs images"), { target: { files: [
    new File(["first"], "produit.png", { type: "image/png" }),
    new File(["second"], "atelier.png", { type: "image/png" }),
  ] } });
  await screen.findByText("Image 2 · local-two");
  expect(screen.getByRole("textbox", { name: "Ta demande" })).toHaveValue("La première pour le produit, la seconde pour l'ambiance");
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await waitFor(() => expect(mock.request.mock.calls.find(([body]) => body.action === "message")?.[0].reference_ids).toEqual(["ref-local-one", "ref-local-two"]));
  expect(mock.request.mock.calls.some(([body]) => body.action === "generate")).toBe(false);
});
it("accepts images dropped on the composer and ignores non-image files", async () => {
  let state = { ...original(), session: { ...original().session, references: [] as Array<{
    id: string; photo_id: string; name: string; role: string; url: string;
  }> } };
  mock.upload.mockResolvedValue({ uploaded: 1, failed: 0, photoIds: ["dropped-one"] });
  mock.request.mockImplementation((body) => {
    if (body.action === "reference") state = { ...state, session: { ...state.session,
      revision: state.session.revision + 1, references: [...state.session.references, {
        id: `ref-${body.photo_id}`, photo_id: body.photo_id, name: body.photo_id,
        role: body.reference_role, url: `/${body.photo_id}.png`,
      }],
    } };
    return Promise.resolve(state);
  });
  mount();
  await screen.findByText("Décris ton fond.");
  const composer = document.querySelector(".studio-composer") as HTMLElement;
  expect(composer).not.toBeNull();
  fireEvent.drop(composer, { dataTransfer: { files: [
    new File(["dropped"], "photo.png", { type: "image/png" }),
    new File(["ignored"], "notes.pdf", { type: "application/pdf" }),
  ] } });
  await screen.findByText("Image 1 · dropped-one");
  expect(mock.upload.mock.calls[0][0]).toEqual([expect.objectContaining({ name: "photo.png" })]);
});
it("recovers the attached references when a later photo fails", async () => {
  let state = { ...original(), session: { ...original().session, references: [] as Array<{
    id: string; photo_id: string; name: string; role: string; url: string;
  }> } };
  mock.request.mockImplementation((body) => {
    if (body.action === "reference" && body.photo_id === "ambience-two") {
      return Promise.reject(new Error("Photo indisponible"));
    }
    if (body.action === "reference") {
      state = { ...state, session: { ...state.session, revision: 1,
        references: [{ id: "product-one", photo_id: "product-one", name: "Bol face", role: "product", url: "/bol.png" }] } };
    }
    return Promise.resolve(state);
  });
  mount();
  await screen.findByText("Décris ton fond.");
  fireEvent.click(screen.getByRole("button", { name: "Depuis ma bibliothèque" }));
  fireEvent.click(screen.getByRole("button", { name: "Utiliser deux photos" }));
  await waitFor(() => expect(mock.request.mock.calls.filter(([b]) => b.action === "reference")).toHaveLength(2));
  expect(screen.getByRole("button", { name: "Depuis ma bibliothèque" })).toBeEnabled();
});
it("shows how to browse versions and opens the selected image", async () => {
  const start = original();
  mock.request.mockResolvedValue({ ...start, versions: [
    { id: "first", status: "ready", proposal, url: "/first.png", library_photo_id: null, error_message: null, created_at: "" },
    { id: "second", status: "ready", proposal, url: "/second.png", library_photo_id: null, error_message: null, created_at: "" },
  ] });
  mount();
  await screen.findByText("Décris ton fond.");
  const gallery = screen.getByRole("region", { name: "Visuels et versions" });
  expect(within(gallery).getByText(/Les nouvelles images suivent les précédentes/)).toBeInTheDocument();
  expect(within(gallery).getByText("Image 1")).toBeInTheDocument();
  fireEvent.click(within(gallery).getAllByRole("option")[0]);
  expect(within(gallery).getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
  expect(within(gallery).getByRole("img", { name: "Image 1 créée dans cette discussion" })).toHaveAttribute("src", "/first.png");
});
it("uses the selected generated image when the user answers in the chat", async () => {
  const start = original();
  const version = { id: "generated", status: "ready", proposal, url: "/generated.png", library_photo_id: null, error_message: null, created_at: "" };
  const state = { ...start, versions: [version], session: { ...start.session, references: [] as Array<{
    id: string; photo_id: string | null; version_id: string; name: string; role: string; url: string;
  }> } };
  mock.request.mockResolvedValue(state);
  mount();
  await screen.findByText("Décris ton fond.");
  fireEvent.change(screen.getByRole("textbox", { name: "Ta demande" }), { target: { value: "Intègre mes luminaires dans cette image" } });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await waitFor(() => expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({
    action: "message", viewed_version_id: "generated", message: "Intègre mes luminaires dans cette image",
  })));
});
it("invites the user to continue an AI-generated poster in the chat", async () => {
  const design = {
    title: "Marché de Noël", body: "Céramiques artisanales", footer: "12 décembre · Lyon",
    format: "portrait" as const, background: "#ffffff", foreground: "#242124",
    accent: "#863f67", font: "sans-serif", align: "left" as const,
    layout: "image_full" as const,
  };
  mock.request.mockResolvedValue({ ...original(), versions: [{
    id: "poster-ready", status: "ready", proposal: { ...proposal,
      operation: "create", composition: design }, url: "/poster-background.png",
    library_photo_id: null, error_message: null, created_at: "",
  }] });
  mount();
  await screen.findByText("Décris ton fond.");
  expect(await screen.findByText("Voilà l’image. Qu’est-ce que tu veux faire maintenant ? Réponds-moi directement ici.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "finaliser l’affiche avec ses textes" })).not.toBeInTheDocument();
});

it("a response preserves new text typed while the previous request was in flight", async () => {
  const start = original();
  let finish: (v: StudioState) => void = () => {};
  mock.request.mockImplementation((body) =>
    body.action === "read"
      ? Promise.resolve(start)
      : new Promise((r) => {
          finish = r;
        }),
  );
  mount();
  await screen.findByText("Décris ton fond.");
  const input = screen.getByRole("textbox", { name: "Ta demande" });
  fireEvent.change(input, { target: { value: "Fond crème" } });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await waitFor(() =>
    expect(mock.request.mock.calls.some(([b]) => b.action === "message")).toBe(
      true,
    ),
  );
  fireEvent.change(input, { target: { value: "Et une lumière du matin" } });
  await act(async () =>
    finish({ ...start, session: { ...start.session, revision: 1, proposal } }),
  );
  expect(input).toHaveValue("Et une lumière du matin");
});

it("a question starts a source-free session and prepares without generating", async () => {
  const start = original();
  start.session.source_photo_id = null;
  start.session.source_url = null;
  start.session.references = [];
  mock.request.mockImplementation((body) =>
    Promise.resolve(
      body.action === "message"
        ? {
            ...start,
            session: {
              ...start.session,
              messages: [
                {
                  role: "assistant",
                  text: "Une illustration pour ton atelier.",
                },
              ],
              revision: 1,
              proposal: {
                ...proposal,
                operation: "create",
                image_prompt: "Illustration",
              },
            },
          }
        : start,
    ),
  );
  mount("/photos/studio");
  await screen.findByRole("textbox", { name: "Ta demande" });
  fireEvent.change(screen.getByRole("textbox", { name: "Ta demande" }), {
    target: { value: "Quel visuel pour mon atelier ?" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await screen.findByText("Une illustration pour ton atelier.");
  const actions = mock.request.mock.calls.map(([b]) => b);
  expect(actions.find((b) => b.action === "create")).not.toHaveProperty(
    "photo_id",
  );
  expect(actions.filter((b) => b.action === "message")).toHaveLength(1);
  expect(actions.some((b) => b.action === "generate")).toBe(false);
});
it("generative Premium gating is visible before confirmation", async () => {
  const start = original();
  mock.request.mockResolvedValue({
    ...start,
    generative_allowed: false,
    session: {
      ...start.session,
      proposal: { ...proposal, operation: "create" },
    },
  });
  mount();
  await screen.findByText(/La création de scènes et l’intégration de références sont incluses dans Premium/);
  expect(
    screen.getByRole("button", { name: /Générer cette image/ }),
  ).toBeDisabled();
});
it("editing an older selected version sends that parent, not the latest", async () => {
  const start = original();
  const v = (id: string) => ({
    id,
    status: "ready",
    proposal,
    url: `/${id}.jpg`,
    library_photo_id: null,
    error_message: null,
    created_at: "",
  });
  mock.request.mockResolvedValue({ ...start, versions: [v("v1"), v("v2")] });
  mount();
  await screen.findAllByRole("option");
  fireEvent.click(screen.getAllByRole("option")[0]);
  fireEvent.change(screen.getByRole("textbox", { name: "Ta demande" }), {
    target: { value: "Garde la scène, enlève la plante" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await waitFor(() =>
    expect(
      mock.request.mock.calls.find(([b]) => b.action === "message")?.[0]
        .viewed_version_id,
    ).toBe("v1"),
  );
});

it("the first mobile question keeps the conversation open after creating its session", async () => {
  window.innerWidth = 390;
  const start = original();
  start.session.source_photo_id = null;
  start.session.source_url = null;
  start.session.references = [];
  mock.request.mockImplementation((body) =>
    Promise.resolve(
      body.action === "message"
        ? {
            ...start,
            session: {
              ...start.session,
              messages: [
                {
                  role: "assistant",
                  text: "Une direction graphique pour ton atelier.",
                },
              ],
              revision: 1,
            },
          }
        : start,
    ),
  );
  mount("/photos/studio");
  await screen.findByRole("textbox", { name: "Ta demande" });
  await screen.findByRole("region", { name: "Conversation" });
  fireEvent.change(screen.getByRole("textbox", { name: "Ta demande" }), {
    target: { value: "Quel visuel pour mon atelier ?" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  expect(await screen.findByText("Une direction graphique pour ton atelier.")).toBeVisible();
  expect(screen.getByRole("region", { name: "Conversation" })).toBeVisible();
  expect(mock.request.mock.calls.some(([b]) => b.action === "generate")).toBe(
    false,
  );
});

it("a persisted reply recovered after a lost acknowledgement clears only its own draft", async () => {
  const start = original();
  let received: string | null = null;
  mock.request.mockImplementation((body) => {
    if (body.action === "message") {
      received = body.request_id;
      return Promise.reject(new Error("Réponse perdue"));
    }
    return Promise.resolve(
      received
        ? {
            ...start,
            session: {
              ...start.session,
              revision: 1,
              proposal,
              messages: [
                ...start.session.messages,
                { role: "user", id: received, text: "Fond crème" },
                { role: "assistant", text: "Proposition retrouvée" },
              ],
            },
          }
        : start,
    );
  });
  mount();
  await screen.findByText("Décris ton fond.");
  fireEvent.change(screen.getByRole("textbox", { name: "Ta demande" }), {
    target: { value: "Fond crème" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await screen.findByText("Proposition retrouvée");
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Ta demande" })).toHaveValue(""),
  );
  expect(screen.queryByRole("button", { name: "Envoyer" })).toBeNull();
  expect(screen.getByRole("button", { name: /Générer cette image/ })).toBeEnabled();
  expect(
    mock.request.mock.calls.filter(([b]) => b.action === "message"),
  ).toHaveLength(1);
});

it("annonce le coût complet d’une série et permet un pilote avant toute génération", async () => {
 const state=original();state.session.proposal={...proposal,operation:'create',cost:3,shots:[{id:'two',summary:'Un détail',image_prompt:'Detail',format:'square'},{id:'three',summary:'En situation',image_prompt:'Scene',format:'portrait'}]};
 mock.request.mockResolvedValue(state);mount();
 expect(await screen.findByText('Un détail')).toBeInTheDocument();
 const pilot=await screen.findByRole('button',{name:/D’abord une image pilote/});fireEvent.click(pilot);
 await waitFor(()=>expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({action:'pilot',proposal_id:proposal.id,revision:state.session.revision})));
 expect(mock.request.mock.calls.some(([p])=>p.action==='generate')).toBe(false);
});
it("une série partielle conserve un accès à chaque échec sans relancer les images réussies",async()=>{
 const state=original();state.versions=['failed-1','failed-2'].map((id,index)=>({id,status:'failed',created_at:'',url:null,library_photo_id:null,error_message:'Échec de cet essai',proposal:{...proposal,series_size:3,series_index:index}}));
 mock.request.mockResolvedValue(state);mount();
 const retries=await screen.findAllByRole('button',{name:'Réessayer cette image seulement'});expect(retries).toHaveLength(2);fireEvent.click(retries[1]);
 await waitFor(()=>expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({action:'retry',version_id:'failed-2'})));
 expect(mock.request.mock.calls.some(([p])=>p.action==='generate')).toBe(false);
});

it("« Réessayer cette image seulement » relance directement la même demande (12/11/2026)",async()=>{
 const failed=original();failed.versions=[{id:'failed-1',status:'failed',created_at:'',url:null,library_photo_id:null,error_message:'La création a échoué. Aucune image décomptée.',proposal} as any];
 const prepared=original();prepared.session={...prepared.session,revision:1,proposal:{...proposal,id:'retry-proposal',cost:1}};prepared.versions=failed.versions;
 mock.request.mockImplementation(async(p:any)=>p.action==='retry'?prepared:failed);mount();
 fireEvent.click(await screen.findByRole('button',{name:'Réessayer cette image seulement'}));
 await waitFor(()=>expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({action:'generate',proposal_id:'retry-proposal'})));
 const actions=mock.request.mock.calls.map(([p])=>p.action).filter((a)=>a==='retry'||a==='generate');
 expect(actions).toEqual(['retry','generate']);
});
it("une image déjà relancée n'offre plus « Réessayer » (pas de 2e création décomptée)",async()=>{
 const state=original();state.versions=[
  {id:'failed-1',status:'failed',created_at:'',url:null,library_photo_id:null,error_message:'Échec A',proposal},
  {id:'failed-2',status:'failed',created_at:'',url:null,library_photo_id:null,error_message:'Échec B',proposal:{...proposal,id:'p2',retry_of:'failed-1'}},
  {id:'failed-3',status:'failed',created_at:'',url:null,library_photo_id:null,error_message:'Échec C',proposal},
  {id:'ready-1',status:'ready',created_at:'',url:'https://x/y.png',library_photo_id:null,error_message:null,proposal:{...proposal,id:'p4',retry_of:'failed-3'}},
 ] as any;
 mock.request.mockResolvedValue(state);mount();
 const retries=await screen.findAllByRole('button',{name:'Réessayer cette image seulement'});
 expect(retries).toHaveLength(1);fireEvent.click(retries[0]);
 await waitFor(()=>expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({action:'retry',version_id:'failed-2'})));
});
it("« Réessayer » s'arrête à la confirmation quand le solde ne suffit pas",async()=>{
 const failed=original();failed.versions=[{id:'failed-1',status:'failed',created_at:'',url:null,library_photo_id:null,error_message:'Échec',proposal} as any];
 const prepared=original();prepared.session={...prepared.session,revision:1,proposal:{...proposal,id:'retry-proposal',cost:1}};prepared.versions=failed.versions;prepared.quota={...prepared.quota,available_total:0};
 mock.request.mockImplementation(async(p:any)=>p.action==='retry'?prepared:failed);mount();
 fireEvent.click(await screen.findByRole('button',{name:'Réessayer cette image seulement'}));
 await waitFor(()=>expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({action:'retry',version_id:'failed-1'})));
 await new Promise((r)=>setTimeout(r,50));
 expect(mock.request.mock.calls.some(([p])=>p.action==='generate')).toBe(false);
});

it("le bouton proposé par le chat attache réellement la mémoire avant une création",async()=>{
 const state=original();state.memory=[{id:'casting',kind:'casting',name:'Anna',note:'Fictive',revision:0,references:[]}];state.session.messages=[{role:'assistant',text:'Choisis la référence',suggested_memory_ids:['casting']}];mock.request.mockResolvedValue(state);mount();fireEvent.click(await screen.findByRole('button',{name:'Utiliser ce mannequin · Anna'}));await waitFor(()=>expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({action:'memory_apply',memory_id:'casting'})));expect(mock.request.mock.calls.some(([p])=>p.action==='generate')).toBe(false);
});
it("shows stable identity choices and the references actually used before generating", async () => {
 const start=original();
 start.session.proposal={...proposal,operation:"create",viewed_reference_id:null,person_reference:{mode:"scene",name:"Nora fictive",stable_traits:"42 ans, bague à gauche",variable_details:"Veste rouge dans la bibliothèque",views:[]},reference_snapshot:[{id:"nora-ref",photo_id:null,role:"casting",name:"Nora",url:""}]};
 mock.request.mockResolvedValue(start);mount();
 expect(await screen.findByText("42 ans, bague à gauche",{exact:false})).toBeInTheDocument();
 expect(screen.getByText("1 référence indiquée ci-dessus")).toBeInTheDocument();
 expect(screen.queryByText("Création sans photo de départ")).not.toBeInTheDocument();
 expect(mock.request).not.toHaveBeenCalledWith(expect.objectContaining({action:"generate"}));
});

it("confirms a scene separately and keeps the planning product when correcting the draft", async () => {
  const state = original();
  state.quota.plan = "premium";
  state.generative_allowed = true;
  const product = { id: "product", photo_id: "p", name: "Assiette originale", role: "product" as const, url: "/plate.jpg" };
  state.session.references = [product];
  state.session.proposal = { ...proposal, operation: "create", summary: "Une table vue de haut avec une place pour l'assiette.",
    scene_workflow: { phase: "scene", camera_match: "Vue à 75° compatible avec l'assiette" },
    provider: "higgsfield", model: "higgsfield-ai/soul/v2/standard", planning_references: [product], reference_snapshot: [] };
  mock.request.mockResolvedValue(state);
  mount();
  await screen.findByRole("heading", { name: "La scène à valider" });
  expect(screen.getByText(/Références observées pour préparer la scène/)).toBeInTheDocument();
  expect(screen.queryByText(/créée avec Soul/)).not.toBeInTheDocument();
  expect(screen.getByText(/Chaque génération est décomptée séparément/)).toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText(/Une idée, une question|Réponds pour ajuster/), { target: { value: "Garde la vue de haut, réduis les ombres" } });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await waitFor(() => expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({ action: "message", reference_ids: ["product"] })));
  expect(mock.request.mock.calls.some(([body]) => body.action === "generate")).toBe(false);
});

it("selecting a second discussion image preserves the first attachment", async () => {
  const state = original();
  state.session.references = [
    { id: "product", photo_id: "p", name: "Produit original", role: "product", url: "/plate.jpg" },
    { id: "scene", photo_id: "s", name: "Décor fourni", role: "composition", url: "/scene.jpg" },
  ];
  mock.request.mockResolvedValue(state);
  mount();
  await screen.findByText("Décris ton fond.");
  fireEvent.click(screen.getByText(/Images apportées dans la discussion/));
  const buttons = screen.getAllByRole("button", { name: "Produit original" });
  fireEvent.click(buttons.at(-1)!);
  await waitFor(() => expect(screen.getByLabelText("Rôle de l’image 1")).toBeInTheDocument());
  fireEvent.click(screen.getAllByRole("button", { name: "Décor fourni" }).at(-1)!);
  await waitFor(() => expect(screen.getByLabelText("Rôle de l’image 2")).toBeInTheDocument());
  fireEvent.change(screen.getByPlaceholderText(/Une idée, une question|Réponds pour ajuster/), { target: { value: "Insère mon produit dans mon décor" } });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await waitFor(() => expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({ action: "message", reference_ids: ["product", "scene"] })));
});


it("a reloaded scene guides integration through a reply in the chat", async () => {
  const state = original();
  state.quota.plan = "premium"; state.generative_allowed = true;
  state.session.revision = 7;
  state.versions = [{ id: "scene", status: "ready", url: "/scene.jpg", created_at: "", library_photo_id: null, error_message: null,
    proposal: { ...proposal, operation: "create", scene_workflow: { phase: "scene", camera_match: "Face" } } }];
  mock.request.mockResolvedValue(state);
  mount();
  expect(await screen.findByText(/Voilà la scène\. Qu’est-ce que tu veux faire maintenant/)).toBeInTheDocument();
  expect(mock.request.mock.calls.some(([body]) => ["integrate", "generate"].includes(body.action))).toBe(false);
  expect(screen.queryByRole("button", { name: /intégrer mes références/ })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "Ta demande" }), { target: { value: "Intègre maintenant mon portrait dans cette scène" } });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await waitFor(() => expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({
    action: "message", viewed_version_id: "scene", message: "Intègre maintenant mon portrait dans cette scène", revision: 7,
  })));
  expect(mock.request.mock.calls.filter(([body]) => body.action === "integrate")).toHaveLength(0);
});
it("persists a visible photo role, reordered selection and fresh-request clearing through the server", async () => {
  let state = original();
  state.session.references = [
    { id: "plate", photo_id: null, role: "auto", name: "Assiette", url: "/plate.jpg" },
    { id: "person", photo_id: null, role: "person", role_source: "conversation", name: "Portrait", url: "/portrait.jpg" },
  ];
  state.session.active_reference_ids = ["plate", "person"];
  mock.request.mockImplementation(async body => {
    if (body.action === "reference") state = { ...state, session: { ...state.session, revision: state.session.revision + 1, references: state.session.references!.map(ref => ref.id === body.reference_id ? { ...ref, role: body.reference_role, role_source: body.role_source } : ref) } };
    if (body.action === "selection") state = { ...state, session: { ...state.session, revision: state.session.revision + 1, active_reference_ids: body.reference_ids, proposal: null } };
    return structuredClone(state);
  });
  const mounted = mount();
  // Les photos jointes sont repliées en pastille à l'ouverture (27/11/2026).
  fireEvent.click(await screen.findByRole("button", { name: /2 photos jointes/ }));
  fireEvent.change(await screen.findByLabelText("Rôle de l’image 1"), { target: { value: "product" } });
  await waitFor(() => expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({action:"reference",reference_id:"plate",reference_role:"product",role_source:"user"})));
  await waitFor(() => expect(screen.getByLabelText("Rôle de l’image 1")).toHaveValue("product"));
  expect(screen.getByText("Compris dans la conversation")).toBeInTheDocument();
  // Les réglages d'une photo s'ouvrent en cliquant sa vignette.
  fireEvent.click(screen.getByRole("button", {name:/Régler l’image 2/}));
  fireEvent.click(screen.getByRole("button", {name:"Déplacer l’image 2 avant"}));
  await waitFor(() => expect(screen.getByLabelText("Rôle de l’image 1")).toHaveValue("person"));
  mounted.unmount();mount();
  fireEvent.click(await screen.findByRole("button", { name: /2 photos jointes/ }));
  await waitFor(() => expect(screen.getByLabelText("Rôle de l’image 1")).toHaveValue("person"));
  fireEvent.click(screen.getByRole("button", {name:"Retirer Assiette de cette demande"}));
  await waitFor(() => expect(screen.queryByLabelText("Rôle de l’image 2")).not.toBeInTheDocument());
  await userEvent.click(screen.getByRole("button", {name:/Plus d’outils/}));
  await userEvent.click(await screen.findByRole("menuitem", {name:"Nouvelle demande sans ces références"}));
  await waitFor(() => expect(screen.queryByLabelText("Rôle de l’image 1")).not.toBeInTheDocument());
  expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({action:"selection",reference_ids:[],new_request:true}));
});
it("blocks an old proposal while an unsent correction exists and renders actual advice",async()=>{
 const state=original();state.session.proposal=proposal;
 state.session.messages.push({role:'assistant',text:'La lumière douce rend le motif lisible.',suggestions:['Place la source de lumière sur le côté.']});
 mock.request.mockResolvedValue(state);mount();
 await screen.findByText('La lumière douce rend le motif lisible.');
 expect(screen.getByText('Place la source de lumière sur le côté.')).toBeInTheDocument();
 const confirm=screen.getByRole('button',{name:/Générer cette image/});
 expect(confirm).toBeEnabled();
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'Je préfère un autre décor'}});
 expect(screen.queryByRole('button',{name:/Générer cette image/})).toBeNull();
 expect(screen.getByRole('button',{name:'Envoyer'})).toBeEnabled();
 fireEvent.click(screen.getByRole('button',{name:'Revenir à cette proposition'}));expect(screen.getByRole('button',{name:/Générer cette image/})).toBeEnabled();
 expect(mock.request.mock.calls.some(([body])=>body.action==='confirm')).toBe(false);
});
it("scrolls to the new advice instead of the preserved proposal",async()=>{
 const box=vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
  return {top:this.classList.contains('studio-chat-confirmation')?1000:this.classList.contains('studio-message')?200:0,bottom:0,left:0,right:0,width:0,height:0,x:0,y:0,toJSON(){return {};}};
 });
 try{
  const state=original();state.session.proposal=proposal;
  state.session.messages.push({role:'assistant',operation:'advise',text:'Tiens ton assiette pour mieux montrer le motif.'});
  mock.request.mockResolvedValue(state);const view=mount();
  await screen.findByText('Tiens ton assiette pour mieux montrer le motif.');
  await waitFor(()=>expect(view.container.querySelector('.studio-messages')?.scrollTop).toBe(188));
 }finally{box.mockRestore();}
});

it("shows verified Soul examples and prepares a preset correction without generating or losing originals", async () => {
  const state = original(); state.quota.plan = "premium"; state.generative_allowed = true;
  const product = { id: "product", photo_id: "p", name: "Assiette", role: "product" as const, url: "/plate.jpg" };
  state.session.references = [product];
  const style = { id: "verified-style", name: "General", description: "Soft balanced light", description_fr: "Lumière douce et couleurs fidèles", preview_url: "https://cdn.higgsfield.ai/example.webp" };
  state.session.proposal = { ...proposal, operation: "create", scene_workflow: { phase: "scene", camera_match: "De face" }, planning_references: [product], soul_style_options: [style] };
  mock.request.mockResolvedValue(state); mount();
  await screen.findByLabelText("Style de rendu proposé");
  expect(screen.getByText("Sans style imposé, direction propre à cette photo")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Voir les autres rendus"));
  expect(screen.getByText("Lumière douce et couleurs fidèles")).toBeInTheDocument();
  expect(screen.getByAltText("Exemple du style General")).toHaveAttribute("src", style.preview_url);
  fireEvent.click(screen.getByRole("button", { name: /General/ }));
  expect((screen.getByPlaceholderText(/Une idée, une question|Réponds pour ajuster/) as HTMLTextAreaElement).value).toContain("General");
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await waitFor(() => expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({ action: "message", reference_ids: ["product"], message: expect.stringContaining("General") })));
  expect(mock.request.mock.calls.some(([body]) => body.action === "generate")).toBe(false);
});


it("shows carousel return in the photo tab and keeps it after reload", async () => {
  localStorage.setItem("carousel-studio:ticket", JSON.stringify({ id: "ticket", userId: mock.user, workspaceId: mock.space,
    ideaId: "idea", documentId: "document", slideId: "slide", slideNumber: 2, sessionId: "session", fingerprint: "fingerprint", createdAt: Date.now() }));
  mock.request.mockResolvedValue({ ...original(), versions: [{ id: "version", status: "ready", url: "/image.jpg", library_photo_id: "photo", proposal, created_at: "", error_message: null }] });
  const mounted = mount("/photos/studio?session=session&carousel_return=ticket");
  expect(await screen.findByText("Image pour la slide 2. Ton carrousel est enregistré.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Retour au carrousel sans remplacer l’image" })).toBeVisible();
  expect(await screen.findByRole("button", { name: "Utiliser dans cette slide" })).toBeVisible();
  mounted.unmount();
  mount("/photos/studio?session=session&carousel_return=ticket");
  expect(await screen.findByRole("button", { name: "Retour au carrousel sans remplacer l’image" })).toBeVisible();
});

it("does not offer a carousel replacement from another workspace or Studio session", async () => {
  localStorage.setItem("carousel-studio:ticket", JSON.stringify({ id: "ticket", userId: mock.user, workspaceId: "another-space",
    ideaId: "idea", slideId: "slide", sessionId: "session", createdAt: Date.now() }));
  mock.request.mockResolvedValue(original());
  mount("/photos/studio?session=session&carousel_return=ticket");
  expect(await screen.findByText(/Le lien de retour n’est pas disponible/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Utiliser dans cette slide" })).not.toBeInTheDocument();
});
it("re-joining an already attached decor updates the server selection and keeps the photos added since", async () => {
  let state = original();
  state.session.references = [
    { id: "decor-ref", photo_id: null, version_id: "decor", role: "scene", name: "Décor", url: "/decor.jpg" },
    { id: "mannequin", photo_id: null, version_id: "sheet", role: "casting", name: "Mannequin", url: "/mannequin.jpg" },
    { id: "product", photo_id: "p", role: "product", name: "Bougie", url: "/product.jpg" },
  ];
  state.session.active_reference_ids = ["mannequin", "product"];
  state.versions = [{ id: "decor", status: "ready", url: "/decor.jpg", created_at: "", library_photo_id: null, error_message: null,
    proposal: { ...proposal, operation: "create", scene_workflow: { phase: "scene", camera_match: "Face" }, planning_references: [] } }];
  mock.request.mockImplementation(async body => {
    if (body.action === "selection") state = { ...state, session: { ...state.session, revision: state.session.revision + 1, active_reference_ids: body.reference_ids, conversation_branch_id: body.viewed_version_id, proposal: null } };
    return structuredClone(state);
  });
  mount();
  await waitFor(() => expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({ action: "selection", viewed_version_id: "decor" })));
  const call = mock.request.mock.calls.map(([body]) => body).find(body => body.action === "selection");
  expect([...call.reference_ids].sort()).toEqual(["decor-ref", "mannequin", "product"]);
});
it("choosing again a library photo already in the discussion selects it on the server", async () => {
  let state = original();
  state.session.references = [{ id: "ref-product", photo_id: "product-one", name: "Bol face", role: "product", url: "/bol.png" }];
  state.session.active_reference_ids = [];
  mock.request.mockImplementation(async (body) => {
    if (body.action === "reference") {
      state = { ...state, session: { ...state.session, revision: state.session.revision + 1,
        references: [...state.session.references!, { id: body.photo_id, photo_id: body.photo_id, name: "Atelier", role: body.reference_role, url: "/atelier.png" }],
        active_reference_ids: [...state.session.active_reference_ids!, body.photo_id] } };
    }
    if (body.action === "selection") state = { ...state, session: { ...state.session, revision: state.session.revision + 1, active_reference_ids: body.reference_ids } };
    return structuredClone(state);
  });
  mount();
  await screen.findByText("Décris ton fond.");
  fireEvent.click(screen.getByRole("button", { name: "Depuis ma bibliothèque" }));
  fireEvent.click(screen.getByRole("button", { name: "Utiliser deux photos" }));
  await waitFor(() => expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({ action: "selection" })));
  const selection = mock.request.mock.calls.map(([body]) => body).find((body) => body.action === "selection");
  expect([...selection.reference_ids].sort()).toEqual(["ambience-two", "ref-product"]);
});
it("auto-joining a fresh scene updates the selection from the new revision, without a conflict", async () => {
  let state = original();
  state.session.revision = 3;
  state.session.references = [{ id: "product", photo_id: "p", role: "product", name: "Bague", url: "/bague.jpg" }];
  state.session.active_reference_ids = ["product"];
  state.versions = [{ id: "decor", status: "ready", url: "/decor.jpg", created_at: "", library_photo_id: null, error_message: null,
    proposal: { ...proposal, operation: "create", scene_workflow: { phase: "scene", camera_match: "Face" }, planning_references: [] } }];
  mock.request.mockImplementation(async body => {
    if (body.action === "reference") {
      if (body.revision !== state.session.revision) throw new Error("studio_conflict");
      state = { ...state, session: { ...state.session, revision: state.session.revision + 1,
        references: [...state.session.references!, { id: "decor-ref", photo_id: null, version_id: "decor", role: "scene", name: "Décor", url: "/decor.jpg" }],
        active_reference_ids: [...state.session.active_reference_ids!, "decor-ref"] } };
    }
    if (body.action === "selection") {
      if (body.revision !== state.session.revision) throw new Error("studio_conflict");
      state = { ...state, session: { ...state.session, revision: state.session.revision + 1, active_reference_ids: body.reference_ids, conversation_branch_id: body.viewed_version_id } };
    }
    return structuredClone(state);
  });
  mount();
  await waitFor(() => expect(mock.request).toHaveBeenCalledWith(expect.objectContaining({ action: "selection", viewed_version_id: "decor" })));
  const selection = mock.request.mock.calls.map(([body]) => body).find(body => body.action === "selection");
  expect(selection.revision).toBe(4);
  expect([...selection.reference_ids].sort()).toEqual(["decor-ref", "product"]);
});
