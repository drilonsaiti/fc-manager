"use client";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Copy, Download, Printer } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useEvents, useLineup } from "@/hooks/data";
import { setMatchNotes } from "@/lib/db/matches";
import { friendlyError } from "@/lib/db/util";
import { buildReport, reportToText } from "@/features/report/report";
import { copyText } from "@/lib/utils/clipboard";
import { reportLabels } from "@/i18n/labels";
import { useT } from "@/i18n";
import { useNotice } from "@/hooks/useNotice";
import { EventIcon } from "@/components/ui/EventIcon";
import { Scoreboard } from "@/components/ui/Scoreboard";
import { Toast } from "@/components/ui/Toast";
import type { EventType, Match, Player } from "@/types";

export function ReportView({ match, players, teamName, onChange }: { match: Match; players: Player[]; teamName: string; onChange: () => void }) {
  const { t, locale } = useT();
  const { canManage } = useAuth();
  const { lineup } = useLineup(match.id);
  const { events } = useEvents(match.id);
  const [notes, setNotes] = useState(match.notes ?? "");
  const { notice, ok, fail } = useNotice(2500);

  const labels = useMemo(() => reportLabels(t), [t]);
  const report = useMemo(() => buildReport({
    teamName, match, events, lineup, locale, labels,
    players: new Map(players.map((p) => [p.id, { name: p.name, number: p.number }])),
  }), [teamName, match, events, lineup, players, locale, labels]);

  async function pdf() {
    try {
      const [{ buildReportPdf, reportFileName }, fonts] = await Promise.all([import("@/features/report/pdf"), loadPdfFonts()]);
      buildReportPdf(report, labels, fonts).save(reportFileName(report));
    } catch { fail(t("r.noPdf")); }
  }

  async function saveNotes() {
    try { await setMatchNotes(match.id, notes); onChange(); ok(t("r.notesSaved")); } catch (e) { fail(friendlyError(e)); }
  }

  const final = match.status === "final";

  return (
    <section className="space-y-6 print:text-black" aria-label={t("tab.report")}>
      <Toast notice={notice} />
      <Scoreboard label={final ? labels.result[report.result] : t("r.preview")} home={report.home.name} away={report.away.name}
        homeScore={report.home.score} awayScore={report.away.score} meta={report.meta} />

      <div className="flex flex-wrap gap-2 print:hidden">
        <button className="btn-primary" onClick={pdf}><Download className="w-4 h-4" aria-hidden />{t("r.pdf")}</button>
        <button className="btn-secondary" onClick={async () => { if (await copyText(reportToText(report, labels))) ok(t("r.copiedText")); else fail(t("c.copyFail")); }}><Copy className="w-4 h-4" aria-hidden />{t("r.copyText")}</button>
        <button className="btn-secondary" onClick={() => window.print()}><Printer className="w-4 h-4" aria-hidden />{t("r.print")}</button>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 lg:gap-8 items-start">
        <div className="space-y-6">
          {report.goals.length > 0 && <Block title={t("r.goals")}>{report.goals.map((g, i) => <Line key={i} minute={g.minute} icon="goal" tone={g.forTeam === "us" ? "text-yes" : "text-no"}>{g.text}</Line>)}</Block>}
          {report.cards.length > 0 && <Block title={t("r.cards")}>{report.cards.map((c, i) => <Line key={i} minute={c.minute} icon={c.kind === "yellow" ? "yellow" : "red"}>{c.player}{c.kind !== "yellow" && c.kind !== "red" && <span className="text-muted"> {t("r.secondYellow")}</span>}</Line>)}</Block>}
          {report.subs.length > 0 && <Block title={t("r.subs")}>{report.subs.map((s, i) => <Line key={i} minute={s.minute} icon="sub">
            <span className="sr-only">{t("ev.subLine", { on: s.on, off: s.off })}</span>
            <span aria-hidden className="flex flex-wrap gap-x-4 gap-y-0.5"><span className="flex items-center gap-1"><ArrowUp className="w-3.5 h-3.5 text-yes" />{s.on}</span><span className="flex items-center gap-1 text-soft"><ArrowDown className="w-3.5 h-3.5 text-no" />{s.off}</span></span>
          </Line>)}</Block>}
        </div>
        <div className="space-y-6">
          {report.startingXI.length > 0 && <Block title={t("r.xi")}>{report.startingXI.map((p, i) => <PlayerLine key={i} number={p.number}>{p.name} <span className="text-muted text-[13px]">{p.label}</span></PlayerLine>)}</Block>}
          {report.bench.length > 0 && <Block title={t("r.bench")}>{report.bench.map((p, i) => <PlayerLine key={i} number={p.number}>{p.name}{p.played && <span className="text-muted text-[13px]"> {t("r.cameOn")}</span>}</PlayerLine>)}</Block>}
        </div>
      </div>

      <div className="print:hidden max-w-2xl">
        <h3 className="section-title mb-3">{t("r.notes")}</h3>
        {canManage ? (
          <>
            <textarea className="input-field" rows={3} maxLength={1000} aria-label={t("r.notes")} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("r.notesPh")} />
            <button className="btn-secondary mt-3" onClick={saveNotes} disabled={notes === (match.notes ?? "")}>{t("r.saveNotes")}</button>
          </>
        ) : <p className="text-sm text-soft">{match.notes || "—"}</p>}
      </div>
    </section>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="section-title mb-3">{title}</h3>
      <ul className="surface divide-y divide-line text-sm">{children}</ul>
    </div>
  );
}

function Line({ minute, icon, tone, children }: { minute: number; icon: EventType; tone?: string; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 px-4 py-2.5 leading-snug">
      <span className="w-8 shrink-0 font-display font-medium text-base text-soft tabular-nums">{minute}&prime;</span>
      <span className="w-5 shrink-0 grid place-items-center"><EventIcon type={icon} className={tone} /></span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

function PlayerLine({ number, children }: { number: number | null; children: React.ReactNode }) {
  return <li className="flex items-baseline gap-3 px-4 py-2.5 leading-snug"><span className="w-6 shrink-0 text-center font-display font-medium text-base text-soft tabular-nums">{number ?? "–"}</span><span className="min-w-0">{children}</span></li>;
}

/** Roboto (regular + bold) as base64, fetched once. Needed for Cyrillic in the PDF. */
let fontCache: Promise<{ regular: string; bold: string }> | null = null;
function loadPdfFonts() {
  fontCache ??= (async () => {
    const get = async (file: string) => {
      const res = await fetch(`/fonts/${file}`);
      if (!res.ok) throw new Error("font");
      const bytes = new Uint8Array(await res.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    };
    const [regular, bold] = await Promise.all([get("Roboto_400Regular.ttf"), get("Roboto_700Bold.ttf")]);
    return { regular, bold };
  })();
  fontCache.catch(() => { fontCache = null; });
  return fontCache;
}
