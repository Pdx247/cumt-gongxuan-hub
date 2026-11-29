"use client";

import { useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, ArrowRight, ArrowUpRight, CheckCircle2, ChevronDown, ChevronUp,
  Copy, FileJson, GitMerge, GitPullRequest, Plus, Sparkles,
} from "lucide-react";

export type DiffAddedItem = {
  index: number;
  id: string;
  type: string;
  section: string;
  question: string;
  options: Record<string, string>;
  answers: string[];
  explanation: string;
};

export type DiffUpdatedItem = {
  index: number;
  id: string;
  type: string;
  question: string;
  options: Record<string, string>;
  changes: ("answers" | "explanation" | "section")[];
  before: { answers: string[]; explanation: string; section: string };
  after: { answers: string[]; explanation: string; section: string };
};

export type DiffConflictItem = {
  index: number;
  id: string;
  type: string;
  question: string;
  existingOptions: Record<string, string>;
  existingAnswers: string[];
  incomingOptions: Record<string, string>;
  incomingAnswers: string[];
  reason?: string;
};

export type DiffDuplicateItem = {
  index: number;
  id: string;
  type: string;
  question: string;
  reason?: string;
};

export type MergeDiffPayload = {
  beforeCount: number;
  afterCount: number;
  added: DiffAddedItem[];
  updated: DiffUpdatedItem[];
  conflicts: DiffConflictItem[];
  duplicates: DiffDuplicateItem[];
};

export type MergeReport = {
  course: string;
  slug: string;
  sourceFile?: string;
  beforeCount: number;
  questionCount: number;
  addedCount: number;
  updatedCount: number;
  duplicateCount: number;
  intraDuplicateCount?: number;
  conflictCount: number;
  commitId?: string;
  diff?: MergeDiffPayload;
};

export type MergeHistoryEntry = {
  id: string;
  at: string;
  by: { id: string; name: string };
  sourceFile: string;
  beforeCount: number;
  afterCount: number;
  addedCount: number;
  updatedCount: number;
  duplicateCount: number;
  conflictCount: number;
};

type DiffBucket = "added" | "updated" | "conflicts" | "duplicates";

const TYPE_LABELS: Record<string, string> = {
  single_choice: "单选",
  multiple_choice: "多选",
  true_false: "判断",
  fill_blank: "填空",
  short_answer: "简答",
};

function formatAnswerDisplay(type: string, answers: string[], options: Record<string, string>): string {
  if (!answers.length) return "（待补充）";
  if (type === "fill_blank" || type === "short_answer") return answers.join("；");
  return answers
    .map((key) => {
      const text = options?.[key];
      return text ? `${key}. ${text}` : key;
    })
    .join(" / ");
}

function defaultBucket(report: MergeReport): DiffBucket {
  if (report.conflictCount > 0) return "conflicts";
  if (report.addedCount > 0) return "added";
  if (report.updatedCount > 0) return "updated";
  return "duplicates";
}

export default function MergeDiffViewer({
  variant,
  report,
  onOpenCommitPage,
}: {
  variant: "preview" | "merged";
  report: MergeReport;
  onOpenCommitPage?: () => void;
}) {
  const router = useRouter();
  const [bucket, setBucket] = useState<DiffBucket>(() => defaultBucket(report));
  const [expanded, setExpanded] = useState(() => variant === "merged" || report.conflictCount > 0 || report.addedCount > 0 || report.updatedCount > 0);
  const [visibleLimit, setVisibleLimit] = useState(15);

  const hasChanges = report.addedCount > 0 || report.updatedCount > 0;
  const totalProcessed = Math.max(1, report.addedCount + report.updatedCount + report.conflictCount + report.duplicateCount);
  const pct = (count: number) => (count > 0 ? Math.max(3, (count / totalProcessed) * 100) : 0);

  const diff = report.diff;
  const bucketCounts: Record<DiffBucket, number> = {
    added: report.addedCount,
    updated: report.updatedCount,
    conflicts: report.conflictCount,
    duplicates: report.duplicateCount,
  };
  const activeBucket: DiffBucket = bucketCounts[bucket] > 0
    ? bucket
    : defaultBucket(report);

  const selectBucket = (next: DiffBucket) => {
    setBucket(next);
    setVisibleLimit(15);
    setExpanded(true);
  };

  const addedItems = diff?.added || [];
  const updatedItems = diff?.updated || [];
  const conflictItems = diff?.conflicts || [];
  const duplicateItems = diff?.duplicates || [];

  const activeItemsLength = activeBucket === "added"
    ? addedItems.length
    : activeBucket === "updated"
      ? updatedItems.length
      : activeBucket === "conflicts"
        ? conflictItems.length
        : duplicateItems.length;

  return (
    <section className={`merge-pr-card ${variant}`} aria-label={variant === "merged" ? "合并结果报告" : "合并变更预检"}>
      <div className="merge-pr-banner">
        <div className="merge-pr-status-row">
          {variant === "merged" ? (
            <span className="merge-status-pill merged">
              <GitMerge aria-hidden="true" />已合并
            </span>
          ) : hasChanges ? (
            <span className="merge-status-pill ready">
              <GitPullRequest aria-hidden="true" />可合并
            </span>
          ) : (
            <span className="merge-status-pill noop">
              <CheckCircle2 aria-hidden="true" />无新增变动
            </span>
          )}
          {report.conflictCount > 0 && (
            <span className="merge-status-pill conflict">
              <AlertTriangle aria-hidden="true" />{report.conflictCount} 道答案冲突
            </span>
          )}
          <span className="merge-count-delta">
            {report.beforeCount} 题 <ArrowRight aria-hidden="true" /> <strong>{report.questionCount} 题</strong>
            {report.addedCount > 0 && <em>+{report.addedCount}</em>}
          </span>
        </div>

        <div className="merge-branch-line">
          {report.sourceFile && (
            <>
              <span className="merge-branch-chip source" title={report.sourceFile}>
                <FileJson aria-hidden="true" />
                <span>{report.sourceFile}</span>
              </span>
              <ArrowRight className="merge-branch-arrow" aria-hidden="true" />
            </>
          )}
          <span className="merge-branch-chip target" title={report.course}>{report.course}</span>
          {Boolean(report.intraDuplicateCount) && (
            <span className="merge-intra-note">文件内已去重 {report.intraDuplicateCount} 道</span>
          )}
          {variant === "merged" && report.commitId && (
            <a
              href={`/banks/${encodeURIComponent(report.slug)}/commits/${encodeURIComponent(report.commitId)}`}
              className="merge-commit-page-link"
              onClick={(event: MouseEvent<HTMLAnchorElement>) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                event.preventDefault();
                onOpenCommitPage?.();
                router.push(`/banks/${encodeURIComponent(report.slug)}/commits/${encodeURIComponent(report.commitId!)}`);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              <span>打开独立 Diff 页面</span>
              <ArrowUpRight aria-hidden="true" />
            </a>
          )}
        </div>
      </div>

      <div className="merge-diffstat-box">
        <div className="merge-diffstat-bar" aria-hidden="true">
          {report.addedCount > 0 && <i className="seg-added" style={{ width: `${pct(report.addedCount)}%` }} />}
          {report.updatedCount > 0 && <i className="seg-updated" style={{ width: `${pct(report.updatedCount)}%` }} />}
          {report.conflictCount > 0 && <i className="seg-conflict" style={{ width: `${pct(report.conflictCount)}%` }} />}
          {report.duplicateCount > 0 && <i className="seg-duplicate" style={{ width: `${pct(report.duplicateCount)}%` }} />}
        </div>

        <div className="merge-diffstat-tabs" role="tablist" aria-label="变更分类">
          <button type="button" role="tab" aria-selected={expanded && activeBucket === "added"} className={`diffstat-tab added ${expanded && activeBucket === "added" ? "active" : ""}`} disabled={!report.addedCount} onClick={() => selectBucket("added")}>
            <Plus aria-hidden="true" />
            <strong>+{report.addedCount}</strong>
            <span>新增题目</span>
          </button>
          <button type="button" role="tab" aria-selected={expanded && activeBucket === "updated"} className={`diffstat-tab updated ${expanded && activeBucket === "updated" ? "active" : ""}`} disabled={!report.updatedCount} onClick={() => selectBucket("updated")}>
            <Sparkles aria-hidden="true" />
            <strong>~{report.updatedCount}</strong>
            <span>补全答案/解析</span>
          </button>
          <button type="button" role="tab" aria-selected={expanded && activeBucket === "conflicts"} className={`diffstat-tab conflict ${expanded && activeBucket === "conflicts" ? "active" : ""}`} disabled={!report.conflictCount} onClick={() => selectBucket("conflicts")}>
            <AlertTriangle aria-hidden="true" />
            <strong>!{report.conflictCount}</strong>
            <span>答案冲突跳过</span>
          </button>
          <button type="button" role="tab" aria-selected={expanded && activeBucket === "duplicates"} className={`diffstat-tab duplicate ${expanded && activeBucket === "duplicates" ? "active" : ""}`} disabled={!report.duplicateCount} onClick={() => selectBucket("duplicates")}>
            <Copy aria-hidden="true" />
            <strong>={report.duplicateCount}</strong>
            <span>重复已跳过</span>
          </button>
        </div>

        {diff && (
          <div className="merge-diff-toggle-row">
            <button type="button" className="merge-diff-toggle" onClick={() => setExpanded((cur) => !cur)}>
              {expanded ? <><ChevronUp aria-hidden="true" />收起变更明细</> : <><ChevronDown aria-hidden="true" />展开变更明细</>}
            </button>
          </div>
        )}
      </div>

      {diff && expanded && (
        <div className="merge-diff-body">
          {activeBucket === "added" && (
            <ul className="merge-diff-list">
              {addedItems.slice(0, visibleLimit).map((item, idx) => (
                <li key={`${item.id}-${idx}`} className="diff-row added">
                  <span className="diff-gutter" aria-hidden="true">+</span>
                  <div className="diff-content">
                    <div className="diff-meta">
                      <span className="diff-type">{TYPE_LABELS[item.type] || item.type}</span>
                      {item.section && item.section !== "未分组" && <span className="diff-section">{item.section}</span>}
                      <span className="diff-answer-chip">答案：{formatAnswerDisplay(item.type, item.answers, item.options)}</span>
                    </div>
                    <p className="diff-stem">{item.question}</p>
                    {Object.keys(item.options || {}).length > 0 && item.type !== "true_false" && (
                      <div className="diff-options-row">
                        {Object.entries(item.options).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => (
                          <span key={key} className={item.answers.includes(key) ? "diff-opt correct" : "diff-opt"}>
                            <b>{key}.</b> {value}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {activeBucket === "updated" && (
            <ul className="merge-diff-list">
              {updatedItems.slice(0, visibleLimit).map((item, idx) => (
                <li key={`${item.id}-${idx}`} className="diff-row updated">
                  <span className="diff-gutter" aria-hidden="true">~</span>
                  <div className="diff-content">
                    <div className="diff-meta">
                      <span className="diff-type">{TYPE_LABELS[item.type] || item.type}</span>
                      <span className="diff-change-tag">
                        补全：{item.changes.map((c) => (c === "answers" ? "答案" : c === "explanation" ? "解析" : "章节")).join("、")}
                      </span>
                    </div>
                    <p className="diff-stem">{item.question}</p>
                    <div className="diff-hunk">
                      {item.changes.includes("answers") && (
                        <>
                          <div className="diff-line del"><i>-</i><span>答案：{formatAnswerDisplay(item.type, item.before.answers, item.options)}</span></div>
                          <div className="diff-line ins"><i>+</i><span>答案：{formatAnswerDisplay(item.type, item.after.answers, item.options)}</span></div>
                        </>
                      )}
                      {item.changes.includes("explanation") && (
                        <>
                          <div className="diff-line del"><i>-</i><span>解析：{item.before.explanation || "（空）"}</span></div>
                          <div className="diff-line ins"><i>+</i><span>解析：{item.after.explanation}</span></div>
                        </>
                      )}
                      {item.changes.includes("section") && (
                        <>
                          <div className="diff-line del"><i>-</i><span>章节：{item.before.section}</span></div>
                          <div className="diff-line ins"><i>+</i><span>章节：{item.after.section}</span></div>
                        </>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {activeBucket === "conflicts" && (
            <ul className="merge-diff-list">
              {conflictItems.slice(0, visibleLimit).map((item, idx) => (
                <li key={`${item.id}-${idx}`} className="diff-row conflict">
                  <span className="diff-gutter" aria-hidden="true">!</span>
                  <div className="diff-content">
                    <div className="diff-meta">
                      <span className="diff-type">{TYPE_LABELS[item.type] || item.type}</span>
                      <span className="diff-conflict-tag">{item.reason || "保留现有答案 · 本题已跳过"}</span>
                    </div>
                    <p className="diff-stem">{item.question}</p>
                    <div className="diff-hunk">
                      <div className="diff-line del">
                        <i>现有</i>
                        <span>{formatAnswerDisplay(item.type, item.existingAnswers, item.existingOptions)}</span>
                      </div>
                      <div className="diff-line conflict-inc">
                        <i>上传</i>
                        <span>{formatAnswerDisplay(item.type, item.incomingAnswers, item.incomingOptions)}</span>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {activeBucket === "duplicates" && (
            <ul className="merge-diff-list">
              {duplicateItems.slice(0, visibleLimit).map((item, idx) => (
                <li key={`${item.id}-${idx}`} className="diff-row duplicate">
                  <span className="diff-gutter" aria-hidden="true">=</span>
                  <div className="diff-content">
                    <div className="diff-meta">
                      <span className="diff-type">{TYPE_LABELS[item.type] || item.type}</span>
                      <span className="diff-dup-tag">{item.reason || "与现有题库完全一致"}</span>
                    </div>
                    <p className="diff-stem">{item.question}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {activeItemsLength === 0 && bucketCounts[activeBucket] > 0 && (
            <p className="merge-diff-empty">该分类包含 {bucketCounts[activeBucket]} 道文件内部自动去重题目。</p>
          )}

          {visibleLimit < activeItemsLength && (
            <button type="button" className="merge-diff-more" onClick={() => setVisibleLimit((n) => n + 25)}>
              展开更多（剩余 {activeItemsLength - visibleLimit} 条）
            </button>
          )}
          {bucketCounts[activeBucket] > activeItemsLength && activeItemsLength > 0 && visibleLimit >= activeItemsLength && (
            <p className="merge-diff-truncated">已展示前 {activeItemsLength} 条，共 {bucketCounts[activeBucket]} 条</p>
          )}
        </div>
      )}
    </section>
  );
}
