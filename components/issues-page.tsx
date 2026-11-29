"use client";

import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import {
  CheckCircle2, CircleDot, Folder, MessageSquare, Pin, Plus,
  Search, ThumbsUp, X,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { subscribeLiveEvent, subscribeRevalidate } from "../lib/live-events";
import { useApp } from "./app-shell";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import UserLevelBadge from "./user-level-badge";
import ListPagination from "./list-pagination";

export type IssueLabel = "errata" | "wrong_answer" | "missing" | "feature" | "bug" | "other";

export type IssueItem = {
  num: number;
  id: string;
  title: string;
  body?: string;
  bodyPreview?: string;
  label: IssueLabel;
  status: "open" | "closed";
  pinned: boolean;
  bankSlug: string;
  bankCourse: string;
  author: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  closedBy: { id: string; name: string } | null;
  commentCount: number;
  upvoteCount: number;
  upvoted: boolean;
};

type ListResponse = {
  items: IssueItem[];
  total: number;
  page: number;
  pageSize: number;
  openCount: number;
  closedCount: number;
};

export const ISSUE_LABEL_META: Record<IssueLabel, { name: string; tone: string }> = {
  errata: { name: "题目勘误", tone: "amber" },
  wrong_answer: { name: "答案有误", tone: "rose" },
  missing: { name: "缺题补充", tone: "blue" },
  feature: { name: "功能建议", tone: "violet" },
  bug: { name: "Bug 反馈", tone: "red" },
  other: { name: "其他讨论", tone: "slate" },
};

const LABEL_KEYS = Object.keys(ISSUE_LABEL_META) as IssueLabel[];

const timeFormatter = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatIssueTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : timeFormatter.format(date);
}

export default function IssuesPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, courses, pushUrl, replaceUrl, openAccount, openBank, openUserProfile, showToast } = useApp();

  // URL-driven filter & modal state (single source of truth = URL)
  const rawStatus = searchParams?.get("status") || "open";
  const status: "open" | "closed" | "all" =
    rawStatus === "closed" || rawStatus === "all" ? rawStatus : "open";
  const label = searchParams?.get("label") || "all";
  const bankSlug = searchParams?.get("bank") || "";
  const query = searchParams?.get("q") || "";
  const rawPage = Number.parseInt(searchParams?.get("page") || "1", 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const createOpen = searchParams?.get("new") === "1";

  const [queryDraft, setQueryDraft] = useState<string | null>(null);
  const queryInput = queryDraft ?? query;
  const [refreshKey, setRefreshKey] = useState(0);

  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // New Issue form state
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newLabel, setNewLabel] = useState<IssueLabel>("errata");
  const [newBankSlug, setNewBankSlug] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const updateIssueParams = useCallback((
    patch: Record<string, string | number | null | undefined>,
    opts?: { replace?: boolean },
  ) => {
    const next = new URLSearchParams(searchParams ? searchParams.toString() : "");
    for (const [k, v] of Object.entries(patch)) {
      const str = v === null || v === undefined ? "" : String(v).trim();
      if (
        !str
        || (k === "status" && str === "open")
        || (k === "label" && str === "all")
        || (k === "page" && str === "1")
      ) {
        next.delete(k);
      } else {
        next.set(k, str);
      }
    }
    const qs = next.toString();
    const href = qs ? `/issues?${qs}` : "/issues";
    if (opts?.replace) replaceUrl(href, { scroll: false });
    else pushUrl(href, { scroll: false });
  }, [pushUrl, replaceUrl, searchParams]);

  const loadIssues = useCallback((signal?: AbortSignal) => {
    const params = new URLSearchParams();
    params.set("status", status);
    if (label !== "all") params.set("label", label);
    if (bankSlug) params.set("bankSlug", bankSlug);
    if (query) params.set("q", query);
    params.set("page", String(page));

    return fetch(`/api/ai/issues?${params.toString()}`, { signal, cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({})) as ListResponse & { error?: string };
        if (!res.ok) throw new Error(body.error || "加载 Issue 列表失败");
        return body;
      });
  }, [status, label, bankSlug, query, page]);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setLoading(true);
        setError("");
      }
    });
    void loadIssues(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setData(res);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "加载 Issue 列表失败");
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [loadIssues, refreshKey, user?.id]);

  // Silent live sync when issues are created, replied to, upvoted, or closed
  useEffect(() => {
    let inflight: AbortController | null = null;
    const silentReload = () => {
      inflight?.abort();
      const controller = new AbortController();
      inflight = controller;
      void loadIssues(controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) setData(res);
        })
        .catch(() => undefined);
    };
    const unsub = subscribeLiveEvent("issues", silentReload);
    const unsubReval = subscribeRevalidate(silentReload);
    return () => {
      inflight?.abort();
      unsub();
      unsubReval();
    };
  }, [loadIssues]);

  const openCreateModal = () => {
    if (!user) {
      openAccount();
      showToast("请先登录后再提交 Issue");
      return;
    }
    setFormError("");
    if (bankSlug && bankSlug !== "__general__") setNewBankSlug(bankSlug);
    updateIssueParams({ new: "1" });
  };

  const closeCreateModal = () => {
    if (submitting) return;
    updateIssueParams({ new: null });
  };

  const submitCreate = async () => {
    if (!user || submitting) return;
    const cleanTitle = newTitle.trim();
    if (cleanTitle.length < 2) {
      setFormError("请填写至少 2 个字的标题");
      return;
    }
    setSubmitting(true);
    setFormError("");
    try {
      const res = await authenticatedFetch("/api/ai/issues", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: cleanTitle,
          body: newBody.trim(),
          label: newLabel,
          bankSlug: newBankSlug,
        }),
      });
      const body = await res.json().catch(() => ({})) as { issue?: IssueItem; error?: string };
      if (!res.ok || !body.issue) throw new Error(body.error || "提交 Issue 失败");
      setNewTitle("");
      setNewBody("");
      showToast(`已发布 Issue #${body.issue.num}`);
      router.replace(`/issues/${body.issue.num}`);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "提交 Issue 失败");
    } finally {
      setSubmitting(false);
    }
  };

  const toggleUpvote = async (issue: IssueItem, event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    event.preventDefault();
    if (!user) {
      openAccount();
      showToast("登录后可为 Issue 点赞支持");
      return;
    }
    try {
      const res = await authenticatedFetch(`/api/ai/issues/${issue.num}/upvote`, { method: "POST" });
      const body = await res.json().catch(() => ({})) as { upvoted?: boolean; upvoteCount?: number; error?: string };
      if (!res.ok) throw new Error(body.error || "操作失败");
      setData((prev) => (prev ? {
        ...prev,
        items: prev.items.map((item) => (item.id === issue.id
          ? { ...item, upvoted: Boolean(body.upvoted), upvoteCount: body.upvoteCount ?? item.upvoteCount }
          : item)),
      } : prev));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "操作失败");
    }
  };

  const openIssueDetail = (event: MouseEvent<HTMLAnchorElement>, num: number) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    router.push(`/issues/${num}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openCount = data?.openCount ?? 0;
  const closedCount = data?.closedCount ?? 0;

  return (
    <div className="issues-page">
      <div className="issues-container">
        <header className="issues-hero">
          <div className="issues-hero-copy">
            <span className="issues-kicker">
              <CircleDot aria-hidden="true" />
              <span>Issues 反馈与勘误区</span>
            </span>
            <h1>题目勘误、缺题补充与功能建议</h1>
            <p>发现答案有误、题干残缺或有好的功能想法？在这里发个 Issue，管理员与同学们会一起跟进处理。</p>
          </div>
          <button type="button" className="issues-new-btn" onClick={openCreateModal}>
            <Plus aria-hidden="true" />
            <span>新建 Issue</span>
          </button>
        </header>

        <section className="issues-board">
          <div className="issues-toolbar">
            <div className="issues-status-tabs" role="tablist" aria-label="Issue 状态筛选">
              <button
                type="button"
                role="tab"
                aria-selected={status === "open"}
                className={status === "open" ? "active open" : ""}
                onClick={() => updateIssueParams({ status: "open", page: 1 })}
              >
                <CircleDot aria-hidden="true" />
                <span>开放中</span>
                <em>{openCount}</em>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={status === "closed"}
                className={status === "closed" ? "active closed" : ""}
                onClick={() => updateIssueParams({ status: "closed", page: 1 })}
              >
                <CheckCircle2 aria-hidden="true" />
                <span>已解决</span>
                <em>{closedCount}</em>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={status === "all"}
                className={status === "all" ? "active" : ""}
                onClick={() => updateIssueParams({ status: "all", page: 1 })}
              >
                <span>全部</span>
                <em>{openCount + closedCount}</em>
              </button>
            </div>

            <div className="issues-filters">
              <select
                value={label}
                aria-label="按标签筛选"
                onChange={(e) => updateIssueParams({ label: e.target.value, page: 1 })}
              >
                <option value="all">全部标签</option>
                {LABEL_KEYS.map((key) => (
                  <option key={key} value={key}>{ISSUE_LABEL_META[key].name}</option>
                ))}
              </select>

              <select
                value={bankSlug}
                aria-label="按关联题库筛选"
                onChange={(e) => updateIssueParams({ bank: e.target.value || null, page: 1 })}
              >
                <option value="">全部题库</option>
                <option value="__general__">平台通用（未关联题库）</option>
                {courses.map((c) => (
                  <option key={c.slug} value={c.slug}>{c.course}</option>
                ))}
              </select>

              <form
                className="issues-search-box"
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = queryInput.trim();
                  setQueryDraft(null);
                  updateIssueParams({ q: clean || null, page: 1 });
                }}
              >
                <Search aria-hidden="true" />
                <input
                  value={queryInput}
                  onChange={(e) => {
                    const next = e.target.value;
                    setQueryDraft(next);
                    if (!next.trim() && query) {
                      setQueryDraft(null);
                      updateIssueParams({ q: null, page: 1 });
                    }
                  }}
                  placeholder="搜索标题、#编号或题库…"
                />
                {queryInput && (
                  <button
                    type="button"
                    className="issues-search-clear"
                    aria-label="清空搜索"
                    onClick={() => {
                      setQueryDraft(null);
                      updateIssueParams({ q: null, page: 1 });
                    }}
                  >
                    <X aria-hidden="true" />
                  </button>
                )}
              </form>
            </div>
          </div>

          {loading && !data ? (
            <div className="issues-empty">正在加载 Issue 列表…</div>
          ) : error ? (
            <div className="issues-empty">
              <p>{error}</p>
              <button type="button" className="issues-ghost-btn" onClick={() => setRefreshKey((k) => k + 1)}>重试</button>
            </div>
          ) : !data || data.items.length === 0 ? (
            <div className="issues-empty">
              <CircleDot aria-hidden="true" />
              <strong>{status === "open" ? "当前没有待处理的 Issue" : "暂无符合条件的 Issue"}</strong>
              <p>遇到题库错误或有新功能想法，随时点击右上角「新建 Issue」反馈。</p>
              <button type="button" className="issues-new-btn compact" onClick={openCreateModal}>
                <Plus aria-hidden="true" />
                <span>提交第一个 Issue</span>
              </button>
            </div>
          ) : (
            <ul className="issues-list">
              {data.items.map((item) => {
                const meta = ISSUE_LABEL_META[item.label] || ISSUE_LABEL_META.other;
                const href = `/issues/${item.num}`;
                return (
                  <li key={item.id} className={`issue-row ${item.status} ${item.pinned ? "pinned" : ""}`}>
                    <span className={`issue-state-icon ${item.status}`} title={item.status === "open" ? "开放中" : "已解决"}>
                      {item.status === "open" ? <CircleDot aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
                    </span>

                    <div className="issue-row-main">
                      <div className="issue-row-title-line">
                        {item.pinned && (
                          <span className="issue-pin-badge" title="管理员置顶">
                            <Pin aria-hidden="true" />置顶
                          </span>
                        )}
                        <a
                          href={href}
                          className="issue-title-link"
                          onClick={(event) => openIssueDetail(event, item.num)}
                        >
                          {item.title}
                        </a>
                        <span className={`issue-label-pill tone-${meta.tone}`}>{meta.name}</span>
                        {item.bankSlug && item.bankCourse && (
                          <button
                            type="button"
                            className="issue-bank-chip"
                            title={`前往《${item.bankCourse}》`}
                            onClick={() => openBank({ slug: item.bankSlug, course: item.bankCourse })}
                          >
                            <Folder aria-hidden="true" />
                            <span>{item.bankCourse}</span>
                          </button>
                        )}
                      </div>

                      {item.bodyPreview && <p className="issue-row-preview">{item.bodyPreview}</p>}

                      <div className="issue-row-meta">
                        <code className="issue-num">#{item.num}</code>
                        <button
                          type="button"
                          className="issue-author-btn"
                          onClick={() => openUserProfile(item.author)}
                        >
                          <UserAvatar user={item.author} size={17} />
                          <span><UserDisplayName userId={item.author.id} name={item.author.name} /></span>
                          <UserLevelBadge userId={item.author.id} size="xs" />
                        </button>
                        <span>发布于 {formatIssueTime(item.createdAt)}</span>
                        {item.status === "closed" && item.closedBy && (
                          <span>· 已由 <UserDisplayName userId={item.closedBy.id} name={item.closedBy.name} /> 关闭</span>
                        )}
                      </div>
                    </div>

                    <div className="issue-row-stats">
                      <button
                        type="button"
                        className={`issue-upvote-btn ${item.upvoted ? "active" : ""}`}
                        aria-pressed={item.upvoted}
                        title={item.upvoted ? "取消支持" : "同遇到 / 支持"}
                        onClick={(event) => void toggleUpvote(item, event)}
                      >
                        <ThumbsUp aria-hidden="true" />
                        <span>{item.upvoteCount}</span>
                      </button>
                      <a
                        href={href}
                        className="issue-comment-stat"
                        title="查看讨论"
                        onClick={(event) => openIssueDetail(event, item.num)}
                      >
                        <MessageSquare aria-hidden="true" />
                        <span>{item.commentCount}</span>
                      </a>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {data && data.total > data.pageSize && (
            <div className="issues-pagination-wrap">
              <ListPagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(next) => updateIssueParams({ page: next })} />
            </div>
          )}
        </section>
      </div>

      <Dialog
        open={createOpen}
        onClose={closeCreateModal}
        fullWidth
        maxWidth="sm"
        slotProps={{ paper: { className: "soft-dialog issue-create-dialog" } }}
      >
        <DialogTitle>
          <div className="dialog-heading">
            <span className="dialog-icon"><CircleDot /></span>
            <div>
              <strong>新建 Issue</strong>
              <small>提交题目勘误、答案纠错、缺题或平台建议</small>
            </div>
            <button type="button" aria-label="关闭" disabled={submitting} onClick={closeCreateModal}>
              <X />
            </button>
          </div>
        </DialogTitle>
        <DialogContent>
          <div className="issue-form">
            <div className="issue-field">
              <span>问题类型</span>
              <div className="issue-label-picker">
                {LABEL_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={`issue-label-option tone-${ISSUE_LABEL_META[key].tone} ${newLabel === key ? "active" : ""}`}
                    onClick={() => setNewLabel(key)}
                  >
                    {ISSUE_LABEL_META[key].name}
                  </button>
                ))}
              </div>
            </div>

            <label className="issue-field">
              <span>关联题库（选填）</span>
              <select
                value={newBankSlug}
                disabled={submitting}
                onChange={(e) => setNewBankSlug(e.target.value)}
              >
                <option value="">平台通用（不关联具体题库）</option>
                {courses.map((c) => (
                  <option key={c.slug} value={c.slug}>{c.course}（{c.questionCount} 题）</option>
                ))}
              </select>
            </label>

            <label className="issue-field">
              <span>标题 *</span>
              <input
                value={newTitle}
                maxLength={120}
                disabled={submitting}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="简明描述问题，例如：园林艺术概论第 18 题答案有误"
              />
            </label>

            <label className="issue-field">
              <span>详细说明</span>
              <textarea
                rows={5}
                maxLength={4000}
                disabled={submitting}
                value={newBody}
                onChange={(e) => setNewBody(e.target.value)}
                placeholder="可粘贴原题题干、你认为的正确答案或复现步骤，方便管理员快速核对修改…"
              />
            </label>

            {formError && <p className="auth-error" role="alert">{formError}</p>}

            <div className="issue-form-actions">
              <button type="button" className="issues-ghost-btn" disabled={submitting} onClick={() => setCreateOpen(false)}>
                取消
              </button>
              <button type="button" className="issues-new-btn compact" disabled={submitting} onClick={() => void submitCreate()}>
                {submitting ? "提交中…" : "发布 Issue"}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
