import * as React from "react";
import { Link, useParams } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, MapPin, Clock, Building2, CalendarPlus, Search, Users } from "lucide-react";
import { Avatar, Badge, Button, Card, Chip, EmptyState, Input, Markdown, Segmented, Select, cn, fmtDate, fmtTime, timeAgo } from "@scholarity/ui";
import { ANNOUNCEMENT_CATEGORIES, EVENT_CATEGORIES, label, type AnnouncementDTO, type DashboardDTO, type EventDTO, type OrganizationDTO, type Paged } from "@scholarity/shared";
import { api, publicApi } from "../lib/api";
import { useAuth } from "../lib/auth";
import { mediaSrc } from "../lib/environment";
import { TabScreen, DetailScreen, SectionTitle } from "../components/Shell";
import { AnnouncementCard, EventCard, DebateCard, PostCard, ErrorState, ListSkeleton, OfficialBadge, DateBlock } from "../components/cards";

// ---------------- Home ----------------
export function Home() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: () => api<DashboardDTO>("/dashboard") });
  const hour = Number(new Date().toLocaleString("en-PH", { hour: "numeric", hour12: false, timeZone: "Asia/Manila" }));
  const greet = hour < 12 ? "Maayong buntag" : hour < 18 ? "Maayong hapon" : "Maayong gabii";
  const d = q.data;
  return (
    <TabScreen>

      <section className="flex items-center gap-3.5 px-4 pt-5">
        <Link to="/profile" aria-label="View profile" className="shrink-0 rounded-full ring-2 ring-border transition hover:ring-brand">
          <Avatar name={user?.displayName ?? "CMUan"} src={mediaSrc(user?.avatarUrl)} size={48} />
        </Link>
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted">{greet},</p>
          <h1 className="truncate text-[26px] font-extrabold leading-tight">{user?.displayName.split(" ")[0] ?? "CMUan"}</h1>
        </div>
      </section>
      {q.isLoading && !d ? <ListSkeleton n={4} /> : q.error && !d ? <ErrorState error={q.error} retry={q.refetch} /> : d && (
        <div className="lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-x-3">
          <section className="min-w-0">
          <SectionTitle to="/announcements">Announcements</SectionTitle>
          <div className="flex flex-col gap-3 px-4">
            {d.announcements.length ? d.announcements.slice(0, 3).map((a) => <AnnouncementCard key={a.id} a={a} />) : <p className="text-sm text-muted">No announcements yet.</p>}
          </div>

          </section>
          <section className="min-w-0">
          <SectionTitle to="/calendar" linkLabel="Calendar">This week</SectionTitle>
          {d.events.length ? (
            <div className="no-scrollbar flex snap-x gap-3 overflow-x-auto px-4 pb-1">{d.events.map((e) => <div key={e.id} className="snap-start"><EventCard e={e} /></div>)}</div>
          ) : <p className="px-4 text-sm text-muted">Nothing scheduled in the next 7 days.</p>}

          </section>
          <section className="min-w-0 lg:col-start-2 lg:row-start-2">
          <SectionTitle to="/studebate">Featured Studebates</SectionTitle>
          {d.debates.length ? (
            <div className="no-scrollbar flex snap-x gap-3 overflow-x-auto px-4 pb-1">{d.debates.map((x) => <div key={x.id} className="snap-start"><DebateCard d={x} /></div>)}</div>
          ) : <p className="px-4 text-sm text-muted">No open debates.</p>}

          </section>
          <section className="min-w-0 lg:col-start-1 lg:row-start-2">
          <SectionTitle to="/community">From the community</SectionTitle>
          <div className="flex flex-col gap-3 px-4">
            {d.posts.length ? d.posts.map((p) => <PostCard key={p.id} p={p} />) : <p className="text-sm text-muted">Be the first to post.</p>}
          </div>
          </section>
        </div>
      )}
    </TabScreen>
  );
}

// ---------------- Announcements ----------------
export function Announcements() {
  const [cat, setCat] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [qText, setQText] = React.useState("");
  React.useEffect(() => { const t = setTimeout(() => setQText(search), 300); return () => clearTimeout(t); }, [search]);
  const q = useInfiniteQuery({
    queryKey: ["announcements", cat, qText],
    queryFn: ({ pageParam }) => publicApi<Paged<AnnouncementDTO>>(`/announcements?${new URLSearchParams({ category: cat, q: qText, cursor: pageParam ?? "" })}`),
    initialPageParam: null as string | null,
    getNextPageParam: (p) => p.nextCursor,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <DetailScreen title="Announcements">
      <div className="px-4 pt-4">
        <div className="relative">
          <Search size={18} className="absolute left-3 top-3.5 text-muted" />
          <Input id="ann-search" aria-label="Search announcements" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search announcements" className="pl-10" />
        </div>
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-3">
        <Chip active={!cat} onClick={() => setCat("")}>All</Chip>
        {ANNOUNCEMENT_CATEGORIES.map((c) => <Chip key={c} active={cat === c} onClick={() => setCat(c)}>{label(c)}</Chip>)}
      </div>
      {q.isLoading ? <ListSkeleton /> : q.error && !items.length ? <ErrorState error={q.error} retry={q.refetch} /> : items.length === 0 ? (
        <EmptyState title="No announcements found" body="Try another category or search term." />
      ) : (
        <div className="flex flex-col gap-3 px-4">
          {items.map((a) => <AnnouncementCard key={a.id} a={a} />)}
          {q.hasNextPage && <Button variant="outline" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>Load more</Button>}
        </div>
      )}
    </DetailScreen>
  );
}

export function AnnouncementDetail() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ["announcement", id], queryFn: () => publicApi<AnnouncementDTO>(`/announcements/${id}`) });
  const a = q.data;
  return (
    <DetailScreen title="Announcement">
      {q.isLoading ? <ListSkeleton n={1} h="h-64" /> : !a ? <ErrorState error={q.error} retry={q.refetch} /> : (
        <article className="px-4 pt-4">
          {a.bannerUrl && <img src={mediaSrc(a.bannerUrl)} alt="" className="mb-4 aspect-[2/1] w-full max-w-full rounded-2xl object-cover" />}
          <div className="flex flex-wrap gap-1.5"><OfficialBadge official={a.isOfficial} /><Badge tone={a.category === "emergency" ? "danger" : "brand"}>{label(a.category)}</Badge></div>
          <h1 className="mt-3 text-[26px] font-extrabold leading-tight">{a.title}</h1>
          <div className="mt-3 flex items-center gap-2 border-b border-border pb-4 text-sm text-muted">
            <Building2 size={16} className="text-brand" />
            <span className="font-medium text-fg">{a.publishingAuthority}</span>
            <span>· {a.publishedAt && fmtDate(a.publishedAt, { dateStyle: "long", timeStyle: "short" })}</span>
          </div>
          <Markdown source={a.body} className="select-text-content mt-4 text-[15.5px]" />
        </article>
      )}
    </DetailScreen>
  );
}

// ---------------- Calendar ----------------
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" }); // YYYY-MM-DD

export function Calendar() {
  const [month, setMonth] = React.useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [selected, setSelected] = React.useState<string | null>(null);
  const [cat, setCat] = React.useState("");
  const [org, setOrg] = React.useState("");
  const [view, setView] = React.useState<"month" | "list">("month");
  const from = new Date(month.getFullYear(), month.getMonth(), 1);
  const to = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const orgs = useQuery({ queryKey: ["orgs"], queryFn: () => publicApi<OrganizationDTO[]>("/organizations") });
  const q = useQuery({
    queryKey: ["events", view, from.toISOString(), cat, org],
    queryFn: () => publicApi<EventDTO[]>(`/events?${new URLSearchParams({ from: view === "list" ? new Date().toISOString() : from.toISOString(), ...(view === "month" ? { to: to.toISOString() } : {}), category: cat, organizationId: org })}`),
  });
  const events = q.data ?? [];
  const byDay = React.useMemo(() => {
    const m = new Map<string, EventDTO[]>();
    for (const e of events) {
      // Multi-day events appear on every day they span.
      for (let d = new Date(e.startsAt); d <= new Date(e.endsAt); d = new Date(d.getTime() + 86400_000)) {
        const k = dayKey(d);
        m.set(k, [...(m.get(k) ?? []), e]);
      }
    }
    return m;
  }, [events]);
  const startPad = from.getDay();
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const today = dayKey(new Date());
  const shown = view === "list" ? events : selected ? byDay.get(selected) ?? [] : events;

  return (
    <DetailScreen title="Calendar">
      <div className="px-4 pt-4">
        <Segmented value={view} onChange={(v) => { setView(v); setSelected(null); }} options={[{ value: "month", label: "Month" }, { value: "list", label: "Upcoming" }]} />
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-3">
        <Chip active={!cat} onClick={() => setCat("")}>All</Chip>
        {EVENT_CATEGORIES.map((c) => <Chip key={c} active={cat === c} onClick={() => setCat(c)}>{label(c)}</Chip>)}
      </div>
      <div className="px-4 pt-3">
        <Select id="cal-org" aria-label="Filter by organization" value={org} onChange={(e) => setOrg(e.target.value)}>
          <option value="">All colleges & organizations</option>
          {orgs.data?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>
      </div>

      {view === "month" && (
        <Card className="mx-4 mt-4 p-3">
          <div className="mb-2 flex items-center justify-between">
            <button aria-label="Previous month" className="rounded-full p-2 hover:bg-surface-2" onClick={() => { setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1)); setSelected(null); }}><ChevronLeft size={20} /></button>
            <h2 className="font-display text-lg font-bold">{month.toLocaleDateString("en-PH", { month: "long", year: "numeric" })}</h2>
            <button aria-label="Next month" className="rounded-full p-2 hover:bg-surface-2" onClick={() => { setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1)); setSelected(null); }}><ChevronRight size={20} /></button>
          </div>
          <div className="grid grid-cols-7 text-center text-[11px] font-semibold uppercase tracking-wider text-muted">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <span key={d} className="py-1">{d}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-0.5">
            {Array.from({ length: startPad }, (_, i) => <span key={`p${i}`} />)}
            {Array.from({ length: days }, (_, i) => {
              const k = dayKey(new Date(month.getFullYear(), month.getMonth(), i + 1, 12));
              const n = byDay.get(k)?.length ?? 0;
              return (
                <button key={k} onClick={() => setSelected(selected === k ? null : k)} aria-label={`${k}, ${n} events`} aria-pressed={selected === k}
                  className={cn("flex aspect-square flex-col items-center justify-center rounded-xl text-sm tabular-nums transition",
                    selected === k ? "bg-brand text-brand-fg" : k === today ? "bg-gold-soft font-bold" : "hover:bg-surface-2")}>
                  {i + 1}
                  <span className="mt-0.5 flex h-1.5 gap-0.5">{Array.from({ length: Math.min(n, 3) }, (_, j) => <span key={j} className={cn("h-1.5 w-1.5 rounded-full", selected === k ? "bg-brand-fg" : "bg-gold")} />)}</span>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      <SectionTitle>{view === "list" ? "Upcoming events" : selected ? fmtDate(selected + "T12:00:00+08:00", { dateStyle: "full" }) : "This month"}</SectionTitle>
      {q.isLoading ? <ListSkeleton /> : q.error && !events.length ? <ErrorState error={q.error} retry={q.refetch} /> : shown.length === 0 ? (
        <EmptyState icon={<CalendarPlus size={28} />} title="No events" body={selected ? "Nothing scheduled on this day." : "Nothing matches these filters."} />
      ) : (
        <div className="flex flex-col gap-3 px-4">{shown.map((e) => <EventCard key={e.id + (selected ?? "")} e={e} wide />)}</div>
      )}
    </DetailScreen>
  );
}

export function EventDetail() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ["event", id], queryFn: () => publicApi<EventDTO>(`/events/${id}`) });
  const e = q.data;
  return (
    <DetailScreen title="Event">
      {q.isLoading ? <ListSkeleton n={1} h="h-64" /> : !e ? <ErrorState error={q.error} retry={q.refetch} /> : (
        <article className="px-4 pt-4">
          {e.coverUrl && <img src={mediaSrc(e.coverUrl)} alt="" className="mb-4 aspect-[2/1] w-full max-w-full rounded-2xl object-cover" />}
          <div className="flex gap-4">
            <DateBlock iso={e.startsAt} className="h-16 w-16" />
            <div className="min-w-0">
              <Badge tone="brand">{label(e.category)}</Badge>
              <h1 className="mt-1.5 text-[24px] font-extrabold leading-tight">{e.title}</h1>
            </div>
          </div>
          <Card className="mt-5 divide-y divide-border">
            <Row icon={<Clock size={18} />} title={fmtDate(e.startsAt, { weekday: "long", month: "long", day: "numeric" })} sub={`${fmtTime(e.startsAt)} – ${new Date(e.endsAt).toDateString() !== new Date(e.startsAt).toDateString() ? fmtDate(e.endsAt, { month: "short", day: "numeric" }) + " " : ""}${fmtTime(e.endsAt)}`} />
            {(e.location || e.venue) && (
              e.location
                ? <Link to={`/campus/${e.location.id}`} className="block"><Row icon={<MapPin size={18} />} title={e.location.name} sub="View on campus map →" /></Link>
                : <Row icon={<MapPin size={18} />} title={e.venue!} />
            )}
            <Row icon={<Users size={18} />} title={e.organizer} sub="Organizer" />
          </Card>
          <p className="select-text-content mt-5 whitespace-pre-wrap text-[15.5px] leading-relaxed">{e.description}</p>
        </article>
      )}
    </DetailScreen>
  );
}

function Row({ icon, title, sub }: { icon: React.ReactNode; title: string; sub?: string }) {
  return (
    <div className="flex items-start gap-3 p-4">
      <span className="mt-0.5 text-brand">{icon}</span>
      <div className="min-w-0"><p className="font-semibold">{title}</p>{sub && <p className="text-sm text-muted">{sub}</p>}</div>
    </div>
  );
}

// ---------------- Organizations ----------------
export function Organizations() {
  const q = useQuery({ queryKey: ["orgs"], queryFn: () => publicApi<OrganizationDTO[]>("/organizations") });
  return (
    <DetailScreen title="Organizations">
      {q.isLoading ? <ListSkeleton /> : !q.data ? <ErrorState error={q.error} retry={q.refetch} /> : (
        <div className="flex flex-col gap-3 px-4 pt-4">
          {q.data!.map((o) => (
            <Link key={o.id} to={`/organizations/${o.id}`}>
              <Card className="flex items-center gap-3 p-4 active:bg-surface-2">
                {o.logoUrl ? <img src={mediaSrc(o.logoUrl)} alt="" className="h-12 w-12 rounded-xl object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-soft font-display text-sm font-extrabold text-brand">{o.acronym?.slice(0, 4) ?? o.name[0]}</span>}
                <div className="min-w-0"><p className="font-semibold">{o.name}</p><p className="line-clamp-1 text-sm text-muted">{o.description}</p></div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </DetailScreen>
  );
}

export function OrganizationDetail() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ["org", id], queryFn: () => publicApi<OrganizationDTO & { announcements: AnnouncementDTO[]; events: EventDTO[] }>(`/organizations/${id}`) });
  const o = q.data;
  return (
    <DetailScreen title={o?.acronym ?? "Organization"}>
      {!o ? (q.isLoading ? <ListSkeleton /> : <ErrorState error={q.error} retry={q.refetch} />) : (
        <>
          <div className="px-4 pt-5">
            <h1 className="text-2xl font-extrabold">{o.name}</h1>
            <p className="mt-1 text-sm text-muted">{o.memberCount} members on Scholarity</p>
            <p className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed">{o.description}</p>
          </div>
          <SectionTitle>Upcoming events</SectionTitle>
          <div className="flex flex-col gap-3 px-4">{o.events.length ? o.events.map((e) => <EventCard key={e.id} e={e} wide />) : <p className="text-sm text-muted">None scheduled.</p>}</div>
          <SectionTitle>Announcements</SectionTitle>
          <div className="flex flex-col gap-3 px-4">{o.announcements.length ? o.announcements.map((a) => <AnnouncementCard key={a.id} a={a} />) : <p className="text-sm text-muted">None yet.</p>}</div>
        </>
      )}
    </DetailScreen>
  );
}


