import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Pastille d'icône de l'identité DUNIA BI : tuile marine pleine et glyphe
 * blanc, exactement comme la tuile de l'icône de l'application. Une simple
 * teinte à 10 % se lisait comme du gris en thème clair et ne portait plus
 * l'identité ; la tuile pleine reste reconnaissable dans les deux thèmes.
 */
export function IconChip({
  icon: Icon,
  size = "sm",
  className,
}: {
  icon: LucideIcon;
  size?: "sm" | "md";
  className?: string;
}) {
  const box = size === "md" ? "h-8 w-8 rounded-lg" : "h-7 w-7 rounded-lg";
  const glyph = size === "md" ? "h-4 w-4" : "h-3.5 w-3.5";
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center bg-brand text-brand-fg ring-1 ring-brand-fg/10",
        box,
        className,
      )}
    >
      <Icon className={glyph} />
    </span>
  );
}
