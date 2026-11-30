// « Je te pose des questions » (écran Idée de /creer, 15/11/2026).
// 29/11/2026 : elle choisit d'abord le but du post (« qu'on l'enregistre » ou
// « qu'on l'envoie à quelqu'un »), puis 4 questions fixes de ce chemin
// (STORY_PATHS), une à la fois (dictée possible), puis un titre
// et un angle tirés de SES réponses. « Garder cette idée » pose le titre dans le
// champ et garde l'histoire pour l'écriture (story-answers.ts, use-taken-story.ts).
// Gratuit : rien n'est compté en crédit avant l'écriture du contenu.
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { QuestionsWaiting, QuestionCounter, QuestionField } from "@/components/creer/QuestionParts";
import { ArrowLeft, ArrowRight, Bookmark, Send } from "lucide-react";
import {
  fetchStoryIdea, STORY_PATHS, storyIdeaText,
  type StoryAnswer, type StoryGoal, type StoryIdea,
} from "@/features/creer/story/story-answers";

const GOALS: { goal: StoryGoal; label: string; hint: string; Icon: typeof Bookmark }[] = [
  { goal: "enregistrer", label: "Qu'on l'enregistre", hint: "Un conseil à contre-pied de ce que tout le monde dit, qu'on garde pour l'appliquer.", Icon: Bookmark },
  { goal: "envoyer", label: "Qu'on l'envoie à quelqu'un", hint: "Une injustice que tes clientes subissent sans le savoir, qu'on a envie de faire passer.", Icon: Send },
];
const THINKING_MESSAGES = ["Je tire une idée de ton histoire…", "Je cherche l'angle qui te ressemble…"];
const THINKING_NOTES = [
  { afterSeconds: 15, text: "Je relis tes réponses pour en tirer une idée qui te ressemble, ça arrive…" },
  { afterSeconds: 30, text: "C'est un peu plus long que d'habitude : ça arrive. Encore un instant…" },
];

type Phase = "goal" | "questions" | "thinking" | "idea";
/** Questions sans « Passer » : la croyance (ou l'injustice) et l'histoire qui la prouve. */
const REQUIRED = 2;

export default function StoryQuestionsDialog({ open, onOpenChange, workspaceId, onKeep }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId?: string | null;
  /** Titre (et angle) choisis, avec les réponses qui partiront à l'écriture. */
  onKeep: (subject: string, answers: StoryAnswer[]) => void;
}) {
  const [phase, setPhase] = useState<Phase>("goal");
  const [goal, setGoal] = useState<StoryGoal | null>(null);
  const [answers, setAnswers] = useState<string[]>(["", "", "", ""]);
  const [index, setIndex] = useState(0);
  const [idea, setIdea] = useState<StoryIdea | null>(null);
  const run = useRef(0);
  const questions = goal ? STORY_PATHS[goal] : [];

  // Chaque ouverture repart de zéro : choix du but, champs vides.
  useEffect(() => {
    if (!open) return;
    run.current++;
    setPhase("goal"); setGoal(null); setIndex(0); setAnswers(["", "", "", ""]); setIdea(null);
  }, [open]);

  const pickGoal = (g: StoryGoal) => {
    // Changer de chemin vide les réponses : les questions ne sont plus les mêmes.
    if (g !== goal) setAnswers(["", "", "", ""]);
    setGoal(g); setIndex(0); setPhase("questions");
  };

  const filled = (): StoryAnswer[] => questions
    .map((q, i) => ({ id: q.id, question: q.question, answer: answers[i] || "" }))
    .filter((a) => a.answer.trim());

  const finish = () => {
    const id = run.current;
    setPhase("thinking");
    fetchStoryIdea(filled(), workspaceId).then((r) => {
      if (run.current !== id) return;
      setIdea(r); setPhase("idea");
    });
  };

  const q = questions[index];
  const current = answers[index] || "";
  const last = index === questions.length - 1;
  // Les 2 premières réponses sont nécessaires : les suivantes ont « Passer ».
  const next = () => (last ? finish() : setIndex(index + 1));

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) run.current++; onOpenChange(v); }}>
      <DialogContent className="max-w-lg" data-testid="story-questions-dialog">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-normal text-primary">Je te pose des questions</DialogTitle>
          <DialogDescription>Raconte un moment vécu : on en tire un post qu'on a envie de garder ou de faire passer.</DialogDescription>
        </DialogHeader>

        {phase === "goal" && (
          <div className="space-y-3" data-testid="story-goal">
            <p className="font-display text-lg leading-snug text-foreground">Ton post, tu veux surtout…</p>
            {GOALS.map(({ goal: g, label, hint, Icon }) => (
              <button
                key={g}
                type="button"
                onClick={() => pickGoal(g)}
                data-testid={`story-goal-${g}`}
                className="flex w-full items-start gap-3 rounded-2xl border border-border p-4 text-left transition-colors hover:border-primary hover:bg-rose-pale/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                <span>
                  <span className="block font-medium text-foreground">{label}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">{hint}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        {phase === "thinking" && <QuestionsWaiting messages={THINKING_MESSAGES} notes={THINKING_NOTES} className="py-8 text-center animate-fade-in space-y-5" />}

        {phase === "questions" && q && (
          <div className="space-y-4">
            <QuestionCounter index={index} total={questions.length} />
            <QuestionField
              id="story-answer"
              fieldKey={index}
              testId="story-answer"
              autoFocus
              question={q.question}
              value={current}
              onChange={(value) => setAnswers((all) => all.map((a, i) => (i === index ? value : a)))}
              placeholder={q.placeholder}
              labelClassName="block font-display text-lg leading-snug text-foreground"
              textareaClassName="resize-y text-base"
            />
            {/* Loom du 30/11/2026 : « à froid, rien ne vient ; guidée, je trouve vite ».
                Relances repliées : rien de plus à lire pour qui a déjà sa réponse. */}
            {!!q.help?.length && (
              <details key={`${goal}-${index}`} className="rounded-xl bg-muted/40 px-3 py-2 text-sm" data-testid="story-help">
                <summary className="cursor-pointer text-muted-foreground underline underline-offset-2 hover:text-primary">Je bloque, aide-moi à creuser</summary>
                <ul className="mt-2 space-y-1.5 pl-1 text-foreground">
                  {q.help.map((h) => <li key={h} className="flex gap-2"><span aria-hidden className="text-primary">→</span><span>{h}</span></li>)}
                </ul>
              </details>
            )}
            <div className="flex items-center justify-between gap-3">
              <Button type="button" variant="ghost" size="sm" className="gap-1" onClick={() => (index > 0 ? setIndex(index - 1) : setPhase("goal"))} data-testid="story-back">
                <ArrowLeft className="h-4 w-4" /> Retour
              </Button>
              <div className="flex items-center gap-2">
                {index >= REQUIRED && !current.trim() && (
                  <Button type="button" variant="ghost" size="sm" onClick={next} data-testid="story-skip">Passer</Button>
                )}
                <Button type="button" onClick={next} disabled={!current.trim()} className="gap-2" data-testid="story-next">
                  {last ? "Trouver mon idée" : "Question suivante"} <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        )}

        {phase === "idea" && idea && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-primary/40 bg-rose-pale/40 p-4">
              <p className="font-display text-lg leading-snug text-primary" data-testid="story-idea-title">{idea.titre || "Ton histoire"}</p>
              {idea.angle && <p className="mt-2 text-sm text-foreground">{idea.angle}</p>}
            </div>
            <p className="text-xs text-muted-foreground">Ton histoire part avec : le contenu racontera ce que tu as vécu, avec tes mots.</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <Button type="button" variant="ghost" onClick={() => { setIndex(questions.length - 1); setPhase("questions"); }}>
                Modifier mes réponses
              </Button>
              <Button
                type="button"
                className="gap-2"
                data-testid="story-keep"
                onClick={() => { onKeep(storyIdeaText(idea) || filled()[0]?.answer || "", filled()); onOpenChange(false); }}
              >
                Garder cette idée <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
