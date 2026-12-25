"use client";
import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { createTeam, joinTeam } from "@/lib/db/teams";
import { friendlyError } from "@/lib/db/util";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils/cn";
import { readSecretParam, stripSecretParam } from "@/lib/utils/secretParam";
import { useT, type MessageKey } from "@/i18n";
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

  return (
    <main className="min-h-dvh bg-pitch-950 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="font-display text-5xl tracking-wide">FC MANAGER</h1>
          <p className="text-pitch-400 text-sm mt-1">{t("login.tagline")}</p>
          <LangSwitch className="mt-4" />
        </div>

        {mode !== "forgot" && mode !== "reset" && (
          <div className="grid grid-cols-3 gap-1 p-1 surface-2 mb-4" role="tablist">
            {TABS.map((tab) => (
              <button key={tab.id} type="button" role="tab" aria-selected={mode === tab.id}
                onClick={() => { setMode(tab.id); setError(""); setInfo(""); }}
                className={cn("py-2 rounded-lg text-xs font-medium transition-colors",
                  mode === tab.id ? "bg-white text-black" : "text-pitch-400 hover:text-white")}>
                {t(tab.label)}
              </button>
            ))}
          </div>
        )}

        {!loading && userId && !member && mode !== "reset" && (
          <div role="status" className="surface p-4 mb-4 text-sm space-y-2">
            <p className="text-amber-400 font-medium">{t("login.noClub")}</p>
            {loadError && <p className="text-red-400">{t("login.loadFail", { error: loadError })}</p>}
            <p className="text-pitch-300">{t("login.noClubHelp")}</p>
            <button type="button" className="underline text-pitch-400" onClick={() => signOut()}>{t("login.otherAccount")}</button>
          </div>
        )}

        <form onSubmit={submit} className="surface p-5 space-y-3">
          {mode === "forgot" && <p className="text-sm text-pitch-300">{t("login.resetHelp")}</p>}
          {mode === "reset" && !loading && !userId && <p role="alert" className="text-sm text-amber-400">{t("login.resetExpired")}</p>}
          {mode !== "signin" && mode !== "forgot" && mode !== "reset" && (
            <input className="input-field" aria-label={t("login.name")} name="name" placeholder={t("login.name")} value={name} autoComplete="name"
              onChange={(e) => setName(e.target.value)} maxLength={60} />
          )}
          {mode === "create" && (
            <input className="input-field" aria-label={t("login.club")} name="club" autoComplete="organization" placeholder={t("login.club")} value={club}
              onChange={(e) => setClub(e.target.value)} maxLength={60} />
          )}
          {mode === "join" && (
            <input className="input-field font-mono tracking-wider" aria-label={t("login.code")} name="invite-code" placeholder={t("login.code")} value={code}
              onChange={(e) => setCode(e.target.value)} autoCapitalize="none" autoComplete="off" spellCheck={false} />
          )}
          {mode === "reset" ? (userId && (
            <input className="input-field" type="password" name="new-password" aria-label={t("login.newPassword")} placeholder={t("login.newPassword")}
              value={password} required minLength={MIN_PASSWORD} autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} />
          )) : !(userId && mode !== "signin" && mode !== "forgot") && (
            <>
              <input className="input-field" type="email" name="email" aria-label={t("login.email")} spellCheck={false} placeholder={t("login.email")} value={email} required
                autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
              {mode !== "forgot" && (
                <input className="input-field" type="password" name="password"
                  aria-label={t(mode === "signin" ? "login.password" : "login.passwordNew")}
                  placeholder={t(mode === "signin" ? "login.password" : "login.passwordNew")} value={password}
                  // Sign-in accepts older 6-character passwords; new accounts need 8+.
                  required minLength={mode === "signin" ? 1 : MIN_PASSWORD} autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  onChange={(e) => setPassword(e.target.value)} />
              )}
              <Turnstile onToken={setCaptcha} resetKey={captchaReset} action={mode === "signin" ? "login" : mode === "forgot" ? "recover" : "signup"} />
            </>
          )}

          {/* Honeypot */}
          <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
            <label>Website<input tabIndex={-1} autoComplete="off" name="website" value={trap} onChange={(e) => setTrap(e.target.value)} /></label>
          </div>

          {error && <p role="alert" className="text-red-400 text-sm">{error}</p>}
          {info && <p role="status" className="text-green-400 text-sm">{info}</p>}
          {!(mode === "reset" && !userId) && (
            <button className="btn-primary w-full py-3 disabled:opacity-60" disabled={busy}>
              {busy ? t("c.wait") : mode === "signin" ? t("login.signin") : mode === "create" ? t("login.btnCreate")
                : mode === "join" ? t("login.btnJoin") : mode === "forgot" ? t("login.resetSend") : t("login.setPassword")}
            </button>
          )}
          {(mode === "signin" || mode === "forgot" || mode === "reset") && (
            <button type="button" className="block mx-auto text-xs text-pitch-400 underline"
              onClick={() => { setMode(mode === "signin" || (mode === "reset" && !userId) ? "forgot" : "signin"); setError(""); setInfo(""); }}>
              {mode === "signin" ? t("login.forgot") : mode === "reset" && !userId ? t("login.resetAgain") : t("login.backToSignin")}
            </button>
          )}
        </form>

        <p className="text-pitch-500 text-xs text-center mt-4">
          {t("login.playersNote")}
        </p>
      </div>
    </main>
  );
}
