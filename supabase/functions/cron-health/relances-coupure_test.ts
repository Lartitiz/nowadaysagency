// Ligne « ⚡ Carrousels relancés après coupure » du bilan du lundi.
//   deno test --no-check --no-lock --allow-env --allow-read --node-modules-dir=none supabase/functions/cron-health/relances-coupure_test.ts
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { relancesCoupure } from "./relances-coupure.ts";

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 14, 9);
const at = (days: number) => new Date(now - days * DAY).toISOString();
const relance = (user_id: string | null, days: number, issue: string, message: string | null = null) =>
  ({ user_id, created_at: at(days), payload: { fonction: "carousel-ai", issue, message } });

Deno.test("relances : semaine sans coupure → 0, pas d'alerte", () => {
  assertEquals(relancesCoupure([], { isClient: () => true, now }), {
    relances: 0, reussies: 0, ratees: 0, annulees: 0, comptes: 0, clientes: 0, alerte: false, derniere_ratee: null,
  });
});

Deno.test("relances : 3 relances réussies → pas encore d'alerte, la 4e la déclenche", () => {
  const trois = [relance("a", 1, "reussie"), relance("a", 2, "reussie"), relance("demo", 3, "reussie")];
  const out = relancesCoupure(trois, { isClient: (id) => id !== "demo", now });
  assertEquals([out.relances, out.comptes, out.clientes, out.alerte], [3, 2, 1, false]);
  assertEquals(relancesCoupure([...trois, relance("b", 4, "reussie")], { isClient: () => true, now }).alerte, true);
});

Deno.test("relances : une seule relance ratée suffit à alerter, la plus récente est citée", () => {
  const out = relancesCoupure([
    relance("a", 5, "ratee", "ancienne"),
    relance("a", 1, "ratee", "Le serveur a interrompu la génération avant la fin. Réessaie."),
    relance("b", 2, "annulee"),
    relance("c", 9, "ratee", "hors fenêtre"),
  ], { isClient: () => true, now });
  assertEquals([out.relances, out.ratees, out.annulees, out.alerte], [3, 2, 1, true]);
  assertEquals(out.derniere_ratee, { date: at(1).slice(0, 10), message: "Le serveur a interrompu la génération avant la fin. Réessaie." });
});
