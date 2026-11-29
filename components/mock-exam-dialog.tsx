"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import {
  ArrowLeft, ArrowRight, Bookmark, BookmarkCheck, Check, CheckCircle2,
  Clock, Flag, Grid2X2, History, RotateCcw, Send, Trash2, X, XCircle,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { buildMockExamPaper, MOCK_EXAM_SECTIONS } from "../lib/mock-exam";
import { fetchBankCategories, type QuestionCategory } from "../lib/question-categories";
import QuestionCategoryBar from "./question-category-picker";

type ExamQuestion = {
  id: string;
  section: string;
  type: "single_choice" | "multiple_choice" | "true_false" | "fill_blank" | "short_answer";
  question: string;
  options: Record<string, string>;
  answers: string[];
  explanation?: string;
  optionKeyMap?: Record<string, string>;
};

type ExamAnswer = {
  choices: string[];
  textAnswer: string;
};

type GradedItem = {
  index: number;
  question: ExamQuestion;
  answer: ExamAnswer;
  status: "correct" | "wrong" | "unanswered" | "pending";
};

type ReviewFilter = "all" | "wrong" | "unanswered" | "correct";

type MockExamRecord = {
  id: string;
  slug: string;
  score: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  totalCount: number;
  gradableCount: number;
  durationSeconds: number;
  createdAt: string;
};

type MockExamHistoryStats = {
  count: number;
  bestScore: number | null;
  avgScore: number | null;
  latestScore: number | null;
  passCount: number;
};

type MockExamHistoryState = {
  items: MockExamRecord[];
  stats: MockExamHistoryStats;
};

const EMPTY_HISTORY: MockExamHistoryState = {
  items: [],
  stats: { count: 0, bestScore: null, avgScore: null, latestScore: null, passCount: 0 },
};

const historyDateFormatter = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatRecordTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : historyDateFormatter.format(date);
}

function scoreTone(score: number): "great" | "pass" | "low" {
  return score >= 85 ? "great" : score >= 60 ? "pass" : "low";
}

const QUESTION_TYPES: Record<ExamQuestion["type"], string> = {
  single_choice: "单选题",
  multiple_choice: "多选题",
  true_false: "判断题",
  fill_blank: "填空题",
  short_answer: "简答题",
};

const EMPTY_ANSWER: ExamAnswer = { choices: [], textAnswer: "" };

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function hasAnswer(question: ExamQuestion, answer: ExamAnswer): boolean {
  const isText = question.type === "fill_blank" || question.type === "short_answer";
  return isText ? Boolean(answer.textAnswer.trim()) : answer.choices.length > 0;
}

function gradeQuestion(question: ExamQuestion, answer: ExamAnswer): "correct" | "wrong" | "unanswered" | "pending" {
  const hasRef = question.answers.some((item) => item.trim());
  if (!hasRef) return "pending";
  if (!hasAnswer(question, answer)) return "unanswered";
  if (question.type === "short_answer") return "correct";
  if (question.type === "fill_blank") {
    const norm = answer.textAnswer.replace(/\s+/g, "").toLowerCase();
    return question.answers.some((item) => item.replace(/\s+/g, "").toLowerCase() === norm) ? "correct" : "wrong";
  }
  const ok = answer.choices.length === question.answers.length
    && answer.choices.every((choice) => question.answers.includes(choice));
  return ok ? "correct" : "wrong";
}

export default function MockExamDialog({
  course,
  favorites,
  onToggleFavorite,
  onExamComplete,
  onProgressSynced,
  onClose,
  onToast,
}: {
  course: { slug: string; course: string };
  favorites: readonly string[];
  onToggleFavorite: (questionId: string) => void;
  onExamComplete: (summary: { answered: number; correct: number; wrongIds: string[]; correctIds: string[] }) => void;
  onProgressSynced?: () => void;
  onClose: () => void;
  onToast: (message: string) => void;
}) {
  const [round, setRound] = useState(0);
  const [allQuestions, setAllQuestions] = useState<ExamQuestion[]>([]);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [paperCounts, setPaperCounts] = useState({ single_choice: 0, multiple_choice: 0, true_false: 0 });
  const [categories, setCategories] = useState<QuestionCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState<"taking" | "result">("taking");
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, ExamAnswer>>({});
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<MockExamHistoryState>(EMPTY_HISTORY);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [latestRecordId, setLatestRecordId] = useState<string | null>(null);
  const [deletingRecordId, setDeletingRecordId] = useState<string | null>(null);
  const [filter, setFilter] = useState<ReviewFilter>("all");
  const screenRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}/mock-exams?limit=30`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => (res.ok ? (res.json() as Promise<MockExamHistoryState>) : null))
      .then((payload) => {
        if (!controller.signal.aborted && payload && Array.isArray(payload.items)) {
          setHistory(payload);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoaded(true);
      });
    return () => controller.abort();
  }, [course.slug]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}`, { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error("题库加载失败");
          return response.json() as Promise<{ questions?: ExamQuestion[] }>;
        }),
      fetchBankCategories(course.slug, controller.signal).catch(() => [] as QuestionCategory[]),
    ])
      .then(([bank, loadedCategories]) => {
        if (controller.signal.aborted) return;
        const list = Array.isArray(bank.questions) ? bank.questions : [];
        const paper = buildMockExamPaper(list);
        setAllQuestions(list);
        setQuestions(paper.questions);
        setPaperCounts(paper.counts);
        setCategories(loadedCategories);
        setError("");
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "题库加载失败");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [course.slug, round]);

  useEffect(() => {
    if (loading || error || phase !== "taking" || !questions.length) return;
    const timer = window.setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [loading, error, phase, questions.length]);

  const question = questions[index];
  const currentAnswer = question ? (answers[question.id] ?? EMPTY_ANSWER) : EMPTY_ANSWER;
  const isMulti = question?.type === "multiple_choice";
  const isText = question?.type === "fill_blank" || question?.type === "short_answer";

  const answeredCount = useMemo(
    () => questions.filter((q) => hasAnswer(q, answers[q.id] ?? EMPTY_ANSWER)).length,
    [questions, answers],
  );
  const unansweredCount = questions.length - answeredCount;

  const gradedItems: GradedItem[] = useMemo(() => {
    if (phase !== "result") return [];
    return questions.map((q, idx) => {
      const ans = answers[q.id] ?? EMPTY_ANSWER;
      return { index: idx, question: q, answer: ans, status: gradeQuestion(q, ans) };
    });
  }, [phase, questions, answers]);

  const stats = useMemo(() => {
    const correct = gradedItems.filter((item) => item.status === "correct").length;
    const wrong = gradedItems.filter((item) => item.status === "wrong").length;
    const unanswered = gradedItems.filter((item) => item.status === "unanswered").length;
    const pending = gradedItems.filter((item) => item.status === "pending").length;
    const gradableTotal = gradedItems.length - pending;
    const score = gradableTotal ? Math.round((correct / gradableTotal) * 100) : 0;
    return { correct, wrong, unanswered, pending, gradableTotal, score };
  }, [gradedItems]);

  const paperSections = useMemo(() => {
    const groups: { type: "single_choice" | "multiple_choice" | "true_false"; label: string; indices: number[] }[] = [];
    for (const spec of MOCK_EXAM_SECTIONS) {
      const indices: number[] = [];
      questions.forEach((q, idx) => {
        if (q.type === spec.type) indices.push(idx);
      });
      if (indices.length > 0) groups.push({ type: spec.type, label: spec.label, indices });
    }
    return groups;
  }, [questions]);

  const compositionText = useMemo(() => {
    const parts: string[] = [];
    if (paperCounts.single_choice > 0) parts.push(`单选 ${paperCounts.single_choice}`);
    if (paperCounts.multiple_choice > 0) parts.push(`多选 ${paperCounts.multiple_choice}`);
    if (paperCounts.true_false > 0) parts.push(`判断 ${paperCounts.true_false}`);
    return parts.join(" · ");
  }, [paperCounts]);

  const visibleReview = useMemo(() => {
    if (filter === "all") return gradedItems;
    return gradedItems.filter((item) => item.status === filter);
  }, [gradedItems, filter]);

  const syncExamAttempts = useCallback(async (items: GradedItem[]) => {
    const attempts = items
      .filter((item) => item.status === "correct" || item.status === "wrong")
      .map((item) => {
        const textMode = item.question.type === "fill_blank" || item.question.type === "short_answer";
        const mappedChoices = item.answer.choices.map((k) => item.question.optionKeyMap?.[k] ?? k);
        return {
          questionId: item.question.id,
          ...(textMode ? { textAnswer: item.answer.textAnswer } : { choices: mappedChoices }),
        };
      });
    if (!attempts.length) return;
    try {
      const res = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}/attempts/batch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ attempts }),
        keepalive: true,
      });
      if (res.ok) onProgressSynced?.();
    } catch {
      // Non-blocking background sync.
    }
  }, [course.slug, onProgressSynced]);

  const saveMockExamResult = useCallback(async (payload: {
    score: number;
    correctCount: number;
    wrongCount: number;
    unansweredCount: number;
    totalCount: number;
    gradableCount: number;
    durationSeconds: number;
  }) => {
    try {
      const res = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}/mock-exams`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return;
      const body = await res.json() as MockExamHistoryState & { record?: MockExamRecord };
      if (Array.isArray(body.items) && body.stats) {
        setHistory({ items: body.items, stats: body.stats });
        setHistoryLoaded(true);
      }
      if (body.record?.id) setLatestRecordId(body.record.id);
    } catch {
      // Non-blocking save.
    }
  }, [course.slug]);

  const deleteHistoryRecord = async (recordId: string) => {
    if (deletingRecordId) return;
    setDeletingRecordId(recordId);
    try {
      const res = await authenticatedFetch(
        `/api/ai/banks/${encodeURIComponent(course.slug)}/mock-exams/${encodeURIComponent(recordId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        onToast("删除失败");
        return;
      }
      const body = await res.json() as MockExamHistoryState;
      if (Array.isArray(body.items) && body.stats) {
        setHistory({ items: body.items, stats: body.stats });
      }
      if (latestRecordId === recordId) setLatestRecordId(null);
    } catch {
      onToast("删除失败");
    } finally {
      setDeletingRecordId(null);
    }
  };

  const finalizeExam = () => {
    setConfirmSubmitOpen(false);
    setSheetOpen(false);
    const items: GradedItem[] = questions.map((q, idx) => {
      const ans = answers[q.id] ?? EMPTY_ANSWER;
      return { index: idx, question: q, answer: ans, status: gradeQuestion(q, ans) };
    });
    const correctIds = items.filter((item) => item.status === "correct").map((item) => item.question.id);
    const wrongIds = items.filter((item) => item.status === "wrong").map((item) => item.question.id);
    const unanswered = items.filter((item) => item.status === "unanswered").length;
    const pending = items.filter((item) => item.status === "pending").length;
    const gradableTotal = items.length - pending;
    const score = gradableTotal ? Math.round((correctIds.length / gradableTotal) * 100) : 0;
    setPhase("result");
    setFilter(wrongIds.length > 0 ? "wrong" : "all");
    onExamComplete({
      answered: correctIds.length + wrongIds.length,
      correct: correctIds.length,
      wrongIds,
      correctIds,
    });
    void saveMockExamResult({
      score,
      correctCount: correctIds.length,
      wrongCount: wrongIds.length,
      unansweredCount: unanswered,
      totalCount: items.length,
      gradableCount: gradableTotal,
      durationSeconds: elapsedSeconds,
    });
    void syncExamAttempts(items);
    screenRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const requestSubmit = () => {
    if (unansweredCount > 0) setConfirmSubmitOpen(true);
    else finalizeExam();
  };

  const requestExit = () => {
    if (phase === "taking" && answeredCount > 0) setConfirmExitOpen(true);
    else onClose();
  };

  const restartExam = () => {
    setLoading(true);
    setError("");
    setPhase("taking");
    setIndex(0);
    setAnswers({});
    setMarked({});
    setElapsedSeconds(0);
    setLatestRecordId(null);
    setFilter("all");
    setSheetOpen(false);
    setRound((r) => r + 1);
  };

  const selectChoice = (key: string) => {
    if (!question || phase !== "taking") return;
    setAnswers((old) => {
      const prev = old[question.id] ?? EMPTY_ANSWER;
      const nextChoices = isMulti
        ? (prev.choices.includes(key) ? prev.choices.filter((item) => item !== key) : [...prev.choices, key])
        : [key];
      return { ...old, [question.id]: { ...prev, choices: nextChoices } };
    });
  };

  const updateText = (value: string) => {
    if (!question || phase !== "taking") return;
    setAnswers((old) => {
      const prev = old[question.id] ?? EMPTY_ANSWER;
      return { ...old, [question.id]: { ...prev, textAnswer: value } };
    });
  };

  const toggleMark = () => {
    if (!question) return;
    setMarked((old) => ({ ...old, [question.id]: !old[question.id] }));
  };

  const scrollToReviewItem = (itemIndex: number) => {
    setFilter("all");
    window.requestAnimationFrame(() => {
      document.getElementById(`exam-review-${itemIndex}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const scoreVerdict = stats.score >= 85 ? { label: "优秀", tone: "great" }
    : stats.score >= 60 ? { label: "及格", tone: "pass" }
    : { label: "待加强", tone: "low" };

  return (
    <Dialog
      open
      fullScreen
      onClose={requestExit}
      aria-label={`${course.course} 模拟考试`}
      slotProps={{ paper: { className: "practice-screen mock-exam-screen", ref: screenRef } }}
    >
      <header className="mock-exam-header">
        <button type="button" aria-label="退出模拟考试" onClick={requestExit}>
          <ArrowLeft />
        </button>
        <div className="mock-exam-title">
          <strong title={course.course}>{course.course}</strong>
          <span>模拟考试{phase === "result" ? " · 成绩结算" : ""}</span>
        </div>
        <div className="mock-exam-tools">
          <button
            type="button"
            className="mock-history-btn"
            onClick={() => setHistoryOpen(true)}
            title="查看历史成绩"
          >
            <History aria-hidden="true" />
            <span>历史成绩</span>
            {history.stats.count > 0 && <em>{history.stats.count}</em>}
          </button>
          {phase === "taking" && !loading && !error && questions.length > 0 && (
            <>
              <span className="mock-exam-timer" aria-label="已用时间">
                <Clock aria-hidden="true" />
                {formatDuration(elapsedSeconds)}
              </span>
              <button
                type="button"
                className="mock-sheet-btn"
                onClick={() => setSheetOpen(true)}
              >
                <Grid2X2 aria-hidden="true" />
                <span>答题卡 {answeredCount}/{questions.length}</span>
              </button>
              <button type="button" className="mock-submit-btn" onClick={requestSubmit}>
                <Send aria-hidden="true" />交卷
              </button>
            </>
          )}
          {phase === "result" && (
            <button type="button" className="mock-submit-btn" onClick={restartExam}>
              <RotateCcw aria-hidden="true" />再来一套
            </button>
          )}
        </div>
      </header>

      {phase === "taking" && (
        <div className="practice-progress">
          <i style={{ width: `${questions.length ? (answeredCount / questions.length) * 100 : 0}%` }} />
        </div>
      )}

      {loading ? (
        <div className="practice-loading"><span /><h2>正在随机组卷…</h2></div>
      ) : error ? (
        <div className="practice-loading"><XCircle /><h2>{error}</h2></div>
      ) : !questions.length ? (
        <div className="practice-loading"><XCircle /><h2>本题库暂无单选、多选或判断题</h2></div>
      ) : phase === "taking" && question ? (
        <main className="question-wrap mock-taking-wrap">
          <div className="question-meta">
            <span>{QUESTION_TYPES[question.type]}</span>
            {question.section && <small>{question.section}</small>}
            <button
              type="button"
              className={`mock-mark-btn ${marked[question.id] ? "active" : ""}`}
              onClick={toggleMark}
            >
              <Flag aria-hidden="true" />
              {marked[question.id] ? "已标记" : "标记"}
            </button>
            <b>{index + 1} / {questions.length}</b>
          </div>

          <h1>{question.question}</h1>

          {isText ? (
            <textarea
              className="text-answer"
              rows={question.type === "short_answer" ? 6 : 3}
              maxLength={10000}
              value={currentAnswer.textAnswer}
              onChange={(event) => updateText(event.target.value)}
              placeholder={question.type === "short_answer" ? "写下你的作答要点（交卷后对照参考答案）" : "请输入答案（交卷后统一判分）"}
            />
          ) : (
            <div className="option-list">
              {Object.entries(question.options)
                .sort(([left], [right]) => left.localeCompare(right))
                .map(([key, value]) => {
                  const selected = currentAnswer.choices.includes(key);
                  return (
                    <button
                      type="button"
                      key={key}
                      className={selected ? "selected" : ""}
                      aria-pressed={selected}
                      onClick={() => selectChoice(key)}
                    >
                      <i>{key}</i>
                      <span>{value}</span>
                    </button>
                  );
                })}
            </div>
          )}

          <footer className="mock-taking-footer">
            <button type="button" disabled={index === 0} onClick={() => setIndex((i) => Math.max(0, i - 1))}>
              上一题
            </button>
            <button type="button" className="mock-mobile-sheet" onClick={() => setSheetOpen(true)}>
              答题卡 {answeredCount}/{questions.length}
            </button>
            {index < questions.length - 1 ? (
              <button type="button" className="primary" onClick={() => setIndex((i) => Math.min(questions.length - 1, i + 1))}>
                下一题<ArrowRight aria-hidden="true" />
              </button>
            ) : (
              <button type="button" className="primary" onClick={requestSubmit}>
                交卷查看成绩
              </button>
            )}
          </footer>
        </main>
      ) : (
        <main className="mock-result-wrap">
          <section className="mock-score-card" aria-label="考试成绩结算">
            <div className="mock-score-hero">
              <div className={`mock-score-ring ${scoreVerdict.tone}`}>
                <strong>{stats.score}</strong>
                <span>分</span>
              </div>
              <div className="mock-score-summary">
                <div className="mock-score-heading">
                  <h1>模拟考试完成</h1>
                  <em className={`mock-verdict ${scoreVerdict.tone}`}>{scoreVerdict.label}</em>
                </div>
                <p>
                  {compositionText ? `${compositionText}（共 ${questions.length} 题）· ` : `共 ${questions.length} 题 · `}
                  答对 {stats.correct} / {stats.gradableTotal} 题
                  {stats.pending > 0 ? `（另有 ${stats.pending} 题答案待核对）` : ""}
                </p>
                <div className="mock-score-actions">
                  <button type="button" className="primary" onClick={restartExam}>
                    <RotateCcw aria-hidden="true" />再来一套
                  </button>
                  <button type="button" onClick={onClose}>返回题库</button>
                </div>
              </div>
            </div>

            <div className="mock-stat-grid">
              <article className="correct">
                <span>答对</span>
                <strong>{stats.correct}</strong>
              </article>
              <article className="wrong">
                <span>答错</span>
                <strong>{stats.wrong}</strong>
              </article>
              <article className="unanswered">
                <span>未答</span>
                <strong>{stats.unanswered}</strong>
              </article>
              <article>
                <span>用时</span>
                <strong>{formatDuration(elapsedSeconds)}</strong>
              </article>
            </div>

            <div className="mock-result-sheet">
              <div className="mock-result-sheet-head">
                <strong>答题情况</strong>
                <div className="mock-legend">
                  <span><i className="dot correct" />答对</span>
                  <span><i className="dot wrong" />答错</span>
                  <span><i className="dot unanswered" />未答</span>
                </div>
              </div>
              <div className="mock-sheet-sections">
                {paperSections.map((section) => (
                  <div key={section.type} className="mock-sheet-group">
                    <div className="mock-sheet-group-label">{section.label}<span>{section.indices.length} 题</span></div>
                    <div className="mock-number-grid">
                      {section.indices.map((idx) => {
                        const item = gradedItems[idx];
                        if (!item) return null;
                        return (
                          <button
                            type="button"
                            key={item.question.id}
                            className={`mock-num ${item.status}`}
                            onClick={() => scrollToReviewItem(item.index)}
                          >
                            {item.index + 1}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {history.items.length > 0 && (
            <section className="mock-history-card" aria-label="历史成绩">
              <div className="mock-history-head">
                <div className="mock-history-title">
                  <History aria-hidden="true" />
                  <strong>历史成绩</strong>
                  <span className="mock-history-meta">
                    最高 {history.stats.bestScore} 分 · 均分 {history.stats.avgScore} 分 · {history.stats.count} 次
                  </span>
                </div>
                {history.items.length > 5 && (
                  <button type="button" className="mock-history-more" onClick={() => setHistoryOpen(true)}>
                    全部 {history.stats.count} 次
                  </button>
                )}
              </div>

              {history.items.length >= 2 && (
                <div className="mock-history-trend" aria-label="近期分数趋势">
                  {history.items.slice(0, 12).reverse().map((rec) => {
                    const tone = scoreTone(rec.score);
                    return (
                      <div
                        key={rec.id}
                        className={`mock-trend-col ${tone} ${rec.id === latestRecordId ? "current" : ""}`}
                        title={`${rec.score} 分 · ${formatRecordTime(rec.createdAt)}`}
                      >
                        <span className="mock-trend-val">{rec.score}</span>
                        <div className="mock-trend-track">
                          <i style={{ height: `${Math.max(10, rec.score)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <ul className="mock-history-list">
                {history.items.slice(0, 5).map((rec) => {
                  const tone = scoreTone(rec.score);
                  return (
                    <li key={rec.id} className={`mock-history-row ${rec.id === latestRecordId ? "current" : ""}`}>
                      <span className={`mock-history-score ${tone}`}>
                        <strong>{rec.score}</strong>分
                      </span>
                      <div className="mock-history-detail">
                        <span>
                          对 {rec.correctCount}/{rec.gradableCount || rec.totalCount} · 错 {rec.wrongCount}
                          {rec.unansweredCount > 0 ? ` · 未答 ${rec.unansweredCount}` : ""}
                        </span>
                        {rec.id === latestRecordId && <em className="mock-history-now">本次</em>}
                      </div>
                      <span className="mock-history-dur">{formatDuration(rec.durationSeconds)}</span>
                      <time className="mock-history-time">{formatRecordTime(rec.createdAt)}</time>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="mock-review-section" aria-label="逐题解析">
            <div className="mock-review-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={filter === "all"} onClick={() => setFilter("all")}>
                全部 <em>{gradedItems.length}</em>
              </button>
              <button type="button" role="tab" aria-selected={filter === "wrong"} onClick={() => setFilter("wrong")}>
                错题 <em>{stats.wrong}</em>
              </button>
              <button type="button" role="tab" aria-selected={filter === "unanswered"} onClick={() => setFilter("unanswered")}>
                未答 <em>{stats.unanswered}</em>
              </button>
              <button type="button" role="tab" aria-selected={filter === "correct"} onClick={() => setFilter("correct")}>
                答对 <em>{stats.correct}</em>
              </button>
            </div>

            {visibleReview.length === 0 ? (
              <div className="mock-review-empty">
                <CheckCircle2 aria-hidden="true" />
                <span>当前筛选下没有题目</span>
              </div>
            ) : (
              <div className="mock-review-list">
                {visibleReview.map((item) => {
                  const isFav = favorites.includes(item.question.id);
                  const textMode = item.question.type === "fill_blank" || item.question.type === "short_answer";
                  const statusLabel = item.status === "correct" ? "回答正确"
                    : item.status === "wrong" ? "回答错误"
                    : item.status === "unanswered" ? "未作答"
                    : "答案待核对";
                  return (
                    <article
                      id={`exam-review-${item.index}`}
                      key={item.question.id}
                      className={`mock-review-card ${item.status}`}
                    >
                      <header className="mock-review-head">
                        <span className="mock-review-no">第 {item.index + 1} 题</span>
                        <span className="mock-review-type">{QUESTION_TYPES[item.question.type]}</span>
                        <em className={`mock-review-status ${item.status}`}>{statusLabel}</em>
                        <button
                          type="button"
                          className={`mock-fav-btn ${isFav ? "active" : ""}`}
                          onClick={() => onToggleFavorite(item.question.id)}
                        >
                          {isFav ? <BookmarkCheck fill="currentColor" aria-hidden="true" /> : <Bookmark aria-hidden="true" />}
                          {isFav ? "已收藏" : "收藏"}
                        </button>
                      </header>

                      <QuestionCategoryBar
                        slug={course.slug}
                        questionId={item.question.id}
                        allQuestions={allQuestions}
                        categories={categories}
                        onCategoriesChange={setCategories}
                        onToast={onToast}
                      />

                      <h3>{item.question.question}</h3>

                      {textMode ? (
                        <div className="mock-text-compare">
                          <div><b>你的作答</b><span>{item.answer.textAnswer.trim() || "（未作答）"}</span></div>
                          <div className="ref"><b>参考答案</b><span>{item.question.answers.join("\n") || "答案待核对"}</span></div>
                        </div>
                      ) : (
                        <div className="option-list mock-review-options">
                          {Object.entries(item.question.options)
                            .sort(([left], [right]) => left.localeCompare(right))
                            .map(([key, value]) => {
                              const picked = item.answer.choices.includes(key);
                              const isRight = item.question.answers.includes(key);
                              const cls = item.status === "pending"
                                ? (picked ? "selected" : "")
                                : isRight ? "correct" : picked ? "wrong" : "";
                              return (
                                <div key={key} className={`mock-review-opt ${cls}`}>
                                  <i>{key}</i>
                                  <span>{value}</span>
                                  {item.status !== "pending" && isRight && <Check aria-hidden="true" />}
                                </div>
                              );
                            })}
                        </div>
                      )}

                      <div className={`mock-review-answer ${item.status}`}>
                        <strong>
                          {item.status === "pending"
                            ? "答案待核对"
                            : item.status === "correct"
                              ? `正确答案：${item.question.answers.join("、")}`
                              : `你的答案：${textMode ? (item.answer.textAnswer.trim() || "未作答") : (item.answer.choices.join("、") || "未作答")}　｜　正确答案：${item.question.answers.join("、")}`}
                        </strong>
                        {item.question.explanation?.trim() && <p>{item.question.explanation}</p>}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      )}

      <Dialog open={sheetOpen} onClose={() => setSheetOpen(false)} maxWidth="sm" fullWidth slotProps={{ paper: { className: "soft-dialog mock-sheet-dialog" } }}>
        <DialogTitle>
          <div className="dialog-heading">
            <span className="dialog-icon"><Grid2X2 /></span>
            <div>
              <strong>答题卡</strong>
              <small>已答 {answeredCount} / {questions.length} 题 · 未答 {unansweredCount} 题</small>
            </div>
            <button type="button" aria-label="关闭答题卡" onClick={() => setSheetOpen(false)}><X /></button>
          </div>
        </DialogTitle>
        <DialogContent>
          <div className="mock-sheet-sections">
            {paperSections.map((section) => (
              <div key={section.type} className="mock-sheet-group">
                <div className="mock-sheet-group-label">{section.label}<span>{section.indices.length} 题</span></div>
                <div className="mock-number-grid sheet">
                  {section.indices.map((idx) => {
                    const q = questions[idx];
                    const done = hasAnswer(q, answers[q.id] ?? EMPTY_ANSWER);
                    const isMarked = Boolean(marked[q.id]);
                    return (
                      <button
                        type="button"
                        key={q.id}
                        className={`mock-num ${done ? "answered" : "unanswered"} ${idx === index ? "current" : ""} ${isMarked ? "marked" : ""}`}
                        onClick={() => { setIndex(idx); setSheetOpen(false); }}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <div className="mock-sheet-footer">
            <div className="mock-legend">
              <span><i className="dot answered" />已答</span>
              <span><i className="dot unanswered" />未答</span>
              <span><i className="dot marked" />已标记</span>
            </div>
            <button type="button" className="mock-submit-btn" onClick={requestSubmit}>
              <Send aria-hidden="true" />交卷
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmSubmitOpen} onClose={() => setConfirmSubmitOpen(false)} maxWidth="xs" fullWidth slotProps={{ paper: { className: "soft-dialog practice-restart-dialog" } }}>
        <DialogTitle>确认现在交卷？</DialogTitle>
        <DialogContent>
          <p>还有 {unansweredCount} 道题未作答，交卷后将立即批改并显示成绩与解析。</p>
          <div className="practice-confirm-actions">
            <button type="button" onClick={() => setConfirmSubmitOpen(false)}>继续答题</button>
            <button type="button" className="primary" onClick={finalizeExam}>确认交卷</button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={historyOpen} onClose={() => setHistoryOpen(false)} maxWidth="sm" fullWidth slotProps={{ paper: { className: "soft-dialog mock-history-dialog" } }}>
        <DialogTitle>
          <div className="dialog-heading">
            <span className="dialog-icon"><History /></span>
            <div>
              <strong>历史成绩</strong>
              <small>{course.course}</small>
            </div>
            <button type="button" aria-label="关闭历史成绩" onClick={() => setHistoryOpen(false)}><X /></button>
          </div>
        </DialogTitle>
        <DialogContent>
          {!historyLoaded ? (
            <p className="mock-history-empty">加载中…</p>
          ) : history.items.length === 0 ? (
            <p className="mock-history-empty">暂无历史成绩，交卷后自动记录</p>
          ) : (
            <div className="mock-history-modal-body">
              <div className="mock-history-stats">
                <article>
                  <span>最高分</span>
                  <strong>{history.stats.bestScore}</strong>
                </article>
                <article>
                  <span>平均分</span>
                  <strong>{history.stats.avgScore}</strong>
                </article>
                <article>
                  <span>及格</span>
                  <strong>{history.stats.passCount}/{history.stats.count}</strong>
                </article>
                <article>
                  <span>次数</span>
                  <strong>{history.stats.count}</strong>
                </article>
              </div>

              {history.items.length >= 2 && (
                <div className="mock-history-trend" aria-label="近期分数趋势">
                  {history.items.slice(0, 12).reverse().map((rec) => {
                    const tone = scoreTone(rec.score);
                    return (
                      <div
                        key={rec.id}
                        className={`mock-trend-col ${tone} ${rec.id === latestRecordId ? "current" : ""}`}
                        title={`${rec.score} 分 · ${formatRecordTime(rec.createdAt)}`}
                      >
                        <span className="mock-trend-val">{rec.score}</span>
                        <div className="mock-trend-track">
                          <i style={{ height: `${Math.max(10, rec.score)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <ul className="mock-history-list modal">
                {history.items.map((rec) => {
                  const tone = scoreTone(rec.score);
                  return (
                    <li key={rec.id} className={`mock-history-row ${rec.id === latestRecordId ? "current" : ""}`}>
                      <span className={`mock-history-score ${tone}`}>
                        <strong>{rec.score}</strong>分
                      </span>
                      <div className="mock-history-detail">
                        <span>
                          对 {rec.correctCount}/{rec.gradableCount || rec.totalCount} · 错 {rec.wrongCount}
                          {rec.unansweredCount > 0 ? ` · 未答 ${rec.unansweredCount}` : ""}
                        </span>
                        {rec.id === latestRecordId && <em className="mock-history-now">本次</em>}
                      </div>
                      <span className="mock-history-dur">{formatDuration(rec.durationSeconds)}</span>
                      <time className="mock-history-time">{formatRecordTime(rec.createdAt)}</time>
                      <button
                        type="button"
                        className="mock-history-del"
                        aria-label="删除此条成绩"
                        disabled={deletingRecordId === rec.id}
                        onClick={() => void deleteHistoryRecord(rec.id)}
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={confirmExitOpen} onClose={() => setConfirmExitOpen(false)} maxWidth="xs" fullWidth slotProps={{ paper: { className: "soft-dialog practice-restart-dialog" } }}>
        <DialogTitle>退出当前模拟考试？</DialogTitle>
        <DialogContent>
          <p>当前已作答 {answeredCount} 题，退出后本次未交卷的记录不会保存。</p>
          <div className="practice-confirm-actions">
            <button type="button" onClick={() => setConfirmExitOpen(false)}>继续考试</button>
            <button type="button" className="primary" onClick={onClose}>确定退出</button>
          </div>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
