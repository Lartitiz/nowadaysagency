import { useEffect, useRef, useState } from "react";
import ErrorWithRetry from "@/components/ErrorWithRetry";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { streamContentCoaching } from "@/lib/content-coaching-stream";
import { useWorkspaceId, useWorkspaceReady } from "@/hooks/use-workspace-query";
import CoachingShell from "@/components/coaching/CoachingShell";
import { Button } from "@/components/ui/button";
import { TextareaWithVoice as Textarea } from "@/components/ui/textarea-with-voice";
import { ArrowRight, RefreshCw, Bookmark, BookmarkCheck, Loader2, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { nextMarronniers } from "@/lib/marronniers";
import { normalizeFormat } from "@/lib/format-normalizer";
import { ideaSpring, ideaToEditorialBrief, parseDeepIdea, type DeepIdea, type IdeaSource } from "../../../supabase/functions/_shared/ideas/contract";

export interface CoachingSelection { subject: string; format: string; objective: string; canal?: string; carouselSubMode?: "text" | "photo" | "mix" | "pure_photo"; editorialAngle?: string }
interface Props { open: boolean; onOpenChange: (open: boolean) => void; onSelect?: (data: CoachingSelection) => void; onNewsjackingRedirect?: () => void; initialChannel?: string | null; initialFormat?: string | null }
interface Preferences { objectif: string; sujet: string; canal: string; format: string; activity: string; carouselSubMode: "text" | "photo" | "mix" | "pure_photo" }
interface Card { id: string; idea: DeepIdea; saved?: boolean; slot?: number }
/** Le ressort de l'idée, en pastille au-dessus du titre (rien pour les idées d'avant les ressorts). */
function SpringBadge({ spring }: { spring?: string }) {
  const s = ideaSpring(spring);
  return s ? <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-secondary-foreground"><span aria-hidden="true">{s.emoji}</span>{s.label}</span> : null;
}
/** An idea still being written: its piste first, then its text as it grows. */
interface Draft { piste?: string; spring?: string; fields?: { subject?: string; insight?: string; mechanism?: string; reader_benefit?: string } }
interface Selection { cards: Card[]; preferences: Preferences; history: Array<{ subject: string; insight: string; feedback?: string; spring?: string }>; research_status?: string; needs_activity?: boolean; incomplete?: string }
/** Ideas shown while the selection is still being written (they arrive one by one). */
interface Progress { stage: "preparation" | "research" | "writing"; cards: Card[]; drafts?: Record<number, Draft> }
const STAGE_LABELS: Record<Progress["stage"], string> = { preparation: "Je cherche des pistes dans ton activité…", research: "Je vérifie quelques points…", writing: "J'écris tes idées…" };
const CHANNELS = [{ id: "instagram", label: "Instagram" }, { id: "linkedin", label: "LinkedIn" }, { id: "pinterest", label: "Pinterest" }, { id: "newsletter", label: "Newsletter" }];
const FORMATS: Record<string, Array<{ id: string; label: string }>> = {
  instagram: [{ id: "post", label: "Post" }, { id: "carousel", label: "Carrousel" }, { id: "reel", label: "Reel" }, { id: "story", label: "Story" }],
  linkedin: [{ id: "linkedin", label: "Post" }, { id: "carousel", label: "Carrousel" }, { id: "reel", label: "Vidéo" }],
  pinterest: [{ id: "pinterest", label: "Épingle texte" }, { id: "pinterest_visual", label: "Épingle visuelle" }],
  newsletter: [{ id: "newsletter", label: "Newsletter" }],
};
const stableJson = (value: unknown): string => JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
const OBJECTIVES = [{ id: "auto", label: "Selon l'idée" }, { id: "inspirer", label: "Inspirer" }, { id: "eduquer", label: "Éduquer" }, { id: "vendre", label: "Vendre" }, { id: "creer_du_lien", label: "Créer du lien" }];

export default function ContentCoachingDialog(props: Props) {
  const { user } = useAuth();
  const workspace = useWorkspaceId();
  const ready = useWorkspaceReady();
  // Remount local fields on every account/workspace transition. Results
  // live in a scoped query cache; switching A → B → A never accepts B's callback.
  if (!user || !ready) return null;
  return <ScopedCoach key={`${user.id}:${workspace}`} {...props} userId={user.id} workspace={workspace} />;
}

function ScopedCoach({ open, onOpenChange, onSelect, initialChannel, initialFormat, userId, workspace }: Props & { userId: string; workspace: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const queryKey = ["direct-content-ideas-v2", userId, workspace];
  const storageKey = queryKey.join(":");
  const progressKey = [...queryKey, "progress"];
  const progress = useQuery<Progress | null>({ queryKey: progressKey, queryFn: () => null, initialData: null, enabled: false, staleTime: Infinity, gcTime: 60 * 60 * 1000 }).data;
  const cached = queryClient.getQueryData<Selection>(queryKey) || (() => {
    try { const entry = JSON.parse(sessionStorage.getItem(storageKey) || "null"); return entry?.expires > Date.now() && Array.isArray(entry.data?.cards) ? entry.data as Selection : undefined; } catch { return undefined; }
  })();
  const [preferences, setPreferences] = useState<Preferences>(cached?.preferences || { objectif: "auto", sujet: "", canal: initialChannel || "auto", format: normalizeFormat(initialFormat) || "auto", activity: "", carouselSubMode: "text" });
  useEffect(() => {
    if (open && initialChannel) setPreferences(p => ({ ...p, canal: initialChannel, format: normalizeFormat(initialFormat) || (p.canal === initialChannel ? p.format : "auto") }));
  }, [open, initialChannel, initialFormat]);
  const [refining, setRefining] = useState<string | null>(null);
  const [precision, setPrecision] = useState("");
  /** Réponses de la cliente aux questions des idées (par carte). */
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [saving, setSaving] = useState<string | null>(null);
  const savingRef = useRef(new Set<string>());
  const [failure, setFailure] = useState<string | null>(null);
  const alive = useRef(true), visible = useRef(open);
  visible.current = open;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const request = async (prefs: Preferences, previous?: Selection, card?: Card): Promise<Selection> => {
    const history = previous?.history || [];
    // Ideas are shown as soon as each one is written (kept in the query cache, so
    // closing and reopening the window during the generation keeps them).
    let streamed: Card[] = [];
    const show = (next: Progress | null) => queryClient.setQueryData<Progress | null>(progressKey, next);
    const now = () => queryClient.getQueryData<Progress | null>(progressKey);
    const current = () => now()?.cards || streamed;
    const drafts = () => now()?.drafts || {};
    show({ stage: "preparation", cards: [] });
    const savedIds = () => new Set(current().filter(c => c.saved).map(c => c.id));
    const withHistory = (cards: Card[]) => [...history, ...cards.map(c => ({ subject: c.idea.subject, insight: c.idea.insight, spring: c.idea.spring }))].slice(-24);
    let data: any;
    try {
      data = await streamContentCoaching({
        answers: { ...prefs, ton_envie: "auto", content_type: "auto" },
        workspace_id: workspace !== userId ? workspace : undefined,
        upcoming_marronniers: nextMarronniers(new Date(), 3).map(o => ({ label: o.marronnier.label, date: o.date.toISOString().slice(0, 10) })),
        previous_ideas: history.slice(-24), deepen_idea: card?.idea, refinement: card ? precision : undefined,
      }, event => {
        if (event.type === "stage") { show({ stage: event.stage, cards: current(), drafts: drafts() }); return; }
        if (card) return;
        if (event.type === "draft") {
          const { [event.slot]: _old, ...others } = drafts();
          if (current().some(c => c.slot === event.slot)) return;
          show({ stage: now()?.stage || "preparation", cards: current(), drafts: event.gone ? others : { ...others, [event.slot]: { piste: event.piste, spring: event.spring, fields: event.fields } } });
          return;
        }
        const raw = event.idea as DeepIdea;
        const idea = parseDeepIdea(raw, raw?.sources as IdeaSource[]);
        if (!idea || current().some(c => c.idea.subject === idea.subject)) return;
        streamed = [...current(), { id: crypto.randomUUID(), idea, slot: event.slot }];
        const { [event.slot ?? -1]: _done, ...left } = drafts();
        show({ stage: "writing", cards: streamed, drafts: left });
      }, 200000); // preparation60 + research25 + parallel selection90 (+ rare reserve), with transport margin
    } catch (error) {
      // Ideas already shown stay usable even if the rest of the selection failed.
      const saved = savedIds();
      const arrived = current().map(c => saved.has(c.id) ? { ...c, saved: true } : c);
      show(null);
      if (!card && arrived.length) return { cards: arrived, preferences: prefs, history: withHistory(arrived), incomplete: `Seulement ${arrived.length} idée${arrived.length > 1 ? "s" : ""} sur 4 a pu être préparée${arrived.length > 1 ? "s" : ""}. « D'autres idées » relance une sélection complète.` };
      throw error;
    }
    const arrived = current(), saved = savedIds();
    show(null);
    if (data?.needs_activity) return { cards: [], preferences: prefs, history, needs_activity: true };
    if (data?.version !== 2 || !Array.isArray(data.ideas)) throw new Error("La nouvelle sélection n'est pas disponible. Réessaie dans un instant.");
    const cards: Card[] = data.ideas.map((raw: DeepIdea) => {
      const idea = parseDeepIdea(raw, raw.sources as IdeaSource[]);
      if (!idea) throw new Error("Une idée reçue est incomplète. Réessaie.");
      // Same card (same id, same "Gardée" state) as the one already shown.
      const id = arrived.find(c => c.idea.subject === idea.subject)?.id || crypto.randomUUID();
      const slot = arrived.find(c => c.id === id)?.slot;
      return saved.has(id) ? { id, idea, saved: true, slot } : { id, idea, slot };
    });
    // Keep the places the ideas took on screen while they were written.
    if (!card) cards.sort((a, b) => (a.slot ?? 9) - (b.slot ?? 9));
    if (cards.length !== (card ? 1 : 4)) throw new Error("La sélection reçue est incomplète. Tes idées précédentes sont conservées.");
    return { cards: card ? previous!.cards.map(c => c.id === card.id ? cards[0] : c) : cards, preferences: prefs,
      history: withHistory(cards), research_status: data.research_status };
  };
  const query = useQuery({ queryKey, queryFn: () => request(preferences), initialData: cached, enabled: open, staleTime: Infinity, gcTime: 60 * 60 * 1000,
    retry: false, retryOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: false, refetchOnMount: false });
  const selection = query.data;
  useEffect(() => {
    if (!selection) return;
    try { sessionStorage.setItem(storageKey, JSON.stringify({ expires: Date.now() + 24 * 60 * 60 * 1000, data: selection })); } catch { /* Session cache is optional; query data remains available. */ }
  }, [selection, storageKey]);
  const loading = query.isFetching || !!busy;
  const generate = async (card?: Card) => {
    if (busyRef.current || query.isFetching) return;
    busyRef.current = true; setBusy(card?.id || "all"); setFailure(null);
    try {
      const next = await request(preferences, selection, card);
      queryClient.setQueryData(queryKey, next);
      if (alive.current) { setRefining(null); setPrecision(""); }
    } catch (e) { if (alive.current) setFailure(e instanceof Error ? e.message : "Impossible de préparer les idées. Réessaie."); }
    finally { busyRef.current = false; if (alive.current) setBusy(null); }
  };
  const save = async (card: Card) => {
    if (card.saved || savingRef.current.has(card.id)) return;
    savingRef.current.add(card.id); setSaving(card.id);
    const payload = { id: card.id, user_id: userId, workspace_id: workspace !== userId ? workspace : null, titre: card.idea.subject,
      angle: ideaToEditorialBrief(card.idea, answers[card.id]), format: normalizeFormat(preferences.format), canal: preferences.canal === "auto" ? null : preferences.canal,
      objectif: card.idea.objective_tag, type: "idea", status: "to_explore", notes: card.idea.mechanism,
      personal_elements: JSON.parse(JSON.stringify({ editorial_brief: card.idea, carousel_sub_mode: preferences.carouselSubMode, ...(answers[card.id]?.trim() ? { answer: answers[card.id].trim() } : {}) })), source_module: "content_coaching" };
    try {
      const { data, error } = await supabase.from("saved_ideas").insert(payload).select("id").single();
      if (error) {
        // Lost acknowledgement: reconcile the same UUID before any retry. Never
        // replace an existing row or create a new UUID for the same saved card.
        const receipt = await supabase.from("saved_ideas").select("id,user_id,workspace_id,titre,angle,format,canal,objectif,notes,personal_elements").eq("id", card.id).maybeSingle();
        if (receipt.error || !receipt.data || receipt.data.user_id !== userId || receipt.data.workspace_id !== payload.workspace_id || receipt.data.titre !== payload.titre || receipt.data.angle !== payload.angle || receipt.data.format !== payload.format || receipt.data.canal !== payload.canal || receipt.data.objectif !== payload.objectif || receipt.data.notes !== payload.notes || stableJson(receipt.data.personal_elements) !== stableJson(payload.personal_elements)) throw error;
      } else if (data?.id !== card.id) throw new Error("Sauvegarde non confirmée");
      queryClient.setQueryData<Selection>(queryKey, prev => prev ? { ...prev, cards: prev.cards.map(c => c.id === card.id ? { ...c, saved: true } : c) } : prev);
      queryClient.setQueryData<Progress | null>(progressKey, prev => prev ? { ...prev, cards: prev.cards.map(c => c.id === card.id ? { ...c, saved: true } : c) } : prev);
      queryClient.invalidateQueries({ queryKey: ["saved-ideas"] });
      if (alive.current && visible.current) toast.success("Idée et analyse gardées dans Mes idées.");
    } catch { if (alive.current && visible.current) toast.error("La sauvegarde n'a pas été confirmée. Tu peux réessayer sans créer de doublon."); }
    finally { savingRef.current.delete(card.id); if (alive.current) setSaving(null); }
  };
  const create = (card: Card) => {
    const format = normalizeFormat(preferences.format) || "";
    const data: CoachingSelection = { subject: card.idea.subject, format, objective: card.idea.objective_tag,
      canal: preferences.canal === "auto" ? undefined : preferences.canal,
      carouselSubMode: format === "carousel" ? preferences.carouselSubMode : undefined, editorialAngle: ideaToEditorialBrief(card.idea, answers[card.id]) };
    if (onSelect) onSelect(data);
    else { const params = new URLSearchParams({ sujet: data.subject, format, objectif: data.objective, angle: data.editorialAngle!, ...(data.canal ? { canal: data.canal } : {}) }); navigate(`/creer?${params}`); }
    onOpenChange(false);
  };
  const error = failure || (query.error instanceof Error ? query.error.message : null);
  // While a new selection is being written, its first ideas replace the previous ones.
  const arriving = loading && busy !== null && busy !== "all" ? [] : loading ? progress?.cards || [] : [];
  const drafts = loading && (busy === null || busy === "all") ? progress?.drafts || {} : {};
  // Each of the 4 places shows its finished idea, or the one being written.
  const places = [0, 1, 2, 3].map(slot => arriving.find(c => c.slot === slot) || (drafts[slot] ? { slot, draft: drafts[slot] } : null)).filter(Boolean) as Array<Card | { slot: number; draft: Draft }>;
  const shown: Array<Card | { slot: number; draft: Draft }> = [...places, ...arriving.filter(c => c.slot === undefined)];
  const live = shown.length > 0;
  const cards = live ? shown : selection?.cards || [];
  const status = loading && <div role="status" className="rounded-xl bg-muted/40 p-4 flex gap-3 items-start"><Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" /><div><p className="text-sm font-medium">{busy && busy !== "all" ? "L'analyse de cette idée est en cours…" : arriving.length >= 4 ? "Tes 4 idées sont prêtes." : arriving.length ? `${arriving.length} idée${arriving.length > 1 ? "s" : ""} sur 4 prête${arriving.length > 1 ? "s" : ""}, la suite arrive…` : STAGE_LABELS[progress?.stage || "preparation"]}</p><p className="text-xs text-muted-foreground mt-1">{arriving.length ? "Tu peux déjà créer ou garder les idées affichées." : live ? "Tes idées s'écrivent sous tes yeux. Tu peux refermer cette fenêtre et revenir." : "Chaque idée s'affiche dès qu'elle est prête. Tu peux refermer cette fenêtre et revenir."}</p></div></div>;
  const controlClass = "w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm";
  return <CoachingShell open={open} onOpenChange={onOpenChange} title="Trouver une idée" description="Des pistes pensées pour ton activité, avec de quoi les développer." emoji="💡">
    <div className="space-y-5">
      <details className="rounded-xl border border-border p-3">
        <summary className="cursor-pointer text-sm font-medium flex items-center gap-2"><SlidersHorizontal className="h-4 w-4" /> Une envie précise ? <span className="text-muted-foreground font-normal">Facultatif</span></summary>
        <div className="mt-4 space-y-3">
          <label className="block text-sm">Un sujet, une offre ou une contrainte
            <Textarea value={preferences.sujet} onChange={e => setPreferences(p => ({ ...p, sujet: e.target.value }))} maxLength={1500} rows={2} placeholder="Tu peux laisser ce champ vide." />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-sm">Objectif<select className={controlClass} value={preferences.objectif} onChange={e => setPreferences(p => ({ ...p, objectif: e.target.value }))}>{OBJECTIVES.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
            <label className="text-sm">Canal<select className={controlClass} value={preferences.canal} onChange={e => setPreferences(p => ({ ...p, canal: e.target.value, format: "auto" }))}><option value="auto">À choisir ensuite</option>{CHANNELS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
            {preferences.canal !== "auto" && <label className="text-sm">Format<select className={controlClass} value={preferences.format} onChange={e => setPreferences(p => ({ ...p, format: e.target.value }))}><option value="auto">À choisir ensuite</option>{FORMATS[preferences.canal]?.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</select></label>}
            {preferences.format === "carousel" && <label className="text-sm">Type de carrousel<select className={controlClass} value={preferences.carouselSubMode} onChange={e => setPreferences(p => ({ ...p, carouselSubMode: e.target.value as Preferences["carouselSubMode"] }))}><option value="text">Texte</option><option value="photo">Photos avec texte</option><option value="mix">Texte et photos</option><option value="pure_photo">Photos seules</option></select></label>}
          </div>
          <Button variant="outline" disabled={loading} onClick={() => generate()}>Proposer avec ces préférences</Button>
        </div>
      </details>
      {selection?.needs_activity && <div className="space-y-3"><p className="text-sm">Pour te proposer des idées adaptées, décris simplement ton activité et à qui tu t'adresses.</p><label className="block text-sm">Ton activité<Textarea value={preferences.activity} onChange={e => setPreferences(p => ({ ...p, activity: e.target.value }))} maxLength={500} rows={3} /></label><Button disabled={loading || !preferences.activity.trim()} onClick={() => generate()}>Trouver mes idées</Button></div>}
      {!live && status}
      {error && <ErrorWithRetry error={error} where="dashboard.content-coaching" onRetry={loading ? undefined : () => generate()} className="rounded-xl border border-destructive/30 p-4 space-y-3" />}
      {!!cards.length && <>
        {!live && <p className="text-sm text-muted-foreground">{cards.length > 1 && cards.every(c => "idea" in c && ideaSpring(c.idea.spring)) ? `${cards.length} idées, ${cards.length} façons de toucher.` : `${cards.length} idées pour commencer.`} Le format se choisit ensuite.</p>}
        {!live && selection?.incomplete && <p className="text-xs text-muted-foreground">{selection.incomplete}</p>}
        {!live && selection?.research_status === "unavailable" && <p className="text-xs text-muted-foreground">La recherche externe n'a pas abouti. Les propositions s'appuient sur ton activité ; les points à vérifier sont indiqués.</p>}
        <div className="space-y-4">{cards.map(card => "draft" in card ? <DraftCard key={`draft-${card.slot}`} draft={card.draft} writing={progress?.stage === "writing"} /> : <article key={card.id} className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3">
          <SpringBadge spring={card.idea.spring} />
          <h3 className="font-display text-lg leading-snug text-foreground break-words">{card.idea.subject}</h3>
          {/* Loom du 30/11/2026 : la question vient AVANT l'analyse, qui s'écrit autour de ta réponse. */}
          {card.idea.ask && <div className="rounded-xl border-2 border-dashed border-secondary bg-muted/60 p-3 space-y-1.5">
            <p className="text-sm font-semibold text-secondary-foreground">Il me faut ta vraie réponse</p>
            <label className="block text-sm text-muted-foreground">Je n'invente rien à ta place. {card.idea.ask.question}
              <Textarea value={answers[card.id] || ""} onChange={e => setAnswers(a => ({ ...a, [card.id]: e.target.value }))} maxLength={1000} rows={2} placeholder={card.idea.ask.placeholder || "Ta réponse en une ou deux phrases"} className="mt-1.5 bg-background text-foreground" /></label>
          </div>}
          <p className="text-sm leading-relaxed">{card.idea.insight}</p>
          <p className="text-sm text-muted-foreground leading-relaxed">{card.idea.reader_benefit}</p>
          {card.idea.share_reason && <p className="flex gap-2 rounded-xl bg-accent/30 px-3 py-2 text-sm leading-relaxed"><span aria-hidden="true">💌</span><span><strong>Pourquoi on l'enverra : </strong>{card.idea.share_reason}</span></p>}
          <details className="text-sm"><summary className="cursor-pointer font-medium text-primary">Voir l'analyse et le développement</summary><div className="mt-3 space-y-3 leading-relaxed">
            <p>{card.idea.mechanism}</p><ol className="list-decimal pl-5 space-y-1">{card.idea.outline.map((line, i) => <li key={i}>{line}</li>)}</ol>
            <p><strong>Pour l'illustrer : </strong>{card.idea.example}</p><p><strong>La nuance : </strong>{card.idea.nuance}</p>
            {card.idea.analogy && <p><strong>Le rapprochement : </strong>{card.idea.analogy.mapping}<br /><strong>Sa limite : </strong>{card.idea.analogy.limit}</p>}
            <p className="text-muted-foreground">{card.idea.grounding}</p>
            {card.idea.sources.map(s => <p key={s.id} className="text-xs break-words"><a href={s.url} target="_blank" rel="noopener noreferrer" className="underline">{s.title}</a> — {s.claim}<br />Consultée le {s.accessed_at}</p>)}
            {!!card.idea.to_verify.length && <div><strong>À confirmer avant publication</strong><ul className="list-disc pl-5">{card.idea.to_verify.map((v, i) => <li key={i}>{v}</li>)}</ul></div>}
          </div></details>
          <div className="flex flex-wrap gap-2 pt-1"><Button disabled={(loading && !arriving.includes(card)) || (!!card.idea.ask && !answers[card.id]?.trim())} onClick={() => create(card)} className="gap-2">{card.idea.ask ? "Créer avec ma réponse" : "Créer"} <ArrowRight className="h-4 w-4" /></Button>
            <Button variant="outline" disabled={card.saved || saving === card.id} onClick={() => save(card)} className="gap-1.5">{saving === card.id ? <Loader2 className="h-4 w-4 animate-spin" /> : card.saved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}{card.saved ? "Gardée" : "Garder"}</Button>
            <Button variant="ghost" disabled={loading} onClick={() => { setRefining(refining === card.id ? null : card.id); setPrecision(""); }}>Creuser</Button></div>
          {refining === card.id && <div className="space-y-2 border-t pt-3"><label className="block text-sm">Une précision à ajouter ? (facultatif)<Textarea value={precision} onChange={e => setPrecision(e.target.value)} maxLength={1000} rows={2} placeholder="Par exemple : montrer ce que cela change dans la pratique." /></label><Button variant="outline" disabled={loading} onClick={() => generate(card)}>Approfondir cette idée</Button></div>}
        </article>)}</div>
        {live && status}
        <Button variant="outline" disabled={loading} onClick={() => generate()} className="w-full gap-2"><RefreshCw className="h-4 w-4" /> D'autres idées</Button>
        <p className="text-xs text-muted-foreground">Une nouvelle sélection ou un approfondissement utilise 1 crédit. Rouvrir ces idées et les garder ne consomme pas de crédit.</p>
      </>}
    </div>
  </CoachingShell>;
}

/** An idea still being written: the piste, then its text as it grows (no buttons yet). */
function DraftCard({ draft, writing }: { draft: Draft; writing: boolean }) {
  const f = draft.fields || {};
  return <article aria-busy="true" className="min-w-0 rounded-2xl border border-dashed border-border bg-card/60 p-4 sm:p-5 space-y-3">
    <SpringBadge spring={draft.spring} />
    <p className="text-xs font-medium text-primary flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" />{f.subject ? "En cours d'écriture…" : writing ? "J'écris l'idée…" : "Piste trouvée"}</p>
    <h3 className={`font-display text-lg leading-snug break-words ${f.subject ? "text-foreground" : "text-muted-foreground"}`}>{f.subject || draft.piste}</h3>
    {f.insight && <p className="text-sm leading-relaxed">{f.insight}</p>}
    {/* 30/11/2026 : plus le brouillon brut de l'explication (« 1) Ce public… ») pendant l'écriture. */}
    {f.reader_benefit && <p className="text-sm text-muted-foreground leading-relaxed">{f.reader_benefit}</p>}
  </article>;
}
