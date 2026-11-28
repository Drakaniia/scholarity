import * as React from "react";
import { Link } from "react-router-dom";
import { Card, Skeleton, cn } from "@scholarity/ui";
import { label } from "@scholarity/shared";
import { PageHead, QueryUnavailable, useStats, type Stats } from "../App";

function Tile({ label, value, to, attention }: { label: string; value: number; to?: string; attention?: boolean }) {
  const body = (
    <Card className={cn("p-4 transition", to && "hover:bg-surface-2", attention && value > 0 && "border-gold")}>
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-1 font-display text-3xl font-extrabold tabular-nums">{value.toLocaleString()}</p>
      {attention && value > 0 && <p className="mt-1 text-xs font-semibold text-warn">Needs review</p>}
    </Card>
  );
  return to ? <Link to={to.slice(1)}>{body}</Link> : body;
}

/** Grouped weekly bars: posts vs Studebate arguments. One y-scale, hover tooltip, legend + table fallback. */
function WeeklyChart({ data }: { data: Stats["weekly"] }) {
  const [hover, setHover] = React.useState<number | null>(null);
  const W = 640, H = 240, L = 36, B = 28, T = 12;
  const max = Math.max(4, ...data.flatMap((d) => [d.posts, d.arguments]));
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  const ticks = [0, top / 2, top];
  const y = (v: number) => H - B - ((H - B - T) * v) / top;
  const band = (W - L) / data.length;
  const bw = Math.min(18, band / 3);
  const fmtWeek = (w: string) => new Date(w + "T00:00:00").toLocaleDateString("en-PH", { month: "short", day: "numeric" });
  return (
    <figure>
      <div className="mb-3 flex gap-4 text-sm">
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-series-1" /> Community posts</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-series-2" /> Studebate arguments</span>
      </div>
      <div className="relative overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[480px]" role="img" aria-label="Weekly community posts and Studebate arguments over the last 8 weeks">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeDasharray={t ? "3 4" : undefined} />
              <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)" className="tabular-nums">{t}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = L + band * i + band / 2;
            return (
              <g key={d.week} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={L + band * i} y={T} width={band} height={H - B - T} fill={hover === i ? "var(--surface-2)" : "transparent"} />
                <rect x={cx - bw - 1} y={y(d.posts)} width={bw} height={Math.max(0, H - B - y(d.posts))} rx="3" fill="var(--series-1)" />
                <rect x={cx + 1} y={y(d.arguments)} width={bw} height={Math.max(0, H - B - y(d.arguments))} rx="3" fill="var(--series-2)" />
                <text x={cx} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted)">{fmtWeek(d.week)}</text>
              </g>
            );
          })}
        </svg>
        {hover !== null && (
          <div className="pointer-events-none absolute top-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-card"
            style={{ left: `${((L + ((W - L) / data.length) * (hover + 0.5)) / W) * 100}%`, transform: "translateX(-50%)" }}>
            <p className="font-semibold">Week of {fmtWeek(data[hover].week)}</p>
            <p className="tabular-nums">Posts: {data[hover].posts}</p>
            <p className="tabular-nums">Arguments: {data[hover].arguments}</p>
          </div>
        )}
      </div>
      <details className="mt-2 text-sm"><summary className="cursor-pointer text-muted">View as table</summary>
        <table className="mt-2 w-full text-left tabular-nums"><thead><tr className="text-muted"><th className="py-1">Week</th><th>Posts</th><th>Arguments</th></tr></thead>
          <tbody>{data.map((d) => <tr key={d.week} className="border-t border-border"><td className="py-1">{fmtWeek(d.week)}</td><td>{d.posts}</td><td>{d.arguments}</td></tr>)}</tbody></table>
      </details>
    </figure>
  );
}

function ReasonBars({ data }: { data: Stats["reportsByReason"] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  if (!data.length) return <p className="py-6 text-sm text-muted">No reports in the last 30 days.</p>;
  return (
    <ul className="flex flex-col gap-2.5">
      {data.map((d) => (
        <li key={d.reason} className="grid grid-cols-[8.5rem_1fr_2rem] items-center gap-3 text-sm" title={`${label(d.reason)}: ${d.count}`}>
          <span className="truncate">{label(d.reason)}</span>
          <span className="h-3 rounded-r-[4px] bg-series-1" style={{ width: `${(d.count / max) * 100}%` }} />
          <span className="text-right font-semibold tabular-nums">{d.count}</span>
        </li>
      ))}
    </ul>
  );
}

export function Overview() {
  const q = useStats();
  const c = q.data?.counts;
  return (
    <>
      <PageHead title="Overview" sub="What needs attention across Scholarity today." />
      {q.isError ? <QueryUnavailable error={q.error} retry={q.refetch} /> : !c ? <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="Pending reports" value={c.pending_reports} to="/reports" attention />
            <Tile label="Pending verifications" value={c.pending_verifications} to="/verifications" attention />
            <Tile label="Announcements to review" value={c.pending_announcements} to="/announcements" attention />
            <Tile label="Events to review" value={c.pending_events} to="/events" attention />
            <Tile label="Users" value={c.users} to="/users" />
            <Tile label="Verified users" value={c.verified_users} />
            <Tile label="Posts this week" value={c.posts_7d} />
            <Tile label="Suspended" value={c.suspended_users} to="/users" />
          </div>
          <div className="mt-6 grid gap-4 lg:grid-cols-[2fr_1fr]">
            <Card className="min-w-0 p-5"><h2 className="mb-1 text-lg font-bold">Activity, last 8 weeks</h2><WeeklyChart data={q.data!.weekly} /></Card>
            <Card className="p-5"><h2 className="mb-4 text-lg font-bold">Reports by reason · 30 days</h2><ReasonBars data={q.data!.reportsByReason} /></Card>
          </div>
        </>
      )}
    </>
  );
}
