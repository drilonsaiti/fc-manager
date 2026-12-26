"use client";
import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronDown, Copy, Download, KeyRound, LogOut, Trash2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { createInvite, deleteInvite, deleteTeam, listInvites, listMembers, removeMember, renameTeam, setMemberRole, setPhonePrefix, setStrictLinks, startSeason, updatePublicProfile, type Invite } from "@/lib/db/teams";
import { friendlyError } from "@/lib/db/util";
import { exportTeam } from "@/lib/db/backup";
import { resetPlayerCodes } from "@/lib/db/players";
import { useInvalidate } from "@/hooks/data";
import { cn } from "@/lib/utils/cn";
import { useNotice } from "@/hooks/useNotice";
import { copyText } from "@/lib/utils/clipboard";
import { Badge } from "@/components/ui/Badge";
import { CalendarSettings } from "@/components/settings/CalendarSettings";
import { CoachReminders } from "@/components/settings/CoachReminders";
import { LeaveAndDelete } from "@/components/settings/LeaveAndDelete";
import { ask } from "@/components/ui/Confirm";
import { Field } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { SettingsSection } from "@/components/ui/Section";
import { Toast } from "@/components/ui/Toast";
import { LangSwitch } from "@/components/ui/LangSwitch";
import { useT } from "@/i18n";
import type { Role, Team } from "@/types";
import { FORMAT_KEYS, type GameFormat } from "@/features/formats/config";
import { safeImageUrl } from "@/lib/utils/safeImageUrl";
import { PUBLIC_DISCOVERY_ENABLED } from "@/lib/config/features";

interface ProfileDraft {
  isPublic: boolean; slug: string; defaultFormat: GameFormat; formats: GameFormat[]; logoUrl: string;
  city: string; level: string; bio: string; contactPreference: "in_app" | "email" | "phone";
  publicSchedule: boolean; publicRosterCount: boolean; publicContact: boolean;
}

export default function SettingsPage() {
  const { t } = useT();
  const { team, member, seasons, season, setSeasonId, isOwner, email, reload, signOut, userId } = useAuth();
  const router = useRouter();
  const [name, setName] = useState(team?.name ?? "");
  const [seasonName, setSeasonName] = useState("");
  const { notice, ok, fail } = useNotice();
  const invalidate = useInvalidate();
  const [inviteRole, setInviteRole] = useState<Role>("coach");
  const [deleteName, setDeleteName] = useState("");
  const [working, setWorking] = useState(false);

  const membersQ = useSWR(userId && team ? ["members", userId, team.id] : null, () => listMembers(team!.id));
  const invitesQ = useSWR(userId && team && isOwner ? ["invites", userId, team.id] : null, () => listInvites(team!.id));
  const members = membersQ.data ?? [];
  const invites: Invite[] = invitesQ.data ?? [];
  const refresh = async () => { await Promise.all([membersQ.mutate(), invitesQ.mutate()]); };

  if (!team || !member) return null;
  // Owners manage everyone except themselves and the club's founder (enforced in the database too).
  const canEditMember = (id: string) => isOwner && id !== userId && id !== team.createdBy;
  const isFounder = isOwner && team.createdBy === userId;
  const run = async (fn: () => Promise<void>, done?: string) => { try { await fn(); if (done) ok(done); } catch (e) { fail(friendlyError(e)); } };

  /** Everything the club has stored, saved as a file on this device. */
  async function downloadBackup() {
    if (!team || working) return;
    setWorking(true);
    await run(async () => {
      const data = await exportTeam(team.id);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      const slug = team.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "club";
      a.href = url; a.download = `${slug}-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }, t("s.backupDone"));
    setWorking(false);
  }

  async function removeClub(e: FormEvent) {
    e.preventDefault();
    if (!team || working) return;
    if (deleteName.trim() !== team.name.trim()) return fail(t("s.deleteMismatch"));
    setWorking(true);
    try {
      await deleteTeam(team.id);
      await reload();               // falls back to another team, or to the "create a club" screen
      router.replace("/dashboard");
    } catch (err) { fail(friendlyError(err)); setWorking(false); }
  }

  async function rename(e: FormEvent) {
    e.preventDefault();
    if (!team || !name.trim()) return;
    await run(async () => { await renameTeam(team.id, name); await reload(); }, t("s.saved"));
  }

  async function newSeason(e: FormEvent) {
    e.preventDefault();
    if (!team || !seasonName.trim()) return;
    if (!(await ask({ text: t("s.confirmSeason", { name: seasonName.trim() }), action: t("s.start") }))) return;
    await run(async () => { const id = await startSeason(team.id, seasonName.trim()); await reload(); setSeasonId(id); setSeasonName(""); }, t("s.seasonStarted"));
  }

  return (
    <div className="max-w-5xl">
      <Toast notice={notice} />
      <PageHeader title={t("s.title")} />

      <div className="mt-8">
        <SettingsSection title={t("s.account")}>
          <div className="surface p-4 flex items-center gap-3">
            <div className="flex-1 min-w-0"><p className="font-semibold truncate">{member.displayName}</p><p className="text-sm text-soft truncate">{email}</p></div>
            <Badge variant={member.role}>{t(`role.${member.role}`)}</Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            <LangSwitch />
            <Link href="/login?mode=reset" className="btn-secondary"><KeyRound className="w-4 h-4" aria-hidden />{t("s.changePassword")}</Link>
            <button className="btn-secondary" onClick={async () => { await signOut(); router.replace("/login"); }}><LogOut className="w-4 h-4" aria-hidden />{t("s.signOut")}</button>
          </div>
        </SettingsSection>

        {isOwner && (
          <SettingsSection title={t("s.clubName")}>
            <form onSubmit={rename} className="flex gap-2">
              <input className="input-field" aria-label={t("s.clubName")} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
              <button className="btn-secondary shrink-0" disabled={!name.trim() || name.trim() === team.name}>{t("c.save")}</button>
            </form>
          </SettingsSection>
        )}

        {isOwner && PUBLIC_DISCOVERY_ENABLED && <PublicProfileSettings key={team.id} team={team} reload={reload} ok={ok} fail={fail} />}

        {isOwner && (
          <SettingsSection title={t("s.links")}>
            <label className="surface p-4 flex items-start gap-3 cursor-pointer">
              <input type="checkbox" className="check mt-0.5" checked={team.strictLinks}
                onChange={(e) => run(async () => { await setStrictLinks(team.id, e.target.checked); await reload(); }, t("s.saved"))} />
              <span>
                <span className="block text-[15px] font-semibold">{t("s.strict")}</span>
                <span className="block text-sm text-soft mt-1">{t("s.strictHelp")}</span>
              </span>
            </label>
            <PhonePrefix key={team.id} team={team} onSave={(prefix) => run(async () => { await setPhonePrefix(team.id, prefix); await reload(); }, t("s.saved"))} />
          </SettingsSection>
        )}

        <SettingsSection title={t("s.seasons")}>
          <div className="surface divide-y divide-line overflow-hidden">
            {seasons.map((s) => (
              <button key={s.id} onClick={() => setSeasonId(s.id)} aria-pressed={season?.id === s.id} className="w-full flex items-center justify-between gap-3 px-4 min-h-12 text-[15px] text-left hover:bg-chalk/[.04]">
                <span className={cn(season?.id === s.id && "font-semibold")}>{s.name}</span>
                <span className="flex gap-2">{s.isActive && <Badge variant="yes">{t("c.current")}</Badge>}{season?.id === s.id && <Badge>{t("c.viewing")}</Badge>}</span>
              </button>
            ))}
          </div>
          {isOwner && (
            <form onSubmit={newSeason} className="flex gap-2">
              <input className="input-field" aria-label={t("s.newSeasonPh")} placeholder={t("s.newSeasonPh")} value={seasonName} onChange={(e) => setSeasonName(e.target.value)} maxLength={40} />
              <button className="btn-secondary shrink-0" disabled={!seasonName.trim()}>{t("s.start")}</button>
            </form>
          )}
        </SettingsSection>

        <SettingsSection title={t("s.staff")}>
          <ul className="surface divide-y divide-line">
            {members.map((m) => (
              <li key={m.userId} className="flex items-center gap-2 pl-4 pr-2 min-h-14 py-1.5 text-[15px]">
                <span className="flex-1 min-w-0 truncate">{m.displayName}</span>
                {canEditMember(m.userId) ? (
                  <select aria-label={t("s.changeRole", { name: m.displayName })} value={m.role}
                    onChange={(e) => run(async () => { await setMemberRole(team.id, m.userId, e.target.value as Role); await refresh(); }, t("s.saved"))}
                    className="input-field !w-auto !min-h-10 !py-1.5">
                    {(["owner", "coach", "staff"] as const).map((r) => <option key={r} value={r} className="bg-panel">{t(`role.${r}`)}</option>)}
                  </select>
                ) : <span className="pr-2"><Badge variant={m.role}>{t(`role.${m.role}`)}</Badge></span>}
                {canEditMember(m.userId) && (
                  <button aria-label={t("s.removeAria", { name: m.displayName })} className="btn-icon hover:!text-no"
                    onClick={async () => { if (await ask({ text: t("s.confirmRemove", { name: m.displayName }), action: t("l.remove"), danger: true })) await run(async () => { await removeMember(team.id, m.userId); await refresh(); }); }}><Trash2 className="w-4 h-4" aria-hidden /></button>
                )}
              </li>
            ))}
          </ul>
          {isOwner && (
            <>
              <div className="surface p-4 space-y-3">
                <fieldset>
                  <legend className="text-sm font-medium text-soft mb-2">{t("s.inviteAs")}</legend>
                  <div className="seg grid-cols-3" role="radiogroup">
                    {(["owner", "coach", "staff"] as const).map((r) => (
                      <button key={r} type="button" role="radio" aria-checked={inviteRole === r} onClick={() => setInviteRole(r)}>{t(`role.${r}`)}</button>
                    ))}
                  </div>
                  <p className="text-[13px] text-soft mt-2.5">{t(`s.roleHelp.${inviteRole}` as "s.roleHelp.owner")}</p>
                </fieldset>
                <button className="btn-primary w-full sm:w-auto"
                  onClick={() => run(async () => { if (!userId) return; await createInvite(team.id, inviteRole, userId); await refresh(); })}>
                  {t("s.createInvite", { role: t(`role.${inviteRole}`) })}
                </button>
              </div>
              {invites.length > 0 && <ul className="surface divide-y divide-line">{invites.map((i) => (
                <li key={i.code} className="pl-4 pr-1.5 min-h-14 py-1.5 flex items-center gap-1.5 text-sm">
                  <code className="flex-1 min-w-0 tracking-wide [overflow-wrap:anywhere] text-soft">{i.code}</code>
                  <Badge variant={i.role}>{t(`role.${i.role}`)}</Badge>
                  <button aria-label={t("s.copyInviteLink")} title={t("s.copyInviteLink")} className="btn-icon" onClick={async () => {
                    const url = new URL("/login", window.location.origin);
                    url.searchParams.set("mode", "join");
                    url.hash = `invite=${i.code}`; // after "#": never sent to a server, so never in a log
                    if (await copyText(url.toString())) ok(t("s.inviteLinkCopied")); else fail(t("c.copyFail"));
                  }}><Copy className="w-4 h-4" aria-hidden /></button>
                  <button aria-label={t("s.deleteInvite")} title={t("s.deleteInvite")} className="btn-icon hover:!text-no" onClick={() => run(async () => { await deleteInvite(i.code); await refresh(); })}><Trash2 className="w-4 h-4" aria-hidden /></button>
                </li>
              ))}</ul>}
              {invites.length > 0 && <p className="text-[13px] text-muted">{t("s.inviteHelp")}</p>}
            </>
          )}
        </SettingsSection>

        <CalendarSettings team={team} reload={reload} ok={ok} fail={fail} />
        {userId && <CoachReminders key={team.id} teamId={team.id} userId={userId} fail={fail} />}

        {isOwner && (
          <SettingsSection title={t("s.data")}>
            <div className="surface divide-y divide-line">
              <div className="p-4 space-y-3">
                <p className="text-sm text-soft">{t("s.backupHelp")}</p>
                <button className="btn-secondary" disabled={working} onClick={downloadBackup}><Download className="w-4 h-4" aria-hidden />{working ? t("c.wait") : t("s.backup")}</button>
              </div>
              <div className="p-4 space-y-3">
                <p className="text-sm text-soft">{t("s.newLinksHelp")}</p>
                <button className="btn-secondary" disabled={working}
                  onClick={async () => { if (await ask({ text: t("s.confirmNewLinks"), action: t("s.newLinks") })) await run(async () => { await resetPlayerCodes(team.id); await invalidate("players"); }, t("s.newLinksDone")); }}>
                  <KeyRound className="w-4 h-4" aria-hidden />{t("s.newLinks")}
                </button>
              </div>
            </div>
          </SettingsSection>
        )}

        {/* The only owner cannot leave (the database refuses it too): somebody has to look after the club. */}
        <LeaveAndDelete canLeave={!isOwner || members.filter((m) => m.role === "owner").length > 1} fail={fail} />

        {isFounder && (
          <SettingsSection title={t("s.danger")} danger>
            <form onSubmit={removeClub} className="surface !border-no/35 p-4 space-y-4">
              <p className="text-sm text-soft">{t("s.deleteHelp", { name: team.name })}</p>
              <Field label={t("s.deleteType")}>
                <input className="input-field" value={deleteName} onChange={(e) => setDeleteName(e.target.value)} autoComplete="off" spellCheck={false} placeholder={team.name} />
              </Field>
              <button className="btn bg-no text-ink" disabled={working || deleteName.trim() !== team.name.trim()}>{t("s.deleteBtn")}</button>
            </form>
          </SettingsSection>
        )}
      </div>
    </div>
  );
}

/** The country code for WhatsApp links to numbers that start with 0. */
function PhonePrefix({ team, onSave }: { team: Team; onSave: (prefix: string) => Promise<void> }) {
  const { t } = useT();
  const [prefix, setPrefix] = useState(team.phonePrefix);
  return (
    <form className="surface p-4" onSubmit={(e) => { e.preventDefault(); void onSave(prefix); }}>
      <label htmlFor="phone-prefix" className="block text-[15px] font-semibold">{t("s.phonePrefix")}</label>
      <p id="phone-prefix-help" className="text-sm text-soft mt-1">{t("s.phonePrefixHelp")}</p>
      <div className="mt-3 flex gap-2">
        <span className="relative w-32">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden>+</span>
          <input id="phone-prefix" aria-describedby="phone-prefix-help" className="input-field !pl-7" inputMode="numeric" value={prefix} placeholder="389"
            onChange={(e) => setPrefix(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 4))} />
        </span>
        <button className="btn-secondary shrink-0" disabled={prefix === team.phonePrefix}>{t("c.save")}</button>
      </div>
    </form>
  );
}

function PublicProfileSettings({ team, reload, ok, fail }: { team: Team; reload: () => Promise<void>; ok: (text: string) => void; fail: (text: string) => void }) {
  const { t } = useT();
  const [profile, setProfile] = useState<ProfileDraft>(() => ({
    isPublic: team.isPublic, slug: team.slug ?? "", defaultFormat: team.defaultFormat,
    formats: team.formats, logoUrl: team.logoUrl ?? "", city: team.city, level: team.level, bio: team.bio,
    contactPreference: team.contactPreference, publicSchedule: team.publicSchedule,
    publicRosterCount: team.publicRosterCount, publicContact: team.publicContact,
  }));
  const imageUrlInvalid = !!profile.logoUrl.trim() && !safeImageUrl(profile.logoUrl);
  async function save(e: FormEvent) {
    e.preventDefault();
    const slug = profile.slug.trim().toLowerCase();
    if (profile.isPublic && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) { fail(t("err.invalid")); return; }
    const logoUrl = safeImageUrl(profile.logoUrl);
    if (profile.logoUrl.trim() && !logoUrl) { fail(t("s.logoUrlInvalid")); return; }
    const formats = profile.formats.includes(profile.defaultFormat) ? profile.formats : [...profile.formats, profile.defaultFormat];
    try {
      await updatePublicProfile(team.id, { ...profile, slug: slug || null, formats, logoUrl });
      await reload(); ok(t("s.saved"));
    } catch (e) { fail(friendlyError(e)); }
  }
  return <SettingsSection title={t("s.publicProfile")} help={t("s.profileHelp")}><details className="surface group">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 min-h-14 [&::-webkit-details-marker]:hidden">
      <span className="flex items-center gap-2.5 min-w-0"><span className={cn("w-2 h-2 rounded-full shrink-0", team.isPublic ? "bg-yes" : "bg-muted")} aria-hidden />
        <span className="truncate text-[15px]">{team.isPublic && team.slug ? `/teams/${team.slug}` : t("s.makePublic")}</span></span>
      <span className="flex items-center gap-2 text-sm text-soft">{t("c.edit")}<ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-muted transition-transform duration-200 group-open:rotate-180" /></span>
    </summary>
    <form onSubmit={save} className="border-t border-line p-4 space-y-5">
      <label className="flex gap-3 items-start text-sm"><input type="checkbox" className="check mt-0.5" checked={profile.isPublic}
        onChange={(e) => setProfile({ ...profile, isPublic: e.target.checked })} />
        <span><span className="font-semibold text-[15px]">{t("s.makePublic")}</span></span>
      </label>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label={t("s.profileSlug")}><input className="input-field" value={profile.slug} onChange={(e) => setProfile({ ...profile, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-") })} maxLength={80} placeholder="your-team" /></Field>
        <Field label={t("s.city")}><input className="input-field" value={profile.city} onChange={(e) => setProfile({ ...profile, city: e.target.value })} maxLength={100} /></Field>
        <Field label={t("s.logoUrl")}><input className="input-field" type="url" value={profile.logoUrl} onChange={(e) => setProfile({ ...profile, logoUrl: e.target.value })} maxLength={500} autoComplete="url" aria-describedby="logo-url-help" />
          <span id="logo-url-help" className="mt-1 block text-xs text-muted">{t("s.logoUrlHelp")}</span>
          {imageUrlInvalid && <span role="alert" className="mt-1 block text-xs text-no">{t("s.logoUrlInvalid")}</span>}</Field>
        <Field label={t("s.level")}><select className="input-field" value={profile.level} onChange={(e) => setProfile({ ...profile, level: e.target.value })}>
          {(["any", "beginner", "recreational", "intermediate", "competitive", "elite"] as const).map((x) => <option key={x} value={x}>{t(`level.${x}` as "level.any")}</option>)}
        </select></Field>
        <Field label={t("fmt.label")}><select className="input-field" value={profile.defaultFormat} onChange={(e) => setProfile({ ...profile, defaultFormat: e.target.value as GameFormat })}>
          {FORMAT_KEYS.map((x) => <option key={x} value={x}>{t(`fmt.${x}` as "fmt.11v11")}</option>)}
        </select></Field>
        <Field label={t("s.contactPreference")}><select className="input-field" value={profile.contactPreference} onChange={(e) => setProfile({ ...profile, contactPreference: e.target.value as ProfileDraft["contactPreference"] })}>
          <option value="in_app">{t("s.contact.in_app")}</option><option value="email">{t("s.contact.email")}</option><option value="phone">{t("s.contact.phone")}</option>
        </select></Field>
      </div>
      <fieldset><legend className="text-[13px] font-medium text-soft mb-2">{t("pub.formats")}</legend><div className="flex flex-wrap gap-2">
        {FORMAT_KEYS.map((x) => <label key={x} className="surface-2 px-3 min-h-11 text-sm flex items-center gap-2 cursor-pointer"><input type="checkbox" className="check" checked={profile.formats.includes(x)}
          onChange={(e) => setProfile({ ...profile, formats: e.target.checked ? [...profile.formats, x] : profile.formats.filter((f) => f !== x) })} />{t(`fmt.${x}` as "fmt.11v11")}</label>)}
      </div></fieldset>
      <Field label={t("s.bio")}><textarea className="input-field" rows={3} value={profile.bio} onChange={(e) => setProfile({ ...profile, bio: e.target.value })} maxLength={500} /></Field>
      <div>
        {([["publicSchedule", "s.publicSchedule"], ["publicRosterCount", "s.publicRoster"], ["publicContact", "s.publicContact"]] as const).map(([key, label]) => (
          <label key={key} className="flex gap-3 items-center min-h-10 text-sm cursor-pointer"><input type="checkbox" className="check" checked={profile[key]} onChange={(e) => setProfile({ ...profile, [key]: e.target.checked })} />{t(label)}</label>
        ))}
      </div>
      <button className="btn-primary">{t("c.save")}</button>
    </form>
  </details></SettingsSection>;
}
