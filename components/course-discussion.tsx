"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Flame, MessageSquare, Upload } from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { subscribeLiveEvent, subscribeRevalidate } from "../lib/live-events";
import { useApp } from "./app-shell";
import RedditThread, { type RedditFlair, type RedditNodeData } from "./reddit-thread";
import CommentMarkdown from "./comment-markdown";

type CourseComment = {
  id: string;
  parentId?: string | null;
  authorId: string;
  authorName: string;
  content: string;
  createdAt: string;
  score?: number;
  myVote?: number;
};

type ExamReport = {
  id: string;
  slug: string;
  userId: string;
  userName: string;
  verdict: "red" | "black";
  hitRate: number | null;
  semester: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  score?: number;
  myVote?: number;
};

type BankRedBlackResponse = {
  slug: string;
  board: "red" | "black" | "mixed" | "none";
  redCount: number;
  blackCount: number;
  totalCount: number;
  redRatio: number;
  blackRatio: number;
  avgHitRate: number | null;
  reports: ExamReport[];
  myReport: ExamReport | null;
};

type CommentPage = {
  comments: CourseComment[];
  total: number;
  hasMore: boolean;
  nextCursor: string | null;
};

const HIT_RATE_PRESETS: Array<{ value: number | null; label: string }> = [
  { value: 95, label: "95% 全原题" },
  { value: 80, label: "80% 大多原题" },
  { value: 60, label: "60% 六成原题" },
  { value: 35, label: "35% 新题多" },
  { value: 15, label: "15% 换新题" },
  { value: null, label: "不预估" },
];

export default function CourseDiscussion({
  slug,
  courseName,
  onViewUser,
  onUploadNew,
}: {
  slug: string;
  courseName: string;
  onViewUser: (target: { id: string; name?: string }) => void;
  onUploadNew: () => void;
}) {
  const { user, openAccount, showToast } = useApp();
  const [rb, setRb] = useState<BankRedBlackResponse | null>(null);
  const [comments, setComments] = useState<CourseComment[]>([]);
  const [commentsTotal, setCommentsTotal] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState<"all" | "reports" | "comments">("all");

  // Top-level composer state
  const [draft, setDraft] = useState("");
  const [previewMd, setPreviewMd] = useState(false);
  const [attachReport, setAttachReport] = useState(false);
  const [verdict, setVerdict] = useState<"red" | "black">("red");
  const [hitRate, setHitRate] = useState<number | null>(80);
  const [semester, setSemester] = useState("2026秋");
  const [busy, setBusy] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const commentsEndpoint = `/api/ai/banks/${encodeURIComponent(slug)}/comments`;
  const rbEndpoint = `/api/ai/banks/${encodeURIComponent(slug)}/red-black`;

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      authenticatedFetch(rbEndpoint, { signal: controller.signal, cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<BankRedBlackResponse>) : null))
        .catch(() => null),
      authenticatedFetch(`${commentsEndpoint}?limit=100`, { signal: controller.signal, cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<CommentPage>) : null))
        .catch(() => null),
    ])
      .then(([rbData, commentData]) => {
        if (controller.signal.aborted) return;
        if (rbData) setRb(rbData);
        if (commentData) {
          setComments(commentData.comments);
          setCommentsTotal(commentData.total);
          setCursor(commentData.nextCursor);
          setHasMore(commentData.hasMore);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [rbEndpoint, commentsEndpoint, refresh, user?.id]);

  useEffect(() => {
    const unsub = subscribeLiveEvent<{ slug?: string }>("course_discussion", (payload) => {
      if (!payload?.slug || payload.slug === slug || payload.slug === "*") {
        setRefresh((n) => n + 1);
      }
    });
    const unsubReval = subscribeRevalidate(() => setRefresh((n) => n + 1));
    return () => {
      unsub();
      unsubReval();
    };
  }, [slug]);

  const openReportComposer = (presetVerdict?: "red" | "black") => {
    if (!user) {
      showToast("请先登录后再提交考情或留言");
      openAccount();
      return;
    }
    setAttachReport(true);
    if (rb?.myReport) {
      setVerdict(rb.myReport.verdict);
      setHitRate(rb.myReport.hitRate);
      setSemester(rb.myReport.semester || "2026秋");
      setDraft(rb.myReport.note || "");
    } else if (presetVerdict) {
      setVerdict(presetVerdict);
      setHitRate(presetVerdict === "red" ? 80 : 35);
    }
    window.setTimeout(() => textareaRef.current?.focus(), 40);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) {
      openAccount();
      return;
    }
    if (busy) return;

    if (attachReport) {
      setBusy(true);
      try {
        const res = await authenticatedFetch("/api/ai/red-black/reports", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            slug,
            verdict,
            hitRate,
            semester: semester.trim(),
            note: draft.trim().slice(0, 300),
          }),
        });
        const payload = await res.json().catch(() => ({})) as { error?: string };
        if (!res.ok) throw new Error(payload.error || "提交考情失败");
        showToast(rb?.myReport ? "已更新你的考情评价" : "已发布考情评价");
        setDraft("");
        setPreviewMd(false);
        setAttachReport(false);
        setRefresh((n) => n + 1);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "提交考情失败");
      } finally {
        setBusy(false);
      }
      return;
    }

    const content = draft.trim();
    if (!content) return;
    setBusy(true);
    try {
      const res = await authenticatedFetch(commentsEndpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content }),
      });
      const payload = await res.json().catch(() => ({})) as { comment?: CourseComment; error?: string };
      if (!res.ok || !payload.comment) throw new Error(payload.error || "发布留言失败");
      setComments((prev) => [payload.comment!, ...prev]);
      setCommentsTotal((n) => n + 1);
      setDraft("");
      setPreviewMd(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "发布留言失败");
    } finally {
      setBusy(false);
    }
  };

  const handleInlineReply = async (parentId: string, content: string) => {
    const res = await authenticatedFetch(commentsEndpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content, parentId }),
    });
    const payload = await res.json().catch(() => ({})) as { comment?: CourseComment; error?: string };
    if (!res.ok || !payload.comment) {
      showToast(payload.error || "回复失败");
      throw new Error(payload.error || "回复失败");
    }
    setComments((prev) => [...prev, payload.comment!]);
    setCommentsTotal((n) => n + 1);
  };

  const handleWithdrawMyReport = async () => {
    if (!user || !rb?.myReport || busy) return;
    setBusy(true);
    try {
      const res = await authenticatedFetch(`/api/ai/red-black/reports/${encodeURIComponent(slug)}`, { method: "DELETE" });
      const payload = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(payload.error || "撤回失败");
      showToast("已撤回你的红黑榜考情");
      setAttachReport(false);
      setDraft("");
      setRefresh((n) => n + 1);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "撤回失败");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteNode = async (node: RedditNodeData) => {
    if (node.id.startsWith("rep:")) {
      const reportId = node.id.slice(4);
      const isMine = user?.id === node.authorId;
      if (isMine) {
        await handleWithdrawMyReport();
        return;
      }
      const res = await authenticatedFetch(`/api/ai/red-black/admin/reports/${encodeURIComponent(reportId)}`, { method: "DELETE" });
      const payload = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) {
        showToast(payload.error || "删除失败");
        return;
      }
      showToast("已删除该条考情");
      setRefresh((n) => n + 1);
      return;
    }

    const commentId = node.id.startsWith("cmt:") ? node.id.slice(4) : node.id;
    const res = await authenticatedFetch(`${commentsEndpoint}/${encodeURIComponent(commentId)}`, { method: "DELETE" });
    const payload = await res.json().catch(() => ({})) as { error?: string };
    if (!res.ok) {
      showToast(payload.error || "删除失败");
      return;
    }
    setComments((prev) => prev.filter((c) => c.id !== commentId));
    setCommentsTotal((n) => Math.max(0, n - 1));
  };

  const loadMoreComments = async () => {
    if (!cursor || busy) return;
    setBusy(true);
    try {
      const res = await authenticatedFetch(`${commentsEndpoint}?limit=100&before=${encodeURIComponent(cursor)}`, { cache: "no-store" });
      const data = await res.json() as CommentPage & { error?: string };
      if (!res.ok) throw new Error(data.error || "加载失败");
      setComments((prev) => [...prev, ...data.comments.filter((c) => !prev.some((x) => x.id === c.id))]);
      setCommentsTotal(data.total);
      setCursor(data.nextCursor);
      setHasMore(data.hasMore);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "加载失败");
    } finally {
      setBusy(false);
    }
  };

  const reports = useMemo(() => rb?.reports || [], [rb?.reports]);
  const totalItems = reports.length + commentsTotal;

  // Build unified RedditNodeData array so replies under Red/Black reports nest with curved branches!
  const threadItems = useMemo<RedditNodeData[]>(() => {
    const reportNodes: RedditNodeData[] = reports.map((rep) => {
      const flairs: RedditFlair[] = [
        {
          text: `${rep.verdict === "red" ? "红榜" : "黑榜"}${rep.hitRate !== null ? ` · 约 ${rep.hitRate}%` : ""}`,
          tone: rep.verdict,
        },
      ];
      if (rep.semester) flairs.push({ text: rep.semester, tone: "sem" });
      const isMine = user?.id === rep.userId;
      return {
        id: `rep:${rep.id}`,
        parentId: null,
        voteTargetId: `rep:${rep.id}`,
        authorId: rep.userId,
        authorName: rep.userName,
        content: rep.note?.trim()
          || (rep.verdict === "red"
            ? "标记为红榜：期末大部分为题库原题。"
            : "标记为黑榜：期末题库外新题较多，建议结合课件复习。"),
        mutedBody: !rep.note?.trim(),
        createdAt: rep.updatedAt || rep.createdAt,
        score: rep.score ?? 0,
        myVote: rep.myVote ?? 0,
        flairs,
        canEdit: isMine,
        canDelete: isMine || Boolean(user?.isAdmin),
        deleteLabel: isMine ? "撤回" : "删除",
        deleteConfirmText: isMine ? "确认撤回你的考情评价？" : "确认删除该条考情？",
      };
    });

    const commentNodes: RedditNodeData[] = comments.map((c) => ({
      id: `cmt:${c.id}`,
      parentId: c.parentId || null,
      voteTargetId: `cmt:${c.id}`,
      authorId: c.authorId,
      authorName: c.authorName,
      content: c.content,
      createdAt: c.createdAt,
      score: c.score ?? 0,
      myVote: c.myVote ?? 0,
      canDelete: user?.id === c.authorId,
    }));

    if (filter === "reports") {
      // Include reports AND all nested replies hanging under reports
      const reportIds = new Set(reportNodes.map((r) => r.id));
      const allowed = new Set(reportIds);
      let grown = true;
      while (grown) {
        grown = false;
        for (const c of commentNodes) {
          if (c.parentId && allowed.has(c.parentId) && !allowed.has(c.id)) {
            allowed.add(c.id);
            grown = true;
          }
        }
      }
      return [...reportNodes, ...commentNodes.filter((c) => allowed.has(c.id))];
    }

    if (filter === "comments") {
      return commentNodes.filter((c) => !c.parentId || !c.parentId.startsWith("rep:"));
    }

    return [...reportNodes, ...commentNodes];
  }, [reports, comments, filter, user?.id, user?.isAdmin]);

  const boardText = !rb || rb.board === "none"
    ? "暂无考情评分"
    : rb.board === "red"
      ? "红榜 · 期末原题多"
      : rb.board === "black"
        ? "黑榜 · 期末新题多"
        : "红黑票数持平";

  return (
    <section className="bank-discussion-card rd-section" aria-label={`《${courseName}》课程讨论与红黑考情`}>
      <div className="rd-section-head">
        <h2 className="rd-section-title">
          <MessageSquare aria-hidden="true" />
          <span>课程讨论与红黑考情</span>
          <span className="rd-count-pill">{totalItems}</span>
        </h2>
      </div>

      {/* Embedded Course Red/Black Bar */}
      <div className="rd-rb-strip">
        <div className="rd-rb-metrics">
          <span className={`rd-rb-verdict is-${rb?.board || "none"}`}>
            <i aria-hidden="true" />
            <span>{boardText}</span>
          </span>
          {rb && rb.totalCount > 0 && (
            <>
              <div className="rd-rb-bar-wrap">
                <div className="rd-rb-bar" aria-hidden="true">
                  <span className="rd-rb-bar-red" style={{ width: `${rb.redRatio}%` }} />
                  <span className="rd-rb-bar-black" style={{ width: `${rb.blackRatio}%` }} />
                </div>
                <span className="rd-rb-stat">
                  红 {rb.redCount} / 黑 {rb.blackCount}
                </span>
              </div>
              {rb.avgHitRate !== null && (
                <span className="rd-rb-stat">
                  预估原题率 <strong>{rb.avgHitRate}%</strong>
                </span>
              )}
            </>
          )}
        </div>
        <div className="rd-rb-actions">
          <button type="button" className="rd-pill-btn" onClick={() => openReportComposer("red")}>
            <Flame aria-hidden="true" />
            <span>{rb?.myReport ? "修改我的考情" : "投红 / 黑榜"}</span>
          </button>
          {rb?.board === "black" && (
            <button type="button" className="rd-pill-btn" onClick={onUploadNew}>
              <Upload aria-hidden="true" />
              <span>补充新题</span>
            </button>
          )}
        </div>
      </div>

      {/* Top-Level Reddit Pill Composer */}
      {user ? (
        <form className="rd-composer" onSubmit={handleSubmit}>
          {previewMd ? (
            <div className="rd-md-preview">
              {draft.trim() ? <CommentMarkdown content={draft} /> : <span className="rd-md-preview-empty">暂无可预览内容</span>}
            </div>
          ) : (
            <textarea
              ref={textareaRef}
              rows={attachReport ? 3 : 2}
              maxLength={attachReport ? 300 : 1000}
              value={draft}
              disabled={busy}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                attachReport
                  ? "补充考试情况（选填，支持 Markdown，例如：单选判断大多为原题…）"
                  : `加入《${courseName}》讨论，分享复习心得、给分情况或考情…（支持 Markdown）`
              }
            />
          )}

          {attachReport && (
            <div className="rd-composer-rb-box">
              <div className="rd-rb-toggle-row" role="radiogroup" aria-label="选择红榜或黑榜">
                <button
                  type="button"
                  role="radio"
                  aria-checked={verdict === "red"}
                  className={`rd-rb-choice is-red ${verdict === "red" ? "active" : ""}`}
                  onClick={() => {
                    setVerdict("red");
                    if (hitRate !== null && hitRate < 50) setHitRate(80);
                  }}
                >
                  红榜 · 原题率高
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={verdict === "black"}
                  className={`rd-rb-choice is-black ${verdict === "black" ? "active" : ""}`}
                  onClick={() => {
                    setVerdict("black");
                    if (hitRate !== null && hitRate > 50) setHitRate(35);
                  }}
                >
                  黑榜 · 新题较多
                </button>
                <input
                  className="rd-rb-semester-input"
                  maxLength={24}
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  placeholder="学期如2026秋"
                  aria-label="考试学期"
                />
              </div>
              <div className="rd-rb-presets">
                {HIT_RATE_PRESETS.map((preset) => (
                  <button
                    key={String(preset.value)}
                    type="button"
                    className={`rd-rb-preset ${hitRate === preset.value ? "active" : ""}`}
                    onClick={() => setHitRate(preset.value)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="rd-composer-foot">
            <div className="rd-composer-left">
              <button
                type="button"
                className={`rd-pill-btn ${attachReport ? "is-active-toggle" : ""}`}
                disabled={busy}
                onClick={() => {
                  if (attachReport) setAttachReport(false);
                  else openReportComposer();
                }}
              >
                <Flame aria-hidden="true" />
                <span>{attachReport ? "已附带红黑考情" : "附带红黑考情"}</span>
              </button>
              <span className="rd-composer-chars">
                {draft.length} / {attachReport ? 300 : 1000}
              </span>
              <button
                type="button"
                className={`rd-md-toggle ${previewMd ? "active" : ""}`}
                onClick={() => setPreviewMd((v) => !v)}
              >
                {previewMd ? "返回编辑" : "预览 Markdown"}
              </button>
            </div>
            <div className="rd-composer-right">
              {attachReport && rb?.myReport && (
                <button
                  type="button"
                  className="rd-pill-btn is-danger"
                  disabled={busy}
                  onClick={() => void handleWithdrawMyReport()}
                >
                  撤回考情
                </button>
              )}
              {attachReport && (
                <button
                  type="button"
                  className="rd-pill-btn"
                  disabled={busy}
                  onClick={() => setAttachReport(false)}
                >
                  取消
                </button>
              )}
              <button
                type="submit"
                className="rd-pill-btn is-primary"
                disabled={busy || (!attachReport && !draft.trim())}
              >
                {busy ? "发送中…" : attachReport ? (rb?.myReport ? "保存考情" : "发布考情") : "评论"}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="rd-guest-bar">
          <span>登录后可发表课程留言，或为本课提交红黑榜考情评价</span>
          <button type="button" className="rd-pill-btn is-primary" onClick={openAccount}>
            登录 / 注册
          </button>
        </div>
      )}

      {/* Filter Chips */}
      <div className="rd-filter-row" role="tablist" aria-label="讨论筛选">
        <button
          type="button"
          role="tab"
          aria-selected={filter === "all"}
          className={`rd-filter-chip ${filter === "all" ? "active" : ""}`}
          onClick={() => setFilter("all")}
        >
          全部 <span>{totalItems}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === "reports"}
          className={`rd-filter-chip ${filter === "reports" ? "active" : ""}`}
          onClick={() => setFilter("reports")}
        >
          红黑考情 <span>{reports.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === "comments"}
          className={`rd-filter-chip ${filter === "comments" ? "active" : ""}`}
          onClick={() => setFilter("comments")}
        >
          普通留言 <span>{commentsTotal}</span>
        </button>
      </div>

      {/* Nested Curved-Branch Reddit Thread */}
      {loading ? (
        <div className="rd-empty">正在加载讨论与考情…</div>
      ) : threadItems.length === 0 ? (
        <div className="rd-empty">
          {filter === "reports"
            ? "暂无红黑榜考情，考完试的同学欢迎来分享原题率。"
            : "还没有讨论，来发表第一条留言或考情吧。"}
        </div>
      ) : (
        <RedditThread
          items={threadItems}
          rootOrder="newest"
          signedIn={Boolean(user)}
          onRequireLogin={openAccount}
          onViewUser={onViewUser}
          onReply={handleInlineReply}
          onEdit={() => openReportComposer()}
          onDelete={handleDeleteNode}
          onToast={showToast}
        />
      )}

      {hasMore && (filter === "all" || filter === "comments") && (
        <button
          type="button"
          className="rd-pill-btn rd-load-more"
          disabled={busy}
          onClick={() => void loadMoreComments()}
        >
          {busy ? "加载中…" : "查看更多留言"}
        </button>
      )}
    </section>
  );
}
