"use client";

import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, ArrowLeft, ArrowRight, ChevronLeft, ChevronRight,
  GitCommitHorizontal, GitMerge, Pencil, Search, Share2, ShieldCheck,
  Sparkles, Trash2,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { useApp } from "./app-shell";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import UserLevelBadge from "./user-level-badge";
import MergeDiffViewer, { type MergeDiffPayload } from "./merge-diff-viewer";
import { cleanCommitNote, cleanCommitSummary, type AdminFieldDiff, type BankCommitEntry } from "./bank-merge-history";
import type { Question } from "./practice-dialog";

type NeighborCommit = {
  id: string;
  shortHash: string;
  kind: string;
  summary: string;
};

type DedupRemovedItem = {
  removedIndex: number;
  removedId: string;
  removedQuestion: string;
  keptIndex: number;
  keptId: string;
  keptQuestion: string;
  method?: string;
  lcsScore?: number;
  reason?: string;
};

type DedupConflictItem = {
  indexA: number;
  indexB: number;
  idA: string;
  idB: string;
  questionA: string;
  questionB: string;
  reason?: string;
};

type CommitDiffPayload = {
  kind?: string;
  sourceFile?: string;
  beforeCount?: number;
  afterCount?: number;
  addedCount?: number;
  updatedCount?: number;
  duplicateCount?: number;
  conflictCount?: number;
  mergeDiff?: MergeDiffPayload;
  changes?: AdminFieldDiff[];
  removed?: DedupRemovedItem[];
  conflicts?: DedupConflictItem[];
  lcsCandidateCount?: number;
  dsCheckedCount?: number;
  exactRemovedCount?: number;
  aiRemovedCount?: number;
  beforeQuestion?: Question;
  afterQuestion?: Question;
  questionIndex?: number;
  questionPreview?: string;
  oldCourse?: string;
  newCourse?: string;
};

type CommitResponse = {
  slug: string;
  course: string;
  currentQuestionCount: number;
  isHead: boolean;
  commit: BankCommitEntry;
  prevCommit: NeighborCommit | null;
  nextCommit: NeighborCommit | null;
  diff: CommitDiffPayload | null;
};

const QUESTION_TYPE_LABELS: Record<string, string> = {
  single_choice: "单选题",
  multiple_choice: "多选题",
  true_false: "判断题",
  fill_blank: "填空题",
  short_answer: "简答题",
};

const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function formatTime(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : dateFormatter.format(date);
}

function QuestionSnapshotCard({
  tone,
  badge,
  question,
}: {
  tone: "del" | "ins";
  badge: string;
  question: Question;
}) {
  const optEntries = Object.entries(question.options || {}).sort(([a], [b]) => a.localeCompare(b));
  const answerSet = new Set((question.answers || []).map((a) => a.trim().toUpperCase()));
  return (
    <div className={`cdiff-q-snapshot ${tone}`}>
      <div className="cdiff-q-snapshot-head">
        <span className={`cdiff-q-pill ${tone}`}>{badge}</span>
        <span className="diff-type">{QUESTION_TYPE_LABELS[question.type] || question.type}</span>
        {question.section && <span className="diff-section">{question.section}</span>}
        <code className="cdiff-qid">{question.id}</code>
      </div>
      <p className="cdiff-q-stem">{question.question}</p>
      {optEntries.length > 0 && (
        <ul className="cdiff-q-options">
          {optEntries.map(([k, v]) => (
            <li key={k} className={answerSet.has(k.trim().toUpperCase()) ? "correct" : undefined}>
              <b>{k}</b>
              <span>{v}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="cdiff-q-footer">
        <span>正确答案：<strong>{question.answers?.length ? question.answers.join("、") : "待核对"}</strong></span>
        {question.explanation?.trim() && <p>解析：{question.explanation}</p>}
      </div>
    </div>
  );
}

export default function CommitDiffPage({ slug, commitId }: { slug: string; commitId: string }) {
  const router = useRouter();
  const { user, goBack, openUserProfile, openAdmin, showToast } = useApp();

  const openHref = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    router.push(href);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const [data, setData] = useState<CommitResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setLoading(true);
        setError("");
        setSearch("");
      }
    });
    void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(slug)}/commits/${encodeURIComponent(commitId)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        const body = await res.json().catch(() => ({})) as CommitResponse & { error?: string };
        if (!res.ok) throw new Error(body.error || "加载提交记录失败");
        return body;
      })
      .then((payload) => {
        if (!controller.signal.aborted) {
          setData(payload);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "加载提交记录失败");
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [slug, commitId]);

  const dedupItems = useMemo(() => {
    const rawRemoved = data?.diff?.removed;
    if (Array.isArray(rawRemoved) && rawRemoved.length > 0) {
      return rawRemoved.map((item, idx) => ({
        key: `${item.removedId || idx}`,
        label: `重复题 #${item.removedIndex}（LCS ${Math.round((item.lcsScore ?? 1) * 100)}%）· ${item.reason || "判定为重复题"}`,
        before: item.removedQuestion,
        after: `保留原题 #${item.keptIndex}：${item.keptQuestion}`,
      }));
    }
    const rawChanges = data?.diff?.changes;
    if (Array.isArray(rawChanges) && rawChanges.length > 0) {
      return rawChanges.map((item, idx) => ({
        key: `${item.field}-${idx}`,
        label: item.label,
        before: item.before,
        after: item.after,
      }));
    }
    return [];
  }, [data]);

  const filteredDedupItems = useMemo(() => {
    const kw = search.trim().toLowerCase();
    if (!kw) return dedupItems;
    return dedupItems.filter((item) => `${item.label} ${item.before} ${item.after}`.toLowerCase().includes(kw));
  }, [dedupItems, search]);

  const copyUrl = () => {
    const url = window.location.href;
    void navigator.clipboard?.writeText(url)
      .then(() => showToast("已复制本次 Diff 链接"))
      .catch(() => showToast(url));
  };

  if (loading) {
    return (
      <div className="cdiff-page">
        <div className="cdiff-container">
          <div className="cdiff-state-card" role="status">
            <GitCommitHorizontal aria-hidden="true" />
            <h1>正在加载变更 Diff…</h1>
            <p>正在读取本次提交的详细记录</p>
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="cdiff-page">
        <div className="cdiff-container">
          <div className="cdiff-state-card">
            <AlertTriangle aria-hidden="true" />
            <h1>{error || "未找到该提交记录"}</h1>
            <p>该提交可能已随题库删除，或链接参数有误。</p>
            <button type="button" className="auth-gate-primary" onClick={() => goBack(`/banks/${encodeURIComponent(slug)}`)}>
              <ArrowLeft aria-hidden="true" />
              <span>返回题库详情</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { commit, diff, prevCommit, nextCommit, isHead } = data;
  const commitTitle = cleanCommitSummary(commit, data.course);
  const commitNote = cleanCommitNote(commit.note);

  return (
    <div className="cdiff-page">
      <div className="cdiff-container">
        <div className="profile-topbar">
          <button type="button" className="profile-back-btn" onClick={() => goBack(`/banks/${encodeURIComponent(data.slug)}`)}>
            <ArrowLeft aria-hidden="true" />
            <span>返回《{data.course}》</span>
          </button>
          <div className="profile-top-actions">
            {user?.isAdmin && (
              <button type="button" className="profile-ghost-btn" onClick={() => openAdmin(data.slug)}>
                <Pencil aria-hidden="true" />
                <span>后台管理</span>
              </button>
            )}
            <button type="button" className="profile-ghost-btn" onClick={copyUrl}>
              <Share2 aria-hidden="true" />
              <span>复制 Diff 链接</span>
            </button>
          </div>
        </div>

        <section className="cdiff-header-card">
          <div className="cdiff-header-top">
            <div className="cdiff-kind-line">
              {commit.kind === "merge" ? (
                <span className="git-tag-merge"><GitMerge aria-hidden="true" />Merged</span>
              ) : commit.kind === "admin_dedup" ? (
                <span className="git-tag-dedup"><Sparkles aria-hidden="true" />管理员更新</span>
              ) : commit.kind === "admin_edit" ? (
                <span className="git-tag-edit"><Pencil aria-hidden="true" />管理员修订</span>
              ) : commit.kind === "admin_delete" ? (
                <span className="git-tag-delete"><Trash2 aria-hidden="true" />管理员删除</span>
              ) : commit.kind === "admin_rename" ? (
                <span className="git-tag-rename"><ShieldCheck aria-hidden="true" />重命名</span>
              ) : (
                <span className="git-tag-init">初始题库</span>
              )}
              {isHead && <span className="git-head-badge">HEAD</span>}
              <code className="git-sha">{commit.shortHash}</code>
            </div>
            <div className="cdiff-nav-links">
              {prevCommit ? (
                <a
                  href={`/banks/${encodeURIComponent(data.slug)}/commits/${encodeURIComponent(prevCommit.id)}`}
                  className="cdiff-nav-btn"
                  title={prevCommit.summary}
                  onClick={(event) => openHref(event, `/banks/${encodeURIComponent(data.slug)}/commits/${encodeURIComponent(prevCommit.id)}`)}
                >
                  <ChevronLeft aria-hidden="true" />
                  <span>上一条</span>
                </a>
              ) : (
                <span className="cdiff-nav-btn disabled"><ChevronLeft aria-hidden="true" /><span>上一条</span></span>
              )}
              {nextCommit ? (
                <a
                  href={`/banks/${encodeURIComponent(data.slug)}/commits/${encodeURIComponent(nextCommit.id)}`}
                  className="cdiff-nav-btn"
                  title={nextCommit.summary}
                  onClick={(event) => openHref(event, `/banks/${encodeURIComponent(data.slug)}/commits/${encodeURIComponent(nextCommit.id)}`)}
                >
                  <span>下一条</span>
                  <ChevronRight aria-hidden="true" />
                </a>
              ) : (
                <span className="cdiff-nav-btn disabled"><span>下一条</span><ChevronRight aria-hidden="true" /></span>
              )}
            </div>
          </div>

          <h1>{commitTitle}</h1>
          {commitNote && <p className="cdiff-note">{commitNote}</p>}

          <div className="cdiff-meta-bar">
            {commit.by?.id ? (
              <button type="button" className="git-author git-author-btn" onClick={() => openUserProfile(commit.by)}>
                <UserAvatar user={commit.by} size={20} />
                <span><UserDisplayName userId={commit.by.id} name={commit.by.name} /></span>
                <UserLevelBadge userId={commit.by.id} size="xs" />
              </button>
            ) : (
              <span className="git-author">
                <UserAvatar user={{ name: commit.by?.name || "历史导入" }} size={20} />
                <span><UserDisplayName userId={commit.by?.id} name={commit.by?.name || "历史导入"} /></span>
              </span>
            )}
            {commit.at && <time>{formatTime(commit.at)}</time>}
            <span className="cdiff-meta-sep">·</span>
            <span>题库：《{data.course}》（当前共 {data.currentQuestionCount} 题）</span>
          </div>

          {commit.hasStats && (
            <div className="cdiff-stat-pills">
              {typeof commit.beforeCount === "number" && typeof commit.afterCount === "number" && (
                <span className="cdiff-pill flow">
                  题量变化：<strong>{commit.beforeCount}</strong>
                  <ArrowRight aria-hidden="true" />
                  <strong>{commit.afterCount}</strong>
                </span>
              )}
              {Boolean(commit.addedCount) && <span className="cdiff-pill add">+{commit.addedCount} 新增</span>}
              {Boolean(commit.updatedCount) && <span className="cdiff-pill upd">~{commit.updatedCount} 更新</span>}
              {Boolean(commit.deletedCount) && <span className="cdiff-pill del">-{commit.deletedCount} 移除</span>}
              {Boolean(commit.duplicateCount) && <span className="cdiff-pill dup">={commit.duplicateCount} 重复</span>}
              {Boolean(commit.conflictCount) && <span className="cdiff-pill cfl">!{commit.conflictCount} 冲突</span>}
              {typeof diff?.lcsCandidateCount === "number" && (
                <span className="cdiff-pill ai">
                  初筛 {diff.lcsCandidateCount} 组 · 核验 {diff.dsCheckedCount ?? diff.lcsCandidateCount} 组
                </span>
              )}
            </div>
          )}
        </section>

        <section className="cdiff-body-card" aria-label="逐项 Diff 明细">
          {commit.kind === "merge" && diff?.mergeDiff ? (
            <MergeDiffViewer
              variant="merged"
              report={{
                course: data.course,
                slug: data.slug,
                sourceFile: commit.sourceFile,
                beforeCount: commit.beforeCount || 0,
                questionCount: commit.afterCount || data.currentQuestionCount,
                addedCount: commit.addedCount || 0,
                updatedCount: commit.updatedCount || 0,
                duplicateCount: commit.duplicateCount || 0,
                conflictCount: commit.conflictCount || 0,
                diff: diff.mergeDiff,
              }}
            />
          ) : commit.kind === "admin_dedup" ? (
            <div className="cdiff-section">
              <div className="cdiff-section-head">
                <div>
                  <h2>查重记录</h2>
                  <p>
                    {dedupItems.length > 0
                      ? `移除 ${commit.deletedCount ?? dedupItems.length} 道重复题`
                      : "未发现重复题"}
                  </p>
                </div>
                {dedupItems.length > 5 && (
                  <label className="cdiff-search">
                    <Search aria-hidden="true" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="筛选题干…"
                    />
                  </label>
                )}
              </div>

              {filteredDedupItems.length > 0 ? (
                <ol className="cdiff-hunk-list">
                  {filteredDedupItems.map((item, idx) => (
                    <li key={item.key} className="cdiff-hunk-card">
                      <div className="cdiff-hunk-title">
                        <span className="cdiff-hunk-no">#{idx + 1}</span>
                        <strong>{item.label}</strong>
                      </div>
                      <div className="cdiff-hunk-lines">
                        <div className="cdiff-line del">
                          <i>-</i>
                          <span>{item.before}</span>
                        </div>
                        <div className="cdiff-line ins">
                          <i>+</i>
                          <span>{item.after}</span>
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : dedupItems.length > 0 ? (
                <div className="cdiff-empty-note">没有匹配“{search}”的查重记录</div>
              ) : null}

              {Array.isArray(diff?.conflicts) && diff.conflicts.length > 0 && (
                <div className="cdiff-conflicts-block">
                  <h3>保留待核对的答案冲突题（{diff.conflicts.length} 组）</h3>
                  <ol className="cdiff-hunk-list">
                    {diff.conflicts.map((c, idx) => (
                      <li key={`${c.idA}-${c.idB}-${idx}`} className="cdiff-hunk-card">
                        <div className="cdiff-hunk-title">
                          <strong>题 #{c.indexA} 与 题 #{c.indexB} · {c.reason || "答案存在冲突"}</strong>
                        </div>
                        <div className="cdiff-hunk-lines">
                          <div className="cdiff-line cfl"><i>A</i><span>{c.questionA}</span></div>
                          <div className="cdiff-line cfl"><i>B</i><span>{c.questionB}</span></div>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          ) : commit.kind === "admin_edit" ? (
            <div className="cdiff-section">
              <div className="cdiff-section-head">
                <div>
                  <h2>修改对比</h2>
                </div>
              </div>
              {Array.isArray(diff?.changes) && diff.changes.length > 0 && (
                <ol className="cdiff-hunk-list">
                  {diff.changes.map((change, idx) => (
                    <li key={`${change.field}-${idx}`} className="cdiff-hunk-card">
                      <div className="cdiff-hunk-title"><strong>{change.label}</strong></div>
                      <div className="cdiff-hunk-lines">
                        <div className="cdiff-line del"><i>-</i><span>{change.before}</span></div>
                        <div className="cdiff-line ins"><i>+</i><span>{change.after}</span></div>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              {(diff?.beforeQuestion || diff?.afterQuestion) && (
                <div className="cdiff-snapshot-grid">
                  {diff.beforeQuestion && <QuestionSnapshotCard tone="del" badge="修改前" question={diff.beforeQuestion} />}
                  {diff.afterQuestion && <QuestionSnapshotCard tone="ins" badge="修改后" question={diff.afterQuestion} />}
                </div>
              )}
            </div>
          ) : commit.kind === "admin_delete" ? (
            <div className="cdiff-section">
              <div className="cdiff-section-head">
                <div>
                  <h2>已删题目</h2>
                </div>
              </div>
              {diff?.beforeQuestion ? (
                <QuestionSnapshotCard tone="del" badge="已移除" question={diff.beforeQuestion} />
              ) : (
                <div className="cdiff-hunk-card">
                  <div className="cdiff-hunk-lines">
                    <div className="cdiff-line del"><i>-</i><span>{diff?.questionPreview || commit.summary}</span></div>
                  </div>
                </div>
              )}
            </div>
          ) : commit.kind === "admin_rename" ? (
            <div className="cdiff-section">
              <div className="cdiff-section-head">
                <div>
                  <h2>题库更名</h2>
                </div>
              </div>
              <div className="cdiff-hunk-card">
                <div className="cdiff-hunk-title"><strong>题库名称</strong></div>
                <div className="cdiff-hunk-lines">
                  <div className="cdiff-line del"><i>-</i><span>{diff?.oldCourse || "原名称"}</span></div>
                  <div className="cdiff-line ins"><i>+</i><span>{diff?.newCourse || data.course}</span></div>
                </div>
              </div>
            </div>
          ) : (
            <div className="cdiff-section">
              <div className="cdiff-legacy-box">
                <GitCommitHorizontal aria-hidden="true" />
                <div>
                  <strong>{commit.kind === "init" ? "初始导入" : "历史合并"}</strong>
                  <p>
                    {commit.kind === "init"
                      ? `来源文件：${commit.sourceFile || data.course}`
                      : "早期合并记录，未保存逐题明细。"}
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
