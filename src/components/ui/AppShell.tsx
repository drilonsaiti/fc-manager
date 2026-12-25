"use client";
import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BarChart3, CalendarDays, Dumbbell, Home, Settings, Users, Swords } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { PageLoader } from "./LoadingSpinner";
import { cn } from "@/lib/utils/cn";
import { useT, type MessageKey } from "@/i18n";
import { LangSwitch } from "./LangSwitch";
import { TeamSwitcher } from "./TeamSwitcher";
import { ConfirmHost } from "./Confirm";
import { PUBLIC_DISCOVERY_ENABLED } from "@/lib/config/features";

interface NavItem { href: string; label: MessageKey; icon: typeof Home }
const NAV: NavItem[] = [
  { href: "/dashboard", label: "nav.home", icon: Home },
  { href: "/matches", label: "nav.matches", icon: CalendarDays },
  { href: "/players", label: "nav.squad", icon: Users },
  { href: "/trainings", label: "nav.training", icon: Dumbbell },
  { href: "/stats", label: "nav.stats", icon: BarChart3 },
];
const OPPONENTS: NavItem = { href: "/challenges", label: "nav.opponents", icon: Swords };
const SETTINGS: NavItem = { href: "/settings", label: "nav.settings", icon: Settings };

/**
 * Phone: five tabs at the bottom (they fit in every language at 320 px), the rest in the header.
 * Tablet: a narrow rail, so the page keeps its width. Desktop: a full sidebar.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useT();
  const { loading, userId, member, season, team } = useAuth();
  const router = useRouter();
  const path = usePathname();

  useEffect(() => {
    if (!loading && (!userId || !member)) router.replace("/login");
  }, [loading, userId, member, router]);

  if (loading || !userId || !member) return <PageLoader />;

  const active = (href: string) => path === href || path.startsWith(href + "/");
  const opponents = PUBLIC_DISCOVERY_ENABLED && team?.isPublic;

  const sideLink = ({ href, label, icon: Icon }: NavItem) => (
    <Link key={href} href={href} aria-current={active(href) ? "page" : undefined}
      className={cn("relative flex items-center rounded-[10px] transition-colors max-lg:flex-col max-lg:justify-center max-lg:gap-1 max-lg:py-2.5 max-lg:text-[11px] lg:gap-3 lg:px-3 lg:h-11 lg:text-[15px] font-medium",
        active(href) ? "bg-chalk/[.08] text-chalk" : "text-soft hover:text-chalk hover:bg-chalk/[.04]")}>
      {active(href) && <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-1 rounded-full bg-card" aria-hidden />}
      <Icon className={cn("w-5 h-5 shrink-0", active(href) && "text-card")} aria-hidden />
      <span className="max-lg:max-w-full max-lg:truncate max-lg:px-0.5">{t(label)}</span>
    </Link>
  );
  const headerLink = ({ href, label, icon: Icon }: NavItem) => (
    <Link key={href} href={href} aria-label={t(label)} title={t(label)} aria-current={active(href) ? "page" : undefined}
      className={cn("btn-icon", active(href) && "text-card")}><Icon className="w-5 h-5" aria-hidden /></Link>
  );

  return (
    <div className="min-h-dvh bg-ground md:flex">
      <aside className="hidden md:flex shrink-0 flex-col gap-1 sticky top-0 h-dvh border-r border-line w-[5.5rem] p-2 pt-4 lg:w-60 lg:p-4 lg:pt-5">
        <div className="mb-5 lg:px-2">
          <TeamSwitcher />
          {season && <p className="max-lg:hidden mt-0.5 text-[13px] text-muted">{season.name}</p>}
        </div>
        <nav aria-label={t("nav.main")} className="flex flex-col gap-1">
          {NAV.map(sideLink)}
          {opponents && sideLink(OPPONENTS)}
        </nav>
        <div className="mt-auto flex flex-col gap-2">
          {sideLink(SETTINGS)}
          <LangSwitch className="max-lg:hidden [&>select]:w-full [&>select]:max-w-none" />
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="md:hidden flex items-center justify-between gap-2 pl-4 pr-2 min-h-14 pt-[env(safe-area-inset-top)] border-b border-line sticky top-0 bg-ground/95 backdrop-blur z-30">
          <div className="min-w-0 flex-1">
            <TeamSwitcher />
            {season && <p className="text-xs leading-none text-muted">{season.name}</p>}
          </div>
          <div className="flex items-center">{opponents && headerLink(OPPONENTS)}{headerLink(SETTINGS)}</div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 lg:px-10 py-6 lg:py-9 pb-28 md:pb-12">{children}</main>

        <nav aria-label={t("nav.main")} className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-ground/95 backdrop-blur border-t border-line pb-[env(safe-area-inset-bottom)]">
          <ul className="grid grid-cols-5 px-1">
            {NAV.map(({ href, label, icon: Icon }) => (
              <li key={href} className="min-w-0">
                <Link href={href} aria-current={active(href) ? "page" : undefined}
                  className={cn("relative flex flex-col items-center gap-1 pt-2.5 pb-2 text-[11px] leading-none font-medium transition-colors", active(href) ? "text-chalk" : "text-muted")}>
                  {active(href) && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-card" aria-hidden />}
                  <Icon className={cn("w-[22px] h-[22px]", active(href) && "text-card")} aria-hidden />
                  <span className="max-w-full truncate tracking-tight">{t(label)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <ConfirmHost />
    </div>
  );
}
