import * as React from "react";
import type { CampusLocationDTO, CampusCategory } from "@scholarity/shared";
import { cn } from "@scholarity/ui";

export const CATEGORY_COLOR: Record<CampusCategory, string> = {
  college: "var(--brand)",
  administrative: "var(--gold)",
  library: "#6b5bd2",
  dormitory: "#2f80c3",
  health: "var(--danger)",
  sports: "#d9822b",
  landmark: "var(--neutral)",
  dining: "#a15c9a",
};

const CMU_CENTER: [number, number] = [125.0525, 7.8605];

/** MapLibre + OpenStreetMap raster tiles. Calls onFail if tiles can't load so the caller can show the offline SVG. */
export function LiveMap({ locations, selectedId, onSelect, onFail }: { locations: CampusLocationDTO[]; selectedId?: string | null; onSelect: (l: CampusLocationDTO) => void; onFail: () => void }) {
  const el = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<any>(null);
  const markers = React.useRef(new Map<string, { m: any; node: HTMLButtonElement }>());

  React.useEffect(() => {
    let disposed = false;
    let tileErrors = 0;
    (async () => {
      const maplibregl = await import("maplibre-gl");
      if (disposed || !el.current) return;
      const map = new maplibregl.Map({
        container: el.current,
        center: CMU_CENTER,
        zoom: 14.8,
        maxBounds: [[124.98, 7.80], [125.12, 7.92]],
        attributionControl: { compact: true },
        style: {
          version: 8,
          sources: { osm: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 19, attribution: "© OpenStreetMap contributors" } },
          layers: [{ id: "osm", type: "raster", source: "osm" }],
        },
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      map.on("error", () => { if (++tileErrors > 6) onFail(); });
      mapRef.current = map;
      for (const l of locations) {
        const node = document.createElement("button");
        node.type = "button";
        node.setAttribute("aria-label", l.name);
        node.className = "sch-pin";
        node.style.cssText = `width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${CATEGORY_COLOR[l.category]};border:3px solid white;box-shadow:0 2px 6px #0005;cursor:pointer;`;
        node.onclick = (e) => { e.stopPropagation(); onSelect(l); };
        const m = new maplibregl.Marker({ element: node, anchor: "bottom" }).setLngLat([l.longitude, l.latitude]).addTo(map);
        markers.current.set(l.id, { m, node });
      }
    })();
    return () => { disposed = true; mapRef.current?.remove(); markers.current.clear(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locations]);

  React.useEffect(() => {
    markers.current.forEach(({ node }, id) => { node.style.outline = id === selectedId ? "3px solid var(--fg)" : "none"; node.style.zIndex = id === selectedId ? "2" : "1"; });
    const sel = locations.find((l) => l.id === selectedId);
    if (sel && mapRef.current) mapRef.current.easeTo({ center: [sel.longitude, sel.latitude], zoom: Math.max(mapRef.current.getZoom(), 16), duration: 500 });
  }, [selectedId, locations]);

  return <div ref={el} className="h-full w-full" />;
}

/**
 * Offline schematic of the CMU campus (bundled; no network). Coordinates are the 0–1000 `svg_x/svg_y`
 * grid stored per location, so admins can place pins without a GIS tool.
 */
export function SchematicMap({ locations, selectedId, onSelect }: { locations: CampusLocationDTO[]; selectedId?: string | null; onSelect: (l: CampusLocationDTO) => void }) {
  return (
    <svg viewBox="0 0 1000 1000" className="h-full w-full bg-[color-mix(in_oklab,var(--brand-soft)_70%,var(--bg))]" role="img" aria-label="Schematic campus map of Central Mindanao University">
      {/* Mt. Musuan */}
      <path d="M785 145 L870 25 L955 130 L955 190 Z" fill="var(--gold-soft)" stroke="var(--gold)" strokeWidth="3" />
      <text x="870" y="214" textAnchor="middle" fontSize="22" fontWeight="700" fill="var(--muted)">Mt. Musuan</text>
      {/* Fields / forest blocks */}
      <rect x="60" y="80" width="260" height="180" rx="24" fill="var(--pro-soft)" opacity=".8" />
      <text x="175" y="120" textAnchor="middle" fontSize="20" fill="var(--muted)">Forestry reserve</text>
      <rect x="840" y="500" width="130" height="120" rx="60" fill="none" stroke="var(--border)" strokeWidth="10" />
      {/* Roads */}
      <g fill="none" stroke="var(--surface)" strokeLinecap="round" strokeLinejoin="round">
        <path d="M150 880 L300 700 L500 560 L700 440 L900 300 L960 120" strokeWidth="26" />
        <path d="M250 500 L500 470 L880 450" strokeWidth="18" />
        <path d="M400 250 L500 470 L620 780" strokeWidth="18" />
        <path d="M300 160 L520 200 L840 260" strokeWidth="14" />
      </g>
      <g fill="none" stroke="var(--border)" strokeLinecap="round" strokeDasharray="2 18" strokeWidth="4">
        <path d="M150 880 L300 700 L500 560 L700 440 L900 300 L960 120" />
      </g>
      <text x="120" y="950" fontSize="20" fill="var(--muted)">Sayre Highway ↙ Valencia · Maramag ↘</text>
      {locations.map((l) => {
        const sel = l.id === selectedId;
        return (
          <g key={l.id} transform={`translate(${l.svgX} ${l.svgY})`} onClick={() => onSelect(l)} className="cursor-pointer focus:outline-2 focus:outline-brand" role="button" aria-label={l.name} tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(l); } }}>
            <circle r={sel ? 28 : 21} fill={CATEGORY_COLOR[l.category]} stroke="var(--surface)" strokeWidth="4" />
            <text y="5" textAnchor="middle" fontSize="13" fontWeight="800" style={{ fill: l.category === "administrative" ? "#241900" : "#ffffff" }}>{l.code.slice(0, 4)}</text>
            {sel && <text y="-36" textAnchor="middle" fontSize="22" fontWeight="700" fill="var(--fg)" stroke="var(--bg)" strokeWidth="6" paintOrder="stroke">{l.name}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function Legend({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted", className)}>
      {(Object.keys(CATEGORY_COLOR) as CampusCategory[]).map((c) => (
        <span key={c} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: CATEGORY_COLOR[c] }} />{c[0].toUpperCase() + c.slice(1)}</span>
      ))}
    </div>
  );
}
