import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

export function Section({ title, action, children, className }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-3", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="section-title">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Settings-style row: what it is on the left, the controls on the right (stacked on small screens). */
export function SettingsSection({ title, help, children, danger }: { title: string; help?: ReactNode; children: ReactNode; danger?: boolean }) {
  return (
    <section className="grid gap-3 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10 py-7 first:pt-0 border-t border-line first:border-t-0">
      <div>
        <h2 className={cn("section-title", danger && "text-no")}>{title}</h2>
        {help && <p className="mt-1 text-sm text-muted">{help}</p>}
      </div>
      <div className="min-w-0 space-y-3">{children}</div>
    </section>
  );
}
