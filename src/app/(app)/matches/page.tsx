"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarDays, Plus, Swords } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useMatches } from "@/hooks/data";
import { createMatch } from "@/lib/db/matches";
import { MatchForm } from "@/components/forms/MatchForm";
import { MatchList, MatchRow } from "@/components/ui/MatchRow";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListSkeleton } from "@/components/ui/LoadingSpinner";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { PUBLIC_DISCOVERY_ENABLED } from "@/lib/config/features";
import { useT } from "@/i18n";

export default function MatchesPage() {
  const { team, season, canManage } = useAuth();
  const { matches, loading, mutate } = useMatches(team?.id, season?.id);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { t } = useT();

  if (loading) return <ListSkeleton />;
  const upcoming = matches.filter((m) => m.status === "scheduled" || m.status === "live").sort((a, b) => a.kickoff.getTime() - b.kickoff.getTime());
  const past = matches.filter((m) => m.status === "final" || m.status === "cancelled");

  return (
    <div className="space-y-8">
      <PageHeader title={t("m.title")} actions={canManage && (
        <>
          {PUBLIC_DISCOVERY_ENABLED && team?.isPublic && <Link href="/challenges" className="btn-secondary max-sm:hidden"><Swords className="w-4 h-4" aria-hidden />{t("nav.opponents")}</Link>}
          <button className="btn-primary" onClick={() => setOpen(true)}><Plus className="w-4 h-4" aria-hidden />{t("m.new")}</button>
        </>
      )} />

      {matches.length === 0 && (
        <EmptyState icon={CalendarDays} title={t("m.empty")} description={t("m.emptyHelp")}
          action={canManage ? <button className="btn-primary" onClick={() => setOpen(true)}>{t("m.addOne")}</button> : undefined} />
      )}

      {/* Side by side where there is room: what is coming, and what happened. */}
      <div className={upcoming.length > 0 && past.length > 0 ? "grid gap-8 xl:grid-cols-2 items-start" : ""}>
        {upcoming.length > 0 && <Section title={t("m.upcoming")}><MatchList>{upcoming.map((m, i) => <MatchRow key={m.id} match={m} next={i === 0} />)}</MatchList></Section>}
        {past.length > 0 && <Section title={t("m.played")}><MatchList>{past.map((m) => <MatchRow key={m.id} match={m} />)}</MatchList></Section>}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={t("m.newTitle")}>
        <MatchForm defaultFormat={team?.defaultFormat} onCancel={() => setOpen(false)} onSubmit={async (input) => {
          if (!team) return;
          const id = await createMatch(team.id, season?.id ?? null, input);
          await mutate();
          router.push(`/matches/${id}`);
        }} />
      </Modal>
    </div>
  );
}
