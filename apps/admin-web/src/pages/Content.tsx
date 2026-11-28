import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, ImagePlus, X, Pin } from "lucide-react";
import { Badge, Button, Card, EmptyState, Field, Input, Markdown, Segmented, Select, Sheet, Skeleton, Switch, Textarea, cn, fmtDate, timeAgo, useToast } from "@scholarity/ui";
import {
  ANNOUNCEMENT_CATEGORIES, EVENT_CATEGORIES, CAMPUS_CATEGORIES, INFO_SECTIONS, label,
  type AnnouncementDTO, type EventDTO, type CampusLocationDTO, type UniversityInfoDTO, type OrganizationDTO,
} from "@scholarity/shared";
import { api, errMsg, uploadImage, ApiError } from "../api";
import { PageHead, QueryUnavailable } from "../App";

function useSave<T>(fn: (v: T) => Promise<unknown>, done: string, after?: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: fn,
    onSuccess: () => { toast(done); setErrors({}); qc.invalidateQueries(); after?.(); },
    onError: (e) => { if (e instanceof ApiError && e.fields) setErrors(e.fields); toast(errMsg(e), "danger"); },
  });
  return { ...m, errors };
}

function ImageField({ id, url, onChange }: { id: string; url: string | null; onChange: (v: { id: string; url: string } | null) => void }) {
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => () => { if (url?.startsWith("blob:")) URL.revokeObjectURL(url); }, [url]);
  if (url) return (
    <div className="relative"><img src={url} alt="" className="max-h-48 w-full rounded-xl border border-border object-cover" />
      <button type="button" onClick={() => onChange(null)} aria-label="Remove image" className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white"><X size={14} /></button></div>
  );
  return (
    <label htmlFor={id} className="flex h-16 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border text-sm text-muted hover:bg-surface-2">
      {busy ? "Uploading…" : <><ImagePlus size={16} /> Add image</>}
      <input id={id} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="sr-only" onChange={async (e) => {
        const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (!f || busy) return; setBusy(true);
        try { onChange(await uploadImage(f)); } catch (er) { toast(er instanceof ApiError && er.code === "upload_storage_full" ? "Image storage is full. Your draft is unchanged. You can continue without an image." : errMsg(er), "danger"); } finally { setBusy(false); }
      }} />
    </label>
  );
}

const statusTone = (s: string) => (s === "published" ? "brand" : s === "pending_approval" ? "warn" : s === "archived" ? "default" : "neutral") as "brand" | "warn" | "default" | "neutral";
const statusLabel = (s: string) => (s === "pending_approval" ? "Awaiting approval" : label(s));
const useOrgs = () => useQuery({ queryKey: ["admin-orgs"], queryFn: () => api<OrganizationDTO[]>("/admin/organizations") });

// ---------------- Announcements ----------------
type AnnForm = { id?: string; title: string; body: string; category: string; publishingAuthority: string; organizationId: string; pinned: boolean; banner: { id: string; url: string } | null; reviewNotes: string; status?: string };
const blankAnn: AnnForm = { title: "", body: "", category: "academic", publishingAuthority: "Office of Student Affairs", organizationId: "", pinned: false, banner: null, reviewNotes: "" };

export function AnnouncementsPage() {
  const [status, setStatus] = React.useState("pending_approval");
  const [edit, setEdit] = React.useState<AnnForm | null>(null);
  const q = useQuery({ queryKey: ["admin-ann", status], queryFn: () => api<AnnouncementDTO[]>(`/admin/announcements?status=${status}`) });
  const save = useSave((v: { f: AnnForm; status: string }) => {
    const body = { title: v.f.title, body: v.f.body, category: v.f.category, publishingAuthority: v.f.publishingAuthority || null, organizationId: v.f.organizationId || null,
      pinned: v.f.pinned, bannerMediaId: v.f.banner?.id ?? null, status: v.status, reviewNotes: v.f.reviewNotes || null };
    return v.f.id ? api(`/admin/announcements/${v.f.id}`, { method: "PATCH", body }) : api("/admin/announcements", { body });
  }, "Saved", () => setEdit(null));
  const quick = useSave(({ id, status }: { id: string; status: string }) => api(`/admin/announcements/${id}`, { method: "PATCH", body: { status } }), "Updated");
  const open = (a?: AnnouncementDTO) => setEdit(a ? {
    id: a.id, title: a.title, body: a.body, category: a.category, publishingAuthority: a.publishingAuthority, organizationId: a.organization?.id ?? "", pinned: a.pinned,
    banner: a.bannerUrl ? { id: a.bannerUrl.split("/").pop()!, url: a.bannerUrl } : null, reviewNotes: a.reviewNotes ?? "", status: a.status,
  } : { ...blankAnn });
  return (
    <>
      <PageHead title="Announcements" sub="Publish official announcements and review Org Rep submissions. Publishing notifies every user." action={<Button onClick={() => open()}><Plus size={16} /> New announcement</Button>} />
      <Segmented className="mb-5 max-w-xl" value={status} onChange={setStatus} options={[{ value: "pending_approval", label: "To review" }, { value: "published", label: "Published" }, { value: "draft", label: "Drafts" }, { value: "archived", label: "Archived" }]} />
      {q.isError ? <QueryUnavailable error={q.error} retry={q.refetch} /> : !q.data ? <Skeleton className="h-32" /> : q.data.length === 0 ? <EmptyState title="Nothing here" /> : (
        <Card className="divide-y divide-border">
          {q.data!.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 font-semibold">{a.pinned && <Pin size={14} className="text-gold" />}{a.title}</p>
                <p className="text-xs text-muted">{label(a.category)} · {a.publishingAuthority} · {a.publishedAt ? `published ${timeAgo(a.publishedAt)}` : `submitted ${timeAgo(a.createdAt)}`}</p>
              </div>
              <Badge tone={statusTone(a.status)}>{statusLabel(a.status)}</Badge>
              <div className="flex gap-1">
                {a.status === "pending_approval" && <Button size="sm" onClick={() => quick.mutate({ id: a.id, status: "published" })}>Publish</Button>}
                {a.status === "published" && <Button size="sm" variant="outline" onClick={() => quick.mutate({ id: a.id, status: "archived" })}>Archive</Button>}
                <Button size="sm" variant="ghost" onClick={() => open(a)} aria-label="Edit"><Pencil size={15} /></Button>
              </div>
            </div>
          ))}
        </Card>
      )}
      <AnnouncementEditor f={edit} setF={setEdit} save={save} />
    </>
  );
}

function AnnouncementEditor({ f, setF, save }: { f: AnnForm | null; setF: React.Dispatch<React.SetStateAction<AnnForm | null>>; save: ReturnType<typeof useSave<{ f: AnnForm; status: string }>> }) {
  const orgs = useOrgs();
  const [preview, setPreview] = React.useState(false);
  if (!f) return null;
  const e = save.errors;
  const pending = f.status === "pending_approval";
  return (
    <Sheet side="center" open onClose={() => setF(null)} title={f.id ? "Edit announcement" : "New announcement"} footer={
      <div className="flex flex-wrap justify-end gap-2">
        {pending && <Button variant="outline" disabled={!f.reviewNotes.trim()} onClick={() => save.mutate({ f, status: "draft" })}>Return with notes</Button>}
        {!f.id && <Button variant="secondary" onClick={() => save.mutate({ f, status: "draft" })}>Save draft</Button>}
        {f.id && f.status === "published" ? <Button loading={save.isPending} onClick={() => save.mutate({ f, status: "published" })}>Save</Button>
          : <Button loading={save.isPending} onClick={() => save.mutate({ f, status: "published" })}>Publish & notify</Button>}
      </div>
    }>
      <div className="flex flex-col gap-4">
        <Field label="Title" htmlFor="an-title" error={e.title}><Input id="an-title" value={f.title} onChange={(x) => setF({ ...f, title: x.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" htmlFor="an-cat"><Select id="an-cat" value={f.category} onChange={(x) => setF({ ...f, category: x.target.value })}>{ANNOUNCEMENT_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
          <Field label="Organization (optional)" htmlFor="an-org"><Select id="an-org" value={f.organizationId} onChange={(x) => setF({ ...f, organizationId: x.target.value })}><option value="">University-wide</option>{orgs.data?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
        </div>
        <Field label="Publishing authority" htmlFor="an-auth" hint="e.g. Office of the University President, Supreme Student Council"><Input id="an-auth" value={f.publishingAuthority} onChange={(x) => setF({ ...f, publishingAuthority: x.target.value })} /></Field>
        <div className="flex items-center justify-between"><span className="text-sm font-medium">Body (Markdown)</span><Button size="sm" variant="ghost" onClick={() => setPreview(!preview)}>{preview ? "Edit" : "Preview"}</Button></div>
        {preview ? <Card className="p-4"><Markdown source={f.body || "_Nothing yet_"} /></Card> : <Textarea id="an-body" aria-label="Body" value={f.body} onChange={(x) => setF({ ...f, body: x.target.value })} className="min-h-56 font-mono text-sm" />}
        {e.body && <p className="text-sm text-danger">{e.body}</p>}
        <ImageField id="an-banner" url={f.banner?.url ?? null} onChange={(b) => setF((current) => current ? { ...current, banner: b } : current)} />
        <Switch id="an-pin" checked={f.pinned} onChange={(v) => setF({ ...f, pinned: v })} label="Pin to top of the Home feed" />
        {pending && <Field label="Review notes to the Org Rep" htmlFor="an-notes"><Textarea id="an-notes" value={f.reviewNotes} onChange={(x) => setF({ ...f, reviewNotes: x.target.value })} /></Field>}
      </div>
    </Sheet>
  );
}

// ---------------- Events ----------------
const toLocal = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
type EvtForm = { id?: string; title: string; description: string; category: string; startsAt: string; endsAt: string; venue: string; campusLocationId: string; organizationId: string; cover: { id: string; url: string } | null; reviewNotes: string; status?: string };

export function EventsPage() {
  const [status, setStatus] = React.useState("pending_approval");
  const [edit, setEdit] = React.useState<EvtForm | null>(null);
  const q = useQuery({ queryKey: ["admin-evt", status], queryFn: () => api<EventDTO[]>(`/admin/events?status=${status}`) });
  const locs = useQuery({ queryKey: ["locs"], queryFn: () => api<CampusLocationDTO[]>("/campus/locations") });
  const orgs = useOrgs();
  const save = useSave((v: { f: EvtForm; status: string }) => {
    const body = { title: v.f.title, description: v.f.description, category: v.f.category, startsAt: new Date(v.f.startsAt).toISOString(), endsAt: new Date(v.f.endsAt).toISOString(),
      venue: v.f.venue || null, campusLocationId: v.f.campusLocationId || null, organizationId: v.f.organizationId || null, coverMediaId: v.f.cover?.id ?? null, status: v.status, reviewNotes: v.f.reviewNotes || null };
    return v.f.id ? api(`/admin/events/${v.f.id}`, { method: "PATCH", body }) : api("/admin/events", { body });
  }, "Saved", () => setEdit(null));
  const quick = useSave(({ id, status }: { id: string; status: string }) => api(`/admin/events/${id}`, { method: "PATCH", body: { status } }), "Updated");
  const now = new Date(Date.now() + 86400_000); now.setHours(9, 0, 0, 0);
  const open = (x?: EventDTO) => setEdit(x ? {
    id: x.id, title: x.title, description: x.description, category: x.category, startsAt: toLocal(x.startsAt), endsAt: toLocal(x.endsAt), venue: x.venue ?? "",
    campusLocationId: x.location?.id ?? "", organizationId: x.organization?.id ?? "", cover: x.coverUrl ? { id: x.coverUrl.split("/").pop()!, url: x.coverUrl } : null, reviewNotes: x.reviewNotes ?? "", status: x.status,
  } : { title: "", description: "", category: "academic", startsAt: toLocal(now.toISOString()), endsAt: toLocal(new Date(now.getTime() + 2 * 3600_000).toISOString()), venue: "", campusLocationId: "", organizationId: "", cover: null, reviewNotes: "" });
  const e = save.errors;
  return (
    <>
      <PageHead title="Events" sub="The university calendar. Published events send a notification and a reminder 24 hours before." action={<Button onClick={() => open()}><Plus size={16} /> New event</Button>} />
      <Segmented className="mb-5 max-w-md" value={status} onChange={setStatus} options={[{ value: "pending_approval", label: "To review" }, { value: "published", label: "Published" }, { value: "archived", label: "Archived" }]} />
      {q.isError ? <QueryUnavailable error={q.error} retry={q.refetch} /> : !q.data ? <Skeleton className="h-32" /> : q.data.length === 0 ? <EmptyState title="Nothing here" /> : (
        <Card className="divide-y divide-border">
          {q.data!.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="w-28 shrink-0 text-sm tabular-nums"><p className="font-semibold">{fmtDate(x.startsAt, { month: "short", day: "numeric" })}</p><p className="text-muted">{fmtDate(x.startsAt, { hour: "numeric", minute: "2-digit" })}</p></div>
              <div className="min-w-0 flex-1"><p className="font-semibold">{x.title}</p><p className="text-xs text-muted">{label(x.category)} · {x.organizer} · {x.location?.name ?? x.venue ?? "No location"}</p></div>
              <Badge tone={statusTone(x.status)}>{statusLabel(x.status)}</Badge>
              <div className="flex gap-1">
                {x.status === "pending_approval" && <Button size="sm" onClick={() => quick.mutate({ id: x.id, status: "published" })}>Publish</Button>}
                {x.status === "published" && <Button size="sm" variant="outline" onClick={() => quick.mutate({ id: x.id, status: "archived" })}>Archive</Button>}
                <Button size="sm" variant="ghost" onClick={() => open(x)} aria-label="Edit"><Pencil size={15} /></Button>
              </div>
            </div>
          ))}
        </Card>
      )}
      {edit && (
        <Sheet side="center" open onClose={() => setEdit(null)} title={edit.id ? "Edit event" : "New event"} footer={
          <div className="flex flex-wrap justify-end gap-2">
            {edit.status === "pending_approval" && <Button variant="outline" disabled={!edit.reviewNotes.trim()} onClick={() => save.mutate({ f: edit, status: "archived" })}>Decline with notes</Button>}
            <Button loading={save.isPending} onClick={() => save.mutate({ f: edit, status: "published" })}>{edit.status === "published" ? "Save" : "Publish & notify"}</Button>
          </div>
        }>
          <div className="flex flex-col gap-4">
            <Field label="Title" htmlFor="ev-title" error={e.title}><Input id="ev-title" value={edit.title} onChange={(x) => setEdit({ ...edit, title: x.target.value })} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Starts" htmlFor="ev-start" error={e.startsAt}><Input id="ev-start" type="datetime-local" value={edit.startsAt} onChange={(x) => setEdit({ ...edit, startsAt: x.target.value })} /></Field>
              <Field label="Ends" htmlFor="ev-end" error={e.endsAt}><Input id="ev-end" type="datetime-local" value={edit.endsAt} onChange={(x) => setEdit({ ...edit, endsAt: x.target.value })} /></Field>
              <Field label="Category" htmlFor="ev-cat"><Select id="ev-cat" value={edit.category} onChange={(x) => setEdit({ ...edit, category: x.target.value })}>{EVENT_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
              <Field label="Organizer" htmlFor="ev-org"><Select id="ev-org" value={edit.organizationId} onChange={(x) => setEdit({ ...edit, organizationId: x.target.value })}><option value="">Central Mindanao University</option>{orgs.data?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
              <Field label="Campus location" htmlFor="ev-loc"><Select id="ev-loc" value={edit.campusLocationId} onChange={(x) => setEdit({ ...edit, campusLocationId: x.target.value })}><option value="">None</option>{locs.data?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
              <Field label="Venue (if not on map)" htmlFor="ev-venue"><Input id="ev-venue" value={edit.venue} onChange={(x) => setEdit({ ...edit, venue: x.target.value })} /></Field>
            </div>
            <Field label="Description" htmlFor="ev-desc" error={e.description}><Textarea id="ev-desc" value={edit.description} onChange={(x) => setEdit({ ...edit, description: x.target.value })} className="min-h-32" /></Field>
            <ImageField id="ev-cover" url={edit.cover?.url ?? null} onChange={(c) => setEdit((current) => current ? { ...current, cover: c } : current)} />
            {edit.status === "pending_approval" && <Field label="Review notes to the Org Rep" htmlFor="ev-notes"><Textarea id="ev-notes" value={edit.reviewNotes} onChange={(x) => setEdit({ ...edit, reviewNotes: x.target.value })} /></Field>}
          </div>
        </Sheet>
      )}
    </>
  );
}

// ---------------- Campus locations & guide ----------------
type LocForm = { id?: string; name: string; code: string; category: string; description: string; offices: string; operatingHours: string; latitude: string; longitude: string; svgX: string; svgY: string; photo: { id: string; url: string } | null };

export function CampusPage() {
  const [tab, setTab] = React.useState<"locations" | "guide">("locations");
  return (
    <>
      <PageHead title="Campus & guide" sub="Map pins, building directory, and the History, Culture and Traditions pages. Cached on devices for offline reading." />
      <Segmented className="mb-5 max-w-sm" value={tab} onChange={setTab} options={[{ value: "locations", label: "Locations" }, { value: "guide", label: "CMU Guide" }]} />
      {tab === "locations" ? <Locations /> : <Guide />}
    </>
  );
}

function Locations() {
  const q = useQuery({ queryKey: ["locs"], queryFn: () => api<CampusLocationDTO[]>("/campus/locations") });
  const [edit, setEdit] = React.useState<LocForm | null>(null);
  const [confirmDel, setConfirmDel] = React.useState<CampusLocationDTO | null>(null);
  const save = useSave((f: LocForm) => {
    const body = { ...f, photoMediaId: f.photo?.id ?? null, offices: f.offices || null, operatingHours: f.operatingHours || null };
    return f.id ? api(`/admin/campus/locations/${f.id}`, { method: "PUT", body }) : api("/admin/campus/locations", { body });
  }, "Location saved", () => setEdit(null));
  const del = useSave((id: string) => api(`/admin/campus/locations/${id}`, { method: "DELETE" }), "Location deleted", () => setConfirmDel(null));
  const open = (l?: CampusLocationDTO) => setEdit(l ? {
    id: l.id, name: l.name, code: l.code, category: l.category, description: l.description, offices: l.offices ?? "", operatingHours: l.operatingHours ?? "",
    latitude: String(l.latitude), longitude: String(l.longitude), svgX: String(l.svgX), svgY: String(l.svgY), photo: l.photoUrl ? { id: l.photoUrl.split("/").pop()!, url: l.photoUrl } : null,
  } : { name: "", code: "", category: "college", description: "", offices: "", operatingHours: "", latitude: "7.8600", longitude: "125.0520", svgX: "500", svgY: "500", photo: null });
  const e = save.errors;
  return (
    <>
      <div className="mb-3 flex justify-end"><Button onClick={() => open()}><Plus size={16} /> Add location</Button></div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="border-b border-border text-xs uppercase tracking-wider text-muted"><tr><th className="p-3">Code</th><th>Name</th><th>Category</th><th>Lat, Lng</th><th className="p-3" /></tr></thead>
          <tbody>
            {q.data?.map((l) => (
              <tr key={l.id} className="border-b border-border last:border-0">
                <td className="p-3 font-mono text-xs font-bold">{l.code}</td><td className="font-semibold">{l.name}</td><td>{label(l.category)}</td>
                <td className="tabular-nums text-muted">{l.latitude.toFixed(4)}, {l.longitude.toFixed(4)}</td>
                <td className="p-3 text-right"><Button size="sm" variant="ghost" onClick={() => open(l)} aria-label={`Edit ${l.name}`}><Pencil size={15} /></Button><Button size="sm" variant="ghost" className="text-danger" onClick={() => setConfirmDel(l)} aria-label={`Delete ${l.name}`}><Trash2 size={15} /></Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {edit && (
        <Sheet side="center" open onClose={() => setEdit(null)} title={edit.id ? "Edit location" : "New location"} footer={<div className="flex justify-end"><Button loading={save.isPending} onClick={() => save.mutate(edit)}>Save</Button></div>}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="lc-name" error={e.name} className="sm:col-span-2"><Input id="lc-name" value={edit.name} onChange={(x) => setEdit({ ...edit, name: x.target.value })} /></Field>
            <Field label="Code" htmlFor="lc-code" error={e.code}><Input id="lc-code" value={edit.code} onChange={(x) => setEdit({ ...edit, code: x.target.value.toUpperCase() })} /></Field>
            <Field label="Category" htmlFor="lc-cat"><Select id="lc-cat" value={edit.category} onChange={(x) => setEdit({ ...edit, category: x.target.value })}>{CAMPUS_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
            <Field label="Latitude" htmlFor="lc-lat" error={e.latitude}><Input id="lc-lat" inputMode="decimal" value={edit.latitude} onChange={(x) => setEdit({ ...edit, latitude: x.target.value })} /></Field>
            <Field label="Longitude" htmlFor="lc-lng" error={e.longitude}><Input id="lc-lng" inputMode="decimal" value={edit.longitude} onChange={(x) => setEdit({ ...edit, longitude: x.target.value })} /></Field>
            <Field label="Offline map X (0–1000)" htmlFor="lc-x" error={e.svgX}><Input id="lc-x" inputMode="numeric" value={edit.svgX} onChange={(x) => setEdit({ ...edit, svgX: x.target.value })} /></Field>
            <Field label="Offline map Y (0–1000)" htmlFor="lc-y" error={e.svgY}><Input id="lc-y" inputMode="numeric" value={edit.svgY} onChange={(x) => setEdit({ ...edit, svgY: x.target.value })} /></Field>
            <Field label="Operating hours" htmlFor="lc-hours" className="sm:col-span-2"><Input id="lc-hours" value={edit.operatingHours} onChange={(x) => setEdit({ ...edit, operatingHours: x.target.value })} /></Field>
            <Field label="Description" htmlFor="lc-desc" className="sm:col-span-2"><Textarea id="lc-desc" value={edit.description} onChange={(x) => setEdit({ ...edit, description: x.target.value })} /></Field>
            <Field label="Offices inside (one per line)" htmlFor="lc-off" className="sm:col-span-2"><Textarea id="lc-off" value={edit.offices} onChange={(x) => setEdit({ ...edit, offices: x.target.value })} /></Field>
            <div className="sm:col-span-2"><ImageField id="lc-photo" url={edit.photo?.url ?? null} onChange={(p) => setEdit({ ...edit, photo: p })} /></div>
          </div>
        </Sheet>
      )}
      <Sheet side="center" open={!!confirmDel} onClose={() => setConfirmDel(null)} title={`Delete ${confirmDel?.name ?? ""}?`} footer={
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setConfirmDel(null)}>Cancel</Button><Button variant="danger" loading={del.isPending} onClick={() => del.mutate(confirmDel!.id)}>Delete</Button></div>
      }><p className="text-sm text-muted">Events linked to this location keep their details but lose the map link.</p></Sheet>
    </>
  );
}

function Guide() {
  const q = useQuery({ queryKey: ["info"], queryFn: () => api<UniversityInfoDTO[]>("/campus/info") });
  const [edit, setEdit] = React.useState<(Omit<UniversityInfoDTO, "id" | "sortOrder"> & { id?: string; sortOrder: string }) | null>(null);
  const save = useSave((f: NonNullable<typeof edit>) => {
    const body = { ...f, sortOrder: Number(f.sortOrder) || 0 };
    return f.id ? api(`/admin/campus/info/${f.id}`, { method: "PUT", body }) : api("/admin/campus/info", { body });
  }, "Page saved", () => setEdit(null));
  const del = useSave((id: string) => api(`/admin/campus/info/${id}`, { method: "DELETE" }), "Page deleted", () => setEdit(null));
  return (
    <>
      <div className="mb-3 flex justify-end"><Button onClick={() => setEdit({ slug: "", title: "", section: "history", content: "", sortOrder: "0" })}><Plus size={16} /> Add page</Button></div>
      <div className="grid gap-4 md:grid-cols-2">
        {INFO_SECTIONS.map((s) => (
          <Card key={s} className="p-4">
            <h2 className="mb-2 font-bold">{label(s)}</h2>
            {(q.data ?? []).filter((i) => i.section === s).map((i) => (
              <button key={i.id} onClick={() => setEdit({ ...i, sortOrder: String(i.sortOrder) })} className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-sm hover:bg-surface-2">
                {i.title} <Pencil size={14} className="text-muted" />
              </button>
            ))}
            {!(q.data ?? []).some((i) => i.section === s) && <p className="text-sm text-muted">No pages.</p>}
          </Card>
        ))}
      </div>
      {edit && (
        <Sheet side="center" open onClose={() => setEdit(null)} title={edit.id ? "Edit page" : "New page"} footer={
          <div className="flex justify-between gap-2">{edit.id ? <Button variant="ghost" className="text-danger" onClick={() => del.mutate(edit.id!)}>Delete</Button> : <span />}<Button loading={save.isPending} onClick={() => save.mutate(edit)}>Save</Button></div>
        }>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title" htmlFor="gi-title" className="sm:col-span-2"><Input id="gi-title" value={edit.title} onChange={(x) => setEdit({ ...edit, title: x.target.value, slug: edit.id ? edit.slug : x.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") })} /></Field>
            <Field label="Slug" htmlFor="gi-slug" error={save.errors.slug}><Input id="gi-slug" value={edit.slug} onChange={(x) => setEdit({ ...edit, slug: x.target.value })} /></Field>
            <Field label="Section" htmlFor="gi-sec"><Select id="gi-sec" value={edit.section} onChange={(x) => setEdit({ ...edit, section: x.target.value as typeof edit.section })}>{INFO_SECTIONS.map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select></Field>
            <Field label="Order" htmlFor="gi-order"><Input id="gi-order" inputMode="numeric" value={edit.sortOrder} onChange={(x) => setEdit({ ...edit, sortOrder: x.target.value })} /></Field>
            <Field label="Content (Markdown)" htmlFor="gi-content" className="sm:col-span-2"><Textarea id="gi-content" value={edit.content} onChange={(x) => setEdit({ ...edit, content: x.target.value })} className="min-h-56 font-mono text-sm" /></Field>
          </div>
        </Sheet>
      )}
    </>
  );
}

// ---------------- Organizations ----------------
export function OrganizationsPage() {
  const q = useOrgs();
  const [edit, setEdit] = React.useState<{ id?: string; name: string; acronym: string; description: string; status: "active" | "inactive"; logo: { id: string; url: string } | null } | null>(null);
  const [members, setMembers] = React.useState<OrganizationDTO | null>(null);
  const mem = useQuery({ queryKey: ["members", members?.id], queryFn: () => api<{ id: string; display_name: string; email: string; position: string | null; is_rep: boolean }[]>(`/admin/organizations/${members!.id}/members`), enabled: !!members });
  const save = useSave((f: NonNullable<typeof edit>) => {
    const body = { name: f.name, acronym: f.acronym || null, description: f.description, status: f.status, logoMediaId: f.logo?.id ?? null };
    return f.id ? api(`/admin/organizations/${f.id}`, { method: "PUT", body }) : api("/admin/organizations", { body });
  }, "Organization saved", () => setEdit(null));
  return (
    <>
      <PageHead title="Organizations" sub="Colleges, councils and student organizations that can have representatives." action={<Button onClick={() => setEdit({ name: "", acronym: "", description: "", status: "active", logo: null })}><Plus size={16} /> New organization</Button>} />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {q.data?.map((o) => (
          <Card key={o.id} className={cn("flex flex-col p-4", o.status === "inactive" && "opacity-60")}>
            <div className="flex items-center gap-3">
              {o.logoUrl ? <img src={o.logoUrl} alt="" className="h-10 w-10 rounded-lg object-cover" /> : <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-soft text-xs font-extrabold text-brand">{o.acronym?.slice(0, 4) ?? o.name[0]}</span>}
              <div className="min-w-0"><p className="truncate font-semibold">{o.name}</p><p className="text-xs text-muted">{o.memberCount} members · {label(o.status)}</p></div>
            </div>
            <p className="mt-2 line-clamp-2 text-sm text-muted">{o.description}</p>
            <div className="mt-3 flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setEdit({ id: o.id, name: o.name, acronym: o.acronym ?? "", description: o.description, status: o.status as "active" | "inactive", logo: o.logoUrl ? { id: o.logoUrl.split("/").pop()!, url: o.logoUrl } : null })}>Edit</Button>
              <Button size="sm" variant="ghost" onClick={() => setMembers(o)}>Members</Button>
            </div>
          </Card>
        ))}
      </div>
      {edit && (
        <Sheet side="center" open onClose={() => setEdit(null)} title={edit.id ? "Edit organization" : "New organization"} footer={<div className="flex justify-end"><Button loading={save.isPending} onClick={() => save.mutate(edit)}>Save</Button></div>}>
          <div className="flex flex-col gap-4">
            <Field label="Name" htmlFor="og-name" error={save.errors.name}><Input id="og-name" value={edit.name} onChange={(x) => setEdit({ ...edit, name: x.target.value })} /></Field>
            <Field label="Acronym" htmlFor="og-acr"><Input id="og-acr" value={edit.acronym} onChange={(x) => setEdit({ ...edit, acronym: x.target.value })} /></Field>
            <Field label="Description" htmlFor="og-desc"><Textarea id="og-desc" value={edit.description} onChange={(x) => setEdit({ ...edit, description: x.target.value })} /></Field>
            <Field label="Status" htmlFor="og-status"><Select id="og-status" value={edit.status} onChange={(x) => setEdit({ ...edit, status: x.target.value as "active" | "inactive" })}><option value="active">Active</option><option value="inactive">Inactive</option></Select></Field>
            <ImageField id="og-logo" url={edit.logo?.url ?? null} onChange={(l) => setEdit({ ...edit, logo: l })} />
          </div>
        </Sheet>
      )}
      <Sheet side="center" open={!!members} onClose={() => setMembers(null)} title={`${members?.name ?? ""} members`}>
        {mem.isError ? <QueryUnavailable error={mem.error} retry={mem.refetch} /> : !mem.data ? <Skeleton className="h-20" /> : mem.data.length === 0 ? <p className="text-sm text-muted">No members yet. Representatives are added when you approve their verification request.</p> : (
          <ul className="divide-y divide-border">
            {mem.data!.map((m) => <li key={m.id} className="flex items-center justify-between py-2.5 text-sm"><span><span className="font-semibold">{m.display_name}</span> <span className="text-muted">{m.email}</span></span>{m.is_rep ? <Badge tone="gold">Rep{m.position ? ` · ${m.position}` : ""}</Badge> : <span className="text-muted">{m.position ?? "Member"}</span>}</li>)}
          </ul>
        )}
      </Sheet>
    </>
  );
}
