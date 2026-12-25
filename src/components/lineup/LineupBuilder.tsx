"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, ArrowDownToLine, Copy, Download, RotateCcw, Save, Share2, Sparkles, UserMinus, Undo2, ChevronDown, LayoutGrid } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useLineup, useSeasonStats } from "@/hooks/data";
import { getLineup, listLineupSources, saveLineup, type LineupSource } from "@/lib/db/lineup";
import { friendlyError } from "@/lib/db/util";
import { PRESET_FORMATIONS_BY_FORMAT, getFormation, parseFormation } from "@/features/lineup/formations";
import {
  benchPlayer, changeFormation, emptyLineup, fromEntries, keepOnly, movePlayer, placeNearest, placePlayer, playerIds,
  positionOf, removePlayer, resetLineup, resetPositions, startersOf, toEntries, validateLineup, type LineupState,
} from "@/features/lineup/lineup";
import { autoFill } from "@/features/lineup/autofill";
import { imageFileName, lineupImageBlob } from "@/features/lineup/image";
import { formatNumericDate } from "@/i18n/dates";
import { shortDate } from "@/lib/utils/datetime";
import { trDyn, useT } from "@/i18n";
import { Pitch } from "./Pitch";
import { useDrag, type DragItem, type DropTarget } from "./useDrag";
import { cn } from "@/lib/utils/cn";
import { Menu } from "@/components/ui/Menu";
import { Modal } from "@/components/ui/Modal";
import type { AvailabilityState, Match, Player } from "@/types";

type Selection = { kind: "slot"; id: string } | { kind: "player"; id: string } | null;

const DOT: Record<AvailabilityState, string> = { yes: "bg-yes", maybe: "bg-maybe", none: "bg-muted", no: "bg-no" };
const RANK: Record<AvailabilityState, number> = { yes: 0, maybe: 1, none: 2, no: 3 };
const shortName = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? `${parts[0]} ${parts.at(-1)![0]}.` : parts[0] ?? "?";
};
const noop = () => () => {};
const canShareFiles = () => typeof navigator !== "undefined" && typeof navigator.canShare === "function";

export function LineupBuilder({ match, teamName, players, availability, readOnly, onDirtyChange }: {
  match: Match;
  teamName: string;
  players: Player[];
  availability: Map<string, AvailabilityState>;
  readOnly: boolean;
  /** Told whenever the lineup gains or loses unsaved edits. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const matchId = match.id;
  const { t } = useT();
  const { team, canManage } = useAuth();
  const { lineup, loading, mutate } = useLineup(matchId);
  const editable = canManage && !readOnly;
  const shareable = useSyncExternalStore(noop, canShareFiles, () => false);

  const [draft, setDraft] = useState<LineupState | null>(null);
  const [sel, setSel] = useState<Selection>(null);
  const [message, setMsg] = useState({ text: "", error: false });
  /** Status line next to Save. Failures are shown as errors, not in the "saved" colour. */
  const setMessage = useCallback((text: string, error = false) => setMsg({ text, error }), []);
  const [sources, setSources] = useState<LineupSource[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [customFormation, setCustomFormation] = useState("");
  const [trayOpen, setTrayOpen] = useState(true);
  const [auto, setAuto] = useState<{ text: string; before: LineupState | null } | null>(null);
  const { data: seasonData } = useSeasonStats(team?.id, match.seasonId ?? undefined);

  // The saved lineup is the base; `draft` holds unsaved edits.
  const saved = useMemo(() => (lineup ? fromEntries(lineup.formation, lineup.entries, match.format) : emptyLineup(undefined, match.format)), [lineup, match.format]);
  const state = draft ?? saved;
  const dirty = draft !== null;
  // No cleanup on purpose: while the tab is hidden the parent still needs to know about unsaved edits.
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const activeIds = useMemo(() => new Set(players.filter((p) => p.active).map((p) => p.id)), [players]);
  const nameOf = (id: string) => byId.get(id)?.name ?? "?";

  const issues = useMemo(() => validateLineup(state, {
    activeIds, names: new Map(players.map((p) => [p.id, p.name])), availability,
  }), [state, activeIds, players, availability]);

  const inLineup = new Set(playerIds(state));
  const pool = players.filter((p) => p.active && !inLineup.has(p.id))
    .sort((a, b) => RANK[availability.get(a.id) ?? "none"] - RANK[availability.get(b.id) ?? "none"] || a.name.localeCompare(b.name));

  function edit(fn: (s: LineupState) => LineupState) { setDraft(fn(state)); setMessage(""); setAuto(null); }

  /** Fill the empty spots from the players who can play, by position, form and answer. */
  function fillAuto() {
    const stats = seasonData?.stats ?? [];
    const r = autoFill(state, {
      players, availability, stats, matchesPlayed: Math.max(0, ...stats.map((s) => s.appearances)),
    });
    const names = (ids: string[]) => ids.slice(0, 3).map(nameOf).join(", ") + (ids.length > 3 ? "…" : "");
    const parts: string[] = [];
    if (r.filled === 0 && r.missing === 0) parts.push(t("l.autoFull"));
    else if (r.filled === 0) parts.push(t("l.autoNone"));
    else parts.push(t("l.autoDone", { n: r.filled }));
    if (r.outOfPosition.length) parts.push(t("l.autoOut", { names: r.outOfPosition.slice(0, 3).map((o) => `${nameOf(o.playerId)} (${o.slotLabel})`).join(", ") }));
    if (r.unsure.length) parts.push(t("l.autoUnsure", { names: names(r.unsure) }));
    if (r.missing > 0 && r.filled > 0) parts.push(t("l.autoMissing", { n: r.missing }));
    setAuto({ text: parts.join(" "), before: draft });
    setDraft(r.state);
    setSel(null);
    setMessage("");
  }

  // ── drag & drop ────────────────────────────────────────────────
  const pitchRef = useRef<HTMLDivElement>(null);
  const handleDrop = useCallback((item: DragItem, target: DropTarget | null, point: { x: number; y: number }) => {
    if (!target) return;
    const rect = pitchRef.current?.getBoundingClientRect();
    setDraft((prev) => {
      const s = prev ?? saved;
      switch (target.kind) {
        case "slot": return placePlayer(s, target.id, item.playerId);
        case "bench": return benchPlayer(s, item.playerId);
        case "pool": return removePlayer(s, item.playerId);
        case "pitch": {
          if (!rect) return s;
          const x = ((point.x - rect.left) / rect.width) * 100;
          const y = ((point.y - rect.top) / rect.height) * 100;
          return item.fromSlot ? movePlayer(s, item.fromSlot, x, y) : placeNearest(s, item.playerId, x, y);
        }
      }
    });
    setSel(null);
    setMessage("");
  }, [saved, setMessage]);
  const { drag, begin, wasDrag } = useDrag(handleDrop);
  const dragging = drag?.item.playerId ?? null;

  // On a phone the pitch and the players need the whole screen: when the tab opens, the page title
  // scrolls out of the way. (Runs each time the tab is shown, because it stays mounted while hidden.)
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!loading && editable && window.matchMedia("(max-width: 767px)").matches) root.current?.scrollIntoView({ block: "start" });
  }, [loading, editable]);

  // ── tap-to-assign (also the keyboard path) ─────────────────────
  function tapSlot(slotId: string) {
    if (wasDrag()) return;
    if (!editable) {
      setSel(sel?.kind === "slot" && sel.id === slotId ? null : { kind: "slot", id: slotId });
      return;
    }
    if (sel?.kind === "player") { edit((s) => placePlayer(s, slotId, sel.id)); setSel(null); return; }
    if (sel?.kind === "slot" && sel.id !== slotId && state.slots[sel.id]) {
      edit((s) => placePlayer(s, slotId, s.slots[sel.id])); setSel(null); return;
    }
    setSel(sel?.kind === "slot" && sel.id === slotId ? null : { kind: "slot", id: slotId });
  }

  function tapPlayer(id: string) {
    if (wasDrag()) return;
    if (!editable) {
      setSel(sel?.kind === "player" && sel.id === id ? null : { kind: "player", id });
      return;
    }
    if (sel?.kind === "slot") { edit((s) => placePlayer(s, sel.id, id)); setSel(null); return; }
    setSel(sel?.kind === "player" && sel.id === id ? null : { kind: "player", id });
  }

  // ── actions ────────────────────────────────────────────────────
  async function save() {
    if (!team) return;
    if (issues.errors.length) return setMessage(trDyn(`issue.${issues.errors[0].code}`, issues.errors[0].message).replace(/\{(\w+)\}/g, (_, k: string) => String(issues.errors[0].params?.[k] ?? "")), true);
    setSaving(true);
    try {
      await saveLineup(matchId, state.formation, toEntries(state));
      await mutate();
      setDraft(null);
      setMessage(t("l.savedMsg"));
    } catch (e) { setMessage(friendlyError(e), true); } finally { setSaving(false); }
  }

  async function openSources() {
    if (!team) return;
    try { setSources(await listLineupSources(team.id, matchId, match.format)); } catch (e) { setMessage(friendlyError(e), true); }
  }

  async function duplicate(src: LineupSource) {
    try {
      const l = await getLineup(src.matchId);
      if (!l) return;
      setDraft(keepOnly(fromEntries(l.formation, l.entries, match.format), activeIds));
      setSources(null);
      setMessage(t("l.copiedFrom", { opponent: src.opponent }));
    } catch (e) { setMessage(friendlyError(e), true); }
  }

  async function image(share: boolean) {
    try {
      const blob = await lineupImageBlob({
        title: `${teamName} ${t("img.vs")} ${match.opponent}`,
        subtitle: [shortDate(match.kickoff), match.venue].filter(Boolean).join(" · "),
        formation: state.formation,
        starters: startersOf(state).map(({ slot, playerId }) => ({ ...positionOf(state, slot), number: byId.get(playerId)?.number ?? null, name: nameOf(playerId) })),
        bench: state.bench.map((id) => ({ number: byId.get(id)?.number ?? null, name: nameOf(id) })),
        benchTitle: t("img.bench"),
        footer: t("img.footer"),
      });
      const file = new File([blob], imageFileName(teamName, match.opponent), { type: "image/png" });
      if (share && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: `${teamName} ${t("img.vs")} ${match.opponent}` }); return; }
        catch (e) { if ((e as Error).name === "AbortError") return; }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setMessage(t("l.imageSaved"));
    } catch { setMessage(t("l.imageFail"), true); }
  }

  if (loading) return <p className="text-sm text-muted">{t("l.loading")}</p>;

  const selectedStarter = sel?.kind === "slot" ? state.slots[sel.id] : undefined;
  const selectedBench = sel?.kind === "player" && state.bench.includes(sel.id) ? sel.id : undefined;
  const selectedPlayer = sel?.kind === "player" ? sel.id : undefined;
  const placed = startersOf(state);
  const overSlot = drag?.over?.kind === "slot" ? drag.over.id : null;

  return (
    <section ref={root} className="space-y-4 scroll-mt-[calc(4rem+env(safe-area-inset-top))]" aria-label={t("tab.lineup")}>
      <div className="flex max-[350px]:flex-wrap items-center gap-2">
        <select className="input-field !w-auto !min-h-10 !py-1.5 font-semibold tabular-nums" aria-label={t("l.formation")} disabled={!editable} value={state.formation}
          onChange={(e) => edit((s) => changeFormation(s, e.target.value))}>
          {!PRESET_FORMATIONS_BY_FORMAT[match.format].includes(state.formation) && <option value={state.formation}>{state.formation}</option>}
          {PRESET_FORMATIONS_BY_FORMAT[match.format].map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        {editable && (
          <>
            <input className="input-field !w-28 !min-h-10 !py-1.5 max-sm:hidden" placeholder="4-1-4-1" aria-label={t("l.custom")} title={t("l.custom")} value={customFormation}
              onChange={(e) => setCustomFormation(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && parseFormation(customFormation, match.format) && getFormation(customFormation, match.format)) { edit((s) => changeFormation(s, customFormation)); setCustomFormation(""); } }} />
            <button className="btn-secondary" onClick={fillAuto}><Sparkles className="w-4 h-4" aria-hidden />{t("l.auto")}</button>
            <button className="btn-ghost max-lg:hidden" onClick={openSources}><Copy className="w-4 h-4" aria-hidden />{t("l.copyPrev")}</button>
          </>
        )}
        <span className="flex items-center gap-2 ml-auto">
          {(!editable || shareable) && <button className={cn("btn-secondary", editable && "max-sm:hidden")} onClick={() => image(shareable)} disabled={placed.length === 0}>
            {shareable ? <Share2 className="w-4 h-4" aria-hidden /> : <Download className="w-4 h-4" aria-hidden />}{t(shareable ? "l.imageShare" : "l.image")}
          </button>}
          <Menu label={t("c.more")} items={[
            ...(editable ? [
              { label: t("l.copyPrev"), icon: Copy, onSelect: () => void openSources() },
              { label: t("l.resetSpots"), icon: LayoutGrid, onSelect: () => edit(resetPositions) },
            ] : []),
            { label: t("l.image"), icon: Download, onSelect: () => void image(false), disabled: placed.length === 0 },
            ...(shareable ? [{ label: t("l.imageShare"), icon: Share2, onSelect: () => void image(true), disabled: placed.length === 0 }] : []),
            ...(editable ? [{ label: t("l.clear"), icon: RotateCcw, danger: true, onSelect: () => { edit(resetLineup); setSel(null); } }] : []),
          ]} />
        </span>
      </div>

      {auto && (
        <div role="status" className="surface-2 px-3.5 py-3 text-[13px] leading-snug text-soft flex items-start gap-3">
          <Sparkles className="w-4 h-4 mt-0.5 shrink-0 text-card" aria-hidden />
          <span className="flex-1">{auto.text}</span>
          <button className="flex items-center gap-1 underline text-soft shrink-0" onClick={() => { setDraft(auto.before); setAuto(null); }}>
            <Undo2 className="w-3.5 h-3.5" />{t("l.undo")}
          </button>
        </div>
      )}

      {/* Phone: pitch on top, tray (bench + squad) pinned below it. Desktop: bench and squad on the left, pitch on the right. */}
      <div className="md:grid md:grid-cols-[19rem_minmax(0,1fr)] md:gap-6 md:items-start space-y-4 md:space-y-0">
      <div className="md:col-start-2 md:row-start-1 space-y-4 min-w-0">
      <div data-drop="pitch" className={cn("rounded-xl", drag && "ring-2 ring-chalk/20")}>
        <Pitch ref={pitchRef}>
          {getFormation(state.formation, state.format)?.slots.map((slot) => {
            const pid = state.slots[slot.id];
            const pos = positionOf(state, slot);
            const selected = sel?.kind === "slot" && sel.id === slot.id;
            const a = pid ? availability.get(pid) ?? "none" : null;
            const isOver = overSlot === slot.id;
            const ghosted = pid && pid === dragging;
            return (
              <button key={slot.id} type="button" disabled={!editable && !pid}
                aria-label={pid ? `${slot.label}: ${nameOf(pid)}` : t("l.emptySlot", { label: slot.label })}
                style={{ left: `${pos.x}%`, top: `${pos.y}%`, WebkitTouchCallout: "none" }}
                className={cn("absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 w-16 select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-white rounded-lg",
                  (selected || isOver) && "z-10", ghosted && "opacity-30")}
                onPointerDown={(e) => { if (editable && pid) begin(e, { playerId: pid, fromSlot: slot.id }, shortName(nameOf(pid))); }}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => tapSlot(slot.id)}>
                <span data-drop={`slot:${slot.id}`}
                  className={cn("relative w-11 h-11 md:w-12 md:h-12 rounded-full flex items-center justify-center font-display font-semibold shadow-lg border-2 transition-transform",
                    pid ? "bg-chalk text-ink border-chalk text-lg cursor-grab" : "bg-black/30 text-chalk/80 border-dashed border-chalk/60 text-sm",
                    selected && "ring-4 ring-card scale-110", isOver && "ring-4 ring-chalk scale-125")}>
                  {pid ? (byId.get(pid)?.number ?? "•") : slot.label}
                  {a && <span className={cn("absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full border border-black", DOT[a])} />}
                </span>
                {pid && <span title={nameOf(pid)} className="text-[11px] md:text-xs leading-tight font-semibold text-chalk bg-[#08120c]/70 rounded px-1.5 py-0.5 max-w-[5.5rem] truncate">{shortName(nameOf(pid))}</span>}
              </button>
            );
          })}
        </Pitch>
      </div>

      {editable && (selectedStarter || selectedBench) && (
        <div className="surface-2 p-3 flex items-center gap-2 flex-wrap">
          <span className="text-sm flex-1 min-w-0 truncate">{nameOf((selectedStarter ?? selectedBench)!)}</span>
          {selectedStarter && (
            <button className="btn-ghost" onClick={() => { edit((s) => benchPlayer(s, selectedStarter)); setSel(null); }}>
              <ArrowDownToLine className="w-4 h-4" />{t("l.toBench")}
            </button>
          )}
          <button className="btn-ghost !text-no" onClick={() => { edit((s) => removePlayer(s, (selectedStarter ?? selectedBench)!)); setSel(null); }}>
            <UserMinus className="w-4 h-4" />{t("l.remove")}
          </button>
          {selectedStarter && <span className="text-xs text-muted w-full">{t("l.hintSlot")}</span>}
        </div>
      )}
      {!editable && (selectedStarter || selectedPlayer) && (
        <div className="surface-2 p-3 text-sm" role="status">
          {nameOf((selectedStarter ?? selectedPlayer)!)}
        </div>
      )}
      {editable && !selectedStarter && !selectedBench && (
        <p className="text-[13px] text-muted">{sel?.kind === "player" ? t("l.placeFor", { name: nameOf(sel.id) }) : t("l.hintDrag")}</p>
      )}

      {(issues.errors.length > 0 || issues.warnings.length > 0) && (
        <ul className="space-y-1" aria-label={t("l.warnings")}>
          {[...issues.errors, ...issues.warnings].slice(0, 6).map((w, i) => (
            <li key={i} className="flex items-start gap-2 text-[13px] text-maybe"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />{trDyn(`issue.${w.code}`, w.message).replace(/\{(\w+)\}/g, (_, k: string) => String(w.params?.[k] ?? ""))}</li>
          ))}
        </ul>
      )}

      </div>

      {/* Tray: pinned under the pitch on phones so players can be dragged without scrolling; a left column on desktop */}
      <div className="sticky bottom-[calc(3.7rem+env(safe-area-inset-bottom))] z-30 -mx-4 px-4 pt-2 pb-1.5 bg-ground/95 backdrop-blur border-t border-line space-y-1
        md:col-start-1 md:row-start-1 md:top-4 md:bottom-auto md:mx-0 md:px-0 md:pt-0 md:pb-0 md:border-0 md:bg-transparent md:backdrop-blur-none md:max-h-[calc(100dvh-2rem)] md:overflow-y-auto md:space-y-3">
        {editable && (
          <div className="flex items-center gap-2 min-h-11">
            <button className="btn-primary whitespace-nowrap" disabled={!dirty || saving} onClick={save}>
              <Save className="w-4 h-4" />{saving ? t("c.saving") : dirty ? t("l.save") : t("l.saved")}
            </button>
            {dirty && <button className="btn-ghost !px-3" onClick={() => { setDraft(null); setSel(null); }}>{t("l.discard")}</button>}
            <span role={message.error ? "alert" : "status"} className={cn("text-[13px] leading-tight min-w-0", message.error ? "text-no" : "text-yes")}>{message.text}</span>
            <button type="button" aria-expanded={trayOpen} aria-label={t("l.trayToggle")} onClick={() => setTrayOpen((o) => !o)}
              className="md:hidden ml-auto shrink-0 flex items-center gap-1.5 px-3 h-11 rounded-[10px] border border-line text-xs text-soft">
              {!trayOpen && <span>{t("l.bench", { n: state.bench.length })} · {t("l.squad", { n: pool.length })}</span>}
              <ChevronDown className={cn("w-4 h-4 transition-transform", trayOpen && "rotate-180")} />
            </button>
          </div>
        )}
      <div className={cn(!trayOpen && "max-md:hidden", "space-y-1")}>
            {/* Bench (drop zone) */}
      <div data-drop="bench" className={cn("rounded-xl py-1 transition-colors max-md:flex max-md:items-center max-md:gap-2", drag?.over?.kind === "bench" && "bg-chalk/10 ring-2 ring-chalk/40")}>
        <h3 className="font-semibold text-soft max-md:w-14 max-md:shrink-0 max-md:text-xs max-md:leading-tight md:text-[13px] md:mb-1.5">{t("l.bench", { n: state.bench.length })}</h3>
        <div className="max-md:flex md:grid md:grid-cols-2 gap-2 min-h-11 max-md:overflow-x-auto max-md:overscroll-x-contain max-md:min-w-0 max-md:flex-1 max-md:-mr-4 max-md:pr-4 no-scrollbar">
          {state.bench.length === 0 && <span className="text-[13px] text-muted self-center md:col-span-2">{editable ? t("l.benchEmpty") : "—"}</span>}
          {state.bench.map((id) => (
            <Chip key={id} player={byId.get(id)} a={availability.get(id) ?? "none"} selected={sel?.kind === "player" && sel.id === id}
              ghosted={dragging === id} onClick={() => tapPlayer(id)}
              onPress={editable ? (e) => begin(e, { playerId: id, fromSlot: null }, shortName(nameOf(id))) : undefined} />
          ))}
        </div>
      </div>

        {/* Remaining squad (drop zone: dropping here takes a player out of the lineup) */}
      <div data-drop="pool" className={cn("rounded-xl py-1 transition-colors max-md:flex max-md:items-center max-md:gap-2", drag?.over?.kind === "pool" && "bg-chalk/10 ring-2 ring-chalk/40")}>
        <h3 className="font-semibold text-soft max-md:w-14 max-md:shrink-0 max-md:text-xs max-md:leading-tight md:text-[13px] md:mb-1.5">{t("l.squad", { n: pool.length })}</h3>
        <div className="max-md:flex md:grid md:grid-cols-2 gap-2 min-h-11 max-md:overflow-x-auto max-md:overscroll-x-contain max-md:min-w-0 max-md:flex-1 max-md:-mr-4 max-md:pr-4 no-scrollbar">
          {pool.map((p) => (
            <Chip key={p.id} player={p} a={availability.get(p.id) ?? "none"} selected={sel?.kind === "player" && sel.id === p.id}
              ghosted={dragging === p.id} onClick={() => tapPlayer(p.id)}
              onPress={editable ? (e) => begin(e, { playerId: p.id, fromSlot: null }, shortName(p.name)) : undefined}
              onBench={editable ? () => edit((s) => benchPlayer(s, p.id)) : undefined} benchLabel={t("l.benchAria", { name: p.name })} />
          ))}
          {pool.length === 0 && <span className="text-xs text-muted self-center">{t("l.everyoneIn")}</span>}
        </div>
      </div>
      </div>

        {!editable && (
          <>
            <span role={message.error ? "alert" : "status"} className={cn("text-xs", message.error ? "text-no" : "text-yes")}>{message.text}</span>
            {placed.length === 0 && <p className="text-sm text-muted">{t("l.none")}</p>}
          </>
        )}
      </div>
      </div>
      {/* Shared Modal: Escape closes it, focus moves in and back, and Tab stays inside. */}
      <Modal open={sources !== null} onClose={() => setSources(null)} title={t("l.copyFrom")} size="sm">
        <div className="space-y-2">
          {sources?.length === 0 && <p className="text-sm text-muted">{t("l.noSaved")}</p>}
          {sources?.map((s) => (
            <button key={s.matchId} className="w-full surface-2 p-3 text-left text-sm" onClick={() => duplicate(s)}>
              {t("m.vs")} {s.opponent} <span className="text-muted">· {formatNumericDate(s.kickoff)} · {s.formation}</span>
            </button>
          ))}
          <button className="btn-ghost w-full" onClick={() => setSources(null)}>{t("c.cancel")}</button>
        </div>
      </Modal>

      {/* The player being dragged */}
      {drag && (
        <div className="fixed z-[70] pointer-events-none -translate-x-1/2 -translate-y-[130%] flex flex-col items-center gap-0.5"
          style={{ left: drag.x, top: drag.y }} aria-hidden>
          <span className="w-12 h-12 rounded-full bg-chalk text-ink font-display font-semibold text-lg flex items-center justify-center shadow-2xl ring-4 ring-card scale-110">
            {byId.get(drag.item.playerId)?.number ?? "•"}
          </span>
          <span className="text-xs font-medium bg-black/80 text-chalk rounded px-1.5 py-0.5">{drag.label}</span>
        </div>
      )}
    </section>
  );
}

function Chip({ player, a, selected, ghosted, onClick, onPress, onBench, benchLabel }: {
  player: Player | undefined; a: AvailabilityState; selected: boolean; ghosted?: boolean; onClick: () => void;
  onPress?: (e: React.PointerEvent) => void; onBench?: () => void; benchLabel?: string;
}) {
  if (!player) return null;
  return (
    <span className={cn("flex max-md:shrink-0 min-w-0 items-stretch rounded-[10px] border text-sm overflow-hidden select-none transition-opacity",
      selected ? "border-card bg-card/10" : "border-line bg-chalk/5", ghosted && "opacity-30")}>
      <button type="button" onClick={onClick} onPointerDown={onPress} onContextMenu={(e) => e.preventDefault()} aria-pressed={selected}
        style={{ WebkitTouchCallout: "none" }}
        className={cn("flex min-w-0 flex-1 items-center gap-2 pl-2.5 pr-2.5 py-2.5 text-left", onPress && "cursor-grab")}>
        <span className={cn("w-2 h-2 rounded-full", DOT[a])} aria-hidden />
        {player.number != null && <span className="font-display font-medium text-[15px] text-soft tabular-nums">{player.number}</span>}
        <span title={player.name} className="truncate">{shortName(player.name)}</span>
      </button>
      {onBench && <button type="button" aria-label={benchLabel} onClick={onBench} className="px-2.5 border-l border-line text-muted hover:text-chalk"><ArrowDownToLine className="w-3.5 h-3.5" /></button>}
    </span>
  );
}
