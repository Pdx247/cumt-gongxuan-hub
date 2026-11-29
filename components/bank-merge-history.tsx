"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight, ChevronDown, ChevronUp, GitBranch, GitCommitHorizontal, GitMerge,
  Pencil, Plus, ShieldCheck, Sparkles, Trash2,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import UserLevelBadge from "./user-level-badge";

export type AdminFieldDiff = {
  field: string;
  label: string;
  before: string;
  after: string;
};

export type BankCommitDetails = {
  questionId?: string;
  questionIndex?: number;
  questionPreview?: string;
  type?: string;
  section?: string;
  changes?: AdminFieldDiff[];
  oldCourse?: string;
  newCourse?: string;
};

export type BankCommitEntry = {
  id: string;
  shortHash: string;
  kind: "init" | "merge" | "admin_edit" | "admin_delete" | "admin_rename" | "admin_dedup";
  at: string;
  by: { id: string; name: string };
  sourceFile: string;
  sourceId: string;
  summary?: string;
  note?: string;
  details?: BankCommitDetails;
  hasStats: boolean;
  beforeCount?: number;
  afterCount?: number;
  addedCount?: number;
  updatedCount?: number;
  deletedCount?: number;
  duplicateCount?: number;
  conflictCount?: number;
};

type HistoryResponse = {
  slug: string;
  course: string;
  currentQuestionCount: number;
  totalCommits: number;
  totalMerges: number;
  totalEdits?: number;
  history: BankCommitEntry[];
};

const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const BOILERPLATE_NOTE_RE = /^(?:管理员后台一键|采用最长公共子序列)/;

export function cleanCommitNote(note?: string): string {
  const text = String(note || "").trim();
  if (!text || BOILERPLATE_NOTE_RE.test(text)) return "";
  return text;
}

export function cleanCommitSummary(entry: Pick<BankCommitEntry, "kind" | "summary" | "sourceFile" | "deletedCount">, fallbackCourse?: string): string {
  if (entry.kind === "merge") return entry.sourceFile || "补充题库";
  if (entry.kind === "init") return entry.sourceFile || fallbackCourse || "初始题库";
  const raw = String(entry.summary || "").trim();
  if (entry.kind === "admin_dedup") {
    const removed = entry.deletedCount || 0;
    if (removed > 0) return `题库查重，移除 ${removed} 题`;
    if (!raw || /未发现重复题|无重复题/.test(raw)) return "题库查重，无重复题";
    return raw
      .replace(/^管理员查重更新[：:]\s*/, "")
      .replace(/[（(][^）)]*(?:LCS|DeepSeek)[^）)]*[）)]/gi, "")
      .trim() || "题库查重";
  }
  if (entry.kind === "admin_edit") {
    const cleaned = raw.replace(/^修改题目[（(]([^）)]+)[）)][：:]\s*/, "修改$1：");
    return cleaned || "编辑题目";
  }
  if (entry.kind === "admin_delete") {
    return raw.replace(/^删除题目[：:]\s*/, "") || "删除题目";
  }
  if (entry.kind === "admin_rename") {
    return raw || "重命名题库";
  }
  return raw || entry.sourceFile || "题库更新";
}

function formatCommitTime(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return dateFormatter.format(date);
}

function diffstatBlocks(entry: BankCommitEntry): ("add" | "upd" | "cfl" | "empty")[] {
  const add = entry.addedCount || 0;
  const upd = entry.updatedCount || 0;
  const cfl = (entry.conflictCount || 0) + (entry.deletedCount || 0);
  const total = add + upd + cfl;
  if (!total) return ["empty", "empty", "empty", "empty", "empty"];
  const addBlocks = add > 0 ? Math.max(1, Math.round((add / total) * 5)) : 0;
  const updBlocks = upd > 0 ? Math.max(1, Math.round((upd / total) * 5)) : 0;
  const cflBlocks = cfl > 0 ? Math.max(1, Math.round((cfl / total) * 5)) : 0;
  const blocks: ("add" | "upd" | "cfl" | "empty")[] = [];
  for (let i = 0; i < addBlocks && blocks.length < 5; i += 1) blocks.push("add");
  for (let i = 0; i < updBlocks && blocks.length < 5; i += 1) blocks.push("upd");
  for (let i = 0; i < cflBlocks && blocks.length < 5; i += 1) blocks.push("cfl");
  while (blocks.length < 5) blocks.push("empty");
  return blocks;
}

function CommitGraphRail({
  kind,
  isFirst,
  isLast,
}: {
  kind: BankCommitEntry["kind"];
  isFirst: boolean;
  isLast: boolean;
}) {
  return (
    <svg className="git-graph-svg" viewBox="0 0 36 56" aria-hidden="true">
      {!isFirst && <line x1="12" y1="0" x2="12" y2="18" className="git-rail-main" />}
      {!isLast && <line x1="12" y1="18" x2="12" y2="56" className="git-rail-main" />}

      {kind === "merge" ? (
        <>
          <path d="M 12 48 C 20 48, 27 42, 27 32 C 27 22, 20 18, 12 18" className="git-rail-branch" />
          <circle cx="27" cy="32" r="3.4" className="git-node-branch" />
          <circle cx="12" cy="18" r="5.2" className="git-node-merge" />
        </>
      ) : kind === "admin_dedup" ? (
        <circle cx="12" cy="18" r="5.2" className="git-node-dedup" />
      ) : kind === "admin_delete" ? (
        <circle cx="12" cy="18" r="5.2" className="git-node-delete" />
      ) : kind === "admin_edit" || kind === "admin_rename" ? (
        <circle cx="12" cy="18" r="5.2" className="git-node-edit" />
      ) : (
        <circle cx="12" cy="18" r="5.2" className="git-node-init" />
      )}
    </svg>
  );
}

export default function BankMergeHistory({
  slug,
  onMergeInto,
  onViewUser,
}: {
  slug: string;
  onMergeInto: () => void;
  onViewUser?: (target: { id: string; name?: string }) => void;
}) {
  const router = useRouter();
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [showAll, setShowAll] = useState(false);

  const openCommit = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    router.push(href);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    const controller = new AbortController();
    void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(slug)}/history`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => (res.ok ? (res.json() as Promise<HistoryResponse>) : null))
      .then((payload) => {
        if (!controller.signal.aborted && payload && Array.isArray(payload.history)) {
          setData(payload);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [slug]);

  if (!data || data.history.length === 0) return null;

  const canCollapse = data.history.length > 4;
  const visible = canCollapse && !showAll
    ? [...data.history.slice(0, 3), data.history[data.history.length - 1]]
    : data.history;
  const hiddenCount = data.history.length - visible.length;
  const totalEdits = data.totalEdits || 0;

  return (
    <section className="git-history-card" aria-label="题库变更与合并历史">
      <div className="git-history-header">
        <div className="git-history-title-group">
          <span className="git-branch-pill">
            <GitBranch aria-hidden="true" />
            <span>main</span>
          </span>
          <span className="git-history-summary">
            <GitCommitHorizontal aria-hidden="true" />
            <strong>{data.totalCommits}</strong> 次提交
            {data.totalMerges > 0 && <> · <strong>{data.totalMerges}</strong> 次合并</>}
            {totalEdits > 0 && <> · <strong>{totalEdits}</strong> 次修订</>}
          </span>
        </div>
        <button type="button" className="git-merge-cta" onClick={onMergeInto}>
          <Plus aria-hidden="true" />
          <span>合并题库</span>
        </button>
      </div>

      <ol className="git-commit-list">
        {visible.map((entry, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === visible.length - 1;
          const isGapBeforeLast = canCollapse && !showAll && idx === 2;
          const changeTotal = (entry.addedCount || 0) + (entry.updatedCount || 0) + (entry.deletedCount || 0) + (entry.conflictCount || 0);
          const blocks = entry.hasStats && changeTotal > 0 ? diffstatBlocks(entry) : null;
          const showCountFlow = (entry.kind === "merge" || entry.kind === "admin_delete" || entry.kind === "admin_dedup")
            && typeof entry.beforeCount === "number"
            && typeof entry.afterCount === "number"
            && entry.beforeCount !== entry.afterCount;
          const hasVisibleStats = entry.hasStats && (changeTotal > 0 || Boolean(entry.duplicateCount) || showCountFlow);
          const displayTitle = cleanCommitSummary(entry, data.course);
          const displayNote = cleanCommitNote(entry.note);
          const timeText = formatCommitTime(entry.at);
          const commitHref = `/banks/${encodeURIComponent(slug)}/commits/${encodeURIComponent(entry.id)}`;

          return (
            <li key={entry.id} className={`git-commit-item ${entry.kind}`}>
              <div className="git-commit-row">
                <div className="git-rail-col">
                  <CommitGraphRail kind={entry.kind} isFirst={isFirst} isLast={isLast} />
                </div>

                <div className="git-commit-body">
                  <div className="git-commit-head">
                    <a
                      href={commitHref}
                      className="git-commit-title git-commit-link"
                      title={displayTitle}
                      onClick={(event) => openCommit(event, commitHref)}
                    >
                      {entry.kind === "merge" ? (
                        <>
                          <span className="git-tag-merge"><GitMerge aria-hidden="true" />Merged</span>
                          <span className="git-commit-file">{displayTitle}</span>
                        </>
                      ) : entry.kind === "admin_edit" ? (
                        <>
                          <span className="git-tag-edit"><Pencil aria-hidden="true" />修订</span>
                          <span className="git-commit-file">{displayTitle}</span>
                        </>
                      ) : entry.kind === "admin_delete" ? (
                        <>
                          <span className="git-tag-delete"><Trash2 aria-hidden="true" />删除</span>
                          <span className="git-commit-file">{displayTitle}</span>
                        </>
                      ) : entry.kind === "admin_dedup" ? (
                        <>
                          <span className="git-tag-dedup"><Sparkles aria-hidden="true" />管理员更新</span>
                          <span className="git-commit-file">{displayTitle}</span>
                        </>
                      ) : entry.kind === "admin_rename" ? (
                        <>
                          <span className="git-tag-rename"><ShieldCheck aria-hidden="true" />更名</span>
                          <span className="git-commit-file">{displayTitle}</span>
                        </>
                      ) : (
                        <>
                          <span className="git-tag-init">初始题库</span>
                          <span className="git-commit-file">{displayTitle}</span>
                        </>
                      )}
                    </a>
                    <span className="git-commit-right">
                      {isFirst && <span className="git-head-badge">HEAD</span>}
                      <a
                        href={commitHref}
                        className="git-sha git-sha-link"
                        title="查看 Diff"
                        onClick={(event) => openCommit(event, commitHref)}
                      >
                        {entry.shortHash}
                      </a>
                    </span>
                  </div>

                  {displayNote && <p className="git-commit-note">{displayNote}</p>}

                  <div className="git-commit-meta">
                    {entry.by?.id && onViewUser ? (
                      <button type="button" className="git-author git-author-btn" onClick={() => onViewUser(entry.by)}>
                        <UserAvatar user={entry.by} size={18} />
                        <span><UserDisplayName userId={entry.by.id} name={entry.by.name} /></span>
                        <UserLevelBadge userId={entry.by.id} size="xs" />
                      </button>
                    ) : (
                      <span className="git-author">
                        <UserAvatar user={entry.by?.name ? entry.by : { name: "历史导入" }} size={18} />
                        <span><UserDisplayName userId={entry.by?.id} name={entry.by?.name || "历史导入"} /></span>
                      </span>
                    )}
                    {timeText && <time>{timeText}</time>}
                    <span className="git-meta-right">
                      {hasVisibleStats && (
                        <span className="git-diffstat">
                          {Boolean(entry.addedCount) && <b className="s-add">+{entry.addedCount}</b>}
                          {Boolean(entry.updatedCount) && <b className="s-upd">~{entry.updatedCount}</b>}
                          {Boolean(entry.deletedCount) && <b className="s-del">-{entry.deletedCount}</b>}
                          {Boolean(entry.conflictCount) && <b className="s-cfl">!{entry.conflictCount}</b>}
                          {Boolean(entry.duplicateCount) && entry.kind !== "admin_dedup" && <b className="s-dup">={entry.duplicateCount}</b>}
                          {showCountFlow && (
                            <span className="git-count-flow">{entry.beforeCount}→{entry.afterCount}</span>
                          )}
                          {blocks && entry.kind !== "admin_rename" && (
                            <span className="git-squares" aria-hidden="true">
                              {blocks.map((tone, i) => <i key={i} className={`sq-${tone}`} />)}
                            </span>
                          )}
                        </span>
                      )}
                      <a
                        href={commitHref}
                        className="git-detail-toggle git-diff-link"
                        onClick={(event) => openCommit(event, commitHref)}
                      >
                        <span>Diff</span>
                        <ArrowUpRight aria-hidden="true" />
                      </a>
                    </span>
                  </div>
                </div>
              </div>

              {isGapBeforeLast && (
                <div className="git-collapse-row">
                  <div className="git-collapse-rail" aria-hidden="true"><i /></div>
                  <button type="button" className="git-expand-btn" onClick={() => setShowAll(true)}>
                    <ChevronDown aria-hidden="true" />
                    <span>展开其余 {hiddenCount} 条</span>
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {canCollapse && showAll && (
        <div className="git-history-footer">
          <button type="button" className="git-expand-btn" onClick={() => setShowAll(false)}>
            <ChevronUp aria-hidden="true" />
            <span>收起</span>
          </button>
        </div>
      )}
    </section>
  );
}
