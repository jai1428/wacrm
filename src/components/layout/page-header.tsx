import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/**
 * Title row shared by the main pages: icon, title and one line on what
 * the page is for, with optional buttons on the right.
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
  const heading = (
    <div>
      <div className="flex items-center gap-2">
        <Icon className="h-6 w-6 text-primary" aria-hidden />
        <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
    </div>
  );
  if (!actions) return heading;
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      {heading}
      {actions}
    </div>
  );
}
