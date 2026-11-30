import * as React from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Search, Clock, MapPin, Layers, Satellite, BookOpen, ChevronRight, Navigation } from "lucide-react";
import { Badge, Button, buttonVariants, Card, Chip, EmptyState, Input, Markdown, Segmented, Sheet, cn } from "@scholarity/ui";
import { CAMPUS_CATEGORIES, INFO_SECTIONS, label, type CampusLocationDTO, type EventDTO, type UniversityInfoDTO } from "@scholarity/shared";
import { publicApi } from "../lib/api";
import { mediaSrc } from "../lib/environment";
import { TabScreen, DetailScreen, SectionTitle, useOnline } from "../components/Shell";
import { LiveMap, SchematicMap, Legend, CATEGORY_COLOR } from "../components/CampusMap";
import { ErrorState, ListSkeleton, EventCard } from "../components/cards";

const useLocations = () => useQuery({ queryKey: ["campus", "locations"], queryFn: () => publicApi<CampusLocationDTO[]>("/campus/locations"), staleTime: 3600_000 });
const useInfo = () => useQuery({ queryKey: ["campus", "info"], queryFn: () => publicApi<UniversityInfoDTO[]>("/campus/info"), staleTime: 3600_000 });

export function Campus() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as "map" | "directory" | "guide") || "map";
  const setTab = (t: string) => setParams({ tab: t }, { replace: true });
  return (
    <TabScreen title="Campus">
      <div className="px-4 pt-3">
        <Segmented value={tab} onChange={setTab} options={[{ value: "map", label: "Map" }, { value: "directory", label: "Directory" }, { value: "guide", label: "CMU Guide" }]} />
      </div>
      {tab === "map" ? <MapTab /> : tab === "directory" ? <DirectoryTab /> : <GuideTab />}
    </TabScreen>
  );
}

function MapTab() {
  const q = useLocations();
  const online = useOnline();
  const [failed, setFailed] = React.useState(false);
  const [mode, setMode] = React.useState<"live" | "schematic">("live");
  const [sel, setSel] = React.useState<CampusLocationDTO | null>(null);
  const useSchematic = mode === "schematic" || !online || failed;
  if (q.isLoading && !q.data) return <ListSkeleton n={1} h="h-[60vh]" />;
  if (!q.data) return <ErrorState error={q.error} retry={q.refetch} />;
  return (
    <div className="px-4 pt-3">
      <div className="relative h-[62vh] overflow-hidden rounded-2xl border border-border">
        {useSchematic
          ? <SchematicMap locations={q.data} selectedId={sel?.id} onSelect={setSel} />
          : <LiveMap locations={q.data} selectedId={sel?.id} onSelect={setSel} onFail={() => setFailed(true)} />}
        <div className="absolute left-2 top-2 flex gap-1.5">
          <Button size="sm" variant={useSchematic ? "outline" : "primary"} disabled={!online || failed} onClick={() => setMode("live")}><Satellite size={14} /> Live</Button>
          <Button size="sm" variant={useSchematic ? "primary" : "outline"} onClick={() => setMode("schematic")}><Layers size={14} /> Schematic</Button>
        </div>
        {(!online || failed) && <Badge tone="warn" className="absolute bottom-2 left-2">Offline map</Badge>}
      </div>
      <Legend className="mt-3" />
      <Sheet open={!!sel} onClose={() => setSel(null)} title={sel?.name ?? ""} footer={
        sel && <Link to={`/campus/${sel.id}`} className={buttonVariants({ className: "w-full" })}>View details</Link>
      }>
        {sel && <LocationSummary l={sel} />}
      </Sheet>
    </div>
  );
}

function LocationSummary({ l }: { l: CampusLocationDTO }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: CATEGORY_COLOR[l.category] }} /><span className="font-semibold">{label(l.category)}</span><span className="text-muted">· {l.code}</span></div>
      <p className="text-muted">{l.description}</p>
      {l.operatingHours && <p className="flex items-center gap-1.5"><Clock size={15} className="text-brand" /> {l.operatingHours}</p>}
    </div>
  );
}

function DirectoryTab() {
  const q = useLocations();
  const [search, setSearch] = React.useState("");
  const [cat, setCat] = React.useState("");
  const items = (q.data ?? []).filter((l) => (!cat || l.category === cat) &&
    (!search || `${l.name} ${l.code} ${l.offices ?? ""} ${l.description}`.toLowerCase().includes(search.toLowerCase())));
  return (
    <>
      <div className="px-4 pt-3">
        <div className="relative">
          <Search size={18} className="absolute left-3 top-3.5 text-muted" />
          <Input id="dir-search" aria-label="Search buildings and offices" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Building, office, or code" className="pl-10" />
        </div>
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-3">
        <Chip active={!cat} onClick={() => setCat("")}>All</Chip>
        {CAMPUS_CATEGORIES.map((c) => <Chip key={c} active={cat === c} onClick={() => setCat(c)}>{label(c)}</Chip>)}
      </div>
      {q.isLoading && !q.data ? <ListSkeleton n={5} h="h-16" /> : !q.data ? <ErrorState error={q.error} retry={q.refetch} /> : items.length === 0 ? <EmptyState title="No matches" body="Try a different search." /> : (
        <Card className="mx-4 divide-y divide-border">
          {items.map((l) => (
            <Link key={l.id} to={`/campus/${l.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-surface-2">
              <span className={cn("flex h-10 w-11 shrink-0 items-center justify-center rounded-xl px-1 text-[11px] font-extrabold tracking-tight", l.category === "administrative" ? "text-gold-fg" : "text-white")} style={{ background: CATEGORY_COLOR[l.category] }}>{l.code.slice(0, 4)}</span>
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{l.name}</p><p className="truncate text-sm text-muted">{l.operatingHours ?? label(l.category)}</p></div>
              <ChevronRight size={18} className="text-muted" />
            </Link>
          ))}
        </Card>
      )}
    </>
  );
}

function GuideTab() {
  const q = useInfo();
  if (q.isLoading && !q.data) return <ListSkeleton />;
  if (!q.data) return <ErrorState error={q.error} retry={q.refetch} />;
  return (
    <>
      {INFO_SECTIONS.map((s) => {
        const items = q.data.filter((i) => i.section === s);
        if (!items.length) return null;
        return (
          <section key={s}>
            <SectionTitle>{label(s)}</SectionTitle>
            <div className="flex flex-col gap-3 px-4">
              {items.map((i) => (
                <Link key={i.id} to={`/campus/info/${i.slug}`}>
                  <Card className="flex items-center gap-3 p-4 active:bg-surface-2">
                    <BookOpen size={20} className="shrink-0 text-gold" />
                    <p className="min-w-0 flex-1 font-semibold">{i.title}</p>
                    <ChevronRight size={18} className="text-muted" />
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
      <p className="px-4 pt-6 text-xs text-muted">Previously opened guide pages can be read offline when browser storage is available.</p>
    </>
  );
}

export function InfoDetail() {
  const { slug } = useParams();
  const q = useInfo();
  const i = q.data?.find((x) => x.slug === slug);
  return (
    <DetailScreen title={i ? label(i.section) : "CMU Guide"}>
      {!i ? (q.isLoading ? <ListSkeleton n={1} h="h-64" /> : !q.data ? <ErrorState error={q.error} retry={q.refetch} /> : <EmptyState title="Page not found" />) : (
        <article className="px-4 pt-5">
          <h1 className="text-[26px] font-extrabold leading-tight">{i.title}</h1>
          <Markdown source={i.content} className="select-text-content mt-4 text-[15.5px]" />
        </article>
      )}
    </DetailScreen>
  );
}

export function LocationDetail() {
  const { id } = useParams();
  const list = useLocations();
  const q = useQuery({ queryKey: ["campus", "location", id], queryFn: () => publicApi<CampusLocationDTO & { upcomingEvents: EventDTO[] }>(`/campus/locations/${id}`) });
  const l: (CampusLocationDTO & { upcomingEvents?: EventDTO[] }) | undefined = q.data ?? list.data?.find((x) => x.id === id);
  return (
    <DetailScreen title={l?.code ?? "Location"}>
      {!l ? (q.isLoading ? <ListSkeleton n={1} h="h-64" /> : <ErrorState error={q.error} retry={q.refetch} />) : (
        <>
          {l.photoUrl ? <img src={mediaSrc(l.photoUrl)} alt="" className="aspect-[16/9] w-full max-w-full object-cover" /> : (
            <div className="h-48 overflow-hidden border-b border-border"><SchematicMap locations={[l]} selectedId={l.id} onSelect={() => {}} /></div>
          )}
          <div className="px-4 pt-5">
            <Badge tone="brand">{label(l.category)}</Badge>
            <h1 className="mt-2 text-[26px] font-extrabold leading-tight">{l.name}</h1>
            <p className="mt-3 text-[15.5px] leading-relaxed">{l.description}</p>
            <Card className="mt-5 divide-y divide-border">
              {l.operatingHours && <div className="flex gap-3 p-4"><Clock size={18} className="mt-0.5 text-brand" /><div><p className="font-semibold">Hours</p><p className="text-sm text-muted">{l.operatingHours}</p></div></div>}
              {l.offices && <div className="flex gap-3 p-4"><MapPin size={18} className="mt-0.5 text-brand" /><div><p className="font-semibold">Offices inside</p><ul className="text-sm text-muted">{l.offices.split("\n").map((o) => <li key={o}>{o}</li>)}</ul></div></div>}
            </Card>
            <a href={`https://www.openstreetmap.org/?mlat=${l.latitude}&mlon=${l.longitude}#map=18/${l.latitude}/${l.longitude}`} target="_blank" rel="noreferrer">
              <Button variant="outline" className="mt-4 w-full"><Navigation size={16} /> Open in maps</Button>
            </a>
          </div>
          {l.upcomingEvents && l.upcomingEvents.length > 0 && (
            <>
              <SectionTitle>Happening here</SectionTitle>
              <div className="flex flex-col gap-3 px-4">{l.upcomingEvents.map((e) => <EventCard key={e.id} e={e} wide />)}</div>
            </>
          )}
        </>
      )}
    </DetailScreen>
  );
}
