import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* Écran « Monter la vidéo » d'un reel (fiche 16 de docs/robustesse/gros-fichiers.md,
   lot T, 15/10/2026). Filet posé AVANT le découpage de ReelMontage.tsx : il
   complète reel-montage-publication.test.tsx (cycle de vie du MP4) avec ce qui
   n'était jamais testé sur le composant : voix manquante, phrase enregistrée sans
   clip, plan envoyé au moteur selon le mode, texte à revérifier, dépôt de vidéo,
   fenêtre de lecture, plans du Studio, boîte de dialogue Studio, phases,
   recherche manuelle et forme du projet sauvegardé. */

const m = vi.hoisted(() => ({
  submit: vi.fn(), poll: vi.fn(), archive: vi.fn(), suggest: vi.fn(), search: vi.fn(), readStudio: vi.fn(),
  list: vi.fn(), duration: vi.fn(), upload: vi.fn(), uploadPhoto: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  charter: null as Record<string, string> | null,
  panelProps: [] as Record<string, unknown>[],
  studioJob: { id: "studio-job", video_url: "https://clips.test/studio.mp4", duration: 5, source_name: "Atelier" },
  voices: [] as ({ url: string; duration: number } | null)[],
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "test-user" } }) }));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("@/hooks/use-branding", () => ({ useBrandCharter: () => ({ data: m.charter }) }));
vi.mock("@/lib/stock-videos", () => ({ suggestStockKeywords: m.suggest, searchStockVideos: m.search }));
vi.mock("@/lib/reel-user-videos", () => ({ listReelVideos: m.list, loadVideoDuration: m.duration, uploadReelVideo: m.upload, uploadReelStartPhoto: m.uploadPhoto }));
vi.mock("@/lib/reel-render", async () => ({ ...await vi.importActual("@/lib/reel-plan"), submitReelRender: m.submit, pollReelRender: m.poll, archiveReelMp4: m.archive }));
vi.mock("@/features/studio-video/api", () => ({ readStudioVideo: m.readStudio }));
vi.mock("@/features/studio-video/StudioVideoPanel", () => ({
  StudioVideoPanel: (props: { onPickClip?: (job: typeof m.studioJob) => void }) => {
    m.panelProps.push(props);
    return <button onClick={() => props.onPickClip?.(m.studioJob)}>Tester le clip Studio</button>;
  },
}));
vi.mock("@/components/creer/ReelVoiceRecorder", () => ({
  default: ({ onVoicesChange, onRecordingChange, index }: { onVoicesChange: (v: typeof m.voices) => void; onRecordingChange?: (i: number | null) => void; index?: number }) => (
    <>
      <button onClick={() => onVoicesChange(m.voices)}>Poser les voix de test</button>
      <button onClick={() => onRecordingChange?.(index ?? 0)}>Démarrer la prise de test</button>
      <button onClick={() => onRecordingChange?.(null)}>Arrêter la prise de test</button>
    </>
  ),
}));

import ReelMontage, { type ReelMontageProject } from "@/components/creer/ReelMontage";
import { buildRenderPlan } from "@/lib/reel-plan";

const SECTIONS = [
  { section: "hook", texte_parle: "Phrase un", texte_overlay: "Un", timing: "0-3 sec" },
  { section: "body", texte_parle: "Phrase deux", texte_overlay: "Deux", timing: "3-6 sec" },
];
const TEXTS = SECTIONS.map(s => s.texte_parle);
const stock = (n: number, extra: Record<string, unknown> = {}) => ({ id: `stock-${n}`, url: `https://clips.test/stock-${n}.mp4`, thumbnail: null, duration: 5, source: "stock" as const, label: `Fond ${n}`, seek: 0, ...extra });
const mine = (n: number, duration = 5) => ({ id: `mine-${n}`, url: `https://clips.test/mine-${n}.mp4`, thumbnail: null, duration, source: "mine" as const, label: `Prise ${n}`, seek: 0 });
const voice = (n: number, duration = 2) => ({ url: `https://voix.test/${n}.webm`, duration });
const project = (p: Partial<ReelMontageProject>): ReelMontageProject => ({
  version: 1, sectionTexts: TEXTS, montageMode: "cache", voiceMode: "recorded",
  clips: [null, null], cutaways: [null, null], voiceClips: [null, null], ...p,
});
/* 27/11/2026 : le bouton du bas fabrique et télécharge la vidéo (« Télécharger ma vidéo »), dans tous les modes ;
   voir le reel entier se fait sur la vidéo (« Lire toute la vidéo »), sans rien fabriquer. */
const assemble = () => fireEvent.click(screen.getByTestId("montage-bar-make"));
const assembleSilent = async () => { assemble(); };
const playAll = () => fireEvent.click(screen.getByRole("button", { name: "Lire toute la vidéo" }));
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  vi.clearAllMocks();
  m.charter = null; m.panelProps.length = 0; m.voices = [];
  m.studioJob = { id: "studio-job", video_url: "https://clips.test/studio.mp4", duration: 5, source_name: "Atelier" };
  m.submit.mockResolvedValue("render-project");
  m.poll.mockResolvedValue("https://renderer.test/temp.mp4");
  m.archive.mockResolvedValue("https://stockage.test/reel.mp4");
  m.suggest.mockResolvedValue({ keywords: [], primary: "" });
  m.search.mockResolvedValue([]);
  m.readStudio.mockResolvedValue({ job: { status: "ready", video_url: "https://clips.test/fresh.mp4" } });
  m.list.mockResolvedValue([]);
  m.duration.mockResolvedValue(5);
  m.uploadPhoto.mockResolvedValue("https://stockage.test/photo-depart.jpg");
});
afterEach(() => { window.history.replaceState(null, "", "/"); sessionStorage.clear(); vi.restoreAllMocks(); });

describe("ReelMontage — voix enregistrée manquante", () => {
  it("une phrase avec clip sans prise → refus au singulier, aucun rendu", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ clips: [stock(1), stock(2)], voiceClips: [voice(1), null] })} />);
    await settle();
    assemble();
    expect(m.toast.error).toHaveBeenCalledWith("Enregistre la voix de cette phrase, ou choisis « Sans voix » pour monter une vidéo muette.");
    expect(m.submit).not.toHaveBeenCalled();
  });

  it("deux phrases sans prise → message au pluriel avec le nombre", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ clips: [stock(1), stock(2)] })} />);
    await settle();
    assemble();
    expect(m.toast.error).toHaveBeenCalledWith("Enregistre les 2 phrases sans voix, ou choisis « Sans voix » pour monter une vidéo muette.");
    expect(m.submit).not.toHaveBeenCalled();
  });
});

describe("ReelMontage — phrase enregistrée sans clip", () => {
  it("« Annuler » → aucun rendu ; « OK » → rendu lancé sans cette phrase", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<ReelMontage sections={SECTIONS} initialProject={project({ clips: [stock(1), null], voiceClips: [voice(1), voice(2)] })} />);
    await settle();
    assemble();
    expect(confirm).toHaveBeenLastCalledWith("La phrase 2 est enregistrée mais n'a aucun clip : elle ne sera PAS dans la vidéo, ta voix non plus. Fabriquer la vidéo quand même ?");
    expect(m.submit).not.toHaveBeenCalled();
    assemble();
    await waitFor(() => expect(m.submit).toHaveBeenCalledOnce());
  });

  it("plusieurs phrases → message au pluriel", async () => {
    const sections = [...SECTIONS, { section: "cta", texte_parle: "Phrase trois", texte_overlay: "Trois", timing: "6-9 sec" }];
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<ReelMontage sections={sections} initialProject={project({
      sectionTexts: sections.map(s => s.texte_parle), clips: [stock(1), null, null], cutaways: [null, null, null], voiceClips: [voice(1), voice(2), voice(3)],
    })} />);
    await settle();
    assemble();
    expect(confirm).toHaveBeenCalledWith("Les phrases 2, 3 sont enregistrées mais n'ont aucun clip : elles ne seront PAS dans la vidéo, ta voix non plus. Fabriquer la vidéo quand même ?");
  });
});

describe("ReelMontage — plan envoyé au moteur", () => {
  it("« Je me filme » : durées des prises, sous-titres à la charte", async () => {
    m.charter = { font_title: "Lora", color_accent: "#FB3D80" };
    render(<ReelMontage sections={SECTIONS} initialProject={project({ montageMode: "filme", clips: [mine(1, 4), mine(2, 7)] })} />);
    await settle();
    assemble();
    await waitFor(() => expect(m.submit).toHaveBeenCalledOnce());
    const expected = buildRenderPlan(SECTIONS, [{ url: mine(1).url, seek: 0 }, { url: mine(2).url, seek: 0 }], {
      mode: "filme", voice_mode: "tts", clipDurations: [4, 7], brollBySection: [null, null],
    });
    expect(m.submit.mock.calls[0][0]).toEqual({ ...expected, subtitle_settings: { "font-family": "Lora", "word-color": "#FB3D80" } });
  });

  it("« Je ne me montre pas » + ma voix : URL et durées des prises", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ clips: [stock(1), stock(2)], voiceClips: [voice(1, 2.5), voice(2, 4)] })} />);
    await settle();
    assemble();
    await waitFor(() => expect(m.submit).toHaveBeenCalledOnce());
    const expected = buildRenderPlan(SECTIONS, [{ url: stock(1).url, seek: 0 }, { url: stock(2).url, seek: 0 }], {
      mode: "cache", voice_mode: "recorded", voiceAudioUrls: [voice(1).url, voice(2).url], voiceDurations: [2.5, 4], brollBySection: [null, null],
    });
    expect(m.submit.mock.calls[0][0]).toEqual({ ...expected, subtitle_settings: {} });
  });

  it("« Je ne me montre pas » + sans voix", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "silent", clips: [stock(1), stock(2)] })} />);
    await settle();
    await assembleSilent();
    await waitFor(() => expect(m.submit).toHaveBeenCalledOnce());
    const expected = buildRenderPlan(SECTIONS, [{ url: stock(1).url, seek: 0 }, { url: stock(2).url, seek: 0 }], {
      mode: "cache", voice_mode: "silent", voiceAudioUrls: [null, null], voiceDurations: [null, null], brollBySection: [null, null],
    });
    expect(m.submit.mock.calls[0][0]).toEqual({ ...expected, subtitle_settings: {} });
  });
});

describe("ReelMontage — texte modifié depuis le montage", () => {
  it("bandeau, bouton désactivé, puis « J’ai vérifié les passages » enregistre les nouveaux textes", async () => {
    const onProjectChange = vi.fn();
    render(<ReelMontage sections={SECTIONS} onProjectChange={onProjectChange}
      initialProject={project({ montageMode: "filme", sectionTexts: ["Ancien texte", "Phrase deux"], clips: [mine(1), mine(2)] })} />);
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("Le texte de la vidéo a changé depuis ce montage");
    expect(screen.getByTestId('montage-bar-make')).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "J’ai vérifié les passages" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId('montage-bar-make')).toBeEnabled();
    await waitFor(() => expect(onProjectChange).toHaveBeenLastCalledWith(expect.objectContaining({ sectionTexts: TEXTS })));
  });
});

describe("ReelMontage — mes vidéos", () => {
  const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;
  const fichier = new File(["x"], "prise.mp4", { type: "video/mp4" });

  it("dépôt réussi sur la phrase visée : badge, message, champ vidé ; boutons bloqués pendant l'envoi", async () => {
    let finish!: (v: { url: string; name: string }) => void;
    m.upload.mockImplementation(() => new Promise(r => { finish = r; }));
    render(<ReelMontage sections={SECTIONS} initialProject={project({ montageMode: "filme" })} />);
    await settle();
    // Un passage par page : on passe au 2e.
    fireEvent.click(screen.getByRole("button", { name: "Passage suivant" }));
    expect(screen.getByText("Passage 2 sur 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mettre ma vidéo" }));
    fireEvent.change(fileInput(), { target: { files: [fichier] } });
    await waitFor(() => { for (const b of screen.getAllByRole("button", { name: "Mettre ma vidéo" })) expect(b).toBeDisabled(); });
    await act(async () => finish({ url: "https://clips.test/nouvelle.mp4", name: "Nouvelle prise" }));
    expect(await screen.findByText("Ma vidéo · Nouvelle prise")).toBeInTheDocument();
    expect(m.toast.success).toHaveBeenCalledWith("Ta vidéo est prête pour cette section.");
    expect(fileInput().value).toBe("");
    for (const b of screen.getAllByRole("button", { name: "Mettre ma vidéo" })) expect(b).toBeEnabled();
    // La vidéo est rangée sur la 2e phrase : « 1 clip sur 2 prêt ».
    expect(screen.getByText("1 clip sur 2 prêt")).toBeInTheDocument();
  });

  it("dépôt raté → message d'erreur, aucun clip changé", async () => {
    m.upload.mockRejectedValue(new Error("Vidéo trop lourde"));
    render(<ReelMontage sections={SECTIONS} initialProject={project({ montageMode: "filme" })} />);
    await settle();
    fireEvent.change(fileInput(), { target: { files: [fichier] } });
    await waitFor(() => expect(m.toast.error).toHaveBeenCalled());
    expect(screen.queryByText(/Ma vidéo ·/)).toBeNull();
    expect(screen.getByText("0 clip sur 2 prêt")).toBeInTheDocument();
  });
});

describe("ReelMontage — fenêtre de lecture", () => {
  const slider = () => screen.queryByLabelText("Choisir la fenêtre de lecture dans ma vidéo");

  it("visible en « Je ne me montre pas » avec une vidéo plus longue que la scène ; le seek part au moteur", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "silent", clips: [mine(1, 10), stock(2)] })} />);
    await settle();
    expect(screen.getAllByLabelText("Choisir la fenêtre de lecture dans ma vidéo")).toHaveLength(1);
    fireEvent.change(slider()!, { target: { value: "4" } });
    await assembleSilent();
    await waitFor(() => expect(m.submit).toHaveBeenCalledOnce());
    const expected = buildRenderPlan(SECTIONS, [{ url: mine(1).url, seek: 4 }, { url: stock(2).url, seek: 0 }], {
      mode: "cache", voice_mode: "silent", voiceAudioUrls: [null, null], voiceDurations: [null, null], brollBySection: [null, null],
    });
    expect(m.submit.mock.calls[0][0]).toEqual({ ...expected, subtitle_settings: {} });
  });

  it("absente en « Je me filme » et pour une vidéo courte", async () => {
    const { unmount } = render(<ReelMontage sections={SECTIONS} initialProject={project({ montageMode: "filme", clips: [mine(1, 10), null] })} />);
    await settle();
    expect(slider()).toBeNull();
    unmount();
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "silent", clips: [mine(1, 3), null] })} />);
    await settle();
    expect(slider()).toBeNull();
  });
});

describe("ReelMontage — plans du Studio", () => {
  const pickStudio = async (index = 0) => {
    fireEvent.click(screen.getAllByRole("button", { name: "Choisir un de mes clips" })[index]);
    fireEvent.click(await screen.findByRole("button", { name: "Tester le clip Studio" }));
    await screen.findByText(/Prévisualisation pour ce passage/);
  };

  it("clip trop court pour porter la voix d'un passage sans fond → refus, rien d'inséré", async () => {
    m.studioJob = { ...m.studioJob, duration: 2 };
    const onProjectChange = vi.fn();
    render(<ReelMontage sections={SECTIONS} workspaceId="space" onProjectChange={onProjectChange} initialProject={project({ voiceMode: "silent" })} />);
    await settle();
    await pickStudio();
    fireEvent.click(screen.getByRole("button", { name: "Insérer dans ce passage" }));
    expect(m.toast.error).toHaveBeenCalledWith("Ce clip est trop court pour porter toute la voix de ce passage. Choisis une vidéo de fond, puis ajoute-le comme plan.");
    expect(screen.getByText(/Prévisualisation pour ce passage/)).toBeInTheDocument();
    expect(onProjectChange).not.toHaveBeenCalled();
  });

  it("« Je me filme » sans prise → « Insérer dans ce passage » désactivé", async () => {
    render(<ReelMontage sections={SECTIONS} workspaceId="space" initialProject={project({ montageMode: "filme" })} />);
    await settle();
    await pickStudio();
    expect(screen.getByRole("button", { name: "Insérer dans ce passage" })).toBeDisabled();
    expect(screen.getByText(/Choisis d’abord ta vidéo filmée face à la caméra/)).toBeInTheDocument();
  });

  it("plan inséré : déplacer son début puis le retirer met à jour le projet", async () => {
    const onProjectChange = vi.fn();
    const cutaway = { jobId: "studio-job", url: "", duration: 2, start: 0, seek: 0, label: "Atelier" };
    render(<ReelMontage sections={SECTIONS} workspaceId="space" onProjectChange={onProjectChange}
      initialProject={project({ montageMode: "filme", clips: [mine(1, 6), mine(2)], cutaways: [cutaway, null] })} />);
    await settle();
    expect(screen.getByText("Plan inséré : Atelier · 2 s")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Placer le plan du Studio dans ce passage"), { target: { value: "1.5" } });
    await waitFor(() => expect(onProjectChange).toHaveBeenLastCalledWith(expect.objectContaining({ cutaways: [{ ...cutaway, start: 1.5 }, null] })));
    fireEvent.click(screen.getByRole("button", { name: "Retirer ce plan" }));
    await waitFor(() => expect(onProjectChange).toHaveBeenLastCalledWith(expect.objectContaining({ cutaways: [null, null] })));
  });
});

describe("ReelMontage — boîte de dialogue Studio", () => {
  it("« Choisir » : lecture seule, sans consigne ; brouillon propre au passage", async () => {
    render(<ReelMontage sections={SECTIONS} subject="Savon" workspaceId="space" initialProject={project({ montageMode: "filme" })} />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Passage 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Choisir un de mes clips" }));
    await screen.findByRole("button", { name: "Tester le clip Studio" });
    expect(m.panelProps.at(-1)).toMatchObject({
      workspaceId: "space", writable: false, showComposer: false, initialPrompt: "",
      draftKey: `studio-video:test-user:space:reel:${JSON.stringify(["Savon", TEXTS, 1])}`,
    });
  });

  it("« Créer » : écriture, consigne préremplie avec le texte parlé coupé à 680 caractères", async () => {
    const long = "a".repeat(700);
    const sections = [{ ...SECTIONS[0], texte_parle: long }, SECTIONS[1]];
    render(<ReelMontage sections={sections} subject="Savon" workspaceId="space"
      initialProject={project({ montageMode: "filme", sectionTexts: [long, TEXTS[1]] })} />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Créer un clip" }));
    await screen.findByRole("button", { name: "Tester le clip Studio" });
    const props = m.panelProps.at(-1)!;
    expect(props).toMatchObject({ writable: true, showComposer: true });
    expect(props.initialPrompt).toBe(`Plan de coupe sans texte à l'écran : montrer concrètement l'idée « ${"a".repeat(680)} ». Le plan doit pouvoir se placer sous la voix de la vidéo.`);
  });
});

describe("ReelMontage — phases remontées à la page", () => {
  it("idle → rendering → done", async () => {
    const onPhaseChange = vi.fn();
    render(<ReelMontage sections={SECTIONS} onPhaseChange={onPhaseChange} initialProject={project({ montageMode: "filme", clips: [mine(1), mine(2)] })} />);
    await settle();
    assemble();
    await waitFor(() => expect(onPhaseChange).toHaveBeenLastCalledWith("done"));
    expect(onPhaseChange.mock.calls.map(c => c[0])).toEqual(["idle", "rendering", "done"]);
  });

  it("rendu raté → error", async () => {
    m.submit.mockRejectedValue(new Error("Moteur indisponible"));
    const onPhaseChange = vi.fn();
    render(<ReelMontage sections={SECTIONS} onPhaseChange={onPhaseChange} initialProject={project({ montageMode: "filme", clips: [mine(1), mine(2)] })} />);
    await settle();
    assemble();
    await screen.findByText("Moteur indisponible");
    expect(onPhaseChange.mock.calls.map(c => c[0])).toEqual(["idle", "rendering", "error"]);
  });
});

describe("ReelMontage — recherche manuelle dans la banque libre", () => {
  const video = { id: 9, url: "https://clips.test/pexels-9.mp4", thumbnail: "https://clips.test/t9.jpg", duration: 6 };

  it("Entrée ou loupe → recherche avec le nouveau mot-clé ; une vidéo à moi n'est pas remplacée", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "silent", clips: [mine(1), null] })} />);
    await settle();
    await waitFor(() => expect(m.suggest).toHaveBeenCalledOnce());
    // Un mot-clé par passage (au plus 10), sinon les derniers passages héritent tous du même.
    expect(m.suggest.mock.calls[0][1]).toEqual({ count: SECTIONS.filter((s) => s.texte_parle?.trim()).length });
    m.search.mockResolvedValue([video]);
    const champ = () => screen.getByPlaceholderText("ce qu'on voit (ex. : mains savon atelier)");
    fireEvent.change(champ(), { target: { value: "savon" } });
    fireEvent.keyDown(champ(), { key: "Enter" });
    await waitFor(() => expect(m.search).toHaveBeenCalledWith("savon", { perPage: 6, orientation: "portrait", locale: "fr-FR" }));
    await screen.findAllByRole("button", { name: "Choisir ce clip" });
    expect(screen.getByText("Ma vidéo · Prise 1")).toBeInTheDocument();
    // Loupe de la 2e phrase : le 1er résultat devient le clip (pas de vidéo à moi).
    fireEvent.click(screen.getByRole("button", { name: "Passage suivant" }));
    fireEvent.change(champ(), { target: { value: "atelier" } });
    fireEvent.click(screen.getByRole("button", { name: "Chercher des clips" }));
    await waitFor(() => expect(m.search).toHaveBeenLastCalledWith("atelier", expect.any(Object)));
    await screen.findByRole("button", { name: "Clip sélectionné" });
    expect(screen.getByText("2 clips sur 2 prêts")).toBeInTheDocument();
  });

  it("erreur de recherche → message", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "silent" })} />);
    await settle();
    m.search.mockRejectedValue(new Error("Pexels indisponible"));
    const champ = screen.getAllByPlaceholderText("ce qu'on voit (ex. : mains savon atelier)")[0];
    fireEvent.change(champ, { target: { value: "savon" } });
    fireEvent.keyDown(champ, { key: "Enter" });
    await waitFor(() => expect(m.toast.error).toHaveBeenCalled());
  });
});

describe("ReelMontage — projet sauvegardé", () => {
  it("forme exacte envoyée après une modification (URL du Studio vidées)", async () => {
    const onProjectChange = vi.fn();
    const studioClip = { id: "studio-a", studioJobId: "a", url: "https://clips.test/a.mp4", thumbnail: null, duration: 5, source: "studio" as const, label: "A", seek: 0 };
    const cutaway = { jobId: "b", url: "https://clips.test/b.mp4", duration: 2, start: 0, seek: 0, label: "B" };
    render(<ReelMontage sections={SECTIONS} workspaceId="space" onProjectChange={onProjectChange}
      initialProject={project({ voiceMode: "silent", clips: [studioClip, mine(2)], cutaways: [null, cutaway] })} />);
    await settle();
    expect(onProjectChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Ma voix/ }));
    await waitFor(() => expect(onProjectChange).toHaveBeenCalledOnce());
    expect(onProjectChange.mock.calls[0][0]).toEqual({
      version: 1, sectionTexts: TEXTS, montageMode: "cache", voiceMode: "recorded",
      clips: [{ ...studioClip, url: "" }, mine(2)],
      voiceClips: [null, null],
      cutaways: [null, { ...cutaway, url: "" }],
    });
    expect(Object.keys(onProjectChange.mock.calls[0][0])).toEqual(["version", "sectionTexts", "montageMode", "voiceMode", "clips", "voiceClips", "cutaways"]);
  });

  it("remonter le composant avec le même projet n'efface pas le MP4 restauré", async () => {
    const onMp4Ready = vi.fn();
    const onProjectChange = vi.fn();
    const saved = project({ montageMode: "filme", clips: [mine(1), mine(2)] });
    const { unmount } = render(<ReelMontage sections={SECTIONS} initialProject={saved} onMp4Ready={onMp4Ready} onProjectChange={onProjectChange} />);
    await settle();
    unmount();
    render(<ReelMontage sections={SECTIONS} initialProject={saved} onMp4Ready={onMp4Ready} onProjectChange={onProjectChange} />);
    await settle();
    expect(onMp4Ready).not.toHaveBeenCalled();
    expect(onProjectChange).not.toHaveBeenCalled();
  });

  it("une voix posée par l'enregistreur part dans le projet", async () => {
    const onProjectChange = vi.fn();
    m.voices = [voice(1, 2), null];
    render(<ReelMontage sections={SECTIONS} onProjectChange={onProjectChange} initialProject={project({ clips: [stock(1), stock(2)] })} />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Poser les voix de test" }));
    await waitFor(() => expect(onProjectChange).toHaveBeenLastCalledWith(expect.objectContaining({ voiceClips: [voice(1, 2), null] })));
  });
});

describe("ReelMontage — un passage par page", () => {
  it("affiche un seul passage, passe au suivant, et garde « Télécharger ma vidéo » à l'écran", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "silent", clips: [stock(1), null] })} />);
    await settle();
    expect(screen.getByText("Passage 1 sur 2")).toBeInTheDocument();
    expect(screen.getByText("Phrase un")).toBeInTheDocument();
    expect(screen.queryByText("Phrase deux")).toBeNull();
    expect(screen.queryByRole("button", { name: "Passage précédent" })).toBeNull();
    expect(screen.getByRole("button", { name: "Passage 1, prêt" })).toHaveAttribute("aria-current", "step");
    fireEvent.click(screen.getByRole("button", { name: "Passage suivant" }));
    expect(screen.getByText("Phrase deux")).toBeInTheDocument();
    expect(screen.queryByText("Phrase un")).toBeNull();
    expect(screen.queryByRole("button", { name: "Passage suivant" })).toBeNull();
    expect(screen.getByTestId("montage-assemble-bar").className).toContain("sticky");
    expect(screen.getByTestId('montage-bar-make')).toBeInTheDocument();
    expect(screen.queryByText(/bêta/i)).toBeNull();
  });
});

describe("ReelMontage — message pendant l'assemblage, selon le mode", () => {
  const rendering = async (p: Partial<ReelMontageProject>) => {
    m.poll.mockReturnValue(new Promise(() => {}));
    m.voices = [];
    render(<ReelMontage sections={SECTIONS} initialProject={project(p)} />);
    await settle();
    assemble();
    return screen.findByText(/Assemblage des clips/);
  };

  it("sans voix : parle du texte à l'écran, jamais de la voix ni des sous-titres", async () => {
    const msg = await rendering({ voiceMode: "silent", clips: [stock(1), stock(2)] });
    expect(msg.textContent).toMatch(/3 à 4 minutes/);
    expect(msg.textContent).not.toMatch(/voix|sous-titres/);
  });

  it("ma voix : sous-titres et voix", async () => {
    const msg = await rendering({ voiceMode: "recorded", clips: [stock(1), stock(2)], voiceClips: [voice(1), voice(2)] });
    expect(msg.textContent).toMatch(/incrustation des sous-titres et de la voix/);
  });

  it("je me filme : sous-titres seulement (la voix est dans la prise)", async () => {
    const msg = await rendering({ montageMode: "filme", clips: [mine(1), mine(2)] });
    expect(msg.textContent).toMatch(/incrustation des sous-titres…/);
    expect(msg.textContent).not.toMatch(/voix/);
  });
});

describe("ReelMontage — consigne envoyée au Studio vidéo", () => {
  it.each([
    ["Je rénove une maison.", "Je rénove une maison"],
    ["Pourquoi acheter ancien ?", "Pourquoi acheter ancien"],
    ["Et après…", "Et après"],
    ["Sans point final", "Sans point final"],
  ])("« %s » : une seule ponctuation après le guillemet", async (said, idea) => {
    const sections = [{ ...SECTIONS[0], texte_parle: said }, SECTIONS[1]];
    render(<ReelMontage sections={sections} subject="Maison" workspaceId="space"
      initialProject={project({ montageMode: "filme", sectionTexts: [said, TEXTS[1]] })} />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Créer un clip" }));
    await screen.findByRole("button", { name: "Tester le clip Studio" });
    expect(m.panelProps.at(-1)!.initialPrompt).toBe(`Plan de coupe sans texte à l'écran : montrer concrètement l'idée « ${idea} ». Le plan doit pouvoir se placer sous la voix de la vidéo.`);
  });
});

describe("ReelMontage — un mot-clé par passage, dans l'ordre (essai filmé du 26/11)", () => {
  it("demande une requête par passage et cherche le passage n°2 avec SA requête, pas celle du n°1", async () => {
    // « primary » en tête décalait tout d'un cran : la cheminée recevait le plan du plafond.
    m.suggest.mockResolvedValue({ keywords: ["renovation site", "empty floor plans", "old chimney"], primary: "renovation site", passages: ["empty floor plans", "old chimney"], labels: {} });
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "silent" })} />);
    await waitFor(() => expect(m.search).toHaveBeenCalledTimes(2));
    expect(m.suggest.mock.calls[0][0].passages).toEqual(TEXTS);
    const searched = m.search.mock.calls.map((c) => c[0]);
    expect(searched).toEqual(["empty floor plans", "old chimney"]);
  });
});

describe("ReelMontage — reel rouvert", () => {
  it("garde les clips de la banque déjà choisis (la recherche de départ ne remplit que les vignettes)", async () => {
    m.suggest.mockResolvedValue({ keywords: ["a", "b"], primary: "a", passages: ["a", "b"], labels: {} });
    m.search.mockResolvedValue([{ id: 9, url: "https://clips.test/autre.mp4", thumbnail: "t.jpg", duration: 8 }]);
    const onProjectChange = vi.fn();
    render(<ReelMontage sections={SECTIONS} onProjectChange={onProjectChange} initialProject={project({ voiceMode: "silent", clips: [stock(1), stock(2)] })} />);
    await waitFor(() => expect(m.search).toHaveBeenCalledTimes(2));
    await settle();
    expect(onProjectChange).not.toHaveBeenCalled();
  });
});

describe("ReelMontage — atelier du 26/11/2026 : la vidéo à gauche, un passage à droite", () => {
  it("la scène montre le passage en cours et ses vignettes ; la voix s'enregistre dans le passage", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "recorded", clips: [stock(1), null] })} />);
    await settle();
    const stage = screen.getByTestId("reel-stage");
    // Jamais vide : le clip du passage 1, lisible au clic, avec le texte prévu à l'écran.
    expect(within(stage).getByRole("button", { name: "Lire toute la vidéo" })).toBeInTheDocument();
    expect(within(stage).getByText("Un")).toBeInTheDocument();
    // L'enregistreur est dans la carte du passage, sous « Ta voix ».
    const card = document.getElementById("studio-reel-passage-0")!;
    expect(within(card).getByText("Ta voix")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Poser les voix de test" })).toBeInTheDocument();
    // Une vignette change le passage affiché à droite ; un passage sans image le dit.
    fireEvent.click(within(stage).getByRole("button", { name: "Passage 2" }));
    expect(screen.getByText("Passage 2 sur 2")).toBeInTheDocument();
    expect(within(stage).getByText(/Choisis la vidéo de ce passage|Je cherche des vidéos pour ce passage/)).toBeInTheDocument();
    // Le texte du passage a le même voile sombre que la vidéo assemblée (lisible sur un clip clair).
    fireEvent.click(within(stage).getByRole("button", { name: /Passage 1/ }));
    expect(within(stage).getByTestId("reel-stage-shade")).toBeInTheDocument();
  });

  it("sans voix : pas de bloc « Ta voix » ; l'aperçu s'ouvre dans la scène, les retouches à droite", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "silent", clips: [stock(1), stock(2)] })} />);
    await settle();
    expect(screen.queryByText("Ta voix")).toBeNull();
    playAll();
    await screen.findByRole("region", { name: "Aperçu de ta vidéo" });
    expect(within(screen.getByTestId("reel-stage")).getByTestId("reel-preview-player")).toBeInTheDocument();
  });

  it("vidéo déjà montée : elle est dans la scène, « Ta vidéo est prête » et le téléchargement à droite", async () => {
    render(<ReelMontage sections={SECTIONS} initialMp4Url="https://stockage.test/reel.mp4" initialProject={project({ voiceMode: "recorded", clips: [stock(1), stock(2)], voiceClips: [voice(1), voice(2)] })} />);
    await settle();
    expect(screen.getByTestId("reel-stage").querySelector("video")?.getAttribute("src")).toBe("https://stockage.test/reel.mp4");
    expect(screen.getByText("Ta vidéo est prête")).toBeInTheDocument();
    // Un seul bouton de téléchargement, dans la barre du bas, toujours à l'écran.
    expect(screen.getByTestId("montage-bar-download")).toHaveTextContent("Télécharger ma vidéo");
    expect(screen.queryByRole("button", { name: /Télécharger le MP4/ })).toBeNull();
  });
});

describe("ReelMontage — photo de départ du reel", () => {
  const PHOTO = "data:image/jpeg;base64,AAAA";
  const chooseHidden = () => fireEvent.click(screen.getByText("Je ne me montre pas"));

  it("proposée d'office sur le premier passage, même quand les clips libres arrivent", async () => {
    m.suggest.mockResolvedValue({ keywords: ["maison", "chantier"], primary: "maison" });
    m.search.mockResolvedValue([{ id: 9, url: "https://clips.test/pexels.mp4", thumbnail: "t.jpg", duration: 8 }]);
    const onProjectChange = vi.fn();
    render(<ReelMontage sections={SECTIONS} startPhoto={PHOTO} onProjectChange={onProjectChange} />);
    chooseHidden();
    expect(await screen.findByText("Ta photo de départ")).toBeInTheDocument();
    await waitFor(() => expect(m.search).toHaveBeenCalledTimes(2));
    await settle();
    expect(m.uploadPhoto).toHaveBeenCalledOnce();
    expect(m.uploadPhoto).toHaveBeenCalledWith(PHOTO);
    const last = onProjectChange.mock.calls.at(-1)![0];
    expect(last.clips[0]).toMatchObject({ source: "photo", url: "https://stockage.test/photo-depart.jpg" });
    expect(last.clips[1]).toMatchObject({ source: "stock" });
  });

  it("part au moteur comme une image", async () => {
    m.search.mockResolvedValue([]);
    render(<ReelMontage sections={SECTIONS} startPhoto={PHOTO} />);
    chooseHidden();
    await screen.findByText("Ta photo de départ");
    fireEvent.click(screen.getByText("Sans voix"));
    await assembleSilent();
    await waitFor(() => expect(m.submit).toHaveBeenCalledOnce());
    expect(m.submit.mock.calls[0][0].sections[0]).toMatchObject({ clip_url: "https://stockage.test/photo-depart.jpg", clip_type: "image" });
  });

  it("au choix sur un autre passage ; reprise d'un montage enregistré : rien d'imposé", async () => {
    render(<ReelMontage sections={SECTIONS} startPhoto={PHOTO} initialProject={project({ voiceMode: "silent", clips: [stock(1), null] })} />);
    await settle();
    expect(m.uploadPhoto).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Passage suivant" }));
    fireEvent.click(screen.getByRole("button", { name: "Mettre ma photo de départ" }));
    expect(await screen.findByText("Ta photo de départ")).toBeInTheDocument();
  });

  it("« Je me filme » : pas de photo proposée (elle ne porte pas la voix)", async () => {
    render(<ReelMontage sections={SECTIONS} startPhoto={PHOTO} />);
    fireEvent.click(screen.getByText("Je me filme"));
    await settle();
    expect(m.uploadPhoto).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Mettre ma photo de départ" })).toBeNull();
  });

  it("sans photo de départ : aucun bouton", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "silent" })} />);
    await settle();
    expect(screen.queryByRole("button", { name: "Mettre ma photo de départ" })).toBeNull();
  });
});

describe("ReelMontage — aperçu immédiat du reel sans voix (14/11/2026)", () => {
  it("« Assembler » montre l'aperçu sans rien fabriquer ; une retouche part au MP4 seulement au téléchargement", async () => {
    const onProjectChange = vi.fn();
    render(<ReelMontage sections={SECTIONS} onProjectChange={onProjectChange} initialProject={project({ voiceMode: "silent", clips: [stock(1), stock(2)] })} />);
    await settle();
    playAll();
    expect(await screen.findByRole("region", { name: "Aperçu de ta vidéo" })).toBeInTheDocument();
    expect(screen.getByTestId("reel-preview-player")).toBeInTheDocument();
    expect(m.submit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Texte plus grand" }));
    fireEvent.click(screen.getByRole("button", { name: "Sans sons" }));
    await waitFor(() => expect(onProjectChange).toHaveBeenLastCalledWith(expect.objectContaining({
      tweaks: expect.objectContaining({ textScale: 1.15, sounds: false }),
    })));
    expect(m.submit).not.toHaveBeenCalled();

    assemble();
    await waitFor(() => expect(m.submit).toHaveBeenCalledOnce());
    expect(m.submit.mock.calls[0][1]).toEqual({ textScale: 1.15, calm: false, sounds: false, volume: 1 });
  });

  it("essai filmé du 26/11 : un nouveau clic ne refait pas l'aperçu, une seule attente affichée pendant la fabrication", async () => {
    m.poll.mockReturnValue(new Promise(() => {}));
    const studio = { ...stock(1), source: "studio" as const, studioJobId: "job-1" };
    render(<ReelMontage sections={SECTIONS} workspaceId="space" initialProject={project({ voiceMode: "silent", clips: [studio, stock(2)] })} />);
    await settle();
    playAll();
    await screen.findByRole("region", { name: "Aperçu de ta vidéo" });
    expect(m.readStudio).toHaveBeenCalledTimes(1);
    // Reel déjà préparé : la scène ne propose plus de le préparer, rien n'est reconstruit.
    await settle();
    expect(m.readStudio).toHaveBeenCalledTimes(1);

    assemble();
    const msg = await screen.findByText(/Fabrication de ta vidéo/);
    expect(msg.textContent).toMatch(/0:0\d \(compte 3 à 4 minutes\)/);
    expect(msg.textContent).not.toMatch(/≈/);
    // Une seule roue qui tourne : celle de l'aperçu, pas « Montage en cours… » en bas en même temps.
    expect(screen.queryByText("Montage en cours…")).toBeNull();
    // L'attente est aussi dans la barre du bas, toujours à l'écran.
    expect(within(screen.getByTestId("montage-assemble-bar")).getByText(/Je fabrique ta vidéo… 0:0\d/)).toBeInTheDocument();
  });

  it("« Plus court » raccourcit les passages envoyés au rendu", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "silent", clips: [stock(1), stock(2)] })} />);
    await settle();
    playAll();
    fireEvent.click(await screen.findByRole("button", { name: "Plus court" }));
    fireEvent.click(screen.getByRole("button", { name: "Ranger cette vidéo" }));
    await waitFor(() => expect(m.submit).toHaveBeenCalledOnce());
    const base = buildRenderPlan(SECTIONS, [{ url: stock(1).url, seek: 0 }, { url: stock(2).url, seek: 0 }], {
      mode: "cache", voice_mode: "silent", voiceAudioUrls: [null, null], voiceDurations: [null, null], brollBySection: [null, null],
    });
    const sent = m.submit.mock.calls[0][0].sections.map((s: { duration: number }) => s.duration);
    sent.forEach((d: number, i: number) => expect(d).toBeLessThan(base.sections[i].duration));
  });

  it("« Ma voix » garde l'assemblage direct, sans aperçu", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ clips: [stock(1), stock(2)], voiceClips: [voice(1), voice(2)] })} />);
    await settle();
    assemble();
    await waitFor(() => expect(m.submit).toHaveBeenCalledOnce());
    expect(screen.queryByRole("region", { name: "Aperçu de ta vidéo" })).toBeNull();
  });
});

describe("ReelMontage — charte graphique dans le montage sans voix (14/11/2026)", () => {
  it("couleur et polices de la charte partent au rendu ; rien en mode « ma voix »", async () => {
    m.charter = { color_accent: "#FB3D80", font_title: "Libre Baskerville", font_body: "IBM Plex Sans" };
    const { unmount } = render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "silent", clips: [stock(1), stock(2)] })} />);
    await settle();
    await assembleSilent();
    await waitFor(() => expect(m.submit).toHaveBeenCalledOnce());
    expect(m.submit.mock.calls[0][0].brand).toEqual({ accent: "#fb3d80", keyFont: "Libre Baskerville", textFont: "IBM Plex Sans" });
    unmount();
    m.submit.mockClear();
    render(<ReelMontage sections={SECTIONS} initialProject={project({ clips: [stock(1), stock(2)], voiceClips: [voice(1), voice(2)] })} />);
    await settle();
    assemble();
    await waitFor(() => expect(m.submit).toHaveBeenCalledOnce());
    expect(m.submit.mock.calls[0][0].brand).toBeUndefined();
    m.charter = null;
  });
});

describe("ReelMontage — choix déjà fait sur l'écran des accroches", () => {
  it("sans choix enregistré : la question est posée ; avec « Je ne me montre pas » : elle ne l'est plus, « Changer » reste", () => {
    localStorage.removeItem("reel_se_filme");
    const first = render(<ReelMontage sections={SECTIONS} />);
    expect(screen.getByText("Comment veux-tu cette vidéo ?")).toBeInTheDocument();
    first.unmount();
    localStorage.setItem("reel_se_filme", "non");
    render(<ReelMontage sections={SECTIONS} />);
    expect(screen.queryByText("Comment veux-tu cette vidéo ?")).toBeNull();
    expect(screen.getByText("Changer")).toBeInTheDocument();
    localStorage.removeItem("reel_se_filme");
  });
});

describe("ReelMontage — lecture du reel entier et ligne de temps (27/11/2026)", () => {
  it("« Ma voix » : le bouton lecture prépare le reel entier sans rien fabriquer, la ligne de temps suit les durées des prises", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "recorded", clips: [stock(1), stock(2)], voiceClips: [voice(1, 2), voice(2, 6)] })} />);
    await settle();
    const stage = screen.getByTestId("reel-stage");
    // Un bloc par passage, large comme sa durée : la prise de 6 s pèse plus que celle de 2 s.
    const blocks = within(stage).getAllByRole("button", { name: /^Passage \d/ });
    expect(blocks).toHaveLength(2);
    expect(Number(blocks[1].style.flexGrow)).toBeGreaterThan(Number(blocks[0].style.flexGrow));
    playAll();
    await waitFor(() => expect(within(stage).getByTestId("reel-preview-player")).toBeInTheDocument());
    expect(m.submit).not.toHaveBeenCalled();
    // Les retouches ne concernent que le reel sans voix.
    expect(screen.queryByRole("region", { name: "Aperçu de ta vidéo" })).toBeNull();
    // Le bouton du bas ne dit plus « Assembler » : il fabrique et télécharge.
    expect(screen.getByTestId("montage-bar-make")).toHaveTextContent("Télécharger ma vidéo");
  });

  it("pendant l'enregistrement, la scène montre le passage lu et le dit", async () => {
    render(<ReelMontage sections={SECTIONS} initialProject={project({ voiceMode: "recorded", clips: [stock(1), stock(2)] })} />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Démarrer la prise de test" }));
    const stage = screen.getByTestId("reel-stage");
    expect(within(stage).getByText("Ce qu’on verra pendant ta phrase 1")).toBeInTheDocument();
    expect(within(stage).queryByRole("button", { name: "Lire toute la vidéo" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Arrêter la prise de test" }));
    expect(within(stage).getByRole("button", { name: "Lire toute la vidéo" })).toBeInTheDocument();
  });
});
