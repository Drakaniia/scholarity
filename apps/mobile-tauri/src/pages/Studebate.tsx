import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ArrowBigUp, CornerDownRight, Scale, X, Lock, Info } from "lucide-react";
import { Badge, Button, buttonVariants, Chip, EmptyState, Field, Input, Segmented, Select, Textarea, Alert, cn, timeAgo, useToast, Card } from "@scholarity/ui";
import { DEBATE_CATEGORIES, STANCES, LIMITS, label, type DebateDTO, type DebateReplyDTO, type Stance } from "@scholarity/shared";
import { api, errMsg, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { TabScreen, DetailScreen } from "../components/Shell";
import { DebateCard, StanceBar, stanceLabel, stanceTone, AuthorLine, ContentMenu, VerifyBanner, ErrorState, ListSkeleton } from "../components/cards";

export function Studebate() {
  const [cat, setCat] = React.useState("");
  const [status, setStatus] = React.useState<"open" | "closed">("open");
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["debates", cat, status], queryFn: () => api<DebateDTO[]>(`/debates?${new URLSearchParams({ category: cat, status })}`) });
  const verified = user?.verificationStatus === "verified";
  return (
    <TabScreen title="Studebate" action={verified && <Link to="/studebate/new" aria-label="Start a debate" className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-brand hover:bg-surface-2"><Plus size={22} /></Link>}>
      <VerifyBanner />
      <Card className="mx-4 mt-4 flex gap-3 border-gold/40 bg-gold-soft/60 p-4">
        <Scale size={22} className="mt-0.5 shrink-0 text-[color-mix(in_oklab,var(--gold)_60%,var(--fg))]" />
        <p className="text-sm"><span className="font-semibold">Argue the idea, not the person.</span> Every argument takes a stance: <b className="text-pro">Pro</b>, <b className="text-con">Con</b> or <b className="text-neutral">Neutral</b>. Upvote arguments that are well-reasoned, even ones you disagree with.</p>
      </Card>
      <div className="px-4 pt-4"><Segmented value={status} onChange={setStatus} options={[{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }]} /></div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-3">
        <Chip active={!cat} onClick={() => setCat("")}>All topics</Chip>
        {DEBATE_CATEGORIES.map((c) => <Chip key={c} active={cat === c} onClick={() => setCat(c)}>{label(c)}</Chip>)}
      </div>
      {q.isLoading ? <ListSkeleton /> : q.error ? <ErrorState error={q.error} retry={q.refetch} /> : q.data!.length === 0 ? (
        <EmptyState icon={<Scale size={28} />} title="No debates here" body="Propose a question the campus should weigh in on." action={verified && <Link to="/studebate/new" className={buttonVariants()}>Start a debate</Link>} />
      ) : (
        <div className="flex flex-col gap-3 px-4">{q.data!.map((d) => <DebateCard key={d.id} d={d} wide />)}</div>
      )}
    </TabScreen>
  );
}

export function NewDebate() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = React.useState({ topic: "", description: "", category: "campus_policy" });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => api<DebateDTO>("/debates", { body: f }),
    onSuccess: (d) => { qc.invalidateQueries({ queryKey: ["debates"] }); toast("Debate opened"); nav(`/studebate/${d.id}`, { replace: true }); },
    onError: (e) => (e instanceof ApiError && e.fields ? setErrors(e.fields) : toast(errMsg(e), "danger")),
  });
  return (
    <DetailScreen title="Start a debate" footer={<Button className="w-full" size="lg" loading={m.isPending} onClick={() => m.mutate()}>Open debate</Button>}>
      <div className="flex flex-col gap-4 px-4 pt-4">
        <Alert tone="brand">Phrase it as a question people can answer Pro or Con, e.g. “Should the library open on Sundays during finals?”</Alert>
        <Field label="Question" htmlFor="deb-topic" error={errors.topic}><Input id="deb-topic" value={f.topic} maxLength={200} onChange={(e) => setF({ ...f, topic: e.target.value })} /></Field>
        <Field label="Category" htmlFor="deb-cat">
          <Select id="deb-cat" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{DEBATE_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select>
        </Field>
        <Field label="Context" htmlFor="deb-desc" error={errors.description} hint="Give the background both sides need."><Textarea id="deb-desc" value={f.description} maxLength={4000} onChange={(e) => setF({ ...f, description: e.target.value })} className="min-h-40" /></Field>
      </div>
    </DetailScreen>
  );
}

const stanceBorder: Record<Stance, string> = { pro: "border-l-pro", con: "border-l-con", neutral: "border-l-neutral" };

export function DebateDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [filter, setFilter] = React.useState<"all" | Stance>("all");
  const [sort, setSort] = React.useState<"top" | "recent">("top");
  const [stance, setStance] = React.useState<Stance | null>(null);
  const [body, setBody] = React.useState("");
  const [replyTo, setReplyTo] = React.useState<DebateReplyDTO | null>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const debate = useQuery({ queryKey: ["debate", id], queryFn: () => api<DebateDTO>(`/debates/${id}`) });
  const replies = useQuery({ queryKey: ["replies", id, sort], queryFn: () => api<DebateReplyDTO[]>(`/debates/${id}/replies?sort=${sort}`) });
  const verified = user?.verificationStatus === "verified";
  const open = debate.data?.status === "open";

  const send = useMutation({
    mutationFn: () => api<DebateReplyDTO>(`/debates/${id}/replies`, { body: { stance, body, parentReplyId: replyTo?.id ?? null } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["replies", id] });
      qc.invalidateQueries({ queryKey: ["debate", id] });
      setBody(""); setReplyTo(null); setStance(null);
      toast("Argument posted");
    },
    onError: (e) => toast(errMsg(e), "danger"),
  });
  const upvote = useMutation({
    mutationFn: (rid: string) => api<{ upvoted: boolean; upvoteCount: number }>(`/debate-replies/${rid}/upvote`, { method: "POST" }).then((r) => ({ rid, ...r })),
    onSuccess: ({ rid, upvoted, upvoteCount }) => {
      qc.setQueryData(["replies", id, sort], (old: DebateReplyDTO[] = []) => old.map((r) => (r.id === rid ? { ...r, upvotedByMe: upvoted, upvoteCount } : r)));
    },
    onError: (e) => toast(errMsg(e), "danger"),
  });

  const tree = React.useMemo(() => {
    const m = new Map<string | null, DebateReplyDTO[]>();
    for (const r of replies.data ?? []) m.set(r.parentReplyId, [...(m.get(r.parentReplyId) ?? []), r]);
    return m;
  }, [replies.data]);

  const roots = (tree.get(null) ?? []).filter((r) => filter === "all" || r.stance === filter);

  const renderReply = (r: DebateReplyDTO, depth: number): React.ReactNode => (
    <div key={r.id} className={cn(depth > 0 && "ml-4 mt-2")}>
      <Card className={cn("border-l-4 p-3.5", stanceBorder[r.stance], r.status === "removed" && "opacity-60")}>
        <div className="flex items-start justify-between gap-2">
          <AuthorLine author={r.author} at={r.createdAt} />
          <Badge tone={stanceTone[r.stance]}>{stanceLabel[r.stance]}</Badge>
        </div>
        {r.status === "removed"
          ? <p className="mt-2 text-sm italic text-muted">This argument was removed by a moderator or its author.</p>
          : <p className="select-text-content mt-2 whitespace-pre-wrap break-words text-[15px] leading-relaxed">{r.body}</p>}
        {r.status === "active" && (
          <div className="mt-2 flex items-center gap-1 text-sm">
            <button onClick={() => upvote.mutate(r.id)} disabled={r.isMine || !verified} aria-pressed={r.upvotedByMe} aria-label={`Upvote as constructive, ${r.upvoteCount} upvotes`}
              className={cn("flex items-center gap-1 rounded-full px-2.5 py-1.5 font-semibold tabular-nums transition disabled:opacity-50", r.upvotedByMe ? "bg-brand-soft text-brand" : "text-muted hover:bg-surface-2")}>
              <ArrowBigUp size={19} fill={r.upvotedByMe ? "currentColor" : "none"} /> {r.upvoteCount}
              <span className="sr-only">constructive</span>
            </button>
            {verified && open && depth < 3 && (
              <button className="rounded-full px-2.5 py-1.5 font-semibold text-muted hover:bg-surface-2" onClick={() => { setReplyTo(r); inputRef.current?.focus(); }}>Respond</button>
            )}
            <div className="ml-auto"><ContentMenu targetType="debate_reply" targetId={r.id} mine={r.isMine} deletePath={`/debate-replies/${r.id}`} /></div>
          </div>
        )}
      </Card>
      {(tree.get(r.id) ?? []).map((c) => renderReply(c, depth + 1))}
    </div>
  );

  const d = debate.data;
  return (
    <DetailScreen title="Studebate" footer={verified && open ? (
      <div className="flex flex-col gap-2">
        {replyTo && (
          <div className="flex items-center gap-2 text-xs text-muted">
            <CornerDownRight size={14} /> Responding to {replyTo.author.displayName}
            <button aria-label="Cancel response" onClick={() => setReplyTo(null)} className="ml-auto rounded-full p-1 hover:bg-surface-2"><X size={14} /></button>
          </div>
        )}
        <div className="flex gap-1.5" role="radiogroup" aria-label="Your stance">
          {STANCES.map((s) => (
            <button key={s} role="radio" aria-checked={stance === s} onClick={() => setStance(s)}
              className={cn("h-9 flex-1 rounded-lg border text-sm font-bold transition",
                stance === s ? { pro: "border-pro bg-pro text-white", con: "border-con bg-con text-white", neutral: "border-neutral bg-neutral text-white" }[s] : "border-border text-muted")}>
              {stanceLabel[s]}
            </button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <Textarea ref={inputRef} id="arg-body" aria-label="Your argument" value={body} onChange={(e) => setBody(e.target.value)} maxLength={LIMITS.debateReplyBody}
            placeholder={stance ? `Make your ${stanceLabel[stance]} case` : "Pick a stance, then make your case"} className="max-h-32 min-h-11 flex-1 py-2.5" rows={1} />
          <Button className="h-11 shrink-0" disabled={!stance || body.trim().length < 2} loading={send.isPending} onClick={() => send.mutate()}>Post</Button>
        </div>
      </div>
    ) : undefined}>
      {debate.isLoading ? <ListSkeleton n={1} h="h-48" /> : !d ? <ErrorState error={debate.error} retry={debate.refetch} /> : (
        <div className="px-4 pt-4">
          <div className="flex items-center gap-1.5"><Badge tone="brand">{label(d.category)}</Badge>{!open && <Badge><Lock size={11} /> Closed</Badge>}</div>
          <h1 className="mt-2 font-display text-[25px] font-extrabold leading-tight">{d.topic}</h1>
          <p className="select-text-content mt-2 whitespace-pre-wrap text-[15px] leading-relaxed text-muted">{d.description}</p>
          <p className="mt-2 text-xs text-muted">Opened by {d.creator.displayName} · {timeAgo(d.createdAt)}</p>
          <StanceBar counts={d.counts} className="mt-4" />
          {!open && <Alert tone="warn" className="mt-4"><Info size={14} className="mr-1 inline" />Moderators closed this debate to new arguments.</Alert>}

          <div className="mt-5 flex items-center gap-2">
            <div className="no-scrollbar flex flex-1 gap-1.5 overflow-x-auto">
              {(["all", ...STANCES] as const).map((s) => <Chip key={s} active={filter === s} onClick={() => setFilter(s)}>{s === "all" ? "All" : stanceLabel[s]}</Chip>)}
            </div>
            <Select id="arg-sort" aria-label="Sort arguments" value={sort} onChange={(e) => setSort(e.target.value as "top" | "recent")} className="h-9 w-32 text-sm">
              <option value="top">Most constructive</option><option value="recent">Oldest first</option>
            </Select>
          </div>
          <div className="mt-3 flex flex-col gap-3">
            {replies.isLoading ? <ListSkeleton n={2} /> : roots.length === 0 ? <EmptyState title="No arguments yet" body={open ? "Make the first case." : undefined} /> : roots.map((r) => renderReply(r, 0))}
          </div>
        </div>
      )}
    </DetailScreen>
  );
}
