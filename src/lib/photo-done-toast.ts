// Message de fin d'un outil photo (fond blanc, décor, mise en scène, portrait).
// Ouverts depuis le Studio, ces outils se ferment sur une conversation vide :
// rien ne menait à la photo qu'on vient de payer (vu le 30/11/2026). Le message
// porte alors un bouton « Voir la photo » qui ouvre sa fiche dans « Mes photos ».
import { toast } from "sonner";

export type SeePhoto = (photoId: string) => void;

export function photoDoneToast(message: string, photoId: string | null | undefined, onSeePhoto?: SeePhoto) {
  toast.success(
    message,
    onSeePhoto && photoId
      ? { action: { label: "Voir la photo", onClick: () => onSeePhoto(photoId) }, duration: 10_000 }
      : undefined,
  );
}
