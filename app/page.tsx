"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle, Building2, CalendarSearch, CheckCircle2, ChevronDown, CircleDot, CirclePlus, Flame, Folder, GraduationCap, Grid2X2,
  Heart, List, Megaphone, RotateCcw, Search, ShieldCheck, Trophy, Upload,
} from "lucide-react";
import { useApp, type BankSort } from "../components/app-shell";
import UserAvatar from "../components/user-avatar";
import UserDisplayName from "../components/user-display-name";
import UserLevelBadge from "../components/user-level-badge";
import ProcessingPromptButton from "../components/processing-prompt-button";
import ListPagination, { LIST_PAGE_SIZE } from "../components/list-pagination";
import { matchCourseBanks } from "../lib/course-match";
import {
  courseInfoSearchText,
  getCategoryTone,
  matchBankCourseInfo,
  type CourseCatalogInfo,
} from "../lib/course-catalog";
import type { ExamScheduleItem } from "../components/exam-lookup";

function formatShortExamDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return m ? `${Number(m[2])}月${Number(m[3])}日` : date;
}

const GRID_PAGE_SIZE = 12;
const SORT_LABELS: Record<BankSort, string> = {
  updated: "按更新时间",
  questions: "按题量排序",
  name: "按名称排序",
};

function completionPercent(done: number, total: number): number {
  if (!total || done <= 0) return 0;
  if (done >= total) return 100;
  return Math.min(99, Math.max(1, Math.round((done / total) * 100)));
}

export default function LibraryPage() {
  const searchParams = useSearchParams();
  const {
    user,
    courses,
    study,
    serverProgress,
    myExams,
    bankLayout,
    changeBankLayout,
    pushUrl,
    replaceUrl,
    goExams,
    goIssues,
    goSponsor,
    openBank,
    openUpload,
    openAnnouncement,
    openStudentVerify,
    openUserProfile,
    showRanking,
    startPractice,
  } = useApp();

  const listTop = useRef<HTMLDivElement>(null);
  const searchDebounceRef = useRef<number | null>(null);
  type PlatformStats = {
    totalUsers: number;
    activeUsers: number;
    activeUsers7d: number;
    todayActiveUsers: number;
    totalPracticed: number;
    todayPracticed: number;
    bankCount?: number;
    totalBankQuestions?: number;
  };
  const [platformStats, setPlatformStats] = useState<PlatformStats | null>(null);
  const [bankBadges, setBankBadges] = useState<Record<string, { board: "red" | "black" | "mixed"; redCount: number; blackCount: number; avgHitRate: number | null }>>({});
  const [categoryExpanded, setCategoryExpanded] = useState<boolean>(false);
  const [queryDraft, setQueryDraft] = useState<string | null>(null);

  // URL-driven homepage state (single source of truth = URL)
  const urlQuery = searchParams?.get("q") || "";
  const query = queryDraft ?? urlQuery;
  const categoryFilter = searchParams?.get("cat") || "all";
  const rawBoard = searchParams?.get("board") || "all";
  const boardFilter: "all" | "red" | "black" | "mixed" =
    rawBoard === "red" || rawBoard === "black" || rawBoard === "mixed" ? rawBoard : "all";
  const creditFilter = searchParams?.get("credit") || "all";
  const modeFilter = searchParams?.get("mode") || "all";
  const collegeFilter = searchParams?.get("college") || "all";
  const rawSort = searchParams?.get("sort") || "updated";
  const bankSort: BankSort = rawSort === "questions" || rawSort === "name" ? rawSort : "updated";
  const rawPage = Number.parseInt(searchParams?.get("page") || "1", 10);
  const libraryPage = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

  const updateHomeParams = useCallback((
    patch: Record<string, string | number | null | undefined>,
    opts?: { replace?: boolean; scroll?: boolean },
  ) => {
    const next = new URLSearchParams(searchParams ? searchParams.toString() : "");
    for (const [k, v] of Object.entries(patch)) {
      const str = v === null || v === undefined ? "" : String(v).trim();
      if (!str || (k === "page" && str === "1") || (k === "sort" && str === "updated") || str === "all") {
        next.delete(k);
      } else {
        next.set(k, str);
      }
    }
    const qs = next.toString();
    const href = qs ? `/?${qs}` : "/";
    if (opts?.replace) replaceUrl(href, { scroll: opts.scroll });
    else pushUrl(href, { scroll: opts?.scroll });
  }, [pushUrl, replaceUrl, searchParams]);

  useEffect(() => () => {
    if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
  }, []);

  const handleQueryChange = (nextVal: string) => {
    setQueryDraft(nextVal);
    if (searchDebounceRef.current) window.clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = window.setTimeout(() => {
      searchDebounceRef.current = null;
      updateHomeParams({ q: nextVal.trim(), page: 1 }, { replace: true });
      setQueryDraft(null);
    }, 220);
  };

  const commitSearchNow = () => {
    if (searchDebounceRef.current) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    const clean = query.trim();
    setQueryDraft(null);
    updateHomeParams({ q: clean, page: 1 }, { replace: false });
  };

  const cycleBankSort = () => {
    const nextSort: BankSort = bankSort === "updated" ? "questions" : bankSort === "questions" ? "name" : "updated";
    updateHomeParams({ sort: nextSort, page: 1 });
  };

  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;

    const loadStats = () => {
      if (controller.signal.aborted || inFlight) return;
      if (typeof document !== "undefined" && document.hidden) return;
      inFlight = true;
      void fetch("/api/ai/stats", { signal: controller.signal, cache: "no-store" })
        .then((res) => (res.ok ? (res.json() as Promise<PlatformStats>) : null))
        .then((data) => {
          if (!controller.signal.aborted && data && typeof data.totalPracticed === "number") {
            setPlatformStats(data);
          }
        })
        .catch(() => undefined)
        .finally(() => { inFlight = false; });
    };

    loadStats();
    const timer = window.setInterval(loadStats, 5_000);
    const onVisible = () => {
      if (!document.hidden) loadStats();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    void fetch("/api/ai/red-black", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!controller.signal.aborted && data?.bankBadges && typeof data.bankBadges === "object") {
          setBankBadges(data.bankBadges);
        }
      })
      .catch(() => undefined);

    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  const totalBankQuestions = useMemo(
    () => courses.reduce((sum, item) => sum + (Number(item.questionCount) || 0), 0),
    [courses],
  );

  const myExamBankMap = useMemo(() => {
    const map = new Map<string, ExamScheduleItem>();
    if (!myExams?.exams?.length || !courses.length) return map;
    for (const exam of myExams.exams) {
      const matches = matchCourseBanks(exam.course, courses);
      for (const m of matches) {
        const existing = map.get(m.bank.slug);
        if (!existing || (exam.date && (!existing.date || exam.date.localeCompare(existing.date) < 0))) {
          map.set(m.bank.slug, exam);
        }
      }
    }
    return map;
  }, [myExams, courses]);

  const courseInfoMap = useMemo(() => {
    const map = new Map<string, CourseCatalogInfo | null>();
    for (const course of courses) {
      map.set(course.slug, matchBankCourseInfo(course.course));
    }
    return map;
  }, [courses]);

  const filterFacets = useMemo(() => {
    const catCounts = new Map<string, number>();
    const creditCounts = new Map<string, number>();
    const modeCounts = new Map<string, number>();
    const collegeCounts = new Map<string, number>();
    let uncategorizedCount = 0;
    let redCount = 0;
    let blackCount = 0;
    let mixedCount = 0;

    for (const course of courses) {
      const board = bankBadges[course.slug]?.board;
      if (board === "red") redCount += 1;
      else if (board === "black") blackCount += 1;
      else if (board === "mixed") mixedCount += 1;

      const info = courseInfoMap.get(course.slug);
      if (!info) {
        uncategorizedCount += 1;
        continue;
      }
      catCounts.set(info.category, (catCounts.get(info.category) || 0) + 1);
      const ck = String(info.credits);
      creditCounts.set(ck, (creditCounts.get(ck) || 0) + 1);
      modeCounts.set(info.mode, (modeCounts.get(info.mode) || 0) + 1);
      if (info.college) {
        collegeCounts.set(info.college, (collegeCounts.get(info.college) || 0) + 1);
      }
    }

    const plan2024Categories = [...catCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"))
      .map(([value, count]) => ({ value, label: value, count }));
    const plan2024Count = courses.length - uncategorizedCount;

    const credits = [...creditCounts.entries()]
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([value, count]) => ({ value, label: `${value} 学分`, count }));

    const modeOrder = ["网络班", "联盟网络班", "线下课"];
    const modes = modeOrder
      .filter((m) => (modeCounts.get(m) || 0) > 0)
      .map((value) => ({ value, label: value, count: modeCounts.get(value) || 0 }));

    const colleges = [...collegeCounts.entries()]
      .sort((a, b) => {
        if (a[0] === "其他") return 1;
        if (b[0] === "其他") return -1;
        return b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN");
      })
      .map(([value, count]) => ({ value, label: value, count }));

    return { plan2024Categories, plan2024Count, uncategorizedCount, credits, modes, colleges, redCount, blackCount, mixedCount };
  }, [courses, courseInfoMap, bankBadges]);

  const activeCategoryLabel =
    categoryFilter === "all"
      ? ""
      : categoryFilter === "__plan_2024__"
        ? "2024 级培养方案（全部）"
        : categoryFilter === "__uncategorized__"
          ? "其他未归类"
          : `2024 级培养方案 / ${categoryFilter}`;

  const hasActiveFilter = Boolean(
    query.trim() ||
    categoryFilter !== "all" ||
    creditFilter !== "all" ||
    modeFilter !== "all" ||
    boardFilter !== "all" ||
    collegeFilter !== "all",
  );

  const resetAllFilters = () => {
    if (searchDebounceRef.current) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    setQueryDraft(null);
    updateHomeParams({
      q: null,
      cat: null,
      board: null,
      credit: null,
      mode: null,
      college: null,
      page: 1,
    });
  };

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const matched = courses.filter((course) => {
      const info = courseInfoMap.get(course.slug) ?? null;
      if (categoryFilter === "__uncategorized__") {
        if (info) return false;
      } else if (categoryFilter === "__plan_2024__") {
        if (!info) return false;
      } else if (categoryFilter !== "all") {
        if (!info || info.category !== categoryFilter) return false;
      }
      if (creditFilter !== "all") {
        if (!info || String(info.credits) !== creditFilter) return false;
      }
      if (modeFilter !== "all") {
        if (!info || info.mode !== modeFilter) return false;
      }
      if (boardFilter !== "all") {
        if (bankBadges[course.slug]?.board !== boardFilter) return false;
      }
      if (collegeFilter !== "all") {
        if (!info || info.college !== collegeFilter) return false;
      }
      if (!keyword) return true;
      const haystack = `${course.course} ${course.sourceFile} ${courseInfoSearchText(info)}`.toLowerCase();
      return haystack.includes(keyword);
    });
    return [...matched].sort((left, right) => {
      const leftExam = myExamBankMap.get(left.slug);
      const rightExam = myExamBankMap.get(right.slug);
      if (leftExam && !rightExam) return -1;
      if (!leftExam && rightExam) return 1;
      if (leftExam && rightExam) {
        const dateCmp = String(leftExam.date || "9999").localeCompare(String(rightExam.date || "9999"));
        if (dateCmp !== 0) return dateCmp;
      }
      if (bankSort === "questions") return right.questionCount - left.questionCount || right.generatedAt.localeCompare(left.generatedAt);
      if (bankSort === "name") return left.course.localeCompare(right.course, "zh-CN");
      return right.generatedAt.localeCompare(left.generatedAt);
    });
  }, [courses, courseInfoMap, bankBadges, query, categoryFilter, creditFilter, modeFilter, boardFilter, collegeFilter, bankSort, myExamBankMap]);

  const pageSize = bankLayout === "grid" ? GRID_PAGE_SIZE : LIST_PAGE_SIZE;
  const page = Math.min(libraryPage, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const start = (page - 1) * pageSize;
  const visibleCourses = filtered.slice(start, start + pageSize);

  const changePage = (next: number) => {
    if (next === page) return;
    updateHomeParams({ page: next });
    listTop.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  const actions = [
    { label: "查考场", icon: CalendarSearch, tone: "indigo", action: goExams },
    { label: "上传题库", icon: CirclePlus, tone: "green", action: () => openUpload() },
    { label: "Issue 区", icon: CircleDot, tone: "blue", action: () => goIssues() },
    { label: "赞助支持", icon: Heart, tone: "rose", action: goSponsor },
  ];

  return (
    <>
      <section className="library-hero">
        <div className="hero-orb orb-left" />
        <div className="hero-orb orb-right" />
        <div className="library-width">
          <h1>
            <span className="desktop-title">公开题库</span>
            <span className="mobile-title">公开题库</span>
          </h1>
          <form
            className="hero-search"
            onSubmit={(event) => {
              event.preventDefault();
              commitSearchNow();
            }}
          >
            <Search />
            <input
              value={query}
              onChange={(event) => handleQueryChange(event.target.value)}
              placeholder="搜索课程名、课程代码、归属模块、教师或学院"
            />
            <button type="submit">搜索</button>
          </form>
          <div className="quick-actions">
            {actions.map(({ label, icon: Icon, tone, action }) => (
              <button key={label} onClick={action}>
                <span className={tone}><Icon /></span>
                <b>{label}</b>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="library-width library-content">
        <div className="library-upload-actions">
          <button className="exam-lookup-entry" onClick={goExams}>
            <CalendarSearch />学号查考场
          </button>
          <button
            type="button"
            className={`library-verify-btn ${user?.studentVerification ? "is-verified" : ""}`}
            onClick={openStudentVerify}
          >
            {user?.studentVerification ? (
              <>
                <CheckCircle2 aria-hidden="true" />
                <span>
                  {myExamBankMap.size > 0
                    ? `已认证 · 置顶 ${myExamBankMap.size} 门考试`
                    : "已认证 CUMT 学号"}
                </span>
              </>
            ) : (
              <>
                <GraduationCap aria-hidden="true" />
                <span>学号认证置顶考试</span>
              </>
            )}
          </button>
          <button className="open-upload-button" onClick={() => openUpload()}>
            <Upload />上传题库
          </button>
          <ProcessingPromptButton />
          <button type="button" className="library-announce-btn" onClick={openAnnouncement}>
            <Megaphone aria-hidden="true" />公告与规范
          </button>
        </div>

        <div className="bank-filter-bar" aria-label="题库多维筛选栏">
          <div className={`bank-filter-collapse ${categoryExpanded ? "is-open" : ""}`}>
            <button
              type="button"
              className="bank-filter-collapse-trigger"
              aria-expanded={categoryExpanded}
              onClick={() => setCategoryExpanded((open) => !open)}
            >
              <span className="bank-filter-collapse-left">
                <span className="bank-filter-label">归属</span>
                <span className="bank-filter-plan-tag">
                  <GraduationCap aria-hidden="true" />
                  <span>2024 级培养方案</span>
                </span>
                {activeCategoryLabel ? (
                  <span className="bank-filter-selected-chip">{activeCategoryLabel}</span>
                ) : (
                  <span className="bank-filter-summary-hint">
                    全部 {courses.length} 门 · {filterFacets.plan2024Categories.length} 个子模块
                  </span>
                )}
              </span>
              <span className="bank-filter-collapse-right">
                <span>{categoryExpanded ? "收起" : "展开筛选"}</span>
                <ChevronDown aria-hidden="true" />
              </span>
            </button>

            {categoryExpanded && (
              <div className="bank-filter-collapse-body">
                <div className="bank-filter-top-row">
                  <div className="bank-filter-pills" role="tablist" aria-label="按培养方案与课程归属筛选">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={categoryFilter === "all"}
                      className={categoryFilter === "all" ? "active" : ""}
                      onClick={() => updateHomeParams({ cat: null, page: 1 })}
                    >
                      <span>全部题库</span>
                      <em>{courses.length}</em>
                    </button>
                    {filterFacets.uncategorizedCount > 0 && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={categoryFilter === "__uncategorized__"}
                        className={categoryFilter === "__uncategorized__" ? "active" : ""}
                        onClick={() => updateHomeParams({ cat: categoryFilter === "__uncategorized__" ? null : "__uncategorized__", page: 1 })}
                      >
                        <span>其他未归类</span>
                        <em>{filterFacets.uncategorizedCount}</em>
                      </button>
                    )}
                  </div>
                </div>

                <div className="bank-filter-plan-group">
                  <div className="bank-filter-plan-head">
                    <button
                      type="button"
                      className={`bank-filter-parent-btn ${
                        categoryFilter === "__plan_2024__"
                          ? "active"
                          : categoryFilter !== "all" && categoryFilter !== "__uncategorized__"
                            ? "has-child-active"
                            : ""
                      }`}
                      onClick={() => updateHomeParams({ cat: categoryFilter === "__plan_2024__" ? null : "__plan_2024__", page: 1 })}
                    >
                      <GraduationCap aria-hidden="true" />
                      <span>2024 级培养方案</span>
                      <em>{filterFacets.plan2024Count}</em>
                    </button>
                  </div>
                  <div className="bank-filter-pills bank-filter-plan-children" role="tablist" aria-label="2024 级培养方案子模块">
                    {filterFacets.plan2024Categories.map((cat) => (
                      <button
                        key={cat.value}
                        type="button"
                        role="tab"
                        aria-selected={categoryFilter === cat.value}
                        className={categoryFilter === cat.value ? "active" : ""}
                        onClick={() => updateHomeParams({ cat: cat.value === categoryFilter ? null : cat.value, page: 1 })}
                      >
                        <span>{cat.label}</span>
                        <em>{cat.count}</em>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="bank-filter-row is-attrs">
            <div className="bank-filter-group">
              <span className="bank-filter-label">红黑榜</span>
              <div className="bank-filter-pills">
                <button
                  type="button"
                  className={boardFilter === "all" ? "active" : ""}
                  onClick={() => updateHomeParams({ board: null, page: 1 })}
                >
                  全部
                </button>
                <button
                  type="button"
                  className={`is-rb-red ${boardFilter === "red" ? "active" : ""}`}
                  onClick={() => updateHomeParams({ board: boardFilter === "red" ? null : "red", page: 1 })}
                >
                  <Flame aria-hidden="true" />
                  <span>红榜</span>
                  <em>{filterFacets.redCount}</em>
                </button>
                <button
                  type="button"
                  className={`is-rb-black ${boardFilter === "black" ? "active" : ""}`}
                  onClick={() => updateHomeParams({ board: boardFilter === "black" ? null : "black", page: 1 })}
                >
                  <AlertTriangle aria-hidden="true" />
                  <span>黑榜</span>
                  <em>{filterFacets.blackCount}</em>
                </button>
                {filterFacets.mixedCount > 0 && (
                  <button
                    type="button"
                    className={boardFilter === "mixed" ? "active" : ""}
                    onClick={() => updateHomeParams({ board: boardFilter === "mixed" ? null : "mixed", page: 1 })}
                  >
                    <span>有争议</span>
                    <em>{filterFacets.mixedCount}</em>
                  </button>
                )}
              </div>
            </div>

            {filterFacets.credits.length > 0 && (
              <>
                <i className="bank-filter-sep" aria-hidden="true" />
                <div className="bank-filter-group">
                  <span className="bank-filter-label">学分</span>
                  <div className="bank-filter-pills">
                    <button
                      type="button"
                      className={creditFilter === "all" ? "active" : ""}
                      onClick={() => updateHomeParams({ credit: null, page: 1 })}
                    >
                      全部
                    </button>
                    {filterFacets.credits.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        className={creditFilter === item.value ? "active" : ""}
                        onClick={() => updateHomeParams({ credit: creditFilter === item.value ? null : item.value, page: 1 })}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {filterFacets.modes.length > 0 && (
              <>
                <i className="bank-filter-sep" aria-hidden="true" />
                <div className="bank-filter-group">
                  <span className="bank-filter-label">班型</span>
                  <div className="bank-filter-pills">
                    <button
                      type="button"
                      className={modeFilter === "all" ? "active" : ""}
                      onClick={() => updateHomeParams({ mode: null, page: 1 })}
                    >
                      全部
                    </button>
                    {filterFacets.modes.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        className={modeFilter === item.value ? "active" : ""}
                        onClick={() => updateHomeParams({ mode: modeFilter === item.value ? null : item.value, page: 1 })}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {filterFacets.colleges.length > 1 && (
              <>
                <i className="bank-filter-sep" aria-hidden="true" />
                <label className="bank-filter-select-wrap">
                  <Building2 aria-hidden="true" />
                  <select
                    aria-label="按开课学院筛选"
                    value={collegeFilter}
                    onChange={(event) => updateHomeParams({ college: event.target.value === "all" ? null : event.target.value, page: 1 })}
                  >
                    <option value="all">全部学院</option>
                    {filterFacets.colleges.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label} ({item.count})
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            {hasActiveFilter && (
              <button type="button" className="bank-filter-reset" onClick={resetAllFilters}>
                <RotateCcw aria-hidden="true" />
                <span>重置筛选</span>
              </button>
            )}
          </div>
        </div>

        <div className="bank-toolbar" ref={listTop}>
          <div aria-live="polite">
            {hasActiveFilter ? "筛选结果" : "题库数量"} <strong>{filtered.length}</strong>
          </div>
          <div>
            <button type="button" className="sort-toggle" onClick={cycleBankSort}>
              <ChevronDown /> {SORT_LABELS[bankSort]}
            </button>
            <button
              type="button"
              className={`view-toggle ${bankLayout === "list" ? "" : "muted"}`}
              aria-label="列表布局"
              aria-pressed={bankLayout === "list"}
              onClick={() => changeBankLayout("list")}
            >
              <List />
            </button>
            <button
              type="button"
              className={`view-toggle ${bankLayout === "grid" ? "" : "muted"}`}
              aria-label="网格布局"
              aria-pressed={bankLayout === "grid"}
              onClick={() => changeBankLayout("grid")}
            >
              <Grid2X2 />
            </button>
          </div>
        </div>

        <div className={`bank-list ${bankLayout === "grid" ? "grid" : ""}`}>
          {visibleCourses.length ? visibleCourses.map((course) => {
            const done = Math.min(course.questionCount, Math.max(serverProgress[course.slug] || 0, study.lastIndex[course.slug] || 0));
            const percent = completionPercent(done, course.questionCount);
            const uploader = course.uploadedBy?.name.trim() || "历史导入";
            const myExam = myExamBankMap.get(course.slug);
            const courseInfo = courseInfoMap.get(course.slug) ?? null;
            return (
              <article className={`bank-row ${myExam ? "is-my-exam" : ""}`} key={course.slug}>
                <div
                  className="bank-main"
                  role="button"
                  tabIndex={0}
                  onClick={() => openBank(course)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openBank(course);
                    }
                  }}
                >
                  <span className="folder-icon"><Folder fill="currentColor" /></span>
                  <span className="bank-copy">
                    <span className="bank-title-row">
                      <strong>{course.course}</strong>
                      {myExam && (
                        <span
                          className="bank-my-exam-badge"
                          title={`您的考试：${myExam.course}${myExam.date ? ` · ${myExam.date} ${myExam.time}` : ""}${myExam.room ? ` · ${myExam.room}` : ""}`}
                        >
                          <GraduationCap aria-hidden="true" />
                          <span>您的考试</span>
                          {myExam.date && <em>{formatShortExamDate(myExam.date)}</em>}
                        </span>
                      )}
                      {bankBadges[course.slug]?.board === "red" && (
                        <span className="bank-rb-badge is-red" title="同学反馈期末原题率高">
                          <Flame aria-hidden="true" />
                          <span>红榜</span>
                        </span>
                      )}
                      {bankBadges[course.slug]?.board === "black" && (
                        <span className="bank-rb-badge is-black" title="同学反馈期末出现较多新题">
                          <AlertTriangle aria-hidden="true" />
                          <span>黑榜</span>
                        </span>
                      )}
                      {(course.adminUpdateLabel || course.adminUpdatedAt) && (
                        <span className="bank-admin-updated-badge" title="管理员已完成查重更新">
                          <ShieldCheck aria-hidden="true" />
                          <span>{course.adminUpdateLabel || "管理员更新"}</span>
                        </span>
                      )}
                    </span>
                    {courseInfo && (
                      <span className="bank-course-tags">
                        <span
                          className={`bank-info-pill is-cat tone-${getCategoryTone(courseInfo.category)}`}
                          title={`课程归属：${courseInfo.category}`}
                        >
                          {courseInfo.category}
                        </span>
                        <span className="bank-info-pill is-credit">{courseInfo.credits} 学分</span>
                        <span
                          className={`bank-info-pill is-mode ${
                            courseInfo.mode === "线下课"
                              ? "is-offline"
                              : courseInfo.mode === "联盟网络班"
                                ? "is-union"
                                : "is-online"
                          }`}
                        >
                          {courseInfo.mode}
                        </span>
                        <span className="bank-info-code" title={`课程代码：${courseInfo.code}`}>
                          {courseInfo.code}
                        </span>
                        {courseInfo.college && courseInfo.college !== "其他" && (
                          <span className="bank-info-pill is-college">{courseInfo.college}</span>
                        )}
                        {courseInfo.teachers.length > 0 && (
                          <span className="bank-info-teacher" title={`授课教师：${courseInfo.teachers.join("、")}`}>
                            {courseInfo.teachers.length > 2
                              ? `${courseInfo.teachers.slice(0, 2).join("、")}等`
                              : courseInfo.teachers.join("、")}
                          </span>
                        )}
                      </span>
                    )}
                    <small>更新于 {new Date(course.generatedAt).toLocaleDateString("zh-CN")}　题数 {course.questionCount}</small>
                    <span className="bank-uploader" title={`上传者：${uploader}`}>
                      <span>上传者：</span>
                      {course.uploadedBy?.id ? (
                        <button
                          type="button"
                          className="bank-uploader-link"
                          onClick={(event) => {
                            event.stopPropagation();
                            openUserProfile(course.uploadedBy!);
                          }}
                        >
                          <UserAvatar user={course.uploadedBy} size={16} />
                          <span><UserDisplayName userId={course.uploadedBy.id} name={uploader} /></span>
                          <UserLevelBadge userId={course.uploadedBy.id} size="xs" />
                        </button>
                      ) : (
                        <>
                          <UserAvatar user={{ name: uploader }} size={16} />
                          <span><UserDisplayName name={uploader} /></span>
                        </>
                      )}
                    </span>
                    <span className="bank-progress"><i style={{ width: `${percent}%` }} /></span>
                    <em>已刷题量：{done}/{course.questionCount}</em>
                  </span>
                </div>
                <div className="bank-actions">
                  <button className="rank-button" aria-label={`${course.course} 排行榜`} onClick={() => showRanking(course)}>
                    <Trophy />排行榜
                  </button>
                  <button className="outline" onClick={() => startPractice(course, "顺序练习")}>
                    {bankLayout === "grid" ? "开始刷题" : "添加到我的题库开始刷题"}
                  </button>
                  <button className="solid" onClick={() => openBank(course)}>
                    {bankLayout === "grid" ? "详情" : "查看详情"}
                  </button>
                </div>
              </article>
            );
          }) : (
            <div className="empty-state">
              <Folder />
              <h2>{hasActiveFilter ? "没有符合筛选条件的题库" : "题库正在准备中"}</h2>
              <p>{hasActiveFilter ? "调整筛选条件或换一个关键词试试" : "请稍后刷新页面"}</p>
              {hasActiveFilter && (
                <button type="button" className="empty-reset-btn" onClick={resetAllFilters}>
                  <RotateCcw aria-hidden="true" />
                  <span>重置全部筛选</span>
                </button>
              )}
            </div>
          )}
        </div>

        <ListPagination page={page} pageSize={pageSize} total={filtered.length} onPage={changePage} />

        {platformStats && (
          <section className="platform-stats-strip" aria-label="平台学习数据">
            <div className="platform-stat-card">
              <div className="platform-stat-copy">
                <small>活跃用户</small>
                <strong>{platformStats.activeUsers.toLocaleString()}<em> 人</em></strong>
                <span>今日 {platformStats.todayActiveUsers} · 近 7 日 {platformStats.activeUsers7d}</span>
              </div>
            </div>
            <div className="platform-stat-card">
              <div className="platform-stat-copy">
                <small>累计刷题</small>
                <strong>{platformStats.totalPracticed.toLocaleString()}<em> 题</em></strong>
                <span>今日 {platformStats.todayPracticed.toLocaleString()} 题</span>
              </div>
            </div>
            <div className="platform-stat-card">
              <div className="platform-stat-copy">
                <small>公开题库</small>
                <strong>{(platformStats.bankCount ?? courses.length)}<em> 门</em></strong>
                <span>共 {(platformStats.totalBankQuestions ?? totalBankQuestions).toLocaleString()} 题 · 注册 {platformStats.totalUsers} 人</span>
              </div>
            </div>
          </section>
        )}

        <section className="home-sponsor-banner" aria-label="赞助支持">
          <div className="home-sponsor-copy">
            <strong>赞助支持</strong>
            <p>题库免费开放，小额赞赏用于服务器续费和题库整理。</p>
          </div>
          <button type="button" className="home-sponsor-btn" onClick={goSponsor}>
            前往赞助
          </button>
        </section>
      </section>

      <footer className="site-footer">
        <span className="footer-brand">C</span>
        <strong>cumt公选课备考平台</strong>
        <p>自主导题 · 自主刷题</p>
        <button type="button" className="footer-sponsor-link" onClick={goSponsor}>
          <Heart aria-hidden="true" />
          <span>赞助支持</span>
        </button>
        <button type="button" className="footer-announce-link" onClick={openAnnouncement}>
          <Megaphone aria-hidden="true" />
          <span>平台公告</span>
        </button>
      </footer>
    </>
  );
}
