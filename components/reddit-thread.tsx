"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowBigDown,
  ArrowBigUp,
  CircleMinus,
  CirclePlus,
  MessageSquare,
  Pencil,
  Share2,
  Trash2,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { subscribeLiveEvent } from "../lib/live-events";
import { formatExactTime, formatRelativeTime } from "../lib/relative-time";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import UserLevelBadge from "./user-level-badge";
import CommentMarkdown from "./comment-markdown";

export type RedditFlair = {
  text: string;
  tone: "op" | "red" | "black" | "sem";
};

export type RedditNodeData = {
  id: string;
  parentId: string | null;
  voteTargetId: string;
  authorId: string;
  authorName: string;
  content: string;
  mutedBody?: boolean;
  createdAt: string;
  score: number;
  myVote: number;
  flairs?: RedditFlair[];
  isOp?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  deleteLabel?: string;
  deleteConfirmText?: string;
};

type TreeNode = RedditNodeData & {
  children: TreeNode[];
};

function countDescendants(node: TreeNode): number {
  let count = 0;
  for (const child of node.children) {
    count += 1 + countDescendants(child);
  }
  return count;
}

export function buildRedditTree(
  items: RedditNodeData[],
  rootOrder: "newest" | "oldest" = "newest",
): TreeNode[] {
  const byId = new Map<string, TreeNode>();
  for (const item of items) {
    byId.set(item.id, { ...item, children: [] });
  }
  const roots: TreeNode[] = [];
  for (const node of byId.values()) {
    if (node.parentId && node.parentId !== node.id && byId.has(node.parentId)) {
      byId.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  // Replies inside a thread read chronologically top-to-bottom (oldest first, like Reddit)
  const sortChildrenAsc = (list: TreeNode[]) => {
    list.sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
    for (const item of list) sortChildrenAsc(item.children);
  };
  roots.sort((a, b) =>
    rootOrder === "oldest"
      ? String(a.createdAt || "").localeCompare(String(b.createdAt || ""))
      : String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
  );
  for (const root of roots) sortChildrenAsc(root.children);
  return roots;
}

export default function RedditThread({
  items,
  rootOrder = "newest",
  signedIn,
  onRequireLogin,
  onViewUser,
  onReply,
  onEdit,
  onDelete,
  onToast,
  maxReplyLength = 1000,
}: {
  items: RedditNodeData[];
  rootOrder?: "newest" | "oldest";
  signedIn: boolean;
  onRequireLogin: () => void;
  onViewUser?: (target: { id: string; name?: string }) => void;
  onReply: (parentId: string, content: string) => Promise<void>;
  onEdit?: (node: RedditNodeData) => void;
  onDelete?: (node: RedditNodeData) => Promise<void>;
  onToast?: (msg: string) => void;
  maxReplyLength?: number;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [replyingId, setReplyingId] = useState<string>("");
  const [replyDraft, setReplyDraft] = useState("");
  const [replyPreview, setReplyPreview] = useState(false);
  const [replyBusy, setReplyBusy] = useState(false);
  const [confirmDelId, setConfirmDelId] = useState<string>("");
  const [delBusy, setDelBusy] = useState(false);
  const [voteOverrides, setVoteOverrides] = useState<Record<string, { score: number; myVote: number }>>({});
  const [voteBusyId, setVoteBusyId] = useState<string>("");
  const replyInputRef = useRef<HTMLTextAreaElement | null>(null);

  const itemsByVoteTarget = useMemo(() => {
    const map = new Map<string, RedditNodeData>();
    for (const item of items) map.set(item.voteTargetId, item);
    return map;
  }, [items]);

  useEffect(() => {
    return subscribeLiveEvent<{ targetId?: string; score?: number }>("vote", (payload) => {
      const targetId = payload?.targetId;
      if (!targetId || typeof payload.score !== "number") return;
      const base = itemsByVoteTarget.get(targetId);
      if (!base) return;
      setVoteOverrides((prev) => {
        const existing = prev[targetId];
        return {
          ...prev,
          [targetId]: {
            score: payload.score as number,
            myVote: existing ? existing.myVote : base.myVote,
          },
        };
      });
    });
  }, [itemsByVoteTarget]);

  const roots = useMemo(() => buildRedditTree(items, rootOrder), [items, rootOrder]);

  const handleVote = async (node: RedditNodeData, value: 1 | -1) => {
    if (!signedIn) {
      onRequireLogin();
      return;
    }
    if (voteBusyId === node.voteTargetId) return;
    const current = voteOverrides[node.voteTargetId] || { score: node.score, myVote: node.myVote };
    const nextVote = current.myVote === value ? 0 : value;
    const optimisticScore = current.score - current.myVote + nextVote;
    setVoteOverrides((prev) => ({
      ...prev,
      [node.voteTargetId]: { score: optimisticScore, myVote: nextVote },
    }));
    setVoteBusyId(node.voteTargetId);
    try {
      const res = await authenticatedFetch("/api/ai/comments/vote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetId: node.voteTargetId, value: nextVote }),
      });
      if (!res.ok) throw new Error("投票失败");
      const data = await res.json() as { score: number; myVote: number };
      setVoteOverrides((prev) => ({
        ...prev,
        [node.voteTargetId]: { score: data.score, myVote: data.myVote },
      }));
    } catch {
      setVoteOverrides((prev) => ({ ...prev, [node.voteTargetId]: current }));
      onToast?.("投票失败，请稍后重试");
    } finally {
      setVoteBusyId("");
    }
  };

  const openInlineReply = (node: RedditNodeData) => {
    if (!signedIn) {
      onRequireLogin();
      return;
    }
    if (replyingId === node.id) {
      setReplyingId("");
      setReplyDraft("");
      setReplyPreview(false);
      return;
    }
    setCollapsed((prev) => ({ ...prev, [node.id]: false }));
    setReplyingId(node.id);
    setReplyDraft("");
    setReplyPreview(false);
    window.setTimeout(() => replyInputRef.current?.focus(), 30);
  };

  const submitInlineReply = async (parentId: string) => {
    const clean = replyDraft.trim();
    if (!clean || replyBusy) return;
    setReplyBusy(true);
    try {
      await onReply(parentId, clean);
      setReplyingId("");
      setReplyDraft("");
      setReplyPreview(false);
    } finally {
      setReplyBusy(false);
    }
  };

  const handleShare = (node: RedditNodeData) => {
    const snippet = `${node.authorName}：${node.content.slice(0, 120)}`;
    void navigator.clipboard?.writeText(snippet)
      .then(() => onToast?.("已复制评论内容"))
      .catch(() => undefined);
  };

  const renderNode = (node: TreeNode, depth: number) => {
    const isCollapsed = Boolean(collapsed[node.id]);
    const descendants = countDescendants(node);
    const hasChildren = node.children.length > 0;
    const isReplyingHere = replyingId === node.id;
    const hasDownwardBranch = !isCollapsed && (hasChildren || isReplyingHere);
    const vote = voteOverrides[node.voteTargetId] || { score: node.score, myVote: node.myVote };

    return (
      <article
        key={node.id}
        className={`rd-node ${isCollapsed ? "is-collapsed" : ""} ${hasDownwardBranch ? "has-branch" : ""}`}
        data-depth={Math.min(depth, 6)}
      >
        <div className="rd-node-row">
          <div className="rd-gutter">
            {isCollapsed ? (
              <button
                type="button"
                className="rd-collapse-circle is-plus"
                aria-label={`展开 ${node.authorName} 的评论`}
                onClick={() => setCollapsed((p) => ({ ...p, [node.id]: false }))}
              >
                <CirclePlus aria-hidden="true" />
              </button>
            ) : (
              <>
                {onViewUser ? (
                  <button
                    type="button"
                    className="rd-avatar-btn"
                    aria-label={`查看 ${node.authorName} 的个人主页`}
                    onClick={() => onViewUser({ id: node.authorId, name: node.authorName })}
                  >
                    <UserAvatar user={{ id: node.authorId, name: node.authorName }} size={28} />
                  </button>
                ) : (
                  <div className="rd-avatar-static">
                    <UserAvatar user={{ id: node.authorId, name: node.authorName }} size={28} />
                  </div>
                )}

                {hasDownwardBranch && (
                  <>
                    <button
                      type="button"
                      className="rd-trunk-hit"
                      aria-label="收起该条讨论"
                      title="点击收起分支"
                      onClick={() => setCollapsed((p) => ({ ...p, [node.id]: true }))}
                    >
                      <span className="rd-trunk-line" />
                    </button>

                    <button
                      type="button"
                      className="rd-collapse-circle"
                      aria-label="收起该条讨论"
                      title="收起"
                      onClick={() => setCollapsed((p) => ({ ...p, [node.id]: true }))}
                    >
                      <CircleMinus aria-hidden="true" />
                    </button>

                    <span className="rd-trunk-tail" aria-hidden="true" />
                  </>
                )}
              </>
            )}
          </div>

          <div className="rd-main">
            <div className="rd-meta">
              {isCollapsed && (
                <UserAvatar user={{ id: node.authorId, name: node.authorName }} size={20} />
              )}
              {onViewUser ? (
                <button
                  type="button"
                  className="rd-author-btn"
                  onClick={() => onViewUser({ id: node.authorId, name: node.authorName })}
                >
                  <UserDisplayName userId={node.authorId} name={node.authorName} />
                </button>
              ) : (
                <span className="rd-author-name"><UserDisplayName userId={node.authorId} name={node.authorName} /></span>
              )}
              <UserLevelBadge userId={node.authorId} size="xs" />
              {node.isOp && <span className="rd-op-text">原发帖人</span>}
              {node.flairs?.map((f, fi) => (
                <span key={fi} className={`rd-flair is-${f.tone}`}>{f.text}</span>
              ))}
              <span className="rd-dot">·</span>
              <time className="rd-time" dateTime={node.createdAt} title={formatExactTime(node.createdAt)}>
                {formatRelativeTime(node.createdAt)}
              </time>
              {isCollapsed && descendants > 0 && (
                <span className="rd-collapsed-hint">· 已折叠 {descendants} 条回复</span>
              )}
            </div>

            {!isCollapsed && (
              <>
                <div className="rd-body">
                  <CommentMarkdown content={node.content} muted={node.mutedBody} />
                </div>

                <div className="rd-action-row">
                  <div className="rd-vote-group" role="group" aria-label="赞踩投票">
                    <button
                      type="button"
                      className={`rd-vote-btn is-up ${vote.myVote === 1 ? "active" : ""}`}
                      aria-label="赞同"
                      aria-pressed={vote.myVote === 1}
                      onClick={() => void handleVote(node, 1)}
                    >
                      <ArrowBigUp aria-hidden="true" />
                    </button>
                    <span className={`rd-vote-score ${vote.myVote === 1 ? "is-up" : vote.myVote === -1 ? "is-down" : ""}`}>
                      {vote.score}
                    </span>
                    <button
                      type="button"
                      className={`rd-vote-btn is-down ${vote.myVote === -1 ? "active" : ""}`}
                      aria-label="反对"
                      aria-pressed={vote.myVote === -1}
                      onClick={() => void handleVote(node, -1)}
                    >
                      <ArrowBigDown aria-hidden="true" />
                    </button>
                  </div>

                  <button
                    type="button"
                    className={`rd-action-btn ${isReplyingHere ? "is-active" : ""}`}
                    onClick={() => openInlineReply(node)}
                  >
                    <MessageSquare aria-hidden="true" />
                    <span>回复</span>
                  </button>

                  <button
                    type="button"
                    className="rd-action-btn"
                    onClick={() => handleShare(node)}
                  >
                    <Share2 aria-hidden="true" />
                    <span>共享</span>
                  </button>

                  {node.canEdit && onEdit && (
                    <button type="button" className="rd-action-btn" onClick={() => onEdit(node)}>
                      <Pencil aria-hidden="true" />
                      <span>修改</span>
                    </button>
                  )}

                  {node.canDelete && onDelete && (
                    <button
                      type="button"
                      className="rd-action-btn is-danger"
                      disabled={delBusy}
                      onClick={() => setConfirmDelId(node.id)}
                    >
                      <Trash2 aria-hidden="true" />
                      <span>{node.deleteLabel || "删除"}</span>
                    </button>
                  )}
                </div>

                {confirmDelId === node.id && onDelete && (
                  <div className="rd-confirm-bar">
                    <span>{node.deleteConfirmText || "确认删除这条评论？"}</span>
                    <button
                      type="button"
                      className="rd-pill-btn is-danger"
                      disabled={delBusy}
                      onClick={async () => {
                        setDelBusy(true);
                        try {
                          await onDelete(node);
                          setConfirmDelId("");
                        } finally {
                          setDelBusy(false);
                        }
                      }}
                    >
                      确认
                    </button>
                    <button type="button" className="rd-pill-btn" onClick={() => setConfirmDelId("")}>
                      取消
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Nested Children & Inline Reply Box with Reddit Curved L-Connectors */}
        {!isCollapsed && (hasChildren || isReplyingHere) && (
          <div className="rd-children">
            {isReplyingHere && (
              <div className="rd-branch">
                <form
                  className="rd-composer rd-inline-reply"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitInlineReply(node.id);
                  }}
                >
                  {replyPreview ? (
                    <div className="rd-md-preview">
                      {replyDraft.trim() ? (
                        <CommentMarkdown content={replyDraft} />
                      ) : (
                        <span className="rd-md-preview-empty">暂无可预览内容</span>
                      )}
                    </div>
                  ) : (
                    <textarea
                      ref={replyInputRef}
                      rows={2}
                      maxLength={maxReplyLength}
                      disabled={replyBusy}
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      placeholder={`回复 ${node.authorName}…（支持 Markdown）`}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && replyDraft.trim()) {
                          e.preventDefault();
                          void submitInlineReply(node.id);
                        }
                      }}
                    />
                  )}
                  <div className="rd-composer-foot">
                    <div className="rd-composer-left">
                      <span className="rd-composer-chars">{replyDraft.length} / {maxReplyLength}</span>
                      <button
                        type="button"
                        className={`rd-md-toggle ${replyPreview ? "active" : ""}`}
                        onClick={() => setReplyPreview((v) => !v)}
                      >
                        {replyPreview ? "返回编辑" : "预览 Markdown"}
                      </button>
                    </div>
                    <div className="rd-composer-right">
                      <button
                        type="button"
                        className="rd-pill-btn"
                        disabled={replyBusy}
                        onClick={() => {
                          setReplyingId("");
                          setReplyDraft("");
                          setReplyPreview(false);
                        }}
                      >
                        取消
                      </button>
                      <button
                        type="submit"
                        className="rd-pill-btn is-primary"
                        disabled={replyBusy || !replyDraft.trim()}
                      >
                        {replyBusy ? "发送中…" : "回复"}
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            )}

            {node.children.map((child) => (
              <div key={child.id} className="rd-branch">
                {renderNode(child, depth + 1)}
              </div>
            ))}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="rd-tree">
      {roots.map((root) => renderNode(root, 0))}
    </div>
  );
}
