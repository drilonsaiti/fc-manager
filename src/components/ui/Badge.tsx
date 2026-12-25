import { cn } from "@/lib/utils/cn";

const variants: Record<string, string> = {
  default: "bg-chalk/10 text-soft",
  yes: "bg-yes/15 text-yes",
  no: "bg-no/15 text-no",
  maybe: "bg-maybe/15 text-maybe",
  live: "bg-card text-ink",
  owner: "bg-card/15 text-card",
};

export function Badge({ variant = "default", children, className }: {
  variant?: string; children: React.ReactNode; className?: string;
}) {
  return <span className={cn("badge", variants[variant] ?? variants.default, className)}>{children}</span>;
}
