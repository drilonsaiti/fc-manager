"use client";
import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useAvailability, useLineup } from "@/hooks/data";
import { buildTodo, lastTraining, lineupDue, nextMatch, type Todo } from "@/features/home/todo";
import { Section } from "@/components/ui/Section";
import { useT } from "@/i18n";
import { formatDay } from "@/i18n/dates";
import type { Match, Player, Training } from "@/types";

/** What is still open, on the coach's home page. Not there at all when nothing is. */
export function TodoList({ matches, trainings, players, className }: { matches: Match[]; trainings: Training[]; players: Player[]; className?: string }) {
  const { t, locale } = useT();
  const [now] = useState(() => Date.now());
  const next = nextMatch(matches, now), last = lastTraining(trainings, now);
  const answers = useAvailability("match", next?.id, players);
  const came = useAvailability("training", last?.id, players, false);
  const wantLineup = lineupDue(next, now);
  const { lineup, loading } = useLineup(wantLineup ? next?.id : undefined);

  const list = buildTodo({
    now, matches, trainings, squad: players.filter((p) => p.active),
    unanswered: answers.loading ? null : answers.summary.none.length,
    hasLineup: !wantLineup || loading ? null : (lineup?.entries.length ?? 0) > 0,
    lastTraining: came.loading ? null : { yes: came.summary.yes.length, attended: came.responses.filter((r) => r.attended).length },
  });
  if (list.length === 0) return null;

  const show = (x: Todo): { href: string; text: string } => {
    switch (x.kind) {
      case "live": return { href: `/matches/${x.match.id}`, text: t("todo.live", { opponent: x.match.opponent }) };
      case "result": return { href: `/matches/${x.match.id}#matchday`, text: t("todo.result", { opponent: x.match.opponent }) };
      case "lineup": return { href: `/matches/${x.match.id}#lineup`, text: t("todo.lineup", { opponent: x.match.opponent }) };
      case "answers": return { href: `/matches/${x.match.id}`, text: t("todo.answers", { n: x.n, event: x.match.opponent }) };
      case "attendance": return { href: `/trainings#${x.training.id}`, text: t("todo.attendance", { day: formatDay(x.training.startsAt, locale) }) };
      case "pages": return { href: "/players#pages", text: t("todo.pages") };
    }
  };
  return (
    <Section title={t("todo.title")} className={className}>
      <ul className="surface divide-y divide-line overflow-hidden">
        {list.map((x) => {
          const { href, text } = show(x);
          return (
            <li key={href + x.kind}>
              <Link href={href} className="flex items-center gap-3 pl-4 pr-3 min-h-12 py-2.5 text-sm leading-snug hover:bg-chalk/[.04] transition-colors">
                <span className="w-2 h-2 rounded-full bg-card shrink-0" aria-hidden />
                <span className="flex-1 min-w-0 [overflow-wrap:anywhere]">{text}</span>
                <ChevronRight className="w-4 h-4 text-muted shrink-0" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
