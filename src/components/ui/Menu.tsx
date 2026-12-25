"use client";
import { useEffect, useRef, useState } from "react";
import { MoreHorizontal, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export interface MenuItem { label: string; icon: LucideIcon; onSelect: () => void; danger?: boolean; disabled?: boolean }

const WIDTH = 232;

/** "…" button for the actions that are not needed every day. Arrow keys, Escape and a tap outside work. */
export function Menu({ items, label }: { items: MenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const options = () => Array.from(box.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
    options()[0]?.focus();
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Tab") { setOpen(false); if (e.key === "Escape") button.current?.focus(); return; }
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const all = options();
      all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length]?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);

  if (items.length === 0) return null;
  return (
    <div ref={box} className="relative">
      <button ref={button} type="button" className="btn-icon border border-line bg-raised" aria-haspopup="menu" aria-expanded={open} aria-label={label}
        onClick={(e) => {
          // Under the button, right edges aligned, but never closer than 12 px to the edge of the screen.
          const at = e.currentTarget.getBoundingClientRect(), screen = document.documentElement.clientWidth;
          setLeft(Math.min(Math.max(at.right - WIDTH, 12), screen - WIDTH - 12) - at.left);
          setOpen((o) => !o);
        }}>
        <MoreHorizontal className="w-5 h-5" aria-hidden />
      </button>
      {open && (
        <div role="menu" aria-label={label} style={{ left, width: WIDTH }}
          className="absolute top-full mt-1.5 z-50 p-1.5 rounded-xl bg-raised border border-line shadow-[0_16px_48px_rgba(0,0,0,.55)] animate-fade-in">
          {items.map(({ label: text, icon: Icon, onSelect, danger, disabled }) => (
            <button key={text} type="button" role="menuitem" disabled={disabled} onClick={() => { setOpen(false); button.current?.focus(); onSelect(); }}
              className={cn("w-full flex items-center gap-3 px-3 min-h-11 rounded-lg text-sm text-left hover:bg-chalk/10 focus-visible:bg-chalk/10 disabled:opacity-40", danger ? "text-no" : "text-chalk")}>
              <Icon className="w-4 h-4 shrink-0" aria-hidden />{text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
