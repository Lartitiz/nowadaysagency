import { ArrowLeft } from "lucide-react";

interface OnboardingProgressProps {
  step: number;
  totalSteps: number;
  progress: number;
  onBack: () => void;
}

export default function OnboardingProgress({ step, totalSteps, progress, onBack }: OnboardingProgressProps) {
  return (
    <>
      {/* Progress bar */}
      {step <= totalSteps - 1 && step < totalSteps - 1 && (
        <div className="fixed top-0 left-0 right-0 z-40 h-1 bg-border/30">
          <div
            className="h-full bg-primary transition-all duration-500 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}

      {/* Back button — au téléphone, dans le flux au-dessus de l'écran : posé en
          `fixed`, il chevauchait le titre sur les petits écrans (360 px, vu le
          30/11/2026) et flottait par-dessus les champs en défilant. */}
      {step > 0 && step < totalSteps - 1 && (
        <button
          type="button"
          onClick={onBack}
          className="relative z-40 self-start ml-6 mt-5 sm:fixed sm:top-5 sm:left-16 sm:m-0 text-muted-foreground hover:text-foreground text-sm flex items-center gap-1 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" /> Revenir à l'étape précédente
        </button>
      )}
    </>
  );
}
