import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { Alert, Button, buttonVariants, Field, Input, PasswordInput, Sheet, useToast } from "@scholarity/ui";
import type { MeDTO } from "@scholarity/shared";
import { useAuth } from "../../lib/auth";
import { api, errMsg } from "../../lib/api";
import { hostedDemo } from "../../lib/environment";
import { LogoMark } from "../../components/Logo";
import { OfflineBar } from "../../components/Shell";
import "./credentials.css";

function AuthFrame({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return <div className="mx-auto flex min-h-full w-full max-w-md flex-col px-5" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 28px)", paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 24px)" }}>
    <Link to="/welcome" className="mb-8 inline-flex items-center gap-2" aria-label="Scholarity home"><LogoMark size={36} /><span className="font-display text-xl font-extrabold">Scholarity</span></Link>
    <h1 className="text-[28px] font-extrabold leading-tight">{title}</h1>
    {subtitle && <p className="mt-1.5 text-[15px] text-muted">{subtitle}</p>}
    <OfflineBar /><div className="mt-6 flex flex-1 flex-col">{children}</div>
  </div>;
}

export function Welcome() {
  return <div className="welcome-page relative isolate mx-auto flex min-h-dvh w-full max-w-lg flex-col overflow-hidden bg-[#013c24] text-white">
    <img src="/musuan-welcome.svg" alt="" className="pointer-events-none w-full object-cover object-bottom" style={{ height: "clamp(258px, 55dvh, 540px)" }} />
    <div className="relative mt-auto px-[clamp(20px,5vw,32px)] pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+34px)]">
      <svg className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[76px] w-full" viewBox="0 0 444 76" preserveAspectRatio="none" aria-hidden="true"><path d="M0 26c88-10 145 34 241 30C321 50 378 10 444 0v76H0Z" fill="#065031" /></svg>
      <h1 className="text-[clamp(29px,7.4vw,40px)] font-extrabold leading-[1.06] tracking-[-0.025em] text-white">Everything Musuan,<br />in one place.</h1>
      <p className="mt-3 max-w-[39ch] text-sm leading-relaxed text-[#cee4d5]">Official announcements, the campus calendar and map, and a respectful space to talk things through.</p>
      <div className="mt-6 flex flex-col gap-1">
        <Link to="/register" className={buttonVariants({ variant: "gold", size: "lg", className: "w-full bg-[#ffbd00]! text-[#172317]!" })}>Create account</Link>
        {hostedDemo && <Link to="/announcements" className="py-2 text-center text-sm text-white">Browse without an account</Link>}
        <Link to="/login" className={buttonVariants({ variant: "ghost", size: "lg", className: "w-full text-white hover:bg-white/10" })}>Sign in</Link>
      </div>
    </div>
  </div>;
}

export const Login = () => <Credentials signup={false} />;
export const Register = () => <Credentials signup />;

function Credentials({ signup }: { signup: boolean }) {
  const { login, register } = useAuth();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [privacy, setPrivacy] = React.useState(false);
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
  return <main className="credentials-page">
    <section className="credentials-frame" aria-labelledby="credentials-title">
    <Link to="/welcome" className="mx-auto mb-5 flex w-fit flex-col items-center gap-2.5 font-bold" aria-label="Scholarity home">
      <span className="credentials-monogram" aria-hidden="true" />
      <span className="font-display text-[32px] font-extrabold tracking-[-0.025em]">Scholarity</span>
    </Link>
    <h1 id="credentials-title" className="text-[28px] leading-tight font-extrabold tracking-[-0.025em]">{signup ? "Create an account" : "Welcome back"}</h1>
    <p className="mt-1.5 mb-5 text-sm text-muted">{signup ? "Join Scholarity with your email and a password." : "Sign in with your email and password."}</p>
    <OfflineBar />
    <form onSubmit={submit} className="flex flex-col gap-4">
      {error && <Alert tone="danger">{error}</Alert>}
      {signup && <Field label="Name" htmlFor="name"><Input id="name" name="name" autoComplete="name" required minLength={2} maxLength={60} /></Field>}
      <Field label="Email" htmlFor="email"><Input id="email" name="email" type="email" autoComplete="email" inputMode="email" placeholder="juan.delacruz@example.com" required maxLength={254} /></Field>
      <Field label="Password" htmlFor="password" hint={signup ? "At least 12 characters." : undefined}><PasswordInput id="password" name="password" autoComplete={signup ? "new-password" : "current-password"} placeholder={signup ? "Choose a password" : "Enter your password"} required minLength={signup ? 12 : undefined} maxLength={128} /></Field>
      {signup && <Field label="Confirm password" htmlFor="confirmPassword"><PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" placeholder="Repeat your password" required minLength={12} maxLength={128} /></Field>}
      {signup && <button className="self-start text-sm font-semibold text-brand underline" type="button" onClick={() => setPrivacy(true)}>Privacy Notice</button>}
      {!signup && !hostedDemo && <Link to="/forgot" className="self-end text-sm font-medium text-brand">Forgot password?</Link>}
      <Button type="submit" size="lg" loading={busy}>{signup ? "Create account" : "Sign in"}</Button>
    </form>
    <Link className="pt-6 text-center text-sm font-semibold text-brand" to={signup ? "/login" : "/register"}>{signup ? "Already registered? Sign in" : "Create an account"}</Link>
    {signup && <PrivacyNotice open={privacy} onClose={() => setPrivacy(false)} />}
    </section>
  </main>;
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
