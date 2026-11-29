"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, BookOpen, Brain, CircleDot, CirclePlus, ClipboardCheck,
  Clock, Download, FileText, Folder, GraduationCap, List, MapPin, Pencil, Share2, ShieldCheck, Shuffle, Tags, Trophy, Users,
} from "lucide-react";
import { authenticatedFetch } from "../lib/authenticated-fetch";
import { getCategoryTone, matchBankCourseInfo } from "../lib/course-catalog";
import { useApp } from "./app-shell";
import UserAvatar from "./user-avatar";
import UserDisplayName from "./user-display-name";
import UserLevelBadge from "./user-level-badge";
import BankMergeHistory from "./bank-merge-history";
import CourseDiscussion from "./course-discussion";
import type { Course, Mode, Study } from "./practice-dialog";

export default function BankDetailView({
  course,
  study,
  serverProgress,
  refreshToken = 0,
  onBack,
  onStart,
  onPracticeUnpracticed,
  onRanking,
  onCategories,
  onMemorize,
  onBrowse,
  onMergeInto,
  onViewUser,
  onToast,
  onAdminEdit,
}: {
  course: Course;
  study: Study;
  serverProgress: Record<string, number>;
  refreshToken?: number;
  onBack: () => void;
  onStart: (course: Course, mode: Mode) => void;
  onPracticeUnpracticed: (course: Course, unpracticedIds: string[]) => void;
  onRanking: (course: Course) => void;
  onCategories: (course: Course) => void;
  onMemorize: (course: Course) => void;
  onBrowse: (course: Course) => void;
  onMergeInto: (course: Course) => void;
  onViewUser: (target: { id: string; name?: string }) => void;
  onToast: (message: string) => void;
  onAdminEdit?: () => void;
}) {
  const { goIssues } = useApp();
  const [progress, setProgress] = useState<{ slug: string; answered: number; total: number; unpracticedIds: string[] } | null>(null);
  const [mockHistory, setMockHistory] = useState<{
    slug: string;
    stats: { count: number; bestScore: number | null; avgScore: number | null; latestScore: number | null; passCount: number };
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}/my-progress`, { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? res.json() as Promise<{ answered: number; total: number; unpracticedIds: string[] }> : null))
      .then((data) => { if (!controller.signal.aborted && data) setProgress({ slug: course.slug, ...data }); })
      .catch(() => undefined);
    void authenticatedFetch(`/api/ai/banks/${encodeURIComponent(course.slug)}/mock-exams?limit=1`, { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? res.json() as Promise<{ stats: { count: number; bestScore: number | null; avgScore: number | null; latestScore: number | null; passCount: number } }> : null))
      .then((data) => { if (!controller.signal.aborted && data?.stats) setMockHistory({ slug: course.slug, stats: data.stats }); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [course.slug, refreshToken]);

  const activeProgress = progress?.slug === course.slug ? progress : null;
  const activeMockStats = mockHistory?.slug === course.slug && mockHistory.stats.count > 0 ? mockHistory.stats : null;
  const done = Math.min(course.questionCount, activeProgress?.answered ?? Math.max(serverProgress[course.slug] || 0, study.lastIndex[course.slug] || 0));
  const unpracticedIds = activeProgress?.unpracticedIds ?? [];
  const hasUnpracticedGap = Boolean(activeProgress && activeProgress.answered > 0 && unpracticedIds.length > 0);
  const seqDone = course.questionCount > 0 && (study.lastIndex[course.slug] || 0) >= course.questionCount && !hasUnpracticedGap;
  const modes: { mode: Mode; icon: typeof List; text: string }[] = [
    { mode: "顺序练习", icon: List, text: seqDone ? "已完成一轮 · 可重刷" : "按原顺序逐题刷" },
    { mode: "随机练习", icon: Shuffle, text: "题目选项乱序刷" },
    {
      mode: "模拟考试",
      icon: ClipboardCheck,
      text: activeMockStats
        ? `最高 ${activeMockStats.bestScore} 分 · 已考 ${activeMockStats.count} 次`
        : "80 题乱序仿真模考",
    },
  ];
  const uploader = course.uploadedBy?.name.trim() || "历史导入";
  const courseInfo = matchBankCourseInfo(course.course);
  const contributors = [...new Map((course.contributors || [])
    .filter((contributor) => contributor.id !== course.uploadedBy?.id && contributor.name.trim())
    .map((contributor) => [contributor.id, { id: contributor.id, name: contributor.name.trim() }])).values()];

  const copyShareUrl = () => {
    const url = `${window.location.origin}/banks/${encodeURIComponent(course.slug)}`;
    void navigator.clipboard?.writeText(url)
      .then(() => onToast("已复制题库链接"))
      .catch(() => onToast(url));
  };

  return (
    <div className="bank-detail-page">
      <div className="bank-detail-container">
        <div className="profile-topbar">
          <button type="button" className="profile-back-btn" onClick={onBack}>
            <ArrowLeft aria-hidden="true" />
            <span>返回公开题库</span>
          </button>
          <div className="profile-top-actions">
            {onAdminEdit && (
              <button type="button" className="profile-ghost-btn" onClick={onAdminEdit}>
                <Pencil aria-hidden="true" />
                <span>后台编辑</span>
              </button>
            )}
            <button type="button" className="profile-ghost-btn" onClick={copyShareUrl}>
              <Share2 aria-hidden="true" />
              <span>复制链接</span>
            </button>
          </div>
        </div>

        <section className="bank-detail-card">
          <header className="bank-detail-header">
            <span className="folder-icon large"><Folder fill="currentColor" /></span>
            <div className="bank-detail-heading">
              <div className="bank-detail-title-row">
                <h1>{course.course}</h1>
                {(course.adminUpdateLabel || course.adminUpdatedAt) && (
                  <span className="bank-admin-updated-badge" title="管理员已完成查重更新">
                    <ShieldCheck aria-hidden="true" />
                    <span>{course.adminUpdateLabel || "管理员更新"}</span>
                  </span>
                )}
              </div>
              <small>
                {course.questionCount} 道题 · 已练习 {done} 道
                {hasUnpracticedGap ? ` · 剩 ${unpracticedIds.length} 道未练` : ""}
                {" · "}更新于 {new Date(course.generatedAt).toLocaleDateString("zh-CN")}
              </small>
            </div>
          </header>

          <dl className="bank-attribution" aria-label="题库贡献者">
            <div>
              <dt>上传者：</dt>
              <dd>
                {course.uploadedBy?.id ? (
                  <button type="button" className="user-link-chip" onClick={() => onViewUser(course.uploadedBy!)}>
                    <UserAvatar user={course.uploadedBy} size={18} />
                    <span><UserDisplayName userId={course.uploadedBy.id} name={uploader} /></span>
                    <UserLevelBadge userId={course.uploadedBy.id} size="xs" />
                  </button>
                ) : (
                  <span className="inline-user-chip">
                    <UserAvatar user={{ name: uploader }} size={18} />
                    <span><UserDisplayName name={uploader} /></span>
                  </span>
                )}
              </dd>
            </div>
            {contributors.length > 0 && (
              <div>
                <dt>共同贡献：</dt>
                <dd className="bank-contributor-list">
                  {contributors.map((contributor) => (
                    <button type="button" key={contributor.id} className="user-link-chip" onClick={() => onViewUser(contributor)}>
                      <UserAvatar user={contributor} size={18} />
                      <span><UserDisplayName userId={contributor.id} name={contributor.name} /></span>
                      <UserLevelBadge userId={contributor.id} size="xs" />
                    </button>
                  ))}
                </dd>
              </div>
            )}
          </dl>

          {courseInfo && (
            <section className="bank-course-info-card" aria-label="教务课程信息">
              <div className="bank-course-info-head">
                <span className="bank-course-info-title">
                  <GraduationCap aria-hidden="true" />
                  <strong>教务课程信息</strong>
                </span>
                <div className="bank-course-tags">
                  <span className={`bank-info-pill is-cat tone-${getCategoryTone(courseInfo.category)}`}>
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
                  <span className="bank-info-code">{courseInfo.code}</span>
                </div>
              </div>

              <div className="bank-course-info-grid">
                <div>
                  <span>开课学院</span>
                  <strong>{courseInfo.college || "其他"}</strong>
                </div>
                <div>
                  <span>教学班 / 容量</span>
                  <strong>
                    {courseInfo.sections.length} 个班 · 共 {courseInfo.totalCapacity} 人
                  </strong>
                </div>
                <div>
                  <span>授课教师</span>
                  <strong>
                    {courseInfo.teachers.length > 0 ? courseInfo.teachers.join("、") : "网络教师"}
                  </strong>
                </div>
              </div>

              {courseInfo.sections.some((s) => s.location || s.schedule) ? (
                <ul className="bank-course-sections">
                  {courseInfo.sections.map((sec) => (
                    <li key={sec.className}>
                      <div className="bank-sec-main">
                        <strong>{sec.className}</strong>
                        <span>
                          <Users aria-hidden="true" />
                          {sec.teacher} · 容量 {sec.capacity}
                        </span>
                      </div>
                      <div className="bank-sec-time">
                        {sec.location && (
                          <span>
                            <MapPin aria-hidden="true" />
                            {sec.location}
                          </span>
                        )}
                        {sec.schedule && (
                          <span>
                            <Clock aria-hidden="true" />
                            {sec.schedule}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="bank-course-online-note">
                  网络课程 · 具体学习与考核时间地点以学院通知为准（教学班：{courseInfo.sections.map((s) => s.className).join(" / ")}）
                </p>
              )}
            </section>
          )}

          <div className="mode-list">
            {hasUnpracticedGap && (
              <button className="unpracticed-entry" onClick={() => onPracticeUnpracticed(course, unpracticedIds)}>
                <span><CirclePlus /></span>
                <div>
                  <strong>补刷未练题目（{unpracticedIds.length} 题）</strong>
                  <small>专刷新增或尚未练习的题目，补齐进度</small>
                </div>
                <ArrowRight />
              </button>
            )}
            {modes.map(({ mode, icon: Icon, text }) => (
              <button key={mode} onClick={() => onStart(course, mode)}>
                <span><Icon /></span>
                <div><strong>{mode}</strong><small>{text}</small></div>
                <ArrowRight />
              </button>
            ))}
            <button className="browse-entry" onClick={() => onBrowse(course)}>
              <span><BookOpen /></span>
              <div><strong>顺序浏览背诵</strong><small>直接看答案 · 遮挡自测</small></div>
              <ArrowRight />
            </button>
            <button onClick={() => onMemorize(course)}>
              <span><Brain /></span>
              <div><strong>抽卡片背诵</strong><small>间隔巩固 · 薄弱专攻</small></div>
              <ArrowRight />
            </button>
            <button className="category-entry" onClick={() => onCategories(course)}>
              <span><Tags /></span>
              <div><strong>题目分类</strong><small>归纳对比相似题</small></div>
              <ArrowRight />
            </button>
            <button className="leaderboard-entry" onClick={() => onRanking(course)}>
              <span><Trophy /></span>
              <div><strong>题库排行榜</strong><small>查看大家刷题进度</small></div>
              <ArrowRight />
            </button>
          </div>

          <BankMergeHistory key={`history:${course.slug}:${refreshToken}`} slug={course.slug} onMergeInto={() => onMergeInto(course)} onViewUser={onViewUser} />
          <div className="bank-issue-bar">
            <div className="bank-issue-bar-copy">
              <CircleDot aria-hidden="true" />
              <span>发现本题库存在错题、答案有误或缺失？前往 Issue 区反馈勘误</span>
            </div>
            <div className="bank-issue-bar-actions">
              <button type="button" className="issues-ghost-btn" onClick={() => goIssues(course.slug)}>
                查看本题库 Issue
              </button>
              <button type="button" className="issues-new-btn compact" onClick={() => goIssues(course.slug, true)}>
                提勘误 Issue
              </button>
            </div>
          </div>
          <SourceDownloads key={`sources:${course.slug}:${refreshToken}`} slug={course.slug} />
        </section>

        <CourseDiscussion
          key={`discussion:${course.slug}`}
          slug={course.slug}
          courseName={course.course}
          onViewUser={onViewUser}
          onUploadNew={() => onMergeInto(course)}
        />
      </div>
    </div>
  );
}

function SourceDownloads({ slug }: { slug: string }) {
  const [files, setFiles] = useState<{ id: string; name: string }[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [downloadError, setDownloadError] = useState("");
  const [downloading, setDownloading] = useState<string | null>(null);
  const downloadPending = useRef(false);
  const endpoint = `/api/ai/banks/${encodeURIComponent(slug)}/sources`;

  useEffect(() => {
    const controller = new AbortController();
    authenticatedFetch(endpoint, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("原文件读取失败");
        return response.json() as Promise<{ files: { id: string; name: string }[] }>;
      })
      .then((result) => { if (!controller.signal.aborted) setFiles(result.files); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [endpoint, retry]);

  const download = async (file: { id: string; name: string }) => {
    if (downloadPending.current) return;
    downloadPending.current = true; setDownloading(file.id); setDownloadError("");
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await authenticatedFetch("/api/ai/auth/me", { signal: controller.signal, cache: "no-store" });
      if (!response.ok) { if (response.status !== 401) setDownloadError("暂时无法下载，请稍后重试。"); return; }
      const link = document.createElement("a");
      link.href = `${endpoint}/${encodeURIComponent(file.id)}`; link.download = file.name;
      document.body.appendChild(link); link.click(); link.remove();
    } catch { setDownloadError("下载请求未完成，请检查网络后重试。"); }
    finally { window.clearTimeout(timeout); downloadPending.current = false; setDownloading(null); }
  };

  return (
    <section className="source-downloads" aria-label="原文件下载">
      <h3><FileText aria-hidden="true" />原文件</h3>
      {failed ? (
        <div className="source-download-status" role="status">
          原文件加载失败 <button onClick={() => { setFailed(false); setRetry((count) => count + 1); }}>重试</button>
        </div>
      ) : files === null ? (
        <p className="source-download-status" role="status">正在读取原文件…</p>
      ) : files.length === 0 ? (
        <p className="source-download-status">暂无可下载的原文件</p>
      ) : (
        <ul>
          {files.map((file) => (
            <li key={file.id}>
              <a
                href={`${endpoint}/${encodeURIComponent(file.id)}`}
                download={file.name}
                aria-label={`下载原文件 ${file.name}`}
                aria-disabled={downloading !== null}
                onClick={(event) => { event.preventDefault(); void download(file); }}
              >
                <span>{downloading === file.id ? "正在准备下载…" : file.name}</span>
                <Download aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      )}
      {downloadError && <p className="auth-error" role="alert">{downloadError}</p>}
    </section>
  );
}
