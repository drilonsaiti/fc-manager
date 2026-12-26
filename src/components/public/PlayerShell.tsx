import { LangSwitch } from "@/components/ui/LangSwitch";
import { cn } from "@/lib/utils/cn";

/** The pages players open from a chat: the pitch at the top, what they have to do below. */
export function PlayerShell({ head, children, wide }: { head?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  const width = wide ? "max-w-md lg:max-w-5xl" : "max-w-md";
  return (
    <main className="min-h-dvh bg-ground">
      <div className="stripes border-b border-line">
        <div className={cn("mx-auto px-5 pt-[calc(1rem+env(safe-area-inset-top))] pb-6", width)}>
          <div className="flex items-center justify-between gap-3"><span className="font-display font-medium tracking-wide text-soft whitespace-nowrap">FC Manager</span><LangSwitch /></div>
          {head && <div className="mt-7">{head}</div>}
        </div>
      </div>
      <div className={cn("relative mx-auto px-5 py-6 pb-12", width)}>{children}</div>
    </main>
  );
}
