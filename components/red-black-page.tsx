"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useApp } from "./app-shell";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import UserLevelBadge from "./user-level-badge";
import { authenticatedFetch } from "../lib/authenticated-fetch";

export type ExamReport = {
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
};

export type BoardBankItem = {
  slug: string;
  course: string;
  questionCount: number;
  board: "red" | "black" | "mixed";
  redCount: number;
  blackCount: number;
  totalCount: number;
  redRatio: number;
  blackRatio: number;
  avgHitRate: number | null;
  latestAt: string;
  recentReports: ExamReport[];
  myReport: ExamReport | null;
};

export type RedBlackResponse = {
  summary: {
    redBanks: number;
    blackBanks: number;
    mixedBanks: number;
    totalReports: number;
  };
  redList: BoardBankItem[];
  blackList: BoardBankItem[];
  mixedList: BoardBankItem[];
  bankBadges: Record<string, { board: "red" | "black" | "mixed"; redCount: number; blackCount: number; avgHitRate: number | null }>;
};

type BoardTab = "all" | "red" | "black" | "mixed";
type SortKey = "votes" | "hitRate" | "latest";

const PAGE_SIZE = 10;
const DESKTOP_MQ = "(min-width: 861px)";

function subscribeDesktop(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia(DESKTOP_MQ);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function getDesktopSnap() {
  return typeof window !== "undefined" && window.matchMedia(DESKTOP_MQ).matches;
}

function getDesktopServerSnap() {
  return true;
}

const HIT_RATE_PRESETS: Array<{ value: number | null; label: string }> = [
  { value: 95, label: "95% 几乎全原题" },
  { value: 80, label: "80% 大部分原题" },
  { value: 60, label: "60% 六成左右" },
  { value: 35, label: "35% 新题较多" },
  { value: 15, label: "15% 基本换新题" },
  { value: null, label: "暂不预估" },
];

function formatShortDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function boardLabel(board: "red" | "black" | "mixed"): string {
  if (board === "red") return "红榜";
  if (board === "black") return "黑榜";
  return "分歧";
}

function buildPageNumbers(current: number, total: number): Array<number | "..."> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: Array<number | "..."> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("...");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("...");
  pages.push(total);
  return pages;
}

export default function RedBlackPage() {
  const { user, courses, goLibrary, openBank, openAccount, openUpload, showToast } = useApp();
  const isDesktop = useSyncExternalStore(subscribeDesktop, getDesktopSnap, getDesktopServerSnap);
  const [data, setData] = useState<RedBlackResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [tab, setTab] = useState<BoardTab>("all");
  const [sortBy, setSortBy] = useState<SortKey>("votes");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [expandedSlug, setExpandedSlug] = useState<string>("");
  const [scrolledDown, setScrolledDown] = useState(false);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  // Submit / edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [courseFilter, setCourseFilter] = useState("");
  const [selectedSlug, setSelectedSlug] = useState("");
  const [verdict, setVerdict] = useState<"red" | "black">("red");
  const [hitRate, setHitRate] = useState<number | null>(80);
  const [semester, setSemester] = useState("2026秋");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/ai/red-black", { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<RedBlackResponse>) : null))
      .then((payload) => {
        if (!controller.signal.aborted && payload) setData(payload);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [refreshTick, user?.id]);

  const allItems = useMemo(() => {
    if (!data) return [] as BoardBankItem[];
    return [
      ...data.redList.map((i) => ({ ...i, board: "red" as const })),
      ...data.blackList.map((i) => ({ ...i, board: "black" as const })),
      ...data.mixedList.map((i) => ({ ...i, board: "mixed" as const })),
    ];
  }, [data]);

  const myReportsBySlug = useMemo(() => {
    const map = new Map<string, ExamReport>();
    for (const item of allItems) {
      if (item.myReport) map.set(item.slug, item.myReport);
    }
    return map;
  }, [allItems]);

  const counts = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const match = (item: BoardBankItem) => !q || item.course.toLowerCase().includes(q);
    const red = (data?.redList || []).filter(match).length;
    const black = (data?.blackList || []).filter(match).length;
    const mixed = (data?.mixedList || []).filter(match).length;
    return { all: red + black + mixed, red, black, mixed };
  }, [data, keyword]);

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    let list = allItems;
    if (tab !== "all") list = list.filter((item) => item.board === tab);
    if (q) list = list.filter((item) => item.course.toLowerCase().includes(q));

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === "hitRate") {
        const ra = a.avgHitRate ?? -1;
        const rb = b.avgHitRate ?? -1;
        if (rb !== ra) return rb - ra;
        return b.totalCount - a.totalCount;
      }
      if (sortBy === "latest") {
        return String(b.latestAt || "").localeCompare(String(a.latestAt || ""));
      }
      if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount;
      if (b.redRatio !== a.redRatio) return b.redRatio - a.redRatio;
      return String(b.latestAt || "").localeCompare(String(a.latestAt || ""));
    });
    return sorted;
  }, [allItems, tab, keyword, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageStart = isDesktop ? 0 : (safePage - 1) * PAGE_SIZE;
  const displayItems = isDesktop
    ? filteredItems
    : filteredItems.slice(pageStart, pageStart + PAGE_SIZE);

  const modalCourses = useMemo(() => {
    const k = courseFilter.trim().toLowerCase();
    return k ? courses.filter((c) => c.course.toLowerCase().includes(k)) : courses;
  }, [courses, courseFilter]);

  const openReportModal = (presetSlug = "", presetVerdict?: "red" | "black") => {
    if (!user) {
      showToast("请先登录后再提交考情反馈");
      openAccount();
      return;
    }
    const slug = presetSlug || courses[0]?.slug || "";
    setSelectedSlug(slug);
    setCourseFilter("");
    const existing = slug ? myReportsBySlug.get(slug) : undefined;
    if (existing) {
      setVerdict(existing.verdict);
      setHitRate(existing.hitRate);
      setSemester(existing.semester || "2026秋");
      setNote(existing.note || "");
    } else {
      const nextVerdict = presetVerdict || "red";
      setVerdict(nextVerdict);
      setHitRate(nextVerdict === "red" ? 80 : 35);
      setSemester("2026秋");
      setNote("");
    }
    setModalOpen(true);
  };

  const handleSelectSlugChange = (nextSlug: string) => {
    setSelectedSlug(nextSlug);
    const existing = myReportsBySlug.get(nextSlug);
    if (existing) {
      setVerdict(existing.verdict);
      setHitRate(existing.hitRate);
      setSemester(existing.semester || "2026秋");
      setNote(existing.note || "");
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedSlug) {
      showToast("请选择要反馈的课程题库");
      return;
    }
    setSubmitting(true);
    try {
      const res = await authenticatedFetch("/api/ai/red-black/reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: selectedSlug,
          verdict,
          hitRate,
          semester: semester.trim(),
          note: note.trim(),
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || "提交失败，请稍后重试");
      showToast(myReportsBySlug.has(selectedSlug) ? "已更新你的考情反馈" : "已提交考情反馈");
      setModalOpen(false);
      setRefreshTick((n) => n + 1);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "提交失败");
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async () => {
    if (!selectedSlug || !myReportsBySlug.has(selectedSlug)) return;
    setWithdrawing(true);
    try {
      const res = await authenticatedFetch(`/api/ai/red-black/reports/${encodeURIComponent(selectedSlug)}`, {
        method: "DELETE",
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || "撤回失败");
      showToast("已撤回你的考情反馈");
      setModalOpen(false);
      setRefreshTick((n) => n + 1);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "撤回失败");
    } finally {
      setWithdrawing(false);
    }
  };

  const handleAdminDeleteReport = async (reportId: string) => {
    if (!user?.isAdmin) return;
    if (!window.confirm("确认删除这条考情反馈吗？")) return;
    try {
      const res = await authenticatedFetch(`/api/ai/red-black/admin/reports/${encodeURIComponent(reportId)}`, {
        method: "DELETE",
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload?.error || "删除失败");
      showToast("已删除该条反馈");
      setRefreshTick((n) => n + 1);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "删除失败");
    }
  };

  const switchTab = (next: BoardTab) => {
    setTab(next);
    setPage(1);
    setExpandedSlug("");
    if (scrollBodyRef.current) scrollBodyRef.current.scrollTop = 0;
  };

  return (
    <div className="rb-page">
      <div className="rb-container">
        <div className="rb-topbar">
          <div className="rb-topbar-left">
            <button type="button" className="profile-back-btn" onClick={goLibrary}>
              <ArrowLeft aria-hidden="true" />
              <span>返回题库</span>
            </button>
            <div className="rb-heading">
              <h1>期末红黑榜</h1>
              {data && (
                <span className="rb-summary-line">
                  红榜 {data.summary.redBanks} · 黑榜 {data.summary.blackBanks}
                  {data.summary.mixedBanks > 0 ? ` · 分歧 ${data.summary.mixedBanks}` : ""}
                  {" · "}共 {data.summary.totalReports} 条考情
                </span>
              )}
            </div>
          </div>

          <button type="button" className="rb-primary-btn" onClick={() => openReportModal()}>
            <Plus aria-hidden="true" />
            <span>反馈考情</span>
          </button>
        </div>

        <section className="rb-surface" aria-label="红黑榜列表">
          <div className="rb-filter-bar">
            <div className="rb-tabs" role="tablist" aria-label="榜单分类">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "all"}
                className={tab === "all" ? "is-active" : ""}
                onClick={() => switchTab("all")}
              >
                全部<span>{counts.all}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "red"}
                className={tab === "red" ? "is-active is-red" : ""}
                onClick={() => switchTab("red")}
              >
                红榜（原题多）<span>{counts.red}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "black"}
                className={tab === "black" ? "is-active is-black" : ""}
                onClick={() => switchTab("black")}
              >
                黑榜（新题多）<span>{counts.black}</span>
              </button>
              {counts.mixed > 0 && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "mixed"}
                  className={tab === "mixed" ? "is-active" : ""}
                  onClick={() => switchTab("mixed")}
                >
                  分歧<span>{counts.mixed}</span>
                </button>
              )}
            </div>

            <div className="rb-filter-right">
              <select
                className="rb-sort-select"
                aria-label="排序方式"
                value={sortBy}
                onChange={(event) => {
                  setSortBy(event.target.value as SortKey);
                  setPage(1);
                }}
              >
                <option value="votes">按反馈数</option>
                <option value="hitRate">按预估原题率</option>
                <option value="latest">按最近更新</option>
              </select>

              <label className="rb-search">
                <Search aria-hidden="true" />
                <input
                  value={keyword}
                  onChange={(event) => {
                    setKeyword(event.target.value);
                    setPage(1);
                  }}
                  placeholder="搜索课程…"
                />
              </label>
            </div>
          </div>

          {loading ? (
            <div className="rb-state-box" role="status">加载中…</div>
          ) : displayItems.length === 0 ? (
            <div className="rb-state-box">
              <p>{keyword.trim() ? "没有匹配的课程记录" : "当前分类下还没有考情记录"}</p>
              <button
                type="button"
                className="rb-secondary-btn"
                onClick={() => openReportModal("", tab === "black" ? "black" : "red")}
              >
                提交第一条反馈
              </button>
            </div>
          ) : (
            <>
              <div
                className="rb-scroll-body"
                ref={scrollBodyRef}
                onScroll={(e) => {
                  setScrolledDown(e.currentTarget.scrollTop > 140);
                }}
              >
                <div className="rb-table-head" aria-hidden="true">
                  <span className="col-rank">#</span>
                  <span className="col-course">课程</span>
                  <span className="col-verdict">判定</span>
                  <span className="col-ratio">票比 / 原题率</span>
                  <span className="col-note">最新考情</span>
                  <span className="col-ops">操作</span>
                </div>

                <ul className="rb-list">
                  {displayItems.map((item, idx) => {
                    const rank = pageStart + idx + 1;
                    const isOpen = expandedSlug === item.slug;
                    const latestNote = item.recentReports.find((r) => r.note?.trim())?.note?.trim() || "";
                    return (
                      <li key={item.slug} className={`rb-row ${isOpen ? "is-expanded" : ""}`}>
                        <div className="rb-row-main">
                          <span className="col-rank rb-rank-num">{String(rank).padStart(2, "0")}</span>

                          <div className="col-course rb-course-cell">
                            <button
                              type="button"
                              className="rb-course-name"
                              onClick={() => openBank({ slug: item.slug, course: item.course })}
                            >
                              {item.course}
                            </button>
                            <span className="rb-course-meta">
                              {item.questionCount} 题 · {item.totalCount} 票
                              {item.latestAt ? ` · ${formatShortDate(item.latestAt)}` : ""}
                            </span>
                          </div>

                          <div className="col-verdict">
                            <span className={`rb-status is-${item.board}`}>
                              <i aria-hidden="true" />
                              {boardLabel(item.board)}
                            </span>
                          </div>

                          <div className="col-ratio rb-ratio-cell">
                            <div className="rb-ratio-top">
                              <strong>{item.avgHitRate !== null ? `${item.avgHitRate}%` : "—"}</strong>
                              <span>
                                红 {item.redCount} / 黑 {item.blackCount}
                              </span>
                            </div>
                            <div className="rb-bar" aria-hidden="true">
                              <span className="rb-bar-red" style={{ width: `${item.redRatio}%` }} />
                              <span className="rb-bar-black" style={{ width: `${item.blackRatio}%` }} />
                            </div>
                          </div>

                          <div className="col-note rb-note-preview">
                            {item.recentReports.length > 0 ? (
                              <button
                                type="button"
                                className="rb-expand-link"
                                onClick={() => setExpandedSlug(isOpen ? "" : item.slug)}
                              >
                                <span className="rb-note-snippet">
                                  {latestNote || `查看 ${item.recentReports.length} 条考情记录`}
                                </span>
                                <span className="rb-expand-count">
                                  {item.recentReports.length} 条
                                  {isOpen ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
                                </span>
                              </button>
                            ) : (
                              <span className="rb-note-empty">—</span>
                            )}
                          </div>

                          <div className="col-ops rb-ops-cell">
                            <button
                              type="button"
                              className="rb-row-btn"
                              onClick={() => openReportModal(item.slug, item.board === "black" ? "black" : "red")}
                            >
                              {item.myReport ? "改评" : "反馈"}
                            </button>
                            {item.board === "black" && (
                              <button
                                type="button"
                                className="rb-row-btn rb-row-btn-subtle"
                                title="上传新题补充该题库"
                                onClick={() => openUpload(item.course, item.slug)}
                              >
                                <Upload aria-hidden="true" />
                                <span>补题</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {isOpen && item.recentReports.length > 0 && (
                          <div className="rb-drawer">
                            <ul className="rb-drawer-list">
                              {item.recentReports.map((rep) => (
                                <li key={rep.id} className="rb-drawer-item">
                                  <div className="rb-drawer-meta">
                                    <span className="rb-author">
                                      <UserAvatar user={{ id: rep.userId, name: rep.userName }} size={18} />
                                      <b><UserDisplayName userId={rep.userId} name={rep.userName} /></b>
                                      <UserLevelBadge userId={rep.userId} size="xs" />
                                    </span>
                                    <span className={`rb-mini-tag is-${rep.verdict}`}>
                                      {rep.verdict === "red" ? "红榜" : "黑榜"}
                                      {rep.hitRate !== null ? ` · 约 ${rep.hitRate}%` : ""}
                                    </span>
                                    {rep.semester && <span className="rb-sem">{rep.semester}</span>}
                                    <time>{formatShortDate(rep.updatedAt || rep.createdAt)}</time>
                                    {user?.isAdmin && (
                                      <button
                                        type="button"
                                        className="rb-del-btn"
                                        aria-label="删除该反馈"
                                        title="管理员删除"
                                        onClick={() => void handleAdminDeleteReport(rep.id)}
                                      >
                                        <Trash2 aria-hidden="true" />
                                      </button>
                                    )}
                                  </div>
                                  {rep.note && <p className="rb-drawer-note">{rep.note}</p>}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              <footer className="rb-pagination">
                <span className="rb-page-info">
                  {isDesktop
                    ? `共 ${filteredItems.length} 门课程 · 点击行内考情可展开详情`
                    : `第 ${pageStart + 1}–${Math.min(pageStart + PAGE_SIZE, filteredItems.length)} 门，共 ${filteredItems.length} 门课程`}
                </span>
                {isDesktop ? (
                  scrolledDown && (
                    <button
                      type="button"
                      className="rb-page-btn"
                      onClick={() => scrollBodyRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
                    >
                      <ArrowUp aria-hidden="true" />
                      <span>回到顶部</span>
                    </button>
                  )
                ) : totalPages > 1 && (
                  <div className="rb-page-controls" role="navigation" aria-label="分页导航">
                    <button
                      type="button"
                      className="rb-page-btn"
                      disabled={safePage <= 1}
                      onClick={() => {
                        setPage((p) => Math.max(1, p - 1));
                        setExpandedSlug("");
                      }}
                    >
                      <ChevronLeft aria-hidden="true" />
                      <span>上一页</span>
                    </button>
                    {buildPageNumbers(safePage, totalPages).map((entry, idx) =>
                      entry === "..." ? (
                        <span key={`e-${idx}`} className="rb-page-ellipsis">…</span>
                      ) : (
                        <button
                          key={entry}
                          type="button"
                          className={`rb-page-num ${entry === safePage ? "is-current" : ""}`}
                          aria-current={entry === safePage ? "page" : undefined}
                          onClick={() => {
                            setPage(entry);
                            setExpandedSlug("");
                          }}
                        >
                          {entry}
                        </button>
                      ),
                    )}
                    <button
                      type="button"
                      className="rb-page-btn"
                      disabled={safePage >= totalPages}
                      onClick={() => {
                        setPage((p) => Math.min(totalPages, p + 1));
                        setExpandedSlug("");
                      }}
                    >
                      <span>下一页</span>
                      <ChevronRight aria-hidden="true" />
                    </button>
                  </div>
                )}
              </footer>
            </>
          )}
        </section>
      </div>

      {modalOpen && (
        <div
          className="rb-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rb-modal-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) setModalOpen(false);
          }}
        >
          <form className="rb-modal" onSubmit={handleSubmit}>
            <div className="rb-modal-head">
              <h2 id="rb-modal-title">反馈课程期末考情</h2>
              <button type="button" className="rb-modal-close" aria-label="关闭" onClick={() => setModalOpen(false)}>
                <X aria-hidden="true" />
              </button>
            </div>

            <div className="rb-modal-body">
              <div className="rb-field">
                <label htmlFor="rb-course-search">选择公选课程</label>
                <input
                  id="rb-course-search"
                  className="rb-input"
                  value={courseFilter}
                  onChange={(event) => setCourseFilter(event.target.value)}
                  placeholder="快速筛选课程名…"
                />
                <select
                  className="rb-select"
                  value={selectedSlug}
                  onChange={(event) => handleSelectSlugChange(event.target.value)}
                  required
                >
                  {modalCourses.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.course}（{c.questionCount} 题）
                    </option>
                  ))}
                </select>
              </div>

              <div className="rb-field">
                <label>考后评价</label>
                <div className="rb-verdict-grid" role="radiogroup" aria-label="选择红榜或黑榜">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={verdict === "red"}
                    className={`rb-verdict-choice choice-red ${verdict === "red" ? "active" : ""}`}
                    onClick={() => {
                      setVerdict("red");
                      if (hitRate !== null && hitRate < 50) setHitRate(80);
                    }}
                  >
                    <strong>红榜 · 原题率高</strong>
                    <small>期末大部分是题库原题</small>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={verdict === "black"}
                    className={`rb-verdict-choice choice-black ${verdict === "black" ? "active" : ""}`}
                    onClick={() => {
                      setVerdict("black");
                      if (hitRate !== null && hitRate > 50) setHitRate(35);
                    }}
                  >
                    <strong>黑榜 · 新题较多</strong>
                    <small>期末出现不少题库外新题</small>
                  </button>
                </div>
              </div>

              <div className="rb-field">
                <label>预估期末原题占比（选填）</label>
                <div className="rb-rate-chips">
                  {HIT_RATE_PRESETS.map((preset) => (
                    <button
                      key={String(preset.value)}
                      type="button"
                      className={`rb-rate-chip ${hitRate === preset.value ? "active" : ""}`}
                      onClick={() => setHitRate(preset.value)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rb-field">
                <label htmlFor="rb-semester">考试学期（选填）</label>
                <input
                  id="rb-semester"
                  className="rb-input"
                  maxLength={24}
                  value={semester}
                  onChange={(event) => setSemester(event.target.value)}
                  placeholder="例如：2026秋"
                />
              </div>

              <div className="rb-field">
                <label htmlFor="rb-note">考情说明（选填，最多 300 字）</label>
                <textarea
                  id="rb-note"
                  className="rb-textarea"
                  rows={3}
                  maxLength={300}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="例如：单选判断大多为原题，多选有几道新题；或：换了新题库，建议看课件。"
                />
              </div>
            </div>

            <div className="rb-modal-foot">
              {myReportsBySlug.has(selectedSlug) ? (
                <button
                  type="button"
                  className="rb-withdraw-btn"
                  disabled={withdrawing || submitting}
                  onClick={() => void handleWithdraw()}
                >
                  {withdrawing ? "撤回中…" : "撤回我的反馈"}
                </button>
              ) : (
                <span className="rb-foot-hint">每人每门课计 1 票，可随时修改</span>
              )}
              <div className="rb-modal-foot-right">
                <button type="button" className="rb-cancel-btn" onClick={() => setModalOpen(false)}>
                  取消
                </button>
                <button type="submit" className="rb-primary-btn" disabled={submitting}>
                  {submitting ? "提交中…" : myReportsBySlug.has(selectedSlug) ? "保存修改" : "提交反馈"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
