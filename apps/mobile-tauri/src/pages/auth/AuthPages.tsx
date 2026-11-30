import * as React from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Alert, Button, Field, Input, PasswordInput, Sheet, useToast } from "@scholarity/ui";
import type { MeDTO } from "@scholarity/shared";
import { useAuth } from "../../lib/auth";
import { api, errMsg } from "../../lib/api";
import { hostedDemo } from "../../lib/environment";
import { LogoMark } from "../../components/Logo";
import { OfflineBar } from "../../components/Shell";
import "./credentials.css";
import "./welcome.css";

function AuthFrame({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return <div className="mx-auto flex min-h-full w-full max-w-md flex-col px-5" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 28px)", paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 24px)" }}>
    <Link to="/welcome" className="mb-8 inline-flex items-center gap-2" aria-label="Scholarity home"><LogoMark size={36} /><span className="font-display text-xl font-extrabold">Scholarity</span></Link>
    <h1 className="text-[28px] font-extrabold leading-tight">{title}</h1>
    {subtitle && <p className="mt-1.5 text-[15px] text-muted">{subtitle}</p>}
    <OfflineBar /><div className="mt-6 flex flex-1 flex-col">{children}</div>
  </div>;
}

const desktopAuth = window.matchMedia('(min-width: 52rem)');
function subscribeAuthWidth(notify: () => void) {
  desktopAuth.addEventListener('change', notify);
  return () => desktopAuth.removeEventListener('change', notify);
}
function useDesktopAuth() {
  return React.useSyncExternalStore(subscribeAuthWidth, () => desktopAuth.matches);
}

export function Welcome() {
  const desktop = useDesktopAuth();
  const [params] = useSearchParams();
  const requested = params.get('form');
  const mode = requested === 'login' || requested === 'register' ? requested : 'welcome';
  const panel = React.useRef<HTMLDivElement>(null);
  const previous = React.useRef(mode);
  React.useEffect(() => {
    if (previous.current !== mode) panel.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    previous.current = mode;
  }, [mode]);
  if (!desktop && mode !== 'welcome') return <Navigate replace to={'/' + mode} />;
  return <main className="musuan-welcome">
    <div ref={panel} key={mode} className="musuan-welcome__content" data-panel={mode}>
      {mode !== 'welcome' ? <Credentials signup={mode === 'register'} /> : <>

      <h1 tabIndex={-1}>Everything Musuan,<br />in one place.</h1>
      <p>Official announcements, the campus calendar and map, and a respectful space to talk things through.</p>
      <nav aria-label="Get started">
        <Link to={desktop ? '?form=register' : '/register'} className="musuan-welcome__primary">Create account</Link>
        {hostedDemo && <Link to="/announcements" className="musuan-welcome__guest">Browse without an account</Link>}
        <span className="musuan-welcome__divider" aria-hidden="true">or</span>
        <Link to={desktop ? '?form=login' : '/login'} className="musuan-welcome__secondary">Sign in</Link>
      </nav>
      </>}
    </div>
  </main>;
}

function AuthScreen({ signup }: { signup: boolean }) {
  const desktop = useDesktopAuth();
  if (desktop) return <Navigate replace to={'/welcome?form=' + (signup ? 'register' : 'login')} />;
  return <main className="mobile-auth-screen"><Credentials signup={signup} standalone /></main>;
}
export const Login = () => <AuthScreen signup={false} />;
export const Register = () => <AuthScreen signup />;

function Credentials({ signup, standalone = false }: { signup: boolean; standalone?: boolean }) {
  const { login, register } = useAuth();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [privacy, setPrivacy] = React.useState(false);
  const [showRequirement, setShowRequirement] = React.useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    const email = String(data.get("email")).trim();
    const password = String(data.get("password"));
    const displayName = String(data.get("name") ?? "").trim();
    if (signup && displayName.length < 2) { setError("Enter a name with at least two characters."); return; }
    if (signup && password !== String(data.get("confirmPassword"))) { setError("Passwords do not match."); return; }
    setError(""); setBusy(true);
    try {
      if (signup) await register({ displayName, email, password, role: "student", consent: true });
      else await login(email, password);
      // GuestOnly routes the established session to the role-specific landing page.
    } catch (err) { setError(errMsg(err)); } finally { setBusy(false); }
  }
  return <section className="credentials-frame" aria-labelledby="credentials-title">
    <Link className="welcome-back" to="/welcome" aria-label="Back to welcome">← Back</Link>
    <Link to="/welcome" className="mx-auto mb-5 flex w-fit flex-col items-center gap-2.5 font-bold" aria-label="Scholarity home">
      <span className="credentials-monogram" aria-hidden="true" />
      <span className="font-display text-[32px] font-extrabold tracking-[-0.025em]">Scholarity</span>
    </Link>
    <h1 id="credentials-title" tabIndex={-1} className="text-[28px] leading-tight font-extrabold tracking-[-0.025em]">{signup ? "Create an account" : "Welcome back"}</h1>
    <p className="mt-1.5 mb-5 text-sm text-muted">{signup ? "Join Scholarity with your email and a password." : "Sign in with your email and password."}</p>
    <OfflineBar />
    <form onSubmit={submit} className="flex flex-col gap-4">
      {error && <Alert tone="danger">{error}</Alert>}
      {signup && <Field label="Name" htmlFor="name"><Input id="name" name="name" autoComplete="name" required minLength={2} maxLength={60} /></Field>}
      <Field label="Email" htmlFor="email"><Input id="email" name="email" type="email" autoComplete="email" inputMode="email" placeholder="juan.delacruz@example.com" required maxLength={254} /></Field>
      <Field label="Password" htmlFor="password">
        <div className="password-entry">
          <PasswordInput id="password" name="password" autoComplete={signup ? "new-password" : "current-password"} placeholder={signup ? "Choose a password" : "Enter your password"} required minLength={signup ? 12 : undefined} maxLength={128}
            aria-describedby={signup ? 'password-requirement' : undefined}
            onFocus={() => setShowRequirement(signup)} onClick={() => setShowRequirement(signup)} onBlur={() => setShowRequirement(false)}
            onKeyDown={e => { if (e.key === 'Escape') setShowRequirement(false); }} />
          {signup && <span id="password-requirement" role="tooltip" hidden={!showRequirement} className="password-requirement">At least 12 characters.</span>}
        </div>
      </Field>
      {signup && <Field label="Confirm password" htmlFor="confirmPassword"><PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" placeholder="Repeat your password" required minLength={12} maxLength={128} /></Field>}
      {signup && <button className="self-start text-sm font-semibold text-brand underline" type="button" onClick={() => setPrivacy(true)}>Privacy Notice</button>}
      {!signup && !hostedDemo && <Link to="/forgot" className="self-end text-sm font-medium text-brand">Forgot password?</Link>}
      <Button type="submit" size="lg" loading={busy}>{signup ? "Create account" : "Sign in"}</Button>
    </form>
    <Link className="pt-6 text-center text-sm font-semibold text-brand" to={standalone ? (signup ? '/login' : '/register') : (signup ? '?form=login' : '?form=register')}>{signup ? "Already registered? Sign in" : "Create an account"}</Link>
    {signup && <PrivacyNotice open={privacy} onClose={() => setPrivacy(false)} />}
  </section>;
}

export function PrivacyNotice({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Sheet open={open} onClose={onClose} title="Privacy Notice" footer={<Button className="w-full" onClick={onClose}>Got it</Button>}>
    <div className="prose-sch text-sm">
      <p>Scholarity uses your name and email to create your account. Your display name and college appear on public posts.</p>
      <p>If you request verification, only authorized administrators can view your supporting documents. These are never publicly served.</p>
      <p>Anonymous posts hide your identity from other users. Moderators may reveal it for a reported post; the moderator and reason are logged.</p>
      <p>Under RA 10173 you may access, correct, or request deletion of your data by contacting the university Data Protection Officer.</p>
    </div>
  </Sheet>;
}

// Optional profile verification, never part of registration or sign-in.
export function VerifyEmail() {
  const { setUser } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true);
    const code = new FormData(e.currentTarget).get("code");
    try { setUser(await api<MeDTO>("/auth/verify-email", { body: { code } })); nav("/profile", { replace: true }); }
    catch (err) { toast(errMsg(err), "danger"); } finally { setBusy(false); }
  };
  return <AuthFrame title="Verify your email"><form onSubmit={submit} className="flex flex-col gap-4">
    <Field label="Email verification code" htmlFor="verification"><Input id="verification" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></Field>
    <Button type="submit" loading={busy}>Verify email</Button>
    <Button type="button" variant="ghost" onClick={async () => { try { await api("/auth/resend-verification", { method: "POST" }); toast("New code sent"); } catch (err) { toast(errMsg(err), "danger"); } }}>Send a new code</Button>
    <Link to="/profile/verification" className="text-center text-sm text-brand">Other verification options</Link>
  </form></AuthFrame>;
}

export function ForgotPassword() {
  const [sent, setSent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const toast = useToast();
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true);
    try { await api("/auth/forgot-password", { body: { email: new FormData(e.currentTarget).get("email") }, auth: false }); setSent(true); }
    catch (err) { toast(errMsg(err), "danger"); } finally { setBusy(false); }
  };
  return <AuthFrame title="Reset your password">
    {sent ? <Alert tone="brand">If an account exists for this email, a reset token is on its way.</Alert> : <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Email" htmlFor="email"><Input id="email" name="email" type="email" autoComplete="email" required /></Field>
      <Button type="submit" loading={busy}>Send reset token</Button>
    </form>}
    <Link to="/reset" className="pt-4 text-center text-sm text-brand">I have a reset token</Link>
  </AuthFrame>;
}

export function ResetPassword() {
  const nav = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true);
    const data = new FormData(e.currentTarget);
    try { await api("/auth/reset-password", { body: { token: String(data.get("token")).trim(), password: data.get("password") }, auth: false }); toast("Password changed. Sign in with your new password."); nav("/login", { replace: true }); }
    catch (err) { toast(errMsg(err), "danger"); } finally { setBusy(false); }
  };
  return <AuthFrame title="Choose a new password"><form onSubmit={submit} className="flex flex-col gap-4">
    <Field label="Reset token" htmlFor="token"><Input id="token" name="token" required autoComplete="off" /></Field>
    <Field label="New password" htmlFor="password" hint="At least 8 characters."><PasswordInput id="password" name="password" required minLength={8} autoComplete="new-password" /></Field>
    <Button type="submit" loading={busy}>Change password</Button>
  </form></AuthFrame>;
}

export function Suspended() {
  const { user, logout } = useAuth();
  return <AuthFrame title="Account suspended" subtitle={user?.suspendedUntil ? `Your access returns on ${new Date(user.suspendedUntil).toLocaleDateString("en-PH", { dateStyle: "long" })}.` : "This suspension has no end date."}>
    <Alert tone="danger">A moderator suspended this account for breaking the community guidelines. To appeal, contact the Office of Student Affairs.</Alert>
    <Button variant="outline" size="lg" className="mt-6" onClick={logout}>Sign out</Button>
  </AuthFrame>;
}
