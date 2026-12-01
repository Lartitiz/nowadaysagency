import { useTheme } from "next-themes";
import { Toaster as Sonner, toast } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      // Au-dessus de la barre collée en bas du résultat (« Publier », « Télécharger ») quand
      // elle est là : un message la cachait quelques secondes (01/12/2026). --result-actions-h
      // vient de ResultActions ; au téléphone, la barre est posée sur le menu du bas (3,5 rem),
      // que min(…, 1px) × 56 n'ajoute que lorsque la barre existe.
      offset={{ bottom: "calc(24px + var(--result-actions-h, 0px))" }}
      mobileOffset={{ bottom: "calc(16px + var(--result-actions-h, 0px) + min(var(--result-actions-h, 0px), 1px) * 56)" }}
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props}
    />
  );
};

export { Toaster, toast };
