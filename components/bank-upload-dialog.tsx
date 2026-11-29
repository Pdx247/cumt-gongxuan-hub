"use client";

import { authenticatedFetch } from "../lib/authenticated-fetch";

import { useEffect, useMemo, useRef, useState } from "react";
import { Autocomplete, Dialog, DialogContent, DialogTitle, TextField } from "@mui/material";
import { AlertTriangle, Download, FileJson, FileText, FolderPlus, GitMerge, Upload, X } from "lucide-react";
import ProcessingPromptButton from "./processing-prompt-button";
import MergeDiffViewer, { type MergeDiffPayload, type MergeReport } from "./merge-diff-viewer";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import { QUESTION_BANK_EXAMPLE } from "../lib/question-bank-format";
import { findSimilarBanks } from "../lib/bank-name-similarity";

type Job = {
  id?: string;
  filename: string;
  progress: number;
  status: string;
  message: string;
  mode?: UploadMode;
  course?: string;
  slug?: string;
  beforeCount?: number;
  questionCount?: number;
  addedCount?: number;
  updatedCount?: number;
  duplicateCount?: number;
  conflictCount?: number;
  commitId?: string;
  diff?: MergeDiffPayload;
  error?: string;
};
type UploadMode = "new" | "merge";
type TargetBank = { slug: string; course: string; questionCount: number; sourceFile: string; generatedAt: string };
type ImportResult = {
  course: string;
  slug?: string;
  beforeCount?: number;
  questionCount: number;
  addedCount: number;
  duplicateCount: number;
  intraDuplicateCount?: number;
  conflictCount: number;
  updatedCount?: number;
  commitId?: string;
  diff?: MergeDiffPayload;
  error?: string;
  details?: string[];
};
type PreviewState = {
  key: string;
  status: "ready" | "error";
  report?: MergeReport;
  error?: string;
  details?: string[];
};
const MAX_JSON_SIZE = 5 * 1024 * 1024;
const templateHref = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(QUESTION_BANK_EXAMPLE, null, 2))}`;
const uploadModes = [
  { value: "new", title: "新建题库", description: "作为独立题库发布", icon: FolderPlus },
  { value: "merge", title: "合并到已有题库", description: "把新题追加到所选题库", icon: GitMerge },
] as const;
const updateTimeFormat = new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "medium", hour12: false });

function bankLabel(bank: TargetBank) {
  return `${bank.course}（${bank.questionCount} 道题）`;
}

export default function BankUploadDialog({ open, user, courses, initialCourseName = "", initialTargetSlug = "", onLogin, onClose, onComplete, onRefresh }: {
  open: boolean;
  user: { id: string; name: string; avatarUrl?: string | null } | null;
  courses: readonly TargetBank[];
  initialCourseName?: string;
  initialTargetSlug?: string;
  onLogin: () => void;
  onClose: () => void;
  onComplete: (message: string) => void;
  onRefresh?: () => void;
}) {
  const [fileType, setFileType] = useState<"json" | "document">("json");
  const [mode, setMode] = useState<UploadMode>(() => (initialTargetSlug ? "merge" : "new"));
  const [targetSlug, setTargetSlug] = useState(() => initialTargetSlug);
  const [file, setFile] = useState<File | null>(null);
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [courseName, setCourseName] = useState(() => initialCourseName.trim().slice(0, 80));
  const [questionCount, setQuestionCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [details, setDetails] = useState<string[]>([]);
  const [job, setJob] = useState<Job | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [mergedReport, setMergedReport] = useState<MergeReport | null>(null);
  const [dupConfirmOpen, setDupConfirmOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selection = useRef(0);
  const alive = useRef(true);
  const isMerge = mode === "merge";
  const isJson = fileType === "json";
  const effectiveNewCourseName = !isMerge
    ? (courseName.trim() || (!isJson && documentFile ? documentFile.name.replace(/\.(docx|pdf)$/i, "").replace(/课后习题整理$/, "").trim() : ""))
    : "";
  const similarBanks = useMemo(
    () => (isMerge ? [] : findSimilarBanks(effectiveNewCourseName, courses)),
    [isMerge, effectiveNewCourseName, courses],
  );
  const hasExactDuplicate = similarBanks.some((item) => item.exact);
  const target = courses.find((course) => course.slug === targetSlug) || null;
  const destinationReady = !isMerge || Boolean(target);
  const pendingJob = Boolean(job?.id && !["completed", "failed"].includes(job.status));
  const previewKey = open && user && isMerge && isJson && file && targetSlug && !mergedReport
    ? `${targetSlug}:${file.name}:${file.size}:${file.lastModified}`
    : "";
  const activePreview = previewKey && preview?.key === previewKey ? preview : null;
  const previewLoading = Boolean(previewKey && !activePreview);
  const locked = busy || pendingJob;
  const canClose = !busy || pendingJob;
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (timer.current) clearTimeout(timer.current); }; }, []);

  useEffect(() => {
    if (!previewKey || !file || !targetSlug) return;
    const controller = new AbortController();
    const body = new FormData();
    body.append("file", file);
    body.append("targetSlug", targetSlug);
    void authenticatedFetch("/api/ai/banks/merge-preview", { method: "POST", body, signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => ({})) as ImportResult & { sourceFile?: string };
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setPreview({
            key: previewKey,
            status: "error",
            error: data.error || "预检失败，请检查 JSON 文件格式",
            details: Array.isArray(data.details) ? data.details : [],
          });
          return;
        }
        setPreview({
          key: previewKey,
          status: "ready",
          report: {
            course: data.course,
            slug: data.slug || targetSlug,
            sourceFile: data.sourceFile || file.name,
            beforeCount: data.beforeCount ?? target?.questionCount ?? 0,
            questionCount: data.questionCount,
            addedCount: data.addedCount,
            updatedCount: data.updatedCount || 0,
            duplicateCount: data.duplicateCount,
            intraDuplicateCount: data.intraDuplicateCount || 0,
            conflictCount: data.conflictCount,
            diff: data.diff,
          },
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPreview({ key: previewKey, status: "error", error: "合并预检请求失败，仍可直接尝试提交或稍后重试" });
        }
      });
    return () => controller.abort();
  }, [previewKey, file, targetSlug, target?.questionCount]);

  const clearErrors = () => { setError(""); setDetails([]); };
  const switchToMergeTarget = (slug: string) => {
    setDupConfirmOpen(false);
    setMode("merge");
    setTargetSlug(slug);
    clearErrors();
  };
  const finish = (message: string) => {
    setMode("new");
    setTargetSlug("");
    onComplete(message);
  };
  const uploadBody = (candidate: File, name: string) => {
    const body = new FormData();
    body.append("file", candidate);
    body.append("mode", mode);
    if (isMerge) body.append("targetSlug", targetSlug);
    else body.append("courseName", name);
    return body;
  };

  const selectJson = async (candidate?: File) => {
    if (!candidate) return;
    const selected = ++selection.current;
    setFile(null); setQuestionCount(0); clearErrors();
    if (!/\.json$/i.test(candidate.name)) return setError("请选择 .json 文件");
    if (candidate.size > MAX_JSON_SIZE) return setError("JSON 文件不能超过 5MB");
    setBusy(true);
    try {
      const raw = (await candidate.text()).replace(/^\uFEFF/, "");
      const parsed: unknown = JSON.parse(raw);
      const bank = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as { course?: unknown; questions?: unknown } : null;
      const questions = Array.isArray(parsed) ? parsed : bank?.questions;
      if (!Array.isArray(questions) || !questions.length) throw new Error("文件需要包含非空 questions 数组，或直接使用题目数组");
      if (questions.length > 10000) throw new Error("单个文件最多支持 10,000 道题，请拆分后上传");
      if (!alive.current || selected !== selection.current) return;
      setFile(candidate); setQuestionCount(questions.length);
      const inferredName = typeof bank?.course === "string" && bank.course.trim() ? bank.course.trim().slice(0, 80) : candidate.name.replace(/\.json$/i, "").slice(0, 80);
      setCourseName((current) => current.trim() ? current : inferredName);
    } catch (reason) {
      if (alive.current && selected === selection.current) setError(reason instanceof SyntaxError ? "JSON 格式不正确，请检查逗号、引号及括号，或重新使用处理提示词整理" : reason instanceof Error ? reason.message : "文件读取失败");
    } finally { if (alive.current && selected === selection.current) setBusy(false); }
  };

  const importJson = async () => {
    if (!user) return onLogin();
    if (locked || !file || !destinationReady || (!isMerge && !courseName.trim())) return;
    setBusy(true); clearErrors();
    try {
      const body = uploadBody(file, courseName.trim());
      const response = await authenticatedFetch("/api/ai/banks/import-json", { method: "POST", body });
      const result = await response.json() as ImportResult;
      if (!response.ok) {
        if (response.status === 401) onLogin();
        setDetails(Array.isArray(result.details) ? result.details : []);
        throw new Error(result.error || "导入失败，请重试");
      }
      const uploadedName = file.name;
      setFile(null); setQuestionCount(0); setCourseName(""); setPreview(null);
      if (isMerge) {
        onRefresh?.();
        setMergedReport({
          course: result.course,
          slug: result.slug || targetSlug,
          sourceFile: uploadedName,
          beforeCount: result.beforeCount ?? target?.questionCount ?? 0,
          questionCount: result.questionCount,
          addedCount: result.addedCount,
          updatedCount: result.updatedCount || 0,
          duplicateCount: result.duplicateCount,
          intraDuplicateCount: result.intraDuplicateCount || 0,
          conflictCount: result.conflictCount,
          commitId: result.commitId,
          diff: result.diff,
        });
      } else {
        finish(`《${result.course}》已上线，共 ${result.questionCount} 道题${result.duplicateCount ? `，已去重 ${result.duplicateCount} 道` : ""}`);
      }
    } catch (reason) { if (alive.current) setError(reason instanceof Error ? reason.message : "导入失败，请重试"); }
    finally { if (alive.current) setBusy(false); }
  };

  const poll = (id: string) => {
    let failures = 0;
    const check = async () => {
      if (!alive.current) return;
      try {
        const response = await authenticatedFetch(`/api/ai/jobs/${id}`);
        if (response.status === 404 && alive.current) {
          setJob(null);
          setBusy(false);
          setError("处理任务已失效，请重新提交文档");
          return;
        }
        const data = await response.json() as Job;
        if (!response.ok) throw new Error(data.error || "处理任务读取失败");
        if (!alive.current) return;
        failures = 0; setError("");
        setJob(data);
        if (data.status === "completed") {
          setBusy(false);
          setDocumentFile(null);
          setJob(null);
          if (data.mode === "merge" && typeof data.questionCount === "number") {
            onRefresh?.();
            setMergedReport({
              course: data.course || target?.course || "",
              slug: data.slug || targetSlug,
              sourceFile: data.filename,
              beforeCount: data.beforeCount ?? target?.questionCount ?? 0,
              questionCount: data.questionCount,
              addedCount: data.addedCount || 0,
              updatedCount: data.updatedCount || 0,
              duplicateCount: data.duplicateCount || 0,
              conflictCount: data.conflictCount || 0,
              commitId: data.commitId,
              diff: data.diff,
            });
            return;
          }
          finish(data.message);
          return;
        }
        if (data.status === "failed") { setBusy(false); setError(data.message); return; }
        timer.current = setTimeout(check, 2200);
      } catch (reason) {
        if (!alive.current) return;
        failures += 1;
        if (failures <= 6) {
          setError("连接暂时中断，正在重新查询处理进度…");
          timer.current = setTimeout(check, Math.min(1500 * failures, 6000));
        } else {
          setBusy(false);
          setError(`${reason instanceof Error ? reason.message : "题库处理进度读取失败"}。可点击“继续查询”获取最新进度。`);
        }
      }
    };
    void check();
  };

  const selectDocument = (candidate?: File) => {
    if (!candidate) return;
    clearErrors();
    setJob(null);
    setDocumentFile(null);
    if (!/\.(docx|pdf)$/i.test(candidate.name)) return setError("请选择 DOCX 或 PDF 文件");
    if (candidate.size > 25 * 1024 * 1024) return setError("文档不能超过 25MB");
    setDocumentFile(candidate);
  };

  const uploadDocument = async () => {
    if (!user) return onLogin();
    if (locked || !documentFile || !destinationReady) return;
    clearErrors();
    setBusy(true);
    setJob({ filename: documentFile.name, progress: 3, status: "uploading", message: "正在上传" });
    const inferredDocCourse = documentFile.name.replace(/\.(docx|pdf)$/i, "").replace(/课后习题整理$/, "");
    const body = uploadBody(documentFile, courseName.trim() || inferredDocCourse);
    try {
      const response = await authenticatedFetch("/api/ai/process", { method: "POST", body });
      const data = await response.json() as Job;
      if (!response.ok || !data.id) {
        if (response.status === 401) onLogin();
        throw new Error(data.error || "上传失败");
      }
      setJob(data); poll(data.id);
    } catch (reason) {
      setJob(null);
      setBusy(false);
      setError(reason instanceof Error ? reason.message : "上传失败");
    }
  };

  const fileReady = isJson ? Boolean(file && (isMerge || courseName.trim())) : Boolean(documentFile);
  const previewBlocked = Boolean(isMerge && isJson && activePreview?.status === "error" && activePreview.details?.length);
  const previewReport = activePreview?.status === "ready" ? activePreview.report : null;
  const mergeActionLabel = previewReport
    ? previewReport.addedCount > 0
      ? `确认合并（+${previewReport.addedCount} 题${previewReport.updatedCount ? ` / 补全 ${previewReport.updatedCount}` : ""}）`
      : previewReport.updatedCount > 0
        ? `确认合并（补全 ${previewReport.updatedCount} 题）`
        : "确认合并到所选题库"
    : "确认合并到所选题库";
  const actionLabel = isMerge ? mergeActionLabel : "确认新建公开题库";
  const submitLabel = locked ? "正在处理…" : user ? actionLabel : "登录后上传题库";
  const handleSubmitClick = () => {
    if (!user) return onLogin();
    if (!isMerge && similarBanks.length > 0) {
      setDupConfirmOpen(true);
      return;
    }
    void (isJson ? importJson() : uploadDocument());
  };

  const confirmCreateDespiteDuplicate = () => {
    setDupConfirmOpen(false);
    void (isJson ? importJson() : uploadDocument());
  };

  const similarWarningBanner = !isMerge && similarBanks.length > 0 ? (
    <div className={`upload-dup-alert ${hasExactDuplicate ? "exact" : ""}`} role="alert">
      <div className="upload-dup-head">
        <AlertTriangle aria-hidden="true" />
        <strong>{hasExactDuplicate ? "已存在同名题库，建议直接合并" : "发现名称高度相似的已有题库"}</strong>
      </div>
      <ul className="upload-dup-list">
        {similarBanks.map(({ bank, exact }) => (
          <li key={bank.slug}>
            <div className="upload-dup-bank">
              <span className="upload-dup-name" title={bank.course}>{bank.course}</span>
              <small>{bank.questionCount} 题 · {exact ? "同名" : "高度相似"}</small>
            </div>
            <button type="button" className="upload-dup-merge-btn" disabled={locked} onClick={() => switchToMergeTarget(bank.slug)}>
              <GitMerge aria-hidden="true" />
              <span>改为合并</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  ) : null;

  const submit = <button className="json-import-submit" disabled={locked || previewLoading || previewBlocked || Boolean(user && (!destinationReady || !fileReady))} onClick={handleSubmitClick}>
    {isMerge ? <GitMerge aria-hidden="true" /> : <Upload aria-hidden="true" />}{submitLabel}
  </button>;

  return <Dialog open={open} onClose={() => { if (canClose) onClose(); }} fullWidth maxWidth="md" slotProps={{ paper: { className: "soft-dialog bank-upload-dialog" } }}>
    <DialogTitle><div className="dialog-heading"><span className="dialog-icon">{mergedReport ? <GitMerge /> : <Upload />}</span><div><strong>{mergedReport ? "合并完成" : "上传题库"}</strong><small>{mergedReport ? `《${mergedReport.course}》已更新至 ${mergedReport.questionCount} 道题` : "整理课程题目，分享给一起备考的同学"}</small></div><button aria-label="关闭题库上传" disabled={!canClose} onClick={onClose}><X /></button></div></DialogTitle>
    <DialogContent>
      {mergedReport ? <>
        <MergeDiffViewer
          key={`merged:${mergedReport.slug}:${mergedReport.questionCount}`}
          variant="merged"
          report={mergedReport}
          onOpenCommitPage={() => { setMergedReport(null); onClose(); }}
        />
        <div className="merge-result-actions">
          <button type="button" onClick={() => { setMergedReport(null); clearErrors(); }}>继续合并其他文件</button>
          <button type="button" className="primary" onClick={() => {
            const report = mergedReport;
            setMergedReport(null);
            const updatedPart = report.updatedCount ? `、补全 ${report.updatedCount} 道` : "";
            finish(`《${report.course}》合并完成，新增 ${report.addedCount} 道${updatedPart}`);
          }}>完成</button>
        </div>
      </> : <>
      {user && <p className="upload-attribution"><span>本次将标记{isMerge ? "贡献者" : "上传者"}：</span><span className="inline-user-chip"><UserAvatar user={user} size={18} /><strong><UserDisplayName userId={user.id} name={user.name} /></strong></span></p>}
      <fieldset className="upload-destination" disabled={locked}>
        <legend>上传目标</legend>
        <div className="upload-destination-options">
          {uploadModes.map(({ value, title, description, icon: Icon }) => <label key={value}>
            <Icon aria-hidden="true" />
            <span><strong>{title}</strong><small>{description}</small></span>
            <input type="radio" name="upload-destination" value={value} checked={mode === value} onChange={() => { setMode(value); clearErrors(); }} />
          </label>)}
        </div>
      </fieldset>
      {isMerge && <Autocomplete
        className="upload-target-picker"
        options={courses}
        value={target}
        disabled={locked}
        clearOnBlur={false}
        getOptionKey={(option) => option.slug}
        getOptionLabel={bankLabel}
        isOptionEqualToValue={(option, value) => option.slug === value.slug}
        noOptionsText="没有匹配的题库"
        onChange={(_, option) => { setTargetSlug(option?.slug || ""); clearErrors(); }}
        onInputChange={(_, _value, reason) => { if (reason === "input") setTargetSlug(""); }}
        renderOption={({ key, ...props }, option) => {
          const generatedAt = new Date(option.generatedAt);
          const updated = Number.isNaN(generatedAt.getTime()) ? "" : updateTimeFormat.format(generatedAt);
          const metadata = [updated, option.sourceFile].filter(Boolean).join(" · ");
          return <li key={key} {...props}>
            <span className="upload-target-option"><strong>{bankLabel(option)}</strong><small title={metadata}>{metadata}</small></span>
          </li>;
        }}
        renderInput={(params) => <TextField {...params} size="small" label="目标题库" placeholder="搜索或选择已有题库" helperText={courses.length ? "选择文件后可预览新增、补全、重复与答案冲突明细" : "暂无可合并的题库"} />}
      />}
      <div className="upload-tabs" role="tablist" aria-label="文件类型"><button role="tab" aria-selected={isJson} disabled={locked} onClick={() => { setFileType("json"); clearErrors(); }}><FileJson />JSON 题库导入</button><button role="tab" aria-selected={!isJson} disabled={locked} onClick={() => { setFileType("document"); clearErrors(); }}><FileText />文档自动整理</button></div>
      {isJson ? <div className="json-upload-layout">
        <div className="json-upload-main">
          <label className={`upload-zone json-upload-zone ${locked ? "disabled" : ""}`}>
            <input type="file" accept=".json,application/json" aria-label="选择 JSON 题库文件" disabled={locked} onChange={(event) => { void selectJson(event.target.files?.[0]); event.target.value = ""; }} />
            <FileJson /><strong>{file?.name || "选择 JSON 题库文件"}</strong><span>{busy ? "正在处理，请稍候…" : file ? `已读取 ${questionCount} 道题` : "单个文件不超过 5MB，最多 10,000 道题"}</span>
          </label>
          {!isMerge && <TextField fullWidth label="课程名称" margin="normal" value={courseName} disabled={locked} onChange={(event) => setCourseName(event.target.value.slice(0, 80))} />}
          {similarWarningBanner}
          {submit}
        </div>
        <aside className="upload-prompt-card"><span className="upload-step">先整理，再导入</span><h3>把题目交给 AI 整理</h3><p>复制处理提示词，附上课程题目，让 AI 输出 JSON 文件，再回到这里上传。</p><ProcessingPromptButton /><a className="template-download" href={templateHref} download="题库格式示例.json"><Download />下载 JSON 格式示例</a><div className="upload-supported"><strong>支持 5 种题型</strong><span>单选 · 多选 · 判断 · 填空 · 简答</span><small>导入时会校验答案与选项，并合并重复题目。</small></div></aside>
      </div> : <div>
        <label className={`upload-zone json-upload-zone ${locked ? "disabled" : ""}`}>
          <input type="file" accept=".docx,.pdf" aria-label="选择题目文档" disabled={locked} onChange={(event) => { selectDocument(event.target.files?.[0]); event.target.value = ""; }} />
          <FileText /><strong>{documentFile?.name || "选择 DOCX 或 PDF 文件"}</strong>
          <span>{job?.message || (documentFile ? "已选择文档，确认后开始整理" : "自动整理题目，单个文件不超过 25MB")}</span>
          {job && <div className="upload-progress" role="progressbar" aria-label="文档处理进度" aria-valuenow={job.progress}><i style={{ width: `${job.progress}%` }} /></div>}
        </label>
        {!isMerge && <TextField fullWidth label="课程名称" placeholder="留空默认使用文件名" margin="normal" value={courseName} disabled={locked} onChange={(event) => setCourseName(event.target.value.slice(0, 80))} />}
        {similarWarningBanner}
        {submit}
      </div>}
      {previewLoading && <div className="merge-preview-loading" role="status"><span className="merge-preview-spinner" aria-hidden="true" /><span>正在对比目标题库，生成合并差异预检…</span></div>}
      {previewReport && <MergeDiffViewer key={previewKey} variant="preview" report={previewReport} />}
      {activePreview?.status === "error" && !error && <div className="import-error" role="alert"><strong>{activePreview.error}</strong>{Boolean(activePreview.details?.length) && <ul>{activePreview.details!.map((detail, index) => <li key={index}>{detail}</li>)}</ul>}</div>}
      {error && <div className="import-error" role="alert"><strong>{error}</strong>{details.length > 0 && <ul>{details.map((detail, index) => <li key={index}>{detail}</li>)}</ul>}</div>}
      {!isJson && error && !busy && job?.id && pendingJob && <button className="document-resume" onClick={() => { setBusy(true); clearErrors(); poll(job.id!); }}>继续查询</button>}
      </>}
    </DialogContent>
    <Dialog open={dupConfirmOpen} onClose={() => setDupConfirmOpen(false)} maxWidth="xs" fullWidth slotProps={{ paper: { className: "soft-dialog upload-dup-dialog" } }}>
      <DialogTitle>
        <div className="upload-dup-dialog-head">
          <AlertTriangle aria-hidden="true" />
          <span>{hasExactDuplicate ? "已有同名题库" : "发现相似题库"}</span>
        </div>
      </DialogTitle>
      <DialogContent>
        <p className="upload-dup-dialog-desc">
          公开题库中已有与「{effectiveNewCourseName}」{hasExactDuplicate ? "同名" : "高度相似"}的课程。如果是同一门课，建议直接合并去重，避免重复建库。
        </p>
        <ul className="upload-dup-list modal">
          {similarBanks.map(({ bank, exact }) => (
            <li key={bank.slug}>
              <div className="upload-dup-bank">
                <span className="upload-dup-name" title={bank.course}>{bank.course}</span>
                <small>{bank.questionCount} 题 · {exact ? "同名" : "高度相似"}</small>
              </div>
              <button type="button" className="upload-dup-merge-btn primary" onClick={() => switchToMergeTarget(bank.slug)}>
                <GitMerge aria-hidden="true" />
                <span>合并到此库</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="practice-confirm-actions upload-dup-dialog-actions">
          <button type="button" onClick={() => setDupConfirmOpen(false)}>返回修改</button>
          <button type="button" className="danger-outline" onClick={confirmCreateDespiteDuplicate}>仍要新建</button>
        </div>
      </DialogContent>
    </Dialog>
  </Dialog>;
}
