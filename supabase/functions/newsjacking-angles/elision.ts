// Élision dans la question écrite avec l'angle : « qu'est-ce qu'elle te inspire »
// est sorti tel quel sur le compte de Laetitia le 30/11/2026 → « t'inspire ».
// Seulement « te » et « me » devant une voyelle (le « h » est laissé : h aspiré).
export const elider = (t: string): string => t.replace(/\b([TtMm])e (?=[aeiouyéèêëàâîïôûù])/g, "$1'");
