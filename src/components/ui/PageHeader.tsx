import type { ReactNode } from "react";

/** Title of a page, with its count and its main action. */
export function PageHeader({ title, count, sub, actions }: { title: string; count?: number; sub?: string; actions?: ReactNode }) {
  return (
    <header>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 min-h-11">
        <h1 className="title text-3xl lg:text-4xl break-words">{title}{count != null && <span className="ml-2.5 text-[.6em] text-muted tabular-nums">{count}</span>}</h1>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {sub && <p className="mt-2 text-sm text-soft max-w-prose">{sub}</p>}
    </header>
  );
}
