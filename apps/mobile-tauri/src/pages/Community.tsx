import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Send, EyeOff, CornerDownRight, MessagesSquare, X } from "lucide-react";
import { Button, buttonVariants, Chip, EmptyState, Field, Input, Segmented, Select, Switch, Textarea, Alert, cn, useToast } from "@scholarity/ui";
import { POST_CATEGORIES, LIMITS, label, type CommentDTO, type Paged, type PostDTO } from "@scholarity/shared";
import { api, errMsg, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { TabScreen, DetailScreen } from "../components/Shell";
import { PostCard, AuthorLine, ContentMenu, ImagePicker, VerifyBanner, ErrorState, ListSkeleton } from "../components/cards";

export function Community() {
  const [cat, setCat] = React.useState("");
  const [sort, setSort] = React.useState<"recent" | "top">("recent");
  const [search, setSearch] = React.useState("");
  const [qText, setQText] = React.useState("");
  const { user } = useAuth();
  React.useEffect(() => { const t = setTimeout(() => setQText(search), 300); return () => clearTimeout(t); }, [search]);
  const q = useInfiniteQuery({
    queryKey: ["posts", cat, sort, qText],
    queryFn: ({ pageParam }) => api<Paged<PostDTO>>(`/posts?${new URLSearchParams({ category: cat, sort, q: qText, cursor: pageParam ?? "" })}`),
    initialPageParam: null as string | null,
    getNextPageParam: (p) => p.nextCursor,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const sentinel = useInfiniteScroll(() => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage());
  const verified = user?.verificationStatus === "verified";
  return (
    <TabScreen title="Community" action={verified && <Link to="/community/new" aria-label="Write a post" className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-brand hover:bg-surface-2"><Plus size={22} /></Link>}>
      <VerifyBanner />
      <div className="flex flex-col gap-3 px-4 pt-3">
        <div className="relative">
          <Search size={18} className="absolute left-3 top-3.5 text-muted" />
          <Input id="post-search" aria-label="Search posts" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search posts" className="pl-10" />
        </div>
        <Segmented value={sort} onChange={setSort} options={[{ value: "recent", label: "Recent" }, { value: "top", label: "Top this month" }]} />
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-3">
        <Chip active={!cat} onClick={() => setCat("")}>All</Chip>
        {POST_CATEGORIES.map((c) => <Chip key={c} active={cat === c} onClick={() => setCat(c)}>{label(c)}</Chip>)}
      </div>
      {q.isLoading ? <ListSkeleton /> : q.error && !items.length ? <ErrorState error={q.error} retry={q.refetch} /> : items.length === 0 ? (
        <EmptyState icon={<MessagesSquare size={28} />} title="No posts here yet" body="Start the conversation for your fellow CMUans." action={verified && <Link to="/community/new" className={buttonVariants()}>Write a post</Link>} />
      ) : (
        <div className="flex flex-col gap-3 px-4">
          {items.map((p) => <PostCard key={p.id} p={p} />)}
          <div ref={sentinel} className="h-8">{q.isFetchingNextPage && <p className="text-center text-sm text-muted">Loading…</p>}</div>
        </div>
      )}
    </TabScreen>
  );
}

export function useInfiniteScroll(onHit: () => unknown) {
  const ref = React.useRef<HTMLDivElement>(null);
  const cb = React.useRef(onHit);
  cb.current = onHit;
  React.useEffect(() => {
    if (!ref.current) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && cb.current(), { rootMargin: "400px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return ref;
}

// ---------------- Compose / edit ----------------
export function ComposePost() {
  const { id } = useParams();
  const editing = !!id;
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const existing = useQuery({ queryKey: ["post", id], queryFn: () => api<PostDTO>(`/posts/${id}`), enabled: editing });
  const [f, setF] = React.useState({ title: "", body: "", category: "general", isAnonymous: false });
  const [image, setImage] = React.useState<{ id: string; url: string } | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    const p = existing.data;
    if (p) setF({ title: p.title ?? "", body: p.body, category: p.category, isAnonymous: p.isAnonymous });
  }, [existing.data]);

  const m = useMutation({
    mutationFn: () => editing
      ? api<PostDTO>(`/posts/${id}`, { method: "PATCH", body: { title: f.title || null, body: f.body, category: f.category } })
      : api<PostDTO>("/posts", { body: { ...f, title: f.title || null, mediaId: image?.id ?? null } }),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ["posts"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.setQueryData(["post", p.id], p);
      toast(editing ? "Post updated" : f.isAnonymous ? "Posted anonymously" : "Posted");
      nav(`/community/${p.id}`, { replace: true });
    },
    onError: (e) => (e instanceof ApiError && e.fields ? setErrors(e.fields) : toast(errMsg(e), "danger")),
  });

  return (
    <DetailScreen title={editing ? "Edit post" : "New post"} footer={
      <Button className="w-full" size="lg" loading={m.isPending} disabled={!f.body.trim()} onClick={() => m.mutate()}>{editing ? "Save changes" : f.isAnonymous ? "Post anonymously" : "Post"}</Button>
    }>
      <div className="flex flex-col gap-4 px-4 pt-4">
        <Field label="Category" htmlFor="post-cat">
          <Select id="post-cat" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            {POST_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
          </Select>
        </Field>
        <Field label="Title (optional)" htmlFor="post-title" error={errors.title}><Input id="post-title" value={f.title} maxLength={160} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="What's on your mind?" htmlFor="post-body" error={errors.body} hint={`${f.body.length}/${LIMITS.postBody}`}>
          <Textarea id="post-body" value={f.body} maxLength={LIMITS.postBody} onChange={(e) => setF({ ...f, body: e.target.value })} className="min-h-40" />
        </Field>
        {!editing && <ImagePicker value={image} onChange={setImage} id="post-image" />}
        {!editing ? (
          <div className={cn("rounded-2xl border p-4 transition", f.isAnonymous ? "border-neutral/40 bg-neutral-soft" : "border-border")}>
            <Switch id="post-anon" checked={f.isAnonymous} onChange={(v) => setF({ ...f, isAnonymous: v })} label="Post anonymously"
              description="Shown as “Anonymous CMUan · Verified”. Moderators can identify you only if this post is reported, and every lookup is logged." />
          </div>
        ) : f.isAnonymous && <Alert tone="brand">This post stays anonymous.</Alert>}
      </div>
    </DetailScreen>
  );
}

// ---------------- Post detail with threaded comments ----------------
export function PostDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const post = useQuery({ queryKey: ["post", id], queryFn: () => api<PostDTO>(`/posts/${id}`) });
  const comments = useQuery({ queryKey: ["comments", id], queryFn: () => api<CommentDTO[]>(`/posts/${id}/comments`), enabled: !!post.data });
  const [body, setBody] = React.useState("");
  const [anon, setAnon] = React.useState(false);
  const [replyTo, setReplyTo] = React.useState<CommentDTO | null>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const verified = user?.verificationStatus === "verified";

  const send = useMutation({
    mutationFn: () => api<CommentDTO>(`/posts/${id}/comments`, { body: { body, parentCommentId: replyTo?.id ?? null, isAnonymous: anon } }),
    onSuccess: (c) => {
      qc.setQueryData(["comments", id], (old: CommentDTO[] = []) => [...old, c]);
      qc.setQueryData(["post", id], (p: PostDTO | undefined) => (p ? { ...p, commentCount: p.commentCount + 1 } : p));
      setBody(""); setReplyTo(null);
    },
    onError: (e) => toast(errMsg(e), "danger"),
  });

  const tree = React.useMemo(() => {
    const kids = new Map<string | null, CommentDTO[]>();
    for (const c of comments.data ?? []) kids.set(c.parentCommentId, [...(kids.get(c.parentCommentId) ?? []), c]);
    return kids;
  }, [comments.data]);

  const renderThread = (parent: string | null, depth: number): React.ReactNode =>
    (tree.get(parent) ?? []).map((c) => (
      <div key={c.id} className={cn(depth > 0 && "ml-4 border-l-2 border-border pl-3")}>
        <div className="py-3">
          <div className="flex items-start justify-between gap-2">
            <AuthorLine author={c.author} at={c.createdAt} />
            {c.status === "active" && <ContentMenu targetType="comment" targetId={c.id} mine={c.isMine} deletePath={`/comments/${c.id}`} />}
          </div>
          {c.status === "removed"
            ? <p className="mt-1.5 text-sm italic text-muted">This comment was removed.</p>
            : <p className="select-text-content mt-1.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed">{c.body}</p>}
          {c.status === "active" && verified && depth < 4 && (
            <button className="mt-1 text-sm font-semibold text-muted hover:text-brand" onClick={() => { setReplyTo(c); inputRef.current?.focus(); }}>Reply</button>
          )}
        </div>
        {renderThread(c.id, depth + 1)}
      </div>
    ));

  return (
    <DetailScreen title="Post" footer={verified && post.data ? (
      <div className="flex flex-col gap-2">
        {replyTo && (
          <div className="flex items-center gap-2 text-xs text-muted">
            <CornerDownRight size={14} /> Replying to {replyTo.author.displayName}
            <button aria-label="Cancel reply" onClick={() => setReplyTo(null)} className="ml-auto rounded-full p-1 hover:bg-surface-2"><X size={14} /></button>
          </div>
        )}
        <div className="flex items-end gap-2">
          <button onClick={() => setAnon(!anon)} aria-pressed={anon} aria-label={anon ? "Commenting anonymously" : "Comment anonymously"}
            className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border", anon ? "border-neutral bg-neutral-soft text-neutral" : "border-border text-muted")}>
            <EyeOff size={18} />
          </button>
          <Textarea ref={inputRef} id="comment-body" aria-label="Write a comment" value={body} onChange={(e) => setBody(e.target.value)} maxLength={LIMITS.commentBody}
            placeholder={anon ? "Comment as Anonymous CMUan" : "Write a comment"} className="max-h-32 min-h-11 flex-1 py-2.5" rows={1} />
          <Button size="icon" className="h-11 w-11 shrink-0" aria-label="Send comment" disabled={!body.trim()} loading={send.isPending} onClick={() => send.mutate()}>{!send.isPending && <Send size={18} />}</Button>
        </div>
      </div>
    ) : undefined}>
      {post.isLoading ? <ListSkeleton n={1} h="h-48" /> : !post.data ? <ErrorState error={post.error} retry={post.refetch} /> : (
        <div className="px-4 pt-4">
          <PostCard p={post.data} linked={false} />
          <h2 className="mt-6 text-[17px] font-bold">Comments <span className="text-muted">({post.data.commentCount})</span></h2>
          {comments.isLoading ? <ListSkeleton n={2} h="h-16" /> : (comments.data?.length ?? 0) === 0 ? (
            <p className="py-6 text-sm text-muted">No comments yet.</p>
          ) : <div className="divide-y divide-border">{renderThread(null, 0)}</div>}
        </div>
      )}
    </DetailScreen>
  );
}
