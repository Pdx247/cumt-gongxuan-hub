"use client";

import { authenticatedFetch } from "../lib/authenticated-fetch";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import {
  ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, Eye, EyeOff,
  Flame, RotateCcw, Settings2, Shuffle, XCircle,
} from "lucide-react";
import {
  advanceSkimCard, buildDisplayOptions, createMemoryDeck, currentDeckQuestion,
  currentQuestionTag, deckStats, eligibleQuestions, evaluateMemoryAnswer,
  recordMemoryOutcome, restoreMemoryDeck, startNextBatch, switchDeckMode,
  type MemoryDeck, type MemoryMode, type MemoryOutcome, type MemoryQuestion,
} from "../lib/memorization";
import { fetchBankCategories, type CategoryFilter, type QuestionCategory } from "../lib/question-categories";
import QuestionCategoryBar from "./question-category-picker";
import DeepSeekMarkdown from "./deepseek-markdown";

type Props = {
  course: { slug: string; course: string };
  user: { id: string; name: string } | null;
  categoryFilter?: CategoryFilter | null;
  onClose: () => void;
  onLogin: () => void;
  onAttempt?: (questionId: string, correct: boolean) => void;
  onToast?: (message: string) => void;
};

type Loaded = {
  questions: MemoryQuestion[];
  allQuestions: MemoryQuestion[];
  categories: QuestionCategory[];
  skipped: number;
  restored: MemoryDeck | null;
  needsInitialSync: boolean;
  storageUnavailable: boolean;
};

type LocalDeckEnvelope = {
  deck: MemoryDeck | null;
  updatedAt: string | null;
};

function readLocalDeck(raw: string | null, questions: readonly MemoryQuestion[]): LocalDeckEnvelope {
  if (!raw) return { deck: null, updatedAt: null };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && "deck" in parsed) {
      const env = parsed as { deck?: unknown; updatedAt?: unknown };
      return {
        deck: env.deck ? restoreMemoryDeck(env.deck, questions) : null,
        updatedAt: typeof env.updatedAt === "string" && Number.isFinite(Date.parse(env.updatedAt)) ? env.updatedAt : null,
      };
    }
    return { deck: restoreMemoryDeck(parsed, questions), updatedAt: null };
  } catch {
    return { deck: null, updatedAt: null };
  }
}

function writeLocalDeck(storageKey: string, deck: MemoryDeck | null, updatedAt: string): boolean {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ deck, updatedAt }));
    return true;
  } catch {
    return false;
  }
}

const QUESTION_LABEL: Record<MemoryQuestion["type"], string> = {
  single_choice: "单选题",
  multiple_choice: "多选题",
  true_false: "判断题",
  fill_blank: "填空题",
  short_answer: "简答题",
};

const TAG_LABEL = {
  new: { text: "新题", tone: "new" },
  retry: { text: "重测", tone: "retry" },
  reinforce: { text: "巩固 1/2", tone: "reinforce" },
  review: { text: "回头考", tone: "review" },
} as const;

const BATCH_PRESETS = [10, 15, 20, 30] as const;

export default function MemorizationDialog(props: Props) {
  const scopeKey = props.categoryFilter ? `cat:${props.categoryFilter.id}` : "all";
  const catScope = props.categoryFilter ? `:cat:${encodeURIComponent(props.categoryFilter.id)}` : "";
  const scope = `${encodeURIComponent(props.user?.id || "guest")}:${encodeURIComponent(props.course.slug)}${catScope}`;
  return (
    <Dialog
      open
      fullScreen
      onClose={props.onClose}
      aria-label={`${props.course.course} 背诵模式`}
      slotProps={{ paper: { className: "practice-screen memory-screen" } }}
    >
      <MemoryLoader key={scope} {...props} scopeKey={scopeKey} storageKey={`cumt-memory-v2:${scope}`} />
    </Dialog>
  );
}

function MemoryHeader({
  course,
  subtitle,
  mode,
  onMode,
  onSettings,
  onClose,
}: {
  course: string;
  subtitle: string;
  mode?: MemoryMode;
  onMode?: (next: MemoryMode) => void;
  onSettings?: () => void;
  onClose: () => void;
}) {
  return (
    <header className="memory-header">
      <button type="button" aria-label="退出背诵，返回题库" onClick={onClose}>
        <ArrowLeft />
      </button>
      <div className="memory-header-copy">
        <strong title={course}>{course}</strong>
        <span>{subtitle}</span>
      </div>
      <div className="memory-header-tools">
        {mode && onMode && (
          <div className="memory-mode-switch" role="tablist" aria-label="背诵方式">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "recall"}
              onClick={() => onMode("recall")}
            >
              测背
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "skim"}
              onClick={() => onMode("skim")}
            >
              速览
            </button>
          </div>
        )}
        {onSettings && (
          <button
            type="button"
            className="memory-settings"
            aria-label="背诵设置"
            onClick={onSettings}
          >
            <Settings2 aria-hidden="true" />
            <span>设置</span>
          </button>
        )}
      </div>
    </header>
  );
}

function MemoryLoader({ scopeKey, storageKey, ...props }: Props & { scopeKey: string; storageKey: string }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; data?: Loaded; error?: string } | null>(null);
  const current = result?.attempt === attempt ? result : null;
  const userId = props.user?.id || null;

  useEffect(() => {
    const controller = new AbortController();
    const catIds = props.categoryFilter ? new Set(props.categoryFilter.questionIds) : null;
    const deckUrl = `/api/ai/banks/${encodeURIComponent(props.course.slug)}/memory-deck?scope=${encodeURIComponent(scopeKey)}`;
    void Promise.all([
      authenticatedFetch(`/api/ai/banks/${encodeURIComponent(props.course.slug)}`, { signal: controller.signal, cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) throw new Error("题库加载失败，请重试");
          const bank = await response.json() as { questions?: MemoryQuestion[] };
          if (!Array.isArray(bank.questions)) throw new Error("题库内容暂时无法读取");
          return bank.questions;
        }),
      fetchBankCategories(props.course.slug, controller.signal).catch(() => [] as QuestionCategory[]),
      userId
        ? authenticatedFetch(deckUrl, { signal: controller.signal, cache: "no-store" })
          .then((res) => (res.ok ? res.json() as Promise<{ deck: unknown; updatedAt: string | null }> : null))
          .catch(() => null)
        : Promise.resolve(null),
      authenticatedFetch(`/api/ai/banks/${encodeURIComponent(props.course.slug)}/ai-explanations`, { signal: controller.signal, cache: "no-store" })
        .then((res) => (res.ok ? res.json() as Promise<{ items?: Record<string, { explanation?: string }> }> : null))
        .catch(() => null),
    ])
      .then(([rawAllQuestions, categories, serverSaved, aiExpPayload]) => {
        const aiMap = aiExpPayload?.items && typeof aiExpPayload.items === "object" ? aiExpPayload.items : {};
        const allQuestions = rawAllQuestions.map((item) => {
          const aiExp = aiMap[item.id]?.explanation?.trim();
          return aiExp ? { ...item, aiExplanation: aiExp } : item;
        });
        const scopedRaw = catIds ? allQuestions.filter((item) => catIds.has(item.id)) : allQuestions;
        const questions = eligibleQuestions(scopedRaw);
        let raw: string | null = null;
        let storageUnavailable = false;
        try { raw = localStorage.getItem(storageKey); } catch { storageUnavailable = true; }
        const local = readLocalDeck(raw, questions);

        let restored: MemoryDeck | null = local.deck;
        let needsInitialSync = false;

        if (serverSaved) {
          const serverDeck = serverSaved.deck ? restoreMemoryDeck(serverSaved.deck, questions) : null;
          if (serverSaved.updatedAt) {
            const serverMs = Date.parse(serverSaved.updatedAt);
            const localMs = local.updatedAt ? Date.parse(local.updatedAt) : Number.NaN;
            if (Number.isFinite(localMs) && Number.isFinite(serverMs) && localMs > serverMs) {
              restored = local.deck;
              needsInitialSync = true;
            } else {
              restored = serverDeck;
              if (!storageUnavailable) writeLocalDeck(storageKey, serverDeck, serverSaved.updatedAt);
            }
          } else if (local.deck) {
            restored = local.deck;
            needsInitialSync = true;
          } else {
            restored = null;
          }
        }

        if (!controller.signal.aborted) {
          setResult({
            attempt,
            data: { questions, allQuestions, categories, skipped: scopedRaw.length - questions.length, restored, needsInitialSync, storageUnavailable },
          });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ attempt, error: error instanceof Error ? error.message : "题库加载失败，请重试" });
        }
      });
    return () => controller.abort();
  }, [props.course.slug, props.categoryFilter, userId, scopeKey, storageKey, attempt]);

  if (current?.data) return <MemoryFlow {...props} data={current.data} scopeKey={scopeKey} storageKey={storageKey} />;
  return (
    <>
      <MemoryHeader course={props.course.course} subtitle="背诵模式" onClose={props.onClose} />
      <div className="memory-state" role={current?.error ? "alert" : "status"}>
        {current?.error ? (
          <>
            <XCircle aria-hidden="true" />
            <h1>{current.error}</h1>
            <button className="memory-primary" onClick={() => setAttempt((value) => value + 1)}>重新加载</button>
          </>
        ) : (
          <>
            <span className="memory-spinner" />
            <h1>正在加载题库</h1>
          </>
        )}
      </div>
    </>
  );
}

function MemoryFlow({
  course,
  user,
  categoryFilter,
  onClose,
  onAttempt,
  onToast,
  data,
  scopeKey,
  storageKey,
}: Props & { data: Loaded; scopeKey: string; storageKey: string }) {
  const { questions, allQuestions, skipped } = data;
  const [categories, setCategories] = useState<QuestionCategory[]>(data.categories);
  const [catDialogOpen, setCatDialogOpen] = useState(false);
  const [deck, setDeck] = useState<MemoryDeck | null>(data.restored);
  const [batchSize, setBatchSize] = useState(() => Math.min(data.restored?.batchSize || 15, Math.max(1, questions.length)));
  const [shuffleOptions, setShuffleOptions] = useState(data.restored?.shuffleOptions ?? true);
  const [startMode, setStartMode] = useState<MemoryMode>(data.restored?.mode ?? "recall");
  const [hideDistractors, setHideDistractors] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [storageError, setStorageError] = useState(data.storageUnavailable ? "当前浏览器无法缓存本地进度，将仅使用云端同步" : "");
  const contentRef = useRef<HTMLElement>(null);
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());
  const writeVersionRef = useRef(0);

  useEffect(() => {
    contentRef.current?.closest(".memory-screen")?.scrollTo({ top: 0, behavior: "instant" });
  }, [deck?.step, deck?.mode, deck?.queue.length]);

  const syncDeckToServer = useCallback((next: MemoryDeck | null, version: number) => {
    if (!user) return;
    const url = `/api/ai/banks/${encodeURIComponent(course.slug)}/memory-deck`;
    const body = JSON.stringify({ scope: scopeKey, deck: next });
    syncChainRef.current = syncChainRef.current.then(async () => {
      if (version !== writeVersionRef.current) return;
      try {
        const res = await authenticatedFetch(url, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body,
          keepalive: true,
        });
        if (!res.ok) return;
        const saved = await res.json() as { updatedAt?: string };
        if (saved?.updatedAt && version === writeVersionRef.current) {
          writeLocalDeck(storageKey, next, saved.updatedAt);
        }
      } catch {
        // Non-blocking: local cache still preserves the latest state for retry on next load.
      }
    });
  }, [course.slug, scopeKey, storageKey, user]);

  useEffect(() => {
    if (data.needsInitialSync && user) {
      const version = ++writeVersionRef.current;
      syncDeckToServer(data.restored, version);
    }
  }, [data.needsInitialSync, data.restored, syncDeckToServer, user]);

  const persist = useCallback((next: MemoryDeck | null) => {
    setDeck(next);
    const now = new Date().toISOString();
    const savedLocally = writeLocalDeck(storageKey, next, now);
    setStorageError(savedLocally ? "" : "当前浏览器无法缓存本地进度，将仅使用云端同步");
    const version = ++writeVersionRef.current;
    syncDeckToServer(next, version);
  }, [storageKey, syncDeckToServer]);

  const stats = useMemo(() => (deck ? deckStats(questions, deck) : null), [deck, questions]);
  const question = deck ? currentDeckQuestion(questions, deck) : null;
  const allMastered = Boolean(stats && stats.total > 0 && stats.mastered >= stats.total);

  const handleStart = (weakOnly = false) => {
    const created = createMemoryDeck(questions, {
      batchSize: Math.min(batchSize, questions.length),
      shuffleOptions,
      mode: startMode,
      weakOnly,
    });
    persist(created);
  };

  const handleModeChange = (nextMode: MemoryMode) => {
    if (!deck) return;
    persist(switchDeckMode(deck, nextMode, questions));
  };

  const reportMemoryAttempt = useCallback((
    questionId: string,
    payload: { choices?: string[]; textAnswer?: string; mode?: "memory" } = { mode: "memory" },
  ) => {
    if (!user || !questionId) return;
    void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}/attempts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ questionId, ...payload }),
      keepalive: true,
    }).catch(() => undefined);
  }, [course.slug, user]);

  const handleCommitRecall = useCallback((outcome: MemoryOutcome) => {
    if (!deck) return;
    persist(recordMemoryOutcome(deck, outcome));
  }, [deck, persist]);

  const handleSkimNext = useCallback((markWeak: boolean) => {
    if (!deck) return;
    const current = currentDeckQuestion(questions, deck);
    if (current) {
      onAttempt?.(current.id, !markWeak);
      reportMemoryAttempt(current.id, { mode: "memory" });
    }
    persist(advanceSkimCard(deck, markWeak));
  }, [deck, onAttempt, persist, questions, reportMemoryAttempt]);

  const handleNextBatch = (weakOnly = false) => {
    if (!deck) return;
    const next = startNextBatch(
      { ...deck, mode: "recall", batchSize: Math.min(batchSize, questions.length), shuffleOptions },
      questions,
      { weakOnly },
    );
    persist(next);
  };

  const handleStartRecallFromSkim = () => {
    if (!deck) return;
    persist(switchDeckMode(deck, "recall", questions));
  };

  const applySettings = (nextSize: number, nextShuffle: boolean) => {
    setBatchSize(nextSize);
    setShuffleOptions(nextShuffle);
    if (deck) {
      persist({ ...deck, batchSize: Math.min(nextSize, questions.length), shuffleOptions: nextShuffle });
    }
  };

  const headerTitle = categoryFilter ? `${course.course} · ${categoryFilter.name}` : course.course;
  const headerSubtitle = deck && stats
    ? `已掌握 ${stats.mastered} / ${stats.total}${stats.weak > 0 ? ` · 薄弱 ${stats.weak}` : ""}`
    : `${questions.length} 题`;

  const progressRatio = stats && stats.total > 0 ? (stats.mastered / stats.total) * 100 : 0;

  return (
    <>
      <MemoryHeader
        course={headerTitle}
        subtitle={headerSubtitle}
        mode={deck ? deck.mode : undefined}
        onMode={deck ? handleModeChange : undefined}
        onSettings={deck ? () => setSettingsOpen(true) : undefined}
        onClose={onClose}
      />
      {deck && (
        <div
          className="practice-progress memory-overall-progress"
          role="progressbar"
          aria-label="背诵掌握进度"
          aria-valuemin={0}
          aria-valuemax={questions.length}
          aria-valuenow={stats?.mastered || 0}
        >
          <i style={{ width: `${progressRatio}%` }} />
        </div>
      )}

      <main className="memory-wrap" ref={contentRef}>
        {storageError && <p className="memory-warning" role="status">{storageError}</p>}

        {!questions.length ? (
          <section className="memory-state memory-panel">
            <BookOpen aria-hidden="true" />
            <h1>暂无可背诵题目</h1>
            {skipped > 0 && <p>已跳过 {skipped} 道答案待核对的题目</p>}
            <button className="memory-primary" onClick={onClose}>返回题库</button>
          </section>
        ) : !deck ? (
          <section className="memory-setup memory-panel" aria-labelledby="memory-setup-title">
            <div className="memory-setup-head">
              <span className="memory-hero-icon"><BookOpen aria-hidden="true" /></span>
              <div>
                <h1 id="memory-setup-title">科学背诵</h1>
                <span>共 {questions.length} 题{skipped > 0 ? ` · 跳过 ${skipped} 题` : ""}</span>
              </div>
            </div>

            <div className="memory-option-row">
              <span>每批题数</span>
              <div className="memory-presets" role="group" aria-label="每批题数">
                {BATCH_PRESETS.map((value) => {
                  const clamped = Math.min(value, questions.length);
                  const active = batchSize === value || (value > questions.length && batchSize === clamped && value === BATCH_PRESETS[0]);
                  return (
                    <button
                      key={value}
                      type="button"
                      disabled={value > questions.length && value !== BATCH_PRESETS[0]}
                      aria-pressed={active}
                      onClick={() => setBatchSize(clamped)}
                    >
                      {value > questions.length ? `${clamped} 题` : `${value} 题`}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="memory-option-row">
              <span>学习方式</span>
              <div className="memory-presets" role="group" aria-label="学习方式">
                <button type="button" aria-pressed={startMode === "recall"} onClick={() => setStartMode("recall")}>
                  以测代背
                </button>
                <button type="button" aria-pressed={startMode === "skim"} onClick={() => setStartMode("skim")}>
                  速览看背
                </button>
              </div>
            </div>

            <div className="memory-option-row">
              <span>选项乱序</span>
              <button
                type="button"
                role="switch"
                aria-checked={shuffleOptions}
                className={`memory-switch ${shuffleOptions ? "on" : ""}`}
                onClick={() => setShuffleOptions((old) => !old)}
              >
                <i />
              </button>
            </div>

            <button className="memory-primary memory-start" onClick={() => handleStart(false)}>
              开始背诵<ArrowRight aria-hidden="true" />
            </button>
          </section>
        ) : !question && stats ? (
          <section className="memory-state memory-panel memory-success" aria-live="polite">
            <CheckCircle2 aria-hidden="true" />
            <h1>
              {deck.mode === "skim"
                ? "本批速览完成"
                : allMastered
                  ? "整套题库已掌握"
                  : deck.weakOnly
                    ? "薄弱题巩固完成"
                    : stats.unseen > 0 && stats.learning === 0 && stats.mastered > 0 && stats.batchTotal > 0 && stats.batchDone === stats.batchTotal
                      ? `本批已完成 · 还有 ${stats.unseen} 道未背新题`
                      : "本批已完成"}
            </h1>

            <div className="memory-finish-stats">
              <div><strong>{stats.mastered}</strong><span>已掌握</span></div>
              <div><strong>{stats.total - stats.mastered}</strong><span>待学习</span></div>
              <div><strong>{stats.weak}</strong><span>薄弱题</span></div>
            </div>

            <div className="memory-complete-actions">
              {deck.mode === "skim" ? (
                <button className="memory-primary" onClick={handleStartRecallFromSkim}>
                  开始测背本批<ArrowRight aria-hidden="true" />
                </button>
              ) : !allMastered ? (
                <button className="memory-primary" onClick={() => handleNextBatch(false)}>
                  下一批<ArrowRight aria-hidden="true" />
                </button>
              ) : (
                <button className="memory-primary" onClick={onClose}>
                  返回题库
                </button>
              )}

              {stats.weak > 0 && deck.mode !== "skim" && (
                <button className="memory-secondary" onClick={() => handleNextBatch(true)}>
                  <Flame aria-hidden="true" />只背薄弱题 ({stats.weak})
                </button>
              )}

              {allMastered && (
                <button className="memory-secondary" onClick={() => setSettingsOpen(true)}>
                  <RotateCcw aria-hidden="true" />重新开始
                </button>
              )}
            </div>
          </section>
        ) : question && stats ? (
          <>
            <div className="memory-batch-bar">
              <span>{deck.weakOnly ? "薄弱专攻" : deck.mode === "skim" ? "速览模式" : "间隔测背"}</span>
              <div className="memory-batch-track">
                <i style={{ width: `${stats.batchTotal ? (stats.batchDone / stats.batchTotal) * 100 : 0}%` }} />
              </div>
              <strong>剩 {stats.remainingInBatch} 题</strong>
            </div>

            {deck.mode === "skim" ? (
              <SkimQuestionCard
                key={`skim:${deck.step}:${question.id}`}
                slug={course.slug}
                question={question}
                allQuestions={allQuestions}
                categories={categories}
                onCategoriesChange={setCategories}
                onCategoryDialogChange={setCatDialogOpen}
                onToast={onToast}
                hideDistractors={hideDistractors}
                onToggleDistractors={() => setHideDistractors((old) => !old)}
                onNext={handleSkimNext}
                disableShortcuts={settingsOpen || catDialogOpen}
              />
            ) : (
              <RecallQuestionCard
                key={`recall:${deck.step}:${question.id}`}
                slug={course.slug}
                question={question}
                allQuestions={allQuestions}
                categories={categories}
                onCategoriesChange={setCategories}
                onCategoryDialogChange={setCatDialogOpen}
                onToast={onToast}
                tag={currentQuestionTag(deck, question.id)}
                shuffleOptions={deck.shuffleOptions}
                seedSalt={deck.step}
                onAttempt={onAttempt}
                onSyncAttempt={reportMemoryAttempt}
                onCommit={handleCommitRecall}
                disableShortcuts={settingsOpen || catDialogOpen}
              />
            )}
          </>
        ) : null}
      </main>

      <Dialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="memory-settings-title"
        slotProps={{ paper: { className: "soft-dialog memory-restart-dialog" } }}
      >
        <DialogTitle id="memory-settings-title">背诵设置</DialogTitle>
        <DialogContent>
          <div className="memory-settings-sheet">
            <div className="memory-option-row">
              <span>每批题数</span>
              <div className="memory-presets">
                {BATCH_PRESETS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    disabled={value > questions.length && value !== BATCH_PRESETS[0]}
                    aria-pressed={batchSize === Math.min(value, questions.length)}
                    onClick={() => applySettings(Math.min(value, questions.length), shuffleOptions)}
                  >
                    {Math.min(value, questions.length)}
                  </button>
                ))}
              </div>
            </div>

            <div className="memory-option-row">
              <span>选项乱序</span>
              <button
                type="button"
                role="switch"
                aria-checked={shuffleOptions}
                className={`memory-switch ${shuffleOptions ? "on" : ""}`}
                onClick={() => applySettings(batchSize, !shuffleOptions)}
              >
                <i />
              </button>
            </div>

            {deck && stats && stats.weak > 0 && (
              <button
                type="button"
                className="memory-secondary memory-sheet-btn"
                onClick={() => {
                  handleNextBatch(true);
                  setSettingsOpen(false);
                }}
              >
                <Flame aria-hidden="true" />只背薄弱题 ({stats.weak})
              </button>
            )}

            <button
              type="button"
              className="memory-danger-btn"
              onClick={() => {
                persist(null);
                setSettingsOpen(false);
              }}
            >
              <RotateCcw aria-hidden="true" />清空本课背诵进度
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function RecallQuestionCard({
  slug,
  question,
  allQuestions,
  categories,
  onCategoriesChange,
  onCategoryDialogChange,
  onToast,
  tag,
  shuffleOptions,
  seedSalt,
  onAttempt,
  onSyncAttempt,
  onCommit,
  disableShortcuts,
}: {
  slug: string;
  question: MemoryQuestion;
  allQuestions: readonly MemoryQuestion[];
  categories: readonly QuestionCategory[];
  onCategoriesChange: (updater: (prev: QuestionCategory[]) => QuestionCategory[]) => void;
  onCategoryDialogChange: (open: boolean) => void;
  onToast?: (message: string) => void;
  tag: "new" | "retry" | "reinforce" | "review";
  shuffleOptions: boolean;
  seedSalt: number;
  onAttempt?: (questionId: string, correct: boolean) => void;
  onSyncAttempt?: (questionId: string, payload?: { choices?: string[]; textAnswer?: string; mode?: "memory" }) => void;
  onCommit: (outcome: MemoryOutcome) => void;
  disableShortcuts: boolean;
}) {
  const [selectedOriginals, setSelectedOriginals] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [outcome, setOutcome] = useState<MemoryOutcome | null>(null);
  const [shortRevealed, setShortRevealed] = useState(false);

  const { options, shuffled } = useMemo(
    () => buildDisplayOptions(question, shuffleOptions, seedSalt),
    [question, shuffleOptions, seedSalt],
  );

  const isSingleInstant = question.type === "single_choice" || question.type === "true_false";
  const isMulti = question.type === "multiple_choice";
  const isFill = question.type === "fill_blank";
  const isShort = question.type === "short_answer";
  const isText = isFill || isShort;
  const graded = outcome !== null;
  const showAnswer = graded || shortRevealed;
  const canSubmit = !graded && !shortRevealed && (isText ? Boolean(text.trim()) : selectedOriginals.length > 0);
  const badge = TAG_LABEL[tag];

  const displayByOriginal = useMemo(() => {
    const map = new Map<string, { displayKey: string; text: string }>();
    for (const item of options) map.set(item.originalKey, { displayKey: item.displayKey, text: item.text });
    return map;
  }, [options]);

  const finishGrade = useCallback((
    nextOutcome: MemoryOutcome,
    syncPayload: { choices?: string[]; textAnswer?: string; mode?: "memory" } = { mode: "memory" },
  ) => {
    setOutcome(nextOutcome);
    onAttempt?.(question.id, nextOutcome === "correct");
    onSyncAttempt?.(question.id, syncPayload);
  }, [onAttempt, onSyncAttempt, question.id]);

  const chooseOption = useCallback((originalKey: string) => {
    if (graded || shortRevealed) return;
    if (isSingleInstant) {
      setSelectedOriginals([originalKey]);
      const ok = evaluateMemoryAnswer(question, [originalKey]);
      finishGrade(ok ? "correct" : "wrong", { choices: [originalKey] });
      return;
    }
    setSelectedOriginals((old) =>
      old.includes(originalKey) ? old.filter((k) => k !== originalKey) : [...old, originalKey],
    );
  }, [finishGrade, graded, isSingleInstant, question, shortRevealed]);

  const submitAnswer = useCallback(() => {
    if (!canSubmit) return;
    if (isShort) {
      setShortRevealed(true);
      return;
    }
    const ok = evaluateMemoryAnswer(question, selectedOriginals, text);
    finishGrade(
      ok ? "correct" : "wrong",
      isFill ? { textAnswer: text } : { choices: selectedOriginals },
    );
  }, [canSubmit, finishGrade, isFill, isShort, question, selectedOriginals, text]);

  const revealDirectly = useCallback(() => {
    if (graded) return;
    if (isShort) {
      setShortRevealed(true);
      return;
    }
    finishGrade("reveal");
  }, [finishGrade, graded, isShort]);

  useEffect(() => {
    if (disableShortcuts) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const inEditable = target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable);

      if (event.key === "Enter" && !event.shiftKey) {
        if (graded) {
          event.preventDefault();
          onCommit(outcome);
          return;
        }
        if (!inEditable && canSubmit) {
          event.preventDefault();
          submitAnswer();
        }
        return;
      }

      if (inEditable) return;

      if (event.key === " ") {
        event.preventDefault();
        if (graded) onCommit(outcome);
        else if (!shortRevealed) revealDirectly();
        return;
      }

      if (!isText && !graded && !shortRevealed) {
        const lower = event.key.toLowerCase();
        let idx = -1;
        if (lower >= "1" && lower <= "9") idx = Number(lower) - 1;
        else if (lower >= "a" && lower <= "z") idx = lower.charCodeAt(0) - 97;
        if (idx >= 0 && idx < options.length) {
          event.preventDefault();
          chooseOption(options[idx].originalKey);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canSubmit, chooseOption, disableShortcuts, graded, isText, onCommit, options, outcome, revealDirectly, shortRevealed, submitAnswer]);

  return (
    <section className="memory-question memory-panel" aria-labelledby="memory-question-title">
      <div className="question-meta">
        <span>{QUESTION_LABEL[question.type]}</span>
        <em className={`memory-card-tag ${badge.tone}`}>{badge.text}</em>
        {question.section && <small>{question.section}</small>}
        {shuffled && (
          <span className="memory-shuffled" title="选项已随机打乱">
            <Shuffle aria-hidden="true" />选项乱序
          </span>
        )}
      </div>

      <QuestionCategoryBar
        slug={slug}
        questionId={question.id}
        allQuestions={allQuestions}
        categories={categories}
        onCategoriesChange={onCategoriesChange}
        onDialogOpenChange={onCategoryDialogChange}
        onToast={onToast}
      />

      <h1 id="memory-question-title">{question.question}</h1>

      {isText ? (
        <div className="memory-text-entry">
          <textarea
            className="text-answer"
            rows={isShort ? 4 : 2}
            maxLength={10000}
            disabled={showAnswer}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={isShort ? "先想一想要点，再对照参考答案" : "输入答案"}
          />
        </div>
      ) : (
        <div className="option-list memory-options">
          {options.map((opt) => {
            const selected = selectedOriginals.includes(opt.originalKey);
            const isCorrect = question.answers.includes(opt.originalKey);
            const state = showAnswer
              ? isCorrect ? "correct" : selected ? "wrong" : ""
              : selected ? "selected" : "";
            return (
              <button
                key={opt.originalKey}
                type="button"
                className={state}
                disabled={showAnswer}
                aria-pressed={showAnswer ? undefined : selected}
                onClick={() => chooseOption(opt.originalKey)}
              >
                <i>{opt.displayKey}</i>
                <span>{opt.text}</span>
                {showAnswer && isCorrect && <Check aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}

      {showAnswer && (
        <div className={`memory-reference ${outcome === "wrong" || outcome === "reveal" ? "memory-reference--wrong" : ""}`} aria-live="polite">
          <strong>
            {outcome === "correct"
              ? "回答正确"
              : outcome === "wrong"
                ? "答错了 · 稍后间隔复测"
                : outcome === "reveal"
                  ? "参考答案 · 稍后间隔复测"
                  : "参考答案"}
          </strong>
          <ul>
            {question.answers.map((answerKey, index) => {
              const mapped = displayByOriginal.get(answerKey);
              return (
                <li key={index}>
                  {mapped ? (
                    <><b>{mapped.displayKey}</b><span>{mapped.text}</span></>
                  ) : (
                    <span>{answerKey}</span>
                  )}
                </li>
              );
            })}
          </ul>
          {question.explanation?.trim() && (
            <div className="memory-explanation">
              <b>解析</b>
              <p>{question.explanation}</p>
            </div>
          )}
          {question.aiExplanation?.trim() && (
            <div className="memory-explanation memory-ai-explanation">
              <b>AI 解析</b>
              <DeepSeekMarkdown content={question.aiExplanation} compact />
            </div>
          )}
        </div>
      )}

      <div className="memory-question-actions">
        {graded ? (
          <button type="button" className="memory-primary" onClick={() => onCommit(outcome)}>
            下一题<ArrowRight aria-hidden="true" />
          </button>
        ) : shortRevealed ? (
          <div className="memory-action-pair">
            <button type="button" className="memory-secondary" onClick={() => finishGrade("wrong")}>
              没记住
            </button>
            <button type="button" className="memory-primary" onClick={() => finishGrade("correct")}>
              <Check aria-hidden="true" />记住了
            </button>
          </div>
        ) : (
          <div className="memory-action-pair">
            <button type="button" className="memory-secondary" onClick={revealDirectly}>
              <Eye aria-hidden="true" />{isShort ? "对照参考答案" : "看答案"}
            </button>
            {(isMulti || isFill) && (
              <button type="button" className="memory-primary" disabled={!canSubmit} onClick={submitAnswer}>
                确认
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function SkimQuestionCard({
  slug,
  question,
  allQuestions,
  categories,
  onCategoriesChange,
  onCategoryDialogChange,
  onToast,
  hideDistractors,
  onToggleDistractors,
  onNext,
  disableShortcuts,
}: {
  slug: string;
  question: MemoryQuestion;
  allQuestions: readonly MemoryQuestion[];
  categories: readonly QuestionCategory[];
  onCategoriesChange: (updater: (prev: QuestionCategory[]) => QuestionCategory[]) => void;
  onCategoryDialogChange: (open: boolean) => void;
  onToast?: (message: string) => void;
  hideDistractors: boolean;
  onToggleDistractors: () => void;
  onNext: (markWeak: boolean) => void;
  disableShortcuts: boolean;
}) {
  const entries = useMemo(
    () => Object.entries(question.options ?? {}).sort(([a], [b]) => a.localeCompare(b)),
    [question.options],
  );
  const isText = question.type === "fill_blank" || question.type === "short_answer";
  const visibleEntries = hideDistractors ? entries.filter(([key]) => question.answers.includes(key)) : entries;

  useEffect(() => {
    if (disableShortcuts) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        onNext(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [disableShortcuts, onNext]);

  return (
    <section className="memory-question memory-panel" aria-labelledby="memory-skim-title">
      <div className="question-meta">
        <span>{QUESTION_LABEL[question.type]}</span>
        {question.section && <small>{question.section}</small>}
        {!isText && entries.length > 1 && (
          <button type="button" className="memory-skim-filter" onClick={onToggleDistractors}>
            {hideDistractors ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
            {hideDistractors ? "显示全部选项" : "仅看正解"}
          </button>
        )}
      </div>

      <QuestionCategoryBar
        slug={slug}
        questionId={question.id}
        allQuestions={allQuestions}
        categories={categories}
        onCategoriesChange={onCategoriesChange}
        onDialogOpenChange={onCategoryDialogChange}
        onToast={onToast}
      />

      <h1 id="memory-skim-title">{question.question}</h1>

      {!isText && (
        <div className="option-list memory-options">
          {visibleEntries.map(([key, value]) => {
            const correct = question.answers.includes(key);
            return (
              <button key={key} type="button" className={correct ? "correct" : ""} disabled>
                <i>{key}</i>
                <span>{value}</span>
                {correct && <Check aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}

      {(isText || question.explanation?.trim() || question.aiExplanation?.trim()) && (
        <div className="memory-reference">
          {isText && <strong>参考答案</strong>}
          {isText && (
            <ul>
              {question.answers.map((answer, index) => (
                <li key={index}><span>{answer}</span></li>
              ))}
            </ul>
          )}
          {question.explanation?.trim() && (
            <div className="memory-explanation">
              <b>解析</b>
              <p>{question.explanation}</p>
            </div>
          )}
          {question.aiExplanation?.trim() && (
            <div className="memory-explanation memory-ai-explanation">
              <b>AI 解析</b>
              <DeepSeekMarkdown content={question.aiExplanation} compact />
            </div>
          )}
        </div>
      )}

      <div className="memory-question-actions">
        <div className="memory-action-pair">
          <button type="button" className="memory-secondary" onClick={() => onNext(true)}>
            <Flame aria-hidden="true" />标为薄弱
          </button>
          <button type="button" className="memory-primary" onClick={() => onNext(false)}>
            下一题<ArrowRight aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
