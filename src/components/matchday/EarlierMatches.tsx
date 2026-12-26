"use client";
import useSWR from "swr";
import { useAuth } from "@/contexts/AuthContext";
import { listAgainst } from "@/lib/db/matches";
import { resultLetter } from "@/features/stats/aggregate";
import { MatchList, MatchRow } from "@/components/ui/MatchRow";
import { Section } from "@/components/ui/Section";
import { useT } from "@/i18n";
import type { Match } from "@/types";

/** How it went against this opponent before, in any season. Nothing when it is the first time. */
export function EarlierMatches({ match }: { match: Match }) {
  const { t } = useT();
  const { userId } = useAuth();
  const { data } = useSWR(userId ? ["against", userId, match.teamId, match.opponent] : null, () => listAgainst(match.teamId, match.opponent), { dedupingInterval: 60_000 });
  const played = (data ?? []).filter((m) => m.id !== match.id);
  if (played.length === 0) return null;
  const count = (r: "W" | "D" | "L") => played.filter((m) => resultLetter(m) === r).length;
  return (
    <Section title={t("m.h2h", { opponent: match.opponent })}>
      <p className="text-sm text-soft">{t("m.h2hSum", { w: count("W"), d: count("D"), l: count("L") })}</p>
      <MatchList>{played.slice(0, 5).map((m) => <MatchRow key={m.id} match={m} />)}</MatchList>
    </Section>
  );
}
