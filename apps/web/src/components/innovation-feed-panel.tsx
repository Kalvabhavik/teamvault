"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Database,
  FileText,
  Globe,
  Heart,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  Search,
  Send,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { SoftSelect } from "@/components/ui/select";
import { useWorkspace } from "@/contexts/workspace-context";
import { ApiClientError, documentsApi, feedApi } from "@/lib/api";
import { cn, formatRelativeTime } from "@/lib/utils";
import type {
  DocumentOut,
  DocumentVisibility,
  FeedCommentOut,
  FeedPostOut,
  FeedScope,
} from "@/types/api";

interface InnovationFeedPanelProps {
  onDocumentAdopted?: () => void;
}

export function InnovationFeedPanel({
  onDocumentAdopted,
}: InnovationFeedPanelProps) {
  const router = useRouter();
  const { activeTeam, subscribeNotifications, pushToast } =
    useWorkspace();

  const [posts, setPosts] = React.useState<FeedPostOut[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [scopeFilter, setScopeFilter] = React.useState<
    "all" | "cross_team" | "team_only"
  >("all");
  const [search, setSearch] = React.useState("");

  // Per-post interactive states
  const [likingId, setLikingId] = React.useState<string | null>(null);
  const [adoptingId, setAdoptingId] = React.useState<string | null>(null);
  const [adoptVisibility, setAdoptVisibility] = React.useState<
    Record<string, DocumentVisibility>
  >({});
  const [openCommentsId, setOpenCommentsId] = React.useState<string | null>(
    null,
  );
  const [commentsMap, setCommentsMap] = React.useState<
    Record<string, FeedCommentOut[]>
  >({});
  const [loadingCommentsId, setLoadingCommentsId] = React.useState<
    string | null
  >(null);
  const [commentInput, setCommentInput] = React.useState<
    Record<string, string>
  >({});
  const [submittingCommentId, setSubmittingCommentId] = React.useState<
    string | null
  >(null);

  // Publish Innovation modal
  const [publishOpen, setPublishOpen] = React.useState(false);
  const [teamReadyDocs, setTeamReadyDocs] = React.useState<DocumentOut[]>([]);
  const [pubTitle, setPubTitle] = React.useState("");
  const [pubSummary, setPubSummary] = React.useState("");
  const [pubTags, setPubTags] = React.useState("CRAG, Distributed Systems");
  const [pubScope, setPubScope] = React.useState<FeedScope>("cross_team");
  const [pubDocId, setPubDocId] = React.useState<string>("");
  const [publishing, setPublishing] = React.useState(false);
  const [publishError, setPublishError] = React.useState<string | null>(null);

  const loadFeed = React.useCallback(async () => {
    if (!activeTeam) {
      setPosts([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await feedApi.listPosts({
        teamId: activeTeam.id,
        scope: scopeFilter,
        search: search.trim() || undefined,
        limit: 30,
      });
      setPosts(res.posts);
    } catch {
      // Keep UI graceful if offline
    } finally {
      setLoading(false);
    }
  }, [activeTeam, scopeFilter, search]);

  React.useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  React.useEffect(() => {
    const unsub = subscribeNotifications((evt) => {
      if (
        evt.type === "feed_post_created" ||
        evt.type === "feed_post_adopted"
      ) {
        void loadFeed();
      } else if (evt.type === "feed_comment_created") {
        void loadFeed();
        if (openCommentsId === evt.data.post_id) {
          void feedApi.listComments(evt.data.post_id).then((res) => {
            setCommentsMap((prev) => ({
              ...prev,
              [evt.data.post_id]: res.comments,
            }));
          });
        }
      }
    });
    return unsub;
  }, [subscribeNotifications, loadFeed, openCommentsId]);

  const openPublishModal = async () => {
    setPublishError(null);
    setPublishOpen(true);
    if (!activeTeam) return;
    try {
      const res = await documentsApi.list({
        teamId: activeTeam.id,
        status: "READY",
        limit: 50,
      });
      setTeamReadyDocs(res.documents);
      const firstPublic = res.documents.find((d) => d.visibility === "public");
      setPubDocId(firstPublic?.id ?? "");
    } catch {
      setTeamReadyDocs([]);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeam || !pubTitle.trim() || !pubSummary.trim()) return;
    setPublishing(true);
    setPublishError(null);
    try {
      const tags = pubTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      const created = await feedApi.createPost({
        team_id: activeTeam.id,
        title: pubTitle.trim(),
        summary: pubSummary.trim(),
        tags,
        scope: pubScope,
        source_doc_id: pubDocId || null,
      });
      setPosts((prev) => [created, ...prev]);
      setPublishOpen(false);
      setPubTitle("");
      setPubSummary("");
      pushToast({
        title: "Innovation published",
        description:
          pubScope === "cross_team"
            ? "Shared across all teams on the Innovation Feed."
            : `Published to ${activeTeam.name}.`,
        tone: "success",
      });
    } catch (err) {
      setPublishError(
        err instanceof ApiClientError
          ? err.message
          : "Could not publish innovation post.",
      );
    } finally {
      setPublishing(false);
    }
  };

  const handleLike = async (postId: string) => {
    setLikingId(postId);
    try {
      const res = await feedApi.toggleLike(postId);
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, liked_by_me: res.liked, like_count: res.like_count }
            : p,
        ),
      );
    } catch (err) {
      pushToast({
        title: "Like failed",
        description:
          err instanceof ApiClientError ? err.message : "Try again shortly.",
        tone: "error",
      });
    } finally {
      setLikingId(null);
    }
  };

  const handleAdopt = async (post: FeedPostOut) => {
    if (!activeTeam) return;
    const vis = adoptVisibility[post.id] ?? "public";
    setAdoptingId(post.id);
    try {
      const res = await feedApi.adoptPost(post.id, {
        target_team_id: activeTeam.id,
        visibility: vis,
      });
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? {
                ...p,
                adoption_count: res.adoption_count,
                adopted_by_active_team: true,
              }
            : p,
        ),
      );
      pushToast({
        title: res.deduplicated
          ? "Already in your Vector DB"
          : "Saved to your Vector DB",
        description: `"${res.document.title}" cloned into ${activeTeam.name} (${vis}).`,
        tone: "success",
      });
      onDocumentAdopted?.();
    } catch (err) {
      pushToast({
        title: "Adoption failed",
        description:
          err instanceof ApiClientError
            ? err.message
            : "Could not clone document into Vector DB.",
        tone: "error",
      });
    } finally {
      setAdoptingId(null);
    }
  };

  const toggleComments = async (postId: string) => {
    if (openCommentsId === postId) {
      setOpenCommentsId(null);
      return;
    }
    setOpenCommentsId(postId);
    setLoadingCommentsId(postId);
    try {
      const res = await feedApi.listComments(postId);
      setCommentsMap((prev) => ({ ...prev, [postId]: res.comments }));
    } catch {
      // ignore transient error
    } finally {
      setLoadingCommentsId(null);
    }
  };

  const handleAddComment = async (postId: string, e: React.FormEvent) => {
    e.preventDefault();
    const text = (commentInput[postId] ?? "").trim();
    if (!text) return;
    setSubmittingCommentId(postId);
    try {
      const created = await feedApi.createComment(postId, { body: text });
      setCommentsMap((prev) => ({
        ...prev,
        [postId]: [...(prev[postId] ?? []), created],
      }));
      setCommentInput((prev) => ({ ...prev, [postId]: "" }));
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId ? { ...p, comment_count: p.comment_count + 1 } : p,
        ),
      );
    } catch (err) {
      pushToast({
        title: "Comment failed",
        description:
          err instanceof ApiClientError ? err.message : "Could not post comment.",
        tone: "error",
      });
    } finally {
      setSubmittingCommentId(null);
    }
  };

  const selectedDocObj = teamReadyDocs.find((d) => d.id === pubDocId);
  const privateCrossTeamBlocked =
    pubScope === "cross_team" && selectedDocObj?.visibility === "private";

  return (
    <>
      <div className="relative flex min-h-[450px] flex-col justify-between overflow-hidden rounded-[26px] bg-gradient-to-b from-[#DFD7D4] via-[#E5E5E7] to-[#DEDEE1] p-4 shadow-[0_12px_30px_-10px_rgba(0,0,0,0.08)] sm:p-5 lg:h-full lg:min-h-[480px] lg:max-h-[680px]">
        {/* Top Coral Radial Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 left-1/2 h-40 w-64 -translate-x-1/2 rounded-full bg-[#E85D3F]/25 blur-2xl"
        />

        {/* Header Strip: Coral Feed Pill + Publish CTA */}
        <div className="relative z-10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F06846] to-[#DF5230] px-4 py-1.5 text-xs font-semibold text-white shadow-[0_10px_24px_-4px_rgba(232,93,63,0.45)]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Innovation Feed</span>
            </div>

            <button
              type="button"
              onClick={() => void openPublishModal()}
              disabled={!activeTeam}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#18181B] shadow-sm transition-all hover:shadow-md disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5 text-[#E85D3F]" />
              <span>Publish</span>
            </button>
          </div>

          {/* Scope Tabs + Search */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex items-center self-start rounded-full bg-white/75 p-1 text-[11px] shadow-sm">
              {(
                [
                  { key: "all", label: "All Feed" },
                  { key: "cross_team", label: "Cross-Team" },
                  { key: "team_only", label: "My Team" },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setScopeFilter(item.key)}
                  className={cn(
                    "rounded-full px-3 py-1 font-medium transition-all",
                    scopeFilter === item.key
                      ? "bg-[#18181B] text-white shadow-sm"
                      : "text-[#52525B] hover:text-[#141415]",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 sm:max-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter innovations..."
                className="h-8 w-full rounded-full bg-white/85 pl-8 pr-3 text-xs text-[#18181B] placeholder:text-[#71717A] shadow-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#E85D3F]/30"
              />
            </div>
          </div>
        </div>

        {/* Scrollable Innovation Cards */}
        <div className="relative z-10 my-3 flex-1 space-y-3 overflow-y-auto pr-1">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-xs text-[#71717A]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#E85D3F]" />
              Loading team innovations...
            </div>
          ) : posts.length === 0 ? (
            <div className="rounded-[20px] bg-white/90 p-5 text-center shadow-sm">
              <p className="text-xs font-semibold text-[#141415]">
                No innovations published yet
              </p>
              <p className="mt-1 text-[11px] text-[#71717A]">
                Share a breakthrough or public document so other teams can adopt
                it into their Vector DB.
              </p>
              <Button
                size="sm"
                className="mt-3"
                onClick={() => void openPublishModal()}
              >
                <Plus className="h-3.5 w-3.5" />
                Publish First Innovation
              </Button>
            </div>
          ) : (
            posts.map((post) => {
              const isCommentsOpen = openCommentsId === post.id;
              const postComments = commentsMap[post.id] ?? [];
              const isSameTeam = post.team_id === activeTeam?.id;

              return (
                <article
                  key={post.id}
                  className="rounded-[20px] bg-white p-4 shadow-[0_8px_20px_-8px_rgba(0,0,0,0.08)] transition-shadow hover:shadow-[0_12px_28px_-8px_rgba(0,0,0,0.12)]"
                >
                  {/* Author & Scope Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="inline-flex items-center rounded-full bg-[#2E2E30] px-2.5 py-0.5 text-[10px] font-semibold text-white">
                        {post.team_name}
                      </span>
                      <span className="truncate text-[11px] text-[#71717A]">
                        by <strong className="text-[#141415]">{post.author_name}</strong> ·{" "}
                        {formatRelativeTime(post.created_at)}
                      </span>
                    </div>
                    <Badge
                      variant={
                        post.scope === "cross_team" ? "info" : "secondary"
                      }
                    >
                      {post.scope === "cross_team" ? (
                        <>
                          <Globe className="h-2.5 w-2.5" /> Cross-Team
                        </>
                      ) : (
                        <>
                          <Lock className="h-2.5 w-2.5" /> Team Only
                        </>
                      )}
                    </Badge>
                  </div>

                  {/* Title & Summary */}
                  <h3 className="mt-2.5 text-sm font-semibold leading-snug text-[#141415]">
                    {post.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#52525B]">
                    {post.summary}
                  </p>

                  {/* Tags */}
                  {post.tags.length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {post.tags.map((t) => (
                        <span
                          key={t}
                          className="rounded-full bg-[#F3F3F4] px-2.5 py-0.5 text-[10px] font-medium text-[#3F3F46]"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {/* Attached Document & Save to Vector DB */}
                  {post.source_doc_id && post.source_doc_title ? (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-[#F4F4F6] p-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-[#E85D3F] shadow-sm">
                          <FileText className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[#141415]">
                            {post.source_doc_title}
                          </div>
                          <div className="text-[10px] text-[#71717A]">
                            {post.adoption_count} team adoption
                            {post.adoption_count === 1 ? "" : "s"}
                          </div>
                        </div>
                      </div>

                      {post.adopted_by_active_team ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-semibold text-emerald-800">
                          <Check className="h-3 w-3" />
                          {isSameTeam ? "In Your Team" : "In Your Vector DB"}
                        </span>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <SoftSelect
                            size="xs"
                            align="right"
                            ariaLabel="Adopted document visibility"
                            value={adoptVisibility[post.id] ?? "public"}
                            onChange={(val) =>
                              setAdoptVisibility((prev) => ({
                                ...prev,
                                [post.id]: val as DocumentVisibility,
                              }))
                            }
                            options={[
                              { value: "public", label: "As Public" },
                              { value: "private", label: "As Private" },
                            ]}
                          />
                          <button
                            type="button"
                            onClick={() => void handleAdopt(post)}
                            disabled={adoptingId === post.id}
                            className="inline-flex h-7 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F26B48] to-[#D94E2E] px-3 text-[11px] font-semibold text-white shadow-sm transition-all hover:brightness-105 disabled:opacity-50"
                          >
                            {adoptingId === post.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Database className="h-3 w-3" />
                            )}
                            <span>Save to Vector DB</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ) : null}

                  {/* Likes, Comments, Ask AI Footer */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.05] pt-2.5">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleLike(post.id)}
                        disabled={likingId === post.id}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition-all",
                          post.liked_by_me
                            ? "bg-[#E85D3F]/15 text-[#D94E2E]"
                            : "bg-[#F3F3F4] text-[#52525B] hover:bg-[#E7E7EA]",
                        )}
                      >
                        <Heart
                          className={cn(
                            "h-3.5 w-3.5",
                            post.liked_by_me && "fill-current",
                          )}
                        />
                        <span>{post.like_count}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void toggleComments(post.id)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition-all",
                          isCommentsOpen
                            ? "bg-[#18181B] text-white"
                            : "bg-[#F3F3F4] text-[#52525B] hover:bg-[#E7E7EA]",
                        )}
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>{post.comment_count}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const prompt = post.source_doc_title
                          ? `Summarize "${post.source_doc_title}" and key takeaways from "${post.title}".`
                          : `Tell me what our team docs say related to: ${post.title}`;
                        router.push(`/chat?prompt=${encodeURIComponent(prompt)}`);
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-[#F3F3F4] px-3 py-1 text-[11px] font-semibold text-[#18181B] transition-colors hover:bg-[#E85D3F] hover:text-white"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>Ask AI</span>
                    </button>
                  </div>

                  {/* Expandable Comments Section */}
                  {isCommentsOpen ? (
                    <div className="mt-3 space-y-2.5 rounded-[16px] bg-[#F6F6F8] p-3">
                      {loadingCommentsId === post.id ? (
                        <div className="flex items-center gap-2 text-[11px] text-[#71717A]">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Loading comments...
                        </div>
                      ) : postComments.length === 0 ? (
                        <p className="text-[11px] text-[#71717A]">
                          No comments yet. Start the discussion!
                        </p>
                      ) : (
                        <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
                          {postComments.map((c) => (
                            <div
                              key={c.id}
                              className="rounded-xl bg-white px-3 py-2 text-xs shadow-sm"
                            >
                              <div className="flex items-center justify-between gap-2 text-[10px] text-[#71717A]">
                                <strong className="font-semibold text-[#141415]">
                                  {c.author_name}
                                </strong>
                                <span>{formatRelativeTime(c.created_at)}</span>
                              </div>
                              <p className="mt-0.5 text-xs text-[#27272A]">
                                {c.body}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      <form
                        onSubmit={(e) => void handleAddComment(post.id, e)}
                        className="flex items-center gap-2"
                      >
                        <Input
                          value={commentInput[post.id] ?? ""}
                          onChange={(e) =>
                            setCommentInput((prev) => ({
                              ...prev,
                              [post.id]: e.target.value,
                            }))
                          }
                          placeholder="Write a comment..."
                          className="h-8 flex-1 rounded-full bg-white px-3 text-xs"
                          disabled={submittingCommentId === post.id}
                        />
                        <button
                          type="submit"
                          disabled={
                            submittingCommentId === post.id ||
                            !(commentInput[post.id] ?? "").trim()
                          }
                          aria-label="Post comment"
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#18181B] text-white transition-colors hover:bg-[#E85D3F] disabled:opacity-40"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    </div>
                  ) : null}
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* Publish Innovation Modal */}
      <Dialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        title="Publish Team Innovation"
        description={`Share a breakthrough from ${activeTeam?.name ?? "your team"} so other teams can learn and adopt it into their Vector DB.`}
        footer={
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPublishOpen(false)}
              disabled={publishing}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="publish-innovation-form"
              disabled={
                publishing ||
                !pubTitle.trim() ||
                !pubSummary.trim() ||
                privateCrossTeamBlocked
              }
            >
              {publishing ? "Publishing..." : "Publish Innovation"}
            </Button>
          </div>
        }
      >
        <form
          id="publish-innovation-form"
          onSubmit={(e) => void handlePublish(e)}
          className="space-y-3.5"
        >
          {publishError ? (
            <div className="rounded-2xl bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-800">
              {publishError}
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#141415]">
              Innovation Title
            </label>
            <Input
              value={pubTitle}
              onChange={(e) => setPubTitle(e.target.value)}
              placeholder="e.g. Hybrid CRAG + Semantic Caching Benchmark"
              required
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#141415]">
              What did you build or discover?
            </label>
            <Textarea
              value={pubSummary}
              onChange={(e) => setPubSummary(e.target.value)}
              rows={3}
              placeholder="Summarize key findings, architecture choices, and why other teams should adopt this document..."
              required
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#141415]">
              Tags (comma-separated)
            </label>
            <Input
              value={pubTags}
              onChange={(e) => setPubTags(e.target.value)}
              placeholder="CRAG, Qdrant, Distributed Systems"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                {
                  key: "cross_team",
                  title: "Cross-Team (Global)",
                  desc: "Visible to all teams on platform",
                },
                {
                  key: "team_only",
                  title: "My Team Only",
                  desc: "Restricted to active team",
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPubScope(opt.key)}
                className={cn(
                  "rounded-2xl p-3 text-left transition-all",
                  pubScope === opt.key
                    ? "bg-[#E85D3F]/10 ring-2 ring-[#E85D3F]"
                    : "bg-[#F3F3F4] hover:bg-[#EAEAED]",
                )}
              >
                <div className="text-xs font-semibold text-[#141415]">
                  {opt.title}
                </div>
                <div className="mt-0.5 text-[10px] text-[#71717A]">
                  {opt.desc}
                </div>
              </button>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#141415]">
              Attach Indexed Document (Optional)
            </label>
            <SoftSelect
              size="md"
              fullWidth
              ariaLabel="Attach Indexed Document"
              value={pubDocId}
              onChange={(val) => setPubDocId(val)}
              options={[
                { value: "", label: "No document attached" },
                ...teamReadyDocs.map((d) => ({
                  value: d.id,
                  label: `${d.title} (${d.visibility})`,
                })),
              ]}
            />
            {privateCrossTeamBlocked ? (
              <p className="mt-1.5 text-[11px] font-medium text-rose-700">
                Private documents cannot be attached to Cross-Team posts. Pick a
                Public document or switch scope to My Team Only.
              </p>
            ) : null}
          </div>
        </form>
      </Dialog>
    </>
  );
}
