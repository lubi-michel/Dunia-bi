import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * En-tête commun aux pages : pastille marine + titre + description, et une
 * zone d'actions alignée à droite (bouton d'import, de création…).
 */
export function PageHeader({
  icon: Icon,
  title,
  description,
  actions,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-fg ring-1 ring-brand-fg/10">
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h1 className="text-lg font-semibold leading-tight">{title}</h1>
          <p className="mt-0.5 text-xs text-muted">{description}</p>
        </div>
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
