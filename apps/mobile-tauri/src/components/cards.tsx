import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Heart, MessageCircle, MoreHorizontal, ShieldCheck, Flag, Pencil, Trash2, ImagePlus, X, BadgeCheck, MapPin, Clock, EyeOff, AlertTriangle } from "lucide-react";
import { Avatar, Badge, Button, Card, Sheet, Textarea, Field, cn, timeAgo, fmtDate, fmtTime, useToast, Alert } from "@scholarity/ui";
import { label, REPORT_REASONS, type AnnouncementDTO, type EventDTO, type PostDTO, type DebateDTO, type AuthorDTO, type ReportTarget, type Stance } from "@scholarity/shared";
import { api, errMsg, uploadImage, ApiError } from "../lib/api";
import { hostedDemo, mediaSrc } from "../lib/environment";
import { useAuth } from "../lib/auth";

// ---------- Announcement ----------
const annTone: Record<string, "danger" | "gold" | "brand" | "default"> = { emergency: "danger", scholarship: "gold", academic: "brand" };

export function OfficialBadge({ official }: { official: boolean }) {
  return official ? (
    <Badge tone="gold"><ShieldCheck size={12} /> Official</Badge>
  ) : (
    <Badge tone="neutral">Organization</Badge>
  );
}

export function AnnouncementCard({ a, compact }: { a: AnnouncementDTO; compact?: boolean }) {
  const preview = a.body.replace(/[#*_>`\[\]()-]/g, "").replace(/\s+/g, " ").trim();
  return (
    <Link to={`/announcements/${a.id}`} className="block">
      <Card className={cn("p-4 transition active:bg-surface-2", a.category === "emergency" && "border-danger/40 bg-danger-soft/40")}>
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <OfficialBadge official={a.isOfficial} />
          {(a.isOfficial || a.category !== "organization") && (
            <Badge tone={annTone[a.category] ?? "default"}>{a.category === "emergency" && <AlertTriangle size={12} />}{label(a.category)}</Badge>
          )}
          {a.pinned && <Badge>Pinned</Badge>}
        </div>
        <h3 className="text-[16px] font-bold leading-snug">{a.title}</h3>
        {!compact && <p className="mt-1 line-clamp-2 text-sm text-muted">{preview}</p>}
        <p className="mt-2 text-xs text-muted">{a.publishingAuthority} · {a.publishedAt ? timeAgo(a.publishedAt) : "Draft"}</p>
      </Card>
    </Link>
  );
}

// ---------- Event ----------
export function DateBlock({ iso, className }: { iso: string; className?: string }) {
  const d = new Date(iso);
  return (
    <div className={cn("flex w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-brand-soft py-2 text-brand", className)}>
      <span className="text-[11px] font-bold uppercase tracking-wider">{d.toLocaleString("en-PH", { month: "short", timeZone: "Asia/Manila" })}</span>
      <span className="font-display text-2xl font-extrabold leading-none tabular-nums">{d.toLocaleString("en-PH", { day: "numeric", timeZone: "Asia/Manila" })}</span>
    </div>
  );
}

export function EventCard({ e, wide }: { e: EventDTO; wide?: boolean }) {
  return (
    <Link to={`/events/${e.id}`} className={cn("block", wide ? "w-full" : "w-64 shrink-0")}>
      <Card className="flex h-full gap-3 p-3 transition active:bg-surface-2">
        <DateBlock iso={e.startsAt} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label(e.category)}</p>
          <h3 className="line-clamp-2 text-[15px] font-bold leading-snug">{e.title}</h3>
          <p className="mt-1 flex items-center gap-1 text-xs text-muted"><Clock size={12} /> {fmtDate(e.startsAt, { weekday: "short" })} {fmtTime(e.startsAt)}</p>
          {(e.location || e.venue) && <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted"><MapPin size={12} /> {e.location?.name ?? e.venue}</p>}
        </div>
      </Card>
    </Link>
  );
}

// ---------- Author ----------
export function AuthorLine({ author, at, extra }: { author: AuthorDTO; at: string; extra?: React.ReactNode }) {
  const anon = author.id === null && author.displayName === "Anonymous CMUan";
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {anon ? (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-soft text-neutral"><EyeOff size={17} /></span>
      ) : (
        <Avatar name={author.displayName} src={mediaSrc(author.avatarUrl)} size={36} />
      )}
      <div className="min-w-0">
        <p className="flex items-center gap-1 truncate text-sm font-semibold">
          {author.displayName}
          {author.badge && <BadgeCheck size={14} className="shrink-0 text-brand" aria-label={author.badge} />}
          {author.badge && <span className="text-xs font-medium text-muted">{author.badge}</span>}
        </p>
        <p className="text-xs text-muted">{timeAgo(at)}{extra}</p>
      </div>
    </div>
  );
}

// ---------- Post ----------
export function PostCard({ p, linked = true }: { p: PostDTO; linked?: boolean }) {
  const like = useLike(p.id);
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <AuthorLine author={p.author} at={p.createdAt} extra={p.edited ? " · edited" : undefined} />
        <Badge>{label(p.category)}</Badge>
      </div>
      {p.title && <h3 className="mt-3 text-[16px] font-bold leading-snug">{p.title}</h3>}
      <p className={cn("mt-1.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed", linked && "line-clamp-5")}>{p.body}</p>
      {p.imageUrl && <img src={mediaSrc(p.imageUrl)} alt="" loading="lazy" className="mt-3 max-h-80 w-full rounded-xl border border-border object-cover" />}
    </>
  );
  return (
    <Card className="p-4">
      {linked ? <Link to={`/community/${p.id}`} className="block">{body}</Link> : body}
      <div className="mt-3 flex items-center gap-1 border-t border-border pt-2 text-sm text-muted">
        <button onClick={() => like.mutate()} aria-pressed={p.likedByMe} className={cn("flex items-center gap-1.5 rounded-full px-3 py-1.5 hover:bg-surface-2", p.likedByMe && "text-con")}>
          <Heart size={18} fill={p.likedByMe ? "currentColor" : "none"} /> <span className="tabular-nums">{p.likeCount}</span>
        </button>
        <Link to={`/community/${p.id}`} className="flex items-center gap-1.5 rounded-full px-3 py-1.5 hover:bg-surface-2">
          <MessageCircle size={18} /> <span className="tabular-nums">{p.commentCount}</span>
        </Link>
        <div className="ml-auto"><ContentMenu targetType="post" targetId={p.id} mine={p.isMine} editTo={`/community/${p.id}/edit`} deletePath={`/posts/${p.id}`} afterDelete="/community" /></div>
      </div>
    </Card>
  );
}

function patchPost(qc: ReturnType<typeof useQueryClient>, id: string, fn: (p: PostDTO) => PostDTO) {
  qc.setQueriesData({ queryKey: ["posts"] }, (old: any) =>
    old?.pages ? { ...old, pages: old.pages.map((pg: any) => ({ ...pg, items: pg.items.map((p: PostDTO) => (p.id === id ? fn(p) : p)) })) } : old);
  qc.setQueryData(["post", id], (old: PostDTO | undefined) => (old ? fn(old) : old));
  qc.setQueryData(["dashboard"], (old: any) => (old ? { ...old, posts: old.posts.map((p: PostDTO) => (p.id === id ? fn(p) : p)) } : old));
}

function useLike(id: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: () => api<{ liked: boolean; likeCount: number }>(`/posts/${id}/like`, { method: "POST" }),
    onSuccess: (r) => patchPost(qc, id, (p) => ({ ...p, likedByMe: r.liked, likeCount: r.likeCount })),
    onError: (e) => toast(errMsg(e), "danger"),
  });
}

// ---------- Overflow menu: report / edit / delete ----------
export function ContentMenu({ targetType, targetId, mine, editTo, deletePath, afterDelete, onDeleted }: {
  targetType: ReportTarget; targetId: string; mine: boolean; editTo?: string; deletePath: string; afterDelete?: string; onDeleted?: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [report, setReport] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const del = useMutation({
    mutationFn: () => api(deletePath, { method: "DELETE" }),
    onSuccess: () => {
      toast("Deleted");
      setConfirm(false);
      qc.invalidateQueries();
      onDeleted?.();
      if (afterDelete) nav(afterDelete, { replace: true });
    },
    onError: (e) => toast(errMsg(e), "danger"),
  });
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label="More actions" className="rounded-full p-2 text-muted hover:bg-surface-2"><MoreHorizontal size={18} /></button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Actions">
        <div className="flex flex-col gap-1 pb-2">
          {mine && editTo && <SheetItem icon={<Pencil size={18} />} onClick={() => { setOpen(false); nav(editTo); }}>Edit</SheetItem>}
          {mine && <SheetItem icon={<Trash2 size={18} />} danger onClick={() => { setOpen(false); setConfirm(true); }}>Delete</SheetItem>}
          {!mine && <SheetItem icon={<Flag size={18} />} danger onClick={() => { setOpen(false); setReport(true); }}>Report</SheetItem>}
        </div>
      </Sheet>
      <Sheet open={confirm} onClose={() => setConfirm(false)} title="Delete this?" footer={
        <div className="flex gap-2"><Button variant="secondary" className="flex-1" onClick={() => setConfirm(false)}>Cancel</Button><Button variant="danger" className="flex-1" loading={del.isPending} onClick={() => del.mutate()}>Delete</Button></div>
      }>
        <p className="text-sm text-muted">This removes it for everyone. You can't undo this.</p>
      </Sheet>
      <ReportSheet open={report} onClose={() => setReport(false)} targetType={targetType} targetId={targetId} />
    </>
  );
}

function SheetItem({ icon, children, onClick, danger }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={cn("flex items-center gap-3 rounded-xl px-3 py-3.5 text-left text-[15px] font-medium hover:bg-surface-2", danger && "text-danger")}>
      {icon} {children}
    </button>
  );
}

export function ReportSheet({ open, onClose, targetType, targetId }: { open: boolean; onClose: () => void; targetType: ReportTarget; targetId: string }) {
  const [reason, setReason] = React.useState<string>("");
  const [details, setDetails] = React.useState("");
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api("/reports", { body: { targetType, targetId, reason, details: details || null } }),
    onSuccess: () => { toast("Report sent to moderators"); onClose(); setReason(""); setDetails(""); },
    onError: (e) => toast(errMsg(e), "danger"),
  });
  return (
    <Sheet open={open} onClose={onClose} title="Report content" footer={
      <Button className="w-full" variant="danger" disabled={!reason} loading={m.isPending} onClick={() => m.mutate()}>Send report</Button>
    }>
      <p className="mb-3 text-sm text-muted">Moderators review every report. The person you report isn't told who reported them.</p>
      <div className="flex flex-col gap-2" role="radiogroup" aria-label="Reason">
        {REPORT_REASONS.map((r) => (
          <label key={r} className={cn("flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-[15px]", reason === r ? "border-danger bg-danger-soft" : "border-border")}>
            <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} className="accent-[var(--danger)]" />
            {label(r)}
          </label>
        ))}
      </div>
      <Field label="Details (optional)" htmlFor="report-details" className="mt-4">
        <Textarea id="report-details" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} placeholder="What should moderators look at?" />
      </Field>
    </Sheet>
  );
}

// ---------- Debate ----------
export const stanceTone: Record<Stance, "pro" | "con" | "neutral"> = { pro: "pro", con: "con", neutral: "neutral" };
export const stanceLabel: Record<Stance, string> = { pro: "Pro", con: "Con", neutral: "Neutral" };

export function StanceBar({ counts, className }: { counts: Record<Stance, number>; className?: string }) {
  const total = counts.pro + counts.con + counts.neutral;
  const pct = (n: number) => (total ? (n / total) * 100 : 0);
  return (
    <div className={className}>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${counts.pro} pro, ${counts.con} con, ${counts.neutral} neutral`}>
        {total > 0 && <>
          <span className="rounded-l-full bg-pro" style={{ width: `${pct(counts.pro)}%` }} />
          <span className="bg-neutral" style={{ width: `${pct(counts.neutral)}%` }} />
          <span className="rounded-r-full bg-con" style={{ width: `${pct(counts.con)}%` }} />
        </>}
      </div>
      <div className="mt-1.5 flex justify-between text-xs font-semibold tabular-nums">
        <span className="text-pro">{counts.pro} Pro</span>
        <span className="text-neutral">{counts.neutral} Neutral</span>
        <span className="text-con">{counts.con} Con</span>
      </div>
    </div>
  );
}

export function DebateCard({ d, wide }: { d: DebateDTO; wide?: boolean }) {
  return (
    <Link to={`/studebate/${d.id}`} className={cn("block", wide ? "w-full" : "w-72 shrink-0")}>
      <Card className="flex h-full flex-col p-4 transition active:bg-surface-2">
        <div className="mb-2 flex items-center gap-1.5">
          <Badge tone="brand">{label(d.category)}</Badge>
          {d.status === "closed" && <Badge>Closed</Badge>}
        </div>
        <h3 className="line-clamp-3 font-display text-[17px] font-bold leading-snug">{d.topic}</h3>
        <p className="mt-1 text-xs text-muted">{d.replyCount} {d.replyCount === 1 ? "argument" : "arguments"} · active {timeAgo(d.lastActivityAt)}</p>
        <StanceBar counts={d.counts} className="mt-auto pt-3" />
      </Card>
    </Link>
  );
}

// ---------- Image picker ----------
export function ImagePicker({ value, onChange, id = "image" }: { value: { id: string; url: string } | null; onChange: (v: { id: string; url: string } | null) => void; id?: string }) {
  const [busy, setBusy] = React.useState(false);
  const toast = useToast();
  React.useEffect(() => {
    const url = value?.url;
    return () => { if (url?.startsWith("blob:")) URL.revokeObjectURL(url); };
  }, [value?.url]);
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (busy) return;
    setBusy(true);
    try { onChange(await uploadImage(f)); } catch (e) { toast(e instanceof ApiError && e.code === "upload_storage_full" ? "Image storage is full. Your text is unchanged. Continue without the image." : errMsg(e), "danger"); } finally { setBusy(false); }
  };
  if (value) {
    return (
      <div className="relative">
        <img src={mediaSrc(value.url)} alt="Attached" className="max-h-60 w-full rounded-xl border border-border object-cover" />
        <button type="button" onClick={() => onChange(null)} aria-label="Remove image" className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white"><X size={16} /></button>
      </div>
    );
  }
  return (
    <label htmlFor={id} className="flex h-20 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border text-sm font-medium text-muted hover:bg-surface-2">
      {busy ? "Preparing image…" : <><ImagePlus size={18} /> Add image (JPG, PNG, WebP)</>}
      <input id={id} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="sr-only" onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; void onFile(f); }} />
    </label>
  );
}

// ---------- Gates & states ----------
export function VerifyBanner() {
  const { user } = useAuth();
  if (!user || user.verificationStatus === "verified") return null;
  const needsOtp = !hostedDemo && user.isInstitutionalEmail && !user.emailVerified && user.role === "student";
  return (
    <Alert tone={user.verificationStatus === "rejected" ? "danger" : "gold"} title={user.verificationStatus === "rejected" ? "Verification not approved" : "Verify your account to post"} className="mx-4 mt-4">
      <p className="text-muted">
        {hostedDemo ? "Use the built-in dummy ID to request verification. Never provide a real ID." : needsOtp ? "Enter the 6-digit code we emailed to your CMU address." : user.verificationStatus === "rejected" ? "Upload a clearer document to try again." : "An administrator is reviewing your document, or you still need to upload one."}
      </p>
      <Link to={needsOtp ? "/verify-email" : "/profile/verification"} className="mt-2 inline-block font-semibold text-brand">{needsOtp ? "Enter code" : "Check verification"} →</Link>
    </Alert>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const offline = error instanceof ApiError && error.code === "offline";
  return (
    <div className="px-6 py-12 text-center">
      <p className="font-display text-lg font-semibold">{offline ? "You're offline" : "Couldn't load this"}</p>
      <p className="mt-1 text-sm text-muted">{offline ? "Connect to the internet and try again." : errMsg(error)}</p>
      {retry && <Button variant="outline" size="sm" className="mt-4" onClick={retry}>Try again</Button>}
    </div>
  );
}

export function ListSkeleton({ n = 3, h = "h-28" }: { n?: number; h?: string }) {
  return <div className="flex flex-col gap-3 px-4 pt-4">{Array.from({ length: n }, (_, i) => <div key={i} className={cn("animate-pulse rounded-2xl bg-surface-2", h)} />)}</div>;
}
