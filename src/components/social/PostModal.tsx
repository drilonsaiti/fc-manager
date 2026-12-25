"use client";
import { useMemo, useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { useEvents, useLineup } from "@/hooks/data";
import { buildReport } from "@/features/report/report";
import { formatKickoff } from "@/features/availability/logic";
import { buildPost, type PostKind } from "@/features/social/post";
import { postLabels, reportLabels } from "@/i18n/labels";
import { LANGS, loadLang, localeOf, trIn, useT, type Lang } from "@/i18n";
import { copyText } from "@/lib/utils/clipboard";
import { useNotice } from "@/hooks/useNotice";
import { Modal } from "@/components/ui/Modal";
import { Toast } from "@/components/ui/Toast";
import type { Match, Player } from "@/types";

/** A ready-to-paste post for Instagram / Facebook / the group chat, in any of the three languages. */
export function PostModal({ match, players, teamName, onClose }: {
  match: Match; players: Player[]; teamName: string; onClose: () => void;
}) {
  const { t, lang: appLang } = useT();
  const { lineup } = useLineup(match.id);
  const { events } = useEvents(match.id);
  const hasLineup = !!lineup && lineup.entries.some((e) => e.role === "starter");
  const finished = match.status === "final";

  const [kind, setKind] = useState<PostKind>(finished ? "result" : "announce");
  const [lang, setLang] = useState<Lang>(appLang);
  // The coach's own edits; they apply only while the generated text they started from is unchanged.
  const [edit, setEdit] = useState<{ base: string; text: string } | null>(null);
  const { notice, ok, fail } = useNotice(2500);

  const generated = useMemo(() => {
    const tl = (key: Parameters<typeof t>[0], params?: Record<string, string | number>) => trIn(lang, key, params);
    const locale = localeOf(lang);
    const report = buildReport({
      teamName, match, events, lineup, locale, labels: reportLabels(tl),
      players: new Map(players.map((p) => [p.id, { name: p.name, number: p.number }])),
    });
    return buildPost(kind, {
      teamName, report, lineup, labels: postLabels(tl),
      when: formatKickoff(match.kickoff, locale), venue: match.venue,
      competition: reportLabels(tl).competition[match.competition] ?? "",
    });
  }, [kind, lang, match, events, lineup, players, teamName]);

  const text = edit && edit.base === generated ? edit.text : generated;

  const kinds: { id: PostKind; label: Parameters<typeof t>[0]; enabled: boolean }[] = [
    { id: "announce", label: "post.announce", enabled: true },
    { id: "lineup", label: "post.lineup", enabled: hasLineup },
    { id: "result", label: "post.result", enabled: finished },
  ];
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <Modal open onClose={onClose} title={t("post.title")}>
      <div className="space-y-4">
        <div role="tablist" className="seg grid-cols-3">
          {kinds.map((k) => (
            <button key={k.id} role="tab" aria-selected={kind === k.id} disabled={!k.enabled} onClick={() => setKind(k.id)}>
              {t(k.label)}
            </button>
          ))}
        </div>
        {!hasLineup && kind === "announce" && <p className="text-xs text-muted">{t("post.noLineup")}</p>}

        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("post.language")}>
          {LANGS.map((l) => (
            <button key={l.id} aria-pressed={lang === l.id} onClick={() => { loadLang(l.id).then(() => setLang(l.id), () => fail(t("err.network"))); }}
              className="chip !text-[13px]">
              {l.label}
            </button>
          ))}
        </div>

        <textarea className="input-field leading-relaxed min-h-64" value={text} onChange={(e) => setEdit({ base: generated, text: e.target.value })} aria-label={t("post.title")} />
        <p className="text-xs text-muted">{t("post.editHint")}</p>

        <div className="flex gap-2">
          <button className="btn-primary flex-1 !min-h-12"
            onClick={async () => { if (await copyText(text)) ok(t("post.copied")); else fail(t("c.copyFail")); }}>
            <Copy className="w-4 h-4" />{t("post.copy")}
          </button>
          {canShare && (
            <button className="btn-secondary !min-h-12" onClick={() => navigator.share({ text }).catch(() => {})}>
              <Share2 className="w-4 h-4" />{t("post.share")}
            </button>
          )}
        </div>
        <Toast notice={notice} />
      </div>
    </Modal>
  );
}
