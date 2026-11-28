import * as React from "react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { cva, type VariantProps } from "class-variance-authority";
import { marked } from "marked";
import DOMPurify from "dompurify";

export const cn = (...v: ClassValue[]) => twMerge(clsx(v));

// ---------- Button ----------
export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl font-medium transition-[background,transform,box-shadow] active:scale-[.98] disabled:pointer-events-none disabled:opacity-50 select-none",
  {
    variants: {
      variant: {
        primary: "bg-brand text-brand-fg hover:brightness-110 shadow-card",
        gold: "bg-gold text-gold-fg hover:brightness-105",
        secondary: "bg-surface-2 text-fg hover:bg-border/60",
        outline: "border border-border bg-surface text-fg hover:bg-surface-2",
        ghost: "text-fg hover:bg-surface-2",
        danger: "bg-danger text-white hover:brightness-110",
        link: "text-brand underline-offset-4 hover:underline px-0",
      },
      size: { sm: "min-h-8 px-3 py-1 text-sm", md: "min-h-11 px-4 py-2 text-[15px]", lg: "min-h-12 px-5 py-2.5 text-base", icon: "h-10 w-10" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  loading?: boolean;
}
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, loading, children, disabled, ...p }, ref) => (
  <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} {...p}>
    {loading && <Spinner className="h-4 w-4" />}
    {children}
  </button>
));
Button.displayName = "Button";

export const Spinner = ({ className }: { className?: string }) => (
  <svg className={cn("h-5 w-5 animate-spin", className)} viewBox="0 0 24 24" fill="none" aria-hidden>
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" />
    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>
);

// ---------- Surfaces ----------
export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("rounded-2xl border border-border bg-surface", className)} {...p} />
);

// ---------- Form ----------
const field = "w-full rounded-xl border border-[color-mix(in_oklab,var(--muted)_38%,var(--border))] bg-[color-mix(in_oklab,var(--bg)_55%,var(--surface))] px-3.5 text-[15px] text-fg placeholder:text-muted/75 transition focus:border-brand focus:outline-none focus:ring-4 focus:ring-[var(--ring)] forced-colors:focus:outline-2 forced-colors:focus:outline-solid disabled:opacity-60";
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn(field, "min-h-11", className)} {...p} />
));
Input.displayName = "Input";
export const PasswordInput = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">>(({ className, ...p }, ref) => {
  const [show, setShow] = React.useState(false);
  return (
    <div className="relative">
      <Input ref={ref} {...p} type={show ? "text" : "password"} className={cn("pr-11", className)} />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}
        className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg">
        {show ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" /><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" /><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" /><path d="m2 2 20 20" /></svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><circle cx="12" cy="12" r="3" /></svg>
        )}
      </button>
    </div>
  );
});
PasswordInput.displayName = "PasswordInput";
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => (
  <textarea ref={ref} className={cn(field, "min-h-28 py-3 leading-relaxed resize-y", className)} {...p} />
));
Textarea.displayName = "Textarea";
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...p }, ref) => (
  <select ref={ref} className={cn(field, "h-11 py-2 pr-3 leading-normal", className)} {...p} />
));
Select.displayName = "Select";

export function Field({ label, htmlFor, error, hint, children, className }: { label: string; htmlFor: string; error?: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-sm font-medium text-fg">{label}</label>
      {children}
      {error ? <p className="text-sm text-danger" role="alert">{error}</p> : hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Switch({ checked, onChange, id, label, description }: { checked: boolean; onChange: (v: boolean) => void; id: string; label: string; description?: string }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start justify-between gap-4">
      <span className="min-w-0">
        <span className="block text-[15px] font-medium">{label}</span>
        {description && <span className="block text-sm text-muted">{description}</span>}
      </span>
      <button id={id} type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={cn("relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition", checked ? "bg-brand" : "bg-border")}>
        <span className={cn("absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-6" : "left-1")} />
      </button>
    </label>
  );
}

// ---------- Badges / chips ----------
export const badgeVariants = cva("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-wide whitespace-nowrap", {
  variants: {
    tone: {
      default: "bg-surface-2 text-muted",
      brand: "bg-brand-soft text-brand",
      gold: "bg-gold-soft text-[color-mix(in_oklab,var(--gold)_60%,var(--fg))]",
      pro: "bg-pro-soft text-pro",
      con: "bg-con-soft text-con",
      neutral: "bg-neutral-soft text-neutral",
      danger: "bg-danger-soft text-danger",
      warn: "bg-warn-soft text-warn",
    },
  },
  defaultVariants: { tone: "default" },
});
export const Badge = ({ className, tone, ...p }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) => (
  <span className={cn(badgeVariants({ tone }), className)} {...p} />
);

export function Chip({ active, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button type="button" aria-pressed={active}
      className={cn("min-h-9 shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition",
        active ? "border-brand bg-brand text-brand-fg" : "border-border bg-surface text-fg hover:bg-surface-2", className)} {...p} />
  );
}

/** Segmented control */
export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; className?: string }) {
  return (
    <div role="tablist" className={cn("flex rounded-xl bg-surface-2 p-1", className)}>
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} type="button" onClick={() => onChange(o.value)}
          className={cn("min-h-9 flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition", value === o.value ? "bg-surface text-fg shadow-card" : "text-muted")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------- Avatar ----------
export function Avatar({ name, src, size = 40, className }: { name: string; src?: string | null; size?: number; className?: string }) {
  const initials = name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 140);
  return src ? (
    <img src={src} alt="" width={size} height={size} className={cn("shrink-0 rounded-full object-cover", className)} style={{ width: size, height: size }} />
  ) : (
    <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white", className)}
      style={{ width: size, height: size, fontSize: size * 0.38, background: `oklch(0.52 0.09 ${hue})` }}>
      {initials || "?"}
    </span>
  );
}

// ---------- Feedback ----------
export const Skeleton = ({ className }: { className?: string }) => <div className={cn("animate-pulse rounded-xl bg-surface-2", className)} />;

export function EmptyState({ icon, title, body, action }: { icon?: React.ReactNode; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      {icon && <div className="mb-1 text-muted">{icon}</div>}
      <p className="font-display text-lg font-semibold">{title}</p>
      {body && <p className="max-w-xs text-sm text-muted">{body}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Alert({ tone = "warn", title, children, className }: { tone?: "warn" | "danger" | "brand" | "gold"; title?: string; children?: React.ReactNode; className?: string }) {
  const tones = { warn: "bg-warn-soft text-fg border-warn/30", danger: "bg-danger-soft text-fg border-danger/30", brand: "bg-brand-soft text-fg border-brand/30", gold: "bg-gold-soft text-fg border-gold/40" };
  return (
    <div role="status" className={cn("rounded-2xl border p-4 text-sm", tones[tone], className)}>
      {title && <p className="mb-0.5 font-semibold">{title}</p>}
      {children}
    </div>
  );
}

// ---------- Sheet / Dialog ----------
export function Sheet({ open, onClose, title, children, footer, side = "bottom" }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode; side?: "bottom" | "center" }) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);
  if (!open) return null;
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={cn("fixed inset-0 z-50 m-0 flex h-dvh max-h-none w-screen max-w-none items-end justify-center bg-transparent p-0 text-fg backdrop:bg-black/45 backdrop:animate-[fade-in_.15s_ease-out] sm:items-center",
        side === "center" && "items-center")}>
      <div className={cn("relative flex max-h-[92dvh] w-full flex-col bg-surface outline-none",
        side === "bottom" ? "rounded-t-3xl animate-[sheet-up_.22s_cubic-bezier(.2,.8,.2,1)] sm:max-w-lg sm:rounded-3xl" : "m-4 max-w-lg rounded-3xl animate-[pop-in_.18s_ease-out]")}
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
        {side === "bottom" && <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-border sm:hidden" />}
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-4">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 rounded-full p-2 text-muted hover:bg-surface-2">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="border-t border-border px-5 py-3">{footer}</div>}
      </div>
    </dialog>
  );
}

// ---------- Toasts ----------
type Toast = { id: number; text: string; tone: "default" | "danger" };
const ToastCtx = React.createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});
export const useToast = () => React.useContext(ToastCtx);
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<Toast[]>([]);
  const push = React.useCallback((text: string, tone: Toast["tone"] = "default") => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s.slice(-2), { id, text, tone }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 z-[60] flex flex-col items-center gap-2 px-4"
        style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 88px)" }}>
        {items.map((t) => (
          <div key={t.id} className={cn("pointer-events-auto rounded-xl px-4 py-2.5 text-sm font-medium shadow-card animate-[pop-in_.18s_ease-out]",
            t.tone === "danger" ? "bg-danger text-white" : "bg-fg text-bg")}>{t.text}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- Markdown ----------
marked.setOptions({ gfm: true, breaks: true });
/** Markdown → sanitized HTML. DOMPurify is the XSS boundary for any rendered rich text. */
export function Markdown({ source, className }: { source: string; className?: string }) {
  const html = React.useMemo(() => DOMPurify.sanitize(marked.parse(source, { async: false }) as string, { FORBID_TAGS: ["style", "iframe", "form", "img"], FORBID_ATTR: ["style"] }), [source]);
  return <div className={cn("prose-sch", className)} dangerouslySetInnerHTML={{ __html: html }} />;
}

// ---------- Theme ----------
export type ThemePref = "system" | "light" | "dark";
export function applyTheme(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}
export function useTheme(storageKey = "sch-theme") {
  const [pref, setPref] = React.useState<ThemePref>(() => {
    try { return (localStorage.getItem(storageKey) as ThemePref) || "light"; } catch { return "light"; }
  });
  React.useEffect(() => {
    applyTheme(pref);
    try { localStorage.setItem(storageKey, pref); } catch { /* storage unavailable */ }
    if (pref !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const h = () => applyTheme("system");
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, [pref, storageKey]);
  return [pref, setPref] as const;
}

// ---------- Time ----------
const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function timeAgo(iso: string) {
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(s);
  if (abs < 60) return "just now";
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(s / 3600), "hour");
  if (abs < 86400 * 7) return rtf.format(Math.round(s / 86400), "day");
  return new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}
export const fmtDate = (iso: string, o: Intl.DateTimeFormatOptions = { dateStyle: "medium" }) => new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", ...o });
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" });
