"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, ArrowLeft, CheckCircle2, CircleDot, Folder, LogIn,
  MessageSquare, Pin, RotateCcw, Share2, ThumbsUp, Trash2,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { subscribeLiveEvent, subscribeRevalidate } from "../lib/live-events";
import { useApp } from "./app-shell";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import UserLevelBadge from "./user-level-badge";
import { ISSUE_LABEL_META, type IssueItem } from "./issues-page";
import RedditThread, { type RedditNodeData } from "./reddit-thread";
import CommentMarkdown from "./comment-markdown";

type IssueComment = {
  id: string;
  parentId?: string | null;
  author: { id: string; name: string };
  content: string;
  createdAt: string;
  score?: number;
  myVote?: number;
};

type IssueDetailResponse = {
  issue: IssueItem;
  comments: IssueComment[];
};

const fullTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatFullTime(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : fullTimeFormatter.format(date);
}

export default function IssueDetailPage({ issueId }: { issueId: string }) {
  const { user, goBack, openAccount, openBank, openUserProfile, openAdmin, showToast } = useApp();

  const [data, setData] = useState<IssueDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [commentText, setCommentText] = useState("");
  const [previewComment, setPreviewComment] = useState(false);
  const [postingComment, setPostingComment] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setLoading(true);
        setError("");
      }
    });
    void fetch(`/api/ai/issues/${encodeURIComponent(issueId)}`, { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({})) as IssueDetailResponse & { error?: string };
        if (!res.ok) throw new Error(body.error || "加载 Issue 详情失败");
        return body;
      })
      .then((payload) => {
        if (!controller.signal.aborted) {
          setData(payload);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "加载 Issue 详情失败");
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [issueId, user?.id]);

  // Silent live refresh when anyone replies, edits, closes, or upvotes this issue
  useEffect(() => {
    let inflight: AbortController | null = null;
    const silentReload = () => {
      inflight?.abort();
      const controller = new AbortController();
      inflight = controller;
      void fetch(`/api/ai/issues/${encodeURIComponent(issueId)}`, { signal: controller.signal, cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<IssueDetailResponse>) : null))
        .then((payload) => {
          if (!controller.signal.aborted && payload?.issue) setData(payload);
        })
        .catch(() => undefined);
    };
    const unsub = subscribeLiveEvent<{ issueId?: string; issueNum?: number }>("issues", (payload) => {
      if (
        !payload?.issueId
        || payload.issueId === issueId
        || String(payload.issueNum ?? "") === issueId
        || (data?.issue && (payload.issueId === data.issue.id || payload.issueNum === data.issue.num))
      ) {
        silentReload();
      }
    });
    const unsubReval = subscribeRevalidate(silentReload);
    return () => {
      inflight?.abort();
      unsub();
      unsubReval();
    };
  }, [issueId, data?.issue]);

  const goBackToIssues = () => {
    goBack("/issues");
  };

  const copyLink = () => {
    const url = window.location.href;
    void navigator.clipboard?.writeText(url)
      .then(() => showToast("已复制 Issue 链接"))
      .catch(() => showToast(url));
  };

  const toggleUpvote = async () => {
    if (!data) return;
    if (!user) {
      openAccount();
      showToast("登录后可点赞支持");
      return;
    }
    try {
      const res = await authenticatedFetch(`/api/ai/issues/${data.issue.num}/upvote`, { method: "POST" });
      const body = await res.json().catch(() => ({})) as { upvoted?: boolean; upvoteCount?: number; error?: string };
      if (!res.ok) throw new Error(body.error || "操作失败");
      setData((prev) => (prev ? {
        ...prev,
        issue: {
          ...prev.issue,
          upvoted: Boolean(body.upvoted),
          upvoteCount: body.upvoteCount ?? prev.issue.upvoteCount,
        },
      } : prev));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "操作失败");
    }
  };

  const patchIssue = async (patch: { status?: "open" | "closed"; pinned?: boolean }) => {
    if (!data || !user || updatingStatus) return;
    setUpdatingStatus(true);
    try {
      const res = await authenticatedFetch(`/api/ai/issues/${data.issue.num}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = await res.json().catch(() => ({})) as IssueDetailResponse & { emailQueued?: boolean; error?: string };
      if (!res.ok || !body.issue) throw new Error(body.error || "更新失败");
      setData(body);
      if (patch.status === "closed") showToast(body.emailQueued ? "已标记为已解决，并已邮件通知提问者" : "已标记为已解决并关闭");
      else if (patch.status === "open") showToast("已重新打开此 Issue");
      else if (patch.pinned !== undefined) showToast(patch.pinned ? "已置顶此 Issue" : "已取消置顶");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "更新失败");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const deleteCurrentIssue = async () => {
    if (!data || !user || deleting) return;
    setDeleting(true);
    try {
      const res = await authenticatedFetch(`/api/ai/issues/${data.issue.num}`, { method: "DELETE" });
      const body = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(body.error || "删除失败");
      showToast(`已删除 Issue #${data.issue.num}`);
      goBackToIssues();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除失败");
      setDeleting(false);
    }
  };

  const postComment = async (parentId?: string | null, overrideContent?: string) => {
    if (!data || !user) return;
    const content = (overrideContent ?? commentText).trim();
    if (!content) return;
    if (!overrideContent && postingComment) return;
    if (!overrideContent) setPostingComment(true);
    try {
      const res = await authenticatedFetch(`/api/ai/issues/${data.issue.num}/comments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content, ...(parentId ? { parentId } : {}) }),
      });
      const body = await res.json().catch(() => ({})) as { comment?: IssueComment; emailQueued?: boolean; error?: string };
      if (!res.ok || !body.comment) throw new Error(body.error || "发表评论失败");
      setData((prev) => (prev ? {
        ...prev,
        issue: { ...prev.issue, commentCount: prev.comments.length + 1 },
        comments: [...prev.comments, { ...body.comment!, score: 0, myVote: 0 }],
      } : prev));
      if (!overrideContent) setCommentText("");
      showToast(body.emailQueued ? "回复已发布，并已邮件通知提问者" : "回复已发布");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "发表评论失败";
      showToast(msg);
      if (overrideContent) throw err;
    } finally {
      if (!overrideContent) setPostingComment(false);
    }
  };

  const removeComment = async (commentId: string) => {
    if (!data || !user) return;
    try {
      const res = await authenticatedFetch(
        `/api/ai/issues/${data.issue.num}/comments/${encodeURIComponent(commentId)}`,
        { method: "DELETE" },
      );
      const body = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(body.error || "删除评论失败");
      setData((prev) => (prev ? {
        ...prev,
        issue: { ...prev.issue, commentCount: Math.max(0, prev.comments.length - 1) },
        comments: prev.comments.filter((c) => c.id !== commentId),
      } : prev));
      showToast("评论已删除");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "删除评论失败");
    }
  };

  const commentNodes = useMemo<RedditNodeData[]>(() => {
    if (!data) return [];
    return data.comments.map((comment) => ({
      id: comment.id,
      parentId: comment.parentId || null,
      voteTargetId: `icmt:${comment.id}`,
      authorId: comment.author.id,
      authorName: comment.author.name,
      content: comment.content,
      createdAt: comment.createdAt,
      score: comment.score ?? 0,
      myVote: comment.myVote ?? 0,
      isOp: comment.author.id === data.issue.author.id,
      canDelete: Boolean(user && (user.isAdmin || user.id === comment.author.id)),
    }));
  }, [data, user]);

  if (loading) {
    return (
      <div className="issues-page">
        <div className="issues-container narrow">
          <div className="issues-empty">正在加载 Issue 详情…</div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="issues-page">
        <div className="issues-container narrow">
          <div className="issues-empty">
            <AlertTriangle aria-hidden="true" />
            <strong>{error || "Issue 不存在"}</strong>
            <button type="button" className="issues-ghost-btn" onClick={goBackToIssues}>
              <ArrowLeft aria-hidden="true" />返回 Issue 区
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { issue, comments } = data;
  const labelMeta = ISSUE_LABEL_META[issue.label] || ISSUE_LABEL_META.other;
  const canManage = Boolean(user && (user.isAdmin || user.id === issue.author.id));

  return (
    <div className="issues-page">
      <div className="issues-container narrow">
        <div className="profile-topbar">
          <button type="button" className="profile-back-btn" onClick={goBackToIssues}>
            <ArrowLeft aria-hidden="true" />
            <span>返回 Issue 区</span>
          </button>
          <div className="profile-top-actions">
            {user?.isAdmin && issue.bankSlug && (
              <button type="button" className="profile-ghost-btn" onClick={() => openAdmin(issue.bankSlug)}>
                <span>后台修题</span>
              </button>
            )}
            <button type="button" className="profile-ghost-btn" onClick={copyLink}>
              <Share2 aria-hidden="true" />
              <span>复制链接</span>
            </button>
          </div>
        </div>

        <article className="issue-detail-card">
          <header className="issue-detail-head">
            <div className="issue-detail-title-row">
              <h1>
                <span>{issue.title}</span>
                <code className="issue-detail-num">#{issue.num}</code>
              </h1>
            </div>
            <div className="issue-detail-badges">
              <span className={`issue-status-pill ${issue.status}`}>
                {issue.status === "open" ? <CircleDot aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
                <span>{issue.status === "open" ? "开放中" : "已解决"}</span>
              </span>
              <span className={`issue-label-pill tone-${labelMeta.tone}`}>{labelMeta.name}</span>
              {issue.pinned && (
                <span className="issue-pin-badge"><Pin aria-hidden="true" />置顶</span>
              )}
              {issue.bankSlug && issue.bankCourse && (
                <button
                  type="button"
                  className="issue-bank-chip"
                  onClick={() => openBank({ slug: issue.bankSlug, course: issue.bankCourse })}
                >
                  <Folder aria-hidden="true" />
                  <span>{issue.bankCourse}</span>
                </button>
              )}
            </div>

            <div className="issue-detail-meta">
              <button type="button" className="issue-author-btn" onClick={() => openUserProfile(issue.author)}>
                <UserAvatar user={issue.author} size={20} />
                <span><UserDisplayName userId={issue.author.id} name={issue.author.name} /></span>
                <UserLevelBadge userId={issue.author.id} size="xs" />
              </button>
              <span>发布于 {formatFullTime(issue.createdAt)}</span>
              <span>· {comments.length} 条回复</span>
              {issue.status === "closed" && issue.closedBy && (
                <span>· 已由 <UserDisplayName userId={issue.closedBy.id} name={issue.closedBy.name} /> 于 {formatFullTime(issue.closedAt)} 关闭</span>
              )}
            </div>
          </header>

          <div className="issue-detail-body">
            {issue.body?.trim() ? (
              <CommentMarkdown content={issue.body} />
            ) : (
              <p className="issue-body-empty">（作者未填写更多详细说明）</p>
            )}
          </div>

          <footer className="issue-detail-actions">
            <button
              type="button"
              className={`issue-upvote-btn large ${issue.upvoted ? "active" : ""}`}
              aria-pressed={issue.upvoted}
              onClick={() => void toggleUpvote()}
            >
              <ThumbsUp aria-hidden="true" />
              <span>{issue.upvoted ? "已支持" : "同遇到 / 支持"}</span>
              <strong>{issue.upvoteCount}</strong>
            </button>

            <div className="issue-manage-actions">
              {user?.isAdmin && (
                <button
                  type="button"
                  className="issues-ghost-btn"
                  disabled={updatingStatus}
                  onClick={() => void patchIssue({ pinned: !issue.pinned })}
                >
                  <Pin aria-hidden="true" />
                  <span>{issue.pinned ? "取消置顶" : "置顶"}</span>
                </button>
              )}
              {canManage && (
                issue.status === "open" ? (
                  <button
                    type="button"
                    className="issues-close-btn"
                    disabled={updatingStatus}
                    onClick={() => void patchIssue({ status: "closed" })}
                  >
                    <CheckCircle2 aria-hidden="true" />
                    <span>标记已解决</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="issues-reopen-btn"
                    disabled={updatingStatus}
                    onClick={() => void patchIssue({ status: "open" })}
                  >
                    <RotateCcw aria-hidden="true" />
                    <span>重新打开</span>
                  </button>
                )
              )}
              {canManage && (
                <button
                  type="button"
                  className="issues-danger-btn"
                  onClick={() => setConfirmDelete((v) => !v)}
                >
                  <Trash2 aria-hidden="true" />
                  <span>删除</span>
                </button>
              )}
            </div>
          </footer>

          {confirmDelete && (
            <div className="issue-delete-confirm" role="alert">
              <span>确认彻底删除 Issue #{issue.num} 及全部讨论？此操作不可撤销。</span>
              <div>
                <button type="button" className="issues-ghost-btn" disabled={deleting} onClick={() => setConfirmDelete(false)}>取消</button>
                <button type="button" className="issues-danger-solid" disabled={deleting} onClick={() => void deleteCurrentIssue()}>
                  {deleting ? "删除中…" : "确认删除"}
                </button>
              </div>
            </div>
          )}
        </article>

        <section className="issue-comments-section rd-section" aria-label="讨论回复">
          <div className="rd-section-head">
            <h2 className="rd-section-title">
              <MessageSquare aria-hidden="true" />
              <span>讨论回复</span>
              <span className="rd-count-pill">{comments.length}</span>
            </h2>
          </div>

          {user ? (
            <form
              className="rd-composer"
              onSubmit={(e) => {
                e.preventDefault();
                setPreviewComment(false);
                void postComment();
              }}
            >
              {previewComment ? (
                <div className="rd-md-preview">
                  {commentText.trim() ? <CommentMarkdown content={commentText} /> : <span className="rd-md-preview-empty">暂无可预览内容</span>}
                </div>
              ) : (
                <textarea
                  rows={2}
                  maxLength={2000}
                  disabled={postingComment}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="加入讨论，补充题目线索、核对结果或修复进展…（支持 Markdown）"
                />
              )}
              <div className="rd-composer-foot">
                <div className="rd-composer-left">
                  <span className="rd-composer-chars">{commentText.length} / 2000</span>
                  <button
                    type="button"
                    className={`rd-md-toggle ${previewComment ? "active" : ""}`}
                    onClick={() => setPreviewComment((v) => !v)}
                  >
                    {previewComment ? "返回编辑" : "预览 Markdown"}
                  </button>
                </div>
                <div className="rd-composer-right">
                  <button
                    type="submit"
                    className="rd-pill-btn is-primary"
                    disabled={postingComment || !commentText.trim()}
                  >
                    {postingComment ? "发送中…" : "评论"}
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="rd-guest-bar">
              <span>登录后即可回复讨论或点赞支持</span>
              <button type="button" className="rd-pill-btn is-primary" onClick={openAccount}>
                <LogIn aria-hidden="true" />
                <span>登录账号</span>
              </button>
            </div>
          )}

          {commentNodes.length === 0 ? (
            <div className="rd-empty">暂无回复，欢迎在上方补充说明或参与讨论。</div>
          ) : (
            <RedditThread
              items={commentNodes}
              rootOrder="oldest"
              signedIn={Boolean(user)}
              onRequireLogin={openAccount}
              onViewUser={openUserProfile}
              onReply={(parentId, text) => postComment(parentId, text)}
              onDelete={(node) => removeComment(node.id)}
              onToast={showToast}
              maxReplyLength={2000}
            />
          )}
        </section>
      </div>
    </div>
  );
}
