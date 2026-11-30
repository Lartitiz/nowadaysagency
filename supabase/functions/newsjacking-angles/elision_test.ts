import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { elider } from "./elision.ts";

Deno.test("élision : te/me devant une voyelle, rien d'autre", () => {
  assertEquals(elider("Qu'est-ce qu'elle te inspire ?"), "Qu'est-ce qu'elle t'inspire ?");
  assertEquals(elider("Ça me étonne, et toi ?"), "Ça m'étonne, et toi ?");
  assertEquals(elider("Cette idée te fait dire quoi ?"), "Cette idée te fait dire quoi ?");
  assertEquals(elider("Qu'est-ce que ça te hante ?"), "Qu'est-ce que ça te hante ?");
});
