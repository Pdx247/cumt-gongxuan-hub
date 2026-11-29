"use client";

import { useEffect, useMemo, useState } from "react";
import { MessageSquare } from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { subscribeLiveEvent, subscribeRevalidate } from "../lib/live-events";
import RedditThread, { type RedditNodeData } from "./reddit-thread";
import CommentMarkdown from "./comment-markdown";

type Comment = {
  id: string;
  parentId?: string | null;
  authorId: string;
  authorName: string;
  content: string;
  createdAt: string;
  score?: number;
  myVote?: number;
};
type CommentPage = { comments: Comment[]; total: number; hasMore: boolean; nextCursor: string | null };

export default function QuestionComments({ courseSlug, questionId, user, onLogin, onViewUser }: {
  courseSlug: string;
  questionId: string;
  user: { id: string; name: string; avatarUrl?: string | null } | null;
  onLogin: () => void;
  onViewUser?: (target: { id: string; name?: string }) => void;
}) {
  const [items, setItems] = useState<Comment[]>([]);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [previewMd, setPreviewMd] = useState(false);
  const [busy, setBusy] = useState(false);
  const endpoint = `/api/ai/banks/${encodeURIComponent(courseSlug)}/questions/${encodeURIComponent(questionId)}/comments`;

  useEffect(() => {
    const controller = new AbortController();
    authenticatedFetch(`${endpoint}?limit=100`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const data = await response.json() as CommentPage & { error?: string };
        if (!response.ok) throw new Error(data.error || "评论加载失败");
        return data as CommentPage;
      })
      .then((data) => {
        setItems(data.comments); setTotal(data.total); setCursor(data.nextCursor); setHasMore(data.hasMore); setError("");
      })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "评论加载失败"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [endpoint, refresh]);

  useEffect(() => {
    const unsub = subscribeLiveEvent<{ slug?: string; questionId?: string }>("question_comments", (payload) => {
      if (payload?.slug === courseSlug && payload?.questionId === questionId) {
        setRefresh((n) => n + 1);
      }
    });
    const unsubReval = subscribeRevalidate(() => setRefresh((n) => n + 1));
    return () => {
      unsub();
      unsubReval();
    };
  }, [courseSlug, questionId]);

  const publish = async () => {
    if (!user) return onLogin();
    if (!draft.trim() || busy || loading) return;
    setBusy(true); setError("");
    try {
      const response = await authenticatedFetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: draft.trim() }),
      });
      const data = await response.json() as { comment: Comment; error?: string };
      if (!response.ok) { if (response.status === 401) onLogin(); throw new Error(data.error || "发布失败，请重试"); }
      setItems((old) => [data.comment, ...old]); setTotal((old) => old + 1); setDraft("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "发布失败，请重试"); }
    finally { setBusy(false); }
  };

  const replyNested = async (parentId: string, content: string) => {
    const response = await authenticatedFetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content, parentId }),
    });
    const data = await response.json() as { comment: Comment; error?: string };
    if (!response.ok) {
      if (response.status === 401) onLogin();
      const msg = data.error || "回复失败，请重试";
      setError(msg);
      throw new Error(msg);
    }
    setItems((old) => [...old, data.comment]);
    setTotal((old) => old + 1);
  };

  const removeNode = async (node: RedditNodeData) => {
    const response = await authenticatedFetch(`${endpoint}/${encodeURIComponent(node.id)}`, { method: "DELETE" });
    if (!response.ok) {
      const data = await response.json().catch(() => ({})) as { error?: string };
      setError(data.error || "删除失败，请重试");
      return;
    }
    setItems((old) => old.filter((item) => item.id !== node.id));
    setTotal((old) => Math.max(0, old - 1));
  };

  const loadMore = async () => {
    if (!cursor || busy || loading) return;
    setBusy(true); setError("");
    try {
      const response = await authenticatedFetch(`${endpoint}?limit=100&before=${encodeURIComponent(cursor)}`, { cache: "no-store" });
      const data: CommentPage & { error?: string } = await response.json();
      if (!response.ok) throw new Error(data.error || "评论加载失败");
      setItems((old) => [...old, ...data.comments.filter((item) => !old.some((existing) => existing.id === item.id))]);
      setTotal(data.total); setCursor(data.nextCursor); setHasMore(data.hasMore);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "评论加载失败"); }
    finally { setBusy(false); }
  };

  const threadNodes = useMemo<RedditNodeData[]>(
    () => items.map((item) => ({
      id: item.id,
      parentId: item.parentId || null,
      voteTargetId: `qcmt:${item.id}`,
      authorId: item.authorId,
      authorName: item.authorName,
      content: item.content,
      createdAt: item.createdAt,
      score: item.score ?? 0,
      myVote: item.myVote ?? 0,
      canDelete: user?.id === item.authorId,
    })),
    [items, user?.id],
  );

  return (
    <section className="question-comments rd-section" aria-label="题目评论区">
      <div className="rd-section-head">
        <h2 className="rd-section-title">
          <MessageSquare aria-hidden="true" />
          <span>题目讨论</span>
          <span className="rd-count-pill">{total}</span>
        </h2>
      </div>

      {user ? (
        <form className="rd-composer" onSubmit={(event) => { event.preventDefault(); setPreviewMd(false); void publish(); }}>
          {previewMd ? (
            <div className="rd-md-preview">
              {draft.trim() ? <CommentMarkdown content={draft} /> : <span className="rd-md-preview-empty">暂无可预览内容</span>}
            </div>
          ) : (
            <textarea
              id={`comment-${courseSlug}-${questionId}`}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={1000}
              rows={2}
              placeholder="加入讨论，分享解题思路或疑问…（支持 Markdown）"
              disabled={busy}
            />
          )}
          <div className="rd-composer-foot">
            <div className="rd-composer-left">
              <span className="rd-composer-chars">{draft.length} / 1000</span>
              <button
                type="button"
                className={`rd-md-toggle ${previewMd ? "active" : ""}`}
                onClick={() => setPreviewMd((v) => !v)}
              >
                {previewMd ? "返回编辑" : "预览 Markdown"}
              </button>
            </div>
            <div className="rd-composer-right">
              <button type="submit" className="rd-pill-btn is-primary" disabled={busy || loading || !draft.trim()}>
                {busy ? "发送中…" : "评论"}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="rd-guest-bar">
          <span>登录后和同学一起讨论这道题</span>
          <button type="button" className="rd-pill-btn is-primary" onClick={onLogin}>登录 / 注册</button>
        </div>
      )}

      {error && (
        <div className="rd-error" role="alert">
          <span>{error}</span>
          <button type="button" className="rd-pill-btn" disabled={busy || loading} onClick={() => { setLoading(true); setRefresh((old) => old + 1); }}>
            重试
          </button>
        </div>
      )}

      <div aria-live="polite" aria-busy={loading}>
        {loading ? (
          <p className="rd-empty">正在加载评论…</p>
        ) : threadNodes.length ? (
          <RedditThread
            items={threadNodes}
            rootOrder="newest"
            signedIn={Boolean(user)}
            onRequireLogin={onLogin}
            onViewUser={onViewUser}
            onReply={replyNested}
            onDelete={removeNode}
          />
        ) : (
          !error && <p className="rd-empty">还没有评论，来分享第一条解题思路吧。</p>
        )}
      </div>

      {hasMore && (
        <button type="button" className="rd-pill-btn rd-load-more" disabled={busy || loading} onClick={() => void loadMore()}>
          {busy || loading ? "加载中…" : "查看更多评论"}
        </button>
      )}
    </section>
  );
}
