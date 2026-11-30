import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/lib/invoke-with-timeout", () => ({ invokeWithTimeout: vi.fn() }));
import { invokeWithTimeout } from "@/lib/invoke-with-timeout";
import StoryQuestionsDialog from "./StoryQuestionsDialog";
import { STORY_PATHS } from "@/features/creer/story/story-answers";

const type = (value: string) => fireEvent.change(screen.getByTestId("story-answer"), { target: { value } });

describe("Je te pose des questions : deux chemins", () => {
  it("d'abord le but, sans aucun appel au serveur ; puis les 4 questions du chemin « à enregistrer »", async () => {
    vi.mocked(invokeWithTimeout).mockReset()
      .mockResolvedValueOnce({ data: { idea: { titre: "Arrête de poster tous les jours", angle: "La régularité ne fait pas tout" } }, error: null });
    const onKeep = vi.fn();
    render(<StoryQuestionsDialog open onOpenChange={() => {}} workspaceId="ws" onKeep={onKeep} />);

    expect(screen.getByTestId("story-goal")).toBeTruthy();
    expect(invokeWithTimeout).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("story-goal-enregistrer"));

    expect(screen.getByText(STORY_PATHS.enregistrer[0].question)).toBeTruthy();
    // Relances pour creuser (30/11/2026) : repliées sous la question, présentes partout.
    expect(screen.getByTestId("story-help").textContent).toContain("Je bloque, aide-moi à creuser");
    expect(screen.getByText(STORY_PATHS.enregistrer[0].help![0])).toBeTruthy();
    for (const q of [...STORY_PATHS.enregistrer, ...STORY_PATHS.envoyer]) expect(q.help?.length).toBe(3);
    expect(screen.queryByTestId("story-skip")).toBeNull();
    type("Il faut poster tous les jours.");
    fireEvent.click(screen.getByTestId("story-next"));
    // La 2e (l'histoire) n'est pas passable non plus.
    expect(screen.queryByTestId("story-skip")).toBeNull();
    expect(screen.getByTestId("story-next")).toBeDisabled();
    type("Une cliente a posté deux fois par semaine.");
    fireEvent.click(screen.getByTestId("story-next"));
    fireEvent.click(screen.getByTestId("story-skip"));
    type("Choisir ses deux jours.");
    fireEvent.click(screen.getByTestId("story-next"));

    fireEvent.click(await screen.findByTestId("story-keep"));
    expect(onKeep).toHaveBeenCalledWith("Arrête de poster tous les jours\nLa régularité ne fait pas tout", [
      { id: "croyance", question: STORY_PATHS.enregistrer[0].question, answer: "Il faut poster tous les jours." },
      { id: "scene", question: STORY_PATHS.enregistrer[1].question, answer: "Une cliente a posté deux fois par semaine." },
      { id: "geste", question: STORY_PATHS.enregistrer[3].question, answer: "Choisir ses deux jours." },
    ]);
    const sent = vi.mocked(invokeWithTimeout).mock.calls[0]![1]!.body.story_answers;
    expect(sent).toHaveLength(3);
    expect(sent[0].question).toMatch(/^\[Post à enregistrer/);
  });

  it("« Retour » sur la 1re question ramène au choix du but ; changer de chemin vide les réponses", () => {
    render(<StoryQuestionsDialog open onOpenChange={() => {}} workspaceId="ws" onKeep={() => {}} />);
    fireEvent.click(screen.getByTestId("story-goal-enregistrer"));
    type("Un conseil");
    fireEvent.click(screen.getByTestId("story-back"));
    fireEvent.click(screen.getByTestId("story-goal-envoyer"));
    expect(screen.getByText(STORY_PATHS.envoyer[0].question)).toBeTruthy();
    expect((screen.getByTestId("story-answer") as HTMLTextAreaElement).value).toBe("");
  });

  it("le curseur revient dans la case à chaque question et l'attente de l'idée ne parle pas de questions", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let resolveIdea!: (v: unknown) => void;
    vi.mocked(invokeWithTimeout).mockReset().mockReturnValueOnce(new Promise((r) => { resolveIdea = r; }) as never);
    render(<StoryQuestionsDialog open onOpenChange={() => {}} workspaceId="ws" onKeep={() => {}} />);
    fireEvent.click(screen.getByTestId("story-goal-envoyer"));
    const first = screen.getByTestId("story-answer");
    type("Les frais cachés.");
    fireEvent.click(screen.getByTestId("story-next"));
    const second = screen.getByTestId("story-answer");
    expect(second).not.toBe(first);
    expect(document.activeElement).toBe(second);
    type("Une cliente a payé deux fois.");
    fireEvent.click(screen.getByTestId("story-next"));
    fireEvent.click(screen.getByTestId("story-skip"));
    fireEvent.click(screen.getByTestId("story-skip"));
    await act(async () => { vi.advanceTimersByTime(16_000); });
    expect(screen.getByTestId("waiting-note").textContent).not.toMatch(/question/i);
    resolveIdea({ data: { idea: { titre: "T", angle: "A" } }, error: null });
    vi.useRealTimers();
    await waitFor(() => expect(screen.getByTestId("story-keep")).toBeTruthy());
  });
});
