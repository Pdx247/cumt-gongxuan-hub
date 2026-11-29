"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "@mui/material";
import {
  ArrowLeft,
  BookOpen,
  Bookmark,
  Check,
  Eye,
  EyeOff,
  MessageSquare,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { subscribeLiveEvent } from "../lib/live-events";
import type { Bank, Question } from "./practice-dialog";
import ListPagination from "./list-pagination";
import QuestionComments from "./question-comments";
import DeepSeekMarkdown from "./deepseek-markdown";

type BrowseViewMode = "full" | "answer_only" | "quiz_mask";

type AiExpEntry = {
  explanation: string;
  model?: string;
  updatedAt?: string;
};

const TYPE_LABELS: Record<Question["type"], string> = {
  single_choice: "单选题",
  multiple_choice: "多选题",
  true_false: "判断题",
  fill_blank: "填空题",
  short_answer: "简答题",
};

const PAGE_SIZE_OPTIONS = [15, 20, 30, 50] as const;

export default function BankBrowseDialog({
  course,
  user,
  favorites,
  mistakes,
  onToggleFavorite,
  onMergeFavorites,
  onLogin,
  onViewUser,
  onClose,
  onToast,
}: {
  course: { slug: string; course: string };
  user: { id: string; name: string; avatarUrl?: string | null } | null;
  favorites: string[];
  mistakes: string[];
  onToggleFavorite: (questionId: string) => void;
  onMergeFavorites?: (questionIds: string[]) => void;
  onLogin: () => void;
  onViewUser?: (target: { id: string; name?: string }) => void;
  onClose: () => void;
  onToast?: (msg: string) => void;
}) {
  const storageKey = `zhixuan-browse-page:${user?.id || "guest"}:${course.slug}`;

  const [bank, setBank] = useState<Bank | null>(null);
  const [aiExpMap, setAiExpMap] = useState<Record<string, AiExpEntry>>({});
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [favoriteCounts, setFavoriteCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const favoritesRef = useRef(favorites);
  useEffect(() => { favoritesRef.current = favorites; }, [favorites]);
  const mergeFavoritesRef = useRef(onMergeFavorites);
  useEffect(() => { mergeFavoritesRef.current = onMergeFavorites; }, [onMergeFavorites]);

  const [viewMode, setViewMode] = useState<BrowseViewMode>("full");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [pageSize, setPageSize] = useState<number>(20);
  const [page, setPage] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey));
      return Number.isSafeInteger(saved) && saved >= 1 ? saved : 1;
    } catch {
      return 1;
    }
  });
  const [jumpInput, setJumpInput] = useState("");
  const [highlightId, setHighlightId] = useState("");
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [openCommentId, setOpenCommentId] = useState<string>("");

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}`, {
        signal: controller.signal,
        cache: "no-store",
      }).then(async (res) => {
        if (res.status === 401) {
          onLogin();
          throw new Error("请先登录后查看题库");
        }
        const data = await res.json().catch(() => ({})) as Bank & { error?: string };
        if (!res.ok || !Array.isArray(data.questions)) {
          throw new Error(data.error || "加载题库失败");
        }
        return data;
      }),
      authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}/ai-explanations`, {
        signal: controller.signal,
        cache: "no-store",
      })
        .then((res) => (res.ok ? (res.json() as Promise<{ items?: Record<string, AiExpEntry> }>) : null))
        .catch(() => null),
      authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}/question-meta`, {
        signal: controller.signal,
        cache: "no-store",
      })
        .then((res) => (res.ok ? (res.json() as Promise<{ comments?: Record<string, number>; favorites?: Record<string, number>; myFavorites?: string[] }>) : null))
        .catch(() => null),
    ])
      .then(([bankData, expData, metaData]) => {
        if (controller.signal.aborted) return;
        setBank(bankData);
        if (expData?.items && typeof expData.items === "object") {
          setAiExpMap(expData.items);
        }
        if (metaData) {
          setCommentCounts(metaData.comments || {});
          setFavoriteCounts(metaData.favorites || {});
          const serverMySet = new Set(metaData.myFavorites || []);
          if (metaData.myFavorites?.length) {
            mergeFavoritesRef.current?.(metaData.myFavorites);
          }
          const bankIdSet = new Set(bankData.questions.map((q) => q.id));
          const unsyncedLocal = favoritesRef.current.filter((id) => bankIdSet.has(id) && !serverMySet.has(id));
          if (unsyncedLocal.length > 0) {
            void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}/favorites/sync`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ questionIds: unsyncedLocal }),
            })
              .then((r) => (r.ok ? (r.json() as Promise<{ favorites?: Record<string, number> }>) : null))
              .then((synced) => {
                if (!controller.signal.aborted && synced?.favorites) {
                  setFavoriteCounts(synced.favorites);
                }
              })
              .catch(() => undefined);
          }
        }
        setError("");
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "加载题库失败");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [course.slug, onLogin]);

  // Live SSE sync for favorite & comment counts on this bank
  useEffect(() => {
    const unsubMeta = subscribeLiveEvent<{ slug?: string; questionId?: string; favoriteCount?: number }>("question_meta", (payload) => {
      if (payload?.slug === course.slug && payload.questionId && typeof payload.favoriteCount === "number") {
        setFavoriteCounts((prev) => ({ ...prev, [payload.questionId!]: payload.favoriteCount! }));
      }
    });
    const unsubCmt = subscribeLiveEvent<{ slug?: string; questionId?: string; commentCount?: number }>("question_comments", (payload) => {
      if (payload?.slug === course.slug && payload.questionId && typeof payload.commentCount === "number") {
        setCommentCounts((prev) => ({ ...prev, [payload.questionId!]: payload.commentCount! }));
      }
    });
    return () => {
      unsubMeta();
      unsubCmt();
    };
  }, [course.slug]);

  const handleToggleFavoriteClick = (questionId: string, currentlyFav: boolean) => {
    const nextFav = !currentlyFav;
    onToggleFavorite(questionId);
    setFavoriteCounts((prev) => ({
      ...prev,
      [questionId]: Math.max(0, (prev[questionId] || 0) + (nextFav ? 1 : -1)),
    }));
    void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}/questions/${encodeURIComponent(questionId)}/favorite`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ favorited: nextFav }),
    })
      .then((res) => (res.ok ? (res.json() as Promise<{ count?: number }>) : null))
      .then((data) => {
        if (data && typeof data.count === "number") {
          setFavoriteCounts((prev) => ({ ...prev, [questionId]: data.count! }));
        }
      })
      .catch(() => undefined);
  };

  const favSet = useMemo(() => new Set(favorites), [favorites]);
  const mistakeSet = useMemo(() => new Set(mistakes), [mistakes]);

  const indexedQuestions = useMemo(
    () => (bank?.questions || []).map((q, idx) => ({ q, no: idx + 1 })),
    [bank],
  );

  const filtered = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return indexedQuestions.filter(({ q, no }) => {
      if (typeFilter === "favorites" && !favSet.has(q.id)) return false;
      if (typeFilter === "mistakes" && !mistakeSet.has(q.id)) return false;
      if (typeFilter !== "all" && typeFilter !== "favorites" && typeFilter !== "mistakes" && q.type !== typeFilter) {
        return false;
      }
      if (!kw) return true;
      if (String(no) === kw || `#${no}` === kw) return true;
      if ((q.question || "").toLowerCase().includes(kw)) return true;
      if ((q.section || "").toLowerCase().includes(kw)) return true;
      if ((q.explanation || "").toLowerCase().includes(kw)) return true;
      for (const val of Object.values(q.options || {})) {
        if (String(val || "").toLowerCase().includes(kw)) return true;
      }
      return false;
    });
  }, [indexedQuestions, search, typeFilter, favSet, mistakeSet]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (!search.trim() && typeFilter === "all") {
      try { localStorage.setItem(storageKey, String(safePage)); } catch { /* ignore */ }
    }
  }, [safePage, search, typeFilter, storageKey]);

  const pageItems = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage, pageSize],
  );

  const goToPage = (next: number) => {
    const clamped = Math.max(1, Math.min(totalPages, next));
    setPage(clamped);
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Keyboard ← / → page navigation when not typing
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      if (event.key === "ArrowLeft" && safePage > 1) {
        event.preventDefault();
        setPage((p) => Math.max(1, p - 1));
        scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
      } else if (event.key === "ArrowRight" && safePage < totalPages) {
        event.preventDefault();
        setPage((p) => Math.min(totalPages, p + 1));
        scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [safePage, totalPages]);

  const handleJump = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(jumpInput.trim());
    if (!Number.isSafeInteger(num) || num < 1 || !indexedQuestions.length) return;
    if (num > indexedQuestions.length) {
      onToast?.(`本题库共 ${indexedQuestions.length} 道题`);
      return;
    }
    // Reset filters if needed so the target question is visible
    let targetIdx = filtered.findIndex((item) => item.no === num);
    if (targetIdx < 0) {
      setSearch("");
      setTypeFilter("all");
      targetIdx = num - 1;
    }
    const targetPage = Math.floor(targetIdx / pageSize) + 1;
    const targetQ = indexedQuestions[num - 1]?.q;
    setPage(targetPage);
    setJumpInput("");
    if (targetQ) {
      setHighlightId(targetQ.id);
      window.setTimeout(() => {
        const el = document.getElementById(`browse-q-${targetQ.id}`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 60);
      window.setTimeout(() => setHighlightId((cur) => (cur === targetQ.id ? "" : cur)), 2400);
    }
  };

  const rangeStart = filtered.length ? (safePage - 1) * pageSize + 1 : 0;
  const rangeEnd = Math.min(safePage * pageSize, filtered.length);

  return (
    <Dialog
      open
      fullScreen
      onClose={onClose}
      aria-label={`${course.course} 顺序浏览背诵`}
      slotProps={{ paper: { className: "browse-screen" } }}
    >
      <header className="browse-header">
        <button type="button" className="browse-back-btn" aria-label="退出浏览，返回题库" onClick={onClose}>
          <ArrowLeft aria-hidden="true" />
        </button>
        <div className="browse-header-copy">
          <strong title={course.course}>{course.course}</strong>
          <span>
            {loading
              ? "正在加载题库…"
              : filtered.length > 0
                ? `顺序浏览背诵 · 第 ${rangeStart}–${rangeEnd} 题 / 共 ${filtered.length} 题`
                : "顺序浏览背诵 · 0 题"}
          </span>
        </div>

        <div className="browse-mode-tabs" role="tablist" aria-label="浏览背诵视图">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "full"}
            className={viewMode === "full" ? "active" : ""}
            onClick={() => setViewMode("full")}
          >
            直接看答案
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "answer_only"}
            className={viewMode === "answer_only" ? "active" : ""}
            onClick={() => setViewMode("answer_only")}
          >
            只看正确项
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "quiz_mask"}
            className={viewMode === "quiz_mask" ? "active" : ""}
            onClick={() => {
              setViewMode("quiz_mask");
              setRevealedIds({});
            }}
          >
            遮挡自测
          </button>
        </div>
      </header>

      <div className="browse-toolbar-wrap">
        <div className="browse-toolbar">
          <label className="browse-search">
            <Search aria-hidden="true" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="搜索题干、选项、章节或题号…"
            />
            {search && (
              <button type="button" className="browse-search-clear" aria-label="清空搜索" onClick={() => { setSearch(""); setPage(1); }}>
                <X aria-hidden="true" />
              </button>
            )}
          </label>

          <select
            className="browse-select"
            value={typeFilter}
            aria-label="按题型或标签筛选"
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">全部题目 ({indexedQuestions.length})</option>
            <option value="single_choice">单选题</option>
            <option value="multiple_choice">多选题</option>
            <option value="true_false">判断题</option>
            <option value="fill_blank">填空题</option>
            <option value="short_answer">简答题</option>
            <option value="favorites">仅看收藏</option>
            <option value="mistakes">仅看错题</option>
          </select>

          <form className="browse-jump" onSubmit={handleJump}>
            <input
              type="number"
              min={1}
              max={Math.max(1, indexedQuestions.length)}
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              placeholder="跳至题号"
              aria-label="跳转至指定题号"
            />
            <button type="submit" disabled={!jumpInput.trim()}>直达</button>
          </form>

          <select
            className="browse-select browse-pagesize"
            value={pageSize}
            aria-label="每页显示题数"
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
          >
            {PAGE_SIZE_OPTIONS.map((sz) => (
              <option key={sz} value={sz}>{sz} 题/页</option>
            ))}
          </select>
        </div>
      </div>

      <div className="browse-scroll" ref={scrollRef}>
        <div className="browse-container">
          {loading ? (
            <div className="browse-state">
              <span className="memory-spinner" aria-hidden="true" />
              <p>正在加载完整题库…</p>
            </div>
          ) : error ? (
            <div className="browse-state">
              <p>{error}</p>
            </div>
          ) : pageItems.length === 0 ? (
            <div className="browse-state">
              <BookOpen aria-hidden="true" />
              <p>当前筛选条件下没有题目</p>
              {(search || typeFilter !== "all") && (
                <button
                  type="button"
                  className="browse-reset-btn"
                  onClick={() => {
                    setSearch("");
                    setTypeFilter("all");
                    setPage(1);
                  }}
                >
                  清除筛选条件
                </button>
              )}
            </div>
          ) : (
            <ol className="browse-list">
              {pageItems.map(({ q, no }) => {
                const isFav = favSet.has(q.id);
                const isMistake = mistakeSet.has(q.id);
                const isMasked = viewMode === "quiz_mask" && !revealedIds[q.id];
                const showAnswers = !isMasked;
                const answerSet = new Set((q.answers || []).map((a) => a.trim().toUpperCase()));
                const optEntries = Object.entries(q.options || {}).sort(([a], [b]) => a.localeCompare(b));
                const displayedOptions = viewMode === "answer_only" && optEntries.length > 0
                  ? optEntries.filter(([k]) => answerSet.has(k.trim().toUpperCase()))
                  : optEntries;
                const aiExp = aiExpMap[q.id]?.explanation?.trim() || "";
                const hasBankExp = Boolean(q.explanation?.trim());
                const commentsOpen = openCommentId === q.id;
                const favCount = favoriteCounts[q.id] || 0;
                const cmtCount = commentCounts[q.id] || 0;

                return (
                  <li
                    key={q.id}
                    id={`browse-q-${q.id}`}
                    className={`browse-card ${highlightId === q.id ? "is-highlight" : ""}`}
                  >
                    <div className="browse-card-head">
                      <div className="browse-card-meta">
                        <span className="browse-q-no">#{no}</span>
                        <span className="browse-q-type">{TYPE_LABELS[q.type] || q.type}</span>
                        {q.section && <span className="browse-q-section">{q.section}</span>}
                        {isMistake && <span className="browse-q-mistake">曾做错</span>}
                      </div>
                      <div className="browse-card-actions">
                        {viewMode === "quiz_mask" && (
                          <button
                            type="button"
                            className={`browse-chip-btn ${!isMasked ? "active" : ""}`}
                            onClick={() => setRevealedIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))}
                          >
                            {isMasked ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                            <span>{isMasked ? "查看答案" : "隐藏答案"}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className={`browse-chip-btn ${isFav ? "is-fav" : ""}`}
                          aria-pressed={isFav}
                          onClick={() => handleToggleFavoriteClick(q.id, isFav)}
                        >
                          <Bookmark aria-hidden="true" fill={isFav ? "currentColor" : "none"} />
                          <span>{isFav ? "已收藏" : "收藏"}</span>
                          <em className={`browse-chip-count ${favCount > 0 ? "has-count" : ""}`}>{favCount}</em>
                        </button>
                        <button
                          type="button"
                          className={`browse-chip-btn ${commentsOpen ? "active" : ""}`}
                          onClick={() => setOpenCommentId(commentsOpen ? "" : q.id)}
                        >
                          <MessageSquare aria-hidden="true" />
                          <span>讨论</span>
                          <em className={`browse-chip-count ${cmtCount > 0 ? "has-count" : ""}`}>{cmtCount}</em>
                        </button>
                      </div>
                    </div>

                    <h2 className="browse-stem">{q.question}</h2>

                    {displayedOptions.length > 0 && (
                      <ul className="browse-options">
                        {displayedOptions.map(([k, v]) => {
                          const isCorrect = answerSet.has(k.trim().toUpperCase());
                          const highlightCorrect = showAnswers && isCorrect;
                          return (
                            <li key={k} className={highlightCorrect ? "is-correct" : undefined}>
                              <span className="browse-opt-key">
                                {highlightCorrect ? <Check aria-hidden="true" /> : k}
                              </span>
                              <span className="browse-opt-text">
                                {highlightCorrect && <b>{k}. </b>}
                                {v}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {isMasked ? (
                      <button
                        type="button"
                        className="browse-reveal-bar"
                        onClick={() => setRevealedIds((prev) => ({ ...prev, [q.id]: true }))}
                      >
                        <Eye aria-hidden="true" />
                        <span>点击展开本题标准答案与解析</span>
                      </button>
                    ) : (
                      <div className="browse-answer-box">
                        <div className="browse-answer-line">
                          <span className="browse-answer-label">标准答案</span>
                          <strong className={q.answers?.length ? "" : "is-pending"}>
                            {q.answers?.length ? q.answers.join("、") : "答案待核对"}
                          </strong>
                        </div>
                        {hasBankExp && (
                          <div className="browse-exp">
                            <span>解析</span>
                            <p>{q.explanation}</p>
                          </div>
                        )}
                        {aiExp && (
                          <div className="browse-ai-exp">
                            <span><Sparkles aria-hidden="true" />AI 解析</span>
                            <DeepSeekMarkdown content={aiExp} />
                          </div>
                        )}
                      </div>
                    )}

                    {commentsOpen && (
                      <div className="browse-comments-wrap">
                        <QuestionComments
                          courseSlug={course.slug}
                          questionId={q.id}
                          user={user}
                          onLogin={onLogin}
                          onViewUser={onViewUser}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>

      {!loading && filtered.length > 0 && (
        <footer className="browse-footer">
          <div className="browse-footer-inner">
            <ListPagination
              page={safePage}
              pageSize={pageSize}
              total={filtered.length}
              onPage={goToPage}
            />
          </div>
        </footer>
      )}
    </Dialog>
  );
}
