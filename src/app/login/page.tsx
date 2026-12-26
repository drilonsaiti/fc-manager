"use client";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { createTeam, joinTeam, deleteAccount } from "@/lib/db/teams";
import { ask, ConfirmHost } from "@/components/ui/Confirm";
import { friendlyError } from "@/lib/db/util";
import { useAuth } from "@/contexts/AuthContext";
import { readSecretParam, stripSecretParam } from "@/lib/utils/secretParam";
import { useT, type MessageKey } from "@/i18n";
import { Field } from "@/components/ui/Field";
import { LangSwitch } from "@/components/ui/LangSwitch";
import { CAPTCHA_ENABLED, Turnstile } from "@/components/ui/Turnstile";

/** "forgot" asks for a reset email; "reset" is where that email's link lands to choose a new password. */
type Mode = "signin" | "create" | "join" | "forgot" | "reset";

/** New accounts need at least this many characters (set the same in Supabase → Auth → Email). */
const MIN_PASSWORD = 8;

const startMode = (m: string | null): Mode => (m === "create" || m === "join" || m === "reset" ? m : "signin");

const TABS: { id: Mode; label: MessageKey }[] = [
  { id: "signin", label: "login.signin" },
  { id: "create", label: "login.newClub" },
  { id: "join", label: "login.join" },
];

export default function LoginPage() {
  // useSearchParams needs a Suspense boundary so the rest of the page can still be prerendered.
  return <Suspense><Login /></Suspense>;
}

function Login() {
  const params = useSearchParams();
  const { userId, member, loading, loadError, reload, signOut } = useAuth();
  const router = useRouter();
  const { t } = useT();
  const [mode, setMode] = useState<Mode>(() => startMode(params.get("mode")));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [club, setClub] = useState("");
  const [code, setCode] = useState(() => readSecretParam("invite", "code") ?? "");
  const [trap, setTrap] = useState(""); // honeypot: people never see or fill this
  const shownAt = useRef(0);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaReset, setCaptchaReset] = useState(0);

  useEffect(() => { shownAt.current = Date.now(); stripSecretParam("invite", "code"); }, []);

  useEffect(() => {
    // The reset link signs the coach in; they must still get to choose the new password first.
    if (!loading && userId && member && mode !== "reset") router.replace("/dashboard");
  }, [loading, userId, member, mode, router]);

  async function removeAccount() {
    if (busy || !(await ask({ text: t("s.deleteAccountHelp"), action: t("s.deleteAccount"), danger: true }))) return;
    setBusy(true);
    try { await deleteAccount(); await signOut(); } catch (err) { setError(friendlyError(err)); } finally { setBusy(false); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");

    // Bots: pretend to work, do nothing. (Supabase Auth has its own rate limits on top.) The timer does not
    // apply to signing in: a password manager can fill and send the form in well under a second.
    if (trap.trim() !== "" || (mode !== "signin" && Date.now() - shownAt.current < 1200)) {
      setBusy(true);
      setTimeout(() => setBusy(false), 1500);
      return;
    }

    if (mode === "reset") {
      if (!userId) return;
      if (password.length < MIN_PASSWORD) return setError(t("err.shortPassword"));
      setBusy(true);
      try {
        const { error: err } = await supabase().auth.updateUser({ password });
        if (err) throw err;
        setPassword("");
        setInfo(t("login.resetDone"));
        setMode("signin"); // already signed in: the redirect above takes over
      } catch (err) {
        setError(friendlyError(err, err instanceof Error ? err.message : undefined));
      } finally { setBusy(false); }
      return;
    }

    if (mode === "forgot") {
      if (CAPTCHA_ENABLED && !captcha) return setError(t("login.errCaptcha"));
      setBusy(true);
      try {
        const { error: err } = await supabase().auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/login?mode=reset`, captchaToken: captcha ?? undefined,
        });
        if (err) throw err;
        // The same answer whether or not the address has an account, so nobody can probe for coaches' emails.
        setInfo(t("login.resetSent"));
      } catch (err) {
        setError(friendlyError(err));
      } finally {
        setBusy(false);
        if (CAPTCHA_ENABLED) setCaptchaReset((n) => n + 1);
      }
      return;
    }

    const needsAuthCall = !(userId && mode !== "signin");
    if (needsAuthCall && CAPTCHA_ENABLED && !captcha) { setError(t("login.errCaptcha")); return; }
    const captchaToken = captcha ?? undefined;

    setBusy(true);
    try {
      const auth = supabase().auth;
      if (userId && mode !== "signin") {
        // Already signed in (e.g. the account was made earlier but the club step failed): only the club is missing.
        if (!name.trim()) throw new Error(t("login.errName"));
        if (mode === "create") { if (!club.trim()) throw new Error(t("login.errClub")); await createTeam(club.trim(), name.trim()); }
        else { if (!code.trim()) throw new Error(t("login.errCode")); await joinTeam(code.trim(), name.trim()); }
      } else if (mode === "signin") {
        const { error: err } = await auth.signInWithPassword({ email: email.trim(), password, options: { captchaToken } });
        if (err) throw err;
      } else {
        if (!name.trim()) throw new Error(t("login.errName"));
        if (mode === "create" && !club.trim()) throw new Error(t("login.errClub"));
        if (mode === "join" && !code.trim()) throw new Error(t("login.errCode"));
        if (password.length < MIN_PASSWORD) throw new Error(t("err.shortPassword"));
        const { data, error: err } = await auth.signUp({ email: email.trim(), password, options: { captchaToken } });
        if (err) throw err;
        if (!data.session) {
          throw new Error("Email not confirmed");
        }
        if (mode === "create") await createTeam(club.trim(), name.trim());
        else await joinTeam(code.trim(), name.trim());
      }
      await reload();
      router.replace("/dashboard");
    } catch (err) {
      setError(friendlyError(err, err instanceof Error ? err.message : undefined));
      setBusy(false);
      // A CAPTCHA token works once: get a fresh one for the next try.
      if (needsAuthCall && CAPTCHA_ENABLED) setCaptchaReset((n) => n + 1);
    }
  }

  const signingIn = mode === "signin", newAccount = mode === "create" || mode === "join";
  const heading = mode === "forgot" ? t("login.forgot") : mode === "reset" ? t("s.changePassword") : null;

  return (
    <main className="min-h-dvh bg-ground lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <ConfirmHost />
      {/* The pitch: half the screen on a desktop, a band at the top on a phone. */}
      <div className="stripes relative overflow-hidden border-b lg:border-b-0 lg:border-r border-line px-5 lg:px-12 pt-[calc(1rem+env(safe-area-inset-top))] pb-7 lg:py-10 flex flex-col">
        <svg viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 w-full h-full text-chalk/[.13]" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
          <path d="M-20 400H620M0 0" /><circle cx="300" cy="400" r="120" /><circle cx="300" cy="400" r="4" fill="currentColor" />
          <path d="M130 -10V130H470V-10M220 -10V52H380V-10M130 810V670H470V810M220 810V748H380V810M250 130a62 62 0 0 0 100 0M250 670a62 62 0 0 1 100 0" />
        </svg>
        <div className="relative flex items-center justify-between gap-3">
          <Link href="/" className="font-display font-semibold uppercase text-xl lg:text-2xl whitespace-nowrap">FC Manager</Link>
          <LangSwitch />
        </div>
        <p className="relative title text-3xl lg:text-6xl mt-7 lg:mt-auto max-w-xl [text-wrap:balance]">{t("login.tagline")}</p>
        <p className="relative mt-3 lg:mt-5 text-sm lg:text-base text-soft max-w-md">{t("login.playersNote")}</p>
      </div>

      <div className="flex justify-center lg:items-center px-5 py-7 lg:p-12">
        <div className="w-full max-w-sm">
          {heading ? <h1 className="text-2xl font-semibold mb-6">{heading}</h1> : (
            <div className="seg grid-cols-3 mb-6" role="tablist">
              {TABS.map((tab) => (
                <button key={tab.id} type="button" role="tab" aria-selected={mode === tab.id} onClick={() => { setMode(tab.id); setError(""); setInfo(""); }}>{t(tab.label)}</button>
              ))}
            </div>
          )}

          {!loading && !busy && userId && !member && mode !== "reset" && (
            <div role="status" className="surface p-4 mb-6 text-sm space-y-2">
              <p className="text-card font-semibold">{t("login.noClub")}</p>
              {loadError && <p className="text-no">{t("login.loadFail", { error: loadError })}</p>}
              <p className="text-soft">{t("login.noClubHelp")}</p>
              <button type="button" className="underline underline-offset-4 text-soft hover:text-chalk" onClick={() => signOut()}>{t("login.otherAccount")}</button>
              {/* Somebody who has left their last club can no longer reach Settings. */}
              {!loadError && <button type="button" className="block underline underline-offset-4 text-soft hover:text-no" onClick={removeAccount}>{t("s.deleteAccount")}</button>}
            </div>
          )}

          <form onSubmit={submit} className="space-y-4">
            {mode === "forgot" && <p className="text-[15px] text-soft">{t("login.resetHelp")}</p>}
            {mode === "reset" && !loading && !userId && <p role="alert" className="text-[15px] text-maybe">{t("login.resetExpired")}</p>}
            {newAccount && (
              <Field label={t("login.name")}><input className="input-field" name="name" value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
            )}
            {mode === "create" && (
              <Field label={t("login.club")}><input className="input-field" name="club" autoComplete="organization" value={club} onChange={(e) => setClub(e.target.value)} maxLength={60} /></Field>
            )}
            {mode === "join" && (
              <Field label={t("login.code")}><input className="input-field tracking-wide" name="invite-code" value={code}
                onChange={(e) => setCode(e.target.value)} autoCapitalize="none" autoComplete="off" spellCheck={false} /></Field>
            )}
            {mode === "reset" ? (userId && (
              <Field label={t("login.newPassword")}><input className="input-field" type="password" name="new-password"
                value={password} required minLength={MIN_PASSWORD} autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} /></Field>
            )) : !(userId && newAccount) && (
              <>
                <Field label={t("login.email")}><input className="input-field" type="email" name="email" spellCheck={false} value={email} required
                  autoComplete="email" onChange={(e) => setEmail(e.target.value)} /></Field>
                {mode !== "forgot" && (
                  <Field label={t(signingIn ? "login.password" : "login.passwordNew")}><input className="input-field" type="password" name="password" value={password}
                    // Sign-in accepts older 6-character passwords; new accounts need 8+.
                    required minLength={signingIn ? 1 : MIN_PASSWORD} autoComplete={signingIn ? "current-password" : "new-password"}
                    onChange={(e) => setPassword(e.target.value)} /></Field>
                )}
                <Turnstile onToken={setCaptcha} resetKey={captchaReset} action={signingIn ? "login" : mode === "forgot" ? "recover" : "signup"} />
              </>
            )}

            {/* Honeypot */}
            <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
              <label>Website<input tabIndex={-1} autoComplete="off" name="website" value={trap} onChange={(e) => setTrap(e.target.value)} /></label>
            </div>

            {error && <p role="alert" className="text-no text-sm">{error}</p>}
            {info && <p role="status" className="text-yes text-sm">{info}</p>}
            {!(mode === "reset" && !userId) && (
              <button className="btn-primary w-full !min-h-12 !text-base" disabled={busy}>
                {busy ? t("c.wait") : signingIn ? t("login.signin") : mode === "create" ? t("login.btnCreate")
                  : mode === "join" ? t("login.btnJoin") : mode === "forgot" ? t("login.resetSend") : t("login.setPassword")}
              </button>
            )}
            {!newAccount && (
              <button type="button" className="block mx-auto min-h-10 px-3 text-sm text-soft underline underline-offset-4 decoration-muted hover:text-chalk"
                onClick={() => { setMode(signingIn || (mode === "reset" && !userId) ? "forgot" : "signin"); setError(""); setInfo(""); }}>
                {signingIn ? t("login.forgot") : mode === "reset" && !userId ? t("login.resetAgain") : t("login.backToSignin")}
              </button>
            )}
          </form>
        </div>
      </div>
    </main>
  );
}
