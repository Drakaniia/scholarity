import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { EyeOff, ShieldAlert, FileText, Search, ExternalLink } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Segmented, Select, Sheet, Skeleton, Textarea, cn, fmtDate, timeAgo, useToast } from "@scholarity/ui";
import { label, type DebateDTO, type ModerationAction } from "@scholarity/shared";
import { api, errMsg, protectedBlobUrl } from "../api";
import { PageHead, QueryUnavailable } from "../App";

const useInvalidate = () => { const qc = useQueryClient(); return () => qc.invalidateQueries(); };

// ---------------- Reports ----------------
interface ReportRow {
  id: string; target_type: string; target_id: string; reason: string; details: string | null; status: string; created_at: string;
  reporter_name: string; reviewer_name: string | null; report_count: number;
  target: null | { id: string; text: string; status: string; isAnonymous: boolean; createdAt: string; author: null | { id: string; displayName: string; accountStatus: string } };
}

export function Reports() {
  const [status, setStatus] = React.useState("pending");
  const q = useQuery({ queryKey: ["reports", status], queryFn: () => api<ReportRow[]>(`/admin/reports?status=${status}`) });
  return (
    <>
      <PageHead title="Reports" sub="Review reported posts, comments and Studebate arguments. Every action is written to the audit log." />
      <Segmented className="mb-5 max-w-md" value={status} onChange={setStatus} options={[{ value: "pending", label: "Pending" }, { value: "action_taken", label: "Actioned" }, { value: "dismissed", label: "Dismissed" }]} />
      {q.isError ? <QueryUnavailable error={q.error} retry={q.refetch} /> : !q.data ? <Skeleton className="h-40" /> : q.data.length === 0 ? <EmptyState title="Queue is clear" body="No reports in this state." /> : (
        <div className="flex flex-col gap-4">{q.data!.map((r) => <ReportCard key={r.id} r={r} />)}</div>
      )}
    </>
  );
}

function ReportCard({ r }: { r: ReportRow }) {
  const toast = useToast();
  const invalidate = useInvalidate();
  const [action, setAction] = React.useState<ModerationAction | null>(null);
  const [reason, setReason] = React.useState("");
  const [days, setDays] = React.useState("7");
  const [revealOpen, setRevealOpen] = React.useState(false);
  const [revealReason, setRevealReason] = React.useState("");
  const [revealed, setRevealed] = React.useState<null | { id: string; email: string; display_name: string; college: string | null; student_id_number: string | null; role: string }>(null);
  const resolve = useMutation({
    mutationFn: () => api(`/admin/reports/${r.id}/resolve`, { body: { action, reason, suspendDays: action === "suspend_user" && days !== "permanent" ? Number(days) : null } }),
    onSuccess: () => { toast("Report resolved"); setAction(null); invalidate(); },
    onError: (e) => toast(errMsg(e), "danger"),
  });
  const reveal = useMutation({
    mutationFn: () => api(`/admin/reports/${r.id}/reveal-author`, { body: { reason: revealReason } }),
    onSuccess: (u) => { setRevealed(u); setRevealOpen(false); toast("Identity revealed. This lookup was logged."); },
    onError: (e) => toast(errMsg(e), "danger"),
  });
  const t = r.target;
  const actions: { a: ModerationAction; label: string; variant: "secondary" | "outline" | "danger" }[] = [
    { a: "dismiss", label: "Dismiss", variant: "secondary" },
    { a: "remove_content", label: "Remove content", variant: "outline" },
    { a: "warn_user", label: "Warn author", variant: "outline" },
    { a: "suspend_user", label: "Suspend author", variant: "danger" },
  ];
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="danger">{label(r.reason)}</Badge>
        <Badge>{label(r.target_type)}</Badge>
        {r.report_count > 1 && <Badge tone="warn">{r.report_count} reports</Badge>}
        {t?.isAnonymous && <Badge tone="neutral"><EyeOff size={12} /> Anonymous</Badge>}
        {t?.status === "removed" && <Badge>Removed</Badge>}
        <span className="ml-auto text-xs text-muted">Reported by {r.reporter_name} · {timeAgo(r.created_at)}</span>
      </div>
      {t ? (
        <blockquote className="mt-3 whitespace-pre-wrap break-words rounded-xl bg-surface-2 p-4 text-[15px] leading-relaxed">{t.text}</blockquote>
      ) : <p className="mt-3 text-sm text-muted">Content no longer exists.</p>}
      {r.details && <p className="mt-2 text-sm"><span className="font-semibold">Reporter's note:</span> {r.details}</p>}
      <div className="mt-3 text-sm text-muted">
        Author: {t?.author ? <span className="font-medium text-fg">{t.author.displayName}{t.author.accountStatus === "suspended" && " (suspended)"}</span>
          : revealed ? <span className="font-medium text-danger">{revealed.display_name} · {revealed.email}{revealed.student_id_number ? ` · ID ${revealed.student_id_number}` : ""}</span>
          : <span>hidden (anonymous)</span>}
        {t?.isAnonymous && !revealed && <Button variant="link" size="sm" className="ml-2 h-auto text-danger" onClick={() => setRevealOpen(true)}><ShieldAlert size={14} /> Reveal author</Button>}
      </div>
      {r.status === "pending" ? (
        <div className="mt-4 flex flex-wrap gap-2">{actions.map((x) => <Button key={x.a} size="sm" variant={x.variant} onClick={() => { setAction(x.a); setReason(""); }}>{x.label}</Button>)}</div>
      ) : <p className="mt-3 text-xs text-muted">{label(r.status)} by {r.reviewer_name ?? "—"}</p>}

      <Sheet side="center" open={!!action} onClose={() => setAction(null)} title={action ? actions.find((x) => x.a === action)!.label : ""} footer={
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setAction(null)}>Cancel</Button><Button variant={action === "suspend_user" ? "danger" : "primary"} disabled={reason.trim().length < 3} loading={resolve.isPending} onClick={() => resolve.mutate()}>Confirm</Button></div>
      }>
        <div className="flex flex-col gap-4">
          {t?.isAnonymous && action !== "dismiss" && action !== "remove_content" && <Alert tone="brand">The author is notified without their identity being shown to you.</Alert>}
          <Field label="Reason (recorded in audit log, shown to the author for warnings/suspensions)" htmlFor={`res-${r.id}`}>
            <Textarea id={`res-${r.id}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Targeted harassment of a classmate" />
          </Field>
          {action === "suspend_user" && (
            <Field label="Duration" htmlFor={`days-${r.id}`}>
              <Select id={`days-${r.id}`} value={days} onChange={(e) => setDays(e.target.value)}>
                <option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option><option value="180">One semester (180 days)</option><option value="permanent">Permanent</option>
              </Select>
            </Field>
          )}
        </div>
      </Sheet>
      <Sheet side="center" open={revealOpen} onClose={() => setRevealOpen(false)} title="Reveal anonymous author" footer={
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setRevealOpen(false)}>Cancel</Button><Button variant="danger" disabled={revealReason.trim().length < 10} loading={reveal.isPending} onClick={() => reveal.mutate()}>Reveal and log</Button></div>
      }>
        <Alert tone="danger" title="This is an audited action">Your name, the time and your reason are permanently recorded in the moderation log. Only reveal identity when the report involves a credible safety, legal, or repeated-abuse concern.</Alert>
        <Field label="Justification (at least 10 characters)" htmlFor={`rev-${r.id}`} className="mt-4">
          <Textarea id={`rev-${r.id}`} value={revealReason} onChange={(e) => setRevealReason(e.target.value)} />
        </Field>
      </Sheet>
    </Card>
  );
}

// ---------------- Verifications ----------------
interface VRow {
  id: string; status: string; position: string | null; review_notes: string | null; created_at: string; reviewed_at: string | null; mime_type: string; document_url: string;
  requested_role: string; user_id: string; email: string; display_name: string; college: string | null; student_id_number: string | null; graduation_year: number | null;
  email_verified_at: string | null; org_name: string | null; reviewer_name: string | null;
}

export function Verifications() {
  const [status, setStatus] = React.useState("pending");
  const q = useQuery({ queryKey: ["verifications", status], queryFn: () => api<VRow[]>(`/admin/verification-requests?status=${status}`) });
  return (
    <>
      <PageHead title="Verifications" sub="Alumni, organization representatives, and students without CMU email access. Documents are private to administrators." />
      <Segmented className="mb-5 max-w-md" value={status} onChange={setStatus} options={[{ value: "pending", label: "Pending" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }]} />
      {q.isError ? <QueryUnavailable error={q.error} retry={q.refetch} /> : !q.data ? <Skeleton className="h-40" /> : q.data.length === 0 ? <EmptyState title="Nothing to review" /> : (
        <div className="grid gap-4 xl:grid-cols-2">{q.data!.map((v) => <VerificationCard key={v.id} v={v} />)}</div>
      )}
    </>
  );
}

function VerificationCard({ v }: { v: VRow }) {
  const toast = useToast();
  const invalidate = useInvalidate();
  const [doc, setDoc] = React.useState<string | null>(null);
  const [notes, setNotes] = React.useState("");
  React.useEffect(() => {
    let url: string | null = null;
    protectedBlobUrl(v.document_url).then((u) => { url = u; setDoc(u); }).catch(() => setDoc("error"));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [v.document_url]);
  const decide = useMutation({
    mutationFn: (d: "approve" | "reject") => api(`/admin/verification-requests/${v.id}/${d}`, { body: { notes: notes || null } }),
    onSuccess: (_r, d) => { toast(d === "approve" ? "Approved" : "Rejected"); invalidate(); },
    onError: (e) => toast(errMsg(e), "danger"),
  });
  return (
    <Card className="flex flex-col p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="gold">{v.requested_role === "org_rep" ? `Org Rep · ${v.org_name}` : label(v.requested_role)}</Badge>
        {v.email_verified_at && <Badge tone="brand">Email confirmed</Badge>}
        <span className="ml-auto text-xs text-muted">{timeAgo(v.created_at)}</span>
      </div>
      <h3 className="mt-2 text-lg font-bold">{v.display_name}</h3>
      <dl className="mt-1 grid grid-cols-[7rem_1fr] gap-y-0.5 text-sm">
        <dt className="text-muted">Email</dt><dd className="break-all">{v.email}</dd>
        {v.college && <><dt className="text-muted">College</dt><dd>{v.college}</dd></>}
        {v.student_id_number && <><dt className="text-muted">Student ID</dt><dd className="tabular-nums">{v.student_id_number}</dd></>}
        {v.graduation_year && <><dt className="text-muted">Graduated</dt><dd className="tabular-nums">{v.graduation_year}</dd></>}
        {v.position && <><dt className="text-muted">Position</dt><dd>{v.position}</dd></>}
      </dl>
      <div className="mt-3 overflow-hidden rounded-xl border border-border bg-surface-2">
        {doc === null ? <Skeleton className="h-56 rounded-none" /> : doc === "error" ? <p className="p-4 text-sm text-danger">Couldn't load the document.</p> :
          v.mime_type === "application/pdf" ? (
            <a href={doc} target="_blank" rel="noreferrer" className="flex items-center gap-2 p-4 text-sm font-semibold text-brand"><FileText size={18} /> Open PDF document <ExternalLink size={14} /></a>
          ) : <a href={doc} target="_blank" rel="noreferrer"><img src={doc} alt={`Verification document for ${v.display_name}`} className="max-h-80 w-full object-contain" /></a>}
      </div>
      {v.status === "pending" ? (
        <>
          <Field label="Note to applicant (required when rejecting)" htmlFor={`vn-${v.id}`} className="mt-4"><Input id={`vn-${v.id}`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. ID photo is blurry, please retake" /></Field>
          <div className="mt-3 flex gap-2">
            <Button className="flex-1" loading={decide.isPending && decide.variables === "approve"} onClick={() => decide.mutate("approve")}>Approve</Button>
            <Button className="flex-1" variant="outline" disabled={!notes.trim()} loading={decide.isPending && decide.variables === "reject"} onClick={() => decide.mutate("reject")}>Reject</Button>
          </div>
        </>
      ) : <p className="mt-3 text-sm text-muted">{label(v.status)} by {v.reviewer_name} {v.reviewed_at && timeAgo(v.reviewed_at)}{v.review_notes && ` · “${v.review_notes}”`}</p>}
    </Card>
  );
}

// ---------------- Users ----------------
interface URow { id: string; email: string; display_name: string; role: string; college: string | null; verification_status: string; account_status: string; suspended_until: string | null; created_at: string }

export function UsersPage() {
  const toast = useToast();
  const invalidate = useInvalidate();
  const [search, setSearch] = React.useState("");
  const [qText, setQText] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [suspend, setSuspend] = React.useState<URow | null>(null);
  const [reason, setReason] = React.useState("");
  const [days, setDays] = React.useState("7");
  React.useEffect(() => { const t = setTimeout(() => setQText(search), 300); return () => clearTimeout(t); }, [search]);
  const q = useQuery({ queryKey: ["users", qText, status], queryFn: () => api<URow[]>(`/admin/users?${new URLSearchParams({ q: qText, status })}`) });
  const doSuspend = useMutation({
    mutationFn: () => api(`/admin/users/${suspend!.id}/suspend`, { body: { reason, days: days === "permanent" ? null : Number(days) } }),
    onSuccess: () => { toast("User suspended"); setSuspend(null); setReason(""); invalidate(); },
    onError: (e) => toast(errMsg(e), "danger"),
  });
  const reactivate = useMutation({
    mutationFn: (id: string) => api(`/admin/users/${id}/reactivate`, { body: {} }),
    onSuccess: () => { toast("User reactivated"); invalidate(); },
    onError: (e) => toast(errMsg(e), "danger"),
  });
  return (
    <>
      <PageHead title="Users" sub="Search accounts and apply or lift suspensions." />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-60 flex-1"><Search size={17} className="absolute left-3 top-3.5 text-muted" /><Input id="user-search" aria-label="Search users" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or email" /></div>
        <Select id="user-status" aria-label="Account status" className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All accounts</option><option value="active">Active</option><option value="suspended">Suspended</option></Select>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-border text-xs uppercase tracking-wider text-muted"><tr><th className="p-3">Name</th><th>Role</th><th>Verification</th><th>Status</th><th>Joined</th><th className="p-3 text-right">Action</th></tr></thead>
          <tbody>
            {q.isLoading && <tr><td colSpan={6} className="p-4"><Skeleton className="h-8" /></td></tr>}
            {q.data?.map((u) => (
              <tr key={u.id} className="border-b border-border last:border-0">
                <td className="p-3"><p className="font-semibold">{u.display_name}</p><p className="text-xs text-muted">{u.email}</p></td>
                <td>{u.role === "org_rep" ? "Org Rep" : label(u.role)}</td>
                <td><Badge tone={u.verification_status === "verified" ? "brand" : u.verification_status === "rejected" ? "danger" : "warn"}>{label(u.verification_status)}</Badge></td>
                <td>{u.account_status === "suspended" ? <Badge tone="danger">{u.suspended_until ? `Until ${fmtDate(u.suspended_until)}` : "Permanent"}</Badge> : <span className="text-muted">Active</span>}</td>
                <td className="tabular-nums text-muted">{fmtDate(u.created_at)}</td>
                <td className="p-3 text-right">
                  {u.role === "admin" ? null : u.account_status === "suspended"
                    ? <Button size="sm" variant="outline" loading={reactivate.isPending && reactivate.variables === u.id} onClick={() => reactivate.mutate(u.id)}>Reactivate</Button>
                    : <Button size="sm" variant="ghost" className="text-danger" onClick={() => setSuspend(u)}>Suspend</Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Sheet side="center" open={!!suspend} onClose={() => setSuspend(null)} title={`Suspend ${suspend?.display_name ?? ""}`} footer={
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setSuspend(null)}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={doSuspend.isPending} onClick={() => doSuspend.mutate()}>Suspend</Button></div>
      }>
        <div className="flex flex-col gap-4">
          <Field label="Reason (shown to the user)" htmlFor="sus-reason"><Textarea id="sus-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Field label="Duration" htmlFor="sus-days"><Select id="sus-days" value={days} onChange={(e) => setDays(e.target.value)}><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option><option value="180">180 days</option><option value="permanent">Permanent</option></Select></Field>
          <p className="text-sm text-muted">The user is signed out of every device immediately.</p>
        </div>
      </Sheet>
    </>
  );
}

// ---------------- Debates ----------------
export function DebatesPage() {
  const toast = useToast();
  const invalidate = useInvalidate();
  const q = useQuery({ queryKey: ["admin-debates"], queryFn: () => api<DebateDTO[]>("/admin/debates") });
  const set = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => api(`/admin/debates/${id}/status`, { body: { status } }),
    onSuccess: () => { toast("Debate updated"); invalidate(); },
    onError: (e) => toast(errMsg(e), "danger"),
  });
  return (
    <>
      <PageHead title="Studebate" sub="Close debates that have run their course, or remove topics that break the guidelines. Individual arguments are moderated from Reports." />
      <Card className="divide-y divide-border">
        {q.isLoading && <Skeleton className="m-4 h-12" />}
        {q.data?.map((d) => (
          <div key={d.id} className={cn("flex flex-wrap items-center gap-3 p-4", d.status === "removed" && "opacity-60")}>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{d.topic}</p>
              <p className="text-xs text-muted">{label(d.category)} · {d.replyCount} arguments · by {d.creator.displayName} · {timeAgo(d.createdAt)}</p>
            </div>
            <Badge tone={d.status === "open" ? "brand" : d.status === "removed" ? "danger" : "default"}>{label(d.status)}</Badge>
            <div className="flex gap-1">
              {d.status !== "open" && <Button size="sm" variant="outline" onClick={() => set.mutate({ id: d.id, status: "open" })}>Reopen</Button>}
              {d.status === "open" && <Button size="sm" variant="outline" onClick={() => set.mutate({ id: d.id, status: "closed" })}>Close</Button>}
              {d.status !== "removed" && <Button size="sm" variant="ghost" className="text-danger" onClick={() => set.mutate({ id: d.id, status: "removed" })}>Remove</Button>}
            </div>
          </div>
        ))}
      </Card>
    </>
  );
}

// ---------------- Audit log ----------------
interface LogRow { id: string; action_type: string; target_type: string; target_id: string | null; reason: string | null; metadata: Record<string, unknown>; created_at: string; moderator_name: string; moderator_email: string }

export function AuditLog() {
  const [action, setAction] = React.useState("");
  const q = useQuery({ queryKey: ["logs", action], queryFn: () => api<LogRow[]>(`/admin/moderation-logs?action=${action}`) });
  const actions = ["reveal_author", "remove_content", "warn_user", "suspend_user", "dismiss", "reactivate_user", "verification_approve", "verification_reject", "announcement_published", "event_published"];
  return (
    <>
      <PageHead title="Audit log" sub="Append-only record of moderation, verification and publishing decisions." action={
        <Select id="log-action" aria-label="Filter by action" className="w-56" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">All actions</option>{actions.map((a) => <option key={a} value={a}>{label(a)}</option>)}
        </Select>
      } />
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="border-b border-border text-xs uppercase tracking-wider text-muted"><tr><th className="p-3">When</th><th>Moderator</th><th>Action</th><th>Target</th><th className="p-3">Reason</th></tr></thead>
          <tbody>
            {q.isLoading && <tr><td colSpan={5} className="p-4"><Skeleton className="h-8" /></td></tr>}
            {q.data?.map((l) => (
              <tr key={l.id} className="border-b border-border align-top last:border-0">
                <td className="whitespace-nowrap p-3 tabular-nums text-muted">{fmtDate(l.created_at, { dateStyle: "medium", timeStyle: "short" })}</td>
                <td className="py-3">{l.moderator_name}</td>
                <td className="py-3"><Badge tone={l.action_type === "reveal_author" ? "danger" : l.action_type.includes("suspend") ? "warn" : "default"}>{label(l.action_type)}</Badge></td>
                <td className="py-3 text-muted">{label(l.target_type)} <span className="font-mono text-xs">{l.target_id?.slice(0, 8)}</span></td>
                <td className="p-3">{l.reason ?? <span className="text-muted">—</span>}</td>
              </tr>
            ))}
            {q.data?.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted">No entries.</td></tr>}
          </tbody>
        </table>
      </Card>
    </>
  );
}
