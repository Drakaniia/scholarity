import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, buttonVariants, Field, Input, PasswordInput, Select, Segmented, Sheet, useToast, Alert } from "@scholarity/ui";
import { COLLEGES, INSTITUTIONAL_DOMAIN, registerSchema, type MeDTO } from "@scholarity/shared";
import { Mail, ShieldCheck } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { api, ApiError, errMsg } from "../../lib/api";
import { LogoMark } from "../../components/Logo";

function AuthFrame({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-md flex-col px-5" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 28px)", paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 24px)" }}>
      <Link to="/welcome" className="mb-8 inline-flex items-center gap-2" aria-label="Scholarity home"><LogoMark size={36} /><span className="font-display text-xl font-extrabold">Scholarity</span></Link>
      <h1 className="text-[28px] font-extrabold leading-tight">{title}</h1>
      {subtitle && <p className="mt-1.5 text-[15px] text-muted">{subtitle}</p>}
      <div className="mt-6 flex flex-1 flex-col">{children}</div>
    </div>
  );
}

export function Welcome() {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[#0b5d3b] text-white">
      {/* Musuan ridge silhouette */}
      <svg className="pointer-events-none absolute inset-x-0 top-[18%] w-full opacity-90" viewBox="0 0 400 200" preserveAspectRatio="none" aria-hidden>
        <path d="M0 170 L70 120 L120 140 L210 40 L250 85 L290 60 L400 150 L400 200 L0 200 Z" fill="var(--gold)" opacity=".9" />
        <path d="M0 185 L90 150 L160 170 L250 120 L330 160 L400 140 L400 200 L0 200 Z" fill="#073d27" />
      </svg>
      <div className="relative mt-auto px-6" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 28px)" }}>
        <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold tracking-wide text-white">
          <ShieldCheck size={14} /> For verified CMUans
        </div>
        <h1 className="font-display text-[40px] font-extrabold leading-[1.02] text-white">Everything Musuan,<br />in one place.</h1>
        <p className="mt-3 max-w-sm text-[15px] text-white/85">Official announcements, the campus calendar and map, and a respectful space to talk things through.</p>
        <div className="mt-7 flex flex-col gap-2.5">
          <Link to="/register" className={buttonVariants({ variant: "gold", size: "lg", className: "w-full" })}>Create account</Link>
          <Link to="/login" className={buttonVariants({ variant: "ghost", size: "lg", className: "w-full text-white hover:bg-white/10" })}>I already have an account</Link>
        </div>
      </div>
    </div>
  );
}

export function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [err, setErr] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try { await login(email, password); nav("/", { replace: true }); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <AuthFrame title="Welcome back" subtitle="Sign in with your Scholarity account.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        {err && <Alert tone="danger">{err}</Alert>}
        <Field label="Email" htmlFor="login-email"><Input id="login-email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder={`juan.delacruz${INSTITUTIONAL_DOMAIN}`} /></Field>
        <Field label="Password" htmlFor="login-password"><PasswordInput id="login-password" autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
        <Link to="/forgot" className="self-end text-sm font-medium text-brand">Forgot password?</Link>
        <Button type="submit" size="lg" loading={busy}>Sign in</Button>
      </form>
      <p className="mt-auto pt-8 text-center text-sm text-muted">New here? <Link to="/register" className="font-semibold text-brand">Create an account</Link></p>
    </AuthFrame>
  );
}

export function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [f, setF] = React.useState({ email: "", password: "", displayName: "", role: "student" as "student" | "alumni", college: "", studentIdNumber: "", graduationYear: "", consent: false });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [privacy, setPrivacy] = React.useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });
  const institutional = f.email.toLowerCase().endsWith(INSTITUTIONAL_DOMAIN);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const input = { ...f, college: f.college || null, studentIdNumber: f.studentIdNumber || null, graduationYear: f.graduationYear ? Number(f.graduationYear) : null };
    const r = registerSchema.safeParse(input);
    if (!r.success) {
      const m: Record<string, string> = {};
      r.error.issues.forEach((i) => (m[String(i.path[0])] ??= i.message));
      return setErrors(m);
    }
    setErrors({}); setBusy(true);
    try {
      await register(r.data);
      nav(f.role === "student" && institutional ? "/verify-email" : "/profile/verification", { replace: true });
    } catch (e) {
      setErrors(e instanceof ApiError && e.fields ? e.fields : { _: errMsg(e) });
    } finally { setBusy(false); }
  };

  return (
    <AuthFrame title="Join Scholarity" subtitle="Students with a CMU email are verified instantly. Alumni upload proof for review.">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {errors._ && <Alert tone="danger">{errors._}</Alert>}
        <Segmented value={f.role} onChange={(role) => setF({ ...f, role })} options={[{ value: "student", label: "Student" }, { value: "alumni", label: "Alumni" }]} />
        <Field label="Full name" htmlFor="reg-name" error={errors.displayName}><Input id="reg-name" autoComplete="name" value={f.displayName} onChange={set("displayName")} /></Field>
        <Field label="Email" htmlFor="reg-email" error={errors.email}
          hint={f.role === "student" ? (institutional ? "We'll send a 6-digit code to verify you." : `No ${INSTITUTIONAL_DOMAIN} email? You can upload your Student ID or COR instead.`) : "Use any email you check often."}>
          <Input id="reg-email" type="email" inputMode="email" autoComplete="email" value={f.email} onChange={set("email")} />
        </Field>
        <Field label="Password" htmlFor="reg-password" error={errors.password} hint="At least 8 characters."><PasswordInput id="reg-password" autoComplete="new-password" value={f.password} onChange={set("password")} /></Field>
        <Field label="College" htmlFor="reg-college">
          <Select id="reg-college" value={f.college} onChange={set("college")}>
            <option value="">Select your college</option>
            {COLLEGES.map((c) => <option key={c}>{c}</option>)}
          </Select>
        </Field>
        {f.role === "student" ? (
          <Field label="Student ID number (optional)" htmlFor="reg-sid"><Input id="reg-sid" value={f.studentIdNumber} onChange={set("studentIdNumber")} placeholder="e.g. 2023-12345" /></Field>
        ) : (
          <Field label="Year graduated" htmlFor="reg-grad" error={errors.graduationYear}><Input id="reg-grad" inputMode="numeric" value={f.graduationYear} onChange={set("graduationYear")} placeholder="e.g. 2018" /></Field>
        )}
        <label className="flex items-start gap-3 rounded-xl bg-surface-2 p-3.5 text-sm">
          <input type="checkbox" id="reg-consent" checked={f.consent} onChange={set("consent")} className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--brand)]" />
          <span>I've read the <button type="button" onClick={() => setPrivacy(true)} className="font-semibold text-brand underline">Privacy Notice</button> and consent to Scholarity processing my personal data under the Data Privacy Act of 2012 (RA 10173).</span>
        </label>
        {errors.consent && <p className="-mt-2 text-sm text-danger">{errors.consent}</p>}
        <Button type="submit" size="lg" loading={busy}>Create account</Button>
      </form>
      <p className="pt-6 text-center text-sm text-muted">Already registered? <Link to="/login" className="font-semibold text-brand">Sign in</Link></p>
      <PrivacyNotice open={privacy} onClose={() => setPrivacy(false)} />
    </AuthFrame>
  );
}

export function PrivacyNotice({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Privacy Notice" footer={<Button className="w-full" onClick={onClose}>Got it</Button>}>
      <div className="prose-sch text-sm">
        <p><strong>What we collect.</strong> Your name, email, college, and optionally your student ID number or graduation year. For manual verification, a photo or PDF of your ID, COR or alumni proof.</p>
        <p><strong>Why.</strong> To confirm you're part of the CMU community and keep the platform safe.</p>
        <p><strong>Who sees it.</strong> Your display name and college appear on your public posts. Verification documents are visible only to authorized administrators and are never publicly served.</p>
        <p><strong>Anonymous posts.</strong> Your identity is stored but hidden from other users. Moderators can reveal it only for a reported post, and every reveal is logged with the moderator and the reason.</p>
        <p><strong>Your rights.</strong> Under RA 10173 you may access, correct, or request deletion of your data by contacting the university Data Protection Officer.</p>
      </div>
    </Sheet>
  );
}

export function VerifyEmail() {
  const { user, setUser } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [digits, setDigits] = React.useState(Array(6).fill(""));
  const [err, setErr] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const refs = React.useRef<(HTMLInputElement | null)[]>([]);
  const code = digits.join("");

  const submit = async (c = code) => {
    if (c.length !== 6) return;
    setBusy(true); setErr("");
    try {
      const me = await api<MeDTO>("/auth/verify-email", { body: { code: c } });
      setUser(me);
      toast(me.verificationStatus === "verified" ? "You're verified. Welcome!" : "Email confirmed");
      nav("/", { replace: true });
    } catch (e) { setErr(errMsg(e)); setDigits(Array(6).fill("")); refs.current[0]?.focus(); } finally { setBusy(false); }
  };
  const onChange = (i: number, v: string) => {
    const clean = v.replace(/\D/g, "");
    if (clean.length > 1) { // paste
      const next = clean.slice(0, 6).split("").concat(Array(6).fill("")).slice(0, 6);
      setDigits(next);
      if (clean.length >= 6) submit(clean.slice(0, 6));
      return;
    }
    const next = [...digits]; next[i] = clean; setDigits(next);
    if (clean && i < 5) refs.current[i + 1]?.focus();
    if (next.join("").length === 6) submit(next.join(""));
  };
  const resend = async () => {
    try { await api("/auth/resend-verification", { method: "POST" }); toast("New code sent"); } catch (e) { toast(errMsg(e), "danger"); }
  };
  return (
    <AuthFrame title="Check your CMU email" subtitle={`We sent a 6-digit code to ${user?.email ?? "your email"}. It expires in 15 minutes.`}>
      <div className="flex justify-between gap-2" aria-label="Verification code">
        {digits.map((d, i) => (
          <input key={i} ref={(el) => { refs.current[i] = el; }} id={`otp-${i}`} value={d} inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} maxLength={6}
            aria-label={`Digit ${i + 1}`} onChange={(e) => onChange(i, e.target.value)}
            onKeyDown={(e) => e.key === "Backspace" && !d && i > 0 && refs.current[i - 1]?.focus()}
            className="h-14 w-full min-w-0 rounded-xl border border-border bg-surface text-center font-display text-2xl font-bold tabular-nums outline-none focus:border-brand focus:ring-4 focus:ring-[var(--ring)]" />
        ))}
      </div>
      {err && <p className="mt-3 text-sm text-danger" role="alert">{err}</p>}
      <Button size="lg" className="mt-6" loading={busy} disabled={code.length !== 6} onClick={() => submit()}>Verify</Button>
      <Button variant="ghost" className="mt-2" onClick={resend}><Mail size={16} /> Send a new code</Button>
      <div className="mt-auto pt-8 text-center text-sm text-muted">
        Can't access your CMU email? <Link to="/profile/verification" className="font-semibold text-brand">Upload your ID instead</Link>
        <br /><Link to="/" className="mt-3 inline-block font-medium text-muted underline">Skip for now</Link>
      </div>
    </AuthFrame>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const toast = useToast();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await api("/auth/forgot-password", { body: { email }, auth: false }); setSent(true); } catch (e) { toast(errMsg(e), "danger"); } finally { setBusy(false); }
  };
  return (
    <AuthFrame title="Reset your password" subtitle="We'll email you a single-use reset token that works for 30 minutes.">
      {sent ? (
        <div className="flex flex-col gap-4">
          <Alert tone="brand" title="Check your inbox">If an account exists for {email}, a reset token is on its way.</Alert>
          <Link to="/reset" className={buttonVariants({ size: "lg", className: "w-full" })}>I have a token</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Email" htmlFor="forgot-email"><Input id="forgot-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
          <Button type="submit" size="lg" loading={busy}>Send reset token</Button>
          <Link to="/reset" className="text-center text-sm font-medium text-brand">Already have a token?</Link>
        </form>
      )}
    </AuthFrame>
  );
}

export function ResetPassword() {
  const nav = useNavigate();
  const toast = useToast();
  const [token, setToken] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [err, setErr] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr("");
    try { await api("/auth/reset-password", { body: { token: token.trim(), password }, auth: false }); toast("Password changed. Sign in with your new password."); nav("/login", { replace: true }); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <AuthFrame title="Choose a new password" subtitle="Paste the token from your email.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        {err && <Alert tone="danger">{err}</Alert>}
        <Field label="Reset token" htmlFor="reset-token"><Input id="reset-token" value={token} onChange={(e) => setToken(e.target.value)} required autoComplete="off" /></Field>
        <Field label="New password" htmlFor="reset-password" hint="At least 8 characters."><PasswordInput id="reset-password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} /></Field>
        <Button type="submit" size="lg" loading={busy}>Change password</Button>
      </form>
    </AuthFrame>
  );
}

export function Suspended() {
  const { user, logout } = useAuth();
  return (
    <AuthFrame title="Account suspended" subtitle={user?.suspendedUntil ? `Your access returns on ${new Date(user.suspendedUntil).toLocaleDateString("en-PH", { dateStyle: "long" })}.` : "This suspension has no end date."}>
      <Alert tone="danger">A moderator suspended this account for breaking the community guidelines. To appeal, contact the Office of Student Affairs.</Alert>
      <Button variant="outline" size="lg" className="mt-6" onClick={logout}>Sign out</Button>
    </AuthFrame>
  );
}
