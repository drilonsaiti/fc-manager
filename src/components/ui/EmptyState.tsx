import { LucideIcon } from "lucide-react";

export function EmptyState({ icon: Icon, title, description, action }: {
  icon: LucideIcon; title: string; description?: string; action?: React.ReactNode;
}) {
  return (
    <div className="surface flex flex-col items-center px-5 py-12 text-center">
      <Icon className="w-9 h-9 text-muted mb-4" strokeWidth={1.5} aria-hidden />
      <h3 className="font-semibold text-lg">{title}</h3>
      {description && <p className="mt-1 text-soft text-sm max-w-sm">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
