"use client";

import { authenticatedFetch } from "../lib/authenticated-fetch";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Bookmark, Brain, Check, ChevronDown, ChevronRight, ClipboardCheck, Folder, List, MessageCircle, Play, Shuffle } from "lucide-react";
import ListPagination, { LIST_PAGE_SIZE } from "./list-pagination";
import QuestionComments from "./question-comments";

type SavedQuestion = {
  id: string;
  question: string;
  type: "single_choice" | "multiple_choice" | "true_false" | "fill_blank" | "short_answer";
  options: Record<string, string>;
  answers: string[];
  explanation?: string;
  section?: string;
  courseSlug: string;
  courseName: string;
};
type ReviewFolder = { courseSlug: string; courseName: string; total: number };
type FolderPage = { items: ReviewFolder[]; total: number; questionTotal: number; page: number };
type QuestionPage = { items: SavedQuestion[]; total: number; page: number };
type ReviewResult = {
  ids: string[];
  scope: string;
  requestedPage: number;
  attempt: number;
  folders?: FolderPage;
  questions?: QuestionPage;
  error?: string;
};

const QUESTION_TYPES: Record<SavedQuestion["type"], string> = {
  single_choice: "单选题",
  multiple_choice: "多选题",
  true_false: "判断题",
  fill_blank: "填空题",
  short_answer: "简答题",
};

export default function SavedQuestions({ kind, ids, user, onLogin, onBack, onPractice, onMemorize }: {
  kind: "favorites" | "mistakes";
  ids: string[];
  user: { id: string; name: string } | null;
  onLogin: () => void;
  onBack: () => void;
  onPractice?: (course: { slug: string; course: string }, mode: "顺序练习" | "随机练习", questionIds: string[]) => void;
  onMemorize?: (course: { slug: string; course: string }, questionIds: string[]) => void;
}) {
  const [folderPage, setFolderPage] = useState(1);
  const [selectedFolder, setSelectedFolder] = useState<ReviewFolder | null>(null);
  const [questionPage, setQuestionPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [openedThreads, setOpenedThreads] = useState<Set<string>>(() => new Set());
  const isFavorites = kind === "favorites";
  const title = isFavorites ? "收藏夹" : "错题集";
  const ViewIcon = isFavorites ? Bookmark : ClipboardCheck;
  const scope = selectedFolder?.courseSlug || "";
  const requestedPage = scope ? questionPage : folderPage;
  const current = result?.ids === ids && result.scope === scope && result.requestedPage === requestedPage && result.attempt === attempt
    ? result
    : null;
  const folders = current?.folders;
  const questions = current?.questions;
  const error = current?.error;
  const loading = ids.length > 0 && !current;
  const count = (scope ? questions?.total : folders?.questionTotal) ?? (ids.length === 0 ? 0 : "—");
  const hasItems = scope ? !!questions?.items.length : !!folders?.items.length;

  useEffect(() => {
    if (ids.length === 0) return;
    const controller = new AbortController();
    const request = { ids, scope, requestedPage, attempt };

    async function load() {
      try {
        const response = await authenticatedFetch("/api/ai/banks/review", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ids, page: requestedPage, ...(scope ? { courseSlug: scope } : { view: "folders" }) }),
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("加载失败，请重试。");
        const data = await response.json();
        if (!controller.signal.aborted) setResult({ ...request, ...(scope ? { questions: data as QuestionPage } : { folders: data as FolderPage }) });
      } catch {
        if (!controller.signal.aborted) setResult({ ...request, error: "加载失败，请重试。" });
      }
    }

    void load();
    return () => controller.abort();
  }, [ids, scope, requestedPage, attempt]);

  const focusHeading = () => {
    window.scrollTo({ top: 0, behavior: "instant" });
    document.getElementById("review-page-title")?.focus({ preventScroll: true });
  };
  const openFolder = (folder: ReviewFolder) => {
    setSelectedFolder(folder);
    setQuestionPage(1);
    setOpenedThreads(new Set());
    focusHeading();
  };
  const backToFolders = () => {
    setSelectedFolder(null);
    setOpenedThreads(new Set());
    focusHeading();
  };
  const changePage = (page: number) => {
    if (scope) setQuestionPage(page);
    else setFolderPage(page);
    setOpenedThreads(new Set());
    focusHeading();
  };

  return <section className={`sub-page library-width review-page review-page--${kind}`} aria-labelledby="review-page-title">
    <button className="back-link" onClick={scope ? backToFolders : onBack}><ArrowLeft />{scope ? `返回${title}文件夹` : "返回公开题库"}</button>
    {selectedFolder && <nav className="review-breadcrumb" aria-label={`${title}路径`}>
      <button onClick={backToFolders}>{title}</button><ChevronRight aria-hidden="true" /><span aria-current="page">{selectedFolder.courseName}</span>
    </nav>}
    <header className="review-heading">
      <div className="review-heading-main">
        <span className="review-heading-icon">{scope ? <Folder aria-hidden="true" /> : <ViewIcon aria-hidden="true" />}</span>
        <div>
          <h1 id="review-page-title" tabIndex={-1}>{selectedFolder?.courseName || title}</h1>
          <p>{scope
            ? isFavorites ? "回看重点题目和解题思路" : "可按顺序/乱序重刷或背诵，答对后自动移出错题集"
            : `按题库整理${folders ? ` · ${folders.total} 个文件夹` : ""}`}</p>
        </div>
      </div>
      <div className="review-heading-count" aria-live="polite">
        <strong>{count}</strong><span>道{isFavorites ? "收藏题目" : "待复习题"}</span>
      </div>
    </header>

    {selectedFolder && hasItems && (onPractice || onMemorize) && (
      <div className="review-practice-bar" aria-label={isFavorites ? "收藏夹练习" : "错题专练"}>
        <div className="review-practice-actions">
          {onPractice && (
            <>
              <button
                type="button"
                className="review-practice-btn primary"
                onClick={() => onPractice({ slug: selectedFolder.courseSlug, course: selectedFolder.courseName }, "顺序练习", ids)}
              >
                <List aria-hidden="true" />
                <span>{isFavorites ? "顺序刷收藏" : "顺序刷错题"}</span>
              </button>
              <button
                type="button"
                className="review-practice-btn"
                onClick={() => onPractice({ slug: selectedFolder.courseSlug, course: selectedFolder.courseName }, "随机练习", ids)}
              >
                <Shuffle aria-hidden="true" />
                <span>{isFavorites ? "乱序刷收藏" : "乱序刷错题"}</span>
              </button>
            </>
          )}
          {onMemorize && (
            <button
              type="button"
              className="review-practice-btn"
              onClick={() => onMemorize({ slug: selectedFolder.courseSlug, course: selectedFolder.courseName }, ids)}
            >
              <Brain aria-hidden="true" />
              <span>{isFavorites ? "背诵收藏" : "背诵错题"}</span>
            </button>
          )}
        </div>
        {!isFavorites && <span className="review-practice-note">答对后自动移出错题集</span>}
      </div>
    )}

    {loading && <div className="review-state" role="status"><span className="review-spinner" />正在加载{scope ? "题目" : "文件夹"}…</div>}
    {error && <div className="review-state" role="alert">
      <p>{error}</p><button className="review-state-button" onClick={() => setAttempt((value) => value + 1)}>重新加载</button>
    </div>}
    {!loading && !error && !hasItems && <div className="review-state">
      <ViewIcon className="review-empty-icon" aria-hidden="true" />
      <h2>{scope ? "这个文件夹暂时没有题目" : isFavorites ? "还没有收藏题目" : "目前没有错题"}</h2>
      <p>{scope ? "可以返回查看其他题库。" : isFavorites ? "练习时点击收藏，题目会自动放入对应题库的文件夹。" : "练习中答错的题目会按题库自动整理到这里。"}</p>
      <button className="review-state-button" onClick={scope ? backToFolders : onBack}>{scope ? "查看其他文件夹" : "浏览题库"}<ArrowRight aria-hidden="true" /></button>
    </div>}

    {!scope && folders && folders.items.length > 0 && <>
      <div className="review-folders" aria-label={`${title}题库文件夹`}>
        {folders.items.map((folder) => (
          <div className="review-folder-row" key={folder.courseSlug}>
            <button
              type="button"
              className="review-folder"
              onClick={() => openFolder(folder)}
              aria-label={`打开${folder.courseName}文件夹，${folder.total}道题`}
            >
              <span className="review-folder-icon"><Folder aria-hidden="true" /></span>
              <span className="review-folder-info"><strong>{folder.courseName}</strong><span>{isFavorites ? "收藏题目" : "待复习题"}</span></span>
              <span className="review-folder-count"><b>{folder.total}</b><span>道</span></span>
              <ChevronRight className="review-folder-arrow" aria-hidden="true" />
            </button>
            {onPractice && (
              <button
                type="button"
                className="review-folder-quick-btn"
                onClick={() => onPractice({ slug: folder.courseSlug, course: folder.courseName }, "顺序练习", ids)}
                aria-label={`刷${folder.courseName}的${isFavorites ? "收藏题" : "错题"}`}
              >
                <Play aria-hidden="true" />
                <span>{isFavorites ? "去刷题" : "刷错题"}</span>
              </button>
            )}
          </div>
        ))}
      </div>
      <ListPagination page={folders.page} total={folders.total} onPage={changePage} />
    </>}

    {scope && questions && questions.items.length > 0 && <>
      <div className="review-list" aria-label={`${selectedFolder?.courseName}${title}`}>
        {questions.items.map((item, index) => {
          const key = `${item.courseSlug}:${item.id}`;
          const number = (questions.page - 1) * LIST_PAGE_SIZE + index + 1;
          const options = item.options ?? {};
          const optionEntries = Object.entries(options).sort(([left], [right]) => left.localeCompare(right));
          const normalizedAnswers = new Set(item.answers.map((answer) => answer.trim().toUpperCase()).filter(Boolean));
          const hasAnswer = normalizedAnswers.size > 0;
          return <article className="review-card" key={key}>
            <div className="review-card-meta">
              <span className="review-card-number" aria-label={`第 ${number} 题`}>{String(number).padStart(2, "0")}</span>
              <span className="review-card-type">{QUESTION_TYPES[item.type] || "题目"}</span>
              <span className="review-card-origin"><strong>{item.courseName}</strong>{item.section && <span>{item.section}</span>}</span>
            </div>
            <h2 className="review-card-question">{item.question}</h2>
            {optionEntries.length > 0 && (
              <ul className="review-options" aria-label="题目选项">
                {optionEntries.map(([optKey, optValue]) => {
                  const isCorrect = hasAnswer && normalizedAnswers.has(optKey.trim().toUpperCase());
                  return (
                    <li key={optKey} className={isCorrect ? "is-correct" : undefined}>
                      <i>{optKey}</i>
                      <span>{optValue}</span>
                      {isCorrect && <Check aria-hidden="true" />}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className={`review-answer${hasAnswer ? "" : " review-answer--pending"}`}>
              <strong className="review-answer-label">{hasAnswer && <Check aria-hidden="true" />}{!hasAnswer ? "答案待核对" : item.type === "short_answer" ? "参考答案" : "正确答案"}</strong>
              {hasAnswer
                ? optionEntries.length > 0
                  ? <p className="review-answer-keys">{item.answers.join("、")}</p>
                  : <ul>{item.answers.map((answer, answerIndex) => {
                    const label = Object.hasOwn(options, answer) ? options[answer] : undefined;
                    return <li key={answerIndex}>{label ? <><b>{answer}</b><span>{label}</span></> : <span>{answer}</span>}</li>;
                  })}</ul>
                : <p>{item.explanation?.trim() || "参考答案尚未确认。"}</p>}
            </div>
            {hasAnswer && item.explanation?.trim() && <div className="review-explanation"><strong>解析</strong><p>{item.explanation}</p></div>}
            <details className="review-thread" onToggle={(event) => {
              if (event.currentTarget.open && !openedThreads.has(key)) setOpenedThreads((previous) => new Set([...previous, key]));
            }}>
              <summary><MessageCircle aria-hidden="true" />题目讨论<ChevronDown className="review-thread-chevron" aria-hidden="true" /></summary>
              {openedThreads.has(key) && <QuestionComments courseSlug={item.courseSlug} questionId={item.id} user={user} onLogin={onLogin} />}
            </details>
          </article>;
        })}
      </div>
      <ListPagination page={questions.page} total={questions.total} onPage={changePage} />
    </>}
  </section>;
}
