"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import {
  ArrowLeft, Bookmark, BookmarkCheck, Check, CheckCircle2,
  Flag, Grid2X2, RotateCcw, X, XCircle,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { buildDisplayOptions } from "../lib/memorization";
import { fetchBankCategories, type CategoryFilter, type QuestionCategory } from "../lib/question-categories";
import QuestionComments from "./question-comments";
import QuestionCategoryBar from "./question-category-picker";
import DeepSeekMarkdown from "./deepseek-markdown";

export type Mode = "顺序练习" | "随机练习" | "模拟考试";
export type Question = {
  id: string;
  section: string;
  type: "single_choice" | "multiple_choice" | "true_false" | "fill_blank" | "short_answer";
  question: string;
  options: Record<string, string>;
  answers: string[];
  explanation?: string;
  aiExplanation?: string;
};
export type BankContributor = { id: string; name: string };
export type BankAttribution = { uploadedBy?: BankContributor | null; contributors?: BankContributor[] };
export type Bank = BankAttribution & { course: string; slug: string; sourceFile: string; generatedAt: string; questionCount: number; questions: Question[]; adminUpdatedAt?: string; adminUpdateLabel?: string };
export type Course = BankAttribution & { slug: string; course: string; sourceFile: string; generatedAt: string; questionCount: number; adminUpdatedAt?: string; adminUpdateLabel?: string };
export type Study = { favorites: string[]; mistakes: string[]; answered: number; correct: number; lastIndex: Record<string, number> };
export type StudentVerificationInfo = { studentId: string; cumtEmail: string; verifiedAt: string };
export type AppUser = { id: string; email: string; name: string; createdAt: string; avatarUrl?: string | null; hangerEligible?: boolean; isAdmin?: boolean; isSuperAdmin?: boolean; skin?: string; isCumtVerified?: boolean; studentVerification?: StudentVerificationInfo | null };
export type PracticeRequest = { course: { slug: string; course: string }; mode: Mode; startIndex: number; categoryFilter?: CategoryFilter | null };
type AnswerRecord = { choices: string[]; textAnswer: string; checked: boolean; correct?: boolean };

type NavFilter = "all" | "todo" | "wrong" | "fav";

const EMPTY_CHOICES: string[] = [];

function PracticeQuestionNav({
  questions,
  currentIndex,
  records,
  serverPracticed,
  favorites,
  mistakes,
  onJump,
  inDrawer = false,
}: {
  questions: Question[];
  currentIndex: number;
  records: Record<string, AnswerRecord>;
  serverPracticed: ReadonlySet<string>;
  favorites: ReadonlySet<string>;
  mistakes: ReadonlySet<string>;
  onJump: (targetIndex: number) => void;
  inDrawer?: boolean;
}) {
  const [navFilter, setNavFilter] = useState<NavFilter>("all");
  const [jumpDraft, setJumpDraft] = useState("");
  const currentBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    currentBtnRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [currentIndex, navFilter, inDrawer]);

  const doneCount = useMemo(() => {
    let n = 0;
    for (const q of questions) {
      if (records[q.id]?.checked || serverPracticed.has(q.id)) n += 1;
    }
    return n;
  }, [questions, records, serverPracticed]);

  const visibleIndices = useMemo(() => {
    const out: number[] = [];
    questions.forEach((q, idx) => {
      const rec = records[q.id];
      const isDone = Boolean(rec?.checked || serverPracticed.has(q.id));
      const isWrong = (rec?.checked && rec.correct === false) || mistakes.has(q.id);
      const isFav = favorites.has(q.id);
      if (navFilter === "todo" && isDone) return;
      if (navFilter === "wrong" && !isWrong) return;
      if (navFilter === "fav" && !isFav) return;
      out.push(idx);
    });
    return out;
  }, [questions, records, serverPracticed, mistakes, favorites, navFilter]);

  const submitJump = () => {
    const num = Number.parseInt(jumpDraft.trim(), 10);
    if (!Number.isFinite(num) || num < 1 || num > questions.length) return;
    setJumpDraft("");
    onJump(num - 1);
  };

  return (
    <div className="practice-nav-panel">
      {!inDrawer && (
        <div className="practice-nav-head">
          <span className="practice-nav-title">
            <Grid2X2 aria-hidden="true" />
            <span>题目导航</span>
          </span>
          <span className="practice-nav-count">已练 {doneCount}/{questions.length}</span>
        </div>
      )}

      <form
        className="practice-nav-jump"
        onSubmit={(event) => {
          event.preventDefault();
          submitJump();
        }}
      >
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={questions.length}
          value={jumpDraft}
          onChange={(event) => setJumpDraft(event.target.value)}
          placeholder={`输入题号 1-${questions.length}`}
          aria-label="输入题号快速跳转"
        />
        <button type="submit">跳转</button>
      </form>

      <div className="practice-nav-filters" role="tablist" aria-label="题号筛选">
        <button type="button" role="tab" aria-selected={navFilter === "all"} className={navFilter === "all" ? "active" : ""} onClick={() => setNavFilter("all")}>全部</button>
        <button type="button" role="tab" aria-selected={navFilter === "todo"} className={navFilter === "todo" ? "active" : ""} onClick={() => setNavFilter("todo")}>未做</button>
        <button type="button" role="tab" aria-selected={navFilter === "wrong"} className={navFilter === "wrong" ? "active" : ""} onClick={() => setNavFilter("wrong")}>错题</button>
        <button type="button" role="tab" aria-selected={navFilter === "fav"} className={navFilter === "fav" ? "active" : ""} onClick={() => setNavFilter("fav")}>收藏</button>
      </div>

      <div className="practice-nav-grid-scroll">
        {visibleIndices.length === 0 ? (
          <div className="practice-nav-empty">当前筛选下没有题目</div>
        ) : (
          <div className="practice-nav-grid">
            {visibleIndices.map((idx) => {
              const q = questions[idx];
              const rec = records[q.id];
              const isCurrent = idx === currentIndex;
              const tone = rec?.checked
                ? (rec.correct === true ? "correct" : rec.correct === false ? "wrong" : "practiced")
                : serverPracticed.has(q.id)
                  ? "practiced"
                  : "";
              const isFav = favorites.has(q.id);
              return (
                <button
                  key={q.id}
                  ref={isCurrent ? currentBtnRef : undefined}
                  type="button"
                  className={`practice-nav-item ${tone} ${isCurrent ? "current" : ""} ${isFav ? "fav" : ""}`}
                  aria-current={isCurrent ? "true" : undefined}
                  title={`第 ${idx + 1} 题`}
                  onClick={() => onJump(idx)}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="practice-nav-legend" aria-hidden="true">
        <span><i className="dot-cur" />当前</span>
        <span><i className="dot-ok" />答对</span>
        <span><i className="dot-err" />答错</span>
        <span><i className="dot-done" />已练</span>
        <span><i className="dot-fav" />收藏</span>
      </div>
    </div>
  );
}

export default function PracticeDialog({
  practice,
  study,
  user,
  onLogin,
  onStudy,
  onClose,
  onViewUser,
  onToast,
}: {
  practice: PracticeRequest | null;
  study: Study;
  user: AppUser | null;
  onLogin: () => void;
  onStudy: React.Dispatch<React.SetStateAction<Study>>;
  onClose: () => void;
  onViewUser: (target: { id: string; name?: string }) => void;
  onToast: (text: string) => void;
}) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [allQuestions, setAllQuestions] = useState<Question[]>([]);
  const [categories, setCategories] = useState<QuestionCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [index, setIndex] = useState(0);
  const [records, setRecords] = useState<Record<string, AnswerRecord>>({});
  const [results, setResults] = useState<Record<string, boolean>>({});
  const [serverPracticedIds, setServerPracticedIds] = useState<string[]>([]);
  const [completed, setCompleted] = useState(false);
  const [restartOpen, setRestartOpen] = useState(false);
  const [navDrawerOpen, setNavDrawerOpen] = useState(false);
  const [optionSeed, setOptionSeed] = useState(0);
  const [rankSync, setRankSync] = useState<{ key: string; status: "saving" | "saved" | "failed"; error?: string } | null>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const studyLastIndexRef = useRef(study.lastIndex);
  useEffect(() => { studyLastIndexRef.current = study.lastIndex; }, [study.lastIndex]);
  const showSequentialNav = Boolean(practice && practice.mode === "顺序练习");
  const isFullSequential = Boolean(practice && practice.mode === "顺序练习" && !practice.categoryFilter);
  const recordStorageKey = practice && practice.mode === "顺序练习"
    ? `zhixuan-seq-records:${encodeURIComponent(user?.id || "guest")}:${encodeURIComponent(practice.course.slug)}${practice.categoryFilter ? `:cat:${encodeURIComponent(practice.categoryFilter.id)}` : ""}`
    : null;

  const persistRecords = useCallback((next: Record<string, AnswerRecord>) => {
    if (!recordStorageKey) return;
    try {
      const submitted: Record<string, AnswerRecord> = {};
      for (const [id, entry] of Object.entries(next)) {
        if (entry.checked) submitted[id] = entry;
      }
      if (Object.keys(submitted).length) localStorage.setItem(recordStorageKey, JSON.stringify(submitted));
      else localStorage.removeItem(recordStorageKey);
    } catch { /* ignore storage quota errors */ }
  }, [recordStorageKey]);

  useEffect(() => {
    if (!practice) return;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) { setLoading(true); setError(""); setQuestions([]); setAllQuestions([]); setRecords({}); setResults({}); setCompleted(false); setRestartOpen(false); } });
    Promise.all([
      authenticatedFetch(`/api/ai/banks/${practice.course.slug}`).then(async (response) => { if (!response.ok) throw new Error("题库加载失败"); return response.json() as Promise<Bank>; }),
      fetchBankCategories(practice.course.slug).catch(() => [] as QuestionCategory[]),
      !practice.categoryFilter && practice.mode === "顺序练习"
        ? authenticatedFetch(`/api/ai/banks/${encodeURIComponent(practice.course.slug)}/my-progress`, { cache: "no-store" })
          .then((res) => (res.ok ? res.json() as Promise<{ practicedIds?: string[] }> : null))
          .catch(() => null)
        : Promise.resolve(null),
      authenticatedFetch(`/api/ai/banks/${encodeURIComponent(practice.course.slug)}/ai-explanations`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() as Promise<{ items?: Record<string, { explanation?: string }> }> : null))
        .catch(() => null),
    ]).then(([bank, loadedCategories, myProgress, aiExpPayload]) => {
      if (cancelled) return;
      const aiMap = aiExpPayload?.items && typeof aiExpPayload.items === "object" ? aiExpPayload.items : {};
      const enrichedQuestions = bank.questions.map((item) => {
        const aiExp = aiMap[item.id]?.explanation?.trim();
        return aiExp ? { ...item, aiExplanation: aiExp } : item;
      });
      const catIds = practice.categoryFilter ? new Set(practice.categoryFilter.questionIds) : null;
      const scoped = catIds ? enrichedQuestions.filter((item) => catIds.has(item.id)) : enrichedQuestions;
      const shuffled = practice.mode === "顺序练习" ? scoped : [...scoped].sort(() => Math.random() - 0.5);
      const prepared = practice.mode === "模拟考试" ? shuffled.slice(0, 50) : shuffled;
      let restoredRecords: Record<string, AnswerRecord> = {};
      const restoredResults: Record<string, boolean> = {};
      if (recordStorageKey) {
        try {
          const parsed = JSON.parse(localStorage.getItem(recordStorageKey) || "{}") as Record<string, unknown>;
          const validIds = new Set(prepared.map((item) => item.id));
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            const cleaned: Record<string, AnswerRecord> = {};
            for (const [id, raw] of Object.entries(parsed)) {
              if (!validIds.has(id) || !raw || typeof raw !== "object" || Array.isArray(raw)) continue;
              const entry = raw as Partial<AnswerRecord>;
              const choices = Array.isArray(entry.choices) ? entry.choices.filter((c): c is string => typeof c === "string") : [];
              const textAnswer = typeof entry.textAnswer === "string" ? entry.textAnswer : "";
              if (entry.checked) {
                cleaned[id] = { choices, textAnswer, checked: true, ...(typeof entry.correct === "boolean" ? { correct: entry.correct } : {}) };
                if (typeof entry.correct === "boolean") restoredResults[id] = entry.correct;
              }
            }
            restoredRecords = cleaned;
          }
        } catch { restoredRecords = {}; }
      }
      const practicedSet = new Set<string>([
        ...Object.keys(restoredRecords),
        ...(Array.isArray(myProgress?.practicedIds) ? myProgress.practicedIds : []),
      ]);
      const resolvedStartIndex = practice.categoryFilter
        ? 0
        : Math.max(practice.startIndex || 0, studyLastIndexRef.current[practice.course.slug] || 0);
      let nextIndex = practice.mode === "顺序练习" ? Math.min(resolvedStartIndex, Math.max(0, prepared.length - 1)) : 0;
      let alreadyFinished = !practice.categoryFilter && practice.mode === "顺序练习" && prepared.length > 0 && resolvedStartIndex >= prepared.length;
      if (!practice.categoryFilter && practice.mode === "顺序练习" && prepared.length > 0 && !alreadyFinished) {
        if (resolvedStartIndex > 0 && prepared[nextIndex] && practicedSet.has(prepared[nextIndex].id)) {
          const forwardUnpracticed = prepared.findIndex((q, idx) => idx > nextIndex && !practicedSet.has(q.id));
          if (forwardUnpracticed >= 0) nextIndex = forwardUnpracticed;
        } else if (resolvedStartIndex === 0 && Object.keys(restoredRecords).length === 0 && practicedSet.size > 0) {
          const firstUnpracticed = prepared.findIndex((q) => !practicedSet.has(q.id));
          if (firstUnpracticed > 0) {
            nextIndex = firstUnpracticed;
            onToast(`已自动定位到第 ${firstUnpracticed + 1} 题（剩余 ${prepared.length - practicedSet.size} 道未练）`);
          } else if (firstUnpracticed === -1) {
            alreadyFinished = true;
          }
        }
      }
      setAllQuestions(enrichedQuestions);
      setCategories(loadedCategories);
      setQuestions(prepared);
      setOptionSeed(Math.floor(Math.random() * 1_000_000_000));
      setRecords(restoredRecords);
      setResults(restoredResults);
      setServerPracticedIds(Array.isArray(myProgress?.practicedIds) ? myProgress.practicedIds : []);
      setCompleted(alreadyFinished);
      setIndex(nextIndex);
    }).catch((reason) => !cancelled && setError(reason instanceof Error ? reason.message : "题库加载失败")).finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [practice, recordStorageKey, onToast]);

  const serverPracticedSet = useMemo(() => new Set(serverPracticedIds), [serverPracticedIds]);
  const favoriteSet = useMemo(() => new Set(study.favorites), [study.favorites]);
  const mistakeSet = useMemo(() => new Set(study.mistakes), [study.mistakes]);

  const question = practice ? questions[index] : undefined;
  const shouldShuffleOptions = Boolean(practice && practice.mode === "随机练习");
  const { options: displayOptions } = useMemo(
    () => (question ? buildDisplayOptions(question, shouldShuffleOptions, optionSeed) : { options: [], shuffled: false }),
    [question, shouldShuffleOptions, optionSeed],
  );
  const displayedAnswers = useMemo(() => {
    if (!question) return [];
    if (!shouldShuffleOptions) return question.answers;
    const map = new Map(displayOptions.map((opt) => [opt.originalKey, opt.displayKey]));
    return question.answers
      .map((ans) => map.get(ans) ?? ans)
      .sort((a, b) => a.localeCompare(b));
  }, [question, shouldShuffleOptions, displayOptions]);

  if (!practice) return null;
  const currentRecord = question ? records[question.id] : undefined;
  const choices = currentRecord?.choices ?? EMPTY_CHOICES;
  const textAnswer = currentRecord?.textAnswer ?? "";
  const checked = Boolean(currentRecord?.checked);
  const isMulti = question?.type === "multiple_choice";
  const isText = question?.type === "fill_blank" || question?.type === "short_answer";
  const hasReferenceAnswer = Boolean(question?.answers.some((answer) => answer.trim()));
  const normalizedText = textAnswer.replace(/\s+/g, "").toLowerCase();
  const correct = !!question && hasReferenceAnswer && (isText ? question.type === "short_answer" || question.answers.some((answer) => answer.replace(/\s+/g, "").toLowerCase() === normalizedText) : choices.length === question.answers.length && choices.every((answer) => question.answers.includes(answer)));
  const favorite = !!question && study.favorites.includes(question.id);
  const typeName = question?.type === "multiple_choice" ? "多选题" : question?.type === "true_false" ? "判断题" : question?.type === "fill_blank" ? "填空题" : question?.type === "short_answer" ? "简答题" : "单选题";
  const rankKey = `${user?.id}:${practice.course.slug}:${question?.id}`;
  const currentSync = rankSync?.key === rankKey ? rankSync : null;

  const syncRanking = async () => {
    if (!user || !question || !hasReferenceAnswer) return;
    const pending = { key: rankKey, status: "saving" as const };
    setRankSync(pending);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    try {
      const response = await authenticatedFetch(`/api/ai/banks/${encodeURIComponent(practice.course.slug)}/attempts`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ questionId: question.id, ...(isText ? { textAnswer } : { choices }) }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const data = await response.json() as { error?: string };
        throw new Error(response.status === 401 ? "登录已过期，请重新登录后同步" : data.error || "排行榜同步失败");
      }
      setRankSync((current) => current === pending ? { key: rankKey, status: "saved" } : current);
    } catch (reason) {
      setRankSync((current) => current === pending ? { key: rankKey, status: "failed", error: controller.signal.aborted ? "排行榜同步超时" : reason instanceof Error ? reason.message : "排行榜同步失败" } : current);
    } finally { window.clearTimeout(timeout); }
  };

  const select = (key: string) => {
    if (!question || checked) return;
    setRecords((old) => {
      const prev = old[question.id]?.choices ?? [];
      const nextChoices = isMulti ? prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key] : [key];
      return { ...old, [question.id]: { choices: nextChoices, textAnswer: old[question.id]?.textAnswer ?? "", checked: false } };
    });
  };
  const updateTextAnswer = (value: string) => {
    if (!question || checked) return;
    setRecords((old) => ({ ...old, [question.id]: { choices: old[question.id]?.choices ?? [], textAnswer: value, checked: false } }));
  };
  const submit = () => {
    if (!question) return;
    const nextRecord: AnswerRecord = { choices, textAnswer, checked: true, ...(hasReferenceAnswer ? { correct } : {}) };
    setRecords((old) => {
      const updated = { ...old, [question.id]: nextRecord };
      persistRecords(updated);
      return updated;
    });
    if (!hasReferenceAnswer) return;
    const first = results[question.id] === undefined;
    setResults((old) => ({ ...old, [question.id]: correct }));
    onStudy((old) => ({
      ...old,
      answered: old.answered + (first ? 1 : 0),
      correct: old.correct + (first && correct ? 1 : 0),
      mistakes: correct ? old.mistakes.filter((id) => id !== question.id) : [...new Set([...old.mistakes, question.id])],
      lastIndex: isFullSequential ? { ...old.lastIndex, [practice.course.slug]: Math.max(old.lastIndex[practice.course.slug] || 0, index + 1) } : old.lastIndex,
    }));
    void syncRanking();
  };
  const redo = () => {
    if (!question) return;
    setRecords((old) => {
      const updated = { ...old };
      delete updated[question.id];
      persistRecords(updated);
      return updated;
    });
  };
  const move = (step: number) => {
    const next = Math.max(0, Math.min(questions.length - 1, index + step));
    setIndex(next);
    if (isFullSequential) {
      onStudy((old) => ({ ...old, lastIndex: { ...old.lastIndex, [practice.course.slug]: Math.max(old.lastIndex[practice.course.slug] || 0, next) } }));
    }
  };
  const jumpToQuestion = (targetIdx: number) => {
    const next = Math.max(0, Math.min(questions.length - 1, targetIdx));
    setIndex(next);
    setCompleted(false);
    setNavDrawerOpen(false);
    screenRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };
  const restartRound = () => {
    setRecords({});
    setResults({});
    setIndex(0);
    setCompleted(false);
    setRestartOpen(false);
    if (recordStorageKey) {
      try { localStorage.removeItem(recordStorageKey); } catch { /* ignore storage errors */ }
    }
    if (isFullSequential) {
      onStudy((old) => ({ ...old, lastIndex: { ...old.lastIndex, [practice.course.slug]: 0 } }));
    }
    onToast("已从第 1 题重新开始");
  };
  const toggleFavorite = () => {
    if (!question) return;
    const nextFav = !study.favorites.includes(question.id);
    onStudy((old) => ({
      ...old,
      favorites: old.favorites.includes(question.id)
        ? old.favorites.filter((id) => id !== question.id)
        : [...old.favorites, question.id],
    }));
    if (user) {
      void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(practice.course.slug)}/questions/${encodeURIComponent(question.id)}/favorite`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ favorited: nextFav }),
      }).catch(() => undefined);
    }
  };
  const report = async () => { if (!question) return; const response = await authenticatedFetch("/api/ai/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ course: practice.course.course, questionId: question.id, question: question.question, issue: "题目或答案可能有误" }) }); onToast(response.ok ? "反馈已提交" : "反馈提交失败"); };
  const score = Object.values(results).filter(Boolean).length;
  const pendingCount = questions.filter((item) => !item.answers.some((answer) => answer.trim())).length;
  const gradedCount = questions.length - pendingCount;
  const canRestart = practice.mode === "顺序练习" && (index > 0 || Object.keys(records).length > 0);
  const finish = () => {
    if (practice.mode === "顺序练习") {
      if (isFullSequential) onStudy((old) => ({ ...old, lastIndex: { ...old.lastIndex, [practice.course.slug]: questions.length } }));
      setCompleted(true);
      return;
    }
    onToast(gradedCount ? `练习完成：答对 ${score} / ${gradedCount} 题${pendingCount ? `，另有 ${pendingCount} 道答案待核对` : ""}` : `练习完成，${pendingCount} 道题的答案待核对`);
    onClose();
  };

  const doneNavCount = questions.reduce((acc, q) => acc + (records[q.id]?.checked || serverPracticedSet.has(q.id) ? 1 : 0), 0);

  return <Dialog open fullScreen slotProps={{ paper: { className: "practice-screen", ref: screenRef } }}><header><button aria-label="返回题库" onClick={onClose}><ArrowLeft /></button><div><strong>{practice.course.course}</strong><span>{practice.categoryFilter ? `分类：${practice.categoryFilter.name}` : practice.mode}</span></div><div className="practice-tools">{!completed && showSequentialNav && questions.length > 0 && <button type="button" className="practice-nav-trigger-btn" title="题目导航" aria-label="打开题目导航" onClick={() => setNavDrawerOpen(true)}><Grid2X2 /></button>}{!completed && <button title="收藏" onClick={toggleFavorite}>{favorite ? <BookmarkCheck fill="currentColor" /> : <Bookmark />}</button>}{!completed && canRestart && <button title="从头再刷" aria-label="从第 1 题重新开始" onClick={() => setRestartOpen(true)}><RotateCcw /></button>}{!completed && <button title="反馈" onClick={() => void report()}><Flag /></button>}</div></header><div className="practice-progress"><i style={{ width: `${questions.length ? ((completed ? questions.length : index + 1) / questions.length) * 100 : 0}%` }} /></div>
    {loading ? <div className="practice-loading"><span /><h2>正在加载题库</h2></div>
      : error ? <div className="practice-loading"><XCircle /><h2>{error}</h2></div>
      : completed ? <main className="question-wrap">
        <section className="practice-complete" aria-live="polite">
          <CheckCircle2 aria-hidden="true" />
          <h1>{practice.categoryFilter ? `「${practice.categoryFilter.name}」刷题完成` : "本轮顺序练习已完成"}</h1>
          <div className="practice-complete-stats">
            <div><strong>{score}</strong><span>答对</span></div>
            <div><strong>{gradedCount}</strong><span>已计分题</span></div>
            <div><strong>{gradedCount ? `${Math.round((score / gradedCount) * 100)}%` : "—"}</strong><span>正确率</span></div>
          </div>
          <div className="practice-complete-actions">
            <button className="primary" onClick={restartRound}><RotateCcw aria-hidden="true" />从头再刷一轮</button>
            <button onClick={() => { setIndex(0); setCompleted(false); }}>回看作答记录</button>
            <button onClick={onClose}>返回题库</button>
          </div>
        </section>
      </main>
      : question && (showSequentialNav ? (
        <div className="practice-body with-nav">
          <div className="practice-main-col">
            <main className="question-wrap">
              <div className="question-meta">
                <span>{typeName}</span>
                <small>{question.section}</small>
                <button
                  type="button"
                  className="practice-meta-count-btn"
                  onClick={() => setNavDrawerOpen(true)}
                  aria-label="打开题目导航"
                >
                  <Grid2X2 aria-hidden="true" />
                  <span>{index + 1} / {questions.length}</span>
                </button>
              </div>
              <QuestionCategoryBar slug={practice.course.slug} questionId={question.id} allQuestions={allQuestions} categories={categories} onCategoriesChange={setCategories} onToast={onToast} />
              <h1>{question.question}</h1>
              {!hasReferenceAnswer && <p>答案待核对</p>}
              {isText ? <textarea className="text-answer" rows={question.type === "short_answer" ? 6 : 3} maxLength={10000} value={textAnswer} disabled={checked} onChange={(event) => updateTextAnswer(event.target.value)} placeholder={question.type === "short_answer" ? "先写下你的思路，再查看参考答案" : "请输入答案"} />
                : <div className="option-list">{Object.entries(question.options).sort(([left], [right]) => left.localeCompare(right)).map(([key, value]) => {
                  const selected = choices.includes(key);
                  const state = checked && hasReferenceAnswer ? question.answers.includes(key) ? "correct" : selected ? "wrong" : "" : selected ? "selected" : "";
                  return <button type="button" className={state} key={key} disabled={checked} aria-pressed={checked ? undefined : selected} onClick={() => select(key)}><i>{key}</i><span>{value}</span>{checked && hasReferenceAnswer && question.answers.includes(key) && <Check />}</button>;
                })}</div>}
              {checked && <div className={`answer-card ${hasReferenceAnswer ? correct ? "right" : "wrong" : ""}`} style={hasReferenceAnswer ? undefined : { borderColor: "var(--line)" }}>
                <strong>{!hasReferenceAnswer ? "答案待核对" : question.type === "short_answer" ? "参考答案" : correct ? "回答正确" : `正确答案：${question.answers.join("、")}`}</strong>
                {(!hasReferenceAnswer || question.type === "short_answer" || question.explanation?.trim() || !question.aiExplanation?.trim()) && (
                  <p>{!hasReferenceAnswer ? question.explanation || "参考答案尚未确认。" : question.type === "short_answer" ? question.answers.join("\n") : question.explanation || "答案来自原始课后习题。"}</p>
                )}
                {question.aiExplanation?.trim() && (
                  <div className="ai-explanation-block">
                    <span className="ai-explanation-label">AI 解析</span>
                    <DeepSeekMarkdown content={question.aiExplanation} compact />
                  </div>
                )}
              </div>}
              {checked && currentSync?.status === "failed" && <div className="rank-sync-error" role="alert"><span>{currentSync.error}，尚未确认同步成功。</span><button onClick={() => void syncRanking()}>重试同步</button><button onClick={onLogin}>账号登录</button></div>}
              <footer>
                <button disabled={index === 0 || currentSync?.status === "saving"} onClick={() => move(-1)}>上一题</button>
                <button type="button" className="practice-mobile-nav-btn" onClick={() => setNavDrawerOpen(true)}>
                  <Grid2X2 aria-hidden="true" />
                  <span>题卡</span>
                </button>
                {checked && <button disabled={currentSync?.status === "saving"} onClick={redo}>重做</button>}
                {checked ? <button className="primary" disabled={currentSync?.status === "saving"} onClick={index === questions.length - 1 ? finish : () => move(1)}>{currentSync?.status === "saving" ? "正在同步…" : index === questions.length - 1 ? "完成练习" : "下一题"}</button>
                  : <button className="primary" disabled={hasReferenceAnswer && (isText ? !textAnswer.trim() : !choices.length)} onClick={submit}>{!hasReferenceAnswer ? "查看说明" : question.type === "short_answer" ? "查看参考答案" : "提交答案"}</button>}
              </footer>
            </main>
            <div className="question-discussion-wrap"><QuestionComments key={`${practice.course.slug}:${question.id}`} courseSlug={practice.course.slug} questionId={question.id} user={user} onLogin={onLogin} onViewUser={onViewUser} /></div>
          </div>

          <aside className="practice-nav-sidebar" aria-label="题目导航栏">
            <PracticeQuestionNav
              questions={questions}
              currentIndex={index}
              records={records}
              serverPracticed={serverPracticedSet}
              favorites={favoriteSet}
              mistakes={mistakeSet}
              onJump={jumpToQuestion}
            />
          </aside>
        </div>
      ) : (
        <>
          <main className="question-wrap">
            <div className="question-meta"><span>{typeName}</span><small>{question.section}</small><b>{index + 1} / {questions.length}</b></div>
            <QuestionCategoryBar slug={practice.course.slug} questionId={question.id} allQuestions={allQuestions} categories={categories} onCategoriesChange={setCategories} onToast={onToast} />
            <h1>{question.question}</h1>
            {!hasReferenceAnswer && <p>答案待核对</p>}
            {isText ? <textarea className="text-answer" rows={question.type === "short_answer" ? 6 : 3} maxLength={10000} value={textAnswer} disabled={checked} onChange={(event) => updateTextAnswer(event.target.value)} placeholder={question.type === "short_answer" ? "先写下你的思路，再查看参考答案" : "请输入答案"} />
              : <div className="option-list">{displayOptions.map(({ displayKey, originalKey, text }) => {
                const selected = choices.includes(originalKey);
                const state = checked && hasReferenceAnswer ? question.answers.includes(originalKey) ? "correct" : selected ? "wrong" : "" : selected ? "selected" : "";
                return <button type="button" className={state} key={originalKey} disabled={checked} aria-pressed={checked ? undefined : selected} onClick={() => select(originalKey)}><i>{displayKey}</i><span>{text}</span>{checked && hasReferenceAnswer && question.answers.includes(originalKey) && <Check />}</button>;
              })}</div>}
            {checked && <div className={`answer-card ${hasReferenceAnswer ? correct ? "right" : "wrong" : ""}`} style={hasReferenceAnswer ? undefined : { borderColor: "var(--line)" }}>
              <strong>{!hasReferenceAnswer ? "答案待核对" : question.type === "short_answer" ? "参考答案" : correct ? "回答正确" : `正确答案：${displayedAnswers.join("、")}`}</strong>
              {(!hasReferenceAnswer || question.type === "short_answer" || question.explanation?.trim() || !question.aiExplanation?.trim()) && (
                <p>{!hasReferenceAnswer ? question.explanation || "参考答案尚未确认。" : question.type === "short_answer" ? question.answers.join("\n") : question.explanation || "答案来自原始课后习题。"}</p>
              )}
              {question.aiExplanation?.trim() && (
                <div className="ai-explanation-block">
                  <span className="ai-explanation-label">AI 解析</span>
                  <DeepSeekMarkdown content={question.aiExplanation} compact />
                </div>
              )}
            </div>}
            {checked && currentSync?.status === "failed" && <div className="rank-sync-error" role="alert"><span>{currentSync.error}，尚未确认同步成功。</span><button onClick={() => void syncRanking()}>重试同步</button><button onClick={onLogin}>账号登录</button></div>}
            <footer>
              <button disabled={index === 0 || currentSync?.status === "saving"} onClick={() => move(-1)}>上一题</button>
              {checked && <button disabled={currentSync?.status === "saving"} onClick={redo}>重做本题</button>}
              {checked ? <button className="primary" disabled={currentSync?.status === "saving"} onClick={index === questions.length - 1 ? finish : () => move(1)}>{currentSync?.status === "saving" ? "正在同步…" : index === questions.length - 1 ? "完成练习" : "下一题"}</button>
                : <button className="primary" disabled={hasReferenceAnswer && (isText ? !textAnswer.trim() : !choices.length)} onClick={submit}>{!hasReferenceAnswer ? "查看说明" : question.type === "short_answer" ? "查看参考答案" : "提交答案"}</button>}
            </footer>
          </main>
          <div className="question-discussion-wrap"><QuestionComments key={`${practice.course.slug}:${question.id}`} courseSlug={practice.course.slug} questionId={question.id} user={user} onLogin={onLogin} onViewUser={onViewUser} /></div>
        </>
      ))}
    {showSequentialNav && (
      <Dialog
        open={navDrawerOpen}
        onClose={() => setNavDrawerOpen(false)}
        maxWidth="sm"
        fullWidth
        classes={{ container: "practice-nav-dialog-container" }}
        slotProps={{ paper: { className: "soft-dialog practice-nav-drawer" } }}
      >
        <DialogTitle>
          <div className="dialog-heading">
            <span className="dialog-icon"><Grid2X2 /></span>
            <div>
              <strong>题目导航</strong>
              <small>当前第 {index + 1} 题 · 已练 {doneNavCount} / {questions.length}</small>
            </div>
            <button type="button" aria-label="关闭题目导航" onClick={() => setNavDrawerOpen(false)}><X /></button>
          </div>
        </DialogTitle>
        <DialogContent>
          <PracticeQuestionNav
            questions={questions}
            currentIndex={index}
            records={records}
            serverPracticed={serverPracticedSet}
            favorites={favoriteSet}
            mistakes={mistakeSet}
            onJump={jumpToQuestion}
            inDrawer
          />
        </DialogContent>
      </Dialog>
    )}
    <Dialog open={restartOpen} onClose={() => setRestartOpen(false)} maxWidth="xs" fullWidth slotProps={{ paper: { className: "soft-dialog practice-restart-dialog" } }}>
      <DialogTitle>从第 1 题重新开始？</DialogTitle>
      <DialogContent>
        <p>将清空本轮顺序作答记录并回到第 1 题，不影响排行榜、收藏夹和错题集。</p>
        <div className="practice-confirm-actions">
          <button onClick={() => setRestartOpen(false)}>取消</button>
          <button className="primary" onClick={restartRound}>重新开始</button>
        </div>
      </DialogContent>
    </Dialog>
  </Dialog>;
}
