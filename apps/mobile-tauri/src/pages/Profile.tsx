import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Clock, ShieldAlert, ChevronRight, Settings, Pencil, FileUp, LogOut, Moon, Sun, Monitor, Lock, Bell, CheckCheck, Building2, Megaphone, CalendarDays, Camera, FileText } from "lucide-react";
import { Avatar, Badge, Button, buttonVariants, Card, EmptyState, Field, Input, PasswordInput, Select, Segmented, Textarea, Alert, cn, timeAgo, useTheme, useToast, fmtDate } from "@scholarity/ui";
import { COLLEGES, ANNOUNCEMENT_CATEGORIES, EVENT_CATEGORIES, label, notificationHref, type MeDTO, type NotificationDTO, type OrganizationDTO, type Paged, type PostDTO, type AnnouncementDTO, type EventDTO, type CampusLocationDTO } from "@scholarity/shared";
import { api, errMsg, publicApi, uploadImage, ApiError } from "../lib/api";
import { compressImage, guardVerificationPdf } from "@scholarity/shared";
import { hostedDemo, mediaSrc, themeKey } from "../lib/environment";
import { useAuth } from "../lib/auth";
import { TabScreen, DetailScreen, SectionTitle } from "../components/Shell";
import { PostCard, ErrorState, ListSkeleton, ImagePicker } from "../components/cards";
import { PrivacyNotice } from "./auth/AuthPages";

const roleLabel: Record<string, string> = { student: "Student", alumni: "Alumni", org_rep: "Organization Representative", admin: "Administrator" };

export function VerificationPill({ me }: { me: MeDTO }) {
  if (me.verificationStatus === "verified") return <Badge tone="brand"><BadgeCheck size={12} /> Verified</Badge>;
  if (me.verificationStatus === "rejected") return <Badge tone="danger"><ShieldAlert size={12} /> Not approved</Badge>;
  return <Badge tone="warn"><Clock size={12} /> Pending verification</Badge>;
}

export function Profile() {
  const { user } = useAuth();
  const posts = useInfiniteQuery({
    queryKey: ["posts", "mine"],
    queryFn: ({ pageParam }) => api<Paged<PostDTO>>(`/posts?mine=1&cursor=${pageParam ?? ""}`),
    initialPageParam: null as string | null,
    getNextPageParam: (p) => p.nextCursor,
  });
  if (!user) return null;
  const items = posts.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <TabScreen title="Profile" action={<Link to="/profile/settings" aria-label="Settings" className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full hover:bg-surface-2"><Settings size={21} /></Link>}>
      <section className="flex flex-col items-center px-4 pt-6 text-center">
        <Avatar name={user.displayName} src={mediaSrc(user.avatarUrl)} size={88} />
        <h1 className="mt-3 text-2xl font-extrabold">{user.displayName}</h1>
        <p className="text-sm text-muted">{roleLabel[user.role]}{user.college ? ` · ${user.college}` : ""}{user.graduationYear ? ` · Class of ${user.graduationYear}` : ""}</p>
        <div className="mt-2"><VerificationPill me={user} /></div>
        {user.bio && <p className="mt-3 max-w-sm whitespace-pre-wrap text-[15px]">{user.bio}</p>}
        <Link to="/profile/edit" className={buttonVariants({ variant: "outline", size: "sm", className: "mt-4" })}><Pencil size={14} /> Edit profile</Link>
      </section>

      <Card className="mx-4 mt-6 divide-y divide-border">
        <NavRow to="/profile/verification" icon={<FileUp size={19} />} title="Verification & roles" sub={user.verificationStatus === "verified" ? "Request Organization Representative access" : "Upload your ID or check status"} />
        {user.organizations.length > 0 && user.organizations.map((o) => (
          <NavRow key={o.id} to={`/organizations/${o.id}`} icon={<Building2 size={19} />} title={o.name} sub={o.isRep ? `Representative${o.position ? ` · ${o.position}` : ""}` : o.position ?? "Member"} />
        ))}
        {user.role === "org_rep" && <NavRow to="/org" icon={<Megaphone size={19} />} title="Org submissions" sub="Announcements & events for approval" />}
        <NavRow to="/notifications" icon={<Bell size={19} />} title="Notifications" />
      </Card>

      <SectionTitle>My posts</SectionTitle>
      <p className="-mt-1 px-4 pb-2 text-xs text-muted">Anonymous posts appear here only for you.</p>
      {posts.isLoading ? <ListSkeleton n={2} /> : items.length === 0 ? <p className="px-4 text-sm text-muted">You haven't posted yet.</p> : (
        <div className="flex flex-col gap-3 px-4">
          {items.map((p) => <PostCard key={p.id} p={p} />)}
          {posts.hasNextPage && <Button variant="outline" onClick={() => posts.fetchNextPage()} loading={posts.isFetchingNextPage}>Load more</Button>}
        </div>
      )}
    </TabScreen>
  );
}

function NavRow({ to, icon, title, sub }: { to: string; icon: React.ReactNode; title: string; sub?: string }) {
  return (
    <Link to={to} className="flex items-center gap-3 px-4 py-3.5 active:bg-surface-2">
      <span className="text-brand">{icon}</span>
      <div className="min-w-0 flex-1"><p className="font-semibold">{title}</p>{sub && <p className="truncate text-sm text-muted">{sub}</p>}</div>
      <ChevronRight size={18} className="text-muted" />
    </Link>
  );
}

export function EditProfile() {
  const { user, setUser } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [f, setF] = React.useState({ displayName: user!.displayName, bio: user!.bio ?? "", college: user!.college ?? "", graduationYear: user!.graduationYear ? String(user!.graduationYear) : "" });
  const [avatar, setAvatar] = React.useState<{ id: string | null; url: string | null }>({ id: user!.avatarMediaId, url: user!.avatarUrl });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [uploading, setUploading] = React.useState(false);
  const m = useMutation({
    mutationFn: () => api<MeDTO>("/auth/me", { method: "PATCH", body: { displayName: f.displayName, bio: f.bio || null, college: f.college || null, graduationYear: user!.role === "alumni" && f.graduationYear ? Number(f.graduationYear) : undefined, avatarMediaId: avatar.id } }),
    onSuccess: (me) => { setUser(me); toast("Profile saved"); nav(-1); },
    onError: (e) => (e instanceof ApiError && e.fields ? setErrors(e.fields) : toast(errMsg(e), "danger")),
  });
  const onAvatar = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    try { const r = await uploadImage(file); setAvatar({ id: r.id, url: r.url }); } catch (e) { toast(errMsg(e), "danger"); } finally { setUploading(false); }
  };
  return (
    <DetailScreen title="Edit profile" footer={<Button className="w-full" size="lg" loading={m.isPending} onClick={() => m.mutate()}>Save</Button>}>
      <div className="flex flex-col gap-4 px-4 pt-5">
        <div className="flex flex-col items-center gap-2">
          <label htmlFor="avatar-file" className="relative cursor-pointer">
            <Avatar name={f.displayName || "?"} src={mediaSrc(avatar.url)} size={96} />
            <span className="absolute bottom-0 right-0 rounded-full bg-brand p-2 text-brand-fg shadow-card">{uploading ? "…" : <Camera size={16} />}</span>
            <input id="avatar-file" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => onAvatar(e.target.files?.[0])} />
          </label>
          {avatar.id && <button className="text-sm text-muted underline" onClick={() => setAvatar({ id: null, url: null })}>Remove photo</button>}
        </div>
        <Field label="Display name" htmlFor="ep-name" error={errors.displayName}><Input id="ep-name" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
        <Field label="Bio" htmlFor="ep-bio" hint={`${f.bio.length}/300`}><Textarea id="ep-bio" value={f.bio} maxLength={300} onChange={(e) => setF({ ...f, bio: e.target.value })} /></Field>
        <Field label="College" htmlFor="ep-college">
          <Select id="ep-college" value={f.college} onChange={(e) => setF({ ...f, college: e.target.value })}><option value="">Not set</option>{COLLEGES.map((c) => <option key={c}>{c}</option>)}</Select>
        </Field>
        {user!.role === "alumni" && <Field label="Year graduated" htmlFor="ep-grad"><Input id="ep-grad" inputMode="numeric" value={f.graduationYear} onChange={(e) => setF({ ...f, graduationYear: e.target.value })} /></Field>}
        <p className="text-xs text-muted">Email: {user!.email} (can't be changed)</p>
      </div>
    </DetailScreen>
  );
}

interface VReq { id: string; requestedRole: string; status: string; reviewNotes: string | null; createdAt: string; organizationName: string | null }

export function Verification() {
  const { user, reload } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const mine = useQuery({ queryKey: ["verification"], queryFn: () => api<VReq[]>("/verification-requests/mine") });
  const orgs = useQuery({ queryKey: ["orgs"], queryFn: () => publicApi<OrganizationDTO[]>("/organizations"), enabled: user?.verificationStatus === "verified" });
  const verified = user?.verificationStatus === "verified";
  const [role, setRequested] = React.useState<"student" | "alumni">(user?.role === "alumni" ? "alumni" : "student");
  const requested = verified ? "org_rep" : role;
  const [fixture, setFixture] = React.useState("");
  const [orgId, setOrgId] = React.useState("");
  const [position, setPosition] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const pending = mine.data?.find((r) => r.status === "pending");
  React.useEffect(() => { reload().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const m = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append("requestedRole", requested);
      if (requested === "org_rep") { fd.append("organizationId", orgId); if (position) fd.append("position", position); }
      if (hostedDemo) {
        if (!fixture) throw new Error("Choose a dummy demo ID.");
        fd.append("fixture", fixture);
        return api("/verification", { form: fd });
      }
      if (!file) throw new Error("Choose a verification document.");
      fd.append("document", file.type === "application/pdf" ? guardVerificationPdf(file) : await compressImage(file));
      return api("/verification-requests", { form: fd });
    },
    onSuccess: async () => { toast("Submitted for review"); setFile(null); setFixture(""); await qc.invalidateQueries({ queryKey: ["verification"] }); await reload().catch(() => {}); },
    onError: (e) => toast(errMsg(e), "danger"),
  });

  if (!user) return null;
  const docHint = requested === "student" ? "Student ID (front) or Certificate of Registration (COR)" : requested === "alumni" ? "Alumni ID, diploma, or transcript of records" : "Endorsement or appointment letter signed by your adviser";
  return (
    <DetailScreen title="Verification">
      <div className="flex flex-col gap-4 px-4 pt-5">
        <Card className="flex items-center gap-3 p-4">
          <div className="min-w-0 flex-1"><p className="text-sm text-muted">Account status</p><p className="font-semibold">{roleLabel[user.role]}</p></div>
          <VerificationPill me={user} />
        </Card>
        {!hostedDemo && user.isInstitutionalEmail && !user.emailVerified && user.role === "student" && (
          <Alert tone="gold" title="Fastest way: verify your CMU email">
            <Link to="/verify-email" className="font-semibold text-brand">Enter your 6-digit code →</Link>
          </Alert>
        )}

        {!mine.data ? (mine.isLoading ? <ListSkeleton n={1} /> : <ErrorState error={mine.error} retry={mine.refetch} />) : pending ? (
          <Alert tone="brand" title="Under review">
            Your {pending.requestedRole === "org_rep" ? `Organization Representative request for ${pending.organizationName}` : `${label(pending.requestedRole)} verification`} was submitted {timeAgo(pending.createdAt)}. You'll get a notification when an administrator decides.
          </Alert>
        ) : (
          <Card className="flex flex-col gap-4 p-4">
            <h2 className="text-lg font-bold">{verified ? "Become an Organization Representative" : "Verify with a document"}</h2>
            {!verified && (
              <Segmented value={role} onChange={setRequested} options={[{ value: "student", label: "Student" }, { value: "alumni", label: "Alumni" }]} />
            )}
            {requested === "org_rep" && (
              <>
                <Field label="Organization" htmlFor="v-org">
                  <Select id="v-org" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
                    <option value="">Choose organization</option>
                    {orgs.data?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </Select>
                </Field>
                <Field label="Your position" htmlFor="v-pos"><Input id="v-pos" value={position} onChange={(e) => setPosition(e.target.value)} placeholder="e.g. Secretary" /></Field>
              </>
            )}
            {hostedDemo ? (
              <Field label="Demo document" htmlFor="v-fixture" hint="Use the built-in dummy ID only. Do not submit real IDs or personal documents.">
                <Select id="v-fixture" value={fixture} onChange={(e) => setFixture(e.target.value)}>
                  <option value="">Choose a demo document</option>
                  <option value="demo-id">Dummy demo ID (PDF)</option>
                  <option value="demo-id-image">Dummy demo ID (PNG)</option>
                </Select>
              </Field>
            ) : <>
            <Field label="Document" htmlFor="v-doc" hint={`${docHint}. Images are compressed to 800,000 bytes. Use a readable, precompressed PDF no larger than 10 MiB. Only administrators can view it.`}>
              <label htmlFor="v-doc" className={cn("flex min-h-20 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed px-3 text-center text-sm font-medium", file ? "border-brand bg-brand-soft text-brand" : "border-border text-muted")}>
                {file ? <><FileText size={18} /> {file.name}</> : <><FileUp size={18} /> Choose file</>}
                <input id="v-doc" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </label>
            </Field>
            {file && <Button variant="outline" onClick={() => setFile(null)}>Remove document</Button>}
            </>}
            {requested === "org_rep" && orgs.isError && <ErrorState error={orgs.error} retry={orgs.refetch} />}
            <Button size="lg" disabled={(hostedDemo ? !fixture : !file) || (requested === "org_rep" && !orgId)} loading={m.isPending} onClick={() => m.mutate()}>Submit for review</Button>
          </Card>
        )}

        {(mine.data?.length ?? 0) > 0 && (
          <>
            <h2 className="pt-2 text-[17px] font-bold">History</h2>
            <Card className="divide-y divide-border">
              {mine.data!.map((r) => (
                <div key={r.id} className="flex items-start gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{r.requestedRole === "org_rep" ? `Org Rep · ${r.organizationName}` : label(r.requestedRole)}</p>
                    <p className="text-sm text-muted">{fmtDate(r.createdAt)}{r.reviewNotes ? ` · “${r.reviewNotes}”` : ""}</p>
                  </div>
                  <Badge tone={r.status === "approved" ? "brand" : r.status === "rejected" ? "danger" : "warn"}>{label(r.status)}</Badge>
                </div>
              ))}
            </Card>
          </>
        )}
      </div>
    </DetailScreen>
  );
}

export function SettingsPage() {
  const { logout } = useAuth();
  const [theme, setTheme] = useTheme(themeKey);
  const toast = useToast();
  const nav = useNavigate();
  const [pw, setPw] = React.useState({ currentPassword: "", newPassword: "" });
  const [privacy, setPrivacy] = React.useState(false);
  const change = useMutation({
    mutationFn: () => api("/auth/change-password", { body: pw }),
    onSuccess: () => { toast("Password changed"); setPw({ currentPassword: "", newPassword: "" }); },
    onError: (e) => toast(errMsg(e), "danger"),
  });
  return (
    <DetailScreen title="Settings">
      <div className="flex flex-col gap-4 px-4 pt-5">
        <Card className="p-4">
          <h2 className="mb-3 font-bold">Appearance</h2>
          <Segmented value={theme} onChange={setTheme} options={[
            { value: "light", label: <span className="flex items-center justify-center gap-1.5"><Sun size={15} /> Light</span> },
            { value: "dark", label: <span className="flex items-center justify-center gap-1.5"><Moon size={15} /> Dark</span> },
            { value: "system", label: <span className="flex items-center justify-center gap-1.5"><Monitor size={15} /> Auto</span> },
          ]} />
        </Card>
        <Card className="flex flex-col gap-3 p-4">
          <h2 className="flex items-center gap-2 font-bold"><Lock size={17} /> Change password</h2>
            <Field label="Current password" htmlFor="s-cur"><PasswordInput id="s-cur" autoComplete="current-password" placeholder="Enter current password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
            <Field label="New password" htmlFor="s-new" hint={`At least ${hostedDemo ? 12 : 8} characters.`}><PasswordInput id="s-new" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
            <Button variant="secondary" disabled={!pw.currentPassword || pw.newPassword.length < (hostedDemo ? 12 : 8)} loading={change.isPending} onClick={() => change.mutate()}>Update password</Button>
        </Card>
        <Card className="divide-y divide-border">
          <button onClick={() => setPrivacy(true)} className="flex w-full items-center justify-between px-4 py-3.5 text-left font-semibold">Privacy Notice (RA 10173) <ChevronRight size={18} className="text-muted" /></button>
          <button onClick={async () => { await logout(); nav("/welcome", { replace: true }); }} className="flex w-full items-center gap-2 px-4 py-3.5 text-left font-semibold text-danger"><LogOut size={18} /> Sign out</button>
        </Card>
        <p className="text-center text-xs text-muted">Scholarity v0.1 · Central Mindanao University</p>
      </div>
      <PrivacyNotice open={privacy} onClose={() => setPrivacy(false)} />
    </DetailScreen>
  );
}

// ---------------- Notifications ----------------
const notifIcon: Record<string, React.ReactNode> = {
  announcement: <Megaphone size={18} />, event: <CalendarDays size={18} />, event_reminder: <CalendarDays size={18} />,
  verification: <BadgeCheck size={18} />, moderation: <ShieldAlert size={18} />,
};

export function Notifications() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notifications"], queryFn: () => api<NotificationDTO[]>("/notifications"), refetchInterval: 60_000 });
  const readAll = useMutation({
    mutationFn: () => api("/notifications/read-all", { method: "POST" }),
    onSuccess: () => { qc.setQueryData(["notifications"], (o: NotificationDTO[] = []) => o.map((n) => ({ ...n, isRead: true }))); qc.setQueryData(["unread"], { count: 0 }); },
  });
  const open = async (n: NotificationDTO) => {
    if (!n.isRead) {
      api(`/notifications/${n.id}/read`, { method: "POST" }).catch(() => {});
      qc.setQueryData(["notifications"], (o: NotificationDTO[] = []) => o.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
      qc.setQueryData(["unread"], (o: { count: number } | undefined) => ({ count: Math.max(0, (o?.count ?? 1) - 1) }));
    }
    if (n.referenceType) nav(notificationHref(n));
  };
  const unread = q.data?.filter((n) => !n.isRead).length ?? 0;
  return (
    <DetailScreen title="Notifications" action={unread > 0 && <Button variant="ghost" size="sm" onClick={() => readAll.mutate()}><CheckCheck size={16} /> Mark all read</Button>}>
      {q.isLoading ? <ListSkeleton n={4} h="h-16" /> : q.error ? <ErrorState error={q.error} retry={q.refetch} /> : q.data!.length === 0 ? (
        <EmptyState icon={<Bell size={28} />} title="You're all caught up" body="Replies, announcements and verification updates show up here." />
      ) : (
        <div className="divide-y divide-border">
          {q.data!.map((n) => (
            <button key={n.id} onClick={() => open(n)} className={cn("flex w-full items-start gap-3 px-4 py-3.5 text-left active:bg-surface-2", !n.isRead && "bg-brand-soft/40")}>
              <span className={cn("mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full", n.type === "moderation" ? "bg-danger-soft text-danger" : "bg-brand-soft text-brand")}>
                {notifIcon[n.type] ?? <Bell size={18} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn("text-[15px]", !n.isRead && "font-semibold")}>{n.title}</p>
                <p className="line-clamp-2 text-sm text-muted">{n.body}</p>
                <p className="mt-0.5 text-xs text-muted">{timeAgo(n.createdAt)}</p>
              </div>
              {!n.isRead && <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-gold" aria-label="Unread" />}
            </button>
          ))}
        </div>
      )}
    </DetailScreen>
  );
}

// ---------------- Org Rep submissions ----------------
const statusTone = (s: string) => (s === "published" ? "brand" : s === "pending_approval" ? "warn" : s === "archived" ? "default" : "neutral") as "brand" | "warn" | "default" | "neutral";

export function OrgSubmissions() {
  const [tab, setTab] = React.useState<"announcements" | "events">("announcements");
  const ann = useQuery({ queryKey: ["mine", "announcements"], queryFn: () => api<AnnouncementDTO[]>("/announcements/mine") });
  const evt = useQuery({ queryKey: ["mine", "events"], queryFn: () => api<EventDTO[]>("/events/mine") });
  const list = tab === "announcements" ? ann : evt;
  return (
    <DetailScreen title="Org submissions">
      <div className="flex flex-col gap-3 px-4 pt-4">
        <Alert tone="brand">Submissions go to administrators for approval. Published items notify every Scholarity user.</Alert>
        <div className="grid grid-cols-2 gap-2">
          <Link to="/org/announce" className={buttonVariants({ className: "w-full" })}><Megaphone size={16} /> Announcement</Link>
          <Link to="/org/event" className={buttonVariants({ variant: "secondary", className: "w-full" })}><CalendarDays size={16} /> Event</Link>
        </div>
        <Segmented value={tab} onChange={setTab} options={[{ value: "announcements", label: "Announcements" }, { value: "events", label: "Events" }]} />
      </div>
      {list.isLoading ? <ListSkeleton n={3} h="h-20" /> : list.error ? <ErrorState error={list.error} retry={list.refetch} /> : (list.data?.length ?? 0) === 0 ? (
        <EmptyState title="Nothing submitted yet" />
      ) : (
        <Card className="mx-4 mt-3 divide-y divide-border">
          {(list.data as (AnnouncementDTO | EventDTO)[]).map((x) => (
            <div key={x.id} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 font-semibold">{x.title}</p>
                <Badge tone={statusTone(x.status)}>{x.status === "pending_approval" ? "In review" : label(x.status)}</Badge>
              </div>
              <p className="text-sm text-muted">{"startsAt" in x ? fmtDate(x.startsAt, { dateStyle: "medium", timeStyle: "short" }) : label(x.category)} · submitted {timeAgo(x.createdAt)}</p>
              {x.reviewNotes && <p className="mt-1 text-sm">Admin note: “{x.reviewNotes}”</p>}
            </div>
          ))}
        </Card>
      )}
    </DetailScreen>
  );
}

function useRepOrgs() {
  const { user } = useAuth();
  return user?.organizations.filter((o) => o.isRep) ?? [];
}

export function SubmitAnnouncement() {
  const orgs = useRepOrgs();
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = React.useState({ title: "", body: "", category: "organization", organizationId: orgs[0]?.id ?? "" });
  const [banner, setBanner] = React.useState<{ id: string; url: string } | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => api("/announcements", { body: { ...f, bannerMediaId: banner?.id ?? null } }),
    onSuccess: () => { toast("Sent for approval"); qc.invalidateQueries({ queryKey: ["mine"] }); nav("/org", { replace: true }); },
    onError: (e) => (e instanceof ApiError && e.fields ? setErrors(e.fields) : toast(errMsg(e), "danger")),
  });
  return (
    <DetailScreen title="New announcement" footer={<Button className="w-full" size="lg" loading={m.isPending} onClick={() => m.mutate()}>Submit for approval</Button>}>
      <div className="flex flex-col gap-4 px-4 pt-4">
        <Field label="Organization" htmlFor="sa-org" error={errors.organizationId}>
          <Select id="sa-org" value={f.organizationId} onChange={(e) => setF({ ...f, organizationId: e.target.value })}>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
        </Field>
        <Field label="Category" htmlFor="sa-cat"><Select id="sa-cat" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{ANNOUNCEMENT_CATEGORIES.filter((c) => c !== "emergency").map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
        <Field label="Title" htmlFor="sa-title" error={errors.title}><Input id="sa-title" value={f.title} maxLength={160} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Body" htmlFor="sa-body" error={errors.body} hint="Markdown supported: **bold**, lists, links."><Textarea id="sa-body" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} className="min-h-48" /></Field>
        <ImagePicker value={banner} onChange={setBanner} id="sa-banner" />
      </div>
    </DetailScreen>
  );
}

const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function SubmitEvent() {
  const orgs = useRepOrgs();
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const locs = useQuery({ queryKey: ["campus", "locations"], queryFn: () => api<CampusLocationDTO[]>("/campus/locations") });
  const tomorrow = new Date(Date.now() + 86400_000); tomorrow.setHours(9, 0, 0, 0);
  const [f, setF] = React.useState({ title: "", description: "", category: "organization", organizationId: orgs[0]?.id ?? "", campusLocationId: "", venue: "", startsAt: toLocalInput(tomorrow), endsAt: toLocalInput(new Date(tomorrow.getTime() + 2 * 3600_000)) });
  const [cover, setCover] = React.useState<{ id: string; url: string } | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => api("/events", { body: {
      ...f, campusLocationId: f.campusLocationId || null, venue: f.venue || null, coverMediaId: cover?.id ?? null,
      startsAt: new Date(f.startsAt).toISOString(), endsAt: new Date(f.endsAt).toISOString(),
    } }),
    onSuccess: () => { toast("Sent for approval"); qc.invalidateQueries({ queryKey: ["mine"] }); nav("/org", { replace: true }); },
    onError: (e) => (e instanceof ApiError && e.fields ? setErrors(e.fields) : toast(errMsg(e), "danger")),
  });
  return (
    <DetailScreen title="New event" footer={<Button className="w-full" size="lg" loading={m.isPending} onClick={() => m.mutate()}>Submit for approval</Button>}>
      <div className="flex flex-col gap-4 px-4 pt-4">
        <Field label="Organization" htmlFor="se-org" error={errors.organizationId}>
          <Select id="se-org" value={f.organizationId} onChange={(e) => setF({ ...f, organizationId: e.target.value })}>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
        </Field>
        <Field label="Title" htmlFor="se-title" error={errors.title}><Input id="se-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Category" htmlFor="se-cat"><Select id="se-cat" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{EVENT_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Starts" htmlFor="se-start" error={errors.startsAt}><Input id="se-start" type="datetime-local" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} /></Field>
          <Field label="Ends" htmlFor="se-end" error={errors.endsAt}><Input id="se-end" type="datetime-local" value={f.endsAt} onChange={(e) => setF({ ...f, endsAt: e.target.value })} /></Field>
        </div>
        <Field label="Campus location" htmlFor="se-loc">
          <Select id="se-loc" value={f.campusLocationId} onChange={(e) => setF({ ...f, campusLocationId: e.target.value })}>
            <option value="">Not on the map / other</option>{locs.data?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
        </Field>
        {!f.campusLocationId && <Field label="Venue" htmlFor="se-venue"><Input id="se-venue" value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} placeholder="e.g. Online via Google Meet" /></Field>}
        <Field label="Description" htmlFor="se-desc" error={errors.description}><Textarea id="se-desc" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className="min-h-36" /></Field>
        <ImagePicker value={cover} onChange={setCover} id="se-cover" />
      </div>
    </DetailScreen>
  );
}
