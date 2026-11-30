/**
 * Validation de CONTENU d'un .pptx téléchargé (jszip) — le nom de fichier ne
 * suffit pas : les bugs d'export HTML→PPTX (html2canvas) produisent des fichiers
 * qui s'ouvrent mais sont faux (fonds vides, calque texte perdu, labels
 * techniques « Slide N » — cf. régressions corrigées en #415/#420).
 *
 * Vérifie : zip valide, nombre de slides, une image de fond par slide et non
 * quasi-vide, présence de texte éditable, absence de label technique.
 *
 * « Fond raté » se mesure par le TAUX D'ENCRE (fraction de pixels qui diffèrent
 * du fond dominant), pas par la taille du fichier. Le poids en octets est un
 * mauvais juge : un carrousel « texte d'abord » a des fonds volontairement
 * épurés (fond transparent/uni + un peu de texte) qui compressent à ~3 Ko en
 * PNG — c'est SAIN. À l'inverse une capture ratée (html2canvas a rendu du vide)
 * est parfaitement uniforme (0 % d'encre) tout en pouvant peser 5–9 Ko. Seul le
 * taux d'encre sépare les deux : ~0 % = raté, tout contenu réel est bien au-dessus.
 *
 * Cas à part : une couche raster DOMINÉE par la transparence est LÉGITIME dans
 * l'export hybride — quand le décor d'une slide est reposé en natif (fond <p:bg>
 * solidFill + cartes/textes natifs, ex. dark box ou fond crème), la couche
 * « middle » ne peint qu'un décor épars par-dessus (souvent quelques pixels : une
 * pilule, un trait). Le vrai fond n'est PAS cette image → jamais un « fond raté »,
 * même s'il reste un petit reliquat opaque. Le verdict ne s'applique qu'aux images
 * dont le fond DOMINANT est OPAQUE et uniforme (constat du 12/07 puis du 13/07 sur
 * perf-carousel : image-3-1 = 99,94 % transparente + une box de schéma = 0,06 %
 * d'encre était flaggée à tort ; l'exclusion #549 ne couvrait que le 100 % transp.).
 */
import * as fs from "fs";
import JSZip from "jszip";

/**
 * En dessous de ce taux d'encre, l'image est considérée uniforme (capture
 * ratée). Une capture vide est à 0 % pile ; le moindre texte réel dépasse ~0,3 %
 * — le seuil laisse donc une marge confortable des deux côtés.
 */
const FLAT_INK_RATIO = 0.001;
/** Écart par canal (0-255) au-delà duquel un pixel compte comme « encre » (≠ fond). */
const INK_DELTA = 24;
/**
 * Nombre de couleurs EXACTES distinctes en dessous duquel une image uniforme est
 * un vrai APLAT (capture ratée). Discrimine mesuré (17/07) : capture blanche
 * html2canvas ≈ 1-3 couleurs ; texture papier de marque = 68 (grain réel) — cette
 * dernière est légitimement « sans encre » (0 %) mais n'est PAS une capture vide.
 */
const FLAT_MAX_COLORS = 24;
/**
 * Part de pixels pleinement opaques en dessous de laquelle l'image n'est pas un
 * FOND mais un VOILE flottant : mesuré 17/07, le voile #1C1C20 (alpha 0,30→0,65)
 * resté seul après disparition de la texture = 0 % d'opaque, contre 96 % pour une
 * vraie texture de fond.
 */
const VEIL_MAX_OPAQUE_RATIO = 0.02;
/**
 * Contraste maximal (ratio WCAG) entre la dominante d'un voile et le fond natif
 * <p:bg> de sa slide pour les juger « du même ton ». Mesuré : 14/09 voile #1A050D
 * sur 1A050D = 1,0 ; 27/09 voile #40081F (dégradé vers le bordeaux) sur 1A050D =
 * 1,2 ; bug #575 voile #1C1C20 sur fond CLAIR ≈ 15. Un écart par canal
 * (INK_DELTA) était trop étroit : il flaggait un dégradé sombre sur fond sombre.
 * 30/11/2026 : voile bordeaux plus franc (dominante ~#73003C, alpha 0,58→0,72) sur
 * 1A050D = 1,7 ; le composé reste sombre (texte FFECF0 à 13,6:1 au plus clair),
 * le seuil à 1,5 le flaggait à tort → 2. Le bug #575 reste très au-delà.
 */
const VEIL_SAME_TONE_MAX_CONTRAST = 2;

function relLuminance([r, g, b]: readonly number[]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(a: readonly number[], b: readonly number[]): number {
  const [hi, lo] = [relLuminance(a), relLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Mesures d'un raster décodé (cf. inkRatio). */
interface RasterStats {
  /** Fraction de pixels « encre » (≠ couleur dominante). */
  ink: number;
  /** Couleurs exactes distinctes rencontrées (plafonné — sert de seuil, pas de compte). */
  colors: number;
  /** Fraction de pixels pleinement opaques (alpha > 250). */
  opaqueRatio: number;
  /** Couleur dominante (non transparente), canaux 0-255 quantifiés par pas de 8. */
  dominant: [number, number, number];
}

export interface PptxReport {
  slideCount: number;
  mediaCount: number;
  /** Taille de la plus petite image embarquée (octets) — diagnostic seulement. */
  mediaMinBytes: number;
  /**
   * Plus faible taux d'encre parmi les images décodées (−1 si aucune décodée).
   * Les couches à fond dominant transparent (overlay hybride légitime) sont exclues.
   */
  mediaMinInk: number;
  /** Tous les runs de texte (<a:t>) du document. */
  texts: string[];
  /** Défauts détectés — vide = PPTX sain. */
  problems: string[];
}

/**
 * Taux d'encre d'un PNG : fraction de pixels qui diffèrent nettement de la
 * couleur de fond dominante. Retourne −1 si l'image n'est pas décodable (module
 * absent ou format inattendu) pour laisser l'appelant retomber sur une heuristique,
 * et −2 si le fond DOMINANT de l'image est transparent — couche overlay légitime
 * de l'export hybride (le vrai fond est natif <p:bg>), à ne pas juger comme un
 * fond, même s'il subsiste un petit reliquat opaque (pilule, trait).
 */
async function inkRatio(buf: Buffer): Promise<number | RasterStats> {
  let decode: (b: Uint8Array) => { width: number; height: number; data: ArrayLike<number>; channels: number; depth: number };
  try {
    // fast-png : décodeur PNG pur-JS, déclaré en dependencies (#681).
    ({ decode } = await import("fast-png"));
  } catch {
    return -1;
  }
  let img: ReturnType<typeof decode>;
  try {
    img = decode(buf);
  } catch {
    return -1;
  }
  const { width, height, data, channels, depth } = img;
  if (!width || !height) return -1;
  const scale = depth === 16 ? 1 / 257 : 1; // ramène tout sur 0-255
  // Accès pixel normalisé → [r, g, b, a] sur 0-255, quel que soit le color type.
  const px = (idx: number): [number, number, number, number] => {
    const i = idx * channels;
    if (channels >= 3) {
      const a = channels === 4 ? data[i + 3] * scale : 255;
      return [data[i] * scale, data[i + 1] * scale, data[i + 2] * scale, a];
    }
    const g = data[i] * scale; // 1 = gris, 2 = gris + alpha
    const a = channels === 2 ? data[i + 1] * scale : 255;
    return [g, g, g, a];
  };
  const total = width * height;
  const stride = Math.max(1, Math.round(Math.sqrt(total / 200_000))); // ≤ ~200k échantillons
  // 1re passe : couleur de fond dominante (histogramme quantifié 5 bits/canal ;
  // les pixels quasi transparents forment un seau « T » à part).
  const hist = new Map<number | "T", number>();
  const bucket = (r: number, g: number, b: number, a: number): number | "T" =>
    a < 8 ? "T" : (((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const [r, g, b, a] = px(y * width + x);
      const k = bucket(r, g, b, a);
      hist.set(k, (hist.get(k) ?? 0) + 1);
    }
  }
  let domKey: number | "T" = "T";
  let domN = -1;
  for (const [k, n] of hist) if (n > domN) { domN = n; domKey = k; }
  // Fond DOMINANT transparent = couche overlay hybride : le vrai fond de la slide
  // est reposé en natif (<p:bg> solidFill), cette image ne peint qu'un décor épars
  // par-dessus. Ce n'est pas un fond opaque, donc jamais un « fond raté » — même
  // s'il reste un petit reliquat opaque (constat 13/07 : image-3-1 = 99,94 %
  // transparente + une box de schéma → 0,06 % d'encre, faux positif). Élargit
  // l'exclusion #549, qui n'exemptait que le 100 % transparent.
  if (domKey === "T") return -2;
  const packed = domKey as number;
  const dr = ((packed >> 10) & 31) << 3;
  const dg = ((packed >> 5) & 31) << 3;
  const db = (packed & 31) << 3;
  // 2e passe (fond dominant OPAQUE) : compte les pixels « encre » (≠ fond dominant),
  // et relève de quoi distinguer une capture RATÉE d'un fond légitimement uniforme :
  //  - `colors`  : couleurs exactes distinctes → le grain d'une vraie matière (texture
  //                de marque) vs l'aplat d'une capture blanche ;
  //  - `opaque`  : part de pixels pleinement opaques → un vrai FOND est opaque, un
  //                VOILE resté seul (image dessous disparue) ne l'est jamais.
  let ink = 0;
  let seen = 0;
  let opaque = 0;
  const exact = new Set<number>();
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const [r, g, b, a] = px(y * width + x);
      seen++;
      if (a > 250) opaque++;
      if (a < 8) continue; // pixel transparent sur fond opaque : on ignore
      if (exact.size <= FLAT_MAX_COLORS) exact.add((r << 16) | (g << 8) | b);
      if (Math.max(Math.abs(r - dr), Math.abs(g - dg), Math.abs(b - db)) > INK_DELTA) ink++;
    }
  }
  if (!seen) return -1;
  return { ink: ink / seen, colors: exact.size, opaqueRatio: opaque / seen, dominant: [dr, dg, db] };
}

export async function validatePptx(
  filePath: string,
  opts: { minSlides?: number; expectEditableText?: boolean; backgroundIsDecorative?: boolean } = {},
): Promise<PptxReport> {
  const problems: string[] = [];
  const empty: PptxReport = { slideCount: 0, mediaCount: 0, mediaMinBytes: 0, mediaMinInk: -1, texts: [], problems };

  const buf = fs.readFileSync(filePath);
  if (buf.length < 10_000) problems.push(`fichier suspect (${buf.length} octets)`);

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buf);
  } catch {
    problems.push("le fichier n'est pas un zip/pptx lisible");
    return empty;
  }

  const slideFiles = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  const slideCount = slideFiles.length;
  const minSlides = opts.minSlides ?? 1;
  if (slideCount < minSlides) problems.push(`${slideCount} slide(s) — au moins ${minSlides} attendues`);

  // Média → la slide qui le référence porte-t-elle du texte natif ? Un fond
  // hybride légitimement APLAT (blanc/primaire, tirage normal de l'alternance
  // texture/blanc/primaire) est TOUJOURS coiffé de texte natif ; une vraie capture
  // ratée laisse la slide sans fond ET sans texte. On lit les _rels de chaque slide
  // (Target="../media/xxx") pour savoir quel fond appartient à quelle slide, et si
  // cette slide a du texte. OR-accumulé : un média partagé (logo) est « avec texte »
  // dès qu'une slide porteuse de texte le référence.
  const mediaSlideHasText = new Map<string, boolean>();
  /**
   * Médias peints PAR-DESSUS au moins une autre image de la même slide (ordre
   * de peinture = ordre des <p:pic> dans le XML). Un raster « 100 % voile »
   * est LÉGITIME dans ce cas : il assombrit la photo NATIVE posée dessous
   * (export hybride des carrousels photo) — à ne pas confondre avec le voile
   * orphelin de #575 dont l'image avait réellement disparu.
   */
  const overImageMedia = new Set<string>();
  /**
   * Fond natif UNI (<p:bg> solidFill) de chaque slide qui référence le média.
   * Sert à reconnaître un voile teinté posé sur SON PROPRE fond : la racine
   * annotée `data-pptx-shape="background"` part en <p:bg>, le dégradé
   * semi-transparent qui l'habillait reste dans le raster (14/09).
   */
  const mediaNativeBg = new Map<string, [number, number, number][]>();
  /** Piles d'images par slide, pour le test « photo occultée » (géométrie EMU). */
  const slidePicStacks: { n: string; pics: { media: string; fullSlide: boolean }[] }[] = [];
  const presXml = zip.files["ppt/presentation.xml"]
    ? await zip.files["ppt/presentation.xml"].async("string")
    : "";
  const sldSz = presXml.match(/<p:sldSz[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/);
  const sldW = sldSz ? Number(sldSz[1]) : 0;
  const sldH = sldSz ? Number(sldSz[2]) : 0;
  for (const s of slideFiles) {
    const n = s.match(/slide(\d+)\.xml$/)?.[1];
    if (!n) continue;
    const relFile = zip.files[`ppt/slides/_rels/slide${n}.xml.rels`];
    if (!relFile) continue;
    const slideXml = await zip.files[s].async("string");
    const hasText = [...slideXml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].some((mt) => mt[1].trim().length > 0);
    const relXml = await relFile.async("string");
    const bgHex = slideXml.match(/<p:bg>[\s\S]*?<a:solidFill><a:srgbClr val="([0-9A-Fa-f]{6})"/)?.[1];
    const ridToMedia = new Map<string, string>();
    for (const rm of relXml.matchAll(/Id="(rId\d+)"[^>]*Target="[^"]*\/media\/([^"]+)"/g)) {
      ridToMedia.set(rm[1], rm[2]);
      const base = rm[2];
      mediaSlideHasText.set(base, (mediaSlideHasText.get(base) ?? false) || hasText);
      if (bgHex) {
        const rgb: [number, number, number] = [0, 2, 4].map((i) => parseInt(bgHex.slice(i, i + 2), 16)) as [number, number, number];
        mediaNativeBg.set(base, [...(mediaNativeBg.get(base) ?? []), rgb]);
      }
    }
    const pics: { media: string; fullSlide: boolean }[] = [];
    // Parcours du spTree DANS L'ORDRE DE PEINTURE, images ET formes mêlées :
    // l'occultation d'une photo se juge sur ce qui est posé APRÈS elle, quelle
    // que soit sa nature (cf. « forme opaque » plus bas).
    const isFullSlide = (frag: string) => {
      const off = frag.match(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/);
      const ext = frag.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/);
      return (
        !!off && !!ext && sldW > 0 && sldH > 0 &&
        Number(ext[1]) >= sldW * 0.95 && Number(ext[2]) >= sldH * 0.95 &&
        Math.abs(Number(off[1])) <= sldW * 0.03 && Math.abs(Number(off[2])) <= sldH * 0.03
      );
    };
    for (const em of slideXml.matchAll(/<p:(pic|sp)>[\s\S]*?<\/p:\1>/g)) {
      const frag = em[0];
      if (em[1] === "sp") {
        // FORME opaque pleine slide posée par-dessus une photo : même occultation
        // qu'un raster, mais invisible au test « photo occultée » qui ne regarde
        // que les images. Le piège est réel — les shapes structurels de l'export
        // hybride sont posés APRÈS les photos natives (c'est pourquoi le prompt
        // interdit d'annoter data-pptx-shape un élément qui contient une photo).
        if (pics.length === 0) continue;
        if (/<a:t>/.test(frag)) continue; // porte du texte → bloc de texte, pas un aplat
        // Remplissage du CORPS uniquement (avant <a:ln>, sinon on lirait la
        // couleur du contour) et sans <a:alpha> : un voile laisse passer la photo.
        const corps = frag.split("<a:ln")[0];
        if (!/<a:solidFill><a:srgbClr val="[0-9A-Fa-f]{6}"\s*\/><\/a:solidFill>/.test(corps)) continue;
        if (!isFullSlide(frag)) continue;
        problems.push(
          `photo occultée (forme) : slide${n} — une forme pleine slide opaque est posée ` +
            `par-dessus ${pics.length} image(s) (la photo native dessous est invisible)`,
        );
        continue;
      }
      const rid = frag.match(/r:embed="(rId\d+)"/)?.[1];
      const media = rid ? ridToMedia.get(rid) : undefined;
      if (!media) continue;
      if (pics.length > 0) overImageMedia.add(media);
      pics.push({ media, fullSlide: isFullSlide(frag) });
    }
    slidePicStacks.push({ n, pics });
  }

  const mediaFiles = Object.keys(zip.files).filter((n) => /^ppt\/media\//.test(n) && !zip.files[n].dir);
  let mediaMinBytes = Infinity;
  let mediaMinInk = Infinity;
  /** Stats raster par nom de média (PNG décodés uniquement) — sert au test « photo occultée ». */
  const mediaStats = new Map<string, RasterStats>();
  for (const m of mediaFiles) {
    const b = await zip.files[m].async("nodebuffer");
    if (b.length < mediaMinBytes) mediaMinBytes = b.length;
    // Juge le CONTENU, pas le poids : un fond « texte d'abord » épuré est léger
    // mais plein de sens ; une capture ratée est uniforme (0 % d'encre).
    const stats = await inkRatio(b);
    if (stats === -2) {
      // Couche raster à fond DOMINANT transparent : légitime quand le décor de la
      // slide est reposé en natif (<p:bg> + textes natifs) — on ne la juge pas
      // et elle n'entre pas dans mediaMinInk.
    } else if (typeof stats === "object") {
      const { ink, colors, opaqueRatio } = stats;
      mediaStats.set(m.split("/").pop() ?? m, stats);
      if (ink < mediaMinInk) mediaMinInk = ink;
      // VOILE FLOTTANT (17/07) : pas un seul pixel opaque = ce raster n'est pas un
      // fond, c'est une couche d'assombrissement dont l'image (texture de marque,
      // photo) a disparu à l'export. Elle se compose alors sur le fond natif clair
      // → gris, et le texte clair prévu pour la matière devient illisible (1,36:1).
      // Indépendant du taux d'encre : un voile est uniforme par nature.
      if (opaqueRatio <= VEIL_MAX_OPAQUE_RATIO) {
        // Exemption : un voile posé PAR-DESSUS une autre image de la même slide
        // assombrit la photo NATIVE dessous (carrousel photo hybride) — légitime.
        // 2e exemption (14/09, élargie 27/09) : voile du MÊME TON que le fond natif
        // de TOUTES ses slides (contraste ≤ VEIL_SAME_TONE_MAX_CONTRAST — sombre sur
        // sombre, le composé reste sombre et le texte clair lisible). C'est le dégradé
        // d'ambiance posé sur la racine annotée `data-pptx-shape="background"` :
        // la racine part en <p:bg>, le dégradé reste en raster, le rendu est
        // fidèle (mesuré : voile #1A050D α 0,35→0,85 sur <p:bg> 1A050D, texte
        // FFECF0 lisible). Le bug #575 se composait sur un fond natif CLAIR,
        // étranger au voile sombre → reste flaggé.
        const base = m.split("/").pop() ?? m;
        const natives = mediaNativeBg.get(base) ?? [];
        const tintedOnOwnBg =
          natives.length > 0 &&
          natives.every((c) => contrastRatio(c, stats.dominant) <= VEIL_SAME_TONE_MAX_CONTRAST);
        if (!overImageMedia.has(base) && !tintedOnOwnBg) {
          problems.push(
            `voile sans fond : ${m} — couche 100 % semi-transparente (${b.length} o), l'image qu'elle assombrit a disparu de l'export`,
          );
        }
      } else if (ink < FLAT_INK_RATIO && colors <= FLAT_MAX_COLORS) {
        // APLAT : uniforme ET sans grain. Le test des couleurs épargne déjà les fonds
        // unis mais MATIÉRÉS (texture papier : 0 % d'encre mais 68 couleurs de grain).
        // Reste l'ambiguïté d'un aplat PARFAIT : capture ratée (blanc html2canvas)
        // OU fond uni VOULU (blanc/primaire de l'alternance). Un aplat de ~64-71 Ko
        // pèse pareil dans les deux cas (fast-png compresse mal l'uni) → le poids ne
        // tranche pas. Seul signal fiable : dans un export à fond DÉCORATIF (hybride
        // « éditable », stories), le texte est posé en NATIF ; un fond aplat coiffé de
        // texte natif est un CHOIX de design, pas un raté. Une vraie capture ratée
        // laisse la slide sans fond ET sans texte → on ne l'exempte QUE si la slide
        // porteuse de ce fond a bien du texte natif. (Les régressions #575 « texture
        // disparue » restent couvertes par le VOILE ci-dessus + le fond manquant.)
        const base = m.split("/").pop() ?? m;
        const slideHasText = mediaSlideHasText.get(base) === true;
        if (!(opts.backgroundIsDecorative && slideHasText)) {
          problems.push(
            `fond raté : ${m} — image uniforme (${(ink * 100).toFixed(2)} % d'encre, ${colors} couleurs, ${b.length} o), capture vide probable`,
          );
        }
      }
    } else if (b.length < 1_000) {
      // Filet de sécurité si le PNG n'est pas décodable (module absent / format
      // exotique) : un fichier < 1 Ko est de toute façon suspect.
      problems.push(`image quasi vide : ${m} (${b.length} o) — non décodable et minuscule`);
    }
  }
  if (!isFinite(mediaMinBytes)) mediaMinBytes = 0;
  if (!isFinite(mediaMinInk)) mediaMinInk = -1;
  // L'export hybride = une image de fond PAR slide (+ logo éventuel).
  if (mediaFiles.length < slideCount) {
    problems.push(`${mediaFiles.length} image(s) pour ${slideCount} slides — fond(s) manquant(s)`);
  }

  // PHOTO OCCULTÉE (bug Canva 21/07) : dans l'export hybride, le raster posé
  // PAR-DESSUS une photo native doit être transparent à l'emplacement de la
  // photo (le masquage y perce un « trou »). Si une slide peint une image,
  // puis une COUCHE PLEINE SLIDE ~100 % OPAQUE par-dessus, tout ce qui est
  // dessous est invisible (la racine charbon des gabarits photo composés
  // remplissait le trou → carrousel photo tout noir dans Canva).
  for (const { n, pics } of slidePicStacks) {
    for (let i = 1; i < pics.length; i++) {
      const st = mediaStats.get(pics[i].media);
      if (pics[i].fullSlide && st && st.opaqueRatio >= 0.98) {
        problems.push(
          `photo occultée : slide${n} — ${pics[i].media} est une couche pleine slide ` +
            `${(st.opaqueRatio * 100).toFixed(0)} % opaque posée par-dessus ${i} image(s) ` +
            `(la photo native dessous est invisible, bloc noir à l'import Canva)`,
        );
      }
    }
  }

  const texts: string[] = [];
  for (const s of slideFiles) {
    const xml = await zip.files[s].async("string");
    for (const m of xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)) texts.push(m[1]);
  }
  if (opts.expectEditableText && !texts.some((t) => t.trim().length > 0)) {
    problems.push("aucun texte éditable dans le PPTX (calque texte perdu — l'hybride n'est plus hybride)");
  }
  const slideLabels = texts.filter((t) => /^\s*Slide\s+\d+\s*$/i.test(t));
  if (slideLabels.length) {
    problems.push(`${slideLabels.length} label(s) technique(s) « Slide N » dans le texte (régression du bug #415)`);
  }

  return { slideCount, mediaCount: mediaFiles.length, mediaMinBytes, mediaMinInk, texts, problems };
}

/** Repli de renderSlideBackground (pptx-fond.ts) : la plus grosse image du pptx, brute. */
export async function extractLargestMedia(filePath: string, outPath: string): Promise<string | null> {
  try {
    const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
    const medias = Object.keys(zip.files).filter((n) => /^ppt\/media\//.test(n) && !zip.files[n].dir);
    let best: { name: string; buf: Buffer } | null = null;
    for (const m of medias) {
      const b = await zip.files[m].async("nodebuffer");
      if (!best || b.length > best.buf.length) best = { name: m, buf: b };
    }
    if (!best) return null;
    fs.writeFileSync(outPath, best.buf);
    return outPath;
  } catch {
    return null;
  }
}
